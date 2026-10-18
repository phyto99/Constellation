// The rules simulator: play thousands of seeded games of a rules.js and check, after every move,
// that the rules behave. A failure prints the seed and the moves so it can be replayed exactly.
//
//   const { simulate } = require('./lib/sim');
//   const report = simulate(require('./games/nim/rules'), { teams: 2, games: 500, seed: 1 });
//   report.ok, report.failures, report.stats
//
// The contract a rules.js must honour (checkContract() says the same in code):
//
//   init(config, teamCount, rng) -> state     rng() is a seeded [0,1) generator: use it, never Math.random
//   currentTeam(state)  -> team number | null  whose turn it is (null once the game is over)
//   apply(state, move)  -> new state           pure (never edits `state`); throws Error("why") on an illegal move
//   isTerminal(state)   -> boolean
//   result(state)       -> { winner: team | null, scores?: number[] }     winner null = draw
//   and the moves, in ONE of two ways:
//     legalMoves(state) -> move[]              EVERY legal move for currentTeam; never empty unless the game is over
//     randomMove(state, rng) -> move | null    for games with too many moves to list: any one legal move, or null if
//     isLegal(state, move) -> boolean          there is none; isLegal must agree with apply (true <=> apply accepts)
//   invariants(state)   -> string[]            optional: extra things that must always be true; [] = fine
//   view(state, team)   -> what that team may see   optional (fog of war); default: the whole state
//
// State and moves must survive JSON.stringify/parse unchanged: they travel over the wire as JSON.
const { isDeepStrictEqual } = require('util');

const REQUIRED = ['init', 'currentTeam', 'apply', 'isTerminal', 'result'];

// mulberry32: small, fast, good enough, and identical everywhere.
function rngFrom(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const json = v => JSON.stringify(v);
// Survives the wire unchanged: NaN, Infinity, undefined fields, Maps, Dates and functions do not.
const isJsonSafe = v => { try { return json(v) !== undefined && isDeepStrictEqual(JSON.parse(json(v)), v); } catch (_) { return false; } };

// Things that are never a legal move in any game; plus some legal moves with every number nudged.
function junkMoves(legal) {
  const out = [null, undefined, 0, 1, -1, 'x', '', true, [], {}, { type: 'nope' }, { x: 'a' }, [1, 2, 3], NaN, Infinity];
  const nudge = (v, d) => {
    if (typeof v === 'number') return v + d;
    if (Array.isArray(v)) return v.map(x => nudge(x, d));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, nudge(x, d)]));
    return v;
  };
  for (const m of legal.slice(0, 6)) for (const d of [1, -1, 1000, -1000]) out.push(nudge(m, d));
  return out;
}

function checkContract(rules) {
  const missing = REQUIRED.filter(f => typeof rules[f] !== 'function');
  const listed = typeof rules.legalMoves === 'function';
  const sampled = typeof rules.randomMove === 'function' && typeof rules.isLegal === 'function';
  if (!listed && !sampled) missing.push('legalMoves (or, for games with too many moves to list, randomMove + isLegal)');
  if (missing.length) throw new Error(`rules.js is missing ${missing.join(', ')} - see the contract at the top of game/lib/sim.js`);
  return listed;
}

