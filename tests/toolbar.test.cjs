const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const extensionPath = join(__dirname, '../extension');
const source = readFileSync(join(extensionPath, 'background.js'), 'utf8');
const courseUrl = 'https://school.example/moodle/course/view.php?id=10';

function loadToolbar(inject = async () => {}, { rejectIconRule = false } = {}) {
  const handlers = {};
  const titles = new Map();
  const badges = new Map();
  const colors = new Map();
  const rules = [];
  const fallbackIcons = [];
  const requestedAssets = [];
  const listening = name => ({addListener(callback) { handlers[name] = callback; }});
  const chrome = {
    declarativeContent: {
      PageStateMatcher: class { constructor(condition) { Object.assign(this, condition); } },
      SetIcon: class { constructor(details) { Object.assign(this, details); } },
      ShowAction: class {},
      onPageChanged: {
        removeRules(ids, done) { rules.length = 0; done(); },
        getRules(ids, done) { done(rules); },
        addRules(values, done) {
          if (rejectIconRule && values[0].actions.length > 1) {
            chrome.runtime.lastError = { message: 'Icon rule unavailable' };
            done();
            delete chrome.runtime.lastError;
            return;
          }
          rules.push(...values);
          done();
        },
      },
    },
    action: {
      onClicked: listening('click'),
      async setIcon({path}) { fallbackIcons.push(path); },
      async setTitle({tabId, title}) { titles.set(tabId, title); },
      async setBadgeText({tabId, text}) { badges.set(tabId, text); },
      async setBadgeBackgroundColor({tabId, color}) { colors.set(tabId, color); },
    },
    runtime: {
      id: 'moodle-extension', onInstalled: listening('install'), onStartup: listening('startup'), onMessage: listening('message'),
      getURL: path => `chrome-extension://moodle-extension/${path}`,
    },
    tabs: {onUpdated: listening('update')},
    i18n: {getMessage: key => `message:${key}`},
    scripting: {executeScript: inject},
  };
  runInNewContext(source, {
    chrome, URL, console,
    async fetch(url) { requestedAssets.push(url); return { ok: true, async blob() {} }; },
    async createImageBitmap() { return { close() {} }; },
    OffscreenCanvas: class {
      getContext() { return { drawImage() {}, getImageData: (x, y, width, height) => ({ width, height }) }; }
    },
  });
  return {handlers, titles, badges, colors, rules, fallbackIcons, requestedAssets};
}

test('enables the button and sets its color together on matching Moodle course pages', async () => {
  const {handlers, rules, fallbackIcons, requestedAssets} = loadToolbar();
  await handlers.install();
  handlers.startup();
  assert.equal(rules.length, 1);
  assert.equal(rules[0].actions[0].constructor.name, 'ShowAction');
  assert.equal(rules[0].actions[1].constructor.name, 'SetIcon');
  assert.deepEqual(rules[0].actions[1].imageData[32], { width: 32, height: 32 });
  assert.deepEqual(requestedAssets, ['chrome-extension://moodle-extension/icon.png']);
  assert.deepEqual(fallbackIcons, []);
  assert.equal(rules[0].conditions.length, 8);
  const suffixes = new Set();
  for (const {css, pageUrl} of rules[0].conditions) {
    assert.ok(css.includes('body:not(.notloggedin)'));
    assert.equal(css.length, 2);
    suffixes.add(pageUrl.pathSuffix);
  }
  assert.deepEqual(suffixes, new Set(['/course/view.php', '/course/section.php']));
  const manifest = JSON.parse(readFileSync(join(extensionPath, 'manifest.json'), 'utf8'));
  assert.equal(manifest.action.default_state, 'disabled');
  assert.equal(manifest.action.default_icon, 'icon-inactive.png');
  assert.equal(manifest.icons[128], 'icon.png');
  assert.equal(manifest.action.default_popup, undefined);
  assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'declarativeContent', 'storage']);
  assert.equal(manifest.host_permissions, undefined);
});

test('keeps course actions available if the browser rejects the icon rule', async () => {
  const {handlers, rules, fallbackIcons} = loadToolbar(undefined, { rejectIconRule: true });
  await handlers.install();
  assert.equal(rules.length, 1);
  assert.equal(rules[0].actions.length, 1);
  assert.equal(rules[0].actions[0].constructor.name, 'ShowAction');
  assert.deepEqual(fallbackIcons, ['icon.png']);
  handlers.startup();
  assert.deepEqual(fallbackIcons, ['icon.png', 'icon.png']);
});

test('starts the export from a toolbar click and reports a localized injection failure', async () => {
  const requests = [];
  const {handlers, titles, badges} = loadToolbar(async args => {
    requests.push(args);
    throw new Error('Cannot inject');
  });
  await handlers.click({id: 4});
  assert.equal(requests.length, 1);
  assert.equal(requests[0].target.tabId, 4);
  assert.ok(requests[0].files.includes('download.js'));
  assert.equal(titles.get(4), 'message:actionStartFailed');
  assert.equal(badges.get(4), '!');
});

test('uses only status from a live top-level course document in the sending tab', () => {
  const {handlers, titles, badges, colors} = loadToolbar();
  const sender = {id: 'moodle-extension', frameId: 0, documentLifecycle: 'active', url: courseUrl, tab: {id: 7, url: courseUrl}};
  const message = {type: 'moodleExportStatus', state: 'working', title: 'Scanning course'};
  handlers.message(message, {...sender, id: 'another-extension'});
  handlers.message(message, {...sender, frameId: 1});
  handlers.message(message, {...sender, documentLifecycle: 'pending_deletion'});
  handlers.message(message, {...sender, tab: {id: 7, url: 'https://school.example/my/'}});
  handlers.message(message, {...sender, url: 'https://school.example/my/', tab: {id: 7}});
  handlers.message({...message, state: 'constructor'}, sender);
  assert.equal(titles.size, 0);
  handlers.message(message, sender);
  handlers.message({...message, state: 'partial', title: 'Some files are missing'}, {...sender, tab: {id: 9, url: courseUrl}});
  assert.equal(titles.get(7), 'Scanning course');
  assert.equal(badges.get(7), '…');
  assert.equal(titles.get(9), 'Some files are missing');
  assert.equal(badges.get(9), '!');
  assert.notEqual(colors.get(7), colors.get(9));
  handlers.update(7, {status: 'loading'});
  assert.equal(badges.get(7), '');
  assert.equal(titles.get(7), 'message:actionTitle');
  assert.equal(badges.get(9), '!');
});

test('navigation clears a pending startup and ignores its late failure', async () => {
  let rejectInjection;
  const {handlers, titles, badges} = loadToolbar(() => new Promise((resolve, reject) => { rejectInjection = reject; }));
  const click = handlers.click({id: 1});
  assert.equal(titles.get(1), 'message:actionWorking');
  handlers.update(1, {status: 'loading'});
  rejectInjection(new Error('Navigated before injection'));
  await click;
  assert.equal(titles.get(1), 'message:actionTitle');
  assert.equal(badges.get(1), '');
});
