# Making a game

A game is **one folder**. The platform gives it a room, teams, team colours, an admin panel, admin
controls and tests. You write the rules.

```
npm run games:new -- mygame "My Game"     # start from the template (it is Nim, and it already passes)
# edit game/games/mygame/rules.js, game.js, and game/mygame/index.html
npm run games:sync                          # copy what the admin and lobby need (after editing game.js)
npm run check                               # prove it works
```

`npm run check` ends with a throwaway game made from the template, checked in real browsers and removed,
so if the template or the platform breaks, you find out there rather than in your game.

---

## The parts

| File | What it is | Who reads it |
|---|---|---|
| `game/games/<id>/game.js` | **The manifest.** The one place the game is declared: name, settings, pages, how the admin shows it. | the server, the tests; copied by `games:sync` |
| `game/games/<id>/rules.js` | **The rules**, as pure functions. | the server, the simulator, the browser page |
| `game/<id>/index.html` | The player page: draws the state, sends moves. | players |
| `game/games/<id>/room.js` | *Optional.* Your own Colyseus room class, for games the platform's room cannot run (see below). | the server |

`<id>` is lowercase letters and digits. It is the folder name, the Colyseus room name and the URL
(`/<id>/<roomId>`); a mismatch is an error.

**Generated copies** (never edit between the markers; `npm run games:sync` rewrites them, `npm run check` fails if they are stale):
`game/game-registry.js` (what the admin reads) and the join-list and lobby tables in `index.html`.

**Read straight from the manifest at run time:** the server's room table and page routes (`game/lib/games.js`),
and the admin's settings panel for games with `admin.panel: 'auto'` (`installAutoPanels()` in `admin.html`).

---

## rules.js

Pure functions of plain data. No Colyseus, no `Math.random`, no clock, no DOM. The same file then runs on
the server (the authority), in the simulator, and in the browser (to grey out illegal buttons).

```js
init(config, teamCount, rng)   // start state. rng() is seeded: use it for dice and shuffles
currentTeam(state)             // whose turn, or null once over
legalMoves(state)              // EVERY legal move for that team; never empty unless the game is over
apply(state, move)             // a NEW state (never edit the old one); throw Error("why") if illegal
isTerminal(state)              // is it over?
result(state)                  // { winner: team | null, scores? }   null = draw
invariants(state)              // optional: list what is wrong; [] = fine. Checked after every move
view(state, team)              // optional: what a team may see (fog of war)
// too many moves to list?  provide  randomMove(state, rng)  and  isLegal(state, move)  instead of legalMoves
```

State and moves are JSON: they are sent to clients as they are. The full contract is the header of `game/lib/sim.js`.

The simulator (`npm run check`, or `node test/rules.mjs <id>`) plays thousands of seeded games across your
settings and checks, after every move: invariants, that `apply` is pure and refuses everything not legal,
that the game always ends, that a stuck position never occurs, that the same seed and moves replay to the same
state. A failure prints its **seed and the last moves**, so it reproduces exactly:
`simulate(rules, { config, teams, games: 1, seed: <seed> })`.

## What the platform's room does for you (`game/lib/rules-room.js`)

Declare `rules: './rules.js'` in `game.js` and write no room code. You get:

- **Seats and teams.** A newcomer joins the emptiest team; the admin can move players (`assign_team`).
  A game cannot start while a team is empty, and the admin is told which.
- **Team colours.** `config.teamColors`, one per team, shown in the room list and sent to every client.
- **Settings.** The `fields` in `game.js` become the room's config, validated and clamped; they lock once the game starts.
- **Turns.** Only a member of the team on move can move. A refused move gets `move_rejected { reason }`.
- **The admin.** `start_game`, `kick_player`, `set_private`, delete, a live player list.
- **A replayable game.** The seed and every move are kept and sent in `game_over`.

Messages a page receives: `room_info`, `state_update`, `move_rejected`, `game_started`, `game_over`, `team_update`,
`settings_update`. A page sends `move { move }` and `request_state`. The top of `rules-room.js` documents each.
`game/games/_template/client.html` is a complete page; replace the part marked "draw the game".

Limits, deliberately simple: a player who refreshes comes back as a new player on the emptiest team; a team whose
players all left waits for someone to join it (the admin can delete the room).

