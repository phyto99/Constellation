// __LABEL__ - the rules, and nothing else.
//
// Pure functions of plain data: no Colyseus, no clock, no Math.random, no DOM. That is what lets the
// same file run on the server (the authority), in the simulator (thousands of seeded games, checked
// after every move) and in the browser (to grey out illegal buttons).
//
// This template is Nim: players take turns taking 1..maxTake sticks from a pile; whoever takes the
// last stick wins (or loses, with `misere`). Replace it with your game, keeping the shape.
// The full contract, in game/lib/sim.js:
//
//   init(config, teamCount, rng)  start state          rng() is seeded: use it for any dice/shuffles
//   currentTeam(state)            whose turn, or null once over
//   legalMoves(state)             EVERY legal move for that team; never empty unless the game is over
//   apply(state, move)            NEW state (never edit the old one); throw Error("why") if illegal
//   isTerminal(state)             is the game over?
//   result(state)                 { winner: team | null, scores?: number[] }
//   invariants(state)             optional: list of things that are wrong; [] = fine
//   view(state, team)             optional: what a team may see (fog of war)
//
// State and moves are JSON: they are sent to the clients as they are.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.__RULES_GLOBAL__ = factory();
})(typeof self !== 'undefined' ? self : this, function () {

  // Fields come from the manifest (game.js): config.sticks, config.maxTake, config.misere, config.teamCount.
  function init(config, teamCount) {
    return {
      sticks: config.sticks, maxTake: config.maxTake, misere: !!config.misere,
      teams: teamCount, turn: 0, lastMover: null, over: false,
    };
  }

  const currentTeam = s => (s.over ? null : s.turn);

  function legalMoves(s) {
    const moves = [];
    for (let n = 1; n <= Math.min(s.maxTake, s.sticks); n++) moves.push({ take: n });
    return s.over ? [] : moves;
  }

  function apply(s, move) {
    if (s.over) throw new Error('the game is over');
    const n = move && move.take;
    if (!Number.isInteger(n) || n < 1 || n > Math.min(s.maxTake, s.sticks)) throw new Error(`you can take 1 to ${Math.min(s.maxTake, s.sticks)} sticks`);
    const sticks = s.sticks - n;
    return { ...s, sticks, lastMover: s.turn, turn: (s.turn + 1) % s.teams, over: sticks === 0 };
  }

  const isTerminal = s => s.over;

  // Last to take wins; with misere, the team after them (who is spared) wins.
  function result(s) {
    return { winner: s.misere ? s.turn : s.lastMover };
  }

  function invariants(s) {
    const bad = [];
    if (!Number.isInteger(s.sticks) || s.sticks < 0) bad.push(`sticks is ${s.sticks}`);
    if (!Number.isInteger(s.turn) || s.turn < 0 || s.turn >= s.teams) bad.push(`turn ${s.turn} is not a team`);
    if (s.over !== (s.sticks === 0)) bad.push('over must be true exactly when no sticks are left');
    return bad;
  }

  return { init, currentTeam, legalMoves, apply, isTerminal, result, invariants };
});
