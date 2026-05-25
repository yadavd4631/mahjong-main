// ═══════════════════════════════════════════════════════
// CLIENT — UI, human actions, socket communication
// All game logic is authoritative on the server.
// G is a read-only mirror updated via 'gameState' events.
// ═══════════════════════════════════════════════════════

if (typeof io === 'undefined') {
  console.warn('socket.io not loaded yet — server might be slow or unreachable');
  document.addEventListener('DOMContentLoaded', () => {
    const el = document.getElementById('lobbyStatus');
    if (el) el.textContent = 'Connecting to server...';
  });
}
const socketUrl = window.MAHJO_CONFIG && window.MAHJO_CONFIG.serverUrl();
const socketOptions = {
  reconnectionDelay: 500,
  reconnectionDelayMax: 3000,
  timeout: 15000,
  transports: ['websocket', 'polling'], // Try websocket first
};

function initSocket() {
  if (typeof io === 'undefined') return null;
  if (window.socket) return window.socket;

  const sock = socketUrl ? io(socketUrl, socketOptions) : io(socketOptions);
  window.socket = sock;

  sock.on('connect', () => {
    clearResumeState();
    setLobbyStatus('');
  });

  sock.on('disconnect', () => {
    window.__mahjoSocketAuthed = false;
    if (!currentRoom) setLobbyStatus('Connection lost — reconnecting…');
    else showLobbyAfterLeavingLiveGame('Connection lost. You left the live game.');
  });

  sock.on('connect_error', () => {
    if (!currentRoom) setLobbyStatus('Connection failed — retrying…');
  });

  // Re-attach all other listeners if needed, or better yet, define them globally
  _setupSocketListeners(sock);

  return sock;
}

window.initSocket = initSocket;

let socket = initSocket();
window.socket = socket;

// If socket couldn't be initialized immediately, try again periodically
if (!socket) {
  const retryInterval = setInterval(() => {
    socket = initSocket();
    if (socket) {
      window.socket = socket;
      clearInterval(retryInterval);
      console.log('Socket initialized after retry');
      // Trigger any pending auth
      if (typeof _auth !== 'undefined' && _auth.currentUser) {
        // This is handled by onAuthStateChanged but we might need a manual kick
      }
    }
  }, 1000);
}
window.__passportGuideClosePending = false;
window.__passportGuideClosedOnce = false;
window.__earlyActiveSeat = null;
window.__earlyActiveSeatTimer = null;
const SETTINGS_THEME_KEY = 'mahjo-theme';
const SETTINGS_SOUND_KEY = 'mahjo-sound-muted';
const SETTINGS_BOT_DIFFICULTY_KEY = 'mahjo-bot-difficulty';
const RESUME_STATE_KEY = 'mahjo-active-room';
const BOT_DIFFICULTIES = ['easy', 'medium', 'hard'];
// ── GLOBAL STATE ──────────────────────────────────────
// G mirrors the sanitised server state for this client.
// Client-only fields (selectedTile, _winningArrangement) are preserved across updates.
let G = {
  mySeat: 'south',  // overwritten by server on first gameState
  humanPhase: 'wait',
  selectedTile: null,
  selectedExchangeTiles: [],
  _customHandOrderIdsBySeat: { east: [], south: [], west: [], north: [] },
  _winningArrangement: null,
  _claimedDiscard: null,
  _jokerExchangeMode: false,
  _jokerExchangeTileId: null,
  _americanClaimMode: false,
  hands: { east: [], south: [], west: [], north: [] },
  displayed: { east: [], south: [], west: [], north: [] },
  globalDiscards: [],
  bonus: { east: [], south: [], west: [], north: [] },
  scores: { east: 0, south: 0, west: 0, north: 0 },
  dead: { east: false, south: false, west: false, north: false },
  concealedKongs: { east: [], south: [], west: [], north: [] },
  currentPlayer: 'east',
  lastDiscard: null, lastDiscardPlayer: null,
  declWindow: false, declWindowTimeLeft: null,
  windMap: WIND_MAPS[0],
  turnOrder: ['east', 'south', 'west', 'north'],
  gameNum: 1, rotation: 0, wallLeft: 72,
  canPungNow: false, canChowNow: false, canMahjongNow: false, canBuyNow: false, canKongNow: false,
  canQuintNow: false, canSextetNow: false,
  canJokerExchangeNow: false,
  botDifficulty: 'hard',
  westRoundEnabled: false,
  northRoundEnabled: false,
  northWestRoundEnabled: false,
  americanRoundEnabled: false,
  northWestJokerNumber: null,
  playerNames: {},
};
window.G = G;

function clearEarlyActiveSeat() {
  if (window.__earlyActiveSeatTimer) {
    clearTimeout(window.__earlyActiveSeatTimer);
    window.__earlyActiveSeatTimer = null;
  }
  window.__earlyActiveSeat = null;
}

function refreshActiveSeatChrome() {
  if (typeof document === 'undefined' || !window.G) return;
  const visualActiveSeat = window.__earlyActiveSeat || G.currentPlayer;
  const seats = Array.isArray(G.turnOrder) && G.turnOrder.length ? G.turnOrder : ['east', 'south', 'west', 'north'];
  seats.forEach(actualSeat => {
    const displaySlot = typeof getSeatDisplaySlot === 'function' ? getSeatDisplaySlot(actualSeat) : actualSeat;
    const panel = document.getElementById(`panel-${displaySlot}`);
    if (panel) panel.classList.toggle('active', visualActiveSeat === actualSeat);
    const windChip = document.getElementById(`wchip-${displaySlot}`);
    if (windChip) windChip.classList.toggle('active', visualActiveSeat === actualSeat);
  });
}

function scheduleActiveSeatChromeRefresh() {
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(refreshActiveSeatChrome);
  } else {
    refreshActiveSeatChrome();
  }
}

function nextSeatAfter(seat) {
  const order = Array.isArray(G.turnOrder) ? G.turnOrder : [];
  const idx = order.indexOf(seat);
  if (idx === -1 || order.length === 0) return null;
  return order[(idx + 1) % order.length];
}

function showEarlyActiveSeat(seat) {
  if (!seat || seat === window.__earlyActiveSeat) return;
  clearEarlyActiveSeat();
  window.__earlyActiveSeat = seat;
  scheduleActiveSeatChromeRefresh();
}

let currentRoom = null;
window.currentRoom = null;
let roomPlayers = []; // Store room players data
let gameIsOver = false;
let amIHost = false;

// State tracking for game event logging - no longer needed for primary logging as we use server events
// but kept for any client-side specific needs if they arise.
let lastGameStateLog = {
  gameNum: 1,
  gameOver: false,
};

function resetRoundAnimationState() {
  if (window.__suppressHandDrawIds instanceof Set) {
    window.__suppressHandDrawIds.clear();
  }
  window.__pendingBoughtTile = null;

  const discardPool = document.getElementById('discardPool');
  if (discardPool) delete discardPool.dataset.tileKey;

  ['south', 'east', 'north', 'west'].forEach(slot => {
    const handEl = document.getElementById(`hand-${slot}`);
    const dispEl = document.getElementById(`disp-${slot}`);
    if (handEl) delete handEl.dataset.count;
    if (dispEl) {
      delete dispEl.dataset.key;
      delete dispEl.dataset.setCount;
    }
  });
}

function ensureCustomHandOrderStore() {
  if (!G._customHandOrderIdsBySeat) {
    G._customHandOrderIdsBySeat = { east: [], south: [], west: [], north: [] };
  }
  return G._customHandOrderIdsBySeat;
}

function rememberCurrentHandOrder(seat) {
  if (!seat || !G.hands || !G.hands[seat]) return;
  const store = ensureCustomHandOrderStore();
  store[seat] = G.hands[seat].map(t => t.id);
}

window.rememberCurrentHandOrder = rememberCurrentHandOrder;

function getTileName(tile) {
  if (!tile) return '?';
  if (tile.suit === 'wind') {
    const windNames = { E: 'East', S: 'South', W: 'West', N: 'North' };
    return windNames[tile.value] || tile.value;
  }
  if (tile.suit === 'dragon') {
    const dragonNames = { green: 'Green Dragon', red: 'Red Dragon', white: 'White Dragon' };
    return dragonNames[tile.value] || tile.value;
  }
  if (tile.suit === 'flower') return `Flower ${tile.value}`;
  if (tile.suit === 'season') return `Season ${tile.value}`;
  const suitNames = { char: 'char', bam: 'bam', circ: 'circ' };
  return `${tile.value} ${suitNames[tile.suit] || tile.suit}`;
}

function detectGameEvents(oldState, newState) {
  // Logic migrated to server-side logging for reliability.
  // This function can be kept as a placeholder or used for UI-only transitions.
}

function detectMeldType(tiles) {
  if (!tiles || tiles.length === 0) return 'meld';
  if (tiles.length === 3) {
    // Check if Pung (3 identical) or Chow (sequence)
    const isPung = tiles.every(t => t.suit === tiles[0].suit && t.value === tiles[0].value);
    return isPung ? 'pung' : 'chow';
  }
  if (tiles.length === 2) return 'pair';
  return 'meld';
}

function clearResumeState() {
  try { localStorage.removeItem(RESUME_STATE_KEY); } catch {}
}

function saveResumeState() {}
function hideRejoinScreen() {}
function resumeCurrentRoom() {
  clearResumeState();
}

window.resumeCurrentRoom = resumeCurrentRoom;

function showLobbyAfterLeavingLiveGame(message = '') {
  currentRoom = null;
  window.currentRoom = null;
  clearResumeState();
  document.getElementById('mahjongDeclOverlay')?.classList.add('hidden');
  document.getElementById('mahjongWaitOverlay')?.classList.add('hidden');
  document.getElementById('deadHandOverlay')?.classList.add('hidden');
  document.getElementById('passportDeadOverlay')?.classList.add('hidden');
  document.getElementById('winOverlay')?.classList.add('hidden');
  hideAllPregameScreens();
  document.getElementById('gameScreen')?.classList.add('hidden');
  document.getElementById('homeScreen')?.classList.remove('hidden');
  resetPreLobbyView();
  hideMahjongDeclBanner();
  G.selectedTile = null;
  G.selectedExchangeTiles = [];
  G._winningArrangement = null;
  G._claimedDiscard = null;
  setLobbyStatus(message);
}

// ── SOCKET: LOBBY ─────────────────────────────────────

function _resolvePlayerName() {
  const u = window.currentUser || (typeof currentUser !== 'undefined' ? currentUser : null);
  const raw = (u && u.displayName) ? u.displayName.trim() : '';
  if (raw) return raw.split(' ')[0];
  return 'Player';
}

function createRoom() {
  const name = _resolvePlayerName();
  socket.emit('createRoom', { playerName: name });
}

function _readJoinCode() {
  return Array.from(document.querySelectorAll('.join-code-box'))
    .map(b => (b.value || '').trim().toUpperCase())
    .join('');
}

function joinRoom() {
  const name = _resolvePlayerName();
  const code = _readJoinCode();
  if (code.length < 4) { setLobbyStatus('Enter a full 4-character code', 'joinStatus'); return; }
  if (!socket.connected) { setLobbyStatus('Still connecting — please try again in a moment', 'joinStatus'); return; }
  socket.emit('joinRoom', { playerName: name, code });
}

function createRoomFromHome() { createRoom(); }
function joinRoomFromCode()    { joinRoom(); }

function startGame() {
  // This function is now deprecated - use startGameFromLobby instead
  startGameFromLobby();
}

if (socket) {
  socket.on('connect', () => {
    clearResumeState();
    setLobbyStatus('');
  });

  socket.on('disconnect', () => {
    window.__mahjoSocketAuthed = false;
    if (!currentRoom) setLobbyStatus('Connection lost — reconnecting…');
    else showLobbyAfterLeavingLiveGame('Connection lost. You left the live game.');
  });

  socket.on('connect_error', () => {
    if (!currentRoom) setLobbyStatus('Connection failed — retrying…');
  });
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (!socket.connected) socket.connect();
});

window.addEventListener('pageshow', () => {
  if (!socket.connected) socket.connect();
});