## game.js

Validated when it loads (`game/lib/game-def.js`); every mistake is reported at once, naming the field.

| Field | Meaning |
|---|---|
| `key`, `roomType`, `label`, `description`, `maxPlayers` | names and capacity. `roomType` = folder name |
| `kind`, `launch` | `kind: 'solo'` = one person, one page, **no room** (see "A solo game"); `launch` = its page's address relative to the admin page. Leave `kind` out for a game played together in a room |
| `teamSupport`, `teamsVia` | `'room'`: the room stores `config.teamColors`. `'url'`: the colours travel in `joinPath`'s URL only |
| `fields` | settings: `number` (min, max), `checkbox`, `select`, `text`, `url`, each with `label` and `default`. `map`, `multipliers`, `ai-bots` need a hand-written admin panel |
| `joinPath(roomId, cfg, runtime)` | the URL players open |
| `rules` / `room` / `legacyRoom` | how the server runs it. `rules` alone = the platform's room |
| `routes` | pages to serve: `{ get: '/id/:roomId', file }` or `{ use: '/path', dir }`, optional `headers: 'coep' \| 'godot'`. Order matters: the first that answers wins |
| `shell` | `{ label, page, order }`: the join list and the lobby (`/play/<page>/<id>`) |
| `admin` | `{ option, status: 'live' \| 'soon' \| 'hidden', panel: 'auto' \| '<panel id>', kick, assignTeam }`. `'soon'` shows it greyed out: set `'live'` when it is ready |
| `test` | `{ players, create, patch }`: how the tests drive it |

## Team colours (`game/lib/teams.js`)

A colour reaches a game in several shapes (wire entry, admin palette item, join entry, `#rrggbb`, URL params). **Only
`Teams` converts between them**; nothing else shifts bits (`<< 16`). `Teams.fromPalette(palette, { shape })`,
`Teams.toHex(entry)`, `Teams.normalizeList(list)`. The wiring check fails if a file packs a colour by hand.

## Avatars

A player's avatar travels as the join option `avatarUrl` (or `avatar`). `RulesRoom` keeps it on the player, and the
room list's player entries carry `{ name, color, avatarUrl }`, so the lobby can draw the team-coloured avatar ring for
any game. `BaseGameRoom.getColoredPlayers()` does the same for rooms with their own code.

## A game with its own room code

If the platform's room cannot run your game (a real-time physics game, a game whose rules live in the client such
as C4D), write `games/<id>/room.js` and put `room: './room.js'` in `game.js`:

```js
const { BaseGameRoom } = require('../../lib/base-game-room');
module.exports = class MyRoom extends BaseGameRoom {
  getPlayers() { return [...] }  getConfig() { return this.config }  getPhase() { return this.phase }  applySettings(s) { ... }
  onCreate(options) { super.onCreate(options); ... }     // first: it wires force_dispose, kick_player, update_settings
  onJoin(client, options) { ...; super.onJoin(client, options); }   // last: it publishes the admin player list
  onLeave(client, consented) { ...; super.onLeave(client, consented); }
};
```
Constellation, GOLAD and Centauri are still classes in `server.js` (`legacyRoom`). GOLAD's rules are already in
`games/golad/rules.js` and simulated like any other game.

---

## A solo game

A game one person plays on one page (Hollywood is the first) needs no room, seats or teams, but it still belongs in the admin so that
everything is reached the same way. Declare it with `kind: 'solo'` in `games/<id>/game.js` (the folder has no leading underscore):

```js
defineGame({ key: 'MyGame', roomType: 'mygame', kind: 'solo', launch: 'mygame/', label: ..., description: ..., maxPlayers: 1, teamSupport: false,
  fields: [ { key: 'lives', type: 'number', label: 'Lives', default: 3, min: 1, max: 9 }, ... ],   // standard fields only
  routes: [ { use: '/mygame', dir: 'games/mygame' } ],                                             // /mygame redirects to /mygame/ (index.html)
  admin: { option: 'MyGame', status: 'live', panel: 'auto' },
  test: { players: 1, create: { lives: 5 }, patch: { lives: 2 } } });
```

