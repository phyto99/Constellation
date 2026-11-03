// Constellation 3D maps - the "cmap3d" file format, the generators that make one, and the checks.
//
// ONE FILE, TWO PLACES: the server requires it, the mapmaker page loads it with a <script> tag. No fs, no DOM.
//
// A map is a graph. Everything that makes one (a generator, a 3D model, a hand edit) ends in the same JSON:
//
//   {
//     "format": "cmap3d", "version": 1,
//     "id": "galaxy-8271", "name": "Galaxy 8271", "author": "...",
//     "scale": 10,                       coordinates are integers in 1/scale units
//     "recipe": { "shape": "galaxy", "seed": 8271, "nodes": 450, "stars": 0.3, "links": 0.38 },   how it was made (a note, optional)
//     "credit": { "source": "https://...", "license": "CC-BY-4.0", "by": "..." },   for a map made from someone's 3D model (optional)
//     "xyz":   [x, y, z, x, y, z, ...],  flat, one triple per node
//     "edges": [a, b, a, b, ...],        flat, a < b, sorted
//     "stars": [3, 17, ...],             node indices that start as star clusters (sparse: most nodes are plain)
//     "hq":    [12, 301, 88]             node indices of the team start slots, slot i = team i; [] = players place their own
//   }
//
// Why this shape: it is the smallest thing that still reads at a glance and diffs in git. 450 nodes are about 15 KB,
// about 6 KB gzipped. A binary format would save nothing worth the loss of readability. Generated maps cost even less:
// a RECIPE CODE such as  galaxy~8271~450  names one exactly (same code, same graph, on any machine), so a room can
// carry a code instead of a graph. A saved file always stores the graph, so it stays the same map even if a
// generator is improved later.
//
// Recipe code:  shape~seed~nodes  [~s<stars %>] [~l<link %>]      e.g.  torus~12~600~s20
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Cmap3d = factory();
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';
const FORMAT ='cmap3d', VERSION = 1, SCALE = 10;
const MIN_NODES = 8, MAX_NODES = 1500, MAX_TEAMS = 3;
const EDGE_TARGET = 45;      // every map is scaled so the mean edge is this long: the same ship pace on every map
const CANDIDATES = 12;       // a node may link to about this many neighbours; `links` is the chance each is taken
const DEFAULTS = { nodes: 450, stars: 0.3, links: 0.38, fill: 'surface' };
const SHAPES = ['cloud', 'galaxy', 'torus', 'shell'];
const FAIR_RADIUS = 3;       // hops: "what can this HQ reach early"

// ── seeded random ────────────────────────────────────────────────────────────
function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(r) { const u = Math.max(r(), 1e-12), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// ── shapes: each makes a function that returns one random point ──────────────
const SHAPE_POINT = {
  // the original network: a box of nodes, 450 x 300 x 300
  cloud: r => () => [(r() - .5) * 450 + (r() - .5) * 35, (r() - .5) * 300 + (r() - .5) * 35, (r() - .5) * 300 + (r() - .5) * 35],
  // two spiral arms and a bulge
  galaxy: r => () => {
    if (r() < 0.15) return [gauss(r) * 30, gauss(r) * 20, gauss(r) * 30];
    const d = 220 * Math.pow(r(), 0.5), a = (r() < 0.5 ? 0 : Math.PI) + d / 220 * 4.2 + gauss(r) * 0.22;
    return [Math.cos(a) * d, gauss(r) * (14 + 10 * (1 - d / 220)), Math.sin(a) * d];
  },
  // the surface of a ring, area-uniform
  torus: r => () => {
    for (;;) {
      const u = r() * 2 * Math.PI, v = r() * 2 * Math.PI, w = 150 + 55 * Math.cos(v);
      if (r() * 205 <= w) return [w * Math.cos(u), 55 * Math.sin(v), w * Math.sin(u)];
    }
  },
  // a hollow sphere
  shell: r => () => {
    const x = gauss(r), y = gauss(r), z = gauss(r), l = Math.hypot(x, y, z) || 1, R = 180 + (r() - .5) * 12;
    return [x / l * R, y / l * R, z / l * R];
  },
};
// Shapes whose nodes should be spread evenly (best-candidate sampling) rather than purely random.
const EVEN = { cloud: false, galaxy: false, torus: true, shell: true, mesh: true };

// Mitchell's best-candidate: of k random points keep the one farthest from those already placed.
function spread(gen, n, k) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    let best = null, bestD = -1;
    for (let c = 0; c < k; c++) {
      const p = gen();
      let d = Infinity;
      for (let j = 0; j < pts.length && d > bestD; j++) { const q = pts[j]; const e = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2; if (e < d) d = e; }
      if (d > bestD) { bestD = d; best = p; }
    }
    pts.push(best);
  }
  return pts;
}

// ── linking ──────────────────────────────────────────────────────────────────
// Each node has its own reach: the distance to its CANDIDATES-th nearest neighbour, so about that many are in reach
// whatever the shape's dimension or density. A pair is in reach if either node reaches the other (sparse nodes reach
// out, dense ones stay local: no hairball in a bulge, no stranded rim); each pair in reach is linked with chance p.
// A node that comes out with fewer than 2 links (a "spike": a lone dead-end sticking off the map, or off the loop
// below once at degree 1) is topped up from its own nearest-neighbour list until it has 2 - a floor low enough that a
// sparse `links` setting still leaves separate islands (ships cross those by teleporting), but high enough that no
// node is ever left dangling by one stray edge.
function link(pos, p, r, visible) {
  const n = pos.length, k = Math.min(CANDIDATES, n - 1), reach = new Float64Array(n), order = [];
  for (let i = 0; i < n; i++) {
    const ds = [];
    for (let j = 0; j < n; j++) if (j !== i) ds.push([dist(pos[i], pos[j]), j]);
    ds.sort((a, b) => a[0] - b[0]);
    reach[i] = ds[k - 1][0];
    order.push(ds);
  }
  // ...but never more than 2.5x the typical reach: a stray node falls back to its nearest instead of spanning the void.
  const cap = 2.5 * Array.from(reach).sort((a, b) => a - b)[n >> 1];
  const edges = [], deg = new Int32Array(n), has = new Set();
  const add = (i, j) => { const a = Math.min(i, j), b = Math.max(i, j), key = a * n + b; if (has.has(key)) return; has.add(key); edges.push([a, b]); deg[a]++; deg[b]++; };
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (dist(pos[i], pos[j]) < Math.min(Math.max(reach[i], reach[j]), cap) && r() < p && (!visible || visible(pos[i], pos[j]))) add(i, j);
  }
  for (let i = 0; i < n; i++) {
    for (const needSight of visible ? [true, false] : [false]) {
      for (const [, j] of order[i]) {
        if (deg[i] >= 2) break;
        if (needSight && !visible(pos[i], pos[j])) continue;
        add(i, j);
      }
      if (deg[i] >= 2 || !visible) break;
    }
  }
  return edges;
}

// ── recipes and codes ────────────────────────────────────────────────────────
function normalizeRecipe(rc) {
  rc = rc || {};
  const shape = rc.shape === 'mesh' || SHAPES.includes(rc.shape) ? rc.shape : 'cloud';
  const num = (v, lo, hi, d) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
  const out = {
    shape,
    seed: Math.floor(num(rc.seed, 0, 4294967295, 1)),
    nodes: Math.round(num(rc.nodes, MIN_NODES, MAX_NODES, DEFAULTS.nodes)),
    stars: Math.round(num(rc.stars, 0, 1, DEFAULTS.stars) * 100) / 100,
    links: Math.round(num(rc.links, 0.05, 1, DEFAULTS.links) * 100) / 100,
  };
  if (shape === 'mesh') {
    out.fill = rc.fill === 'volume' ? 'volume' : 'surface';
    if (out.fill === 'surface') out.method = rc.method === 'proximity' ? 'proximity' : 'geodesic';       // geodesic: neighbours along the surface (default); proximity: the old straight-line links
    if (rc.source) out.source = String(rc.source).slice(0, 80);
  }
  return out;
}
function recipeCode(rc) {
  rc = normalizeRecipe(rc);
  if (rc.shape === 'mesh') return null;
  let s = `${rc.shape}~${rc.seed}~${rc.nodes}`;
  if (rc.stars !== DEFAULTS.stars) s += `~s${Math.round(rc.stars * 100)}`;
  if (rc.links !== DEFAULTS.links) s += `~l${Math.round(rc.links * 100)}`;
  return s;
}
function parseCode(code) {
  const parts = String(code).trim().split('~');
  if (parts.length < 3 || !SHAPES.includes(parts[0]) || !/^\d+$/.test(parts[1]) || !/^\d+$/.test(parts[2])) {
    throw new Error(`"${code}" is not a recipe code; it looks like  galaxy~8271~450  (shapes: ${SHAPES.join(', ')})`);
  }
  const rc = { shape: parts[0], seed: +parts[1], nodes: +parts[2] };
  for (const extra of parts.slice(3)) {
    const m = /^([sl])(\d{1,3})$/.exec(extra);
    if (!m) throw new Error(`"${extra}" in "${code}": expected s<stars %> or l<link %>`);
    rc[m[1] === 's' ? 'stars' : 'links'] = +m[2] / 100;
  }
  return normalizeRecipe(rc);
}
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'map';
const title = s => s.charAt(0).toUpperCase() + s.slice(1);