function _setupSocketListeners(sock) {
  if (!sock) return;

  sock.on('roomCreated', ({ code, players }) => {
    currentRoom = code;
    window.currentRoom = code;
    roomPlayers = players;
    amIHost = true;
    saveResumeState({ seat: 'south' });
    showPreLobby(code, /*isHost*/ true);
    updatePlayerList(players);
    setLobbyStatus('');
  });

  sock.on('playerJoined', ({ code, players }) => {
    roomPlayers = players;
    if (!currentRoom) {
      currentRoom = code;
      window.currentRoom = code;
      amIHost = false;
      showPreLobby(code, /*isHost*/ false);
    }
    const me = players.find(p => p.id === sock.id);
    saveResumeState({ seat: me?.seat || G.mySeat || null });
    updatePlayerList(players);
  });

  sock.on('gameStart', (data = {}) => {
    if (!currentRoom) return;
    hideRejoinScreen();
    if (Array.isArray(data.players)) roomPlayers = data.players;
    gameIsOver = false;
    const selectedMode = document.querySelector('input[name="lobbyGameMode"]:checked')?.value || '';
    const inferredPassportStart =
      data.passportEnabled === true ||
      (typeof data.passportEnabled !== 'boolean' && selectedMode === 'passport');
    const inferredSouthStart =
      data.southRoundEnabled === true ||
      (typeof data.southRoundEnabled !== 'boolean' && selectedMode === 'south');
    const inferredWestStart =
      data.westRoundEnabled === true ||
      (typeof data.westRoundEnabled !== 'boolean' && selectedMode === 'west');
    const inferredNorthWestStart =
      data.northWestRoundEnabled === true ||
      (typeof data.northWestRoundEnabled !== 'boolean' && selectedMode === 'north-west');
    const inferredAmericanStart =
      data.americanRoundEnabled === true ||
      (typeof data.americanRoundEnabled !== 'boolean' && selectedMode === 'american');
    const inferredNorthStart =
      data.northRoundEnabled === true ||
      (typeof data.northRoundEnabled !== 'boolean' && selectedMode === 'north');
    if (typeof data.passportEnabled === 'boolean') G.passportEnabled = data.passportEnabled;
    else G.passportEnabled = inferredPassportStart;
    if (typeof data.southRoundEnabled === 'boolean') G.southRoundEnabled = data.southRoundEnabled;
    else G.southRoundEnabled = inferredSouthStart;
    if (typeof data.westRoundEnabled === 'boolean') G.westRoundEnabled = data.westRoundEnabled;
    else G.westRoundEnabled = inferredWestStart;
    if (typeof data.northWestRoundEnabled === 'boolean') G.northWestRoundEnabled = data.northWestRoundEnabled;
    else G.northWestRoundEnabled = inferredNorthWestStart;
    if (typeof data.americanRoundEnabled === 'boolean') G.americanRoundEnabled = data.americanRoundEnabled;
    else G.americanRoundEnabled = inferredAmericanStart;
    if (typeof data.northRoundEnabled === 'boolean') G.northRoundEnabled = data.northRoundEnabled;
    else G.northRoundEnabled = inferredNorthStart;
    G.botDifficulty = BOT_DIFFICULTIES.includes(data.botDifficulty) ? data.botDifficulty : 'hard';
    window.__passportGuideClosePending = !!(
      inferredPassportStart &&
      !inferredSouthStart &&
      !inferredWestStart &&
      !inferredNorthWestStart &&
      !inferredNorthStart &&
      (data.awaitingPassportGuide !== false)
    );
    window.__passportGuideClosedOnce = false;
    if (typeof data.gameNum === 'number') G.gameNum = data.gameNum;
    _pendingDealAnimation = true;
    resetRoundAnimationState();
    hideAllPregameScreens();
    document.getElementById('gameScreen').classList.remove('hidden');
    document.getElementById('winOverlay').classList.add('hidden');
    hideMahjongDeclBanner();
    if (window.__passportGuideClosePending) {
      requestAnimationFrame(() => {
        renderPassportOptions?.();
        document.getElementById('passportOptionsOverlay')?.classList.remove('hidden');
      });
    } else if (!data.passportEnabled) {
      document.getElementById('passportOptionsOverlay')?.classList.add('hidden');
    }

    const chatMsgs = document.getElementById('chatMessages');
    const logMsgs = document.getElementById('logMessages');
    if (chatMsgs) chatMsgs.innerHTML = '';
    if (logMsgs) logMsgs.innerHTML = '';
  });

  sock.on('error', (msg) => {
    if (currentRoom && /room not found|room is full|no seat available/i.test(String(msg || ''))) {
      clearResumeState();
    }
    if (currentRoom && typeof showToast === 'function') showToast(msg);
    setLobbyStatus(msg);
  });

  sock.on('gameState', (state) => {
    if (!currentRoom) return;
    const prevGameNum = G.gameNum;
    const prevGlobalPhase = G.globalPhase;
    const prevSouthRoundEnabled = G.southRoundEnabled;
    const prevLastDiscardId = G.lastDiscard ? G.lastDiscard.id : null;
    const prevCurrentPlayer = G.currentPlayer;

    const selectedTile = G.selectedTile;
    const selectedExchangeTiles = G.selectedExchangeTiles || [];
    const winningArr = G._winningArrangement;
    const winningNorthInfo = G._winningNorthInfo;
    const claimedDiscard = G._claimedDiscard;
    const americanClaimMode = !!G._americanClaimMode;
    const wasPassportSet = G.passportEnabled;
    const customHandOrderStore = ensureCustomHandOrderStore();

    const mySeatPre = G.mySeat || 'south';
    if ((!customHandOrderStore[mySeatPre] || customHandOrderStore[mySeatPre].length === 0) && G.hands && G.hands[mySeatPre]) {
      customHandOrderStore[mySeatPre] = G.hands[mySeatPre].map(t => t.id);
    }
    const customOrderIds = [...(customHandOrderStore[mySeatPre] || [])];

    Object.assign(G, state);
    window.G = G;
    saveResumeState({ seat: G.mySeat || null });

    const isBotSeat = (seat) => {
      const name = G.playerNames ? G.playerNames[seat] : '';
      return typeof name === 'string' && name.startsWith('Bot ');
    };

    if (G.currentPlayer !== prevCurrentPlayer) {
      clearEarlyActiveSeat();
      G._jokerExchangeMode = false;
      G._jokerExchangeTileId = null;
      G._americanClaimMode = americanClaimMode && G.americanRoundEnabled && G.declWindow && G.currentPlayer === (G.mySeat || 'south');
    }

    const currentDiscardId = G.lastDiscard ? G.lastDiscard.id : null;
    if (currentDiscardId && currentDiscardId !== prevLastDiscardId && G.lastDiscardPlayer) {
      clearEarlyActiveSeat();
      const nextSeat = nextSeatAfter(G.lastDiscardPlayer);
      if (nextSeat && nextSeat !== G.currentPlayer && isBotSeat(nextSeat)) {
        window.__earlyActiveSeatTimer = setTimeout(() => {
          if (!window.G || window.G !== G) return;
          if (!window.G.lastDiscard || window.G.lastDiscard.id !== currentDiscardId) return;
          if (window.G.currentPlayer === nextSeat) return;
          window.__earlyActiveSeat = nextSeat;
          scheduleActiveSeatChromeRefresh();
        }, 1000);
      }
    }

    if (G.gameNum !== prevGameNum) resetRoundAnimationState();
    if (
      ((G.southRoundEnabled && prevGlobalPhase === 'card_select') ||
        (G.northWestRoundEnabled && prevGlobalPhase === 'north_west_joker_select')) &&
      G.globalPhase !== prevGlobalPhase
    ) {
      _pendingDealAnimation = true;
    }

    G.selectedTile = selectedTile;
    G.selectedExchangeTiles = G.globalPhase !== prevGlobalPhase ? [] : selectedExchangeTiles;
    G._customHandOrderIdsBySeat = customHandOrderStore;
    G._winningArrangement = winningArr;
    G._winningNorthInfo = winningNorthInfo;
    G._claimedDiscard = claimedDiscard;
    if (americanClaimMode && G.americanRoundEnabled && G.declWindow && G.currentPlayer === mySeat && (G.canPungNow || G.canKongNow || G.canQuintNow || G.canSextetNow)) {
      G._americanClaimMode = true;
    }
    if (!G.southRoundEnabled) G._winningSouthCard = null;
    if (!G.northRoundEnabled) G._winningNorthInfo = null;

    const mySeat = G.mySeat || 'south';
    if (customOrderIds.length > 0 && G.hands && G.hands[mySeat]) {
      const newHand = G.hands[mySeat];
      const ordered = [];
      customOrderIds.forEach(id => {
        const t = newHand.find(t => t.id === id);
        if (t) ordered.push(t);
      });
      newHand.forEach(t => {
        if (!customOrderIds.includes(t.id)) ordered.push(t);
      });
      G.hands[mySeat] = ordered;
    }
    rememberCurrentHandOrder(mySeat);
    if (G.selectedTile !== null && !G.hands[mySeat].find(t => t.id === G.selectedTile)) {
      G.selectedTile = null;
    }
    let allMyTiles = [...(G.hands[mySeat]||[])];
    if (G.receivedExchanges && G.receivedExchanges[mySeat]) {
      allMyTiles.push(...G.receivedExchanges[mySeat].filter(t => !t._inHand));
    }
    G.selectedExchangeTiles = G.selectedExchangeTiles.filter(id => allMyTiles.find(t => t.id === id));
    if (G.americanRoundEnabled) {
      G.selectedExchangeTiles = G.selectedExchangeTiles.filter(id => {
        const tile = allMyTiles.find(t => t.id === id);
        return tile && tile.suit !== 'joker';
      });
    }
    if (!G.canJokerExchangeNow) {
      G._jokerExchangeMode = false;
      G._jokerExchangeTileId = null;
    } else if (G._jokerExchangeTileId && !G.hands[mySeat].find(t => t.id === G._jokerExchangeTileId)) {
      G._jokerExchangeTileId = null;
    }
    if (!G.americanRoundEnabled || !G.declWindow || !(G.canPungNow || G.canKongNow || G.canQuintNow || G.canSextetNow)) {
      G._americanClaimMode = false;
    }

    const isExchangePhase = G.globalPhase && (
      G.globalPhase.startsWith('charleston') ||
      G.globalPhase.startsWith('ttt_exchange') ||
      G.globalPhase.startsWith('wall_exchange') ||
      G.globalPhase === 'american_courtesy_select'
    );
    const roundMode = getCurrentRoundMode(G);
    const roundLabel = roundMode?.getRoundLabel ? roundMode.getRoundLabel(G) : 'East Round';
    document.getElementById('roundBadge').textContent = `${roundLabel} \u00b7 Game ${G.gameNum}`;
    updatePassportBadge(G.passportEnabled);
    roundMode?.applyGameStateUI?.({ G, wasPassportSet, isExchangePhase });

    try {
      renderAll();
      if (window.southDetectPhaseChange) window.southDetectPhaseChange(G.globalPhase);
      if (_pendingDealAnimation && typeof FX !== 'undefined') {
        _pendingDealAnimation = false;
        const mySeat = G.mySeat || 'south';
        requestAnimationFrame(() => {
          const handEl = document.getElementById('hand-south');
          if (handEl) FX.dealHand(handEl);
        });
      }
    } catch (err) {
      console.error('[CLIENT] Render error:', err);
    }

    const waitOverlay = document.getElementById('mahjongWaitOverlay');
    if (G.declaringMahjong && G.declaringMahjong !== mySeat) {
      const declName = (G.playerNames && G.playerNames[G.declaringMahjong]) || G.declaringMahjong;
      document.getElementById('mahjongWaitTitle').textContent = `${declName} is declaring Mahjong!`;
      document.getElementById('mahjongWaitMsg').textContent =
        roundMode?.getWaitOverlayMessage?.({ G, declName }) || 'Arranging tiles\u2026 please wait.';
      waitOverlay.classList.remove('hidden');
    } else {
      waitOverlay.classList.add('hidden');
    }

    if (G.gameOver) {
      const overlay = document.getElementById('mahjongDeclOverlay');
      if (overlay) overlay.classList.add('hidden');
      declClaimedDiscard = null;
      G._claimedDiscard = null;
      G.declWindowTile = null;
      G.declWindowFrom = null;
    }
    if (!G.declWindow) hideMahjongDeclBanner();

    detectGameEvents(lastGameStateLog, G);
    lastGameStateLog = {
      gameNum: G.gameNum,
      gameOver: G.gameOver,
    };

    if (G.currentPlayer === mySeat) {
      if (G.humanPhase === 'draw') {
        showToast(G.canBuyNow ? 'Your turn \u2014 draw or buy the discard \u2728' : 'Your turn \u2014 draw a tile \u2728');
        FX.yourTurn();
      }
    }

    if (G.declWindow && (G.canPungNow || G.canKongNow || G.canQuintNow || G.canSextetNow || G.canChowNow)) {
      FX.declWindow();
    }
  });

  sock.on('gameOver', ({ winner, scoreData, scores, winnerHand, winnerDisplayed, concealedKongs, passportSlots, remainingSlots, passportClaim, northClaims, northPassportSlots, northRemainderSlot, southWinningCard }) => {
    if (!currentRoom) return;
    gameIsOver = true;
    hideMahjongDeclBanner();
    document.getElementById('mahjongWaitOverlay').classList.add('hidden');
    if (scores) G.scores = scores;
    const roundMode = getCurrentRoundMode(G);

    if (winner) {
      const winnerName = (G.playerNames && G.playerNames[winner]) || winner;
      addLog(`🀄 ${winnerName} won!`);
      roundMode?.handleGameOverPayload?.({
        G, winner, winnerHand, winnerDisplayed, concealedKongs, passportSlots, remainingSlots, passportClaim, northClaims, northPassportSlots, northRemainderSlot, southWinningCard
      });
      const isMe = winner === (G.mySeat || 'south');
      FX.win(isMe);
      showWinModal(winner, scoreData);
    } else {
      G._winningPassportInfo = null;
      G._winningNorthInfo = null;
      G._winningSouthCard = null;
      addLog(`Draw: Wall ran out, no winner this round.`);
      document.getElementById('winTitle').textContent = 'Draw Game';
      document.getElementById('winMsg').textContent = scoreData?.westDraw
        ? 'The wall ran out. Eligible West/Goulash hands have been scored.'
        : 'The wall ran out \u2014 no winner this round.';
      document.getElementById('winHandSection').classList.add('hidden');
      let html = scoreData?.westDraw
        ? `<tr><th>Player</th><th>Hand</th><th>Base</th><th>Doubles</th><th>Total</th></tr>`
        : `<tr><th>Player</th><th>Total</th></tr>`;
      PLAYERS.forEach(p => {
        const label = p === (G.mySeat || 'south') ? 'You' : (G.playerNames[p] || p);
        const row = scoreData?.scoreByPlayer ? scoreData.scoreByPlayer[p] : null;
        if (scoreData?.westDraw) {
          html += `<tr class="${row ? 'win-row' : 'loss-row'}">
            <td>${label}</td>
            <td>${row ? row.category : 'No count'}</td>
            <td>${row ? row.base : '\u2014'}</td>
            <td>${row ? row.doubles : '\u2014'}</td>
            <td>${G.scores[p]}</td>
          </tr>`;
        } else {
          html += `<tr><td>${label}</td><td>${G.scores[p]}</td></tr>`;
        }
      });
      document.getElementById('scoreTable').innerHTML = html;
      document.getElementById('winOverlay').classList.remove('hidden');
    }
  });

  sock.on('mahjongDeclaring', ({ name, seat }) => {
    if (!currentRoom) return;
    addLog(`${name} is declaring Mahjong...`);
    if (seat !== (G.mySeat || 'south')) showMahjongDeclBanner(name);
  });

  sock.on('wrongMahjong', ({ seat, name, passportFailReason }) => {
    if (!currentRoom) return;
    const mySeat = G.mySeat || 'south';
    if (passportFailReason) {
      addLog(`❌ ${name} - ${passportFailReason}`);
    } else {
      addLog(`❌ ${name} - Invalid hand (dead)`);
    }
    FX.invalid();
    document.getElementById('mahjongDeclOverlay')?.classList.add('hidden');
    document.getElementById('mahjongWaitOverlay')?.classList.add('hidden');
    hideMahjongDeclBanner();
    const roundMode = getCurrentRoundMode(G);
    roundMode?.showWrongMahjongOverlay?.({ seat, name, mySeat, passportFailReason, G });
  });

  sock.on('chatMessage', ({ name, message }) => {
    if (!currentRoom) return;
    addChatMessage(`${name}: ${message}`);
  });

  sock.on('gameLog', ({ message }) => {
    if (!currentRoom) return;
    addLog(message);
    const isBonus = /flower|season|🌸|🍀/i.test(message);
    if (isBonus && typeof FX !== 'undefined') {
      const match = message.match(/\((East|South|West|North)\)/i);
      if (match) {
        const seat = match[1].toLowerCase();
        const slot = (typeof getSeatDisplaySlot === 'function') ? getSeatDisplaySlot(seat) : seat;
        const bonusEl = document.getElementById(`bonus-${slot}`);
        if (bonusEl) FX.bonus(bonusEl);
      }
    }
  });

  sock.on('roomClosed', ({ reason }) => {
    hideRejoinScreen();
    clearResumeState();
    returnToHome();
    setLobbyStatus(reason || 'The game ended because everyone left.');
  });

  sock.on('returnedToLobby', ({ roomScores }) => {
    document.getElementById('winOverlay').classList.add('hidden');
    G._winningSouthCard = null;
    document.getElementById('gameScreen').classList.add('hidden');
    document.getElementById('roomLobbyScreen').classList.remove('hidden');
    setLobbyStatus('');
    updateRoomScores(roomScores);
    updateLobbyPlayerList();
    const guestMode = !amIHost;
    document.querySelectorAll('#lobbyModeGrid .lobby-mode-tile:not(.lobby-mode-tile-inert)').forEach(t => {
      t.disabled = guestMode;
    });
    const startBtn = document.querySelector('#roomLobbyScreen .cta-gold');
    if (startBtn) startBtn.disabled = guestMode;
    const hostMsg = document.getElementById('lobbyHostOnlyMsg');
    if (hostMsg) hostMsg.classList.toggle('hidden', !guestMode);
  });

  sock.on('hostEnteredLobby', () => {
    enterRoomLobby(/*asGuest*/ true);
  });
}

