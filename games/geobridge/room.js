// Geobridge - the server side of the 3-player geography bridge card game.
//
// The game itself is engine.js (a state machine, also used to measure the game). This room puts people around it: seats
// that survive a refresh, the turn timers, bots, and the sockets. It checks nothing itself - every move goes through the
// engine, bots' moves included. Clients only ask (selectCountry, bid, pass, playCard, alliance) and draw what comes back
// (stateUpdate). A seat can be played by a bot (settings.botSeats), and a seat whose player has gone, or whose timer ran
// out, is played by the same bot until they act again.
const { BaseGameRoom } = require('../../lib/base-game-room');
const { rngFrom } = require('../../lib/sim');
const { Table } = require('./engine');
const Rules = require('./rules');
const Bots = require('./bots');

const DEFAULTS = {
    timerDuration: 10, biddingTimerDuration: 20, playTimerDuration: 20,
    cardsToPlay: 8, extraCards: 2, numRounds: 3,
    eclipseEnabled: true, alliancePenaltyAmount: 5, bidPenaltyAmount: 20, botSeats: 0,
};
const LIMITS = {
    timerDuration: [1, 300], biddingTimerDuration: [1, 300], playTimerDuration: [1, 300],
    cardsToPlay: [1, 20], extraCards: [0, 10], numRounds: [1, 10],
    alliancePenaltyAmount: [0, 50], bidPenaltyAmount: [0, 100], botSeats: [0, 2],
};
// Settings from the admin panel or a join: unknown keys dropped, numbers clamped to what the admin panel allows,
// and a 0 stays a 0 (it used to be read as "unset": extraCards 0 became 2).
function cleanSettings(raw) {
    const out = {};
    for (const [k, [lo, hi]] of Object.entries(LIMITS)) {
        if (raw[k] === undefined || raw[k] === null || raw[k] === '') continue;
        const n = Number(raw[k]);
        if (Number.isFinite(n)) out[k] = Math.max(lo, Math.min(hi, Math.round(n)));
    }
    if (raw.eclipseEnabled !== undefined) out.eclipseEnabled = raw.eclipseEnabled === true || raw.eclipseEnabled === 'true';
    return out;
}
const TIMER_OF = { country_selection: 'timerDuration', bidding: 'biddingTimerDuration', play: 'playTimerDuration' };

class GeobridgeRoom extends BaseGameRoom {
    // ── BaseGameRoom interface ────────────────────────────────────────────────
    getPlayers() {
        return this.playerSlots
            .map((id, i) => id ? {
                id, sessionId: id,
                name: this.bots.has(i) ? `Bot ${i + 1}` : `Player ${i + 1}`,
                bot: this.bots.has(i),
                connected: this.geoState.players[i]?.connected ?? true,
            } : null)
            .filter(Boolean);
    }
    getConfig()  { return this.settings; }
    getPhase()   { return this.geoState?.phase || 'lobby'; }
    applySettings(s) {
        Object.assign(this.settings, cleanSettings(s || {}));
        this._syncBots();
        this._broadcast();
    }

