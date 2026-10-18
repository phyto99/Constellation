// RulesRoom - the room for any game whose rules are a pure rules.js (see lib/sim.js for the contract).
//
// A game that declares  rules: './rules.js'  in its manifest needs no room.js at all: the platform
// runs it with this class. It gives the game, with nothing to write:
//   - seats and teams      newcomers go to the emptiest team; the admin can move them (assign_team)
//   - team colours         config.teamColors, shown in the room list and sent to every client
//   - settings             the manifest's fields, validated and clamped; locked once the game starts
//   - turns                only the team whose turn it is may move; a refused move gets a reason back
//   - the admin            start_game, kick_player, set_private, force_dispose, a live player list
//   - a replayable game    the seed and every move are kept and sent at the end
//
// Messages to a client:
//   room_info      { config, team, teamColors, phase, sessionId }     on join
//   state_update   { gs, phase, turn, team, seq, lastMove }           after every change (gs = rules.view)
//   move_rejected  { reason }                                         when a move is refused
//   game_started   { config, seed }                                   when the admin starts
//   game_over      { result, seed, moves }                            at the end; replay it with lib/sim.js
//   team_update    { team }                                           when the admin moves you
// Messages from a client:
//   move           { move }                                           one of rules.legalMoves(gs)
//   request_state                                                     resend room_info and state_update
//
// Limitations, deliberately simple: a player who refreshes comes back as a new player on the emptiest
// team, and a team whose players all left waits for someone to join it (the admin can delete the room).
const { BaseGameRoom } = require('./base-game-room');
const GameDef = require('./game-def');
const Teams = require('./teams');
const TeamRoster = require('./team-roster');
const { rngFrom } = require('./sim');

class RulesRoom extends BaseGameRoom {
    // Set by lib/games.js: this.constructor.game (the manifest) and this.constructor.rules (the module).
    get game()  { return this.constructor.game; }
    get rules() { return this.constructor.rules; }

    // ── the admin's view ─────────────────────────────────────────────────────
    getConfig() { return this.config; }
    getPhase()  { return this.phase; }
    getPlayers() {
        return this.clients.filter(c => c.userData).map(c => ({
            id: c.sessionId, sessionId: c.sessionId, name: c.userData.name, avatarUrl: c.userData.avatarUrl,
            team: this.roster.teamOf(c.sessionId),
        }));
    }

    _teamCount() {
        const r = this.rules;
        const wanted = Number.isInteger(this.config.teamCount) ? this.config.teamCount : (r.minTeams || 2);
        return Math.max(r.minTeams || 1, Math.min(r.maxTeams || wanted, wanted));
    }
    // One colour per team: the ones given first, then defaults for any team left without.
    _coloursFor(list) {
        const out = Teams.normalizeList(list);
        for (let i = out.length; i < this._teamCount(); i++) out.push({ ...Teams.DEFAULTS[i % Teams.DEFAULTS.length] });
        return out;
    }
    _refreshMeta() {
        this.setMetadata({
            ...this.metadata,
            name: this.config.name, type: this.game.key, gameState: this.phase,
            createdAt: this.metadata?.createdAt || new Date().toISOString(),
            maxPlayers: this.maxClients, clients: this.clients.length,
            discordInstanceId: this.discordInstanceId, isPrivate: this.isPrivate, isLocked: !!this.creatorSecret,
            players: this.getColoredPlayers(),
        });
    }
    // Everything the admin panel and the room list show comes from here.
    _publish(extra) {
        this._refreshMeta();
        this._publishAdminUpdate();
        if (extra && this.presence) this.presence.publish('admin_update', { roomId: this.roomId, ...extra });
    }

    // ── settings ─────────────────────────────────────────────────────────────
    applySettings(s) {
        if (typeof s.name === 'string' && s.name.trim()) this.config.name = s.name.trim().slice(0, 50);
        if (this.phase === 'waiting') {
            GameDef.applyFields(this.game, this.config, s);
            if (this.game.fields.some(f => f.key === 'teamCount')) this.roster.resize(this._teamCount());
        }
        if (s.teamColors !== undefined && Teams.normalizeList(s.teamColors).length) this.config.teamColors = this._coloursFor(s.teamColors);
        else this.config.teamColors = this._coloursFor(this.config.teamColors);     // a change of team count may need more
        this._refreshMeta();
    }

    // ── lifecycle ────────────────────────────────────────────────────────────
    onCreate(options) {
        super.onCreate(options);
        this.autoDispose = false;                      // rooms live until the admin deletes them
        this.maxClients = Math.min(options.maxPlayers || this.game.maxPlayers, this.game.maxPlayers);
        this.discordInstanceId = options.discordInstanceId || null;
        this.phase = 'waiting';
        this.gs = null;
        this.seed = null;
        this.moveLog = [];
        this.config = {
            name: options.name || options.roomName || `${this.game.label} ${this.roomId.substring(0, 6)}`,
            ...GameDef.configFrom(this.game, options),
            teamColors: [],
        };
        this.roster = new TeamRoster(this._teamCount());
        this.config.teamColors = this._coloursFor(options.teamColors);
        this._refreshMeta();

        this.onMessage('move', (client, data) => this._guard(client, () => this._onMove(client, data)));
        this.onMessage('request_state', client => { this._sendInfo(client); if (this.gs) this._sendState(client); });
    }

