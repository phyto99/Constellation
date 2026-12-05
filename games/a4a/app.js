import * as R from "./rules.js";

const q = new URLSearchParams(location.search);
const AUTO = q.get('auto') === '1';          // all teams are bots (watch mode)
const STOP = q.get('stop');                  // dev: freeze at a stage, for screenshots
const STOP_AT = Number(q.get('at') || 0);    // ...after this many game-seconds in it
const SPEED = Number(q.get('speed') || 1);
const IDLE = q.get('idle') === '1';          // dev: a human who never clicks Continue
const EMU = q.get('emu') === '1';            // dev: scripted human that clicks through the real UI

// The settings the admin's link carries (game.js: fields): one URL parameter per field key, matching
// GameDef.coerce (whole number, clamped, defaulted on anything unusable). window.craetioSettings reports
// this back so test/solo.mjs can prove a link opens the game in exactly the state the admin panel set.
const numSetting = (key, lo, hi, dflt) => {
  const raw = q.get(key), n = raw !== null && raw.trim() !== '' ? Number(raw) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : dflt;
};
const SETTING = {
  teams: numSetting('teams', 2, 9, 4), rounds: numSetting('rounds', 1, 5, 3), travels: numSetting('travels', 1, 3, 2),
  batch: numSetting('batch', 3, 9, 6), seed: numSetting('seed', 0, 4294967295, 0), deck: q.get('deck') !== null ? q.get('deck') : 'paintings',
};
window.craetioSettings = () => ({ ...SETTING });

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtM = (x) => `$${x.toFixed(1)}M`;
const fmtCash = (x) => `$${x.toFixed(1).replace(/\.0$/, '')}M`;
const sgn = (n) => (n > 0 ? `+${n}` : `${n}`);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const store = {
  get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private window */ } },
};

const LABEL = { countdown: 'Starting', nominate: 'Nominate', auction: 'Auction', travel: 'Travel', travelResult: 'Box office', curate: 'Curate', results: 'Game Over' };
const TYPE_NAME = { english: 'English', fixed: 'Fixed Price', dutch: 'Dutch', maxbid: 'Vickrey' };
const T_NOMINATE = 18, T_TRAVEL = 30, T_CURATE = 25, T_COUNT = 10;   // nominate shortened for dev iteration
const TRAVEL_ANIM_MS = 900;
const easeInOut = (p) => (p < 0.5 ? 2 * p * p : 1 - ((-2 * p + 2) ** 2) / 2);

let ART = [];
let WORLD_DATA = null;
let G = null;
const V = {
  decks: ['paintings'], sel: [], pop: null, node: null, price: '', order: [], stopped: false, hold: 0,
  page: 0, per: Number(store.get('a4a-per', 10)) || 10, mode: store.get('a4a-map', 'graph'), modalClosed: false, ctrl: {},
  travelAnim: [],
};

// ---------------------------------------------------------------- helpers

const me = () => G.teams.find((t) => t.human) || null;
const teamVars = (t) => `--main:${t.main};--dark:${t.dark};--tint:${t.tint}`;
const thumb = (a) => `art-sm/${a.id}.jpg`;
const code = (city) => R.CITY_CODE[city] || '???';
const bs = (m) => `--c:${m.main};--fg:${needsDarkText(m.main) ? '#000' : '#fff'}`;
const needsDarkText = (hex) => {
  const [r, g, b] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 90;
};

function ladder() {
  return R.ladderCities(G)
    .map((c) => ({ city: c, code: c ? code(c) : '???' }))
    .sort((a, b) => (a.city === null) - (b.city === null) || a.code.localeCompare(b.code));
}

// A painting card. Its colour is its region, as on the original My Collection cards.
function cardHTML(a, o = {}) {
  const col = R.regionColor(a.region);
  const rows = ladder().map((r) => {
    const s = r.city ? R.cityScore(a, r.city) : 0;
    return `<div class="lrow ${s === 0 ? 'zero' : ''} ${r.city ? '' : 'hid'}" style="--fill:${r.city ? (s / R.MAX_CITY_SCORE) * 100 : 0}%"><span class="chip">${r.code}</span></div>`;
  }).join('');
  const paid = G.paid[a.id];
  const foot = o.foot ?? (paid ? `<b>${G.teams[paid.team].id}</b> Paid ${fmtM(paid.amount)}` : '');
  return `<div class="card ${o.lg ? 'lg' : ''} ${o.cls || ''}" style="--c:${col.main};--d:${col.dark};--t:${col.tint}" ${o.attrs || ''}>
    ${a.bonus ? '<span class="star">★</span>' : ''}${o.tag ? `<span class="tag">${o.tag}</span>` : ''}
    <div class="t">${esc(a.title)}</div>
    <div class="s">${esc(a.artist)} | ${a.year ?? ''}<br>${esc(a.category || '')}</div>
    <div class="img"><img src="${thumb(a)}" alt="" loading="lazy"></div>
    <div class="ladder">${rows}</div>
    <div class="foot">${foot}</div>${o.extra || ''}
  </div>`;
}

// ---------------------------------------------------------------- bar, table

const LOGO = `<svg class="logo" width="108" height="48" viewBox="0 0 108 48" aria-label="Art for all">
  <rect x="2" y="2" width="104" height="28" fill="#fff" stroke="#000" stroke-width="2.5"/>
  <polygon points="4,4 36,4 20,16" fill="#00bde6"/><polygon points="4,4 20,16 4,28" fill="#7fe3f6"/>
  <polygon points="36,4 72,4 54,16" fill="#e4239b"/><polygon points="36,4 54,16 36,28" fill="#f2bd00"/>
  <polygon points="72,4 104,4 88,16" fill="#34c534"/><polygon points="104,4 88,16 104,28" fill="#e31b23"/>
  <polygon points="4,28 20,16 36,28" fill="#f2bd00"/><polygon points="36,28 54,16 72,28" fill="#7fd07f"/><polygon points="72,28 88,16 104,28" fill="#e31b23"/>
  <path d="M2 16H106M20 16L36 4M54 16L72 4M88 16L104 4" stroke="#000" stroke-width="1.6" fill="none"/>
  <text x="2" y="44" font-family="Source Sans 3, sans-serif" font-weight="800" font-size="14" fill="currentColor">Art for all</text></svg>`;

