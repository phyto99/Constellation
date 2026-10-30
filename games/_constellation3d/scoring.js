// Constellation 3D scoring. ONE FILE, TWO PLACES: the game page loads it with a <script> tag, tests (and later the server)
// require it. No DOM, no random.
//
// The rule is read off the user's Discord screenshot of the original c3d scoreboard (c3d_win.png): the table's columns are
//   Total | Distance x2 | Number x10 | HQ x10
// and every row satisfies Total = 2 x Distance + 10 x Number + 10 x HQ exactly:
//   LIME    36378 = 2 x 13699 + 10 x 339 + 10 x 559
//   CYAN    18734 = 2 x  7587 + 10 x 356 + 10 x   0
//   MAGENTA 14406 = 2 x  6748 + 10 x  91 + 10 x   0
// What the three columns COUNT is not written anywhere, so these definitions are my reading of the screenshot (ASSERTED):
//   Number    the nodes you own (your HQ included).
//   Distance  the length of the links between two of your nodes, added up. Halved (DISTANCE_UNIT) so a typical link here
//             (about 45 long) counts about 22, which is the scale the screenshot's numbers imply (13699 over ~600 links).
//   HQ        the links in the connected group of your nodes that holds your HQ. Cyan and magenta show 0 above although
//             they own hundreds of nodes: their HQ had been cut off (alone, no link to another node of theirs), and lime's
//             559 is more than its 339 nodes, so it counts links, not nodes.
// Refutation: if the original's columns turn out to mean something else, change these three functions; the weights stay.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Scoring = factory();
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';
const WEIGHTS = { distance: 2, number: 10, hq: 10 };
const DISTANCE_UNIT = 0.5;
const COLUMNS = [['total', 'Total'], ['distance', 'Distance x2'], ['number', 'Number x10'], ['hq', 'HQ x10']];   // as the screenshot labels them

const total = r => WEIGHTS.distance * r.distance + WEIGHTS.number * r.number + WEIGHTS.hq * r.hq;

// g: { pos: [[x,y,z]...], edges: [[a,b]...], owner: id => team | null, hq: { team: node id } }
function score(g, team) {
  let number = 0, length = 0;
  const owned = id => g.owner(id) === team;
  for (let i = 0; i < g.pos.length; i++) if (owned(i)) number++;
  const adj = new Map();
  for (const [a, b] of g.edges) {
    if (a === b || !owned(a) || !owned(b)) continue;
    const p = g.pos[a], q = g.pos[b];
    length += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a).push(b); adj.get(b).push(a);
  }
  // the group of your nodes that holds your HQ, and the links inside it
  let hq = 0;
  const start = g.hq ? g.hq[team] : undefined;
  if (start !== undefined && start !== null && owned(start)) {
    const seen = new Set([start]), stack = [start];
    let ends = 0;
    while (stack.length) {
      const u = stack.pop();
      for (const v of adj.get(u) || []) { ends++; if (!seen.has(v)) { seen.add(v); stack.push(v); } }
    }
    hq = ends / 2;                                              // every link inside the group was seen from both ends
  }
  const row = { team, distance: Math.round(length * DISTANCE_UNIT), number, hq };
  row.total = total(row);
  return row;
}
// Every team's row, best first (a tie keeps the order the teams were given in).
function table(g, teams) {
  return teams.map((t, i) => ({ ...score(g, t), order: i })).sort((a, b) => b.total - a.total || a.order - b.order).map(({ order, ...r }) => r);
}
// The team on top, or null if the top two are level. Sorts first, so it works whether `rows` came from table()
// (already sorted) or is given in any order.
function winner(rows) {
  if (!rows.length) return null;
  const sorted = [...rows].sort((a, b) => b.total - a.total);
  return sorted.length > 1 && sorted[1].total === sorted[0].total ? null : sorted[0].team;
}
return { WEIGHTS, DISTANCE_UNIT, COLUMNS, total, score, table, winner };
});
