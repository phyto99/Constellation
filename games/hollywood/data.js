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
    //   totalMs   (open auction) the bidding time, shared out over the movies: one is announced every totalMs / count;
    //             (mystery auction) how long the auction lasts. Its hexagons are all there from the start, nothing is scheduled to appear.
    //   windowMs  (open auction) how long a movie stays open after it was announced: the most its timer can ever hold.
    //   incrementMs (open auction) what a bid adds to the time left on that movie's timer (capped at windowMs). It does not restart it.
    //   The mystery auction ends when the clock runs out or everyone has bid; the best bid gets the best movie.
    timing: {
      paced: false,
      mystery:  { totalMs: 40000 },                     // one hexagon per team, all shown at the start; 40s, or until everyone has bid
      scottish: { totalMs: 100000, windowMs: 9000, incrementMs: 3000 },    // 20 movies: one every 5s, each open 9s; a bid adds 3s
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
    { name: 'Hark',     genres: ['cyberpunk'],                        fee: 19,  conf: 55, voice: 'terse', lines: { thinking: ["I'll have to think on it."], accept: ['Affirmative.'] } },
    { name: 'Coogler',  genres: ['cyberpunk', 'hard sci-fi'],         fee: 20,  conf: 75, voice: 'en' },
    { name: 'Rouge',    genres: ['dystopia', 'hard sci-fi', 'space opera'], fee: 24, conf: 85, voice: 'fr' },   // the first icon is the crescent: dystopia, not utopia
    { name: 'Ridley',   genres: ['cyberpunk', 'time travel'],         fee: 21,  conf: 70, voice: 'en' },
    { name: 'Lynch',    genres: ['dystopia'],                         fee: 12,  conf: 30, voice: 'terse' },
    { name: 'Saul',     genres: ['utopia', 'first contact'],          fee: 14,  conf: 65, voice: 'en' },
    { name: 'Bellamy',  genres: ['cyberpunk'],                        fee: 9,   conf: 45, voice: 'en' },
    { name: 'Bobo',     genres: ['robots', 'robots', 'robots'],       fee: 6,   conf: 5,  voice: 'terse', lines: { thinking: ['analyzing'], accept: ['initialize filming'] } },   // three robots in the screenshot: robots is what he majors in; the widest confidence band
    { name: 'Joon',     genres: ['space opera'],                      fee: 17,  conf: 85, voice: 'ko' },
    { name: 'Trinity',  genres: ['robots', 'time travel'],            fee: 15,  conf: 60, voice: 'en' },
    { name: 'Nausicaa', genres: ['cyberpunk', 'space opera'],         fee: 16,  conf: 80, voice: 'jp' },
    { name: 'Otomo',    genres: ['time travel'],                      fee: 11,  conf: 70, voice: 'jp' },
    { name: 'Oshii',    genres: ['space opera', 'dystopia'],          fee: 7.5, conf: 50, voice: 'jp' },
    { name: 'Jean',     genres: ['utopia', 'first contact'],          fee: 20,  conf: 65, voice: 'fr', lines: { accept: ["je l'aime. allons-y."] } },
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
  // The crew are named after cities and shown as satellite views of them. The original build's assets/crew holds exactly 24 of them
  // (read from the bundle's asset map, and the pictures recovered from misc-archives); the first 15 names were seen in screenshots.
  const CREW_NAMES_FACT = ['Kyoto', 'Tokyo', 'Edin', 'Tymen', 'Okoko', 'Odessa', 'Bristl', 'Akita', 'Amman', 'Belem', 'Dhaka', 'Dort', 'Marfa', 'Rino', 'Vik',
    'Busan', 'Khar', 'Kiev', 'Leeds', 'Malta', 'Omsk', 'Perth', 'Suttn', 'Yoko'];
  const CREW_NAMES_NEW = [];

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
  // ── personalities ────────────────────────────────────────────────────────────
  // How a director or a crew member bargains. All INVENTED (the original's talent logic was server code that was not recovered); what
  // the screenshots show is only that a director answers an offer with "thinking...", then a hint ("tu es proche") or a number.
  //   greed       multiplies their fair price           accept  the share of that price they will take (1.0 = all of it)
  //   floor       below this share they refuse, above it they counter
  //   pride       below this share they are insulted: they walk away at once (0 = never insulted)
  //   patience    flat refusals they put up with before they "look elsewhere"
  //   hint        says "you are close" when within 15% (the tell); false = stonewalls
  //   equityLove  how much they value a share of the gross (directors; 1 = the rating's worth)
  //   mood        how much their price wobbles from one offer to the next (+/-)
  //   fussy       a film outside their genre costs far more        loyal   a discount for a studio that has hired them before
  //   counter     'cash' raises the fee, 'shares' asks for more of the gross, 'sly' asks 10% more than the real price
  const PERSONALITIES = {
    mercenary: { label: 'Mercenary', greed: 1.2, accept: 1.0, floor: 0.6, pride: 0, patience: 2, hint: false, equityLove: 0.5, mood: 0, fussy: false, loyal: 1, counter: 'cash', blurb: 'Cash only, no tells, no discounts.' },
    diva:      { label: 'Diva',      greed: 1.35, accept: 1.05, floor: 0.7, pride: 0.6, patience: 1, hint: false, equityLove: 0.8, mood: 0.08, fussy: false, loyal: 1, counter: 'cash', blurb: 'Expensive and easily insulted: a lowball ends it.' },
    gambler:   { label: 'Gambler',   greed: 1.0, accept: 0.95, floor: 0.4, pride: 0, patience: 3, hint: true, equityLove: 1.6, mood: 0.05, fussy: false, loyal: 1, counter: 'shares', blurb: 'Loves a share of the gross; discounts cash for it.' },
    idealist:  { label: 'Idealist',  greed: 0.85, accept: 0.95, floor: 0.5, pride: 0.3, patience: 3, hint: true, equityLove: 1.1, mood: 0, fussy: true, loyal: 1, counter: 'cash', blurb: 'Cheap for a story they believe in, very dear for any other.' },
    rookie:    { label: 'Rookie',    greed: 0.75, accept: 0.85, floor: 0.3, pride: 0, patience: 4, hint: true, equityLove: 1.0, mood: 0.05, fussy: false, loyal: 1, counter: 'cash', blurb: 'Cheap, eager, easy to read.' },
    veteran:   { label: 'Veteran',   greed: 1.1, accept: 1.0, floor: 0.55, pride: 0.4, patience: 3, hint: false, equityLove: 0.9, mood: 0, fussy: false, loyal: 1, counter: 'sly', blurb: 'Patient and sly: the counter-offer is padded.' },
    loyalist:  { label: 'Loyalist',  greed: 1.0, accept: 0.97, floor: 0.5, pride: 0.2, patience: 3, hint: true, equityLove: 1.0, mood: 0, fussy: false, loyal: 0.88, counter: 'cash', blurb: 'Gives a discount to a studio that has hired them before.' },
    flake:     { label: 'Flake',     greed: 1.0, accept: 1.0, floor: 0.5, pride: 0, patience: 2, hint: true, equityLove: 1.0, mood: 0.3, fussy: false, loyal: 1, counter: 'cash', blurb: 'Their price wobbles 30% from one offer to the next: ask twice.' },
  };
  // English lines for the talent who speak English (the others speak their own language, from VOICES). `counter` is the start of a
  // sentence that ends with the number.
  const LINES = {
    mercenary: { thinking: ['Numbers first.'], close: ['Almost. Not quite.'], counter: ['The price is', 'My rate:'], accept: ["Pay me and we're done."], reject: ['Not even close.'], insulted: ["Don't waste my time."] },
    diva:      { thinking: ['Let me see if I care.'], close: ['Better. Still beneath me.'], counter: ['For me it would be', 'My fee is'], accept: ["Fine. I'll grace it."], reject: ['No.'], insulted: ['How dare you.'] },
    gambler:   { thinking: ["What's the upside?"], close: ['Give me more of the gross.'], counter: ["I'll take", 'Make it'], accept: ["I'm in. Let's roll."], reject: ['Too safe.'], insulted: ['Not even a gamble.'] },
    idealist:  { thinking: ['Is it a story I believe in?'], close: ['The story matters more than the money.'], counter: ['To do it right I need', 'It would take'], accept: ["Yes. Let's make it true."], reject: ["I can't."], insulted: ["This isn't about art, is it."] },
    rookie:    { thinking: ['Um, let me check.'], close: ['Maybe? A bit more?'], counter: ['Would', 'Could you do'], accept: ['Yes! Thank you!'], reject: ['Sorry, no.'], insulted: ['Oh. I see.'] },
    veteran:   { thinking: ["I've seen this before."], close: ["You're warm."], counter: ['Experience costs', 'For a film like this:'], accept: ["Done. Let's work."], reject: ['Come back with a real offer.'], insulted: ['Insulting.'] },
    loyalist:  { thinking: ['Let me talk to the team.'], close: ['We know each other. Closer.'], counter: ['For you:', 'Between us:'], accept: ['Always happy to work with you.'], reject: ['Not like this.'], insulted: ['After everything?'] },
    flake:     { thinking: ['Wait, what was it again?'], close: ['Ooh. Try again?'], counter: ['Maybe', 'How about'], accept: ['Sure! Why not!'], reject: ['Nah.'], insulted: ['Whoa.'] },
  };
  // Who is who. Directors: modelled on what the screenshots show (Jean's hint "tu es proche" makes him a hinting loyalist; Ridley, Denis
  // and Otomo are the old hands; Rouge the diva; Hark and Bobo are cheap and curt), the rest by temperament. INVENTED, but each is on purpose.
  const DIRECTOR_PERSONALITY = { Denis: 'veteran', Octavia: 'idealist', Hark: 'mercenary', Coogler: 'veteran', Rouge: 'diva', Ridley: 'veteran', Lynch: 'flake', Saul: 'idealist',
    Bellamy: 'rookie', Bobo: 'rookie', Joon: 'gambler', Trinity: 'loyalist', Nausicaa: 'idealist', Otomo: 'veteran', Oshii: 'gambler', Jean: 'loyalist' };
  const CREW_PERSONALITY = { Kyoto: 'loyalist', Tokyo: 'diva', Edin: 'mercenary', Tymen: 'flake', Okoko: 'rookie', Odessa: 'veteran', Bristl: 'rookie', Akita: 'idealist',
    Amman: 'mercenary', Belem: 'loyalist', Dhaka: 'veteran', Dort: 'mercenary', Marfa: 'diva', Rino: 'rookie', Vik: 'flake',
    Busan: 'veteran', Khar: 'mercenary', Kiev: 'idealist', Leeds: 'rookie', Malta: 'gambler', Omsk: 'flake', Perth: 'loyalist', Suttn: 'rookie', Yoko: 'idealist' };

  const CAST = makeCast();
  const CREW = makeCrew();
  const PERS_IDS = Object.keys(PERSONALITIES);
  const VOICE_KEYS = ['en', 'en', 'fr', 'jp', 'ko', 'terse'];
  CREW.forEach(c => { c.pers = CREW_PERSONALITY[c.name] || PERS_IDS[hash(c.name + 'p') % PERS_IDS.length]; c.voice = VOICE_KEYS[hash(c.name + 'v') % VOICE_KEYS.length]; });
  const DIRECTOR_LIST = DIRECTORS.map(d => Object.assign({ id: 'dir-' + d.name.toLowerCase(), pers: DIRECTOR_PERSONALITY[d.name] }, d));

  // FACT: art recovered from the original build (the misc-archives channel). Portraits by lower-case name: nine directors
  // (circle crop with their signature) and ten crew. Seven directors, five crew and all cast portraits are still missing.
  const PORTRAITS = {};
  ['bellamy', 'coogler', 'denis', 'joon', 'lynch', 'nausicaa', 'octavia', 'oshii', 'otomo', 'ridley', 'saul', 'trinity'].forEach(n => { PORTRAITS[n] = 'assets/directors/' + n + '.png'; });
  ['hark', 'bobo', 'jean'].forEach(n => { PORTRAITS[n] = 'assets/directors/placeholder.png'; });          // the original shows its logo for those with no photo
  ['akita', 'amman', 'belem', 'busan', 'dhaka', 'dort', 'edin', 'khar', 'kiev', 'malta', 'marfa', 'odessa', 'okoko', 'omsk', 'rino', 'tokyo', 'tymen', 'vik', 'yoko'].forEach(n => { PORTRAITS[n] = 'assets/crew/' + n + '.png'; });
  // The original's team icons (white on transparent) for five colours; the other team icons are redrawn.
  const TEAM_ICONS = { cyan: 'assets/teams/cyan.png', lime: 'assets/teams/lime.png', magenta: 'assets/teams/magenta.png', red: 'assets/teams/red.png', gold: 'assets/teams/gold.png' };
  // The genre icons (white on transparent, as the original's `assets/genre/*.png`). Space opera is the original file from misc-archives; the
  // other seven were cut out of the screenshots, where each is about 27px, and redrawn as clean white-on-transparent PNGs. The grey ones are what
  // a knocked-out film shows on the season ring (the original: `genre + "-gray"`).
  const GENRE_ICONS = {}, GENRE_ICONS_GRAY = {};
  ['cyberpunk', 'dystopia', 'first contact', 'hard sci-fi', 'robots', 'space opera', 'time travel', 'utopia'].forEach(g => {
    GENRE_ICONS[g] = 'assets/genres/' + g.replace(' ', '_') + '.png'; GENRE_ICONS_GRAY[g] = 'assets/genres/' + g.replace(' ', '_') + '-gray.png';
  });

  return { PERSONALITIES, LINES, SCRIPTS, GENRES, PHASES, PHASE_LABEL, SEASONS, TEAMS, DEFAULTS, DIRECTORS: DIRECTOR_LIST, VOICES, BLOCKED_LINE, CAST, CREW, PORTRAITS, TEAM_ICONS, GENRE_ICONS, GENRE_ICONS_GRAY };
});
