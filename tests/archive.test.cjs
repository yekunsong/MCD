'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const extension = path.resolve(__dirname, '../extension');
const source = name => readFileSync(path.join(extension, name), 'utf8');
const encode = value => new TextEncoder().encode(value);
const originalZip = Uint8Array.of(0x50, 0x4b, 0x03, 0x04, 0x88, 0xaf);
const zipFile = name => ({ path: [name], bytes: originalZip });

function element() {
  return {
    children: [],
    dataset: {},
    append(...children) { this.children.push(...children); },
    attachShadow() { return (this.shadow = element()); },
    remove() {},
    setAttribute() {},
  };
}

async function runDownload({ lang, browserLanguage, course, results, discoverError, rejectMessages, preferences }) {
  let blob;
  let name;
  let collectedLanguage;
  const messages = [];
  const requests = [];
  let timeout;
  const completed = new Promise((resolve, reject) => {
    timeout = setTimeout(() => reject(new Error('No final export state was sent')), 2000);
  });
  let finished;
  const finalStatus = new Promise(resolve => { finished = resolve; });
  class PageUrl extends URL {
    static createObjectURL(value) { blob = value; return 'blob:https://school.example/fixture'; }
    static revokeObjectURL() {}
  }
  const app = {
    async discoverCourse(context) {
      collectedLanguage = context.t('中文', 'English');
      if (discoverError) throw discoverError;
      return course;
    },
    async collectActivityFiles(item) {
      requests.push(item.id);
      assert.ok(results[item.id], `Unexpected download request for ${item.id}`);
      return results[item.id];
    },
  };
  const document = {
    documentElement: { lang }, body: element(), getElementById() { return null; },
    createElement(tag) {
      if (tag === 'a') return { ...element(), click() { name = this.download; } };
      return element();
    },
  };
  const context = vm.createContext({
    MoodleCourseArchive: app, document, navigator: { language: browserLanguage },
    URL: PageUrl, TextEncoder, Uint8Array, Blob, AbortController, AbortSignal,
    CSSStyleSheet: class { replaceSync() {} },
    location: { href: 'https://school.example/course/view.php?id=41' },
    window: { addEventListener() {} },
    chrome: {
      runtime: { async sendMessage(message) {
        messages.push(message);
        if (message.state !== 'working') finished();
        if (rejectMessages) throw new Error('The extension was reloaded');
      } },
      storage: { local: { async get(defaults) { return { ...defaults, ...preferences }; } } },
    },
    setTimeout: (fn, delay) => delay < 1000 ? setTimeout(fn, delay) : undefined,
  });
  try {
    for (const file of ['locale.js', 'zip.js', 'download.js']) {
      vm.runInContext(source(file), context, { filename: file });
    }
    await Promise.race([completed, finalStatus]);
    await new Promise(resolve => setImmediate(resolve));
  } finally {
    clearTimeout(timeout);
  }
  const [header, stats, note] = document.body.children[0].shadow.children;
  return {
    name, language: collectedLanguage, messages, requests, entries: blob && await readZip(blob),
    status: header.children[0].textContent, state: header.children[0].dataset.state,
    button: header.children[1].textContent,
    stats: stats.hidden ? null : Object.fromEntries(stats.children.map(group => group.children.map(cell => cell.textContent))),
    note: note.hidden ? '' : note.textContent,
  };
}

async function readZip(archive) {
  const data = Buffer.from(await archive.arrayBuffer());
  const entries = new Map();
  let offset = 0;
  while (data.readUInt32LE(offset) === 0x04034b50) {
    const size = data.readUInt32LE(offset + 18);
    const nameSize = data.readUInt16LE(offset + 26);
    const start = offset + 30 + nameSize + data.readUInt16LE(offset + 28);
    entries.set(data.toString('utf8', offset + 30, offset + 30 + nameSize), data.subarray(start, start + size));
    offset = start + size;
  }
  assert.equal(data.readUInt32LE(offset), 0x02014b50);
  return entries;
}