    onCreate(options) {
        super.onCreate(options);
        this.autoDispose = false;
        this.maxHumans = Math.min(3, options.maxPlayers || 3);      // the admin can cap the room below 3
        this.table = new Table({ ...DEFAULTS, ...cleanSettings(options.settings || {}), ...cleanSettings(options) });
        this.settings = this.table.settings;                        // one object: applySettings changes the table's too
        this.geoState = this.table.s;
        // Pauses, in ms. bidReveal / handResult: how long the clients' reveal animations get. bot: a bot's think time.
        // away: how long a vanished player's turn waits before the bot plays it. grace: added to a player's own
        // timer, so their client's auto-play (which fires first) normally wins and the room only covers for a client
        // that is not there. A test passes `pace` to run a whole game in milliseconds.
        this.pace = { bidReveal: 3500, handResult: 5500, bot: 900, away: 4000, grace: 1500, ...(options.pace || {}) };
        this.rng = options.seed !== undefined ? rngFrom(Number(options.seed) || 0) : Math.random;
        this._timers = new Set();
        this._turnTimer = null;
        this._armedKey = null;
        this._scheduled = false;
        this._moves = 0;
        this.playerSlots = [null, null, null];   // seat -> sessionId, or 'bot:<seat>'
        this.playerKeys  = [null, null, null];   // seat -> the player's own key, so a refresh gets the seat back
        this.bots = new Set();

        // A message with no body, or one that throws, must not take the process down (Colyseus does not catch it).
        const seatOf = fn => (client, msg) => {
            const seat = this._slot(client);
            if (seat < 0) return;
            try { fn(seat, msg !== null && typeof msg === 'object' ? msg : {}); }
            catch (e) { console.error(`Geobridge: ${e.stack}`); }
        };
        this.onMessage('selectCountry', seatOf((seat, m) => this._act(seat, { type: 'pick', code: m.countryCode })));
        this.onMessage('bid',           seatOf((seat, m) => this._act(seat, { type: 'bid', amount: m.amount, category: m.category, eclipseRegion: m.eclipseRegion })));
        this.onMessage('pass',          seatOf(seat => this._act(seat, { type: 'pass' })));
        this.onMessage('playCard',      seatOf((seat, m) => this._act(seat, { type: 'play', code: m.countryCode })));
        this.onMessage('alliance',      seatOf((seat, m) => { const p = this.table.alliance(seat, m); if (!p) this._moved(); }));
        this.onMessage('resolveHand',   () => {});     // the room decides hands itself now; an old client still sends this
        this.setMetadata({ type: 'Geobridge', name: options.name || `Geobridge ${this.roomId.substring(0, 6)}`, gameType: 'geobridge', sessionCode: options.sessionCode || null, discordInstanceId: options.discordInstanceId || null, isPrivate: this.isPrivate, isLocked: !!this.creatorSecret, createdAt: new Date().toISOString() });
        this._syncBots();
    }

    onJoin(client, options) {
        // The admin that creates the room only watches: it must not take one of the 3 player seats
        // (it leaves right away, but a seat once taken stays taken). GOLAD and Centauri do the same.
        if (options && options.isAdmin) { super.onJoin(client, options); return; }
        const key = typeof options?.playerKey === 'string' ? options.playerKey.slice(0, 64) : null;
        let slot = key ? this.playerKeys.indexOf(key) : -1;
        if (slot >= 0 && !this.bots.has(slot)) {
            this.playerSlots[slot] = client.sessionId;                 // coming back (refresh, dropped wifi): same seat
        } else {
            slot = this.playerSlots.findIndex(s => s === null);
            if (slot === -1) { client.leave(); return; }
            this.playerSlots[slot] = client.sessionId;
            this.playerKeys[slot] = key;
        }
        this.geoState.players[slot] = { connected: true, bot: false };
        console.log(`Geobridge: seat ${slot} joined (${client.sessionId})`);
        client.send('joined', { playerIdx: slot, state: this.geoState, settings: this.settings });
        this.broadcast('stateUpdate', { state: this.geoState, settings: this.settings }, { except: client });
        this._maybeStart();
        this._arm();
        super.onJoin(client, options); // publishes admin_update
    }

    onLeave(client, consented) {
        const slot = this._slot(client);
        if (slot >= 0) {
            if (this.geoState.phase === 'lobby') this._freeSeat(slot);   // before the game starts a seat is just a chair
            else this.geoState.players[slot].connected = false;          // after, it is kept for them (and a bot plays it)
            this._syncBots();
            this._broadcast();
        }
        super.onLeave(client, consented); // publishes admin_update
    }

    onDispose() {
        for (const t of this._timers) clearTimeout(t);
        this._timers.clear();
        clearTimeout(this._turnTimer);
    }

