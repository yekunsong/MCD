const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

require('../extension/locale.js');
const { createLanguage } = globalThis.MoodleCourseArchive;

test('prefers the Moodle page language over the browser language', () => {
  for (const tag of ['zh', 'zh-CN', 'zh_Hans', 'ZH_tw', 'zh-Hant-HK']) {
    const language = createLanguage(tag, 'en-US');
    assert.equal(language.code, 'zh');
    assert.equal(language.t('课程内容', 'Course contents'), '课程内容');
  }
  for (const tag of ['en', 'en-GB', 'en_us', ' EN-au ']) {
    const language = createLanguage(tag, 'zh-CN');
    assert.equal(language.code, 'en');
    assert.equal(language.t('课程内容', 'Course contents'), 'Course contents');
  }
});

test('falls back to the browser and then English for unsupported languages', () => {
  assert.equal(createLanguage('fr-CA', 'zh-SG').code, 'zh');
  assert.equal(createLanguage('', 'en-CA').code, 'en');
  assert.equal(createLanguage(undefined, 'ja').code, 'en');
  assert.equal(createLanguage(null, null).code, 'en');
});

test('provides all three manifest messages in both extension locales', () => {
  for (const locale of ['en', 'zh_CN']) {
    const file = path.join(__dirname, '../extension/_locales', locale, 'messages.json');
    const messages = JSON.parse(readFileSync(file, 'utf8'));
    for (const name of ['extensionName', 'extensionDescription', 'actionTitle']) {
      assert.ok(messages[name].message.trim());
    }
  }
});

test('the browser options entry loads and saves local preferences', async () => {
  const source = name => readFileSync(path.join(__dirname, '../extension', name), 'utf8');
  const manifest = JSON.parse(source('manifest.json'));
  assert.ok(manifest.permissions.includes('storage'));
  const html = source(manifest.options_ui.page);
  const elements = new Map([...html.matchAll(/id="([\w]+)"/g)].map(([, id]) => [id, { textContent: '' }]));
  const listeners = new Map();
  elements.get('preferences').addEventListener = (event, listener) => listeners.set(event, listener);
  let stored = { language: 'en', folderLayout: 'strict' };
  const context = vm.createContext({
    document: { documentElement: {}, getElementById: id => elements.get(id) },
    navigator: { language: 'en-US' },
    chrome: { storage: { local: {
      async get(defaults) { return { ...defaults, ...stored }; },
      async set(preferences) { stored = { ...preferences }; },
    } } },
  });
  for (const [, script] of html.matchAll(/<script src="([\w.]+)" defer>/g)) {
    await vm.runInContext(source(script), context, { filename: script });
  }
  assert.equal(elements.get('folderLayout').value, 'strict');
  assert.equal(elements.get('language').value, 'en');
  elements.get('language').value = 'zh';
  elements.get('folderLayout').value = 'compact';
  await listeners.get('submit')({ preventDefault() {} });
  assert.deepEqual(stored, { language: 'zh', folderLayout: 'compact' });
  assert.equal(elements.get('feedback').textContent, '已保存，下次下载生效。');
});
