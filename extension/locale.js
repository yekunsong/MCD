(() => {
  'use strict';

  const archive = globalThis.MoodleCourseArchive ??= {};

  function supportedLanguage(value) {
    if (typeof value !== 'string') return undefined;
    const code = value.trim().toLowerCase().split(/[-_]/, 1)[0];
    return code === 'en' || code === 'zh' ? code : undefined;
  }

  archive.createLanguage = (pageLanguage, browserLanguage) => {
    const code = supportedLanguage(pageLanguage) ?? supportedLanguage(browserLanguage) ?? 'en';
    return { code, t: (zh, en) => code === 'zh' ? zh : en };
  };

  archive.readPreferences = async () => {
    const defaults = { language: 'auto', folderLayout: 'compact' };
    try {
      const stored = await chrome.storage.local.get(defaults);
      return {
        language: supportedLanguage(stored.language) ?? defaults.language,
        folderLayout: stored.folderLayout === 'strict' ? 'strict' : defaults.folderLayout,
      };
    } catch {
      return defaults;
    }
  };
})();
