// Thumbnails in IndexedDB, keyed by page URL so they survive a Chrome restart.
let db;
const open = () => db ??= new Promise((ok, fail) => {
  const r = indexedDB.open('tab-overview', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('thumbs');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => fail(r.error);
});
const run = async (mode, fn) => {
  const store = (await open()).transaction('thumbs', mode).objectStore('thumbs');
  return new Promise((ok, fail) => {
    const r = fn(store);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
};
export const getThumb = url => run('readonly', s => s.get(url));
export const putThumb = (url, blob) => run('readwrite', s => s.put(blob, url));

// Delete thumbnails of pages that are no longer open anywhere.
export async function prune() {
  const tabs = await chrome.tabs.query({});
  const live = new Set(tabs.flatMap(t => [t.url, t.pendingUrl]));
  for (const url of await run('readonly', s => s.getAllKeys())) {
    if (!live.has(url)) await run('readwrite', s => s.delete(url));
  }
}
