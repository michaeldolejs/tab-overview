// Small helpers shared by the thumbnail grid and the group board.
export const el = (tag, cls, ...kids) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
};
export const plain = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export const icon = (url, size) => {
  const i = el('img');
  i.alt = '';
  i.src = `/_favicon/?pageUrl=${encodeURIComponent(url)}&size=${size}`;
  return i;
};
export const tabCount = n => `${n} ${n === 1 ? 'tab' : 'tabs'}`;
