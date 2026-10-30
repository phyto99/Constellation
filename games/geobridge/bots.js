// Geobridge - a bot is a function: public state in, one move out. The room runs it for a bot seat and for a seat whose
// player has gone or let the timer run out, and applies the move through the same checks as a human's, so a bot
// cannot do anything a player could not.
//
// Everything in Geobridge is public once the draft starts (every hand is drafted in the open), so a bot sees what a
// player sees. It is a decent player, not a perfect one: it drafts all-rounders, bids what it can count, and plays
// strongest-first until its contract is safe.
const Rules = require('./rules');

// How strong a country is in each category, 0..1 (its rank among all countries), computed once.
const RANK = {};
for (const cat of Rules.CATEGORIES) {
  const sorted = [...Rules.values.countries].sort((a, b) => Rules.valueOf(cat, a) - Rules.valueOf(cat, b));
  RANK[cat] = Object.fromEntries(sorted.map((c, i) => [c, i / (sorted.length - 1)]));
}
const allRounder = code => Rules.CATEGORIES.reduce((t, cat) => t + RANK[cat][code], 0) / Rules.CATEGORIES.length;
const key = seat => `player${seat + 1}`;

// How many hands `seat` could expect to take as declarer in `category`, counting its i-th best card against each
// opponent's i-th best (the hands are known to everyone).
function expectedHands(state, seat, category, cardsToPlay) {
  const byStrength = s => [...state.playerCountries[key(s)]].sort((a, b) => Rules.valueOf(category, b) - Rules.valueOf(category, a)).slice(0, cardsToPlay);
  const mine = byStrength(seat), others = [0, 1, 2].filter(s => s !== seat).map(byStrength);
  return mine.filter((c, i) => others.every(o => !o[i] || Rules.valueOf(category, c) > Rules.valueOf(category, o[i]))).length;
}

function choose(state, seat, settings, rng) {
  if (state.phase === 'country_selection') {
    const taken = new Set(Object.values(state.playerCountries).flat());
    let best = null;
    for (const code of Rules.values.countries) {
      if (taken.has(code)) continue;
      const score = allRounder(code) + rng() * 0.2;
      if (!best || score > best.score) best = { code, score };
    }
    return { type: 'pick', code: best.code };
  }

  if (state.phase === 'bidding') {
    const high = state.biddingHighBid;
    let best = null;
    for (const category of Rules.CATEGORIES) {
      const n = expectedHands(state, seat, category, settings.cardsToPlay);
      if (!best || n > best.n) best = { category, n };
    }
    const amount = (high ? high.amount : 0) + 1;
    if (best.n - 1 >= amount && amount <= settings.cardsToPlay) {
      // the eclipse region where this bot holds the most cards
      const mine = state.playerCountries[key(seat)];
      const eclipseRegion = Rules.REGIONS.reduce((r, name) => mine.filter(c => Rules.REGION_SETS[name].has(c)).length > mine.filter(c => Rules.REGION_SETS[r].has(c)).length ? name : r, Rules.REGIONS[0]);
      return { type: 'bid', amount, category: best.category, eclipseRegion };
    }
    return { type: 'pass' };
  }

  if (state.phase === 'play') {
    const hand = state.playerCountries[key(seat)];
    const w = state.biddingWinner;
    const category = (w && w.category) || 'area';
    const strength = c => Rules.valueOf(category, c);
    const done = w && w.teamIdx === seat && roundWins(state, seat) >= w.amount;
    const ranked = [...hand].sort((a, b) => strength(b) - strength(a));
    return { type: 'play', code: done ? ranked[ranked.length - 1] : ranked[0] };      // contract made: dump the weakest
  }
  return null;
}

// Hands `seat` has taken this round (handsWon is the whole-game total, roundWins this round's).
const roundWins = (state, seat) => state.roundWins[key(seat)] || 0;

module.exports = { choose, expectedHands };
