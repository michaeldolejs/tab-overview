import { getThumb, prune } from './store.js';
import { el, plain, icon, tabCount } from './ui.js';
import { createBoard } from './board.js';

const PAGE = chrome.runtime.getURL('overview.html');
const from = Number(new URLSearchParams(location.search).get('from'));
const q = document.getElementById('q');
const main = document.getElementById('main');
const count = document.getElementById('count');
const toggle = document.getElementById('groups');
const manage = document.getElementById('manage');
const notice = document.getElementById('notice');
let grouped = localStorage.getItem('grouped') !== 'false';   // remembered between openings
let managing = localStorage.getItem('managing') === 'true';
const self = await chrome.tabs.getCurrent();
// Opened next to a grouped tab, the overview can land inside that group.
if (self.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE) await chrome.tabs.ungroup(self.id).catch(() => {});
const images = new Map();   // page URL -> thumbnail object URL
let cards = [];             // visible cards in order
let selected = null;        // selected tab id

async function go(tab) {
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
  // Other window: restore the original tab here. Must come last, because
  // activating a tab in this window closes the overview.
  if (tab.windowId !== self.windowId) await leave();
  else chrome.tabs.remove(self.id).catch(() => {});
}
async function leave() {
  await chrome.tabs.update(from, { active: true }).catch(() => {});
  chrome.tabs.remove(self.id).catch(() => {});
}

function select(id, scroll) {
  selected = id;
  for (const c of cards) c.node.classList.toggle('selected', c.tab.id === id);
  if (scroll) cards.find(c => c.tab.id === id)?.node.scrollIntoView({ block: 'nearest' });
}

function makeCard(tab) {
  const url = tab.url || tab.pendingUrl || '';
  const src = images.get(url);
  let pic;
  if (src) { pic = el('img'); pic.src = src; pic.alt = ''; }
  else { pic = icon(url, 64); pic.className = 'big'; }
  const title = tab.title || url;
  const open = el('button', 'open', el('div', 'shot', pic), el('div', 'label', icon(url, 32), el('span', '', title)));
  open.title = `${title}\n${url}`;
  open.onclick = () => go(tab);
  const close = el('button', 'close');
  close.innerHTML = '<svg viewBox="0 0 10 10"><path d="M1 1l8 8M9 1L1 9"/></svg>';
  close.setAttribute('aria-label', `Close ${title}`);
  close.onclick = () => chrome.tabs.remove(tab.id);
  return { tab, node: el('div', tab.id === from ? 'card current' : 'card', open, close) };
}

function makeSection(group, nodes) {
  const grid = el('div', 'grid', ...nodes);
  if (!group) return el('section', '', grid);
  const name = el('h3', '', el('span', 'name', group.title || 'Unnamed group'), el('span', 'number', String(nodes.length)));
  const section = el('section', 'group', name, grid);
  section.dataset.color = group.color;
  return section;
}

const board = createBoard({
  self, go,
  refresh: () => refresh(),
  fail: text => { notice.textContent = text; notice.hidden = false; }
});

