// A4A (Art for All) - nominate, auction, and tour paintings across world cities, then curate your
// collection for the flow bonus. One person plays against bot galleries.
//
// This file is the one place the game is declared. `npm run games:sync` copies it into game-registry.js
// (what the admin sees); the server reads it directly to mount the page. A solo game has no room: the
// admin edits the settings below and hands out a link that carries them (one URL parameter per field
// key); index.html/app.js read them back (see showSetup()) the same way Hollywood's SETTING object does.

// Same pseudo-decks + per-deck counts as app.js's own deckOptions() (shown in-game in showSetup()). A manifest
// runs with no filesystem access (see games.js's vm.createContext), so this can't read data/artworks.json
// itself - it's the output of that same count, pasted in; regenerate by running deckOptions() in a browser
// console against the live game, or recomputing from data/artworks.json, if the art set ever changes.
const DECK_OPTIONS = [["paintings","Paintings only - 411 cards"],["all","All paintings - 654 cards"],["Calligraphy & Language","Calligraphy & Language - 14 cards"],["Chromatica","Chromatica - 19 cards"],["Creature","Creature - 22 cards"],["Downtown","Downtown - 16 cards"],["Family","Family - 14 cards"],["God & Gods","God & Gods - 30 cards"],["Hypermoderna","Hypermoderna - 14 cards"],["In Battle","In Battle - 26 cards"],["Interior World","Interior World - 18 cards"],["Labor","Labor - 14 cards"],["Music & Dance","Music & Dance - 20 cards"],["PF: Abstract Art","PF: Abstract Art - 70 cards"],["PF: Landscapes","PF: Landscapes - 68 cards"],["PF: PUBLIC Portraits & Landscapes","PF: PUBLIC Portraits & Landscapes - 67 cards"],["PF: Portraits","PF: Portraits - 74 cards"],["PF: Realistic Art","PF: Realistic Art - 70 cards"],["Photography","Photography - 16 cards"],["Public Art","Public Art - 13 cards"],["Royals","Royals - 24 cards"],["Textiles","Textiles - 15 cards"],["Together","Together - 14 cards"],["Uncanny Contemporary","Uncanny Contemporary - 16 cards"]];

defineGame({
  key: 'A4A',
  roomType: 'a4a',
  kind: 'solo',
  launch: 'a4a/',                  // the page, relative to the admin page: /a4a/ beside it, /game/a4a/ behind the gateway
  label: 'A4A',
  description: 'Nominate, auction, and tour paintings across world cities, then curate your collection (one player against bots)',
  maxPlayers: 1,
  teamSupport: false,
  fields: [
    { key: 'teams',   type: 'number', label: 'Galleries',             sublabel: 'You and the bots (2-9)',                              default: 4, min: 2, max: 9 },
    { key: 'rounds',  type: 'number', label: 'Rounds',                sublabel: 'Nominate + auction cycles',                           default: 3, min: 1, max: 5 },
    { key: 'travels', type: 'number', label: 'Travels per round',     sublabel: 'Exhibition stops between auctions',                   default: 2, min: 1, max: 3 },
    { key: 'batch',   type: 'number', label: 'Paintings per auction', sublabel: 'How many go up for bid at once',                       default: 6, min: 3, max: 9 },
    { key: 'seed',    type: 'number', label: 'Seed',                  sublabel: '0 = a new deal every game; any other number replays that deal', default: 0, min: 0, max: 4294967295 },
    { key: 'deck',    type: 'text',   label: 'Decks',                 sublabel: 'Which cards are in play',                             default: 'paintings', tags: true, options: DECK_OPTIONS },
  ],
  botContext: null,

  routes: [
    { use: '/a4a', dir: 'games/a4a' },     // /a4a redirects to /a4a/ (index.html), so the page's relative files resolve
  ],
  admin: { option: 'A4A (Beta)', status: 'live', panel: 'auto' },
  test: { players: 1, create: { teams: 5 }, patch: { batch: 4, rounds: 2 } },
});
