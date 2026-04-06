const { initializeGameState, playTurn } = require('./gameLogic');

const rooms = {}; // All active game rooms

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++)
    code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function createRoom() {
  let code = generateRoomCode();
  while (rooms[code]) code = generateRoomCode(); // Ensure unique code
  rooms[code] = {
    code,
    players: [],   // { id, name, socketId }
    gameState: null,
    started: false,
    lastActivity: Date.now(),
    hostId: null
  };
  return rooms[code];
}

function joinRoom(code, playerName, socketId, token = null) {
  const room = rooms[code];
  if (!room) return { error: 'Room not found' };
  if (room.started) return { error: 'Game already started' };
  if (room.players.length >= 4) return { error: 'Room is full' };
  const player = {
    id: room.players.length,
    name: playerName,
    socketId,
    status: "connected",
    reconnectToken: token
  };
  room.players.push(player);
  if (room.players.length === 1) room.hostId = player.id;
  room.lastActivity = Date.now();
  return { success: true, player, room };
}

function startGame(code) {
  const room = rooms[code];
  if (!room) return { error: 'Room not found' };
  if (room.players.length !== 4) return { error: 'Need exactly 4 players' };
  const playerNames = room.players.map(p => p.name);
  room.gameState = initializeGameState(playerNames);
  room.started = true;
  return { success: true, gameState: room.gameState };
}

function handlePlay(code, socketId, cards) {
  const room = rooms[code];
  if (!room || !room.gameState) return { error: 'Game not found' };
  const player = room.players.find(p => p.socketId === socketId);
  if (!player) return { error: 'Player not found' };
  if (room.gameState.currentPlayerIndex !== player.id) return { error: 'Not your turn' };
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

module.exports = { createRoom, joinRoom, startGame, handlePlay, handlePass, removePlayer, getRoom, getRooms, closeRoom, checkLobbyTimeouts, disconnectPlayer, reconnectPlayer, promoteHost, kickPlayer, promotePlayerToHost };
