(() => {
  'use strict';

  const app = globalThis.MoodleCourseArchive;
  const { code, t } = app.createLanguage(document.documentElement.lang, navigator.language);
  const encoder = new TextEncoder();
  const maxFileBytes = 256 * 1024 * 1024;
  const downloadable = new Set(['resource', 'folder', 'file']);
  const panelId = 'moodle-course-archive-status';
  const safeError = (error, fallback) => error instanceof Error && error.name !== 'TypeError' && error.message
    ? error.message
    : fallback;

  function safeName(value) {
    let name = String(value ?? '').toWellFormed().normalize('NFC')
      .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '_')
      .replace(/\s+/gu, ' ')
      .trim()
      .replace(/[. ]+$/u, '');
    if (/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]|conin\$|conout\$) *(?:\.|$)/iu.test(name)) name = `_${name}`;
    if (name.length > 110) {
      const dot = name.lastIndexOf('.');
      const extension = dot > 0 && name.length - dot <= 12 ? name.slice(dot) : '';
      const stem = extension ? name.slice(0, dot) : name;
      name = stem.slice(0, 95).replace(/[\uD800-\uDBFF]$/u, '').replace(/[. ]+$/u, '') + extension;
    }
    return name || t('未命名', 'Untitled');
  }

  function archiveBuilder() {
    const entries = [];
    const usedNames = new Map();
    const originalFolders = new Map();

    function allocate(parent, requestedName, file) {
      if (!usedNames.has(parent)) usedNames.set(parent, new Set());
      const names = usedNames.get(parent);
      const name = safeName(requestedName);
      const dot = file ? name.lastIndexOf('.') : -1;
      const base = dot > 0 ? name.slice(0, dot) : name;
      const extension = dot > 0 ? name.slice(dot) : '';
      let candidate = name;
      for (let index = 2; names.has(candidate.toLowerCase()) || names.has(candidate.toUpperCase()); index++) {
        candidate = `${base} (${index})${extension}`;
      }
      names.add(candidate.toLowerCase());
      names.add(candidate.toUpperCase());
      return parent + candidate;
    }

    function directory(parent, name) {
      const path = `${allocate(parent, name, false)}/`;
      entries.push({ path });
      return path;
    }

    function file(parent, name, bytes) {
      const path = allocate(parent, name, true);
      entries.push({ path, bytes });
      return path;
    }

    function folderPath(parent, segments) {
      for (const name of segments) {
        const key = JSON.stringify([parent, name]);
        if (!originalFolders.has(key)) originalFolders.set(key, directory(parent, name));
        parent = originalFolders.get(key);
      }
      return parent;
    }

    return { entries, directory, file, folderPath };
  }

  function publicLink(value) {
    try {
      const url = new URL(value);
      if (!['https:', 'http:'].includes(url.protocol)) return '';
      url.username = '';
      url.password = '';
      for (const key of [...url.searchParams.keys()]) {
        if (/^(?:sesskey|token|wstoken|access_token|signature)$/i.test(key)) url.searchParams.delete(key);
      }
      return url.href;
    } catch {
      return '';
    }
  }

  function panel() {
    document.getElementById(panelId)?.remove();
    const aside = document.createElement('aside');
    aside.id = panelId;
    aside.setAttribute('role', 'status');
    Object.assign(aside.style, {
      position: 'fixed', right: '16px', bottom: '16px', zIndex: '2147483647',
      background: '#fff', color: '#151921', border: '1px solid #526073', borderRadius: '8px',
      boxShadow: '0 4px 16px #0003', font: '14px/1.5 system-ui, sans-serif',
      maxWidth: 'min(460px, calc(100vw - 32px))', padding: '12px',
    });
    const message = document.createElement('span');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = t('取消', 'Cancel');
    button.style.marginInlineStart = '10px';
    aside.append(message, button);
    document.body.append(aside);
    return { aside, message, button };
  }

  function save(blob, name) {
    const address = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = address;
    link.download = name;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(address), 60_000);
  }

  function countActivities(section) {
    return section.items.reduce((total, item) => total + (
      item.type === 'section' ? countActivities(item.section) : Number(downloadable.has(item.type))
    ), 0);
  }

  function printable(text) {
    return String(text ?? '').replace(/[\r\n\t]+/g, ' ').trim();
  }

  function escapeHtml(value) {
    const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return String(value).replace(/[&<>"']/g, character => entities[character]);
  }

  function fileLink(path) {
    return path.split('/').map(encodeURIComponent).join('/');
  }

  function wrapIndex(title, sections, issues) {
    const caption = escapeHtml(t('章节与活动', 'Sections and activities'));
    const notes = issues.length ? `<h2>${escapeHtml(t('下载缺项或扫描提示', 'Missing files and scan notes'))}</h2><ul>${
      issues.map(issue => `<li>${escapeHtml(issue)}</li>`).join('')
    }</ul>` : '';
    return `<!doctype html>
<html lang="${code === 'zh' ? 'zh-CN' : 'en'}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>body{max-width:52rem;margin:2rem auto;padding:0 1rem;font:1rem/1.55 system-ui,sans-serif}li{margin:.35rem 0}a{overflow-wrap:anywhere}.detail{display:block;padding-left:1rem}</style>
<main><h1>${escapeHtml(title)}</h1><h2>${caption}</h2>${sections.join('\n')}${notes}</main>
</html>`;
  }

  function singleZipName(item, result) {
    if (result.files.length !== 1 || result.files[0].path.length !== 1) return '';
    const name = result.files[0].path[0];
    if (!/\.zip$/i.test(name)) return '';
    if (item.type !== 'folder') return name;
    const normalized = value => printable(value).normalize('NFC').replace(/\.zip$/i, '').toLowerCase();
    // A Folder wrapping only its identically named ZIP adds no useful level.
    return result.fileCount === 1 && !result.issues.length && !result.directories?.length
      && normalized(name) === normalized(item.title) ? name : '';
  }

  async function exportCourse(status, signal) {
    status.textContent = t('正在识别课程和章节…', 'Discovering the course and its sections…');
    const context = {
      document,
      url: location.href,
      fetch: (url, options) => fetch(url, {
        ...options,
        mode: 'same-origin',
        credentials: 'same-origin',
        signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]),
      }),
      signal,
      t,
    };

    const course = await app.discoverCourse(context);
    signal.throwIfAborted();
    const archive = archiveBuilder();
    const root = archive.directory('', course.title);
    const lines = [printable(course.title), t('章节与活动', 'Sections and activities'), ''];
    const html = ['<ol>'];
    const issues = [...course.warnings];
    const total = course.sections.reduce((sum, section) => sum + countActivities(section), 0);
    let processed = 0;
    let saved = 0;
    let remainingBytes = maxFileBytes;

    const label = (index, title) => `${String(index + 1).padStart(3, '0')} - ${title}`;
    const displayPath = (path) => path.slice(root.length);
    const htmlLink = (url, name) => `<a href="${escapeHtml(url)}">${escapeHtml(name)}</a>`;
    const detail = contents => html.push(`<span class="detail">${contents}</span>`);

    async function sectionAt(section, parent, indent, index) {
      const directory = archive.directory(parent, label(index, section.title));
      lines.push(`${indent}${printable(section.title)}  [${displayPath(directory)}]`);
      html.push(`<li><strong>${escapeHtml(section.title)}</strong><ol>`);
      for (const [activityIndex, item] of section.items.entries()) {
        signal.throwIfAborted();
        if (item.type === 'section') {
          await sectionAt(item.section, directory, `${indent}  `, activityIndex);
          continue;
        }

        const title = printable(item.title);
        lines.push(`${indent}  ${activityIndex + 1}. ${title}`);
        if (!downloadable.has(item.type)) {
          const url = publicLink(item.url);
          html.push(`<li>${url ? htmlLink(url, title) : escapeHtml(title)}`);
          if (item.text && printable(item.text) !== title) {
            lines.push(`${indent}     ${printable(item.text)}`);
            detail(escapeHtml(printable(item.text)));
          }
          if (url) {
            lines.push(`${indent}     ${url}`);
            archive.file(directory, label(activityIndex, `${title}.url`), encoder.encode(`[InternetShortcut]\r\nURL=${url}\r\n`));
          }
          if (item.restricted) {
            const note = t('此活动在 Moodle 中受到访问限制。', 'This activity has access restrictions in Moodle.');
            lines.push(`${indent}     ${note}`);
            detail(escapeHtml(note));
          }
          html.push('</li>');
          continue;
        }

        html.push(`<li>${escapeHtml(title)}`);
        processed++;
        status.textContent = t(`正在下载课件活动 ${processed}/${total} · ${title}`, `Downloading activity ${processed}/${total} · ${title}`);
        try {
          const result = await app.collectActivityFiles(item, { ...context, maxBytes: remainingBytes });
          signal.throwIfAborted();
          const subdirectories = result.directories ?? [];
          if (result.files.length || subdirectories.length) {
            const directZip = singleZipName(item, result);
            const grouped = !directZip && (item.type === 'folder' || result.files.length > 1);
            const destination = grouped ? archive.directory(directory, label(activityIndex, item.title)) : directory;
            for (const path of subdirectories) archive.folderPath(destination, path);
            for (const { path, bytes } of result.files) {
              if (bytes.byteLength > remainingBytes) {
                issues.push(`${section.title} / ${title}: ${t('超过本次 256 MiB 大小上限。', 'Exceeds the 256 MiB download limit.')}`);
                continue;
              }
              const pathInZip = grouped
                ? archive.file(archive.folderPath(destination, path.slice(0, -1)), path.at(-1), bytes)
                : archive.file(destination, directZip || label(activityIndex, path.at(-1)), bytes);
              lines.push(`${indent}     ${displayPath(pathInZip)}`);
              detail(htmlLink(fileLink(displayPath(pathInZip)), path.at(-1)));
              remainingBytes -= bytes.byteLength;
              saved++;
            }
          } else if (!result.issues.length) {
            if (item.type === 'folder') {
              const emptyFolder = archive.directory(directory, label(activityIndex, item.title));
              const note = t('（空文件夹）', ' (empty folder)');
              lines.push(`${indent}     ${displayPath(emptyFolder)}${note}`);
              detail(escapeHtml(note));
            } else {
              issues.push(`${section.title} / ${title}: ${t('未找到文件。', 'No file found.')}`);
            }
          }
          for (const issue of result.issues) issues.push(`${section.title} / ${title}: ${issue}`);
        } catch (error) {
          signal.throwIfAborted();
          issues.push(`${section.title} / ${title}: ${safeError(error, t('下载失败。', 'Download failed.'))}`);
        }
        html.push('</li>');
      }
      html.push('</ol></li>');
      lines.push('');
    }

    for (const [index, section] of course.sections.entries()) await sectionAt(section, root, '', index);
    html.push('</ol>');
    if (!course.sections.length) throw new Error(issues[0] || t('没有识别到课程章节。请打开课程首页后再试。', 'No sections found. Open the course homepage and try again.'));
    if (!saved) lines.push(t('本次未下载到课件文件。', 'No course files were downloaded.'));
    if (issues.length) lines.push('', t('下载缺项或扫描提示', 'Missing files and scan notes'), ...issues.map(issue => `- ${issue}`));

    const indexName = t('课程目录.html', 'Course index.html');
    archive.file(root, t('课程目录.txt', 'Course index.txt'), encoder.encode(`\uFEFF${lines.join('\r\n')}\r\n`));
    archive.file(root, indexName, encoder.encode(wrapIndex(course.title, html, issues)));
    status.textContent = t('正在生成 ZIP…', 'Creating the ZIP…');
    // Render the update before the synchronous ZIP directory and CRC calculation.
    await new Promise(resolve => setTimeout(resolve, 0));
    signal.throwIfAborted();
    const zip = app.createZip(archive.entries);
    save(zip, `${safeName(course.title)}${issues.length ? t('（有缺项）', ' (partial)') : ''}.zip`);
    status.textContent = issues.length
      ? t(`ZIP 已交给浏览器。已保存 ${saved} 个课件，有 ${issues.length} 项提示，详见 ${indexName}。`, `ZIP sent to your browser. ${saved} files and ${issues.length} notes. See ${indexName}.`)
      : t(`ZIP 已交给浏览器。包含 ${saved} 个课件。`, `ZIP sent to your browser with ${saved} course files.`);
  }

  if (app.running) {
    document.getElementById(panelId)?.scrollIntoView({ block: 'nearest' });
    return;
  }

  const ui = panel();
  const controller = new AbortController();
  app.running = true;
  ui.button.onclick = () => controller.abort();
  window.addEventListener('pagehide', () => controller.abort(), { once: true, signal: controller.signal });
  void exportCourse(ui.message, controller.signal).catch((error) => {
    ui.message.textContent = controller.signal.aborted
      ? t('下载已取消。', 'Download cancelled.')
      : safeError(error, t('下载未完成。请确认 Moodle 已登录，刷新课程页后重试。', 'Download did not finish. Check that you are signed in, refresh the course page and try again.'));
  }).finally(() => {
    controller.abort();
    app.running = false;
    ui.button.textContent = t('关闭', 'Close');
    ui.button.onclick = () => ui.aside.remove();
  });
})();
