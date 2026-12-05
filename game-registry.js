// game-registry.js
// What the admin page knows about every game type: its name, settings, and the URL players open.
//
// You do not edit the games here. Each game is declared once, in game/games/<id>/game.js, and
// `npm run games:sync` copies those files into the marked block below. To add a game:
//
//     npm run games:new -- <id> "<Label>"
//
// ── What a game declares (see game/lib/game-def.js for the full, checked list) ───────────────
//   key          name in the admin dropdown and in room metadata.type
//   roomType     the Colyseus room name (also the folder name)
//   label, description, maxPlayers
//   teamSupport  true -> the team manager panel and config.teamColors apply;  teamsVia 'room' | 'url'
//   fields       settings: number | text | url | checkbox | select  (custom: map, multipliers, ai-bots)
//   joinPath     (roomId, cfg, runtime) => URL players open;  cfg = the admin panel's current settings,
//                runtime = per-room transient state ({ sessionCode, ... })
//   rules / room / legacyRoom   how the server runs it
//   routes, shell, admin, test  pages to serve, lobby entry, admin panel, how the tests drive it
//
// Field types the admin renders by hand-written panels only:
//   map          map-file dropdown + JSON textarea (Constellation)
//   multipliers  4-input score multiplier row with randomise button
//   ai-bots      bot adder with type/team/aggression selects
//
// Needs lib/teams.js and lib/game-def.js loaded first (admin.html does).

const GAME_REGISTRY = {};
const defineGame = GameDef.collector(GAME_REGISTRY, 'game-registry.js');

// <games:registry>
// GENERATED from game/games/*/game.js by `npm run games:sync`. Edit those files, not this block.

// ── games/constellation/game.js ───────────────────────────────────────────────
// Constellation - star-claiming multiplayer strategy game.
//
// This file is the one place the game is declared. `npm run games:sync` copies it into
// game-registry.js (what the admin sees) and the shell's lobby tables; the server reads it
// directly to register the room and mount the pages. Edit here, then sync.
defineGame({
  key: 'Constellation',                 // the name in the admin dropdown and in room metadata.type
  roomType: 'constellation',            // the Colyseus room name; also this folder's name
  label: 'Constellation',
  description: 'Star-claiming multiplayer strategy game',
  maxPlayers: 20,
  teamSupport: true,
  teamsVia: 'room',                     // the room stores config.teamColors
  joinPath: (roomId) => GameDef.playUrl(`/game/${roomId}`),   // under /play behind the gateway (GameDef.playUrl)
  fields: [
    { key: 'map',    type: 'map' },
    { key: 'moves',          type: 'number', label: 'Moves',            sublabel: 'Moves per round',         default: 15,  min: 1,  max: 99  },
    { key: 'rounds',         type: 'number', label: 'Rounds',           sublabel: 'Number of rounds',         default: 10,  min: 1,  max: 99  },
    { key: 'roundLength',    type: 'number', label: 'Round Length',     sublabel: 'Seconds per round',        default: 30,  min: 10, max: 300 },
    { key: 'countdownLength',type: 'number', label: 'Countdown Length', sublabel: 'Seconds before game starts',default: 5,  min: 0,  max: 60  },
    { key: 'steals',         type: 'number', label: 'Steals',           sublabel: 'Steals allowed',           default: 15,  min: 0,  max: 99  },
    { key: 'headquarters',   type: 'number', label: 'Headquarters',     sublabel: 'Number of HQs',            default: 2,   min: 0,  max: 20  },
    { key: 'multipliers',    type: 'multipliers' },
    { key: 'allowPlayerTeamSelection', type: 'checkbox', label: 'Allow Player Team Selection',
      sublabel: 'Players can pick their team from the game client', default: false },
    { key: 'aiBots', type: 'ai-bots' },
  ],
  // Bot context: describes capabilities available to server-side BotPlayer instances.
  // Only Constellation currently has implemented bot logic (ConstellationRoom handles
  // the aiBots option natively). Future games can add botContext and implement a
  // BotPlayer class that uses moveGenerator/stateEvaluator/applyMove.
  botContext: {
    types: ['random', 'greedy', 'minimax'],
    // moveGenerator(gs, teamIdx) => move[]   - return legal moves from current state
    // stateEvaluator(gs, teamIdx) => number  - higher = better for teamIdx
    // applyMove(gs, move) => gs              - pure state transition (no mutation)
    // isTerminal(gs) => boolean              - true when game is over
    // moveToMessage(move) => {type, data}    - Colyseus message to send the move
  },

  legacyRoom: 'ConstellationRoom',      // still a class in server.js
  routes: [
    { get: '/game/:roomId', file: 'index.html' },
  ],
  shell: { label: 'Constellation', page: 'game', order: 1 },
  admin: { option: 'Constellation', status: 'live', panel: 'constellation-settings', kick: true, assignTeam: true },
  test: { players: 3, create: { countdownLength: 0 }, patch: { rounds: 7, roundLength: 45 } },
});

