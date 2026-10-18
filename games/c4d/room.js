// C4D - the server side of the 4D polytope territory game. It relays state between
// clients; the rules themselves run in the client (the c4d submodule).
// Moved out of server.js unchanged.
const path = require('path');
const { BaseGameRoom } = require('../../lib/base-game-room');
const { RoomState } = require('../../lib/room-state');
const Teams = require('../../lib/teams');

// ─── C4D Room ─────────────────────────────────────────────────────────────────
class C4DRoom extends BaseGameRoom {
    // ── BaseGameRoom interface ────────────────────────────────────────────────
    getPlayers() {
        return this.clients.map(c => ({
            id:        c.sessionId,
            sessionId: c.sessionId,
            name:      `Player ${(this._playerIndexMap.get(c.sessionId) ?? 0) + 1}`,
            team:      this._playerTeamMap.has(c.sessionId)
                           ? this._playerTeamMap.get(c.sessionId)
                           : (this._playerIndexMap.get(c.sessionId) ?? 0) % (this.c4dConfig.teamCount || 2),
        }));
    }
    getColoredPlayers() {
        const colors = this.c4dConfig.teamColors || [];
        return this.getPlayers().map(p => ({ name: p.name, color: Teams.toHex(colors[p.team]) }));
    }
    getConfig() { return this.c4dConfig; }
    getPhase()  { return this.c4dPhase; }
    applySettings(s) {
        if (s.teamCount     !== undefined) this.c4dConfig.teamCount     = s.teamCount;
        if (s.wMode         !== undefined) this.c4dConfig.wMode         = s.wMode;
        if (s.ownerMode     !== undefined) this.c4dConfig.ownerMode     = s.ownerMode;
        if (s.scoring       !== undefined) this.c4dConfig.scoring       = s.scoring;
        if (s.victory       !== undefined) this.c4dConfig.victory       = s.victory;
        if (s.fogOfWar      !== undefined) this.c4dConfig.fogOfWar      = s.fogOfWar;
        if (s.claimsPerTurn !== undefined) this.c4dConfig.claimsPerTurn = s.claimsPerTurn;
        if (s.rounds        !== undefined) this.c4dConfig.rounds        = s.rounds;
        if (s.teamColors    !== undefined) this.c4dConfig.teamColors    = s.teamColors;
        if (s.name          !== undefined) this.c4dConfig.name          = s.name;
        if (s.polytopePath  !== undefined && s.polytopePath !== this.c4dPolytopePath) {
            this.c4dPolytopePath = s.polytopePath;
            this.broadcast('polytope_select', { path: s.polytopePath });
        }
        this._refreshMeta();
    }

    onCreate(options) {
        super.onCreate(options); // registers force_dispose + update_settings handlers
        this.autoDispose = false;
        this.maxClients  = options.maxPlayers || 20;
        this.discordInstanceId = options.discordInstanceId || null;

        const state = new RoomState();
        state.gameState = 'waiting';
        this.setState(state);

        this.c4dConfig = {
            name:          options.name || options.roomName || `C4D ${this.roomId.substring(0, 6)}`,
            gameType:      'C4D',
            teamCount:     options.teamCount     || 2,
            wMode:         options.wMode         || 'oscillate',
            ownerMode:     options.ownerMode     || 'permanent',
            scoring:       options.scoring       || [1, 3, 9, 27],
            victory:       options.victory       || 'last-plane',
            fogOfWar:      options.fogOfWar      || false,
            claimsPerTurn: options.claimsPerTurn || 1,
            rounds:        options.rounds        !== undefined ? options.rounds : 5,
            teamColors:    options.teamColors    || [],
        };

        this.c4dGS            = null;
        this.c4dPhase         = 'waiting';
        this.c4dPolytopePath  = null;
        this._playerIndexMap  = new Map(); // sessionId → join-order index
        this._playerTeamMap   = new Map(); // sessionId → explicit teamIndex (admin-assigned)
        this._nextPlayerIndex = 0;

        this._refreshMeta();

        // C4D-specific presence messages (start_game, assign_team)
        if (this.presence) {
            this.presence.subscribe(`room_${this.roomId}`, (msg) => {
                if (this.creatorSecret && msg?.creatorSecret !== this.creatorSecret) return;
                if (msg?.type === 'start_game' && this.c4dPhase !== 'playing') {
                    this.c4dPhase = 'playing';
                    state.gameState = 'playing';
                    if (msg.gs) {
                        // Cap teamCount to actual connected players to avoid ghost teams
                        const actualPlayers = this.clients.length;
                        const cap = Math.max(1, Math.min(msg.gs.rules?.teamCount || 2, actualPlayers));
                        if (cap !== (msg.gs.rules?.teamCount || 2)) {
                            this.c4dGS = { ...msg.gs, rules: { ...msg.gs.rules, teamCount: cap } };
                            this.c4dConfig = { ...this.c4dConfig, teamCount: cap };
                        } else {
                            this.c4dGS = msg.gs;
                        }
                    }
                    if (msg.polytopePath) this.c4dPolytopePath = msg.polytopePath;
                    this.broadcast('game_started', {
                        config:       this.c4dConfig,
                        gs:           this.c4dGS,
                        polytopePath: this.c4dPolytopePath,
                    });
                    this._refreshMeta();
                    this._publishAdminUpdate();
                } else if (msg?.type === 'assign_team') {
                    // Admin re-assigned a player to a different team
                    const target = this.clients.find(c => c.sessionId === msg.playerId);
                    if (target && msg.teamIndex !== undefined) {
                        this._playerTeamMap.set(msg.playerId, msg.teamIndex);
                        target.send('team_update', { teamIndex: msg.teamIndex });
                        this._publishAdminUpdate();
                    }
                }
            });
        }

        this.onMessage('w_update', (client, data) => {
            if (typeof data.w === 'number') {
                this.broadcast('w_update', { w: data.w }, { except: client });
            }
        });

        this.onMessage('state_sync', (client, data) => {
            if (!data.gs) return;
            const rawGS = data.gs;
            this.c4dGS = this._skipEmptyTeams(rawGS);
            if (data.phase) { this.c4dPhase = data.phase; state.gameState = data.phase; this._refreshMeta(); }
            this.broadcast('state_update', { gs: this.c4dGS, phase: this.c4dPhase }, { except: client });
            // Notify sender too if a team was skipped so their local GS stays in sync
            if (this.c4dGS !== rawGS) {
                client.send('state_update', { gs: this.c4dGS, phase: this.c4dPhase });
            }
        });

        this.onMessage('request_state', (client) => {
            const playerIndex = this._playerIndexMap.get(client.sessionId) ?? 0;
            client.send('game_config', { config: this.c4dConfig, playerIndex, sessionId: client.sessionId });
            if (this.c4dPolytopePath) client.send('polytope_select', { path: this.c4dPolytopePath });
            if (this.c4dGS) client.send('state_update', { gs: this.c4dGS, phase: this.c4dPhase });
        });
    }

