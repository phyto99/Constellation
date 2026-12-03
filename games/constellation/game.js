// Constellation - star-claiming multiplayer strategy game.
//
// This file is the one place the game is declared. `npm run games:sync` copies it into
// game-registry.js (what the admin sees) and the shell's lobby tables; the server reads it
// directly to register the room and mount the pages. Edit here, then sync.
defineGame({
  key: 'Constellation',                 // the name in the admin dropdown and in room metadata.type
  roomType: 'constellation',            // the Colyseus room name; also this folder's name
  label: 'Constellation',
  description: 'Star-claiming multiplayer strategy game',
  maxPlayers: 20,
  teamSupport: true,
  teamsVia: 'room',                     // the room stores config.teamColors
  joinPath: (roomId) => GameDef.playUrl(`/game/${roomId}`),   // under /play behind the gateway (GameDef.playUrl)
  fields: [
    { key: 'map',    type: 'map' },
    { key: 'moves',          type: 'number', label: 'Moves',            sublabel: 'Moves per round',         default: 15,  min: 1,  max: 99  },
    { key: 'rounds',         type: 'number', label: 'Rounds',           sublabel: 'Number of rounds',         default: 10,  min: 1,  max: 99  },
    { key: 'roundLength',    type: 'number', label: 'Round Length',     sublabel: 'Seconds per round',        default: 30,  min: 10, max: 300 },
    { key: 'countdownLength',type: 'number', label: 'Countdown Length', sublabel: 'Seconds before game starts',default: 5,  min: 0,  max: 60  },
    { key: 'steals',         type: 'number', label: 'Steals',           sublabel: 'Steals allowed',           default: 15,  min: 0,  max: 99  },
    { key: 'headquarters',   type: 'number', label: 'Headquarters',     sublabel: 'Number of HQs',            default: 2,   min: 0,  max: 20  },
    { key: 'multipliers',    type: 'multipliers' },
    { key: 'allowPlayerTeamSelection', type: 'checkbox', label: 'Allow Player Team Selection',
      sublabel: 'Players can pick their team from the game client', default: false },
    { key: 'aiBots', type: 'ai-bots' },
  ],
  // Bot context: describes capabilities available to server-side BotPlayer instances.
  // Only Constellation currently has implemented bot logic (ConstellationRoom handles
  // the aiBots option natively). Future games can add botContext and implement a
  // BotPlayer class that uses moveGenerator/stateEvaluator/applyMove.
  botContext: {
    types: ['random', 'greedy', 'minimax'],
    // moveGenerator(gs, teamIdx) => move[]   - return legal moves from current state
    // stateEvaluator(gs, teamIdx) => number  - higher = better for teamIdx
    // applyMove(gs, move) => gs              - pure state transition (no mutation)
    // isTerminal(gs) => boolean              - true when game is over
    // moveToMessage(move) => {type, data}    - Colyseus message to send the move
  },

  legacyRoom: 'ConstellationRoom',      // still a class in server.js
  routes: [
    { get: '/game/:roomId', file: 'index.html' },
  ],
  shell: { label: 'Constellation', page: 'game', order: 1 },
  admin: { option: 'Constellation', status: 'live', panel: 'constellation-settings', kick: true, assignTeam: true },
  test: { players: 3, create: { countdownLength: 0 }, patch: { rounds: 7, roundLength: 45 } },
});
