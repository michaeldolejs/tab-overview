// Groups closed with "Close and keep for later". Chrome does not let extensions
// see its own closed saved groups, so the overview keeps its own list.
const KEY = 'closedGroups';

export const closedGroups = async () => (await chrome.storage.local.get(KEY))[KEY] ?? [];
const save = list => chrome.storage.local.set({ [KEY]: list });

export async function keepGroup(group, tabs) {
  const entry = {
    id: crypto.randomUUID(),
    title: group.title || '',
    color: group.color,
    tabs: tabs.map(t => ({ url: t.url || t.pendingUrl || '', title: t.title || '' }))
  };
  await save([entry, ...await closedGroups()]);
}
export const forgetGroup = async id => save((await closedGroups()).filter(g => g.id !== id));

export async function reopenGroup(entry, windowId) {
  const ids = [];
  const failed = [];
  for (const t of entry.tabs) {
    try { ids.push((await chrome.tabs.create({ windowId, url: t.url, active: false })).id); }
    catch { failed.push(t); }
  }
  if (ids.length) {
    const groupId = await chrome.tabs.group({ tabIds: ids, createProperties: { windowId } });
    await chrome.tabGroups.update(groupId, { title: entry.title, color: entry.color });
  }
  // Pages Chrome refused to open stay in the list instead of vanishing.
  if (failed.length) {
    await save((await closedGroups()).map(g => g.id === entry.id ? { ...g, tabs: failed } : g));
    throw new Error(`Chrome could not open ${failed.length} of the pages. They stay in Closed groups.`);
  }
  await forgetGroup(entry.id);
}
