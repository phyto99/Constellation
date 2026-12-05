// A4A rules: pure logic, no DOM. Every number marked ASSUMED is a reconstruction,
// not something read off the original game; tune them in one place here.

export const MIN_BID = 0.1;            // $M, smallest bid step
export const ETP_PER_SCORE = 0.02;     // ASSUMED: estimated ticket price ($) per point of attraction
export const SPEND_PER_VISIT = 8;      // ASSUMED: calibrated so a lone team at its estimated price earns 4 x ETP x market(M)
export const STAR_BONUS = 10;          // ASSUMED: points per starred painting owned
export const TRAVEL_BONUS = 5;         // ASSUMED: points per distinct city visited
export const MAX_CITY_SCORE = 10;      // top of the per-city ladder (data max)

// Flat world view: equirectangular, must match scripts/make_world.py.
export const WORLD = { w: 1000, h: 383, latTop: 80, latBottom: -58 };
export function worldXY(lon, lat) {
  return [((lon + 180) / 360) * WORLD.w, ((WORLD.latTop - lat) / (WORLD.latTop - WORLD.latBottom)) * WORLD.h];
}
export const GEO = {   // [lon, lat]; Mystery and Start sit in the Atlantic; nudges keep London/Paris apart
  Mystery: [-32, 57], London: [-6, 54], Moscow: [37.6, 55.8], 'New York': [-74, 40.7], Paris: [5, 46.5],
  Tokyo: [139.7, 35.7], Shanghai: [121.5, 31.2], Dubai: [55.3, 25.2], 'Mexico City': [-99.1, 19.4],
  'Cape Town': [18.4, -33.9], 'São Paulo': [-46.6, -23.5], Start: [-22, -38],
  'Los Angeles': [-118.2, 34.05], Jakarta: [106.8, -6.2], Mumbai: [72.9, 19.1],
  Sydney: [151.2, -33.9], Lagos: [3.4, 6.5], Cairo: [31.2, 30.0],
};

// Team colours sampled from the original Game Over screen: main = bar, dark = name text, tint = row.
export const TEAMS = [
  { id: 'cyan',    main: '#00fffe', dark: '#006666', tint: '#d9ffff' },
  { id: 'red',     main: '#ff0010', dark: '#ff0010', tint: '#ffdada' },
  { id: 'gold',    main: '#ffd936', dark: '#665710', tint: '#fffadc' },
  { id: 'blue',    main: '#1600f9', dark: '#1600f9', tint: '#dad9fd' },
  { id: 'lime',    main: '#00ff3d', dark: '#006712', tint: '#d9ffdc' },
  { id: 'magenta', main: '#ff00fa', dark: '#ff00fa', tint: '#ffd9fd' },
  { id: 'orange',  main: '#ffa529', dark: '#66420b', tint: '#fff2db' },
  { id: 'brown',   main: '#a6272c', dark: '#a6272c', tint: '#f2e0e0' },
  { id: 'green',   main: '#008219', dark: '#008219', tint: '#d9eddb' },
];

// Painting colour = its region (hues sampled from the original My Collection cards).
const REGION_MAIN = {
  'North American Art': '#0d63ae',
  'South American Art': '#ea212d',
  'Oceanic Art': '#55b967',
  'European Art': '#20bcf0',
  'Middle Eastern Art': '#e9168c',
  'Sub-Saharan African Art': '#f9b238',
  'South Asian Art': '#ef5a34',
  'East Asian Art': '#bd2132',
};
const mix = (hex, to, f) => {
  const c = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
  return '#' + c.map((v, i) => Math.round(v + (to[i] - v) * f).toString(16).padStart(2, '0')).join('');
};
export function regionColor(region) {
  const main = REGION_MAIN[region] || '#777777';
  return { main, dark: mix(main, [0, 0, 0], 0.4), tint: mix(main, [255, 255, 255], 0.8) };
}
export const REGION_NAMES = Object.keys(REGION_MAIN);

export const CITY_CODE = {
  'New York': 'NYC', 'Los Angeles': 'LAX', London: 'LDN', Tokyo: 'TYO', 'Cape Town': 'CPT',
  Jakarta: 'JAK', Paris: 'PAR', Sydney: 'SYD', 'Mexico City': 'MXC', Mumbai: 'MUM',
  Moscow: 'MOS', 'São Paulo': 'SAO', Dubai: 'DXB', Lagos: 'LAG', Cairo: 'CAI', Shanghai: 'SHA',
};

