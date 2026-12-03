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