function nextStage() {
  const o = G.opts;
  switch (G.stage) {
    case 'countdown': return 'nominate';
    case 'nominate': return 'auction';
    case 'auction': return 'travel';
    case 'travel': case 'travelResult':
      return G.travelInRound < o.travels ? 'travel' : G.round < o.rounds ? 'nominate' : 'curate';
    case 'curate': return 'results';
    default: return '';
  }
}

function timerValue() {
  if (G.stage === 'auction') {
    const live = G.auctions.filter((x) => !x.a.done).map((x) => x.a.timeLeft);
    return live.length ? Math.max(0, ...live) : 0;
  }
  if (['countdown', 'nominate', 'travel', 'curate'].includes(G.stage)) return Math.max(0, G.timer);
  return null;
}

function renderBar() {
  const m = me();
  const t = timerValue();
  const base = m ? m.main : '#8fa3b8';
  $('bar').style.cssText = `background:${base};color:${needsDarkText(base) ? '#000' : '#fff'}`;
  $('bar').innerHTML = `${LOGO}
    <div class="phase">${G.stage === 'results' ? '' : LABEL[G.stage]}${t !== null ? ` - Seconds Remaining <span class="num" id="tnum">${t.toFixed(2)}</span>` : ''}</div>
    <div class="progress"><div>${Math.min(G.round, G.opts.rounds)} / ${G.opts.rounds} rounds of nominate, auction, ${G.opts.travels}x travel</div>
      <div>${G.travelNo} / ${G.opts.rounds * G.opts.travels} travel - next stage: ${nextStage()}</div></div>
    <div class="who">${m ? `you - ${m.id}` : 'bots'} - ${G.gameNo}</div>`;
}

function renderIntro() {
  $('intro').innerHTML = G.stage === 'curate'
    ? '<h1>Curate your works of art</h1><p>Arrange your artwork in a pleasing order, where one flows into the next.</p>' : '';
}

function scoreTable(withMe = true) {
  const rows = R.computeScores(G);
  const lead = Math.max(...rows.map((r) => r.total));
  const m = me();
  return `<table class="sc"><thead><tr><th class="empty"></th>
    <th>Visits</th><th>Harmony</th><th>Cash</th><th>Curate</th><th><small>Star</small>Bonus</th><th><small>Travel</small>Bonus</th><th>Total</th></tr></thead><tbody>
    ${rows.map((r) => {
      const t = G.teams[r.team];
      return `<tr class="${withMe && m && m.i === r.team ? 'me' : ''} ${G.stage === 'results' && r.total === lead ? 'lead' : ''}" style="${teamVars(t)}">
        <td class="team">${t.id}<span class="cash">${fmtCash(t.cash)}</span></td>
        <td>${r.visits}</td><td>${r.harmony}</td><td>${r.cash}</td><td>${r.curate}</td><td>${r.star}</td><td>${r.travel}</td><td class="total">${r.total}</td></tr>`;
    }).join('')}</tbody></table>`;
}
function renderScores() { $('scores').innerHTML = scoreTable(); }

// ---------------------------------------------------------------- map

function nodeXY(n) {
  if (V.mode === 'world') {
    const key = n.id === 'Mystery' && G.mysteryRevealed ? G.mysteryCity : n.id;
    return R.worldXY(...R.GEO[key]);
  }
  return [n.x, n.y];
}

