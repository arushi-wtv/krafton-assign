const WebSocket = require('ws');
const http = require('http');
const fs = require('fs');
const path = require('path');

const server = http.createServer((req, res) => {
  // Serve the client.html file
  if (req.url === '/' || req.url === '/index.html') {
    const filePath = path.join(__dirname, 'client.html');
    fs.readFile(filePath, 'utf8', (err, data) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('404: File not found\n');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(data);
    });
  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('404: Not found\n');
  }
});

const wss = new WebSocket.Server({ server });

// Game Constants
const GAME_WIDTH = 800;
const GAME_HEIGHT = 600;
const PLAYER_SIZE = 30;
const COIN_SIZE = 15;
const COIN_SPAWN_INTERVAL = 2000;
const LATENCY_MS = 200;
const PLAYER_SPEED = 5;

// Game State
let gameState = {
  players: {},
  coins: [],
  gameStarted: false,
  nextCoinId: 0,
};

let clientIdCounter = 0;
const clients = new Map();

// Utility Functions
function generateCoin() {
  return {
    id: gameState.nextCoinId++,
    x: Math.random() * (GAME_WIDTH - COIN_SIZE),
    y: Math.random() * (GAME_HEIGHT - COIN_SIZE),
  };
}

function checkCollision(x1, y1, size1, x2, y2, size2) {
  return !(
    x1 + size1 < x2 ||
    x2 + size2 < x1 ||
    y1 + size1 < y2 ||
    y2 + size2 < y1
  );
}

function broadcastGameState() {
  const stateMessage = {
    type: 'gameState',
    players: gameState.players,
    coins: gameState.coins,
    timestamp: Date.now(),
  };

  clients.forEach((client) => {
    if (client.ws.readyState === WebSocket.OPEN) {
      // Simulate latency
      setTimeout(() => {
        client.ws.send(JSON.stringify(stateMessage));
      }, LATENCY_MS);
    }
  });
}

function checkCoinCollisions() {
  Object.keys(gameState.players).forEach((playerId) => {
    const player = gameState.players[playerId];
    gameState.coins.forEach((coin, index) => {
      if (
        checkCollision(
          player.x,
          player.y,
          PLAYER_SIZE,
          coin.x,
          coin.y,
          COIN_SIZE
        )
      ) {
        gameState.players[playerId].score += 1;
        gameState.coins.splice(index, 1);
      }
    });
  });
}

// WebSocket Handlers
wss.on('connection', (ws) => {
  const clientId = clientIdCounter++;
  const client = {
    id: clientId,
    ws,
    inputState: { up: false, down: false, left: false, right: false },
  };

  clients.set(clientId, client);
  console.log(`Client ${clientId} connected. Total clients: ${clients.size}`);

  ws.send(
    JSON.stringify({
      type: 'clientId',
      clientId,
    })
  );

  ws.on('message', (data) => {
    try {
      const message = JSON.parse(data);

      if (message.type === 'joinGame') {
        const playerName = message.playerName || `Player ${clientId}`;

        gameState.players[clientId] = {
          id: clientId,
          name: playerName,
          x: Math.random() * (GAME_WIDTH - PLAYER_SIZE),
          y: Math.random() * (GAME_HEIGHT - PLAYER_SIZE),
          score: 0,
          vx: 0,
          vy: 0,
        };

        console.log(`${playerName} joined the game`);

        // Start game if 2 players
        if (Object.keys(gameState.players).length === 2 && !gameState.gameStarted) {
          gameState.gameStarted = true;
          console.log('Game started!');
          startGameLoop();
        }
      } else if (message.type === 'input') {
        // Server accepts input and updates player velocity
        if (gameState.players[clientId]) {
          const { up, down, left, right } = message;
          let vx = 0;
          let vy = 0;

          if (left) vx = -PLAYER_SPEED;
          if (right) vx = PLAYER_SPEED;
          if (up) vy = -PLAYER_SPEED;
          if (down) vy = PLAYER_SPEED;

          gameState.players[clientId].vx = vx;
          gameState.players[clientId].vy = vy;
        }
      }
    } catch (error) {
      console.error('Error processing message:', error);
    }
  });

  ws.on('close', () => {
    clients.delete(clientId);
    delete gameState.players[clientId];
    console.log(`Client ${clientId} disconnected. Total clients: ${clients.size}`);

    if (clients.size === 0) {
      gameState.gameStarted = false;
      gameState.coins = [];
      gameState.nextCoinId = 0;
    }
  });

  ws.on('error', (error) => {
    console.error(`WebSocket error for client ${clientId}:`, error);
  });
});

function startGameLoop() {
  // Coin spawn loop
  const coinSpawnInterval = setInterval(() => {
    if (!gameState.gameStarted) {
      clearInterval(coinSpawnInterval);
      return;
    }
    if (gameState.coins.length < 5) {
      gameState.coins.push(generateCoin());
    }
  }, COIN_SPAWN_INTERVAL);

  // Game update loop
  const gameUpdateInterval = setInterval(() => {
    if (!gameState.gameStarted) {
      clearInterval(gameUpdateInterval);
      return;
    }

    // Update player positions
    Object.values(gameState.players).forEach((player) => {
      player.x += player.vx;
      player.y += player.vy;

      // Boundary collision
      if (player.x < 0) player.x = 0;
      if (player.x + PLAYER_SIZE > GAME_WIDTH) player.x = GAME_WIDTH - PLAYER_SIZE;
      if (player.y < 0) player.y = 0;
      if (player.y + PLAYER_SIZE > GAME_HEIGHT) player.y = GAME_HEIGHT - PLAYER_SIZE;
    });

    // Check coin collisions (server-authoritative)
    checkCoinCollisions();

    // Broadcast state
    broadcastGameState();
  }, 1000 / 60); // 60 FPS
}

server.listen(8080, () => {
  console.log('Game server listening on port 8080');
  console.log('Open http://localhost:8080 in your browser');
});