function enterRoomLobby(asGuest) {
  hideAllPregameScreens();
  document.getElementById('roomLobbyScreen').classList.remove('hidden');
  document.getElementById('lobbyDisplayCode').textContent = currentRoom || '';
  const panelCode = document.getElementById('lobbyPanelRoomCode');
  if (panelCode) panelCode.textContent = currentRoom || '';
  setLobbyStatus(''); // Clear any previous error messages
  updateLobbyPlayerList();
  updateRoomScores();

  // Host notifies others when entering lobby for the first time (not when returning from a game).
  if (!asGuest && amIHost) {
    socket.emit('hostEnteredLobby', { code: currentRoom });
  }

  // Non-hosts see the mode panel in read-only mode.
  const guestMode = asGuest || !amIHost;
  document.querySelectorAll('#lobbyModeGrid .lobby-mode-tile:not(.lobby-mode-tile-inert)').forEach(t => {
    t.disabled = guestMode;
  });
  const startBtn = document.querySelector('#roomLobbyScreen .cta-gold');
  if (startBtn) startBtn.disabled = guestMode;
  const hostMsg = document.getElementById('lobbyHostOnlyMsg');
  if (hostMsg) hostMsg.classList.toggle('hidden', !guestMode);
}

function startGameFromLobby() {
  const tile = document.querySelector('.lobby-mode-tile.selected');
  const mode = tile ? tile.dataset.mode : 'classic';
  const botDifficulty = getSelectedBotDifficulty();
  const passportEnabled = mode === 'passport';
  const southRoundEnabled = mode === 'south';
  const westRoundEnabled = mode === 'west';
  const northWestRoundEnabled = mode === 'north-west';
  const americanRoundEnabled = mode === 'american';
  // North (East) is parked for now; keep the round code, but do not start it from the client.
  const northRoundEnabled = false;
  socket.emit('startGame', { code: currentRoom, passportEnabled, southRoundEnabled, westRoundEnabled, northRoundEnabled, northWestRoundEnabled, americanRoundEnabled, botDifficulty });
}

function selectLobbyMode(tileEl) {
  if (!tileEl || tileEl.disabled) return;
  document.querySelectorAll('.lobby-mode-tile').forEach(t => t.classList.remove('selected'));
  tileEl.classList.add('selected');
}

function updateLobbyPlayerList() {
  const list = document.getElementById('lobbyPlayerList');
  if (!list) return;
  // Build 4 rows: filled humans then "empty seat" placeholders.
  const humans = (roomPlayers || []).filter(p => !p.isBot);
  const rows = [];
  humans.forEach((p, i) => {
    const isHost = i === 0;
    rows.push(
      `<div class="lobby-player-row ${isHost ? 'is-host' : ''}">
        <div class="lobby-player-seat">${i + 1}</div>
        <div class="lobby-player-name">${escapeHTML(p.name)}${isHost ? ' <span class="lobby-player-tag">(host)</span>' : ''}</div>
      </div>`
    );
  });
  for (let i = humans.length; i < 4; i++) {
    rows.push(
      `<div class="lobby-player-row is-empty">
        <div class="lobby-player-seat"></div>
        <div class="lobby-player-name">empty seat</div>
      </div>`
    );
  }
  list.innerHTML = rows.join('');
}

function escapeHTML(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
}

function updateRoomScores(scores) {
  const roomScores = document.getElementById('roomScores');
  const scoreDisplay = document.getElementById('scoreDisplay');
  
  if (!scores || Object.values(scores).every(s => s === 0)) {
    roomScores.classList.add('hidden');
    return;
  }
  
  roomScores.classList.remove('hidden');
  const winds = { east: '東', south: '南', west: '西', north: '北' };
  const playerNames = G.playerNames || {};
  
  scoreDisplay.innerHTML = Object.entries(scores)
    .sort(([,a], [,b]) => b - a) // Sort by score descending
    .map(([seat, score]) => `
      <div class="score-item">
        <span class="player-name">${winds[seat]} ${playerNames[seat] || seat}</span>
        <span class="score-value">${score}</span>
      </div>
    `).join('');
}

// Socket events are now handled in _setupSocketListeners

function setLobbyStatus(msg, targetId) {
  if (targetId) {
    const t = document.getElementById(targetId);
    if (t) t.textContent = msg;
    return;
  }
  const els = [
    document.getElementById('lobbyStatus'),
    document.getElementById('roomLobbyStatus'),
    document.getElementById('joinStatus')
  ];
  els.forEach(el => { if (el) el.textContent = msg; });
}

function updatePlayerList(players) {
  const humans = (players || []).filter(p => !p.isBot);
  const slotOrder = [
    document.querySelector('.prelobby-seat-north'),
    document.querySelector('.prelobby-seat-west'),
    document.querySelector('.prelobby-seat-east'),
    document.querySelector('.prelobby-seat-south'),
  ];
  slotOrder.forEach((slot, i) => {
    if (!slot) return;
    const nameEl = slot.querySelector('.prelobby-seat-name');
    const p = humans[i];
    if (p) {
      slot.classList.add('filled');
      if (nameEl) nameEl.textContent = p.name;
    } else {
      slot.classList.remove('filled');
      if (nameEl) nameEl.textContent = 'Empty Seat';
    }
  });
}

// ── SOCKET: GAME STATE ────────────────────────────────

socket.on('gameState', (state) => {
  if (!currentRoom) return;
  const prevGameNum = G.gameNum;
  const prevGlobalPhase = G.globalPhase;
  const prevSouthRoundEnabled = G.southRoundEnabled;
  const prevLastDiscardId = G.lastDiscard ? G.lastDiscard.id : null;
  const prevCurrentPlayer = G.currentPlayer;

  // Preserve client-only fields across server updates
  const selectedTile = G.selectedTile;
  const selectedExchangeTiles = G.selectedExchangeTiles || [];
  const winningArr = G._winningArrangement;
  const winningNorthInfo = G._winningNorthInfo;
  const claimedDiscard = G._claimedDiscard;
  const americanClaimMode = !!G._americanClaimMode;
  const wasPassportSet = G.passportEnabled;
  const customHandOrderStore = ensureCustomHandOrderStore();

  // Save custom hand order before server overwrites it
  const mySeatPre = G.mySeat || 'south';
  if ((!customHandOrderStore[mySeatPre] || customHandOrderStore[mySeatPre].length === 0) && G.hands && G.hands[mySeatPre]) {
    customHandOrderStore[mySeatPre] = G.hands[mySeatPre].map(t => t.id);
  }
  const customOrderIds = [...(customHandOrderStore[mySeatPre] || [])];

  Object.assign(G, state);
  window.G = G;
  saveResumeState({ seat: G.mySeat || null });

  const isBotSeat = (seat) => {
    const name = G.playerNames ? G.playerNames[seat] : '';
    return typeof name === 'string' && name.startsWith('Bot ');
  };

  if (G.currentPlayer !== prevCurrentPlayer) {
    clearEarlyActiveSeat();
    G._jokerExchangeMode = false;
    G._jokerExchangeTileId = null;
    G._americanClaimMode = americanClaimMode && G.americanRoundEnabled && G.declWindow && G.currentPlayer === (G.mySeat || 'south');
  }

  const currentDiscardId = G.lastDiscard ? G.lastDiscard.id : null;
  if (currentDiscardId && currentDiscardId !== prevLastDiscardId && G.lastDiscardPlayer) {
    clearEarlyActiveSeat();
    const nextSeat = nextSeatAfter(G.lastDiscardPlayer);
    if (nextSeat && nextSeat !== G.currentPlayer && isBotSeat(nextSeat)) {
      window.__earlyActiveSeatTimer = setTimeout(() => {
        if (!window.G || window.G !== G) return;
        if (!window.G.lastDiscard || window.G.lastDiscard.id !== currentDiscardId) return;
        if (window.G.currentPlayer === nextSeat) return;
        window.__earlyActiveSeat = nextSeat;
        scheduleActiveSeatChromeRefresh();
      }, 1000);
    }
  }

  if (G.gameNum !== prevGameNum) resetRoundAnimationState();
  if (
    ((G.southRoundEnabled && prevGlobalPhase === 'card_select') ||
      (G.northWestRoundEnabled && prevGlobalPhase === 'north_west_joker_select')) &&
    G.globalPhase !== prevGlobalPhase
  ) {
    _pendingDealAnimation = true;
  }

  G.selectedTile = selectedTile;
  G.selectedExchangeTiles = G.globalPhase !== prevGlobalPhase ? [] : selectedExchangeTiles;
  G._customHandOrderIdsBySeat = customHandOrderStore;
  G._winningArrangement = winningArr;
  G._winningNorthInfo = winningNorthInfo;
  G._claimedDiscard = claimedDiscard;
  if (americanClaimMode && G.americanRoundEnabled && G.declWindow && G.currentPlayer === mySeat && (G.canPungNow || G.canKongNow || G.canQuintNow || G.canSextetNow)) {
    G._americanClaimMode = true;
  }
  if (!G.southRoundEnabled) G._winningSouthCard = null;
  if (!G.northRoundEnabled) G._winningNorthInfo = null;

  // Re-apply custom hand order: keep existing tiles in their user-arranged order,
  // append any newly drawn tiles at the end.
  const mySeat = G.mySeat || 'south';
  if (customOrderIds.length > 0 && G.hands && G.hands[mySeat]) {
    const newHand = G.hands[mySeat];
    const ordered = [];
    customOrderIds.forEach(id => {
      const t = newHand.find(t => t.id === id);
      if (t) ordered.push(t);
    });
    newHand.forEach(t => {
      if (!customOrderIds.includes(t.id)) ordered.push(t);
    });
    G.hands[mySeat] = ordered;
  }
  rememberCurrentHandOrder(mySeat);
  if (G.selectedTile !== null && !G.hands[mySeat].find(t => t.id === G.selectedTile)) {
    G.selectedTile = null;
  }
  let allMyTiles = [...(G.hands[mySeat]||[])];
  if (G.receivedExchanges && G.receivedExchanges[mySeat]) {
    allMyTiles.push(...G.receivedExchanges[mySeat].filter(t => !t._inHand));
  }
  G.selectedExchangeTiles = G.selectedExchangeTiles.filter(id => allMyTiles.find(t => t.id === id));
  if (G.americanRoundEnabled) {
    G.selectedExchangeTiles = G.selectedExchangeTiles.filter(id => {
      const tile = allMyTiles.find(t => t.id === id);
      return tile && tile.suit !== 'joker';
    });
  }
  if (!G.canJokerExchangeNow) {
    G._jokerExchangeMode = false;
    G._jokerExchangeTileId = null;
  } else if (G._jokerExchangeTileId && !G.hands[mySeat].find(t => t.id === G._jokerExchangeTileId)) {
    G._jokerExchangeTileId = null;
  }
  if (!G.americanRoundEnabled || !G.declWindow || !(G.canPungNow || G.canKongNow || G.canQuintNow || G.canSextetNow)) {
    G._americanClaimMode = false;
  }

  const isExchangePhase = G.globalPhase && (
    G.globalPhase.startsWith('charleston') || 
    G.globalPhase.startsWith('ttt_exchange') || 
    G.globalPhase.startsWith('wall_exchange') ||
    G.globalPhase === 'american_courtesy_select'
  );
  const roundMode = getCurrentRoundMode(G);
  const roundLabel = roundMode?.getRoundLabel ? roundMode.getRoundLabel(G) : 'East Round';
  document.getElementById('roundBadge').textContent = `${roundLabel} \u00b7 Game ${G.gameNum}`;
  updatePassportBadge(G.passportEnabled);
  roundMode?.applyGameStateUI?.({ G, wasPassportSet, isExchangePhase });

  try {
    renderAll();
    if (window.southDetectPhaseChange) window.southDetectPhaseChange(G.globalPhase);
    // Deal animation: fires once after each new game's first render
    if (_pendingDealAnimation && typeof FX !== 'undefined') {
      _pendingDealAnimation = false;
      const mySeat = G.mySeat || 'south';
      requestAnimationFrame(() => {
        const handEl = document.getElementById('hand-south');
        if (handEl) FX.dealHand(handEl);
      });
    }
  } catch (err) {
    console.error('[CLIENT] Render error:', err);
  }

  // Show blocking wait overlay for other players when someone is declaring
  const waitOverlay = document.getElementById('mahjongWaitOverlay');
  if (G.declaringMahjong && G.declaringMahjong !== mySeat) {
    const declName = (G.playerNames && G.playerNames[G.declaringMahjong]) || G.declaringMahjong;
    document.getElementById('mahjongWaitTitle').textContent = `${declName} is declaring Mahjong!`;
    document.getElementById('mahjongWaitMsg').textContent =
      roundMode?.getWaitOverlayMessage?.({ G, declName }) || 'Arranging tiles\u2026 please wait.';
    waitOverlay.classList.remove('hidden');
  } else {
    waitOverlay.classList.add('hidden');
  }

  // Only close the arranging overlay if the game ended
  if (G.gameOver) {
    const overlay = document.getElementById('mahjongDeclOverlay');
    if (overlay) overlay.classList.add('hidden');
    declClaimedDiscard = null;
    G._claimedDiscard = null;
    G.declWindowTile = null;
    G.declWindowFrom = null;
  }
  if (!G.declWindow) hideMahjongDeclBanner();

  // Detect and log game events
  detectGameEvents(lastGameStateLog, G);
  // Update state snapshot for next comparison
  lastGameStateLog = {
    gameNum: G.gameNum,
    gameOver: G.gameOver,
  };

  if (G.currentPlayer === mySeat) {
    if (G.humanPhase === 'draw') {
      showToast(G.canBuyNow ? 'Your turn \u2014 draw or buy the discard \u2728' : 'Your turn \u2014 draw a tile \u2728');
      FX.yourTurn();
    }
  }

  // Declaration window opened (claim available)
  if (G.declWindow && (G.canPungNow || G.canKongNow || G.canQuintNow || G.canSextetNow || G.canChowNow)) {
    FX.declWindow();
  }
});

