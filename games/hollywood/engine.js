// Hollywood: the rules, and nothing else.
//
// Pure functions of plain JSON data: no DOM, no clock, no Math.random (the seed lives in state.rng), so the same file
// runs in the browser (solo) and later on a server (multiplayer), and a game replays from seed + actions.
//
//   init(config?, opts?)       -> state     opts: { seed, humans: [teamIndex...] }
//   act(state, team, action)   -> state     throws Error("why") when the action is illegal
//   advance(state)             -> state     next phase, or the next weekend inside a season; state.events says what happened
//   view(state, team)          -> state     what a team may see (mystery ratings and other teams' sealed bids are hidden)
//   allReady / ratingOf / budgetOf / scriptProfit / standings / invariants
//
// Comments say FACT where a rule is read from the recovered original code (see ../_hollywood-ref/RECOVERED_RULES.md)
// and INVENTED where this rebuild had to guess (the original's server was not recovered).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./data.js'));
  else root.Hollywood = factory(root.HollywoodData);
})(typeof self !== 'undefined' ? self : this, function (D) {

  const STUDIO_RATING = -50;                                   // FACT: a crew (or cast) the studio supplies itself
  const clone = s => JSON.parse(JSON.stringify(s));
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const money = n => (n < 0 ? '-$' : '$') + Math.abs(Math.round(n * 10) / 10) + 'M';

  function makeRng(s) {                                        // mulberry32 over state.rng; each call advances it
    return function rng() {
      s.rng = (s.rng + 0x6D2B79F5) >>> 0;
      let t = s.rng;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, rng) {
    for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    return arr;
  }
  const byId = (list, id) => list.find(x => x.id === id);
  const seasonOf = phase => D.SEASONS.find(s => phase.indexOf(s) === 0) || null;
  const isAssembly = p => /Assembly$/.test(p);
  const isPreview = p => /Preview$/.test(p);
  const isRelease = p => D.SEASONS.indexOf(p) >= 0;             // FACT: isReleaseSeason

  // ── start ───────────────────────────────────────────────────────────────────
  function init(config, opts) {
    opts = opts || {};
    const cfg = Object.assign({}, D.DEFAULTS, config || {});
    cfg.weeks = Object.assign({}, D.DEFAULTS.weeks, (config || {}).weeks);
    cfg.pools = Object.assign({}, D.DEFAULTS.pools, (config || {}).pools);
    const tm = (config || {}).timing || {};
    cfg.mysteryCount = cfg.teams;                                  // the mystery auction has exactly one movie per team
    cfg.timing = { paced: !!tm.paced, mystery: Object.assign({}, D.DEFAULTS.timing.mystery, tm.mystery), scottish: Object.assign({}, D.DEFAULTS.timing.scottish, tm.scottish) };
    if (cfg.teams < 2 || cfg.teams > D.TEAMS.length) throw new Error('teams must be 2 to ' + D.TEAMS.length);
    if (cfg.mysteryCount + cfg.scottishCount > D.SCRIPTS.length) throw new Error('not enough scripts');
    const humans = opts.humans || [0];
    const s = {
      v: 1, rng: (opts.seed == null ? 1 : opts.seed) >>> 0, config: cfg, phase: 'welcome', events: [], clock: 0,        // clock: ms into the auction
      teams: D.TEAMS.slice(0, cfg.teams).map((t, i) => ({ id: i, colorId: t.id, name: t.name + ' Studio', human: humans.indexOf(i) >= 0, bids: cfg.bids, ready: false, cast: [], crew: [], seen: {} })),
      scripts: [], mystery: { bids: {}, resolved: false }, scottish: { bids: [] },
      directors: D.DIRECTORS.map(d => ({ id: d.id, slotsLeft: cfg.directorSlots })),
      castTeam: {}, crewTeam: {}, crewPaid: {}, loyal: {},     // talent id -> team index; what each crew member was paid; who has hired whom before
      negotiations: {}, rejects: {}, blocked: {},
      trades: [], tradeSeq: 0,                                 // cast trades between teams (FACT: CastOffer)
      feed: [],                                                // the public news ticker
      season: null, weekend: 0, log: [], results: null,
    };
    makeRng(s)();                                              // spend one draw so seed 0 and 1 differ in play
    return s;
  }

  // ── reading a state ─────────────────────────────────────────────────────────
  const scriptById = (s, id) => s.scripts.find(x => x.id === id);
  const castOf = (s, sc) => (sc.cast ? byId(D.CAST, sc.cast) : null);
  const crewOf = (s, sc) => (sc.crew ? byId(D.CREW, sc.crew) : null);
  const directorOf = (s, sc) => (sc.director ? byId(D.DIRECTORS, sc.director.id) : null);
  const ownedBy = (s, t) => s.scripts.filter(x => x.team === t);

  // FACT (Script.getRating): script + crew + 25 for a preferred-genre director + the cast term; clamped to 0.1..100 unless raw.
  function ratingOf(s, sc, raw) {
    const dir = directorOf(s, sc), cast = castOf(s, sc), crew = crewOf(s, sc);
    const castTerm = cast ? (cast.goodGenres.indexOf(sc.genre) >= 0 ? 25 : cast.badGenres.indexOf(sc.genre) >= 0 ? -25 : 0) : STUDIO_RATING;
    const total = sc.rating + (crew ? crew.rating : STUDIO_RATING) + (dir && dir.genres.indexOf(sc.genre) >= 0 ? 25 : 0) + castTerm + (sc.swing || 0);
    return raw ? total : (total > 100 ? 100 : total <= 0 ? 0.1 : total);
  }
  const buzzOf = sc => (sc.buzz <= 0 ? 0.1 : sc.buzz > 100 ? 100 : sc.buzz);                      // FACT: Script.getBuzz
  const crewCost = (s, crew) => (s.crewPaid[crew.id] != null ? s.crewPaid[crew.id] : crew.price);
  const marketingCost = (s, sc) => s.config.marketing[sc.marketing] || 0;                            // FACT: $0..$40M = level 0..4
  // FACT (Script.budget): every purchase and hire that went into the film.
  function budgetOf(s, sc) {
    const crew = crewOf(s, sc);
    return sc.mysteryBid + sc.scottishBid + (sc.director ? sc.director.fee : 0) + (crew ? crewCost(s, crew) : 0) + marketingCost(s, sc);
  }
  // What a film made after the director's cut, and what it made after its whole budget (FACT: scriptProfitAndLoss without
  // the partner split; the original subtracts the director's equity twice for the controlling team, this rebuild once).
  const directorCut = sc => sc.revenue * (sc.director ? sc.director.equity : 0) / 100;
  const filmProfit = (s, sc) => sc.revenue - directorCut(sc) - budgetOf(s, sc);
  // FACT (Team.totalProfitAndLoss): a studio's profit is the sum of its production log. Purchases fall on the owner alone
  // (a silent partner "pays $0M"); director fees and marketing are shared with a silent partner; cast and crew are the
  // buyer's; revenue after the director's cut is shared. Where the original is silent the split is INVENTED.
  function teamProfit(s, t) {
    return s.log.reduce((a, e) => a + (e.team === t ? (e.amt || 0) : 0), 0);
  }
  // Split a cost the film shares with a silent partner into [team, share] pairs.
  function shares(sc, amt) {
    return sc.partner != null ? [[sc.team, amt / 2, false], [sc.partner, amt / 2, true]] : [[sc.team, amt, false]];
  }
  function logShared(s, sc, text, amt) {                                  // text is the owner's line; the partner's is "controlling partner ..."
    shares(sc, amt).forEach(p => log(s, p[0], p[2] ? 'controlling partner ' + text : text, -p[1]));
  }
  function standings(s) {
    return s.teams.map(t => ({ team: t.id, name: t.name, profit: Math.round(teamProfit(s, t.id) * 10) / 10 })).sort((a, b) => b.profit - a.profit);
  }
  const allReady = s => s.teams.every(t => t.ready);

  // ── what a team may see ─────────────────────────────────────────────────────
  function view(s, team) {
    const v = clone(s);
    const sealed = s.phase === 'mystery';
    // A mystery film shows only its rating (the hexagon): title, genre, art and buzz are the buyer's secret until it is released.
    // While the auction runs, even who got which stays sealed.
    s.scripts.forEach((sc, i) => {
      const w = v.scripts[i], mystery = sc.pool === 'mystery';
      if (hiddenFrom(sc, team) || (sealed && mystery)) { w.title = w.genre = w.summary = w.img = w.slug = null; w.poster = false; w.buzz = null; }
      if (sealed && mystery) { w.team = null; w.mysteryBid = 0; w.closed = false; }
    });
    if (sealed) {
      v.mystery.bids = {};
      if (s.mystery.bids[team] != null) v.mystery.bids[team] = s.mystery.bids[team];
      v.log = v.log.filter(e => !/^Mystery Auction: purchased/.test(e.text));
    }
    v.trades = v.trades.filter(t => t.from === team || t.to === team);                // offers are between two studios
    v.rng = 0;
    return v;
  }

  const hiddenFrom = (sc, team) => sc.pool === 'mystery' && !sc.released && sc.team !== team;
  const label = sc => (sc.pool === 'mystery' && !sc.released ? 'a mystery film' : "'" + sc.title + "'");
  function log(s, team, text, amt) { s.log.push({ team, text, amt: amt == null ? null : Math.round(amt * 10) / 10, phase: s.phase }); }
  // What everyone sees scroll past: purchases, signings, trades, headlines. Kept short.
  function news(s, team, text, quote) {
    s.feed.push({ team, text, quote: !!quote, phase: s.phase });
    if (s.feed.length > 80) s.feed.shift();
  }
  // The white band on a film's meter: how far the random swing can push its rating, either way (the director's CONFIDENCE).
  // Width in rating points on the 0..100 bar; a film with no director has the widest band.
  const reliability = dir => (dir ? Math.round(6 + (100 - dir.conf) * 0.7) : 78);                // INVENTED numbers, FACT meaning
  const castNames = ids => (ids.length ? ids.map(id => byId(D.CAST, id).name.toUpperCase()).join(' + ') : 'nothing');
  function sameTeam(s, t) { if (!Number.isInteger(t) || t < 0 || t >= s.teams.length) throw new Error('no such team'); return s.teams[t]; }
  function bidAmount(s, amt) {
    if (!Number.isInteger(amt) || amt < 1 || amt > s.config.maxBid) throw new Error('a bid is a whole number from 1 to ' + s.config.maxBid);   // FACT: isValidAmount
    return amt;
  }

  // ── acting ──────────────────────────────────────────────────────────────────
  function act(state, teamIdx, action) {
    const s = clone(state);
    s.events = [];
    const team = sameTeam(s, teamIdx);
    if (!action || typeof action.type !== 'string') throw new Error('no action');
    const rng = makeRng(s);
    const handler = HANDLERS[action.type];
    if (!handler) throw new Error('unknown action ' + action.type);
    handler(s, team, action, rng);
    return s;
  }

  const HANDLERS = {
    ready(s, team, a) {
      if (isRelease(s.phase) || s.phase === 'gameOver') throw new Error('nothing to confirm now');
      team.ready = a.value !== false;
    },

    // The mystery auction: every team bids ONCE, a price and nothing else. When the clock runs out (or everyone has bid) the best bid
    // gets the best movie, the next bid the next, so each team gets exactly one movie, and pays its own bid. No bid = $0 and the worst.
    mysteryBid(s, team, a) {
      if (s.phase !== 'mystery') throw new Error('the mystery auction is not open');
      if (s.mystery.resolved) throw new Error('the mystery auction has closed');
      if (s.mystery.bids[team.id] != null) throw new Error('you have already bid: everyone bids once');
      bidAmount(s, a.amt);
      if (team.bids < 1) throw new Error('no bids remaining');
      team.bids--;
      s.mystery.bids[team.id] = a.amt;
    },

    // Open bid on a script in the scottish auction. FACT: it must beat the current top bid; it spends one bid.
    bid(s, team, a) {
      if (s.phase !== 'scottish') throw new Error('the bidding is not open');
      const sc = scriptById(s, a.scriptId);
      if (!sc || sc.team != null || sc.pool === 'mystery') throw new Error('that script is not up for bidding');
      mustBeOpen(s, sc);
      bidAmount(s, a.amt);
      if (team.bids < 1) throw new Error('no bids remaining');
      const top = topBid(s, sc.id);
      if (top && a.amt <= top.amt) throw new Error('you must bid more than $' + top.amt + 'M');
      team.bids--;
      s.scottish.bids.push({ team: team.id, scriptId: sc.id, amt: a.amt, n: s.scottish.bids.length });
      refill(s, sc);
    },

    // Offer a director a fee and a share of the gross for one of your films. Nothing else can be said: a price and shares.
    offerDirector(s, team, a, rng) {
      if (s.phase !== 'shopping') throw new Error('talent is hired during Acquire Talent');
      const sc = scriptById(s, a.scriptId);
      const dir = byId(D.DIRECTORS, a.dirId);
      if (!sc || sc.team !== team.id) throw new Error('you can only hire for a film you control');
      if (!dir) throw new Error('no such director');
      if (sc.director) throw new Error('that film already has a director');
      const amt = bidAmount(s, a.amt);
      const equity = a.equity || 0;
      if (!Number.isInteger(equity) || equity < 0 || equity % 10 || equity > s.config.maxShares * 10) throw new Error('shares are 0 to ' + s.config.maxShares);
      const key = team.id + '|' + dir.id + '|' + sc.id;
      const chat = (s.negotiations[key] = s.negotiations[key] || []);
      const slots = s.directors.find(d => d.id === dir.id);
      chat.push({ from: 'you', type: 'offer', amt, equity });
      if (s.blocked[key] || slots.slotsLeft < 1) { chat.push({ from: 'them', type: 'blocked', text: dir.name + ' ' + D.BLOCKED_LINE }); return; }
      const per = D.PERSONALITIES[dir.pers];
      const value = amt + per.equityLove * equity / 100 * sc.rating;     // FACT: amt + equity/100 * rating, scaled by how much they like shares
      const r = answer(s, rng, dir, per, key, directorAsk(dir, sc) * loyalty(s, per, dir.id, team.id), value, chat);
      if (r.verdict === 'accept') signDirector(s, team, sc, dir, amt, equity);
      else if (r.verdict === 'counter') {
        let cAmt, cEq = equity;
        if (per.counter === 'shares' && equity < s.config.maxShares * 10) { cEq = equity + 10; cAmt = Math.max(1, Math.ceil(r.ask - per.equityLove * cEq / 100 * sc.rating)); }
        else cAmt = Math.max(amt + 1, Math.ceil(r.ask * (per.counter === 'sly' ? 1.1 : 1) - per.equityLove * equity / 100 * sc.rating));
        chat.push({ from: 'them', type: 'counter', amt: cAmt, equity: cEq, text: r.pick(r.L.counter) + ' $' + cAmt + 'M' + equityText(cEq) + '?' });
      }
    },

    acceptCounter(s, team, a) {
      if (s.phase !== 'shopping') throw new Error('talent is hired during Acquire Talent');
      const sc = scriptById(s, a.scriptId);
      const dir = byId(D.DIRECTORS, a.dirId);
      if (!sc || !dir || sc.team !== team.id) throw new Error('you can only hire for a film you control');
      if (sc.director) throw new Error('that film already has a director');
      const chat = s.negotiations[team.id + '|' + dir.id + '|' + sc.id] || [];
      const last = chat[chat.length - 1];
      if (!last || last.type !== 'counter') throw new Error('there is no counter-offer to accept');
      const slots = s.directors.find(d => d.id === dir.id);
      if (slots.slotsLeft < 1) throw new Error(dir.name + ' ' + D.BLOCKED_LINE);
      signDirector(s, team, sc, dir, last.amt, last.equity);
      chat.push({ from: 'you', type: 'accept', amt: last.amt, equity: last.equity });
    },

    // Offer a crew member a price for one of your films. Nothing else can be said: a price. Crew are never bought at the list
    // price by default: the list price is only what a fair deal costs, and each crew member bargains in their own way.
    offerCrew(s, team, a, rng) {
      if (s.phase !== 'shopping' && !isAssembly(s.phase)) throw new Error('talent is hired before a season');
      const sc = scriptById(s, a.scriptId);
      const crew = byId(D.CREW, a.crewId);
      if (!sc || sc.team !== team.id) throw new Error('you can only hire for a film you control');
      if (!crew) throw new Error('no such crew');
      if (sc.released) throw new Error('that film is already released');
      if (sc.crew) throw new Error('that film already has a crew');
      const amt = bidAmount(s, a.amt);
      const key = team.id + '|' + crew.id + '|' + sc.id;
      const chat = (s.negotiations[key] = s.negotiations[key] || []);
      chat.push({ from: 'you', type: 'offer', amt });
      if (s.blocked[key] || s.crewTeam[crew.id] != null) { chat.push({ from: 'them', type: 'blocked', text: crew.name + ' ' + D.BLOCKED_LINE }); return; }
      if (team.crew.length + 1 > ownedBy(s, team.id).length) throw new Error('at most one crew per film you own');
      const per = D.PERSONALITIES[crew.pers];
      const r = answer(s, rng, crew, per, key, crew.price * loyalty(s, per, crew.id, team.id), amt, chat);
      if (r.verdict === 'accept') hireCrewFor(s, team, crew, sc, amt);
      else if (r.verdict === 'counter') {
        const cAmt = Math.max(amt + 1, Math.ceil(r.ask * (per.counter === 'sly' ? 1.1 : 1)));
        chat.push({ from: 'them', type: 'counter', amt: cAmt, text: r.pick(r.L.counter) + ' $' + cAmt + 'M?' });
      }
    },
    acceptCrewCounter(s, team, a) {
      const sc = scriptById(s, a.scriptId);
      const crew = byId(D.CREW, a.crewId);
      if (!sc || !crew || sc.team !== team.id) throw new Error('you can only hire for a film you control');
      if (sc.crew) throw new Error('that film already has a crew');
      const chat = s.negotiations[team.id + '|' + crew.id + '|' + sc.id] || [];
      const last = chat[chat.length - 1];
      if (!last || last.type !== 'counter') throw new Error('there is no counter-offer to accept');
      if (s.crewTeam[crew.id] != null) throw new Error(crew.name + ' ' + D.BLOCKED_LINE);
      if (team.crew.length + 1 > ownedBy(s, team.id).length) throw new Error('at most one crew per film you own');
      hireCrewFor(s, team, crew, sc, last.amt);
      chat.push({ from: 'you', type: 'accept', amt: last.amt });
    },

    // Crew bought outright at their list price (the bots' way).
    hireCrew(s, team, a) { hireTalent(s, team, a.id, 'crew'); },

    // Put cast or crew you own on a film you control, or take them off (id: null puts the studio in the job).
    assign(s, team, a) {
      if (s.phase !== 'shopping' && !isAssembly(s.phase)) throw new Error('crews are assigned before a season');
      const sc = scriptById(s, a.scriptId);
      if (!sc || sc.team !== team.id) throw new Error('you can only crew a film you control');
      if (sc.released) throw new Error('that film is already released');
      if (a.role !== 'cast' && a.role !== 'crew') throw new Error('role is cast or crew');
      const roster = team[a.role];
      if (a.id != null) {
        if (roster.indexOf(a.id) < 0) throw new Error('you have not hired them');
        s.scripts.forEach(o => { if (o.team === team.id && o[a.role] === a.id) o[a.role] = null; });   // one film at a time
      }
      sc[a.role] = a.id == null ? null : a.id;
    },

    // Schedule a film for this season with a marketing level (0..4 = $0..$40M). A released film cannot change.
    release(s, team, a) {
      if (!isAssembly(s.phase)) throw new Error('films are released while preparing a season');
      const sc = scriptById(s, a.scriptId);
      if (!sc || sc.team !== team.id) throw new Error('you can only release a film you control');
      if (sc.released) throw new Error('that film is already released');
      const lvl = a.marketing;
      if (!Number.isInteger(lvl) || lvl < 0 || lvl >= s.config.marketing.length) throw new Error('marketing is level 0 to ' + (s.config.marketing.length - 1));
      sc.marketing = lvl;
      sc.released = true;
      sc.season = seasonOf(s.phase);
      if (marketingCost(s, sc)) logShared(s, sc, D.PHASE_LABEL[s.phase] + ": marketing '" + sc.title + "'", marketingCost(s, sc));
      news(s, team.id, "releases '" + sc.title + "' this " + capital(sc.season) + (marketingCost(s, sc) ? ' with ' + money(marketingCost(s, sc)) + ' of marketing' : ''));
    },

    // ── cast trading. FACT (CastOffer): request / offer / accept / reject; what you offer must be yours and what you ask for
    // must be theirs. Cash may go either way (positive: you pay). The wording of the log lines is FACT, the rest INVENTED.
    tradeOffer(s, team, a) {
      if (s.phase !== 'shopping' && !isAssembly(s.phase)) throw new Error('trades happen before a season');
      const to = sameTeam(s, a.to);
      if (to.id === team.id) throw new Error('you cannot trade with yourself');
      const give = (a.give || []).slice(), want = (a.want || []).slice();
      const cash = a.cash == null ? 0 : a.cash;
      if (!Number.isInteger(cash) || Math.abs(cash) > s.config.maxBid) throw new Error('cash is a whole number up to ' + s.config.maxBid);
      if (!give.length && !want.length) throw new Error('offer some cast');
      if (new Set(give).size !== give.length || new Set(want).size !== want.length) throw new Error('list each cast member once');
      give.forEach(id => { if (team.cast.indexOf(id) < 0) throw new Error('you do not have ' + (byId(D.CAST, id) || { name: id }).name); });
      want.forEach(id => { if (to.cast.indexOf(id) < 0) throw new Error(to.name + ' does not have ' + (byId(D.CAST, id) || { name: id }).name); });
      checkTradeCaps(s, team, to, give, want);
      if (s.trades.filter(t => t.from === team.id && t.status === 'pending').length >= 4) throw new Error('you already have four offers waiting');
      const counterOf = a.counterOf == null ? null : a.counterOf;
      if (counterOf != null) {
        const orig = s.trades.find(t => t.id === counterOf);
        if (!orig || orig.to !== team.id || orig.status !== 'pending') throw new Error('there is nothing to counter');
        orig.status = 'countered'; orig.rev = (orig.rev || 1) + 1; team.seen['t' + orig.id] = orig.rev;
      }
      const text = String(a.text || '').slice(0, 120);
      s.trades.push({ id: ++s.tradeSeq, from: team.id, to: to.id, give, want, cash, text, reply: null, status: 'pending', counterOf, phase: s.phase, rev: 1 });
      team.seen['t' + s.tradeSeq] = 1;
      news(s, team.id, (counterOf != null ? 'counters ' : 'offers ') + to.name + ': ' + castNames(give) + ' for ' + castNames(want) + (cash ? ', ' + (cash > 0 ? 'pays ' : 'asks ') + money(Math.abs(cash)) : ''));
      if (text) news(s, team.id, text, true);
    },

    tradeAccept(s, team, a) {
      const t = openTrade(s, a.id);
      if (t.to !== team.id) throw new Error('that offer is not to you');
      if (s.phase !== 'shopping' && !isAssembly(s.phase)) throw new Error('trades happen before a season');
      const from = s.teams[t.from];
      t.give.forEach(id => { if (from.cast.indexOf(id) < 0) throw new Error(from.name + ' no longer has ' + byId(D.CAST, id).name); });
      t.want.forEach(id => { if (team.cast.indexOf(id) < 0) throw new Error('you no longer have ' + byId(D.CAST, id).name); });
      checkTradeCaps(s, from, team, t.give, t.want);
      const moved = t.give.concat(t.want);
      t.give.forEach(id => moveCast(s, id, from, team));
      t.want.forEach(id => moveCast(s, id, team, from));
      log(s, from.id, 'traded ' + castNames(t.give) + ' to team ' + team.colorId + ' for ' + castNames(t.want), -t.cash);       // FACT wording
      log(s, team.id, 'traded ' + castNames(t.want) + ' to team ' + from.colorId + ' for ' + castNames(t.give), t.cash);
      t.status = 'accepted'; t.reply = String(a.text || '').slice(0, 120) || null; t.rev = (t.rev || 1) + 1; team.seen['t' + t.id] = t.rev;
      s.trades.forEach(u => { if (u.status === 'pending' && u.give.concat(u.want).some(id => moved.indexOf(id) >= 0)) u.status = 'void'; });
      news(s, team.id, 'agrees a trade with ' + from.name + ': ' + castNames(t.give) + ' for ' + castNames(t.want));
      if (t.reply) news(s, team.id, t.reply, true);
    },

    tradeReject(s, team, a) {
      const t = openTrade(s, a.id);
      if (t.to !== team.id) throw new Error('that offer is not to you');
      t.status = 'rejected'; t.reply = String(a.text || '').slice(0, 120) || null; t.rev = (t.rev || 1) + 1; team.seen['t' + t.id] = t.rev;
      news(s, team.id, 'turns down ' + s.teams[t.from].name);
      if (t.reply) news(s, team.id, t.reply, true);
    },

    tradeWithdraw(s, team, a) {
      const t = openTrade(s, a.id);
      if (t.from !== team.id) throw new Error('that offer is not yours');
      t.status = 'withdrawn';
    },

    // The team has looked at these: a negotiation by its key, a trade as t<id>. Clears what unread() reports, for every member of the team.
    seen(s, team, a) {
      (a.keys || []).forEach(k => {
        if (s.negotiations[k] && k.indexOf(team.id + '|') === 0) team.seen[k] = s.negotiations[k].length;
        else { const t = s.trades.find(x => 't' + x.id === k); if (t && (t.from === team.id || t.to === team.id)) team.seen[k] = t.rev || 1; }
      });
    },

    // A line for the ticker (the studios talk). Any time, any team.
    say(s, team, a) {
      const text = String(a.text || '').trim().slice(0, 100);
      if (!text) throw new Error('say something');
      news(s, team.id, text, true);
    },
  };

  // What a team has not looked at yet: negotiations where a director or crew member has spoken since (a reply, a counter) and trades
  // that were offered to it or answered by the other studio. `chats` are negotiation keys, `trades` are trade ids.
  function unread(s, teamId) {
    const seen = s.teams[teamId].seen || {};
    return {
      chats: Object.keys(s.negotiations).filter(k => k.indexOf(teamId + '|') === 0 && s.negotiations[k].slice(seen[k] || 0).some(m => m.from !== 'you')),
      trades: s.trades.filter(x => (x.from === teamId || x.to === teamId) && x.status !== 'withdrawn' && x.status !== 'void' && (x.rev || 1) > (seen['t' + x.id] || 0)).map(x => x.id),
    };
  }
  function openTrade(s, id) {
    const t = s.trades.find(x => x.id === id);
    if (!t) throw new Error('no such offer');
    if (t.status !== 'pending') throw new Error('that offer is closed');
    return t;
  }
  // After a trade neither team may hold more than 2 cast per film it owns (FACT), and cast on a released film stay put.
  function checkTradeCaps(s, from, to, give, want) {
    give.concat(want).forEach(id => {
      if (s.scripts.some(sc => sc.released && sc.cast === id)) throw new Error(byId(D.CAST, id).name + ' is on a film that is already released');
    });
    const cap = t => s.config.maxCastPerScript * ownedBy(s, t.id).length;
    if (from.cast.length - give.length + want.length > cap(from)) throw new Error(from.name + ' would hold more than ' + s.config.maxCastPerScript + ' cast per film');
    if (to.cast.length + give.length - want.length > cap(to)) throw new Error(to.name + ' would hold more than ' + s.config.maxCastPerScript + ' cast per film');
  }
  function moveCast(s, id, from, to) {
    from.cast.splice(from.cast.indexOf(id), 1);
    to.cast.push(id);
    s.castTeam[id] = to.id;
    s.scripts.forEach(sc => { if (sc.team === from.id && sc.cast === id) sc.cast = null; });            // they leave the film they were on
  }

  // What a director would want, before their temperament. Outside their genre they cost more (a fussy one far more).
  function directorAsk(dir, sc) {
    const match = dir.genres.indexOf(sc.genre) >= 0, per = D.PERSONALITIES[dir.pers];
    return dir.fee * (match ? 1 : (per.fussy ? 1.9 : 1.5)) * (0.7 + 0.6 * dir.conf / 100);           // INVENTED
  }
  // The same, times their greed: what a bot should open with.
  const directorAskFor = (dir, sc) => directorAsk(dir, sc) * D.PERSONALITIES[dir.pers].greed;
  const loyalty = (s, per, id, teamId) => Math.pow(per.loyal, Math.min(2, s.loyal[id + '|' + teamId] || 0));
  // What a person says: their personality's lines in English, or their voice in another language, and any lines of their own that the
  // screenshots show (`person.lines`, e.g. Bobo: "analyzing", "initialize filming") on top.
  function linesOf(person) {
    let base;
    if (person.voice === 'en') base = D.LINES[person.pers];
    else { const v = D.VOICES[person.voice]; base = { thinking: v.thinking, close: v.close, counter: v.counter, accept: v.accept, reject: v.reject, insulted: v.reject }; }
    return person.lines ? Object.assign({}, base, person.lines) : base;
  }
  // One round of haggling: what a person says to an offer worth `value` when their fair price is `ask0`. The answer depends on their
  // personality: they accept at a share of the price, hint when close (or not), counter, refuse, are insulted, or lose patience.
  function answer(s, rng, person, per, key, ask0, value, chat) {
    const L = linesOf(person);
    const pick = list => list[Math.floor(rng() * list.length)];
    chat.push({ from: 'them', type: 'thinking', text: pick(L.thinking) });
    const ask = ask0 * per.greed * (per.mood ? 1 + (rng() * 2 - 1) * per.mood : 1);
    const ratio = value / ask;
    let verdict;
    if (per.pride && ratio < per.pride) verdict = 'insulted';
    else if (ratio >= per.accept) verdict = 'accept';
    else if (per.hint && ratio >= per.accept - 0.15) verdict = 'close';
    else if (ratio >= per.floor) verdict = 'counter';
    else verdict = 'reject';
    if (verdict === 'accept') chat.push({ from: 'them', type: 'accept', text: pick(L.accept) });
    else if (verdict === 'close') chat.push({ from: 'them', type: 'close', text: pick(L.close) });
    else if (verdict === 'insulted') {
      s.blocked[key] = true;                                             // a proud person who is insulted looks elsewhere at once
      chat.push({ from: 'them', type: 'reject', text: pick(L.insulted) });
      chat.push({ from: 'them', type: 'blocked', text: person.name + ' ' + D.BLOCKED_LINE });
    } else if (verdict === 'reject') {
      const n = (s.rejects[key] = (s.rejects[key] || 0) + 1);
      if (n >= per.patience) s.blocked[key] = true;                      // patience runs out
      chat.push({ from: 'them', type: 'reject', text: pick(L.reject) });
    }
    return { verdict, ask, ratio, pick, L };
  }
  const equityText = e => (e === 0 ? '' : ' and ' + e / 10 + ' share' + (e === 10 ? '' : 's'));   // FACT wording
  function signDirector(s, team, sc, dir, amt, equity) {
    sc.director = { id: dir.id, fee: amt, equity };
    s.directors.find(d => d.id === dir.id).slotsLeft--;
    s.loyal[dir.id + '|' + team.id] = (s.loyal[dir.id + '|' + team.id] || 0) + 1;
    logShared(s, sc, "hired director '" + dir.name + "'", amt);
    news(s, team.id, 'signs director ' + dir.name + ' for ' + label(sc));
  }
  // Crew at their list price (bots), or at a haggled price (hireCrewFor). Cast are never hired: they are dealt, then traded.
  function hireTalent(s, team, id, role) {
    if (role !== 'crew') throw new Error('cast are traded, not hired');
    if (s.phase !== 'shopping' && !isAssembly(s.phase)) throw new Error('talent is hired before a season');
    const item = byId(D.CREW, id);
    if (!item) throw new Error('no such crew');
    if (s.crewTeam[id] != null) throw new Error(item.name + ' is already hired');
    if (team.crew.length + 1 > ownedBy(s, team.id).length) throw new Error('at most one crew per film you own');                                                      // INVENTED
    s.crewTeam[id] = team.id;
    team.crew.push(id);
    log(s, team.id, "hired crew '" + item.name + "'", -item.price);
    news(s, team.id, 'hires crew ' + item.name);
  }
  function hireCrewFor(s, team, crew, sc, amt) {
    s.crewTeam[crew.id] = team.id;
    team.crew.push(crew.id);
    s.crewPaid[crew.id] = amt;
    s.loyal[crew.id + '|' + team.id] = (s.loyal[crew.id + '|' + team.id] || 0) + 1;
    sc.crew = crew.id;
    log(s, team.id, "hired crew '" + crew.name + "'", -amt);
    news(s, team.id, 'hires crew ' + crew.name + ' for ' + label(sc));
  }
  // Each team is dealt its cast at the start of Acquire Talent (about one per film and a spare), and from then on cast only change
  // hands by trade. In the original, cast were only ever traded: "traded OSAKA to team gold for AKIRA".
  function dealCast(s, rng) {
    const pool = shuffle(D.CAST.map(c => c.id), rng);
    s.teams.forEach(t => {
      const owned = ownedBy(s, t.id).length;
      const n = Math.min(s.config.maxCastPerScript * owned, Math.max(2, owned + 1));
      for (let i = 0; i < n && pool.length; i++) { const id = pool.pop(); t.cast.push(id); s.castTeam[id] = t.id; }
    });
  }
  const topBid = (s, scriptId) => s.scottish.bids.filter(b => b.scriptId === scriptId).sort((a, b) => b.amt - a.amt || a.n - b.n)[0];
  // FACT (Bid.getWinningBid / getSecondPlaceBid): the best bid of each team, in order; second place is the next team.
  function rankedBids(s, scriptId) {
    const seen = [];
    return s.scottish.bids.filter(b => b.scriptId === scriptId).sort((a, b) => b.amt - a.amt || a.n - b.n)
      .filter(b => (seen.indexOf(b.team) >= 0 ? false : (seen.push(b.team), true)));
  }

  // ── the auction clock ───────────────────────────────────────────────────────
  // Time is an input, never read from a clock: the page (or later a server) calls tick(state, ms). Each movie is announced in turn
  // (spacing = bidding time / number of movies), stays open for `windowMs` after it was announced or last bid on, and closes by itself.
  const auctionKind = s => (s.phase === 'mystery' ? 'mystery' : 'scottish');
  const inAuction = (s, sc) => (s.phase === 'mystery' ? sc.pool === 'mystery' : (s.phase === 'scottish' && sc.team == null && sc.pool === 'scottish'));
  const auctionScripts = s => s.scripts.filter(sc => inAuction(s, sc));
  const isOpen = (s, sc) => !sc.closed && s.clock >= sc.opensAt;
  function mustBeOpen(s, sc) {
    if (sc.closed) throw new Error('bidding on that script has closed');
    if (s.clock < sc.opensAt) throw new Error('that script has not been announced yet');
  }
  // Mystery: one hexagon per team, every one open from the start (nothing is scheduled to appear). Open auction: a movie every
  // totalMs / count, each with its own window.
  function schedule(s, list, kind) {
    const a = s.config.timing[kind], paced = s.config.timing.paced;
    if (kind === 'mystery') {
      list.forEach(sc => { sc.lot = kind; sc.closed = false; sc.opensAt = 0; sc.deadline = null; });
      return;
    }
    const spacing = list.length ? a.totalMs / list.length : 0;
    list.forEach((sc, i) => { sc.lot = kind; sc.closed = false; sc.opensAt = paced ? Math.round(i * spacing) : 0; sc.deadline = paced ? sc.opensAt + a.windowMs : null; });
  }
  function refill(s, sc) {                                      // a bid adds the increment to the time left, never past a full window (the open auction)
    if (!s.config.timing.paced) return;
    const a = s.config.timing.scottish;
    sc.deadline = Math.min(Math.max(sc.deadline, s.clock) + a.incrementMs, s.clock + a.windowMs);
    s.events.push({ type: 'timer', scriptId: sc.id });
  }
  const allBid = s => s.teams.every(t => s.mystery.bids[t.id] != null);
  function tick(state, dt) {
    const s = clone(state);
    s.events = [];
    if (!s.config.timing.paced || (s.phase !== 'mystery' && s.phase !== 'scottish')) return s;
    s.clock += dt;
    const rng = makeRng(s);
    if (s.phase === 'mystery') {                                // it ends when the clock runs out, or when everyone has bid
      if (!s.mystery.resolved && (s.clock >= s.config.timing.mystery.totalMs || allBid(s))) resolveMystery(s, rng);
      return s;
    }
    auctionScripts(s).forEach(sc => {
      if (!sc.closed && s.clock >= sc.opensAt && sc.deadline != null && s.clock >= sc.deadline) closeScottish(s, sc, rng);
    });
    return s;
  }
  const allClosed = s => (s.phase === 'mystery' ? !!s.mystery.resolved : auctionScripts(s).every(sc => sc.closed));
  function closeAll(s, rng) { auctionScripts(s).forEach(sc => { if (!sc.closed) closeScottish(s, sc, rng); }); }

  // The best bid gets the best movie, the next bid the next one, and so on: every team gets exactly one, and pays what it bid. A team
  // that did not bid pays nothing and gets what is left. Equal bids are settled by a seeded coin.
  function resolveMystery(s, rng) {
    if (s.mystery.resolved) return;
    s.mystery.resolved = true;
    const films = s.scripts.filter(x => x.pool === 'mystery').sort((a, b) => b.rating - a.rating || (a.id < b.id ? -1 : 1));
    const order = s.teams.map(t => ({ id: t.id, amt: s.mystery.bids[t.id] || 0, coin: rng() })).sort((a, b) => b.amt - a.amt || a.coin - b.coin);
    order.forEach((o, i) => {
      const sc = films[i];
      sc.team = o.id; sc.mysteryBid = o.amt; sc.closed = true;
      log(s, o.id, "Mystery Auction: purchased '" + sc.title + "'", -o.amt);                       // the buyer's own log may name it
      s.events.push({ type: 'mysteryWon', scriptId: sc.id, team: o.id, amt: o.amt, rank: i });
    });
  }
  // Each script goes to its top bidder, who pays; the next team's best bid makes it a silent partner at no cost.
  function closeScottish(s, sc) {
    sc.closed = true;
    const ranked = rankedBids(s, sc.id);
    if (!ranked.length) return;
    sc.team = ranked[0].team; sc.scottishBid = ranked[0].amt;
    log(s, sc.team, "Scottish Auction: purchased '" + sc.title + "'", -sc.scottishBid);
    news(s, sc.team, "buys '" + sc.title + "' for " + money(sc.scottishBid));
    if (ranked[1]) {
      sc.partner = ranked[1].team;
      log(s, sc.partner, "Scottish Auction: became silent partner of '" + sc.title + "'", 0);
      news(s, sc.partner, "is the silent partner of '" + sc.title + "'");
    }
    s.events.push({ type: 'scottishWon', scriptId: sc.id, team: sc.team, partner: sc.partner, amt: sc.scottishBid });
  }

  // ── moving on ───────────────────────────────────────────────────────────────
  function advance(state) {
    const s = clone(state);
    s.events = [];
    const rng = makeRng(s);
    const step = ADVANCE[s.phase];
    if (!step) throw new Error('the game is over');
    step(s, rng);
    return s;
  }
  function goto(s, phase) { s.phase = phase; s.clock = 0; s.teams.forEach(t => { t.ready = false; }); }

  const ADVANCE = {
    welcome(s, rng) {
      const cfg = s.config;
      const deck = shuffle(D.SCRIPTS.slice(), rng).slice(0, cfg.mysteryCount + cfg.scottishCount);
      s.scripts = deck.map((d, i) => ({
        id: 'f' + i, slug: d.id, title: d.title, genre: d.genre, summary: d.summary, img: d.img, poster: d.poster,     // ids say nothing about the film
        pool: i < cfg.mysteryCount ? 'mystery' : 'scottish', lot: null, closed: false, opensAt: 0, deadline: null,
        rating: Math.round(cfg.minScriptRating + rng() * (cfg.maxScriptRating - cfg.minScriptRating)),     // FACT: setInitialRatingAndBuzz
        buzz: Math.round(cfg.minBuzz + rng() * (cfg.maxBuzz - cfg.minBuzz)),
        team: null, partner: null, director: null, cast: null, crew: null,
        mysteryBid: 0, scottishBid: 0, marketing: 0, released: false, season: null,
        revenue: 0, weekly: [], out: false, knockout: null, swing: 0, finalRating: null,
      }));
      goto(s, 'mystery');
      schedule(s, s.scripts.filter(sc => sc.pool === 'mystery'), 'mystery');
    },

    // Whatever is still open closes now. The winners are announced together, as hexagon + team + bid, and nothing more: the film
    // itself stays the buyer's secret.
    mystery(s, rng) {
      resolveMystery(s, rng);
      s.scripts.filter(sc => sc.pool === 'mystery' && sc.team != null).forEach(sc => news(s, sc.team, 'wins a mystery film for ' + money(sc.mysteryBid)));
      goto(s, 'mysteryResults');
    },

    mysteryResults(s) {
      goto(s, 'scottish');
      schedule(s, auctionScripts(s), 'scottish');
    },

    scottish(s, rng) {
      closeAll(s, rng);
      dealCast(s, rng);
      goto(s, 'shopping');
    },

    shopping(s) { s.season = 'spring'; goto(s, 'springAssembly'); },

    springAssembly(s, rng) { lockSeason(s, rng, 'spring'); goto(s, 'springPreview'); },
    summerAssembly(s, rng) { lockSeason(s, rng, 'summer'); goto(s, 'summerPreview'); },
    holidayAssembly(s, rng) { lockSeason(s, rng, 'holiday'); goto(s, 'holidayPreview'); },
    springPreview(s) { startSeason(s, 'spring'); },
    summerPreview(s) { startSeason(s, 'summer'); },
    holidayPreview(s) { startSeason(s, 'holiday'); },
    spring(s, rng) { weekend(s, rng, 'spring', 'summerAssembly'); },
    summer(s, rng) { weekend(s, rng, 'summer', 'holidayAssembly'); },
    holiday(s, rng) { weekend(s, rng, 'holiday', null); },
  };

  // The film is wrapped: its final rating is fixed now. The director's confidence is the width of the band the swing is drawn from.
  function lockSeason(s, rng, season) {
    s.season = season;
    s.scripts.filter(sc => sc.released && sc.season === season).forEach(sc => {
      sc.swing = Math.round((rng() - 0.5) * reliability(directorOf(s, sc)) * 10) / 10;               // uniform inside the white band
      sc.finalRating = Math.round(ratingOf(s, sc, true) * 10) / 10;
      sc.buzz = clamp(sc.buzz + sc.marketing * 10, 0, 100);                                       // INVENTED: +10 buzz per marketing level
    });
  }
  function startSeason(s, season) { s.season = season; s.weekend = 0; goto(s, season); }

  // INVENTED: how good a film is on 0..1 for the box office. It reads the raw rating (the shown 0..100 rating saturates, and then
  // nothing would tell a great film from a good one): -50 is a film the studio made alone, 200 is everything going right.
  const quality = (s, sc) => clamp((ratingOf(s, sc, true) + 50) / 250, 0, 1);

  // One weekend. INVENTED: the season's pool is shared out weekly by appeal (rating and buzz), same-genre films split a
  // crowded genre, buzz drifts toward the film's rating (word of mouth), and weak films are pulled from theatres.
  function weekend(s, rng, season, next) {
    const weeks = s.config.weeks[season];
    const live = s.scripts.filter(sc => sc.released && sc.season === season && !sc.out);
    const weekPool = s.config.pools[season] / weeks;
    if (live.length) {
      const genreCount = {};
      live.forEach(sc => { genreCount[sc.genre] = (genreCount[sc.genre] || 0) + 1; });
      const weights = live.map(sc => {
        const appeal = quality(s, sc) * 0.6 + buzzOf(sc) / 100 * 0.4;
        return Math.max(0.01, Math.pow(appeal, 1.6)) / (1 + 0.3 * (genreCount[sc.genre] - 1));
      });
      const total = weights.reduce((a, b) => a + b, 0);
      const earned = weights.map(w => Math.round(weekPool * w / total * 10) / 10);
      live.forEach((sc, i) => {
        sc.revenue = Math.round((sc.revenue + earned[i]) * 10) / 10;
        sc.weekly.push({ week: s.weekend, earned: earned[i], buzz: Math.round(sc.buzz * 10) / 10, share: weights[i] / total });
        s.events.push({ type: 'earned', scriptId: sc.id, earned: earned[i], week: s.weekend, share: weights[i] / total });
      });
      const top = live.reduce((b, sc, i) => (earned[i] > b.e ? { sc, e: earned[i] } : b), { sc: live[0], e: earned[0] });
      news(s, top.sc.team, "'" + top.sc.title + "' leads weekend " + (s.weekend + 1) + ' with ' + money(top.e));
      live.forEach(sc => {                                                                         // word of mouth, then noise
        sc.buzz = clamp(sc.buzz + (quality(s, sc) * 100 - sc.buzz) * 0.25 + (rng() - 0.5) * 10, 0, 100);
      });
      if (s.weekend < weeks - 1 && live.length > 1) {                                              // knockouts, never the last film
        const fair = 1 / live.length;
        const order = live.map((sc, i) => ({ sc, share: weights[i] / total })).sort((a, b) => a.share - b.share);
        order.forEach(o => {
          if (o.share < 0.35 * fair && s.scripts.filter(x => x.released && x.season === season && !x.out).length > 1) {
            o.sc.out = true;
            o.sc.knockout = buzzOf(o.sc) < ratingOf(s, o.sc) ? 'buzz' : 'rating';
            s.events.push({ type: 'knockout', scriptId: o.sc.id, reason: o.sc.knockout });
            news(s, o.sc.team, "'" + o.sc.title + "' is pulled from theatres");
          }
        });
      }
    }
    s.weekend++;
    if (s.weekend < weeks) return;                                                                 // more weekends to run
    s.events.push({ type: 'seasonOver', season });
    s.scripts.forEach(sc => {
      if (sc.released && sc.season === season) {                                                   // FACT wording
        const net = sc.revenue - directorCut(sc);
        log(s, sc.team, capital(season) + ": released '" + sc.title + "' with " + (sc.partner != null ? '50' : '100') + '% equity', sc.partner != null ? net / 2 : net);
        if (sc.partner != null) log(s, sc.partner, capital(season) + ": silent partner of '" + sc.title + "' with 50% equity", net / 2);
      }
    });
    if (next) { s.season = next.replace('Assembly', ''); goto(s, next); }
    else { finish(s); }
  }
  const capital = w => w.charAt(0).toUpperCase() + w.slice(1);

  function finish(s) {
    goto(s, 'gameOver');
    const released = s.scripts.filter(sc => sc.released);
    const best = (key, dir) => released.slice().sort((a, b) => dir * (key(b) - key(a)))[0];
    s.results = {
      standings: standings(s),
      bestRated: (best(sc => sc.finalRating == null ? -1e9 : sc.finalRating, 1) || {}).id || null,
      mostRevenue: (best(sc => sc.revenue, 1) || {}).id || null,
      lowestBudget: (best(sc => budgetOf(s, sc), -1) || {}).id || null,
    };
  }

  // ── checking a state ────────────────────────────────────────────────────────
  function invariants(s) {
    const bad = [];
    if (D.PHASES.indexOf(s.phase) < 0) bad.push('unknown phase ' + s.phase);
    s.teams.forEach(t => {
      if (!Number.isInteger(t.bids) || t.bids < 0) bad.push(t.name + ' has ' + t.bids + ' bids');
      if (t.cast.length > s.config.maxCastPerScript * Math.max(ownedBy(s, t.id).length, t.cast.length ? 1 : 0) && ownedBy(s, t.id).length) bad.push(t.name + ' holds too much cast');
    });
    // every hired cast and crew member sits on exactly the roster of the team castTeam / crewTeam names
    s.teams.forEach(t => {
      t.cast.forEach(id => { if (s.castTeam[id] !== t.id) bad.push(id + ' is on ' + t.name + "'s roster but castTeam says " + s.castTeam[id]); });
      t.crew.forEach(id => { if (s.crewTeam[id] !== t.id) bad.push(id + ' is on ' + t.name + "'s roster but crewTeam says " + s.crewTeam[id]); });
    });
    Object.keys(s.castTeam).forEach(id => { if (s.teams[s.castTeam[id]].cast.indexOf(id) < 0) bad.push(id + ' is owned by a team that does not list them'); });
    s.trades.forEach(t => {
      if (['pending', 'accepted', 'rejected', 'withdrawn', 'countered', 'void'].indexOf(t.status) < 0) bad.push('trade ' + t.id + ' has status ' + t.status);
      if (t.from === t.to || !s.teams[t.from] || !s.teams[t.to]) bad.push('trade ' + t.id + ' is between ' + t.from + ' and ' + t.to);
      if (!Number.isInteger(t.cash) || Math.abs(t.cash) > s.config.maxBid) bad.push('trade ' + t.id + ' has cash ' + t.cash);
    });
    s.scripts.forEach(sc => { if (sc.cast && s.teams[sc.team] && s.castTeam[sc.cast] !== sc.team) bad.push(sc.title + ' has cast that its team does not hold'); });
    const seenCast = {}, seenCrew = {};
    s.scripts.forEach(sc => {
      if (sc.team != null && sc.partner === sc.team) bad.push(sc.title + ' is its own silent partner');
      if (sc.partner != null && sc.team == null) bad.push(sc.title + ' has a partner but no owner');
      if (sc.released && sc.season == null) bad.push(sc.title + ' is released with no season');
      if (sc.cast && s.teams[sc.team] && s.teams[sc.team].cast.indexOf(sc.cast) < 0) bad.push(sc.title + ' uses cast its team does not own');
      if (sc.crew && s.teams[sc.team] && s.teams[sc.team].crew.indexOf(sc.crew) < 0) bad.push(sc.title + ' uses crew its team does not own');
      if (sc.cast) { if (seenCast[sc.cast]) bad.push(sc.cast + ' is on two films'); seenCast[sc.cast] = 1; }
      if (sc.crew) { if (seenCrew[sc.crew]) bad.push(sc.crew + ' is on two films'); seenCrew[sc.crew] = 1; }
      if (!Number.isFinite(sc.revenue) || sc.revenue < 0) bad.push(sc.title + ' revenue is ' + sc.revenue);
      if (sc.director && (sc.director.equity < 0 || sc.director.equity > s.config.maxShares * 10)) bad.push(sc.title + ' has bad equity');
      if (sc.released && s.teams[sc.team] == null) bad.push(sc.title + ' released with no owner');
    });
    s.directors.forEach(d => { if (d.slotsLeft < 0 || d.slotsLeft > s.config.directorSlots) bad.push(d.id + ' has ' + d.slotsLeft + ' slots'); });
    const signed = {};
    s.scripts.forEach(sc => { if (sc.director) signed[sc.director.id] = (signed[sc.director.id] || 0) + 1; });
    Object.keys(signed).forEach(id => { if (signed[id] > s.config.directorSlots) bad.push(id + ' directs ' + signed[id] + ' films'); });
    // Money is conserved: what the studios' ledgers add up to is what the films took in (after director cuts) minus every
    // purchase, fee, hire and marketing dollar that was spent.
    const spent = s.scripts.reduce((a, sc) => a + sc.mysteryBid + sc.scottishBid + (sc.director ? sc.director.fee : 0) + (sc.released ? marketingCost(s, sc) : 0), 0)
      + Object.keys(s.crewTeam).reduce((a, id) => a + crewCost(s, byId(D.CREW, id)), 0);
    const seasonDone = season => D.PHASES.indexOf(s.phase) > D.PHASES.indexOf(season);          // its revenue reaches the ledger when it ends
    const taken = s.scripts.reduce((a, sc) => a + (sc.season && !seasonDone(sc.season) ? 0 : sc.revenue - directorCut(sc)), 0);
    const ledger = s.teams.reduce((a, t) => a + teamProfit(s, t.id), 0);
    if (Math.abs(ledger - (taken - spent)) > 0.5 + s.log.length * 0.05) bad.push('ledger ' + ledger.toFixed(1) + ' != revenue ' + taken.toFixed(1) + ' - spend ' + spent.toFixed(1));
    if (s.phase === 'gameOver') {
      D.SEASONS.forEach(season => {
        const films = s.scripts.filter(sc => sc.released && sc.season === season);
        const got = films.reduce((a, sc) => a + sc.revenue, 0);
        const cap = s.config.pools[season];
        if (got > cap + films.length * 0.2 + 1) bad.push(season + ' grossed ' + got + ' of a ' + cap + ' pool');
        if (films.length && got < cap - films.length * 0.2 - 1) bad.push(season + ' left money on the table: ' + got + ' of ' + cap);
      });
    }
    return bad;
  }

  return { directorAskFor, linesOf, init, act, advance, tick, isOpen, allClosed, auctionScripts, hiddenFrom, label, view, allReady, ratingOf, budgetOf, filmProfit, directorCut, teamProfit, standings, invariants,
    quality, reliability, castNames, topBid, rankedBids, directorAsk, equityText, money, unread, scriptById, ownedBy, castOf, crewOf, directorOf, marketingCost, buzzOf, isAssembly, isPreview, isRelease, seasonOf };
});
