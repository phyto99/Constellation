// __LABEL__ - ONE SENTENCE: what the game is.
//
// This file is the one place the game is declared. After editing it run  npm run games:sync
// (it copies what the admin and the lobby need into game-registry.js and index.html).
// The server reads this file directly. `npm run check` proves the game is wired and plays correctly.
defineGame({
  key: '__KEY__',                       // the name in the admin dropdown and in room metadata.type
  roomType: '__ID__',                   // the Colyseus room name; also this folder's name
  label: '__LABEL__',
  description: 'ONE LINE shown under the name in lists',
  maxPlayers: 8,
  teamSupport: true,                    // the admin's team manager and team colours apply
  teamsVia: 'room',                     // 'room': the platform stores config.teamColors
  joinPath: (roomId) => GameDef.playUrl(`/__ID__/${roomId}`),   // under /play behind the gateway (GameDef.playUrl)

  // Settings. They become the admin's settings panel (admin.panel: 'auto') and the room's config,
  // validated and clamped by the server. The rules read them as config.<key>.
  fields: [
    { key: 'teamCount', type: 'number',   label: 'Teams',  sublabel: '2-4 teams',        default: 2,  min: 2, max: 4 },
    { key: 'sticks',    type: 'number',   label: 'Sticks', sublabel: 'In the pile',      default: 15, min: 5, max: 50 },
    { key: 'maxTake',   type: 'number',   label: 'Most you may take', sublabel: 'Per turn', default: 3,  min: 1, max: 5 },
    { key: 'misere',    type: 'checkbox', label: 'Misère', sublabel: 'Whoever takes the last stick loses', default: false },
  ],
  botContext: null,

  rules: './rules.js',                  // pure rules: the platform provides the room (see lib/rules-room.js)
  routes: [
    { get: '/__ID__/:roomId', file: '__ID__/index.html' },     // the player page: game/__ID__/index.html
  ],
  shell: { label: '__LABEL__', page: '__ID__', order: __ORDER__ },
  // status 'soon' shows it greyed out in the admin; change to 'live' when it is ready for players.
  admin: { option: '__LABEL__', status: 'soon', panel: 'auto', kick: true, assignTeam: true },
  // How the tests drive it: seat this many players, and send this settings change as the admin.
  test: { players: 3, create: {}, patch: { sticks: 21, maxTake: 4 } },
});
