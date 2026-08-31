const { initializeGameState, playTurn, validatePlay } = require('./gameLogic');
const { getBotPlay, getRandomBotName, calculateBestMove, generateRealisticUsername, computeSecretBotThinkDelay } = require('./botLogic');

const GAME_HARD_CAP_MS = 1 * 60 * 60 * 1000; // 1 hour hard cap
const GAME_OVER_CLOSE_MS = 120 * 1000; // 2 minutes — gives time for a rematch click

const rooms = {}; // All active game rooms

const MATCHMAKING_FALLBACK_MIN_MS = 15000;
const MATCHMAKING_FALLBACK_MAX_MS = 25000;
const MATCHMAKING_FALLBACK_PER_PLAYER_MS = 1200; // small nudge per other human online right now
const MATCHMAKING_FALLBACK_MAX_BONUS_MS = 10000; // caps it so a busier site never makes anyone wait too long

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++)
    code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function createRoom(isPublic = false, perfectBotPlays = false, timerEnabled = true) {
  let code = generateRoomCode();
  while (rooms[code]) code = generateRoomCode();

  rooms[code] = {
    code,
    players: [],
    nextPlayerId: 0,
    gameState: null,
    started: false,
    lastActivity: Date.now(),
    hostId: null,
    lastSetWinnerId: null,
    isPublic: isPublic,
    assistMode: false,
    isPractice: false,
    perfectBotPlays: perfectBotPlays,
    turnTimer: null,
    timerEnabled: timerEnabled,
    closing: false,
    hardCapTimer: null,
    matchmakingTimer: null,
    autoStartTimer: null,
    gameOverCloseTimer: null,
  };

  return rooms[code];
}