// Default map, laid out from the original board screenshot (1241 x 848).
// size = market in millions of people. Mystery Island is one of mysteryPool until first visited.
export const MAPS = {
  classic: {
    id: 'classic',
    name: 'Mystery Island',
    w: 1241, h: 848,
    nodes: [
      { id: 'Mystery', x: 426, y: 206, r: 50, size: null },
      { id: 'London', x: 522, y: 297, r: 44, size: 1.5 },
      { id: 'Moscow', x: 727, y: 248, r: 62, size: 3.0 },
      { id: 'New York', x: 247, y: 368, r: 44, size: 1.5 },
      { id: 'Paris', x: 570, y: 392, r: 44, size: 1.5 },
      { id: 'Tokyo', x: 1050, y: 344, r: 44, size: 1.5 },
      { id: 'Shanghai', x: 930, y: 440, r: 50, size: 2.0 },
      { id: 'Dubai', x: 787, y: 465, r: 36, size: 1.0 },
      { id: 'Mexico City', x: 162, y: 548, r: 36, size: 1.0 },
      { id: 'Cape Town', x: 643, y: 668, r: 36, size: 1.0 },
      { id: 'São Paulo', x: 306, y: 704, r: 36, size: 1.0 },
      { id: 'Start', x: 426, y: 788, r: 38, size: 0, start: true },
    ],
    edges: [
      ['Mystery', 'New York'], ['Mystery', 'London'], ['Mystery', 'Moscow'],
      ['New York', 'London'], ['New York', 'Paris'], ['New York', 'Mexico City'],
      ['London', 'Paris'], ['Paris', 'Moscow'], ['Paris', 'Dubai'], ['Paris', 'Cape Town'],
      ['Moscow', 'Dubai'], ['Moscow', 'Shanghai'], ['Moscow', 'Tokyo'],
      ['Shanghai', 'Tokyo'], ['Shanghai', 'Dubai'], ['Dubai', 'Cape Town'],
      ['Cape Town', 'São Paulo'], ['São Paulo', 'Mexico City'],
      ['Start', 'São Paulo'], ['Start', 'Cape Town'],
    ],
    mysteryPool: ['Los Angeles', 'Jakarta', 'Mumbai', 'Sydney', 'Lagos', 'Cairo'],
  },
};

// The four ways a painting is sold (from the original game's rules).
export const AUCTION_TYPES = {
  english: 'English: +$0.5M a bid, each bid adds time',
  fixed: 'Fixed price: first to buy wins',
  dutch: 'Dutch: falls from $100M',
  maxbid: 'Vickrey: highest max wins, pays the next max',
};
export const BID_STEP = 0.5;   // English: each bid raises the price by this
const EXTRA_TIME = 3;          // English: seconds a bid adds to the clock

export const r1 = (x) => Math.round(x * 10) / 10;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---- scoring ---------------------------------------------------------------

// Harmony: balance of the collection. 100 when the paintings' harmony values average 0,
// falling to 0 at +-3. (Matches 100 / 67 / 50 / 0 on the original score table.)
export function harmonyScore(harmonies) {
  if (!harmonies.length) return 0;
  const mean = harmonies.reduce((s, h) => s + h, 0) / harmonies.length;
  return Math.max(0, Math.round(100 * (1 - Math.abs(mean) / 3)));
}

// Curate: how well the arranged row flows. Any monotone order (up or down) is 100;
// zig-zagging lowers it. Needs at least 3 paintings.
export function curateScore(harmonies) {
  if (harmonies.length < 3) return 0;
  let tv = 0;
  for (let i = 1; i < harmonies.length; i++) tv += Math.abs(harmonies[i] - harmonies[i - 1]);
  const range = Math.max(...harmonies) - Math.min(...harmonies);
  return tv === 0 ? 100 : Math.round((100 * range) / tv);
}

export function computeScores(G) {
  const maxVisits = Math.max(0, ...G.teams.map((t) => t.visits));
  const maxCash = Math.max(0, ...G.teams.map((t) => Math.abs(t.cash)));
  return G.teams.map((t, i) => {
    const arts = (t.order.length ? t.order : t.owned).map((id) => G.byId[id]);
    const visits = maxVisits > 0 ? Math.round((100 * t.visits) / maxVisits) : 0;
    const cash = maxCash > 0 ? Math.round((100 * t.cash) / maxCash) : 0;
    const harmony = harmonyScore(arts.map((a) => a.harmony));
    const curate = G.curated ? curateScore(arts.map((a) => a.harmony)) : 0;
    const star = STAR_BONUS * arts.filter((a) => a.bonus).length;
    const travel = TRAVEL_BONUS * t.visited.length;
    return { team: i, visits, harmony, cash, curate, star, travel,
      total: visits + harmony + cash + curate + star + travel };
  });
}

