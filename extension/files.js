(() => {
  'use strict';

  const archive = (globalThis.MoodleCourseArchive ??= {});
  const login = archive.moodleLogin;
  const folderSelector = '.foldertree, [id^="folder_tree"], [data-region="folder-tree"]';
  const assignmentRoute = /\/mod\/assign\/view\.php$/;
  const assignmentAttachmentAreas = new Set(['introattachment', 'activityattachment']);
  const markupLimit = 4 * 1024 * 1024;
  const decoder = new TextDecoder();
  const originalPages = new WeakMap();

  function fromSameSite(value, base, origin) {
    if (!value || !value.trim()) return null;
    try {
      const address = new URL(value, base);
      if (address.origin !== origin || address.username || address.password) return null;
      address.hash = '';
      return address;
    } catch {
      return null;
    }
  }

  function decodeSegment(segment) {
    try {
      return decodeURIComponent(segment);
    } catch {
      return segment;
    }
  }

  function pluginFile(address) {
    const route = /\/pluginfile\.php(\/.*)?$/.exec(address.pathname);
    if (!route) return null;
    const path = route[1] ?? address.searchParams.get('file') ?? '';
    const parts = path.replace(/^\//, '').split('/');
    const [context, component, area, ...suffix] = route[1] ? parts.map(decodeSegment) : parts;
    if (!/^\d+$/.test(context) || !component || !area || !suffix.length) return null;
    return { context, component, area, suffix };
  }

  function validFilePath(path) {
    return path.length > 0 && path.every(part => part && !/^\.{1,2}$/.test(part) && !/[/\\]/.test(part));
  }

  function parseMarkup(document, bytes) {
    // The template stays detached so images, frames and scripts cannot load.
    const template = document.createElement('template');
    template.innerHTML = decoder.decode(bytes);
    return template.content;
  }

  function pageProblem(sample, t) {
    if (login.markup(sample)) return login.error(t);
    if (/\b(?:class|id|data-region)\s*=\s*["'][^"']*\b(?:errorcode|errormessage|page-error|error-message)\b/i.test(sample)) {
      return new Error(t('Moodle 返回了错误页。', 'Moodle returned an error page.'));
    }
    return null;
  }

  function contentType(response) {
    return (response.headers.get('Content-Type') ?? '').split(';', 1)[0].trim().toLowerCase();
  }

  function mediaIsHtml(type) {
    return type === 'text/html' || type === 'application/xhtml+xml';
  }

  function markupSample(bytes, type) {
    const sample = decoder.decode(bytes.subarray(0, 64 * 1024));
    return mediaIsHtml(type) || /^\s*<(?:!doctype\s+html|html|head|body|form)\b/i.test(sample)
      ? sample
      : null;
  }

  async function discardBody(response) {
    try {
      await response.body?.cancel();
    } catch {
      // A body already closed by the browser needs no cleanup.
    }
  }

  async function request(address, options) {
    const { t } = options;
    options.signal?.throwIfAborted();
    let response;
    try {
      response = await options.fetch(address.href, {
        credentials: 'same-origin',
        mode: 'same-origin',
        redirect: 'follow',
        signal: options.signal
      });
    } catch {
      options.signal?.throwIfAborted();
      throw new Error(t('请求未成功，请检查网络、当前登录状态或原链接。',
        'The request failed. Check your connection, Moodle sign-in, or the original link.'));
    }
    const finalUrl = fromSameSite(response.url || address.href, address.href, options.origin);
    if (!finalUrl || login.address(finalUrl)) {
      await discardBody(response);
      if (finalUrl) throw login.error(t);
      throw new Error(t('链接跳转到了其他网站。', 'The link redirected to another site.'));
    }
    if (!response.ok || response.status === 204 || response.status === 206) {
      if ([401, 403].includes(response.status) && mediaIsHtml(contentType(response))) {
        const body = await readBytes(response, markupLimit, options).catch(() => null);
        options.signal?.throwIfAborted();
        if (body && login.markup(decoder.decode(body.subarray(0, 64 * 1024)))) throw login.error(t);
      }
      await discardBody(response);
      throw new Error(t(`Moodle 未返回完整文件或页面（HTTP ${response.status}）。`,
        `Moodle did not return a complete file or page (HTTP ${response.status}).`));
    }
    return { response, finalUrl };
  }

  async function readBytes(response, limit, { signal, t }) {
    const capacityIssue = t('超出本次下载的剩余容量。', 'This file exceeds the remaining download capacity.');
    const expected = Number(response.headers.get('Content-Length'));
    if (expected > limit) {
      await discardBody(response);
      throw new Error(capacityIssue);
    }
    if (!response.body) return new Uint8Array();

    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        signal?.throwIfAborted();
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) {
          await reader.cancel();
          throw new Error(capacityIssue);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }

    if (chunks.length === 1) return chunks[0];
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  }

  function headerFilename(disposition) {
    const encoded = /(?:^|;)\s*filename\*\s*=\s*UTF-8'[^']*'([^;]+)/i.exec(disposition);
    if (encoded) return decodeSegment(encoded[1].trim());
    const plain = /(?:^|;)\s*filename\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]+))/i.exec(disposition);
    return plain?.[1]?.replace(/\\(["\\])/g, '$1') ?? plain?.[2]?.trim() ?? '';
  }

  function suggestedName(url, disposition, fallback, t) {
    const plugin = pluginFile(url)?.suffix.at(-1);
    const header = headerFilename(disposition).split(/[/\\]/).at(-1);
    const basename = decodeSegment(url.pathname.split('/').at(-1));
    const name = plugin || header || (basename && !/\.php$/i.test(basename) ? basename : '') || fallback || '';
    return name.replace(/[/\\]/g, '_').trim() || t('下载文件', 'Downloaded file');
  }

  function findResourceLink(document, base, origin) {
    const area = document.querySelector('#region-main, [role="main"]') ?? document;
    const selectors = [
      '.resourceworkaround a[href]',
      'object[data], embed[src], iframe[src], frame[src], video[src], audio[src], source[src], img[src]',
      'a[href]'
    ];
    for (const selector of selectors) {
      for (const element of area.querySelectorAll(selector)) {
        const value = element.getAttribute('href') ?? element.getAttribute('src') ?? element.getAttribute('data');
        const address = fromSameSite(value, base, origin);
        if (!address || address.searchParams.has('preview')) continue;
        const file = pluginFile(address);
        if (file?.component === 'mod_resource' && file.area === 'content') return address;
      }
    }
    return null;
  }

  async function receiveFile(address, item, options, allowWrapper) {
    const { t } = options;
    const { response, finalUrl } = await request(address, options);
    const type = contentType(response);
    const disposition = response.headers.get('Content-Disposition') ?? '';
    const name = suggestedName(finalUrl, disposition, item.title, t);
    const explicitHtml = /\.x?html?$/i.test(name) && (pluginFile(finalUrl) || /\battachment\b/i.test(disposition) || !allowWrapper);
    const mayBeWrapper = allowWrapper && !explicitHtml;
    const limit = mediaIsHtml(type) && mayBeWrapper ? markupLimit : options.maxBytes;
    const bytes = await readBytes(response, limit, options);
    const sample = markupSample(bytes, type);
    if (sample !== null) {
      const problem = pageProblem(sample, t);
      if (problem) throw problem;
      if (mayBeWrapper) {
        const page = parseMarkup(options.document, bytes);
        const link = findResourceLink(page, finalUrl.href, options.origin);
        if (link && link.href !== finalUrl.href) return receiveFile(link, item, options, false);
      }
      if (!explicitHtml) throw new Error(t('下载链接返回的是网页，未识别到课件文件。',
        'The download link returned a web page with no recognizable course file.'));
    }
    if (bytes.byteLength > options.maxBytes) throw new Error(t('超出本次下载的剩余容量。',
      'This file exceeds the remaining download capacity.'));
    return { path: [name], bytes };
  }

  function folderTree(root) {
    return root.matches?.(folderSelector) ? root : root.querySelector(folderSelector);
  }

  function folderDirectories(tree, entries) {
    const list = tree.matches?.('ul') ? tree : tree.querySelector(':scope > .filemanager > ul, :scope > ul');
    const root = list?.querySelector(':scope > li');
    const directories = [];
    const filePaths = new Set(entries.map(({ path }) => JSON.stringify(path)));

    // The list's top node represents the activity, which already has a ZIP directory.
    function visit(parent, path) {
      for (const child of parent.querySelectorAll(':scope > ul > li')) {
        const row = child.querySelector(':scope > .fp-filename-icon, :scope > p, :scope > a[href]');
        if (!row || row.matches('a[href]') || row.querySelector('a[href]')) continue;
        const label = row.querySelector('.fp-filename') ?? row;
        const name = label.textContent.trim();
        if (!name || /^\.{1,2}$/.test(name) || /[/\\]/.test(name)) continue;
        const parts = [...path, name];
        if (filePaths.has(JSON.stringify(parts))) continue;
        directories.push(parts);
        visit(child, parts);
      }
    }

    if (root) visit(root, []);
    return directories;
  }

  async function loadPage(address, options) {
    const { response, finalUrl } = await request(address, options);
    const body = await readBytes(response, markupLimit, options);
    const problem = pageProblem(decoder.decode(body.subarray(0, 64 * 1024)), options.t);
    if (problem) throw problem;
    return { page: parseMarkup(options.document, body), finalUrl };
  }

  function loadOriginalPage(address, options) {
    // In Moodle 4.5, the legacy TreeView omits unexpanded children from the live DOM.
    // Any inline folder in this course page can reuse a single clean copy of its HTML.
    if (!options.signal) return loadPage(address, options);
    let pages = originalPages.get(options.signal);
    if (!pages) {
      pages = new Map();
      originalPages.set(options.signal, pages);
    }
    if (!pages.has(address.href)) pages.set(address.href, loadPage(address, options));
    return pages.get(address.href);
  }

  function folderEntries(tree, base, origin, t) {
    const entries = [];
    const paths = new Set();
    const issues = [];
    let originalContext;
    for (const anchor of tree.querySelectorAll('a[href]')) {
      const address = fromSameSite(anchor.getAttribute('href'), base, origin);
      const file = address && pluginFile(address);
      if (file?.component !== 'mod_folder' || file.area !== 'content') continue;
      const [itemId, ...path] = file.suffix;
      if (!/^\d+$/.test(itemId) || !validFilePath(path)) {
        issues.push(t('文件夹内有一个无法解析的文件路径。', 'A file path in the folder could not be read.'));
        continue;
      }
      originalContext ??= file.context;
      if (file.context !== originalContext) {
        issues.push(t('忽略了文件夹树中指向另一活动的链接。', 'Skipped a folder link that points to another activity.'));
        continue;
      }
      const key = JSON.stringify(path);
      if (paths.has(key)) continue;
      paths.add(key);
      entries.push({ address, path });
    }
    if (!entries.length && !issues.length && tree.querySelector('a[href]')) {
      issues.push(t('文件夹包含当前版本未识别的下载链接。', 'The folder contains an unrecognized download link.'));
    }
    return { entries, issues };
  }

  async function collectEntries(item, entries, issues, options, loginRequired = false) {
    const files = [];
    let remaining = options.maxBytes;
    for (const { address, path } of entries) {
      if (loginRequired) break;
      try {
        const file = await receiveFile(address, item, { ...options, maxBytes: remaining }, false);
        remaining -= file.bytes.byteLength;
        files.push({ path, bytes: file.bytes });
      } catch (error) {
        options.signal?.throwIfAborted();
        issues.push(`${path.join('/')} — ${error.message}`);
        loginRequired = error.name === 'MoodleLoginRequired';
      }
    }
    return { files, issues, ...(loginRequired ? { loginRequired: true } : {}) };
  }

  async function collectFolder(item, options) {
    const { t } = options;
    const warnings = [];
    const localRoot = item.inlineRoot ?? options.document.getElementById(`module-${item.id}`);
    let base = item.inlineUrl ?? options.url;
    let tree = localRoot && folderTree(localRoot);
    let loginRequired = false;

    if (tree?.querySelector('.ygtvitem')) {
      try {
        const address = fromSameSite(base, options.url, options.origin);
        const result = address && await loadOriginalPage(address, options);
        const activity = result?.page.getElementById(`module-${item.id}`);
        const original = activity && folderTree(activity);
        if (original) {
          tree = original;
          base = result.finalUrl.href;
        } else {
          warnings.push(t('未能恢复文件树中的折叠子目录。', 'Could not recover the collapsed subfolders.'));
        }
      } catch (error) {
        options.signal?.throwIfAborted();
        loginRequired = error.name === 'MoodleLoginRequired';
        warnings.push(t(`未能恢复文件树中的折叠子目录。${error.message}`,
          `Could not recover the collapsed subfolders. ${error.message}`));
      }
    }

    if (!tree && item.url) {
      const address = fromSameSite(item.url, base, options.origin);
      if (!address) return { files: [], issues: [t('文件夹链接不属于当前 Moodle。', 'The folder link is outside this Moodle site.')] };
      const { page, finalUrl } = await loadPage(address, options);
      const activity = page.getElementById(`module-${item.id}`);
      const standalone = /\/mod\/folder\/view\.php$/.test(finalUrl.pathname);
      const root = activity ?? (standalone ? page.querySelector('#region-main, [role="main"]') ?? page : null);
      tree = root && folderTree(root);
      base = finalUrl.href;
    }

    if (!tree) return { files: [], issues: [t('未找到此 Moodle 文件夹的文件树。', 'No file tree was found for this Moodle folder.')] };
    const { entries, issues } = folderEntries(tree, base, options.origin, t);
    issues.unshift(...warnings);
    return { ...await collectEntries(item, entries, issues, options, loginRequired),
      directories: folderDirectories(tree, entries), fileCount: entries.length };
  }

  async function collectAssignment(item, options) {
    const { origin, t } = options;
    const overview = fromSameSite(item.url, options.url, origin);
    const id = String(item.id);
    const action = overview?.searchParams.get('action');
    if (item.restricted || !overview || !assignmentRoute.test(overview.pathname)
      || !/^\d+$/.test(id) || overview.searchParams.get('id') !== id || (action && action !== 'view')) {
      return { files: [], issues: [] };
    }
    overview.search = new URLSearchParams({ id });
    const { page, finalUrl } = await loadPage(overview, options);
    const finalAction = finalUrl.searchParams.get('action');
    if (finalUrl.pathname !== overview.pathname || finalUrl.searchParams.get('id') !== id || (finalAction && finalAction !== 'view')) {
      throw new Error(t('Moodle 未返回该作业的查看页。', 'Moodle did not return the overview for this assignment.'));
    }

    const entries = [];
    const issues = [];
    const seen = new Set();
    const pluginRoute = finalUrl.pathname.replace(assignmentRoute, '/pluginfile.php');
    const main = page.querySelector('#region-main, [role="main"], main') ?? page;
    const attachments = main.querySelectorAll('a[href], img[src], audio[src], video[src], source[src], iframe[src], embed[src], object[data]');
    for (const element of attachments) {
      if (element.closest('[hidden], [aria-hidden="true"]')) continue;
      const link = element.getAttribute('href') ?? element.getAttribute('src') ?? element.getAttribute('data');
      const address = fromSameSite(link, finalUrl.href, origin);
      if (!address || address.searchParams.has('preview')
        || (address.pathname !== pluginRoute && !address.pathname.startsWith(`${pluginRoute}/`))) continue;
      const file = pluginFile(address);
      if (file?.component !== 'mod_assign') continue;
      let path = file.suffix;
      if (assignmentAttachmentAreas.has(file.area) && path[0] === '0') path = path.slice(1);
      else if (file.area !== 'intro') continue;
      if (!validFilePath(path)) {
        issues.push(t('有一个作业附件的路径无法解析。', 'An assignment attachment path could not be read.'));
        continue;
      }
      const key = JSON.stringify([file.context, file.area, path]);
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push({ address, path });
    }
    return collectEntries(item, entries, issues, options);
  }

  archive.collectActivityFiles = async (item, { document, url, fetch, signal, maxBytes, t = (zh) => zh }) => {
    const current = new URL(url);
    const limit = Number.isSafeInteger(maxBytes) && maxBytes >= 0 ? maxBytes : 64 * 1024 * 1024;
    const options = { document, url: current.href, origin: current.origin, fetch, signal, maxBytes: limit, t };
    try {
      if (item.type === 'folder') return await collectFolder(item, options);
      if (item.type === 'online' && item.module === 'assign') return await collectAssignment(item, options);
      if (item.type !== 'resource' && item.type !== 'file') return { files: [], issues: [] };
      const address = fromSameSite(item.url, item.inlineUrl ?? options.url, options.origin);
      if (!address) return { files: [], issues: [t('课件链接不属于当前 Moodle，或没有可用的文件链接。',
        'The course file link is outside this Moodle site or unavailable.')] };

      if (item.type === 'resource' && /\/mod\/resource\/view\.php$/.test(address.pathname)) {
        // The resource handler can direct the current student to the main file itself.
        address.searchParams.set('redirect', '1');
      }
      const file = await receiveFile(address, item, options, item.type === 'resource');
      return { files: [file], issues: [] };
    } catch (error) {
      signal?.throwIfAborted();
      return { files: [], issues: [error.message],
        ...(error.name === 'MoodleLoginRequired' ? { loginRequired: true } : {}) };
    }
  };
})();
