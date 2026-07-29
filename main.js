import { io } from 'socket.io-client';

// DOM Elements
const loginScreen = document.getElementById('login-screen');
const gameScreen = document.getElementById('game-screen');
const usernameInput = document.getElementById('username-input');
const joinBtn = document.getElementById('join-btn');

const playersList = document.getElementById('players-list');
const wordDisplay = document.getElementById('word-display');
const timerDisplay = document.getElementById('timer');

const canvas = document.getElementById('drawing-board');
const ctx = canvas.getContext('2d');
const overlay = document.getElementById('overlay');
const overlayText = document.getElementById('overlay-text');
const wordSelectionOverlay = document.getElementById('word-selection-overlay');
const wordChoicesDiv = document.getElementById('word-choices');
const gameOverOverlay = document.getElementById('game-over-overlay');
const winnerName = document.getElementById('winner-name');
const winnerScore = document.getElementById('winner-score');
const toolbar = document.getElementById('toolbar');
const colorBtns = document.querySelectorAll('.color-btn');
const sizeBtns = document.querySelectorAll('.size-btn');
const clearBtn = document.getElementById('clear-btn');

const chatMessages = document.getElementById('chat-messages');
const chatInput = document.getElementById('chat-input');
const sendBtn = document.getElementById('send-btn');

// Game State
let socket;
let isDrawer = false;
let isDrawing = false;
let myId = null;
let currentStroke = { color: '#000000', size: 10 };
const ROOM_ID = 'main-room'; // For simplicity, everyone joins one room

// Initialize Canvas
function resizeCanvas() {
    // Need to set internal dimensions to match display size for correct rendering
    const rect = canvas.parentElement.getBoundingClientRect();
    canvas.width = rect.width;
    canvas.height = rect.height;
}
window.addEventListener('resize', resizeCanvas);

// Connection & Login
joinBtn.addEventListener('click', () => {
    const username = usernameInput.value.trim();
    if (!username) return;

    loginScreen.classList.add('hidden');
    gameScreen.classList.remove('hidden');
    resizeCanvas(); // Ensure canvas is sized properly once visible

    // Initialize Socket
    socket = io();
    
    socket.on('connect', () => {
        myId = socket.id;
        socket.emit('joinRoom', { roomId: ROOM_ID, username });
    });

    setupSocketListeners();
});