    // ── seats and bots ────────────────────────────────────────────────────────
    _slot(client)  { return this.playerSlots.indexOf(client.sessionId); }
    _freeSeat(i)   { this.playerSlots[i] = null; this.playerKeys[i] = null; this.geoState.players[i] = null; this.bots.delete(i); }
    _seatBot(i)    { this.playerSlots[i] = `bot:${i}`; this.playerKeys[i] = null; this.geoState.players[i] = { connected: true, bot: true }; this.bots.add(i); }

    // Before the game starts, bots fill the seats from the last one back, so people get the first seats.
    _syncBots() {
        if (this.geoState.phase !== 'lobby') return;
        const want = this.settings.botSeats;
        for (let i = 2; i >= 0 && this.bots.size > want; i--) if (this.bots.has(i)) this._freeSeat(i);
        for (let i = 2; i >= 0 && this.bots.size < want; i--) if (this.playerSlots[i] === null) this._seatBot(i);
        this.maxClients = Math.max(1, Math.min(this.maxHumans, 3 - this.bots.size));
        this._maybeStart();
    }
    _maybeStart() {
        if (this.geoState.phase === 'lobby' && this.playerSlots.every(s => s !== null)) {
            this.table.start();
            this._broadcast();
        }
    }

    // ── moves, sending, and the clock ─────────────────────────────────────────
    // A move from a player, a bot or a timer: the engine checks it (this is the only way in) and the room tells everyone.
    _act(seat, move) {
        const problem = this.table.apply(seat, move);
        if (!problem) this._moved();
        return problem;
    }
    _moved() { this._moves++; this._broadcast(); this._schedule(); }

    // The engine pauses after a won bid and after a decided hand so the clients can show it; the room waits that long.
    _schedule() {
        const p = this.table.pending;
        if (!p || this._scheduled) return;
        this._scheduled = true;
        this._later(() => {
            this._scheduled = false;
            if (p === 'startPlay') this.table.startPlay(); else this.table.advanceHand();
            this._moved();
        }, p === 'startPlay' ? this.pace.bidReveal : this.pace.handResult);
    }
    _broadcast() {
        this.broadcast('stateUpdate', { state: this.geoState, settings: this.settings });
        this._arm();
    }
    _later(fn, ms) {                       // a timer that dies with the room (a bare setTimeout fires into a disposed room)
        const t = setTimeout(() => { this._timers.delete(t); fn(); }, ms);
        this._timers.add(t);
    }

    // One timer for the move being waited for: a bot answers quickly, a vanished player's turn waits a few seconds, and
    // a present player gets their own timer plus a grace. Re-armed only when the move being waited for changes.
    _arm() {
        const s = this.geoState, seat = this.table.mover();
        const bot = seat !== null && this.bots.has(seat);
        const away = seat !== null && !bot && !s.players[seat]?.connected;
        const key = seat === null ? null : [s.phase, seat, s.currentRound, this._moves, away].join('|');
        if (key === this._armedKey) return;
        this._armedKey = key;
        clearTimeout(this._turnTimer);
        if (seat === null) return;
        const ms = bot ? this.pace.bot : away ? this.pace.away : this.settings[TIMER_OF[s.phase]] * 1000 + this.pace.grace;
        this._turnTimer = setTimeout(() => this._autoMove(seat, key), ms);
    }
    _autoMove(seat, key) {
        if (key !== this._armedKey) return;
        const s = this.geoState;
        const problem = this._act(seat, Bots.choose(s, seat, this.settings, this.rng));
        if (!problem) return;
        // A bot's move is checked like anyone's. If it was refused something is wrong in the bot, and the game must not
        // freeze for it: make the plainest legal move instead.
        console.error(`Geobridge: the bot's move for seat ${seat} was refused: ${problem}`);
        const hand = s.playerCountries[`player${seat + 1}`];
        const taken = new Set(Object.values(s.playerCountries).flat());
        this._act(seat, s.phase === 'country_selection' ? { type: 'pick', code: Rules.values.countries.find(c => !taken.has(c)) }
            : s.phase === 'bidding' ? { type: 'pass' } : { type: 'play', code: hand[0] });
    }
}

module.exports = GeobridgeRoom;