// ── generate ─────────────────────────────────────────────────────────────────
// A map in memory:  { id, name, author, recipe, pos: [[x,y,z]...], edges: [[a,b]...], stars: [i...], hq: [i|null, i|null, i|null] }
// `mesh` (from meshFromFile) is needed only when recipe.shape is 'mesh'.
function generate(recipe, mesh, debug) {
  const rc = normalizeRecipe(recipe);
  const r = rng(rc.seed);
  let pos, edges;
  if (rc.shape === 'mesh') {
    if (!mesh) throw new Error('shape "mesh" needs a loaded 3D model');
    if (rc.fill === 'volume') {
      // inside a solid: nodes spread through it, links only where the straight line stays inside it, pieces joined by one link each
      pos = spread(volumeSampler(mesh, r), rc.nodes, 8);
      edges = bridgePieces(pos, link(pos, rc.links, r, solidTest(mesh)));
    } else if (rc.method === 'proximity') {
      pos = spread(surfaceSampler(mesh, r), rc.nodes, 8);
      edges = link(pos, rc.links, r);
    } else ({ pos, edges } = surfaceGraph(mesh, rc.nodes, rc.links, r));       // neighbours ALONG the surface
  } else {
    pos = spread(SHAPE_POINT[rc.shape](r), rc.nodes, EVEN[rc.shape] ? 8 : 1);
    edges = link(pos, rc.links, r);
  }
  if (debug) debug.raw = { pos: pos.map(p => p.slice()), edges: edges.map(e => e.slice()) };         // before scaling: in the model's own units

  // one pace for every map: scale so the mean edge is EDGE_TARGET long, centre on the origin, round to 0.1
  let total = 0;
  for (const [a, b] of edges) total += dist(pos[a], pos[b]);
  const s = EDGE_TARGET / (total / edges.length);
  const c = [0, 0, 0];
  for (const p of pos) for (let i = 0; i < 3; i++) c[i] += p[i] / pos.length;
  const q = v => Math.round(v * SCALE) / SCALE;
  const out = pos.map(p => [q((p[0] - c[0]) * s), q((p[1] - c[1]) * s), q((p[2] - c[2]) * s)]);

  const stars = [];
  for (let i = 0; i < out.length; i++) if (r() < rc.stars) stars.push(i);
  const code = recipeCode(rc);
  return {
    id: code ? slug(code) : slug((rc.source || 'mesh') + '-' + rc.seed),
    name: code ? `${title(rc.shape)} ${rc.seed}` : `${rc.source || 'Mesh'} ${rc.seed}`,
    author: '', recipe: rc, pos: out, edges, stars, hq: [null, null, null],
  };
}
const fromCode = code => generate(parseCode(code));

// ── file <-> map ─────────────────────────────────────────────────────────────
function toJSON(map) {
  const edges = map.edges.map(([a, b]) => a < b ? [a, b] : [b, a]).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const o = { format: FORMAT, version: VERSION, id: map.id, name: map.name, author: map.author || '', scale: SCALE };
  if (map.recipe) o.recipe = map.recipe;
  if (map.credit) o.credit = map.credit;
  o.xyz = [].concat(...map.pos.map(p => p.map(v => Math.round(v * SCALE))));
  o.edges = [].concat(...edges);
  o.stars = [...map.stars].sort((a, b) => a - b);
  o.hq = map.hq.filter(v => v != null);
  return o;
}
// Compact but readable: one key per line, arrays on one line.
function stringify(map) {
  const o = toJSON(map);
  return '{\n' + Object.keys(o).map(k => `  ${JSON.stringify(k)}: ${JSON.stringify(o[k])}`).join(',\n') + '\n}\n';
}
// Where a map-from-a-model came from, kept so a CC-BY credit travels with the file. All three are plain strings.
function parseCredit(c) {
  if (!c || typeof c !== 'object') return null;
  const s = v => typeof v === 'string' ? v.slice(0, 300) : '';
  return { source: s(c.source), license: s(c.license), by: s(c.by) };
}
// Structure only (types, ranges); throws one Error listing every problem. Meaning is validate()'s job.
function parse(o) {
  const bad = [];
  const isInt = v => Number.isInteger(v);
  if (!o || typeof o !== 'object') throw new Error('not a JSON object');
  if (o.format !== FORMAT) bad.push(`"format" must be "${FORMAT}"`);
  if (o.version !== VERSION) bad.push(`"version" must be ${VERSION}`);
  const scale = o.scale === undefined ? SCALE : o.scale;
  if (!(scale > 0)) bad.push('"scale" must be a positive number');
  const xyz = o.xyz, edges = o.edges || [], stars = o.stars || [], hq = o.hq || [];
  if (!Array.isArray(xyz) || xyz.length % 3 || !xyz.every(Number.isFinite)) bad.push('"xyz" must be a flat list of numbers, three per node');
  const n = Array.isArray(xyz) ? Math.floor(xyz.length / 3) : 0;
  if (!Array.isArray(edges) || edges.length % 2 || !edges.every(v => isInt(v) && v >= 0 && v < n)) bad.push('"edges" must be a flat list of node indices, two per edge');
  if (!Array.isArray(stars) || !stars.every(v => isInt(v) && v >= 0 && v < n)) bad.push('"stars" must be a list of node indices');
  if (!Array.isArray(hq) || !hq.every(v => isInt(v) && v >= 0 && v < n)) bad.push('"hq" must be a list of node indices');
  if (bad.length) throw new Error(bad.join('; '));
  const pos = [], ed = [];
  for (let i = 0; i < n; i++) pos.push([xyz[i * 3] / scale, xyz[i * 3 + 1] / scale, xyz[i * 3 + 2] / scale]);
  for (let i = 0; i < edges.length; i += 2) ed.push([edges[i], edges[i + 1]]);
  const h = [null, null, null];
  hq.slice(0, MAX_TEAMS).forEach((v, i) => { h[i] = v; });
  return {
    id: typeof o.id === 'string' ? o.id : 'map', name: typeof o.name === 'string' ? o.name : 'Map', author: typeof o.author === 'string' ? o.author : '',
    recipe: o.recipe && typeof o.recipe === 'object' ? o.recipe : null, credit: parseCredit(o.credit),
    pos, edges: ed, stars: [...new Set(stars)], hq: h,
  };
}

