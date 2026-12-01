(() => {
  'use strict';

  const archive = (globalThis.MoodleCourseArchive ??= {});
  const folderSelector = '.foldertree, [id^="folder_tree"], [data-region="folder-tree"]';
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

  function parseMarkup(document, bytes) {
    // The template stays detached so images, frames and scripts cannot load.
    const template = document.createElement('template');
    template.innerHTML = decoder.decode(bytes);
    return template.content;
  }

  function loginAddress(address) {
    return !pluginFile(address) && /\/(?:login(?:\/index\.php|\/)?|auth\/(?:saml2|oidc|cas)\/.*)$/i.test(address.pathname);
  }

  function pageProblem(sample) {
    if (/(?:\bid\s*=\s*["'](?:page-login-[^"']+|login)["']|\bname\s*=\s*["']logintoken["']|\baction\s*=\s*["'][^"']*\/login\/index\.php)/i.test(sample)) {
      return '登录可能已过期，请重新登录 Moodle。';
    }
    if (/\b(?:class|id|data-region)\s*=\s*["'][^"']*\b(?:errorcode|errormessage|page-error|error-message)\b/i.test(sample)) {
      return 'Moodle 返回了错误页。';
    }
    return '';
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
      throw new Error('请求未成功，请检查网络、当前登录状态或原链接。');
    }
    const finalUrl = fromSameSite(response.url || address.href, address.href, options.origin);
    if (!finalUrl || loginAddress(finalUrl)) {
      await discardBody(response);
      throw new Error(finalUrl ? '已返回登录页，请重新登录 Moodle。' : '链接跳转到了其他网站。');
    }
    if (!response.ok || response.status === 204 || response.status === 206) {
      await discardBody(response);
      throw new Error(`Moodle 未返回完整文件或页面（HTTP ${response.status}）。`);
    }
    return { response, finalUrl };
  }

  async function readBytes(response, limit, signal) {
    const expected = Number(response.headers.get('Content-Length'));
    if (expected > limit) {
      await discardBody(response);
      throw new Error('超出本次下载的剩余容量。');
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
          throw new Error('超出本次下载的剩余容量。');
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

  function suggestedName(url, disposition, fallback) {
    const plugin = pluginFile(url)?.suffix.at(-1);
    const header = headerFilename(disposition).split(/[/\\]/).at(-1);
    const basename = decodeSegment(url.pathname.split('/').at(-1));
    const name = plugin || header || (basename && !/\.php$/i.test(basename) ? basename : '') || fallback || '';
    return name.replace(/[/\\]/g, '_').trim() || '下载文件';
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
    const { response, finalUrl } = await request(address, options);
    const type = contentType(response);
    const disposition = response.headers.get('Content-Disposition') ?? '';
    const name = suggestedName(finalUrl, disposition, item.title);
    const explicitHtml = /\.x?html?$/i.test(name) && (pluginFile(finalUrl) || /\battachment\b/i.test(disposition) || !allowWrapper);
    const mayBeWrapper = allowWrapper && !explicitHtml;
    const limit = mediaIsHtml(type) && mayBeWrapper ? markupLimit : options.maxBytes;
    const bytes = await readBytes(response, limit, options.signal);
    const sample = markupSample(bytes, type);
    if (sample !== null) {
      const problem = pageProblem(sample);
      if (problem) throw new Error(problem);
      if (mayBeWrapper) {
        const page = parseMarkup(options.document, bytes);
        const link = findResourceLink(page, finalUrl.href, options.origin);
        if (link && link.href !== finalUrl.href) return receiveFile(link, item, options, false);
      }
      if (!explicitHtml) throw new Error('下载链接返回的是网页，未识别到课件文件。');
    }
    if (bytes.byteLength > options.maxBytes) throw new Error('超出本次下载的剩余容量。');
    return { path: [name], bytes };
  }

  function folderTree(root) {
    return root.matches?.(folderSelector) ? root : root.querySelector(folderSelector);
  }

  function folderDirectories(tree) {
    const list = tree.matches?.('ul') ? tree : tree.querySelector(':scope > .filemanager > ul, :scope > ul');
    const root = list?.querySelector(':scope > li');
    const directories = [];

    // The list's top node represents the activity, which already has a ZIP directory.
    function visit(parent, path) {
      for (const child of parent.querySelectorAll(':scope > ul > li')) {
        const label = child.querySelector(':scope > .fp-filename-icon .fp-filename, :scope > p');
        if (!label || label.querySelector('a[href]')) continue;
        const name = label.textContent.trim();
        if (!name || /^\.{1,2}$/.test(name) || /[/\\]/.test(name)) continue;
        const parts = [...path, name];
        directories.push(parts);
        visit(child, parts);
      }
    }

    if (root) visit(root, []);
    return directories;
  }

  async function loadFolderPage(address, options) {
    const { response, finalUrl } = await request(address, options);
    const body = await readBytes(response, markupLimit, options.signal);
    const problem = pageProblem(decoder.decode(body.subarray(0, 64 * 1024)));
    if (problem) throw new Error(problem);
    return { page: parseMarkup(options.document, body), finalUrl };
  }

  function loadOriginalPage(address, options) {
    // In Moodle 4.5, the legacy TreeView omits unexpanded children from the live DOM.
    // Any inline folder in this course page can reuse a single clean copy of its HTML.
    if (!options.signal) return loadFolderPage(address, options);
    let pages = originalPages.get(options.signal);
    if (!pages) {
      pages = new Map();
      originalPages.set(options.signal, pages);
    }
    if (!pages.has(address.href)) pages.set(address.href, loadFolderPage(address, options));
    return pages.get(address.href);
  }

  function folderEntries(tree, base, origin) {
    const entries = [];
    const paths = new Set();
    const issues = [];
    let originalContext;
    for (const anchor of tree.querySelectorAll('a[href]')) {
      const address = fromSameSite(anchor.getAttribute('href'), base, origin);
      const file = address && pluginFile(address);
      if (file?.component !== 'mod_folder' || file.area !== 'content') continue;
      const [itemId, ...path] = file.suffix;
      if (!/^\d+$/.test(itemId) || !path.length || path.some(part => !part || /^[.]{1,2}$/.test(part) || /[/\\]/.test(part))) {
        issues.push('文件夹内有一个无法解析的文件路径。');
        continue;
      }
      originalContext ??= file.context;
      if (file.context !== originalContext) {
        issues.push('忽略了文件夹树中指向另一活动的链接。');
        continue;
      }
      const key = JSON.stringify(path);
      if (paths.has(key)) continue;
      paths.add(key);
      entries.push({ address, path });
    }
    if (!entries.length && !issues.length && tree.querySelector('a[href]')) {
      issues.push('文件夹包含当前版本未识别的下载链接。');
    }
    return { entries, issues };
  }

  async function collectFolder(item, options) {
    const files = [];
    const warnings = [];
    const localRoot = item.inlineRoot ?? options.document.getElementById(`module-${item.id}`);
    let base = item.inlineUrl ?? options.url;
    let tree = localRoot && folderTree(localRoot);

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
          warnings.push('未能恢复文件树中的折叠子目录。');
        }
      } catch (error) {
        options.signal?.throwIfAborted();
        warnings.push(`未能恢复文件树中的折叠子目录。${error.message}`);
      }
    }

    if (!tree && item.url) {
      const address = fromSameSite(item.url, base, options.origin);
      if (!address) return { files, issues: ['文件夹链接不属于当前 Moodle。'] };
      const { page, finalUrl } = await loadFolderPage(address, options);
      const activity = page.getElementById(`module-${item.id}`);
      const standalone = /\/mod\/folder\/view\.php$/.test(finalUrl.pathname);
      const root = activity ?? (standalone ? page.querySelector('#region-main, [role="main"]') ?? page : null);
      tree = root && folderTree(root);
      base = finalUrl.href;
    }

    if (!tree) return { files, issues: ['未找到此 Moodle 文件夹的文件树。'] };
    const { entries, issues } = folderEntries(tree, base, options.origin);
    issues.unshift(...warnings);
    let remaining = options.maxBytes;
    for (const { address, path } of entries) {
      try {
        const file = await receiveFile(address, item, { ...options, maxBytes: remaining }, false);
        remaining -= file.bytes.byteLength;
        files.push({ path, bytes: file.bytes });
      } catch (error) {
        options.signal?.throwIfAborted();
        issues.push(`${path.join('/')} — ${error.message}`);
      }
    }
    return { files, issues, directories: folderDirectories(tree) };
  }

  archive.collectActivityFiles = async (item, { document, url, fetch, signal, maxBytes }) => {
    const current = new URL(url);
    const limit = Number.isSafeInteger(maxBytes) && maxBytes >= 0 ? maxBytes : 64 * 1024 * 1024;
    const options = { document, url: current.href, origin: current.origin, fetch, signal, maxBytes: limit };
    try {
      if (item.type === 'folder') return await collectFolder(item, options);
      if (item.type !== 'resource' && item.type !== 'file') return { files: [], issues: [] };
      const address = fromSameSite(item.url, item.inlineUrl ?? options.url, options.origin);
      if (!address) return { files: [], issues: ['课件链接不属于当前 Moodle，或没有可用的文件链接。'] };

      if (item.type === 'resource' && /\/mod\/resource\/view\.php$/.test(address.pathname)) {
        // The resource handler can direct the current student to the main file itself.
        address.searchParams.set('redirect', '1');
      }
      const file = await receiveFile(address, item, options, item.type === 'resource');
      return { files: [file], issues: [] };
    } catch (error) {
      signal?.throwIfAborted();
      return { files: [], issues: [error.message] };
    }
  };
})();
