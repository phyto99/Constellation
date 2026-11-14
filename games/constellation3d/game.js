// Constellation 3D - claim nodes across a 3D network (a real 3D model's surface or solid, or a generated shape)
// against AI bots on the other three teams, cascading claims and stealing links before the match clock runs out.
//
// This file is the one place the game is declared. `npm run games:sync` copies it into game-registry.js (what the
// admin sees); the server reads it directly to mount the page. A solo game has no room: the admin edits the settings
// below and hands out a link that carries them (one URL parameter per field key, same ones play.html has always read
// standalone); play.html reads them back and reports what is in force through window.craetioSettings(), which
// test/solo.mjs checks against the link. Edit here, then sync.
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
    { key: 'map',   type: 'text',   label: 'Map',   default: '', sublabel: 'A recipe code (galaxy~8271~450), lib:<id>, or a map/model URL - blank picks a random featured map from the library' },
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
