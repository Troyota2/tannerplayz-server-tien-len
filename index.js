const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const {
  createRoom, joinRoom, findPublicRoom, startGame, resetRoomForRematch, handlePlay, handlePass,
  removePlayer, getRoom, getRooms, closeRoom, checkLobbyTimeouts, disconnectPlayer, reconnectPlayer,
  promoteHost, kickPlayer, promotePlayerToHost, addBot, addSecretBot, replaceWithBot, removeBot,
  triggerBotTurns, getSuggestedPlay, startTurnTimer, scheduleHardCap, GAME_OVER_CLOSE_MS,
  findActiveRoomForDevice, scheduleMatchmakingFallback, clearMatchmakingFallback,
} = require('./gameRoom');
const { isBomb } = require('./gameLogic');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "https://tannerplayz.com", methods: ["GET", "POST"] },
  path: "/tien-len/socket.io"
});

// --- USERNAME VALIDATION ---

const { BLOCK_ANYWHERE, BLOCK_WHOLE_WORD } = require('./bannedWords');

function containsBannedWord(name) {
  // 1. Squash out everything but letters, so "s_h_i_t" becomes "shit"
  const squashed = name.toLowerCase().replace(/[^a-z]/g, '');
  if (BLOCK_ANYWHERE.some(word => squashed.includes(word))) return true;

  // 2. Split the name into words: on _, -, digits, and camelCase ("BigDick" -> "Big Dick")
  const words = name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/);
  return words.some(word => BLOCK_WHOLE_WORD.includes(word));
}

function isValidUsername(name) {
  if (!name) return 'Please enter a username.';
  if (name.length < 2 || name.length > 16) return 'Username must be 2–16 characters.';
  if (!/^[a-zA-Z0-9_-]+$/.test(name)) return 'Username contains invalid characters (no spaces).';
  if (containsBannedWord(name)) return 'Username contains inappropriate language.';
  return null;
}

function getUniqueName(baseName, players) {
  const lowerNames = players.map(p => p.name.toLowerCase());
  if (!lowerNames.includes(baseName.toLowerCase())) {
    return baseName;
  }
  let i = 2;
  let newName;
  do {
    newName = `${baseName}(${i})`;
    i++;
  } while (lowerNames.includes(newName.toLowerCase()));
  return newName;
}

function maskPlayersForClient(players, { hideSecretBot = false } = {}) {
  return players
    .filter(p => !(hideSecretBot && p.isSecretBot))
    .map(p => ({
      id: p.id,
      name: p.name,
      status: p.status,
      isBot: p.isSecretBot ? false : !!p.isBot,
    }));
}

// --- GAME LOGIC ---

const activityLog = [];
function logActivity(msg) {
  activityLog.unshift({ time: new Date().toISOString(), msg });
  if (activityLog.length > 50) activityLog.pop();
}

// --- STATUS PAGE ---
// The page's HTML lives in statusPage.js; this just gathers the numbers.
const { renderStatusPage } = require('./statusPage');

const STATUS_GAME = {
  name: 'Tiến Lên',
  path: 'tien-len',
  maxPlayers: 4,
  blurb: 'Vietnam\'s national card game. Four players race to empty their hands by beating the last play, and bombs can flip the whole table.',
  tags: ['4 PLAYERS', 'BOTS', 'NO ACCOUNT'],
};

function getStatusData() {
  const rooms = Object.values(getRooms());
  return {
    players: rooms.reduce((sum, r) => sum + r.players.filter(p => !p.isBot).length, 0),
    rooms: rooms
      .filter(r => r.isPublic)
      .map(r => ({ code: maskCode(r.code), players: r.players.length, started: r.started })),
    uptimeSeconds: Math.floor(process.uptime()),
    activity: activityLog.slice(0, 15),
  };
}

app.get('/tien-len', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.send(renderStatusPage(STATUS_GAME, getStatusData()));
});

