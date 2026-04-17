const { initializeGameState, playTurn, validatePlay } = require('./gameLogic');
const { getBotPlay, getRandomBotName, calculateBestMove } = require('./botLogic');


const rooms = {}; // All active game rooms

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++)
    code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function createRoom(isPublic = false, perfectBotPlays = false) {
  let code = generateRoomCode();
  while (rooms[code]) code = generateRoomCode();

  rooms[code] = {
    code,
    players: [],
    gameState: null,
    started: false,
    lastActivity: Date.now(),
    hostId: null,
    lastSetWinnerId: null,
    isPublic: isPublic,
    assistMode: false,
    isPractice: false,
    perfectBotPlays: perfectBotPlays
  };

  return rooms[code];
}

function joinRoom(code, playerName, socketId, token = null) {
  const room = rooms[code];
  if (!room) return { error: 'Room not found' };
  if (room.started) return { error: 'Game already started' };
  if (room.players.length >= 4) return { error: 'Room is full' };
  const existingPlayer = room.players.find(p =>
    token && p.reconnectToken === token
  );
  const player = {
    id: room.players.length,
    name: playerName,
    socketId,
    status: "connected",
    reconnectToken: token,
    cardCount: 0
  };
  room.players.push(player);
  if (room.players.length === 1) room.hostId = player.id;
  room.lastActivity = Date.now();
  return { success: true, player, room };
}

function findPublicRoom() {
  return Object.values(rooms).find(r =>
    r.isPublic && !r.started && r.players.length < 4
  ) || null;
}

function startGame(code, isPractice) {
  const room = rooms[code];
  if (!room) return { error: 'Room not found' };
  if (room.players.length !== 4) return { error: 'Need exactly 4 players' };
  const playerNames = room.players.map(p => p.name);
  const assistedPlayerId = room.players.find(p => !p.isBot)?.id ?? 0;
  room.gameState = initializeGameState(playerNames, isPractice, assistedPlayerId);
  room.started = true;
  return { success: true, gameState: room.gameState };
}

function handlePlay(code, socketId, cards) {
  const room = rooms[code];
  if (!room || !room.gameState) return { error: 'Game not found' };
  const player = room.players.find(p => p.socketId === socketId);
  if (!player) return { error: 'Player not found' };
  if (room.gameState.turnOrder[room.gameState.currentPlayerIndex] !== player.id) return { error: 'Not your turn' };
  if (cards !== null) {
    const validationError = validatePlay(room.gameState, cards);
    if (validationError) return { error: validationError };
  }
  const success = playTurn(room.gameState, cards);
  if (!success) return { error: 'Invalid play' };
  return { success: true, gameState: room.gameState };
}

function handlePass(code, socketId) {
  return handlePlay(code, socketId, null);
}

function removePlayer(socketId) {
  for (const code in rooms) {
    const room = rooms[code];
    const index = room.players.findIndex(p => p.socketId === socketId);
    if (index !== -1) {
      const player = room.players[index];
      room.players.splice(index, 1);
      if (room.players.length === 0) {
        delete rooms[code];
      } else {
        if (room.hostId === player.id) promoteHost(code);
      }
      return { code, room, player };
    }
  }
  return null;
}

function kickPlayer(code, targetPlayerId) {
  const room = rooms[code];
  if (!room) return null;
  const index = room.players.findIndex(p => p.id === targetPlayerId);
  if (index === -1) return null;
  const player = room.players[index];
  const kickedSocketId = player.socketId;
  room.players.splice(index, 1);
  if (room.hostId === player.id) promoteHost(code);
  return { kickedSocketId, player };
}

function promotePlayerToHost(code, targetPlayerId) {
  const room = rooms[code];
  if (!room) return null;
  const player = room.players.find(p => p.id === targetPlayerId);
  if (!player) return null;
  room.hostId = targetPlayerId;
  return { room, player };
}

function getRoom(code) {
  return rooms[code] || null;
}

function getRooms() {
  return rooms;
}

const LOBBY_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

function closeRoom(code) {
  const room = rooms[code];
  if (!room) return [];
  const socketIds = room.players.map(p => p.socketId);
  delete rooms[code];
  return socketIds;
}

function checkLobbyTimeouts() {
  const now = Date.now();
  const timedOut = [];
  for (const code in rooms) {
    const room = rooms[code];
    if (!room.started && now - room.lastActivity > LOBBY_TIMEOUT_MS) {
      timedOut.push(code);
    }
  }
  return timedOut;
}

function disconnectPlayer(socketId) {
  for (const code in rooms) {
    const room = rooms[code];
    const player = room.players.find(p => p.socketId === socketId);
    if (player) {
      player.status = 'disconnected';
      player.socketId = null;
      if (room.hostId === player.id) promoteHost(code);
      return { code, room, player };
    }
  }
  return null;
}

