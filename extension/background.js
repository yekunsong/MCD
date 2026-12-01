'use strict';

const { PageStateMatcher, ShowAction, onPageChanged } = chrome.declarativeContent;

chrome.runtime.onInstalled.addListener(async () => {
  try {
    await chrome.action.disable();
    const conditions = [];
    for (const pathSuffix of ['/course/view.php', '/course/section.php']) {
      for (const marker of [
        'body[id^="page-course-view"]',
        'body[id^="page-course-section"]',
        '.course-content',
        '[data-region="course-content"]',
      ]) {
        conditions.push(new PageStateMatcher({
          pageUrl: { schemes: ['https', 'http'], pathSuffix },
          css: [marker],
        }));
      }
    }

    onPageChanged.removeRules(['moodle-course'], () => {
      if (chrome.runtime.lastError) {
        console.error(chrome.runtime.lastError.message);
        return;
      }
      onPageChanged.addRules([{
        id: 'moodle-course',
        conditions,
        actions: [new ShowAction()],
      }], () => {
        if (chrome.runtime.lastError) console.error(chrome.runtime.lastError.message);
      });
    });
  } catch (error) {
    console.error('Moodle course detection could not be initialized.', error);
  }
});

chrome.action.onClicked.addListener(async (tab) => {
  if (typeof tab.id !== 'number') return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['locale.js', 'discover.js', 'files.js', 'zip.js', 'download.js'],
    });
  } catch {
    // The tab may have been closed or navigated during injection.
  }
});
