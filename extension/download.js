(async () => {
  'use strict';

  const app = globalThis.MoodleCourseArchive;
  const panelId = 'moodle-course-archive-status';
  if (app.running) return;
  app.running = true;
  const preferences = await app.readPreferences();
  const { code, t } = app.createLanguage(
    preferences.language === 'auto' ? document.documentElement.lang : preferences.language,
    navigator.language,
  );
  const encoder = new TextEncoder();
  const maxFileBytes = 256 * 1024 * 1024;
  const downloadable = new Set(['resource', 'folder', 'file']);
  const canReadAssignment = item => item.type === 'online' && item.module === 'assign' && Boolean(item.url) && !item.restricted;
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
    aside.lang = code;
    const shadow = aside.attachShadow({ mode: 'open' });
    const style = new CSSStyleSheet();
    style.replaceSync(`
      :host {
        --ink: #212827;
        --muted: #565e5c;
        --line: #dedfda;
        --quiet: #f5f5f2;
        --accent: #20536d;
        color-scheme: light;
        position: fixed;
        inset: auto 16px 16px auto;
        z-index: 2147483647;
        box-sizing: border-box;
        width: min(384px, calc(100vw - 32px));
        max-height: calc(100vh - 32px);
        overflow: auto;
        border: 1px solid var(--line);
        border-radius: 9px;
        background: #fff;
        color: var(--ink);
        box-shadow: 0 2px 6px #18231f12, 0 10px 26px #18231f1c;
        font: 13px/1.45 system-ui, sans-serif;
      }
      header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 15px; }
      p, dl, dd { margin: 0; }
      p { overflow-wrap: anywhere; }
      .message { display: grid; grid-template-columns: 7px minmax(0, 1fr); gap: 9px; font-weight: 600; }
      .message::before { content: ''; inline-size: 7px; block-size: 7px; margin-top: .48em;
        border-radius: 50%; background: var(--accent); }
      .message[data-state='ready']::before { background: #3d7157; }
      .message:is([data-state='partial'], [data-state='login'], [data-state='error'])::before { background: #a45d24; }
      .message[data-state='cancelled']::before { background: var(--muted); }
      button { flex: none; min-height: 30px; padding: 4px 10px; border: 1px solid var(--line);
        border-radius: 5px; background: #fff; color: var(--ink); font: inherit; cursor: pointer; }
      button:hover { background: var(--quiet); }
      button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      dl { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 18px;
        padding: 0 15px 12px; border-top: 1px solid var(--line); }
      dt, .note { color: var(--muted); font-size: 12px; }
      dd { font-weight: 600; font-variant-numeric: tabular-nums; }
      dl > :nth-child(-n+2) { padding: 10px 0 8px; border-bottom: 1px solid var(--line); }
      dl > :nth-child(-n+2) dd { font-size: 24px; line-height: 1.3; }
      dl > :nth-child(n+3) { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; padding-top: 7px; }
      .note { padding: 9px 15px; border-top: 1px solid var(--line); background: var(--quiet); }
      [hidden] { display: none; }
      @media (max-width: 350px) { dl > :nth-child(n+3) { grid-column: 1 / -1; } }
    `);
    shadow.adoptedStyleSheets = [style];
    const header = document.createElement('header');
    const message = document.createElement('p');
    message.className = 'message';
    message.setAttribute('role', 'status');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = t('取消', 'Cancel');
    header.append(message, button);
    const stats = document.createElement('dl');
    stats.hidden = true;
    const note = document.createElement('p');
    note.className = 'note';
    note.hidden = true;
    shadow.append(header, stats, note);
    document.body.append(aside);
    return { aside, message, button, stats, note };
  }

  function updateStatus(status, state, message, title = message) {
    status.dataset.state = state;
    status.textContent = message;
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
      item.type === 'section' ? countActivities(item.section) : Number(downloadable.has(item.type) || canReadAssignment(item))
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

  async function exportCourse({ message: status, stats, note }, signal) {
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
        const assignment = canReadAssignment(item);
        if (downloadable.has(item.type)) {
          html.push(`<li>${escapeHtml(title)}`);
        } else {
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
          if (!assignment) {
            html.push('</li>');
            continue;
          }
        }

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
            const directZip = assignment || (preferences.folderLayout === 'strict' && item.type === 'folder')
              ? '' : singleZipName(item, result);
            const grouped = !directZip && (assignment || item.type === 'folder' || result.files.length > 1);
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
          } else if (!assignment && !result.issues.length && !loginRequired) {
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
    const metrics = [
      [t('已归档文件', 'Files in ZIP'), files],
      [t('在线链接', 'Online links'), links],
      [t('受限活动', 'Restricted activities'), restricted],
      [t('未识别入口', 'Unrecognized links'), unrecognized],
      [t('下载提示', 'Download issues'), downloadIssues],
      [t('扫描提示', 'Scan notes'), warnings.length],
    ];
    const summary = metrics.map(([label, count]) => `${label} ${count}`).join(' · ');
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
    const details = partial ? t(`详情见 ${indexName}。`, `See ${indexName}.`) : '';
    const state = loginRequired ? 'login' : partial ? 'partial' : 'ready';
    for (const [label, count] of metrics) {
      const group = document.createElement('div');
      const term = document.createElement('dt');
      const value = document.createElement('dd');
      term.textContent = label;
      value.textContent = String(count);
      group.append(term, value);
      stats.append(group);
    }
    stats.hidden = false;
    note.textContent = [details, loginRequired ? signInAgain : ''].filter(Boolean).join(' ');
    note.hidden = !note.textContent;
    const toolbarTitle = [handedOff, summary, note.textContent].filter(Boolean).join(' ');
    updateStatus(status, state, handedOff, toolbarTitle);
  }

  const ui = panel();
  const controller = new AbortController();
  ui.button.onclick = () => controller.abort();
  window.addEventListener('pagehide', () => controller.abort(), { once: true, signal: controller.signal });
  void exportCourse(ui, controller.signal).catch((error) => {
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