// ---- map & economy ---------------------------------------------------------

export function realCity(G, node) {
  return node === 'Mystery' ? G.mysteryCity : node;
}
export function marketSize(G, node) {
  return node === 'Mystery' ? G.mysterySize : G.map.nodes.find((n) => n.id === node).size;
}
export function neighbors(map, node) {
  return map.edges.filter((e) => e.includes(node)).map((e) => (e[0] === node ? e[1] : e[0]));
}
export function cityScore(art, city) {
  return art.cities[city]?.total ?? 0;
}
// Attraction of a team's whole collection in a city.
export function attraction(G, teamIdx, city) {
  return G.teams[teamIdx].owned.reduce((s, id) => s + cityScore(G.byId[id], city), 0);
}
export const r2 = (x) => Math.round(x * 100) / 100;
export function estTicket(S) {
  return S > 0 ? Math.max(0.05, r2(S * ETP_PER_SCORE)) : 0;
}

// moves: [{ team, to, price }]. Teams in the same city split the market by attraction.
// revenue = SPEND_PER_VISIT * visits * price, visits = market * share * (2 - price/ETP) / 2,
// so a lone team at its estimated price earns exactly 4 x ETP x market.
export function resolveTravel(G, moves) {
  const byCity = new Map();
  for (const m of moves) {
    if (!byCity.has(m.to)) byCity.set(m.to, []);
    byCity.get(m.to).push(m);
  }
  const results = [];
  for (const [node, ms] of byCity) {
    const city = realCity(G, node);
    const M = marketSize(G, node);
    const S = ms.map((m) => attraction(G, m.team, city));
    const tot = S.reduce((a, b) => a + b, 0);
    const rows = ms.map((m, i) => {
      const etp = estTicket(S[i]);
      const share = tot > 0 ? S[i] / tot : 0;
      const x = etp > 0 ? m.price / etp : 0;
      const demand = etp > 0 ? Math.max(0, (2 - x) / 2) : 0;
      const visits = M * share * demand;
      const revenue = SPEND_PER_VISIT * visits * m.price;
      return { team: m.team, price: m.price, etp, share, visits, revenue };
    });
    results.push({ node, city, market: M, rows });
  }
  return results;
}

export function applyTravel(G, moves, results) {
  for (const m of moves) {
    const t = G.teams[m.team];
    t.pos = m.to;
    if (!t.visited.includes(m.to)) t.visited.push(m.to);
    if (m.to === 'Mystery') G.mysteryRevealed = true;
  }
  for (const r of results) {
    for (const row of r.rows) {
      G.teams[row.team].cash += row.revenue;
      G.teams[row.team].visits += row.visits;
    }
  }
}

// ---- game setup ------------------------------------------------------------

export function newGame(artworks, opts = {}) {
  const o = { teams: 4, rounds: 3, travels: 2, batch: 6, seed: 1, deck: 'all', human: 0, auto: false, map: 'classic', ...opts };
  const rng = mulberry32(o.seed);
  const map = MAPS[o.map];
  let cards = artworks.filter((a) => a.image);
  const decks = Array.isArray(o.deck) ? o.deck : [o.deck];   // one or several decks; 'all' and 'paintings' are special
  if (!decks.includes('all')) cards = cards.filter((a) => decks.some((k) => (k === 'paintings' ? a.category === 'Painting' : a.deck === k)));
  const need = o.batch * o.rounds;
  if (cards.length < need) throw new Error(`Deck too small: ${cards.length} cards, need ${need}`);
  const G = {
    opts: o, rng, map,
    byId: Object.fromEntries(artworks.map((a) => [a.id, a])),
    mysteryCity: shuffle(map.mysteryPool, rng)[0],
    mysterySize: [1.0, 1.5, 2.0][Math.floor(rng() * 3)],
    mysteryRevealed: false,
    deck: cards.map((a) => a.id),   // same order as the Airtable grid
    noms: [], auctions: [], curated: false,
    round: 1, travelNo: 0, log: [],
    teams: Array.from({ length: o.teams }, (_, i) => ({
      i, ...TEAMS[i], human: !o.auto && i === o.human, cash: 0, visits: 0,
      owned: [], order: [], pos: 'Start', visited: [],
      risk: 0.75 + rng() * 0.4,   // how aggressively a bot bids
    })),
  };
  return G;
}