// ── games/golad/game.js ───────────────────────────────────────────────────────
// GOLAD - Game of Life and Death: a turn-based cellular automaton for two players.
//
// This file is the one place the game is declared. `npm run games:sync` copies it into
// game-registry.js (what the admin sees) and the shell's lobby tables; the server reads it
// directly to register the room and mount the pages. Edit here, then sync.
defineGame({
  key: 'GOLAD',
  roomType: 'golad',
  label: 'GOLAD',
  description: 'Game of Life and Death — turn-based cellular automaton (2 players)',
  maxPlayers: 2,
  teamSupport: false,
  joinPath: (roomId) => GameDef.playUrl(`/golad/${roomId}`),   // under /play behind the gateway (GameDef.playUrl)
  fields: [
    { key: 'boardSize',   type: 'number', label: 'Board Size', sublabel: 'Grid width/height (N×N)', default: 16, min: 8, max: 30 },
    // Additional GOLAD fields (p1Type, p2Type, colors, cellShape, birth, survive, hints, animations)
    // are rendered by the custom #golad-settings panel — the admin settings adapter handles them.
  ],
  botContext: null,

  legacyRoom: 'GoladRoom',
  rules: './rules.js',                  // the pure rules GoladRoom plays by; test/rules.mjs simulates them
  routes: [
    { get: '/golad/:roomId', file: 'golad.html' },
  ],
  shell: { label: 'GOLAD', page: 'golad', order: 2 },
  admin: { option: 'Game of Life', status: 'soon', panel: 'golad-settings', statusEl: 'golad-settings-status', kick: false, assignTeam: false },
  test: { players: 2, create: { boardSize: 12 }, patch: { boardSize: 14 } },
});

// ── games/centauri/game.js ────────────────────────────────────────────────────
// Centauri (shown to players as "Proxima") - zero-gravity spaceship physics multiplayer.
//
// This file is the one place the game is declared. `npm run games:sync` copies it into
// game-registry.js (what the admin sees) and the shell's lobby tables; the server reads it
// directly to register the room and mount the pages. Edit here, then sync.
defineGame({
  key: 'Centauri',
  roomType: 'centauri',
  label: 'Centauri',
  description: 'Zero-gravity spaceship physics multiplayer',
  maxPlayers: 20,
  teamSupport: true,
  teamsVia: 'room',
  joinPath: (roomId) => GameDef.playUrl(`/centauri/${roomId}`),   // under /play behind the gateway (GameDef.playUrl)
  fields: [
    // Centauri fields are rendered by the custom #centauri-settings panel.
    // The admin settings adapter reads them.
  ],
  botContext: null,

  legacyRoom: 'CentauriRoom',
  // Godot web export: needs cross-origin isolation headers on every file it loads.
  routes: [
    { use: '/centauri',          dir: 'centauri-web',       headers: 'godot' },
    { get: '/centauri/:roomId',  file: 'centauri-web/index.html', headers: 'godot' },
    { use: '/centauri-web',      dir: 'centauri-web',       headers: 'godot' },
    { use: '/centauri-mapmaker', dir: 'centauri-mapmaker',  headers: 'godot' },
  ],
  shell: { label: 'Centauri', page: 'centauri', order: 3 },
  admin: { option: 'Proxima', status: 'live', panel: 'centauri-settings', statusEl: 'centauri-settings-status', kick: true, assignTeam: true },
  test: { players: 3, create: {}, patch: { thrustPower: 1234, tickSpeed: 2 } },
});

