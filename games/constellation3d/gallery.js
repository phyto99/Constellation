// Constellation 3D map gallery: the whole library as a grid of previews you can filter, look at larger, and open.
// One component for three pages (library.html, the game's "Maps", the mapmaker's "library"); each page says what a card's
// buttons do. The data is the library bundle (library/library.js, which works opened from a file); served over http it
// falls back to library/catalogue.json.
//
//   Gallery.data()                        -> Promise<{ catalogue, maps }>  maps is null in the fallback
//   Gallery.mount(host, { library, compact, view, actions })   -> { render, destroy }
//       actions(entry) -> [{ label, href, target, download, onClick, title }]    what a card's buttons do;
//           entry is a real catalogue entry (the one currently chosen on that card's variant switcher, if it has one)
//       compact: only kind, sort and search (the game's overlay); otherwise also min score, licence, tag
//   Gallery.featured(entry)               the maps worth starting with (see below)
//   Gallery.downloadMap(library, id)      saves a map file (the same bytes as library/maps/<id>.json)
//
// "Featured" = scores 75 or more and is not a test asset (Khronos tag "testing", or "test" in the model's name: flat quads,
// cubes, material grids). The score is ASSERTED, not measured against play (see mapgen.js QUALITY), so "featured" is a
// starting point, not a verdict: the view selector has "all".
//
// ORGANIZATION: a model that makes both a surface and a volume map (and a generated shape kept at several seeds) is one
// THING, not several, so it is one card with a small switcher, not several cards that may land far apart once sorted by
// score. Below this line is a generic, content-blind "pick one of several similar cards from a filtered, sorted grid"
// component (GalleryCore); below the "── c3d ──" marker is the one page of code that knows what a map's card should
// say. A second game wanting this would copy that second part, not import this file - see the design note at the
// bottom for why that is the recommendation, not a shared game/lib component (yet).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Gallery = factory();
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

