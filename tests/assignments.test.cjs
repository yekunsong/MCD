const assert = require('node:assert/strict');
const { test } = require('node:test');
require('../extension/discover.js');
require('../extension/files.js');

const { collectActivityFiles } = globalThis.MoodleCourseArchive;
const site = 'https://moodle.example/moodle';
const overview = `${site}/mod/assign/view.php?id=42`;
const fileRoute = '/moodle/pluginfile.php';
const assignFiles = `${fileRoute}/345/mod_assign`;
const bytes = Uint8Array.of(1, 2, 3);

function collect(elements, fetch, item = {}) {
  const main = {
    querySelectorAll: () => elements.map(({ hidden, ...attributes }) => ({
      getAttribute: name => attributes[name] ?? null,
      closest: () => hidden ? {} : null,
    })),
  };
  return collectActivityFiles({ id: '42', type: 'online', module: 'assign', url: overview, ...item }, {
    url: `${site}/course/view.php?id=23`,
    document: { createElement: () => ({ content: { querySelector: () => main } }) },
    fetch,
    t: (zh, en) => en,
  });
}

function assignmentPage() {
  return new Response('<main>Assignment</main>', { headers: { 'Content-Type': 'text/html' } });
}

test('downloads only visible Moodle assignment attachments and preserves their paths', async () => {
  const brief = `${assignFiles}/introattachment/0/Handouts/Brief%20v2.pdf?forcedownload=1`;
  const chart = `${assignFiles}/intro/diagram.png`;
  const template = `${fileRoute}?file=%2F345%2Fmod_assign%2Factivityattachment%2F0%2Ftemplate.zip`;
  const links = [
    { href: brief },
    { href: `${fileRoute}?file=%2F345%2Fmod_assign%2Fintroattachment%2F0%2FHandouts%2FBrief%20v2.pdf` },
    { src: `../..${chart.slice('/moodle'.length)}` },
    { href: template },
    { href: `${assignFiles}/introattachment/0/thumbnail.png?preview=thumb` },
    { href: `${assignFiles}/introattachment/0/hidden.pdf`, hidden: true },
    { href: `${assignFiles}/introattachment/34/unsupported.pdf` },
    { href: `${fileRoute}/345/assignsubmission_file/submission_files/12/student.pdf` },
    { href: `${fileRoute}/345/assignfeedback_file/feedback_files/12/feedback.pdf` },
    { href: `https://other.example${assignFiles}/introattachment/0/external.pdf` },
    { href: `${overview}&action=editsubmission` },
  ];
  const requested = [];
  const result = await collect(links, async (url, options) => {
    requested.push(url);
    assert.equal(options.mode, 'same-origin');
    return url === overview ? assignmentPage() : new Response(bytes);
  }, { url: `${overview}&sesskey=unused&action=view` });
  assert.deepEqual(requested, [overview, ...[brief, chart, template].map(link => new URL(link, site).href)]);
  assert.deepEqual(result, {
    files: [
      { path: ['Handouts', 'Brief v2.pdf'], bytes },
      { path: ['diagram.png'], bytes },
      { path: ['template.zip'], bytes },
    ],
    issues: [],
  });
});

test('an ordinary assignment can have no attachments, and restricted or edit URLs are skipped', async () => {
  const requested = [];
  const fetch = async url => { requested.push(url); return assignmentPage(); };
  assert.deepEqual(await collect([], fetch), { files: [], issues: [] });
  assert.deepEqual(await collect([], fetch, { restricted: true }), { files: [], issues: [] });
  assert.deepEqual(await collect([], fetch, { url: `${overview}&action=editsubmission` }), { files: [], issues: [] });
  assert.deepEqual(requested, [overview]);
});

test('keeps downloaded assignment attachments and stops after a login redirect', async () => {
  const names = ['Brief.pdf', 'Missing.pdf', 'Template.pdf', 'Other.pdf'];
  const requested = [];
  const result = await collect(names.map(name => ({ href: `${assignFiles}/introattachment/0/${name}` })), async url => {
    if (url === overview) return assignmentPage();
    const name = new URL(url).pathname.split('/').at(-1);
    requested.push(name);
    if (name === 'Missing.pdf') return new Response(null, { status: 404 });
    const response = new Response(bytes);
    if (name === 'Template.pdf') Object.defineProperty(response, 'url', { value: `${site}/login/index.php` });
    return response;
  });
  assert.deepEqual(requested, names.slice(0, 3));
  assert.deepEqual(result.files, [{ path: ['Brief.pdf'], bytes }]);
  assert.match(result.issues[0], /^Missing\.pdf.*HTTP 404/);
  assert.match(result.issues[1], /^Template\.pdf.*Sign in to Moodle again/);
  assert.equal(result.loginRequired, true);
});