function renderMap() {
  const map = G.map;
  const by = Object.fromEntries(map.nodes.map((n) => [n.id, n]));
  const m = me();
  const canGo = G.stage === 'travel' && m ? R.neighbors(map, m.pos).filter((n) => n !== 'Start') : [];
  const world = V.mode === 'world' && WORLD_DATA;
  const pos = Object.fromEntries(map.nodes.map((n) => [n.id, nodeXY(n)]));
  const edges = map.edges.map(([a, b]) => `<line class="edge" x1="${pos[a][0]}" y1="${pos[a][1]}" x2="${pos[b][0]}" y2="${pos[b][1]}"/>`).join('');

  const now = performance.now();
  const animating = {};   // team index -> eased progress 0..1, while its glide is still running
  for (const a of V.travelAnim) {
    if (!pos[a.from] || !pos[a.to]) continue;
    animating[a.team] = easeInOut(clamp((now - a.start) / TRAVEL_ANIM_MS, 0, 1));
  }
  // Every team sharing a node gets a slot; "natural" uses where teams actually are now (their arrival
  // already counts, even before the glide visually gets there), so a moving team's target slot is the
  // exact spot it will rest in - no reflow/snap once the glide ends. "from" reconstructs the slot a
  // team held at its old node just before leaving, as the start point of its glide.
  const fullAt = (id) => G.teams.filter((t) => t.pos === id);
  const slotOf = (id, teamI, natural) => {
    const arr = natural ? fullAt(id) : G.teams.filter((t) => t.pos === id || t.i === teamI);
    return { k: arr.findIndex((t) => t.i === teamI), cnt: arr.length };
  };
  const traveling = () => G.teams.filter((t) => animating[t.i] !== undefined);

  let nodes;
  if (world) {
    const geo = {};
    for (const n of map.nodes) {
      const [x, y] = pos[n.id];
      const size = n.id === 'Mystery' ? G.mysterySize : n.size;
      geo[n.id] = { x, y, r: n.start ? 3 : 3 + 7 * size ** 0.8 };
    }
    const worldSlotXY = (id, teamI, natural) => {
      const { k, cnt } = slotOf(id, teamI, natural);
      const g = geo[id];
      // a small city (or Start) has a tiny radius; widen the ring as more teams share it so dots don't overlap
      const placeR = g.r + 6.5 + Math.max(0, cnt - 3) * 3.5;
      const ang = Math.PI / 2 + (k * 2 * Math.PI) / cnt;
      return [g.x + placeR * Math.cos(ang), g.y + placeR * Math.sin(ang)];
    };
    nodes = map.nodes.map((n) => {
      const { x, y, r } = geo[n.id];
      const hidden = n.id === 'Mystery' && !G.mysteryRevealed;
      const size = n.id === 'Mystery' ? G.mysterySize : n.size;
      const label = n.start ? 'START' : hidden ? '?' : code(R.realCity(G, n.id));
      const sub = n.start || hidden ? '' : Math.round(size * 1e6).toLocaleString('en-US');
      const atAll = fullAt(n.id);
      const dots = atAll.map((t) => {
        if (animating[t.i] !== undefined) return '';
        const [dx, dy] = worldSlotXY(n.id, t.i, true);
        return `<circle class="dot" cx="${dx}" cy="${dy}" r="4.4" fill="${t.main}" stroke="${t.dark}"><title>${t.id}</title></circle>`;
      }).join('');
      const go = canGo.includes(n.id);
      const lift = atAll.length >= 4 ? 9 : 0;   // a 4th dot lands above the city
      return `<g class="wn ${go ? 'go' : ''} ${V.node === n.id ? 'sel' : ''}" data-act="${go ? 'node' : ''}" data-node="${esc(n.id)}">
        <circle class="wc ${hidden ? 'mys' : ''}" cx="${x}" cy="${y}" r="${r}"/>
        ${hidden ? `<text class="wq" x="${x}" y="${y}">?</text>` : ''}
        <text class="wl" x="${x}" y="${y - r - (sub ? 13 : 8) - lift}">${label}</text>${sub ? `<text class="wl2" x="${x}" y="${y - r - 4 - lift}">${sub}</text>` : ''}${dots}</g>`;
    }).join('');
    const travelDots = traveling().map((t) => {
      const a = V.travelAnim.find((x) => x.team === t.i);
      const [sx, sy] = worldSlotXY(a.from, t.i, false);
      const [dx, dy] = worldSlotXY(a.to, t.i, true);
      const p = animating[t.i];
      const x = sx + (dx - sx) * p, y = sy + (dy - sy) * p;
      return `<circle class="dot anim" cx="${x}" cy="${y}" r="4.4" fill="${t.main}" stroke="${t.dark}"><title>${t.id}</title></circle>`;
    }).join('');
    $('map').innerHTML = `<svg viewBox="0 0 ${R.WORLD.w} ${R.WORLD.h}" role="img" aria-label="World map">
      <rect width="${R.WORLD.w}" height="${R.WORLD.h}" fill="#f4f4f4"/>
      <path d="${WORLD_DATA.d}" fill="#d6d6d6" stroke="#d6d6d6" stroke-width=".5" fill-rule="evenodd"/>${edges}${nodes}${travelDots}</svg>`;
  } else {
    const graphSlotXY = (id, teamI, natural) => {
      const { k, cnt } = slotOf(id, teamI, natural);
      const node = by[id];
      const x = node.x + (k - (cnt - 1) / 2) * 27;
      const y = node.start ? node.y : node.y + node.r + 17;
      return [x, y];
    };
    nodes = map.nodes.map((n) => {
      const hidden = n.id === 'Mystery' && !G.mysteryRevealed;
      const name = n.start ? '' : hidden ? 'MYSTERY ISLAND' : R.realCity(G, n.id).toUpperCase();
      const size = n.id === 'Mystery' ? G.mysterySize : n.size;
      const val = n.start ? '' : hidden ? '?' : `${size.toFixed(1)}M`;
      const atAll = fullAt(n.id);
      const toks = atAll.map((t) => {
        if (animating[t.i] !== undefined) return '';
        const [x, y] = graphSlotXY(n.id, t.i, true);
        return `<circle class="token" cx="${x}" cy="${y}" r="13" fill="${t.main}" stroke="${t.dark}"/><text class="token-n" x="${x}" y="${y}">${t.i + 1}</text>`;
      }).join('');
      const go = canGo.includes(n.id);
      return `<g class="node ${hidden ? 'mystery' : ''} ${n.start ? 'start' : ''} ${go ? 'go' : ''} ${V.node === n.id ? 'sel' : ''}" data-act="${go ? 'node' : ''}" data-node="${esc(n.id)}">
        <circle class="c" cx="${n.x}" cy="${n.y}" r="${n.r}"/>
        ${name ? `<text class="name" x="${n.x}" y="${n.y - n.r - 9}">${esc(name)}</text>` : ''}
        ${val ? `<text class="val" x="${n.x}" y="${n.y}">${val}</text>` : ''}${toks}</g>`;
    }).join('');
    const travelToks = traveling().map((t) => {
      const a = V.travelAnim.find((x) => x.team === t.i);
      const [sx, sy] = graphSlotXY(a.from, t.i, false);
      const [dx, dy] = graphSlotXY(a.to, t.i, true);
      const p = animating[t.i];
      const x = sx + (dx - sx) * p, y = sy + (dy - sy) * p;
      return `<circle class="token anim" cx="${x}" cy="${y}" r="13" fill="${t.main}" stroke="${t.dark}"/><text class="token-n" x="${x}" y="${y}">${t.i + 1}</text>`;
    }).join('');
    $('map').innerHTML = `<svg viewBox="0 0 ${map.w} ${map.h}" role="img" aria-label="Map">${edges}${nodes}${travelToks}</svg>`;
  }
  $('map').className = `map ${world ? 'world' : 'graph'}`;
  $('maptoggle').innerHTML = ['graph', 'world'].map((k) => `<button class="${V.mode === k ? 'on' : ''}" data-act="mapmode" data-mode="${k}">${k === 'graph' ? 'Graph' : 'World'}</button>`).join('');
}

// ---------------------------------------------------------------- stage row (under the map)

function stageHTML() {
  const m = me();
  switch (G.stage) {
    case 'travel': case 'travelResult': return radialsHTML();
    case 'curate': return curateHTML();
    case 'results': return V.modalClosed
      ? '<div class="srow"><button class="btn go" data-act="reopen">Game Over</button><button class="btn" data-act="again">Play again</button></div>' : '';
    default: return '';
  }
}
function renderStage() { const h = stageHTML(); $('stage').innerHTML = h; $('stage').style.display = h ? '' : 'none'; }

function priceFor(node) {
  const m = me();
  return R.estTicket(R.attraction(G, m.i, R.realCity(G, node)));
}

function renderTravelModal() {
  const m = me();
  const open = G.stage === 'travel' && m && V.node;
  $('tmodal').style.display = open ? 'flex' : 'none';
  if (!open) return;
  const hidden = V.node === 'Mystery' && !G.mysteryRevealed;
  $('tmodal').innerHTML = `<div class="mbox small"><div class="mtitle">${hidden ? 'Mystery Island' : esc(R.realCity(G, V.node))}</div>
    <div class="mbody"><div class="row" style="justify-content:center">
      <label class="inl">Ticket $<input type="number" id="tprice" min="0" step="0.01" value="${V.price}"></label>
      <span class="muted">est $${priceFor(V.node).toFixed(2)}</span></div>
    <div class="row" style="justify-content:center"><button class="btn" data-act="tcancel">Cancel</button>
      <button class="btn go" data-act="travel">Travel</button></div></div></div>`;
}

