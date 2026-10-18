// GOLAD - the rules, as pure functions. GoladRoom (server.js) plays by exactly this file; so does the AI,
// and so does the simulator (test/rules.mjs), which plays thousands of games of it.
//
// Two players share a board of cells running a Life-like automaton. A cell is 0 (empty), 1 (player 1),
// 2 (player 2) or 3 (neutral: born where both sides tied). On your turn you either
//   place:  put a cell on an empty square by giving up two of your own  { action:'place', cellIndex, ventricle1, ventricle2 }
//   remove: take any one cell off the board                             { action:'remove', cellIndex }
// then the automaton takes one step (birth/survive counts, default B3/S23). You win when the other side has no cells.
//
// This file used to exist twice: the room stepped the board in stepGolad(), the AI in _goladStep().
// They were identical; now there is one. test/golad.test.mjs proves this file matches the old code.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GoladRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {

  // ── the automaton ──────────────────────────────────────────────────────────
  // [player-1 neighbours, player-2 neighbours, neutral neighbours] of the cell at idx
  function neighbors(cells, bs, idx) {
    const x = idx % bs, y = Math.floor(idx / bs);
    let t1 = 0, t2 = 0, tg = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && nx < bs && ny >= 0 && ny < bs) {
          const v = cells[ny * bs + nx];
          if (v === 1) t1++; else if (v === 2) t2++; else if (v === 3) tg++;
        }
      }
    }
    return [t1, t2, tg];
  }

  // The board one step later. A birth belongs to the side with more neighbours, or is neutral on a tie.
  function step(cells, bs, birth, survive) {
    const next = new Array(cells.length).fill(0);
    for (let i = 0; i < cells.length; i++) {
      const [t1, t2, tg] = neighbors(cells, bs, i);
      const total = t1 + t2 + tg, cur = cells[i];
      if (cur === 0) { if (birth.includes(total)) next[i] = t1 > t2 ? 1 : t2 > t1 ? 2 : 3; }
      else           { next[i] = survive.includes(total) ? cur : 0; }
    }
    return next;
  }

  // [player-1 cells, player-2 cells]
  function count(cells) {
    let a = 0, b = 0;
    for (const c of cells) { if (c === 1) a++; else if (c === 2) b++; }
    return [a, b];
  }

  // ── the game (the contract in game/lib/sim.js) ──────────────────────────────
  const minTeams = 2, maxTeams = 2;

  function init(config, teamCount, rng) {
    const bs = config.boardSize || 16;
    const cells = new Array(bs * bs).fill(0);
    const total = bs * bs;
    for (let i = 0; i < Math.floor(total / 2); i++) {         // the board is made symmetric: what one side gets, the other mirrors
      const r = rng();
      if (r < 0.25)     { cells[i] = 1; cells[total - 1 - i] = 2; }
      else if (r < 0.5) { cells[i] = 2; cells[total - 1 - i] = 1; }
    }
    return { bs, birth: config.birth || [3], survive: config.survive || [2, 3], cells, turn: 0, over: false, winner: -1 };
  }

  const currentTeam = s => (s.over ? null : s.turn);
  const isTerminal = s => s.over;
  // winner: 0 or 1, or 2 when both sides vanish together (a draw)
  const result = s => ({ winner: s.winner === 0 || s.winner === 1 ? s.winner : null });

  const isIndex = (n, len) => Number.isInteger(n) && n >= 0 && n < len;

  // Validate and play one move, then step the board and decide whether anyone has won.
  function apply(s, move) {
    if (s.over) throw new Error('the game is over');
    const m = move && typeof move === 'object' ? move : {};
    const { action, cellIndex, ventricle1, ventricle2 } = m;
    const ps = s.turn + 1;                                    // the cell value this player owns
    const cells = s.cells.slice();
    if (!isIndex(cellIndex, cells.length)) throw new Error('cellIndex is not a square on the board');

    if (action === 'place') {
      if (cells[cellIndex] !== 0) throw new Error('you can only place on an empty square');
      if (!isIndex(ventricle1, cells.length) || !isIndex(ventricle2, cells.length)) throw new Error('both cells to give up must be squares on the board');
      if (cells[ventricle1] !== ps || cells[ventricle2] !== ps) throw new Error('you can only give up your own cells');
      if (ventricle1 === ventricle2) throw new Error('give up two different cells');
      cells[cellIndex] = ps; cells[ventricle1] = 0; cells[ventricle2] = 0;
    } else if (action === 'remove') {
      if (cells[cellIndex] === 0) throw new Error('there is nothing on that square to remove');
      cells[cellIndex] = 0;
    } else {
      throw new Error('action must be "place" or "remove"');
    }

    const after = step(cells, s.bs, s.birth, s.survive);
    const [t0, t1] = count(after);
    if (t0 === 0 || t1 === 0) {
      const winner = (t0 === 0 && t1 > 0) ? 1 : (t1 === 0 && t0 > 0) ? 0 : 2;
      return { ...s, cells: after, over: true, winner };
    }
    return { ...s, cells: after, turn: s.turn === 0 ? 1 : 0 };
  }

  // Far too many legal moves to list on a big board (every empty square x every pair of your cells),
  // so the simulator is given a sampler and a yes/no test instead of legalMoves().
  function randomMove(s, rng) {
    const ps = s.turn + 1, own = [], empty = [], any = [];
    s.cells.forEach((c, i) => { if (c === ps) own.push(i); if (c === 0) empty.push(i); else any.push(i); });
    const canPlace = own.length >= 2 && empty.length >= 1, canRemove = any.length >= 1;
    if (!canPlace && !canRemove) return null;
    const pick = list => list[Math.floor(rng() * list.length)];
    if (canPlace && (!canRemove || rng() < 0.5)) {
      const a = pick(own);
      let b = pick(own); while (b === a) b = pick(own);
      return { action: 'place', cellIndex: pick(empty), ventricle1: a, ventricle2: b };
    }
    return { action: 'remove', cellIndex: pick(any) };
  }
  function isLegal(s, move) { try { apply(s, move); return true; } catch (_) { return false; } }

  function invariants(s) {
    const bad = [];
    if (s.cells.length !== s.bs * s.bs) bad.push(`board has ${s.cells.length} squares, wanted ${s.bs * s.bs}`);
    if (!s.cells.every(c => c === 0 || c === 1 || c === 2 || c === 3)) bad.push('a cell holds something other than 0, 1, 2 or 3');
    if (s.turn !== 0 && s.turn !== 1) bad.push(`turn is ${s.turn}`);
    const [t0, t1] = count(s.cells);
    if (s.over) {
      if (![0, 1, 2].includes(s.winner)) bad.push(`the game is over but winner is ${s.winner}`);
      if (t0 !== 0 && t1 !== 0) bad.push('the game is over but both players still have cells');
      if (s.winner === 0 && !(t1 === 0 && t0 > 0)) bad.push('player 1 won but player 2 still has cells or player 1 has none');
      if (s.winner === 1 && !(t0 === 0 && t1 > 0)) bad.push('player 2 won but player 1 still has cells or player 2 has none');
    } else {
      if (t0 === 0 || t1 === 0) bad.push('a player has no cells but the game is not over');
      if (s.winner !== -1) bad.push(`the game is not over but winner is ${s.winner}`);
    }
    return bad;
  }

  // ── the computer players (moved here unchanged from server.js) ──────────────
  function ratio(cells, myState) {
    let mine = 0, opp = 0;
    const os = myState === 1 ? 2 : 1;
    for (const c of cells) { if (c === myState) mine++; else if (c === os) opp++; }
    return opp === 0 ? (mine > 0 ? 1e9 : 0) : mine / opp;
  }

  // Removes the cell sitting next to the most enemy cells.
  function dumbAI(cells, bs, myState) {
    let best = -1, bestScore = -1;
    for (let i = 0; i < cells.length; i++) {
      if (cells[i] !== 0) {
        const [t1, t2, tg] = neighbors(cells, bs, i);
        const oppN = myState === 1 ? t2 + tg : t1 + tg;
        if (oppN > bestScore) { bestScore = oppN; best = i; }
      }
    }
    return best !== -1 ? { action: 'remove', cellIndex: best } : null;
  }

  // Looks one step ahead for the move that leaves the best own/enemy ratio.
  function okayAI(cells, bs, myState, birth, survive) {
    const mine = [];
    for (let i = 0; i < cells.length; i++) if (cells[i] === myState) mine.push(i);

    let bv1 = -1, bv2 = -1, bestVR = -1;
    for (let m = 0; m < mine.length - 1; m++) {
      for (let n = m + 1; n < mine.length; n++) {
        const t = cells.slice(); t[mine[m]] = 0; t[mine[n]] = 0;
        const r = ratio(step(t, bs, birth, survive), myState);
        if (r > bestVR) { bestVR = r; bv1 = mine[m]; bv2 = mine[n]; }
      }
    }
    let bestRatio = -1, bestCell = -1, bestV1 = -1, bestV2 = -1;
    if (bv1 !== -1) {
      for (let i = 0; i < cells.length; i++) {
        if (cells[i] === 0) {
          const t = cells.slice(); t[i] = myState; t[bv1] = 0; t[bv2] = 0;
          const r = ratio(step(t, bs, birth, survive), myState);
          if (r > bestRatio) { bestRatio = r; bestCell = i; bestV1 = bv1; bestV2 = bv2; }
        }
      }
    }
    for (let i = 0; i < cells.length; i++) {
      if (cells[i] !== 0) {
        const t = cells.slice(); t[i] = 0;
        const r = ratio(step(t, bs, birth, survive), myState);
        if (r > bestRatio) { bestRatio = r; bestCell = i; bestV1 = -1; bestV2 = -1; }
      }
    }
    if (bestCell === -1) return dumbAI(cells, bs, myState);
    if (bestV1 === -1) return { action: 'remove', cellIndex: bestCell };
    return { action: 'place', cellIndex: bestCell, ventricle1: bestV1, ventricle2: bestV2 };
  }

  return {
    neighbors, step, count,
    minTeams, maxTeams, init, currentTeam, isTerminal, result, apply, randomMove, isLegal, invariants,
    ai: { dumb: dumbAI, okay: okayAI },
  };
});
