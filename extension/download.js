(() => {
  'use strict';

  const app = globalThis.MoodleCourseArchive;
  const { code, t } = app.createLanguage(document.documentElement.lang, navigator.language);
  const encoder = new TextEncoder();
  const maxFileBytes = 256 * 1024 * 1024;
  const downloadable = new Set(['resource', 'folder', 'file']);
  const panelId = 'moodle-course-archive-status';
  const signInAgain = t('请重新登录 Moodle。', 'Sign in to Moodle again.');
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

  function updateStatus(status, state, title) {
    status.textContent = title;
    try {
      globalThis.chrome?.runtime?.sendMessage?.({ type: 'moodleExportStatus', state, title })?.catch(() => {});
    } catch {
      // When the extension reloads, the page can still finish its export.
    }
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

  function wrapIndex(title, summary, sections, warnings) {
    const caption = escapeHtml(t('章节与活动', 'Sections and activities'));
    const notes = warnings.length ? `<h2>${escapeHtml(t('扫描提示', 'Scan notes'))}</h2><ul>${
      warnings.map(warning => `<li>${escapeHtml(warning)}</li>`).join('')
    }</ul>` : '';
    return `<!doctype html>
<html lang="${code === 'zh' ? 'zh-CN' : 'en'}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>body{max-width:52rem;margin:2rem auto;padding:0 1rem;font:1rem/1.55 system-ui,sans-serif}li{margin:.35rem 0}a{overflow-wrap:anywhere}.detail{display:block;padding-left:1rem}</style>
<main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(summary)}</p><h2>${caption}</h2>${sections.join('\n')}${notes}</main>
</html>`;
  }

  function singleZipName(item, result) {
    if (result.files.length !== 1 || result.files[0].path.length !== 1) return '';
    const name = result.files[0].path[0];
    if (!/\.zip$/i.test(name)) return '';
    if (item.type !== 'folder') return name;
    const normalized = value => printable(value).normalize('NFC').replace(/\.zip$/i, '').toLowerCase();
    // A Folder wrapping only its identically named ZIP adds no useful level.
    return result.fileCount === 1 && !result.loginRequired && !result.issues.length && !result.directories?.length
      && normalized(name) === normalized(item.title) ? name : '';
  }

  async function exportCourse(status, signal) {
    updateStatus(status, 'working', t('正在识别课程和章节…', 'Discovering the course and its sections…'));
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
    const counts = { files: 0, links: 0, restricted: 0, unrecognized: 0, downloadIssues: 0 };
    const total = course.sections.reduce((sum, section) => sum + countActivities(section), 0);
    let processed = 0;
    let remainingBytes = maxFileBytes;
    let loginRequired = false;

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
        const addNote = (note) => {
          lines.push(`${indent}     ${note}`);
          detail(escapeHtml(note));
        };
        if (!downloadable.has(item.type)) {
          const url = publicLink(item.url);
          html.push(`<li>${url ? htmlLink(url, title) : escapeHtml(title)}`);
          if (item.text && printable(item.text) !== title) {
            addNote(printable(item.text));
          }
          if (url) {
            lines.push(`${indent}     ${url}`);
            archive.file(directory, label(activityIndex, `${title}.url`), encoder.encode(`[InternetShortcut]\r\nURL=${url}\r\n`));
          }
          if (item.restricted) {
            counts.restricted++;
            addNote(t('此活动在 Moodle 中受到访问限制。', 'This activity has access restrictions in Moodle.'));
          } else if (url) {
            counts.links++;
          } else if (item.type === 'online') {
            counts.unrecognized++;
            addNote(t('未识别到此活动的入口。', 'No link was recognized for this activity.'));
          }
          html.push('</li>');
          continue;
        }

        html.push(`<li>${escapeHtml(title)}`);
        const addDownloadIssue = (issue) => {
          counts.downloadIssues++;
          addNote(issue);
        };
        if (loginRequired) {
          addDownloadIssue(t('登录失效后跳过下载。', 'Download skipped after the Moodle session expired.'));
          html.push('</li>');
          continue;
        }
        if (!processed) updateStatus(status, 'working', t('正在下载课件…', 'Downloading course files…'));
        processed++;
        status.textContent = t(`正在下载课件活动 ${processed}/${total} · ${title}`, `Downloading activity ${processed}/${total} · ${title}`);
        try {
          const result = await app.collectActivityFiles(item, { ...context, maxBytes: remainingBytes });
          signal.throwIfAborted();
          loginRequired = Boolean(result.loginRequired);
          const subdirectories = result.directories ?? [];
          if (result.files.length || subdirectories.length) {
            const directZip = singleZipName(item, result);
            const grouped = !directZip && (item.type === 'folder' || result.files.length > 1);
            const destination = grouped ? archive.directory(directory, label(activityIndex, item.title)) : directory;
            for (const path of subdirectories) archive.folderPath(destination, path);
            for (const { path, bytes } of result.files) {
              if (bytes.byteLength > remainingBytes) {
                addDownloadIssue(t('超过本次 256 MiB 大小上限。', 'Exceeds the 256 MiB download limit.'));
                continue;
              }
              const pathInZip = grouped
                ? archive.file(archive.folderPath(destination, path.slice(0, -1)), path.at(-1), bytes)
                : archive.file(destination, directZip || label(activityIndex, path.at(-1)), bytes);
              lines.push(`${indent}     ${displayPath(pathInZip)}`);
              detail(htmlLink(fileLink(displayPath(pathInZip)), path.at(-1)));
              remainingBytes -= bytes.byteLength;
              counts.files++;
            }
          } else if (!result.issues.length && !loginRequired) {
            if (item.type === 'folder') {
              const emptyFolder = archive.directory(directory, label(activityIndex, item.title));
              const note = t('（空文件夹）', ' (empty folder)');
              lines.push(`${indent}     ${displayPath(emptyFolder)}${note}`);
              detail(escapeHtml(note));
            } else {
              addDownloadIssue(t('未找到文件。', 'No file found.'));
            }
          }
          for (const issue of result.issues) addDownloadIssue(issue);
          if (loginRequired && !result.issues.length) addDownloadIssue(signInAgain);
        } catch (error) {
          signal.throwIfAborted();
          loginRequired = error?.name === 'MoodleLoginRequired';
          addDownloadIssue(safeError(error, loginRequired ? signInAgain : t('下载失败。', 'Download failed.')));
        }
        html.push('</li>');
      }
      html.push('</ol></li>');
      lines.push('');
    }

    for (const [index, section] of course.sections.entries()) await sectionAt(section, root, '', index);
    html.push('</ol>');
    const warnings = course.warnings;
    if (!course.sections.length) throw new Error(warnings[0] || t('没有识别到课程章节。请打开课程首页后再试。', 'No sections found. Open the course homepage and try again.'));
    const { files, links, restricted, unrecognized, downloadIssues } = counts;
    const summary = t(
      `已归档文件 ${files} · 在线链接 ${links} · 受限活动 ${restricted} · 未识别入口 ${unrecognized} · 下载提示 ${downloadIssues} · 扫描提示 ${warnings.length}`,
      `Files in ZIP ${files} · Online links ${links} · Restricted activities ${restricted} · Unrecognized links ${unrecognized} · Download issues ${downloadIssues} · Scan notes ${warnings.length}`,
    );
    const partial = loginRequired || unrecognized > 0 || downloadIssues > 0 || warnings.length > 0;
    lines.splice(1, 0, summary, '');
    if (!files) lines.push(t('本次未下载到课件文件。', 'No course files were downloaded.'));
    if (warnings.length) lines.push('', t('扫描提示', 'Scan notes'), ...warnings.map(warning => `- ${warning}`));

    const indexName = t('课程目录.html', 'Course index.html');
    archive.file(root, t('课程目录.txt', 'Course index.txt'), encoder.encode(`\uFEFF${lines.join('\r\n')}\r\n`));
    archive.file(root, indexName, encoder.encode(wrapIndex(course.title, summary, html, warnings)));
    updateStatus(status, 'working', t('正在生成 ZIP…', 'Creating the ZIP…'));
    // Render the update before the synchronous ZIP directory and CRC calculation.
    await new Promise(resolve => setTimeout(resolve, 0));
    signal.throwIfAborted();
    const zip = app.createZip(archive.entries);
    save(zip, `${safeName(course.title)}${partial ? t('（有缺项）', ' (partial)') : ''}.zip`);
    const handedOff = t('ZIP 已交给浏览器。', 'ZIP sent to your browser.');
    const details = partial ? t(` 详情见 ${indexName}。`, ` See ${indexName}.`) : '';
    const state = loginRequired ? 'login' : partial ? 'partial' : 'ready';
    updateStatus(status, state, `${handedOff} ${summary}${details}${loginRequired ? ` ${signInAgain}` : ''}`);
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
    const state = controller.signal.aborted ? 'cancelled' : error?.name === 'MoodleLoginRequired' ? 'login' : 'error';
    const title = {
      cancelled: t('下载已取消。', 'Download cancelled.'),
      login: signInAgain,
      error: t('下载未完成。请确认 Moodle 已登录，刷新课程页后重试。', 'Download did not finish. Check that you are signed in, refresh the course page and try again.'),
    }[state];
    updateStatus(ui.message, state, state === 'cancelled' ? title : safeError(error, title));
  }).finally(() => {
    controller.abort();
    app.running = false;
    ui.button.textContent = t('关闭', 'Close');
    ui.button.onclick = () => ui.aside.remove();
  });
})();
