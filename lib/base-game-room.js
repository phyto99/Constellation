// BaseGameRoom - what every game room gets for free from the admin platform:
// force_dispose, update_settings, set_private, and the admin_update player list.
// Moved out of server.js unchanged so game modules (games/<id>/room.js) can extend it.
const { Room } = require('colyseus');

// ── BaseGameRoom ──────────────────────────────────────────────────────────────
// All game rooms extend this.  Subclass only needs to implement:
//   getPlayers()    → [{id, sessionId, name, ...}]
//   getConfig()     → current settings object
//   getPhase()      → string phase name  ('waiting' | 'playing' | ...)
//   applySettings(s) → mutate internal config from admin update_settings message
//
// Then call super.onCreate(options) and super.onJoin/onLeave.
class BaseGameRoom extends Room {
    // ── Subclass interface ────────────────────────────────────────────────────
    getPlayers()      { return this.clients.map(c => ({ id: c.sessionId, sessionId: c.sessionId })); }
    getConfig()       { return {}; }
    getPhase()        { return this.state?.gameState || 'waiting'; }
    applySettings(_s) {}
    // Join-list player summary. Default has no color concept to draw from —
    // override where the subclass actually has team colors (see C4DRoom).
    getColoredPlayers() { return this.getPlayers().map(p => ({ name: p.name, color: null })); }

    // ── Base lifecycle ────────────────────────────────────────────────────────
    onCreate(_options) {
        this.isPrivate = !!_options.isPrivate;
        this.creatorSecret = _options.creatorSecret || null;
        this._setupBasePresence();
    }

    onJoin(_client, _options) {
        this._publishAdminUpdate();
    }

    onLeave(_client, _consented) {
        this._publishAdminUpdate();
    }

    // ── Presence handlers shared by all rooms ─────────────────────────────────
    // Handles: force_dispose, update_settings (delegates to applySettings)
    // Subclass can call this.presence.subscribe() again for game-specific messages.
    _setupBasePresence() {
        if (!this.presence) return;
        this.presence.subscribe(`room_${this.roomId}`, (msg) => {
            if (!msg?.type) return;
            if (this.creatorSecret && msg.creatorSecret !== this.creatorSecret) return;
            if (msg.type === 'force_dispose') {
                this.disconnect();
            } else if (msg.type === 'set_private') {
                this.isPrivate = !!msg.isPrivate;
                if (typeof this._refreshMeta === 'function') this._refreshMeta();
                else this.setMetadata({ ...this.metadata, isPrivate: this.isPrivate });
                this._publishAdminUpdate();
            } else if (msg.type === 'kick_player') {
                const target = this.clients.find(c => c.sessionId === msg.playerId);
                if (target) target.leave(1000);
            } else if (msg.type === 'update_settings' && msg.settings) {
                this.applySettings(msg.settings);
                this.broadcast('settings_update', { config: this.getConfig() });
                this._publishAdminUpdate();
            }
        });
    }

    // ── Admin sync ────────────────────────────────────────────────────────────
    _publishAdminUpdate() {
        if (!this.presence) return;
        this.setMetadata({ ...this.metadata, players: this.getColoredPlayers() });
        this.presence.publish('admin_update', {
            roomId:      this.roomId,
            players:     this.getPlayers(),
            state:       this.getPhase(),
            playerCount: this.clients.length,
            metadata:    this.metadata || {},
            config:      this.getConfig(),
        });
    }
}

module.exports = { BaseGameRoom };