function submitTravel() {
  const m = me();
  const moves = G.teams.map((t) => {
    if (m && t.i === m.i && V.node) {
      return { team: t.i, to: V.node, price: Math.max(0, Number($('tprice')?.value ?? V.price) || 0) };
    }
    return R.botTravel(G, t.i);
  });
  const froms = G.teams.map((t) => t.pos);
  const results = R.resolveTravel(G, moves);
  R.applyTravel(G, moves, results);
  const now = performance.now();
  V.travelAnim = moves.filter((mv) => froms[mv.team] !== mv.to).map((mv) => ({ team: mv.team, from: froms[mv.team], to: mv.to, start: now }));
  G.travelNo++;
  G.lastTravel = { moves, results, n: G.travelNo };
  G.radials.push(G.lastTravel);
  G.timer = 5;
  V.node = null;
  enter('travelResult');
}

// One chart for the whole round: inner ring = visits, outer ring = revenue,
// a slice for every team in every city.
// One chart per travel round: inner ring = visits, outer ring = revenue, a slice per team per city.
function radialSVG(lt, fresh) {
  const segs = [];
  for (const r of lt.results) for (const row of r.rows) segs.push({ ...row, city: r.city, node: r.node });
  segs.sort((a, b) => a.node.localeCompare(b.node) || a.team - b.team);
  const ring = (key, radius, width) => {
    const tot = segs.reduce((sum, x) => sum + x[key], 0);
    if (tot <= 0) return `<circle r="${radius}" fill="none" stroke="#e8e8e8" stroke-width="${width}"/>`;
    let off = 0;
    return segs.map((x) => {
      const len = (100 * x[key]) / tot;
      const c = `<circle class="seg" r="${radius}" fill="none" stroke="${G.teams[x.team].main}" stroke-width="${width}" pathLength="100" stroke-dasharray="${len} ${100 - len}" stroke-dashoffset="${-off}" style="--d:${len} ${100 - len}" data-tip="${G.teams[x.team].id} · ${code(x.city)}|$${Math.round(x.revenue * 1e6).toLocaleString('en-US')} earned|${Math.round(x.visits * 1e6).toLocaleString('en-US')} visits" transform="rotate(180)"></circle>`;
      off += len;
      return c;
    }).join('');
  };
  return `<div class="rad ${fresh ? 'anim' : ''}"><svg width="150" height="150" viewBox="-115 -115 230 230" role="img" aria-label="Travel ${lt.n}">
    ${ring('revenue', 88, 22)}${ring('visits', 62, 22)}</svg></div>`;
}
function radialsHTML() {
  if (!G.radials.length) return '';
  const last = G.radials.length - 1;
  return `<div class="srow radials">${G.radials.map((lt, i) => radialSVG(lt, G.stage === 'travelResult' && i === last)).join('')}</div>`;
}

function curateCards() {
  const n = V.order.length;
  return V.order.map((id, i) => cardHTML(G.byId[id], {
    attrs: `draggable="true" data-i="${i}" data-act="drag"`, foot: '',
    extra: `<div class="cslot"><div class="hv">${sgn(G.byId[id].harmony)}</div><div class="btns">
      <button data-act="mv" data-i="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''}>◀</button>
      <button data-act="mv" data-i="${i}" data-d="1" ${i === n - 1 ? 'disabled' : ''}>▶</button></div></div>`,
  })).join('');
}

function curateHTML() {
  const m = me();
  if (!m) return '';
  const flow = V.order.length < 3 ? '–' : R.curateScore(V.order.map((id) => G.byId[id].harmony));
  return `<div class="srow"><span class="flow">Flow <b id="flow">${flow}</b></span>
    <button class="btn go" style="${bs(m)}" data-act="done">Done</button></div>`;
}

function finishCurate() {
  const m = me();
  for (const t of G.teams) t.order = m && t.i === m.i ? V.order.slice() : R.botCurate(G, t.i);
  G.curated = true;
  V.modalClosed = false;
  enter('results');
}

// ---------------------------------------------------------------- gallery: nominate, then auction

function renderGallery() {
  const show = G.stage === 'nominate' || G.stage === 'auction';
  $('band-av').style.display = $('galctl').style.display = $('available').style.display = show ? '' : 'none';
  $('nominated').style.display = G.stage === 'nominate' ? '' : 'none';
  if (!show) { $('available').innerHTML = ''; $('galctl').innerHTML = ''; return; }
  if (G.stage === 'auction') { $('galctl').innerHTML = ''; $('available').innerHTML = auctionCards(); updateAuctions(true); dealCards(); return; }
  const m = me();
  const taken = nomIds();
  const ids = G.deck.filter((id) => !taken.has(id));
  const pages = Math.max(1, Math.ceil(ids.length / V.per));
  V.page = clamp(V.page, 0, pages - 1);
  const slice = ids.slice(V.page * V.per, (V.page + 1) * V.per);
  const quota = m ? R.quota(G, m.i) : 0;
  $('nominated').innerHTML = G.noms.length
    ? `<div class="subband">Nominated</div><div class="cards">${G.noms.map((n) => cardHTML(G.byId[n.artId], {
      cls: m && n.team === m.i ? 'pick' : '', attrs: m && n.team === m.i ? `data-act="unnom" data-id="${n.artId}"` : '',
      foot: `nominated by <b style="color:${G.teams[n.team].dark}">${G.teams[n.team].id}</b>`,
    })).join('')}</div>` : '';
  $('available').innerHTML = slice.map((id) => {
    const pop = V.pop === id
      ? `<select class="pop" data-id="${id}" size="5"><option value="">Select Bidding Type</option>${Object.entries(TYPE_NAME).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>` : '';
    return cardHTML(G.byId[id], { cls: m ? 'pick' : '', attrs: m ? `data-act="card" data-id="${id}"` : '', foot: '', extra: pop });
  }).join('');
  $('galctl').innerHTML = `<label class="inl">Per page <input type="number" id="per" min="4" max="100" value="${V.per}"></label>
    <span class="pager"><button data-act="page" data-d="-1" ${V.page === 0 ? 'disabled' : ''}>◀</button>
      Page ${V.page + 1} of ${pages}
      <button data-act="page" data-d="1" ${V.page >= pages - 1 ? 'disabled' : ''}>▶</button></span>
    ${m ? `<span>Nominated: ${nomCount(m.i)}/${quota}</span>` : ''}`;
}