let version = 0;
async function render() {
  if (managing && board.busy()) return;   // the board asks for a refresh when it is done
  const mine = ++version;
  const all = (await chrome.tabs.query({})).filter(t => !(t.url || t.pendingUrl || '').startsWith(PAGE));
  await Promise.all(all.map(async t => {
    if (!t.url || images.has(t.url)) return;
    const blob = await getThumb(t.url).catch(() => null);
    if (blob && !images.has(t.url)) images.set(t.url, URL.createObjectURL(blob));
  }));
  if (mine !== version) return;   // a newer render has started

  const groups = new Map((await chrome.tabGroups.query({})).map(g => [g.id, g]));
  if (mine !== version) return;

  toggle.hidden = managing || !groups.size;
  manage.setAttribute('aria-pressed', managing);
  q.placeholder = managing ? 'Search groups and tabs' : 'Search tabs';
  toggle.setAttribute('aria-checked', grouped);

  const words = plain(q.value).split(/\s+/).filter(Boolean);

  if (managing) {
    const view = await board.draw(all, groups, words);
    if (mine !== version || board.busy()) return;
    cards = view.cards;
    main.replaceChildren(...view.out);
    count.textContent = view.summary;
    if (!cards.some(c => c.tab.id === selected)) selected = words.length ? cards[0]?.tab.id : null;
    select(selected);
    return;
  }

  const hits = all.filter(t => words.every(w => plain(`${t.title} ${t.url} ${groups.get(t.groupId)?.title ?? ''}`).includes(w)));
  // Current window first.
  const windows = [...new Set(hits.map(t => t.windowId))]
    .sort((a, b) => (b === self.windowId) - (a === self.windowId) || a - b);
  const many = new Set(all.map(t => t.windowId)).size > 1;

  cards = [];
  const out = [];
  for (const w of windows) {
    const group = hits.filter(t => t.windowId === w).map(makeCard);
    cards.push(...group);
    if (many) out.push(el('h2', '', `${w === self.windowId ? 'This window' : 'Other window'}, ${tabCount(group.length)}`));
    if (!grouped) {
      out.push(makeSection(null, group.map(c => c.node)));
      continue;
    }
    // Same order as the tab strip: a new section starts wherever the group changes.
    for (let i = 0; i < group.length;) {
      const id = group[i].tab.groupId;
      const start = i;
      while (i < group.length && group[i].tab.groupId === id) i++;
      const nodes = group.slice(start, i).map(c => c.node);
      out.push(makeSection(groups.get(id), nodes));
    }
  }
  if (!hits.length) out.push(el('p', 'empty', 'No tabs match your search.'));
  main.replaceChildren(...out);
  count.textContent = tabCount(hits.length);
  if (!cards.some(c => c.tab.id === selected)) {
    selected = words.length ? cards[0]?.tab.id : cards.find(c => c.tab.id === from)?.tab.id;
  }
  select(selected);
}

// Arrows follow the actual card positions, so they work across windows too.
function move(key) {
  const i = cards.findIndex(c => c.tab.id === selected);
  if (i < 0) return cards[0] && select(cards[0].tab.id, true);
  let next;
  if (key === 'ArrowLeft') next = cards[i - 1];
  else if (key === 'ArrowRight') next = cards[i + 1];
  else {
    const dir = key === 'ArrowDown' ? 1 : -1;
    const at = c => c.node.getBoundingClientRect();
    const me = at(cards[i]);
    next = cards.filter(c => (at(c).top - me.top) * dir > 1).sort((a, b) =>
      Math.abs(at(a).top - me.top) - Math.abs(at(b).top - me.top) ||
      Math.abs(at(a).left - me.left) - Math.abs(at(b).left - me.left))[0];
  }
  if (next) select(next.tab.id, true);
}

toggle.addEventListener('click', () => {
  grouped = !grouped;
  localStorage.setItem('grouped', grouped);
  render();
  q.focus();
});
manage.addEventListener('click', () => {
  managing = !managing;
  localStorage.setItem('managing', managing);
  selected = null;
  notice.hidden = true;
  render();
  q.focus();
});
q.addEventListener('input', () => { selected = null; render(); });
addEventListener('keydown', e => {
  if (e.isComposing || document.querySelector(':popover-open')) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    if (q.value) { q.value = ''; selected = null; render(); } else leave();
  } else if (e.key.startsWith('Arrow') && !e.metaKey && !e.altKey && !e.shiftKey) {
    if (q.value && document.activeElement === q && /Left|Right/.test(e.key)) return;
    e.preventDefault();
    move(e.key);
  } else if (e.key === 'Enter' && !e.target.closest('button')) {
    const c = cards.find(c => c.tab.id === selected);
    if (c) go(c.tab);
  } else if (e.key.length === 1 && e.key !== ' ' && !e.metaKey && !e.ctrlKey) q.focus();
});

let timer;
const refresh = () => { clearTimeout(timer); timer = setTimeout(render, 80); };
for (const ev of ['onCreated', 'onRemoved', 'onMoved', 'onAttached']) chrome.tabs[ev].addListener(refresh);
for (const ev of ['onCreated', 'onUpdated', 'onRemoved', 'onMoved']) chrome.tabGroups[ev].addListener(refresh);
chrome.storage.onChanged.addListener(refresh);
chrome.tabs.onUpdated.addListener((id, info) => { if (info.title || info.url || info.favIconUrl || info.groupId !== undefined) refresh(); });

// A thumbnail was (re)captured while the overview is open.
chrome.runtime.onMessage.addListener(({ thumb }) => {
  if (!thumb) return;
  if (images.has(thumb)) URL.revokeObjectURL(images.get(thumb));
  images.delete(thumb);
  refresh();
});

await render();
prune().catch(() => {});