// ── SOCKET: GAME OVER ─────────────────────────────────

socket.on('gameOver', ({ winner, scoreData, scores, winnerHand, winnerDisplayed, concealedKongs, passportSlots, remainingSlots, passportClaim, northClaims, northPassportSlots, northRemainderSlot, southWinningCard }) => {
  if (!currentRoom) return;
  gameIsOver = true;
  hideMahjongDeclBanner();
  document.getElementById('mahjongWaitOverlay').classList.add('hidden');
  if (scores) G.scores = scores;
  const roundMode = getCurrentRoundMode(G);

  if (winner) {
    const winnerName = (G.playerNames && G.playerNames[winner]) || winner;
    addLog(`🀄 ${winnerName} won!`);
    roundMode?.handleGameOverPayload?.({
      G, winner, winnerHand, winnerDisplayed, concealedKongs, passportSlots, remainingSlots, passportClaim, northClaims, northPassportSlots, northRemainderSlot, southWinningCard
    });
    const isMe = winner === (G.mySeat || 'south');
    FX.win(isMe);
    showWinModal(winner, scoreData);
  } else {
    G._winningPassportInfo = null;
    G._winningNorthInfo = null;
    G._winningSouthCard = null;
    addLog(`Draw: Wall ran out, no winner this round.`);
    document.getElementById('winTitle').textContent = 'Draw Game';
    document.getElementById('winMsg').textContent = scoreData?.westDraw
      ? 'The wall ran out. Eligible West/Goulash hands have been scored.'
      : 'The wall ran out \u2014 no winner this round.';
    document.getElementById('winHandSection').classList.add('hidden');
    let html = scoreData?.westDraw
      ? `<tr><th>Player</th><th>Hand</th><th>Base</th><th>Doubles</th><th>Total</th></tr>`
      : `<tr><th>Player</th><th>Total</th></tr>`;
    PLAYERS.forEach(p => {
      const label = p === (G.mySeat || 'south') ? 'You' : (G.playerNames[p] || p);
      const row = scoreData?.scoreByPlayer ? scoreData.scoreByPlayer[p] : null;
      if (scoreData?.westDraw) {
        html += `<tr class="${row ? 'win-row' : 'loss-row'}">
          <td>${label}</td>
          <td>${row ? row.category : 'No count'}</td>
          <td>${row ? row.base : '\u2014'}</td>
          <td>${row ? row.doubles : '\u2014'}</td>
          <td>${G.scores[p]}</td>
        </tr>`;
      } else {
        html += `<tr><td>${label}</td><td>${G.scores[p]}</td></tr>`;
      }
    });
    document.getElementById('scoreTable').innerHTML = html;
    document.getElementById('winOverlay').classList.remove('hidden');
  }
});

// ── SOCKET: MAHJONG DECLARING NOTIFICATION ────────────

socket.on('mahjongDeclaring', ({ name, seat }) => {
  if (!currentRoom) return;
  addLog(`${name} is declaring Mahjong...`);
  if (seat !== (G.mySeat || 'south')) showMahjongDeclBanner(name);
});

// ── SOCKET: WRONG MAHJONG (dead hand) ─────────────────

socket.on('wrongMahjong', ({ seat, name, passportFailReason }) => {
  if (!currentRoom) return;

  const mySeat = G.mySeat || 'south';

  if (passportFailReason) {
    addLog(`❌ ${name} - ${passportFailReason}`);
  } else {
    addLog(`❌ ${name} - Invalid hand (dead)`);
  }

  FX.invalid();
  document.getElementById('mahjongDeclOverlay')?.classList.add('hidden');
  document.getElementById('mahjongWaitOverlay')?.classList.add('hidden');
  hideMahjongDeclBanner();
  const roundMode = getCurrentRoundMode(G);
  roundMode?.showWrongMahjongOverlay?.({ seat, name, mySeat, passportFailReason, G });
});

// ── SOCKET: CHAT ──────────────────────────────────────

socket.on('chatMessage', ({ name, message }) => {
  if (!currentRoom) return;
  addChatMessage(`${name}: ${message}`);
});

socket.on('gameLog', ({ message }) => {
  if (!currentRoom) {
    console.warn('[CLIENT] No currentRoom set, ignoring gameLog');
    return;
  }
  addLog(message);

  // Trigger bonus tile FX when any player draws/reveals a flower or season.
  // We extract the seat from the message (e.g. "Name (South) revealed...")
  // to animate the correct bonus area in the UI.
  const isBonus = /flower|season|🌸|🍀/i.test(message);
  if (isBonus && typeof FX !== 'undefined') {
    const match = message.match(/\((East|South|West|North)\)/i);
    if (match) {
      const seat = match[1].toLowerCase();
      const slot = (typeof getSeatDisplaySlot === 'function') ? getSeatDisplaySlot(seat) : seat;
      const bonusEl = document.getElementById(`bonus-${slot}`);
      if (bonusEl) FX.bonus(bonusEl);
    }
  }
});


socket.on('roomClosed', ({ reason }) => {
  hideRejoinScreen();
  clearResumeState();
  returnToHome();
  setLobbyStatus(reason || 'The game ended because everyone left.');
});

// ── GAME NAVIGATION ───────────────────────────────────

function nextGame() {
  document.getElementById('winOverlay').classList.add('hidden');
  G._winningArrangement = null;
  G._winningSouthCard = null;
  G.selectedTile = null;
  socket.emit('nextGame', { code: currentRoom });
}

function newFullGame() {
  document.getElementById('winOverlay').classList.add('hidden');
  socket.emit('returnToLobby', { code: currentRoom });
}

socket.on('returnedToLobby', ({ roomScores }) => {
  document.getElementById('winOverlay').classList.add('hidden');
  G._winningSouthCard = null;
  document.getElementById('gameScreen').classList.add('hidden');
  document.getElementById('roomLobbyScreen').classList.remove('hidden');
  setLobbyStatus(''); // Clear any previous error messages
  updateRoomScores(roomScores);
  updateLobbyPlayerList();
  // Restore correct mode-selection access based on host status.
  const guestMode = !amIHost;
  document.querySelectorAll('#lobbyModeGrid .lobby-mode-tile:not(.lobby-mode-tile-inert)').forEach(t => {
    t.disabled = guestMode;
  });
  const startBtn = document.querySelector('#roomLobbyScreen .cta-gold');
  if (startBtn) startBtn.disabled = guestMode;
  const hostMsg = document.getElementById('lobbyHostOnlyMsg');
  if (hostMsg) hostMsg.classList.toggle('hidden', !guestMode);
});

socket.on('hostEnteredLobby', () => {
  enterRoomLobby(/*asGuest*/ true);
});

function returnToGameLobby() {
  if (!currentRoom) return;
  if (!gameIsOver) {
    if (!confirm('End the current game and return to lobby?')) return;
  }
  socket.emit('returnToLobby', { code: currentRoom });
}

function returnToHome() {
  const leavingRoom = currentRoom;
  if (leavingRoom) socket.emit('leaveRoom', { code: leavingRoom });

  document.getElementById('mahjongDeclOverlay')?.classList.add('hidden');
  document.getElementById('mahjongWaitOverlay')?.classList.add('hidden');
  document.getElementById('deadHandOverlay')?.classList.add('hidden');
  document.getElementById('passportDeadOverlay')?.classList.add('hidden');
  hideRejoinScreen();
  document.getElementById('winOverlay').classList.add('hidden');
  document.getElementById('gameScreen').classList.add('hidden');
  hideAllPregameScreens();
  document.getElementById('homeScreen').classList.remove('hidden');
  resetPreLobbyView();
  document.querySelectorAll('.join-code-box').forEach(b => { b.value = ''; });
  hideMahjongDeclBanner();
  currentRoom = null;
  window.currentRoom = null;
  amIHost = false;
  clearResumeState();
  window.__passportGuideClosePending = false;
  window.__passportGuideClosedOnce = false;
  if (window.__earlyActiveSeatTimer) {
    clearTimeout(window.__earlyActiveSeatTimer);
    window.__earlyActiveSeatTimer = null;
  }
  window.__earlyActiveSeat = null;
  G.selectedTile = null;
  G.selectedExchangeTiles = [];
  G._winningArrangement = null;
  G._claimedDiscard = null;
  setLobbyStatus('');
}

// ── HUMAN ACTIONS ─────────────────────────────────────

function selectTile(id) {
  const mySeat = G.mySeat || 'south';
  
  const isExchange = G.globalPhase && (
    G.globalPhase.startsWith('charleston') || 
    G.globalPhase.startsWith('ttt_exchange') || 
    G.globalPhase.startsWith('wall_exchange') ||
    G.globalPhase === 'american_courtesy_select'
  );
  
  if (isExchange) {
    if (G.humanPhase === 'exchange_wait') return;
    const exchangeTile = (G.hands[mySeat] || []).find(t => t.id === id)
      || (G.receivedExchanges?.[mySeat] || []).find(t => t.id === id && !t._inHand);
    if (G.americanRoundEnabled && exchangeTile?.suit === 'joker') {
      showToast('Jokers cannot be passed in American Mahjong.');
      return;
    }
    if (!G.selectedExchangeTiles) G.selectedExchangeTiles = [];
    const idx = G.selectedExchangeTiles.indexOf(id);
    if (idx > -1) {
      G.selectedExchangeTiles.splice(idx, 1);
      FX?.unlock?.();
      FX?.tileDeselect?.();
    } else {
      const maxExchangeTiles = G.globalPhase === 'american_courtesy_select'
        ? (G.americanCourtesyPassCount || 0)
        : 3;
      if (G.selectedExchangeTiles.length < maxExchangeTiles) {
        G.selectedExchangeTiles.push(id);
        FX?.unlock?.();
        const tileEl = document.querySelector(`#hand-south .tile[data-id="${id}"], #exchangePanel .tile[data-id="${id}"]`);
        FX?.tilePick?.(tileEl);
      } else {
        showToast(`You can only select up to ${maxExchangeTiles} tile${maxExchangeTiles === 1 ? '' : 's'}.`);
        return;
      }
    }
    try { 
      renderPlayer(mySeat); 
      renderActions(); 
      if (typeof window.renderExchangePanel === 'function') window.renderExchangePanel();
      if (typeof window.renderReceivedPanel === 'function') window.renderReceivedPanel(); 
    } catch(e){}
    return;
  }

  if (G.currentPlayer !== mySeat || G.humanPhase !== 'discard') return;
  if (G._jokerExchangeMode) {
    const tile = (G.hands[mySeat] || []).find(t => t.id === id);
    if (!tile) return;
    if (tile.suit === 'joker') {
      showToast('Choose the natural tile you want to trade for a joker.');
      return;
    }
    G._jokerExchangeTileId = id;
    G.selectedTile = id;
    renderAll();
    FX.unlock();
    const tileEl = document.querySelector(`#hand-south .tile[data-id="${id}"]`);
    FX.tilePick(tileEl);
    showToast('Now tap an exposed joker to exchange.');
    return;
  }
  const wasSelected = G.selectedTile === id;
  G.selectedTile = wasSelected ? null : id;
  renderPlayer(mySeat);
  renderActions();
  // FX
  FX.unlock();
  if (wasSelected) {
    FX.tileDeselect();
  } else {
    const tileEl = document.querySelector(`#hand-south .tile[data-id="${id}"]`);
    FX.tilePick(tileEl);
  }
}