// Socket Events
function setupSocketListeners() {
    socket.on('gameState', (state) => {
        updatePlayers(state.players, state.drawerId);
        state.strokes.forEach(drawStroke);
        updateTurnUI(state.drawerId);
    });

    socket.on('playerJoined', (player) => {
        addChatMessage(`System`, `${player.username} joined the game.`, 'system');
    });

    socket.on('playerLeft', (playerId) => {
        // Will be updated via complete player list refresh or handled here
        const li = document.getElementById(`player-${playerId}`);
        if(li) {
            const name = li.querySelector('.player-name').innerText;
            addChatMessage(`System`, `${name} left the game.`, 'system');
            li.remove();
        }
    });

    socket.on('choosingStart', (data) => {
        gameOverOverlay.classList.add('hidden');
        overlay.classList.add('hidden');
        ctx.clearRect(0, 0, canvas.width, canvas.height); // clear canvas visually
        
        isDrawer = data.drawerId === myId;
        updateTurnUI(data.drawerId);
        
        if (isDrawer) {
            wordDisplay.innerText = 'Choose a word...';
        } else {
            wordDisplay.innerText = 'Drawer is choosing a word...';
        }
    });

    socket.on('chooseWord', (choices) => {
        wordSelectionOverlay.classList.remove('hidden');
        wordChoicesDiv.innerHTML = '';
        choices.forEach(word => {
            const btn = document.createElement('button');
            btn.className = 'neon-btn small-btn';
            btn.innerText = word;
            btn.onclick = () => {
                socket.emit('wordChosen', word);
                wordSelectionOverlay.classList.add('hidden');
            };
            wordChoicesDiv.appendChild(btn);
        });
    });

    socket.on('turnStart', (data) => {
        wordSelectionOverlay.classList.add('hidden');
        overlay.classList.add('hidden');
        ctx.clearRect(0, 0, canvas.width, canvas.height); // clear canvas visually
        
        isDrawer = data.drawerId === myId;
        updateTurnUI(data.drawerId);
        timerDisplay.innerText = data.time;
        
        if (!isDrawer) {
            let hint = '';
            for(let i=0; i<data.wordLength; i++) hint += '_ ';
            wordDisplay.innerText = hint.trim();
        }
    });

    socket.on('hintUpdate', (hintStr) => {
        if (!isDrawer) {
            wordDisplay.innerText = hintStr;
        }
    });

    socket.on('wordToDraw', (word) => {
        wordDisplay.innerText = `Draw: ${word}`;
    });

    socket.on('timeUpdate', (time) => {
        timerDisplay.innerText = time;
    });

    socket.on('turnEnd', (data) => {
        overlay.classList.remove('hidden');
        overlayText.innerText = `The word was: ${data.word}`;
        isDrawer = false;
        toolbar.classList.add('disabled');
        // Instantly refresh/clear the board for all users
        ctx.clearRect(0, 0, canvas.width, canvas.height);
    });

    socket.on('gameWaiting', () => {
        gameOverOverlay.classList.add('hidden');
        wordDisplay.innerText = 'Waiting for more players...';
        overlay.classList.add('hidden');
        
        // Reset all local player scores for the next game
        document.querySelectorAll('.player-score').forEach(el => el.innerText = '0');
    });

    socket.on('gameOver', (data) => {
        overlay.classList.add('hidden');
        wordSelectionOverlay.classList.add('hidden');
        toolbar.classList.add('disabled');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        
        gameOverOverlay.classList.remove('hidden');
        winnerName.innerText = `${data.winner} WINS!`;
        winnerScore.innerText = `With ${data.score} points`;
        
        // Update the player list with final scores
        updatePlayers(data.players, null);
    
        // Fireworks!
        const duration = 8 * 1000;
        const end = Date.now() + duration;
        (function frame() {
            confetti({
                particleCount: 5,
                angle: 60,
                spread: 55,
                origin: { x: 0 },
                colors: ['#ff3366', '#33ccff', '#33ff99', '#ffcc00'],
                zIndex: 1000
            });
            confetti({
                particleCount: 5,
                angle: 120,
                spread: 55,
                origin: { x: 1 },
                colors: ['#ff3366', '#33ccff', '#33ff99', '#ffcc00'],
                zIndex: 1000
            });
            if (Date.now() < end) {
                requestAnimationFrame(frame);
            }
        }());
    });

    socket.on('draw', (strokeData) => {
        drawStroke(strokeData);
    });

    socket.on('clearCanvas', () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
    });

    socket.on('chatMessage', (data) => {
        addChatMessage(data.username, data.text);
    });

    socket.on('correctGuess', (data) => {
        addChatMessage(data.username, 'guessed the word!', 'correct-guess');
        // Update score
        const el = document.querySelector(`#player-${data.playerId} .player-score`);
        if(el) el.innerText = data.score;
        
        const li = document.getElementById(`player-${data.playerId}`);
        if(li) li.classList.add('guessed');
    });

    socket.on('scoreUpdate', (data) => {
        const el = document.querySelector(`#player-${data.playerId} .player-score`);
        if(el) el.innerText = data.score;
    });
}

// UI Updaters
function updatePlayers(players, drawerId) {
    playersList.innerHTML = '';
    players.sort((a,b) => b.score - a.score).forEach(p => {
        const li = document.createElement('li');
        li.id = `player-${p.id}`;
        li.className = 'player-item';
        if (p.id === drawerId) li.classList.add('drawer');
        if (p.hasGuessed) li.classList.add('guessed');
        
        li.innerHTML = `
            <span class="player-name">${p.username} ${p.id === myId ? '(You)' : ''}</span>
            <span class="player-score">${p.score}</span>
        `;
        playersList.appendChild(li);
    });
}

function updateTurnUI(drawerId) {
    // Update players list highlights visually
    document.querySelectorAll('.player-item').forEach(el => {
        el.classList.remove('drawer', 'guessed');
    });
    const drawerEl = document.getElementById(`player-${drawerId}`);
    if(drawerEl) drawerEl.classList.add('drawer');

    if (isDrawer) {
        toolbar.classList.remove('disabled');
        chatInput.disabled = true;
        chatInput.placeholder = "You are drawing!";
    } else {
        toolbar.classList.add('disabled');
        chatInput.disabled = false;
        chatInput.placeholder = "Type your guess here...";
        chatInput.focus();
    }
}

