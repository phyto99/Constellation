// Hollywood - a film-studio auction game: buy scripts, hire talent, release across three seasons. One person plays against bot studios.
//
// This file is the one place the game is declared. `npm run games:sync` copies it into game-registry.js (what the admin sees);
// the server reads it directly to mount the page. A solo game has no room: the admin edits the settings below and hands out a
// link that carries them (one URL parameter per field key); index.html reads them back and reports what is in force through
// window.craetioSettings(), which test/solo.mjs checks against the link. Edit here, then sync.
defineGame({
  key: 'Hollywood',
  roomType: 'hollywood',
  kind: 'solo',
  launch: 'hollywood/',                 // the page, relative to the admin page: /hollywood/ beside it, /game/hollywood/ behind the gateway
  label: 'Hollywood',
  description: 'Film-studio auctions: buy scripts, hire talent, release in three seasons (one player against bots)',
  maxPlayers: 1,
  teamSupport: false,
  fields: [
    { key: 'teams',            type: 'number',   label: 'Studios',          sublabel: 'You and the bots (3-6)',                  default: 4,   min: 3,  max: 6 },
    { key: 'timers',           type: 'checkbox', label: 'Timers',           sublabel: 'The auctions run on a clock',             default: true },
    { key: 'seed',             type: 'number',   label: 'Seed',             sublabel: '0 = a new deal every game; any other number replays that deal', default: 0, min: 0, max: 4294967295 },
    { key: 'mysterySeconds',   type: 'number',   label: 'Mystery auction',  sublabel: 'Seconds, or until everyone has bid',      default: 40,  min: 10, max: 120 },
    { key: 'openSeconds',      type: 'number',   label: 'Open auction',     sublabel: 'Seconds, shared over all its movies',     default: 100, min: 30, max: 300 },
    { key: 'windowSeconds',    type: 'number',   label: 'Movie timer',      sublabel: 'Most seconds one movie\'s timer can hold', default: 9,   min: 3,  max: 30 },
    { key: 'incrementSeconds', type: 'number',   label: 'Bid increment',    sublabel: 'Seconds a bid adds to a movie\'s timer',   default: 3,   min: 1,  max: 10 },
  ],
  botContext: null,

  routes: [
    { use: '/hollywood', dir: 'games/hollywood' },     // /hollywood redirects to /hollywood/ (index.html), so the page's relative files resolve
  ],
  admin: { option: 'Hollywood (Beta)', status: 'live', panel: 'auto' },
  test: { players: 1, create: { teams: 5, timers: false }, patch: { incrementSeconds: 5, openSeconds: 60 } },
});
