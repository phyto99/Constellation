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
      case 'shopping': return tradeReply(s, team, p) || shopping(s, team, p);
      default:
        if (H.isAssembly(s.phase)) return tradeReply(s, team, p) || assembly(s, team, p);
        return null;
    }
  }

  // ── cast trading ───────────────────────────────────────────────────────────
  // How a studio talks. All INVENTED; the original's trade offers carried free text, so the bots write some.
  const SAY = {
    balanced:    { offer: ['Swap? I think we both win.', 'This helps us both.'], yes: ['Deal.', 'Pleasure doing business.'], no: ['Not for me.', 'Pass, thanks.'], counter: ['Close. Make it worth my while:'] },
    blockbuster: { offer: ['I want {want}. Name your price.', 'Big names for big films. Trade?'], yes: ['Done. Next.', 'Easy.'], no: ['Insulting.', 'Not a chance.'], counter: ['Add some cash and we talk:'] },
    bargain:     { offer: ['A fair swap, friend?', 'Swap, no fuss?'], yes: ['Fine, a bargain.', 'Deal, deal.'], no: ['Too rich for me.', 'I can do better elsewhere.'], counter: ['Meet me halfway:'] },
    miser:       { offer: ['Swap.', 'Even trade.'], yes: ['Ok.', 'Fine.'], no: ['No.', 'Nope.'], counter: ['More:'] },
  };
  const line = (s, t, kind, salt) => { const list = SAY[persona(t).id][kind]; return list[Math.floor(jitter(s, t, 40 + salt) * list.length)]; };
  const castById = id => D.CAST.find(c => c.id === id);
  const termFor = (c, genre) => (c.goodGenres.indexOf(genre) >= 0 ? 25 : c.badGenres.indexOf(genre) >= 0 ? -25 : 0);
  const MARGIN = { balanced: 0.5, blockbuster: 0.8, bargain: 0.3, miser: 1.0 };

  // The best use of a roster: films in order of script rating each take the best cast left, else the studio (-50). $M at 0.35 a point.
  function assignment(s, t, ids) {
    const films = H.ownedBy(s, t).filter(f => !f.released).sort((a, b) => b.rating - a.rating || (a.id < b.id ? -1 : 1));
    const free = ids.slice(), map = {};
    let v = 0;
    films.forEach(f => {
      let bi = -1, bt = -50;
      free.forEach((id, i) => { const term = termFor(castById(id), f.genre); if (term > bt) { bt = term; bi = i; } });
      map[f.id] = bi >= 0 ? free.splice(bi, 1)[0] : null;
      v += bt;
    });
    return { map, value: v * 0.35 };
  }
  const rosterValue = (s, t, ids) => assignment(s, t, ids).value;
  const onReleased = (s, id) => s.scripts.some(f => f.released && f.cast === id);
  function assignCast(s, team) {                                    // put the roster where it does the most good
    const { map } = assignment(s, team.id, team.cast);
    for (const f of H.ownedBy(s, team.id)) {
      if (f.released || !(f.id in map)) continue;
      if (map[f.id] && f.cast !== map[f.id]) return { type: 'assign', scriptId: f.id, role: 'cast', id: map[f.id] };
    }
    return null;
  }
  const capOk = (s, from, give, want, to) => from.cast.length - give.length + want.length <= s.config.maxCastPerScript * H.ownedBy(s, from.id).length
    && to.cast.length + give.length - want.length <= s.config.maxCastPerScript * H.ownedBy(s, to.id).length;
  function legal(s, t, action) { try { H.act(s, t, action); return true; } catch (e) { return false; } }

  // Answer an offer someone made me: take it, counter with more cash, or refuse.
  function tradeReply(s, team, p) {
    const tr = s.trades.find(x => x.to === team.id && x.status === 'pending');
    if (!tr) return null;
    const me = team.cast.filter(id => tr.want.indexOf(id) < 0).concat(tr.give);
    const delta = rosterValue(s, team.id, me) - rosterValue(s, team.id, team.cast) + tr.cash;      // what I net, $M
    const margin = MARGIN[p.id];
    if (!legal(s, team.id, { type: 'tradeAccept', id: tr.id })) return { type: 'tradeReject', id: tr.id, text: 'That no longer works.' };
    if (delta >= margin) return { type: 'tradeAccept', id: tr.id, text: line(s, team.id, 'yes', tr.id) };
    if (delta > -9 && tr.counterOf == null) {
      const ask = Math.ceil(margin + 0.5 - delta);
      const cash = -(tr.cash + ask);                                                         // I now offer: I receive the extra
      const counter = { type: 'tradeOffer', to: tr.from, give: tr.want, want: tr.give, cash, counterOf: tr.id, text: line(s, team.id, 'counter', tr.id) + ' ' + H.money(Math.abs(cash)) };
      if (Math.abs(cash) <= s.config.maxBid && legal(s, team.id, counter)) return counter;
    }
    return { type: 'tradeReject', id: tr.id, text: line(s, team.id, 'no', tr.id) };
  }

  // Look for a swap that makes both sides better off (or one cast for cash they would take).
  function propose(s, team, p) {
    if (s.phase !== 'shopping') return null;
    const sent = s.trades.filter(x => x.from === team.id);
    if (sent.some(x => x.status === 'pending') || sent.filter(x => x.phase === s.phase).length >= 2) return null;
    const mine = team.cast.filter(id => !onReleased(s, id));
    const myBefore = rosterValue(s, team.id, team.cast);
    let best = null;
    s.teams.forEach(o => {
      if (o.id === team.id) return;
      const theirBefore = rosterValue(s, o.id, o.cast);
      o.cast.filter(id => !onReleased(s, id)).forEach(wantId => {
        [null].concat(mine).forEach(giveId => {
          const give = giveId ? [giveId] : [], want = [wantId];
          if (!capOk(s, team, give, want, o)) return;
          const myGain = rosterValue(s, team.id, team.cast.filter(id => id !== giveId).concat(wantId)) - myBefore;
          const theirGain = rosterValue(s, o.id, o.cast.filter(id => id !== wantId).concat(give)) - theirBefore;
          const cash = Math.max(0, Math.ceil(MARGIN[persona(o.id).id] + 0.5 - theirGain));
          const net = myGain - cash;
          if (net >= 3 && cash <= 40 && (!best || net > best.net)) best = { o, give, want, cash, net };
        });
      });
    });
    if (!best) return null;
    const names = H.castNames(best.want);
    const action = { type: 'tradeOffer', to: best.o.id, give: best.give, want: best.want, cash: best.cash, text: line(s, team.id, 'offer', best.o.id).replace('{want}', names) };
    return legal(s, team.id, action) ? action : null;
  }

  function mystery(s, team, p) {
    if (p.mystery > 0) {
      const mine = s.mystery.bids[team.id] || {};
      const open = s.scripts.filter(x => x.pool === 'mystery' && mine[x.id] == null && H.isOpen(s, x));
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
        if (sc.team != null || (sc.pool === 'mystery' && !sc.unsoldMystery) || !H.isOpen(s, sc)) return;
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
    const fix = assignCast(s, team);                                // after a trade, the cast move to where they help most
    if (fix) return fix;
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
    return propose(s, team, p) || (team.ready ? null : { type: 'ready' });          // last, and only once dressed: look for a trade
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

  return { next, run, persona, PERSONAS, worth, rosterValue, SAY };
});
