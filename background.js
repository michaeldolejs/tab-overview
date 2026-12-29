import { putThumb, prune } from './store.js';

const PAGE = chrome.runtime.getURL('overview.html');
const WIDTH = 720;      // stored thumbnail width
const GAP = 550;        // Chrome allows at most 2 captures per second
const TIMEOUT = 2500;  // give up on a stuck capture
const isOverview = t => (t.url || t.pendingUrl || '').startsWith(PAGE);
const sleep = ms => new Promise(r => setTimeout(r, ms));

let queue = Promise.resolve();
let last = 0;
const capture = (windowId, retries = 2) => queue = queue.then(() => shoot(windowId)).catch(() => {
  if (retries) setTimeout(() => capture(windowId, retries - 1), 1000);
});

async function shoot(windowId) {
  const active = async () => (await chrome.tabs.query({ active: true, windowId }))[0];
  const tab = await active();
  if (!tab || tab.incognito || !/^(https?|file):/.test(tab.url || '')) return;
  await sleep(Math.max(0, last + GAP - Date.now()));
  last = Date.now();
  // Chrome sometimes never answers; without a limit that would block the queue for good.
  const data = await Promise.race([
    chrome.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 80 }),
    sleep(TIMEOUT).then(() => { throw new Error('capture timed out'); })
  ]);
  // The user may have switched meanwhile; the shot would belong to another page.
  const now = await active();
  if (now?.id !== tab.id || now.url !== tab.url) return;
  const bmp = await createImageBitmap(await (await fetch(data)).blob());
  const k = Math.min(1, WIDTH / bmp.width);
  const c = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  await putThumb(tab.url, await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 }));
  chrome.runtime.sendMessage({ thumb: tab.url }).catch(() => {});   // fails when no overview is open
}

// Moving tabs in from another window can activate one of them. The overview asks
// to stay open meanwhile and then brings itself back to the front.
let holdUntil = 0;
chrome.runtime.onMessage.addListener(({ hold }, sender, reply) => {
  if (hold === undefined) return;
  holdUntil = hold ? Date.now() + 3000 : 0;
  reply(true);
});

const timers = new Map();
function schedule(windowId, ms = 500) {
  clearTimeout(timers.get(windowId));
  timers.set(windowId, setTimeout(() => capture(windowId), ms));
}

chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
  schedule(windowId);
  // The overview closes itself once another tab is activated.
  if (Date.now() < holdUntil) return;
  for (const t of await chrome.tabs.query({ windowId })) {
    if (t.id !== tabId && isOverview(t)) chrome.tabs.remove(t.id).catch(() => {});
  }
});
chrome.tabs.onUpdated.addListener((id, info, tab) => {
  if (tab.active && (info.status === 'complete' || info.url)) schedule(tab.windowId, 900);
});
chrome.windows.onFocusChanged.addListener(id => {
  if (id !== chrome.windows.WINDOW_ID_NONE) schedule(id);
});
chrome.tabs.onRemoved.addListener((id, info) => {
  if (!info.isWindowClosing) prune().catch(() => {});
});

// Icon or shortcut: open, press again to close.
chrome.action.onClicked.addListener(async tab => {
  if (isOverview(tab)) {
    const from = Number(new URL(tab.url).searchParams.get('from'));
    await chrome.tabs.update(from, { active: true }).catch(() => {});
    await chrome.tabs.remove(tab.id).catch(() => {});
    return;
  }
  // Take a fresh shot of the current page, but don't wait forever.
  await Promise.race([capture(tab.windowId), sleep(800)]);
  await chrome.tabs.create({ windowId: tab.windowId, index: tab.index + 1, url: `${PAGE}?from=${tab.id}` });
});

// Self-update: the unpacked folder is synced by Dropbox. When its manifest has
// a different version than the running one, reload the extension from disk.
async function selfUpdate() {
  const disk = await (await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })).json();
  if (disk.version === chrome.runtime.getManifest().version) return;
  // Reloading would close an open overview; wait for the next check.
  if ((await chrome.tabs.query({})).some(isOverview)) return;
  chrome.runtime.reload();
}
let checked = 0;
function checkUpdate() {
  if (Date.now() - checked < 60000) return;
  checked = Date.now();
  selfUpdate().catch(() => {});
}
checkUpdate();
chrome.tabs.onActivated.addListener(checkUpdate);
