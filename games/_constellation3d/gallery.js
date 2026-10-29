// Constellation 3D map gallery: the whole library as a grid of previews you can filter, look at larger, and open.
// One component for three pages (library.html, the game's "Maps", the mapmaker's "library"); each page says what a card's
// buttons do. The data is the library bundle (library/library.js, which works opened from a file); served over http it
// falls back to library/catalogue.json.
//
//   Gallery.data()                        -> Promise<{ catalogue, maps }>  maps is null in the fallback
//   Gallery.mount(host, { library, compact, view, actions })   -> { render, destroy }
//       actions(entry) -> [{ label, href, target, download, onClick, title }]    what a card's buttons do
//       compact: only view, sort and search (the game's overlay); otherwise also min score, licence, tag
//   Gallery.featured(entry)               the maps worth starting with (see below)
//   Gallery.downloadMap(library, id)      saves a map file (the same bytes as library/maps/<id>.json)
//
// "Featured" = scores 75 or more and is not a test asset (Khronos tag "testing", or "test" in the model's name: flat quads,
// cubes, material grids). The
// score is ASSERTED, not measured against play (see mapgen.js QUALITY), so "featured" is a starting point, not a verdict:
// the view selector has "all".
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Gallery = factory();
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';
const FEATURED_MIN = 75;
const featured = e => e.score >= FEATURED_MIN && !((e.model && e.model.tags) || []).includes('testing') && !/test/i.test((e.model && e.model.name) || e.name);

// Style: structure only, at zero specificity (:where), so any page can restyle it by setting the --gal-* variables.
const CSS = `
:where(.gal) { --gal-ink: #f2f2f2; --gal-quiet: #9c9c9c; --gal-rule: #2e2e2e; --gal-strong: #8c8c8c; --gal-ground: #0b0b0b; --gal-wash: #171717; color: var(--gal-ink); font: 400 13px/20px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
:where(.gal) * { box-sizing: border-box; }
:where(.gal) [hidden] { display: none !important; }
:where(.gal-bar) { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; margin: 0 0 16px; }
:where(.gal-bar label) { color: var(--gal-quiet); display: flex; align-items: center; gap: 8px; }
:where(.gal select, .gal input[type=text]) { background: var(--gal-ground); color: var(--gal-ink); border: 1px solid var(--gal-strong); border-radius: 2px; padding: 3px 6px; min-height: 28px; font: inherit; }
:where(.gal input[type=range]) { width: 110px; accent-color: var(--gal-ink); }
:where(.gal-count, .gal-quiet) { color: var(--gal-quiet); }
:where(.gal-grid) { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 16px; }
:where(.gal-card) { border: 1px solid var(--gal-rule); padding: 8px; display: flex; flex-direction: column; gap: 6px; background: var(--gal-ground); }
:where(.gal-thumb) { display: block; padding: 0; border: 0; background: #0b0b0b; cursor: zoom-in; width: 100%; }
:where(.gal-thumb img, .gal-lb img) { display: block; width: 100%; height: auto; aspect-ratio: 3 / 2; background: #0b0b0b; }
:where(.gal-name) { font-size: 15px; line-height: 22px; }
:where(.gal-num) { font-family: ui-monospace, "SF Mono", Consolas, monospace; font-variant-numeric: tabular-nums; font-size: 12px; }
:where(.gal-acts) { display: flex; flex-wrap: wrap; gap: 8px; margin-top: auto; padding-top: 4px; }
:where(.gal-btn) { background: var(--gal-ground); color: var(--gal-ink); border: 1px solid var(--gal-strong); border-radius: 2px; padding: 3px 10px; min-height: 28px; font: inherit; text-decoration: none; display: inline-flex; align-items: center; cursor: pointer; }
:where(.gal-btn:hover) { background: var(--gal-wash); }
:where(.gal :focus-visible) { outline: 2px solid var(--gal-ink); outline-offset: 1px; }
:where(.gal-lb) { position: fixed; inset: 0; z-index: 1000; background: rgba(0, 0, 0, 0.88); display: flex; align-items: flex-start; justify-content: center; padding: 16px; overflow: auto; }
:where(.gal-lb-box) { background: var(--gal-ground); border: 1px solid var(--gal-rule); padding: 16px; width: min(960px, 100%); display: flex; flex-direction: column; gap: 8px; }
:where(.gal-lb-head) { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; }
:where(.gal-parts) { display: flex; flex-wrap: wrap; gap: 4px 16px; }
:where(.gal-empty) { color: var(--gal-quiet); padding: 16px 0; max-width: 68ch; }
@media (pointer: coarse) { :where(.gal-btn, .gal select, .gal input[type=text]) { min-height: 44px; } }
`;
function injectCss() {
  if (document.getElementById('gal-css')) return;
  const s = document.createElement('style'); s.id = 'gal-css'; s.textContent = CSS; document.head.appendChild(s);
}
function el(parent, tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; if (parent) parent.appendChild(e); return e; }