// Each painting travels up from the bottom centre of the screen to its place on the grid, one after another.
const DEAL_MS = 1800, DEAL_GAP = 40;   // all cards launch together, only a hair of stagger for the fan look
const dealTime = (n) => (DEAL_MS + DEAL_GAP * Math.max(0, n - 1)) / 1000;
function dealCards() {
  const ox = window.innerWidth / 2;
  const oy = window.innerHeight + 160;
  document.querySelectorAll('#available .acard').forEach((el, i) => {
    const r = el.getBoundingClientRect();
    const dx = ox - (r.left + r.width / 2);
    const dy = oy - (r.top + r.height / 2);
    el.animate(
      [{ transform: `translate(${dx}px, ${dy}px) scale(.85)`, opacity: 0, offset: 0 },
        { transform: `translate(${dx * 0.3}px, ${dy * 0.3}px) scale(.95)`, opacity: 0, offset: 0.8 },
        { transform: 'none', opacity: 1 }],
      { duration: DEAL_MS, delay: i * DEAL_GAP, easing: 'cubic-bezier(.22,.8,.3,1)', fill: 'backwards' },
    );
  });
}

function auctionCards() {
  return G.auctions.map((x, i) => {
    x.slipped = false;   // fresh markup: a finished auction gets its slip again
    const art = G.byId[x.a.artId];
    const vk = x.a.type === 'maxbid' || x.a.type === 'english';
    const rowCls = x.a.type === 'english' ? 'vk-row dk-row' : 'vk-row';
    const dk = x.a.type === 'dutch';
    const box = dk
      ? `<div class="vk" id="ab${i}"><div class="vk-row dk-row" id="ac-c${i}"></div>
        <div class="vk-box"><span class="dk-l">Price:</span><span class="dk-p" id="ap${i}"></span></div><i id="at${i}" hidden></i><i id="aw${i}" hidden></i></div>`
      : vk
      ? `<div class="vk" id="ab${i}"><div class="${rowCls}" id="ac-c${i}"></div>
        <div class="vk-box"><span class="vk-tt"><span class="vk-t" id="at${i}">${x.a.timeLeft.toFixed(3)}</span><small>Sec. remaining</small></span><span class="vk-c"><span id="ap${i}"></span><small id="aw${i}"></small></span></div></div>`
      : `<div class="abox" id="ab${i}"><div class="atop"><span class="awho" id="aw${i}"></span></div>
      <div class="aprice" id="ap${i}"></div><div class="tbar"><i id="at${i}"></i></div><div class="actrl" id="ac-c${i}"></div></div>`;
    return `<div class="acard" id="ac${i}">${cardHTML(art, { foot: '', extra: box })}</div>`;
  }).join('');
}

