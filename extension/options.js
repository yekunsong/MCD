(async () => {
  'use strict';

  const app = globalThis.MoodleCourseArchive;
  const byId = id => document.getElementById(id);
  const form = byId('preferences');
  const language = byId('language');
  const folderLayout = byId('folderLayout');
  const save = byId('save');
  const feedback = byId('feedback');
  const texts = {
    heading: 'Moodle 课程下载设置',
    languageLabel: '下载界面语言',
    auto: '自动识别',
    languageHelp: '自动模式优先使用 Moodle 页面语言，其次使用浏览器语言。',
    layoutLabel: 'ZIP 文件夹布局',
    compact: '紧凑布局',
    strict: '保留所有 Moodle 文件夹',
    layoutHelp: '紧凑布局会把只含一个同名 ZIP 的文件夹活动放平，ZIP 直接放在该课程章节下。',
    save: '保存',
    toolbarHelp: '打开浏览器的扩展菜单，把 Moodle 课程下载固定到工具栏，就能在课程页一键下载。',
  };
  const labels = Object.entries(texts).map(([id, zh]) => [byId(id), zh, byId(id).textContent]);

  function localize(preference) {
    const { code, t } = app.createLanguage(preference, navigator.language);
    for (const [element, zh, en] of labels) element.textContent = t(zh, en);
    document.documentElement.lang = code;
    document.title = byId('heading').textContent;
    return t;
  }

  const preferences = await app.readPreferences();
  language.value = preferences.language;
  folderLayout.value = preferences.folderLayout;
  let t = localize(preferences.language);
  save.disabled = false;
  form.addEventListener('change', () => { feedback.textContent = ''; });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const next = { language: language.value, folderLayout: folderLayout.value };
    save.disabled = true;
    try {
      await chrome.storage.local.set(next);
      t = localize(next.language);
      feedback.textContent = t('已保存，下次下载生效。', 'Saved. Applies to your next download.');
    } catch {
      feedback.textContent = t('未能保存，请重试。', 'Could not save settings. Try again.');
    } finally {
      save.disabled = false;
    }
  });
})();
