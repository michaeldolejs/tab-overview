// The Manage groups view: every tab group as a compact card.
import { el, plain, icon, tabCount } from './ui.js';
import { closedGroups, keepGroup, forgetGroup, reopenGroup } from './closed.js';

const COLORS = ['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange'];
const NONE = chrome.tabGroups.TAB_GROUP_ID_NONE;
const urlOf = t => t.url || t.pendingUrl || '';

export function createBoard({ self, go, refresh, fail }) {
  const picked = new Set();   // tab ids picked with Cmd-click, dragged together
  let drag = null;            // { tabs: [id] } or { group }
  let menuOpen = false;

  const menu = el('div', 'menu');
  menu.popover = 'auto';
  menu.addEventListener('toggle', e => {
    menuOpen = e.newState === 'open';
    if (!menuOpen) refresh();
  });
  document.body.append(menu);

  // Runs a Chrome call, shows a failure and redraws either way.
  const act = async fn => {
    try { await fn(); } catch (e) { fail(e.message); }
    refresh();
  };

  // Same for moves between windows, which must not close the overview.
  const move = fn => act(async () => {
    await chrome.runtime.sendMessage({ hold: true });
    try { await fn(); } finally {
      await chrome.tabs.update(self.id, { active: true });
      await chrome.runtime.sendMessage({ hold: false });
    }
  });

  function openMenu(button, ...items) {
    menu.replaceChildren(...items);
    menu.showPopover();
    const b = button.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(b.left, innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(b.bottom + 4, innerHeight - menu.offsetHeight - 8))}px`;
    (menu.querySelector('[aria-pressed=true]') ?? menu.querySelector('button'))?.focus();
  }
  const item = (text, fn, run = act) => {
    const b = el('button', 'item', text);
    b.onclick = () => { menu.hidePopover(); run(fn); };
    return b;
  };
  const colorPicker = group => el('div', 'swatches', ...COLORS.map(color => {
    const b = el('button', 'swatch');
    b.dataset.color = color;
    b.title = color;
    b.setAttribute('aria-label', color);
    b.setAttribute('aria-pressed', color === group.color);
    b.onclick = () => { menu.hidePopover(); act(() => chrome.tabGroups.update(group.id, { color })); };
    return b;
  }));

  // Drop target; `accepts` decides what may land here, `drop` does the move.
  function droppable(node, accepts, drop) {
    const ok = () => drag && accepts(drag);
    node.addEventListener('dragover', e => {
      if (!ok()) return;
      e.preventDefault();
      node.classList.add('over');
    });
    node.addEventListener('dragleave', e => { if (!node.contains(e.relatedTarget)) node.classList.remove('over'); });
    node.addEventListener('drop', e => {
      node.classList.remove('over');
      if (!ok()) return;
      e.preventDefault();
      const what = drag;
      drag = null;
      picked.clear();
      move(() => drop(what));
    });
    return node;
  }
  function draggable(node, what) {
    node.draggable = true;
    node.addEventListener('dragstart', e => {
      drag = what();
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', '');
    });
    node.addEventListener('dragend', () => { drag = null; refresh(); });
  }

  function makeRow(tab) {
    const title = tab.title || urlOf(tab);
    const open = el('button', 'row-open', icon(urlOf(tab), 32), el('span', '', title));
    open.title = `${title}\n${urlOf(tab)}`;
    const close = el('button', 'row-close', '×');
    close.setAttribute('aria-label', `Close ${title}`);
    close.onclick = () => act(() => chrome.tabs.remove(tab.id));
    const node = el('div', picked.has(tab.id) ? 'row picked' : 'row', open, close);
    open.onclick = e => {
      if (!e.metaKey && !e.ctrlKey) return go(tab);
      if (!picked.delete(tab.id)) picked.add(tab.id);
      node.classList.toggle('picked', picked.has(tab.id));
    };
    draggable(node, () => ({ tabs: picked.has(tab.id) ? [...picked] : [tab.id] }));
    return { tab, node };
  }

  function nameField(group) {
    const input = el('input', 'rename');
    input.value = group.title || '';
    input.placeholder = 'Unnamed group';
    input.setAttribute('aria-label', 'Group name');
    input.spellcheck = false;
    input.addEventListener('change', () => act(() => chrome.tabGroups.update(group.id, { title: input.value.trim() })));
    input.addEventListener('blur', refresh);
    input.addEventListener('keydown', e => {
      if (e.isComposing) return;
      e.stopPropagation();   // the page has its own shortcuts
      if (e.key === 'Escape') { e.preventDefault(); input.value = group.title || ''; }
      if (e.key === 'Enter' || e.key === 'Escape') input.blur();
    });
    return input;
  }

  // Dragging down lands after the target group, dragging up lands before it.
  async function moveGroup(group, target) {
    const tabs = await chrome.tabs.query({});
    const own = tabs.filter(t => t.groupId === group.id);
    const at = tabs.filter(t => t.groupId === target.id).map(t => t.index);
    if (!own.length || !at.length) return;
    const down = group.windowId === target.windowId && own[0].index < at[0];
    await chrome.tabGroups.move(group.id, {
      windowId: target.windowId,
      index: down ? Math.max(...at) - own.length + 1 : Math.min(...at)
    });
  }

  function groupCard(group, rows, tabs) {
    const color = el('button', 'dot');
    color.title = 'Change color';
    color.setAttribute('aria-label', 'Change color');
    color.onclick = () => openMenu(color, colorPicker(group));

    const more = el('button', 'more', '⋯');
    more.title = 'Group actions';
    more.setAttribute('aria-label', 'Group actions');
    const ids = tabs.map(t => t.id);
    more.onclick = () => openMenu(more,
      ...(tabs[0].incognito ? [] : [item('Close and keep for later', async () => {
        await keepGroup(group, tabs);   // stored first, so a failure loses nothing
        await chrome.tabs.remove(ids);
      })]),
      item(group.collapsed ? 'Expand in tab strip' : 'Collapse in tab strip',
        () => chrome.tabGroups.update(group.id, { collapsed: !group.collapsed })),
      ...(group.windowId === self.windowId || tabs[0].incognito !== self.incognito ? [] : [item('Move to this window',
        () => chrome.tabGroups.move(group.id, { windowId: self.windowId, index: -1 }), move)]),
      item('Ungroup tabs', () => chrome.tabs.ungroup(ids)),
      item(`Close ${tabCount(ids.length)}`, () => chrome.tabs.remove(ids)));

    const grip = el('span', 'grip', '⠿');
    grip.title = 'Drag to reorder';
    draggable(grip, () => ({ group }));
    const head = el('div', 'head', grip, color, nameField(group), el('span', 'number', String(tabs.length)), more);
    const node = el('div', 'board-card', head, el('div', 'rows', ...rows));
    if (group.windowId !== self.windowId) head.after(el('div', 'where', 'Other window'));
    node.dataset.color = group.color;
    return droppable(node, d => d.tabs || d.group.id !== group.id,
      d => d.tabs ? chrome.tabs.group({ groupId: group.id, tabIds: d.tabs }) : moveGroup(d.group, group));
  }

  function closedCard(entry) {
    const open = el('button', 'item', 'Open');
    open.onclick = () => { open.disabled = true; act(() => reopenGroup(entry, self.windowId)); };
    const remove = el('button', 'item', 'Delete');
    remove.onclick = () => {
      // Second click confirms: a deleted entry cannot be brought back.
      if (remove.dataset.sure) return act(() => forgetGroup(entry.id));
      remove.dataset.sure = '1';
      remove.textContent = 'Delete for good?';
    };
    const rows = entry.tabs.map(t => {
      const row = el('div', 'row', el('div', 'row-open', icon(t.url, 32), el('span', '', t.title || t.url)));
      row.title = t.url;
      return row;
    });
    const node = el('div', 'board-card closed',
      el('div', 'head', el('span', 'dot'), el('span', 'closed-name', entry.title || 'Unnamed group'), el('span', 'number', String(rows.length))),
      el('div', 'rows', ...rows), el('div', 'actions', open, remove));
    node.dataset.color = entry.color;
    return node;
  }

  return {
    // Redrawing now would throw away what the user is doing.
    busy: () => menuOpen || !!drag || !!document.activeElement?.closest?.('.rename'),

    async draw(all, groups, words) {
      const closed = await closedGroups();
      for (const id of picked) if (!all.some(t => t.id === id)) picked.delete(id);
      const match = s => words.every(w => plain(s).includes(w));
      const cards = [];
      const nodes = [];

      const byStrip = [...all].sort((a, b) =>
        (b.windowId === self.windowId) - (a.windowId === self.windowId) || a.windowId - b.windowId || a.index - b.index);
      const rowsFor = (tabs, title) => {
        const rows = tabs.filter(t => match(`${t.title} ${urlOf(t)} ${title}`)).map(makeRow);
        cards.push(...rows);
        return rows.map(r => r.node);
      };
      for (const id of new Set(byStrip.map(t => t.groupId))) {
        const group = groups.get(id);
        if (!group) continue;
        const tabs = byStrip.filter(t => t.groupId === id);
        const rows = rowsFor(tabs, group.title || '');
        if (rows.length) nodes.push(groupCard(group, rows, tabs));
      }

      const loose = byStrip.filter(t => !groups.has(t.groupId));
      const rows = rowsFor(loose, '');
      if (rows.length || !words.length) {
        nodes.push(droppable(el('div', 'board-card loose',
          el('div', 'head', el('span', 'closed-name', 'Not in a group'), el('span', 'number', String(loose.length))),
          el('div', 'rows', ...rows)), d => d.tabs, d => chrome.tabs.ungroup(d.tabs)));
      }
      if (!words.length) {
        nodes.push(droppable(el('div', 'board-card new', 'Drop tabs here to make a new group'), d => d.tabs, async d => {
          const { windowId } = await chrome.tabs.get(d.tabs[0]);
          await chrome.tabs.group({ tabIds: d.tabs, createProperties: { windowId } });
        }));
      }

      const out = nodes.length ? [el('div', 'board', ...nodes)] : [];
      const kept = closed.filter(g => match(`${g.title} ${g.tabs.map(t => `${t.title} ${t.url}`).join(' ')}`));
      if (kept.length) out.push(el('h2', '', 'Closed groups'), el('div', 'board', ...kept.map(closedCard)));
      if (!out.length) out.push(el('p', 'empty', 'No groups or tabs match your search.'));
      const open = new Set(all.map(t => t.groupId).filter(id => id !== NONE)).size;
      return { out, cards, summary: `${open} open${closed.length ? `, ${closed.length} closed` : ''}` };
    }
  };
}
