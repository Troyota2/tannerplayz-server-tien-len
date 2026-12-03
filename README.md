# Tiến Lên — Game Server

The real-time multiplayer server for **Tiến Lên**, the 4-player Vietnamese climbing card game.

**Play it live:** [tannerplayz.com/tien-len](https://tannerplayz.com/tien-len)

Players take turns beating the last play with a higher single, pair, triple or sequence, and the first player to empty their hand wins. Bombs (four of a kind, or three consecutive pairs) can beat a 2.

## Features

- **Full rules engine:** validates every play type, including bombs, and has the 3♠ holder lead the first turn.
- **4-player rooms:** public matchmaking and private rooms, with host controls to kick and promote players and to fill empty seats with bots.
- **Bots:** a human-like bot that holds bombs back and avoids breaking up pairs and sequences, an optional "perfect" bot for private games, and a matchmaking-fallback bot that fills seats when not enough players are online.
- **Practice mode** with suggested plays for new players.
- **Disconnect handling:** a disconnected player gets a grace period, a bot takes over their seat in the meantime, and the player gets their seat back when they reconnect using a saved token.
- **Optional turn timers**, plus automatic cleanup of finished rooms.

## How the code is organized

| File | Responsibility |
|---|---|
| `index.js` | Socket.IO server, client event handlers and username validation |
| `gameRoom.js` | Rooms, matchmaking, turn order, timers, reconnection and running bot turns |
| `gameLogic.js` | The rules engine: dealing, play validation, play types and win detection |
| `botLogic.js` | Bot strategy and human-like timing |
| `bannedWords.js` | Username filter list |

## Tech stack

Node.js, Express, Socket.IO. Runs on AWS EC2 (Ubuntu) under PM2, behind an Nginx reverse proxy at `servers.tannerplayz.com/tien-len`.

## Deployment

Every push to `main` triggers a GitHub Actions workflow (`.github/workflows/deploy.yml`). It connects to the EC2 server over SSH, pulls the latest code, installs dependencies and reloads the PM2 process with no downtime.

## Related repositories

- [tannerplayz-cloudflare](https://github.com/Troyota2/tannerplayz-cloudflare): the website and game clients
- [tannerplayz-server-twenty-one](https://github.com/Troyota2/tannerplayz-server-twenty-one): the Twenty One game server
- [tannerplayz-server-hub](https://github.com/Troyota2/tannerplayz-server-hub): the server status page

## License

© 2026 Troy Boussarath. All rights reserved. The code is public so people can read it. Please don't copy or redistribute it.
