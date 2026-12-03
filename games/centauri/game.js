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