// ════════════════════════════════════════════════════════════════════════════
// GENERIC CORE - knows nothing about maps, nodes or scores. An "item" is whatever the caller wants to put in the
// grid: { id, title, thumb, score?, tags?, license?, searchText, sortKeys: {key: value}, variants?, render(item) }.
//   render(item) -> { lines: [string...], credit?: string, link?: {label,href} }   what the card body says
//   variants (optional): [{ key, label, ...fields that replace item's for this choice (score, thumb, searchText, etc.) }]
//     switching one calls onVariant(item, variantIndex) and re-renders just that card/the lightbox.
// views: { id: { label, predicate(item) } }   the first one is the default. Omit for a single implicit "all".
// sorts: { id: { label, cmp(a, b) } }         compares two items (after variant substitution).
// facets: { id: { label, get(item) } }        a dropdown filter; get() returns one value (equals) or several (any of).
// filters: { minScore?: true }                the one filter that is not a facet: a numeric floor, needs a `score` field.
//   (compact: true on mount() suppresses facets and the score floor, keeping only the view/sort/search row)
// ════════════════════════════════════════════════════════════════════════════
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
:where(.gal-variants) { display: flex; gap: 6px; flex-wrap: wrap; }
:where(.gal-vbtn) { background: var(--gal-ground); color: var(--gal-quiet); border: 1px solid var(--gal-rule); border-radius: 2px; padding: 1px 7px; font: inherit; font-size: 11px; cursor: pointer; }
:where(.gal-vbtn.on) { color: var(--gal-ink); border-color: var(--gal-strong); }
:where(.gal-acts) { display: flex; flex-wrap: wrap; gap: 8px; margin-top: auto; padding-top: 4px; }
:where(.gal-btn) { background: var(--gal-ground); color: var(--gal-ink); border: 1px solid var(--gal-strong); border-radius: 2px; padding: 3px 10px; min-height: 28px; font: inherit; text-decoration: none; display: inline-flex; align-items: center; cursor: pointer; }
:where(.gal-btn:hover) { background: var(--gal-wash); }
:where(.gal :focus-visible) { outline: 2px solid var(--gal-ink); outline-offset: 1px; }
:where(.gal-lb) { position: fixed; inset: 0; z-index: 1000; background: rgba(0, 0, 0, 0.88); display: flex; align-items: flex-start; justify-content: center; padding: 16px; overflow: auto; }
:where(.gal-lb-box) { background: var(--gal-ground); border: 1px solid var(--gal-rule); padding: 16px; width: min(960px, 100%); display: flex; flex-direction: column; gap: 8px; }
:where(.gal-lb-head) { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; }
:where(.gal-parts) { display: flex; flex-wrap: wrap; gap: 4px 16px; }
:where(.gal-empty) { color: var(--gal-quiet); padding: 16px 0; max-width: 68ch; }
@media (pointer: coarse) { :where(.gal-btn, .gal select, .gal input[type=text], .gal-vbtn) { min-height: 44px; } }
`;
function injectCss() {
  if (document.getElementById('gal-css')) return;
  const s = document.createElement('style'); s.id = 'gal-css'; s.textContent = CSS; document.head.appendChild(s);
}
function el(parent, tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; if (parent) parent.appendChild(e); return e; }
// A facet's get(item) answers with one value (equality) or several (membership) - tags are several, licence/kind are one.
const facetMatch = (get, item, want) => { if (!want) return true; const v = get(item); return Array.isArray(v) ? v.includes(want) : v === want; };
const facetValues = (items, get) => { const vals = new Set(); items.forEach(i => { const v = get(i); if (Array.isArray(v)) v.forEach(x => x && vals.add(x)); else if (v) vals.add(v); }); return [...vals].sort(); };

function renderCards(host, cfg) {
  injectCss();
  const items = cfg.items, views = cfg.views || { all: { label: 'all', predicate: () => true } };
  const viewKeys = Object.keys(views), filters = cfg.filters || {}, facets = cfg.facets || {};
  const sorts = cfg.sorts, sortKeys = Object.keys(sorts), actionsOf = cfg.actions || (() => []);
  const active = new Map();                                         // item.id -> chosen variant index (persists across re-renders)
  const current = item => (item.variants && active.has(item.id)) ? { ...item, ...item.variants[active.get(item.id)] } : item;
  const st = { view: cfg.defaultView && views[cfg.defaultView] ? cfg.defaultView : viewKeys[0], sort: sortKeys[0], min: 0, facet: {}, q: '' };
  Object.keys(facets).forEach(k => { st.facet[k] = ''; });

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
  if (viewKeys.length > 1) select(cfg.viewLabel || 'show', viewKeys.map(k => [k, `${views[k].label} (${items.filter(views[k].predicate).length})`]), st.view, v => { st.view = v; });
  select('sort', sortKeys.map(k => [k, sorts[k].label]), st.sort, v => { st.sort = v; });
  let minV;
  if (filters.minScore) {
    const r = document.createElement('input'); r.type = 'range'; r.min = 0; r.max = 100; r.step = 1; r.value = 0; r.setAttribute('aria-label', 'minimum score');
    r.addEventListener('input', () => { st.min = +r.value; minV.textContent = r.value; render(); });
    field('min score ', r); minV = el(null, 'span', 'gal-num', '0'); r.parentNode.appendChild(minV);
  }
  Object.entries(facets).forEach(([key, f]) => {
    select(f.label, [['', 'all'], ...facetValues(items, f.get).map(x => [x, x])], '', v => { st.facet[key] = v; });
  });
  const q = document.createElement('input'); q.type = 'text'; q.placeholder = cfg.searchPlaceholder || 'find'; q.setAttribute('aria-label', 'find');
  q.addEventListener('input', () => { st.q = q.value.trim().toLowerCase(); render(); });
  field('find ', q);
  const count = el(bar, 'span', 'gal-count');

  function variantPicker(parent, item, onPick) {
    if (!item.variants || item.variants.length < 2) return;
    const row = el(parent, 'div', 'gal-variants');
    const at = active.has(item.id) ? active.get(item.id) : 0;
    item.variants.forEach((v, i) => {
      const b = el(row, 'button', 'gal-vbtn' + (i === at ? ' on' : ''), v.label); b.type = 'button';
      b.addEventListener('click', ev => { ev.stopPropagation(); active.set(item.id, i); onPick(); });
    });
  }
  function buttons(parent, entry) {
    const row = el(parent, 'div', 'gal-acts');
    actionsOf(entry).forEach(a => {
      let b;
      if (a.href) { b = el(row, 'a', 'gal-btn', a.label); b.href = a.href; if (a.target) { b.target = a.target; b.rel = 'noopener'; } if (a.download) b.download = a.download; }
      else { b = el(row, 'button', 'gal-btn', a.label); b.type = 'button'; }
      if (a.onClick) b.addEventListener('click', ev => { if (!a.href) ev.preventDefault(); a.onClick(entry, ev); });
      if (a.title) b.title = a.title;
    });
  }
  function renderPreview(item) {
    const c = current(item), body = cfg.render(c);
    lb.replaceChildren();
    const box = el(lb, 'div', 'gal-lb-box'), head = el(box, 'div', 'gal-lb-head');
    el(head, 'div', 'gal-name', c.title);
    const close = el(head, 'button', 'gal-btn', 'close'); close.type = 'button'; close.addEventListener('click', hide);
    const img = el(box, 'img'); img.src = c.thumb; img.alt = cfg.imgAlt ? cfg.imgAlt(c) : c.title;
    variantPicker(box, item, () => { render(); renderPreview(item); });     // the card behind it shares the same switch - repaint both
    body.lines.forEach(line => el(box, 'div', 'gal-num', line));
    if (body.credit) el(box, 'div', 'gal-quiet', body.credit);
    if (body.link) { const a = el(box, 'a', 'gal-quiet', body.link.label); a.href = body.link.href; a.target = '_blank'; a.rel = 'noopener'; }
    buttons(box, c.entry || c);
    lb.hidden = false; close.focus();
  }
  function hide() { lb.hidden = true; }
  lb.addEventListener('click', ev => { if (ev.target === lb) hide(); });
  const onKey = ev => { if (ev.key === 'Escape' && !lb.hidden) { hide(); ev.stopPropagation(); } };
  document.addEventListener('keydown', onKey, true);

  function visible() {
    const pred = views[st.view] ? views[st.view].predicate : () => true;
    const rows = items.filter(item => {
      const c = current(item);
      return pred(item) && c.score >= st.min && Object.entries(facets).every(([key, f]) => facetMatch(f.get, c, st.facet[key]))
        && (!st.q || c.searchText.toLowerCase().includes(st.q));
    });
    rows.sort((a, b) => sorts[st.sort].cmp(current(a), current(b)));
    return rows;
  }
  function render() {
    const rows = visible();
    count.textContent = `${rows.length} of ${items.length}`;
    grid.replaceChildren();
    if (!rows.length) el(grid, 'div', 'gal-empty', cfg.emptyText || 'Nothing matches. Try "all", or clear the search.');
    for (const item of rows) {
      const c = current(item), body = cfg.render(c);
      const card = el(grid, 'div', 'gal-card'); card.dataset.id = item.id;
      const t = el(card, 'button', 'gal-thumb'); t.type = 'button'; t.title = 'look closer'; t.setAttribute('aria-label', `Preview ${c.title}`);
      const img = el(t, 'img'); img.src = c.thumb; img.alt = cfg.imgAlt ? cfg.imgAlt(c) : c.title; img.loading = 'lazy'; img.width = 240; img.height = 160;
      t.addEventListener('click', () => renderPreview(item));
      el(card, 'div', 'gal-name', c.title);
      variantPicker(card, item, render);
      const s = el(card, 'div', 'gal-num', body.lines[0] || ''); if (body.lines[1]) s.title = body.lines.slice(1).join(', ');
      el(card, 'div', 'gal-quiet', body.credit || ' ');
      buttons(card, c.entry || c);
    }
  }
  render();
  return { render, destroy() { document.removeEventListener('keydown', onKey, true); host.replaceChildren(); }, preview: id => { const it = items.find(i => i.id === id); if (it) renderPreview(it); } };
}

// ════════════════════════════════════════════════════════════════════════════
// ── c3d ── everything below here is what a map's card looks like.
// ════════════════════════════════════════════════════════════════════════════
const FEATURED_MIN = 75;
const featured = e => e.score >= FEATURED_MIN && !((e.model && e.model.tags) || []).includes('testing') && !/test/i.test((e.model && e.model.name) || e.name);
const title = s => s.charAt(0).toUpperCase() + s.slice(1);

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

// One model that made a surface map and/or a volume map, or one generated shape kept at a few seeds, is one THING:
// group the flat catalogue by model.id and hand the gallery one card per group, best-scoring variant shown first.
// A group's "entry"-shaped fields (score/license/tags/searchText/thumb/...) always come from its CURRENT variant,
// so actions(), downloadMap() and Gallery.featured() all still see a real, unmodified catalogue entry.
function groupEntries(entries) {
  const by = new Map();
  for (const e of entries) { if (!by.has(e.model.id)) by.set(e.model.id, []); by.get(e.model.id).push(e); }
  return [...by.values()].map(list => {
    list.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));                 // best variant first, and the one shown by default
    const kind = list[0].model.provider === 'generated' ? 'generated' : 'model';
    const label = v => kind === 'generated' ? `seed ${v.seed}` : (v.fill === 'volume' ? 'volume' : 'surface');
    const fields = v => ({
      entry: v, score: v.score, license: v.license, tags: v.model.tags || [],
      thumb: 'library/' + v.thumb, nodes: v.nodes, diameter: v.metrics.diameter,
      searchText: [v.name, v.model.name, v.license, v.by, ...(v.model.tags || [])].filter(Boolean).join(' '),
    });
    const titleOf = kind === 'generated' ? title(list[0].model.name) : list[0].model.name;
    return {
      id: list[0].model.id, title: titleOf, kind,
      variants: list.map(v => ({ label: label(v), ...fields(v) })),
      ...fields(list[0]),
    };
  });
}
const KIND_LABEL = { model: 'From a model', generated: 'Generated' };

function mount(host, opts) {
  const lib = opts.library, groups = groupEntries(lib.catalogue.entries), actionsOf = opts.actions || (() => []);
  const compact = !!opts.compact;
  // always both, even on a tiny library where they would currently show the same things: which one is on screen
  // should not depend on what happens to be in the library today.
  const views = { featured: { label: 'featured', predicate: g => featured(g.entry) }, all: { label: 'all', predicate: () => true } };
  const sorts = {
    score: { label: 'score', cmp: (a, b) => b.score - a.score || a.id.localeCompare(b.id) },
    name: { label: 'name', cmp: (a, b) => a.title.localeCompare(b.title) },
    nodes: { label: 'nodes', cmp: (a, b) => b.nodes - a.nodes },
    diameter: { label: 'diameter', cmp: (a, b) => a.diameter - b.diameter },
  };
  const credit = c => c.license || c.entry.by ? `${c.license || ''}${c.license && c.entry.by ? ' · ' : ''}${c.entry.by || ''}` : (c.kind === 'generated' ? 'generated' : '');
  // Three facets, not two: "kind" (generated vs from a model) is c3d's own primary split - the two content
  // pipelines score and credit differently - kept apart from Khronos's own secondary tags (core/showcase/testing/...).
  const facets = compact ? {} : {
    kind: { label: 'kind', get: c => KIND_LABEL[c.kind] || c.kind },
    licence: { label: 'licence', get: c => c.license },
    tag: { label: 'tag', get: c => c.tags },
  };
  return renderCards(host, {
    items: groups, views, sorts, facets, actions: actionsOf, defaultView: opts.view === 'all' && views.all ? 'all' : undefined,
    filters: { minScore: !compact },
    searchPlaceholder: 'name or tag',
    imgAlt: c => `${c.title}, the map seen from above`,
    emptyText: 'No map matches. Try “all”, or clear the search.',
    render: c => ({
      lines: [`score ${c.score} · ${c.nodes} nodes · diameter ${c.diameter}`,
        ...Object.entries(c.entry.parts || {}).map(([k, v]) => `${k} ${Math.round(v * 100)}%`)],
      credit: credit(c),
      link: c.entry.model.page ? { label: 'the model this came from', href: c.entry.model.page } : null,
    }),
  });
}

return { FEATURED_MIN, featured, data, mount, downloadMap, renderCards, groupEntries };
});
