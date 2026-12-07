// Geobridge - geography bridge card game. One person plays against 2 bots; the page runs the same
// engine.js/rules.js/bots.js the old multiplayer room did (copied into the client's build by
// tools/geobridge-build.mjs), just with no room, no sockets, and no other players to wait on.
//
// This file is the one place the game is declared. `npm run games:sync` copies it into game-registry.js
// (what the admin sees); the server reads it directly to mount the page. A solo game has no room: the
// admin edits the settings below and hands out a link that carries them (one URL parameter per field key).
defineGame({
  key: 'Geobridge',
  roomType: 'geobridge',
  kind: 'solo',
  launch: 'geobridge/',             // the page, relative to the admin page: /geobridge/ beside it, /game/geobridge/ behind the gateway
  label: 'Geobridge',
  description: 'Geography bridge card game, drafted and bid and played against 2 bots',
  maxPlayers: 1,
  teamSupport: false,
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
    { key: 'debugMode',            type: 'checkbox', label: 'Debug Mode', sublabel: 'Shows the legend and the data-driven-boundaries overlay', default: false },
    { key: 'seed',                 type: 'number', label: 'Seed', sublabel: '0 = a new deal every game; any other number replays that deal', default: 0, min: 0, max: 4294967295 },
  ],
  botContext: null,

  routes: [
    { use: '/geobridge', dir: 'geobridge/build' },
    { get: '/geobridge/values.json', file: 'games/geobridge/values.json' },    // the numbers hands are decided by; the client shows the same ones
    { get: '/geobridge/*', file: 'geobridge/build/index.html' },
  ],
  admin: { option: 'Geobridge (Beta)', status: 'live', panel: 'auto' },
  test: { players: 1, create: {}, patch: { numRounds: 4, cardsToPlay: 6 } },
});
