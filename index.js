const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { createRoom, joinRoom, startGame, handlePlay, handlePass, removePlayer, getRoom } = require('./gameRoom');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] }
});

app.get('/', (req, res) => {
  res.send('TannerPlayz server is running!');
});

io.on('connection', (socket) => {
  console.log(`Player connected: ${socket.id}`);

  socket.on('create_room', (playerName) => {
    const room = createRoom();
    const result = joinRoom(room.code, playerName, socket.id);
    if (result.error) { socket.emit('error', result.error); return; }
    socket.join(room.code);
    socket.emit('room_created', { code: room.code, player: result.player });
  });

  socket.on('join_room', ({ code, playerName }) => {
    const result = joinRoom(code.toUpperCase(), playerName, socket.id);
    if (result.error) { socket.emit('error', result.error); return; }
    socket.join(result.room.code);
    io.to(result.room.code).emit('player_joined', {
      players: result.room.players.map(p => ({ id: p.id, name: p.name })),
      newPlayer: result.player.name
    });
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
          players: result.gameState.players.map(p => ({ id: p.id, name: p.name, cardCount: p.hand.length }))
        });
      }
    });
  });

  socket.on('play_cards', ({ code, cards }) => {
    const result = handlePlay(code.toUpperCase(), socket.id, cards);
    if (result.error) { socket.emit('error', result.error); return; }
    broadcastGameState(code.toUpperCase(), result.gameState);
  });

  socket.on('pass_turn', (code) => {
    const result = handlePass(code.toUpperCase(), socket.id);
    if (result.error) { socket.emit('error', result.error); return; }
    broadcastGameState(code.toUpperCase(), result.gameState);
  });

  socket.on('disconnect', () => {
    const result = removePlayer(socket.id);
    if (result) {
      io.to(result.code).emit('player_left', {
        players: result.room.players.map(p => ({ id: p.id, name: p.name }))
      });
    }
  });
});

function broadcastGameState(code, gameState) {
  const room = getRoom(code);
  if (!room) return;
  room.players.forEach(player => {
    const playerSocket = io.sockets.sockets.get(player.socketId);
    if (playerSocket) {
      playerSocket.emit('game_update', {
        hand: gameState.players[player.id].hand,
        currentPlayerIndex: gameState.currentPlayerIndex,
        currentPlay: gameState.currentPlay,
        players: gameState.players.map(p => ({ id: p.id, name: p.name, cardCount: p.hand.length })),
        gameOver: gameState.gameOver,
        winner: gameState.winner ? gameState.winner.name : null
      });
    }
  });
}

server.listen(3000, () => {
  console.log('Server running on port 3000');
});
