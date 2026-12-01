(() => {
  'use strict';

  const archive = globalThis.MoodleCourseArchive ??= {};
  const sectionSelector = '[data-for="section"]:not(.courseindex-section), .course-section[id], li.section[id]';
  const activitySelector = '[data-for="cmitem"], li.activity, [id^="module-"].activity';
  const folderSelector = '.foldertree, [id^="folder_tree"], [data-region="folder-tree"]';
  const lessonRoute = /^(.*)\/course\/(view|section)\.php$/;
  const modRoute = /\/mod\/([a-z][a-z0-9_]*)\/view\.php$/;
  const fileRoute = /\/pluginfile\.php(?:\/|$)/;
  const displayText = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
  const unavailable = (activity) => [false, 0, '0'].includes(activity.uservisible)
    || [true, 1, '1'].includes(activity.stealth);

  function webUrl(value, base) {
    if (!value || String(value).startsWith('#')) return null;
    try {
      const target = new URL(value, base);
      return /^https?:$/.test(target.protocol) && !target.username && !target.password ? target : null;
    } catch {
      return null;
    }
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

  function courseContext(document, page) {
    const route = page.pathname.match(lessonRoute);
    if (!route) throw new Error('请打开 Moodle 课程首页后再下载。');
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
      throw new Error('请先登录 Moodle，再打开课程首页。');
    }
    const header = document.querySelector('#page-header h1, .page-header-headings h1, [data-region="course-title"]');
    const name = route[2] === 'section' ? homeLink?.textContent ?? header?.textContent : header?.textContent;
    return {root: route[1], courseId, title: displayText(name) || displayText(document.title) || `课程 ${courseId}`};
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

  async function readState(document, page, context, request, signal) {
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
      if (!response.ok) return null;
      const [result] = await response.json();
      if (!result || result.error) return null;
      const state = typeof result.data === 'string' ? JSON.parse(result.data) : result.data;
      return Array.isArray(state?.course?.sectionlist) && Array.isArray(state.section) && Array.isArray(state.cm)
        && (!state.course.id || String(state.course.id) === context.courseId) ? state : null;
    } catch {
      signal?.throwIfAborted();
      return null;
    }
  }

  function headingText(node) {
    if (!node) return '';
    const copy = node.cloneNode(true);
    copy.querySelectorAll('.accesshide, .visually-hidden, .sr-only, [aria-hidden="true"]').forEach((item) => item.remove());
    return displayText(copy.textContent);
  }

  function fileLink(link, page) {
    const target = webUrl(link.getAttribute('href'), page);
    if (target?.origin !== page.origin || !fileRoute.test(target.pathname)) return null;
    return {id: `link:${target.href}`, title: headingText(link) || '课程附件', type: 'file', url: target.href};
  }

  function activityItem(node, page) {
    const a = node.querySelector('a.aalink[href], .activityname a[href], .instancename a[href]')
      ?? [...node.querySelectorAll('a[href]')].find((link) => {
        const url = webUrl(link.getAttribute('href'), page);
        return url?.origin === page.origin && modRoute.test(url.pathname);
      });
    const target = webUrl(a?.getAttribute('href'), page);
    const module = node.dataset.modname || node.className.match(/(?:^|\s)modtype_(\w+)/)?.[1]
      || (target?.origin === page.origin ? target.pathname.match(modRoute)?.[1] : '');
    const id = node.dataset.id || node.id.match(/^module-(\d+)$/)?.[1] || target?.searchParams.get('id');
    const title = headingText(node.querySelector('.instancename, .activityname, [data-activityname]'))
      || headingText(a) || headingText(node.querySelector('.activity-description, .contentwithoutlink, .no-overflow'))
      || module || '课程活动';
    if (module === 'resource' || module === 'folder') {
      const inlineRoot = module === 'folder' && node.querySelector(folderSelector) ? node : undefined;
      if (!target && !inlineRoot) return [];
      return [{id, type: module, title, url: target?.href, inlineRoot, inlineUrl: page.href}];
    }
    if (module === 'label') {
      const text = headingText(node.querySelector('.activity-description, .contentwithoutlink') ?? node);
      return [{id, type: 'text', title, text}, ...[...node.querySelectorAll('a[href]')].map((link) => fileLink(link, page)).filter(Boolean)];
    }
    if (target?.origin === page.origin && fileRoute.test(target.pathname)) return [{id, type: 'file', title, url: target.href}];
    return [{id, type: 'online', title, url: target?.href}];
  }

  function readDomSections(document, page) {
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
      const title = displayText(node.dataset.sectionname) || headingText(heading) || (number ? `章节 ${number}` : '课程内容');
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
          owner.items.push(...activityItem(node, page));
        }
      } else if (!activity && node.matches('a[href]')) {
        const target = webUrl(node.getAttribute('href'), page);
        const module = target?.origin === page.origin ? target.pathname.match(modRoute)?.[1] : null;
        const item = fileLink(node, page);
        if (item) owner.items.push(item);
        if (module === 'folder' || module === 'resource') {
          owner.items.push({id: target.searchParams.get('id'), title: headingText(node) || '课程课件', type: module, url: target.href});
        }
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

  function publicSections(document, page, context, sections) {
    const links = [...document.querySelectorAll('.courseindex-section a[data-for="section_title"], .courseindex-section-title a.courseindex-link')];
    const fromIndex = links.flatMap((link) => {
      const row = link.closest('.courseindex-section');
      if (!row || row.classList.contains('delegated-section') || row.parentElement?.closest('.courseindex-section')) return [];
      return [{id: row.dataset.id || row.id, number: row.dataset.number, title: headingText(link),
        url: sectionPage(link.getAttribute('href'), page, context)}];
    });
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

  function pageReader(document, page, context, request, signal) {
    const reads = new Map();
    return async (url) => {
      if (!url) return [];
      if (!reads.has(url.href)) {
        reads.set(url.href, (async () => {
          const result = await request(url.href, {mode: 'same-origin', credentials: 'same-origin', signal});
          const responseUrl = new URL(result.url || url.href);
          if (!result.ok || !sectionPage(responseUrl.href, page, context)) return [];
          const template = document.createElement('template');
          template.innerHTML = await result.text();
          return readDomSections(template.content, responseUrl).filter((section) => section.id !== 'page' || section.items.length);
        })());
      }
      try {
        return await reads.get(url.href);
      } catch {
        signal?.throwIfAborted();
        return [];
      }
    };
  }

  function stateSections(state, document, page, dom, warnings) {
    const ordered = state.course.sectionlist.map(String);
    const byId = new Map(state.section.map((section) => [String(section.id), section]));
    const modules = new Map(state.cm.map((cm) => [String(cm.id), cm]));
    const delegated = new Set(state.cm.filter((cm) => cm.delegatesectionid).map((cm) => String(cm.delegatesectionid)));
    const nesting = new Set();

    function render(id) {
      const source = byId.get(id);
      if (!source || nesting.has(id) || !Array.isArray(source.cmlist)) {
        warnings.push(`章节 ${id} 的课程结构不可用。`);
        return null;
      }
      nesting.add(id);
      const section = {id, title: plainTitle(source.title, document) || `章节 ${source.number ?? id}`, items: []};
      const pageItems = dom.find((entry) => sameSection(entry, {id, number: String(source.number ?? '')}))?.items ?? [];
      const domByActivity = new Map(pageItems.filter((item) => item.id).map((item) => [String(item.id), item]));
      const cmOrder = source.cmlist.map(String);
      const listedActivities = new Set(cmOrder);
      const positions = new Map();
      let pending = [];
      for (const item of pageItems) {
        if (listedActivities.has(String(item.id))) {
          positions.set(String(item.id), pending);
          pending = [];
        } else if (item.type === 'file' || ((item.type === 'resource' || item.type === 'folder') && !modules.has(String(item.id)))) {
          pending.push(item);
        }
      }

      for (const cmId of cmOrder) {
        section.items.push(...(positions.get(cmId) ?? []));
        const cm = modules.get(cmId);
        if (!cm) {
          warnings.push(`「${section.title}」有一项活动未出现在课程状态中。`);
          continue;
        }
        if (unavailable(cm)) continue;
        const matchingChild = cm.delegatesectionid ?? state.section.find((child) => (
          String(child.parentsectionid) === id && String(child.itemid) === cmId
        ))?.id;
        if (matchingChild) {
          const child = render(String(matchingChild));
          if (child) section.items.push({type: 'section', section: child});
          continue;
        }
        const fromPage = domByActivity.get(cmId);
        const title = plainTitle(cm.name, document) || fromPage?.title || '课程活动';
        const url = webUrl(typeof cm.url === 'string' ? cm.url.replaceAll('&amp;', '&') : '', page)?.href ?? fromPage?.url;
        if (cm.module === 'resource' || cm.module === 'folder') {
          section.items.push({id: cmId, type: cm.module, title, url,
            inlineRoot: fromPage?.inlineRoot, inlineUrl: fromPage?.inlineUrl});
        } else if (cm.module === 'label') {
          section.items.push({id: cmId, type: 'text', title, text: fromPage?.text});
        } else {
          section.items.push({id: cmId, type: 'online', title, url});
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

  archive.discoverCourse = async ({document, url, fetch: request, signal}) => {
    const page = new URL(url);
    const context = courseContext(document, page);
    const warnings = [];
    const dom = readDomSections(document, page);
    const advertised = publicSections(document, page, context, dom);
    const readPage = pageReader(document, page, context, request, signal);
    const state = await readState(document, page, context, request, signal);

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
        if (!needsFolder && !needsSummary && !needsLabels) continue;
        const published = advertised.find((entry) => sameSection(entry, identity));
        const address = sectionPage(section.sectionurl, page, context) ?? published?.url;
        if (!address || address.href === activeAddress) continue;
        const more = await readPage(address);
        if (!more.length) warnings.push(`未能读取「${plainTitle(section.title, document) || identity.id}」的分节页面，可能缺少附件。`);
        for (const entry of more) {
          const index = dom.findIndex((part) => sameSection(part, entry));
          if (index < 0) dom.push(entry);
          else {
            const extra = dom[index].items.filter((item) => !entry.items.some((fromPage) => fromPage.id === item.id));
            dom[index] = {...entry, items: [...entry.items, ...extra]};
          }
        }
      }
      const sections = stateSections(state, document, page, dom, warnings);
      if (sections.length) return {title: context.title, sections, warnings};
    }

    warnings.push('未能验证 Moodle 的完整课程状态，已按课程页面和可见分节链接扫描。');
    const sections = [];
    const activeSectionUrl = sectionPage(page.href, page, context)?.href;
    for (const entry of advertised) {
      const shown = dom.find((item) => sameSection(item, entry));
      const more = entry.url && entry.url.href !== activeSectionUrl && await readPage(entry.url);
      const loaded = more ? more.find((item) => sameSection(item, entry)) ?? (more.length === 1 ? more[0] : null) : null;
      if (more && !loaded) warnings.push(`未能打开章节「${entry.title || entry.id}」。`);
      const items = loaded?.items ?? shown?.items ?? [];
      const additional = shown?.items.filter((candidate) => candidate.type === 'file'
        && !items.some((item) => item.id === candidate.id)) ?? [];
      sections.push({id: entry.id, title: entry.title || loaded?.title || '课程章节', items: [...additional, ...items]});
    }
    return {title: context.title, sections, warnings};
  };
})();
