// What a game manifest (games/<id>/game.js) must contain, and what to do with one.
//
// Loads in Node (require) and in the browser (<script src="lib/game-def.js">, global `GameDef`).
// The server, the admin page and the tests all validate with this same code, so a manifest
// that loads on the server is a manifest the admin page can read.
//
// A manifest is one call:   defineGame({ key, roomType, label, ... })
// Every problem found is reported at once, each naming the field and what to do about it.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GameDef = factory();
})(typeof self !== 'undefined' ? self : this, function () {

  const STANDARD_FIELDS = ['number', 'text', 'url', 'checkbox', 'select'];
  // Rendered by hand-written admin panels only; carry no default we could check.
  const CUSTOM_FIELDS = ['map', 'multipliers', 'ai-bots'];
  const HEADERS = ['coep', 'godot'];
  const STATUSES = ['live', 'soon', 'hidden'];
  // 'room' (the default): people play together in a server room. 'solo': one person, one page, no room; the admin
  // edits its settings and hands out a link that carries them (see `launch`).
  const KINDS = ['room', 'solo'];
  const KNOWN_KEYS = ['key', 'roomType', 'kind', 'launch', 'label', 'description', 'maxPlayers', 'teamSupport', 'teamsVia', 'fields', 'botContext',
    'joinPath', 'rules', 'room', 'legacyRoom', 'filterBy', 'routes', 'shell', 'admin', 'test'];
  const URL_KEY = /^[a-zA-Z][a-zA-Z0-9]*$/;                // a solo game's field keys are URL parameters

  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const isStr = v => typeof v === 'string' && v.length > 0;
  const isInt = v => Number.isInteger(v);

  // ── validation ───────────────────────────────────────────────────────────────
  function problems(def) {
    const out = [];
    const bad = (field, what, fix) => out.push(`${field}: ${what}${fix ? ' - ' + fix : ''}`);
    if (!isObj(def)) return ['the manifest is not an object - pass an object literal to defineGame({ ... })'];

    for (const k of Object.keys(def)) if (!KNOWN_KEYS.includes(k)) bad(k, 'unknown key', `known keys: ${KNOWN_KEYS.join(', ')} (typo?)`);

    if (!isStr(def.key)) bad('key', 'must be a non-empty string', "the name the admin dropdown and the room metadata use, e.g. 'MyGame'");
    if (!isStr(def.roomType) || !/^[a-z][a-z0-9]*$/.test(def.roomType)) bad('roomType', 'must be lowercase letters and digits, starting with a letter', "e.g. 'mygame' - it is also the folder name and the Colyseus room name");
    if (!isStr(def.label)) bad('label', 'must be a non-empty string', 'shown in lists');
    if (!isStr(def.description)) bad('description', 'must be a non-empty string', 'one line shown under the label');
    if (def.kind !== undefined && !KINDS.includes(def.kind)) bad('kind', `"${def.kind}" is not a kind of game`, `use one of: ${KINDS.join(', ')} (leave it out for a game people play together in a room)`);
    const solo = def.kind === 'solo';
    if (!isInt(def.maxPlayers) || def.maxPlayers < 1 || def.maxPlayers > 64) bad('maxPlayers', 'must be a whole number from 1 to 64');
    else if (solo && def.maxPlayers !== 1) bad('maxPlayers', 'a solo game has one player', 'set maxPlayers: 1');
    if (typeof def.teamSupport !== 'boolean') bad('teamSupport', 'must be true or false', 'true = the admin\'s team manager and team colours apply');
    else if (solo && def.teamSupport) bad('teamSupport', 'a solo game has no teams for the admin to manage', 'set teamSupport: false');
    if (def.teamSupport === true && !['room', 'url'].includes(def.teamsVia)) bad('teamsVia', "must be 'room' or 'url' when teamSupport is true", "'room' = the room stores config.teamColors; 'url' = the colours travel in joinPath's URL only");
    if (def.teamSupport === false && def.teamsVia !== undefined) bad('teamsVia', 'must be left out when teamSupport is false');

    // fields
    if (!Array.isArray(def.fields)) bad('fields', 'must be an array (it may be empty)');
    else {
      const seen = new Set();
      def.fields.forEach((f, i) => {
        const at = `fields[${i}]${isObj(f) && f.key ? ' (' + f.key + ')' : ''}`;
        if (!isObj(f)) return bad(at, 'must be an object');
        if (!isStr(f.key)) return bad(at + '.key', 'must be a non-empty string');
        if (seen.has(f.key)) bad(at + '.key', 'is used twice');
        seen.add(f.key);
        if (![...STANDARD_FIELDS, ...CUSTOM_FIELDS].includes(f.type)) return bad(at + '.type', `"${f.type}" is not a field type`, `use one of: ${[...STANDARD_FIELDS, ...CUSTOM_FIELDS].join(', ')}`);
        if (solo && !URL_KEY.test(f.key)) bad(at + '.key', 'a solo game\'s settings travel in the URL, so the key must be letters and digits, starting with a letter');
        if (solo && !STANDARD_FIELDS.includes(f.type)) return bad(at + '.type', `"${f.type}" needs a hand-written admin panel, which a solo game does not have`, `use one of: ${STANDARD_FIELDS.join(', ')}`);
        if (!STANDARD_FIELDS.includes(f.type)) return;
        if (!isStr(f.label)) bad(at + '.label', 'is required');
        if (f.default === undefined) bad(at + '.default', 'is required');
        if (f.type === 'number') {
          if (typeof f.min !== 'number' || typeof f.max !== 'number' || f.min > f.max) bad(at, 'a number field needs min and max, with min <= max');
          else if (typeof f.default !== 'number' || f.default < f.min || f.default > f.max) bad(at + '.default', `must be a number between ${f.min} and ${f.max}`);
        } else if (f.type === 'checkbox') {
          if (typeof f.default !== 'boolean') bad(at + '.default', 'must be true or false');
        } else if (f.type === 'select') {
          if (!Array.isArray(f.options) || !f.options.length || !f.options.every(o => isObj(o) && o.value !== undefined && isStr(o.label))) bad(at + '.options', 'must be a non-empty array of { value, label }');
          else if (!f.options.some(o => o.value === f.default)) bad(at + '.default', `must be one of the option values: ${f.options.map(o => o.value).join(', ')}`);
        } else if (typeof f.default !== 'string') bad(at + '.default', 'must be a string');
      });
    }

    if (def.botContext !== null && !(isObj(def.botContext) && Array.isArray(def.botContext.types))) bad('botContext', 'must be null, or { types: [...] }');
    if (solo) {
      if (Object.keys(def).includes('joinPath')) bad('joinPath', 'a solo game does not write one: the platform builds the link from launch and the settings', 'remove joinPath, and give launch');
      if (!isStr(def.launch) || def.launch.startsWith('/') || def.launch.includes('..') || /^[a-z]+:/i.test(def.launch)) bad('launch', 'must be the game page\'s address relative to the admin page, e.g. "mygame/"', 'it is joined to wherever the admin is served, so it works on :2567 and behind the gateway alike');
    } else {
      if (def.launch !== undefined) bad('launch', 'only a solo game has one', "set kind: 'solo', or remove launch");
      if (typeof def.joinPath !== 'function') bad('joinPath', 'must be a function (roomId, cfg, runtime) => url string');
    }

    // server side
    const hasRules = def.rules !== undefined, hasRoom = def.room !== undefined, hasLegacy = def.legacyRoom !== undefined;
    if (solo) {
      for (const k of ['rules', 'room', 'legacyRoom', 'filterBy']) if (def[k] !== undefined) bad(k, 'a solo game has no room', 'remove it');
    } else if (!hasRules && !hasRoom && !hasLegacy) bad('rules', 'say how the server runs this game: rules: "./rules.js" (pure rules - the platform provides the room), room: "./room.js" (your own room class) or legacyRoom: "ClassName"');
    if (hasRoom && hasLegacy) bad('room', 'give room or legacyRoom, not both');
    if (hasRules && !/^\.\/[\w.-]+\.js$/.test(def.rules)) bad('rules', 'must look like "./rules.js"');
    if (hasRoom && !/^\.\/[\w.-]+\.js$/.test(def.room)) bad('room', 'must look like "./room.js"');
    if (hasLegacy && !isStr(def.legacyRoom)) bad('legacyRoom', 'must be a class name');
    if (def.filterBy !== undefined && !(Array.isArray(def.filterBy) && def.filterBy.every(isStr))) bad('filterBy', 'must be an array of metadata keys');

    if (!Array.isArray(def.routes) || !def.routes.length) bad('routes', "needs at least one entry - without a route there is no page for players to open", "e.g. { get: '/mygame/:roomId', file: 'mygame/index.html' }");
    else def.routes.forEach((r, i) => {
      const at = `routes[${i}]`;
      if (!isObj(r)) return bad(at, 'must be an object');
      const kinds = ['use', 'get'].filter(k => r[k] !== undefined);
      if (kinds.length !== 1) return bad(at, "needs exactly one of use (a folder to serve) or get (one page)");
      const k = kinds[0];
      if (typeof r[k] !== 'string' || !r[k].startsWith('/')) bad(`${at}.${k}`, 'must be a URL path starting with /');
      if (k === 'use' && !isStr(r.dir)) bad(`${at}.dir`, 'is required with use: the folder to serve, relative to game/');
      if (k === 'get' && !isStr(r.file)) bad(`${at}.file`, 'is required with get: the file to send, relative to game/');
      if (r.headers !== undefined && !HEADERS.includes(r.headers)) bad(`${at}.headers`, `"${r.headers}" is not known`, `use one of: ${HEADERS.join(', ')}`);
      for (const extra of Object.keys(r)) if (!['use', 'get', 'dir', 'file', 'headers'].includes(extra)) bad(`${at}.${extra}`, 'unknown key');
    });

    // shell (index.html lobby)
    if (solo) { if (def.shell !== undefined) bad('shell', 'a solo game is not in the join list or the lobby, which are for rooms', 'remove shell'); }
    else if (!isObj(def.shell)) bad('shell', 'must be { label, page, order }');
    else {
      if (!isStr(def.shell.label)) bad('shell.label', 'must be a non-empty string', 'the short name the join list shows');
      if (!(def.shell.page === null || isStr(def.shell.page))) bad('shell.page', 'must be a string, or null if the lobby has no page for this game yet', 'it is the folder after /play/ that the lobby loads');
      if (!isInt(def.shell.order)) bad('shell.order', 'must be a whole number: the position in the join list');
    }

    // admin.html
    if (!isObj(def.admin)) bad('admin', 'must be { option, status, panel }');
    else {
      if (!isStr(def.admin.option)) bad('admin.option', 'must be a non-empty string', 'the text in the create dropdown');
      if (!STATUSES.includes(def.admin.status)) bad('admin.status', `must be one of: ${STATUSES.join(', ')}`, "'soon' shows it greyed out");
      if (!isStr(def.admin.panel)) bad('admin.panel', "must be 'auto' (built from fields) or the id of a hand-written panel in admin.html");
      for (const k of ['kick', 'assignTeam']) if (def.admin[k] !== undefined && typeof def.admin[k] !== 'boolean') bad(`admin.${k}`, 'must be true or false');
      if (def.admin.statusEl !== undefined && !isStr(def.admin.statusEl)) bad('admin.statusEl', 'must be an element id');
      if (def.admin.panel === 'auto' && Array.isArray(def.fields) && !def.fields.length) bad('admin.panel', "'auto' builds the panel from fields, and fields is empty");
      if (solo && def.admin.panel !== 'auto') bad('admin.panel', "a solo game's panel is built from its fields", "use 'auto'");
      if (solo) for (const k of ['kick', 'assignTeam']) if (def.admin[k]) bad(`admin.${k}`, 'a solo game has no players to manage', 'leave it out or set false');
      for (const k of Object.keys(def.admin)) if (!['option', 'status', 'panel', 'statusEl', 'kick', 'assignTeam'].includes(k)) bad(`admin.${k}`, 'unknown key');
    }

    // how the tests drive it
    if (!isObj(def.test)) bad('test', 'must be { players, create, patch }');
    else {
      if (solo && def.test.players !== 1) bad('test.players', 'a solo game is driven by one player', 'set players: 1');
      else if (!isInt(def.test.players) || def.test.players < 1 || def.test.players > (isInt(def.maxPlayers) ? def.maxPlayers : 64)) bad('test.players', 'must be a whole number from 1 to maxPlayers: how many players the conformance run seats');
      if (!isObj(def.test.create)) bad('test.create', 'must be an object of extra create options (may be empty)');
      if (!isObj(def.test.patch) || !Object.keys(def.test.patch).length) bad('test.patch', 'must be a non-empty settings change the tests send as admin and expect to see applied');
      for (const k of Object.keys(def.test)) if (!['players', 'create', 'patch'].includes(k)) bad(`test.${k}`, 'unknown key');
    }
    return out;
  }

  function validate(def, where) {
    const list = problems(def);
    if (list.length) {
      const name = isObj(def) && def.key ? ` "${def.key}"` : '';
      throw new Error(`Game${name}${where ? ' (' + where + ')' : ''} is not valid - ${list.length} problem${list.length > 1 ? 's' : ''}:\n  - ${list.join('\n  - ')}`);
    }
    return def;
  }

  // A registry plus the defineGame that fills it. Catches a duplicate key or room type.
  function collector(registry, where) {
    return function defineGame(def) {
      validate(def, typeof where === 'function' ? where() : where);
      if (registry[def.key]) throw new Error(`Game "${def.key}" is defined twice`);
      const other = Object.values(registry).find(g => g.roomType === def.roomType);
      if (other) throw new Error(`Games "${other.key}" and "${def.key}" both use roomType "${def.roomType}" - a room type belongs to one game`);
      if (def.kind === 'solo') Object.defineProperty(def, 'joinPath', { enumerable: false, configurable: true,          // the platform builds a solo game's link (not enumerable: the manifest itself never wrote one)
        value: (_roomId, cfg, base) => launchUrl(def, cfg, typeof base === 'string' ? base : undefined) });
      registry[def.key] = def;
      return def;
    };
  }

  // ── a solo game's link ───────────────────────────────────────────────────────
  // The settings that differ from the defaults, as a query string: one parameter per declared field, named by its key.
  // The game page reads them back with the same defaults and the same clamping (test/solo.mjs proves it does).
  function query(def, cfg) {
    const out = [];
    for (const f of def.fields) {
      if (!cfg || cfg[f.key] === undefined) continue;
      const v = coerce(f, cfg[f.key]);
      if (v !== undefined && v !== f.default) out.push(encodeURIComponent(f.key) + '=' + encodeURIComponent(String(v)));
    }
    return out.join('&');
  }
  // The page's address: `launch` is relative to the admin page, so the same manifest works on the game server's own
  // port (admin at /admin -> /mygame/) and behind the gateway (admin at /game/admin -> /game/mygame/).
  function launchUrl(def, cfg, base) {
    const href = base || (typeof location !== 'undefined' && location.href) || 'http://localhost:2567/admin';
    const q = query(def, cfg);
    return new URL(def.launch + (q ? '?' + q : ''), href).href;
  }

  // ── a room game's link ───────────────────────────────────────────────────────
  // `path` is the page as the game server serves it ('/game/<room>'). On the game server's own port that is the address.
  // Behind the gateway (the admin at '/game/...') a bare '/game/<room>' reaches the game server with '/game' stripped, which
  // nothing serves; '/play' is the gateway's mount that passes the path through whole, so the player page is under it.
  function playUrl(path, base) {
    const at = new URL(base || (typeof location !== 'undefined' && location.href) || 'http://localhost:2567/admin');
    return at.origin + (/^\/game(\/|$)/.test(at.pathname) ? '/play' : '') + path;
  }

  // ── settings ─────────────────────────────────────────────────────────────────
  // The value for one declared field, made valid; undefined when `value` cannot be made valid.
  function coerce(field, value) {
    switch (field.type) {
      case 'number': {
        const n = typeof value === 'number' ? value : (typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN);
        if (!Number.isFinite(n)) return undefined;
        const whole = [field.min, field.max, field.default].every(Number.isInteger);   // a whole-number field stays whole
        return Math.min(field.max, Math.max(field.min, whole ? Math.round(n) : n));
      }
      case 'checkbox': return typeof value === 'boolean' ? value : (value === 'true' ? true : value === 'false' ? false : undefined);
      case 'select':   return field.options.some(o => o.value === value) ? value : undefined;
      case 'text': case 'url': return typeof value === 'string' ? value : undefined;
      default: return value;                 // map / multipliers / ai-bots: the room owns these
    }
  }

  // Starting settings: every declared field, from options when valid, else its default.
  function configFrom(def, options) {
    const out = {};
    for (const f of def.fields) {
      const v = options && options[f.key] !== undefined ? coerce(f, options[f.key]) : undefined;
      out[f.key] = v !== undefined ? v : f.default;
    }
    return out;
  }

  // Apply a settings change to `config`: only declared fields, only valid values. Returns the keys changed.
  function applyFields(def, config, patch) {
    const changed = [];
    for (const f of def.fields) {
      if (!patch || patch[f.key] === undefined) continue;
      const v = coerce(f, patch[f.key]);
      if (v !== undefined && JSON.stringify(config[f.key]) !== JSON.stringify(v)) { config[f.key] = v; changed.push(f.key); }
    }
    return changed;
  }

  return { problems, validate, collector, coerce, configFrom, applyFields, query, launchUrl, playUrl, STANDARD_FIELDS, CUSTOM_FIELDS, HEADERS, STATUSES, KINDS };
});