// ── games/geobridge/game.js ───────────────────────────────────────────────────
// Geobridge - geography bridge card game for 3 players.
//
// This file is the one place the game is declared. `npm run games:sync` copies it into
// game-registry.js (what the admin sees) and the shell's lobby tables; the server reads it
// directly to register the room and mount the pages. Edit here, then sync.
defineGame({
  key: 'Geobridge',
  roomType: 'geobridge',
  label: 'Geobridge (beta)',
  description: 'Geography bridge card game (3 players)',
  maxPlayers: 3,
  teamSupport: true,
  teamsVia: 'url',                      // the colours travel in the join URL (tc1..tc3); the room never sees them
  // sessionCode lives in runtime - generated once per admin session, persisted in roomRuntimeState
  joinPath: (roomId, cfg = {}, runtime = {}) => {
    const p = new URLSearchParams({
      sessionCode:          runtime.sessionCode || 'XXXXXX',
      timerDuration:        cfg.timerDuration        || 10,
      biddingTimerDuration: cfg.biddingTimerDuration || 20,
      playTimerDuration:    cfg.playTimerDuration    || 20,
      cardsToPlay:          cfg.cardsToPlay          || 8,
      extraCards:           cfg.extraCards           || 2,
      numRounds:            cfg.numRounds            || 3,
      eclipseEnabled:       cfg.eclipseEnabled !== false,
      alliancePenalty:      cfg.alliancePenaltyAmount || 5,
      bidPenalty:           cfg.bidPenaltyAmount      || 20,
    });
    for (const [k, v] of Object.entries(Teams.urlParams(cfg.teamColors, 3))) p.set(k, v);
    return GameDef.playUrl(`/geobridge?${p}`);
  },
  fields: [
    { key: 'timerDuration',        type: 'number', label: 'Timer Duration',         sublabel: 'Seconds', default: 10, min: 5,  max: 120, step: 5  },
    { key: 'biddingTimerDuration', type: 'number', label: 'Bidding Timer',           sublabel: 'Seconds', default: 20, min: 5,  max: 120, step: 5  },
    { key: 'playTimerDuration',    type: 'number', label: 'Play Timer',              sublabel: 'Seconds', default: 20, min: 5,  max: 120, step: 5  },
    { key: 'cardsToPlay',          type: 'number', label: 'Cards to Play',           default: 8,  min: 1, max: 20  },
    { key: 'extraCards',           type: 'number', label: 'Extra Cards',             default: 2,  min: 0, max: 10  },
    { key: 'numRounds',            type: 'number', label: 'Rounds',                  default: 3,  min: 1, max: 10  },
    { key: 'alliancePenaltyAmount',type: 'number', label: 'Alliance Penalty',        default: 5,  min: 0, max: 50  },
    { key: 'bidPenaltyAmount',     type: 'number', label: 'Bid Penalty',             default: 20, min: 0, max: 100, step: 5 },
    { key: 'eclipseEnabled',       type: 'checkbox', label: 'Eclipse Enabled',       default: true },
    { key: 'botSeats',             type: 'number', label: 'Bot Seats',               sublabel: 'Seats a bot plays (2 = test it alone)', default: 2, min: 0, max: 2 },
  ],
  botContext: null,

  room: './room.js',
  filterBy: ['sessionCode'],            // matchmaking only pairs players with the same session code
  routes: [
    { use: '/geobridge', dir: 'geobridge/build' },
    { get: '/geobridge/values.json', file: 'games/geobridge/values.json' },    // the numbers the room decides hands by; the client shows the same ones
    { get: '/geobridge/*', file: 'geobridge/build/index.html' },
  ],
  shell: { label: 'Geobridge', page: null, order: 4 },     // no lobby page yet: the shell falls back to Constellation's
  admin: { option: 'Geobridge (Beta)', status: 'live', panel: 'geobridge-settings', statusEl: 'geobridge-settings-status', kick: true, assignTeam: false },
  test: { players: 3, create: {}, patch: { numRounds: 4, cardsToPlay: 6 } },
});