function updateAuctions(full) {
  const m = me();
  const own = m ? m.i : -1;
  G.auctions.forEach((x, i) => {
    const a = x.a;
    if (!$(`ab${i}`)) return;
    const lead = a.leader != null ? G.teams[a.leader] : null;
    const soldTo = a.done && a.winner != null ? G.teams[a.winner] : null;
    if (x.slipped) return;
    if (a.done) {   // a small banner, like the original's - the card is allowed to shrink to it
      const box = $(`ab${i}`);
      box.className = 'slipbox';
      box.style.cssText = soldTo ? teamVars(soldTo) : '';
      box.textContent = soldTo ? `${soldTo.id} wins for ${fmtM(a.paid)}` : 'Unsold';
      x.slipped = true;
      return;
    }
    let who = '', big = '', ctrl = '', span = 15;
    if (a.done) { who = soldTo ? soldTo.id : 'unsold'; big = soldTo ? fmtM(a.paid) : '—'; }
    else if (a.type === 'english') {
      who = lead ? lead.id : ''; big = `Current Bid: ${a.price > 0 ? fmtM(a.price) : '—'}`;
      ctrl = m ? `<button class="vk-btn dk-btn" data-act="bid" data-i="${i}">Bid ${fmtM(R.nextBid(a))}</button>` : '';
    } else if (a.type === 'fixed') {
      span = 20; big = fmtM(a.price);
      ctrl = m ? `<button class="vk-btn dk-btn" data-act="accept" data-i="${i}">Buy ${fmtM(a.price)}</button>` : '';
    } else if (a.type === 'dutch') {
      span = 16; big = fmtM(a.price);
      ctrl = m && !a.done ? `<button class="vk-btn dk-btn" data-act="accept" data-i="${i}">Buy ${fmtM(a.price)}</button>` : '';
    } else {
      const mine = m ? a.maxes[own] : undefined;
      who = lead ? lead.id : '';
      big = `Current Bid: ${a.price > 0 ? fmtM(a.price) : '—'}`;
      ctrl = !m ? '' : `<div class="vk-maxrow"><input type="number" class="vk-in" id="abid${i}" min="0.1" step="0.5" placeholder="0"><button class="vk-maxbtn" data-act="maxbid" data-i="${i}">Bid Max: $<span id="vl${i}">0</span>M</button></div><div class="vk-mine" ${mine !== undefined ? `data-act="dropout" data-i="${i}" title="Click to drop out"` : ''}>Your Max: $${mine !== undefined ? mine : 0}M</div>`;
    }
    if (a.type === 'maxbid' && a.done) big = soldTo ? `Sold: ${fmtM(a.paid)}` : 'Unsold';
    const tint = soldTo || lead;
    $(`ab${i}`).style.cssText = tint ? teamVars(tint) : '';
    $(`aw${i}`).textContent = who;
    $(`ap${i}`).textContent = big;
    if (a.type === 'maxbid' || a.type === 'english') $(`at${i}`).textContent = a.done ? '0.000' : Math.max(0, a.timeLeft).toFixed(3);
    else {
      $(`at${i}`).style.width = a.done ? '0%' : `${clamp((a.timeLeft / span) * 100, 0, 100)}%`;
      $(`at${i}`).style.background = tint ? tint.main : '#999';
    }
    const sig = `${a.done}|${a.leader}|${a.price}|${a.maxes ? a.maxes[own] : ''}`;
    if (full || V.ctrl[i] !== sig) {
      const typed = $(`abid${i}`)?.value;
      $(`ac-c${i}`).innerHTML = ctrl;
      if (typed && $(`abid${i}`)) { $(`abid${i}`).value = typed; if ($(`vl${i}`)) $(`vl${i}`).textContent = typed; }
      V.ctrl[i] = sig;
    }
    const fs = a.type === 'dutch' ? String(a.done) : `${a.leader}|${a.price}`;
    if (V.flash[i] !== undefined && V.flash[i] !== fs) { const b = $(`ab${i}`); b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash'); }
    V.flash[i] = fs;
    if (a.done) $(`ac${i}`).querySelector('.foot').innerHTML = soldTo ? `<b>${soldTo.id}</b> Paid ${fmtM(a.paid)}` : 'unsold';
  });
}

function startAuctions(noms) {
  G.auctions = noms.map((n) => ({
    a: R.makeAuction(n.type, n.artId, G.teams.length, G.rng), maxes: R.botMaxes(G, n.artId), nom: n, applied: false,
  }));
  V.ctrl = {}; V.flash = {}; V.hold = 0;
  enter('auction');
}

function finishAuction(x) {
  const a = x.a;
  if (a.winner != null) {
    const t = G.teams[a.winner];
    t.owned.push(a.artId);
    t.cash -= a.paid;
    G.paid[a.artId] = { team: a.winner, amount: a.paid };
  }
  G.deck = G.deck.filter((id) => id !== a.artId);
  x.applied = true;
  renderScores(); renderCollection();
}

const nomIds = () => new Set(G.noms.map((n) => n.artId));
const nomCount = (team) => G.noms.filter((n) => n.team === team).length;

// Bots nominate at random moments, so you see their picks arrive.
function planBots() {
  G.plan = [];
  const quick = !me();
  for (const t of G.teams) {
    if (t.human) continue;
    for (let k = 0; k < R.quota(G, t.i); k++) G.plan.push({ team: t.i, at: quick ? 0.3 + G.rng() * 1.2 : 1.5 + G.rng() * 9 });
  }
}

function addNom(team, artId, type) {
  if (G.stage !== 'nominate' || nomIds().has(artId) || nomCount(team) >= R.quota(G, team)) return;
  G.noms.push({ team, artId, type });
  if (G.noms.length >= G.opts.batch) startAuctions(G.noms.slice());
  else renderGallery();
}

function botNom(team) {
  const [n] = R.botNominate(G, team, nomIds(), 1);
  if (n) addNom(team, n.artId, n.type);
}

function fillNominations() {
  for (const t of G.teams) {
    for (let k = nomCount(t.i); k < R.quota(G, t.i); k++) { if (G.stage !== 'nominate') return; botNom(t.i); }
  }
}

// ---------------------------------------------------------------- collection

// Yours first at full size; the other teams below, small, bands touching.
function renderCollection() {
  const m = me();
  const block = (t, mine) => {
    const ids = t.order.length ? t.order : t.owned;
    const cards = G.stage === 'curate' && mine ? curateCards() : ids.map((id) => cardHTML(G.byId[id])).join('');
    return `<div class="tcol ${mine ? 'mine' : 'other'}" style="${teamVars(t)}"><div class="mine-head" style="${teamVars(t)}">${mine ? 'My Collection' : t.id}</div><div class="cards ${ids.length ? '' : 'none'}">${cards}</div></div>`;
  };
  const others = G.teams.filter((t) => !m || t.i !== m.i);
  $('collections').innerHTML = `${m ? `<div class="yours">${block(m, true)}</div>` : ''}<div class="others">${others.map((t) => block(t, false)).join('')}</div>`;
}

let lastCount = null;
function renderCountdown() {
  const el = $('bigcount');
  if (G.stage !== 'countdown') { el.textContent = ''; $('bigcount-out').textContent = ''; lastCount = null; return; }
  const n = Math.max(1, Math.ceil(G.timer));
  if (n === lastCount) return;
  if (lastCount !== null) {
    const out = $('bigcount-out');
    out.textContent = lastCount;   // the old digit fades up and out while the new one fades in
    out.classList.remove('leave');
    void out.offsetWidth;
    out.classList.add('leave');
  }
  lastCount = n;
  el.textContent = n;
  el.classList.remove('pop');
  void el.offsetWidth;   // restart the fade-up even when the same digit reappears later
  el.classList.add('pop');
}

function renderModal() {
  const open = G.stage === 'results' && !V.modalClosed;
  $('modal').style.display = open ? 'flex' : 'none';
  if (!open) return;
  const rows = R.computeScores(G);
  const best = rows.slice().sort((a, b) => b.total - a.total)[0];
  const w = G.teams[best.team];
  $('modal').innerHTML = `<div class="mbox"><div class="mtitle"><button class="x" data-act="close" aria-label="Close">✖</button>Game Over</div>
    <div class="mbody">${scoreTable()}<div class="win"><b style="color:${w.dark}">${w.id}</b> wins with <b>${best.total}</b></div>
    <div class="row" style="justify-content:center"><button class="btn go" data-act="again">Play again</button></div></div></div>`;
}

function render() {
  if (!G) return;
  $('mapwrap').style.display = G.stage === 'nominate' || G.stage === 'auction' ? 'none' : '';
  renderTravelModal();
  renderBar(); renderIntro(); renderScores(); renderMap(); renderStage(); renderGallery(); renderCollection(); renderModal(); renderCountdown();
}

// ---------------------------------------------------------------- flow

function enter(stage) {
  G.stage = stage;
  G.stageT = 0;
  const m = me();
  if (stage === 'countdown') G.timer = T_COUNT;
  if (stage === 'nominate') { G.timer = T_NOMINATE; V.pop = null; V.page = 0; G.noms = []; planBots(); }
  if (stage === 'travel') { G.travelInRound++; G.timer = T_TRAVEL; V.node = null; }
  if (stage === 'curate') {
    G.timer = T_CURATE;
    if (m) V.order = R.shuffle(m.owned, G.rng);
  }
  render();
}

function afterTravel() {
  if (G.travelInRound < G.opts.travels) return enter('travel');
  G.travelInRound = 0;
  if (G.round < G.opts.rounds) { G.round++; return enter('nominate'); }
  enter('curate');
}

function step(dt) {
  G.stageT += dt;
  const m = me();
  if (G.stage === 'countdown') {
    G.timer -= dt;
    if (G.timer <= 0) enter('nominate');
  } else if (G.stage === 'nominate') {
    G.timer -= dt;
    for (const p of G.plan) {
      if (p.done || G.stageT < p.at) continue;
      p.done = true;
      botNom(p.team);
      if (G.stage !== 'nominate') return;
    }
    if (G.timer <= 0) fillNominations();
  } else if (G.stage === 'auction') {
    if (G.stageT < dealTime(G.auctions.length)) return;
    for (const x of G.auctions) {
      if (!x.a.done) R.tickAuction(x.a, dt, G.rng, x.maxes);
      if (x.a.done && !x.applied) finishAuction(x);
    }
    if (G.auctions.every((x) => x.applied)) {
      V.hold += dt;
      if (V.hold > 2) { G.auctions = []; enter('travel'); }
    }
  } else if (G.stage === 'travel') {
    G.timer -= dt;
    if (G.timer <= 0 || (!m && G.stageT > 1.5)) {
      if (m && !V.node) V.node = R.botTravel(G, m.i).to;
      if (m && !V.price) V.price = priceFor(V.node).toFixed(2);
      submitTravel();
    }
  } else if (G.stage === 'travelResult') {
    G.timer -= dt;
    if (G.timer <= 0) afterTravel();
  } else if (G.stage === 'curate') {
    G.timer -= dt;
    if (G.timer <= 0 || (!m && G.stageT > 1.5)) finishCurate();
  }
}

let last = performance.now();
setInterval(() => {
  const now = performance.now();
  let dt = Math.min(0.25, (now - last) / 1000) * SPEED;
  last = now;
  if (!G || V.stopped) return;
  while (dt > 0) {
    const d = Math.min(0.1, dt);
    step(d);
    dt -= d;
    if (STOP === G.stage && G.stageT >= STOP_AT && (G.stage !== 'auction' || G.auctions.length)) { V.stopped = true; break; }
  }
  const t = timerValue();
  if (t !== null && $('tnum')) $('tnum').textContent = t.toFixed(2);
  if (G.stage === 'countdown') renderCountdown();
  if (G.stage === 'auction') updateAuctions(false);
  if (V.travelAnim.length) {
    V.travelAnim = V.travelAnim.filter((a) => now - a.start < TRAVEL_ANIM_MS);
    renderMap();
  }
  if (V.stopped) { render(); document.body.dataset.ready = G.stage; document.title = `Art for All [${G.stage}]`; }
}, 50);

// ---------------------------------------------------------------- input

document.addEventListener('click', (e) => {
  if (G && V.pop && !e.target.closest('.card.pick')) { V.pop = null; renderGallery(); }
  const el = e.target.closest('[data-act]');
  if (!el || !G) return;
  const act = el.dataset.act;
  const m = me();
  const i = Number(el.dataset.i);
  if (act === 'card' && m) {
    if (e.target.closest('.pop')) return;
    const id = el.dataset.id;
    if (nomCount(m.i) >= R.quota(G, m.i)) return;
    V.pop = V.pop === id ? null : id;
    renderGallery();
  }
  else if (act === 'unnom' && m) { G.noms = G.noms.filter((n) => !(n.artId === el.dataset.id && n.team === m.i)); renderGallery(); }
  else if (act === 'page') { V.page += Number(el.dataset.d); renderGallery(); }
  else if (act === 'bid' && m) { const a = G.auctions[i].a; if (R.placeBid(a, m.i, R.nextBid(a))) updateAuctions(true); }
  else if (act === 'accept' && m) { R.buyNow(G.auctions[i].a, m.i); updateAuctions(true); }
  else if (act === 'dropout' && m) { R.dropOut(G.auctions[i].a, m.i); updateAuctions(true); }
  else if (act === 'maxbid' && m) {
    const v = Number($(`abid${i}`)?.value);
    if (v >= R.MIN_BID && R.placeBid(G.auctions[i].a, m.i, v)) updateAuctions(true); else toast('Enter a higher max');
  }
  else if (act === 'node' && el.dataset.node) { V.node = el.dataset.node; V.price = priceFor(V.node).toFixed(2); renderMap(); renderTravelModal(); }
  else if (act === 'travel') { V.price = $('tprice').value; submitTravel(); }
  else if (act === 'tcancel') { V.node = null; renderMap(); renderTravelModal(); }
  else if (act === 'mv') {
    const d = Number(el.dataset.d);
    [V.order[i], V.order[i + d]] = [V.order[i + d], V.order[i]];
    renderCollection(); renderStage();
  }
  else if (act === 'done') finishCurate();
  else if (act === 'mapmode') { V.mode = el.dataset.mode; store.set('a4a-map', V.mode); renderMap(); }
  else if (act === 'close') { V.modalClosed = true; renderModal(); renderStage(); }
  else if (act === 'reopen') { V.modalClosed = false; renderModal(); renderStage(); }
  else if (act === 'deckdel') { if (V.decks.length > 1) { V.decks = V.decks.filter((k) => k !== el.dataset.k); renderDeckPills(); } }
  else if (act === 'again') { $('modal').style.display = 'none'; showSetup(); }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id?.startsWith('abid')) e.target.nextElementSibling?.click();
  if (e.key === 'Enter' && e.target.id === 'tprice') document.querySelector('[data-act=travel]')?.click();
});
document.addEventListener('input', (e) => {
  if (e.target.id?.startsWith('abid') && $(`vl${e.target.id.slice(4)}`)) $(`vl${e.target.id.slice(4)}`).textContent = e.target.value || 0;
});
document.addEventListener('change', (e) => {
  if (e.target.id === 's-add' && e.target.value) { V.decks.push(e.target.value); renderDeckPills(); }
  if (e.target.classList?.contains('pop') && e.target.value && G.stage === 'nominate') {
    const m = me();
    V.pop = null;
    if (m) addNom(m.i, e.target.dataset.id, e.target.value);
  }
  if (e.target.id === 'per') { V.per = clamp(Number(e.target.value) || 10, 4, 100); store.set('a4a-per', V.per); V.page = 0; renderGallery(); }
});