    onJoin(client, options) {
        if (options && options.isAdmin) { super.onJoin(client, options); return; }   // the admin watches; it takes no seat
        const n = this.clients.filter(c => c.userData).length + 1;
        client.userData = {
            name: String((options && options.name) || '').trim().slice(0, 24) || `Player ${n}`,
            avatarUrl: String((options && (options.avatarUrl || options.avatar)) || '').slice(0, 300),
        };
        this.roster.join(client.sessionId);
        this._sendInfo(client);
        if (this.gs) this._sendState(client);
        this._refreshMeta();
        super.onJoin(client, options);
    }

    onLeave(client, consented) {
        this.roster.leave(client.sessionId);
        this._refreshMeta();
        super.onLeave(client, consented);
    }

    // ── admin commands (already checked against the creator secret) ──────────
    onAdminCommand(msg) {
        if (msg.type === 'start_game') return this._start();
        if (msg.type === 'assign_team' && this.phase === 'waiting') {
            const target = this.clients.find(c => c.sessionId === msg.playerId);
            const team = typeof msg.teamIndex === 'string' ? parseInt(msg.teamIndex, 10) : msg.teamIndex;
            if (target && this.roster.assign(target.sessionId, team)) {
                target.send('team_update', { team });
                this._publish();
            }
        }
    }

    _start() {
        if (this.phase !== 'waiting') return;
        const teams = this._teamCount();
        const empty = [];
        for (let t = 0; t < teams; t++) if (this.roster.count(t) === 0) empty.push(t);
        if (empty.length) {
            this._publish({ error: `Cannot start: team${empty.length > 1 ? 's' : ''} ${empty.map(t => t + 1).join(', ')} ha${empty.length > 1 ? 've' : 's'} no players` });
            return;
        }
        this.seed = (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
        try {
            this.gs = this.rules.init(this.config, teams, rngFrom(this.seed));
        } catch (e) {
            console.error(`${this.game.key} ${this.roomId}: rules.init threw:`, e);
            this._publish({ error: `Cannot start: the rules failed to set up (${e.message})` });
            return;
        }
        this.phase = 'playing';
        this.moveLog = [];
        this.seq = 0;
        this.broadcast('game_started', { config: this.config, seed: this.seed });
        this._broadcastState(null);
        if (this.rules.isTerminal(this.gs)) this._finish();
        this._publish();
    }

    // ── a move ───────────────────────────────────────────────────────────────
    _guard(client, fn) {
        try { fn(); } catch (e) {
            console.error(`${this.game.key} ${this.roomId}: error handling a message:`, e);
            client.send('move_rejected', { reason: 'server error' });
        }
    }

    _onMove(client, data) {
        const reject = reason => client.send('move_rejected', { reason });
        if (this.phase === 'waiting') return reject('the game has not started');
        if (this.phase === 'finished') return reject('the game is over');
        const team = this.roster.teamOf(client.sessionId);
        if (team === null) return reject('you are not on a team');
        if (team !== this.rules.currentTeam(this.gs)) return reject('not your team\'s turn');
        let next;
        try { next = this.rules.apply(this.gs, data && data.move); } catch (e) { return reject(e && e.message ? e.message : 'illegal move'); }
        this.gs = next;
        this.moveLog.push(data.move);
        this.seq++;
        this._broadcastState({ team, move: data.move });
        if (this.rules.isTerminal(this.gs)) this._finish();
        this._publish();
    }

    _finish() {
        this.phase = 'finished';
        this.broadcast('game_over', { result: this.rules.result(this.gs), seed: this.seed, moves: this.moveLog });
    }

    // ── what clients are told ────────────────────────────────────────────────
    _sendInfo(client) {
        client.send('room_info', {
            config: this.config, team: this.roster.teamOf(client.sessionId), teamColors: this.config.teamColors,
            phase: this.phase, sessionId: client.sessionId,
        });
    }
    _sendState(client, lastMove = null) {
        const team = this.roster.teamOf(client.sessionId);
        client.send('state_update', {
            gs: this.rules.view ? this.rules.view(this.gs, team) : this.gs,
            phase: this.phase, turn: this.rules.currentTeam(this.gs), team, seq: this.seq || 0, lastMove,
        });
    }
    _broadcastState(lastMove) { for (const c of this.clients) this._sendState(c, lastMove); }
}

module.exports = { RulesRoom };
