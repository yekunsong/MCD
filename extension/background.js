'use strict';

const { PageStateMatcher, SetIcon, ShowAction, onPageChanged } = chrome.declarativeContent;
const coursePaths = ['/course/view.php', '/course/section.php'];
const courseRuleId = 'moodle-course';
const activeIcon = 'icon.png';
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

function changeCourseRules(method, entries) {
  return new Promise((resolve, reject) => {
    onPageChanged[method](entries, () => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve();
    });
  });
}

async function courseIconAction() {
  const response = await fetch(chrome.runtime.getURL(activeIcon));
  if (!response.ok) throw new Error('Could not load the toolbar icon');
  const bitmap = await createImageBitmap(await response.blob());
  try {
    // ImageData lets the browser construct the declarative action synchronously.
    const size = 32;
    const context = new OffscreenCanvas(size, size).getContext('2d');
    context.drawImage(bitmap, 0, 0, size, size);
    return new SetIcon({ imageData: { [size]: context.getImageData(0, 0, size, size) } });
  } finally {
    bitmap.close();
  }
}

async function configureCourseRule() {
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

  const rule = { id: courseRuleId, conditions, actions: [new ShowAction()] };
  await changeCourseRules('removeRules', [courseRuleId]);
  try {
    const icon = await courseIconAction();
    await changeCourseRules('addRules', [{ ...rule, actions: [...rule.actions, icon] }]);
  } catch {
    // Preserve the download action with Chromium's native disabled styling.
    await changeCourseRules('addRules', [rule]);
    await chrome.action.setIcon({ path: activeIcon });
  }
}

chrome.runtime.onInstalled.addListener(() => configureCourseRule().catch(console.error));
chrome.runtime.onStartup.addListener(() => {
  onPageChanged.getRules([courseRuleId], (rules) => {
    if (chrome.runtime.lastError || rules[0]?.actions.length !== 1) return;
    void chrome.action.setIcon({ path: activeIcon }).catch(console.error);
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