function joinRoom(code, playerName, socketId, token = null, deviceId = null) {
  const room = rooms[code];
  if (!room) return { error: 'Room not found' };
  if (room.started) return { error: 'Game already started' };
  if (room.players.length >= 4) return { error: 'Room is full' };
  const existingPlayer = room.players.find(p =>
    (token && p.reconnectToken === token) ||
    (deviceId && p.deviceId === deviceId)
  );
  if (existingPlayer) {
    existingPlayer.socketId = socketId;
    existingPlayer.isConnected = true;
    existingPlayer.status = 'connected';
    existingPlayer.reconnectToken = token;
    return { success: true, player: existingPlayer, room };
  }
  const player = {
    id: room.nextPlayerId++,
    name: playerName,
    socketId,
    deviceId,
    status: "connected",
    reconnectToken: token,
    cardCount: 0,
    disconnectTimer: null,
    isConnected: true,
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

function findActiveRoomForDevice(deviceId) {
  if (!deviceId) return null;
  for (const code in rooms) {
    const room = rooms[code];
    const player = room.players.find(p => p.deviceId === deviceId);
    if (player && room.started && room.gameState && !room.gameState.gameOver) {
      return { room, player };
    }
  }
  return null;
}

function getOnlineHumanCount() {
  return Object.values(rooms).reduce(
    (sum, r) => sum + r.players.filter(p => !p.isBot && p.isConnected).length,
    0
  );
}

function scheduleMatchmakingFallback(code, onNoOpponentFound) {
  const room = rooms[code];
  if (!room || !room.isPublic || room.started || room.closing) return;
  if (room.players.length >= 4) return;
  if (room.matchmakingTimer) clearTimeout(room.matchmakingTimer);

  const othersOnline = Math.max(0, getOnlineHumanCount() - room.players.filter(p => !p.isBot && p.isConnected).length);
  const bonus = Math.min(othersOnline * MATCHMAKING_FALLBACK_PER_PLAYER_MS, MATCHMAKING_FALLBACK_MAX_BONUS_MS);
  const delay = MATCHMAKING_FALLBACK_MIN_MS + bonus + Math.random() * (MATCHMAKING_FALLBACK_MAX_MS - MATCHMAKING_FALLBACK_MIN_MS);

  room.matchmakingTimer = setTimeout(() => {
    const r = rooms[code];
    if (!r || r.started || r.closing) return;
    r.matchmakingTimer = null;
    if (r.players.length >= 4) return;
    onNoOpponentFound(code);
  }, delay);
}

function clearMatchmakingFallback(code) {
  const room = rooms[code];
  if (room && room.matchmakingTimer) {
    clearTimeout(room.matchmakingTimer);
    room.matchmakingTimer = null;
  }
}

function startGame(code, isPractice) {
  const room = rooms[code];
  if (!room) return { error: 'Room not found' };
  if (room.players.length !== 4) return { error: 'Need exactly 4 players' };
  const assistedPlayerId = room.players.find(p => !p.isBot)?.id ?? room.players[0].id;
  // Pass the full player objects, not just names
  room.gameState = initializeGameState(room.players, isPractice, assistedPlayerId);
  room.started = true;
  return { success: true, gameState: room.gameState };
}

function resetRoomForRematch(code) {
  const room = rooms[code];
  if (!room) return { error: 'Room not found' };
  if (room.players.length !== 4) return { error: 'Need exactly 4 players' };
  if (!room.gameState || !room.gameState.gameOver) return { error: 'Match still in progress' };

  if (room.gameOverCloseTimer) {
    clearTimeout(room.gameOverCloseTimer);
    room.gameOverCloseTimer = null;
  }
  if (room.turnTimer) {
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
  }

  room.closing = false;
  room.winnerLogged = false;
  room.started = false;
  room.gameState = null;
  room.lastTimedOutPlayerId = null;

  return { success: true };
}

function handlePlay(code, socketId, cards, onStateUpdate) {
  const room = rooms[code];
  if (!room || !room.gameState) return { error: 'Game not found' };
  
  const player = room.players.find(p => p.socketId === socketId);
  if (!player) return { error: 'Player not found' };
  
  if (room.gameState.turnOrder[room.gameState.currentPlayerIndex] !== player.id) {
    return { error: 'Not your turn' };
  }

  if (cards !== null) {
    const validationError = validatePlay(room.gameState, cards);
    if (validationError) return { error: validationError };
  } else {
    if (room.gameState.currentPlay === null) {
      return { error: "You must lead the round - you cannot pass." };
    }
  }

  // Inside handlePlay (Replace the old timer logic with this)
  const success = playTurn(room.gameState, cards);
  if (!success) return { error: 'Invalid play logic' };

  // Start the timer for the next person
  startTurnTimer(code, onStateUpdate); 

  return { success: true, gameState: room.gameState };
}

function handlePass(code, socketId, onStateUpdate) {
  return handlePlay(code, socketId, null, onStateUpdate);
}

function removePlayer(socketId) {
  for (const code in rooms) {
    const room = rooms[code];
    const index = room.players.findIndex(p => p.socketId === socketId);
    if (index !== -1) {
      const player = room.players[index];
      room.players.splice(index, 1);
      if (room.players.length === 0 || room.players.every(p => p.isBot)) {
        if (room.matchmakingTimer) clearTimeout(room.matchmakingTimer);
        if (room.autoStartTimer) clearTimeout(room.autoStartTimer);
        delete rooms[code];
        return { code, room, player, roomClosed: true };
      }
      if (room.hostId === player.id) promoteHost(code);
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
  if (room && room.turnTimer) {
    clearTimeout(room.turnTimer); // Stop the timer from firing after room is gone
    room.turnTimer = null;
  }
  if (room.hardCapTimer) {
    clearTimeout(room.hardCapTimer);
    room.hardCapTimer = null;
  }
  if (room.matchmakingTimer) {
    clearTimeout(room.matchmakingTimer);
    room.matchmakingTimer = null;
  }
  if (room.autoStartTimer) {
    clearTimeout(room.autoStartTimer);
    room.autoStartTimer = null;
  }
  if (room.gameOverCloseTimer) {
    clearTimeout(room.gameOverCloseTimer);
    room.gameOverCloseTimer = null;
  }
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

function disconnectPlayer(socketId, onStateUpdate) {
  for (const code in rooms) {
    const room = rooms[code];
    const player = room.players.find(p => p.socketId === socketId);
    if (player) {
      player.status = 'disconnected';
      player.isConnected = false;
      player.socketId = null;

      if (!room.started) {
        // Lobby: remove immediately, no reconnect possible
        const idx = room.players.findIndex(p => p.id === player.id);
        if (idx !== -1) room.players.splice(idx, 1);
        if (room.players.length === 0 || room.players.every(p => p.isBot)) {
          if (room.matchmakingTimer) clearTimeout(room.matchmakingTimer);
          if (room.autoStartTimer) clearTimeout(room.autoStartTimer);
          delete rooms[code];
          return { code, room, player, roomClosed: true };
        }
        if (room.hostId === player.id) promoteHost(code);
        onStateUpdate?.(code, room);
        return { code, room, player };
      }

      // In-game: mark disconnected, bot replacement handled in index.js
      if (room.hostId === player.id) promoteHost(code);
      return { code, room, player };
    }
  }
  return null;
}

function reconnectPlayer(token, newSocketId) {
  console.log('[RECONNECT] Searching for token:', token);
  for (const code in rooms) {
    const room = rooms[code];
    console.log(`[RECONNECT] Room ${code} - started: ${room.started}, players:`, 
      room.players.map(p => ({ id: p.id, name: p.name, token: p.reconnectToken, isBot: p.isBot }))
    );
    const player = room.players.find(p => p.reconnectToken === token);
    
    if (player) {
      // Never reconnect into a lobby — only active games
      console.log('[RECONNECT] Token matched player:', player.id, player.name);
      if (!room.started) { console.log('[RECONNECT] Blocked - room not started'); return null; }
      if (room.gameState && room.gameState.gameOver) { console.log('[RECONNECT] Blocked - game over'); return null; }

      // Clear timers only for the room the player is in
      if (room.cleanupTimer) {
        clearTimeout(room.cleanupTimer);
        room.cleanupTimer = null;
      }
      if (player.disconnectTimer) {
        clearTimeout(player.disconnectTimer);
        player.disconnectTimer = null;
      }

      player.isConnected = true;
      player.isBot = false;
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
    id: room.nextPlayerId++,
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

function addSecretBot(code) {
  const room = rooms[code];
  if (!room) return { error: 'Room not found' };
  if (!room.isPublic) return { error: 'Secret bots are only for public matchmaking rooms' };
  if (room.started) return { error: 'Game already started' };
  if (room.players.length >= 4) return { error: 'Room is full' };

  const usedNames = room.players.map(p => p.name);
  const botName = generateRealisticUsername(usedNames);

  const bot = {
    id: room.nextPlayerId++,
    name: botName,
    socketId: null,
    status: 'connected',
    reconnectToken: null,
    isBot: true,        // keeps every existing AI-trigger code path working unmodified
    isSecretBot: true,  // internal-only — never sent to the client
    isConnected: true,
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

  // 1. DO NOT set player.reconnectToken = null (Removed that line)
  
  // 2. Mark as bot and set status
  player.isBot = true;
  player.status = 'connected'; 
  player.socketId = null; 
  
  // 3. Update the name with the .cyn suffix
  player.replacedPlayerName = player.name; 
  player.name = `${player.name}.cyn`; 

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
  if (!room || !room.gameState || room.gameState.gameOver || room.closing || !rooms[code]) return;

  const currentPlayerId = room.gameState.turnOrder[room.gameState.currentPlayerIndex];
  const currentPlayer = room.players.find(p => p.id === currentPlayerId);

  if (!currentPlayer || !currentPlayer.isBot) return;

  const botPlayerState = room.gameState.players[currentPlayerId];
  const delay = currentPlayer.isSecretBot
    ? computeSecretBotThinkDelay(botPlayerState ? botPlayerState.hand : [], room.gameState.currentPlay)
    : 1200;

  setTimeout(() => {
    const gs = room.gameState;
    if (!gs || gs.gameOver) return;

    const botPlayer = gs.players[currentPlayerId];
    
    // Bots use the core logic to decide
    let decision = room.perfectBotPlays 
      ? calculateBestMove(botPlayer.hand, gs.currentPlay).play 
      : getBotPlay(botPlayer.hand, gs.currentPlay);

    // EMERGENCY CHECK: If it's the first turn and the bot's logic didn't pick the 3 of Spades,
    // we force it to play the 3 of Spades as a single to prevent the game from freezing.
    const isFirstTurn = gs.currentPlay === null && Object.values(gs.players).every(p => p.hand.length === 13);
    if (isFirstTurn && decision) {
       const has3S = decision.some(c => c.rank === '3' && c.suit === 'spades');
       if (!has3S) {
         decision = [botPlayer.hand.find(c => c.rank === '3' && c.suit === 'spades')];
       }
    }

    const success = playTurn(gs, decision);
    if (!success) playTurn(gs, null); // Force a pass if something went wrong
    
    onStateUpdate(code);
    triggerBotTurns(code, onStateUpdate);
    startTurnTimer(code, onStateUpdate);
  }, delay);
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

function startTurnTimer(code, onStateUpdate) {
  const room = rooms[code];
  if (!room || !room.gameState || room.gameState.gameOver || room.closing) return;

  // Always clear any existing timer first
  if (room.turnTimer) {
    clearTimeout(room.turnTimer);
    room.turnTimer = null;
  }

  if (!room.timerEnabled) return;

  const activePlayerId = room.gameState.turnOrder[room.gameState.currentPlayerIndex];
  const activePlayer = room.players.find(p => p.id === activePlayerId);

  // Secret bots: show a real-looking countdown so a matchmade match never looks
  // different from a real 4-human game — but don't actually enforce a timeout,
  // the bot's own think-delay in triggerBotTurns already handles its pacing.
  if (activePlayer && activePlayer.isSecretBot) {
    room.turnStartTime = Date.now();
    return;
  }

  // Disclosed bots (explicitly added by the host) or a missing/disconnected
  // player: no visible timer needed.
  if (!activePlayer || activePlayer.isBot || !activePlayer.isConnected) {
    room.turnStartTime = null;
    return;
  }

  room.turnStartTime = Date.now();

  room.turnTimer = setTimeout(() => {
    const r = rooms[code];
    if (!r || !r.gameState || r.gameState.gameOver || r.closing) return;
    if (!r.timerEnabled) return;

    const gs = r.gameState;
    // Safety check: make sure it's still the same player's turn
    if (gs.turnOrder[gs.currentPlayerIndex] !== activePlayerId) return;

    const playerState = gs.players[activePlayerId];

    if (!gs.currentPlay || gs.currentPlay.length === 0) {
      // Must lead — auto-play lowest card
      if (playerState && playerState.hand.length > 0) {
        const sortedHand = [...playerState.hand].sort((a, b) => a.value - b.value);
        playTurn(gs, [sortedHand[0]]);
      }
    } else {
      // Force pass
      playTurn(gs, null);
    }

    if (onStateUpdate) {
      room.lastTimedOutPlayerId = activePlayerId; 
      
      // 1. Start the timer for the NEXT person FIRST to reset 'turnStartTime'
      startTurnTimer(code, onStateUpdate); 
      
      // 2. NOW broadcast the update so everyone gets the fresh 30s start time
      onStateUpdate(code); 
      
      // 3. Finally handle any bots
      triggerBotTurns(code, onStateUpdate);
    }
  }, 30000);
}

function scheduleHardCap(code, emitRoomClosed) {
  const room = rooms[code];
  if (!room) return;
  if (room.hardCapTimer) clearTimeout(room.hardCapTimer);
  room.hardCapTimer = setTimeout(() => {
    const r = rooms[code];
    if (!r || r.closing) return;
    r.closing = true;
    emitRoomClosed(code, 'The game session expired after 1 hour. Thanks for playing!');
    closeRoom(code);
  }, GAME_HARD_CAP_MS);
}

module.exports = {
  createRoom, joinRoom, findPublicRoom, startGame, resetRoomForRematch, handlePlay, handlePass,
  removePlayer, getRoom, getRooms, closeRoom, checkLobbyTimeouts, disconnectPlayer, reconnectPlayer,
  promoteHost, kickPlayer, promotePlayerToHost, addBot, addSecretBot, replaceWithBot, removeBot,
  triggerBotTurns, getSuggestedPlay, startTurnTimer, scheduleHardCap, GAME_OVER_CLOSE_MS,
  findActiveRoomForDevice, scheduleMatchmakingFallback, clearMatchmakingFallback,
};