// ── handing a map to a page ──────────────────────────────────────────────────
// A whole map as text that fits in a page address (#map=...): the file's JSON, as base64url. A few KB, up to ~80 KB.
function encodeMap(map) {
  const bytes = new TextEncoder().encode(stringify(map));
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decodeMap(text) {
  let bin;
  try { bin = atob(String(text).replace(/-/g, '+').replace(/_/g, '/')); } catch (e) { throw new Error('that map text is damaged (it is cut short or changed)'); }
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  let obj;
  try { obj = JSON.parse(new TextDecoder().decode(bytes)); } catch (e) { throw new Error('that map text is damaged (it is cut short or changed)'); }
  return parse(obj);
}
const isCode = s => { try { parseCode(s); return true; } catch (e) { return false; } };

// The library bundle (library/library.js sets window.C3D_LIBRARY = { catalogue, maps: { id: map file } }) answers
//   lib:<id>      and      .../library/maps/<id>.json
// with no download, so a page opened straight from a file can still open every catalogue map.
// null = not a library address (or, for a library/maps/ path, one the bundle does not have: fetch it instead).
function fromLibrary(library, spec) {
  if (!library || !library.maps) return null;
  const s = String(spec).trim(), has = id => Object.prototype.hasOwnProperty.call(library.maps, id);
  const byId = /^lib:(.+)$/.exec(s);
  if (byId) {
    if (!has(byId[1])) throw new Error(`there is no library map called "${byId[1]}"`);
    return parse(library.maps[byId[1]]);
  }
  const byPath = /(?:^|\/)library\/maps\/([^/?#]+)\.json(?:[?#].*)?$/.exec(s);
  if (byPath && has(decodeURIComponent(byPath[1]))) return parse(library.maps[decodeURIComponent(byPath[1])]);
  return null;
}

// Whatever a page was handed -> a map: a recipe code, a link to a map .json, or a link to a 3D model (.glb .gltf .obj).
// opts: library  the library bundle (see fromLibrary): lib:<id> and library/maps/<id>.json then need no download
//       base     resolve relative links against this (a browser passes location.href)
//       seed, nodes, fill   how to make a map from a model (defaults 1, 450, surface)
//       hq       true: a map with fewer than three HQs gets three fair ones
//       fetch    default: the global fetch
// Rejects with a message fit to show a person.
async function load(spec, opts) {
  opts = opts || {};
  const doFetch = opts.fetch || ((...a) => globalThis.fetch(...a));
  spec = String(spec).trim();
  let map = fromLibrary(opts.library, spec);
  if (map) { /* a catalogue map, from the bundle */ }
  else if (isCode(spec)) map = fromCode(spec);
  else {
    if (!spec || /\s/.test(spec)) throw new Error(`"${spec}" is not a recipe code or a link`);
    let url;
    try { url = new URL(spec, opts.base); } catch (e) { throw new Error(`"${spec}" is not a recipe code or a link`); }
    const get = async u => {
      let r;
      try { r = await doFetch(u); } catch (e) { throw new Error(`could not download from ${new URL(u).host}: it may not allow other pages to fetch its files, or you are offline`); }
      if (!r.ok) throw new Error(`${new URL(u).host} answered ${r.status} for ${decodeURIComponent(new URL(u).pathname.split('/').pop())}`);
      return r.arrayBuffer();
    };
    const name = decodeURIComponent(url.pathname.split('/').pop() || 'model'), buf = await get(url.href);
    if (/\.json$/i.test(name)) map = parse(JSON.parse(new TextDecoder().decode(buf)));
    else {
      let mesh;
      if (/\.gltf$/i.test(name)) {
        const json = JSON.parse(new TextDecoder().decode(buf));
        mesh = meshFromGLTF(json, await Promise.all((json.buffers || []).map(b => b.uri && !b.uri.startsWith('data:') ? get(new URL(b.uri, url).href) : null)));
      } else mesh = meshFromFile(name, buf);
      map = generate({ shape: 'mesh', seed: opts.seed === undefined ? 1 : opts.seed, nodes: opts.nodes, fill: opts.fill, source: name }, mesh);
      map.credit = { source: url.href, license: '', by: '' };
    }
  }
  if (opts.hq && map.hq.filter(v => v != null).length < 3) setHQs(map, suggestHQ(map, 3));          // the game has three teams
  return map;
}

// ── graph helpers ────────────────────────────────────────────────────────────
function adjacency(map) {
  const adj = Array.from({ length: map.pos.length }, () => []);
  for (const [a, b] of map.edges) { adj[a].push(b); adj[b].push(a); }
  return adj;
}
function bfs(adj, start, maxHops) {
  const d = new Int32Array(adj.length).fill(-1);
  d[start] = 0;
  const q = [start];
  for (let h = 0; h < q.length; h++) {
    const u = q[h];
    if (maxHops !== undefined && d[u] >= maxHops) continue;
    for (const v of adj[u]) if (d[v] < 0) { d[v] = d[u] + 1; q.push(v); }
  }
  return d;
}
function components(adj) {
  const comp = new Int32Array(adj.length).fill(-1), sizes = [];
  for (let s = 0; s < adj.length; s++) {
    if (comp[s] >= 0) continue;
    let size = 0;
    const q = [s];
    comp[s] = sizes.length;
    for (let h = 0; h < q.length; h++) { size++; for (const v of adj[q[h]]) if (comp[v] < 0) { comp[v] = sizes.length; q.push(v); } }
    sizes.push(size);
  }
  return { comp, sizes };
}

// What each HQ can reach early, and how far apart the HQs are.
function fairness(map) {
  const adj = adjacency(map), starSet = new Set(map.stars);
  const slots = [];
  map.hq.forEach((node, slot) => { if (node != null) slots.push({ slot, node }); });
  const reach = slots.map(({ slot, node }) => {
    const d = bfs(adj, node, FAIR_RADIUS);
    let nodes = 0, stars = 0;
    for (let i = 0; i < d.length; i++) if (d[i] > 0) { nodes++; if (starSet.has(i)) stars++; }
    return { slot, node, nodes, stars };
  });
  const pairs = [];
  for (let i = 0; i < slots.length; i++) {
    const d = bfs(adj, slots[i].node);
    for (let j = i + 1; j < slots.length; j++) pairs.push({ a: slots[i].slot, b: slots[j].slot, hops: d[slots[j].node], distance: Math.round(dist(map.pos[slots[i].node], map.pos[slots[j].node])) });
  }
  return { reach, pairs };
}
const relSpread = xs => { const mx = Math.max(...xs), mn = Math.min(...xs); return mx ? (mx - mn) / mx : 0; };

// Everything wrong or worth knowing. errors block saving; warnings do not.
function validate(map) {
  const errors = [], warnings = [], n = map.pos.length;
  if (n < MIN_NODES) errors.push(`${n} nodes; at least ${MIN_NODES}`);
  if (n > MAX_NODES) errors.push(`${n} nodes; at most ${MAX_NODES}`);
  if (map.pos.some(p => !p.every(Number.isFinite))) errors.push('a node has a coordinate that is not a number');
  const seen = new Set();
  let loops = 0, dups = 0;
  for (const [a, b] of map.edges) {
    if (a === b) { loops++; continue; }
    const k = Math.min(a, b) + ',' + Math.max(a, b);
    if (seen.has(k)) dups++; else seen.add(k);
  }
  if (loops) errors.push(`${loops} edge${loops > 1 ? 's' : ''} join a node to itself`);
  if (dups) errors.push(`${dups} duplicate edge${dups > 1 ? 's' : ''}`);

  const placed = map.hq.map((v, i) => v != null ? i : -1).filter(i => i >= 0);
  if (placed.length === 1) errors.push('one HQ slot is set; use none (players place their own) or at least two');
  if (placed.length && placed.some((s, i) => s !== i)) errors.push(`HQ slots must start at 1 and have no gap (set: ${placed.map(s => s + 1).join(', ')})`);
  const hqNodes = map.hq.filter(v => v != null);
  if (new Set(hqNodes).size !== hqNodes.length) errors.push('two HQ slots are on the same node');
  const starSet = new Set(map.stars);
  if (hqNodes.some(v => starSet.has(v))) errors.push('an HQ is on a star node (an HQ replaces its star)');

  const adj = adjacency(map), { comp, sizes } = components(adj);
  const degree = adj.map(a => a.length);
  const stats = {
    nodes: n, edges: map.edges.length, stars: map.stars.length, hqs: hqNodes.length,
    avgDegree: n ? Math.round(2 * map.edges.length / n * 100) / 100 : 0,
    components: sizes.length, largest: Math.max(0, ...sizes), isolated: degree.filter(d => d === 0).length,
  };
  if (sizes.length > 1) warnings.push(`${sizes.length} separate pieces (${sizes.slice().sort((a, b) => b - a).join(', ')} nodes): ships cross between them only by teleporting`);
  if (!map.stars.length && n) warnings.push('no stars');
  let near = 0;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (dist(map.pos[i], map.pos[j]) < 1) near++;
  if (near) warnings.push(`${near} pair${near > 1 ? 's' : ''} of nodes closer than 1 unit apart`);

  let fair = null;
  if (!errors.length && hqNodes.length >= 2) {
    fair = fairness(map);
    if (new Set(hqNodes.map(v => comp[v])).size > 1) warnings.push('the HQs are not all in the same piece');
    const rn = fair.reach.map(x => x.nodes), rs = fair.reach.map(x => x.stars);
    if (relSpread(rn) > 0.25) warnings.push(`within ${FAIR_RADIUS} hops the HQs reach ${rn.join(' / ')} nodes: uneven`);
    if (Math.max(...rs) - Math.min(...rs) >= 3) warnings.push(`within ${FAIR_RADIUS} hops the HQs reach ${rs.join(' / ')} stars: uneven`);
    const close = fair.pairs.filter(p => p.hops >= 0 && p.hops < 5);
    if (close.length) warnings.push(`HQ ${close.map(p => `${p.a + 1}-${p.b + 1}`).join(', ')} only ${Math.min(...close.map(p => p.hops))} hops apart`);
  }
  return { errors, warnings, stats, fair };
}

// Spread `teams` HQs far apart in the largest piece, trying 24 starting points and keeping the fairest.
// Returns slot -> node; apply it with setHQs() (an HQ replaces the star it lands on).
function suggestHQ(map, teams) {
  teams = Math.max(2, Math.min(MAX_TEAMS, teams | 0));
  const adj = adjacency(map), { comp, sizes } = components(adj), starSet = new Set(map.stars);
  if (!sizes.length) return [null, null, null];
  const big = sizes.indexOf(Math.max(...sizes));
  const ids = [];
  for (let i = 0; i < comp.length; i++) if (comp[i] === big) ids.push(i);
  if (ids.length < teams) return [null, null, null];
  const c = [0, 0, 0];
  for (const i of ids) for (let k = 0; k < 3; k++) c[k] += map.pos[i][k] / ids.length;
  const starts = ids.slice().sort((a, b) => dist(map.pos[b], c) - dist(map.pos[a], c) || a - b).slice(0, 24);
  const trials = [];
  for (const s of starts) {
    const picks = [s], gap = new Float64Array(map.pos.length).fill(Infinity);
    while (picks.length < teams) {
      const last = map.pos[picks[picks.length - 1]];
      let best = -1, bd = -1;
      for (const i of ids) {
        gap[i] = Math.min(gap[i], dist(map.pos[i], last));
        if (gap[i] > bd) { bd = gap[i]; best = i; }
      }
      picks.push(best);
    }
    trials.push({ picks, cost: hqCost(adj, starSet, picks) });
  }
  // the four best starting triples, each improved by nudging one HQ at a time to a nearby node while that helps
  trials.sort((x, y) => x.cost - y.cost);
  let best = null;
  for (const t of trials.slice(0, 4)) {
    const picks = improveHQ(adj, starSet, t.picks), cost = hqCost(adj, starSet, picks);
    if (!best || cost < best.cost) best = { picks, cost };
  }
  return best.picks.concat([null, null, null]).slice(0, 3);
}
// How unfair a set of HQs is, in the same terms and weights quality() uses (0 = as good as it scores): what each HQ reaches
// early, how many stars that holds, how evenly the HQs are spaced, and whether any pair starts too close.
function hqCost(adj, stars, picks) {
  const set = new Set(picks), d = picks.map(p => bfs(adj, p)), rn = [], rs = [], hops = [];
  for (let i = 0; i < picks.length; i++) {
    let nodes = 0, st = 0;
    for (let v = 0; v < d[i].length; v++) if (d[i][v] > 0 && d[i][v] <= FAIR_RADIUS) { nodes++; if (stars.has(v) && !set.has(v)) st++; }
    rn.push(nodes); rs.push(st);
    for (let j = i + 1; j < picks.length; j++) hops.push(d[i][picks[j]]);
  }
  if (hops.some(h => h < 0)) return Infinity;
  const reach = relSpread(rn), starSp = Math.max(...rs) - Math.min(...rs), near = Math.min(...hops), pairs = (Math.max(...hops) - Math.min(...hops)) / Math.max(...hops);
  return 20 * (1 - band(reach, -1, 0, 0.12, 0.45)) + 10 * (1 - band(starSp, -1, 0, 1, 5)) + 15 * (1 - band(pairs, -1, 0, 0.2, 0.7)) + 15 * (1 - band(near, 1, 7, 99, 100)) + 0.01 * reach;
}
function improveHQ(adj, stars, picks) {
  let cost = hqCost(adj, stars, picks);
  for (let pass = 0; pass < 40; pass++) {
    let move = null;
    for (let slot = 0; slot < picks.length; slot++) {
      const near = bfs(adj, picks[slot], 3);
      for (let v = 0; v < near.length; v++) {
        if (near[v] <= 0 || picks.includes(v)) continue;
        const trial = picks.slice(); trial[slot] = v;
        const c = hqCost(adj, stars, trial);
        if (c < cost - 1e-9 && (!move || c < move.c)) move = { trial, c };
      }
    }
    if (!move) break;
    picks = move.trial; cost = move.c;
  }
  return picks;
}

// ── how good a strategy map is ───────────────────────────────────────────────
// Nodes whose removal splits their piece: where a line can be held. (Iterative Tarjan.)
function articulationPoints(adj) {
  const n = adj.length, disc = new Int32Array(n).fill(-1), low = new Int32Array(n), parent = new Int32Array(n).fill(-1), next = new Int32Array(n), cut = new Uint8Array(n);
  let time = 0;
  for (let s = 0; s < n; s++) {
    if (disc[s] >= 0) continue;
    let kids = 0;
    const stack = [s];
    disc[s] = low[s] = time++;
    while (stack.length) {
      const u = stack[stack.length - 1];
      if (next[u] < adj[u].length) {
        const v = adj[u][next[u]++];
        if (disc[v] < 0) { parent[v] = u; disc[v] = low[v] = time++; stack.push(v); if (u === s) kids++; }
        else if (v !== parent[u]) low[u] = Math.min(low[u], disc[v]);
      } else {
        stack.pop();
        const p = parent[u];
        if (p >= 0) { low[p] = Math.min(low[p], low[u]); if (p !== s && low[u] >= disc[p]) cut[p] = 1; }
      }
    }
    if (kids > 1) cut[s] = 1;
  }
  return cut.reduce((a, v) => a + v, 0);
}

// How thick the map is against how long: the smallest spread over the largest (principal axes of the node cloud).
// 1 = as deep as it is wide; near 0 = a sheet or a rod, which plays as 2D or 1D in a 3D game.
function depthRatio(pos) {
  const n = pos.length;
  if (n < 4) return 0;
  const c = [0, 0, 0];
  for (const p of pos) for (let k = 0; k < 3; k++) c[k] += p[k] / n;
  let a = 0, b = 0, d = 0, e = 0, f = 0, g = 0;                       // covariance: xx yy zz xy xz yz
  for (const p of pos) {
    const x = p[0] - c[0], y = p[1] - c[1], z = p[2] - c[2];
    a += x * x; b += y * y; d += z * z; e += x * y; f += x * z; g += y * z;
  }
  const q = (a + b + d) / 3, p1 = e * e + f * f + g * g, p2 = (a - q) ** 2 + (b - q) ** 2 + (d - q) ** 2 + 2 * p1;
  if (!(p2 > 0)) return 1;                                              // a perfect ball
  const pp = Math.sqrt(p2 / 6), B = [[(a - q) / pp, e / pp, f / pp], [e / pp, (b - q) / pp, g / pp], [f / pp, g / pp, (d - q) / pp]];
  const det = B[0][0] * (B[1][1] * B[2][2] - B[1][2] * B[2][1]) - B[0][1] * (B[1][0] * B[2][2] - B[1][2] * B[2][0]) + B[0][2] * (B[1][0] * B[2][1] - B[1][1] * B[2][0]);
  const phi = Math.acos(Math.max(-1, Math.min(1, det / 2))) / 3;
  const big = q + 2 * pp * Math.cos(phi), small = q + 2 * pp * Math.cos(phi + 2 * Math.PI / 3);
  return big > 0 ? Math.sqrt(Math.max(small, 0) / big) : 0;
}

// The raw numbers quality() judges. Fairness needs two or more HQs; without them those fields are null.
function metrics(map) {
  const n = map.pos.length, adj = adjacency(map), { comp, sizes } = components(adj);
  const big = sizes.indexOf(Math.max(...sizes, 0)), first = comp.indexOf(big);
  let diameter = 0;
  if (first >= 0) {                       // double sweep: a lower bound that is exact on most graphs of this kind
    const d1 = bfs(adj, first);
    let far = first;
    for (let i = 0; i < n; i++) if (d1[i] > d1[far]) far = i;
    diameter = Math.max(...bfs(adj, far));
  }
  const m = {
    nodes: n, edges: map.edges.length, avgDegree: n ? 2 * map.edges.length / n : 0, pieces: sizes.length, hqs: map.hq.filter(v => v != null).length,
    diameter, chokepoints: n ? articulationPoints(adj) / n : 0, depth: depthRatio(map.pos),
    reachSpread: null, starSpread: null, hqHops: null, pairSpread: null,
  };
  if (map.hq.filter(v => v != null).length >= 2) {
    const f = fairness(map), rn = f.reach.map(x => x.nodes), rs = f.reach.map(x => x.stars), hops = f.pairs.map(p => p.hops);
    m.reachSpread = relSpread(rn);
    m.starSpread = Math.max(...rs) - Math.min(...rs);
    if (hops.every(h => h >= 0)) { m.hqHops = Math.min(...hops); m.pairSpread = (Math.max(...hops) - Math.min(...hops)) / Math.max(...hops); }
  }
  return m;
}

// 0..1 for a number against a band: 1 inside [a, b], falling to 0 at lo and hi.
const band = (v, lo, a, b, hi) => v >= a && v <= b ? 1 : v <= lo || v >= hi ? 0 : v < a ? (v - lo) / (a - lo) : (hi - v) / (hi - b);
// ASSERTED, not measured against play: the bands and weights below are a first guess from looking at generated maps.
// Refutation: a map that scores high and plays badly, or low and plays well, in real games - then change the bands.
const QUALITY = [
  // name, weight, how to read the metric: [lo, full from, full to, hi]
  ['degree',      15, m => band(m.avgDegree, 2.5, 3.8, 6.2, 8)],
  ['span',        15, m => band(m.diameter / Math.cbrt(m.nodes), 1, 1.8, 4.5, 7)],        // maneuver room: long enough to flank, short enough to reach
  ['chokepoints', 10, m => band(m.chokepoints, 0, 0.03, 0.2, 0.45)],                     // somewhere to hold a line, not a tree (generated maps measure 1-5%)
  ['depth',       10, m => band(m.depth, 0.04, 0.3, 1, 1.1)],                              // a sheet or a rod is a 2D/1D map in a 3D game
  ['reach',       20, m => m.reachSpread === null ? 0 : band(m.reachSpread, -1, 0, 0.12, 0.45)],   // what each HQ can take early
  ['stars',       10, m => m.starSpread === null ? 0 : band(m.starSpread, -1, 0, 1, 5)],
  ['pairs',       15, m => m.pairSpread === null ? 0 : band(m.pairSpread, -1, 0, 0.2, 0.7)],       // HQs about equally far from each other
  ['separation',  15, m => m.hqHops === null ? 0 : band(m.hqHops, 1, 7, 99, 100)],        // nobody starts next door
];
// Gates: a map that fails one is not catalogued, whatever its score.
const GATES = [
  ['one piece', m => m.pieces === 1],
  ['3 HQs placed', m => m.hqs === 3],
  ['no stranded HQ', m => m.hqHops !== null],
];
function quality(map) {
  const v = validate(map), m = metrics(map), parts = {};
  let score = 0, weight = 0;
  for (const [name, w, f] of QUALITY) { parts[name] = Math.round(f(m) * 100) / 100; score += w * parts[name]; weight += w; }
  const fails = v.errors.slice();
  for (const [name, ok] of GATES) if (!ok(m)) fails.push('gate: ' + name);
  return { score: Math.round(score / weight * 100), pass: fails.length === 0, fails, metrics: m, parts };
}

// ── edits (the mapmaker calls these; they change `map` in place) ─────────────
const edgeKey = (a, b) => Math.min(a, b) + ',' + Math.max(a, b);
function setStar(map, i, on) {
  const at = map.stars.indexOf(i);
  if (on && at < 0 && !map.hq.includes(i)) map.stars.push(i);
  if (!on && at >= 0) map.stars.splice(at, 1);
}
function setHQ(map, slot, i) {            // i = null clears the slot; an HQ replaces a star and moves out of another slot
  if (i != null) { setStar(map, i, false); map.hq = map.hq.map(v => v === i ? null : v); }
  map.hq[slot] = i;
}
function setHQs(map, list) {              // replace all slots, e.g. with suggestHQ()'s answer
  map.hq = [null, null, null];
  list.slice(0, MAX_TEAMS).forEach((v, slot) => { if (v != null) setHQ(map, slot, v); });
}
function toggleEdge(map, a, b) {          // returns true if the edge now exists
  if (a === b) return false;
  const k = edgeKey(a, b), at = map.edges.findIndex(e => edgeKey(e[0], e[1]) === k);
  if (at >= 0) { map.edges.splice(at, 1); return false; }
  map.edges.push([Math.min(a, b), Math.max(a, b)]);
  return true;
}
function deleteNode(map, i) {
  const m = v => v > i ? v - 1 : v;
  map.pos.splice(i, 1);
  map.edges = map.edges.filter(e => e[0] !== i && e[1] !== i).map(e => [m(e[0]), m(e[1])]);
  map.stars = map.stars.filter(v => v !== i).map(m);
  map.hq = map.hq.map(v => v == null || v === i ? null : m(v));
}

// ── 3D models -> a point sampler ─────────────────────────────────────────────
// A model is { pos: number[] (x,y,z flat), tri: number[] (3 indices per triangle) }.
function meshFromFile(name, buffer) {
  const ext = (/\.([a-z0-9]+)$/i.exec(name) || [])[1];
  const lower = String(ext || '').toLowerCase();
  let mesh;
  if (lower === 'obj') mesh = parseOBJ(new TextDecoder().decode(buffer));
  else if (lower === 'glb') mesh = parseGLB(buffer);
  else if (lower === 'gltf') mesh = parseGLTF(JSON.parse(new TextDecoder().decode(buffer)), []);
  else throw new Error(`${name}: use .glb, .gltf or .obj (in Blender: File > Export > glTF 2.0, format glb)`);
  if (mesh.tri.length < 3) throw new Error(`${name} has no triangles`);
  return mesh;
}
// A .gltf already parsed as JSON, with its buffers in the order of json.buffers (an ArrayBuffer each, or null for one
// whose data is inside the JSON). For a model that keeps its geometry in an outside .bin.
function meshFromGLTF(json, buffers) {
  const mesh = parseGLTF(json, buffers || []);
  if (mesh.tri.length < 3) throw new Error('the model has no triangles');
  return mesh;
}
function parseOBJ(text) {
  const pos = [], tri = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim().split(/\s+/);
    if (t[0] === 'v') pos.push(+t[1], +t[2], +t[3]);
    else if (t[0] === 'f') {
      const idx = t.slice(1).map(s => { const i = parseInt(s, 10); return i < 0 ? pos.length / 3 + i : i - 1; });
      for (let k = 1; k + 1 < idx.length; k++) tri.push(idx[0], idx[k], idx[k + 1]);
    }
  }
  const n = pos.length / 3;
  if (tri.some(i => !(i >= 0 && i < n))) throw new Error('the .obj has a face that points at a vertex that does not exist');
  return { pos, tri };
}
function parseGLB(buf) {
  const dv = new DataView(buf);
  if (buf.byteLength < 20 || dv.getUint32(0, true) !== 0x46546C67) throw new Error('not a .glb file');
  let json = null, bin = null;
  for (let at = 12; at + 8 <= buf.byteLength;) {
    const len = dv.getUint32(at, true), type = dv.getUint32(at + 4, true);
    const data = buf.slice(at + 8, at + 8 + len);
    if (type === 0x4E4F534A) json = JSON.parse(new TextDecoder().decode(data));
    else if (type === 0x004E4942 && !bin) bin = data;
    at += 8 + len;
  }
  if (!json) throw new Error('the .glb has no JSON part');
  return parseGLTF(json, [bin]);
}
function parseGLTF(json, buffers) {
  const req = (json.extensionsRequired || []).filter(e => /draco|meshopt/i.test(e));
  if (req.length) throw new Error(`the model is compressed (${req[0]}); export it again without compression`);
  const bufs = (json.buffers || []).map((b, i) => {
    if (buffers[i]) return buffers[i];
    if (typeof b.uri === 'string' && b.uri.startsWith('data:')) {
      const raw = typeof atob === 'function' ? atob(b.uri.slice(b.uri.indexOf(',') + 1)) : Buffer.from(b.uri.slice(b.uri.indexOf(',') + 1), 'base64').toString('binary');
      const u = new Uint8Array(raw.length);
      for (let k = 0; k < raw.length; k++) u[k] = raw.charCodeAt(k);
      return u.buffer;
    }
    throw new Error('the .gltf points at an outside .bin file; export a single .glb instead');
  });
  const COMP = { 5120: [1, true], 5121: [1, false], 5122: [2, true], 5123: [2, false], 5125: [4, false], 5126: [4, true] };
  const TYPE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const NORM = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
  function read(ai) {
    const a = json.accessors[ai], bv = json.bufferViews[a.bufferView];
    if (a.sparse) throw new Error('sparse accessors are not supported');
    const [size] = COMP[a.componentType], comps = TYPE[a.type], stride = bv.byteStride || size * comps;
    const dv = new DataView(bufs[bv.buffer]), base = (bv.byteOffset || 0) + (a.byteOffset || 0), out = new Array(a.count * comps);
    for (let i = 0; i < a.count; i++) for (let c = 0; c < comps; c++) {
      const at = base + i * stride + c * size;
      let v;
      switch (a.componentType) {
        case 5120: v = dv.getInt8(at); break; case 5121: v = dv.getUint8(at); break;
        case 5122: v = dv.getInt16(at, true); break; case 5123: v = dv.getUint16(at, true); break;
        case 5125: v = dv.getUint32(at, true); break; default: v = dv.getFloat32(at, true);
      }
      if (a.normalized && NORM[a.componentType]) v = Math.max(v / NORM[a.componentType], -1);
      out[i * comps + c] = v;
    }
    return out;
  }
  const mul = (a, b) => { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
  const local = nd => {
    if (nd.matrix) return nd.matrix;
    const [x, y, z, w] = nd.rotation || [0, 0, 0, 1], [sx, sy, sz] = nd.scale || [1, 1, 1], [tx, ty, tz] = nd.translation || [0, 0, 0];
    return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
      2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
      2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1];
  };
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const nodes = json.nodes || [], pos = [], tri = [];
  const emit = (ni, parent) => {
    const nd = nodes[ni], m = mul(parent, local(nd));
    if (nd.mesh !== undefined) for (const pr of json.meshes[nd.mesh].primitives) {
      if (pr.mode !== undefined && pr.mode !== 4) continue;         // triangles only
      const p = read(pr.attributes.POSITION), base = pos.length / 3;
      for (let i = 0; i < p.length; i += 3) pos.push(m[0] * p[i] + m[4] * p[i + 1] + m[8] * p[i + 2] + m[12], m[1] * p[i] + m[5] * p[i + 1] + m[9] * p[i + 2] + m[13], m[2] * p[i] + m[6] * p[i + 1] + m[10] * p[i + 2] + m[14]);
      const idx = pr.indices !== undefined ? read(pr.indices) : Array.from({ length: p.length / 3 }, (_, i) => i);
      for (let i = 0; i + 2 < idx.length; i += 3) tri.push(base + idx[i], base + idx[i + 1], base + idx[i + 2]);
    }
    for (const c of nd.children || []) emit(c, m);
  };
  const scene = (json.scenes || [])[json.scene || 0];
  let roots = scene ? scene.nodes : null;
  if (!roots) { const kids = new Set(); nodes.forEach(nd => (nd.children || []).forEach(c => kids.add(c))); roots = nodes.map((_, i) => i).filter(i => !kids.has(i)); }
  for (const ni of roots) emit(ni, I);
  return { pos, tri };
}

// ── a model's skin as a graph that follows the model ─────────────────────────
// Linking nearby points by straight-line distance joins parts that are close in the AIR but far ALONG the surface (a chair's
// seat and its back, the two walls of a cup), and thinning those links at random makes the grid irregular. So for a model's
// SURFACE the graph is made on the surface itself:
//   1  weld the model's duplicate vertices (a glTF repeats them at every seam) and, if it is coarse, split its triangles so
//      there are plenty of vertices to choose from;
//   2  place the nodes by farthest-point sampling in distance ALONG the surface, then relax them (Lloyd) so the cells even out;
//   3  give every vertex to its nearest node along the surface (a geodesic Voronoi diagram): two nodes are neighbours where
//      their cells touch;
//   4  keep every Gabriel pair (no third node is nearer to both than they are to each other: the backbone, always) and each
//      of the other touching pairs with chance `links`;
//   5  join separate pieces of a model (parts that share no vertex) with one nearest link each.
// A piece with under 0.1% of the area (a screw, a sliver) gets no nodes. Real small parts - a mirror, a window, a
// door handle - sit well above that and keep their fair "one seed per piece" share; only true specks are cut.
class Heap {
  constructor() { this.k = []; this.v = []; this.val = 0; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v;
    let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {                                  // returns the smallest key; its value is left in .val
    const k = this.k, v = this.v, topK = k[0], topV = v[0], lastK = k.pop(), lastV = v.pop(), n = k.length;
    if (n) {
      let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= lastK) break; k[i] = k[c]; v[i] = v[c]; i = c; }
      k[i] = lastK; v[i] = lastV;
    }
    this.val = topV;
    return topK;
  }
}
function weldMesh(mesh) {
  if (mesh._weld) return mesh._weld;
  const { pos, tri } = mesh, nv = pos.length / 3, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pos[i + k]); hi[k] = Math.max(hi[k], pos[i + k]); }
  const eps = (Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) * 1e-6) || 1e-9, ids = new Map(), P = [], remap = new Int32Array(nv);
  for (let i = 0; i < nv; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], key = Math.round(x / eps) + ',' + Math.round(y / eps) + ',' + Math.round(z / eps);
    let id = ids.get(key);
    if (id === undefined) { id = P.length / 3; ids.set(key, id); P.push(x, y, z); }
    remap[i] = id;
  }
  const T = [];
  for (let t = 0; t < tri.length; t += 3) { const a = remap[tri[t]], b = remap[tri[t + 1]], c = remap[tri[t + 2]]; if (a !== b && b !== c && a !== c) T.push(a, b, c); }
  Object.defineProperty(mesh, '_weld', { value: { levels: [{ pos: Float64Array.from(P), tri: Int32Array.from(T) }] }, enumerable: false });
  return mesh._weld;
}
function refineMesh(w) {                   // every triangle into four, at the edge midpoints: still exactly on the surface
  const V = w.pos.length / 3, mid = new Map(), P = Array.from(w.pos), T = [];
  const m = (a, b) => {
    const key = a < b ? a * V + b : b * V + a;
    let id = mid.get(key);
    if (id === undefined) { id = P.length / 3; mid.set(key, id); P.push((w.pos[a * 3] + w.pos[b * 3]) / 2, (w.pos[a * 3 + 1] + w.pos[b * 3 + 1]) / 2, (w.pos[a * 3 + 2] + w.pos[b * 3 + 2]) / 2); }
    return id;
  };
  for (let t = 0; t < w.tri.length; t += 3) {
    const a = w.tri[t], b = w.tri[t + 1], c = w.tri[t + 2], ab = m(a, b), bc = m(b, c), ca = m(c, a);
    T.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  return { pos: Float64Array.from(P), tri: Int32Array.from(T) };
}
function triArea(P, a, b, c) {
  const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
}
// The welded (and, if coarse, refined) model as a vertex graph with edge lengths, kept on the model.
function skinGraph(mesh, want) {
  const cache = weldMesh(mesh);
  let lvl = 0;
  while (cache.levels[lvl].pos.length / 3 < want && cache.levels[lvl].tri.length / 3 < 250000 && lvl < 4) {
    if (!cache.levels[lvl + 1]) cache.levels[lvl + 1] = refineMesh(cache.levels[lvl]);
    lvl++;
  }
  const w = cache.levels[lvl];
  if (w.graph) return w.graph;
  const V = w.pos.length / 3, T = w.tri, seen = new Set(), eu = [], ev = [];
  for (let t = 0; t < T.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = T[t + e], b = T[t + (e + 1) % 3], lo = a < b ? a : b, hi = a < b ? b : a, key = lo * V + hi;
    if (!seen.has(key)) { seen.add(key); eu.push(lo); ev.push(hi); }
  }
  const off = new Int32Array(V + 1);
  for (let i = 0; i < eu.length; i++) { off[eu[i] + 1]++; off[ev[i] + 1]++; }
  for (let i = 0; i < V; i++) off[i + 1] += off[i];
  const fill = off.slice(0, V), adj = new Int32Array(off[V]), len = new Float64Array(off[V]);
  for (let i = 0; i < eu.length; i++) {
    const a = eu[i], b = ev[i], d = Math.hypot(w.pos[a * 3] - w.pos[b * 3], w.pos[a * 3 + 1] - w.pos[b * 3 + 1], w.pos[a * 3 + 2] - w.pos[b * 3 + 2]);
    adj[fill[a]] = b; len[fill[a]++] = d; adj[fill[b]] = a; len[fill[b]++] = d;
  }
  const comp = new Int32Array(V).fill(-1), stack = [];
  let nc = 0;
  for (let s = 0; s < V; s++) {
    if (comp[s] >= 0) continue;
    comp[s] = nc; stack.push(s);
    while (stack.length) { const u = stack.pop(); for (let e = off[u]; e < off[u + 1]; e++) { const v = adj[e]; if (comp[v] < 0) { comp[v] = nc; stack.push(v); } } }
    nc++;
  }
  const area = new Float64Array(nc);
  for (let t = 0; t < T.length; t += 3) area[comp[T[t]]] += triArea(w.pos, T[t], T[t + 1], T[t + 2]);
  const total = area.reduce((a, b) => a + b, 0), active = new Uint8Array(V);
  for (let v = 0; v < V; v++) active[v] = total > 0 && area[comp[v]] >= 0.001 * total ? 1 : 0;
  return (w.graph = { V, pos: w.pos, off, adj, len, comp, nc, area, total, active });
}
function relaxFrom(g, h, dist, owner) {    // Dijkstra: spread whatever is in the heap, changing only what a node takes over
  while (h.size) {
    const d = h.pop(), u = h.val;
    if (d > dist[u]) continue;
    for (let e = g.off[u]; e < g.off[u + 1]; e++) { const v = g.adj[e], nd = d + g.len[e]; if (nd < dist[v]) { dist[v] = nd; owner[v] = owner[u]; h.push(nd, v); } }
  }
}
function voronoiOf(g, seeds, dist, owner) {
  dist.fill(Infinity); owner.fill(-1);
  const h = new Heap();
  seeds.forEach((s, i) => { dist[s] = 0; owner[s] = i; h.push(0, s); });
  relaxFrom(g, h, dist, owner);
}
// One link between any two pieces that are not yet joined, nearest first, until everything is one piece.
function bridgePieces(pos, edges) {
  const n = pos.length, parent = Array.from({ length: n }, (_, i) => i);
  const find = x => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (const [a, b] of edges) parent[find(a)] = find(b);
  for (;;) {
    let best = null, bd = Infinity;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { if (find(i) === find(j)) continue; const d = dist(pos[i], pos[j]); if (d < bd) { bd = d; best = [i, j]; } }
    if (!best) return edges;
    edges.push(best); parent[find(best[0])] = find(best[1]);
  }
}
function surfaceGraph(mesh, n, p, r) {
  const g = skinGraph(mesh, Math.max(6 * n, 2000)), P = g.pos;
  const byComp = Array.from({ length: g.nc }, () => []);
  for (let v = 0; v < g.V; v++) if (g.active[v]) byComp[g.comp[v]].push(v);
  const pieces = byComp.map((vs, c) => ({ vs, area: g.area[c] })).filter(c => c.vs.length).sort((a, b) => b.area - a.area).slice(0, n);
  if (!pieces.length) throw new Error('the model has no surface to put nodes on');
  const dist = new Float64Array(g.V).fill(Infinity), owner = new Int32Array(g.V).fill(-1), heap = new Heap();
  let seeds = [];
  const addSeed = s => { owner[s] = seeds.length; seeds.push(s); dist[s] = 0; heap.push(0, s); relaxFrom(g, heap, dist, owner); };
  pieces.forEach(c => addSeed(c.vs[Math.floor(r() * c.vs.length)]));          // every piece gets one node, then...
  while (seeds.length < n) {                                                  // ...each new node goes where the surface is farthest from all of them
    let best = -1, bd = 0;
    for (let v = 0; v < g.V; v++) if (g.active[v] && dist[v] > bd && dist[v] < Infinity) { bd = dist[v]; best = v; }
    if (best < 0) break;
    addSeed(best);
  }
  for (let it = 0; it < 3; it++) {                                            // Lloyd: each node moves to the middle of its own cell
    voronoiOf(g, seeds, dist, owner);
    const sum = new Float64Array(3 * seeds.length), cnt = new Int32Array(seeds.length);
    for (let v = 0; v < g.V; v++) { const o = owner[v]; if (!g.active[v] || o < 0) continue; sum[3 * o] += P[3 * v]; sum[3 * o + 1] += P[3 * v + 1]; sum[3 * o + 2] += P[3 * v + 2]; cnt[o]++; }
    const bestD = new Float64Array(seeds.length).fill(Infinity), bestV = seeds.slice();
    for (let v = 0; v < g.V; v++) {
      const o = owner[v];
      if (!g.active[v] || o < 0) continue;
      const d = (P[3 * v] - sum[3 * o] / cnt[o]) ** 2 + (P[3 * v + 1] - sum[3 * o + 1] / cnt[o]) ** 2 + (P[3 * v + 2] - sum[3 * o + 2] / cnt[o]) ** 2;
      if (d < bestD[o]) { bestD[o] = d; bestV[o] = v; }
    }
    seeds = bestV;
  }
  voronoiOf(g, seeds, dist, owner);
  const m = seeds.length, nbr = Array.from({ length: m }, () => new Map());      // touching cells, and the surface distance between their nodes
  for (let u = 0; u < g.V; u++) {
    const a = owner[u];
    if (a < 0) continue;
    for (let e = g.off[u]; e < g.off[u + 1]; e++) {
      const v = g.adj[e], b = owner[v];
      if (v < u || b < 0 || b === a) continue;
      const d = dist[u] + g.len[e] + dist[v], old = nbr[a].get(b);
      if (old === undefined || d < old) { nbr[a].set(b, d); nbr[b].set(a, d); }
    }
  }
  const edges = [];
  for (let a = 0; a < m; a++) {
    for (const b of [...nbr[a].keys()].filter(x => x > a).sort((x, y) => x - y)) {
      const dab = nbr[a].get(b);
      let gabriel = true;
      for (const [c, dac] of nbr[a]) { if (c === b) continue; const dbc = nbr[b].get(c); if (dbc !== undefined && dac * dac + dbc * dbc < dab * dab) { gabriel = false; break; } }
      if (gabriel || r() < p) edges.push([a, b]);
    }
  }
  const pos = seeds.map(v => [P[3 * v], P[3 * v + 1], P[3 * v + 2]]);
  return { pos, edges: bridgePieces(pos, edges) };
}

// How faithful a graph is to the model it was made from: for each link, the distance ALONG the surface against the straight
// line. A link whose surface route is more than twice the straight line (or does not exist) jumps across air. `pos` is in
// the model's own units (generate's debug.raw.pos). Nodes are matched to the nearest vertex, so small ratios are noise.
function fidelity(mesh, pos, edges) {
  const g = skinGraph(mesh, 6000), P = g.pos, snap = pos.map(q => {
    let best = -1, bd = Infinity;
    for (let v = 0; v < g.V; v++) { const d = (P[3 * v] - q[0]) ** 2 + (P[3 * v + 1] - q[1]) ** 2 + (P[3 * v + 2] - q[2]) ** 2; if (d < bd) { bd = d; best = v; } }
    return best;
  });
  let shortcuts = 0, sum = 0;
  for (const [a, b] of edges) {
    const straight = dist(pos[a], pos[b]) || 1e-9, limit = straight * 2.5, dist2 = new Map(), h = new Heap();
    dist2.set(snap[a], 0); h.push(0, snap[a]);
    let found = Infinity;
    while (h.size) {
      const d = h.pop(), u = h.val;
      if (d > limit) break;
      if (u === snap[b]) { found = d; break; }
      if (d > dist2.get(u)) continue;
      for (let e = g.off[u]; e < g.off[u + 1]; e++) { const v = g.adj[e], nd = d + g.len[e]; if (nd < (dist2.has(v) ? dist2.get(v) : Infinity)) { dist2.set(v, nd); h.push(nd, v); } }
    }
    const ratio = found === Infinity ? Infinity : found / straight;
    if (ratio > 2) shortcuts++;
    sum += Math.min(ratio, 5);
  }
  return { edges: edges.length, shortcuts, shortcutShare: edges.length ? shortcuts / edges.length : 0, meanRatio: edges.length ? sum / edges.length : 0 };
}

// Is the straight line between two nodes inside the solid? (the same grid the volume sampler uses)
function solidTest(mesh) {
  volumeSampler(mesh, () => 0.5);                                              // builds and keeps the grid (throws for a model that is not a solid)
  const { G, lo, cy, cz, spans } = mesh._vol.ok;
  const inside = q => {
    const j = Math.floor((q[1] - lo[1]) / cy), k = Math.floor((q[2] - lo[2]) / cz);
    if (j < 0 || k < 0 || j >= G || k >= G) return false;
    const s = spans[j * G + k];
    for (let i = 0; i < s.length; i++) if (q[0] >= s[i][0] && q[0] <= s[i][1]) return true;
    return false;
  };
  // sampled every half grid cell, so a gap of a few cells cannot slip between samples; 90% must be inside (the grid is a
  // little rough at a wall, and a link that grazes the surface is fine)
  const step = 0.5 * Math.min(cy, cz);
  return (a, b) => {
    const m = Math.max(3, Math.min(64, Math.ceil(dist(a, b) / step)));
    let hits = 0;
    for (let i = 1; i <= m; i++) { const t = i / (m + 1); if (inside([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t])) hits++; }
    return hits >= Math.ceil(0.9 * m);
  };
}

// Points on the model's skin, area-weighted. The area table is kept on the model, so a seed search does not rebuild it.
function surfaceSampler(mesh, r) {
  const { pos, tri } = mesh, nt = tri.length / 3;
  const P = i => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
  if (!mesh._area) {
    const table = new Float64Array(nt);
    let sum = 0;
    for (let t = 0; t < nt; t++) {
      const a = P(tri[t * 3]), b = P(tri[t * 3 + 1]), c = P(tri[t * 3 + 2]);
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      sum += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
      table[t] = sum;
    }
    Object.defineProperty(mesh, '_area', { value: { cdf: table, total: sum }, enumerable: false });
  }
  const { cdf, total } = mesh._area;
  if (!(total > 0)) throw new Error('the model has no surface area');
  return () => {
    const x = r() * total;
    let lo = 0, hi = nt - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cdf[mid] < x) lo = mid + 1; else hi = mid; }
    const a = P(tri[lo * 3]), b = P(tri[lo * 3 + 1]), c = P(tri[lo * 3 + 2]);
    let u = r(), v = r();
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    return [a[0] + u * (b[0] - a[0]) + v * (c[0] - a[0]), a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]), a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2])];
  };
}

