// Geobridge - the server side of the 3-player geography bridge card game.
// Moved out of server.js unchanged.
const { BaseGameRoom } = require('../../lib/base-game-room');

// ── Geobridge room ────────────────────────────────────────────────────────────
class GeobridgeRoom extends BaseGameRoom {
    // ── BaseGameRoom interface ────────────────────────────────────────────────
    getPlayers() {
        return this.playerSlots
            .map((sessionId, i) => sessionId ? {
                id: sessionId, sessionId,
                name: `Player ${i + 1}`,
                connected: this.geoState?.players[i]?.connected ?? true,
            } : null)
            .filter(Boolean);
    }
    getConfig()  { return this.settings; }
    getPhase()   { return this.geoState?.phase || 'lobby'; }
    applySettings(s) { Object.assign(this.settings, s); }

    onCreate(options) {
        super.onCreate(options);
        this.maxClients = options.maxPlayers || 3;
        this.autoDispose = false;
        this.settings = {
            timerDuration: 10, biddingTimerDuration: 20, playTimerDuration: 20,
            cardsToPlay: 8, extraCards: 2, numRounds: 3,
            eclipseEnabled: true, alliancePenaltyAmount: 5, bidPenaltyAmount: 20,
            ...(options.settings || {}),
            // Accept flat options from admin panel (adapter sends top-level keys)
            ...(options.timerDuration        !== undefined ? { timerDuration:        options.timerDuration }        : {}),
            ...(options.biddingTimerDuration !== undefined ? { biddingTimerDuration: options.biddingTimerDuration } : {}),
            ...(options.playTimerDuration    !== undefined ? { playTimerDuration:    options.playTimerDuration }    : {}),
            ...(options.cardsToPlay          !== undefined ? { cardsToPlay:          options.cardsToPlay }          : {}),
            ...(options.extraCards           !== undefined ? { extraCards:           options.extraCards }           : {}),
            ...(options.numRounds            !== undefined ? { numRounds:            options.numRounds }            : {}),
            ...(options.eclipseEnabled       !== undefined ? { eclipseEnabled:       options.eclipseEnabled }       : {}),
            ...(options.alliancePenaltyAmount!== undefined ? { alliancePenaltyAmount:options.alliancePenaltyAmount}: {}),
            ...(options.bidPenaltyAmount     !== undefined ? { bidPenaltyAmount:     options.bidPenaltyAmount }     : {}),
        };
        this.playerSlots = [null, null, null]; // slot index → sessionId
        this._handResolved = false;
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
            handsWon: { player1: 0, player2: 0, player3: 0 },
            alliancesSent: {},
            alliancePenalties: { player1: 0, player2: 0, player3: 0 },
            bidPenalties: { player1: 0, player2: 0, player3: 0 },
        };
        this.onMessage('selectCountry', this._onSelectCountry.bind(this));
        this.onMessage('bid',           this._onBid.bind(this));
        this.onMessage('pass',          this._onPass.bind(this));
        this.onMessage('playCard',      this._onPlayCard.bind(this));
        this.onMessage('resolveHand',   this._onResolveHand.bind(this));
        this.onMessage('alliance',      this._onAlliance.bind(this));
        this.setMetadata({ type: 'Geobridge', name: options.name || `Geobridge ${this.roomId.substring(0, 6)}`, gameType: 'geobridge', sessionCode: options.sessionCode || null, discordInstanceId: options.discordInstanceId || null, isPrivate: this.isPrivate, isLocked: !!this.creatorSecret, createdAt: new Date().toISOString() });
    }

    onJoin(client, options) {
        // The admin that creates the room only watches: it must not take one of the 3 player seats
        // (it leaves right away, but a seat once taken stays taken). GOLAD and Centauri do the same.
        if (options && options.isAdmin) { super.onJoin(client, options); return; }
        const slot = this.playerSlots.findIndex(s => s === null);
        if (slot === -1) { client.leave(); return; }
        this.playerSlots[slot] = client.sessionId;
        this.geoState.players[slot] = { sessionId: client.sessionId, connected: true };
        console.log(`Geobridge: slot ${slot} joined (${client.sessionId})`);
        client.send('joined', { playerIdx: slot, state: this.geoState, settings: this.settings });
        this.broadcast('stateUpdate', { state: this.geoState, settings: this.settings }, { except: client });
        if (this.playerSlots.every(s => s !== null)) {
            this.geoState.phase = 'country_selection';
            this._broadcast();
        }
        super.onJoin(client, options); // publishes admin_update
    }

    onLeave(client, consented) {
        const slot = this.playerSlots.indexOf(client.sessionId);
        if (slot >= 0 && this.geoState.players[slot]) this.geoState.players[slot].connected = false;
        this._broadcast();
        super.onLeave(client, consented); // publishes admin_update
    }

    _slot(client)    { return this.playerSlots.indexOf(client.sessionId); }
    _broadcast()     { this.broadcast('stateUpdate', { state: this.geoState, settings: this.settings }); }
    _key(i)          { return `player${i + 1}`; }

    _onSelectCountry(client, { countryCode }) {
        const idx = this._slot(client);
        if (idx < 0 || this.geoState.phase !== 'country_selection') return;
        if (idx !== this.geoState.currentPlayer) return;
        const taken = new Set(Object.values(this.geoState.playerCountries).flat());
        if (taken.has(countryCode)) return;
        this.geoState.playerCountries[this._key(idx)].push(countryCode);
        const needed = (this.settings.cardsToPlay || 8) + (this.settings.extraCards || 2);
        const allDone = [0,1,2].every(i => this.geoState.playerCountries[this._key(i)].length >= needed);
        if (allDone) {
            this._startBidding();
        } else {
            this.geoState.currentPlayer = (idx + 1) % 3;
        }
        this._broadcast();
    }

    _startBidding() {
        this.geoState.phase = 'bidding';
        this.geoState.biddingCurrentBidderIdx = 0;
        this.geoState.biddingHighBid = null;
        this.geoState.biddingConsecPasses = 0;
        this.geoState.biddingWinner = null;
        this.geoState.biddingLog = [];
        this.geoState.eclipseRegion = 'Europe';
    }

    _onBid(client, { amount, category, eclipseRegion }) {
        const idx = this._slot(client);
        if (idx < 0 || this.geoState.phase !== 'bidding') return;
        if (idx !== this.geoState.biddingCurrentBidderIdx) return;
        const min = this.geoState.biddingHighBid ? this.geoState.biddingHighBid.amount + 1 : 1;
        const amt = Math.max(amount || 1, min);
        const cat = category || 'gdp';
        this.geoState.biddingHighBid = { teamIdx: idx, amount: amt, category: cat };
        this.geoState.biddingConsecPasses = 0;
        if (eclipseRegion) this.geoState.eclipseRegion = eclipseRegion;
        this.geoState.biddingLog.push({ teamIdx: idx, type: 'bid', amount: amt, category: cat, eclipseRegion: this.geoState.eclipseRegion });
        this.geoState.biddingCurrentBidderIdx = (idx + 1) % 3;
        this._broadcast();
    }

    _onPass(client) {
        const idx = this._slot(client);
        if (idx < 0 || this.geoState.phase !== 'bidding') return;
        if (idx !== this.geoState.biddingCurrentBidderIdx) return;
        this.geoState.biddingConsecPasses++;
        this.geoState.biddingLog.push({ teamIdx: idx, type: 'pass' });
        const hasBid = this.geoState.biddingHighBid !== null;
        const passes = this.geoState.biddingConsecPasses;
        const ended = hasBid ? passes >= 2 : passes >= 3;
        if (ended) {
            if (!hasBid) {
                this.geoState.biddingWinner = { teamIdx: -1, amount: 0, category: '' };
                this.geoState.biddingLog.push({ teamIdx: -1, type: 'nowin' });
            } else {
                const w = this.geoState.biddingHighBid;
                this.geoState.biddingWinner = { ...w };
                this.geoState.biddingLog.push({ teamIdx: w.teamIdx, type: 'win', amount: w.amount, category: w.category });
            }
            this._broadcast();
            setTimeout(() => { this._startPlay(); this._broadcast(); }, 3500);
        } else {
            this.geoState.biddingCurrentBidderIdx = (idx + 1) % 3;
            this._broadcast();
        }
    }

    _startPlay() {
        const w = this.geoState.biddingWinner;
        this.geoState.phase = 'play';
        this.geoState.playCurrentPlayer = (w && w.teamIdx >= 0) ? w.teamIdx : 0;
        this.geoState.playedCards = {};
        this.geoState.playRoundWinner = null;
        this.geoState.playRoundsCompleted = 0;
        this.geoState.handsWon = { player1: 0, player2: 0, player3: 0 };
        this._handResolved = false;
    }

    _onPlayCard(client, { countryCode }) {
        const idx = this._slot(client);
        if (idx < 0 || this.geoState.phase !== 'play') return;
        if (idx !== this.geoState.playCurrentPlayer) return;
        const key = this._key(idx);
        if (!this.geoState.playerCountries[key].includes(countryCode)) return;
        if (this.geoState.playedCards[idx] !== undefined) return;
        this.geoState.playerCountries[key] = this.geoState.playerCountries[key].filter(c => c !== countryCode);
        this.geoState.claimedCountries[key].push(countryCode);
        this.geoState.playedCards[idx] = countryCode;
        const allIn = [0,1,2].every(i => this.geoState.playedCards[i] !== undefined);
        if (allIn) {
            this.geoState.phase = 'resolving';
            this._handResolved = false;
        } else {
            this.geoState.playCurrentPlayer = (idx + 1) % 3;
        }
        this._broadcast();
    }

    _onResolveHand(client, { winnerIdx }) {
        if (this.geoState.phase !== 'resolving' || this._handResolved) return;
        this._handResolved = true;
        this.geoState.playRoundWinner = winnerIdx;
        const key = this._key(winnerIdx);
        if (key in this.geoState.handsWon) this.geoState.handsWon[key]++;
        this.geoState.playRoundsCompleted++;
        this._broadcast();
        // Advance after clients show the 5-second winner overlay
        setTimeout(() => { this._advanceHand(); }, 5500);
    }

    _advanceHand() {
        const done = this.geoState.playRoundsCompleted >= (this.settings.cardsToPlay || 8);
        if (done) {
            const w = this.geoState.biddingWinner;
            if (w && w.teamIdx >= 0) {
                const wk = this._key(w.teamIdx);
                if ((this.geoState.handsWon[wk] || 0) < w.amount) {
                    this.geoState.bidPenalties[wk] = (this.geoState.bidPenalties[wk] || 0) + (this.settings.bidPenaltyAmount || 20);
                }
            }
            if (this.geoState.currentRound < (this.settings.numRounds || 3)) {
                this.geoState.currentRound++;
                this._resetRound();
            } else {
                this.geoState.phase = 'game_over';
            }
        } else {
            this._handResolved = false;
            this.geoState.phase = 'play';
            this.geoState.playedCards = {};
            this.geoState.playRoundWinner = null;
            const w = this.geoState.biddingWinner;
            this.geoState.playCurrentPlayer = (w && w.teamIdx >= 0) ? w.teamIdx : 0;
        }
        this._broadcast();
    }

    _resetRound() {
        this.geoState.phase = 'country_selection';
        this.geoState.currentPlayer = 0;
        this.geoState.playerCountries = { player1: [], player2: [], player3: [] };
        this.geoState.biddingHighBid = null;
        this.geoState.biddingWinner = null;
        this.geoState.biddingLog = [];
        this.geoState.handsWon = { player1: 0, player2: 0, player3: 0 };
        this.geoState.playedCards = {};
        this.geoState.playRoundWinner = null;
        this.geoState.playRoundsCompleted = 0;
        this._handResolved = false;
    }

    _onAlliance(client, { action, targetIdx }) {
        const idx = this._slot(client);
        if (idx < 0) return;
        const k = `${idx}-${targetIdx}`, rk = `${targetIdx}-${idx}`;
        if (action === 'send') {
            this.geoState.alliancesSent[k] = true;
        } else if (action === 'rescind') {
            delete this.geoState.alliancesSent[k];
        } else if (action === 'accept') {
            this.geoState.alliancesSent[k] = true;
            this.geoState.alliancesSent[rk] = true;
            const pen = this.settings.alliancePenaltyAmount || 5;
            this.geoState.alliancePenalties[this._key(idx)]       = (this.geoState.alliancePenalties[this._key(idx)]       || 0) + pen;
            this.geoState.alliancePenalties[this._key(targetIdx)] = (this.geoState.alliancePenalties[this._key(targetIdx)] || 0) + pen;
        } else if (action === 'break') {
            delete this.geoState.alliancesSent[k];
            delete this.geoState.alliancesSent[rk];
            const pen = 10;
            this.geoState.alliancePenalties[this._key(idx)]       = (this.geoState.alliancePenalties[this._key(idx)]       || 0) + pen;
            this.geoState.alliancePenalties[this._key(targetIdx)] = (this.geoState.alliancePenalties[this._key(targetIdx)] || 0) + pen;
        }
        this._broadcast();
    }
}

module.exports = GeobridgeRoom;