window.receiveTileClick = function(id) {
  window.moveReceivedTileToHandLocally?.(id);
}

window.__suppressHandDrawIds = window.__suppressHandDrawIds || new Set();

window.moveReceivedTileToHandLocally = function(tileId, options = {}) {
  const mySeat = G.mySeat || 'south';
  if (!currentRoom || !G.receivedExchanges || !G.receivedExchanges[mySeat]) return false;

  const sourceEl = document.querySelector(`#exchangeIncomingPanel .tile[data-id="${tileId}"]`)
    || document.querySelector(`#mobileIncomingSlots .tile[data-id="${tileId}"]`);
  const sourceRect = sourceEl ? sourceEl.getBoundingClientRect() : null;
  const tile = G.receivedExchanges[mySeat].find(t => t.id === tileId);
  if (!tile || tile._inHand) return false;

  tile._inHand = true;
  const nextTile = { ...tile };
  const hand = G.hands[mySeat] || (G.hands[mySeat] = []);
  const beforeId = Number.isFinite(options.beforeId) ? options.beforeId : null;
  const insertIdx = beforeId != null ? hand.findIndex(t => t.id === beforeId) : -1;
  if (insertIdx > -1) hand.splice(insertIdx, 0, nextTile);
  else hand.push(nextTile);
  rememberCurrentHandOrder(mySeat);

  window.__suppressHandDrawIds.add(tileId);
  socket.emit('moveReceivedTileToHand', { code: currentRoom || G.code || '', tileId });

  try {
    renderPlayer(mySeat);
    renderActions();
    if (typeof window.renderExchangePanel === 'function') window.renderExchangePanel();
    if (typeof window.renderReceivedPanel === 'function') window.renderReceivedPanel();
    FX?.unlock?.();
    const targetEl = document.querySelector(`#hand-south .tile[data-id="${tileId}"]`);
    FX?.receiveToHand?.(targetEl, sourceRect);
  } catch (e) {}

  return true;
}

function humanDraw() {
  // Also functions as "Pass" when a declaration window is open
  FX.unlock();
  socket.emit('playerDraw', { code: currentRoom });
}

function submitAmericanCharleston2Decision(decision) {
  if (!currentRoom) return;
  socket.emit('americanCharleston2Decision', { code: currentRoom, decision });
  G.humanPhase = 'exchange_wait';
  renderAll();
}

function submitAmericanCourtesyCount(count) {
  if (!currentRoom) return;
  socket.emit('americanCourtesyCount', { code: currentRoom, count });
  G.humanPhase = 'exchange_wait';
  renderAll();
}

function humanBuy() {
  if (!currentRoom) return;
  FX.unlock();
  if (G.lastDiscard && window.__suppressHandDrawIds instanceof Set) {
    const lastDiscardEl = document.querySelector('#discardPool > div[data-id]:last-child .tile');
    window.__pendingBoughtTile = {
      id: G.lastDiscard.id,
      sourceRect: lastDiscardEl ? lastDiscardEl.getBoundingClientRect() : null,
    };
    window.__suppressHandDrawIds.add(G.lastDiscard.id);
  }
  socket.emit('playerBuy', { code: currentRoom });
}

function humanDiscard() {
  if (G.selectedTile === null) { showToast('Tap a tile to select it first'); return; }
  performDiscard(G.selectedTile);
}

/**
 * Common discard logic used by button click and drag-drop.
 */
function performDiscard(tileId) {
  const mySeat = G.mySeat || 'south';
  if (G.currentPlayer !== mySeat || G.humanPhase !== 'discard') return;
  // FX before DOM changes
  const tileEl = document.querySelector(`#hand-south .tile[data-id="${tileId}"]`);
  const tileObj = G.hands[mySeat] && G.hands[mySeat].find(t => t.id === tileId);
  FX.discard(tileEl, tileObj ? () => {
    // Optimistically add tile to discard pool the moment the ghost lands
    if (!G.globalDiscards) G.globalDiscards = [];
    const alreadyDiscarded = G.globalDiscards.some(t => t && t.id === tileId);
    if (!alreadyDiscarded) {
      G.globalDiscards.push(tileObj);
      G.lastDiscard = tileObj;
      G.lastDiscardPlayer = mySeat;
    }
    // Also remove from local hand so re-render on gameState doesn't flicker
    if (G.hands[mySeat]) {
      G.hands[mySeat] = G.hands[mySeat].filter(t => t.id !== tileId);
      rememberCurrentHandOrder(mySeat);
    }
    if (typeof renderDiscards === 'function') renderDiscards();
    showEarlyActiveSeat(nextSeatAfter(mySeat));
  } : null);
  socket.emit('playerDiscard', { code: currentRoom, tileId });
  G.selectedTile = null;
}


function humanPung() {
  if (G.americanRoundEnabled) {
    humanAmericanClaim('pung');
    return;
  }
  if (!G.declWindow || !G.canPungNow) return;
  FX.unlock();
  FX.pung(null);
  socket.emit('playerPung', { code: currentRoom });
}

function humanKong() {
  if (G.americanRoundEnabled) {
    humanAmericanClaim('kong');
    return;
  }
  const mySeat = G.mySeat || 'south';
  const selectedTileId = G.selectedTile;
  const selfTurnKong = G.currentPlayer === mySeat && G.humanPhase === 'discard' && (selectedTileId !== null || (G.westRoundEnabled && G.canKongNow));
  const claimKong = G.declWindow && G.canKongNow;
  if (!selfTurnKong && !claimKong) return;
  FX.unlock();
  FX.pung(null);
  socket.emit('playerKong', { code: currentRoom, tileId: selfTurnKong ? selectedTileId : null });
}

function humanAmericanClaim(kind) {
  const flag = {
    pung: G.canPungNow,
    kong: G.canKongNow,
    quint: G.canQuintNow,
    sextet: G.canSextetNow,
  }[kind];
  if (!G.americanRoundEnabled || !G.declWindow || !flag) return;
  FX.unlock();
  FX.pung(null);
  G._americanClaimMode = false;
  socket.emit('playerAmericanClaim', { code: currentRoom, kind });
}

function humanClaim() {
  const canClaim = G.americanRoundEnabled && G.declWindow && (G.canPungNow || G.canKongNow || G.canQuintNow || G.canSextetNow);
  if (!canClaim) return;
  const enteringClaimMode = !G._americanClaimMode;
  G._americanClaimMode = enteringClaimMode;
  if (enteringClaimMode) {
    socket.emit('playerAmericanClaimIntent', { code: currentRoom });
  }
  renderAll();
  showToast(G._americanClaimMode ? 'Choose Pung, Kong, Quint, or Sextet.' : 'Claim cancelled.');
}

function humanQuint() {
  humanAmericanClaim('quint');
}

function humanSextet() {
  humanAmericanClaim('sextet');
}

function humanJokerExchange() {
  const mySeat = G.mySeat || 'south';
  const canExchange = G.americanRoundEnabled && G.currentPlayer === mySeat && G.humanPhase === 'discard' && !G.declaringMahjong;
  if (!G.canJokerExchangeNow) return;
  if (!canExchange) return;
  G._jokerExchangeMode = !G._jokerExchangeMode;
  G._jokerExchangeTileId = null;
  G.selectedTile = null;
  renderAll();
  showToast(G._jokerExchangeMode ? 'Choose a tile that you want to exchange for a joker.' : 'Joker exchange cancelled.');
}

function clickExposedJoker(targetSeat, setIndex, jokerTileId) {
  const mySeat = G.mySeat || 'south';
  if (!G._jokerExchangeMode || G.currentPlayer !== mySeat || G.humanPhase !== 'discard') return;
  if (!G._jokerExchangeTileId) {
    showToast('Choose a tile from your rack first.');
    return;
  }
  socket.emit('playerJokerExchange', {
    code: currentRoom,
    targetSeat,
    setIndex,
    jokerTileId,
    replacementTileId: G._jokerExchangeTileId,
  });
  G._jokerExchangeTileId = null;
  G.selectedTile = null;
}

function humanChow() {
  if (!G.declWindow || !G.canChowNow) return;
  FX.unlock();
  FX.chow(null);
  const mySeat = G.mySeat || 'south';
  const disc = G.lastDiscard;
  const v = disc.value, s = disc.suit;
  const has = val => G.hands[mySeat].some(t => t.suit === s && t.value === val);
  const allCombos = [[v - 2, v - 1, v], [v - 1, v, v + 1], [v, v + 1, v + 2]];
  const validCombos = allCombos.filter(combo => combo.filter(val => val !== v).every(val => has(val)));
  if (validCombos.length === 1) {
    socket.emit('playerChow', { code: currentRoom, combo: validCombos[0] });
  } else {
    showChowPicker(validCombos, disc);
  }
}

function showChowPicker(combos, disc) {
  const s = disc.suit;
  const suitLabel = { bam: 'Bam', char: 'Char', circ: 'Circ' }[s] || s;
  const container = document.getElementById('chowPickerOptions');
  container.innerHTML = combos.map(combo =>
    `<button class="btn btn-outline can-act" style="font-size:16px;padding:10px 20px;"
       onclick="confirmChowPicker([${combo}])">
       ${combo.join(' - ')} ${suitLabel}
     </button>`
  ).join('');
  document.getElementById('chowPickerOverlay').classList.remove('hidden');
}

function confirmChowPicker(combo) {
  document.getElementById('chowPickerOverlay').classList.add('hidden');
  socket.emit('playerChow', { code: currentRoom, combo });
}

function cancelChowPicker() {
  document.getElementById('chowPickerOverlay').classList.add('hidden');
}

function humanMahjong() {
  const mySeat = G.mySeat || 'south';
  const isSelfDraw = G.currentPlayer === mySeat && G.humanPhase === 'discard';
  const isDiscClaim = !!G.lastDiscard && G.lastDiscardPlayer !== mySeat;

  if (!isSelfDraw && !isDiscClaim) {
    showToast('Mahjong can only be declared on your draw turn, or by claiming another player\'s discard.');
    return;
  }

  if (G.americanRoundEnabled && isDiscClaim && G.lastDiscard && G.lastDiscard.suit === 'joker') {
    showToast('Jokers cannot be claimed.');
    return;
  }

  G.declWindowTile = isDiscClaim ? G.lastDiscard : null;
  G.declWindowFrom = isDiscClaim ? G.lastDiscardPlayer : null;

  FX.unlock();
  FX.mahjongDeclare();
  socket.emit('mahjongDeclaring', { code: currentRoom });
  openMahjongDecl();
}


// ── MAHJONG DECLARATION UI ────────────────────────────

let declClaimedDiscard = null;
let declSlots = [];
let declSlotDefs = [];

const PASSPORT_DECL_GEOM = {
  nine: {
    keys: ['three_chows_diff_suits', 'three_chows_same_suit', 'three_mixed_chows'],
    passport: [3, 3, 3],
    remaining: [3, 2],
  },
  six: {
    keys: ['three_pairs_same_suit', 'three_pairs_diff_suits', 'three_knits_same_two_suits'],
    passport: [2, 2, 2],
    remaining: [3, 3, 2],
  },
  five: {
    keys: ['honour_pung_honour_pair', 'grw_honour_pair'],
    passport: [3, 2],
    remaining: [3, 3, 3],
  },
  // news_plus_wind is unique: slot 1 holds all 4 NEWS winds (4 tiles),
  // slot 2 holds the fifth wind tile (1 tile).
  news_wind: {
    keys: ['news_plus_wind'],
    passport: [4, 1],
    remaining: [3, 3, 3],
  },
};

function getPassportDeclGeom(claim) {
  return Object.values(PASSPORT_DECL_GEOM).find(g => g.keys.includes(claim)) || null;
}

function getPassportSelectOptionsHTML(emptyLabel = 'No passport selected') {
  return `
    <option value="">${emptyLabel}</option>
    <optgroup label="9-Card Combinations">
      <option value="three_chows_diff_suits">Three Chows - 3 Different Suits</option>
      <option value="three_chows_same_suit">Three Chows - Same Suit</option>
      <option value="three_mixed_chows">Three Mixed Chows</option>
    </optgroup>
    <optgroup label="6-Card Combinations">
      <option value="three_pairs_same_suit">Three Pairs - Same Suit</option>
      <option value="three_pairs_diff_suits">Three Pairs - 3 Different Suits</option>
      <option value="three_knits_same_two_suits">Three Knits - Same Two Suits</option>
    </optgroup>
    <optgroup label="5-Card Combinations">
      <option value="honour_pung_honour_pair">Honour Pung + Honour Pair</option>
      <option value="news_plus_wind">NEWS + Another Wind</option>
      <option value="grw_honour_pair">GRW + Honour Pair</option>
    </optgroup>`;
}

function configurePassportDeclModule() {
  const passportModule = document.getElementById('passportModule');
  if (!passportModule) return;
  passportModule.innerHTML = `
    <div class="passport-decl-title">Arrange Passport</div>
    <p class="passport-decl-copy">Select the passport you built.</p>
    <select id="passportDropdown" class="passport-decl-select" onchange="onPassportChange()">
      ${getPassportSelectOptionsHTML()}
    </select>`;
}

function passportDeclTileCount(claim) {
  const geom = getPassportDeclGeom(claim);
  return geom ? geom.passport.reduce((sum, size) => sum + size, 0) : 0;
}

function getNorthRemainderSize(claimA, claimB) {
  const counts = [passportDeclTileCount(claimA), passportDeclTileCount(claimB)].sort((a, b) => b - a);
  if (counts[0] === 9 && counts[1] === 5) return 0;
  if (counts[0] === 6 && counts[1] === 6) return 2;
  if (counts[0] === 6 && counts[1] === 5) return 3;
  return null;
}

function getDisplayedGroupId(setIdx) {
  return `meld-${setIdx}`;
}

function getDisplayedSetByGroupId(groupId) {
  const m = String(groupId || '').match(/^meld-(\d+)$/);
  if (!m) return null;
  return G.displayed[G.mySeat || 'south']?.[parseInt(m[1])] || null;
}