// The library: the bundle if this page has it, else (over http) the catalogue file.
function data() {
  if (typeof window !== 'undefined' && window.C3D_LIBRARY) return Promise.resolve(window.C3D_LIBRARY);
  return fetch('library/catalogue.json').then(r => { if (!r.ok) throw new Error(`library/catalogue.json: HTTP ${r.status}`); return r.json(); }).then(catalogue => ({ catalogue, maps: null }));
}
function downloadMap(library, id) {
  const a = document.createElement('a');
  if (library.maps && library.maps[id]) {
    const C = window.Cmap3d, text = C ? C.stringify(C.parse(library.maps[id])) : JSON.stringify(library.maps[id]);
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } else a.href = `library/maps/${id}.json`;
  a.download = id + '.json'; document.body.appendChild(a); a.click(); a.remove();
}

function mount(host, opts) {
  injectCss();
  const lib = opts.library, entries = lib.catalogue.entries, base = opts.thumbBase || 'library/', actionsOf = opts.actions || (() => []);
  const st = { view: opts.view === 'all' ? 'all' : 'featured', sort: 'score', min: 0, lic: '', tag: '', q: '' };
  host.classList.add('gal');
  host.replaceChildren();
  const bar = el(host, 'div', 'gal-bar'), grid = el(host, 'div', 'gal-grid'), lb = el(host, 'div', 'gal-lb');
  lb.hidden = true;
  const field = (label, node) => { const l = el(bar, 'label'); l.append(label); l.appendChild(node); return node; };
  const select = (label, options, value, onChange) => {
    const s = document.createElement('select');
    options.forEach(([v, t]) => { const o = el(s, 'option', '', t); o.value = v; });
    s.value = value; s.setAttribute('aria-label', label); s.addEventListener('input', () => { onChange(s.value); render(); });
    return field(label, s);
  };
  const nFeatured = entries.filter(featured).length;
  select('show', [['featured', `featured (${nFeatured})`], ['all', `all (${entries.length})`]], st.view, v => { st.view = v; });
  select('sort', [['score', 'score'], ['name', 'name'], ['nodes', 'nodes'], ['diameter', 'diameter']], st.sort, v => { st.sort = v; });
  let minV;
  if (!opts.compact) {
    const r = document.createElement('input'); r.type = 'range'; r.min = 0; r.max = 100; r.step = 1; r.value = 0; r.setAttribute('aria-label', 'minimum score');
    r.addEventListener('input', () => { st.min = +r.value; minV.textContent = r.value; render(); });
    field('min score ', r); minV = el(null, 'span', 'gal-num', '0'); r.parentNode.appendChild(minV);
    select('licence', [['', 'all'], ...[...new Set(entries.map(e => e.license).filter(Boolean))].sort().map(l => [l, l])], '', v => { st.lic = v; });
    select('tag', [['', 'all'], ...[...new Set(entries.flatMap(e => (e.model && e.model.tags) || []))].sort().map(t => [t, t])], '', v => { st.tag = v; });
  }
  const q = document.createElement('input'); q.type = 'text'; q.placeholder = 'name or tag'; q.setAttribute('aria-label', 'find a map');
  q.addEventListener('input', () => { st.q = q.value.trim().toLowerCase(); render(); });
  field('find ', q);
  const count = el(bar, 'span', 'gal-count');

  const stats = e => `score ${e.score} · ${e.nodes} nodes · diameter ${e.metrics.diameter}`;
  const credit = e => e.license || e.by ? `${e.license}${e.license && e.by ? ' · ' : ''}${e.by}` : (e.model && e.model.provider === 'generated' ? 'generated' : '');
  function buttons(parent, e) {
    const row = el(parent, 'div', 'gal-acts');
    actionsOf(e).forEach(a => {
      let b;
      if (a.href) { b = el(row, 'a', 'gal-btn', a.label); b.href = a.href; if (a.target) { b.target = a.target; b.rel = 'noopener'; } if (a.download) b.download = a.download; }
      else { b = el(row, 'button', 'gal-btn', a.label); b.type = 'button'; }
      if (a.onClick) b.addEventListener('click', ev => { if (!a.href) ev.preventDefault(); a.onClick(e, ev); });
      if (a.title) b.title = a.title;
    });
  }
  function preview(e) {
    lb.replaceChildren();
    const box = el(lb, 'div', 'gal-lb-box'), head = el(box, 'div', 'gal-lb-head');
    el(head, 'div', 'gal-name', e.name);
    const close = el(head, 'button', 'gal-btn', 'close'); close.type = 'button'; close.addEventListener('click', hide);
    const img = el(box, 'img'); img.src = base + e.thumb; img.alt = `${e.name}, the map seen from above`;
    el(box, 'div', 'gal-num', stats(e) + ` · ${e.edges} edges`);
    const parts = el(box, 'div', 'gal-parts gal-quiet');
    Object.entries(e.parts || {}).forEach(([k, v]) => el(parts, 'span', 'gal-num', `${k} ${Math.round(v * 100)}%`));
    if (credit(e)) el(box, 'div', 'gal-quiet', credit(e));
    if (e.model && e.model.page) { const a = el(box, 'a', 'gal-quiet', 'the model this came from'); a.href = e.model.page; a.target = '_blank'; a.rel = 'noopener'; }
    buttons(box, e);
    lb.hidden = false; close.focus();
  }
  function hide() { lb.hidden = true; }
  lb.addEventListener('click', ev => { if (ev.target === lb) hide(); });
  const onKey = ev => { if (ev.key === 'Escape' && !lb.hidden) { hide(); ev.stopPropagation(); } };
  document.addEventListener('keydown', onKey, true);

  function visible() {
    const rows = entries.filter(e => (st.view === 'all' || featured(e)) && e.score >= st.min && (!st.lic || e.license === st.lic)
      && (!st.tag || ((e.model && e.model.tags) || []).includes(st.tag))
      && (!st.q || (e.name + ' ' + ((e.model && e.model.tags) || []).join(' ') + ' ' + e.by + ' ' + e.license).toLowerCase().includes(st.q)));
    rows.sort((a, b) => st.sort === 'name' ? a.name.localeCompare(b.name) : st.sort === 'nodes' ? b.nodes - a.nodes : st.sort === 'diameter' ? a.metrics.diameter - b.metrics.diameter : b.score - a.score || a.id.localeCompare(b.id));
    return rows;
  }
  function render() {
    const rows = visible();
    count.textContent = `${rows.length} of ${entries.length}`;
    grid.replaceChildren();
    if (!rows.length) el(grid, 'div', 'gal-empty', 'No map matches. Try “all”, or clear the search.');
    for (const e of rows) {
      const c = el(grid, 'div', 'gal-card'); c.dataset.id = e.id;
      const t = el(c, 'button', 'gal-thumb'); t.type = 'button'; t.title = 'look closer'; t.setAttribute('aria-label', `Preview ${e.name}`);
      const img = el(t, 'img'); img.src = base + e.thumb; img.alt = `${e.name}, the map seen from above`; img.loading = 'lazy'; img.width = 240; img.height = 160;
      t.addEventListener('click', () => preview(e));
      el(c, 'div', 'gal-name', e.name);
      const s = el(c, 'div', 'gal-num', stats(e)); s.title = Object.entries(e.parts || {}).map(([k, v]) => `${k} ${Math.round(v * 100)}%`).join(', ');
      el(c, 'div', 'gal-quiet', credit(e) || ' ');
      buttons(c, e);
    }
  }
  render();
  return { render, destroy() { document.removeEventListener('keydown', onKey, true); host.replaceChildren(); }, preview };
}

return { FEATURED_MIN, featured, data, mount, downloadMap };
});