function simulate(rules, { config = {}, teams = 2, games = 200, seed = 1, maxMoves = 5000, junkEvery = 5 } = {}) {
  const listed = checkContract(rules);
  const failures = [];
  const stats = { games: 0, moves: 0, minLen: Infinity, maxLen: 0, wins: Array(teams).fill(0), draws: 0 };

  for (let g = 0; g < games; g++) {
    const gameSeed = seed + g;
    const rng = rngFrom(gameSeed * 7919 + 17);                 // picks the moves
    const log = [];
    const fail = message => { failures.push({ game: g, seed: gameSeed, message, moves: log.slice(-30), moveCount: log.length }); };
    const failed = () => failures.length > 0 && failures[failures.length - 1].game === g;
    let state;

    // Does apply accept this move? (without letting a refusal change anything)
    const tryApply = move => { try { return { next: rules.apply(state, move) }; } catch (e) { return { error: e }; } };

    // Moves that are not legal must be refused, and handling any move must not change the state it was given.
    // In sampled mode isLegal() and apply() must agree on every move tried.
    const checkJunk = (sample, claimsLegal) => {
      const before = json(state);
      for (const junk of junkMoves(sample)) {
        const legal = claimsLegal(junk);
        const { error } = tryApply(junk);
        if (json(state) !== before) return fail(`apply() changed the state while handling ${json(junk)}`);
        if (listed) {
          if (!legal && !error) return fail(`apply() accepted a move that is not legal: ${json(junk)} (either apply must refuse it, or legalMoves must list it)`);
        } else {
          if (legal && error) return fail(`isLegal() says ${json(junk)} is legal but apply() refuses it (${error.message})`);
          if (!legal && !error) return fail(`apply() accepted ${json(junk)}, which isLegal() says is not legal`);
        }
      }
    };

    try {
      state = rules.init(config, teams, rngFrom(gameSeed));
      if (!isJsonSafe(state)) { fail('init() returned state that does not survive JSON.stringify/parse'); continue; }
      const initial = json(state);
      let finished = false;

      for (let step = 0; step <= maxMoves && !failed(); step++) {
        const bad = (rules.invariants ? rules.invariants(state) : []) || [];
        if (bad.length) { fail(`invariant broken after ${log.length} moves: ${bad.join('; ')}`); break; }

        if (rules.isTerminal(state)) {
          const res = rules.result(state);
          const okWinner = res && (res.winner === null || (Number.isInteger(res.winner) && res.winner >= 0 && res.winner < teams));
          if (!okWinner) { fail(`result() gave an invalid winner: ${json(res)} (wanted null or 0..${teams - 1})`); break; }
          if (listed && rules.legalMoves(state).length) { fail('the game is over (isTerminal) but legalMoves() still offers moves'); break; }
          res.winner === null ? stats.draws++ : stats.wins[res.winner]++;
          finished = true;
          break;
        }
        if (step === maxMoves) break;

        const team = rules.currentTeam(state);
        if (!Number.isInteger(team) || team < 0 || team >= teams) { fail(`currentTeam() gave ${json(team)} in a game that is not over (wanted 0..${teams - 1})`); break; }

        let move;
        if (listed) {
          const legal = rules.legalMoves(state);
          if (!Array.isArray(legal) || !legal.length) { fail(`stuck: the game is not over but team ${team} has no legal move (legalMoves() returned ${json(legal)})`); break; }
          if (!legal.every(isJsonSafe)) { fail('legalMoves() contains a move that does not survive JSON.stringify/parse'); break; }
          if (new Set(legal.map(json)).size !== legal.length) { fail('legalMoves() lists the same move twice'); break; }
          if (step % junkEvery === 0) { const set = new Set(legal.map(json)); checkJunk(legal, junk => set.has(json(junk))); if (failed()) break; }
          move = legal[Math.floor(rng() * legal.length)];
        } else {
          move = rules.randomMove(state, rng);
          if (move === null || move === undefined) { fail(`stuck: the game is not over but team ${team} has no legal move (randomMove() returned ${json(move)})`); break; }
          if (!isJsonSafe(move)) { fail('randomMove() returned a move that does not survive JSON.stringify/parse'); break; }
          if (!rules.isLegal(state, move)) { fail(`randomMove() returned ${json(move)}, which isLegal() refuses`); break; }
          if (step % junkEvery === 0) { checkJunk([move], junk => rules.isLegal(state, junk) === true); if (failed()) break; }
        }

        const before = json(state);
        const { next, error } = tryApply(move);
        if (error) { fail(`apply() refused a legal move: ${json(move)} (${error.message})`); break; }
        if (json(state) !== before) { fail(`apply() edited the state it was given on move ${json(move)}: it must return a new state`); break; }
        if (!isJsonSafe(next)) { fail(`apply() returned state that does not survive JSON.stringify/parse after ${json(move)}`); break; }
        log.push(move);
        state = next;
      }

      if (failed()) continue;
      if (!finished) { fail(`the game did not end within ${maxMoves} moves`); continue; }

      // Same seed, same moves -> same game. Nothing may depend on the clock or Math.random.
      let replay = rules.init(config, teams, rngFrom(gameSeed));
      if (json(replay) !== initial) { fail('init() gave a different start with the same seed (does it use Math.random or the clock?)'); continue; }
      for (const m of log) replay = rules.apply(replay, m);
      if (json(replay) !== json(state)) { fail('replaying the same moves from the same start gave a different end state'); continue; }

      stats.games++; stats.moves += log.length;
      stats.minLen = Math.min(stats.minLen, log.length); stats.maxLen = Math.max(stats.maxLen, log.length);
    } catch (e) {
      fail(`threw: ${e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e.message}`);
    }
  }
  if (stats.games === 0) stats.minLen = 0;
  return { ok: failures.length === 0, failures, stats };
}

module.exports = { simulate, rngFrom, checkContract, REQUIRED };