What the platform does: the admin lists it in the create dropdown (the button says **Open**), builds its settings panel from `fields`, and shows a
**link** that follows every change. It is not in the join list or the lobby (those are for rooms) and has no `rules`, `room`, `shell`, `joinPath`,
`kick` or `assignTeam`. The platform builds `joinPath` itself: `launch` joined to wherever the admin is served (`/mygame/` beside the admin on
`:2567`, `/game/mygame/` behind the gateway), plus one URL parameter per field key for every setting that differs from its default.

What the page must do (the contract `test/solo.mjs` proves, for every setting at and beyond its limits):
1. Read each setting from the query string by its field key; a missing or unusable value means the field's `default`, a number is rounded if the
   field is whole and clamped to `min`..`max`, a checkbox is `true` or `false`, a select must be one of its options (all as `GameDef.coerce`).
2. Expose `window.craetioSettings = () => ({ <field key>: <the value in force>, ... })`, reading what the game really runs with, not what was asked.
3. Load from its folder with relative paths (`assets/x.png`, `engine.js`), so it works at `/mygame/` and at `/game/mygame/`.

A solo game can become a room game later: add `rules` or `room`, remove `kind` and `launch`, add `shell` and `joinPath`; its fields stay as they are.

---

## The checks, and what each one is for

`npm run check` (about a minute; it starts its own servers on free ports, so it never collides with a server you or another session already has on :2567 / :3000). `-- --quick`: only the parts needing no server. `-- --full`: also the older
browser suites (smoke, lobby end-to-end).

| Command | Proves |
|---|---|
| `node test/wiring.mjs` | every file that must agree about a game does (W-codes; each says where and how to fix) |
| `node test/wiring.selftest.mjs` | the wiring check really fails when each rule is broken |
| `node test/rules.mjs [id]` | thousands of seeded games obey the rules, across your settings |
| `node test/sim.test.mjs` | the simulator really fails on 18 kinds of broken rules |
| `node test/rooms.mjs [id]` | every room keeps the platform's promises (P-numbers), with real clients and an admin; for rules games, a whole game over sockets, replayed from its seed |
| `node test/browser.mjs` | the admin panel, room creation, and the player page, in real browsers through the gateway |
| `node test/solo.mjs [id]` | every solo game: its page loads cleanly, honours the link the admin builds (each setting at and beyond its limits), and the admin's dropdown, **Open** button, panel and live link lead to a page in exactly that state |
| `node test/teams.test.mjs`, `roster.test.mjs`, `gamedef.test.mjs`, `golad.test.mjs` | the libraries, and GOLAD's rules against the code they replaced |

`test/rooms.mjs` has a `KNOWN` table for a promise a game does not keep yet: it never fails the run, but goes red the
moment the promise starts to hold, so the list cannot go stale. It is empty today.

**Honest limits.** These checks prove the listed properties for the games and settings they play; they cannot prove
that no bug exists. What they cannot see: the game pages of Constellation, GOLAD, Centauri and C4D (their
rules run in the client or in Godot; only their rooms and, for GOLAD, rules are covered; Geobridge's room owns its rules and
`test/geobridge.mjs` plays whole games against it with bots, and `test/geobridge_client.mjs` runs its React page in browsers when
`game/geobridge/build` is there - build it with `node tools/geobridge-build.mjs`), real-network conditions,
and anything a player can do that no scenario tries. When you find a bug, add the case to the suite that would have caught it.

## Where things live (and the subtree)

`game/` is shipped to the server as its own repo (`git subtree push --prefix=game ...`), so **everything the server
`require`s lives inside `game/`** (`game/lib`, `game/games`). `tools/` and `test/` live at the repo root and are not shipped.
`game/c4d` is a submodule and `game/geobridge/build` a build output: absent in some checkouts, which the wiring check
reports as a warning, not a failure.

Through the gateway, players reach a game at `/play/<page>/<roomId>` (the gateway strips `/play`). The admin's
"Join Game" link is `joinPath`'s URL. Build it with `GameDef.playUrl('/<page>/' + roomId)`: on the game server's own port (`:2567`) that is the
page itself, and behind the gateway (the admin at `/game/...`) it is the same page under `/play`, because the gateway forwards just `/game/*`
(with `/game` stripped) and `/play/*` (passed through whole). A bare `/<page>/<id>` at the gateway's root reaches nothing.