function tileIdSet(tiles) {
  return new Set((tiles || []).map(t => t.id));
}

function sameTileIds(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  const ids = tileIdSet(a);
  return b.every(t => ids.has(t.id));
}

function openMahjongDecl() {
  const mySeat    = G.mySeat || 'south';
  const displayed = G.displayed[mySeat];
  const hand      = [...G.hands[mySeat]];

  const claimTile  = G.declWindowTile || G.lastDiscard;
  const claimFrom  = G.declWindowFrom || G.lastDiscardPlayer;
  const hasExtDisc = claimTile && claimFrom && claimFrom !== mySeat;
  declClaimedDiscard = hasExtDisc ? claimTile : null;
  G._claimedDiscard  = declClaimedDiscard;
  const roundMode = getCurrentRoundMode(G);
  const handled = roundMode?.openMahjongDeclaration?.({
    G, socket, currentRoom, mySeat, displayed, hand, claimTile, claimFrom, hasExtDisc
  });
  if (handled) {
    if (G.southRoundEnabled) declClaimedDiscard = null;
    return;
  }
}

function buildPassportDeclSlots(claim) {
  const container = document.getElementById('declSetsContainer');
  container.innerHTML = '';
  declSlots = [];
  declSlotDefs = [];

  if (!claim) {
    container.innerHTML = `
      <div class="decl-empty-state">
        Select your passport above to arrange the passport tiles and the remaining hand.
      </div>`;
    return;
  }

  const geom = getPassportDeclGeom(claim);
  if (!geom) return;

  const passportTitle = document.createElement('div');
  passportTitle.className = 'decl-section-label';
  passportTitle.textContent = 'Arrange Passport';
  container.appendChild(passportTitle);

  geom.passport.forEach((size, i) => {
    const idx = declSlots.length;
    declSlots.push([]);
    declSlotDefs.push({ area: 'passport', size, label: `Passport ${i + 1}` });
    container.appendChild(makeDeclSlotRow(`Passport ${i + 1}`, idx, size));
  });

  const remainingTitle = document.createElement('div');
  remainingTitle.className = 'decl-section-label';
  remainingTitle.textContent = 'Arrange Remaining Tiles';
  container.appendChild(remainingTitle);

  geom.remaining.forEach((size, i) => {
    const idx = declSlots.length;
    const isPair = size === 2 && i === geom.remaining.length - 1;
    declSlots.push([]);
    declSlotDefs.push({ area: 'remaining', size, label: isPair ? 'Pair' : `Set ${i + 1}` });
    container.appendChild(makeDeclSlotRow(isPair ? 'Pair' : `Set ${i + 1}`, idx, size));
  });
}

function buildNorthDeclSlots(claimA, claimB) {
  const container = document.getElementById('declSetsContainer');
  container.innerHTML = '';
  declSlots = [];
  declSlotDefs = [];

  const geomA = getPassportDeclGeom(claimA);
  const geomB = getPassportDeclGeom(claimB);
  if (!geomA || !geomB) {
    container.innerHTML = `
      <div class="decl-empty-state">
        Select both North passports above to arrange your 14 tiles.
      </div>`;
    return;
  }

  const remainderSize = getNorthRemainderSize(claimA, claimB);
  if (remainderSize === null) {
    container.innerHTML = `
      <div class="decl-empty-state">
        North in East must be 9+5, 6+6, or 6+5.
      </div>`;
    return;
  }

  [
    { title: 'Arrange Passport 1', claimIndex: 0, geom: geomA },
    { title: 'Arrange Passport 2', claimIndex: 1, geom: geomB },
  ].forEach(group => {
    const title = document.createElement('div');
    title.className = 'decl-section-label';
    title.textContent = group.title;
    container.appendChild(title);

    group.geom.passport.forEach((size, i) => {
      const idx = declSlots.length;
      declSlots.push([]);
      declSlotDefs.push({ area: 'north-passport', claimIndex: group.claimIndex, size, label: `Passport ${group.claimIndex + 1}.${i + 1}` });
      container.appendChild(makeDeclSlotRow(`Passport ${group.claimIndex + 1}.${i + 1}`, idx, size));
    });
  });

  if (remainderSize > 0) {
    const title = document.createElement('div');
    title.className = 'decl-section-label';
    title.textContent = 'Arrange Remaining Tiles';
    container.appendChild(title);

    const idx = declSlots.length;
    declSlots.push([]);
    declSlotDefs.push({ area: 'north-remainder', size: remainderSize, label: remainderSize === 2 ? 'Pair / Knit' : 'Set' });
    container.appendChild(makeDeclSlotRow(remainderSize === 2 ? 'Pair / Knit' : 'Set', idx, remainderSize));
  }
}

function makeDeclSlotRow(label, idx, size) {
  const row = document.createElement('div');
  row.className = 'decl-set-row';
  row.innerHTML = `
    <div class="decl-set-label">${label}</div>
    <div class="decl-slot" id="declSlot-${idx}"
      data-slot-idx="${idx}"
      ondragover="declDragOver(event,${idx})"
      ondragleave="declDragLeave(event,${idx})"
      ondrop="declDrop(event,${idx})">
      <div class="decl-slot-placeholder">Drag ${size} tile${size === 1 ? '' : 's'} here</div>
    </div>`;
  return row;
}

function onPassportChange() {
  const claim = document.getElementById('passportDropdown')?.value || '';
  buildPassportDeclSlots(claim || null);
  renderPassportDeclTiles();
}

function onNorthPassportChange() {
  const claimA = document.getElementById('northPassportOne')?.value || '';
  const claimB = document.getElementById('northPassportTwo')?.value || '';
  buildNorthDeclSlots(claimA || null, claimB || null);
  renderPassportDeclTiles();
}

// ── DECLARATION NATIVE DnD ────────────────────────────
let declDraggingId   = null;
let declDraggingFrom = null;
let declDraggingKind = 'tile';

function declHandDragStart(e, tileId) {
  declDraggingId = tileId; declDraggingFrom = 'hand'; declDraggingKind = 'tile';
  e.dataTransfer.effectAllowed = 'move';
}
function declGroupDragStart(e, groupId, fromIdx) {
  declDraggingId = groupId; declDraggingFrom = fromIdx; declDraggingKind = 'group';
  e.dataTransfer.effectAllowed = 'move';
}
function declSlotDragStart(e, tileId, slotIdx) {
  declDraggingId = tileId; declDraggingFrom = slotIdx; declDraggingKind = 'tile';
  e.dataTransfer.effectAllowed = 'move';
}
function declDragOver(e, slotIdx) {
  e.preventDefault();
  document.getElementById(slotIdx === 'pair' ? 'declSlot-pair' : `declSlot-${slotIdx}`)?.classList.add('drag-over');
}
function declDragLeave(e, slotIdx) {
  document.getElementById(slotIdx === 'pair' ? 'declSlot-pair' : `declSlot-${slotIdx}`)?.classList.remove('drag-over');
}
function declDrop(e, slotIdx) {
  e.preventDefault();
  document.getElementById(slotIdx === 'pair' ? 'declSlot-pair' : `declSlot-${slotIdx}`)?.classList.remove('drag-over');
  if (declDraggingId === null) return;

  const mySeat = G.mySeat || 'south';
  const groupSet = declDraggingKind === 'group' ? getDisplayedSetByGroupId(declDraggingId) : null;
  const tile = declDraggingKind === 'tile'
    ? G.hands[mySeat].find(t => t.id === declDraggingId)
      || (declClaimedDiscard?.id === declDraggingId ? declClaimedDiscard : null)
    : null;
  if (!tile && !groupSet) return;

  const isPair    = slotIdx === 'pair';
  const targetIdx = isPair ? declSlots.length - 1 : slotIdx;
  const maxTiles  = declSlotDefs[targetIdx]?.size || (isPair ? 2 : 3);
  const movingTiles = groupSet || [tile];

  if (declDraggingFrom !== 'hand') {
    const fromIdx = declDraggingFrom === 'pair' ? declSlots.length - 1 : declDraggingFrom;
    const movingIds = tileIdSet(movingTiles);
    declSlots[fromIdx] = declSlots[fromIdx].filter(t => !movingIds.has(t.id));
  }
  if (declSlots[targetIdx].length + movingTiles.length <= maxTiles
      && !movingTiles.some(t => declSlots[targetIdx].find(existing => existing.id === t.id))) {
    declSlots[targetIdx].push(...movingTiles);
  }
  declDraggingId = null; declDraggingFrom = null; declDraggingKind = 'tile';
  if (G.passportEnabled || G.northRoundEnabled) renderPassportDeclTiles();
  else renderDeclSlots();
}

function renderDeclSlots() {
  const mySeat      = G.mySeat || 'south';
  const lockedCount = G.displayed[mySeat].length;
  const neededSets  = 4 - lockedCount;
  const inSlots     = new Set(declSlots.flat().map(t => t.id));

  for (let i = 0; i < neededSets; i++) {
    const el = document.getElementById(`declSlot-${i}`);
    if (!el) continue;
    const tiles = declSlots[i];
    el.innerHTML = tiles.length === 0
      ? `<div class="decl-slot-placeholder">Drag 3 tiles here</div>`
      : tiles.map(t => `<div draggable="true" ondragstart="declSlotDragStart(event,${t.id},${i})" data-tile-id="${t.id}" data-drag-from="${i}">
          ${renderTile(t, { size:'md', isStatic:true })}
        </div>`).join('');
  }
  const pairEl    = document.getElementById('declSlot-pair');
  const pairTiles = declSlots[declSlots.length - 1];
  if (pairEl) {
    pairEl.innerHTML = pairTiles.length === 0
      ? `<div class="decl-slot-placeholder">Drag 2 tiles here</div>`
      : pairTiles.map(t => `<div draggable="true" ondragstart="declSlotDragStart(event,${t.id},'pair')" data-tile-id="${t.id}" data-drag-from="pair">
          ${renderTile(t, { size:'md', isStatic:true })}
        </div>`).join('');
  }

  const handEl   = document.getElementById('declHandTiles');
  const allTiles = declClaimedDiscard ? [...G.hands[mySeat], declClaimedDiscard] : G.hands[mySeat];
  if (handEl) {
    handEl.innerHTML = allTiles.filter(t => !inSlots.has(t.id)).map(t => {
      const isDisc = declClaimedDiscard && t.id === declClaimedDiscard.id;
      const style  = isDisc ? 'style="outline:2px solid var(--rose);border-radius:8px;padding:2px;"' : '';
      return `<div draggable="true" ondragstart="declHandDragStart(event,${t.id})" id="declhand-${t.id}" data-tile-id="${t.id}" data-drag-from="hand" ${style}>
        ${renderTile(t, { size:'md', isStatic:true })}
      </div>`;
    }).join('');
  }
}

function renderPassportDeclTiles() {
  const mySeat = G.mySeat || 'south';
  const inSlots = new Set(declSlots.flat().map(t => t.id));

  declSlots.forEach((tiles, i) => {
    const el = document.getElementById(`declSlot-${i}`);
    if (!el) return;
    const size = declSlotDefs[i]?.size || 3;
    if (tiles.length === 0) {
      el.innerHTML = `<div class="decl-slot-placeholder">Drag ${size} tile${size === 1 ? '' : 's'} here</div>`;
      return;
    }

    const displayedIdx = (G.displayed[mySeat] || []).findIndex(set => sameTileIds(set, tiles));
    if (displayedIdx !== -1) {
      const groupId = getDisplayedGroupId(displayedIdx);
      el.innerHTML = `<div class="decl-meld-chip" draggable="true"
        ondragstart="declGroupDragStart(event,'${groupId}',${i})"
        data-group-id="${groupId}" data-drag-from="${i}">
        ${tiles.map(t => renderTile(t, { size:'md', isStatic:true })).join('')}
      </div>`;
      return;
    }

    el.innerHTML = tiles.map(t => `<div draggable="true" ondragstart="declSlotDragStart(event,${t.id},${i})" data-tile-id="${t.id}" data-drag-from="${i}">
      ${renderTile(t, { size:'md', isStatic:true })}
    </div>`).join('');
  });

  const handEl = document.getElementById('declHandTiles');
  const handTiles = declClaimedDiscard ? [...G.hands[mySeat], declClaimedDiscard] : G.hands[mySeat];
  const tileHtml = handTiles.filter(t => !inSlots.has(t.id)).map(t => {
    const isDisc = declClaimedDiscard && t.id === declClaimedDiscard.id;
    const style  = isDisc ? 'style="outline:2px solid var(--rose);border-radius:8px;padding:2px;"' : '';
    return `<div draggable="true" ondragstart="declHandDragStart(event,${t.id})" id="declhand-${t.id}" data-tile-id="${t.id}" data-drag-from="hand" ${style}>
      ${renderTile(t, { size:'md', isStatic:true })}
    </div>`;
  }).join('');

  const meldHtml = (G.displayed[mySeat] || []).map((set, i) => {
    if (set.some(t => inSlots.has(t.id))) return '';
    const groupId = getDisplayedGroupId(i);
    return `<div class="decl-meld-chip" draggable="true"
      ondragstart="declGroupDragStart(event,'${groupId}','hand')"
      data-group-id="${groupId}" data-drag-from="hand" title="Drag exposed set together">
      ${set.map(t => renderTile(t, { size:'md', isStatic:true })).join('')}
    </div>`;
  }).join('');

  if (handEl) handEl.innerHTML = tileHtml + meldHtml;
}

// ── DECLARATION OVERLAY TOUCH DnD ─────────────────────
let _declTouchId        = null;
let _declTouchFrom      = null;
let _declTouchClone     = null;
let _declTouchOffX      = 0;
let _declTouchOffY      = 0;
let _declTouchDragging  = false;
let _declTouchStartX    = 0;
let _declTouchStartY    = 0;
let _declTouchHighlit   = null;
// Tap-to-assign state (phone UX: select tile → tap slot to place)
let _declSelectedTileId = null;
let _declSelectedFrom   = null;
let _declSelectedKind   = 'tile';

