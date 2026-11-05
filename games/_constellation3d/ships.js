// Constellation 3D ship classes. ONE FILE, TWO PLACES: the game page loads it with a <script> tag, tests and (later)
// the server require it. No DOM, no random.
//
// A ship has three speeds, called lanes:
//   claim   how fast it claims a free node
//   steal   how fast it steals an enemy node
//   move    how fast it flies between nodes
// Before launch a player spends POINTS (4) on the lanes; each point makes its lane 25% faster, so 4 points on one lane
// is exactly 2x. A CLASS is two things: where its points go by default, and its POWER (the Space key).
//   Hermes   claim x2   cascade
//   Athena   steal x2   nova
//   Demeter  move  x2   (no power designed yet)
// Players may move the points anywhere, so the class you pick is mostly the power you want; the lanes are yours to tune.
//
// ASSERTED, not measured against play: 4 points of +25% and the power numbers are first guesses (the user said "probably
// exactly 2x" for a class's own lane). Refutation: if one lane choice wins most games, change PIPS / PIP_BONUS here.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Ships = factory();
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';
const PIPS = 4, PIP_BONUS = 0.25;
const LANES = ['claim', 'steal', 'move'];
const LANE_WORDS = { claim: 'Claim', steal: 'Steal', move: 'Move' };
const ORDER = ['hermes', 'athena', 'demeter'];
const CLASSES = {
  hermes:  { label: 'Hermes',  epithet: 'the messenger',  lane: 'claim', power: 'cascade', look: [0.7, 0.7, 1.5] },    // a long, thin dart
  athena:  { label: 'Athena',  epithet: 'the strategist', lane: 'steal', power: 'nova',    look: [1.35, 1, 1] },      // a broad shield
  demeter: { label: 'Demeter', epithet: 'the harvester',  lane: 'move',  power: null,      look: [1.15, 1.25, 1] },   // a deep hull
};
// The powers. cascade: claims free nodes outward from your territory. Tunable per-trigger (not fixed): Speed how fast
// each claim-front travels node to node, Lifecycle how many links deep it reaches, Strength how many of a node's
// touching free lines it branches down at once (the best ones - a star first, then whichever leads toward more free
// nodes - not every line unconditionally). Defaults below are what a fresh ship starts tuned to.
// nova: explodes every star within a radius of your ship; the radius is radiusBase plus radiusPerPip for each point
// you put in Steal.
const POWERS = {
  cascade: { label: 'Cascade', cost: 2, speedDefault: 2, lifecycleDefault: 2, strengthDefault: 2 },
  nova:    { label: 'Nova',    cost: 2, radiusBase: 50, radiusPerPip: 25 },
};

const isClass = key => typeof key === 'string' && Object.prototype.hasOwnProperty.call(CLASSES, key);
const emptyAlloc = () => ({ claim: 0, steal: 0, move: 0 });
// Where a class's points go by default: all of them on its own lane.
function defaultAlloc(key) {
  const a = emptyAlloc();
  if (isClass(key)) a[CLASSES[key].lane] = PIPS;
  return a;
}
// Whole points, none negative, no more than PIPS in all.
function validAlloc(a) {
  return !!a && typeof a === 'object' && LANES.every(l => Number.isInteger(a[l]) && a[l] >= 0) && LANES.reduce((s, l) => s + a[l], 0) <= PIPS;
}
// "2,1,1" -> { claim: 2, steal: 1, move: 1 }, or null if it is not a valid spending.
function parseAlloc(text) {
  const parts = String(text || '').split(',').map(s => s.trim());
  if (parts.length !== LANES.length || parts.some(s => !/^\d+$/.test(s))) return null;
  const a = {};
  LANES.forEach((l, i) => { a[l] = +parts[i]; });
  return validAlloc(a) ? a : null;
}
const spent = a => LANES.reduce((s, l) => s + (a && a[l] > 0 ? a[l] : 0), 0);
// How many times faster a lane is: 1 with no points, 2 with all four.
const rate = (a, lane) => 1 + PIP_BONUS * (a && LANES.includes(lane) && a[lane] > 0 ? a[lane] : 0);
const powerOf = key => isClass(key) ? CLASSES[key].power : null;
const novaRadius = a => POWERS.nova.radiusBase + POWERS.nova.radiusPerPip * (a && a.steal > 0 ? a.steal : 0);
const times = v => '×' + (Math.round(v * 100) / 100);

// What a card or the Team panel says: one line per lane that has points, then the power. Made from the numbers.
function describe(key, alloc) {
  if (!isClass(key)) return [];
  const a = alloc || defaultAlloc(key), out = [];
  LANES.forEach(l => { if (a[l] > 0) out.push({ lane: l, text: `${LANE_WORDS[l]} ${times(rate(a, l))}` }); });
  const p = powerOf(key);
  out.push({ power: p, text: !p ? 'Space: no power yet'
    : p === 'cascade' ? `Space: Cascade (${POWERS.cascade.cost} stars)`
    : `Space: Nova (${POWERS.nova.cost} stars)` });
  return out;
}
// The one-line meaning of a power, for a tooltip or the Team panel. lifecycle/strength: the ship's own live Cascader
// stats override the defaults when the caller has them; omit either to describe the default.
function powerText(p, alloc, lifecycle, strength) {
  if (p === 'cascade') return `claims free nodes out from your territory, ${lifecycle || POWERS.cascade.lifecycleDefault} links deep, ${strength || POWERS.cascade.strengthDefault} branches per node`;
  if (p === 'nova') return `explodes every star within ${novaRadius(alloc || emptyAlloc())} of your ship (more with Steal points)`;
  return 'nothing yet';
}
return { PIPS, PIP_BONUS, LANES, LANE_WORDS, ORDER, CLASSES, POWERS, isClass, emptyAlloc, defaultAlloc, validAlloc, parseAlloc, spent, rate, powerOf, novaRadius, describe, powerText };
});
