const assert = require('node:assert/strict');
const { test } = require('node:test');
require('../extension/discover.js');
require('../extension/files.js');

const { collectActivityFiles } = globalThis.MoodleCourseArchive;
const page = 'https://moodle.example/course/view.php?id=23';
const zipBytes = Uint8Array.of(0x50, 0x4b, 0x03, 0x04, 42);

function directory(name, children = []) {
  return { name, children };
}

function file(...path) {
  const href = `/pluginfile.php/345/mod_folder/content/0/${path.map(encodeURIComponent).join('/')}`;
  return { name: path.at(-1), href };
}

// The fixture supplies the small set of DOM methods used by Folder extraction.
// In Moodle 4.5 the filename can sit inside the anchor rather than contain it.
function folderTree(nodes, modern) {
  const anchors = [];

  function node({ name, href, children = [] }) {
    const anchor = href ? { getAttribute: () => href } : null;
    if (anchor) anchors.push(anchor);
    const label = { textContent: name, querySelector: () => null };
    const row = {
      textContent: name,
      matches: () => false,
      querySelector(selector) {
        if (selector === 'a[href]') return anchor;
        return modern ? null : label;
      },
    };
    const branches = children.map(node);
    return {
      querySelectorAll: () => branches,
      querySelector(selector) {
        if (selector.includes('.fp-filename-icon .fp-filename')) return modern ? row : label;
        return row;
      },
    };
  }

  const root = node(directory('Folder activity', nodes));
  const list = { querySelector: () => root };
  return {
    matches: (selector) => selector === 'ul' ? modern : selector.includes('.foldertree'),
    querySelectorAll: () => anchors,
    querySelector: (selector) => {
      if (selector === '.ygtvitem') return null;
      return modern ? root : list;
    },
  };
}

function collect(nodes, { modern = false, ...options } = {}) {
  return collectActivityFiles({
    id: '33',
    title: 'Week 1',
    type: 'folder',
    inlineRoot: folderTree(nodes, modern),
  }, {
    document: {},
    url: page,
    fetch: async () => new Response(zipBytes, { headers: { 'Content-Type': 'application/zip' } }),
    maxBytes: 999,
    ...options,
  });
}

test('a legacy file row adds one Week 1.zip file and no directory with that name', async () => {
  const result = await collect([file('Week 1.zip')]);
  assert.deepEqual(result, { files: [{ path: ['Week 1.zip'], bytes: zipBytes }], directories: [], issues: [], fileCount: 1 });
});

test('legacy and current folder trees keep real empty directories and nested files', async () => {
  const contents = [
    directory('Empty.zip'),
    directory('Slides', [directory('Empty'), file('Slides', 'Lecture.pdf')]),
    file('Week 1.zip'),
  ];
  for (const modern of [false, true]) {
    const result = await collect(contents, { modern });
    assert.deepEqual(result.directories, [['Empty.zip'], ['Slides'], ['Slides', 'Empty']]);
    assert.deepEqual(result.files.map(({ path }) => path), [['Slides', 'Lecture.pdf'], ['Week 1.zip']]);
    assert.equal(result.fileCount, 2);
    assert.deepEqual(result.issues, []);
  }
});

test('failed files count toward folder contents, with the selected UI language', async () => {
  const result = await collect([file('Week 1.zip'), file('Protected.pdf')], {
    t: (zh, en) => en,
    fetch: async (url) => url.endsWith('Protected.pdf')
      ? new Response(null, { status: 403 })
      : new Response(zipBytes, { headers: { 'Content-Type': 'application/zip' } }),
  });
  assert.equal(result.fileCount, 2);
  assert.deepEqual(result.files.map(({ path }) => path), [['Week 1.zip']]);
  assert.deepEqual(result.directories, []);
  assert.deepEqual(result.issues, ['Protected.pdf — Moodle did not return a complete file or page (HTTP 403).']);
  assert.equal(result.loginRequired, undefined);
});

test('login redirect stops folder requests while keeping downloaded files and known directories', async () => {
  const visited = [];
  const result = await collect([file('Week 1.zip'), directory('Slides', [file('Slides', 'Protected.pdf')]), file('Extra.pdf')], {
    fetch: async (url) => {
      const filename = new URL(url).pathname.split('/').at(-1);
      visited.push(filename);
      const response = new Response(zipBytes, { headers: { 'Content-Type': 'application/zip' } });
      if (filename === 'Protected.pdf') {
        Object.defineProperty(response, 'url', { value: 'https://moodle.example/login/index.php' });
      }
      return response;
    },
  });
  assert.deepEqual(visited, ['Week%201.zip', 'Protected.pdf']);
  assert.deepEqual(result, {
    files: [{ path: ['Week 1.zip'], bytes: zipBytes }],
    directories: [['Slides']],
    issues: ['Slides/Protected.pdf — 请重新登录 Moodle。'],
    fileCount: 3,
    loginRequired: true,
  });
});

test('Moodle login HTML prompts sign-in and ordinary inline login markup remains a file', async () => {
  const doc = { type: 'file', url: 'https://moodle.example/pluginfile.php/345/mod_resource/content/1/Demo.html' };
  const download = (html, status = 200) => collectActivityFiles(doc, {
    document: {}, url: page,
    fetch: async () => new Response(html, { status, headers: { 'Content-Type': 'text/html' } }),
    t: (zh, en) => en,
  });
  for (const status of [200, 401, 403]) {
    const sessionExpired = await download('<body id="page-login-index"><form id="login"></form></body>', status);
    assert.deepEqual(sessionExpired, { files: [], issues: ['Sign in to Moodle again.'], loginRequired: true });
  }

  const example = await download('<body><form id="login"></form></body>');
  assert.equal(example.files[0].path[0], 'Demo.html');
  assert.deepEqual(example.issues, []);
});

test('a network error or blocked cross-site redirect keeps a generic request issue', async () => {
  const result = await collect([file('Unreachable.zip')], {
    t: (zh, en) => en,
    fetch: async () => { throw new TypeError('Failed to fetch'); },
  });
  assert.equal(result.loginRequired, undefined);
  assert.match(result.issues[0], /The request failed/);
});
