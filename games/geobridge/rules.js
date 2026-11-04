// Geobridge - the rules, as pure functions over the frozen numbers in values.json (made by tools/geobridge-values.mjs).
// The room, the bots and the tests all use these, so there is one answer to "who won this hand".
const values = require('./values.json');

const COUNTRIES = new Set(values.countries);
const CATEGORIES = Object.keys(values.categories);
const REGIONS = Object.keys(values.regions);
const REGION_SETS = Object.fromEntries(REGIONS.map(r => [r, new Set(values.regions[r])]));

const isCountry = code => typeof code === 'string' && COUNTRIES.has(code);
const valueOf = (category, code) => values.categories[category]?.[code] ?? 0;

// Who wins a hand. `played` is { seat: countryCode } with every seat in. If exactly one played country is inside the
// eclipse region it wins; otherwise the highest number in the bid's category wins, a tie going to the larger area and
// then to the lower seat. With no contract (everyone passed) the category is area.
function trickWinner(played, { category, eclipseRegion, eclipseEnabled }) {
  const entries = Object.entries(played).map(([seat, code]) => [Number(seat), code]);
  const region = eclipseEnabled ? REGION_SETS[eclipseRegion] : null;
  if (region) {
    const inside = entries.filter(([, code]) => region.has(code));
    if (inside.length === 1) return inside[0][0];
  }
  const cat = category || 'area';
  let best = null;
  for (const [seat, code] of entries) {
    const v = valueOf(cat, code), area = valueOf('area', code);
    if (!best || v > best.v || (v === best.v && area > best.area)) best = { seat, v, area };
  }
  return best.seat;
}

// Why a bid is not allowed, or null. `high` is the standing bid ({ amount, ... }) or null.
function bidProblem(bid, { high, cardsToPlay }) {
  if (!Number.isInteger(bid.amount) || bid.amount < 1) return 'a bid is a whole number of hands, at least 1';
  if (bid.amount > cardsToPlay) return `a bid cannot be more than the ${cardsToPlay} hands in a round`;
  if (high && bid.amount <= high.amount) return `a bid must beat ${high.amount}`;
  if (!CATEGORIES.includes(bid.category)) return `no category "${bid.category}"`;
  if (bid.eclipseRegion !== undefined && !REGIONS.includes(bid.eclipseRegion)) return `no eclipse region "${bid.eclipseRegion}"`;
  return null;
}

// The score the VICTORY screen shows, per seat: hands won (the leader = 100) + countries in completed regions (the leader
// = 100; a region is completed when every country in it has been played by you or by a player allied with you, in any
// round) - alliance penalties - bid penalties. Highest total wins; equal totals tie.
function scores(state, opts = {}) {
  const minRegion = opts.minRegion || 1, capacity = opts.capacity || 24;
  const key = i => `player${i + 1}`;
  const owned = seat => {
    const set = new Set(state.claimedCountries[key(seat)]);
    for (let o = 0; o < 3; o++) {
      if (o !== seat && state.alliancesSent[`${seat}-${o}`] && state.alliancesSent[`${o}-${seat}`]) state.claimedCountries[key(o)].forEach(c => set.add(c));
    }
    return set;
  };
  const completed = seat => {
    const mine = owned(seat);
    return Object.values(values.completion).reduce((n, list) => n + (list.length >= minRegion && list.every(c => mine.has(c)) ? list.length : 0), 0);
  };
  const hw = [0, 1, 2].map(i => state.handsWon[key(i)] || 0), cr = [0, 1, 2].map(completed);
  const maxHW = Math.max(0, ...hw), maxCR = Math.max(0, ...cr);
  return [0, 1, 2].map(seat => {
    const handsWonScore = maxHW > 0 ? Math.round(hw[seat] / maxHW * 100) : 0;
    const unificationScore = opts.normalise === 'capacity' ? Math.min(100, Math.round(cr[seat] / capacity * 100)) : maxCR > 0 ? Math.round(cr[seat] / maxCR * 100) : 0;
    const alliancePenalty = state.alliancePenalties[key(seat)] || 0, bidPenalty = state.bidPenalties[key(seat)] || 0;
    return { seat, handsWon: hw[seat], completed: cr[seat], handsWonScore, unificationScore, alliancePenalty, bidPenalty, total: handsWonScore + unificationScore - alliancePenalty - bidPenalty };
  });
}

module.exports = { values, CATEGORIES, REGIONS, REGION_SETS, isCountry, valueOf, trickWinner, bidProblem, scores };