function _declClearSelection() {
  document.querySelectorAll('.decl-tile-selected').forEach(el => el.classList.remove('decl-tile-selected'));
  _declSelectedTileId = null;
  _declSelectedFrom   = null;
  _declSelectedKind   = 'tile';
}

function _declApplySelectionHighlight(id, kind) {
  const sel = kind === 'group'
    ? document.querySelector(`[data-group-id="${id}"]`)
    : document.querySelector(`[data-tile-id="${id}"]`);
  if (sel) sel.classList.add('decl-tile-selected');
}

function _declTryPlaceSelected(slot) {
  let slotIdx;
  if (slot.id === 'declSlot-pair') slotIdx = 'pair';
  else { const m = slot.id.match(/declSlot-(\d+)/); slotIdx = m ? parseInt(m[1]) : null; }
  if (slotIdx === null) { _declClearSelection(); return; }

  const mySeat   = G.mySeat || 'south';
  const groupSet = _declSelectedKind === 'group' ? getDisplayedSetByGroupId(_declSelectedTileId) : null;
  const tile     = _declSelectedKind === 'tile'
    ? G.hands[mySeat].find(t => t.id === _declSelectedTileId)
      || (declClaimedDiscard?.id === _declSelectedTileId ? declClaimedDiscard : null)
    : null;

  if (!tile && !groupSet) { _declClearSelection(); return; }

  const isPair      = slotIdx === 'pair';
  const targetIdx   = isPair ? declSlots.length - 1 : slotIdx;
  const maxTiles    = declSlotDefs[targetIdx]?.size || (isPair ? 2 : 3);
  const movingTiles = groupSet || [tile];

  if (_declSelectedFrom !== 'hand') {
    const fromIdx = _declSelectedFrom === 'pair' ? declSlots.length - 1 : parseInt(_declSelectedFrom);
    if (!isNaN(fromIdx) && declSlots[fromIdx]) {
      const movingIds = tileIdSet(movingTiles);
      declSlots[fromIdx] = declSlots[fromIdx].filter(t => !movingIds.has(t.id));
    }
  }

  if (declSlots[targetIdx].length + movingTiles.length <= maxTiles
      && !movingTiles.some(t => declSlots[targetIdx].find(ex => ex.id === t.id))) {
    declSlots[targetIdx].push(...movingTiles);
  }

  if (G.passportEnabled || G.northRoundEnabled) renderPassportDeclTiles();
  else renderDeclSlots();
  _declClearSelection();
}

function setupDeclTouchDnd() {
  const overlay = document.getElementById('mahjongDeclOverlay');
  if (!overlay) return;
  overlay.removeEventListener('touchstart', _declTouchStart, { passive: false });
  overlay.removeEventListener('touchmove',  _declTouchMove,  { passive: false });
  overlay.removeEventListener('touchend',   _declTouchEnd);
  overlay.addEventListener('touchstart', _declTouchStart, { passive: false });
  overlay.addEventListener('touchmove',  _declTouchMove,  { passive: false });
  overlay.addEventListener('touchend',   _declTouchEnd);
}

function _declTouchStart(e) {
  const touch      = e.touches[0];
  _declTouchStartX = touch.clientX;
  _declTouchStartY = touch.clientY;
  _declTouchDragging = false;

  const draggable = e.target.closest('[data-tile-id],[data-group-id]');
  if (draggable) {
    e.preventDefault();
    _declTouchId     = draggable.dataset.groupId || parseInt(draggable.dataset.tileId);
    _declTouchFrom   = draggable.dataset.dragFrom;
    declDraggingKind = draggable.dataset.groupId ? 'group' : 'tile';
  } else {
    // Tap on slot background or tray — handled in touchend for tap-to-assign
    _declTouchId   = null;
    _declTouchFrom = null;
  }
}

function _declTouchMove(e) {
  if (_declTouchId === null) return; // no tile — nothing to drag
  const touch = e.touches[0];

  if (!_declTouchDragging) {
    const dx = touch.clientX - _declTouchStartX;
    const dy = touch.clientY - _declTouchStartY;
    if (Math.sqrt(dx * dx + dy * dy) < 8) return;
    _declTouchDragging = true;
    const src = declDraggingKind === 'group'
      ? document.querySelector(`[data-group-id="${_declTouchId}"]`)
      : document.querySelector(`[data-tile-id="${_declTouchId}"]`);
    if (src) {
      const rect = src.getBoundingClientRect();
      _declTouchOffX = _declTouchStartX - rect.left;
      _declTouchOffY = _declTouchStartY - rect.top;
      const ow = src.offsetWidth  || rect.width;
      const oh = src.offsetHeight || rect.height;
      const sx = ow > 0 ? (rect.width  / ow) * 1.08 : 1.08;
      const sy = oh > 0 ? (rect.height / oh) * 1.08 : 1.08;
      _declTouchClone = src.cloneNode(true);
      _declTouchClone.style.cssText = `
        position:fixed;z-index:9999;pointer-events:none;margin:0;
        left:${rect.left}px;top:${rect.top}px;
        width:${ow}px;height:${oh}px;
        transform:scale(${sx},${sy});transform-origin:top left;
        opacity:0.85;
        box-shadow:0 8px 24px rgba(0,0,0,0.35);transition:none;
      `;
      document.body.appendChild(_declTouchClone);
    }
  }

  e.preventDefault();
  if (!_declTouchClone) return;
  const cx = touch.clientX;
  const cy = touch.clientY;
  _declTouchClone.style.left = (cx - _declTouchOffX) + 'px';
  _declTouchClone.style.top  = (cy - _declTouchOffY) + 'px';

  // Highlight the slot under the finger (clone has pointer-events:none so elementFromPoint works)
  const el   = document.elementFromPoint(cx, cy);
  const slot = el && el.closest('.decl-slot:not(.locked)');
  if (_declTouchHighlit && _declTouchHighlit !== slot) _declTouchHighlit.classList.remove('drag-over');
  if (slot) slot.classList.add('drag-over');
  _declTouchHighlit = slot || null;
}

function _declTouchEnd(e) {
  if (_declTouchClone) { document.body.removeChild(_declTouchClone); _declTouchClone = null; }
  if (_declTouchHighlit) { _declTouchHighlit.classList.remove('drag-over'); _declTouchHighlit = null; }

  const touch  = e.changedTouches[0];
  const tapEl  = document.elementFromPoint(touch.clientX, touch.clientY);

  if (_declTouchDragging && _declTouchId !== null) {
    // ── Drag-and-drop path (desktop / large-screen) ──
    const slot = tapEl && tapEl.closest('.decl-slot:not(.locked)');
    if (slot) {
      let slotIdx;
      if (slot.id === 'declSlot-pair') slotIdx = 'pair';
      else { const m = slot.id.match(/declSlot-(\d+)/); slotIdx = m ? parseInt(m[1]) : null; }

      if (slotIdx !== null) {
        const mySeat    = G.mySeat || 'south';
        const groupSet  = declDraggingKind === 'group' ? getDisplayedSetByGroupId(_declTouchId) : null;
        const tile      = declDraggingKind === 'tile'
          ? G.hands[mySeat].find(t => t.id === _declTouchId)
            || (declClaimedDiscard?.id === _declTouchId ? declClaimedDiscard : null)
          : null;
        if (tile || groupSet) {
          const isPair      = slotIdx === 'pair';
          const targetIdx   = isPair ? declSlots.length - 1 : slotIdx;
          const maxTiles    = declSlotDefs[targetIdx]?.size || (isPair ? 2 : 3);
          const movingTiles = groupSet || [tile];
          if (_declTouchFrom !== 'hand') {
            const fromIdx = _declTouchFrom === 'pair' ? declSlots.length - 1 : parseInt(_declTouchFrom);
            if (!isNaN(fromIdx) && declSlots[fromIdx]) {
              const movingIds = tileIdSet(movingTiles);
              declSlots[fromIdx] = declSlots[fromIdx].filter(t => !movingIds.has(t.id));
            }
          }
          if (declSlots[targetIdx].length + movingTiles.length <= maxTiles
              && !movingTiles.some(t => declSlots[targetIdx].find(ex => ex.id === t.id))) {
            declSlots[targetIdx].push(...movingTiles);
          }
          if (G.passportEnabled || G.northRoundEnabled) renderPassportDeclTiles();
          else renderDeclSlots();
        }
      }
    }
  } else {
    // ── Tap path: tap-to-assign (phone UX) ──
    const tileEl = tapEl && tapEl.closest('[data-tile-id],[data-group-id]');
    const slotEl = tapEl && !tileEl && tapEl.closest('.decl-slot:not(.locked)');

    if (tileEl) {
      const tileId = tileEl.dataset.groupId || parseInt(tileEl.dataset.tileId);
      const from   = tileEl.dataset.dragFrom;
      const kind   = tileEl.dataset.groupId ? 'group' : 'tile';
      if (_declSelectedTileId !== null && _declSelectedTileId === tileId && _declSelectedFrom === from) {
        // Same tile tapped again → deselect
        _declClearSelection();
      } else {
        // Select this tile
        _declClearSelection();
        _declSelectedTileId = tileId;
        _declSelectedFrom   = from;
        _declSelectedKind   = kind;
        _declApplySelectionHighlight(tileId, kind);
      }
    } else if (slotEl && _declSelectedTileId !== null) {
      // Tap a slot while a tile is selected → place it
      _declTryPlaceSelected(slotEl);
    } else if (_declSelectedTileId !== null) {
      // Tap empty area → deselect
      _declClearSelection();
    }
  }

  _declTouchId       = null;
  _declTouchFrom     = null;
  _declTouchDragging = false;
  declDraggingKind   = 'tile';
}

function confirmMahjongDecl() {
  const mySeat      = G.mySeat || 'south';
  if (G.northRoundEnabled) {
    const claimA = document.getElementById('northPassportOne')?.value || '';
    const claimB = document.getElementById('northPassportTwo')?.value || '';
    const remainderSize = getNorthRemainderSize(claimA, claimB);
    if (remainderSize === null) { showToast('Choose a valid North passport pairing first.'); return; }

    const expected = G.hands[mySeat].length
      + (declClaimedDiscard ? 1 : 0)
      + G.displayed[mySeat].flat().length;
    const inSlots = declSlots.flat();

    if (inSlots.length !== expected) {
      showToast('Place all tiles and exposed sets into the arrangement first!');
      return;
    }
    if (declSlots.some((s, i) => s.length !== declSlotDefs[i].size)) {
      showToast('Each North space must have the right number of tiles.');
      return;
    }

    const northPassportSlots = [0, 1].map(claimIndex =>
      declSlots.filter((_, i) => declSlotDefs[i].area === 'north-passport' && declSlotDefs[i].claimIndex === claimIndex)
    );
    const northRemainderSlot = declSlots.find((_, i) => declSlotDefs[i].area === 'north-remainder') || [];

    document.getElementById('mahjongDeclOverlay').classList.add('hidden');
    socket.emit('playerMahjong', { code: currentRoom, northClaims: [claimA, claimB], northPassportSlots, northRemainderSlot });

    declClaimedDiscard = null;
    G._claimedDiscard  = null;
    G.declWindowTile   = null;
    G.declWindowFrom   = null;
    return;
  }

  if (G.passportEnabled) {
    const claim = document.getElementById('passportDropdown')?.value || '';
    const geom = getPassportDeclGeom(claim);
    if (!geom) { showToast('Select the passport you are claiming first.'); return; }

    const expected = G.hands[mySeat].length
      + (declClaimedDiscard ? 1 : 0)
      + G.displayed[mySeat].flat().length;
    const inSlots = declSlots.flat();

    if (inSlots.length !== expected) {
      showToast('Place all tiles and exposed sets into the arrangement first!');
      return;
    }
    if (declSlots.some((s, i) => s.length !== declSlotDefs[i].size)) {
      showToast('Each passport space must have the right number of tiles.');
      return;
    }

    const passportSlots = declSlots.filter((_, i) => declSlotDefs[i].area === 'passport');
    const remainingSlots = declSlots.filter((_, i) => declSlotDefs[i].area === 'remaining');

    document.getElementById('mahjongDeclOverlay').classList.add('hidden');
    socket.emit('playerMahjong', { code: currentRoom, passportClaim: claim, passportSlots, remainingSlots });

    declClaimedDiscard = null;
    G._claimedDiscard  = null;
    G.declWindowTile   = null;
    G.declWindowFrom   = null;
    return;
  }

  const lockedCount = G.displayed[mySeat].length;
  const neededSets  = 4 - lockedCount;
  const expected    = G.hands[mySeat].length + (declClaimedDiscard ? 1 : 0);
  const inSlots     = declSlots.flat();

  if (inSlots.length !== expected) { showToast('Place all your tiles into sets first!'); return; }

  const setSlots = declSlots.slice(0, neededSets);
  const pairSlot = declSlots[declSlots.length - 1];
  const allSets  = [...G.displayed[mySeat], ...setSlots];

  // Client-side validation for immediate feedback only; server re-validates
  let valid = setSlots.every(s => validateSlot(s, 'set'));
  if (valid && !validateSlot(pairSlot, 'pair')) {
    if (pairSlot.length === 2 && hasCrochet(allSets)) {
      const [a, b] = pairSlot;
      valid = ['char','bam','circ'].includes(a.suit) && ['char','bam','circ'].includes(b.suit)
              && a.value === b.value && a.suit !== b.suit;
    } else { valid = false; }
  }

  document.getElementById('mahjongDeclOverlay').classList.add('hidden');

  if (valid) {
    G._winningArrangement = [...G.displayed[mySeat], ...setSlots, pairSlot];
  }
  // Always send to server — it's the authority on validity
  socket.emit('playerMahjong', { code: currentRoom, slots: [...setSlots, pairSlot] });

  declClaimedDiscard = null;
  G._claimedDiscard  = null;
  G.declWindowTile   = null;
  G.declWindowFrom   = null;
}

// ── CHAT ─────────────────────────────────────────────