// ── games/c4d/game.js ─────────────────────────────────────────────────────────
// C4D - 4D polytope territory game: claim vertices on cross-sections of 4D shapes.
//
// This file is the one place the game is declared. `npm run games:sync` copies it into
// game-registry.js (what the admin sees) and the shell's lobby tables; the server reads it
// directly to register the room and mount the pages. Edit here, then sync.
// The game client is the c4d submodule (game/c4d); its rules run in the browser, the room relays state.
defineGame({
  key: 'C4D',
  roomType: 'c4d',
  label: 'C4D (beta)',
  description: '4D polytope territory game — claim vertices on cross-sections of 4D shapes',
  maxPlayers: 20,
  teamSupport: true,
  teamsVia: 'room',
  joinPath: (roomId) => GameDef.playUrl(`/c4d/${roomId}`),   // under /play behind the gateway (GameDef.playUrl)
  fields: [
    { key: 'teamCount',     type: 'number', label: 'Teams',          sublabel: '2–6 competing teams',              default: 2, min: 2, max: 6 },
    { key: 'wMode',         type: 'select', label: 'W-Plane Mode',   sublabel: 'How the 4D slice advances each round',
      default: 'oscillate', options: [
        { value: 'oscillate',     label: 'Oscillate — bounces back and forth' },
        { value: 'sequential',    label: 'Sequential — starts center, advances right (teams must be coprime with plane count)' },
        { value: 'random',        label: 'Random — seeded shuffle' },
        { value: 'player-choice', label: 'Player Choice — active player picks' },
        { value: 'vote',          label: 'Vote — all players vote secretly' },
      ]},
    { key: 'ownerMode',     type: 'select', label: 'Ownership',      sublabel: 'Claiming rules',
      default: 'permanent', options: [
        { value: 'permanent',   label: 'Permanent — first claim is final' },
        { value: 'contestable', label: 'Contestable — enemy can reclaim' },
      ]},
    { key: 'scoring',       type: 'select', label: 'Scoring Preset',
      default: 'exponential', options: [
        { value: 'exponential', label: 'Exponential — V·1 + E·3 + F·9 + C·27' },
        { value: 'flat',        label: 'Flat — V·1 + E·1 + F·1 + C·1' },
        { value: 'cells',       label: 'Cells Only — C·1' },
      ]},
    { key: 'victory',       type: 'select', label: 'Victory Condition',
      default: 'last-plane', options: [
        { value: 'last-plane', label: 'Last Plane — most score after all planes' },
        { value: 'first-cell', label: 'First Cell — first complete 3D cell wins' },
      ]},
    { key: 'claimsPerTurn', type: 'number', label: 'Claims per Turn', sublabel: 'Edges/vertices claimable per turn', default: 1, min: 1, max: 3 },
    { key: 'fogOfWar',      type: 'checkbox', label: 'Fog of War',    sublabel: 'Hide reference structure except completed cells', default: false },
  ],
  botContext: null,

  room: './room.js',
  // The c4d page is iframed inside admin.html, which has COEP: require-corp, so every file it
  // loads must carry COEP too. /c4d/lib (the polytope library) is served first, without it.
  routes: [
    { use: '/c4d/lib',       dir: 'c4d-lib' },
    { use: '/c4d',           dir: 'c4d',             headers: 'coep' },
    { get: '/c4d',           file: 'c4d/index.html', headers: 'coep' },
    { get: '/c4d/:roomId',   file: 'c4d/index.html', headers: 'coep' },
  ],
  shell: { label: 'C4D', page: 'c4d', order: 5 },
  admin: { option: 'C4D (Beta)', status: 'live', panel: 'c4d-settings', statusEl: 'c4d-settings-status', kick: true, assignTeam: true },
  test: { players: 3, create: {}, patch: { claimsPerTurn: 2, rounds: 9 } },
});

// ── games/a4a/game.js ─────────────────────────────────────────────────────────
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
  admin: { option: 'A4A', status: 'live', panel: 'auto' },
  test: { players: 1, create: { teams: 5 }, patch: { batch: 4, rounds: 2 } },
});