test('CST301-style single ZIP, Test link and Assignment attachments follow the original activity order', async () => {
  const zipActivity = { id: '1', type: 'folder', title: 'Week 1' };
  const assignment = { id: '2', type: 'online', module: 'assign', title: 'Assignment <20%>', url: 'https://school.example/mod/assign/view.php?id=2&sesskey=unused&lang=en' };
  const quiz = { id: '3', type: 'online', module: 'test', title: 'Test', url: 'https://school.example/mod/test/view.php?id=3' };
  const realFolder = { id: '4', type: 'folder', title: 'Lab' };
  const restricted = { id: '5', type: 'online', module: 'quiz', title: 'Final quiz', restricted: true };
  const course = { title: 'CST301 sample', warnings: [], sections: [
    { title: 'Week 1', items: [zipActivity, assignment, quiz, realFolder, restricted] },
  ] };
  const results = {
    '1': { files: [zipFile('Week 1.zip')], issues: [], directories: [], fileCount: 1 },
    '2': { files: [{ path: ['Handouts', 'Instructions.pdf'], bytes: encode('instructions') }], issues: [] },
    '4': { files: [{ path: ['Folder', 'note.txt'], bytes: encode('data') }], issues: [], directories: [['Folder'], ['Empty']], fileCount: 1 },
  };
  const { entries, language, status, state, stats, note, button, messages, requests } = await runDownload({ lang: 'en', browserLanguage: 'zh-CN', course, results });
  const base = 'CST301 sample/001 - Week 1/';
  assert.deepEqual(requests, ['1', '2', '4']);
  assert.equal(language, 'English');
  assert.equal(status, 'ZIP sent to your browser.');
  assert.equal(state, 'ready');
  assert.deepEqual(stats, {
    'Files in ZIP': '3', 'Online links': '2', 'Restricted activities': '1',
    'Unrecognized links': '0', 'Download issues': '0', 'Scan notes': '0',
  });
  assert.equal(note, '');
  assert.equal(button, 'Close');
  assert.deepEqual(messages.map(message => message.state), ['working', 'working', 'working', 'ready']);
  assert.equal(messages[1].title, 'Downloading course files…');
  assert.ok(messages.every(message => message.type === 'moodleExportStatus'));
  assert.deepEqual(entries.get(`${base}Week 1.zip`), Buffer.from(originalZip));
  assert.ok(![...entries.keys()].some(name => /Week 1(?: \(2\))?\.zip\//.test(name) || name.endsWith('Week 1 (2).zip')));
  assert.equal(entries.get(`${base}004 - Lab/Folder/note.txt`).toString(), 'data');
  assert.ok(entries.has(`${base}004 - Lab/Empty/`));
  assert.match(entries.get(`${base}002 - Assignment _20%_.url`).toString(), /^\[InternetShortcut\]\r\nURL=https:\/\/school\.example\/mod\/assign\/view\.php\?id=2&lang=en\r\n$/);
  assert.equal(entries.get(`${base}002 - Assignment _20%_/Handouts/Instructions.pdf`).toString(), 'instructions');
  assert.match(entries.get(`${base}003 - Test.url`).toString(), /mod\/test\/view\.php\?id=3/);
  assert.ok(![...entries.keys()].some(name => name.includes('Final quiz.url')));
  const index = entries.get('CST301 sample/Course index.html').toString();
  assert.match(index, /href="001%20-%20Week%201\/Week%201.zip"/);
  assert.match(index, /id=2&amp;lang=en">Assignment &lt;20%&gt;<\/a>[\s\S]*id=3">Test<\/a>/);
  assert.match(index, /href="001%20-%20Week%201\/002%20-%20Assignment%20_20%25_\/Handouts\/Instructions\.pdf"/);
  assert.match(index, /Final quiz[\s\S]*This activity has access restrictions/);
  assert.doesNotMatch(index, /sesskey/);
});

test('an assignment without attachments keeps only its online entry', async () => {
  const course = { title: 'Course', warnings: [], sections: [{ title: 'Topic', items: [
    { id: '1', type: 'online', module: 'assign', title: 'Assignment', url: 'https://school.example/mod/assign/view.php?id=1' },
    { id: '2', type: 'online', module: 'assign', title: 'Locked assignment', restricted: true },
  ] }] };
  const { entries, requests, state } = await runDownload({ lang: 'en', course, results: { '1': { files: [], issues: [] } } });
  assert.deepEqual(requests, ['1']);
  assert.equal(state, 'ready');
  assert.ok(entries.has('Course/001 - Topic/001 - Assignment.url'));
  assert.ok(!entries.has('Course/001 - Topic/001 - Assignment/'));
});

test('saved language and strict layout apply on the next download', async () => {
  const course = { title: 'Course', warnings: [], sections: [{ title: 'Topic', items: [
    { id: '1', type: 'folder', title: 'Topic' },
    { id: '2', type: 'resource', title: 'Handout ZIP' },
  ] }] };
  const results = {
    '1': { files: [zipFile('Topic.zip')], issues: [], fileCount: 1 },
    '2': { files: [zipFile('Handout.zip')], issues: [] },
  };
  const preferences = { language: 'en', folderLayout: 'strict' };
  const { entries, language, status } = await runDownload({ lang: 'zh', browserLanguage: 'zh-CN', course, results, preferences });
  assert.equal(language, 'English');
  assert.equal(status, 'ZIP sent to your browser.');
  assert.ok(entries.has('Course/Course index.html'));
  assert.ok(entries.has('Course/001 - Topic/001 - Topic/Topic.zip'));
  assert.ok(entries.has('Course/001 - Topic/Handout.zip'));
});

test('a partial Folder or a Folder with a distinct name keeps its activity directory', async () => {
  const course = { title: '数据课', warnings: [], sections: [{ title: '主题', items: [
    { id: '1', type: 'folder', title: '主题' },
    { id: '2', type: 'folder', title: '练习资料' },
    { id: '3', type: 'resource', title: '打包讲义' },
    { id: '4', type: 'resource', title: '长文件名' },
  ] }] };
  const results = {
    '1': { files: [zipFile('主题.zip')], issues: ['有一个文件下载失败。'], fileCount: 2 },
    '2': { files: [zipFile('附录.zip')], issues: [], fileCount: 1 },
    '3': { files: [zipFile('讲义.zip')], issues: [] },
    '4': { files: [zipFile(`${'📘'.repeat(60)}.zip`)], issues: [] },
  };
  const { entries, name, language } = await runDownload({ lang: 'zh-Hans', browserLanguage: 'en', course, results });
  assert.equal(language, '中文');
  assert.equal(name, '数据课（有缺项）.zip');
  assert.ok(entries.has('数据课/001 - 主题/001 - 主题/主题.zip'));
  assert.ok(entries.has('数据课/001 - 主题/002 - 练习资料/附录.zip'));
  assert.ok(entries.has('数据课/001 - 主题/讲义.zip'));
  assert.ok(entries.has(`数据课/001 - 主题/${'📘'.repeat(47)}.zip`));
  assert.match(entries.get('数据课/课程目录.html').toString(), /有一个文件下载失败/);
});

test('an activity with no recognized entrance is partial while ordinary text and a restricted link stay distinct', async () => {
  const course = { title: 'Course', warnings: [], sections: [{ title: 'Week 1', items: [
    { id: '1', type: 'online', title: 'Quiz 1' },
    { id: '2', type: 'online', title: 'Quiz 2', restricted: true, url: 'https://school.example/mod/quiz/view.php?id=2' },
    { id: '3', type: 'text', title: 'Study notes', text: 'Read chapter two before the quiz.' },
  ] }] };
  const { entries, name, status, state, stats, note, messages } = await runDownload({ lang: 'en', course, rejectMessages: true });
  const summary = /Files in ZIP 0 · Online links 0 · Restricted activities 1 · Unrecognized links 1 · Download issues 0 · Scan notes 0/;
  assert.equal(name, 'Course (partial).zip');
  assert.equal(status, 'ZIP sent to your browser.');
  assert.equal(state, 'partial');
  assert.equal(stats['Unrecognized links'], '1');
  assert.equal(note, 'See Course index.html.');
  assert.equal(messages.at(-1).state, 'partial');
  assert.match(messages.at(-1).title, summary);
  assert.ok(entries.has('Course/001 - Week 1/002 - Quiz 2.url'));
  for (const filename of ['Course index.html', 'Course index.txt']) {
    const index = entries.get(`Course/${filename}`).toString();
    assert.match(index, summary);
    assert.match(index, /Quiz 1[\s\S]*No link was recognized for this activity/);
    assert.match(index, /Read chapter two before the quiz/);
  }
});

test('a confirmed login expiry preserves previous files and skips remaining downloads', async () => {
  const course = { title: 'Course', warnings: ['Some sections could not be scanned.'], sections: [{ title: 'Week 1', items: [
    { id: '1', type: 'folder', title: 'Materials' },
    { id: '2', type: 'file', title: 'Next file' },
    { id: '3', type: 'online', title: 'Quiz', url: 'https://school.example/mod/quiz/view.php?id=3' },
  ] }] };
  const results = { '1': {
    files: [{ path: ['notes.txt'], bytes: encode('preserved') }],
    issues: ['A file requires you to sign in again.'],
    loginRequired: true,
  } };
  const { requests, entries, name, status, stats, note, messages } = await runDownload({ lang: 'en', course, results });
  assert.deepEqual(requests, ['1']);
  assert.equal(name, 'Course (partial).zip');
  assert.equal(status, 'ZIP sent to your browser.');
  assert.equal(stats['Download issues'], '2');
  assert.equal(stats['Scan notes'], '1');
  assert.equal(note, 'See Course index.html. Sign in to Moodle again.');
  assert.equal(messages.at(-1).state, 'login');
  assert.equal(entries.get('Course/001 - Week 1/001 - Materials/notes.txt').toString(), 'preserved');
  assert.ok(entries.has('Course/001 - Week 1/003 - Quiz.url'));
  assert.match(entries.get('Course/Course index.html').toString(), /Next file[\s\S]*skipped after the Moodle session expired/);
});

test('an expired login during discovery sends a sign-in hint without creating a ZIP', async () => {
  const discoverError = Object.assign(new Error('Login needed'), { name: 'MoodleLoginRequired' });
  const { name, status, stats, messages } = await runDownload({ lang: 'en', discoverError });
  assert.equal(name, undefined);
  assert.equal(status, 'Sign in to Moodle again.');
  assert.equal(stats, null);
  assert.deepEqual(messages.map(message => message.state), ['working', 'login']);
});
