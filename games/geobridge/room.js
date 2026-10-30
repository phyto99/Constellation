// Geobridge - the server side of the 3-player geography bridge card game.
//
// The room owns the game. It holds the numbers (values.json), checks every move, decides every hand, runs the turn
// timers, and keeps a seat for a player who drops. Clients only ask (selectCountry, bid, pass, playCard, alliance) and
// draw what comes back (stateUpdate). A seat can be played by a bot (settings.botSeats), and a seat whose player has
// gone, or whose timer ran out, is played by the same bot until they act again.
const { BaseGameRoom } = require('../../lib/base-game-room');
const { rngFrom } = require('../../lib/sim');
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
        this.settings = { ...DEFAULTS, ...cleanSettings(options.settings || {}), ...cleanSettings(options) };
        // Pauses, in ms. bidReveal / handResult: how long the clients' reveal animations get. bot: a bot's think time.
        // away: how long a vanished player's turn waits before the bot plays it. grace: added to a player's own
        // timer, so their client's auto-play (which fires first) normally wins and the room only covers for a client
        // that is not there. A test passes `pace` to run a whole game in milliseconds.
        this.pace = { bidReveal: 3500, handResult: 5500, bot: 900, away: 4000, grace: 1500, ...(options.pace || {}) };
        this.rng = options.seed !== undefined ? rngFrom(Number(options.seed) || 0) : Math.random;
        this._timers = new Set();
        this._turnTimer = null;
        this._armedKey = null;
        this._moves = 0;
        this.playerSlots = [null, null, null];   // seat -> sessionId, or 'bot:<seat>'
        this.playerKeys  = [null, null, null];   // seat -> the player's own key, so a refresh gets the seat back
        this.bots = new Set();
        this.geoState = {
            phase: 'lobby',
            players: [null, null, null],
            currentPlayer: 0,
            playerCountries: { player1: [], player2: [], player3: [] },
            claimedCountries: { player1: [], player2: [], player3: [] },
            biddingCurrentBidderIdx: 0,
            biddingHighBid: null,
            biddingConsecPasses: 0,
            biddingWinner: null,
            biddingLog: [],
            eclipseRegion: 'Europe',
            playedCards: {},
            playCurrentPlayer: 0,
            playRoundWinner: null,
            playRoundsCompleted: 0,
            currentRound: 1,
            handsWon: { player1: 0, player2: 0, player3: 0 },     // the whole game
            roundWins: { player1: 0, player2: 0, player3: 0 },    // this round: what a bid is measured against
            alliancesSent: {},
            alliancePenalties: { player1: 0, player2: 0, player3: 0 },
            bidPenalties: { player1: 0, player2: 0, player3: 0 },
        };

        // A message with no body, or one that throws, must not take the process down (Colyseus does not catch it).
        const seatOf = fn => (client, msg) => {
            const seat = this._slot(client);
            if (seat < 0) return;
            try { fn(seat, msg !== null && typeof msg === 'object' ? msg : {}); }
            catch (e) { console.error(`Geobridge: ${e.stack}`); }
        };
        this.onMessage('selectCountry', seatOf((seat, m) => this._pick(seat, m.countryCode)));
        this.onMessage('bid',           seatOf((seat, m) => this._bid(seat, m)));
        this.onMessage('pass',          seatOf(seat => this._pass(seat)));
        this.onMessage('playCard',      seatOf((seat, m) => this._play(seat, m.countryCode)));
        this.onMessage('alliance',      seatOf((seat, m) => this._alliance(seat, m)));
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
    _key(i)        { return `player${i + 1}`; }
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
            this.geoState.phase = 'country_selection';
            this._broadcast();
        }
    }

    // ── sending, and the clock ────────────────────────────────────────────────
    _broadcast() {
        this.broadcast('stateUpdate', { state: this.geoState, settings: this.settings });
        this._arm();
    }
    _later(fn, ms) {                       // a timer that dies with the room (a bare setTimeout fires into a disposed room)
        const t = setTimeout(() => { this._timers.delete(t); fn(); }, ms);
        this._timers.add(t);
    }
    _moved() { this._moves++; this._broadcast(); return null; }

    // Whose move it is, or null while nobody's is (the bid reveal, a hand's result).
    _mover() {
        const s = this.geoState;
        if (s.phase === 'country_selection') return s.currentPlayer;
        if (s.phase === 'bidding') return s.biddingWinner ? null : s.biddingCurrentBidderIdx;
        if (s.phase === 'play') return s.playedCards[s.playCurrentPlayer] === undefined ? s.playCurrentPlayer : null;
        return null;
    }
    // One timer for the move being waited for: a bot answers quickly, a vanished player's turn waits a few seconds, and
    // a present player gets their own timer plus a grace. Re-armed only when the move being waited for changes.
    _arm() {
        const s = this.geoState, seat = this._mover();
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
        const problem = this._apply(seat, Bots.choose(s, seat, this.settings, this.rng));
        if (!problem) return;
        // A bot's move is checked like anyone's. If it was refused something is wrong in the bot, and the game must not
        // freeze for it: make the plainest legal move instead.
        console.error(`Geobridge: the bot's move for seat ${seat} was refused: ${problem}`);
        const hand = s.playerCountries[this._key(seat)];
        const taken = new Set(Object.values(s.playerCountries).flat());
        this._apply(seat, s.phase === 'country_selection' ? { type: 'pick', code: Rules.values.countries.find(c => !taken.has(c)) }
            : s.phase === 'bidding' ? { type: 'pass' } : { type: 'play', code: hand[0] });
    }
    _apply(seat, m) {
        if (!m) return 'no move';
        if (m.type === 'pick') return this._pick(seat, m.code);
        if (m.type === 'bid')  return this._bid(seat, m);
        if (m.type === 'pass') return this._pass(seat);
        if (m.type === 'play') return this._play(seat, m.code);
        return 'unknown move';
    }

    // ── the moves: each returns why it was refused, or null once done ────────
    _pick(seat, code) {
        const s = this.geoState;
        if (s.phase !== 'country_selection') return 'not the draft';
        if (seat !== s.currentPlayer) return 'not your pick';
        if (!Rules.isCountry(code)) return 'not a country';
        if (Object.values(s.playerCountries).flat().includes(code)) return 'already taken';
        s.playerCountries[this._key(seat)].push(code);
        const needed = this.settings.cardsToPlay + this.settings.extraCards;
        if ([0, 1, 2].every(i => s.playerCountries[this._key(i)].length >= needed)) this._startBidding();
        else s.currentPlayer = (seat + 1) % 3;
        return this._moved();
    }

    _startBidding() {
        const s = this.geoState;
        s.phase = 'bidding';
        s.biddingCurrentBidderIdx = 0;
        s.biddingHighBid = null;
        s.biddingConsecPasses = 0;
        s.biddingWinner = null;
        s.biddingLog = [];
        s.eclipseRegion = 'Europe';
    }

    _bid(seat, m) {
        const s = this.geoState;
        if (s.phase !== 'bidding' || s.biddingWinner) return 'not bidding';
        if (seat !== s.biddingCurrentBidderIdx) return 'not your turn to bid';
        const amount = typeof m.amount === 'string' && /^\d+$/.test(m.amount) ? Number(m.amount) : m.amount;
        const bid = { amount, category: m.category === undefined ? 'gdp' : m.category, eclipseRegion: m.eclipseRegion };
        const problem = Rules.bidProblem(bid, { high: s.biddingHighBid, cardsToPlay: this.settings.cardsToPlay });
        if (problem) return problem;
        s.biddingHighBid = { teamIdx: seat, amount: bid.amount, category: bid.category };
        s.biddingConsecPasses = 0;
        if (bid.eclipseRegion) s.eclipseRegion = bid.eclipseRegion;
        s.biddingLog.push({ teamIdx: seat, type: 'bid', amount: bid.amount, category: bid.category, eclipseRegion: s.eclipseRegion });
        s.biddingCurrentBidderIdx = (seat + 1) % 3;
        return this._moved();
    }

    _pass(seat) {
        const s = this.geoState;
        if (s.phase !== 'bidding' || s.biddingWinner) return 'not bidding';
        if (seat !== s.biddingCurrentBidderIdx) return 'not your turn to bid';
        s.biddingConsecPasses++;
        s.biddingLog.push({ teamIdx: seat, type: 'pass' });
        const hasBid = s.biddingHighBid !== null;
        if (hasBid ? s.biddingConsecPasses >= 2 : s.biddingConsecPasses >= 3) {
            if (!hasBid) {
                s.biddingWinner = { teamIdx: -1, amount: 0, category: '' };
                s.biddingLog.push({ teamIdx: -1, type: 'nowin' });
            } else {
                const w = s.biddingHighBid;
                s.biddingWinner = { ...w };
                s.biddingLog.push({ teamIdx: w.teamIdx, type: 'win', amount: w.amount, category: w.category });
            }
            this._later(() => { this._startPlay(); this._moved(); }, this.pace.bidReveal);
        } else {
            s.biddingCurrentBidderIdx = (seat + 1) % 3;
        }
        return this._moved();
    }

    _startPlay() {
        const s = this.geoState, w = s.biddingWinner;
        s.phase = 'play';
        s.playCurrentPlayer = (w && w.teamIdx >= 0) ? w.teamIdx : 0;
        s.playedCards = {};
        s.playRoundWinner = null;
        s.playRoundsCompleted = 0;
        s.roundWins = { player1: 0, player2: 0, player3: 0 };
    }

    _play(seat, code) {
        const s = this.geoState;
        if (s.phase !== 'play') return 'not the play';
        if (seat !== s.playCurrentPlayer) return 'not your turn to play';
        if (s.playedCards[seat] !== undefined) return 'already played';
        const key = this._key(seat);
        if (!s.playerCountries[key].includes(code)) return 'not in your hand';
        s.playerCountries[key] = s.playerCountries[key].filter(c => c !== code);
        s.claimedCountries[key].push(code);
        s.playedCards[seat] = code;
        if ([0, 1, 2].every(i => s.playedCards[i] !== undefined)) {
            // The room decides the hand, from its own numbers: nobody is asked who won.
            const winner = Rules.trickWinner(s.playedCards, { category: s.biddingWinner?.category, eclipseRegion: s.eclipseRegion, eclipseEnabled: this.settings.eclipseEnabled });
            s.phase = 'resolving';
            s.playRoundWinner = winner;
            s.handsWon[this._key(winner)]++;
            s.roundWins[this._key(winner)]++;
            this._later(() => this._advanceHand(), this.pace.handResult);
        } else {
            s.playCurrentPlayer = (seat + 1) % 3;
        }
        return this._moved();
    }

    _advanceHand() {
        const s = this.geoState;
        if (s.phase !== 'resolving') return;
        s.playRoundsCompleted++;
        if (s.playRoundsCompleted >= this.settings.cardsToPlay) {
            const w = s.biddingWinner;
            if (w && w.teamIdx >= 0 && s.roundWins[this._key(w.teamIdx)] < w.amount) {
                s.bidPenalties[this._key(w.teamIdx)] += this.settings.bidPenaltyAmount;
            }
            if (s.currentRound < this.settings.numRounds) { s.currentRound++; this._resetRound(); }
            else s.phase = 'game_over';
        } else {
            const w = s.biddingWinner;
            s.phase = 'play';
            s.playedCards = {};
            s.playRoundWinner = null;
            s.playCurrentPlayer = (w && w.teamIdx >= 0) ? w.teamIdx : 0;
        }
        this._moved();
    }

    _resetRound() {
        const s = this.geoState;
        s.phase = 'country_selection';
        s.currentPlayer = 0;
        s.playerCountries = { player1: [], player2: [], player3: [] };
        s.biddingHighBid = null;
        s.biddingWinner = null;
        s.biddingLog = [];
        s.roundWins = { player1: 0, player2: 0, player3: 0 };
        s.playedCards = {};
        s.playRoundWinner = null;
        s.playRoundsCompleted = 0;
    }

    _alliance(seat, { action, targetIdx }) {
        const s = this.geoState;
        if (!Number.isInteger(targetIdx) || targetIdx < 0 || targetIdx > 2 || targetIdx === seat) return 'no such seat';
        const k = `${seat}-${targetIdx}`, rk = `${targetIdx}-${seat}`, sent = s.alliancesSent;
        const allied = sent[k] && sent[rk];
        const fine = (a, b, pen) => { s.alliancePenalties[this._key(a)] += pen; s.alliancePenalties[this._key(b)] += pen; };
        if (action === 'send')        { if (sent[k]) return 'already sent'; sent[k] = true; }
        else if (action === 'rescind') { if (!sent[k] || allied) return 'nothing to take back'; delete sent[k]; }
        else if (action === 'accept')  { if (!sent[rk] || sent[k]) return 'nothing to accept'; sent[k] = true; fine(seat, targetIdx, this.settings.alliancePenaltyAmount); }
        else if (action === 'break')   { if (!allied) return 'not allied'; delete sent[k]; delete sent[rk]; fine(seat, targetIdx, 10); }
        else return 'unknown action';
        return this._moved();
    }
}

module.exports = GeobridgeRoom;
