// Who is on which team. Pure data, no Colyseus: a room owns one and asks it questions.
//
// Loads in Node (require) and in the browser (global `TeamRoster`).
//
//   const roster = new TeamRoster(3);          // 3 teams
//   roster.join('a')   -> 0                    // a newcomer goes to the team with the fewest players
//   roster.join('b')   -> 1                    //   (ties: the lowest team number)
//   roster.assign('a', 2)                      // the admin moves a player
//   roster.leave('b')
//   roster.next(0)     -> 2                    // the next team after 0 that still has a player, or null
//
// Why this exists: C4D, Constellation and Centauri each kept their own team bookkeeping, and C4D's
// counted members one way while assigning another (an admin-assigned player did not count towards
// "does this team still have anyone", so a turn could be skipped for a team that was not empty).
// One roster, one definition of "on a team".
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TeamRoster = factory();
})(typeof self !== 'undefined' ? self : this, function () {

  class TeamRoster {
    constructor(teamCount) {
      if (!Number.isInteger(teamCount) || teamCount < 1) throw new Error(`TeamRoster: teamCount must be a whole number >= 1, got ${teamCount}`);
      this.teamCount = teamCount;
      this._team = new Map();                 // id -> team index
    }

    get size() { return this._team.size; }
    has(id) { return this._team.has(id); }
    teamOf(id) { return this._team.has(id) ? this._team.get(id) : null; }
    count(team) { let n = 0; for (const t of this._team.values()) if (t === team) n++; return n; }
    members(team) { return [...this._team].filter(([, t]) => t === team).map(([id]) => id); }
    occupied() { return [...new Set(this._team.values())].sort((a, b) => a - b); }

    // Add a player to the emptiest team. Joining twice keeps the first team.
    join(id) {
      if (this._team.has(id)) return this._team.get(id);
      let best = 0, bestCount = Infinity;
      for (let t = 0; t < this.teamCount; t++) {
        const c = this.count(t);
        if (c < bestCount) { best = t; bestCount = c; }
      }
      this._team.set(id, best);
      return best;
    }

    leave(id) { return this._team.delete(id); }

    // Move a player. Returns false (and changes nothing) if the team does not exist or the player is not here.
    assign(id, team) {
      if (!this._team.has(id) || !Number.isInteger(team) || team < 0 || team >= this.teamCount) return false;
      this._team.set(id, team);
      return true;
    }

    // Change how many teams there are. Players on a removed team are moved to the emptiest remaining one.
    resize(teamCount) {
      if (!Number.isInteger(teamCount) || teamCount < 1) throw new Error(`TeamRoster.resize: teamCount must be a whole number >= 1, got ${teamCount}`);
      this.teamCount = teamCount;
      for (const [id, t] of [...this._team]) if (t >= teamCount) { this._team.delete(id); this.join(id); }
    }

    // The next team after `from` (wrapping) that has at least one player; null if nobody is on any team.
    next(from) {
      for (let step = 1; step <= this.teamCount; step++) {
        const t = (from + step) % this.teamCount;
        if (this.count(t) > 0) return t;
      }
      return null;
    }
  }

  return TeamRoster;
});
