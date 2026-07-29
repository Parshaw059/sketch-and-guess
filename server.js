import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { createServer as createViteServer } from 'vite';
import { fileURLToPath } from 'url';
import path from 'path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: '*' }
});

// Game State
const rooms = {};

const WORDS = [
  // Animals
  'cat', 'dog', 'elephant', 'lion', 'tiger', 'bear', 'wolf', 'fox', 'rabbit', 'deer',
  'monkey', 'giraffe', 'zebra', 'kangaroo', 'penguin', 'dolphin', 'whale', 'shark', 'fish', 'octopus',
  'spider', 'snake', 'turtle', 'frog', 'bird', 'eagle', 'owl', 'bat', 'butterfly', 'bee',
  // Objects & Food
  'apple', 'banana', 'orange', 'grape', 'strawberry', 'watermelon', 'pizza', 'hamburger', 'hotdog', 'taco',
  'cake', 'icecream', 'cookie', 'donut', 'coffee', 'tea', 'milk', 'water', 'juice', 'soda',
  'computer', 'phone', 'tablet', 'tv', 'camera', 'headphones', 'microphone', 'guitar', 'piano', 'drum',
  'car', 'bus', 'train', 'airplane', 'helicopter', 'boat', 'ship', 'bicycle', 'motorcycle', 'scooter',
  'house', 'building', 'castle', 'tent', 'bridge', 'road', 'tree', 'flower', 'grass', 'leaf',
  'sun', 'moon', 'star', 'cloud', 'rain', 'snow', 'lightning', 'fire', 'water', 'earth',
  // Random/Misc
  'alien', 'astronaut', 'robot', 'spaceship', 'dragon', 'unicorn', 'magic', 'wizard', 'ghost', 'zombie',
  'pirate', 'ninja', 'knight', 'king', 'queen', 'princess', 'prince', 'superhero', 'villain', 'monster',
  'book', 'pencil', 'pen', 'paper', 'notebook', 'scissors', 'glue', 'ruler', 'eraser', 'backpack',
  'shoe', 'sock', 'shirt', 'pants', 'hat', 'glove', 'scarf', 'jacket', 'coat', 'dress',
  'chair', 'table', 'bed', 'sofa', 'lamp', 'clock', 'mirror', 'window', 'door', 'key'
];

function createRoom(roomId) {
  rooms[roomId] = {
    players: [],
    currentDrawer: null,
    currentWord: '',
    wordChoices: [],
    revealedIndices: [],
    timeLeft: 0,
    timer: null,
    wordsPlayed: 0,
    state: 'waiting', // waiting, choosing, drawing, gameover
    strokes: []
  };
}

function get3RandomWords() {
  const choices = [];
  while(choices.length < 3) {
    const w = WORDS[Math.floor(Math.random() * WORDS.length)];
    if(!choices.includes(w)) choices.push(w);
  }
  return choices;
}

function getRandomWord() {
  return WORDS[Math.floor(Math.random() * WORDS.length)];
}

function startGame(roomId) {
  const room = rooms[roomId];
  if (room.players.length < 2) return;
  
  room.state = 'drawing';
  startNextTurn(roomId);
}

function startNextTurn(roomId) {
  const room = rooms[roomId];
  
  if (room.wordsPlayed >= 10) {
      endGame(roomId);
      return;
  }
  room.wordsPlayed++;

  // Clear canvas for next turn
  room.strokes = [];
  io.to(roomId).emit('clearCanvas');

  // Select next drawer (simple round robin)
  const currentDrawerIndex = room.players.findIndex(p => p.id === room.currentDrawer);
  const nextDrawerIndex = (currentDrawerIndex + 1) % room.players.length;
  room.currentDrawer = room.players[nextDrawerIndex].id;
  
  // Reset guessed status for all players
  room.players.forEach(p => p.hasGuessed = false);

  room.state = 'choosing';
  room.wordChoices = get3RandomWords();
  room.currentWord = '';
  room.revealedIndices = [];

  // Notify players
  io.to(roomId).emit('choosingStart', { drawerId: room.currentDrawer });
  io.to(room.currentDrawer).emit('chooseWord', room.wordChoices);

  if (room.timer) clearInterval(room.timer);
  
  room.timeLeft = 15; // 15 seconds to choose
  room.timer = setInterval(() => {
    room.timeLeft--;
    if (room.timeLeft <= 0) {
      clearInterval(room.timer);
      startDrawingTurn(roomId, room.wordChoices[0]); // auto-pick
    }
  }, 1000);
}

