(() => {
  'use strict';

  const app = globalThis.MoodleCourseArchive;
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
      name = Array.from(name).slice(0, 95).join('').replace(/[. ]+$/u, '') + extension;
    }
    return name || '未命名';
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
    button.textContent = '取消';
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

  async function exportCourse(status, signal) {
    status.textContent = '正在识别课程和章节…';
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
    };

    const course = await app.discoverCourse(context);
    signal.throwIfAborted();
    const archive = archiveBuilder();
    const root = archive.directory('', course.title);
    const lines = [printable(course.title), '章节与活动', ''];
    const issues = [...course.warnings];
    const total = course.sections.reduce((sum, section) => sum + countActivities(section), 0);
    let processed = 0;
    let saved = 0;
    let remainingBytes = maxFileBytes;

    const label = (index, title) => `${String(index + 1).padStart(3, '0')} - ${title}`;
    const displayPath = (path) => path.slice(root.length);

    async function sectionAt(section, parent, indent, index) {
      const directory = archive.directory(parent, label(index, section.title));
      lines.push(`${indent}${printable(section.title)}  [${displayPath(directory)}]`);
      for (const [activityIndex, item] of section.items.entries()) {
        signal.throwIfAborted();
        if (item.type === 'section') {
          await sectionAt(item.section, directory, `${indent}  `, activityIndex);
          continue;
        }

        const title = printable(item.title);
        lines.push(`${indent}  ${activityIndex + 1}. ${title}`);
        if (!downloadable.has(item.type)) {
          if (item.text && printable(item.text) !== title) lines.push(`${indent}     ${printable(item.text)}`);
          const url = publicLink(item.url);
          if (url) lines.push(`${indent}     ${url}`);
          continue;
        }

        status.textContent = `正在下载课件活动 ${++processed}/${total} · ${title}`;
        try {
          const result = await app.collectActivityFiles(item, { ...context, maxBytes: remainingBytes });
          signal.throwIfAborted();
          const subdirectories = result.directories ?? [];
          if (result.files.length || subdirectories.length) {
            const grouped = item.type === 'folder' || result.files.length > 1;
            const destination = grouped ? archive.directory(directory, label(activityIndex, item.title)) : directory;
            for (const path of subdirectories) archive.folderPath(destination, path);
            for (const { path, bytes } of result.files) {
              if (bytes.byteLength > remainingBytes) {
                issues.push(`${section.title} / ${title}：超过本次 256 MiB 大小上限。`);
                continue;
              }
              const pathInZip = grouped
                ? archive.file(archive.folderPath(destination, path.slice(0, -1)), path.at(-1), bytes)
                : archive.file(destination, label(activityIndex, path.at(-1)), bytes);
              lines.push(`${indent}     ${displayPath(pathInZip)}`);
              remainingBytes -= bytes.byteLength;
              saved++;
            }
          } else if (!result.issues.length) {
            if (item.type === 'folder') {
              const emptyFolder = archive.directory(directory, label(activityIndex, item.title));
              lines.push(`${indent}     ${displayPath(emptyFolder)}（空文件夹）`);
            } else {
              issues.push(`${section.title} / ${title}：未找到文件。`);
            }
          }
          for (const issue of result.issues) issues.push(`${section.title} / ${title}：${issue}`);
        } catch (error) {
          signal.throwIfAborted();
          issues.push(`${section.title} / ${title}：${safeError(error, '下载失败。')}`);
        }
      }
      lines.push('');
    }

    for (const [index, section] of course.sections.entries()) await sectionAt(section, root, '', index);
    if (!course.sections.length) throw new Error(issues[0] || '没有识别到课程章节。请打开课程首页后再试。');
    if (!saved) lines.push('本次未下载到课件文件。');
    if (issues.length) lines.push('', '下载缺项或扫描提示', ...issues.map(issue => `- ${issue}`));

    const report = new TextEncoder().encode(`\uFEFF${lines.join('\r\n')}\r\n`);
    archive.file(root, '课程目录.txt', report);
    status.textContent = '正在生成 ZIP…';
    // Render the update before the synchronous ZIP directory and CRC calculation.
    await new Promise(resolve => setTimeout(resolve, 0));
    signal.throwIfAborted();
    const zip = app.createZip(archive.entries);
    save(zip, `${safeName(course.title)}${issues.length ? '（有缺项）' : ''}.zip`);
    status.textContent = issues.length
      ? `ZIP 已交给浏览器。已保存 ${saved} 个课件，有 ${issues.length} 项提示，详见课程目录.txt。`
      : `ZIP 已交给浏览器。包含 ${saved} 个课件。`;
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
      ? '下载已取消。'
      : safeError(error, '下载未完成。请确认 Moodle 已登录，刷新课程页后重试。');
  }).finally(() => {
    controller.abort();
    app.running = false;
    ui.button.textContent = '关闭';
    ui.button.onclick = () => ui.aside.remove();
  });
})();
