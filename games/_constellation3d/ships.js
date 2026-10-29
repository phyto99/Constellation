// Constellation 3D ship classes. ONE FILE, TWO PLACES: the game page loads it with a <script> tag, tests and (later)
// the server require it. No DOM, no random.
//
// A class is a row in the table below. It changes exactly FOUR numbers the game already has, by a multiplier (1 = unchanged):
//   speed      how fast the ship flies along an edge
//   claim      how long it takes to claim a free node or to steal one (shorter is better)
//   reinforce  how long one reinforcement takes (shorter is better)
//   stars      how many stars one star cluster is worth
// Each class gets ONE strength and ONE cost, and the cost is never on the same number as another class's cost, so no
// class is best everywhere. The card text a player reads is made from these numbers by describe(), so it cannot say
// something the game does not do.
//
// ASSERTED, not measured against play: the multipliers are a first guess. Refutation: if one class wins most games in
// real play, or nobody ever picks one, change its row; nothing else needs to move.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Ships = factory();
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';
const ORDER = ['hermes', 'athena', 'demeter'];
const LEVERS = ['speed', 'claim', 'reinforce', 'stars'];
const CLASSES = {
  hermes:  { label: 'Hermes',  epithet: 'the messenger',  speed: 1.4, claim: 1,    reinforce: 1.5, stars: 1, look: [0.7, 0.7, 1.5] },    // a long, thin dart
  athena:  { label: 'Athena',  epithet: 'the strategist', speed: 0.8, claim: 0.65, reinforce: 1,   stars: 1, look: [1.35, 1, 1] },      // a broad shield
  demeter: { label: 'Demeter', epithet: 'the harvester',  speed: 1,   claim: 1.35, reinforce: 1,   stars: 2, look: [1.15, 1.25, 1] },   // a deep hull
};
// For each lever: is a bigger number better for the player, and how to word it.
const WORDS = {
  speed:     { up: true,  text: v => `Ship speed ${sign(v)}${pct(v)}%` },
  claim:     { up: false, text: v => `Claim and steal time ${sign(v)}${pct(v)}%` },
  reinforce: { up: false, text: v => `Reinforce time ${sign(v)}${pct(v)}%` },
  stars:     { up: true,  text: v => `Star yield ×${v}` },
};
function pct(v) { return Math.round(Math.abs(v - 1) * 100); }
function sign(v) { return v > 1 ? '+' : '−'; }

const isClass = key => typeof key === 'string' && Object.prototype.hasOwnProperty.call(CLASSES, key);
// The multiplier for a lever; 1 for no class (a team that has not chosen) or an unknown lever.
function lever(key, name) { return isClass(key) && LEVERS.includes(name) ? CLASSES[key][name] : 1; }
// What a card says: [{ good, text }], the strengths first. One line per lever that is not 1.
function describe(key) {
  if (!isClass(key)) return [];
  const out = LEVERS.filter(l => CLASSES[key][l] !== 1).map(l => ({ good: WORDS[l].up === (CLASSES[key][l] > 1), text: WORDS[l].text(CLASSES[key][l]) }));
  return out.sort((a, b) => (b.good ? 1 : 0) - (a.good ? 1 : 0));
}
return { ORDER, LEVERS, CLASSES, isClass, lever, describe };
});