// drag and drop for the curate row
let dragFrom = null;
document.addEventListener('dragstart', (e) => { const c = e.target.closest?.('[data-act=drag]'); if (c) { dragFrom = Number(c.dataset.i); e.dataTransfer.effectAllowed = 'move'; } });
document.addEventListener('dragover', (e) => { if (dragFrom !== null && e.target.closest?.('[data-act=drag]')) e.preventDefault(); });
document.addEventListener('drop', (e) => {
  const c = e.target.closest?.('[data-act=drag]');
  if (c && dragFrom !== null) {
    e.preventDefault();
    const [x] = V.order.splice(dragFrom, 1);
    V.order.splice(Number(c.dataset.i), 0, x);
    dragFrom = null;
    renderCollection(); renderStage();
  }
});

// hover details on the radials: exact money and visits
const tip = document.createElement('div');
tip.className = 'tip';
document.body.appendChild(tip);
document.addEventListener('mousemove', (e) => {
  const seg = e.target.closest?.('.seg');
  if (!seg) { tip.style.display = 'none'; return; }
  const [who, money, visits] = seg.dataset.tip.split('|');
  tip.innerHTML = `<b>${who}</b><br>${money}<br>${visits}`;
  tip.style.display = 'block';
  tip.style.left = `${e.clientX + 14}px`;
  tip.style.top = `${e.clientY + 14}px`;
});