function endGame(roomId) {
  const room = rooms[roomId];
  room.state = 'gameover';
  if (room.timer) clearInterval(room.timer);

  // Sort players by score
  const sortedPlayers = [...room.players].sort((a,b) => b.score - a.score);
  const winner = sortedPlayers[0];
  
  io.to(roomId).emit('gameOver', {
      winner: winner ? winner.username : 'No one',
      score: winner ? winner.score : 0,
      players: sortedPlayers
  });

  // Reset for next game after 10 seconds
  setTimeout(() => {
      if (rooms[roomId]) {
          rooms[roomId].wordsPlayed = 0;
          rooms[roomId].players.forEach(p => p.score = 0);
          rooms[roomId].state = 'waiting';
          io.to(roomId).emit('gameWaiting');
          
          if (rooms[roomId].players.length >= 2) {
              startGame(roomId);
          }
      }
  }, 10000);
}

function startDrawingTurn(roomId, selectedWord) {
  const room = rooms[roomId];
  room.state = 'drawing';
  room.currentWord = selectedWord;
  room.revealedIndices = [];
  room.timeLeft = 60; // 60 seconds per turn

  // Notify players
  io.to(roomId).emit('turnStart', {
    drawerId: room.currentDrawer,
    time: room.timeLeft,
    wordLength: selectedWord.length
  });

  // Only send the word to the drawer
  io.to(room.currentDrawer).emit('wordToDraw', room.currentWord);

  if (room.timer) clearInterval(room.timer);
  
  room.timer = setInterval(() => {
    room.timeLeft--;
    io.to(roomId).emit('timeUpdate', room.timeLeft);

    // Reveal hints at specific times
    if (room.timeLeft === 45 || room.timeLeft === 30 || room.timeLeft === 15) {
      revealHint(roomId);
    }

    if (room.timeLeft <= 0) {
      clearInterval(room.timer);
      io.to(roomId).emit('turnEnd', { word: room.currentWord });
      setTimeout(() => startNextTurn(roomId), 5000); // 5 seconds between turns
    }
  }, 1000);
}

function revealHint(roomId) {
  const room = rooms[roomId];
  // Max 3 hints, and leave at least 1 letter hidden
  if (room.revealedIndices.length >= 3 || room.revealedIndices.length >= room.currentWord.length - 1) return;
  
  let idx;
  do {
      idx = Math.floor(Math.random() * room.currentWord.length);
  } while (room.revealedIndices.includes(idx));
  
  room.revealedIndices.push(idx);
  
  let hintStr = '';
  for(let i=0; i<room.currentWord.length; i++) {
      if(room.revealedIndices.includes(i)) hintStr += room.currentWord[i] + ' ';
      else hintStr += '_ ';
  }
  
  io.to(roomId).emit('hintUpdate', hintStr.trim());
}

