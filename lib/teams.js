// Team colours - the one place that knows every shape a team colour travels in.
//
// Loads in Node (require) and in the browser (<script src="lib/teams.js">, global `Teams`).
// It lives inside game/ because game/ ships to the server as its own repo.
//
// A team colour reaches a game in a handful of shapes. Before this module each
// consumer hand-built or hand-parsed its own:
//
//   wire entry   { color: 0xRRGGBB, name: 'dark green', displayName: 'Dark green', channelName: '' }
//                what a room stores in config.teamColors and clients receive
//   palette item { rgb: [r,g,b], name: 'Red' }          the admin's colour picker
//   join entry   { color: 0xRRGGBB, rgb: [r,g,b] }      handed to joinPath()
//   hex string   '#rrggbb'                              room-list metadata, avatar rings
//   url params   tc1=rrggbb&tc2=...                     Geobridge's join URL
//
// RULE: nothing outside this file packs or unpacks a colour with shifts
// (`<< 16`, `>> 8`). test/wiring.mjs enforces that (W19).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Teams = factory();
})(typeof self !== 'undefined' ? self : this, function () {

  const isByte = v => Number.isInteger(v) && v >= 0 && v <= 255;
  const isRgb = a => Array.isArray(a) && a.length === 3 && a.every(isByte);
  const unpack = n => [(n >> 16) & 255, (n >> 8) & 255, n & 255];

  // Any colour-ish thing -> [r,g,b], or null when it is not a valid colour.
  // Accepts: a wire/join entry (numeric `color`, or `rgb`), a bare [r,g,b],
  // or an entry whose `color` is '#rrggbb' / '0xrrggbb' / 'rrggbb'.
  function toRgb(entry) {
    if (entry == null) return null;
    if (isRgb(entry)) return entry.slice();
    const c = entry.color;
    if (typeof c === 'number' && Number.isInteger(c) && c >= 0 && c <= 0xffffff) return unpack(c);
    if (isRgb(entry.rgb)) return entry.rgb.slice();
    if (typeof c === 'string') {
      const m = /^(?:#|0x)?([0-9a-f]{6})$/i.exec(c.trim());
      if (m) return unpack(parseInt(m[1], 16));
    }
    return null;
  }

  function toInt(entry) {
    const rgb = toRgb(entry);
    return rgb ? (rgb[0] << 16) | (rgb[1] << 8) | rgb[2] : null;
  }

  function toHex(entry) {
    const rgb = toRgb(entry);
    return rgb ? '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join('') : null;
  }

  // 'dark green' -> 'Dark green'. First letter only: that is what the admin has
  // always sent as displayName, and clients show it as is.
  const capitalize = s => String(s).charAt(0).toUpperCase() + String(s).slice(1);

  // Which fields each game's wire entry carries. A field a game never read is
  // never sent to it (the Godot Centauri client parses these strictly).
  const SHAPES = {
    constellation: ['color', 'name', 'displayName', 'channelName'],
    centauri:      ['color', 'name'],
    c4d:           ['color', 'name', 'displayName'],
    join:          ['color', 'rgb'],
  };

  // Admin palette -> wire entries. palette item: { rgb:[r,g,b], name }.
  //   shape         a key of SHAPES, or an array of field names
  //   count         keep only the first N teams
  //   channelNames  per-team voice-channel names, for shapes that carry channelName
  function fromPalette(palette, { shape = 'constellation', count, channelNames = [] } = {}) {
    const fields = Array.isArray(shape) ? shape : SHAPES[shape];
    if (!fields) throw new Error(`Teams.fromPalette: unknown shape "${shape}" (known: ${Object.keys(SHAPES).join(', ')})`);
    return palette.slice(0, count === undefined ? palette.length : count).map((tc, i) => {
      if (!isRgb(tc.rgb)) throw new Error(`Teams.fromPalette: team ${i} has no valid rgb: ${JSON.stringify(tc.rgb)}`);
      const make = {
        color:       () => toInt(tc),
        rgb:         () => tc.rgb,
        name:        () => String(tc.name).toLowerCase(),
        displayName: () => capitalize(tc.name),
        channelName: () => channelNames[i] || '',
      };
      const out = {};
      for (const f of fields) out[f] = make[f]();
      return out;
    });
  }

  // Whatever a client or admin sent -> clean wire entries. Entries that are not
  // colours are dropped. { color, name, displayName } is rebuilt from what is valid.
  function normalizeList(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    list.forEach((e, i) => {
      const color = toInt(e);
      if (color === null) return;
      const name = (e && typeof e.name === 'string' && e.name) || `team${i}`;
      out.push({ color, name, displayName: (e && typeof e.displayName === 'string' && e.displayName) || capitalize(name) });
    });
    return out;
  }

  // Geobridge: tc1..tcN = rrggbb, first `max` teams that have a numeric colour.
  function urlParams(list, max = 3) {
    const out = {};
    (Array.isArray(list) ? list : []).slice(0, max).forEach((tc, i) => {
      if (tc && typeof tc.color === 'number') out[`tc${i + 1}`] = tc.color.toString(16).padStart(6, '0');
    });
    return out;
  }

  // Seven distinguishable defaults for a game that was given no colours.
  const DEFAULTS = [
    { color: 0x00FFFF, name: 'cyan',       displayName: 'Cyan' },
    { color: 0xFF00FF, name: 'magenta',    displayName: 'Magenta' },
    { color: 0x00FF00, name: 'lime',       displayName: 'Lime' },
    { color: 0xFFD700, name: 'gold',       displayName: 'Gold' },
    { color: 0x0000FF, name: 'blue',       displayName: 'Blue' },
    { color: 0xFF0000, name: 'red',        displayName: 'Red' },
    { color: 0x006400, name: 'dark green', displayName: 'Dark Green' },
  ];

  return { toRgb, toInt, toHex, capitalize, SHAPES, fromPalette, normalizeList, urlParams, DEFAULTS };
});