export function ladderCities(G) {
  const names = G.map.nodes.filter((n) => !n.start && n.id !== 'Mystery').map((n) => n.id);
  names.push(G.mysteryRevealed ? G.mysteryCity : null);
  return names;
}

// How many works a team nominates this round (the batch is split between teams, rotating who gets the extra).
export function quota(G, teamIdx) {
  const T = G.teams.length;
  const base = Math.floor(G.opts.batch / T);
  const extra = G.opts.batch % T;
  return base + (((teamIdx - (G.round - 1)) % T + T) % T < extra ? 1 : 0);
}

// ---- auctions --------------------------------------------------------------

const offer = (rng) => r1(0.5 + rng() * 11.5);

export function makeAuction(type, artId, nTeams, rng) {
  const a = { type, artId, nTeams, t: 0, done: false, winner: null, paid: 0 };
  if (type === 'english') Object.assign(a, { price: 0, leader: null, timeLeft: 10, bids: 0 });
  else if (type === 'fixed') Object.assign(a, { price: offer(rng), timeLeft: 20, changeAt: 4 });
  else if (type === 'dutch') Object.assign(a, { price: 100, timeLeft: 16 });
  else {
    const botAt = {};
    for (let i = 0; i < nTeams; i++) botAt[i] = 1 + rng() * 9;
    Object.assign(a, { timeLeft: 15, maxes: {}, order: [], price: 0, leader: null, botAt, passed: {} });
  }
  return a;
}
export const nextBid = (a) => r1(a.price + BID_STEP);

// Max bid: the highest max leads and pays the second-highest max (0.1M if alone).
function settleMax(a) {
  const ids = Object.keys(a.maxes).map(Number)
    .sort((x, y) => a.maxes[y] - a.maxes[x] || a.order.indexOf(x) - a.order.indexOf(y));
  a.leader = ids.length ? ids[0] : null;
  a.price = ids.length > 1 ? a.maxes[ids[1]] : ids.length === 1 ? MIN_BID : 0;
}

export function placeBid(a, team, amount) {
  if (a.done) return false;
  amount = r1(amount);
  if (a.type === 'english') {
    if (amount < nextBid(a)) return false;   // a leader may raise their own bid
    a.price = amount; a.leader = team; a.bids++;
    a.timeLeft = Math.min(a.timeLeft + EXTRA_TIME, 15);
    return true;
  }
  if (a.type === 'maxbid') {
    if (amount < MIN_BID || (a.maxes[team] !== undefined && amount <= a.maxes[team])) return false;
    if (a.maxes[team] === undefined) a.order.push(team);
    a.maxes[team] = amount;
    settleMax(a);
    return true;
  }
  return false;
}

export function dropOut(a, team) {
  if (a.type !== 'maxbid' || a.done || a.maxes[team] === undefined) return false;
  delete a.maxes[team];
  a.order = a.order.filter((t) => t !== team);
  settleMax(a);
  return true;
}

// Fixed price and Dutch: the first to buy wins at the current price.
export function buyNow(a, team) {
  if ((a.type !== 'fixed' && a.type !== 'dutch') || a.done) return false;
  a.done = true; a.winner = team; a.paid = a.price;
  return true;
}

// maxes[team] = a bot's walk-away price, or null for a human-controlled team.
export function tickAuction(a, dt, rng, maxes) {
  if (a.done) return a;
  a.t += dt;
  if (a.type === 'english') {
    a.timeLeft -= dt;
    for (let i = 0; i < a.nTeams && !a.done; i++) {
      if (maxes[i] == null || i === a.leader) continue;
      if (nextBid(a) <= maxes[i] && rng() < 1 - Math.exp(-0.7 * dt)) placeBid(a, i, nextBid(a));
    }
    if (a.timeLeft <= 0) {
      a.done = true;
      if (a.leader !== null) { a.winner = a.leader; a.paid = a.price; }
    }
  } else if (a.type === 'fixed') {
    a.timeLeft = Math.max(0, 20 - a.t);
    if (a.t >= a.changeAt) { a.price = offer(rng); a.changeAt += 4; }   // the offer moves, not always down
    for (let i = 0; i < a.nTeams && !a.done; i++) {
      if (maxes[i] != null && maxes[i] >= a.price && rng() < 1 - Math.exp(-1.2 * dt)) buyNow(a, i);
    }
    if (!a.done && a.timeLeft <= 0) a.done = true;
  } else if (a.type === 'dutch') {
    a.price = Math.max(MIN_BID, r1(100 * Math.pow(0.001, Math.min(a.t, 16) / 16)));   // $100M down to $0.1M in 16s
    for (let i = 0; i < a.nTeams && !a.done; i++) {
      if (maxes[i] != null && maxes[i] >= a.price && rng() < 1 - Math.exp(-3 * dt)) buyNow(a, i);
    }
    if (!a.done && a.t > 16) a.done = true;
    a.timeLeft = Math.max(0, 16 - a.t);
  } else {
    a.timeLeft -= dt;
    for (let i = 0; i < a.nTeams; i++) {
      if (maxes[i] == null || a.maxes[i] !== undefined || a.passed[i] || a.t < a.botAt[i]) continue;
      const v = r1(maxes[i] * (0.7 + 0.3 * rng()));
      if (v >= MIN_BID) placeBid(a, i, v); else a.passed[i] = true;
    }
    if (a.timeLeft <= 0) {
      a.done = true;
      if (a.leader !== null) { a.winner = a.leader; a.paid = a.price; }
    }
  }
  return a;
}