function reconnectPlayer(token, newSocketId) {
  for (const code in rooms) {
    const room = rooms[code];
    const player = room.players.find(p => p.reconnectToken === token);
    if (player) {
      // If the game is already over, don't allow reconnection.
      if (room.gameState && room.gameState.gameOver) {
        return null;
      }
      player.socketId = newSocketId;
      player.status = 'connected';
      return { code, room, player };
    }
  }
  return null;
}

function promoteHost(code) {
  const room = rooms[code];
  if (!room) return;
  const nextHost = room.players.find(p => p.status === 'connected');
  if (nextHost) {
    room.hostId = nextHost.id;
  }
}

function addBot(code) {
  const room = rooms[code];
  if (!room) return { error: 'Room not found' };
  if (room.started) return { error: 'Game already started' };
  if (room.players.length >= 4) return { error: 'Room is full' };

  const usedNames = room.players.map(p => p.name);
  const botName = getRandomBotName(usedNames);

  const bot = {
    id: room.players.length,
    name: botName,
    socketId: null,
    status: 'connected',
    reconnectToken: null,
    isBot: true,
  };

  room.players.push(bot);
  room.lastActivity = Date.now();
  return { success: true, bot, room };
}

function replaceWithBot(code, playerId) {
  const room = rooms[code];
  if (!room || !room.gameState) return null;

  const player = room.players.find(p => p.id === playerId);
  if (!player) return null;

  const usedNames = room.players.map(p => p.name);
  const originalName = player.name; // save BEFORE overwriting
  const botName = getRandomBotName(usedNames);

  player.replacedPlayerName = originalName;
  player.name = botName;
  player.socketId = null;
  player.status = 'connected';
  player.reconnectToken = null;
  player.isBot = true;

  return { room, player };
}

function removeBot(code, playerId, originalName, newSocketId, newToken) {
  const room = rooms[code];
  if (!room) return null;

  const player = room.players.find(p => p.id === playerId);
  if (!player || !player.isBot) return null;

  // Restore the human player into this slot, keeping the same hand in gameState
  player.name = originalName;
  player.socketId = newSocketId;
  player.status = 'connected';
  player.reconnectToken = newToken;
  player.isBot = false;
  player.replacedPlayerName = undefined;

  return { room, player };
}

function triggerBotTurns(code, onStateUpdate) {
  const room = rooms[code];
  if (!room || !room.gameState || room.gameState.gameOver) return;

  const currentPlayerId = room.gameState.turnOrder[room.gameState.currentPlayerIndex];
  const currentPlayer = room.players.find(p => p.id === currentPlayerId);

  if (!currentPlayer || !currentPlayer.isBot) return;

  // Small delay so bot turns don't feel instant
  setTimeout(() => {
    const gs = room.gameState;
    if (!gs || gs.gameOver) return;

    const botPlayer = gs.players[currentPlayerId];
    const decision = room.perfectBotPlays 
      ? calculateBestMove(botPlayer.hand, gs.currentPlay).play 
      : getBotPlay(botPlayer.hand, gs.currentPlay);

    const success = playTurn(gs, decision);
    if (!success) playTurn(gs, null);
    onStateUpdate(code);

    // Recurse in case the next player is also a bot
    triggerBotTurns(code, onStateUpdate);
  }, 1200); // 1.2 second delay between bot turns
}

function getSuggestedPlay(code, playerId) {
  const room = rooms[code];
  if (!room || !room.gameState) return { error: 'Game not found' };

  const gs = room.gameState;
  const playerState = gs.players[playerId];

  if (!playerState) return { error: 'Player not found' };

  const isPlayersTurn =
    gs.turnOrder[gs.currentPlayerIndex] === playerId;

  if (!isPlayersTurn) {
    return { error: 'Not your turn' };
  }

  if (!playerState.hand || playerState.hand.length === 0) {
    return { success: true, play: null, reason: "Waiting for cards to deal..." };
  }

  // IMPORTANT: clone hand so bot logic doesn't accidentally mutate anything
  const handCopy = [...playerState.hand];
  const currentPlayCopy = gs.currentPlay ? [...gs.currentPlay] : null;

  const suggested = calculateBestMove(handCopy, currentPlayCopy);

  return { success: true, play: suggested.play, reason: suggested.reason };
}

module.exports = { createRoom, joinRoom, findPublicRoom, startGame, handlePlay, handlePass, removePlayer, getRoom, getRooms, closeRoom, checkLobbyTimeouts, disconnectPlayer, reconnectPlayer, promoteHost, kickPlayer, promotePlayerToHost, addBot, replaceWithBot, removeBot, triggerBotTurns, getSuggestedPlay };
