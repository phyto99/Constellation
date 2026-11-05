// Reads games/<id>/game.js and turns them into what the server needs: the rooms to register
// and the pages to serve. This is the only code that interprets a manifest on the server.
//
//   const games = loadGames(path.join(__dirname, 'games'));
//   games.forEach(g => mountClient(app, express, __dirname, g));
//   const rooms = serverGameTypes(games, __dirname, { ConstellationRoom, ... });
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const GameDef = require('./game-def');
const Teams = require('./teams');

// Headers a page needs. The Godot (Centauri) export and the iframed C4D page are cross-origin
// isolated, and admin.html (which frames C4D) is too, so everything it loads must carry them.
const HEADERS = {
  coep: (_req, res, next) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
    next();
  },
  godot: (_req, res, next) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    next();
  },
};

// A manifest only touches `location` inside joinPath, which runs later in a browser. Loading one
// on the server must not need a browser, so a touch at LOAD time is an error that says so; after
// loading, joinPath can be called (tests do) and sees a local address.
let loading = false;
const location = new Proxy({ protocol: 'http:', host: 'localhost:2567', href: 'http://localhost:2567/admin' }, {
  get: (t, k) => {
    if (loading) throw new Error(`a manifest used location.${String(k)} while loading; only joinPath may, and only when called`);
    return t[k];
  },
});

function loadGames(gamesDir) {
  const registry = {};
  let where = '';
  let defined = [];
  const defineGame = GameDef.collector(registry, () => where);
  const track = def => { defined.push(def); return defineGame(def); };

  const dirs = fs.readdirSync(gamesDir, { withFileTypes: true })
    .filter(d => d.isDirectory() && !d.name.startsWith('_'))     // _template and friends are not games
    .map(d => d.name).sort();

  for (const dir of dirs) {
    where = `games/${dir}/game.js`;
    const file = path.join(gamesDir, dir, 'game.js');
    if (!fs.existsSync(file)) throw new Error(`${path.join('games', dir)} has no game.js - every folder in games/ is a game (start a folder name with _ to skip it)`);
    defined = [];
    loading = true;
    try { vm.runInContext(fs.readFileSync(file, 'utf8'), vm.createContext({ defineGame: track, Teams, GameDef, location, URLSearchParams }), { filename: where }); }
    finally { loading = false; }
    if (defined.length !== 1) throw new Error(`${where} must call defineGame exactly once (it called it ${defined.length} times)`);
    if (defined[0].roomType !== dir) throw new Error(`${where}: roomType is "${defined[0].roomType}" but the folder is "${dir}" - they must match, so a game has one name`);
  }
  // room games in the join list's order, then the solo games (they have no place in it) by name
  const rank = g => (g.shell ? g.shell.order : 1e6);
  return Object.values(registry).sort((a, b) => rank(a) - rank(b) || a.roomType.localeCompare(b.roomType));
}

// Games people play together in a server room (everything but kind: 'solo').
const roomGames = games => games.filter(g => g.kind !== 'solo');

// Serve one game's pages, in the order its manifest lists them (order matters: the first
// route that answers wins, which is how /c4d/lib escapes the COEP headers /c4d adds).
function mountClient(app, express, baseDir, game) {
  for (const r of game.routes) {
    const headers = r.headers ? [HEADERS[r.headers]] : [];
    if (r.use) app.use(r.use, ...headers, express.static(path.join(baseDir, r.dir)));
    else app.get(r.get, ...headers, (_req, res) => res.sendFile(path.join(baseDir, r.file)));
  }
}

// { roomType: { Room, filterBy } } - the table gameServer.define() is fed from.
function serverGameTypes(games, baseDir, legacyRooms) {
  const out = {};
  for (const g of roomGames(games)) {                                       // a solo game has no room
    const folder = path.join(baseDir, 'games', g.roomType);
    let Room;
    if (g.room) Room = require(path.join(folder, g.room));                 // the game's own room class
    else if (g.legacyRoom) {                                                // a class still in server.js
      Room = legacyRooms[g.legacyRoom];
      if (!Room) throw new Error(`games/${g.roomType}/game.js: legacyRoom "${g.legacyRoom}" is not a class in server.js - move it to games/${g.roomType}/room.js and use room: "./room.js"`);
    } else Room = class extends require('./rules-room').RulesRoom {};      // the platform's room, driven by rules.js
    Room.game = g;                                                          // a room can find its manifest
    if (g.rules) Room.rules = require(path.join(folder, g.rules));           // ... and its rules
    out[g.roomType] = { Room, filterBy: g.filterBy };
  }
  return out;
}

module.exports = { loadGames, roomGames, mountClient, serverGameTypes, HEADERS };