// ── games/constellation3d/game.js ─────────────────────────────────────────────
// Constellation 3D - claim nodes across a 3D network (a real 3D model's surface or solid, or a generated shape)
// against AI bots on the other three teams, cascading claims and stealing links before the match clock runs out.
//
// This file is the one place the game is declared. `npm run games:sync` copies it into game-registry.js (what the
// admin sees); the server reads it directly to mount the page. A solo game has no room: the admin edits the settings
// below and hands out a link that carries them (one URL parameter per field key, same ones play.html has always read
// standalone); play.html reads them back and reports what is in force through window.craetioSettings(), which
// test/solo.mjs checks against the link. Edit here, then sync.
// The library's featured maps (score >= Gallery.FEATURED_MIN, see gallery.js), as the admin panel's Map
// dropdown. A manifest runs with no filesystem access (see games.js's vm.createContext), so this can't read
// library/catalogue.json itself - it's that same featured() filter's output, pasted in; regenerate it from
// the catalogue if the library's maps change.
const MAP_OPTIONS = [["lib:anisotropybarnlamp-surface","Anisotropy Barn Lamp (surface)"],["lib:anisotropybarnlamp-volume","Anisotropy Barn Lamp (volume)"],["lib:carbonfibre-surface","Carbon Fibre Ball (surface)"],["lib:carbonfibre-volume","Carbon Fibre Ball (volume)"],["lib:chairdamaskpurplegold-surface","Chair Damask Purplegold (surface)"],["lib:chairdamaskpurplegold-volume","Chair Damask Purplegold (volume)"],["lib:generated-cloud-1","Cloud 1"],["lib:generated-cloud-4","Cloud 4"],["lib:generated-cloud-9","Cloud 9"],["lib:commercialrefrigerator-volume","Commercial Refrigerator (volume)"],["lib:diffusetransmissionplant-surface","Diffuse Transmission Plant (surface)"],["lib:diffusetransmissionplant-volume","Diffuse Transmission Plant (volume)"],["lib:diffusetransmissionteacup-surface","Diffuse Transmission Teacup (surface)"],["lib:diffusetransmissionteacup-volume","Diffuse Transmission Teacup (volume)"],["lib:generated-galaxy-10","Galaxy 10"],["lib:generated-galaxy-27","Galaxy 27"],["lib:generated-galaxy-38","Galaxy 38"],["lib:glamvelvetsofa-surface","GlamVelvetSofa (surface)"],["lib:glamvelvetsofa-volume","GlamVelvetSofa (volume)"],["lib:glassbrokenwindow-surface","Glass Broken Window (surface)"],["lib:glassbrokenwindow-volume","Glass Broken Window (volume)"],["lib:glassvaseflowers-volume","Glass Vase with Flowers (volume)"],["lib:iridescencelamp-surface","Iridescence Lamp (surface)"],["lib:iridescencelamp-volume","Iridescence Lamp (volume)"],["lib:iridescenceabalone-surface","IridescenceAbalone (surface)"],["lib:iridescenceabalone-volume","IridescenceAbalone (volume)"],["lib:iridescentdishwitholives-surface","Iridescent Dish with Olives (surface)"],["lib:iridescentdishwitholives-volume","Iridescent Dish with Olives (volume)"],["lib:materialsvariantsshoe-surface","Materials Variants Shoe (surface)"],["lib:materialsvariantsshoe-volume","Materials Variants Shoe (volume)"],["lib:sheenchair-surface","Sheen Chair (surface)"],["lib:sheenchair-volume","Sheen Chair (volume)"],["lib:sheencloth-surface","Sheen Cloth (surface)"],["lib:sheencloth-volume","Sheen Cloth (volume)"],["lib:sheenwoodleathersofa-surface","Sheen Wood Leather Sofa (surface)"],["lib:sheenwoodleathersofa-volume","Sheen Wood Leather Sofa (volume)"],["lib:generated-shell-16","Shell 16"],["lib:generated-shell-2","Shell 2"],["lib:generated-shell-5","Shell 5"],["lib:specularsilkpouf-surface","Specular Silk Pouf (surface)"],["lib:specularsilkpouf-volume","Specular Silk Pouf (volume)"],["lib:stainedglasslamp-surface","Stained Glass Lamp (surface)"],["lib:generated-torus-17","Torus 17"],["lib:generated-torus-26","Torus 26"],["lib:generated-torus-8","Torus 8"],["lib:toycar-surface","Toy Car (surface)"],["lib:toycar-volume","Toy Car (volume)"],["lib:trafficcone-surface","Traffic Cone (surface)"],["lib:trafficcone-volume","Traffic Cone (volume)"],["lib:usdshaderballforgltf-surface","USD Shader Ball for glTF (surface)"],["lib:usdshaderballforgltf-volume","USD Shader Ball for glTF (volume)"]];

