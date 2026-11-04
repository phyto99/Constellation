// Geobridge - the game itself: a state machine with no sockets and no clocks. The room runs it for real players
// (and adds seats, timers and bots around it); tools/geobridge-measure.mjs runs it thousands of times to measure the game.
// One implementation, so a measurement is a measurement of the game people play.
//
//   const table = new Table(settings);  table.start();
//   table.apply(seat, { type: 'pick' | 'bid' | 'pass' | 'play', ... })   -> null, or why the move was refused
//   table.pending  'startPlay' (the bid has been won: pause to show it) or 'advance' (a hand has been decided: pause to
//                  show it); whoever drives the table pauses as long as it likes and then calls the matching method.
const Rules = require('./rules');

const key = i => `player${i + 1}`;
const zeros = () => ({ player1: 0, player2: 0, player3: 0 });

function initialState() {
    return {
        phase: 'lobby',
        players: [null, null, null],                           // { connected, bot } per seat: the room's, shown to clients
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
        handsWon: zeros(),                                     // the whole game
        roundWins: zeros(),                                    // this round: what a bid is measured against
        alliancesSent: {},
        alliancePenalties: zeros(),
        bidPenalties: zeros(),
    };
}

class Table {
    // `rng` is only for the experiment draftOrder 'random'; a room passes none.
    constructor(settings, rng) {
        this.settings = settings;
        this.s = initialState();
        this.pending = null;
        this.rng = rng || null;
        this._startSeat = 0;
    }

    start() { if (this.s.phase === 'lobby') { this._pickStart(true); this.s.phase = 'country_selection'; this.s.currentPlayer = this._draftSeat(0); } }
    _pickStart(first) {
        const m = this.settings.draftOrder;
        if (m === 'random' && this.rng) this._startSeat = Math.floor(this.rng() * 3);
        else if (m === 'randomRotate') this._startSeat = first && this.rng ? Math.floor(this.rng() * 3) : (this._startSeat + 1) % 3;
    }

    // Who drafts, bids and leads. TODAY: seat 0 drafts first, seat 0 bids first, the declarer leads every hand. The options below
    // are candidate alterations, measured by tools/geobridge-alterations.mjs before anything is changed; rooms never set them
    // (their settings are filtered), so the game people play is the original unless a measurement earns a change.
    //   draftOrder 'fixed' | 'rotate' (the starting seat moves on each round) | 'random' (a random starting seat each round) | 'randomRotate' (a random seat first, then the next each round) | 'snake' (0,1,2,2,1,0,...)
    //   bidOrder   'fixed' | 'rotate' | 'lastPick' (whoever drafted last bids first)
    //   leadOrder  'declarer' | 'seat1' | 'winner' (the winner of the last hand leads the next)
    //   rotateStart: both draftOrder and bidOrder 'rotate' (the first experiment)
    _draftSeat(k) {                      // who makes pick number k (0-based) of this round
        const mode = this.settings.draftOrder || (this.settings.rotateStart ? 'rotate' : 'fixed');
        if (mode === 'snake') return Math.floor(k / 3) % 2 === 0 ? k % 3 : 2 - (k % 3);
        if (mode === 'random' || mode === 'randomRotate') return (this._startSeat + k) % 3;
        return ((mode === 'rotate' ? this.s.currentRound - 1 : 0) + k) % 3;
    }
    _bidFirst(lastPickSeat) {
        const mode = this.settings.bidOrder || (this.settings.rotateStart ? 'rotate' : 'fixed');
        if (mode === 'rotate') return (this.s.currentRound - 1) % 3;
        if (mode === 'lastPick') return lastPickSeat;
        return 0;
    }
    _leader(firstHand) {
        const s = this.s, w = s.biddingWinner, mode = this.settings.leadOrder || 'declarer';
        if (mode === 'winner' && !firstHand) return s.playRoundWinner;
        if (mode === 'seat1') return 0;
        return (w && w.teamIdx >= 0) ? w.teamIdx : 0;
    }

    // Whose move it is, or null while nobody's is (the bid reveal, a hand's result, the end).
    mover() {
        const s = this.s;
        if (s.phase === 'country_selection') return s.currentPlayer;
        if (s.phase === 'bidding') return s.biddingWinner ? null : s.biddingCurrentBidderIdx;
        if (s.phase === 'play') return s.playedCards[s.playCurrentPlayer] === undefined ? s.playCurrentPlayer : null;
        return null;
    }

    apply(seat, m) {
        if (!m) return 'no move';
        if (m.type === 'pick') return this.pick(seat, m.code);
        if (m.type === 'bid')  return this.bid(seat, m);
        if (m.type === 'pass') return this.pass(seat);
        if (m.type === 'play') return this.play(seat, m.code);
        return 'unknown move';
    }

    // ── the moves: each returns why it was refused, or null once done ────────
    pick(seat, code) {
        const s = this.s;
        if (s.phase !== 'country_selection') return 'not the draft';
        if (seat !== s.currentPlayer) return 'not your pick';
        if (!Rules.isCountry(code)) return 'not a country';
        if (Object.values(s.playerCountries).flat().includes(code)) return 'already taken';
        s.playerCountries[key(seat)].push(code);
        const needed = this.settings.cardsToPlay + this.settings.extraCards;
        if ([0, 1, 2].every(i => s.playerCountries[key(i)].length >= needed)) this._startBidding(seat);
        else s.currentPlayer = this._draftSeat([0, 1, 2].reduce((n, i) => n + s.playerCountries[key(i)].length, 0));
        return null;
    }

