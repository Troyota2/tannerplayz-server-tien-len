const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { createRoom, joinRoom, startGame, handlePlay, handlePass, removePlayer, getRoom, getRooms, closeRoom, checkLobbyTimeouts, disconnectPlayer, reconnectPlayer, promoteHost, kickPlayer, promotePlayerToHost, addBot, replaceWithBot, removeBot, triggerBotTurns } = require('./gameRoom');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "https://tannerplayz.com", methods: ["GET", "POST"] },
  path: "/tien-len/socket.io"
});

const activityLog = [];
function logActivity(msg) {
  activityLog.unshift({ time: new Date().toISOString(), msg });
  if (activityLog.length > 50) activityLog.pop();
}

app.get('/tien-len', (req, res) => {
  res.set('Cache-Control', 'no-store');

  const themeCookie = req.headers.cookie
    ?.split('; ')
    .find(c => c.startsWith('theme='))
    ?.split('=')[1];
  const theme = (themeCookie === 'dark') ? 'dark' : 'light';

  const rooms = getRooms();
  const roomList = Object.values(rooms).map(r => ({
    code: r.code,
    players: r.players.length,
    started: r.started
  }));
  const totalPlayers = Object.values(rooms).reduce((sum, r) => 
    sum + r.players.filter(p => !p.isBot).length, 0
  );
  const uptimeSeconds = Math.floor(process.uptime());
  const d = Math.floor(uptimeSeconds / 86400);
  const h = Math.floor((uptimeSeconds % 86400) / 3600);
  const m = Math.floor((uptimeSeconds % 3600) / 60);
  const uptimeStr = [d && `${d}d`, h && `${h}h`, `${m}m`].filter(Boolean).join(' ');

  const recentLog = activityLog.slice(0, 15);

  res.send(`<!DOCTYPE html>
<html lang="en" data-theme="${theme}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>TannerPlayz · Server Status</title>
  <link rel="icon" type="image/png" href="https://tannerplayz.com/tannerplayz-logo.png">
  <link rel="apple-touch-icon" href="https://tannerplayz.com/tannerplayz-logo.png">
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&display=swap" rel="stylesheet" />
  <style>
    :root {
      --bg-main: #ffffff;
      --text-main: #374151;
      --text-heading: #111827;
      --footer-bg: #f1f1f1;
      --accent-blue: #4f46e5;
      --accent-hover: #4338ca;
      --card-bg: #f9fafb;
      --card-border: #e5e7eb;
    }
    [data-theme="dark"] {
      --bg-main: #111827;
      --text-main: #d1d5db;
      --text-heading: #f9fafb;
      --footer-bg: #1f2937;
      --accent-blue: #6366f1;
      --accent-hover: #818cf8;
      --card-bg: #1f2937;
      --card-border: #374151;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Inter', sans-serif;
      font-feature-settings: 'cv11', 'ss01';
      background-color: var(--bg-main);
      color: var(--text-main);
      line-height: 1.6;
      transition: background-color 0.3s ease, color 0.3s ease;
    }
    .content-wrapper { max-width: 700px; margin: 0 auto; padding: 2rem; }
    h1 {
      font-size: 3rem;
      font-weight: 800;
      line-height: 1.1;
      margin-bottom: 0.5rem;
      letter-spacing: -0.02em;
      color: var(--text-heading);
    }
    h2 {
      font-size: 1.4rem;
      font-weight: 700;
      letter-spacing: -0.022em;
      color: var(--text-heading);
      margin-bottom: 0.75rem;
      margin-top: 2rem;
    }
    .subtitle {
      font-size: 18px;
      color: var(--text-main);
      margin-bottom: 2rem;
    }
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
      gap: 1rem;
      margin-bottom: 0.5rem;
    }
    .stat-card {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 12px;
      padding: 1.1rem 1.25rem;
      border-top: 3px solid var(--accent-blue);
    }
    .stat-label {
      font-size: 0.7rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--text-main);
      opacity: 0.6;
      margin-bottom: 0.4rem;
    }
    .stat-value {
      font-size: 2rem;
      font-weight: 800;
      color: var(--text-heading);
      line-height: 1;
    }
    .panel {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 12px;
      overflow: hidden;
      margin-bottom: 1rem;
    }
    .panel-head {
      font-size: 0.7rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--text-main);
      opacity: 0.6;
      padding: 0.6rem 1rem;
      border-bottom: 1px solid var(--card-border);
    }
    .panel-body { padding: 0.5rem 1rem; }
    .row {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.45rem 0;
      border-bottom: 1px solid var(--card-border);
      font-size: 0.9rem;
    }
    .row:last-child { border-bottom: none; }
    .room-code {
      font-family: monospace;
      font-weight: 700;
      color: var(--accent-blue);
      font-size: 1rem;
    }
    .badge {
      font-size: 0.65rem;
      font-weight: 600;
      padding: 0.15rem 0.5rem;
      border-radius: 999px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .badge-waiting { background: #fef3c7; color: #92400e; }
    .badge-playing { background: #d1fae5; color: #065f46; }
    [data-theme="dark"] .badge-waiting { background: #451a03; color: #fcd34d; }
    [data-theme="dark"] .badge-playing { background: #022c22; color: #6ee7b7; }
    .row-right { margin-left: auto; font-size: 0.8rem; opacity: 0.6; }
    .log-time { font-family: monospace; font-size: 0.72rem; opacity: 0.5; white-space: nowrap; }
    .empty { font-size: 0.85rem; opacity: 0.5; padding: 0.5rem 0; }
    .toggle-container {
      display: flex;
      align-items: center;
      gap: 12px;
      margin: 1.5rem 0 0;
      font-weight: 600;
      color: var(--text-main);
    }
    #themeToggleBtn {
      position: relative;
      width: 48px;
      height: 24px;
      background-color: #d1d5db;
      border: none;
      border-radius: 50px;
      cursor: pointer;
      transition: background-color 0.3s ease;
      padding: 0;
    }
    [data-theme="dark"] #themeToggleBtn { background-color: var(--accent-blue); }
    .switch-handle {
      position: absolute;
      top: 3px; left: 3px;
      width: 18px; height: 18px;
      background-color: white;
      border-radius: 50%;
      transition: transform 0.3s cubic-bezier(0.4, 0, 0.2, 1);
      box-shadow: 0 1px 3px rgba(0,0,0,0.2);
    }
    [data-theme="dark"] .switch-handle { transform: translateX(24px); }
    footer {
      text-align: center;
      padding: 20px;
      margin-top: 50px;
      background-color: var(--footer-bg);
      transition: background-color 0.3s ease, color 0.3s ease;
      border-radius: 16px;
    }
    footer a {
      margin: 0 10px;
      text-decoration: none;
      color: var(--accent-blue);
      font-weight: bold;
    }
    footer a:hover {
      text-decoration: underline;
      color: var(--accent-hover);
    }
    footer hr {
      margin-bottom: 10px;
      border: none;
      height: 1px;
      background: rgba(128,128,128,0.2);
    }
    .toggle-container {
      display: flex;
      align-items: center;
      justify-content: center; /* ADD THIS */
      gap: 12px;
      margin: 20px 0;
      font-weight: 600;
      color: var(--text-main);
    }
  </style>
</head>
<body>
<div class="content-wrapper">
  <h1>Server Status <span style="font-size:1rem;font-weight:700;background:var(--accent-blue);color:#fff;padding:0.25rem 0.75rem;border-radius:999px;vertical-align:middle;letter-spacing:0.01em">Tien Len</span></h1>
  <p class="subtitle">TannerPlayz is online and accepting connections.</p>

  <div class="stats-grid">
    <div class="stat-card">
      <div class="stat-label">Active Rooms</div>
      <div class="stat-value">${roomList.length}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Players Online</div>
      <div class="stat-value">${totalPlayers}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Uptime</div>
      <div class="stat-value" style="font-size:1.3rem;padding-top:0.3rem">${uptimeStr}</div>
    </div>
  </div>

  <h2>Active Rooms</h2>
  <div class="panel">
    <div class="panel-body">
      ${roomList.length ? roomList.map(r => `
        <div class="row">
          <span class="room-code">${r.code}</span>
          <span class="badge ${r.started ? 'badge-playing' : 'badge-waiting'}">${r.started ? 'Playing' : 'Waiting'}</span>
          <span class="row-right">${r.players} / 4 players</span>
        </div>`).join('') : '<p class="empty">No active rooms</p>'}
    </div>
  </div>

  <h2>Recent Activity</h2>
  <div class="panel">
    <div class="panel-body">
      ${recentLog.length ? recentLog.map(e => `
        <div class="row">
          <span class="log-time">${new Date(e.time).toLocaleTimeString('en-US', { hour12: true })}</span>
          <span>${e.msg}</span>
        </div>`).join('') : '<p class="empty">No recent activity</p>'}
    </div>
  </div>

  <footer>
    <hr>
    <p>Navigation:</p>
    <nav>
      <a href="https://tannerplayz.com">Home</a> |
      <a href="https://tannerplayz.com/about.html">About</a> |
      <a href="https://tannerplayz.com/games.html">Games</a> |
      <a href="https://servers.tannerplayz.com">Servers</a>
    </nav>
    <p style="margin-top: 10px; font-size: 14px;">Enjoying the games? <a href="https://ko-fi.com/tannerplayz" target="_blank">Support the server on Ko-fi ☕</a></p>

    <div class="toggle-container">
      <span>Dark Mode</span>
      <button id="themeToggleBtn" type="button" aria-label="Toggle dark mode">
        <div class="switch-handle"></div>
      </button>
    </div>

    <p>&copy; 2026 TannerPlayz</p>
  </footer>
</div>

<script src="https://tannerplayz.com/theme.js"></script>

</body>
</html>`);
});

