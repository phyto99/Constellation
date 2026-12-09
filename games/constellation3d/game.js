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
    // headers: 'coep' - admin.html (which frames library.html below the Map field) is cross-origin
    // isolated, so this needs to carry the same headers or the browser refuses to load it in the iframe.
    { use: '/constellation3d', dir: 'games/constellation3d', headers: 'coep' },     // serves play.html/mapmaker.html/library.html and the library/ maps it reads
  ],
  admin: { option: 'Constellation 3D (Beta)', status: 'live', panel: 'auto' },
  test: { players: 1, create: { nodes: 300, fill: 'volume' }, patch: { timer: 10, ships: 'hermes,athena,demeter,hermes' } },
});
