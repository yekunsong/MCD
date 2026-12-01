'use strict';

const { PageStateMatcher, ShowAction, onPageChanged } = chrome.declarativeContent;
const coursePaths = ['/course/view.php', '/course/section.php'];
const launches = new Map();
const badges = {
  working: ['…', '#1d4ed8'],
  ready: ['✓', '#166534'],
  partial: ['!', '#854d0e'],
  login: ['!', '#991b1b'],
  error: ['!', '#991b1b'],
  cancelled: ['', '#475569'],
};

function setStatus(tabId, state, title) {
  const [text, color] = badges[state];
  const updates = [
    chrome.action.setTitle({ tabId, title }),
    chrome.action.setBadgeText({ tabId, text }),
  ];
  if (text) updates.push(chrome.action.setBadgeBackgroundColor({ tabId, color }));
  // A tab can close while these updates are in flight.
  void Promise.allSettled(updates);
}

chrome.runtime.onInstalled.addListener(() => {
  const markers = [
    'body[id^="page-course-view"]',
    'body[id^="page-course-section"]',
    '.course-content',
    '[data-region="course-content"]',
  ];
  const conditions = coursePaths.flatMap(pathSuffix => markers.map(marker => new PageStateMatcher({
    pageUrl: { schemes: ['https', 'http'], pathSuffix },
    css: ['body:not(.notloggedin)', marker],
  })));

  onPageChanged.removeRules(['moodle-course'], () => {
    if (chrome.runtime.lastError) {
      console.error(chrome.runtime.lastError.message);
      return;
    }
    onPageChanged.addRules([{ id: 'moodle-course', conditions, actions: [new ShowAction()] }], () => {
      if (chrome.runtime.lastError) console.error(chrome.runtime.lastError.message);
    });
  });
});

chrome.tabs.onUpdated.addListener((tabId, changes) => {
  if (changes.status !== 'loading' && !changes.url) return;
  launches.delete(tabId);
  setStatus(tabId, 'cancelled', chrome.i18n.getMessage('actionTitle'));
});

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type !== 'moodleExportStatus' || !Object.hasOwn(badges, message.state)
    || typeof message.title !== 'string' || sender.id !== chrome.runtime.id
    || sender.frameId !== 0 || typeof sender.tab?.id !== 'number'
    || (sender.documentLifecycle && sender.documentLifecycle !== 'active')
    || sender.tab.pendingUrl || (sender.tab.url && sender.tab.url !== sender.url)) return;
  let page;
  try { page = new URL(sender.url); } catch { return; }
  if (!['http:', 'https:'].includes(page.protocol)
    || !coursePaths.some(path => page.pathname.endsWith(path))) return;
  setStatus(sender.tab.id, message.state, message.title.slice(0, 300));
});

chrome.action.onClicked.addListener(async (tab) => {
  const tabId = tab.id;
  if (typeof tabId !== 'number' || launches.has(tabId)) return;
  const launch = Symbol();
  launches.set(tabId, launch);
  setStatus(tabId, 'working', chrome.i18n.getMessage('actionWorking'));
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['locale.js', 'discover.js', 'files.js', 'zip.js', 'download.js'],
    });
  } catch {
    if (launches.get(tabId) === launch) setStatus(tabId, 'error', chrome.i18n.getMessage('actionStartFailed'));
  } finally {
    if (launches.get(tabId) === launch) launches.delete(tabId);
  }
});
