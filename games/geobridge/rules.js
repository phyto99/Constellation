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

module.exports = { values, CATEGORIES, REGIONS, REGION_SETS, isCountry, valueOf, trickWinner, bidProblem };
