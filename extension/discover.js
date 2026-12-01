(() => {
  'use strict';

  const archive = globalThis.MoodleCourseArchive ??= {};
  const sectionSelector = '[data-for="section"]:not(.courseindex-section), .course-section[id], li.section[id]';
  const activitySelector = '[data-for="cmitem"], li.activity, [id^="module-"].activity';
  const folderSelector = '.foldertree, [id^="folder_tree"], [data-region="folder-tree"]';
  const lessonRoute = /^(.*)\/course\/(view|section)\.php$/;
  const modRoute = /^\/mod\/([a-z][a-z0-9_]*)\/(?:view|index)\.php$/;
  const fileRoute = /\/pluginfile\.php(?:\/|$)/;
  const displayText = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
  const disabled = (value) => [false, 0, '0', 'false'].includes(value);
  const enabled = (value) => [true, 1, '1', 'true'].includes(value);
  const hidden = (activity) => disabled(activity.visible) || enabled(activity.stealth);
  const unavailable = (activity) => hidden(activity) || disabled(activity.uservisible);
  const login = archive.moodleLogin = {
    address: (url) => !fileRoute.test(url.pathname)
      && /\/(?:login(?:\/index\.php|\/)?|auth\/(?:saml2|oidc|cas)\/.*)$/i.test(url.pathname),
    markup: (html) => /<(?:body\b[^>]*\sid\s*=\s*["']page-login-[^"']+["']|input\b[^>]*\sname\s*=\s*["']logintoken["'])/i.test(html),
    error: (t) => Object.assign(new Error(t('请重新登录 Moodle。', 'Sign in to Moodle again.')), {name: 'MoodleLoginRequired'}),
  };

  function webUrl(value, base) {
    if (typeof value !== 'string' || !value.trim() || value.trim().startsWith('#')) return null;
    try {
      const target = new URL(value, base);
      return /^https?:$/.test(target.protocol) && !target.username && !target.password ? target : null;
    } catch {
      return null;
    }
  }

  function moduleLink(value, page) {
    const target = webUrl(value, page);
    const root = page.pathname.match(lessonRoute)?.[1];
    if (root === undefined || target?.origin !== page.origin || !target.pathname.startsWith(`${root}/mod/`)) return null;
    const module = target.pathname.slice(root.length).match(modRoute)?.[1];
    const id = target.searchParams.get('id');
    if (!module || !/^\d+$/.test(id ?? '')) return null;
    return {id, module, target};
  }

  function onlineItem({id, module, title, url, restricted}) {
    return {id, type: 'online', module: module || 'activity', title, url, ...(restricted ? {restricted: true} : {})};
  }

  function plainTitle(value, document) {
    const template = document.createElement('template');
    template.innerHTML = String(value ?? '');
    return displayText(template.content.textContent);
  }

  function courseMain(document) {
    return document.querySelector('.course-content, [data-region="course-content"]')
      ?? document.querySelector('#region-main, main, [role="main"]');
  }

  function courseContext(document, page, t) {
    const route = page.pathname.match(lessonRoute);
    if (!route) throw new Error(t('请打开 Moodle 课程首页后再下载。', 'Open the Moodle course home before downloading.'));
    const homeLink = [...document.querySelectorAll('#page-navbar a[href], .breadcrumb a[href]')]
      .find((link) => {
        const target = webUrl(link.getAttribute('href'), page);
        return target?.origin === page.origin && target.pathname === `${route[1]}/course/view.php`;
      });
    const courseId = route[2] === 'view'
      ? page.searchParams.get('id')
      : document.body?.className.match(/(?:^|\s)course-(\d+)(?=\s|$)/)?.[1]
        ?? webUrl(homeLink?.getAttribute('href'), page)?.searchParams.get('id');
    if (!/^\d+$/.test(courseId ?? '') || Number(courseId) < 1 || !courseMain(document)) {
      throw new Error(t('请先登录 Moodle，再打开课程首页。', 'Sign in to Moodle and open the course home.'));
    }
    const header = document.querySelector('#page-header h1, .page-header-headings h1, [data-region="course-title"]');
    const name = route[2] === 'section' ? homeLink?.textContent ?? header?.textContent : header?.textContent;
    return {root: route[1], courseId, title: displayText(name) || displayText(document.title) || t(`课程 ${courseId}`, `Course ${courseId}`)};
  }

  function pageSessionKey(document, page, root) {
    for (const link of document.querySelectorAll('a[href*="logout.php"]')) {
      const target = webUrl(link.getAttribute('href'), page);
      if (target?.origin === page.origin && target.pathname === `${root}/login/logout.php`) {
        const key = target.searchParams.get('sesskey');
        if (key) return key;
      }
    }
    for (const code of document.querySelectorAll('script:not([src])')) {
      const config = code.textContent.match(/\bM\.cfg\s*=\s*\{[\s\S]*?["']sesskey["']\s*:\s*["']([A-Za-z0-9]+)["']/);
      if (config) return config[1];
    }
    return '';
  }

  async function readState(document, page, context, request, signal, t) {
    const key = pageSessionKey(document, page, context.root);
    if (!key) return null;
    const endpoint = new URL(`${context.root}/lib/ajax/service.php`, page.origin);
    endpoint.searchParams.set('sesskey', key);
    endpoint.searchParams.set('info', 'core_courseformat_get_state');
    try {
      const response = await request(endpoint.href, {
        method: 'POST',
        mode: 'same-origin',
        credentials: 'same-origin',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify([{
          index: 0,
          methodname: 'core_courseformat_get_state',
          args: {courseid: Number(context.courseId)},
        }]),
        signal,
      });
      const target = webUrl(response.url, page);
      if (target?.origin === page.origin && login.address(target)) throw login.error(t);
      if (/html/i.test(response.headers?.get('Content-Type') ?? '')) {
        if (login.markup((await response.text()).slice(0, 64 * 1024))) throw login.error(t);
        return null;
      }
      if (!response.ok) return null;
      const payload = await response.json();
      const result = Array.isArray(payload) ? payload[0] : payload;
      if (result?.error && (result.exception?.errorcode ?? result.errorcode) === 'servicerequireslogin') throw login.error(t);
      if (!result || result.error) return null;
      const state = typeof result.data === 'string' ? JSON.parse(result.data) : result.data;
      return Array.isArray(state?.course?.sectionlist) && Array.isArray(state.section) && Array.isArray(state.cm)
        && (!state.course.id || String(state.course.id) === context.courseId) ? state : null;
    } catch (error) {
      signal?.throwIfAborted();
      if (error?.name === 'MoodleLoginRequired') throw error;
      return null;
    }
  }

  function headingText(node) {
    if (!node) return '';
    const copy = node.cloneNode(true);
    copy.querySelectorAll('.accesshide, .visually-hidden, .sr-only, [aria-hidden="true"]').forEach((item) => item.remove());
    return displayText(copy.textContent);
  }

  function fileLink(link, page, t) {
    const target = webUrl(link.getAttribute('href'), page);
    if (target?.origin !== page.origin || !fileRoute.test(target.pathname)) return null;
    return {id: `link:${target.href}`, title: headingText(link) || t('课程附件', 'Course attachment'), type: 'file', url: target.href};
  }

  function linkedActivity(link, page, t) {
    const candidate = moduleLink(link.getAttribute('href'), page);
    if (!candidate) return null;
    const {id, module, target} = candidate;
    const title = headingText(link) || t('课程活动', 'Course activity');
    const entry = {id, module, title, url: target.href};
    return module === 'folder' || module === 'resource' ? {...entry, type: module} : onlineItem(entry);
  }

  function activityItem(node, page, t) {
    if (node.closest('.hiddenactivity, [data-orphan="true"], [hidden], [aria-hidden="true"]')
      || node.querySelector('[data-region="activity-card"].hiddenactivity')) return [];
    const primary = node.querySelector('.activityname a[href], .instancename a[href], a.aalink[href]');
    const idInMarkup = node.dataset.id || node.id.match(/^module-(\d+)$/)?.[1];
    const moduleInMarkup = node.dataset.modname || node.className.match(/(?:^|\s)modtype_(\w+)/)?.[1];
    const links = [...(primary ? [primary] : []), ...node.querySelectorAll('a[href]')];
    const a = links.find((link) => {
      const candidate = moduleLink(link.getAttribute('href'), page);
      return candidate && (!idInMarkup || candidate.id === idInMarkup)
        && (!moduleInMarkup || candidate.module === moduleInMarkup);
    });
    const candidate = moduleLink(a?.getAttribute('href'), page);
    const module = moduleInMarkup || candidate?.module || '';
    const id = idInMarkup || candidate?.id;
    const primaryUrl = webUrl(primary?.getAttribute('href'), page);
    const directFile = primaryUrl?.origin === page.origin && fileRoute.test(primaryUrl.pathname);
    const target = candidate?.target ?? (directFile || module === 'url' && primaryUrl?.origin !== page.origin ? primaryUrl : null);
    const restricted = !target && Boolean(node.querySelector('.availabilityinfo, .availability, [data-region="availability"]'));
    const title = headingText(node.querySelector('.instancename, .activityname, [data-activityname]'))
      || headingText(a ?? primary) || headingText(node.querySelector('.activity-description, .contentwithoutlink, .no-overflow'))
      || module || t('课程活动', 'Course activity');
    if (restricted) return [onlineItem({id, module, title, restricted: true})];
    if (module === 'resource' || module === 'folder') {
      const inlineRoot = module === 'folder' && node.querySelector(folderSelector) ? node : undefined;
      if (!target && !inlineRoot) return [];
      return [{id, type: module, module, title, url: target?.href, inlineRoot, inlineUrl: page.href}];
    }
    if (module === 'label') {
      const text = headingText(node.querySelector('.activity-description, .contentwithoutlink') ?? node);
      const attachments = [...node.querySelectorAll('a[href]')].map((link) => fileLink(link, page, t) ?? linkedActivity(link, page, t)).filter(Boolean);
      return [{id, type: 'text', module, title, text}, ...attachments];
    }
    if (directFile && target === primaryUrl) return [{id, type: 'file', title, url: target.href}];
    return [onlineItem({id, module, title, url: target?.href})];
  }

  function readDomSections(document, page, t) {
    const main = courseMain(document);
    if (!main) return [];
    const nodes = [...main.querySelectorAll(sectionSelector)].filter((node) => !node.closest('[data-orphan="true"]'));
    const sections = new Map();
    const sectionsFromNodes = nodes.length ? nodes : [main];
    for (const node of sectionsFromNodes) {
      const number = node.dataset.number ?? node.dataset.sectionid ?? node.id.match(/^section-(\d+)$/)?.[1];
      const id = node.dataset.id || (number !== undefined ? `number:${number}` : 'page');
      const heading = [...node.querySelectorAll('.sectionname, [data-for="section_title"], h2, h3')]
        .find((candidate) => candidate.closest(sectionSelector) === (node === main ? null : node));
      const title = displayText(node.dataset.sectionname) || headingText(heading)
        || (number ? t(`章节 ${number}`, `Section ${number}`) : t('课程内容', 'Course content'));
      sections.set(node, {id, number, title, heading, node, items: []});
    }

    for (const node of main.querySelectorAll(`${sectionSelector}, ${activitySelector}, a[href]`)) {
      if (sections.has(node)) {
        const containing = sections.get(node.parentElement?.closest(sectionSelector));
        if (containing) containing.items.push({type: 'section', section: sections.get(node)});
        continue;
      }
      const owner = sections.get(node.closest(sectionSelector)) ?? sections.get(main);
      if (!owner) continue;
      const activity = node.closest(activitySelector);
      if (node === activity) {
        if (!node.parentElement?.closest(activitySelector) || node.parentElement.closest(activitySelector).closest(sectionSelector) !== owner.node) {
          owner.items.push(...activityItem(node, page, t));
        }
      } else if (!activity && node.matches('a[href]')) {
        if (node.closest('.hiddenactivity, [data-orphan="true"], [hidden], [aria-hidden="true"]')) continue;
        const item = fileLink(node, page, t) ?? linkedActivity(node, page, t);
        if (item) owner.items.push(item);
      }
    }
    return [...sections.values()];
  }

  function sameSection(a, b) {
    return a.id === b.id || (a.number !== undefined && a.number === b.number);
  }

  function sectionPage(value, page, context) {
    const target = webUrl(value, page);
    if (target?.origin !== page.origin) return null;
    if (target.pathname === `${context.root}/course/section.php` && /^\d+$/.test(target.searchParams.get('id') ?? '')) {
      const id = target.searchParams.get('id');
      return new URL(`${target.pathname}?id=${id}`, page.origin);
    }
    if (target.pathname === `${context.root}/course/view.php` && target.searchParams.get('id') === context.courseId
      && /^\d+$/.test(target.searchParams.get('section') ?? '')) {
      const section = target.searchParams.get('section');
      return new URL(`${target.pathname}?id=${context.courseId}&section=${section}`, page.origin);
    }
    return null;
  }

  function indexItems(row, page, t) {
    const items = [];
    for (const node of row.querySelectorAll('[data-for="cm"], [id^="course-index-cm-"]')) {
      if (node.closest('.courseindex-section') !== row || node.closest('li[hidden], .hiddenactivity')) continue;
      const link = node.querySelector('a[data-for="cm_name"], a.courseindex-link');
      if (!link) continue;
      const id = node.dataset.id || node.id.match(/^course-index-cm-(\d+)$/)?.[1];
      const item = linkedActivity(link, page, t);
      if (item && (!id || item.id === id)) items.push(item);
      else if (id && node.classList.contains('restrictions') && headingText(link)) {
        items.push(onlineItem({id, title: headingText(link), restricted: true}));
      }
    }
    return items;
  }

  function courseIndex(document, page, context, t) {
    const links = [...document.querySelectorAll('.courseindex-section a[data-for="section_title"], .courseindex-section-title a.courseindex-link')];
    const rows = new Set();
    return links.flatMap((link) => {
      const row = link.closest('.courseindex-section');
      if (!row || rows.has(row)) return [];
      rows.add(row);
      return [{id: row.dataset.id || row.id, number: row.dataset.number, title: headingText(link),
        url: sectionPage(link.getAttribute('href'), page, context), items: indexItems(row, page, t),
        nested: row.classList.contains('delegated-section') || Boolean(row.parentElement?.closest('.courseindex-section'))}];
    });
  }

  function publicSections(page, context, sections, index) {
    const fromIndex = index.filter((entry) => !entry.nested);
    for (const section of sections) {
      const headingLinks = section.heading?.matches('a[href]')
        ? [section.heading] : [...(section.heading?.querySelectorAll('a[href]') ?? [])];
      const url = headingLinks.map((link) => sectionPage(link.getAttribute('href'), page, context)).find(Boolean);
      const existing = fromIndex.find((entry) => sameSection(entry, section));
      if (existing) existing.url ??= url;
      else if (!section.node.parentElement?.closest(sectionSelector)) fromIndex.push({...section, url});
    }
    return fromIndex;
  }

  function itemKey(item) {
    if (item.type === 'section') return `section:${item.section.id}`;
    return item.id ? `activity:${item.id}` : item.url;
  }

  // Keep the page's order, using shared items to position links found only in the index.
  function mergeItems(pageItems, indexItems) {
    const primary = new Set(pageItems.map(itemKey).filter(Boolean));
    const secondary = new Map();
    const before = new Map();
    let pending = [];
    for (const item of indexItems) {
      const key = itemKey(item);
      if (secondary.has(key)) continue;
      secondary.set(key, item);
      if (primary.has(key)) {
        before.set(key, pending);
        pending = [];
      } else pending.push(item);
    }

    const merged = [];
    const seen = new Set();
    for (const item of pageItems) {
      const key = itemKey(item);
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      const fromIndex = secondary.get(key);
      merged.push(...(before.get(key) ?? []));
      merged.push(fromIndex?.url && !item.url && !item.restricted ? {...item, url: fromIndex.url, module: fromIndex.module} : item);
    }
    return [...merged, ...pending];
  }

  function pageReader(document, page, context, request, signal, t) {
    const reads = new Map();
    return async (url) => {
      if (!url) return [];
      if (!reads.has(url.href)) {
        reads.set(url.href, (async () => {
          const result = await request(url.href, {mode: 'same-origin', credentials: 'same-origin', signal});
          const responseUrl = new URL(result.url || url.href);
          if (responseUrl.origin === page.origin && login.address(responseUrl)) throw login.error(t);
          if (!sectionPage(responseUrl.href, page, context)) return [];
          const html = await result.text();
          if (login.markup(html.slice(0, 64 * 1024))) throw login.error(t);
          if (!result.ok) return [];
          const template = document.createElement('template');
          template.innerHTML = html;
          return readDomSections(template.content, responseUrl, t).filter((section) => section.id !== 'page' || section.items.length);
        })());
      }
      try {
        return await reads.get(url.href);
      } catch (error) {
        signal?.throwIfAborted();
        if (error?.name === 'MoodleLoginRequired') throw error;
        return [];
      }
    };
  }

  function stateActivityUrl(value, page, module, id) {
    const url = typeof value === 'string' ? value.replaceAll('&amp;', '&') : '';
    const match = moduleLink(url, page);
    if (match && match.id === id && (!module || match.module === module)) return match.target.href;
    const target = webUrl(url, page);
    if (target?.origin === page.origin && (module === 'resource' || module === 'folder') && fileRoute.test(target.pathname)) {
      return target.href;
    }
    if (module === 'url' && target && target.origin !== page.origin) return target.href;
    return undefined;
  }

  function stateSections(state, document, page, dom, index, warnings, t) {
    const ordered = state.course.sectionlist.map(String);
    const byId = new Map(state.section.map((section) => [String(section.id), section]));
    const modules = new Map(state.cm.map((cm) => [String(cm.id), cm]));
    const delegated = new Set(state.cm.filter((cm) => cm.delegatesectionid).map((cm) => String(cm.delegatesectionid)));
    const nesting = new Set();

    function render(id) {
      const source = byId.get(id);
      if (!source || nesting.has(id) || !Array.isArray(source.cmlist)) {
        warnings.push(t(`章节 ${id} 的课程结构不可用。`, `Course structure is unavailable for section ${id}.`));
        return null;
      }
      nesting.add(id);
      const section = {id, title: plainTitle(source.title, document) || t(`章节 ${source.number ?? id}`, `Section ${source.number ?? id}`), items: []};
      const identity = {id, number: String(source.number ?? '')};
      const pageItems = mergeItems(dom.find((entry) => sameSection(entry, identity))?.items ?? [],
        index.find((entry) => sameSection(entry, identity))?.items ?? []);
      const domByActivity = new Map(pageItems.filter((item) => item.id).map((item) => [String(item.id), item]));
      const cmOrder = source.cmlist.map(String);
      const listedActivities = new Set(cmOrder);
      const positions = new Map();
      let pending = [];
      for (const item of pageItems) {
        if (listedActivities.has(String(item.id))) {
          positions.set(String(item.id), pending);
          pending = [];
        } else if (item.type === 'file' || (item.type !== 'section' && !hidden(modules.get(String(item.id)) ?? {}))) {
          const fromState = modules.get(String(item.id));
          if (fromState && (String(fromState.sectionid) !== id || unavailable(fromState) && !item.restricted)) continue;
          pending.push(item);
        }
      }

      for (const cmId of cmOrder) {
        section.items.push(...(positions.get(cmId) ?? []));
        const cm = modules.get(cmId);
        const fromPage = domByActivity.get(cmId);
        if (!cm) {
          if (fromPage) section.items.push(fromPage);
          else warnings.push(t(`「${section.title}」有一项活动未出现在课程状态中。`, `An activity in “${section.title}” was missing from the course state.`));
          continue;
        }
        const module = cm.module || fromPage?.module;
        const title = plainTitle(cm.name, document) || fromPage?.title || t('课程活动', 'Course activity');
        if (unavailable(cm)) {
          if (!hidden(cm) && (fromPage || enabled(cm.hascmrestrictions))) {
            section.items.push(onlineItem({id: cmId, module, title, url: fromPage?.url, restricted: true}));
          }
          continue;
        }
        const matchingChild = cm.delegatesectionid ?? state.section.find((child) => (
          String(child.parentsectionid) === id && String(child.itemid) === cmId
        ))?.id;
        if (matchingChild) {
          const child = render(String(matchingChild));
          if (child) section.items.push({type: 'section', section: child});
          continue;
        }
        const url = stateActivityUrl(cm.url, page, module, cmId) ?? fromPage?.url;
        if (module === 'resource' || module === 'folder') {
          section.items.push({id: cmId, type: module, module, title, url,
            inlineRoot: fromPage?.inlineRoot, inlineUrl: fromPage?.inlineUrl});
        } else if (module === 'label') {
          section.items.push({id: cmId, type: 'text', module, title, text: fromPage?.text});
        } else {
          section.items.push(onlineItem({id: cmId, module, title, url, restricted: fromPage?.restricted && !url}));
        }
      }
      // Some format versions supply the parent directly, without a matching wrapper module.
      const attached = new Set(section.items.filter((item) => item.type === 'section').map((item) => item.section.id));
      for (const child of state.section) {
        const childId = String(child.id);
        if (String(child.parentsectionid) !== id || attached.has(childId) || delegated.has(childId)) continue;
        const nested = render(childId);
        if (nested) section.items.push({type: 'section', section: nested});
      }
      section.items.push(...pending);
      nesting.delete(id);
      return section;
    }

    return ordered.filter((id) => !byId.get(id)?.parentsectionid && !delegated.has(id)).map(render).filter(Boolean);
  }

  archive.discoverCourse = async ({document, url, fetch: request, signal, t = (zh) => zh}) => {
    const page = new URL(url);
    if (login.address(page) || /^page-login-/.test(document.body?.id ?? '')) throw login.error(t);
    const context = courseContext(document, page, t);
    const warnings = [];
    const dom = readDomSections(document, page, t);
    const index = courseIndex(document, page, context, t);
    const advertised = publicSections(page, context, dom, index);
    const readPage = pageReader(document, page, context, request, signal, t);
    const state = await readState(document, page, context, request, signal, t);

    if (state?.course.sectionlist.length) {
      const found = (id) => dom.some((entry) => entry.items.some((item) => item.id === id && item.inlineRoot));
      const unreadFolders = new Set(state.cm.filter((cm) => cm.module === 'folder' && !cm.url && !unavailable(cm)
        && !found(String(cm.id))).map((cm) => String(cm.sectionid)));
      const visibleLabels = state.cm.filter((cm) => cm.module === 'label' && !unavailable(cm));
      const activeAddress = sectionPage(page.href, page, context)?.href;
      for (const section of state.section) {
        const identity = {id: String(section.id), number: String(section.number)};
        const local = dom.find((entry) => sameSection(entry, identity));
        const needsFolder = unreadFolders.has(identity.id);
        const needsSummary = section.hassummary && !local?.node.querySelector('.summary, .section-summary, [data-for="sectioninfo"]');
        const needsLabels = visibleLabels.some((cm) => String(cm.sectionid) === identity.id
          && !local?.items.some((item) => item.type === 'text' && String(item.id) === String(cm.id)));
        const indexed = index.find((entry) => sameSection(entry, identity));
        const needsLinks = !local || !local.items.length && section.cmlist?.length && !indexed?.items.length;
        if (!needsFolder && !needsSummary && !needsLabels && !needsLinks) continue;
        const published = indexed ?? advertised.find((entry) => sameSection(entry, identity));
        const address = sectionPage(section.sectionurl, page, context) ?? published?.url;
        if (!address || address.href === activeAddress) continue;
        const more = await readPage(address);
        if (!more.length) {
          const title = plainTitle(section.title, document) || identity.id;
          warnings.push(t(`未能读取「${title}」的分节页面，可能缺少活动或附件。`, `Could not read the page for “${title}”. Some activities or attachments may be missing.`));
        }
        for (const entry of more) {
          const index = dom.findIndex((part) => sameSection(part, entry));
          if (index < 0) dom.push(entry);
          else dom[index] = {...entry, items: mergeItems(entry.items, dom[index].items)};
        }
      }
      const sections = stateSections(state, document, page, dom, index, warnings, t);
      if (sections.length) return {title: context.title, sections, warnings};
    }

    warnings.push(t('未能验证 Moodle 的完整课程状态，已按课程页面和可见分节链接扫描。', 'Could not verify the complete Moodle course state. Scanned the course page and visible section links instead.'));
    const sections = [];
    const activeSectionUrl = sectionPage(page.href, page, context)?.href;
    for (const entry of advertised) {
      const shown = dom.find((item) => sameSection(item, entry));
      const more = entry.url && entry.url.href !== activeSectionUrl && await readPage(entry.url);
      const loaded = more ? more.find((item) => sameSection(item, entry)) ?? (more.length === 1 ? more[0] : null) : null;
      if (more && !loaded) warnings.push(t(`未能打开章节「${entry.title || entry.id}」。`, `Could not open section “${entry.title || entry.id}”.`));
      const items = mergeItems(loaded?.items ?? [], shown?.items ?? []);
      sections.push({id: entry.id, title: entry.title || loaded?.title || t('课程章节', 'Course section'),
        items: mergeItems(items, entry.items ?? [])});
    }
    return {title: context.title, sections, warnings};
  };
})();
