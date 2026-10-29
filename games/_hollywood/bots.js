// Hollywood bots: given a state and a team, say the one thing that team would do next, or null when it is done.
// Nothing here is from the original (its bots, if any, were server code that was not recovered): every number is INVENTED
// and tuned by test/hollywood_engine.mjs so that no single persona dominates.
//
//   next(state, team)   -> action | null     feed it to Hollywood.act(state, team, action)
//   run(state, opts)    -> state             lets every bot team act until all of them are quiet (used by tests and the solo page)
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./data.js'), require('./engine.js'));
  else root.HollywoodBots = factory(root.HollywoodData, root.Hollywood);
})(typeof self !== 'undefined' ? self : this, function (D, H) {

  // aggr: how high it bids. mystery: appetite for the blind auction (0 skips it and keeps the bid for later).
  // mark: how much it spends on marketing.
  const PERSONAS = [
    { id: 'balanced',    aggr: 1.0,  mystery: 1.0, mark: 1.0 },
    { id: 'blockbuster', aggr: 1.25, mystery: 1.25, mark: 1.4 },
    { id: 'bargain',     aggr: 0.75, mystery: 0.5, mark: 0.8 },
    { id: 'miser',       aggr: 0.55, mystery: 0,   mark: 0.4 },
  ];
  const persona = team => PERSONAS[team % PERSONAS.length];

  // Deterministic "randomness" from the state, so a bot's choice replays.
  function jitter(s, team, salt) {
    let h = (s.rng ^ Math.imul(team + 1, 2654435761) ^ Math.imul(s.log.length + 7, 40503) ^ Math.imul(s.scottish.bids.length + 3, 69069) ^ Math.imul(salt + 1, 1597334677)) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  // What a film of this script rating is worth to own, before talent and marketing. $M.
  const worth = r => 75 * Math.pow(Math.max(0, r) / 100, 1.4);

  function next(s, t) {
    const team = s.teams[t];
    const p = persona(t);
    switch (s.phase) {
      case 'mystery': return mystery(s, team, p);
      case 'scottish': return scottish(s, team, p);
      case 'shopping': return shopping(s, team, p);
      default:
        if (H.isAssembly(s.phase)) return assembly(s, team, p);
        return null;
    }
  }

  function mystery(s, team, p) {
    if (p.mystery > 0) {
      const mine = s.mystery.bids[team.id] || {};
      const open = s.scripts.filter(x => x.pool === 'mystery' && mine[x.id] == null);
      const spare = team.bids - 6;                                  // keep bids for the open auction
      if (open.length && spare > 0) {
        const sc = open[Math.floor(jitter(s, team.id, 1) * open.length)];
        return { type: 'mysteryBid', scriptId: sc.id, amt: Math.max(1, Math.round(31 * p.aggr * p.mystery * (0.35 + jitter(s, team.id, 2) * 0.45))) };
      }
    }
    return team.ready ? null : { type: 'ready' };
  }

  function scottish(s, team, p) {
    if (team.bids > 0) {
      let best = null;
      s.scripts.forEach(sc => {
        if (sc.team != null || (sc.pool === 'mystery' && !sc.unsoldMystery)) return;
        const top = H.topBid(s, sc.id);
        if (top && top.team === team.id) return;                    // already winning it
        const v = worth(sc.rating) * p.aggr;
        const floor = top ? top.amt : 0;
        const room = v - floor;
        if (room < 2) return;
        if (!best || room > best.room) best = { sc, top, v, room };
      });
      if (best) {
        const j = jitter(s, team.id, 5);
        const amt = best.top ? best.top.amt + Math.round(2 + j * 4) : Math.round(best.v * (0.25 + j * 0.25));
        const capped = Math.min(Math.max(1, amt), Math.floor(best.v));
        if (!best.top || capped > best.top.amt) return { type: 'bid', scriptId: best.sc.id, amt: Math.max(1, capped) };
      }
    }
    return team.ready ? null : { type: 'ready' };
  }

  // Hire what makes each owned film good as cheaply as it can: a director only when the genre fits, the cheapest cast who
  // is good in the genre, and crew just good enough to reach the target rating.
  function shopping(s, team, p) {
    const owned = H.ownedBy(s, team.id).filter(x => !x.released).sort((a, b) => b.rating - a.rating);
    for (const sc of owned) {
      if (sc.rating < 18) continue;                                 // not worth dressing
      if (!sc.director) {
        const dir = D.DIRECTORS.filter(d => d.genres.indexOf(sc.genre) >= 0 && s.directors.find(x => x.id === d.id).slotsLeft > 0 && !s.blocked[team.id + '|' + d.id + '|' + sc.id])
          .sort((a, b) => H.directorAsk(a, sc) - H.directorAsk(b, sc))[0];
        if (dir && H.directorAsk(dir, sc) < 0.7 * worth(sc.rating) + 12) {
          const chat = s.negotiations[team.id + '|' + dir.id + '|' + sc.id] || [];
          const last = chat[chat.length - 1];
          if (last && last.type === 'counter') return { type: 'acceptCounter', dirId: dir.id, scriptId: sc.id };
          if (!last || last.from === 'you' || last.type === 'close') {
            const bump = chat.filter(c => c.from === 'you').length;
            return { type: 'offerDirector', dirId: dir.id, scriptId: sc.id, amt: Math.ceil(H.directorAsk(dir, sc)) + bump * 2, equity: 0 };
          }
          if (last.type === 'accept') { /* signed */ } else if (last.type === 'reject' || last.type === 'blocked') { /* look elsewhere next pass */ }
        }
      }
      const roster = D.CAST.filter(c => s.castTeam[c.id] == null);          // team 0 is a team: never test it for truthiness
      if (!sc.cast) {
        const mine = team.cast.filter(id => !s.scripts.some(x => x.team === team.id && x.cast === id));
        if (mine.length) {
          const pick = mine.map(id => D.CAST.find(c => c.id === id)).sort((a, b) => castTerm(b, sc) - castTerm(a, sc))[0];
          return { type: 'assign', scriptId: sc.id, role: 'cast', id: pick.id };
        }
        const good = roster.filter(c => c.goodGenres.indexOf(sc.genre) >= 0).sort((a, b) => a.price - b.price)[0];
        const neutral = roster.filter(c => c.badGenres.indexOf(sc.genre) < 0).sort((a, b) => a.price - b.price)[0];
        const choice = good && good.price <= neutral.price + 10 ? good : neutral;
        if (choice && team.cast.length + 1 <= s.config.maxCastPerScript * H.ownedBy(s, team.id).length) return { type: 'hireCast', id: choice.id };
      }
      if (!sc.crew) {
        const mine = team.crew.filter(id => !s.scripts.some(x => x.team === team.id && x.crew === id));
        if (mine.length) return { type: 'assign', scriptId: sc.id, role: 'crew', id: mine[0] };
        const need = 105 - (sc.rating + (sc.director ? 25 : 0) + 8);
        const pool = D.CREW.filter(c => s.crewTeam[c.id] == null);
        const fit = pool.filter(c => c.rating >= need).sort((a, b) => a.price - b.price)[0] || pool.sort((a, b) => b.rating - a.rating)[0];
        if (fit && team.crew.length + 1 <= H.ownedBy(s, team.id).length) return { type: 'hireCrew', id: fit.id };
      }
    }
    // an assignment that has just been bought but not yet placed
    for (const sc of owned) {
      if (sc.rating < 18) continue;
      if (!sc.cast) { const free = team.cast.find(id => !s.scripts.some(x => x.team === team.id && x.cast === id)); if (free) return { type: 'assign', scriptId: sc.id, role: 'cast', id: free }; }
      if (!sc.crew) { const free = team.crew.find(id => !s.scripts.some(x => x.team === team.id && x.crew === id)); if (free) return { type: 'assign', scriptId: sc.id, role: 'crew', id: free }; }
    }
    return team.ready ? null : { type: 'ready' };
  }
  const castTerm = (c, sc) => (c.goodGenres.indexOf(sc.genre) >= 0 ? 25 : c.badGenres.indexOf(sc.genre) >= 0 ? -25 : 0);

  // Best films to the big seasons: holiday, then summer, then spring; each film once, with marketing in proportion to its rating.
  function assembly(s, team, p) {
    const season = H.seasonOf(s.phase);
    const waiting = H.ownedBy(s, team.id).filter(x => !x.released);
    const ranked = waiting.slice().sort((a, b) => H.ratingOf(s, b, true) - H.ratingOf(s, a, true));
    const order = ['holiday', 'summer', 'spring'];
    const plan = {};
    ranked.forEach((sc, i) => { plan[sc.id] = order[i % 3]; });
    if (season === 'holiday') ranked.forEach(sc => { plan[sc.id] = 'holiday'; });          // last chance: everything left goes
    const due = ranked.filter(sc => plan[sc.id] === season && (H.ratingOf(s, sc, true) >= 25 || season === 'holiday' && H.ratingOf(s, sc, true) >= 15));
    if (due.length) {
      const sc = due[0];
      const r = H.ratingOf(s, sc, true);
      const level = Math.max(0, Math.min(4, Math.round((r - 80) / 30 * p.mark)));
      return { type: 'release', scriptId: sc.id, marketing: level };
    }
    return team.ready ? null : { type: 'ready' };
  }

  // Let every bot team act until none has anything left to do (bounded so a bug cannot spin).
  function run(s, opts) {
    const only = opts && opts.teams;
    let guard = 0, moved = true;
    while (moved && guard++ < 4000) {
      moved = false;
      for (const team of s.teams) {
        if (team.human && !(opts && opts.includeHumans)) continue;
        if (only && only.indexOf(team.id) < 0) continue;
        const a = next(s, team.id);
        if (!a) continue;
        try { s = H.act(s, team.id, a); moved = true; }
        catch (e) { if (opts && opts.strict) throw new Error('bot ' + team.id + ' tried ' + JSON.stringify(a) + ': ' + e.message); s = H.act(s, team.id, { type: 'ready' }); }
      }
    }
    return s;
  }

  return { next, run, persona, PERSONAS, worth };
});