    onJoin(client, options) {
        const playerIndex = this._nextPlayerIndex++;
        this._playerIndexMap.set(client.sessionId, playerIndex);
        const assignedTeam = this._playerTeamMap.get(client.sessionId);
        client.send('game_config', {
            config:      this.c4dConfig,
            playerIndex: assignedTeam !== undefined ? assignedTeam : playerIndex,
            sessionId:   client.sessionId,
        });
        if (this.c4dPolytopePath) client.send('polytope_select', { path: this.c4dPolytopePath });
        if (this.c4dGS) client.send('state_update', { gs: this.c4dGS, phase: this.c4dPhase });
        this._refreshMeta();
        super.onJoin(client, options); // publishes admin_update
    }

    onLeave(client, consented) {
        const playerIndex = this._playerIndexMap.get(client.sessionId);
        this._playerIndexMap.delete(client.sessionId);

        // If a game is running and the departed player's team is now the active team with no
        // remaining players, skip to the next occupied team and broadcast the updated state.
        if (this.c4dGS && this.c4dPhase === 'playing' && playerIndex !== undefined) {
            const skipped = this._skipEmptyTeams(this.c4dGS);
            if (skipped !== this.c4dGS) {
                this.c4dGS = skipped;
                this.broadcast('state_update', { gs: this.c4dGS, phase: this.c4dPhase });
            }
        }

        this._refreshMeta();
        super.onLeave(client, consented); // publishes admin_update
    }

    _teamPlayerCount(teamIdx) {
        const teamCount = this.c4dGS?.rules?.teamCount || 2;
        let n = 0;
        for (const pi of this._playerIndexMap.values()) {
            if (pi % teamCount === teamIdx) n++;
        }
        return n;
    }

    _skipEmptyTeams(gs) {
        if (!gs || this.c4dPhase !== 'playing') return gs;
        const teamCount = gs.rules?.teamCount || 2;
        let active = gs.activeTeam;
        for (let checked = 0; checked < teamCount; checked++) {
            if (this._teamPlayerCount(active) > 0) break;
            active = (active + 1) % teamCount;
            if (checked === teamCount - 1) return gs; // all teams empty — don't modify
        }
        if (active === gs.activeTeam) return gs; // no skip needed
        return { ...gs, activeTeam: active, claimsThisTurn: 0, phase: 'claim', turn: (gs.turn || 0) + 1 };
    }

    _refreshMeta() {
        this.setMetadata({
            name:       this.c4dConfig.name,
            type:       'C4D',
            gameState:  this.c4dPhase,
            createdAt:  this.metadata?.createdAt || new Date().toISOString(),
            maxPlayers: this.maxClients,
            clients:    this.clients.length,
            discordInstanceId: this.discordInstanceId,
            isPrivate:  this.isPrivate,
            isLocked:   !!this.creatorSecret,
            players:    this.getColoredPlayers(),
        });
    }
}

module.exports = C4DRoom;