function addChatMessage(username, text, type = 'normal') {
    const msg = document.createElement('div');
    msg.className = `chat-msg ${type}`;
    if (type === 'normal') {
        msg.innerHTML = `<span class="username">${username}:</span>${text}`;
    } else {
        msg.innerHTML = `${type === 'system' ? '' : `<span class="username">${username}</span>`}${text}`;
    }
    chatMessages.appendChild(msg);
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

// Canvas Drawing Logic
function getMousePos(evt) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
        x: (evt.clientX - rect.left) * scaleX,
        y: (evt.clientY - rect.top) * scaleY
    };
}

canvas.addEventListener('mousedown', (e) => {
    if (!isDrawer) return;
    isDrawing = true;
    const pos = getMousePos(e);
    
    // Start a new path locally
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
});

canvas.addEventListener('mousemove', (e) => {
    if (!isDrawing || !isDrawer) return;
    const pos = getMousePos(e);
    
    // Draw locally for instant feedback
    ctx.lineTo(pos.x, pos.y);
    ctx.strokeStyle = currentStroke.color;
    ctx.lineWidth = currentStroke.size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Emit to server (normalized coordinates)
    socket.emit('draw', {
        x: pos.x / canvas.width,
        y: pos.y / canvas.height,
        color: currentStroke.color,
        size: currentStroke.size,
        type: 'line'
    });
});

canvas.addEventListener('mouseup', () => {
    if(!isDrawer) return;
    isDrawing = false;
    socket.emit('draw', { type: 'end' }); // Mark end of stroke
});
canvas.addEventListener('mouseout', () => {
    if(isDrawer && isDrawing) {
        isDrawing = false;
        socket.emit('draw', { type: 'end' });
    }
});

// Touch Events for Mobile
function getTouchPos(evt) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
        x: (evt.touches[0].clientX - rect.left) * scaleX,
        y: (evt.touches[0].clientY - rect.top) * scaleY
    };
}

canvas.addEventListener('touchstart', (e) => {
    if (!isDrawer) return;
    e.preventDefault(); // Prevent scrolling while drawing
    isDrawing = true;
    const pos = getTouchPos(e);
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
}, {passive: false});

canvas.addEventListener('touchmove', (e) => {
    if (!isDrawing || !isDrawer) return;
    e.preventDefault();
    const pos = getTouchPos(e);
    
    ctx.lineTo(pos.x, pos.y);
    ctx.strokeStyle = currentStroke.color;
    ctx.lineWidth = currentStroke.size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    socket.emit('draw', {
        x: pos.x / canvas.width,
        y: pos.y / canvas.height,
        color: currentStroke.color,
        size: currentStroke.size,
        type: 'line'
    });
}, {passive: false});

canvas.addEventListener('touchend', (e) => {
    if(!isDrawer) return;
    e.preventDefault();
    isDrawing = false;
    socket.emit('draw', { type: 'end' });
}, {passive: false});

function drawStroke(data) {
    if (data.type === 'end') {
        ctx.beginPath(); // Reset path for next stroke
        return;
    }
    // Denormalize coordinates
    const realX = data.x * canvas.width;
    const realY = data.y * canvas.height;
    
    ctx.lineTo(realX, realY);
    ctx.strokeStyle = data.color;
    ctx.lineWidth = data.size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(realX, realY);
}

// Toolbar Logic
colorBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        if (!isDrawer) return;
        colorBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentStroke.color = btn.dataset.color;
    });
});

sizeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        if (!isDrawer) return;
        sizeBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentStroke.size = parseInt(btn.dataset.size);
    });
});

clearBtn.addEventListener('click', () => {
    if (!isDrawer) return;
    socket.emit('clearCanvas');
});

// Chat Logic
function sendMessage() {
    const text = chatInput.value.trim();
    if (text && !isDrawer) {
        socket.emit('chatMessage', text);
        chatInput.value = '';
    }
}

sendBtn.addEventListener('click', sendMessage);
chatInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') sendMessage();
});
