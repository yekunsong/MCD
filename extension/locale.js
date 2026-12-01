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
})();