setInterval(() => {
  const timedOut = checkLobbyTimeouts();
  for (const code of timedOut) {
    const socketIds = closeRoom(code);
    for (const sid of socketIds) {
      io.to(sid).emit('room_closed', { reason: 'Lobby timed out due to inactivity.' });
    }
    logActivity(`Room ${code} closed due to inactivity`);
  }
}, 60 * 1000);

io.on('connection', (socket) => {
  console.log(`Player connected: ${socket.id}`);

  socket.on('create_room', ({ playerName, token }) => {
    const room = createRoom();
    const result = joinRoom(room.code, playerName, socket.id, token);
    if (result.error) { socket.emit('error', result.error); return; }
    socket.join(room.code);
    socket.emit('room_created', { code: room.code, player: result.player });
    logActivity(`Room ${room.code} created by ${playerName}`);
  });
  socket.on('join_room', ({ code, playerName, token }) => {
    const result = joinRoom(code.toUpperCase(), playerName, socket.id, token);
    if (result.error) { socket.emit('error', result.error); return; }
    socket.join(result.room.code);
    io.to(result.room.code).emit('player_joined', {
      players: result.room.players.map(p => ({ id: p.id, name: p.name, status: p.status, isBot: p.isBot || false })),
      newPlayer: result.player.name,
      hostId: result.room.hostId
    });
    logActivity(`${playerName} joined room ${code.toUpperCase()}`);
  });

  socket.on('leave_lobby', (code) => {
    const result = removePlayer(socket.id);
    if (!result) return;
    socket.leave(code);
    io.to(code).emit('player_joined', {
      players: result.room.players.map(p => ({ id: p.id, name: p.name, status: p.status, isBot: p.isBot || false })),
      hostId: result.room.hostId
    });
    logActivity(`${result.player.name} left room ${code}`);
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
      players: room.players.map(p => ({ id: p.id, name: p.name, status: p.status, isBot: p.isBot || false })),
      hostId: room.hostId
    });
    logActivity(`${result.player.name} was kicked from room ${code}`);
  });

  socket.on('promote_host', ({ code, targetPlayerId }) => {
    const room = getRoom(code);
    if (!room) return;
    const requester = room.players.find(p => p.socketId === socket.id);
    if (!requester || requester.id !== room.hostId) return;
    const result = promotePlayerToHost(code, targetPlayerId);
    if (!result) return;
    io.to(code).emit('player_joined', {
      players: result.room.players.map(p => ({ id: p.id, name: p.name, status: p.status, isBot: p.isBot || false })),
      hostId: result.room.hostId
    });
    logActivity(`${requester.name} promoted ${result.player.name} to host in room ${code}`);
  });

  socket.on('fill_and_start', (code) => {
    const room = getRoom(code);
    if (!room) return;
    const requester = room.players.find(p => p.socketId === socket.id);
    if (!requester || requester.id !== room.hostId) return;

    const emptySlots = 4 - room.players.length;
    for (let i = 0; i < emptySlots; i++) addBot(code);

    const result = startGame(code);
    if (result.error) { socket.emit('error', result.error); return; }

    room.players.forEach(player => {
      if (player.isBot) return;
      const playerSocket = io.sockets.sockets.get(player.socketId);
      if (playerSocket) {
        playerSocket.emit('game_started', {
          hand: result.gameState.players[player.id].hand,
          currentPlayerIndex: result.gameState.currentPlayerIndex,
          turnOrder: result.gameState.turnOrder,
          players: room.players.map(p => ({
            id: p.id,
            name: p.name,
            cardCount: result.gameState.players[p.id].hand.length,
            isBot: p.isBot || false
          }))
        });
      }
    });

    triggerBotTurns(code, broadcastGameState);
    logActivity(`${requester.name} filled ${emptySlots} bot(s) and started room ${code}`);
  });

  socket.on('start_game', (code) => {
    const result = startGame(code.toUpperCase());
    if (result.error) { socket.emit('error', result.error); return; }
    const room = getRoom(code.toUpperCase());
    room.players.forEach(player => {
      const playerSocket = io.sockets.sockets.get(player.socketId);
      if (playerSocket) {
        playerSocket.emit('game_started', {
          hand: result.gameState.players[player.id].hand,
          currentPlayerIndex: result.gameState.currentPlayerIndex,
          turnOrder: result.gameState.turnOrder,
          players: room.players.map(p => ({
            id: p.id,
            name: p.name,
            cardCount: result.gameState.players[p.id].hand.length,
            isBot: p.isBot || false
          }))
        });
      }
    });
    triggerBotTurns(code.toUpperCase(), broadcastGameState);
  });

  socket.on('play_cards', ({ code, cards }) => {
    const result = handlePlay(code.toUpperCase(), socket.id, cards);
    if (result.error) { socket.emit('error', result.error); return; }
    broadcastGameState(code.toUpperCase());
    triggerBotTurns(code.toUpperCase(), broadcastGameState);
  });

  socket.on('pass_turn', (code) => {
    const result = handlePass(code.toUpperCase(), socket.id);
    if (result.error) { socket.emit('error', result.error); return; }
    broadcastGameState(code.toUpperCase());
    triggerBotTurns(code.toUpperCase(), broadcastGameState);
  });

  socket.on('disconnect', () => {
    const result = disconnectPlayer(socket.id);
    if (result) {
      const { code, room, player } = result;
      io.to(code).emit('player_joined', {
        players: room.players.map(p => ({ id: p.id, name: p.name, status: p.status, isBot: p.isBot || false })),
        hostId: room.hostId
      });
      logActivity(`${player.name} disconnected from room ${code}`);

      setTimeout(() => {
        const currentRoom = getRoom(code);
        if (!currentRoom) return;
        if (!currentRoom.started) {
          // In the lobby, just remove the player slot so someone else can join
          const index = currentRoom.players.findIndex(p => p.id === player.id);
          if (index === -1) return; // Already removed or reconnected
          const currentPlayer = currentRoom.players[index];
          if (currentPlayer.status === 'connected') return; // They reconnected
          currentRoom.players.splice(index, 1);
          if (currentRoom.players.length === 0) {
            closeRoom(code);
            return;
          }
          if (currentRoom.hostId === player.id) promoteHost(code);
          io.to(code).emit('player_joined', {
            players: currentRoom.players.map(p => ({ id: p.id, name: p.name, status: p.status, isBot: p.isBot || false })),
            hostId: currentRoom.hostId
          });
          logActivity(`${player.name} removed from lobby ${code} after disconnect`);
          return;
        }
        // In-game: replace with a bot if they don't reconnect in time
        const currentPlayer = currentRoom.players.find(p => p.id === player.id);
        if (!currentPlayer || currentPlayer.status === 'connected') return;

        const result = replaceWithBot(code, player.id);
        if (!result) return;

        io.to(code).emit('player_joined', {
          players: currentRoom.players.map(p => ({ id: p.id, name: p.name, status: p.status, isBot: p.isBot || false })),
          hostId: currentRoom.hostId
        });
        io.to(code).emit('bot_replaced_player', {
          originalName: player.name,
          botName: result.player.name
        });
        logActivity(`${player.name} replaced by bot ${result.player.name} in room ${code}`);

        // If it's now the bot's turn, kick off bot turns
        triggerBotTurns(code, broadcastGameState);
      }, 30 * 1000);
    }
  });

  socket.on('reconnect_player', (token) => {
    const result = reconnectPlayer(token, socket.id);
    if (!result) { socket.emit('reconnect_failed'); return; }
    const { code, room, player } = result;

    // If a bot took this player's slot, remove it and restore the human
    if (player.isBot) {
      removeBot(code, player.id, player.replacedPlayerName || player.name, socket.id, token);
    }

    socket.join(code);
    socket.emit('reconnect_success', {
      code,
      playerId: player.id,
      hostId: room.hostId,
      hand: room.gameState ? room.gameState.players[player.id].hand : null,
      currentPlayerIndex: room.gameState ? room.gameState.currentPlayerIndex : null,
      turnOrder: room.gameState ? room.gameState.turnOrder : null,
      currentPlay: room.gameState ? room.gameState.currentPlay : null,
      players: room.players.map(p => ({ id: p.id, name: p.name, status: p.status, isBot: p.isBot || false })),
    });
    io.to(code).emit('player_joined', {
      players: room.players.map(p => ({ id: p.id, name: p.name, status: p.status, isBot: p.isBot || false })),
      hostId: room.hostId
    });
    logActivity(`${player.name} reconnected to room ${code}`);
  });
});

function broadcastGameState(code) {
  const room = getRoom(code);
  if (!room || !room.gameState) return;
  const gameState = room.gameState;

  room.players.forEach(player => {
    if (player.isBot) return;
    const playerSocket = io.sockets.sockets.get(player.socketId);
    if (playerSocket) {
      playerSocket.emit('game_update', {
        hand: gameState.players[player.id].hand,
        currentPlayerIndex: gameState.currentPlayerIndex,
        turnOrder: gameState.turnOrder,
        currentPlay: gameState.currentPlay,
        lastPlays: gameState.lastPlays,
        players: room.players.map(p => ({
          id: p.id,
          name: p.name,
          cardCount: gameState.players[p.id].hand.length,
          isBot: p.isBot || false,
          passed: gameState.players[p.id].passed
        })),
        gameOver: gameState.gameOver,
        winner: gameState.winner ? gameState.winner.name : null
      });
    }
  });
  if (gameState.gameOver) { // Close the room after 10 seconds of the game ending
    setTimeout(() => {
      const socketIds = closeRoom(code);
      logActivity(`Room ${code} closed after game over`);
    }, 10 * 1000);
  }
}

server.listen(3001, () => {
  console.log('Server running on port 3001');
});