defineGame({
  key: 'Constellation3D',
  roomType: 'constellation3d',
  kind: 'solo',
  launch: 'constellation3d/play.html',          // the page, relative to the admin page: /constellation3d/play.html beside it, /game/constellation3d/play.html behind the gateway
  label: 'Constellation 3D',
  description: 'Claim a 3D node network against AI bots across four teams, before the match clock runs out',
  maxPlayers: 1,
  teamSupport: false,
  fields: [
    { key: 'map',   type: 'text',   label: 'Map',   default: '', sublabel: 'Pick a featured map from the dropdown or the gallery below, or leave blank/type a recipe code (galaxy~8271~450), lib:<id>, or a map/model URL', picker: true, options: MAP_OPTIONS, gallery: '/constellation3d/library.html' },
    { key: 'seed',  type: 'number', label: 'Seed',  sublabel: 'Only matters when Map names a 3D model, or is blank for a generated shape', default: 1,   min: 0, max: 4294967295 },
    { key: 'nodes', type: 'number', label: 'Nodes', sublabel: 'Network size when generating from a model or shape',                        default: 450, min: 8, max: 1500 },
    { key: 'fill',  type: 'select', label: 'Fill',  sublabel: 'How nodes sit on a 3D model: its skin, or scattered through its solid', default: 'surface',
      options: [{ value: 'surface', label: 'Surface' }, { value: 'volume', label: 'Volume' }] },
    { key: 'ships', type: 'text',   label: 'Ships', default: '', sublabel: 'Comma list for cyan,magenta,lime,yellow (hermes/athena/demeter) - blank lets you choose, bots get a random class' },
    { key: 'pips',  type: 'text',   label: 'Power allocation', default: '', sublabel: 'Cyan\'s starting power points, in the in-game format - blank is the default spread' },
    { key: 'timer', type: 'number', label: 'Match Timer', sublabel: 'Minutes until the match ends and the scoreboard shows', default: 15, min: 5, max: 30 },
  ],
  botContext: null,

  routes: [
    { use: '/constellation3d', dir: 'games/constellation3d' },     // serves play.html/mapmaker.html/library.html and the library/ maps it reads
  ],
  admin: { option: 'Constellation 3D', status: 'live', panel: 'auto' },
  test: { players: 1, create: { nodes: 300, fill: 'volume' }, patch: { timer: 10, ships: 'hermes,athena,demeter,hermes' } },
});

// ── games/hollywood/game.js ───────────────────────────────────────────────────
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
  admin: { option: 'Hollywood', status: 'live', panel: 'auto' },
  test: { players: 1, create: { teams: 5, timers: false }, patch: { incrementSeconds: 5, openSeconds: 60 } },
});
// </games:registry>

// ── Entries that are not games with a room of their own ──────────────────────────────────────
// They exist so the admin can show a panel (Tabletop Club) or a placeholder (No game focus).

GAME_REGISTRY['Tabletop Club'] = {
  label: 'Tabletop Club',
  description: 'External board game session via Tabletop Club (drwhut)',
  roomType: 'constellation',
  joinPath: (roomId, cfg = {}) => (cfg.tableUrl && cfg.tableUrl !== '#') ? cfg.tableUrl : '#',
  teamSupport: false,
  maxPlayers: 8,
  fields: [
    { key: 'tableUrl',     type: 'url',    label: 'Game URL',       sublabel: 'Tabletop Club server URL to share with players', default: 'http://localhost:2567/ttclub/seepcards.html' },
    { key: 'maxPlayers',   type: 'number', label: 'Max Players',    default: 4, min: 2, max: 8 },
    { key: 'tableFile',    type: 'text',   label: 'Table File',     sublabel: '.tc table file name (optional)', default: '' },
    { key: 'roomPassword', type: 'text',   label: 'Room Password',  sublabel: 'Optional room password', default: '' },
  ],
  botContext: null,
};

GAME_REGISTRY['No game focus'] = {
  label: 'No game focus',
  description: 'Freeform session without a specific game',
  roomType: 'constellation',
  joinPath: (roomId) => GameDef.playUrl(`/game/${roomId}`),
  teamSupport: true,
  maxPlayers: 20,
  fields: [],
  botContext: null,
};

// Returns the schema for a given game type, falling back to Constellation.
function getGameSchema(gameType) {
  return GAME_REGISTRY[gameType] || GAME_REGISTRY['Constellation'];
}