    _startBidding(lastPickSeat) {
        const s = this.s;
        s.phase = 'bidding';
        s.biddingCurrentBidderIdx = this._bidFirst(lastPickSeat);
        s.biddingHighBid = null;
        s.biddingConsecPasses = 0;
        s.biddingWinner = null;
        s.biddingLog = [];
        s.eclipseRegion = 'Europe';
    }

    bid(seat, m) {
        const s = this.s;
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
        return null;
    }

    pass(seat) {
        const s = this.s;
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
            this.pending = 'startPlay';
        } else {
            s.biddingCurrentBidderIdx = (seat + 1) % 3;
        }
        return null;
    }

    // after the bid is shown
    startPlay() {
        if (this.pending !== 'startPlay') return;
        this.pending = null;
        const s = this.s, w = s.biddingWinner;
        s.phase = 'play';
        s.playCurrentPlayer = this._leader(true);
        s.playedCards = {};
        s.playRoundWinner = null;
        s.playRoundsCompleted = 0;
        s.roundWins = zeros();
    }

    play(seat, code) {
        const s = this.s;
        if (s.phase !== 'play') return 'not the play';
        if (seat !== s.playCurrentPlayer) return 'not your turn to play';
        if (s.playedCards[seat] !== undefined) return 'already played';
        if (!s.playerCountries[key(seat)].includes(code)) return 'not in your hand';
        s.playerCountries[key(seat)] = s.playerCountries[key(seat)].filter(c => c !== code);
        s.claimedCountries[key(seat)].push(code);
        s.playedCards[seat] = code;
        if ([0, 1, 2].every(i => s.playedCards[i] !== undefined)) {
            // The table decides the hand, from its own numbers: nobody is asked who won.
            const winner = Rules.trickWinner(s.playedCards, { category: s.biddingWinner?.category, eclipseRegion: s.eclipseRegion, eclipseEnabled: this.settings.eclipseEnabled });
            s.phase = 'resolving';
            s.playRoundWinner = winner;
            s.handsWon[key(winner)]++;
            s.roundWins[key(winner)]++;
            this.pending = 'advance';
        } else {
            s.playCurrentPlayer = (seat + 1) % 3;
        }
        return null;
    }

    // after the hand's result is shown
    advanceHand() {
        if (this.pending !== 'advance') return;
        this.pending = null;
        const s = this.s;
        s.playRoundsCompleted++;
        if (s.playRoundsCompleted >= this.settings.cardsToPlay) {
            const w = s.biddingWinner;
            if (w && w.teamIdx >= 0 && s.roundWins[key(w.teamIdx)] < w.amount) s.bidPenalties[key(w.teamIdx)] += this.settings.bidPenaltyAmount;
            if (s.currentRound < this.settings.numRounds) { s.currentRound++; this._resetRound(); }
            else s.phase = 'game_over';
        } else {
            s.phase = 'play';
            s.playCurrentPlayer = this._leader(false);       // before the winner is cleared: 'winner' leads the next hand
            s.playedCards = {};
            s.playRoundWinner = null;
        }
    }

    _resetRound() {
        const s = this.s;
        this._pickStart(false);
        s.phase = 'country_selection';
        s.currentPlayer = this._draftSeat(0);
        s.playerCountries = { player1: [], player2: [], player3: [] };
        s.biddingHighBid = null;
        s.biddingWinner = null;
        s.biddingLog = [];
        s.roundWins = zeros();
        s.playedCards = {};
        s.playRoundWinner = null;
        s.playRoundsCompleted = 0;
    }

    alliance(seat, { action, targetIdx }) {
        const s = this.s;
        if (!Number.isInteger(targetIdx) || targetIdx < 0 || targetIdx > 2 || targetIdx === seat) return 'no such seat';
        const k = `${seat}-${targetIdx}`, rk = `${targetIdx}-${seat}`, sent = s.alliancesSent;
        const allied = sent[k] && sent[rk];
        const fine = (a, b, pen) => { s.alliancePenalties[key(a)] += pen; s.alliancePenalties[key(b)] += pen; };
        if (action === 'send')        { if (sent[k]) return 'already sent'; sent[k] = true; }
        else if (action === 'rescind') { if (!sent[k] || allied) return 'nothing to take back'; delete sent[k]; }
        else if (action === 'accept')  { if (!sent[rk] || sent[k]) return 'nothing to accept'; sent[k] = true; fine(seat, targetIdx, this.settings.alliancePenaltyAmount); }
        else if (action === 'break')   { if (!allied) return 'not allied'; delete sent[k]; delete sent[rk]; fine(seat, targetIdx, 10); }
        else return 'unknown action';
        return null;
    }

    // What the VICTORY screen shows (see Rules.scores).
    // Candidate alterations to the unification score (experiments, see above): `minRegion` (regions smaller than this do not
    // count) and `normalise: 'capacity'` (points = completed / the most a player can play, instead of / the leader's).
    scores() { return Rules.scores(this.s, { minRegion: this.settings.minRegion, normalise: this.settings.normalise, capacity: this.settings.cardsToPlay * this.settings.numRounds }); }
}

module.exports = { Table, initialState };