// Small summary for the servers hub. No player names or activity log.
app.get('/tien-len/status.json', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { players, rooms, uptimeSeconds } = getStatusData();
  res.json({ ok: true, game: STATUS_GAME.name, players, publicRooms: rooms.length, uptimeSeconds });
});

setInterval(() => {
  const timedOut = checkLobbyTimeouts();
  for (const code of timedOut) {
    const socketIds = closeRoom(code);
    for (const sid of socketIds) {
      io.to(sid).emit('room_closed', { reason: 'Lobby timed out due to inactivity.' });
    }
    logActivity(`Room ${maskCode(code)} closed due to inactivity`);
  }
}, 60 * 1000);

io.on('connection', (socket) => {
  console.log(`Player connected: ${socket.id}`);
  socket.on('create_room', ({ playerName, token, deviceId, isPublic, assistMode, isPractice, perfectBotPlays, timerEnabled }) => {
    const error = isValidUsername(playerName);
    const activeElsewhere = findActiveRoomForDevice(deviceId);
    if (activeElsewhere) {
      socket.emit('error', 'You already have a game in progress elsewhere. Reconnect to that game first.');
      return;
    }
    if (error) {
      socket.emit('error', error);
      return;
    }
    const actualPerfectBots = !isPublic && !!perfectBotPlays;
    const room = createRoom(!!isPublic, actualPerfectBots, !!timerEnabled);
    room.assistMode = !!assistMode;
    room.isPractice = !!isPractice;
    playerName = getUniqueName(playerName, room.players);
    const result = joinRoom(room.code, playerName, socket.id, token, deviceId);
    if (result.error) { socket.emit('error', result.error); return; }
    socket.join(room.code);
    socket.emit('room_created', { 
      code: room.code, 
      player: result.player, 
      token: result.player.reconnectToken,
      assistMode: room.assistMode,
      isPractice: room.isPractice,
      perfectBotPlays: room.perfectBotPlays
    });
    logActivity(`Room ${maskCode(room.code)} created by ${playerName}${room.isPractice ? ' (Practice Mode)' : ''}${actualPerfectBots ? ' (Perfect Bots ON)' : ''}`);
    if (isPublic) {
      scheduleMatchmakingFallback(room.code, handleNoOpponentFound);
    }
  });
  socket.on('join_room', ({ code, playerName, token, deviceId }) => {
    const error = isValidUsername(playerName);
    const activeElsewhere = findActiveRoomForDevice(deviceId);
    if (activeElsewhere) {
      socket.emit('error', 'You already have a game in progress elsewhere. Reconnect to that game first.');
      return;
    }
    if (error) {
      socket.emit('error', error);
      return;
    }
    const room = getRoom(code.toUpperCase());
    if (!room) {
      socket.emit('error', 'Room not found');
      return;
    }
    const existing = room.players.find(p => p.deviceId === deviceId);
    if (existing) {
      const result = joinRoom(room.code, existing.name, socket.id, token, deviceId);
      socket.join(room.code);
      socket.emit('join_ack', {
        code: room.code,
        player: result.player,
        token: result.player.reconnectToken,
        isPublic: room.isPublic,
      });
      return;
    }
    playerName = getUniqueName(playerName, room.players);
    const result = joinRoom(room.code, playerName, socket.id, token, deviceId);
    if (result.error) {
      socket.emit('error', result.error);
      return;
    }
    socket.join(room.code);
    socket.emit('join_ack', {
      code: room.code,
      player: result.player,
      token: result.player.reconnectToken,
      isPublic: room.isPublic,
    });

    io.to(room.code).emit('player_joined', {
      players: maskPlayersForClient(room.players),
      newPlayer: result.player.name,
      hostId: room.hostId
    });

    clearMatchmakingFallback(room.code);
    if (room.isPublic) maybeAutoStartPublicRoom(room.code);

    logActivity(`${playerName} joined room ${maskCode(room.code)}`);
  });
  socket.on('find_match', ({ playerName, token, deviceId }) => {
    const error = isValidUsername(playerName);
    const activeElsewhere = findActiveRoomForDevice(deviceId);
    if (activeElsewhere) {
      socket.emit('error', 'You already have a game in progress elsewhere. Reconnect to that game first.');
      return;
    }
    if (error) {
      socket.emit('error', error);
      return;
    }
    let publicRoom = findPublicRoom();
    if (!publicRoom) {
      socket.emit('find_match_result', { found: false });
      return;
    }
    // FIX: was `room.players` (undefined), must be `publicRoom.players`
    const isDuplicate = publicRoom.players.some(p => p.deviceId === deviceId);
    if (isDuplicate) {
      return socket.emit('error_message', 'You are already in this room in another tab.');
    }
    playerName = getUniqueName(playerName, publicRoom.players); // also add this — was missing
    const result = joinRoom(publicRoom.code, playerName, socket.id, token, deviceId, deviceId);
    if (result.error) {
      socket.emit('find_match_result', { found: false });
      return;
    }
    socket.join(publicRoom.code);
    io.to(publicRoom.code).emit('player_joined', {
      players: maskPlayersForClient(publicRoom.players),
      newPlayer: result.player.name,
      hostId: publicRoom.hostId
    });
    socket.emit('find_match_result', {
      found: true,
      code: publicRoom.code,
      player: result.player,
      hostId: publicRoom.hostId
    });
    clearMatchmakingFallback(publicRoom.code);
    maybeAutoStartPublicRoom(publicRoom.code);
    logActivity(`${playerName} joined public matchmaking`);
  });
  socket.on('leave_lobby', (code) => {
    const result = removePlayer(socket.id);
    if (!result) return;
    socket.leave(code);
    if (result.roomClosed) {
      logActivity(`Room ${maskCode(code)} closed after ${result.player.name} left`);
      return;
    }
    io.to(code).emit('player_joined', {
      players: maskPlayersForClient(result.room.players),
      hostId: result.room.hostId
    });
    logActivity(`${result.player.name} left room ${maskCode(code)}`);
  });

  socket.on('kick_player', ({ code, targetPlayerId }) => {
    const room = getRoom(code);
    if (!room) return;
    const requester = room.players.find(p => p.socketId === socket.id);
    if (!requester || requester.id !== room.hostId) return; // Only host can kick
    const result = kickPlayer(code, targetPlayerId);
    if (!result) return;
    if (result.kickedSocketId) {
      io.to(result.kickedSocketId).emit('kicked', { reason: 'You were kicked by the host.' });
    }
    io.to(code).emit('player_joined', {
      players: maskPlayersForClient(room.players),
      hostId: room.hostId
    });
    logActivity(`${result.player.name} was kicked from room ${maskCode(code)}`);
  });

  socket.on('promote_host', ({ code, targetPlayerId }) => {
    const room = getRoom(code);
    if (!room) return;
    const requester = room.players.find(p => p.socketId === socket.id);
    if (!requester || requester.id !== room.hostId) return;
    const result = promotePlayerToHost(code, targetPlayerId);
    if (!result) return;
    io.to(code).emit('player_joined', {
      players: maskPlayersForClient(result.room.players),
      hostId: result.room.hostId
    });
    logActivity(`${requester.name} promoted ${result.player.name} to host in room ${maskCode(code)}`);
  });

  socket.on('fill_and_start', ({ code, assistMode, perfectBotPlays, timerEnabled }) => {
    const room = getRoom(code);
    if (!room) return;
    const requester = room.players.find(p => p.socketId === socket.id);
    if (!requester || requester.id !== room.hostId) return;

    if (!room.isPublic) {
      room.assistMode = room.isPractice ? true : !!assistMode;
      room.perfectBotPlays = !!perfectBotPlays;
      room.timerEnabled = timerEnabled !== undefined ? !!timerEnabled : room.timerEnabled;
    }

    const emptySlots = 4 - room.players.length;
    for (let i = 0; i < emptySlots; i++) addBot(code);

    const result = startGame(code, room.isPractice);
    if (result.error) { socket.emit('error', result.error); return; }

    scheduleHardCap(code, (roomCode, reason) => {
      io.to(roomCode).emit('room_closed', { reason });
      logActivity(`Room ${maskCode(roomCode)} closed: session expired`);
    });

    room.players.forEach(player => {
      if (player.isBot) return;
      const playerSocket = io.sockets.sockets.get(player.socketId);
      if (playerSocket) {
        playerSocket.emit('game_started', {
          hand: result.gameState.players[player.id].hand,
          currentPlayerIndex: result.gameState.currentPlayerIndex,
          turnOrder: result.gameState.turnOrder,
          timerEnabled: room.timerEnabled,
          players: room.players.map(p => ({
            id: p.id,
            name: p.name,
            cardCount: result.gameState.players[p.id].hand.length ?? 0,
            isBot: p.isSecretBot ? false : (p.isBot || false),
            passed: false
          }))
        });
      }
    });

    triggerBotTurns(code, broadcastGameState);
    startTurnTimer(code, broadcastGameState);
    logActivity(`${requester.name} filled ${emptySlots} bot(s) and started room ${maskCode(code)}`);
  });

  socket.on('start_game', ({ code, assistMode, perfectBotPlays, timerEnabled }) => {
    const room = getRoom(code.toUpperCase());
    if(!room) return;
    const requester = room.players.find(p => p.socketId === socket.id);
    if (!requester || requester.id !== room.hostId) { socket.emit('error', 'Only the host can start the game'); return; }

    if (!room.isPublic) {
      room.assistMode = room.isPractice ? true : !!assistMode;
      room.perfectBotPlays = !!perfectBotPlays;
      room.timerEnabled = timerEnabled !== undefined ? !!timerEnabled : room.timerEnabled;
    }

    const result = startGame(code.toUpperCase(), room.isPractice);
    if (result.error) { socket.emit('error', result.error); return; }

    scheduleHardCap(code, (roomCode, reason) => {
      io.to(roomCode).emit('room_closed', { reason });
      logActivity(`Room ${maskCode(roomCode)} closed: session expired`);
    });

    room.players.forEach(player => {
      const playerSocket = io.sockets.sockets.get(player.socketId);
      if (playerSocket) {
        playerSocket.emit('game_started', {
          hand: result.gameState.players[player.id].hand,
          currentPlayerIndex: result.gameState.currentPlayerIndex,
          hasStarterCard: result.gameState.players[player.id].hand.some(c => c.rank === '3' && c.suit === 'spades'),
          turnOrder: result.gameState.turnOrder,
          timerEnabled: room.timerEnabled,
          players: room.players.map(p => ({
            id: p.id,
            name: p.name,
            cardCount: result.gameState.players[p.id].hand.length ?? 0,
            isBot: p.isSecretBot ? false : (p.isBot || false),
            passed: false
          }))
        });
      }
    });
    triggerBotTurns(code.toUpperCase(), broadcastGameState);
    startTurnTimer(code.toUpperCase(), broadcastGameState);
  });

  // --- PUBLIC MATCHMAKING: secret bot fallback + auto-start ---

  function startPublicMatch(code) {
    const room = getRoom(code);
    if (!room) return;
    const result = startGame(code, false);
    if (result.error) return;

    scheduleHardCap(code, (roomCode, reason) => {
      io.to(roomCode).emit('room_closed', { reason });
      logActivity(`Room ${maskCode(roomCode)} closed: session expired`);
    });

    room.players.forEach(player => {
      if (player.isBot) return;
      const playerSocket = io.sockets.sockets.get(player.socketId);
      if (playerSocket) {
        playerSocket.emit('game_started', {
          hand: result.gameState.players[player.id].hand,
          currentPlayerIndex: result.gameState.currentPlayerIndex,
          hasStarterCard: result.gameState.players[player.id].hand.some(c => c.rank === '3' && c.suit === 'spades'),
          turnOrder: result.gameState.turnOrder,
          timerEnabled: room.timerEnabled,
          players: room.players.map(p => ({
            id: p.id,
            name: p.name,
            cardCount: result.gameState.players[p.id].hand.length ?? 0,
            isBot: p.isSecretBot ? false : (p.isBot || false),
            passed: false
          }))
        });
      }
    });

    triggerBotTurns(code, broadcastGameState);
    startTurnTimer(code, broadcastGameState);
    logActivity(`Matchmade room ${maskCode(code)} auto-started`);
  }

  function maybeAutoStartPublicRoom(code) {
    const room = getRoom(code);
    if (!room || !room.isPublic || room.started || room.closing) return;
    if (room.players.length !== 4) return;
    if (room.autoStartTimer) return;

    room.autoStartTimer = setTimeout(() => {
      room.autoStartTimer = null;
      const r = getRoom(code);
      if (!r || r.started || r.closing || r.players.length !== 4) return;
      startPublicMatch(code);
    }, 3000);
  }

  function handleNoOpponentFound(code) {
    const room = getRoom(code);
    if (!room || room.started || room.closing) return;
    if (room.players.length >= 4) return;

    const result = addSecretBot(code);
    if (result.error) return;

    io.to(code).emit('player_joined', {
      players: maskPlayersForClient(room.players),
      newPlayer: result.bot.name,
      hostId: room.hostId,
    });
    logActivity(`${result.bot.name} joined room ${maskCode(code)}`);

    if (room.players.length < 4) {
      scheduleMatchmakingFallback(code, handleNoOpponentFound);
    } else {
      maybeAutoStartPublicRoom(code);
    }
  }

  socket.on('play_cards', ({ code, cards }) => {
    const result = handlePlay(code.toUpperCase(), socket.id, cards, broadcastGameState);
    if (result.error) { socket.emit('error', result.error); return; }
    broadcastGameState(code.toUpperCase());
    triggerBotTurns(code.toUpperCase(), broadcastGameState);
  });

  socket.on('pass_turn', (code) => {
    const result = handlePass(code.toUpperCase(), socket.id, broadcastGameState);
    if (result.error) { socket.emit('error', result.error); return; }
    broadcastGameState(code.toUpperCase());
    triggerBotTurns(code.toUpperCase(), broadcastGameState);
  });

  socket.on('set_assist_mode', ({ code, enabled }) => {
    const room = getRoom(code);
    if (!room) return;
    const player = room.players.find(p => p.socketId === socket.id);
    if (!player) return;
    if (player.id !== room.hostId) return;
    room.assistMode = !!enabled;
    broadcastGameState(code);
  });

  socket.on('request_suggestion', ({ code }) => {
    const room = getRoom(code);
    if (!room) {
      socket.emit('suggestion_result', { error: 'Room not found' });
      return;
    }
    const player = room.players.find(p => p.socketId === socket.id);
    if (!player) {
      socket.emit('suggestion_result', { error: 'Player not found' });
      return;
    }
    const result = getSuggestedPlay(code, player.id);
    socket.emit('suggestion_result', result);
  });

  socket.on('rematch', ({ code }) => {
    const upperCode = code.toUpperCase();
    const room = getRoom(upperCode);
    if (!room) { socket.emit('error', 'Room no longer available'); return; }
    const requester = room.players.find(p => p.socketId === socket.id);
    if (!requester) { socket.emit('error', 'Room no longer available'); return; }
    if (!room.isPublic && requester.id !== room.hostId) { socket.emit('error', 'Only the host can start a rematch'); return; }

    const result = resetRoomForRematch(upperCode);
    if (result.error) { socket.emit('error', result.error); return; }

    const secretBots = room.players.filter(p => p.isSecretBot);

    io.to(upperCode).emit('rematch_ready', {
      code: upperCode,
      players: maskPlayersForClient(room.players, { hideSecretBot: secretBots.length > 0 }),
      hostId: room.hostId,
    });
    logActivity(`Rematch requested in room ${maskCode(upperCode)} — back to lobby`);

    secretBots.forEach(bot => {
      const rejoinDelay = 2000 + Math.random() * 6000; // 2–8s — like a real player clicking rematch too
      setTimeout(() => {
        const r = getRoom(upperCode);
        if (!r || r.started || r.closing) return;
        const stillThere = r.players.find(p => p.id === bot.id);
        if (!stillThere) return;

        io.to(upperCode).emit('player_joined', {
          players: maskPlayersForClient(r.players),
          newPlayer: stillThere.name,
          hostId: r.hostId,
        });

        if (r.isPublic) maybeAutoStartPublicRoom(upperCode);
      }, rejoinDelay);
    });

    if (secretBots.length === 0 && room.isPublic) {
      maybeAutoStartPublicRoom(upperCode);
    }
  });

  socket.on('disconnect', () => {
    const result = disconnectPlayer(socket.id, (code, room) => {
      io.to(code).emit('player_joined', {
        players: maskPlayersForClient(room.players),
        hostId: room.hostId
      });
    });
    if (!result) return;

    const { code, room, player } = result;
    const originalNameBeforeBot = player.name;

    const realName = player.replacedPlayerName || player.name;
    logActivity(`${realName} disconnected from room ${maskCode(code)}`);

    if (!room.started) {
      // Already removed and notified by disconnectPlayer's onStateUpdate callback
      return;
    }

    // Notify everyone of the in-game disconnect (shows "Reconnecting..." during game)
    io.to(code).emit('player_joined', {
      players: maskPlayersForClient(room.players),
      hostId: room.hostId
    });
    broadcastGameState(code);

    // Close the room if no humans remain
    const anyHumanConnected = room.players.some(p => !p.isBot && p.isConnected);
    if (!anyHumanConnected) {
      room.cleanupTimer = setTimeout(() => {
        closeRoom(code);
        logActivity(`Room ${maskCode(code)} closed because all humans disconnected.`);
      }, 30000);
    }

    // Replace with bot after 30s
    if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
    player.disconnectTimer = setTimeout(() => {
      const currentRoom = getRoom(code);
      if (!currentRoom) return;
      const currentPlayer = currentRoom.players.find(p => p.id === player.id);
      if (!currentPlayer || currentPlayer.isConnected) return;
      const botResult = replaceWithBot(code, player.id);
      if (!botResult) return;
      broadcastGameState(code);
      io.to(code).emit('player_joined', {
        players: currentRoom.players.map(p => ({ id: p.id, name: p.name, status: p.status, isBot: p.isBot || false })),
        hostId: currentRoom.hostId
      });
      io.to(code).emit('bot_replaced_player', {
        originalName: originalNameBeforeBot,
        botName: botResult.player.name
      });
      logActivity(`${originalNameBeforeBot} replaced by bot ${botResult.player.name} in room ${maskCode(code)}`);
      triggerBotTurns(code, broadcastGameState);
    }, 30000);

    // Force pass if it's their turn right now
    if (!room.gameState.gameOver) {
      const isCurrentTurn = room.gameState.turnOrder[room.gameState.currentPlayerIndex] === player.id;
      if (isCurrentTurn) {
        setTimeout(() => {
          const currentRoom = getRoom(code);
          if (!currentRoom || !currentRoom.gameState || currentRoom.gameState.gameOver) return;
          const currentPlayer = currentRoom.players.find(p => p.id === player.id);
          if (currentPlayer && !currentPlayer.isConnected) {
            const { playTurn } = require('./gameLogic');
            const gs = currentRoom.gameState;
            if (!gs.currentPlay || gs.currentPlay.length === 0) {
              // Must lead — play lowest card instead of passing
              const playerState = gs.players[player.id];
              if (playerState && playerState.hand.length > 0) {
                const sortedHand = [...playerState.hand].sort((a, b) => a.value - b.value);
                playTurn(gs, [sortedHand[0]]);
              }
            } else {
              playTurn(gs, null); // Pass is fine when there's something on the table
            }
            broadcastGameState(code);
            triggerBotTurns(code, broadcastGameState);
          }
        }, 5000);
      }
    }
  });

  socket.on('reconnect_player', (token) => {
    console.log('[RECONNECT] Token received:', token);
    console.log('[RECONNECT] Token in localStorage would be:', token);
    const result = reconnectPlayer(token, socket.id);
    console.log('[RECONNECT] Result:', result ? `found player ${result.player.id} in room ${result.code}` : 'NULL - no match found');
    if (!result) { socket.emit('reconnect_failed'); return; }
    const { code, room, player } = result;
    
    // Clear any pending disconnect/cleanup timers
    if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
    }
    if (player.disconnectTimer) {
      clearTimeout(player.disconnectTimer);
      player.disconnectTimer = null;
    }

    // If a bot took this player's slot, remove it and restore the human
    if (player.isBot) {
      removeBot(code, player.id, player.replacedPlayerName || player.name, socket.id, token);
    }

    socket.join(code);

    const gs = room.gameState;
    const currentPlay = gs ? gs.currentPlay : null;
    const activePlayerId = gs ? gs.turnOrder[gs.currentPlayerIndex] : null;
    const activePlayerObj = activePlayerId !== null ? room.players.find(p => p.id === activePlayerId) : null;
    const isDisclosedBot = !!activePlayerObj && activePlayerObj.isBot && !activePlayerObj.isSecretBot;
    const timerShouldBeActive = !!activePlayerObj && !isDisclosedBot
      && (activePlayerObj.isSecretBot || activePlayerObj.isConnected)
      && room.timerEnabled && !!gs && !gs.gameOver;

    // Restart the timer if it should be running but isn't (e.g. it was paused
    // because the sole human disconnected, and this is them reconnecting).
    // Don't restart if already running — that would reset the countdown and
    // let players cheat by refreshing.
    if (timerShouldBeActive && !room.turnTimer) {
      startTurnTimer(code, broadcastGameState);
    }

    const turnElapsedMs = (timerShouldBeActive && room.turnStartTime) ? (Date.now() - room.turnStartTime) : 0;
    // Subtract 0.5s buffer so the visual bar reaches 0 slightly before or at the same time the server fires,
    // accounting for socket roundtrip delay and setInterval drift.
    const turnRemainingSeconds = Math.max(0, 30 - Math.ceil(turnElapsedMs / 1000) - 0.5);

    socket.emit('reconnect_success', {
      code,
      playerId: player.id,
      hostId: room.hostId,
      hand: gs ? gs.players[player.id].hand : null,
      currentPlayerIndex: gs ? gs.currentPlayerIndex : null,
      turnOrder: gs ? gs.turnOrder : null,
      currentPlay,
      lastSetWinnerId: gs ? gs.lastSetWinnerId : null,
      lastPlays: gs ? gs.lastPlays : {},
      assistMode: room.assistMode,
      isPractice: room.isPractice,
      currentPlayIsBomb: currentPlay && currentPlay.length > 0 ? isBomb(currentPlay) : false,
      timerActive: timerShouldBeActive,
      activePlayerId,
      turnRemainingSeconds,
      players: room.players.map(p => {
        const playerState = gs && gs.players[p.id];
        return {
          id: p.id,
          name: p.name,
          status: p.status,
          isBot: p.isSecretBot ? false : (p.isBot || false),
          passed: playerState ? playerState.passed : false,
          cardCount: playerState
            ? playerState.hand.length
            : (gs && !gs.lastPlays?.[p.id] ? 13 : 0)
        };
      }),
    });
    io.to(code).emit('player_joined', {
      players: maskPlayersForClient(room.players),
      hostId: room.hostId
    });

    const realName = player.replacedPlayerName || player.name;
    logActivity(`${realName} reconnected to ${maskCode(code)}`);

    broadcastGameState(code);
  });
});

