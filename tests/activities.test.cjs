const assert = require('node:assert/strict');
const test = require('node:test');

require('../extension/discover.js');

const address = 'https://example.test/moodle/course/view.php?id=8';
const sectionSelector = '[data-for="section"]:not(.courseindex-section), .course-section[id], li.section[id]';
const indexHeadingSelector = '.courseindex-section a[data-for="section_title"], .courseindex-section-title a.courseindex-link';
const anchor = (textContent, href) => ({
  textContent,
  getAttribute: (name) => name === 'href' ? href : undefined,
  cloneNode: () => ({textContent, querySelectorAll: () => []}),
});

function courseFixture({bodyLinks = [], indexLinks = [], session = true} = {}) {
  const section = {id: 'section-3', dataset: {id: '31', number: '3', sectionname: 'Week 3'}};
  section.closest = () => null;
  section.querySelector = () => null;
  section.querySelectorAll = () => [];
  const body = bodyLinks.map(([text, href]) => ({
    ...anchor(text, href),
    matches: (selector) => selector === 'a[href]',
    closest: (selector) => selector === sectionSelector ? section : null,
  }));
  const row = {
    dataset: {id: '31', number: '3'},
    classList: {contains: () => false},
    querySelectorAll: () => indexLinks.map(([id, text, href, locked = false]) => ({
      id: `course-index-cm-${id}`,
      dataset: {id: String(id)},
      classList: {contains: (name) => locked && name === 'restrictions'},
      closest: (selector) => selector === '.courseindex-section' ? row : null,
      querySelector: () => anchor(text, href),
    })),
  };
  const headingLink = {...anchor('Week 3', '#section-3'), closest: () => row};
  const main = {querySelectorAll: (selector) => selector === sectionSelector ? [section] : [section, ...body]};

  return {
    title: 'Computer Composition',
    body: {className: 'course-8'},
    querySelector: (selector) => selector.startsWith('.course-content') ? main : null,
    querySelectorAll(selector) {
      if (selector === indexHeadingSelector && indexLinks.length) return [headingLink];
      if (selector === 'a[href*="logout.php"]' && session) return [anchor('Log out', '/moodle/login/logout.php?sesskey=test')];
      return [];
    },
    createElement: () => ({content: {textContent: ''}, set innerHTML(value) { this.content.textContent = value; }}),
  };
}

test('merges Moodle page and index URLs into the ordered course state, preserving visible locked activities', async () => {
  const document = courseFixture({
    bodyLinks: [
      ['Published Assignment', '/moodle/mod/assign/view.php?id=7'],
      ['Edit or start attempt', '/moodle/mod/quiz/startattempt.php?cmid=12&sesskey=private'],
      ['Forum', '/moodle/mod/forum/view.php?id=8'],
    ],
    indexLinks: [
      [7, 'Published Assignment', '/moodle/mod/assign/view.php?id=7'],
      [12, 'Week 3 Quiz', '/moodle/mod/quiz/view.php?id=12'],
      [21, 'College Test', '/moodle/mod/test/index.php?id=21'],
      [32, 'Locked Quiz', '#module-32', true],
      [8, 'Forum', '/moodle/mod/forum/view.php?id=8'],
    ],
  });
  const state = {
    course: {id: 8, sectionlist: [31]},
    section: [{id: 31, number: 3, title: 'Week 3', cmlist: [7, 12, 32, 8, 44, 80]}],
    cm: [
      {id: 8, sectionid: 31, module: 'forum', name: 'Forum', uservisible: true, url: '/moodle/mod/forum/view.php?id=8'},
      {id: 80, sectionid: 31, module: 'quiz', name: 'Stealth Quiz', stealth: true, uservisible: true},
      {id: 44, sectionid: 31, module: 'quiz', name: 'Hidden Quiz', visible: false, uservisible: false},
      {id: 32, sectionid: 31, module: 'quiz', name: 'Locked Quiz', visible: true, uservisible: false, hascmrestrictions: true,
        url: '/moodle/mod/quiz/view.php?id=32'},
      {id: 12, sectionid: 31, module: 'quiz', name: 'Week 3 Quiz', uservisible: true},
      {id: 7, sectionid: 31, module: 'assign', name: 'Published Assignment', uservisible: true,
        url: '/moodle/mod/assign/view.php?id=7'},
    ],
  };
  const fetchCalls = [];
  const {sections, warnings} = await globalThis.MoodleCourseArchive.discoverCourse({
    document,
    url: address,
    fetch: async (url, options) => {
      fetchCalls.push([new URL(url).pathname, options.method]);
      return {ok: true, json: async () => [{data: JSON.stringify(state)}]};
    },
    t: (zh, en) => en,
  });
  assert.deepEqual(fetchCalls, [['/moodle/lib/ajax/service.php', 'POST']]);
  assert.deepEqual(warnings, []);
  const items = sections[0].items;
  assert.deepEqual(items.map(({id, module}) => [id, module]), [
    ['7', 'assign'], ['12', 'quiz'], ['21', 'test'], ['32', 'quiz'], ['8', 'forum'],
  ]);
  assert.equal(items[0].type, 'online');
  assert.equal(items[1].url, 'https://example.test/moodle/mod/quiz/view.php?id=12');
  assert.equal(items[2].url, 'https://example.test/moodle/mod/test/index.php?id=21');
  assert.equal(items[3].restricted, true);
  assert.equal(items[3].url, undefined);
});

test('fallback scan reads links published in the body or index without requesting activity pages', async () => {
  const result = await globalThis.MoodleCourseArchive.discoverCourse({
    document: courseFixture({
      bodyLinks: [['Assignment', '/moodle/mod/assign/view.php?id=7'], ['Admin', '/moodle/admin/index.php?id=2']],
      indexLinks: [[7, 'Assignment', '/moodle/mod/assign/view.php?id=7'], [14, 'Quiz', '/moodle/mod/quiz/view.php?id=14']],
      session: false,
    }),
    url: address,
    fetch: async () => { throw new Error('No request needed'); },
    t: (zh, en) => en,
  });
  assert.match(result.warnings[0], /^Could not verify/);
  assert.deepEqual(result.sections[0].items.map(({module, title}) => [module, title]), [
    ['assign', 'Assignment'], ['quiz', 'Quiz'],
  ]);
});

test('course scan distinguishes a Moodle login response from a generic course access error', async () => {
  const scan = (response) => globalThis.MoodleCourseArchive.discoverCourse({
    document: courseFixture({bodyLinks: [['Assignment', '/moodle/mod/assign/view.php?id=7']]}),
    url: address,
    fetch: async () => response,
    t: (zh, en) => en,
  });
  const moodleError = (errorcode) => ({
    ok: true,
    json: async () => [{error: true, exception: {errorcode}}],
  });
  const loginError = {name: 'MoodleLoginRequired', message: 'Sign in to Moodle again.'};

  await assert.rejects(scan(moodleError('servicerequireslogin')), loginError);
  await assert.rejects(scan({ok: true, url: 'https://example.test/moodle/login/index.php'}), loginError);
  await assert.rejects(scan(new Response('<body id="page-login-index">', {
    headers: {'Content-Type': 'text/html'}, status: 401,
  })), loginError);

  const result = await scan(moodleError('requireloginerror'));
  assert.match(result.warnings[0], /^Could not verify/);
  assert.equal(result.sections[0].items[0].title, 'Assignment');
});
