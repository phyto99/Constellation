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