function addChatMessage(text, isLog = false) {
  const el = document.getElementById(isLog ? 'logMessages' : 'chatMessages');
  if (el) {
    const div = document.createElement('div');
    div.className = 'chat-msg' + (isLog ? ' log' : '');
    div.textContent = text;
    el.appendChild(div);
    el.scrollTop = el.scrollHeight;
  }
  // Mirror chat (not gameLog) into the lobby/pre-lobby chat panels.
  if (!isLog) {
    ['lobbyChatMessages', 'preLobbyChatMessages'].forEach(id => {
      const target = document.getElementById(id);
      if (!target) return;
      target.querySelector('.lobby-chat-empty, .prelobby-chat-empty')?.remove();
      const div = document.createElement('div');
      div.className = 'lobby-chat-msg';
      div.textContent = text;
      target.appendChild(div);
      target.scrollTop = target.scrollHeight;
    });
  }
}

function sendLobbyChat(inputEl) {
  if (!currentRoom) return;
  const msg = (inputEl?.value || '').trim();
  if (!msg) return;
  socket.emit('chatMessage', { code: currentRoom, message: msg });
  inputEl.value = '';
}

function addLog(text) { addChatMessage(text, true); }

function sendChat() {
  const input = document.getElementById('chatInput');
  const msg = input.value.trim();
  if (!msg) return;
  socket.emit('chatMessage', { code: currentRoom, message: msg });
  input.value = '';
}

function switchTab(tab) {
  const chatMsgs = document.getElementById('chatMessages');
  const logMsgs = document.getElementById('logMessages');
  const tabs = document.querySelectorAll('.chat-tab');
  
  // If panel is closed, toggle it open
  const panel = document.getElementById('chatPanel');
  if (panel && panel.classList.contains('collapsed')) {
    panel.classList.remove('collapsed');
  }

  if (tab === 'chat') {
    chatMsgs.classList.remove('hidden');
    logMsgs.classList.add('hidden');
    if (tabs[0]) tabs[0].classList.add('active');
    if (tabs[1]) tabs[1].classList.remove('active');
    setTimeout(() => chatMsgs.scrollTop = chatMsgs.scrollHeight, 0);
  } else {
    chatMsgs.classList.add('hidden');
    logMsgs.classList.remove('hidden');
    if (tabs[1]) tabs[1].classList.add('active');
    if (tabs[0]) tabs[0].classList.remove('active');
    setTimeout(() => logMsgs.scrollTop = logMsgs.scrollHeight, 0);
  }
}

function toggleChat() {
  const panel = document.getElementById('chatPanel');
  if (!panel) return;
  const opening = panel.classList.contains('collapsed');
  panel.classList.toggle('collapsed');
  if (opening) {
    const chatMsgs = document.getElementById('chatMessages');
    const logMsgs = document.getElementById('logMessages');
    const activeEl = logMsgs.classList.contains('hidden') ? chatMsgs : logMsgs;
    if (activeEl) setTimeout(() => activeEl.scrollTop = activeEl.scrollHeight, 100);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const input = document.getElementById('chatInput');
  if (input) input.addEventListener('keydown', e => { if (e.key === 'Enter') sendChat(); });
  initSettings();
});

// ── MAHJONG DECLARING BANNER ──────────────────────────

function showMahjongDeclBanner(playerName) {
  const banner = document.getElementById('mahjongDeclBanner');
  if (!banner) return;
  document.getElementById('mahjongDeclBannerName').textContent = playerName;
  banner.classList.add('show');
}

function hideMahjongDeclBanner() {
  const banner = document.getElementById('mahjongDeclBanner');
  if (banner) banner.classList.remove('show');
}

// ── SETTINGS ──────────────────────────────────────────

function updateSoundControls() {
  const muted = typeof FX !== 'undefined' ? FX.muted : localStorage.getItem(SETTINGS_SOUND_KEY) === '1';
  const settingsBtn = document.getElementById('settingsSoundToggle');
  if (settingsBtn) {
    settingsBtn.setAttribute('aria-pressed', muted ? 'false' : 'true');
    const icon = settingsBtn.querySelector('.settings-toggle-icon');
    const text = settingsBtn.querySelector('.settings-toggle-text');
    if (icon) icon.textContent = muted ? '🔇' : '🔊';
    if (text) text.textContent = muted ? 'Off' : 'On';
    settingsBtn.title = muted ? 'Turn sounds on' : 'Turn sounds off';
  }
}

function setFxMuted(muted) {
  if (typeof FX !== 'undefined') {
    if (typeof FX.setMuted === 'function') {
      FX.setMuted(muted);
    } else {
      FX.muted = !!muted;
    }
  }
  localStorage.setItem(SETTINGS_SOUND_KEY, muted ? '1' : '0');
  updateSoundControls();
}

function toggleSettingsSound() {
  if (typeof FX !== 'undefined') FX.unlock?.();
  const muted = typeof FX !== 'undefined' ? FX.muted : localStorage.getItem(SETTINGS_SOUND_KEY) === '1';
  setFxMuted(!muted);
}

function selectTheme() {
  document.body.dataset.theme = 'club';
  localStorage.setItem(SETTINGS_THEME_KEY, 'classic');
}

function normalizeBotDifficulty(value) {
  return BOT_DIFFICULTIES.includes(value) ? value : 'hard';
}

function getSelectedBotDifficulty() {
  return normalizeBotDifficulty(localStorage.getItem(SETTINGS_BOT_DIFFICULTY_KEY));
}

function selectBotDifficulty(difficulty) {
  const nextDifficulty = normalizeBotDifficulty(difficulty);
  localStorage.setItem(SETTINGS_BOT_DIFFICULTY_KEY, nextDifficulty);
  document.querySelectorAll('[data-bot-difficulty-option]').forEach(btn => {
    const active = btn.dataset.botDifficultyOption === nextDifficulty;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  return nextDifficulty;
}

function openSettings() {
  document.getElementById('settingsOverlay')?.classList.remove('hidden');
  updateSoundControls();
  selectBotDifficulty(getSelectedBotDifficulty());
}

function closeSettings() {
  document.getElementById('settingsOverlay')?.classList.add('hidden');
}

function initSettings() {
  selectTheme();
  selectBotDifficulty(getSelectedBotDifficulty());
  setFxMuted(localStorage.getItem(SETTINGS_SOUND_KEY) === '1');
  const overlay = document.getElementById('settingsOverlay');
  if (overlay) {
    overlay.addEventListener('click', e => {
      if (e.target === overlay) closeSettings();
    });
  }
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeSettings();
  });
}

// ── EXPOSE GLOBALS ────────────────────────────────────

window.selectTile = selectTile;
window.humanDraw = humanDraw;
window.humanDiscard = humanDiscard;
window.humanClaim = humanClaim;
window.humanPung = humanPung;
window.humanKong = humanKong;
window.humanQuint = humanQuint;
window.humanSextet = humanSextet;
window.humanJokerExchange = humanJokerExchange;
window.clickExposedJoker = clickExposedJoker;
window.humanChow = humanChow;
window.humanMahjong = humanMahjong;
window.onPassportChange = onPassportChange;
window.nextGame = nextGame;
window.newFullGame = newFullGame;
window.returnToHome = returnToHome;
window.createRoom = createRoom;
window.joinRoom = joinRoom;
window.startGame = startGame;
window.startGameFromLobby = startGameFromLobby;
window.submitAmericanCharleston2Decision = submitAmericanCharleston2Decision;
window.submitAmericanCourtesyCount = submitAmericanCourtesyCount;
window.enterRoomLobby = enterRoomLobby;
window.openSettings = openSettings;
window.closeSettings = closeSettings;
window.toggleSettingsSound = toggleSettingsSound;
window.selectTheme = selectTheme;
window.selectBotDifficulty = selectBotDifficulty;
window.dragStart = dragStart;
window.dragEnd = dragEnd;
window.sendChat = sendChat;
window.openMahjongDecl = openMahjongDecl;
window.confirmMahjongDecl = confirmMahjongDecl;
window.onPassportChange = onPassportChange;
window.onNorthPassportChange = onNorthPassportChange;
window.buildNorthDeclSlots = buildNorthDeclSlots;
window.configurePassportDeclModule = configurePassportDeclModule;
window.getPassportSelectOptionsHTML = getPassportSelectOptionsHTML;
window.declHandDragStart = declHandDragStart;
window.declGroupDragStart = declGroupDragStart;
window.declSlotDragStart = declSlotDragStart;
window.switchTab = switchTab;
window.toggleChat = toggleChat;
window.declDragOver = declDragOver;
window.declDragLeave = declDragLeave;
window.declDrop = declDrop;

// ============================================================
// PRE-GAME ROUTING & WIRING (home / join / pre-lobby / lobby / rules)
// ============================================================

const _PREGAME_SCREEN_IDS = ['homeScreen', 'joinScreen', 'preLobbyScreen', 'roomLobbyScreen', 'rulesScreen'];

function hideAllPregameScreens() {
  _PREGAME_SCREEN_IDS.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
  });
  const menu = document.getElementById('pregameProfileMenu');
  if (menu) menu.classList.add('hidden');
}

function showHome() {
  hideAllPregameScreens();
  document.getElementById('homeScreen')?.classList.remove('hidden');
  setLobbyStatus('');
}

function showJoin() {
  hideAllPregameScreens();
  document.getElementById('joinScreen')?.classList.remove('hidden');
  const boxes = document.querySelectorAll('.join-code-box');
  boxes.forEach(b => { b.value = ''; });
  setLobbyStatus('', 'joinStatus');
  setTimeout(() => boxes[0]?.focus(), 0);
}

function showRules() {
  hideAllPregameScreens();
  document.getElementById('rulesScreen')?.classList.remove('hidden');
  showRulesTab('general');
}

function showRulesTab(tab, btnEl) {
  document.querySelectorAll('.rules-section').forEach(s => s.classList.add('hidden'));
  document.querySelectorAll('.rules-tab').forEach(t => t.classList.remove('active'));
  document.getElementById('rules-' + tab)?.classList.remove('hidden');
  const btn = btnEl || document.querySelector(`.rules-tab[onclick*="'${tab}'"]`);
  if (btn) btn.classList.add('active');
  const content = document.querySelector('.rules-content');
  if (content) content.scrollTop = 0;
}

function showPreLobby(code, isHost) {
  hideAllPregameScreens();
  document.getElementById('preLobbyScreen')?.classList.remove('hidden');
  const codeEl = document.getElementById('displayCode');
  if (codeEl) codeEl.textContent = code || '';
  const chipEl = document.getElementById('preLobbyCode');
  if (chipEl) chipEl.textContent = code || '';
  const enterBtn = document.getElementById('enterLobbyBtn');
  if (enterBtn) enterBtn.classList.toggle('hidden', !isHost);
}

function resetPreLobbyView() {
  document.querySelectorAll('.prelobby-seat').forEach(s => {
    s.classList.remove('filled');
    const n = s.querySelector('.prelobby-seat-name');
    if (n) n.textContent = 'Empty Seat';
  });
  const code = document.getElementById('displayCode');
  if (code) code.textContent = '';
  const chip = document.getElementById('preLobbyCode');
  if (chip) chip.textContent = '';
  document.getElementById('enterLobbyBtn')?.classList.add('hidden');
}

function togglePregameProfileMenu(event) {
  event?.stopPropagation?.();
  const menu = document.getElementById('pregameProfileMenu');
  if (!menu) return;
  menu.classList.toggle('hidden');
}

document.addEventListener('click', (e) => {
  const menu = document.getElementById('pregameProfileMenu');
  if (!menu || menu.classList.contains('hidden')) return;
  if (e.target.closest('.pregame-avatar') || e.target.closest('#pregameProfileMenu')) return;
  menu.classList.add('hidden');
});

// JOIN CODE BOX WIRING: auto-advance, backspace, paste, Enter to submit.
document.addEventListener('DOMContentLoaded', () => {
  const boxes = Array.from(document.querySelectorAll('.join-code-box'));
  if (!boxes.length) return;
  boxes.forEach((box, idx) => {
    box.addEventListener('input', (e) => {
      const v = box.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 1);
      box.value = v;
      if (v && idx < boxes.length - 1) boxes[idx + 1].focus();
    });
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !box.value && idx > 0) {
        boxes[idx - 1].focus();
        boxes[idx - 1].value = '';
      } else if (e.key === 'Enter') {
        joinRoomFromCode();
      } else if (e.key === 'ArrowLeft' && idx > 0) {
        boxes[idx - 1].focus();
      } else if (e.key === 'ArrowRight' && idx < boxes.length - 1) {
        boxes[idx + 1].focus();
      }
    });
    box.addEventListener('paste', (e) => {
      e.preventDefault();
      const text = (e.clipboardData?.getData('text') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      for (let i = 0; i < boxes.length; i++) {
        boxes[i].value = text[i] || '';
      }
      const lastFilled = Math.min(text.length, boxes.length) - 1;
      if (lastFilled >= 0) boxes[Math.min(lastFilled + 1, boxes.length - 1)].focus();
    });
  });
});

// Wire lobby + pre-lobby chat inputs (Enter to send).
document.addEventListener('DOMContentLoaded', () => {
  [
    { input: 'lobbyChatInput' },
    { input: 'preLobbyChatInput' },
  ].forEach(({ input }) => {
    const el = document.getElementById(input);
    if (!el) return;
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        sendLobbyChat(el);
      }
    });
  });
});

window.sendLobbyChat = sendLobbyChat;
window.hideAllPregameScreens = hideAllPregameScreens;
window.showHome = showHome;
window.showJoin = showJoin;
window.showRules = showRules;
window.showRulesTab = showRulesTab;
window.showPreLobby = showPreLobby;
window.resetPreLobbyView = resetPreLobbyView;
window.togglePregameProfileMenu = togglePregameProfileMenu;
window.createRoomFromHome = createRoomFromHome;
window.joinRoomFromCode = joinRoomFromCode;
window.selectLobbyMode = selectLobbyMode;