// ---- bots ------------------------------------------------------------------

export function realCities(G) {
  return G.map.nodes.filter((n) => !n.start).map((n) => ({
    city: realCity(G, n.id), M: marketSize(G, n.id), node: n.id,
  }));
}

// How much a bot team thinks a painting is worth ($M).
export function appraise(G, teamIdx, artId) {
  const art = G.byId[artId];
  const t = G.teams[teamIdx];
  const cs = realCities(G);
  const base = cs.reduce((s, c) => s + cityScore(art, c.city) * c.M, 0) / cs.length;
  const hs = t.owned.map((id) => G.byId[id].harmony);
  const before = Math.abs(hs.reduce((s, h) => s + h, 0) / (hs.length || 1));
  const after = Math.abs((hs.reduce((s, h) => s + h, 0) + art.harmony) / (hs.length + 1));
  const balance = hs.length ? (before - after) * 0.1 : 0;
  const crowd = Math.pow(0.8, t.owned.length);             // each extra painting is worth less to you
  const drag = 1 / (1 + Math.max(0, -t.cash) / 8);        // and deep debt makes a bot cautious
  return Math.max(0, (0.32 * base + (art.bonus ? 0.6 : 0)) * t.risk * (1 + balance) * crowd * drag);
}

export function botMaxes(G, artId) {
  return G.teams.map((t, i) => (G.opts.auto || !t.human ? appraise(G, i, artId) : null));
}

// A bot looks at a random sample of what is left and nominates the works it values most.
export function botNominate(G, teamIdx, taken, count) {
  const left = G.deck.filter((id) => !taken.has(id));
  const sample = shuffle(left, G.rng).slice(0, 30).sort((a, b) => appraise(G, teamIdx, b) - appraise(G, teamIdx, a));
  const types = ['english', 'english', 'english', 'fixed', 'dutch', 'maxbid'];   // English was by far the most common
  return sample.slice(0, count).map((artId) => ({ artId, type: types[Math.floor(G.rng() * types.length)] }));
}

export function botTravel(G, teamIdx) {
  const t = G.teams[teamIdx];
  const opts = neighbors(G.map, t.pos).filter((n) => n !== 'Start');
  let best = null;
  for (const node of opts) {
    const city = realCity(G, node);
    const S = attraction(G, teamIdx, city);
    const rivals = G.teams.filter((o) => o.i !== teamIdx && o.pos === node).length;
    const v = S * (marketSize(G, node) || 1.5) / (1 + rivals) + (t.visited.includes(node) ? 0 : 1.5) + G.rng();
    if (!best || v > best.v) best = { node, v };
  }
  const S = attraction(G, teamIdx, realCity(G, best.node));
  const etp = estTicket(S);
  return { team: teamIdx, to: best.node, price: etp > 0 ? r2(etp * (0.85 + G.rng() * 0.3)) : 0 };
}

export function botCurate(G, teamIdx) {
  const ids = G.teams[teamIdx].owned.slice();
  ids.sort((a, b) => G.byId[a].harmony - G.byId[b].harmony);
  if (G.rng() < 0.5 && ids.length > 2) {          // sometimes a bot fumbles the order
    const i = Math.floor(G.rng() * (ids.length - 1));
    [ids[i], ids[i + 1]] = [ids[i + 1], ids[i]];
  }
  return ids;
}