// Points inside a closed model. The model is cut into a 96 x 96 grid of rays along x; where a ray enters and leaves
// is kept, so "inside" is a lookup and a sample is exact along x and within a cell (1/96 of the model) across.
function volumeSampler(mesh, r) {
  // the grid is the slow part and does not depend on the seed: build it once per model (a failure is remembered too)
  if (!mesh._vol) {
    let built;
    try { built = { ok: buildVolume(mesh) }; } catch (e) { built = { err: e }; }
    Object.defineProperty(mesh, '_vol', { value: built, enumerable: false });
  }
  if (mesh._vol.err) throw mesh._vol.err;
  const { G, lo, cy, cz, spans, cdf, total } = mesh._vol.ok;
  return () => {
    let x = r() * total, l = 0, h = cdf.length - 1;
    while (l < h) { const mid = (l + h) >> 1; if (cdf[mid] < x) l = mid + 1; else h = mid; }
    x -= l ? cdf[l - 1] : 0;
    let px = spans[l][0][0];
    for (const [a, b] of spans[l]) { if (x <= b - a) { px = a + x; break; } x -= b - a; px = b; }
    return [px, lo[1] + (Math.floor(l / G) + r()) * cy, lo[2] + ((l % G) + r()) * cz];
  };
}
function buildVolume(mesh) {
  const G = 96, { pos, tri } = mesh, nt = tri.length / 3;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pos[i + k]); hi[k] = Math.max(hi[k], pos[i + k]); }
  const cy = (hi[1] - lo[1]) / G, cz = (hi[2] - lo[2]) / G;
  if (!(cy > 0 && cz > 0)) throw new Error('the model is flat; use surface');
  const hit = Array.from({ length: G * G }, () => []);
  const centre = (j, o, c) => o + (j + 0.5 + 0.0137) * c;                    // nudged so a ray never runs exactly along an edge
  for (let t = 0; t < nt; t++) {
    const ia = tri[t * 3] * 3, ib = tri[t * 3 + 1] * 3, ic = tri[t * 3 + 2] * 3;
    const ay = pos[ia + 1], az = pos[ia + 2], by = pos[ib + 1], bz = pos[ib + 2], cyy = pos[ic + 1], czz = pos[ic + 2];
    const den = (bz - czz) * (ay - cyy) + (cyy - by) * (az - czz);
    if (Math.abs(den) < 1e-12) continue;
    const j0 = Math.max(0, Math.floor((Math.min(ay, by, cyy) - lo[1]) / cy - 0.6)), j1 = Math.min(G - 1, Math.ceil((Math.max(ay, by, cyy) - lo[1]) / cy));
    const k0 = Math.max(0, Math.floor((Math.min(az, bz, czz) - lo[2]) / cz - 0.6)), k1 = Math.min(G - 1, Math.ceil((Math.max(az, bz, czz) - lo[2]) / cz));
    for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) {
      const py = centre(j, lo[1], cy), pz = centre(k, lo[2], cz);
      const l1 = ((bz - czz) * (py - cyy) + (cyy - by) * (pz - czz)) / den, l2 = ((czz - az) * (py - cyy) + (ay - cyy) * (pz - czz)) / den, l3 = 1 - l1 - l2;
      if (l1 >= 0 && l2 >= 0 && l3 >= 0) hit[j * G + k].push(l1 * pos[ia] + l2 * pos[ib] + l3 * pos[ic]);
    }
  }
  const spans = [], cdf = [];
  let total = 0;
  for (let c = 0; c < G * G; c++) {
    const xs = hit[c].sort((a, b) => a - b), iv = [];
    for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] > xs[i]) iv.push([xs[i], xs[i + 1]]);
    spans.push(iv);
    for (const [a, b] of iv) total += b - a;
    cdf.push(total);
  }
  if (!(total > 0)) throw new Error('the model is not a closed solid, so it has no inside; use surface');
  return { G, lo, cy, cz, spans, cdf, total };
}

return {
  FORMAT, VERSION, SCALE, SHAPES, MIN_NODES, MAX_NODES, MAX_TEAMS, FAIR_RADIUS, DEFAULTS,
  generate, fromCode, parseCode, recipeCode, normalizeRecipe, meshFromFile, meshFromGLTF, encodeMap, decodeMap, isCode, fromLibrary, load, fidelity,
  toJSON, stringify, parse, validate, fairness, suggestHQ, adjacency, components, bfs, metrics, quality, QUALITY,
  setStar, setHQ, setHQs, toggleEdge, deleteNode,
};
});