function broadcastGameState(code) {
  const room = getRoom(code);
  if (!room || !room.gameState) return;
  const gameState = room.gameState;

  const currentPlay = gameState.currentPlay;
  const currentPlayIsBomb = currentPlay && currentPlay.length > 0 ? isBomb(currentPlay) : false;

  const activePlayerId = gameState.turnOrder[gameState.currentPlayerIndex];
  const activePlayerObj = room.players.find(p => p.id === activePlayerId);
  const isDisclosedBot = !!activePlayerObj && activePlayerObj.isBot && !activePlayerObj.isSecretBot;
  const timerActive = !!activePlayerObj && !isDisclosedBot
    && (activePlayerObj.isSecretBot || activePlayerObj.isConnected)
    && room.timerEnabled && !gameState.gameOver;

  const turnElapsedMs = (timerActive && room.turnStartTime)
    ? (Date.now() - room.turnStartTime)
    : 0;

  const turnRemainingSeconds = Math.max(
    0,
    30 - Math.ceil(turnElapsedMs / 1000) - 0.5
  );

  room.players.forEach(player => {
    if (player.isBot) return;
    const playerSocket = io.sockets.sockets.get(player.socketId);
    if (playerSocket) {
      playerSocket.emit('game_update', {
        hand: gameState.players[player.id].hand,
        currentPlayerIndex: gameState.currentPlayerIndex,
        turnOrder: gameState.turnOrder,
        currentPlay,
        currentPlayIsBomb,
        lastPlays: gameState.lastPlays,
        lastSetWinnerId: gameState.lastSetWinnerId,
        lastTimedOutPlayerId: room.lastTimedOutPlayerId,
        timerActive,
        turnRemainingSeconds,
        players: room.players.map(p => ({
          id: p.id,
          name: p.name,
          cardCount: gameState.players[p.id].hand.length ?? 0,
          isBot: p.isSecretBot ? false : (p.isBot || false),
          status: p.status,
          passed: gameState.players[p.id].passed
        })),
        gameOver: gameState.gameOver,
        winner: gameState.winner ? { 
          name: room.players.find(p => p.id === gameState.winner.id)?.name || gameState.winner.name, 
          id: gameState.winner.id 
        } : null,
        timerEnabled: room.timerEnabled,
      });
    }
    room.lastTimedOutPlayerId = null;
  });
  if (gameState.gameOver) {
    if (!room.winnerLogged) {
      room.winnerLogged = true;
      const winnerPlayer = room.players.find(p => p.id === gameState.winner?.id);
      const winnerName = winnerPlayer?.name || gameState.winner?.name || 'Unknown';
      const isBot = winnerPlayer?.isBot ? ' (Bot)' : '';
      logActivity(`🏆 ${winnerName}${isBot} won in room ${maskCode(code)}`);
    }
    room.closing = true;
    if (room.gameOverCloseTimer) clearTimeout(room.gameOverCloseTimer);
    room.gameOverCloseTimer = setTimeout(() => {
      room.players.forEach(p => { p.reconnectToken = null; });
      closeRoom(code);
      logActivity(`Room ${maskCode(code)} closed after game over`);
    }, GAME_OVER_CLOSE_MS);
  }
}

function maskCode(code) {
  return code.slice(0, 2) + "**";
}

server.listen(3001, () => {
  console.log('Server running on port 3001');
});