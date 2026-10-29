// Hollywood: constants, rosters, colours. Pure data, no behaviour.
//
// PROVENANCE. Each block says what is FACT (read from the recovered client code, a screenshot or the
// essays in _hollywood-ref) and what is INVENTED (this rebuild's guess). DESIGN.md has the full ledger.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./scripts-data.js'));
  else root.HollywoodData = factory(root.HollywoodScripts);
})(typeof self !== 'undefined' ? self : this, function (SCRIPTS) {

  // FACT (shared/genre in the original bundle).
  const GENRES = ['cyberpunk', 'hard sci-fi', 'time travel', 'utopia', 'space opera', 'first contact', 'robots', 'dystopia'];

  // FACT (GamePhase enum, in order). `season` links the three release seasons to their phases.
  const PHASES = ['welcome', 'mystery', 'mysteryResults', 'scottish', 'shopping',
    'springAssembly', 'springPreview', 'spring',
    'summerAssembly', 'summerPreview', 'summer',
    'holidayAssembly', 'holidayPreview', 'holiday', 'gameOver'];
  const PHASE_LABEL = {
    welcome: 'Welcome', mystery: 'Mystery Auction', mysteryResults: 'Mystery Auction Results', scottish: 'Scottish Auction',
    shopping: 'Acquire Talent', springAssembly: 'Prepare for Spring', springPreview: 'Spring Preview', spring: 'Spring',
    summerAssembly: 'Prepare for Summer', summerPreview: 'Summer Preview', summer: 'Summer',
    holidayAssembly: 'Prepare for Holiday', holidayPreview: 'Holiday Preview', holiday: 'Holiday', gameOver: 'Game Over',
  };
  const SEASONS = ['spring', 'summer', 'holiday'];

  // Team colours. FACT: the names cyan, magenta, lime, blue, yellow/gold, red, orange, green appear in screenshots and
  // essays; hex values are sampled by eye (INVENTED). The icon is also a FACT of the design: the essays record a
  // colour-blind player mixing lime and gold, so every team has a shape as well as a colour.
  const TEAMS = [
    { id: 'cyan',    name: 'Cyan',    hex: '#22d3e0', icon: 'pac' },
    { id: 'magenta', name: 'Magenta', hex: '#ff1aa8', icon: 'mountains' },
    { id: 'lime',    name: 'Lime',    hex: '#80d03b', icon: 'peak' },
    { id: 'blue',    name: 'Blue',    hex: '#2f61ff', icon: 'tri' },
    { id: 'gold',    name: 'Gold',    hex: '#ffc61a', icon: 'funnel' },
    { id: 'red',     name: 'Red',     hex: '#ff2020', icon: 'slab' },
    { id: 'orange',  name: 'Orange',  hex: '#e0601f', icon: 'ring' },
    { id: 'green',   name: 'Green',   hex: '#13a52a', icon: 'drop' },
  ];

  // Defaults. FACT: pools 400/400/800 and 4 weeks (lobby screenshot), marketing $0..$40M = buzz 0..4, bids are whole
  // numbers 1..999, a team may hold 2 cast per script it owns. INVENTED: everything else.
  const DEFAULTS = {
    teams: 4,
    bids: 12,                    // one shared pool: every mystery bid and every scottish bid spends one
    mysteryCount: 4,
    scottishCount: 20,
    weeks: { spring: 4, summer: 4, holiday: 4 },
    pools: { spring: 400, summer: 400, holiday: 800 },
    minScriptRating: 0, maxScriptRating: 100,
    minBuzz: 0, maxBuzz: 100,
    marketing: [0, 10, 20, 30, 40],
    maxBid: 999,
    maxCastPerScript: 2,
    // Auction pacing. TIMING AND PSYCHOLOGY: every choice below is explained in DESIGN.md. `paced: false` (the engine's default,
    // and the page's "timers off") opens every movie at once and never closes one by itself.
    //   totalMs   the bidding time, shared out over the movies: one is announced every totalMs / count
    //   windowMs  the leeway: how long a movie stays open after it was announced or last bid on. Any bid refills it.
    timing: {
      paced: false,
      mystery:  { totalMs: 32000, windowMs: 10000 },    // 4 hexagons: one every 8s, each open at least 10s
      scottish: { totalMs: 100000, windowMs: 9000 },    // 20 movies: one every 5s, each open at least 9s
    },
    directorSlots: 2,            // films one director will take on in total (INVENTED)
    maxShares: 5,                // 1 share = 10% of revenue (FACT: equity/10 "shares"); the cap is INVENTED
  };

  // Directors. FACT: the sixteen names, and the genre glyphs read off the talent list in the screenshots (a glyph
  // can be misread). INVENTED: fees, minimum equity, confidence, speech style, and Lynch's genre (no glyph visible).
  // `fee` is the $M ask for a film in a preferred genre; `conf` 0-100 is how reliably the director delivers.
  const DIRECTORS = [
    { name: 'Denis',    genres: ['hard sci-fi', 'utopia'],            fee: 22,  conf: 90, voice: 'fr' },
    { name: 'Octavia',  genres: ['robots'],                           fee: 18,  conf: 80, voice: 'en' },
    { name: 'Hark',     genres: ['cyberpunk'],                        fee: 19,  conf: 55, voice: 'terse' },
    { name: 'Coogler',  genres: ['cyberpunk', 'hard sci-fi'],         fee: 20,  conf: 75, voice: 'en' },
    { name: 'Rouge',    genres: ['utopia', 'hard sci-fi', 'space opera'], fee: 24, conf: 85, voice: 'fr' },
    { name: 'Ridley',   genres: ['cyberpunk', 'time travel'],         fee: 21,  conf: 70, voice: 'en' },
    { name: 'Lynch',    genres: ['dystopia'],                         fee: 12,  conf: 30, voice: 'terse' },
    { name: 'Saul',     genres: ['utopia', 'first contact'],          fee: 14,  conf: 65, voice: 'en' },
    { name: 'Bellamy',  genres: ['cyberpunk'],                        fee: 9,   conf: 45, voice: 'en' },
    { name: 'Bobo',     genres: ['robots'],                           fee: 6,   conf: 35, voice: 'terse' },
    { name: 'Joon',     genres: ['space opera'],                      fee: 17,  conf: 85, voice: 'ko' },
    { name: 'Trinity',  genres: ['robots', 'time travel'],            fee: 15,  conf: 60, voice: 'en' },
    { name: 'Nausicaa', genres: ['cyberpunk', 'space opera'],         fee: 16,  conf: 80, voice: 'jp' },
    { name: 'Otomo',    genres: ['time travel'],                      fee: 11,  conf: 70, voice: 'jp' },
    { name: 'Oshii',    genres: ['space opera', 'utopia'],            fee: 7.5, conf: 50, voice: 'jp' },
    { name: 'Jean',     genres: ['utopia', 'first contact'],          fee: 20,  conf: 65, voice: 'fr' },
  ];

  // What a director says. FACT: Jean's "laisse moi y réfléchir" (thinking) and "tu es proche" (you are close), and the
  // original's "is looking elsewhere right now" (blocked). Every other line is INVENTED.
  const VOICES = {
    en:    { thinking: ['Let me think about it.', 'Hmm.'], close: ['You are close.', 'Nearly there.'], accept: ['Deal. Let us make it.', 'I am in.'], reject: ['Not for that.', 'Pass.'], counter: ['How about', 'I would need', 'Make it'] },
    fr:    { thinking: ['laisse moi y réfléchir'], close: ['tu es proche'], accept: ["d'accord", 'on le fait'], reject: ['non, merci', 'pas pour ça'], counter: ['Plutôt', 'Il me faudrait', 'Disons'] },
    jp:    { thinking: ['少し考えさせてください'], close: ['惜しい'], accept: ['やりましょう'], reject: ['申し訳ない'], counter: ['では', 'こちらで', '次の額で'] },
    ko:    { thinking: ['생각해 볼게요'], close: ['거의 다 왔어요'], accept: ['좋아요, 합시다'], reject: ['안 됩니다'], counter: ['그러면', '이 정도면', '이렇게 하죠'] },
    terse: { thinking: ['...'], close: ['.-'], accept: ['.'], reject: ['no.'], counter: ['More:', 'Need', 'Make it'] },
  };
  const BLOCKED_LINE = 'is looking elsewhere right now.';        // FACT

  // Cast. A cast member is hired once, belongs to one team, and boosts or hurts by genre (FACT: +25 good, -25 bad).
  // FACT: the first twelve names (they were traded between teams in the screenshots). INVENTED: the rest, their
  // genres and prices. Most pieces of the original's cast economy are unknown (see DESIGN.md).
  const CAST_NAMES_FACT = ['Vega', 'Alien', 'Jedi', 'Trek', 'Thebe', 'Manil', 'Alpne', 'Tritn', 'Cuero', 'Osaka', 'Akira', 'Conro'];
  const CAST_NAMES_NEW = ['Europa', 'Callisto', 'Miranda', 'Oberon', 'Ariel', 'Phobos', 'Deimos', 'Naiad', 'Larissa', 'Despina', 'Proteus', 'Nereid'];

  // Crew. FACT: Kyoto, Tokyo, Edin, Tymen, Okoko, Odessa, Bristl were hired in the screenshots. INVENTED: the rest,
  // and every rating and price. `rating` is added to a film's rating (0-60 here; the screen shows it divided by 10).
  // The crew are named after cities and shown as satellite views of them; the portraits recovered from misc-archives give
  // eight more real names (Akita, Amman, Belem, Dhaka, Dort, Marfa, Rino, Vik).
  const CREW_NAMES_FACT = ['Kyoto', 'Tokyo', 'Edin', 'Tymen', 'Okoko', 'Odessa', 'Bristl', 'Akita', 'Amman', 'Belem', 'Dhaka', 'Dort', 'Marfa', 'Rino', 'Vik'];
  const CREW_NAMES_NEW = ['Lagos', 'Quito', 'Oslo', 'Perth', 'Delhi', 'Leeds', 'Accra', 'Hanoi', 'Nuuk', 'Tunis'];

  // Deterministic roster stats: the same name always gets the same numbers.
  function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function unit(name, salt) { return (hash(name + '#' + salt) % 10000) / 10000; }

  function makeCast() {
    return CAST_NAMES_FACT.concat(CAST_NAMES_NEW).map((name, i) => {
      const gs = GENRES.slice().sort((a, b) => hash(name + a) - hash(name + b));
      const nGood = unit(name, 'g') < 0.5 ? 1 : 2;
      return { id: 'cast-' + name.toLowerCase(), name, fact: i < CAST_NAMES_FACT.length,
        goodGenres: gs.slice(0, nGood), badGenres: gs.slice(nGood, nGood + 1),
        price: Math.round(3 + unit(name, 'p') * 17 + nGood * 2) };
    });
  }
  function makeCrew() {
    return CREW_NAMES_FACT.concat(CREW_NAMES_NEW).map((name, i) => {
      const rating = Math.round(5 + unit(name, 'r') * 40);
      return { id: 'crew-' + name.toLowerCase(), name, fact: i < CREW_NAMES_FACT.length, rating,
        price: Math.max(4, Math.round(3 + rating * 0.35 + unit(name, 'c') * 4)) };
    });
  }
  const CAST = makeCast();
  const CREW = makeCrew();
  const DIRECTOR_LIST = DIRECTORS.map(d => Object.assign({ id: 'dir-' + d.name.toLowerCase() }, d));

  // FACT: art recovered from the original build (the misc-archives channel). Portraits by lower-case name: nine directors
  // (circle crop with their signature) and ten crew. Seven directors, five crew and all cast portraits are still missing.
  const PORTRAITS = {};
  ['bellamy', 'coogler', 'denis', 'lynch', 'oshii', 'otomo', 'ridley', 'saul', 'trinity'].forEach(n => { PORTRAITS[n] = 'assets/directors/' + n + '.png'; });
  ['akita', 'amman', 'belem', 'dhaka', 'dort', 'marfa', 'okoko', 'rino', 'tokyo', 'vik'].forEach(n => { PORTRAITS[n] = 'assets/crew/' + n + '.png'; });
  // The original's team icons (white on transparent) for five colours, and the genre icon for space opera; the rest are redrawn.
  const TEAM_ICONS = { cyan: 'assets/teams/cyan.png', lime: 'assets/teams/lime.png', magenta: 'assets/teams/magenta.png', red: 'assets/teams/red.png', gold: 'assets/teams/gold.png' };
  const GENRE_ICONS = { 'space opera': 'assets/genres/space_opera.png' };

  return { SCRIPTS, GENRES, PHASES, PHASE_LABEL, SEASONS, TEAMS, DEFAULTS, DIRECTORS: DIRECTOR_LIST, VOICES, BLOCKED_LINE, CAST, CREW, PORTRAITS, TEAM_ICONS, GENRE_ICONS };
});