io.on('connection', (socket) => {
  console.log('A user connected:', socket.id);

  socket.on('joinRoom', ({ roomId, username }) => {
    if (!rooms[roomId]) {
      createRoom(roomId);
    }
    
    socket.join(roomId);
    socket.roomId = roomId; // attach roomId to socket
    
    const player = { id: socket.id, username, score: 0, hasGuessed: false };
    rooms[roomId].players.push(player);

    // Send current game state
    socket.emit('gameState', {
      players: rooms[roomId].players,
      strokes: rooms[roomId].strokes,
      state: rooms[roomId].state,
      time: rooms[roomId].timeLeft,
      drawerId: rooms[roomId].currentDrawer
    });

    io.to(roomId).emit('playerJoined', player);

    // Start game if enough players and waiting
    if (rooms[roomId].players.length >= 2 && rooms[roomId].state === 'waiting') {
       startGame(roomId);
    }
  });

  // Drawing Events
  socket.on('draw', (strokeData) => {
    const room = rooms[socket.roomId];
    if (room && room.currentDrawer === socket.id) {
      room.strokes.push(strokeData);
      socket.to(socket.roomId).emit('draw', strokeData);
    }
  });

  socket.on('clearCanvas', () => {
    const room = rooms[socket.roomId];
    if (room && room.currentDrawer === socket.id) {
      room.strokes = [];
      io.to(socket.roomId).emit('clearCanvas');
    }
  });

  // Chat/Guessing
  socket.on('chatMessage', (message) => {
    const room = rooms[socket.roomId];
    if (!room) return;

    const player = room.players.find(p => p.id === socket.id);
    if (!player) return;

    if (room.state === 'drawing' && socket.id !== room.currentDrawer) {
      if (message.toLowerCase() === room.currentWord.toLowerCase() && !player.hasGuessed) {
        player.hasGuessed = true;
        // Award points based on time left
        const points = Math.max(10, room.timeLeft * 2);
        player.score += points;
        
        io.to(socket.roomId).emit('correctGuess', {
          username: player.username,
          playerId: socket.id,
          score: player.score
        });

        // Award points to the drawer as well
        const drawer = room.players.find(p => p.id === room.currentDrawer);
        if (drawer) {
            const drawerPoints = Math.floor(points / 2);
            drawer.score += drawerPoints;
            io.to(socket.roomId).emit('scoreUpdate', {
                playerId: drawer.id,
                score: drawer.score
            });
        }

        // Check if all non-drawers have guessed
        const allGuessed = room.players.every(p => p.id === room.currentDrawer || p.hasGuessed);
        if (allGuessed) {
            clearInterval(room.timer);
            io.to(socket.roomId).emit('turnEnd', { word: room.currentWord });
            setTimeout(() => startNextTurn(socket.roomId), 5000);
        }
        return; // Don't broadcast the actual word in chat
      }
    }

    io.to(socket.roomId).emit('chatMessage', {
      username: player.username,
      text: message
    });
  });

  socket.on('wordChosen', (word) => {
    const room = rooms[socket.roomId];
    if (room && room.state === 'choosing' && room.currentDrawer === socket.id) {
       if(room.wordChoices.includes(word)) {
           startDrawingTurn(socket.roomId, word);
       }
    }
  });

  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);
    if (socket.roomId && rooms[socket.roomId]) {
      const room = rooms[socket.roomId];
      room.players = room.players.filter(p => p.id !== socket.id);
      io.to(socket.roomId).emit('playerLeft', socket.id);
      
      if (room.players.length === 0) {
        if(room.timer) clearInterval(room.timer);
        delete rooms[socket.roomId];
      } else if (room.players.length < 2 && room.state !== 'waiting' && room.state !== 'gameover') {
         // Not enough players to continue, end the game!
         endGame(socket.roomId);
      } else if (room.currentDrawer === socket.id && room.state !== 'waiting' && room.state !== 'gameover') {
         // Drawer left mid-turn, but there are still enough players
         if(room.timer) clearInterval(room.timer);
         io.to(socket.roomId).emit('turnEnd', { word: room.currentWord, reason: 'Drawer disconnected' });
         setTimeout(() => startNextTurn(socket.roomId), 5000);
      }
    }
  });
});

async function startServer() {
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'spa',
  });
  
  app.use(vite.middlewares);

  const PORT = process.env.PORT || 3000;
  httpServer.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
  });
}

startServer();
