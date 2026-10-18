// The Colyseus state every legacy room shares: a map of players plus a game phase.
// Moved out of server.js unchanged so game modules can use it without importing the server.
const { MapSchema, Schema, type } = require('@colyseus/schema');
const { GameStateSchema } = require('../game-schema');

// Schema definitions
class Player extends Schema {
    constructor() {
        super();
        this.id = '';
        this.name = '';
        this.team = null;
        this.ready = false;
        this.connected = true;
        this.connectedAt = 0;
        this.isHost = false;
        this.isBot = false;
        this.avatarUrl = '';
        this.afk = false;
    }
}

type('string')(Player.prototype, 'id');
type('string')(Player.prototype, 'name');
type('number')(Player.prototype, 'team');
type('boolean')(Player.prototype, 'ready');
type('boolean')(Player.prototype, 'connected');
type('number')(Player.prototype, 'connectedAt');
type('string')(Player.prototype, 'studentId');
type('number')(Player.prototype, 'movesLeft');
type('boolean')(Player.prototype, 'isBot');
type('string')(Player.prototype, 'avatarUrl');
type('boolean')(Player.prototype, 'afk');

class RoomState extends Schema {
    constructor() {
        super();
        this.players = new MapSchema();
        this.gameState = 'waiting';
        this.teams = new MapSchema();
        this.hostId = '';
        this.game = new GameStateSchema(); // Add game state
    }
}

type({ map: Player })(RoomState.prototype, 'players');
type('string')(RoomState.prototype, 'gameState');
type({ map: 'any' })(RoomState.prototype, 'teams');
type('string')(RoomState.prototype, 'hostId');
type(GameStateSchema)(RoomState.prototype, 'game');

module.exports = { Player, RoomState };