let toastT;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2200);
}

// ---------------------------------------------------------------- setup

function deckOptions() {
  const decks = {};
  for (const a of ART) decks[a.deck] = (decks[a.deck] || 0) + 1;
  const painting = ART.filter((a) => a.category === 'Painting').length;
  return [['paintings', `Paintings only - ${painting} cards`], ['all', `All paintings - ${ART.length} cards`],
    ...Object.entries(decks).filter(([k]) => k).sort().map(([k, n]) => [k, `${k} - ${n} cards`])];
}

// Selected decks show as removable pills: "Family - 15 cards (x)".
function renderDeckPills() {
  const all = Object.fromEntries(deckOptions());
  $('s-pills').innerHTML = V.decks.map((k) => `<span class="pill">${esc(all[k] || k)}<button class="x" data-act="deckdel" data-k="${esc(k)}" aria-label="Remove">✕</button></span>`).join('');
  const rest = Object.entries(all).filter(([k]) => !V.decks.includes(k));
  $('s-add').innerHTML = `<option value="">+ Add a deck</option>${rest.map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join('')}`;
  $('s-add').style.display = rest.length ? '' : 'none';
}

function showSetup() {
  V.stopped = false;
  V.decks = SETTING.deck.split(',');
  const sel = (id, label, opts, cur) => `<label class="f">${label}<select id="${id}">${opts.map((o) => `<option ${String(o) === String(cur) ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`;
  $('overlay').style.display = 'flex';
  $('overlay').innerHTML = `<div class="setup"><h1>Art for all</h1>
    <div class="grid">
      ${sel('s-teams', 'Teams', [2, 3, 4, 5, 6, 7, 8, 9], SETTING.teams)}
      <label class="f">You play<select id="s-human">${R.TEAMS.map((t, i) => `<option value="${i}">${t.id}</option>`).join('')}<option value="-1" ${AUTO ? 'selected' : ''}>nobody</option></select></label>
      ${sel('s-rounds', 'Rounds', [1, 2, 3, 4, 5], SETTING.rounds)}
      ${sel('s-travels', 'Travels per round', [1, 2, 3], SETTING.travels)}
      ${sel('s-batch', 'Paintings per auction', [3, 4, 5, 6, 7, 8, 9], SETTING.batch)}
      ${sel('s-per', 'Paintings shown at once', [6, 8, 10, 12, 16, 20], V.per)}
      <div class="f wide">Decks<div class="pills" id="s-pills"></div><select id="s-add"></select></div>
      <label class="f">Seed<input type="number" id="s-seed" value="${SETTING.seed || Math.floor(Math.random() * 99999)}"></label>
    </div>
    <div class="row"><button class="btn go" id="s-go">Start</button></div></div>`;
  renderDeckPills();
  $('s-go').onclick = () => {
    const human = Number($('s-human').value);
    V.per = Number($('s-per').value) || 10;
    store.set('a4a-per', V.per);
    startGame({
      teams: Number($('s-teams').value), rounds: Number($('s-rounds').value), travels: Number($('s-travels').value),
      batch: Number($('s-batch').value), deck: V.decks.slice(), seed: Number($('s-seed').value) || 1,
      auto: human < 0, human: Math.max(0, human),
    });
  };
}

function startGame(opts) {
  try { G = R.newGame(ART, opts); } catch (err) { toast(err.message); return; }
  G.paid = {};
  G.gameNo = String(100000 + Math.floor(G.rng() * 899999));
  G.travelInRound = 0; G.travelNo = 0; G.stageT = 0; G.radials = [];
  Object.assign(V, { sel: [], pop: null, node: null, price: '', stopped: false, page: 0, ctrl: {}, modalClosed: false });
  $('overlay').style.display = 'none';
  enter('countdown');
  window.__a4a = { G, V, R };
  if (EMU) import("./dev-human.js");
}

(async function boot() {
  const [art, world] = await Promise.all([fetch('data/artworks.json').then((r) => r.json()), fetch('data/world.json').then((r) => r.json())]);
  ART = art; WORLD_DATA = world;
  $('overlay').style.display = 'none';
  if (q.get('mode')) V.mode = q.get('mode');
  // The admin panel already asked for these; a link that carries any of them starts straight in,
  // instead of asking the player to redo the same setup the admin already did.
  const ADMIN_SET = ['teams', 'rounds', 'travels', 'batch', 'seed', 'deck'].some((k) => q.has(k));
  if (AUTO || q.get('start') === '1' || ADMIN_SET) {
    startGame({
      teams: SETTING.teams, rounds: SETTING.rounds, travels: SETTING.travels,
      batch: SETTING.batch, deck: SETTING.deck.split(','), seed: SETTING.seed || 1, auto: AUTO, human: 0,
    });
  } else showSetup();
})();
