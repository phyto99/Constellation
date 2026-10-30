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
    return `${location.protocol}//${location.host}/geobridge?${p}`;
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
    { key: 'botSeats',             type: 'number', label: 'Bot Seats',               sublabel: 'Seats a bot plays', default: 0, min: 0, max: 2 },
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
  admin: { option: 'Geobridge (Beta)', status: 'soon', panel: 'geobridge-settings', statusEl: 'geobridge-settings-status', kick: true, assignTeam: false },
  test: { players: 3, create: {}, patch: { numRounds: 4, cardsToPlay: 6 } },
});
