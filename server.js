'use strict';
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { performance } = require('perf_hooks');

const { dealSouthCards } = require('./public/js/south-cards');
const { validateSouthCard } = require('./public/js/south-validators');
const WestRules = require('./public/js/west');
const NorthWestRules = require('./public/js/north-west');
const AmericanRules = require('./public/js/american');
const { AMERICAN_CARDS } = require('./public/js/american-cards');
const WestBot = require('./public/js/west-bot');
const crypto = require('crypto');
const admin = require('firebase-admin');

// Firebase Admin — set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY in env
if (process.env.FIREBASE_PROJECT_ID) {
  admin.initializeApp({
    credential: admin.credential.cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    })
  });
}
const adminDb = () => admin.firestore();
const TRACE_PASSPORT_BOTS = process.env.PASSPORT_BOT_TRACE === '1';

function tracePassport(room, label, data = {}) {
  if (!TRACE_PASSPORT_BOTS) return;
  const G = room?.G;
  if (!G || !G.passportEnabled || G.southRoundEnabled || G.westRoundEnabled) return;
  const payload = {
    room: room.code,
    game: G.gameNum,
    current: G.currentPlayer,
    phase: G.humanPhase?.[G.currentPlayer],
    wall: typeof wallLeft === 'function' ? wallLeft(G) : undefined,
    ...data,
  };
  console.log(`[passport-trace] ${label} ${JSON.stringify(payload)}`);
}

function profilePassport(room, label, fn) {
  if (!TRACE_PASSPORT_BOTS) return fn();
  const start = performance.now();
  try {
    return fn();
  } finally {
    tracePassport(room, label, { ms: Math.round((performance.now() - start) * 10) / 10 });
  }
}

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  },
  pingTimeout: 60000,   // wait 60s before declaring a client gone
  pingInterval: 20000,  // ping every 20s to keep the connection alive through NAT/routers
});

// Allow Firebase Auth popup to communicate back to the page
app.use((req, res, next) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'unsafe-none');
  next();
});

app.use('/images', express.static('public/images', { maxAge: '1d' }));

// Manifest — correct MIME type required for the browser to treat it as a PWA manifest.
app.get('/manifest.json', (req, res) => {
  res.setHeader('Content-Type', 'application/manifest+json');
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile('manifest.json', { root: 'public' });
});

// Service worker — inject a deploy-specific version so the cache busts automatically.
// RAILWAY_DEPLOYMENT_ID changes on every Railway deploy; falls back to a startup
// timestamp in local dev so you never have to touch CACHE_VERSION manually.
const SW_VERSION = (process.env.RAILWAY_DEPLOYMENT_ID || `local-${Date.now()}`)
  .replace(/[^a-zA-Z0-9-]/g, '-');
const swContent = require('fs')
  .readFileSync(require('path').join(__dirname, 'public/sw.js'), 'utf8')
  .replace(/const CACHE_VERSION = '[^']*';/, `const CACHE_VERSION = '${SW_VERSION}';`);

app.get('/sw.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Service-Worker-Allowed', '/');
  res.send(swContent);
});

// Mobile OAuth callback — receives Google's OAuth redirect (HTTPS, accepted by Google)
// and converts it to a native deep link so the mobile app can complete the auth flow.
// The implicit flow returns tokens in the URL hash (#), which the JS below captures.
app.get('/auth/callback', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Signing in to Mahjo...</title>
  <style>
    body { font-family: sans-serif; text-align: center; padding: 40px; background: #05261e; color: #fff; }
    p { font-size: 18px; opacity: 0.8; }
  </style>
  <script>
    (function () {
      var native = 'com.mahjo.app:/oauthredirect';
      var hash   = window.location.hash;   // e.g. #id_token=...&state=...
      var search = window.location.search; // e.g. ?code=...&state=...
      if (hash)   { window.location.href = native + hash;   return; }
      if (search) { window.location.href = native + search; return; }
      window.location.href = native;
    })();
  </script>
</head>
<body>
  <p>Completing sign-in, please wait…</p>
</body>
</html>`);
});

app.use(express.static('public', { etag: false, lastModified: false, setHeaders: (res) => res.setHeader('Cache-Control', 'no-store') }));


const DODO_API_BASE = process.env.DODO_API_BASE || 'https://live.dodopayments.com';
const DODO_PRODUCT_ID = process.env.DODO_PRODUCT_ID || 'pdt_0NdohgPlytqKXO15sZaVR';

app.post('/api/dodo/checkout', express.json(), async (req, res) => {
  if (!process.env.DODO_PAYMENTS_API_KEY) {
    return res.status(500).json({ error: 'DODO_PAYMENTS_API_KEY is not configured.' });
  }
  if (!process.env.FIREBASE_PROJECT_ID) {
    return res.status(500).json({ error: 'Firebase is not configured.' });
  }

  try {
    const token = req.body?.token;
    if (!token) return res.status(401).json({ error: 'Missing Firebase token.' });

    const decoded = await admin.auth().verifyIdToken(token);
    const uid = decoded.uid;
    const snap = await adminDb().collection('users').doc(uid).get();
    const userData = snap.exists ? snap.data() : {};
    const email = decoded.email || userData.email || '';
    const name = decoded.name || userData.displayName || '';
    const origin = req.get('origin') || `${req.protocol}://${req.get('host')}`;

    const dodoRes = await fetch(`${DODO_API_BASE}/checkouts`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${process.env.DODO_PAYMENTS_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        product_cart: [{ product_id: DODO_PRODUCT_ID, quantity: 1 }],
        customer: email ? { email, name } : undefined,
        metadata: { uid, email },
        return_url: origin,
      }),
    });

    const payload = await dodoRes.json().catch(() => ({}));
    if (!dodoRes.ok || !payload.checkout_url) {
      console.error('Dodo checkout session failed:', dodoRes.status, payload);
      return res.status(502).json({ error: 'Could not create Dodo checkout session.' });
    }

    res.json({ checkoutUrl: payload.checkout_url });
  } catch (e) {
    console.error('Dodo checkout session error:', e);
    res.status(500).json({ error: 'Could not start checkout.' });
  }
});

// ─── CONSTANTS ───────────────────────────────────────────────────────────────
const PLAYERS = ['east', 'south', 'west', 'north'];
// Wind rotation: dealer passes to the next player in physical play order
// (Left→Bottom→Right→Top). Wind labels follow East→South→West→North.
// Rotation 0: Left=East,   Bottom=South, Right=West,  Top=North
// Rotation 1: Bottom=East, Right=South,  Top=West,    Left=North
// Rotation 2: Right=East,  Top=South,    Left=West,   Bottom=North
// Rotation 3: Top=East,    Left=South,   Bottom=West, Right=North
const WIND_MAPS = [
  { east: 'east', south: 'south', west: 'west', north: 'north' },
  { east: 'north', south: 'east', west: 'south', north: 'west' },
  { east: 'west', south: 'north', west: 'east', north: 'south' },
  { east: 'south', south: 'west', west: 'north', north: 'east' },
];
const BOT_THINK = 500;
const BOT_DISCARD = 2500;
const CLAIM_WINDOW_MS = 4000; // legacy claim window constant; botClaimMs drives live timing
const BOT_CLAIM_MS = 3500;    // shared pung/claim response window across all rounds
const NO_CLAIM_NEXT_TURN_MS = 1200;
const BOT_POST_CLAIM_MS = BOT_THINK; // use the stable Normal East reaction pace after claims
const PASSPORT_BOT_THINK = BOT_THINK;
const PASSPORT_BOT_DISCARD = BOT_DISCARD;
const PASSPORT_BOT_CLAIM_MS = BOT_CLAIM_MS;
const PASSPORT_BOT_POST_CLAIM_MS = BOT_POST_CLAIM_MS;
const EXCHANGE_REVIEW_MS = 1400;
const BOT_DIFFICULTIES = new Set(['easy', 'medium', 'hard']);
const BOT_DIFFICULTY_RANK = { easy: 0, medium: 1, hard: 2 };

// ─── TILE HELPERS (mirrored from tiles.js) ───────────────────────────────────
let _uid = 0;
const mk = (suit, value, extra = {}) => ({ id: _uid++, suit, value, ...extra });
const isBonus = t => t.suit === 'flower' || t.suit === 'season';
const isAmericanJoker = t => t && t.suit === 'joker';
function tileKey(t) {
  if (t.suit === 'wind') return `wind-${t.value}`;
  if (t.suit === 'dragon') return `dragon-${t.value}`;
  return `${t.suit}-${t.value}`;
}
const SUIT_ORDER = { char: 0, bam: 1, circ: 2, wind: 3, dragon: 4, flower: 5, season: 6 };
const WIND_ORDER = { E: 0, S: 1, W: 2, N: 3 };
function tileSort(a, b) {
  const d = SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
  if (d !== 0) return d;
  if (a.suit === 'wind') return WIND_ORDER[a.value] - WIND_ORDER[b.value];
  if (typeof a.value === 'number') return a.value - b.value;
  return String(a.value).localeCompare(String(b.value));
}
function keyCount(tiles) {
  const m = new Map();
  (tiles || []).forEach(t => {
    const k = tileKey(t);
    m.set(k, (m.get(k) || 0) + 1);
  });
  return m;
}
const FLOWER_DATA = [{ value: 1, sym: '梅' }, { value: 2, sym: '蘭' }, { value: 3, sym: '菊' }, { value: 4, sym: '竹' }];
const SEASON_DATA = [{ value: 1, sym: '春' }, { value: 2, sym: '夏' }, { value: 3, sym: '秋' }, { value: 4, sym: '冬' }];
const DRAGON_DATA = [{ value: 'green', sym: '發' }, { value: 'red', sym: '中' }, { value: 'white', sym: '白' }];
const WINDS_LIST = ['E', 'S', 'W', 'N'];

function buildWall() {
  _uid = 0;
  const tiles = [];
  ['char', 'bam', 'circ'].forEach(s => {
    for (let v = 1; v <= 9; v++)
      for (let i = 0; i < 4; i++) tiles.push(mk(s, v));
  });
  WINDS_LIST.forEach(w => { for (let i = 0; i < 4; i++) tiles.push(mk('wind', w)); });
  DRAGON_DATA.forEach(d => { for (let i = 0; i < 4; i++) tiles.push(mk('dragon', d.value, { sym: d.sym })); });
  FLOWER_DATA.forEach(f => tiles.push(mk('flower', f.value, { sym: f.sym })));
  SEASON_DATA.forEach(s => tiles.push(mk('season', s.value, { sym: s.sym })));
  return shuffle(tiles);
}

function buildAmericanWall() {
  const tiles = buildWall();
  for (let i = 0; i < 8; i++) tiles.push(mk('joker', 'joker'));
  return shuffle(tiles);
}
function resetWallForRound(G) {
  if (!G) return;
  G.wall = G.americanRoundEnabled ? buildAmericanWall() : buildWall();
  G.wallIdx = 0;
  G.flowerPulls = 0;
}
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ─── GAME STATE HELPERS ──────────────────────────────────────────────────────
function dealerOf(rot) {
  const wm = WIND_MAPS[rot % 4];
  return PLAYERS.find(p => wm[p] === 'east');
}
function turnOrderOf(rot) {
  const wm = WIND_MAPS[rot % 4];
  return ['east', 'south', 'west', 'north'].map(w => PLAYERS.find(p => wm[p] === w));
}
function isEast(G, player) { return (G.windMap || WIND_MAPS[0])[player] === 'east'; }
function wallLeft(G) { return G.wall.length - G.wallIdx - G.flowerPulls; }
function drawWall(G) { return G.wallIdx >= G.wall.length ? null : G.wall[G.wallIdx++]; }
function isPassportEastRound(G) {
  return !!(G && G.passportEnabled && !G.southRoundEnabled && !G.westRoundEnabled);
}
function shouldMaskBonusTiles(G) {
  return !!(G && (G.westRoundEnabled || G.northRoundEnabled || G.northWestRoundEnabled));
}
function normalizeBotDifficulty(value) {
  return BOT_DIFFICULTIES.has(value) ? value : 'hard';
}
function botDifficultyRank(G) {
  return BOT_DIFFICULTY_RANK[normalizeBotDifficulty(G?.botDifficulty)] || 0;
}
function botThinkMs(G) { return isPassportEastRound(G) ? PASSPORT_BOT_THINK : BOT_THINK; }
function botDiscardMs(G) { return isPassportEastRound(G) ? PASSPORT_BOT_DISCARD : BOT_DISCARD; }
function botClaimMs(G) { return isPassportEastRound(G) ? PASSPORT_BOT_CLAIM_MS : BOT_CLAIM_MS; }
function botPostClaimMs(G) { return isPassportEastRound(G) ? PASSPORT_BOT_POST_CLAIM_MS : BOT_POST_CLAIM_MS; }
function drawFlowerWall(G) {
  const ei = G.wall.length - 1 - G.flowerPulls;
  if (ei < G.wallIdx) return null;
  G.flowerPulls++;
  return G.wall[ei];
}

function getTileName(t) {
  if (!t) return '?';
  if (t.suit === 'wind') {
    const names = { E: 'East', S: 'South', W: 'West', N: 'North' };
    return names[t.value] || t.value;
  }
  if (t.suit === 'dragon') {
    const names = { green: 'Green Dragon', red: 'Red Dragon', white: 'White Dragon' };
    return names[t.value] || t.value;
  }
  if (t.suit === 'flower') return `Flower ${t.value}`;
  if (t.suit === 'season') return `Season ${t.value}`;
  const suitNames = { char: 'char', bam: 'bam', circ: 'circ' };
  return `${t.value} ${suitNames[t.suit] || t.suit}`;
}

function sendGameLog(room, message) {
  if (!room || !room.code) return;
  io.to(room.code.toUpperCase()).emit('gameLog', { message });
}

function getPlayerLogName(room, seat) {
  if (!seat) return 'Unknown';
  const p = room.players.find(pl => pl.seat === seat);
  const name = p ? p.name : seat;
  const seatLabel = typeof seat === 'string' ? seat.charAt(0).toUpperCase() + seat.slice(1) : seat;
  if (typeof name === 'string' && name.includes(`(${seatLabel})`)) return name;
  return `${name} (${seatLabel})`;
}

function isSouthDealerPromptPhase(phase) {
  return typeof phase === 'string' && (phase.endsWith('_prompt') || phase.endsWith('_prompt_more'));
}

function usesExchangeFlow(G) {
  return !!(G && (G.southRoundEnabled || G.westRoundEnabled || G.americanRoundEnabled));
}

function currentRoundNumber(G) {
  if (G?.americanRoundEnabled) return 1;
  if (G?.northWestRoundEnabled) return 4;
  if (G?.northRoundEnabled) return 4;
  if (G?.westRoundEnabled) return 3;
  if (G?.southRoundEnabled) return 2;
  return 1;
}

function mergeReceivedExchangesIntoHands(G, room = null) {
  if (!G || !G.receivedExchanges) return;
  PLAYERS.forEach(p => {
    const rec = G.receivedExchanges[p] || [];
    rec.forEach(t => {
      if (!(G.hands[p] || []).some(handTile => handTile.id === t.id)) {
        G.hands[p].push({ ...t, _inHand: undefined, _from: undefined });
      }
    });
    G.receivedExchanges[p] = [];
    replaceBonusTiles(G, p, room);
    G.hands[p].sort(tileSort);
  });
}

function americanPassMappings() {
  return {
    right: { east: 'south', south: 'west', west: 'north', north: 'east' },
    left: { east: 'north', north: 'west', west: 'south', south: 'east' },
    across: { east: 'west', west: 'east', south: 'north', north: 'south' },
  };
}

function americanPhaseInfo(phase) {
  const map = {
    charleston_1_1: { label: 'Charleston 1-1', direction: 'right', mapping: americanPassMappings().right, blind: false, next: 'charleston_1_2' },
    charleston_1_2: { label: 'Charleston 1-2', direction: 'across', mapping: americanPassMappings().across, blind: false, next: 'charleston_1_3' },
    charleston_1_3: { label: 'Charleston 1-3', direction: 'left', mapping: americanPassMappings().left, blind: true, next: 'american_charleston_2_prompt' },
    charleston_2_1: { label: 'Charleston 2-1', direction: 'left', mapping: americanPassMappings().left, blind: false, next: 'charleston_2_2' },
    charleston_2_2: { label: 'Charleston 2-2', direction: 'across', mapping: americanPassMappings().across, blind: false, next: 'charleston_2_3' },
    charleston_2_3: { label: 'Charleston 2-3', direction: 'right', mapping: americanPassMappings().right, blind: true, next: 'american_courtesy_prompt' },
  };
  return map[phase] || null;
}

function isAmericanBlindPhase(G) {
  return !!(G?.americanRoundEnabled && americanPhaseInfo(G.globalPhase)?.blind);
}

function americanCourtesyPairs() {
  return [['east', 'west'], ['north', 'south']];
}

function replaceBonusTiles(G, player, room) {
  if (G?.americanRoundEnabled) return;
  const bonus = G.hands[player].filter(isBonus);
  if (!bonus.length) return;
  G.hands[player] = G.hands[player].filter(t => !isBonus(t));
  G.bonus[player].push(...bonus);
  
  if (room && !room.G?.westRoundEnabled) {
    bonus.forEach(t => sendGameLog(room, `${getPlayerLogName(room, player)} revealed ${getTileName(t)}`));
  }

  bonus.forEach(() => {
    let rep = drawFlowerWall(G) || drawWall(G);
    while (rep && isBonus(rep)) {
      G.bonus[player].push(rep);
      if (room && !G.westRoundEnabled) {
        sendGameLog(room, `${getPlayerLogName(room, player)} revealed ${getTileName(rep)}`);
      }
      rep = drawFlowerWall(G) || drawWall(G);
    }
    if (rep) {
      G.hands[player].push(rep);
      G.hands[player].sort(tileSort);
    }
  });
}

function initGameState(keepScores, rotation, prevG) {
  const americanRoundEnabled = (keepScores && prevG) ? (prevG.americanRoundEnabled || false) : false;
  const wall = americanRoundEnabled ? buildAmericanWall() : buildWall();
  const prevScores = keepScores && prevG ? { ...prevG.scores } : { east: 0, south: 0, west: 0, north: 0 };
  const prevNum = keepScores && prevG ? (prevG.gameNum || 0) : 0;
  const rot = ((rotation % 4) + 4) % 4;
  return {
    wall, wallIdx: 0, flowerPulls: 0,
    hands: { east: [], south: [], west: [], north: [] },
    displayed: { east: [], south: [], west: [], north: [] },
    globalDiscards: [],
    bonus: { east: [], south: [], west: [], north: [] },
    scores: prevScores,
    dead: { east: false, south: false, west: false, north: false },
    rotation: rot,
    windMap: WIND_MAPS[rot],
    currentPlayer: dealerOf(rot),
    gameNum: prevNum + 1,
    passportEnabled: (keepScores && prevG) ? (prevG.passportEnabled || false) : false,
    botDifficulty: normalizeBotDifficulty((keepScores && prevG) ? prevG.botDifficulty : 'hard'),
    humanPhase: { east: 'wait', south: 'wait', west: 'wait', north: 'wait' },
    lastDiscard: null,
    lastDiscardPlayer: null,
    declWindow: false,
    declWindowFor: new Set(),   // seats currently in declaration window
    declWindowTimer: null,
    declWindowDeadline: null,
    declaringMahjong: null,        // seat currently arranging mahjong tiles
    turnOrder: turnOrderOf(rot),
    gameOver: false,
    roundCompleted: false,
    southRoundEnabled: (keepScores && prevG) ? (prevG.southRoundEnabled || false) : false,
    westRoundEnabled: (keepScores && prevG) ? (prevG.westRoundEnabled || false) : false,
    northRoundEnabled: (keepScores && prevG) ? (prevG.northRoundEnabled || false) : false,
    northWestRoundEnabled: (keepScores && prevG) ? (prevG.northWestRoundEnabled || false) : false,
    americanRoundEnabled,
    northWestJokerNumber: null,
    globalPhase: null,
    exchangeSelections: { east: null, south: null, west: null, north: null },
    receivedExchanges: { east: [], south: [], west: [], north: [] },
    americanCharleston2Votes: { east: null, south: null, west: null, north: null },
    americanCourtesyCounts: { east: null, south: null, west: null, north: null },
    americanCourtesyFinalCounts: { east: 0, south: 0, west: 0, north: 0 },
    jokerExchangeAvailable: { east: false, south: false, west: false, north: false },
    tttRemaining: 0,
    wallRemaining: 0,
    isAnimatingExchange: false,
    southCardOptions: { east: [], south: [], west: [], north: [] },
    southChosenCards: { east: null, south: null, west: null, north: null },
    concealedKongs: { east: [], south: [], west: [], north: [] },
    calling: { east: false, south: false, west: false, north: false },
    firstEastDiscardId: null,
    lastDrawWasLastWall: false,
    westRevealAll: false,
    botDecisionReports: [],
  };
}

function dealGame(G, room) {
  if (G.americanRoundEnabled && (!G.wall || !G.wall.some(t => t.suit === 'joker'))) {
    resetWallForRound(G);
  } else if (!G.americanRoundEnabled && G.wall?.some(t => t.suit === 'joker')) {
    resetWallForRound(G);
  }
  const order = ['east', 'south', 'west', 'north'];
  for (let r = 0; r < 3; r++)
    order.forEach(p => { for (let i = 0; i < 4; i++) { const t = drawWall(G); if (t) G.hands[p].push(t); } });
  order.forEach(p => { const t = drawWall(G); if (t) G.hands[p].push(t); });
  const ex = drawWall(G); if (ex) G.hands[G.currentPlayer].push(ex);
  if (!G.americanRoundEnabled) order.forEach(p => replaceBonusTiles(G, p, room));
  order.forEach(p => G.hands[p].sort(tileSort));
}

// ─── WIN DETECTION ───────────────────────────────────────────────────────────
function fullHand(G, player) {
  return [...G.hands[player].filter(t => !isBonus(t)), ...G.displayed[player].flat()];
}
function canWin(G, player, extraTile = null) {
  const tiles = fullHand(G, player);
  if (extraTile) tiles.push(extraTile);
  if (tiles.length !== 14) return false;
  return checkWin(tiles);
}
function checkWin(tiles) {
  const seen = new Set();
  for (let i = 0; i < tiles.length; i++) {
    const k = tileKey(tiles[i]);
    if (seen.has(k)) continue;
    seen.add(k);
    for (let j = i + 1; j < tiles.length; j++) {
      if (tileKey(tiles[j]) !== k) continue;
      const rest = tiles.filter((_, idx) => idx !== i && idx !== j);
      if (checkSets(rest)) return true;
      break;
    }
  }
  return false;
}
function checkSets(tiles) {
  if (tiles.length === 0) return true;
  if (tiles.length % 3 !== 0) return false;
  const sorted = [...tiles].sort(tileSort);
  const first = sorted[0];
  const k = tileKey(first);
  // Pung
  const sameK = sorted.filter(t => tileKey(t) === k);
  if (sameK.length >= 3) {
    const used = new Set(sameK.slice(0, 3).map(t => t.id));
    if (checkSets(sorted.filter(t => !used.has(t.id)))) return true;
  }
  if (['char', 'bam', 'circ'].includes(first.suit)) {
    const v = first.value;
    // Pure chow
    const t2 = sorted.find(t => t.suit === first.suit && t.value === v + 1 && t.id !== first.id);
    if (t2) {
      const t3 = sorted.find(t => t.suit === first.suit && t.value === v + 2 && t.id !== first.id && t.id !== t2.id);
      if (t3) {
        const used = new Set([first.id, t2.id, t3.id]);
        if (checkSets(sorted.filter(t => !used.has(t.id)))) return true;
      }
    }
    // Mixed chow
    const others = ['char', 'bam', 'circ'].filter(s => s !== first.suit);
    for (const s2 of others) {
      for (const s3 of ['char', 'bam', 'circ'].filter(s => s !== first.suit && s !== s2)) {
        const tm2 = sorted.find(t => t.suit === s2 && t.value === v + 1);
        const tm3 = sorted.find(t => t.suit === s3 && t.value === v + 2);
        if (tm2 && tm3) {
          const used = new Set([first.id, tm2.id, tm3.id]);
          if (checkSets(sorted.filter(t => !used.has(t.id)))) return true;
        }
      }
    }
    // Crochet
    const ot = ['char', 'bam', 'circ'].filter(s => s !== first.suit);
    const tc1 = sorted.find(t => t.suit === ot[0] && t.value === v);
    const tc2 = sorted.find(t => t.suit === ot[1] && t.value === v);
    if (tc1 && tc2) {
      const used = new Set([first.id, tc1.id, tc2.id]);
      if (checkSets(sorted.filter(t => !used.has(t.id)))) return true;
    }
  }
  return false;
}
function cardConstraintsFor(G, player) {
  if (!G.southRoundEnabled || !G.southChosenCards) return {};
  const card = G.southChosenCards[player];
  return (card && card.constraints) ? card.constraints : {};
}
function southCardAllowsKong(card) {
  if (!card) return false;
  const constraints = card.constraints || {};
  if (constraints.noKong) return false;
  return /\bkongs?\b/i.test(card.description || '');
}

function canPung(G, player, disc) {
  if (!disc) return false;
  if (G.northWestRoundEnabled && NorthWestRules.isJokerTile(disc, G.northWestJokerNumber)) return false;
  const c = cardConstraintsFor(G, player);
  if (c.allFromWall || c.noPung || c.concealedPungs) return false;
  if (c.pungableTileKeys && !c.pungableTileKeys.includes(tileKey(disc))) return false;
  return G.hands[player].filter(t => tileKey(t) === tileKey(disc)).length >= 2;
}
function canClaimKong(G, player, disc) {
  if (!disc || !(G.southRoundEnabled || G.westRoundEnabled)) return false;
  if (G.northWestRoundEnabled && NorthWestRules.isJokerTile(disc, G.northWestJokerNumber)) return false;
  if (!G.westRoundEnabled) {
    const card = G.southChosenCards && G.southChosenCards[player];
    if (!southCardAllowsKong(card)) return false;
  }
  const c = cardConstraintsFor(G, player);
  if (c.allFromWall || c.noKong || c.concealedPungs) return false;
  if (c.pungableTileKeys && !c.pungableTileKeys.includes(tileKey(disc))) return false;
  return G.hands[player].filter(t => tileKey(t) === tileKey(disc)).length >= 3;
}
function getSelfKongKeys(G, player) {
  if (!(G.southRoundEnabled || G.westRoundEnabled)) return [];
  if (!G.westRoundEnabled) {
    const card = G.southChosenCards && G.southChosenCards[player];
    if (!southCardAllowsKong(card)) return [];
  }
  const c = cardConstraintsFor(G, player);
  if (c.allFromWall || c.noKong || c.concealedPungs) return [];
  const counts = keyCount(G.hands[player] || []);
  const keys = [...counts.entries()]
    .filter(([, count]) => count >= 4)
    .map(([key]) => key);
  if (G.northWestRoundEnabled) {
    const jokerKeys = new Set(['char', 'bam', 'circ'].map(suit => `${suit}-${G.northWestJokerNumber}`));
    keys.splice(0, keys.length, ...keys.filter(key => !jokerKeys.has(key)));
  }
  if (G.westRoundEnabled) {
    (G.displayed[player] || []).forEach(set => {
      if (Array.isArray(set) && set.length === 3 && set.every(t => tileKey(t) === tileKey(set[0]))) {
        const key = tileKey(set[0]);
        if (G.northWestRoundEnabled && ['char', 'bam', 'circ'].some(suit => key === `${suit}-${G.northWestJokerNumber}`)) return;
        if ((counts.get(key) || 0) >= 1 && !keys.includes(key)) keys.push(key);
      }
    });
  }
  return keys;
}
function canSelfKong(G, player, tileId = null) {
  if (!G || !player || G.currentPlayer !== player || G.humanPhase[player] !== 'discard') return false;
  const keys = getSelfKongKeys(G, player);
  if (keys.length === 0) return false;
  if (tileId == null) return true;
  const tile = (G.hands[player] || []).find(t => t.id === tileId);
  return !!(tile && keys.includes(tileKey(tile)));
}
function canChowFrom(G, player, disc, discBy) {
  if (G.westRoundEnabled) return false;
  const c = cardConstraintsFor(G, player);
  if (c.allFromWall) return false;
  const order = G.turnOrder;
  const myIdx = order.indexOf(player);
  const leftOf = order[(myIdx + order.length - 1) % order.length];
  if (leftOf !== discBy) return false;
  if (!['char', 'bam', 'circ'].includes(disc.suit)) return false;
  const v = disc.value;
  const has = val => G.hands[player].some(t => t.suit === disc.suit && t.value === val);
  return (has(v - 2) && has(v - 1)) || (has(v - 1) && has(v + 1)) || (has(v + 1) && has(v + 2));
}

const AMERICAN_CLAIM_SIZES = { pung: 3, kong: 4, quint: 5, sextet: 6 };
function americanNaturalClaimKey(t) {
  if (!t || isAmericanJoker(t)) return null;
  if (isBonus(t)) return 'flower';
  return tileKey(t);
}
function americanClaimTiles(G, player, disc, size) {
  const key = americanNaturalClaimKey(disc);
  if (!G?.americanRoundEnabled || !key || !size) return null;
  const hand = G.hands[player] || [];
  const naturals = hand.filter(t => americanNaturalClaimKey(t) === key);
  const jokers = hand.filter(isAmericanJoker);
  const needed = size - 1;
  if (needed < 2 || naturals.length + jokers.length < needed) return null;
  return [...naturals.slice(0, needed), ...jokers.slice(0, Math.max(0, needed - naturals.length))];
}
function canAmericanClaimSet(G, player, disc, kind) {
  const size = AMERICAN_CLAIM_SIZES[kind];
  return !!americanClaimTiles(G, player, disc, size);
}
function americanExchangeKey(t) {
  if (!t || isAmericanJoker(t)) return null;
  if (isBonus(t)) return 'flower';
  return tileKey(t);
}
function getAmericanJokerExchangeTarget(set) {
  if (!Array.isArray(set) || !set.some(isAmericanJoker)) return null;
  const keys = new Set(set.map(americanExchangeKey).filter(Boolean));
  return keys.size === 1 ? [...keys][0] : null;
}
function canAmericanJokerExchange(G, player, targetSeat, setIndex, jokerTileId, replacementTileId) {
  if (!G?.americanRoundEnabled || !player || G.currentPlayer !== player || G.humanPhase[player] !== 'discard' || !G.jokerExchangeAvailable?.[player]) return { ok: false, reason: 'Joker exchange is only available after you draw.' };
  if (!PLAYERS.includes(targetSeat) || !Number.isInteger(setIndex) || setIndex < 0) return { ok: false, reason: 'Choose an exposed joker.' };
  const set = G.displayed?.[targetSeat]?.[setIndex];
  if (!Array.isArray(set)) return { ok: false, reason: 'Choose an exposed joker.' };
  const joker = set.find(t => t.id === jokerTileId && isAmericanJoker(t));
  if (!joker) return { ok: false, reason: 'Choose an exposed joker.' };
  const replacement = (G.hands[player] || []).find(t => t.id === replacementTileId);
  if (!replacement || isAmericanJoker(replacement)) return { ok: false, reason: 'Choose a natural tile from your rack.' };
  const targetKey = getAmericanJokerExchangeTarget(set);
  if (!targetKey || americanExchangeKey(replacement) !== targetKey) return { ok: false, reason: 'That tile does not match this exposed joker.' };
  return { ok: true, set, joker, replacement };
}
function doAmericanJokerExchange(G, player, targetSeat, setIndex, jokerTileId, replacementTileId, room) {
  const check = canAmericanJokerExchange(G, player, targetSeat, setIndex, jokerTileId, replacementTileId);
  if (!check.ok) return check;
  const { set, joker, replacement } = check;
  const replaceIdx = (G.hands[player] || []).findIndex(t => t.id === replacement.id);
  const jokerIdx = set.findIndex(t => t.id === joker.id);
  if (replaceIdx === -1 || jokerIdx === -1) return { ok: false, reason: 'Joker exchange is no longer available.' };
  G.hands[player].splice(replaceIdx, 1);
  set[jokerIdx] = replacement;
  G.hands[player].push(joker);
  if (room) {
    bumpStat(G, player, 'jokerExchanges');
    sendGameLog(room, `${getPlayerLogName(room, player)} exchanged ${getTileName(replacement)} for an exposed joker`);
  }
  return { ok: true };
}

// ─── SET OPERATIONS ──────────────────────────────────────────────────────────
function removeLastDiscard(G, discBy, disc) {
  const di = G.globalDiscards.findIndex(t => t.id === disc.id);
  if (di !== -1) G.globalDiscards.splice(di, 1);
}
function canBuyTile(G, seat) {
  if (!G || !seat || !G.southRoundEnabled) return false;
  if (G.gameOver || G.declaringMahjong) return false;
  if (G.currentPlayer !== seat || G.humanPhase[seat] !== 'draw') return false;
  return !!(G.lastDiscard && G.lastDiscardPlayer && G.lastDiscardPlayer !== seat);
}
function drawSouthReplacementTile(G, player, room) {
  if (wallLeft(G) <= 0) {
    if (room) endDraw(room);
    return null;
  }

  let t = drawWall(G);
  if (!t) {
    if (room) endDraw(room);
    return null;
  }

  while (t && isBonus(t)) {
    if (G.americanRoundEnabled) break;
    G.bonus[player].push(t);
    if (room && !G.westRoundEnabled) sendGameLog(room, `${getPlayerLogName(room, player)} revealed ${getTileName(t)}`);
    t = drawFlowerWall(G) || drawWall(G);
  }
  if (!t) {
    if (room) endDraw(room);
    return null;
  }
  G.hands[player].push(t);
  bumpStat(G, player, 'draws');
  G.hands[player].sort(tileSort);
  if (room) sendGameLog(room, `${getPlayerLogName(room, player)} picked a replacement tile`);
  return t;
}
function doPung(G, player, disc, discBy, room) {
  const k = tileKey(disc);
  const matching = G.hands[player].filter(t => tileKey(t) === k).slice(0, 2);
  G.hands[player] = G.hands[player].filter(t => !matching.map(m => m.id).includes(t.id));
  G.displayed[player].push([...matching, disc].sort(tileSort));
  removeLastDiscard(G, discBy, disc);
  
  if (room) {
    bumpStat(G, player, 'pungs');
    noteClaimFromStat(G, player, discBy);
    sendGameLog(room, `${getPlayerLogName(room, player)} punged ${getTileName(disc)}`);
  }

  G.currentPlayer = player;
  G.lastDiscard = null;
}
function doClaimKong(G, player, disc, discBy, room) {
  const k = tileKey(disc);
  const matching = G.hands[player].filter(t => tileKey(t) === k).slice(0, 3);
  G.hands[player] = G.hands[player].filter(t => !matching.some(m => m.id === t.id));
  G.displayed[player].push([...matching, disc].sort(tileSort));
  removeLastDiscard(G, discBy, disc);

  if (room) {
    bumpStat(G, player, 'kongs');
    bumpStat(G, player, 'claimKongs');
    bumpStat(G, player, 'exposedKongs');
    noteClaimFromStat(G, player, discBy);
    sendGameLog(room, `${getPlayerLogName(room, player)} konged ${getTileName(disc)}`);
  }

  G.currentPlayer = player;
  G.lastDiscard = null;
  G.lastDiscardPlayer = null;
}
function doSelfKong(G, player, kongKey, room) {
  if (G.westRoundEnabled) {
    const exposedPungIdx = (G.displayed[player] || []).findIndex(set =>
      Array.isArray(set) && set.length === 3 && set.every(t => tileKey(t) === kongKey)
    );
    if (exposedPungIdx !== -1) {
      const tile = G.hands[player].find(t => tileKey(t) === kongKey);
      if (!tile) return false;
      G.hands[player] = G.hands[player].filter(t => t.id !== tile.id);
      G.displayed[player][exposedPungIdx] = [...G.displayed[player][exposedPungIdx], tile].sort(tileSort);
      if (room) sendGameLog(room, `${getPlayerLogName(room, player)} upgraded a pung to kong`);
      bumpStat(G, player, 'kongs');
      bumpStat(G, player, 'selfKongs');
      bumpStat(G, player, 'exposedKongs');
      G.currentPlayer = player;
      G.lastDiscard = null;
      G.lastDiscardPlayer = null;
      return true;
    }
  }
  const matching = G.hands[player].filter(t => tileKey(t) === kongKey).slice(0, 4);
  if (matching.length < 4) return false;
  G.hands[player] = G.hands[player].filter(t => !matching.some(m => m.id === t.id));
  if (G.westRoundEnabled) {
    G.concealedKongs[player].push([...matching].sort(tileSort));
    bumpStat(G, player, 'concealedKongs');
  } else {
    G.displayed[player].push([...matching].sort(tileSort));
    bumpStat(G, player, 'exposedKongs');
  }

  if (room) {
    bumpStat(G, player, 'kongs');
    bumpStat(G, player, 'selfKongs');
    sendGameLog(room, `${getPlayerLogName(room, player)} came up with a kong`);
  }

  G.currentPlayer = player;
  G.lastDiscard = null;
  G.lastDiscardPlayer = null;
  return true;
}
function doChow(G, player, disc, discBy, requestedCombo, room) {
  const v = disc.value, s = disc.suit;
  const allCombos = [[v - 2, v - 1, v], [v - 1, v, v + 1], [v, v + 1, v + 2]];
  // If a specific combo was requested, try it first; fall back to auto-pick
  const combos = requestedCombo
    ? [requestedCombo, ...allCombos.filter(c => c.join() !== requestedCombo.join())]
    : allCombos;
  for (const combo of combos) {
    const handTiles = combo.filter(val => val !== v)
      .map(val => G.hands[player].find(t => t.suit === s && t.value === val));
    if (handTiles.every(Boolean)) {
      G.hands[player] = G.hands[player].filter(t => !handTiles.map(a => a.id).includes(t.id));
      G.displayed[player].push([...handTiles, disc].sort(tileSort));
      removeLastDiscard(G, discBy, disc);

      if (room) {
        bumpStat(G, player, 'chows');
        noteClaimFromStat(G, player, discBy);
        sendGameLog(room, `${getPlayerLogName(room, player)} chowed`);
      }

      G.currentPlayer = player;
      G.lastDiscard = null;
      G.lastDiscardPlayer = null;
      return true;
    }
  }
  return false;
}
function doAmericanClaimSet(G, player, disc, discBy, kind, room) {
  const size = AMERICAN_CLAIM_SIZES[kind];
  const matching = americanClaimTiles(G, player, disc, size);
  if (!matching) return false;

  G.hands[player] = G.hands[player].filter(t => !matching.some(m => m.id === t.id));
  G.displayed[player].push([...matching, disc].sort(tileSort));
  removeLastDiscard(G, discBy, disc);

  if (room) {
    const statKey = kind === 'sextet' ? 'sextets' : `${kind}s`;
    bumpStat(G, player, statKey);
    if (kind === 'kong') {
      bumpStat(G, player, 'claimKongs');
      bumpStat(G, player, 'exposedKongs');
    }
    noteClaimFromStat(G, player, discBy);
    sendGameLog(room, `${getPlayerLogName(room, player)} claimed a ${kind} of ${getTileName(disc)}`);
  }

  G.currentPlayer = player;
  G.lastDiscard = null;
  G.lastDiscardPlayer = null;
  return true;
}

// ─── SLOT VALIDATION ─────────────────────────────────────────────────────────
function validateSlot(tiles, type) {
  if (type === 'pair') {
    if (tiles.length !== 2) return false;
    return tileKey(tiles[0]) === tileKey(tiles[1]);
  }
  if (tiles.length !== 3) return false;
  if (tiles.every(t => tileKey(t) === tileKey(tiles[0]))) return true;
  const suits = tiles.map(t => t.suit);
  const vals = tiles.map(t => t.value);
  if (!suits.every(s => ['char', 'bam', 'circ'].includes(s))) return false;
  const sv = [...vals].sort((a, b) => a - b);
  if (suits.every(s => s === suits[0]) && sv[1] === sv[0] + 1 && sv[2] === sv[0] + 2) return true;
  const sorted = [...tiles].sort((a, b) => a.value - b.value);
  const allDiff = new Set(suits).size === 3;
  if (allDiff && sorted[1].value === sorted[0].value + 1 && sorted[2].value === sorted[0].value + 2) return true;
  if (allDiff && vals.every(v => v === vals[0])) return true;
  return false;
}
function hasCrochet(sets) {
  return sets.some(tiles => {
    if (tiles.length !== 3) return false;
    const suits = tiles.map(t => t.suit);
    const vals = tiles.map(t => t.value);
    return suits.every(s => ['char', 'bam', 'circ'].includes(s))
      && new Set(suits).size === 3
      && vals.every(v => v === vals[0]);
  });
}

// ─── PASSPORT ────────────────────────────────────────────────────────────────

const PASSPORT_KEYS = [
  'three_pungs_diff_suits','three_pungs_same_suit',
  'three_chows_diff_suits','three_chows_same_suit',
  'three_crochets','three_mixed_chows',
  'three_pairs_same_suit','three_pairs_diff_suits','three_knits_same_two_suits',
  'honour_pung_honour_pair','news_plus_wind','grw_honour_pair','crochet_knit',
];

const INACTIVE_PASSPORT_KEYS = new Set([
  'three_pungs_diff_suits',
  'three_pungs_same_suit',
  'three_crochets',
  'crochet_knit',
]);

const ACTIVE_PASSPORT_KEYS = PASSPORT_KEYS.filter(key => !INACTIVE_PASSPORT_KEYS.has(key));

// Port of findSetsArr/findWinArrangement from engine.js for server-side passport checking
function _findSetsArr(tiles) {
  if (tiles.length === 0) return [];
  if (tiles.length % 3 !== 0) return null;
  const sorted = [...tiles].sort(tileSort);
  const first = sorted[0];
  const k = tileKey(first);
  const sameK = sorted.filter(t => tileKey(t) === k);
  if (sameK.length >= 3) {
    const pung = sameK.slice(0, 3);
    const used = new Set(pung.map(t => t.id));
    const rest = _findSetsArr(sorted.filter(t => !used.has(t.id)));
    if (rest !== null) return [pung, ...rest];
  }
  if (['char', 'bam', 'circ'].includes(first.suit)) {
    const v = first.value;
    const t2 = sorted.find(t => t.suit === first.suit && t.value === v + 1 && t.id !== first.id);
    if (t2) {
      const t3 = sorted.find(t => t.suit === first.suit && t.value === v + 2 && t.id !== first.id && t.id !== t2.id);
      if (t3) {
        const chow = [first, t2, t3];
        const used = new Set(chow.map(t => t.id));
        const rest = _findSetsArr(sorted.filter(t => !used.has(t.id)));
        if (rest !== null) return [chow, ...rest];
      }
    }
    const others = ['char', 'bam', 'circ'].filter(s => s !== first.suit);
    for (const s2 of others) {
      for (const s3 of ['char', 'bam', 'circ'].filter(s => s !== first.suit && s !== s2)) {
        const tm2 = sorted.find(t => t.suit === s2 && t.value === v + 1);
        const tm3 = sorted.find(t => t.suit === s3 && t.value === v + 2);
        if (tm2 && tm3) {
          const chow = [first, tm2, tm3];
          const used = new Set(chow.map(t => t.id));
          const rest = _findSetsArr(sorted.filter(t => !used.has(t.id)));
          if (rest !== null) return [chow, ...rest];
        }
      }
    }
    const ot = ['char', 'bam', 'circ'].filter(s => s !== first.suit);
    const tc1 = sorted.find(t => t.suit === ot[0] && t.value === v);
    const tc2 = sorted.find(t => t.suit === ot[1] && t.value === v);
    if (tc1 && tc2) {
      const croc = [first, tc1, tc2];
      const used = new Set(croc.map(t => t.id));
      const rest = _findSetsArr(sorted.filter(t => !used.has(t.id)));
      if (rest !== null) return [croc, ...rest];
    }
  }
  return null;
}

function _isSetPung(set) {
  return set.length === 3 && tileKey(set[0]) === tileKey(set[1]) && tileKey(set[1]) === tileKey(set[2]);
}
function _isSetPureChow(set) {
  if (set.length !== 3) return false;
  if (!set.every(t => ['char','bam','circ'].includes(t.suit))) return false;
  if (!set.every(t => t.suit === set[0].suit)) return false;
  const sv = [...set.map(t => t.value)].sort((a, b) => a - b);
  return sv[1] === sv[0] + 1 && sv[2] === sv[0] + 2;
}
function _isSetMixedChow(set) {
  if (set.length !== 3) return false;
  if (!set.every(t => ['char','bam','circ'].includes(t.suit))) return false;
  const suits = set.map(t => t.suit);
  if (new Set(suits).size !== 3) return false;
  const sv = [...set.map(t => t.value)].sort((a, b) => a - b);
  return sv[1] === sv[0] + 1 && sv[2] === sv[0] + 2;
}
function _isSetCrochet(set) {
  if (set.length !== 3) return false;
  if (!set.every(t => ['char','bam','circ'].includes(t.suit))) return false;
  const suits = set.map(t => t.suit);
  const vals = set.map(t => t.value);
  return new Set(suits).size === 3 && vals.every(v => v === vals[0]);
}
function _isHonour(t) { return t.suit === 'wind' || t.suit === 'dragon'; }

// Check if a winning arrangement (allSets = 4 set arrays, pairSlot = 2-tile array)
// satisfies the given passport type.
function checkPassportFromArrangement(allSets, pairSlot, passportType) {
  if (INACTIVE_PASSPORT_KEYS.has(passportType)) return false;

  const NS = ['char', 'bam', 'circ'];
  const allTiles = [...allSets.flat(), ...pairSlot];

  switch (passportType) {
    case 'three_pungs_diff_suits': {
      const suits = allSets.filter(_isSetPung).map(s => s[0].suit).filter(s => NS.includes(s));
      return new Set(suits).size >= 3;
    }
    case 'three_pungs_same_suit': {
      return NS.some(suit => allSets.filter(s => _isSetPung(s) && s[0].suit === suit).length >= 3);
    }
    case 'three_chows_diff_suits': {
      const suits = allSets.filter(_isSetPureChow).map(s => s[0].suit);
      return new Set(suits).size >= 3;
    }
    case 'three_chows_same_suit': {
      return NS.some(suit => allSets.filter(s => _isSetPureChow(s) && s[0].suit === suit).length >= 3);
    }
    case 'three_crochets': {
      return allSets.filter(_isSetCrochet).length >= 3;
    }
    case 'three_mixed_chows': {
      return allSets.filter(_isSetMixedChow).length >= 3;
    }
    case 'three_pairs_same_suit': {
      return NS.some(suit => {
        const counts = {};
        allTiles.filter(t => t.suit === suit).forEach(t => { counts[t.value] = (counts[t.value] || 0) + 1; });
        return Object.values(counts).filter(c => c >= 2).length >= 3;
      });
    }
    case 'three_pairs_diff_suits': {
      const suitsWithPair = NS.filter(suit => {
        const counts = {};
        allTiles.filter(t => t.suit === suit).forEach(t => { counts[t.value] = (counts[t.value] || 0) + 1; });
        return Object.values(counts).some(c => c >= 2);
      });
      return suitsWithPair.length >= 3;
    }
    case 'three_knits_same_two_suits': {
      if (!allSets.some(_isSetCrochet)) return false;
      for (let si = 0; si < NS.length; si++) {
        for (let sj = si + 1; sj < NS.length; sj++) {
          let knitCount = 0;
          for (let v = 1; v <= 9; v++) {
            if (allTiles.some(t => t.suit === NS[si] && t.value === v) &&
                allTiles.some(t => t.suit === NS[sj] && t.value === v)) knitCount++;
          }
          if (knitCount >= 3) return true;
        }
      }
      return false;
    }
    case 'honour_pung_honour_pair': {
      return allSets.some(s => _isSetPung(s) && _isHonour(s[0]))
          && pairSlot.length === 2 && _isHonour(pairSlot[0]);
    }
    case 'news_plus_wind': {
      const windTiles = allTiles.filter(t => t.suit === 'wind');
      const dirs = new Set(windTiles.map(t => t.value));
      return dirs.has('N') && dirs.has('E') && dirs.has('W') && dirs.has('S') && windTiles.length >= 5;
    }
    case 'grw_honour_pair': {
      const dragTypes = new Set(allTiles.filter(t => t.suit === 'dragon').map(t => t.value));
      return dragTypes.has('green') && dragTypes.has('red') && dragTypes.has('white')
          && pairSlot.length === 2 && _isHonour(pairSlot[0]);
    }
    case 'crochet_knit': {
      if (!allSets.some(_isSetCrochet)) return false;
      if (pairSlot.length !== 2) return false;
      const [a, b] = pairSlot;
      return NS.includes(a.suit) && NS.includes(b.suit) && a.suit !== b.suit && a.value === b.value;
    }
    default: return true;
  }
}

// Check if ANY passport is satisfied for a given winning arrangement (used by bots).
function anyPassportSatisfied(allSets, pairSlot) {
  return ACTIVE_PASSPORT_KEYS.some(key => checkPassportFromArrangement(allSets, pairSlot, key));
}

function determinePassportGeom(claim) {
  if (INACTIVE_PASSPORT_KEYS.has(claim)) return null;
  const cat9 = ['three_chows_diff_suits', 'three_chows_same_suit', 'three_mixed_chows'];
  const cat6 = ['three_pairs_same_suit', 'three_pairs_diff_suits', 'three_knits_same_two_suits'];
  const cat5 = ['honour_pung_honour_pair', 'grw_honour_pair'];

  if (claim === 'news_plus_wind') return [4, 1, 3, 3, 3]; // 4-tile NEWS slot + 1 extra wind
  if (cat9.includes(claim)) return [3, 3, 3, 3, 2];
  if (cat6.includes(claim)) return [2, 2, 2, 3, 3, 2];
  if (cat5.includes(claim)) return [3, 2, 3, 3, 3];
  return [3, 3, 3, 3, 2]; // default fallback
}

function passportDeclGeom(claim) {
  if (INACTIVE_PASSPORT_KEYS.has(claim)) return null;
  const cat9 = ['three_chows_diff_suits', 'three_chows_same_suit', 'three_mixed_chows'];
  const cat6 = ['three_pairs_same_suit', 'three_pairs_diff_suits', 'three_knits_same_two_suits'];
  const cat5 = ['honour_pung_honour_pair', 'grw_honour_pair'];
  if (claim === 'news_plus_wind') return { passport: [4, 1], remaining: [3, 3, 3] }; // NEWS (4) + extra wind (1)
  if (cat9.includes(claim)) return { passport: [3, 3, 3], remaining: [3, 2] };
  if (cat6.includes(claim)) return { passport: [2, 2, 2], remaining: [3, 3, 2] };
  if (cat5.includes(claim)) return { passport: [3, 2], remaining: [3, 3, 3] };
  return null;
}

function _isNumbered(t) {
  return ['char', 'bam', 'circ'].includes(t.suit);
}

function _isIdenticalPair(slot) {
  return slot.length === 2 && tileKey(slot[0]) === tileKey(slot[1]);
}

function _isKnitPair(slot) {
  return slot.length === 2
    && slot.every(_isNumbered)
    && slot[0].suit !== slot[1].suit
    && slot[0].value === slot[1].value;
}

function _sameIdSet(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  const ids = new Set(a.map(t => t.id));
  return b.every(t => ids.has(t.id));
}

function displayedSetsKeptWhole(displayed, slots) {
  return displayed.every(set => slots.some(slot => _sameIdSet(set, slot)));
}

function pairOrKnitOk(pairSlot, allSets) {
  if (validateSlot(pairSlot, 'pair')) return true;
  return pairSlot.length === 2 && hasCrochet(allSets) && _isKnitPair(pairSlot);
}

function validatePassportClaimSlots(passportSlots, remainingSlots, passportClaim) {
  const geom = passportDeclGeom(passportClaim);
  if (!geom) return { ok: false, reason: 'Unknown passport combination.' };
  if (!Array.isArray(passportSlots) || !Array.isArray(remainingSlots)) {
    return { ok: false, reason: 'Passport arrangement was not submitted.' };
  }
  if (passportSlots.length !== geom.passport.length || remainingSlots.length !== geom.remaining.length) {
    return { ok: false, reason: 'Arrangement structure does not match the passport format.' };
  }
  if (passportSlots.some((s, i) => !Array.isArray(s) || s.length !== geom.passport[i])
      || remainingSlots.some((s, i) => !Array.isArray(s) || s.length !== geom.remaining[i])) {
    return { ok: false, reason: 'Arrangement structure does not match the passport format.' };
  }

  const allThreeTileSets = [...passportSlots, ...remainingSlots].filter(s => s.length === 3);
  const remainingSets = remainingSlots.filter(s => s.length === 3);
  const remainingPair = remainingSlots.find(s => s.length === 2);
  const passportPair = passportSlots.find(s => s.length === 2);

  if (!remainingSets.every(s => validateSlot(s, 'set'))) {
    return { ok: false, reason: 'One of the remaining sets is not a valid set.' };
  }
  if (
    remainingPair
    && passportClaim !== 'three_knits_same_two_suits'
    && !pairOrKnitOk(remainingPair, allThreeTileSets)
  ) {
    return { ok: false, reason: 'The remaining pair is not valid.' };
  }

  switch (passportClaim) {
    case 'three_pungs_diff_suits': {
      if (!passportSlots.every(_isSetPung)) return { ok: false, reason: 'Passport requires three pungs.' };
      const suits = passportSlots.map(s => s[0].suit).filter(_ => ['char','bam','circ'].includes(_));
      return { ok: new Set(suits).size === 3, reason: 'Passport requires pungs in three different suits.' };
    }
    case 'three_pungs_same_suit':
      return { ok: passportSlots.every(_isSetPung) && passportSlots.every(s => _isNumbered(s[0]) && s[0].suit === passportSlots[0][0].suit), reason: 'Passport requires three pungs in one suit.' };
    case 'three_chows_diff_suits': {
      if (!passportSlots.every(_isSetPureChow)) return { ok: false, reason: 'Passport requires three chows.' };
      return { ok: new Set(passportSlots.map(s => s[0].suit)).size === 3, reason: 'Passport requires chows in three different suits.' };
    }
    case 'three_chows_same_suit':
      return { ok: passportSlots.every(_isSetPureChow) && passportSlots.every(s => s[0].suit === passportSlots[0][0].suit), reason: 'Passport requires three chows in one suit.' };
    case 'three_crochets':
      return { ok: passportSlots.every(_isSetCrochet), reason: 'Passport requires three crochets.' };
    case 'three_mixed_chows':
      return { ok: passportSlots.every(_isSetMixedChow), reason: 'Passport requires three mixed chows.' };
    case 'three_pairs_same_suit':
      return { ok: passportSlots.every(_isIdenticalPair) && passportSlots.every(s => _isNumbered(s[0]) && s[0].suit === passportSlots[0][0].suit), reason: 'Passport requires three pairs in one suit.' };
    case 'three_pairs_diff_suits':
      return { ok: passportSlots.every(_isIdenticalPair) && passportSlots.every(s => _isNumbered(s[0])) && new Set(passportSlots.map(s => s[0].suit)).size === 3, reason: 'Passport requires one pair in each numbered suit.' };
    case 'three_knits_same_two_suits': {
      if (!passportSlots.every(_isKnitPair)) return { ok: false, reason: 'Passport requires three knit pairs.' };
      const suitKeys = passportSlots.map(s => s.map(t => t.suit).sort().join('-'));
      
      if (!suitKeys.every(k => k === suitKeys[0])) {
        return { ok: false, reason: 'All knits must use the same two suits.' };
      }
      
      const passportSuitKey = suitKeys[0];
      
      // If there's a remaining pair, it can be either an identical pair or a knit pair using the same suits
      if (remainingPair && !_isIdenticalPair(remainingPair)) {
        if (!_isKnitPair(remainingPair)) {
          return { ok: false, reason: 'The remaining pair must be either an identical pair or a knit pair.' };
        }
        // Check if the knit pair uses the same suits as the passport
        const remainingSuitKey = remainingPair.map(t => t.suit).sort().join('-');
        if (remainingSuitKey !== passportSuitKey) {
          return { ok: false, reason: 'The remaining knit pair must use the same two suits as the passport knits.' };
        }
      }
      
      return { ok: true };
    }
    case 'honour_pung_honour_pair':
      return { ok: _isSetPung(passportSlots[0]) && _isHonour(passportSlots[0][0]) && _isIdenticalPair(passportPair) && _isHonour(passportPair[0]), reason: 'Passport requires an honour pung and honour pair.' };
    case 'news_plus_wind': {
      const winds = passportSlots.flat().filter(t => t.suit === 'wind');
      const dirs = new Set(winds.map(t => t.value));
      return { ok: winds.length === 5 && dirs.has('N') && dirs.has('E') && dirs.has('W') && dirs.has('S'), reason: 'Passport requires NEWS plus one extra wind.' };
    }
    case 'grw_honour_pair': {
      const dragons = new Set(passportSlots.flat().filter(t => t.suit === 'dragon').map(t => t.value));
      return { ok: dragons.has('green') && dragons.has('red') && dragons.has('white') && _isIdenticalPair(passportPair) && _isHonour(passportPair[0]), reason: 'Passport requires green, red, white and an honour pair.' };
    }
    case 'crochet_knit':
      return { ok: _isSetCrochet(passportSlots[0]) && _isKnitPair(passportPair), reason: 'Passport requires a crochet and a knit pair.' };
    default:
      return { ok: false, reason: 'Unknown passport combination.' };
  }
}

function validatePassportOnlySlots(passportSlots, passportClaim) {
  const geom = passportDeclGeom(passportClaim);
  if (!geom) return { ok: false, reason: 'Unknown passport combination.' };
  if (!Array.isArray(passportSlots)) {
    return { ok: false, reason: 'Passport arrangement was not submitted.' };
  }
  if (passportSlots.length !== geom.passport.length) {
    return { ok: false, reason: 'Arrangement structure does not match the passport format.' };
  }
  if (passportSlots.some((s, i) => !Array.isArray(s) || s.length !== geom.passport[i])) {
    return { ok: false, reason: 'Arrangement structure does not match the passport format.' };
  }

  const passportPair = passportSlots.find(s => s.length === 2);
  switch (passportClaim) {
    case 'three_pungs_diff_suits': {
      if (!passportSlots.every(_isSetPung)) return { ok: false, reason: 'Passport requires three pungs.' };
      const suits = passportSlots.map(s => s[0].suit).filter(_ => ['char','bam','circ'].includes(_));
      return { ok: new Set(suits).size === 3, reason: 'Passport requires pungs in three different suits.' };
    }
    case 'three_pungs_same_suit':
      return { ok: passportSlots.every(_isSetPung) && passportSlots.every(s => _isNumbered(s[0]) && s[0].suit === passportSlots[0][0].suit), reason: 'Passport requires three pungs in one suit.' };
    case 'three_chows_diff_suits': {
      if (!passportSlots.every(_isSetPureChow)) return { ok: false, reason: 'Passport requires three chows.' };
      return { ok: new Set(passportSlots.map(s => s[0].suit)).size === 3, reason: 'Passport requires chows in three different suits.' };
    }
    case 'three_chows_same_suit':
      return { ok: passportSlots.every(_isSetPureChow) && passportSlots.every(s => s[0].suit === passportSlots[0][0].suit), reason: 'Passport requires three chows in one suit.' };
    case 'three_crochets':
      return { ok: passportSlots.every(_isSetCrochet), reason: 'Passport requires three crochets.' };
    case 'three_mixed_chows':
      return { ok: passportSlots.every(_isSetMixedChow), reason: 'Passport requires three mixed chows.' };
    case 'three_pairs_same_suit':
      return { ok: passportSlots.every(_isIdenticalPair) && passportSlots.every(s => _isNumbered(s[0]) && s[0].suit === passportSlots[0][0].suit), reason: 'Passport requires three pairs in one suit.' };
    case 'three_pairs_diff_suits':
      return { ok: passportSlots.every(_isIdenticalPair) && passportSlots.every(s => _isNumbered(s[0])) && new Set(passportSlots.map(s => s[0].suit)).size === 3, reason: 'Passport requires one pair in each numbered suit.' };
    case 'three_knits_same_two_suits': {
      if (!passportSlots.every(_isKnitPair)) return { ok: false, reason: 'Passport requires three knit pairs.' };
      const suitKeys = passportSlots.map(s => s.map(t => t.suit).sort().join('-'));
      return { ok: suitKeys.every(k => k === suitKeys[0]), reason: 'All knits must use the same two suits.' };
    }
    case 'honour_pung_honour_pair':
      return { ok: _isSetPung(passportSlots[0]) && _isHonour(passportSlots[0][0]) && _isIdenticalPair(passportPair) && _isHonour(passportPair[0]), reason: 'Passport requires an honour pung and honour pair.' };
    case 'news_plus_wind': {
      const winds = passportSlots.flat().filter(t => t.suit === 'wind');
      const dirs = new Set(winds.map(t => t.value));
      return { ok: winds.length === 5 && dirs.has('N') && dirs.has('E') && dirs.has('W') && dirs.has('S'), reason: 'Passport requires NEWS plus one extra wind.' };
    }
    case 'grw_honour_pair': {
      const dragons = new Set(passportSlots.flat().filter(t => t.suit === 'dragon').map(t => t.value));
      return { ok: dragons.has('green') && dragons.has('red') && dragons.has('white') && _isIdenticalPair(passportPair) && _isHonour(passportPair[0]), reason: 'Passport requires green, red, white and an honour pair.' };
    }
    case 'crochet_knit':
      return { ok: _isSetCrochet(passportSlots[0]) && _isKnitPair(passportPair), reason: 'Passport requires a crochet and a knit pair.' };
    default:
      return { ok: false, reason: 'Unknown passport combination.' };
  }
}

function passportTileCount(claim) {
  const geom = passportDeclGeom(claim);
  return geom ? geom.passport.reduce((sum, size) => sum + size, 0) : 0;
}

function validateNorthEastSlots(northClaims, northPassportSlots, northRemainderSlot) {
  if (!Array.isArray(northClaims) || northClaims.length !== 2 || !northClaims.every(c => ACTIVE_PASSPORT_KEYS.includes(c))) {
    return { ok: false, reason: 'North Round requires two passport combinations.' };
  }
  if (!Array.isArray(northPassportSlots) || northPassportSlots.length !== 2) {
    return { ok: false, reason: 'North Round passport tiles were not submitted.' };
  }

  for (let i = 0; i < 2; i++) {
    const result = validatePassportOnlySlots(northPassportSlots[i], northClaims[i]);
    if (!result.ok) return { ok: false, reason: `Passport ${i + 1}: ${result.reason || 'Invalid passport.'}` };
  }

  const counts = northClaims.map(passportTileCount).sort((a, b) => b - a);
  const remainder = Array.isArray(northRemainderSlot) ? northRemainderSlot : [];
  const hasKnitPassport = northClaims.includes('three_knits_same_two_suits');

  if (counts[0] === 9 && counts[1] === 5) {
    return { ok: remainder.length === 0, reason: 'A 9-card + 5-card North hand uses all 14 tiles.' };
  }
  if (counts[0] === 6 && counts[1] === 6) {
    const ok = remainder.length === 2 && (_isIdenticalPair(remainder) || (hasKnitPassport && _isKnitPair(remainder)));
    return { ok, reason: 'Two 6-card passports need a pair, or a knit if one passport is Three Knits.' };
  }
  if (counts[0] === 6 && counts[1] === 5) {
    return { ok: remainder.length === 3 && validateSlot(remainder, 'set'), reason: 'A 6-card + 5-card North hand needs one valid 3-tile set.' };
  }
  return { ok: false, reason: 'North Round requires 9+5, 6+6+2, or 6+5+3.' };
}

function combinationsOf(tiles, n) {
  const out = [];
  function walk(start, combo) {
    if (combo.length === n) {
      out.push(combo);
      return;
    }
    for (let i = start; i <= tiles.length - (n - combo.length); i++) {
      combo.push(tiles[i]);
      walk(i + 1, combo);
      combo.pop();
    }
  }
  walk(0, []);
  return out;
}

function withoutTileIds(tiles, used) {
  const ids = new Set(used.map(t => t.id));
  return tiles.filter(t => !ids.has(t.id));
}

function passportCandidateOk(slot, claim, idx) {
  switch (claim) {
    case 'three_pungs_diff_suits':
    case 'three_pungs_same_suit':
      return _isSetPung(slot) && _isNumbered(slot[0]);
    case 'three_chows_diff_suits':
    case 'three_chows_same_suit':
      return _isSetPureChow(slot);
    case 'three_crochets':
      return _isSetCrochet(slot);
    case 'three_mixed_chows':
      return _isSetMixedChow(slot);
    case 'three_pairs_same_suit':
    case 'three_pairs_diff_suits':
      return _isIdenticalPair(slot) && _isNumbered(slot[0]);
    case 'three_knits_same_two_suits':
      return _isKnitPair(slot);
    case 'honour_pung_honour_pair':
      return idx === 0
        ? _isSetPung(slot) && _isHonour(slot[0])
        : _isIdenticalPair(slot) && _isHonour(slot[0]);
    case 'news_plus_wind':
      return slot.every(t => t.suit === 'wind');
    case 'grw_honour_pair':
      return idx === 0
        ? slot.length === 3 && slot.every(t => t.suit === 'dragon')
        : _isIdenticalPair(slot) && _isHonour(slot[0]);
    case 'crochet_knit':
      return idx === 0 ? _isSetCrochet(slot) : _isKnitPair(slot);
    default:
      return false;
  }
}

function remainingCandidateOk(slot) {
  if (slot.length === 3) return validateSlot(slot, 'set');
  if (slot.length === 2) return _isIdenticalPair(slot) || _isKnitPair(slot);
  return false;
}

function canArrangePassportWin(tiles, claim) {
  const geom = passportDeclGeom(claim);
  if (!geom) return false;
  const sizes = [...geom.passport, ...geom.remaining];

  function walk(remainingTiles, slotIdx, built) {
    if (slotIdx === sizes.length) {
      const passportSlots = built.slice(0, geom.passport.length);
      const remainingSlots = built.slice(geom.passport.length);
      return validatePassportClaimSlots(passportSlots, remainingSlots, claim).ok;
    }

    const size = sizes[slotIdx];
    const isPassportSlot = slotIdx < geom.passport.length;
    const passportIdx = slotIdx;
    const candidates = combinationsOf(remainingTiles, size);
    for (const candidate of candidates) {
      const ok = isPassportSlot
        ? passportCandidateOk(candidate, claim, passportIdx)
        : remainingCandidateOk(candidate);
      if (!ok) continue;
      if (walk(withoutTileIds(remainingTiles, candidate), slotIdx + 1, [...built, candidate])) {
        return true;
      }
    }
    return false;
  }

  return walk(tiles, 0, []);
}

const BOT_PASSPORT_DRAW_TYPES = (() => {
  const types = [];
  ['char', 'bam', 'circ'].forEach(suit => {
    for (let value = 1; value <= 9; value++) types.push({ suit, value });
  });
  ['E', 'S', 'W', 'N'].forEach(value => types.push({ suit: 'wind', value }));
  ['green', 'red', 'white'].forEach(value => types.push({ suit: 'dragon', value }));
  return types;
})();
const BOT_PASSPORT_DRAW_TYPE_BY_KEY = new Map(
  BOT_PASSPORT_DRAW_TYPES.map(tile => [tileKey(tile), tile])
);

const _passportStateWinCache = new Map();
const _passportCanWinCache = new Map();
const _passportDisplayedFitCache = new Map();
const _passportDiscardScoreCache = new Map();
const _passportDiscardPlanCache = new Map();
const _passportPungDecisionCache = new Map();
const _passportChowChoiceCache = new Map();
const _americanDiscardPlanCache = new Map();
const _northCanWinCache = new Map();
const PASSPORT_BOT_OUT_CANDIDATE_LIMIT = 12;
const PASSPORT_BOT_OUT_COUNT_LIMIT = 4;

function cacheSetWithLimit(map, key, value, limit = 5000) {
  if (map.size >= limit) map.clear();
  map.set(key, value);
}

function passportStateCacheKey(handTiles, displayedMelds, claim) {
  const handKey = [...handTiles]
    .map(tileKey)
    .sort()
    .join(',');
  const displayedKey = [...(displayedMelds || [])]
    .map(set => set.map(tileKey).sort().join('/'))
    .sort()
    .join('|');
  return `${claim}::${handKey}::${displayedKey}`;
}

function passportBotCacheKey(handTiles, displayedMelds = []) {
  const handKey = [...handTiles]
    .map(tileKey)
    .sort()
    .join(',');
  const displayedKey = [...(displayedMelds || [])]
    .map(set => set.map(tileKey).sort().join('/'))
    .sort()
    .join('|');
  return `${handKey}::${displayedKey}`;
}

function tileMultisetCacheKey(tiles) {
  return [...(tiles || [])]
    .map(tileKey)
    .sort()
    .join(',');
}

function displayedMeldsCacheKey(displayedMelds = []) {
  return [...(displayedMelds || [])]
    .map(set => set.map(tileKey).sort().join('/'))
    .sort()
    .join('|');
}

function canArrangePassportStateWin(handTiles, displayedMelds, claim) {
  const geom = passportDeclGeom(claim);
  if (!geom) return false;

  const cacheKey = passportStateCacheKey(handTiles, displayedMelds, claim);
  if (_passportStateWinCache.has(cacheKey)) return _passportStateWinCache.get(cacheKey);

  const passportUsed = new Array(geom.passport.length).fill(false);
  const remainingUsed = new Array(geom.remaining.length).fill(false);
  const fillMemo = new Map();
  const assignMemo = new Set();

  function fillSlots(remainingTiles) {
    const memoKey = `${tileMultisetCacheKey(remainingTiles)}::${passportUsed.map(Boolean).join('')}::${remainingUsed.map(Boolean).join('')}`;
    if (fillMemo.has(memoKey)) return fillMemo.get(memoKey);

    let slot = null;
    for (let i = 0; i < geom.passport.length; i++) {
      if (!passportUsed[i]) {
        slot = { area: 'passport', idx: i, size: geom.passport[i] };
        break;
      }
    }
    if (!slot) {
      for (let i = 0; i < geom.remaining.length; i++) {
        if (!remainingUsed[i]) {
          slot = { area: 'remaining', idx: i, size: geom.remaining[i] };
          break;
        }
      }
    }
    if (!slot) {
      const result = remainingTiles.length === 0;
      fillMemo.set(memoKey, result);
      return result;
    }

    if (remainingTiles.length < slot.size) {
      fillMemo.set(memoKey, false);
      return false;
    }
    const candidates = combinationsOf(remainingTiles, slot.size);
    for (const candidate of candidates) {
      const ok = slot.area === 'passport'
        ? passportCandidateOk(candidate, claim, slot.idx)
        : remainingCandidateOk(candidate);
      if (!ok) continue;

      if (slot.area === 'passport') passportUsed[slot.idx] = true;
      else remainingUsed[slot.idx] = true;

      const nextTiles = withoutTileIds(remainingTiles, candidate);
      if (fillSlots(nextTiles)) {
        fillMemo.set(memoKey, true);
        return true;
      }

      if (slot.area === 'passport') passportUsed[slot.idx] = false;
      else remainingUsed[slot.idx] = false;
    }
    fillMemo.set(memoKey, false);
    return false;
  }

  function assignDisplayed(idx) {
    if (idx === (displayedMelds || []).length) return fillSlots(handTiles);
    const memoKey = `${idx}::${passportUsed.map(Boolean).join('')}::${remainingUsed.map(Boolean).join('')}`;
    if (assignMemo.has(memoKey)) return false;

    const meld = displayedMelds[idx];
    for (let i = 0; i < geom.passport.length; i++) {
      if (passportUsed[i] || geom.passport[i] !== meld.length) continue;
      if (!passportCandidateOk(meld, claim, i)) continue;
      passportUsed[i] = true;
      if (assignDisplayed(idx + 1)) return true;
      passportUsed[i] = false;
    }
    for (let i = 0; i < geom.remaining.length; i++) {
      if (remainingUsed[i] || geom.remaining[i] !== meld.length) continue;
      if (!remainingCandidateOk(meld)) continue;
      remainingUsed[i] = true;
      if (assignDisplayed(idx + 1)) return true;
      remainingUsed[i] = false;
    }
    assignMemo.add(memoKey);
    return false;
  }

  const result = assignDisplayed(0);
  _passportStateWinCache.set(cacheKey, result);
  return result;
}

function canWinWithPassportTiles(handTiles, displayedMelds = []) {
  const totalTileCount = handTiles.length + displayedMelds.flat().length;
  if (totalTileCount !== 14) return false;
  const cacheKey = passportBotCacheKey(handTiles, displayedMelds);
  if (_passportCanWinCache.has(cacheKey)) return _passportCanWinCache.get(cacheKey);
  const result = ACTIVE_PASSPORT_KEYS.some(claim => canArrangePassportStateWin(handTiles, displayedMelds, claim));
  cacheSetWithLimit(_passportCanWinCache, cacheKey, result);
  return result;
}

// Passport-aware win check: finds a valid win arrangement that also satisfies passport.
function canWinWithPassport(G, player, extraTile = null) {
  const handTiles = [...G.hands[player].filter(t => !isBonus(t))];
  if (extraTile) handTiles.push(extraTile);
  return canWinWithPassportTiles(handTiles, G.displayed[player] || []);
}

function canArrangeNorthEastTiles(tiles) {
  if (!Array.isArray(tiles) || tiles.length !== 14) return false;
  const cacheKey = tileMultisetCacheKey(tiles);
  if (_northCanWinCache.has(cacheKey)) return _northCanWinCache.get(cacheKey);

  function tryClaims(claimA, claimB) {
    const countA = passportTileCount(claimA);
    const countB = passportTileCount(claimB);
    const counts = [countA, countB].sort((a, b) => b - a);
    let remainderSize = null;
    if (counts[0] === 9 && counts[1] === 5) remainderSize = 0;
    else if (counts[0] === 6 && counts[1] === 6) remainderSize = 2;
    else if (counts[0] === 6 && counts[1] === 5) remainderSize = 3;
    else return false;

    const geomA = passportDeclGeom(claimA);
    const geomB = passportDeclGeom(claimB);
    const sizes = [...geomA.passport, ...geomB.passport];
    if (remainderSize > 0) sizes.push(remainderSize);

    function walk(remainingTiles, slotIdx, built) {
      if (slotIdx === sizes.length) {
        const slotsA = built.slice(0, geomA.passport.length);
        const slotsB = built.slice(geomA.passport.length, geomA.passport.length + geomB.passport.length);
        const remainder = remainderSize > 0 ? built[built.length - 1] : [];
        return validateNorthEastSlots([claimA, claimB], [slotsA, slotsB], remainder).ok;
      }
      const size = sizes[slotIdx];
      for (const candidate of combinationsOf(remainingTiles, size)) {
        const passportIdx = slotIdx < geomA.passport.length
          ? slotIdx
          : slotIdx < geomA.passport.length + geomB.passport.length
            ? slotIdx - geomA.passport.length
            : null;
        const claim = slotIdx < geomA.passport.length ? claimA : claimB;
        const ok = passportIdx === null
          ? remainingCandidateOk(candidate)
          : passportCandidateOk(candidate, claim, passportIdx);
        if (!ok) continue;
        if (walk(withoutTileIds(remainingTiles, candidate), slotIdx + 1, [...built, candidate])) return true;
      }
      return false;
    }

    return walk(tiles, 0, []);
  }

  const result = ACTIVE_PASSPORT_KEYS.some(claimA => ACTIVE_PASSPORT_KEYS.some(claimB => tryClaims(claimA, claimB)));
  cacheSetWithLimit(_northCanWinCache, cacheKey, result);
  return result;
}

function canWinWithNorthEast(G, player, extraTile = null) {
  const tiles = [...G.hands[player].filter(t => !isBonus(t)), ...(G.displayed[player] || []).flat()];
  if (extraTile) tiles.push(extraTile);
  return canArrangeNorthEastTiles(tiles);
}

// Unified win check — uses south-card or passport-aware version as appropriate.
function canWinCheck(G, player, extraTile = null) {
  if (G.americanRoundEnabled) {
    return AmericanRules.validateMahjong({
      hand: G.hands[player],
      displayed: G.displayed[player],
      concealedKongs: G.concealedKongs?.[player] || [],
      extraTile,
      seat: player,
    }).ok;
  }
  if (G.northRoundEnabled) return canWinWithNorthEast(G, player, extraTile);

  if (G.westRoundEnabled) {
    const rules = G.northWestRoundEnabled ? NorthWestRules : WestRules;
    return rules.validateMahjong({
      hand: G.hands[player],
      displayed: G.displayed[player],
      concealedKongs: G.concealedKongs?.[player] || [],
      bonus: G.bonus[player],
      extraTile,
      seat: player,
      windMap: G.windMap,
      jokerNumber: G.northWestJokerNumber,
    }).ok;
  }

  if (G.southRoundEnabled) {
    const c = cardConstraintsFor(G, player);
    const isSelfDraw = extraTile === null || extraTile === undefined;
    if (c.lastFromDiscard && isSelfDraw) return false;
    if (c.allFromWall && !isSelfDraw) return false;
    const card = G.southChosenCards && G.southChosenCards[player];
    if (!card) return false;
    const displayedMelds = G.displayed[player] || [];
    const tiles = [...G.hands[player].filter(t => !isBonus(t)), ...displayedMelds.flat()];
    if (extraTile) tiles.push(extraTile);
    const normalizedTileCount = tiles.length - displayedMelds.filter(m => Array.isArray(m) && m.length === 4).length;
    if (normalizedTileCount !== 14) return false;
    return validateSouthCard(card, tiles, G, player, { displayedMelds }).ok;
  }

  if (!canWin(G, player, extraTile)) return false;
  if (!G.passportEnabled) return true;
  return canWinWithPassport(G, player, extraTile);
}

// ─── SCORING ─────────────────────────────────────────────────────────────────
function calcFlowerBonus(G, player) {
  const tiles = G.bonus[player] || [];
  if (!tiles.length) return 0;
  const windWord = (G.windMap && G.windMap[player]) || player;
  const windIdx = ['east', 'south', 'west', 'north'].indexOf(windWord);
  const seatNum = windIdx >= 0 ? windIdx + 1 : ['east', 'south', 'west', 'north'].indexOf(player) + 1;
  const roundNum = currentRoundNumber(G);
  const flowers = tiles.filter(t => t.suit === 'flower');
  const seasons = tiles.filter(t => t.suit === 'season');
  let bonus = 0;

  let pureBouquets = 0;
  // Pure bouquet: all 4 flowers OR all 4 seasons = 1000
  if (flowers.length === 4) { bonus += 1000; pureBouquets++; }
  if (seasons.length === 4) { bonus += 1000; pureBouquets++; }
  
  // Mixed bouquet: collects all 4 distinct numbers (1,2,3,4) but mixed between flowers/seasons
  const allValues = new Set(tiles.map(t => t.value));
  if (pureBouquets === 0 && allValues.size === 4) {
    bonus += 500;
  }

  // Pair of own seat: own flower AND own season = +500
  if (flowers.some(t => t.value === seatNum) && seasons.some(t => t.value === seatNum)) bonus += 500;
  // Pair of round: East/Passport = 1, South Round = 2
  if (flowers.some(t => t.value === roundNum) && seasons.some(t => t.value === roundNum)) bonus += 500;
  return bonus;
}
function scoreWin(G, winner, isConc, isSelf) {
  if (G.westRoundEnabled) {
    return scoreWestRound(G, winner, { concealedMahjong: isSelf || isConc });
  }
  if (G.southRoundEnabled && G.southChosenCards) {
    const card = G.southChosenCards[winner];
    if (card && card.scoring) {
      const s = card.scoring;
      let base = s.base;
      let label = card.name;
      const concealed = G.displayed[winner].length === 0;
      if (s.ifConcealed !== undefined && concealed) {
        base = s.ifConcealed;
        label += ' (Concealed)';
      }
      if (s.ifOwnWindPaired !== undefined) {
        const windMap = G.windMap;
        const windLabel = windMap ? windMap[winner] : winner;
        const ownWindKey = `wind-${{ east:'E', south:'S', west:'W', north:'N' }[windLabel] || 'E'}`;
        const windCount = fullHand(G, winner).filter(t => tileKey(t) === ownWindKey).length;
        if (windCount >= 2) { base = s.ifOwnWindPaired; label += ' (Own Wind Paired)'; }
      }
      const bonusByPlayer = {};
      PLAYERS.forEach(p => { bonusByPlayer[p] = calcFlowerBonus(G, p); });
      return { base, label, bonusByPlayer };
    }
  }
  let base, label;
  if (isSelf) { base = 2000; label = 'Fully Concealed Hand (self-draw)'; }
  else if (isConc) { base = 1000; label = 'Concealed Hand'; }
  else { base = 500; label = 'Normal Hand'; }
  const bonusByPlayer = {};
  PLAYERS.forEach(p => { bonusByPlayer[p] = calcFlowerBonus(G, p); });
  return { base, label, bonusByPlayer };
}
function applyScores(G, winner, sd) {
  if (G.westRoundEnabled && sd?.west) {
    applyWestScores(G, winner, sd);
    return;
  }
  const isEastWin = isEast(G, winner);
  PLAYERS.forEach(p => {
    if (p === winner) return;
    const mult = (isEast(G, p) || isEastWin) ? 2 : 1;
    const handPay = sd.base * mult;
    G.scores[winner] += handPay; G.scores[p] -= handPay;
  });
}
function payFlowerBonuses(G) {
  PLAYERS.forEach(recipient => {
    const bonus = calcFlowerBonus(G, recipient);
    if (!bonus) return;
    PLAYERS.forEach(payer => {
      if (payer === recipient) return;
      const mult = (isEast(G, payer) || isEast(G, recipient)) ? 2 : 1;
      const pay = bonus * mult;
      G.scores[recipient] += pay; G.scores[payer] -= pay;
    });
  });
}

function updateWestCallingStates(G, onlyPlayer = null) {
  if (!G?.westRoundEnabled) return;
  const rules = G.northWestRoundEnabled ? NorthWestRules : WestRules;
  const seats = onlyPlayer ? [onlyPlayer] : PLAYERS;
  seats.forEach(player => {
    G.calling[player] = rules.isCalling({
      hand: G.hands[player],
      displayed: G.displayed[player],
      concealedKongs: G.concealedKongs?.[player] || [],
      bonus: G.bonus[player],
      seat: player,
      windMap: G.windMap,
      jokerNumber: G.northWestJokerNumber,
    });
  });
}

function westExposedPungKongCount(G, player) {
  return (G.displayed[player] || []).filter(set => WestRules.meldKind(set)).length;
}

function scoreWestRound(G, winner, opts = {}) {
  const rules = G.northWestRoundEnabled ? NorthWestRules : WestRules;
  const modeLabel = G.northWestRoundEnabled ? 'North (West)' : 'West/Goulash';
  const winnerValidation = rules.validateMahjong({
    hand: G.hands[winner],
    displayed: G.displayed[winner],
    concealedKongs: G.concealedKongs?.[winner] || [],
    bonus: G.bonus[winner],
    seat: winner,
    windMap: G.windMap,
    jokerNumber: G.northWestJokerNumber,
  });
  const scoreByPlayer = {};
  PLAYERS.forEach(player => {
    const score = rules.scorePlayer({
      hand: G.hands[player],
      displayed: G.displayed[player],
      concealedKongs: G.concealedKongs?.[player] || [],
      bonus: G.bonus[player],
      seat: player,
      windMap: G.windMap,
      isWinner: player === winner,
      calling: !!G.calling[player],
      concealedMahjong: player === winner && opts.concealedMahjong,
      lastWallMahjong: player === winner && opts.lastWallMahjong,
      earthBlessing: player === winner && opts.earthBlessing,
      heavenBlessing: player === winner && opts.heavenBlessing,
      jokerNumber: G.northWestJokerNumber,
    });
    if (score) scoreByPlayer[player] = score;
  });
  return {
    west: true,
    label: winnerValidation.category ? `${modeLabel} ${winnerValidation.category} hand` : modeLabel,
    base: scoreByPlayer[winner]?.final || 0,
    scoreByPlayer,
    penalty: opts.penalty || null,
  };
}

function westPairwisePay(G, payer, recipient, amount) {
  if (!amount || payer === recipient) return 0;
  const mult = (isEast(G, payer) || isEast(G, recipient)) ? 2 : 1;
  const pay = amount * mult;
  G.scores[recipient] += pay;
  G.scores[payer] -= pay;
  return pay;
}

function applyWestScores(G, winner, sd) {
  const scoredSeats = Object.keys(sd.scoreByPlayer || {});
  scoredSeats.forEach(recipient => {
    const score = sd.scoreByPlayer[recipient]?.final || 0;
    if (!score) return;
    PLAYERS.forEach(payer => {
      if (payer === recipient) return;
      if (payer === winner) return; // Mahjong player does not pay other players.
      if (recipient === winner && sd.penalty?.discarder) {
        if (payer !== sd.penalty.discarder) return;
        return;
      }
      westPairwisePay(G, payer, recipient, score);
    });
    if (recipient === winner && sd.penalty?.discarder) {
      PLAYERS.filter(p => p !== winner).forEach(virtualPayer => {
        const payerForEastRule = virtualPayer;
        const mult = (isEast(G, payerForEastRule) || isEast(G, winner)) ? 2 : 1;
        const pay = score * mult;
        G.scores[winner] += pay;
        G.scores[sd.penalty.discarder] -= pay;
      });
    }
  });
}

function scoreWestDraw(G) {
  const rules = G.northWestRoundEnabled ? NorthWestRules : WestRules;
  const scoreByPlayer = {};
  PLAYERS.forEach(player => {
    const score = rules.scorePlayer({
      hand: G.hands[player],
      displayed: G.displayed[player],
      concealedKongs: G.concealedKongs?.[player] || [],
      bonus: G.bonus[player],
      seat: player,
      windMap: G.windMap,
      isWinner: false,
      calling: !!G.calling[player],
      jokerNumber: G.northWestJokerNumber,
    });
    if (score) scoreByPlayer[player] = score;
  });
  return {
    west: true,
    westDraw: true,
    label: G.northWestRoundEnabled ? 'North (West) Draw' : 'West/Goulash Draw',
    scoreByPlayer,
  };
}

function applyWestDrawScores(G, sd) {
  Object.keys(sd.scoreByPlayer || {}).forEach(recipient => {
    const score = sd.scoreByPlayer[recipient]?.final || 0;
    if (!score) return;
    PLAYERS.forEach(payer => {
      if (payer === recipient) return;
      westPairwisePay(G, payer, recipient, score);
    });
  });
}

// ─── BOT AI ──────────────────────────────────────────────────────────────────

// Check whether all currently-locked displayed melds can be assigned to valid
// slots (passport or remaining) for the given passport type.
function displayedMeldsFitPassport(melds, passportKey) {
  const geom = passportDeclGeom(passportKey);
  if (!geom) return false;
  const cacheKey = `${passportKey}::${displayedMeldsCacheKey(melds)}`;
  if (_passportDisplayedFitCache.has(cacheKey)) return _passportDisplayedFitCache.get(cacheKey);
  const { passport: pSizes, remaining: rSizes } = geom;
  if (melds.length > pSizes.length + rSizes.length) {
    cacheSetWithLimit(_passportDisplayedFitCache, cacheKey, false);
    return false;
  }

  function assign(idx, pUsed, rUsed) {
    if (idx === melds.length) return true;
    const meld = melds[idx];
    for (let i = 0; i < pSizes.length; i++) {
      if (pUsed[i] || pSizes[i] !== meld.length) continue;
      if (passportCandidateOk(meld, passportKey, i)) {
        pUsed[i] = true;
        if (assign(idx + 1, pUsed, rUsed)) return true;
        pUsed[i] = false;
      }
    }
    for (let i = 0; i < rSizes.length; i++) {
      if (rUsed[i] || rSizes[i] !== meld.length) continue;
      if (remainingCandidateOk(meld)) {
        rUsed[i] = true;
        if (assign(idx + 1, pUsed, rUsed)) return true;
        rUsed[i] = false;
      }
    }
    return false;
  }

  const result = assign(0, new Array(pSizes.length).fill(false), new Array(rSizes.length).fill(false));
  cacheSetWithLimit(_passportDisplayedFitCache, cacheKey, result);
  return result;
}

function botKnownTiles(G, player, handTiles = null, displayedMelds = null) {
  const tiles = [];
  const ownHand = handTiles || G.hands[player] || [];
  tiles.push(...ownHand.filter(t => t && !isBonus(t)));
  tiles.push(...(G.globalDiscards || []).filter(t => t && !isBonus(t)));
  Object.entries(G.displayed || {}).forEach(([seat, sets]) => {
    const visibleSets = seat === player && displayedMelds ? displayedMelds : sets;
    (visibleSets || []).forEach(set => tiles.push(...(set || []).filter(t => t && !isBonus(t))));
  });
  Object.values(G.concealedKongs || {}).forEach(sets => {
    (sets || []).forEach(set => tiles.push(...(set || []).filter(t => t && !isBonus(t))));
  });
  return tiles;
}

function botTableVisibleTiles(G) {
  const tiles = [...(G.globalDiscards || []).filter(t => t && !isBonus(t))];
  Object.values(G.displayed || {}).forEach(sets => {
    (sets || []).forEach(set => tiles.push(...(set || []).filter(t => t && !isBonus(t))));
  });
  Object.values(G.concealedKongs || {}).forEach(sets => {
    (sets || []).forEach(set => tiles.push(...(set || []).filter(t => t && !isBonus(t))));
  });
  return tiles;
}

function botRemainingCopies(G, player, key, handTiles = null, displayedMelds = null) {
  const seen = keyCount(botKnownTiles(G, player, handTiles, displayedMelds)).get(key) || 0;
  return Math.max(0, 4 - seen);
}

function botHandAvailabilityScore(G, player, handTiles = []) {
  const rank = botDifficultyRank(G);
  if (!rank) return 0;
  const counts = keyCount((handTiles || []).filter(t => t && !isBonus(t)));
  const reps = new Map();
  (handTiles || []).forEach(tile => {
    if (tile && !isBonus(tile) && !reps.has(tileKey(tile))) reps.set(tileKey(tile), tile);
  });

  let score = 0;
  reps.forEach((tile, key) => {
    const copies = counts.get(key) || 0;
    const remaining = botRemainingCopies(G, player, key, handTiles);
    if (copies >= 3) score += remaining * (rank === 2 ? 14 : 7);
    else if (copies === 2) score += remaining * (rank === 2 ? 8 : 4);
    else score += remaining * (rank === 2 ? 1.5 : 0.75);

    if (['char', 'bam', 'circ'].includes(tile.suit)) {
      for (let delta = -2; delta <= 2; delta++) {
        if (delta === 0) continue;
        const value = tile.value + delta;
        if (value < 1 || value > 9) continue;
        score += botRemainingCopies(G, player, `${tile.suit}-${value}`, handTiles) * (rank === 2 ? 0.9 : 0.35);
      }
    }
  });
  return score;
}

function botDiscardDangerScore(G, player, tile) {
  const rank = botDifficultyRank(G);
  if (!rank || !tile || isBonus(tile)) return 0;
  const key = tileKey(tile);
  const previousSameDiscard = (G.globalDiscards || []).some(t => tileKey(t) === key);
  const tableSeen = keyCount(botTableVisibleTiles(G)).get(key) || 0;
  const lateHand = (G.globalDiscards || []).length >= (rank === 2 ? 42 : 52);
  let danger = 0;

  PLAYERS.forEach(opponent => {
    if (opponent === player || G.dead?.[opponent]) return;
    const melds = G.displayed?.[opponent] || [];
    const exposedTiles = melds.flat();
    const numbered = exposedTiles.filter(t => ['char', 'bam', 'circ'].includes(t.suit));
    const suits = new Set(numbered.map(t => t.suit));
    const honours = exposedTiles.filter(t => t.suit === 'wind' || t.suit === 'dragon');
    let score = 0;

    score += Math.min(3, melds.length) * (rank === 2 ? 4 : 2);
    if (G.calling?.[opponent]) score += rank === 2 ? 18 : 8;
    if (lateHand) score += rank === 2 ? 5 : 2;
    if (tableSeen === 0) score += rank === 2 ? 4 : 2;
    if (previousSameDiscard) score -= rank === 2 ? 9 : 5;

    if (['char', 'bam', 'circ'].includes(tile.suit) && suits.size === 1) {
      score += suits.has(tile.suit) ? (rank === 2 ? 9 : 4) : -2;
    }
    if ((tile.suit === 'wind' || tile.suit === 'dragon') && honours.length) {
      score += rank === 2 ? 6 : 3;
    }

    danger += Math.max(0, score);
  });

  return danger * (rank === 2 ? 1.25 : 0.55);
}

function passportCandidateDraws(handTiles) {
  const candidateKeys = new Set();
  handTiles.forEach(tile => {
    if (!tile) return;
    candidateKeys.add(tileKey(tile));

    if (['char', 'bam', 'circ'].includes(tile.suit)) {
      ['char', 'bam', 'circ']
        .filter(suit => suit !== tile.suit)
        .forEach(suit => candidateKeys.add(tileKey({ suit, value: tile.value })));

      for (let delta = -2; delta <= 2; delta++) {
        const value = tile.value + delta;
        if (value >= 1 && value <= 9) candidateKeys.add(tileKey({ suit: tile.suit, value }));
      }
    }
  });

  if (candidateKeys.size === 0) {
    BOT_PASSPORT_DRAW_TYPES.forEach(proto => candidateKeys.add(tileKey(proto)));
  }

  return [...candidateKeys]
    .map(key => {
      const proto = BOT_PASSPORT_DRAW_TYPE_BY_KEY.get(key);
      if (!proto) return null;
      return { key, proto, score: tileUseful(proto, [...handTiles, proto]) };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, PASSPORT_BOT_OUT_CANDIDATE_LIMIT);
}

function botLiveWinningDrawInfo(G, player, handTiles, displayedMelds = G.displayed[player] || [], context = {}) {
  const totalTiles = handTiles.length + displayedMelds.flat().length;
  if (totalTiles !== 13) return { theoreticalTypes: 0, liveTypes: 0, liveCopies: 0, deadTypes: 0, keys: [] };

  const card = context.card !== undefined
    ? context.card
    : (G.southRoundEnabled && G.southChosenCards ? G.southChosenCards[player] : null);
  const candidates = (G.passportEnabled && !card)
    ? passportCandidateDraws(handTiles)
    : BOT_PASSPORT_DRAW_TYPES.map((proto, idx) => ({ key: tileKey(proto), proto, score: idx }));
  let theoreticalTypes = 0;
  let liveTypes = 0;
  let liveCopies = 0;
  const keys = [];

  candidates.forEach(({ key, proto }, idx) => {
    const drawTile = { ...proto, id: -61000 - idx };
    let winning = false;
    if (card) {
      const fullTiles = [...handTiles, ...displayedMelds.flat(), drawTile];
      winning = validateSouthCard(card, fullTiles, G, player, { displayedMelds }).ok;
    } else if (G.passportEnabled) {
      winning = canWinWithPassportTiles([...handTiles, drawTile], displayedMelds);
    } else {
      winning = checkWin([...handTiles, ...displayedMelds.flat(), drawTile]);
    }
    if (!winning) return;
    theoreticalTypes++;
    const remaining = botRemainingCopies(G, player, key, handTiles, displayedMelds);
    if (remaining <= 0) return;
    liveTypes++;
    liveCopies += remaining;
    keys.push(key);
  });

  return {
    theoreticalTypes,
    liveTypes,
    liveCopies,
    deadTypes: Math.max(0, theoreticalTypes - liveTypes),
    keys: keys.slice(0, 8),
  };
}

function botCandidateBreakdown(G, player, handTiles, baseScore, discardedTile = null, context = {}) {
  const rank = botDifficultyRank(G);
  if (!rank) return { score: baseScore, base: baseScore, availability: 0, danger: 0, liveScore: 0, live: null };
  const displayedMelds = context.displayedMelds || G.displayed[player] || [];
  const live = botLiveWinningDrawInfo(G, player, handTiles, displayedMelds, context);
  const availability = botHandAvailabilityScore(G, player, handTiles);
  const danger = botDiscardDangerScore(G, player, discardedTile);
  const liveScore = (live.liveCopies * (rank === 2 ? 260 : 120))
    + (live.liveTypes * (rank === 2 ? 90 : 35))
    - (live.deadTypes * (rank === 2 ? 700 : 260));
  return {
    score: baseScore + availability + liveScore - danger,
    base: baseScore,
    availability,
    danger,
    liveScore,
    live,
  };
}

function botAdjustedCandidateScore(G, player, handTiles, baseScore, discardedTile = null, context = {}) {
  return botCandidateBreakdown(G, player, handTiles, baseScore, discardedTile, context).score;
}

function bestBotPostDiscardScore(G, player, handTiles, displayedMelds, scoreRemaining) {
  if (!Array.isArray(handTiles) || handTiles.length === 0) return -100000;
  let best = -100000;
  handTiles.forEach((tile, idx) => {
    if (isBonus(tile)) return;
    const remaining = handTiles.filter((_, i) => i !== idx);
    const base = scoreRemaining(remaining, displayedMelds);
    const score = botAdjustedCandidateScore(G, player, remaining, base, tile, { displayedMelds });
    if (score > best) best = score;
  });
  return best;
}

function botClaimThreshold(G, baseThreshold = 0) {
  const rank = botDifficultyRank(G);
  if (rank === 2) return baseThreshold + 12;
  if (rank === 1) return baseThreshold + 4;
  return baseThreshold;
}

function recordBotDecision(G, player, type, data = {}) {
  if (!G) return;
  if (!Array.isArray(G.botDecisionReports)) G.botDecisionReports = [];
  G.botDecisionReports.push({
    atMs: Date.now(),
    turn: (G.globalDiscards || []).length,
    player,
    type,
    difficulty: normalizeBotDifficulty(G.botDifficulty),
    ...data,
  });
  if (G.botDecisionReports.length > 80) {
    G.botDecisionReports.splice(0, G.botDecisionReports.length - 80);
  }
}

// In passport mode, only allow a bot to claim a pung if at least one passport
// type can still accommodate all displayed melds (existing + the new pung).
function botShouldClaimPung(G, player, disc) {
  if (G.westRoundEnabled) {
    return WestBot.shouldClaimPung(G, player, disc, { difficulty: normalizeBotDifficulty(G.botDifficulty) });
  }
  if (G.southRoundEnabled) {
    const card = G.southChosenCards && G.southChosenCards[player];
    if (!card) return true;
    const k = tileKey(disc);
    const matching = G.hands[player].filter(t => tileKey(t) === k).slice(0, 2);
    if (matching.length < 2) return false;
    const newPung = [...matching, disc].sort(tileSort);
    const afterDisplayed = [...(G.displayed[player] || []), newPung];
    const newHand = G.hands[player].filter(t => !matching.some(m => m.id === t.id));
    const currentBase = southBotStateScore(G, player, card, G.hands[player], G.displayed[player] || []);
    const postClaimBase = bestSouthPostDiscardScore(G, player, card, newHand, afterDisplayed);
    const currentScore = botAdjustedCandidateScore(G, player, G.hands[player], currentBase);
    const postClaimScore = botDifficultyRank(G)
      ? bestBotPostDiscardScore(G, player, newHand, afterDisplayed, remaining => southBotStateScore(G, player, card, remaining, afterDisplayed))
      : postClaimBase;
    const currentOuts = countSouthWinningDraws(G, player, card, G.hands[player], G.displayed[player] || []);
    const claimOuts = countSouthWinningDraws(G, player, card, newHand, afterDisplayed);
    if (botDifficultyRank(G)) {
      const currentLive = botLiveWinningDrawInfo(G, player, G.hands[player], G.displayed[player] || [], { card }).liveCopies;
      const claimLive = botLiveWinningDrawInfo(G, player, newHand, afterDisplayed, { card }).liveCopies;
      if (claimLive > currentLive) return true;
    }
    if (claimOuts > currentOuts) return true;
    return postClaimScore >= currentScore + botClaimThreshold(G, 0);
  }
  if (!G.passportEnabled) {
    const k = tileKey(disc);
    const matching = G.hands[player].filter(t => tileKey(t) === k).slice(0, 2);
    if (matching.length < 2) return false;
    const newPung = [...matching, disc].sort(tileSort);
    const afterDisplayed = [...(G.displayed[player] || []), newPung];
    const newHand = G.hands[player].filter(t => !matching.some(m => m.id === t.id));
    const currentBase = classicBotStateScore(G.hands[player], G.displayed[player] || []);
    const afterBase = bestClassicPostDiscardScore(newHand, afterDisplayed);
    const current = botAdjustedCandidateScore(G, player, G.hands[player], currentBase);
    const after = botDifficultyRank(G)
      ? bestBotPostDiscardScore(G, player, newHand, afterDisplayed, remaining => classicBotStateScore(remaining, afterDisplayed))
      : afterBase;
    return after >= current + botClaimThreshold(G, -8);
  }
  const k = tileKey(disc);
  const matching = G.hands[player].filter(t => tileKey(t) === k).slice(0, 2);
  if (matching.length < 2) return false;
  const cacheKey = `${normalizeBotDifficulty(G.botDifficulty)}::${tileKey(disc)}::${passportBotCacheKey(G.hands[player], G.displayed[player] || [])}`;
  if (_passportPungDecisionCache.has(cacheKey)) return _passportPungDecisionCache.get(cacheKey);
  const newPung = [...matching, disc].sort(tileSort);
  const afterDisplayed = [...(G.displayed[player] || []), newPung];
  if (!ACTIVE_PASSPORT_KEYS.some(pk => displayedMeldsFitPassport(afterDisplayed, pk))) {
    cacheSetWithLimit(_passportPungDecisionCache, cacheKey, false);
    return false;
  }
  const currentBase = passportBotStateScore(G.hands[player], G.displayed[player] || []);
  const newHand = G.hands[player].filter(t => !matching.some(m => m.id === t.id));
  const postClaimBase = bestPassportPostDiscardScore(newHand, afterDisplayed);
  const currentScore = botAdjustedCandidateScore(G, player, G.hands[player], currentBase);
  const postClaimScore = botDifficultyRank(G)
    ? bestBotPostDiscardScore(G, player, newHand, afterDisplayed, remaining => passportBotStateScore(remaining, afterDisplayed))
    : postClaimBase;
  const result = postClaimScore >= currentScore + botClaimThreshold(G, -20);
  cacheSetWithLimit(_passportPungDecisionCache, cacheKey, result);
  return result;
}

function countPassportWinningDraws(handTiles, displayedMelds = []) {
  const totalTiles = handTiles.length + displayedMelds.flat().length;
  if (totalTiles !== 13) return 0;

  let outs = 0;
  const candidates = passportCandidateDraws(handTiles);
  for (let idx = 0; idx < candidates.length; idx++) {
    const { proto } = candidates[idx];
    const drawTile = { ...proto, id: -1000 - idx };
    if (canWinWithPassportTiles([...handTiles, drawTile], displayedMelds)) outs++;
    if (outs >= PASSPORT_BOT_OUT_COUNT_LIMIT) break;
  }
  return outs;
}

function countSouthWinningDraws(G, player, card, handTiles, displayedMelds = []) {
  if (!card) return 0;
  const totalTiles = handTiles.length + displayedMelds.flat().length;
  if (totalTiles !== 13) return 0;

  let outs = 0;
  BOT_PASSPORT_DRAW_TYPES.forEach((proto, idx) => {
    const drawTile = { ...proto, id: -5000 - idx };
    const fullTiles = [...handTiles, ...displayedMelds.flat(), drawTile];
    if (validateSouthCard(card, fullTiles, G, player, { displayedMelds }).ok) outs++;
  });
  return outs;
}

function southBotStateScore(G, player, card, handTiles, displayedMelds = []) {
  if (!card) return -100000;
  const constraints = (card && card.constraints) || {};
  if (constraints.allFromWall && displayedMelds.length > 0) return -100000;

  const visibleTiles = [...handTiles];
  const structure = visibleTiles.reduce((sum, tile) => sum + southBotTileScore(card, tile, visibleTiles), 0);
  const outs = countSouthWinningDraws(G, player, card, handTiles, displayedMelds);
  const exposedPenalty = constraints.concealedPungs ? displayedMelds.length * 150 : displayedMelds.length * 20;
  return outs * 1000 + structure - exposedPenalty;
}

function bestSouthPostDiscardScore(G, player, card, handTiles, displayedMelds = []) {
  if (!Array.isArray(handTiles) || handTiles.length === 0) return -100000;
  let best = -100000;
  handTiles.forEach((_, idx) => {
    const remaining = handTiles.filter((__, i) => i !== idx);
    const score = southBotStateScore(G, player, card, remaining, displayedMelds);
    if (score > best) best = score;
  });
  return best;
}

function botBestSouthChowCombo(G, player, disc, discBy) {
  const card = G.southChosenCards && G.southChosenCards[player];
  if (!card || !canChowFrom(G, player, disc, discBy)) return null;

  const v = disc.value;
  const combos = [[v - 2, v - 1, v], [v - 1, v, v + 1], [v, v + 1, v + 2]];
  const baseline = southBotStateScore(G, player, card, G.hands[player], G.displayed[player] || []);
  let bestCombo = null;
  let bestScore = baseline;

  for (const combo of combos) {
    const usedTiles = [];
    let valid = true;
    for (const value of combo.filter(n => n !== v)) {
      const match = G.hands[player].find(t =>
        t.suit === disc.suit &&
        t.value === value &&
        !usedTiles.some(u => u.id === t.id)
      );
      if (!match) {
        valid = false;
        break;
      }
      usedTiles.push(match);
    }
    if (!valid) continue;

    const chowSet = [...usedTiles, disc].sort(tileSort);
    const afterDisplayed = [...(G.displayed[player] || []), chowSet];
    const afterHand = G.hands[player].filter(t => !usedTiles.some(u => u.id === t.id));
    const postClaimScore = bestSouthPostDiscardScore(G, player, card, afterHand, afterDisplayed);
    if (postClaimScore > bestScore) {
      bestScore = postClaimScore;
      bestCombo = combo;
    }
  }

  return bestCombo;
}

function shouldBotBuySouthTile(G, player) {
  const card = G.southChosenCards && G.southChosenCards[player];
  if (!card || !canBuyTile(G, player)) return false;
  const constraints = (card && card.constraints) || {};
  if (constraints.allFromWall) return false;

  const disc = G.lastDiscard;
  if (!disc) return false;

  const currentBase = southBotStateScore(G, player, card, G.hands[player], G.displayed[player] || []);
  const currentOuts = countSouthWinningDraws(G, player, card, G.hands[player], G.displayed[player] || []);
  const boughtHand = [...G.hands[player], disc];
  const boughtBase = bestSouthPostDiscardScore(G, player, card, boughtHand, G.displayed[player] || []);
  const boughtOuts = countSouthWinningDraws(G, player, card, boughtHand, G.displayed[player] || []);
  if (botDifficultyRank(G)) {
    const currentLive = botLiveWinningDrawInfo(G, player, G.hands[player], G.displayed[player] || [], { card }).liveCopies;
    const boughtLive = botLiveWinningDrawInfo(G, player, boughtHand, G.displayed[player] || [], { card }).liveCopies;
    if (boughtLive > currentLive) return true;
  }
  if (boughtOuts > currentOuts) return true;
  if (!botDifficultyRank(G)) return boughtBase > currentBase + 4;
  const currentScore = botAdjustedCandidateScore(G, player, G.hands[player], currentBase);
  const boughtScore = bestBotPostDiscardScore(
    G,
    player,
    boughtHand,
    G.displayed[player] || [],
    remaining => southBotStateScore(G, player, card, remaining, G.displayed[player] || [])
  );
  return boughtScore > currentScore + (botDifficultyRank(G) === 2 ? 14 : 7);
}

function shouldBotClaimSouthKong(G, player, disc) {
  if (G.westRoundEnabled) return WestBot.shouldClaimKong(G, player, disc, { difficulty: normalizeBotDifficulty(G.botDifficulty) });
  const card = G.southChosenCards && G.southChosenCards[player];
  if (!card || !canClaimKong(G, player, disc)) return false;
  return southBotTileScore(card, disc, G.hands[player]) >= 8;
}

function pickBotSelfKongKeySouth(G, player) {
  if (G.westRoundEnabled) return WestBot.pickSelfKongKey(G, player, getSelfKongKeys(G, player), { difficulty: normalizeBotDifficulty(G.botDifficulty) });
  const card = G.southChosenCards && G.southChosenCards[player];
  const keys = getSelfKongKeys(G, player);
  if (!card || keys.length === 0) return null;
  const scored = keys
    .map(key => {
      const tile = (G.hands[player] || []).find(t => tileKey(t) === key);
      if (!tile) return null;
      return { key, score: southBotTileScore(card, tile, G.hands[player]) };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score);
  return scored[0] && scored[0].score >= 8 ? scored[0].key : null;
}

function pickSouthExchangeTileIds(G, player, count = 3) {
  if (G.westRoundEnabled) return WestBot.pickExchangeTileIds(G, player, count, { difficulty: normalizeBotDifficulty(G.botDifficulty) });
  const card = G.southChosenCards && G.southChosenCards[player];
  const handTiles = [...(G.hands[player] || [])];
  const receivedTiles = [...((G.receivedExchanges && G.receivedExchanges[player]) || [])]
    .filter(t => !t._inHand);
  const pool = [...handTiles, ...receivedTiles].filter(t => !isBonus(t));
  if (!card || pool.length <= count) return pool.slice(0, count).map(t => t.id);

  const scored = pool.map((tile, idx) => ({
    tile,
    idx,
    score: southBotTileScore(card, tile, pool),
  }));
  scored.sort((a, b) => a.score - b.score || a.idx - b.idx);
  return scored.slice(0, count).map(x => x.tile.id);
}

function getSouthExchangePool(G, player) {
  const handTiles = [...(G.hands[player] || [])];
  const receivedTiles = [...((G.receivedExchanges && G.receivedExchanges[player]) || [])]
    .filter(t => !t._inHand)
    .map(t => ({ ...t, _inHand: undefined, _from: undefined }));
  return [...handTiles, ...receivedTiles].filter(t => !isBonus(t));
}

function pickSouthExchangeTilesFromPool(G, player, pool, count = 3) {
  if (G.westRoundEnabled) return WestBot.pickExchangeTilesFromPool(G, player, pool, count, { difficulty: normalizeBotDifficulty(G.botDifficulty) });
  if (!Array.isArray(pool) || pool.length === 0) return [];
  const card = G.southChosenCards && G.southChosenCards[player];
  if (!card || pool.length <= count) return pool.slice(0, count);

  const scored = pool.map((tile, idx) => ({
    tile,
    idx,
    score: southBotTileScore(card, tile, pool),
  }));
  scored.sort((a, b) => a.score - b.score || a.idx - b.idx);
  return scored.slice(0, count).map(x => x.tile);
}

function simulateSouthTicTacToeScore(G, player) {
  const myPool = getSouthExchangePool(G, player);
  const myPass = pickSouthExchangeTilesFromPool(G, player, myPool, 3);
  if (myPass.length < 3) return -100000;

  const incoming = [];
  PLAYERS.forEach(source => {
    if (source === player) return;
    const sourcePool = getSouthExchangePool(G, source);
    const sourcePass = pickSouthExchangeTilesFromPool(G, source, sourcePool, 3);
    const others = PLAYERS.filter(x => x !== source);
    const targetIndex = others.indexOf(player);
    if (targetIndex !== -1 && sourcePass[targetIndex]) incoming.push(sourcePass[targetIndex]);
  });
  if (incoming.length !== 3) return -100000;

  const remaining = myPool.filter(t => !myPass.some(p => p.id === t.id));
  const finalHand = [...remaining, ...incoming];
  const card = G.southChosenCards && G.southChosenCards[player];
  return southBotStateScore(G, player, card, finalHand, G.displayed[player] || []);
}

function sampleWithoutReplacement(items, count) {
  const pool = [...items];
  const picked = [];
  for (let i = 0; i < count && pool.length > 0; i++) {
    const idx = Math.floor(Math.random() * pool.length);
    picked.push(pool[idx]);
    pool.splice(idx, 1);
  }
  return picked;
}

function simulateSouthWallingScore(G, player, trials = 18) {
  const myPool = getSouthExchangePool(G, player);
  const myPass = pickSouthExchangeTilesFromPool(G, player, myPool, 3);
  if (myPass.length < 3) return -100000;

  const passedTiles = [];
  PLAYERS.forEach(seat => {
    const seatPool = getSouthExchangePool(G, seat);
    const seatPass = pickSouthExchangeTilesFromPool(G, seat, seatPool, 3);
    passedTiles.push(...seatPass);
  });

  const wallTiles = G.wall.slice(G.wallIdx, G.wall.length - G.flowerPulls);
  const drawPool = [...wallTiles, ...passedTiles];
  if (drawPool.length < 3) return -100000;

  const remaining = myPool.filter(t => !myPass.some(p => p.id === t.id));
  const card = G.southChosenCards && G.southChosenCards[player];
  let total = 0;
  for (let i = 0; i < trials; i++) {
    const drawn = sampleWithoutReplacement(drawPool, 3);
    total += southBotStateScore(G, player, card, [...remaining, ...drawn], G.displayed[player] || []);
  }
  return total / trials;
}

function shouldBotTakeSouthPrompt(G, player, phase) {
  if (G.westRoundEnabled) return WestBot.shouldTakePrompt(G, player, phase, { difficulty: normalizeBotDifficulty(G.botDifficulty) });
  const card = G.southChosenCards && G.southChosenCards[player];
  if (!card) return false;

  const baselineHand = getSouthExchangePool(G, player);
  const baseline = southBotStateScore(G, player, card, baselineHand, G.displayed[player] || []);
  const baselineOuts = countSouthWinningDraws(G, player, card, baselineHand, G.displayed[player] || []);
  let projected = baseline;

  if (phase === 'ttt_prompt' || phase === 'ttt_prompt_more') {
    projected = simulateSouthTicTacToeScore(G, player);
  } else if (phase === 'wall_prompt' || phase === 'wall_prompt_more') {
    projected = simulateSouthWallingScore(G, player);
  }

  if (!Number.isFinite(projected) || projected <= -100000) return false;

  const repeatPrompt = phase === 'ttt_prompt_more' || phase === 'wall_prompt_more';
  const isWalling = phase === 'wall_prompt' || phase === 'wall_prompt_more';
  const delta = projected - baseline;
  const weakHand = baseline < 140;
  const veryWeakHand = baseline < 90;
  const alreadyClose = baselineOuts >= 3;

  // First prompt decides whether to do the optional exchange at all.
  // Repeat prompt decides whether to continue all the way to 3 total passes.
  if (!repeatPrompt) {
    if (delta >= (isWalling ? 10 : 4)) return true;
    if (!alreadyClose && weakHand && delta >= (isWalling ? -4 : -8)) {
      return Math.random() < (isWalling ? 0.34 : 0.58);
    }
    if (!alreadyClose && veryWeakHand) {
      return Math.random() < (isWalling ? 0.16 : 0.28);
    }
    return false;
  }

  if (delta >= (isWalling ? 20 : 14)) return true;
  if (!alreadyClose && weakHand && delta >= (isWalling ? 3 : 0)) {
    return Math.random() < (isWalling ? 0.20 : 0.30);
  }
  return false;
}

const AMERICAN_BOT_DRAW_TYPES = (() => {
  const out = [];
  ['char', 'bam', 'circ'].forEach(suit => {
    for (let value = 1; value <= 9; value++) out.push({ suit, value });
  });
  ['E', 'S', 'W', 'N'].forEach(value => out.push({ suit: 'wind', value }));
  ['green', 'red', 'white'].forEach(value => out.push({ suit: 'dragon', value }));
  out.push({ suit: 'flower', value: 1 });
  out.push({ suit: 'joker', value: 'joker' });
  return out;
})();

function americanBotTileKey(t) {
  if (!t) return '';
  if (isAmericanJoker(t)) return 'joker-joker';
  if (isBonus(t)) return 'flower';
  return tileKey(t);
}

function americanCandidateDefinitions() {
  const defs = [];
  (AMERICAN_CARDS || []).forEach(card => {
    if (!card.variants) {
      defs.push(card);
      return;
    }
    card.variants.forEach(variant => {
      defs.push({
        ...card,
        ...variant,
        id: `${card.id}:${variant.name}`,
        baseId: card.id,
        groups: variant.groups,
        suitConstraints: variant.suitConstraints || card.suitConstraints,
        variableConstraints: variant.variableConstraints || card.variableConstraints,
        sequenceConstraints: variant.sequenceConstraints || card.sequenceConstraints,
      });
    });
  });
  return defs;
}

function americanFixedGroupKeys(group) {
  const keys = new Set();
  const add = (suit, value) => keys.add(`${suit}-${value}`);
  const addToken = (token, suit) => {
    if (token == null) return;
    if (token === 'flower') { keys.add('flower'); return; }
    if (token === 'any-wind') { ['E', 'S', 'W', 'N'].forEach(v => keys.add(`wind-${v}`)); return; }
    if (token === 'any-dragon') { ['green', 'red', 'white'].forEach(v => keys.add(`dragon-${v}`)); return; }
    if (token === 'red-dragon') { keys.add('dragon-red'); return; }
    if (token === 'green-dragon') { keys.add('dragon-green'); return; }
    if (token === 'white-dragon') { keys.add('dragon-white'); return; }
    if (token === 'matching-dragon' || token === 'opposite-dragon') { ['green', 'red', 'white'].forEach(v => keys.add(`dragon-${v}`)); return; }
    if (String(token).startsWith('wind-')) { keys.add(token); return; }
    if (['N', 'E', 'W', 'S'].includes(token)) { keys.add(`wind-${token}`); return; }
    if (/^\d$/.test(String(token))) {
      if (['char', 'bam', 'circ'].includes(suit)) add(suit, token);
      else ['char', 'bam', 'circ'].forEach(s => add(s, token));
    }
  };
  (group.tiles || []).forEach(token => addToken(token, group.suit));
  (group.tileOptions || []).forEach(token => addToken(token, group.suit));
  (group.tilesFrom || []).forEach(token => addToken(token, group.suit));
  addToken(group.tile, group.suit);
  if (group.tileVariable || (group.tileVariables || []).length) {
    const options = group.tileOptions || group.tilesFrom || ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
    options.forEach(token => addToken(token, group.suit));
  }
  return keys;
}

const AMERICAN_BOT_STATIC_TARGETS = americanCandidateDefinitions().map(def => {
  const keys = new Set();
  (def.groups || []).forEach(group => americanFixedGroupKeys(group).forEach(k => keys.add(k)));
  return { def, keys };
});

function americanTileUseful(tile, handTiles, displayedMelds = []) {
  const key = americanBotTileKey(tile);
  const counts = keyCount([...handTiles, ...(displayedMelds || []).flat()].map(t => (
    isBonus(t) ? { ...t, suit: 'flower', value: 1 } : t
  )));
  const naturalCount = (handTiles || []).filter(t => americanBotTileKey(t) === key).length;
  if (isAmericanJoker(tile)) return 34;

  let score = 0;
  if (naturalCount >= 5) score += 35;
  else if (naturalCount >= 4) score += 30;
  else if (naturalCount >= 3) score += 22;
  else if (naturalCount >= 2) score += 12;
  else score += 3;

  const matchingTargetCount = AMERICAN_BOT_STATIC_TARGETS.reduce((sum, target) => sum + (target.keys.has(key) ? 1 : 0), 0);
  score += Math.min(20, matchingTargetCount);
  if (isBonus(tile)) score += 10;
  if (tile.suit === 'wind' || tile.suit === 'dragon') score += naturalCount >= 2 ? 4 : -4;
  if (['char', 'bam', 'circ'].includes(tile.suit)) {
    const sameSuit = handTiles.filter(t => t.suit === tile.suit).length;
    score += Math.min(8, sameSuit);
  }
  if ((counts.get(key) || 0) >= 3) score += 6;
  return score;
}

function countAmericanWinningDraws(G, player, handTiles, displayedMelds = []) {
  const total = handTiles.length + displayedMelds.flat().length;
  if (total !== 13) return 0;
  let outs = 0;
  AMERICAN_BOT_DRAW_TYPES.forEach((proto, idx) => {
    const drawTile = { ...proto, id: -12000 - idx };
    if (AmericanRules.validateMahjong({
      hand: [...handTiles, drawTile],
      displayed: displayedMelds,
      concealedKongs: G.concealedKongs?.[player] || [],
      seat: player,
    }).ok) outs++;
  });
  return outs;
}

function americanBotStateScore(G, player, handTiles, displayedMelds = []) {
  const total = handTiles.length + displayedMelds.flat().length;
  const winning = total === 14 && AmericanRules.validateMahjong({
    hand: handTiles,
    displayed: displayedMelds,
    concealedKongs: G.concealedKongs?.[player] || [],
    seat: player,
  }).ok;
  if (winning) return 100000;
  const outs = countAmericanWinningDraws(G, player, handTiles, displayedMelds);
  const structure = handTiles.reduce((sum, tile) => sum + americanTileUseful(tile, handTiles, displayedMelds), 0);
  const exposurePenalty = displayedMelds.length * 10;
  return outs * 1300 + structure - exposurePenalty;
}

function bestAmericanPostDiscardScore(G, player, handTiles, displayedMelds = []) {
  if (!Array.isArray(handTiles) || handTiles.length === 0) return -100000;
  let best = -100000;
  handTiles.forEach((_, idx) => {
    const tile = handTiles[idx];
    if (isAmericanJoker(tile)) return;
    const remaining = handTiles.filter((__, i) => i !== idx);
    best = Math.max(best, americanBotStateScore(G, player, remaining, displayedMelds));
  });
  if (best <= -100000) best = americanBotStateScore(G, player, handTiles.slice(1), displayedMelds);
  return best;
}

function americanBotCacheKey(G, player, handTiles = G.hands[player] || [], displayedMelds = G.displayed[player] || []) {
  const handKey = [...handTiles].map(t => `${t.id}:${americanBotTileKey(t)}`).sort().join(',');
  const displayedKey = [...displayedMelds]
    .map(set => set.map(t => `${t.id}:${americanBotTileKey(t)}`).sort().join('|'))
    .sort()
    .join('/');
  return `${normalizeBotDifficulty(G.botDifficulty)}::${player}::${handKey}::${displayedKey}`;
}

function chooseAmericanDiscardTileId(G, player) {
  const hand = G.hands[player] || [];
  let bestTileId = hand[0]?.id ?? null;
  let bestScore = -100000;
  let bestReport = null;
  hand.forEach((t, i) => {
    if (isAmericanJoker(t)) return;
    const remaining = hand.filter((_, idx) => idx !== i);
    const base = americanBotStateScore(G, player, remaining, G.displayed[player] || []);
    const useful = americanTileUseful(t, hand, G.displayed[player] || []);
    const score = base - useful * 0.1;
    if (score > bestScore) {
      bestScore = score;
      bestTileId = t.id;
      bestReport = { tile: americanBotTileKey(t), idx: i, score, base, useful };
    }
  });
  if (bestScore <= -100000) {
    const fallback = hand.find(t => !isAmericanJoker(t)) || hand[0];
    bestTileId = fallback?.id ?? null;
  }
  return { tileId: bestTileId, report: bestReport };
}

function getAmericanDiscardPlan(G, player, options = {}) {
  const hand = G.hands[player] || [];
  if (!hand.length) return { idx: 0, cached: false };
  const planKey = americanBotCacheKey(G, player);
  if (!options.force && _americanDiscardPlanCache.has(planKey)) {
    const cachedTileId = _americanDiscardPlanCache.get(planKey);
    const cachedIdx = hand.findIndex(t => t.id === cachedTileId);
    if (cachedIdx !== -1) return { idx: cachedIdx, cached: true };
  }
  const choice = chooseAmericanDiscardTileId(G, player);
  cacheSetWithLimit(_americanDiscardPlanCache, planKey, choice.tileId);
  const idx = hand.findIndex(t => t.id === choice.tileId);
  return { idx: idx === -1 ? 0 : idx, cached: false, report: choice.report };
}

function pickAmericanExchangeTileIds(G, player, count = 3) {
  const pool = [...(G.hands[player] || []), ...((G.receivedExchanges?.[player] || []).filter(t => !t._inHand))]
    .filter(t => !isAmericanJoker(t));
  const needed = Math.min(count, pool.length);
  return pool
    .map((tile, idx) => ({ tile, idx, score: americanTileUseful(tile, pool, G.displayed[player] || []) }))
    .sort((a, b) => a.score - b.score || a.idx - b.idx)
    .slice(0, needed)
    .map(x => x.tile.id);
}

function bestAmericanClaimChoice(G, player, disc) {
  if (!disc || isAmericanJoker(disc)) return null;
  const baseline = americanBotStateScore(G, player, G.hands[player] || [], G.displayed[player] || []);
  let best = null;
  Object.entries(AMERICAN_CLAIM_SIZES).forEach(([kind, size]) => {
    const matching = americanClaimTiles(G, player, disc, size);
    if (!matching) return;
    const afterHand = (G.hands[player] || []).filter(t => !matching.some(m => m.id === t.id));
    const afterDisplayed = [...(G.displayed[player] || []), [...matching, disc].sort(tileSort)];
    const score = bestAmericanPostDiscardScore(G, player, afterHand, afterDisplayed);
    if (!best || score > best.score) best = { kind, score };
  });
  if (!best) return null;
  const threshold = botDifficultyRank(G) === 2 ? 18 : botDifficultyRank(G) === 1 ? 8 : -6;
  return best.score >= baseline + threshold ? best : null;
}

function performBotAmericanJokerExchanges(G, player, room) {
  if (!G.americanRoundEnabled || !G.jokerExchangeAvailable?.[player]) return 0;
  let exchanges = 0;
  let changed = true;
  while (changed && exchanges < 8) {
    changed = false;
    outer:
    for (const targetSeat of PLAYERS) {
      const sets = G.displayed[targetSeat] || [];
      for (let setIndex = 0; setIndex < sets.length; setIndex++) {
        const set = sets[setIndex];
        const targetKey = getAmericanJokerExchangeTarget(set);
        if (!targetKey) continue;
        const joker = set.find(isAmericanJoker);
        const replacement = (G.hands[player] || []).find(t => americanExchangeKey(t) === targetKey);
        if (!joker || !replacement) continue;
        const result = doAmericanJokerExchange(G, player, targetSeat, setIndex, joker.id, replacement.id, room);
        if (result.ok) {
          exchanges++;
          changed = true;
          break outer;
        }
      }
    }
  }
  return exchanges;
}

function passportBotStateScore(handTiles, displayedMelds = []) {
  const fitClaims = ACTIVE_PASSPORT_KEYS.filter(pk => displayedMeldsFitPassport(displayedMelds, pk)).length;
  if (fitClaims === 0) return -100000;

  const visibleTiles = [...handTiles];
  const structure = visibleTiles.reduce((sum, tile) => sum + tileUseful(tile, visibleTiles), 0);
  const outs = countPassportWinningDraws(handTiles, displayedMelds);
  return outs * 1000 + fitClaims * 40 + structure;
}

function countClassicWinningDraws(handTiles, displayedMelds = []) {
  const totalTiles = handTiles.length + displayedMelds.flat().length;
  if (totalTiles !== 13) return 0;
  let outs = 0;
  BOT_PASSPORT_DRAW_TYPES.forEach((proto, idx) => {
    const drawTile = { ...proto, id: -9000 - idx };
    if (checkWin([...handTiles, ...displayedMelds.flat(), drawTile])) outs++;
  });
  return outs;
}

function classicBotStateScore(handTiles, displayedMelds = []) {
  const visibleTiles = [...handTiles];
  const structure = visibleTiles.reduce((sum, tile) => sum + tileUseful(tile, visibleTiles), 0);
  const outs = countClassicWinningDraws(handTiles, displayedMelds);
  const exposedMomentum = displayedMelds.length * 18;
  return outs * 900 + structure + exposedMomentum;
}

function bestClassicPostDiscardScore(handTiles, displayedMelds = []) {
  if (!Array.isArray(handTiles) || handTiles.length === 0) return -100000;
  let best = -100000;
  handTiles.forEach((_, idx) => {
    const remaining = handTiles.filter((__, i) => i !== idx);
    const score = classicBotStateScore(remaining, displayedMelds);
    if (score > best) best = score;
  });
  return best;
}

function passportBotDiscardScore(handTiles, displayedMelds = []) {
  const cacheKey = passportBotCacheKey(handTiles, displayedMelds);
  if (_passportDiscardScoreCache.has(cacheKey)) return _passportDiscardScoreCache.get(cacheKey);

  const fitClaims = ACTIVE_PASSPORT_KEYS.filter(pk => displayedMeldsFitPassport(displayedMelds, pk)).length;
  if (fitClaims === 0) {
    cacheSetWithLimit(_passportDiscardScoreCache, cacheKey, -100000);
    return -100000;
  }

  const visibleTiles = [...handTiles];
  const structure = visibleTiles.reduce((sum, tile) => sum + tileUseful(tile, visibleTiles), 0);
  const honorPairs = visibleTiles.filter(tile => tile.suit === 'wind' || tile.suit === 'dragon')
    .reduce((sum, tile, _, arr) => {
      const copies = arr.filter(t => tileKey(t) === tileKey(tile)).length;
      return sum + (copies >= 2 ? 3 : 0);
    }, 0);
  const outs = countPassportWinningDraws(handTiles, displayedMelds);
  const result = outs * 700 + fitClaims * 40 + structure + honorPairs;
  cacheSetWithLimit(_passportDiscardScoreCache, cacheKey, result);
  return result;
}

function bestPassportPostDiscardScore(handTiles, displayedMelds = []) {
  if (!Array.isArray(handTiles) || handTiles.length === 0) return -100000;
  let best = -100000;
  handTiles.forEach((_, idx) => {
    const remaining = handTiles.filter((__, i) => i !== idx);
    const score = passportBotStateScore(remaining, displayedMelds);
    if (score > best) best = score;
  });
  return best;
}

function botBestChowCombo(G, player, disc, discBy) {
  if (!G.passportEnabled || !canChowFrom(G, player, disc, discBy)) return null;
  const cacheKey = `${tileKey(disc)}::${passportBotCacheKey(G.hands[player], G.displayed[player] || [])}`;
  if (_passportChowChoiceCache.has(cacheKey)) return _passportChowChoiceCache.get(cacheKey);

  const v = disc.value;
  const combos = [[v - 2, v - 1, v], [v - 1, v, v + 1], [v, v + 1, v + 2]];
  const baseline = passportBotStateScore(G.hands[player], G.displayed[player] || []);
  let bestCombo = null;
  let bestScore = baseline;

  for (const combo of combos) {
    const usedTiles = [];
    let valid = true;
    for (const value of combo.filter(n => n !== v)) {
      const match = G.hands[player].find(t =>
        t.suit === disc.suit &&
        t.value === value &&
        !usedTiles.some(u => u.id === t.id)
      );
      if (!match) {
        valid = false;
        break;
      }
      usedTiles.push(match);
    }
    if (!valid) continue;

    const chowSet = [...usedTiles, disc].sort(tileSort);
    const afterDisplayed = [...(G.displayed[player] || []), chowSet];
    if (!ACTIVE_PASSPORT_KEYS.some(pk => displayedMeldsFitPassport(afterDisplayed, pk))) continue;

    const afterHand = G.hands[player].filter(t => !usedTiles.some(u => u.id === t.id));
    const postClaimScore = bestPassportPostDiscardScore(afterHand, afterDisplayed);
    if (postClaimScore > bestScore) {
      bestScore = postClaimScore;
      bestCombo = combo;
    }
  }

  cacheSetWithLimit(_passportChowChoiceCache, cacheKey, bestCombo);
  return bestCombo;
}

function tileUseful(tile, hand) {
  const k = tileKey(tile);
  let score = 0;
  const copies = hand.filter(t => tileKey(t) === k).length;
  if (copies >= 3) score += 30;
  else if (copies >= 2) score += 14;
  if (['char', 'bam', 'circ'].includes(tile.suit)) {
    const v = tile.value;
    const adj = hand.filter(t => t.suit === tile.suit && Math.abs(t.value - v) <= 2 && t.id !== tile.id).length;
    score += adj * 4;
    if (v >= 2 && v <= 8) score += 2;
    if (v === 1 || v === 9) score -= 1;
  }
  if (tile.suit === 'dragon' && copies >= 2) score += 4;
  if (tile.suit === 'wind' && copies >= 2) score += 2;
  if ((tile.suit === 'wind' || tile.suit === 'dragon') && copies < 2) score -= 6;
  return score;
}
// Score a tile's usefulness toward a south round card.
// Higher = more important to keep; lower = discard candidate.
function southBotTileScore(card, tile, hand) {
  const k = tileKey(tile);
  const copies = hand.filter(t => tileKey(t) === k).length;
  const isN = t => ['char','bam','circ'].includes(t.suit);
  const isH = t => t.suit === 'wind' || t.suit === 'dragon';
  const isTerm = t => isN(t) && (t.value === 1 || t.value === 9);
  const bestSuit = () => {
    const sc = {}; for (const t of hand) { if (isN(t)) sc[t.suit] = (sc[t.suit]||0)+1; }
    return Object.entries(sc).sort((a,b)=>b[1]-a[1])[0]?.[0];
  };
  const pairScore = (cnt) => cnt >= 2 ? 12 : 5;
  const pungScore = (cnt) => cnt >= 3 ? 15 : cnt >= 2 ? 10 : 6;

  switch (card.id) {
    // ── Pair hands ──
    case 'dirty_pairs': return pairScore(copies);
    case 'heavenly_twins': {
      const sc = {}; for (const t of hand) { if (isN(t)) sc[t.suit] = (sc[t.suit]||0)+1; }
      const bs = Object.entries(sc).sort((a,b)=>b[1]-a[1])[0]?.[0];
      return (tile.suit !== bs) ? 1 : pairScore(copies);
    }
    case 'knitting': {
      const sc = {}; for (const t of hand) { if (isN(t)) sc[t.suit] = (sc[t.suit]||0)+1; }
      const top2 = Object.entries(sc).sort((a,b)=>b[1]-a[1]).slice(0,2).map(e=>e[0]);
      if (!isN(tile) || top2.length < 2 || !top2.includes(tile.suit)) return 1;
      const partnerSuit = top2.find(s => s !== tile.suit);
      const partnerPresent = hand.some(t => t.id !== tile.id && t.suit === partnerSuit && t.value === tile.value);
      if (partnerPresent) return 14;
      return copies >= 2 ? 3 : 8;
    }
    case 'all_pair_hand': {
      const sc = {}; for (const t of hand) { if (isN(t)) sc[t.suit] = (sc[t.suit]||0)+1; }
      const bs = Object.entries(sc).sort((a,b)=>b[1]-a[1])[0]?.[0];
      if (isN(tile) && tile.suit !== bs) return 1;
      return pairScore(copies);
    }
    case 'all_pair_major': return (isH(tile)||tile.value===1||tile.value===9) ? pairScore(copies) : 0;
    case 'all_pair_jade': {
      const ok = new Set(['dragon-green','bam-2','bam-3','bam-4','bam-6','bam-8']);
      return ok.has(k) ? pairScore(copies) + 3 : 0;
    }
    case 'all_pair_ruby_jade': {
      if (tile.suit !== 'bam' && tile.suit !== 'dragon') return 0;
      const pri = ['dragon-red','dragon-green'];
      return pri.includes(k) ? pairScore(copies) + 5 : pairScore(copies);
    }
    // ── Exact composition ──
    case 'sparrows_sanctuary': {
      const need = {'bam-1':4,'bam-2':2,'bam-3':2,'bam-4':2,'bam-6':2,'bam-8':2};
      const n = need[k]; if (!n) return 0;
      return copies < n ? 15 : copies === n ? 8 : 0;
    }
    case 'willingdon_club': {
      const need = {'dragon-green':1,'dragon-red':1,'dragon-white':1,'wind-N':1,'wind-E':1,'wind-W':1,'wind-S':1,'char-8':1,'bam-1':1,'bam-2':1,'circ-1':2,'circ-9':1,'circ-7':1};
      const n = need[k]; if (!n) return 0;
      return copies < n ? 15 : copies === n ? 8 : 0;
    }
    case 'unique_wonder': {
      const req = ['char-1','char-9','bam-1','bam-9','circ-1','circ-9','wind-E','wind-S','wind-W','wind-N','dragon-green','dragon-red','dragon-white'];
      return req.includes(k) ? 12 : 0;
    }
    // ── Bamboo suites ──
    case 'imperial_jade':
      if (k==='dragon-green') return pungScore(copies)+2;
      return ['bam-2','bam-3','bam-4','bam-6','bam-8'].includes(k) ? pairScore(copies)+2 : 0;
    case 'royal_ruby':
      if (k==='dragon-red') return pungScore(copies)+2;
      return ['bam-1','bam-5','bam-7','bam-9'].includes(k) ? pairScore(copies)+2 : 0;
    case 'lily_of_the_valley':
      if (k==='dragon-green'||k==='dragon-white') return pungScore(copies);
      return ['bam-2','bam-3','bam-4','bam-6','bam-8'].includes(k) ? pairScore(copies)+2 : 0;
    case 'red_lily':
      if (k==='dragon-red'||k==='dragon-white') return pungScore(copies);
      return ['bam-1','bam-5','bam-7','bam-9'].includes(k) ? pairScore(copies)+2 : 0;
    // ── Wind/dragon pung hands ──
    case 'four_blessings':   return tile.suit==='wind' ? pungScore(copies) : pairScore(copies);
    case 'all_winds_dragons': return isH(tile) ? pungScore(copies) : 0;
    case 'windy_dragons':
      if (tile.suit==='dragon') return pungScore(copies);
      if (tile.suit==='wind')   return pairScore(copies)+2;
      return 0;
    case 'three_scholars':   return tile.suit==='dragon' ? pungScore(copies)+2 : (copies>=2?8:5);
    case 'dragon_fly_1':     return tile.suit==='dragon' ? 12 : pungScore(copies);
    case 'dragon_fly_2':
      if (tile.suit==='dragon') return pungScore(copies)+2;
      return (isN(tile)&&tile.value<=7) ? 8 : 1;
    case 'apple_blossom':
      if (k==='dragon-white') return pungScore(copies);
      if (k==='dragon-green') return pairScore(copies);
      return (isN(tile)&&tile.value<=7) ? 8 : 1;
    case 'mixed_blossom':
      if (tile.suit==='dragon'&&tile.value!=='white') return copies>=3?15:copies>=2?10:8;
      return (isN(tile)&&tile.value<=7) ? 8 : 1;
    // ── Run-heavy ──
    case 'hitlers_blunder':
      if (isH(tile)) return 12;
      return (isN(tile)&&tile.value<=7) ? 10 : 0;
    case 'gerties_garter': {
      if (!isN(tile)||tile.value>7) return 0;
      const sc={}; for(const t of hand){if(isN(t)&&t.value<=7)sc[t.suit]=(sc[t.suit]||0)+1;}
      const top2=new Set(Object.entries(sc).sort((a,b)=>b[1]-a[1]).slice(0,2).map(e=>e[0]));
      return top2.has(tile.suit)?12:1;
    }
    case 'gretas_garden':
    case 'seventh_heaven':
      if (isH(tile)) return 12;
      return (isN(tile)&&tile.value<=7) ? 10 : 0;
    case 'wriggly_snake': {
      if (tile.suit==='wind') return 12;
      const bs = bestSuit();
      return tile.suit===bs ? 10 : 1;
    }
    case 'hitlers_blunder': return isH(tile)?12:(isN(tile)&&tile.value<=7?10:0);
    case 'roberts':
      if (k==='dragon-red'||k==='dragon-green') return 12;
      if (k==='dragon-white') return pairScore(copies);
      return (isN(tile)&&tile.value<=7) ? 10 : 0;
    case 'windy_chows':
      if (tile.suit==='wind') return 12;
      return (isN(tile)&&tile.value<=7) ? 8 : 2;
    case 'bomb_shell':
      if (tile.suit==='dragon') return 12;
      if (tile.suit==='wind')   return pairScore(copies);
      return (isN(tile)&&tile.value<=7) ? 8 : 2;
    case 'three_philosophers':
      if (tile.suit==='dragon') return 12;
      if (tile.suit==='wind')   return pairScore(copies)+2;
      return (isN(tile)&&tile.value<=7) ? 8 : 2;
    case 'windy_wonders':
      if (tile.suit==='wind') return copies>=3?15:copies>=2?10:8;
      return (isN(tile)&&tile.value<=7) ? 8 : 1;
    case 'windy_chee':
      if (tile.suit==='wind') return copies>=2?12:10;
      return (isN(tile)&&tile.value<=7) ? 8 : 2;
    case 'hovering_angels':
      if (tile.suit==='wind')   return copies>=3?15:10;
      if (tile.suit==='dragon') return pairScore(copies);
      return (isN(tile)&&tile.value<=7) ? 8 : 2;
    case 'little_bastard':
      if (isTerm(tile)) return pairScore(copies)+2;
      return (isN(tile)&&tile.value<=7) ? 8 : 1;
    case 'silly_bee':
      if (isN(tile)&&!isTerm(tile)) return copies>=2?12:8;
      return isN(tile) ? 5 : 1;
    // ── One-suit pung hands ──
    case 'purity_hand': {
      if (!isN(tile)) return 0;
      const bs = bestSuit(); if (tile.suit!==bs) return 0;
      return pungScore(copies);
    }
    case 'chinese_odds': {
      if (!isN(tile)||tile.value%2===0) return 0;
      const sc={}; for(const t of hand){if(isN(t)&&t.value%2===1)sc[t.suit]=(sc[t.suit]||0)+1;}
      const bs=Object.entries(sc).sort((a,b)=>b[1]-a[1])[0]?.[0];
      return tile.suit!==bs ? 0 : pungScore(copies);
    }
    case 'heads_tails':
      if (tile.suit==='wind') return pairScore(copies);
      return (isN(tile)&&(tile.value===1||tile.value===9)) ? pungScore(copies) : 0;
    case 'all_honour_hand': {
      if (!isH(tile)&&!(isN(tile)&&(tile.value===1||tile.value===9))) return 0;
      if (isN(tile)) { const bs=bestSuit(); if(tile.suit!==bs) return 0; }
      return pungScore(copies);
    }
    case 'ordinary_suit_hand': {
      const bs = bestSuit(); if (isN(tile)&&tile.suit!==bs) return 0;
      return tileUseful(tile, hand) + 5;
    }
    case 'western_command': return copies>=3?15:copies>=2?10:tileUseful(tile,hand);
    case 'mixed_pung':
    case 'buried_treasure_d': return pungScore(copies);
    case 'buried_treasure': {
      const bs = bestSuit(); if (isN(tile)&&tile.suit!==bs) return 0;
      return tileUseful(tile, hand) + 3;
    }
    case 'run_pung_pair': {
      const bs = bestSuit(); if (!isN(tile)||tile.suit!==bs) return 0;
      return copies>=3?15:copies>=2?10:8;
    }
    case 'eternal_triangle':
      if (isH(tile)) return copies===2?12:copies===1?10:3;
      return copies>=2?10:6;
    case 'red_lantern':
      if (k==='dragon-red') return copies>=3?15:12;
      if (tile.suit==='wind') return pungScore(copies);
      return (isN(tile)&&tile.value<=7) ? copies>=2?10:8 : 0;
    case 'windy_nines':
      if (tile.suit==='wind') return copies>=2?12:10;
      return (isN(tile)&&tile.value===9) ? pungScore(copies) : 0;
    case 'windy_ones':
      if (tile.suit==='wind') return copies>=2?12:10;
      return (isN(tile)&&tile.value===1) ? pungScore(copies) : 0;
    case 'gates_of_heaven': {
      const bs = bestSuit(); if (!isN(tile)||tile.suit!==bs) return 0;
      return (tile.value===1||tile.value===9) ? pungScore(copies) : copies>=2?10:8;
    }
    case 'golden_staircase':
      if (isH(tile)) return pungScore(copies);
      { const bs = bestSuit(); return tile.suit===bs ? 10 : 1; }
    case 'little_robert': {
      if (tile.suit==='wind') return pairScore(copies);
      const bs = bestSuit(); if (!isN(tile)||tile.suit!==bs) return 0;
      return copies>=3?12:8;
    }
    case 'triple_knitting': {
      if (!isN(tile)) return 0;
      const v = tile.value;
      const suitsWithV = ['char','bam','circ'].filter(s => hand.some(t => t.suit===s&&t.value===v)).length;
      return suitsWithV>=2?12:suitsWithV===1?8:3;
    }
    case 'ringlet': return tileUseful(tile, hand) + 2;
    default:           return tileUseful(tile, hand);
  }
}

function botPickDiscard(G, player) {
  if (G.westRoundEnabled) {
    let westReport = null;
    const idx = WestBot.pickDiscardIndex(G, player, {
      difficulty: normalizeBotDifficulty(G.botDifficulty),
      onDecision: report => { westReport = report; },
    });
    recordBotDecision(G, player, 'discard', {
      mode: G.northWestRoundEnabled ? 'north-west' : 'west',
      tile: tileKey((G.hands[player] || [])[idx] || {}),
      idx,
      ...(westReport || {}),
    });
    return idx;
  }
  const card = G.southRoundEnabled && G.southChosenCards && G.southChosenCards[player];
  const hand = G.hands[player];

  if (G.americanRoundEnabled) {
    const plan = getAmericanDiscardPlan(G, player);
    const tile = hand[plan.idx];
    recordBotDecision(G, player, 'discard', {
      mode: 'american',
      tile: tile ? americanBotTileKey(tile) : '',
      idx: plan.idx,
      cached: !!plan.cached,
      ...(plan.report || {}),
    });
    return plan.idx;
  }

  if (G.passportEnabled && !card) {
    const difficulty = normalizeBotDifficulty(G.botDifficulty);
    const planKey = `${difficulty}::${passportBotCacheKey(hand, G.displayed[player] || [])}`;
    if (_passportDiscardPlanCache.has(planKey)) {
      const cachedIdx = _passportDiscardPlanCache.get(planKey);
      if (Number.isInteger(cachedIdx) && cachedIdx >= 0 && cachedIdx < hand.length) {
        recordBotDecision(G, player, 'discard', {
          mode: 'passport',
          tile: tileKey(hand[cachedIdx]),
          idx: cachedIdx,
          cached: true,
        });
        return cachedIdx;
      }
    }

    let bestIdx = 0;
    let bestScore = -100000;
    let bestReport = null;
    hand.forEach((_, idx) => {
      const tile = hand[idx];
      if (isBonus(tile)) return;
      const remaining = hand.filter((__, i) => i !== idx);
      const base = passportBotDiscardScore(remaining, G.displayed[player] || []);
      const breakdown = botCandidateBreakdown(G, player, remaining, base, tile, { displayedMelds: G.displayed[player] || [] });
      const score = breakdown.score;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = idx;
        bestReport = { tile: tileKey(tile), idx, ...breakdown };
      }
    });
    cacheSetWithLimit(_passportDiscardPlanCache, planKey, bestIdx);
    if (bestReport) {
      recordBotDecision(G, player, 'discard', { mode: 'passport', ...bestReport });
    }
    return bestIdx;
  }

  let bestIdx = 0, bestScore = -100000;
  let bestReport = null;
  hand.forEach((t, i) => {
    if (isBonus(t)) return;
    const remaining = hand.filter((_, idx) => idx !== i);
    const base = card
      ? southBotStateScore(G, player, card, remaining, G.displayed[player] || [])
      : classicBotStateScore(remaining, G.displayed[player] || []);
    const breakdown = botCandidateBreakdown(G, player, remaining, base, t, { displayedMelds: G.displayed[player] || [], card });
    const score = breakdown.score;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
      bestReport = { tile: tileKey(t), idx: i, ...breakdown };
    }
  });
  if (bestReport) {
    recordBotDecision(G, player, 'discard', { mode: card ? 'south' : 'classic', ...bestReport });
  }
  return bestIdx;
}

function precomputePassportBotDiscardPlan(G, player) {
  if (!G || !G.passportEnabled || G.southRoundEnabled) return;
  const hand = G.hands[player] || [];
  if (!hand.length) return;
  const planKey = `${normalizeBotDifficulty(G.botDifficulty)}::${passportBotCacheKey(hand, G.displayed[player] || [])}`;
  if (_passportDiscardPlanCache.has(planKey)) return;
  botPickDiscard(G, player);
}

function queuePassportDiscardPrecompute(room, G, player) {
  if (!G || !G.passportEnabled || G.southRoundEnabled) return;
  setTimeout(() => {
    if (!room.G || room.G !== G || G.gameOver) return;
    precomputePassportBotDiscardPlan(G, player);
  }, 0);
}

function precomputeAmericanBotDiscardPlan(G, player) {
  if (!G?.americanRoundEnabled) return;
  const hand = G.hands[player] || [];
  if (!hand.length) return;
  const planKey = americanBotCacheKey(G, player);
  if (_americanDiscardPlanCache.has(planKey)) return;
  getAmericanDiscardPlan(G, player, { force: true });
}

function queueAmericanDiscardPrecompute(room, G, player) {
  if (!G?.americanRoundEnabled) return;
  setTimeout(() => {
    if (!room.G || room.G !== G || G.gameOver) return;
    precomputeAmericanBotDiscardPlan(G, player);
  }, 0);
}

// ─── ROOM HELPERS ────────────────────────────────────────────────────────────
const rooms = {};
function generateCode() { return Math.random().toString(36).substring(2, 6).toUpperCase(); }
function getSeat(room, socketId) { return room.players.find(p => p.id === socketId)?.seat || null; }
function isBot(room, seat) { return !!(room.players.find(p => p.seat === seat)?.isBot); }
function firebaseReady() { return !!(process.env.FIREBASE_PROJECT_ID && admin.apps.length); }
function assignRandomInitialSeats(room) {
  if (!room || !Array.isArray(room.players) || room.players.length !== 4) return;
  const shuffledSeats = shuffle([...PLAYERS]);
  const windBySeat = { south: 'S', east: 'E', north: 'N', west: 'W' };
  const seatLabel = { south: 'South', east: 'East', north: 'North', west: 'West' };

  room.players = room.players.map((player, idx) => {
    const seat = shuffledSeats[idx];
    return {
      ...player,
      seat,
      wind: windBySeat[seat],
      name: player.isBot ? `Bot (${seatLabel[seat]})` : player.name,
    };
  });
}

// ─── STATS ──────────────────────────────────────────────────────────────────
function getModeKey(G) {
  if (G?.northWestRoundEnabled) return 'north-west';
  if (G?.americanRoundEnabled) return 'american';
  if (G?.northRoundEnabled) return 'north';
  if (G?.westRoundEnabled) return 'west';
  if (G?.southRoundEnabled) return 'south';
  if (G?.passportEnabled) return 'passport';
  return 'classic';
}

function getVariantKey(G) {
  const mode = getModeKey(G);
  if (mode === 'north-west') return 'north_west';
  if (mode === 'american') return 'american_nmjl';
  if (mode === 'north') return 'north_east';
  if (mode === 'west') return 'west_goulash';
  if (mode === 'south') return 'south_cards';
  if (mode === 'passport') return 'passport_east';
  return 'classic_east';
}

function emptySeatStats() {
  return {
    draws: 0,
    discards: 0,
    buys: 0,
    pungs: 0,
    chows: 0,
    kongs: 0,
    quints: 0,
    sextets: 0,
    jokerExchanges: 0,
    claimKongs: 0,
    selfKongs: 0,
    concealedKongs: 0,
    exposedKongs: 0,
    wrongMahjongs: 0,
    passedClaims: 0,
    flowersRevealed: 0,
    seasonsRevealed: 0,
    discardedBySuit: {},
    discardedByTile: {},
    claimedFrom: {},
  };
}

function initRoundStats(room) {
  if (!room?.G) return;
  const G = room.G;
  G.stats = {
    gameId: crypto.randomUUID ? crypto.randomUUID() : `${room.code}-${G.gameNum}-${Date.now()}`,
    roomCode: room.code,
    startedAtMs: Date.now(),
    mode: getModeKey(G),
    variant: getVariantKey(G),
    gameNum: G.gameNum,
    rotation: G.rotation,
    windMap: { ...G.windMap },
    scoresBefore: { ...G.scores },
    actions: PLAYERS.reduce((acc, seat) => {
      acc[seat] = emptySeatStats();
      return acc;
    }, {}),
    wrongMahjongEvents: [],
  };
}

function bumpStat(G, seat, key, amount = 1) {
  if (!G?.stats?.actions?.[seat]) return;
  G.stats.actions[seat][key] = (G.stats.actions[seat][key] || 0) + amount;
}

function bumpNestedStat(G, seat, group, key, amount = 1) {
  if (!G?.stats?.actions?.[seat] || !key) return;
  const target = G.stats.actions[seat][group] || {};
  target[key] = (target[key] || 0) + amount;
  G.stats.actions[seat][group] = target;
}

function noteDiscardStat(G, seat, tile) {
  bumpStat(G, seat, 'discards');
  if (!tile) return;
  bumpNestedStat(G, seat, 'discardedBySuit', tile.suit);
  bumpNestedStat(G, seat, 'discardedByTile', tileKey(tile));
}

function noteClaimFromStat(G, claimant, fromSeat) {
  if (!fromSeat) return;
  bumpNestedStat(G, claimant, 'claimedFrom', fromSeat);
}

function noteBonusStats(G) {
  if (!G?.stats?.actions) return;
  PLAYERS.forEach(seat => {
    const bonus = G.bonus?.[seat] || [];
    G.stats.actions[seat].flowersRevealed = bonus.filter(t => t.suit === 'flower').length;
    G.stats.actions[seat].seasonsRevealed = bonus.filter(t => t.suit === 'season').length;
  });
}

function participantSnapshot(room) {
  return PLAYERS.map(seat => {
    const player = room.players.find(p => p.seat === seat) || {};
    return {
      seat,
      uid: player.uid || null,
      name: player.name || seat,
      isBot: !!player.isBot,
      abandoned: !!player.abandoned,
      wind: room.G?.windMap?.[seat] || seat,
    };
  });
}

function buildModeMetadata(G, winner, scoreData) {
  const meta = {
    passport: null,
    south: null,
    west: null,
    north: null,
    american: null,
  };
  if (G.passportEnabled) {
    meta.passport = {
      claim: G.winningPassportInfo?.passportClaim || null,
      passportSlotSizes: (G.winningPassportInfo?.passportSlots || []).map(s => s.length),
      remainingSlotSizes: (G.winningPassportInfo?.remainingSlots || []).map(s => s.length),
    };
  }
  if (G.southRoundEnabled) {
    meta.south = {
      winningCardId: winner ? (G.southChosenCards?.[winner]?.id || null) : null,
      winningCardName: winner ? (G.southChosenCards?.[winner]?.name || null) : null,
      chosenCards: PLAYERS.reduce((acc, seat) => {
        acc[seat] = G.southChosenCards?.[seat]?.name || null;
        return acc;
      }, {}),
    };
  }
  if (G.westRoundEnabled) {
    meta.west = {
      category: winner ? (scoreData?.scoreByPlayer?.[winner]?.category || null) : null,
      calling: { ...(G.calling || {}) },
      concealedKongCounts: PLAYERS.reduce((acc, seat) => {
        acc[seat] = (G.concealedKongs?.[seat] || []).length;
        return acc;
      }, {}),
      bonusCounts: PLAYERS.reduce((acc, seat) => {
        acc[seat] = (G.bonus?.[seat] || []).length;
        return acc;
      }, {}),
      jokerNumber: G.northWestRoundEnabled ? (G.northWestJokerNumber || null) : null,
    };
  }
  if (G.northRoundEnabled) {
    meta.north = {
      claims: G.winningNorthInfo?.claims || [],
      passportSlotSizes: (G.winningNorthInfo?.passportSlots || []).map(group => group.map(s => s.length)),
      remainderSize: G.winningNorthInfo?.remainderSlot?.length || 0,
    };
  }
  if (G.americanRoundEnabled) {
    meta.american = {
      jokerCount: G.wall?.filter(t => t.suit === 'joker').length || 0,
      card: null,
    };
  }
  return meta;
}

function buildRoundResult(room, { winner = null, scoreData = null, isSelfDraw = false, discarder = null, winningDiscard = null } = {}) {
  const G = room.G;
  noteBonusStats(G);
  const scoresAfter = { ...G.scores };
  const scoresBefore = { ...(G.stats?.scoresBefore || {}) };
  const scoreDelta = {};
  PLAYERS.forEach(seat => {
    scoreDelta[seat] = (scoresAfter[seat] || 0) - (scoresBefore[seat] || 0);
  });

  return {
    gameId: G.stats?.gameId || `${room.code}-${G.gameNum}-${Date.now()}`,
    roomCode: room.code,
    gameNum: G.gameNum,
    mode: G.stats?.mode || getModeKey(G),
    variant: G.stats?.variant || getVariantKey(G),
    startedAtMs: G.stats?.startedAtMs || null,
    endedAtMs: Date.now(),
    durationMs: G.stats?.startedAtMs ? Date.now() - G.stats.startedAtMs : null,
    rotation: G.rotation,
    windMap: { ...G.windMap },
    participants: participantSnapshot(room),
    winner,
    winnerUid: winner ? (room.players.find(p => p.seat === winner)?.uid || null) : null,
    winType: winner ? (isSelfDraw ? 'selfDraw' : 'discard') : 'draw',
    discardBy: discarder || null,
    winningDiscard: winningDiscard ? { suit: winningDiscard.suit, value: winningDiscard.value, key: tileKey(winningDiscard) } : null,
    scoresBefore,
    scoresAfter,
    scoreDelta,
    turnCount: G.globalDiscards.length,
    wallLeft: wallLeft(G),
    actions: G.stats?.actions || {},
    wrongMahjongEvents: G.stats?.wrongMahjongEvents || [],
    modeMetadata: buildModeMetadata(G, winner, scoreData),
    scoreData,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  };
}

function flattenMetricIncrements(prefix, obj, updates, amountMultiplier = 1) {
  Object.entries(obj || {}).forEach(([key, value]) => {
    if (!value) return;
    updates[`${prefix}.${sanitizeStatKey(key)}`] = admin.firestore.FieldValue.increment(value * amountMultiplier);
  });
}

function sanitizeStatKey(key) {
  return String(key || 'unknown').replace(/[.~*/[\]]/g, '_').replace(/\s+/g, '_') || 'unknown';
}

function cleanForFirestore(value) {
  if (value === undefined) return null;
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(cleanForFirestore);
  if (value.constructor && value.constructor.name !== 'Object') return value;
  return Object.entries(value).reduce((acc, [key, child]) => {
    acc[key] = cleanForFirestore(child);
    return acc;
  }, {});
}

function userStatsUpdateFor(result, participant) {
  const seat = participant.seat;
  const delta = result.scoreDelta?.[seat] || 0;
  const actions = result.actions?.[seat] || {};
  const won = result.winner === seat;
  const lost = !!result.winner && !won;
  const drew = !result.winner;
  const mode = result.mode || 'classic';
  const variant = result.variant || mode;
  const wind = participant.wind || seat;
  const updates = {
    totalPoints: admin.firestore.FieldValue.increment(delta),
    gamesPlayed: admin.firestore.FieldValue.increment(1),
    gamesWon: admin.firestore.FieldValue.increment(won ? 1 : 0),
    'stats.core.gamesPlayed': admin.firestore.FieldValue.increment(1),
    'stats.core.gamesCompleted': admin.firestore.FieldValue.increment(1),
    'stats.core.wins': admin.firestore.FieldValue.increment(won ? 1 : 0),
    'stats.core.losses': admin.firestore.FieldValue.increment(lost ? 1 : 0),
    'stats.core.draws': admin.firestore.FieldValue.increment(drew ? 1 : 0),
    'stats.core.netScore': admin.firestore.FieldValue.increment(delta),
    'stats.core.totalScoreGained': admin.firestore.FieldValue.increment(delta > 0 ? delta : 0),
    'stats.core.totalScoreLost': admin.firestore.FieldValue.increment(delta < 0 ? Math.abs(delta) : 0),
    'stats.core.timePlayedMs': admin.firestore.FieldValue.increment(result.durationMs || 0),
    ['stats.modes.' + sanitizeStatKey(mode) + '.gamesPlayed']: admin.firestore.FieldValue.increment(1),
    ['stats.modes.' + sanitizeStatKey(mode) + '.wins']: admin.firestore.FieldValue.increment(won ? 1 : 0),
    ['stats.modes.' + sanitizeStatKey(mode) + '.losses']: admin.firestore.FieldValue.increment(lost ? 1 : 0),
    ['stats.modes.' + sanitizeStatKey(mode) + '.draws']: admin.firestore.FieldValue.increment(drew ? 1 : 0),
    ['stats.modes.' + sanitizeStatKey(mode) + '.netScore']: admin.firestore.FieldValue.increment(delta),
    ['stats.variants.' + sanitizeStatKey(variant) + '.gamesPlayed']: admin.firestore.FieldValue.increment(1),
    ['stats.variants.' + sanitizeStatKey(variant) + '.wins']: admin.firestore.FieldValue.increment(won ? 1 : 0),
    ['stats.seats.' + sanitizeStatKey(seat) + '.gamesPlayed']: admin.firestore.FieldValue.increment(1),
    ['stats.seats.' + sanitizeStatKey(seat) + '.wins']: admin.firestore.FieldValue.increment(won ? 1 : 0),
    ['stats.winds.' + sanitizeStatKey(wind) + '.gamesPlayed']: admin.firestore.FieldValue.increment(1),
    ['stats.winds.' + sanitizeStatKey(wind) + '.wins']: admin.firestore.FieldValue.increment(won ? 1 : 0),
    'stats.actions.discards': admin.firestore.FieldValue.increment(actions.discards || 0),
    'stats.actions.draws': admin.firestore.FieldValue.increment(actions.draws || 0),
    'stats.actions.buys': admin.firestore.FieldValue.increment(actions.buys || 0),
    'stats.actions.pungs': admin.firestore.FieldValue.increment(actions.pungs || 0),
    'stats.actions.chows': admin.firestore.FieldValue.increment(actions.chows || 0),
    'stats.actions.kongs': admin.firestore.FieldValue.increment(actions.kongs || 0),
    'stats.actions.claimKongs': admin.firestore.FieldValue.increment(actions.claimKongs || 0),
    'stats.actions.selfKongs': admin.firestore.FieldValue.increment(actions.selfKongs || 0),
    'stats.actions.concealedKongs': admin.firestore.FieldValue.increment(actions.concealedKongs || 0),
    'stats.actions.exposedKongs': admin.firestore.FieldValue.increment(actions.exposedKongs || 0),
    'stats.actions.wrongMahjongs': admin.firestore.FieldValue.increment(actions.wrongMahjongs || 0),
    'stats.actions.flowersRevealed': admin.firestore.FieldValue.increment(actions.flowersRevealed || 0),
    'stats.actions.seasonsRevealed': admin.firestore.FieldValue.increment(actions.seasonsRevealed || 0),
    'stats.winTypes.selfDrawWins': admin.firestore.FieldValue.increment(won && result.winType === 'selfDraw' ? 1 : 0),
    'stats.winTypes.discardWins': admin.firestore.FieldValue.increment(won && result.winType === 'discard' ? 1 : 0),
    'stats.winTypes.dealtWinningDiscard': admin.firestore.FieldValue.increment(result.discardBy === seat ? 1 : 0),
    lastPlayedAt: admin.firestore.FieldValue.serverTimestamp(),
  };

  if (won) {
    updates['stats.core.biggestWin'] = admin.firestore.FieldValue.increment(0);
    updates['stats.winTypes.exposedHandWins'] = admin.firestore.FieldValue.increment((result.actions?.[seat]?.pungs || result.actions?.[seat]?.chows || result.actions?.[seat]?.kongs) ? 1 : 0);
  }
  if (mode === 'passport') {
    const claim = result.modeMetadata?.passport?.claim || 'unknown';
    updates['stats.passport.gamesPlayed'] = admin.firestore.FieldValue.increment(1);
    updates['stats.passport.wins'] = admin.firestore.FieldValue.increment(won ? 1 : 0);
    updates['stats.passport.winsByType.' + sanitizeStatKey(claim)] = admin.firestore.FieldValue.increment(won ? 1 : 0);
    updates['stats.passport.failedDeclarations'] = admin.firestore.FieldValue.increment(actions.wrongMahjongs || 0);
  }
  if (mode === 'south') {
    const cardName = result.modeMetadata?.south?.chosenCards?.[seat] || 'unknown';
    updates['stats.south.gamesPlayed'] = admin.firestore.FieldValue.increment(1);
    updates['stats.south.wins'] = admin.firestore.FieldValue.increment(won ? 1 : 0);
    updates['stats.south.selectedCards.' + sanitizeStatKey(cardName)] = admin.firestore.FieldValue.increment(1);
    if (won) {
      const winningCard = result.modeMetadata?.south?.winningCardName || 'unknown';
      updates['stats.south.winsByCard.' + sanitizeStatKey(winningCard)] = admin.firestore.FieldValue.increment(1);
    }
  }
  if (mode === 'west' || mode === 'north-west') {
    const category = result.modeMetadata?.west?.category || 'unknown';
    updates['stats.west.gamesPlayed'] = admin.firestore.FieldValue.increment(1);
    updates['stats.west.wins'] = admin.firestore.FieldValue.increment(won ? 1 : 0);
    updates['stats.west.winsByCategory.' + sanitizeStatKey(category)] = admin.firestore.FieldValue.increment(won ? 1 : 0);
    if (mode === 'north-west') {
      const joker = result.modeMetadata?.west?.jokerNumber || 'unknown';
      updates['stats.northWest.gamesPlayed'] = admin.firestore.FieldValue.increment(1);
      updates['stats.northWest.wins'] = admin.firestore.FieldValue.increment(won ? 1 : 0);
      updates['stats.northWest.jokers.' + sanitizeStatKey(String(joker))] = admin.firestore.FieldValue.increment(1);
    }
  }

  flattenMetricIncrements('stats.tiles.discardedBySuit', actions.discardedBySuit, updates);
  flattenMetricIncrements('stats.tiles.discardedByTile', actions.discardedByTile, updates);
  flattenMetricIncrements('stats.social.claimedFrom', actions.claimedFrom, updates);
  return updates;
}

async function persistRoundStats(room, result) {
  if (!firebaseReady() || !room?.G || room.G.statsPersisted || room.G.statsPersisting) return;
  room.G.statsPersisting = true;
  try {
    const db = adminDb();
    const batch = db.batch();
    batch.set(db.collection('gameResults').doc(result.gameId), cleanForFirestore(result));
    result.participants
      .filter(p => p.uid && !p.isBot && !p.abandoned)
      .forEach(p => {
        batch.update(db.collection('users').doc(p.uid), userStatsUpdateFor(result, p));
        batch.set(
          db.collection('users').doc(p.uid).collection('gameResults').doc(result.gameId),
          {
            gameId: result.gameId,
            mode: result.mode,
            variant: result.variant,
            seat: p.seat,
            wind: p.wind,
            winner: result.winner,
            won: result.winner === p.seat,
            scoreDelta: result.scoreDelta?.[p.seat] || 0,
            endedAtMs: result.endedAtMs,
            createdAt: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      });
    await batch.commit();
    room.G.statsPersisted = true;
  } catch (e) {
    console.error('Stats persistence failed:', e);
  } finally {
    room.G.statsPersisting = false;
  }
}

async function persistPlayerAbandonment(room, player) {
  if (!firebaseReady() || !player?.uid) return;
  try {
    await adminDb().collection('users').doc(player.uid).update({
      'stats.core.gamesAbandoned': admin.firestore.FieldValue.increment(1),
      ['stats.modes.' + sanitizeStatKey(getModeKey(room.G)) + '.gamesAbandoned']: admin.firestore.FieldValue.increment(1),
      lastPlayedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  } catch (e) {
    console.error('Abandonment stats failed:', e);
  }
}

// ─── STATE BROADCAST ─────────────────────────────────────────────────────────
/**
 * Build sanitised game state for one seat.
 * Opponent hands become facedown placeholder arrays (right count, no tile data).
 */
function buildStateFor(G, seat, room) {
  const hands = {};
  PLAYERS.forEach(p => {
    hands[p] = p === seat
      ? G.hands[p]
      : G.hands[p].map((_, i) => ({ id: -(i + 1), suit: 'back', value: 0 }));
  });
  const receivedExchanges = G.receivedExchanges || { east: [], south: [], west: [], north: [] };
  const visibleReceivedExchanges = isAmericanBlindPhase(G)
    ? PLAYERS.reduce((acc, p) => {
        acc[p] = p === seat
          ? (receivedExchanges[p] || [])
          : (receivedExchanges[p] || []).map((t, i) => ({
              id: -7000 - i,
              suit: 'back',
              value: 0,
              _from: t._from,
              _inHand: t._inHand,
              _blind: true,
            }));
        return acc;
      }, {})
    : receivedExchanges;
  const myPhase = G.humanPhase[seat] || 'wait';
  const inDecl = G.declWindowFor.has(seat);
  // Build player name map so the client can label opponents
  const playerNames = {};
  room.players.forEach(p => { playerNames[p.seat] = p.name; });

  return {
    hands,
    receivedExchanges: visibleReceivedExchanges,
    globalDiscards: G.globalDiscards,
    displayed: G.displayed,
    bonus: (() => {
      if (!shouldMaskBonusTiles(G) || G.westRevealAll) return G.bonus;
      const masked = {};
      PLAYERS.forEach(p => {
        masked[p] = p === seat
          ? G.bonus[p]
          : G.bonus[p].map((_, i) => ({ id: -9000 - i, suit: 'back', value: 0 }));
      });
      return masked;
    })(),
    concealedKongs: (() => {
      const out = {};
      PLAYERS.forEach(p => {
        const exposedEnough = G.westRoundEnabled && (G.westRevealAll || westExposedPungKongCount(G, p) >= 3);
        out[p] = (p === seat || exposedEnough)
          ? (G.concealedKongs?.[p] || [])
          : (G.concealedKongs?.[p] || []).map((set, si) => set.map((_, i) => ({ id: -8000 - (si * 10) - i, suit: 'back', value: 0 })));
      });
      return out;
    })(),
    scores: G.scores,
    dead: G.dead,
    currentPlayer: G.currentPlayer,
    lastDiscard: G.lastDiscard,
    lastDiscardPlayer: G.lastDiscardPlayer,
    humanPhase: myPhase,
    declWindow: inDecl,
    declWindowTimeLeft: G.declWindowDeadline ? Math.max(0, G.declWindowDeadline - Date.now()) : null,
    declaringMahjong: G.declaringMahjong,
    windMap: G.windMap,
    turnOrder: G.turnOrder,
    gameNum: G.gameNum,
    rotation: G.rotation,
    wallLeft: wallLeft(G),
    mySeat: seat,
    playerNames,
    passportEnabled: G.passportEnabled || false,
    botDifficulty: normalizeBotDifficulty(G.botDifficulty),
    southRoundEnabled: G.southRoundEnabled || false,
    westRoundEnabled: G.westRoundEnabled || false,
    northRoundEnabled: G.northRoundEnabled || false,
    northWestRoundEnabled: G.northWestRoundEnabled || false,
    americanRoundEnabled: G.americanRoundEnabled || false,
    northWestJokerNumber: G.northWestJokerNumber || null,
    globalPhase: G.globalPhase || null,
    americanCourtesyPassCount: G.americanCourtesyFinalCounts?.[seat] || 0,
    americanCourtesyCounts: G.americanCourtesyCounts || null,
    americanCharleston2Votes: G.americanCharleston2Votes || null,
    // Pre-computed action flags (client can also compute locally; these are authoritative)
    canBuyNow: !G.americanRoundEnabled && !G.declaringMahjong && canBuyTile(G, seat),
    canKongNow: !G.declaringMahjong && (
      G.americanRoundEnabled
        ? (inDecl && canAmericanClaimSet(G, seat, G.lastDiscard, 'kong'))
        : ((inDecl && canClaimKong(G, seat, G.lastDiscard)) || canSelfKong(G, seat))
    ),
    canPungNow: !G.declaringMahjong && inDecl && (
      G.americanRoundEnabled
        ? canAmericanClaimSet(G, seat, G.lastDiscard, 'pung')
        : canPung(G, seat, G.lastDiscard)
    ),
    canQuintNow: !G.declaringMahjong && G.americanRoundEnabled && inDecl && canAmericanClaimSet(G, seat, G.lastDiscard, 'quint'),
    canSextetNow: !G.declaringMahjong && G.americanRoundEnabled && inDecl && canAmericanClaimSet(G, seat, G.lastDiscard, 'sextet'),
    canJokerExchangeNow: !G.declaringMahjong && G.americanRoundEnabled && G.currentPlayer === seat && myPhase === 'discard' && !!G.jokerExchangeAvailable?.[seat],
    canChowNow: !G.americanRoundEnabled && !G.westRoundEnabled && !G.declaringMahjong && inDecl && canChowFrom(G, seat, G.lastDiscard, G.lastDiscardPlayer),
    canMahjongNow: !G.declaringMahjong && ((inDecl && !(G.americanRoundEnabled && isAmericanJoker(G.lastDiscard)) && canWinCheck(G, seat, G.lastDiscard)) ||
      (myPhase === 'discard' && canWinCheck(G, seat))),
    southCardOptions: (G.globalPhase === 'card_select') ? (G.southCardOptions[seat] || []) : null,
    southChosenCard: G.southChosenCards ? (G.southChosenCards[seat] || null) : null,
  };
}
function broadcastState(room) {
  if (!room || !room.code || !room.G) return;
  room.players.forEach(p => {
    if (p.isBot || !p.id) return;
    io.to(p.id).emit('gameState', buildStateFor(room.G, p.seat, room));
  });
}

// ─── GAME FLOW ───────────────────────────────────────────────────────────────
// ─── GAME FLOW AND EXCHANGES (SOUTH ROUND) ───────────────────────────────────

function startExchangePhase(room, phaseName) {
  const G = room.G;
  G.globalPhase = phaseName;
  if (G.americanRoundEnabled && phaseName === 'american_charleston_2_prompt') {
    G.americanCharleston2Votes = { east: null, south: null, west: null, north: null };
    PLAYERS.forEach(p => { G.humanPhase[p] = isBot(room, p) ? 'exchange_wait' : 'american_charleston_prompt'; });
    broadcastState(room);
    scheduleAmericanCharleston2BotVotes(room);
    return;
  }
  if (G.americanRoundEnabled && phaseName === 'american_courtesy_prompt') {
    G.americanCourtesyCounts = { east: null, south: null, west: null, north: null };
    G.americanCourtesyFinalCounts = { east: 0, south: 0, west: 0, north: 0 };
    PLAYERS.forEach(p => { G.humanPhase[p] = isBot(room, p) ? 'exchange_wait' : 'american_courtesy_count'; });
    broadcastState(room);
    scheduleAmericanCourtesyBotCounts(room);
    return;
  }
  if (G.americanRoundEnabled && phaseName === 'american_courtesy_select') {
    PLAYERS.forEach(p => {
      const count = G.americanCourtesyFinalCounts?.[p] || 0;
      G.exchangeSelections[p] = count > 0 ? null : [];
      G.humanPhase[p] = count > 0 ? 'exchange_pick' : 'exchange_wait';
    });
    broadcastState(room);
    scheduleBotExchange(room);
    checkExchangeComplete(room);
    return;
  }
  PLAYERS.forEach(p => { 
    G.exchangeSelections[p] = null; 
    G.humanPhase[p] = 'exchange_pick'; 
  });
  const isPrompt = isSouthDealerPromptPhase(phaseName);
  if (isPrompt) {
    // Only East decides
    PLAYERS.forEach(p => { G.humanPhase[p] = 'exchange_wait'; });
  }
  broadcastState(room);

  // Bots handle their exchanges/prompts automatically
  if (isPrompt) {
    const eastSeat = Object.keys(G.windMap).find(k => G.windMap[k] === 'east');
    if (isBot(room, eastSeat)) scheduleBotDealerDecision(room);
  } else {
    scheduleBotExchange(room);
  }
}

function scheduleAmericanCharleston2BotVotes(room) {
  setTimeout(() => {
    const G = room.G;
    if (!G || G.gameOver || G.globalPhase !== 'american_charleston_2_prompt') return;
    PLAYERS.forEach(p => {
      if (isBot(room, p) && G.americanCharleston2Votes[p] == null) {
        G.americanCharleston2Votes[p] = true;
      }
    });
    resolveAmericanCharleston2Votes(room);
  }, BOT_THINK);
}

function scheduleAmericanCourtesyBotCounts(room) {
  setTimeout(() => {
    const G = room.G;
    if (!G || G.gameOver || G.globalPhase !== 'american_courtesy_prompt') return;
    PLAYERS.forEach(p => {
      if (isBot(room, p) && G.americanCourtesyCounts[p] == null) {
        G.americanCourtesyCounts[p] = 1;
      }
    });
    resolveAmericanCourtesyCounts(room);
  }, BOT_THINK);
}

function scheduleBotDealerDecision(room) {
  setTimeout(() => {
    if (room.G.gameOver) return;
    const phase = room.G.globalPhase;
    let decision = 'no';
    const eastSeat = Object.keys(room.G.windMap).find(k => room.G.windMap[k] === 'east');
    if (eastSeat && shouldBotTakeSouthPrompt(room.G, eastSeat, phase)) decision = 'yes';

    resolveDealerDecision(room, decision);
  }, BOT_THINK);
}

function scheduleBotExchange(room) {
  setTimeout(() => {
    const G = room.G;
    if (G.gameOver) return;
    PLAYERS.forEach(p => {
      if (isBot(room, p) && !G.exchangeSelections[p]) {
        const needed = G.globalPhase === 'american_courtesy_select'
          ? (G.americanCourtesyFinalCounts?.[p] || 0)
          : 3;
        if (needed === 0) {
          G.exchangeSelections[p] = [];
        } else if (G.southRoundEnabled) {
          G.exchangeSelections[p] = pickSouthExchangeTileIds(G, p, 3);
        } else if (G.americanRoundEnabled) {
          const maxCount = isAmericanBlindPhase(G)
            ? Math.min(needed, (G.hands[p] || []).filter(t => !isAmericanJoker(t)).length, Math.floor(Math.random() * (needed + 1)))
            : needed;
          G.exchangeSelections[p] = pickAmericanExchangeTileIds(G, p, maxCount);
        } else {
          const hand = [...G.hands[p].filter(t => !isBonus(t))];
          shuffle(hand);
          G.exchangeSelections[p] = hand.slice(0, needed).map(t => t.id);
        }
        G.humanPhase[p] = 'exchange_wait';
      }
    });
    checkExchangeComplete(room);
  }, BOT_THINK);
}

function resolveExchangePasses(G, room = null) {
  const passing = {};
  PLAYERS.forEach(p => {
    const ids = G.exchangeSelections[p] || [];
    const extractedById = new Map();
    if (!G.receivedExchanges) G.receivedExchanges = {east:[],south:[],west:[],north:[]};

    // Remove all selected IDs from receivedExchanges first so panel-held tiles
    // are no longer available there.
    G.receivedExchanges[p] = (G.receivedExchanges[p] || []).filter(t => {
      if (ids.includes(t.id)) {
        extractedById.set(t.id, { ...t, _inHand: undefined, _from: undefined });
        return false;
      }
      return true;
    });

    // Remove all selected IDs from the actual hand as well. If the same tile had
    // already been picked up from receivedExchanges, it can exist in both places
    // and must be removed from both to avoid duplicate ownership.
    G.hands[p] = G.hands[p].filter(t => {
      if (ids.includes(t.id)) {
        if (!extractedById.has(t.id)) {
          extractedById.set(t.id, { ...t, _inHand: undefined, _from: undefined });
        }
        return false;
      }
      return true;
    });

    passing[p] = ids.map(id => extractedById.get(id)).filter(Boolean);

    // merge any un-passed received tiles into core hand
    if (G.receivedExchanges[p].length > 0) {
      G.receivedExchanges[p].forEach(t => {
        if (!t._inHand) G.hands[p].push({ ...t, _inHand: undefined, _from: undefined });
      });
      G.receivedExchanges[p] = [];
      replaceBonusTiles(G, p, room);
    }
    G.hands[p].sort(tileSort);
  });
  return passing;
}

function performCharleston(G, mapping, room = null) {
  const passing = resolveExchangePasses(G, room);
  PLAYERS.forEach(source => {
    const target = mapping[source];
    const tiles = passing[source].map(t => ({...t, _from: source}));
    G.receivedExchanges[target].push(...tiles);
  });
  return mapping;
}

function takeTilesByIdsFromHand(G, player, ids) {
  const idSet = new Set(ids || []);
  const picked = [];
  G.hands[player] = (G.hands[player] || []).filter(t => {
    if (idSet.has(t.id)) {
      picked.push({ ...t, _inHand: undefined, _from: undefined, _sourceArea: 'outgoing' });
      return false;
    }
    return true;
  });
  return picked;
}

function takeTilesByIdsFromReceived(G, player, ids, alreadyPickedIds = new Set()) {
  const idSet = new Set(ids || []);
  const picked = [];
  G.receivedExchanges[player] = (G.receivedExchanges[player] || []).filter(t => {
    if (idSet.has(t.id)) {
      if (!alreadyPickedIds.has(t.id)) {
        picked.push({ ...t, _inHand: undefined, _from: undefined, _sourceArea: 'incoming' });
      }
      return false;
    }
    return true;
  });
  return picked;
}

function mergeRemainingReceivedIntoHands(G, room = null) {
  if (!G || !G.receivedExchanges) return;
  PLAYERS.forEach(p => {
    const remaining = G.receivedExchanges[p] || [];
    remaining.forEach(t => {
      if (!G.hands[p].some(handTile => handTile.id === t.id)) {
        G.hands[p].push({ ...t, _inHand: undefined, _from: undefined, _blind: undefined, _sourceArea: undefined });
      }
    });
    G.receivedExchanges[p] = [];
    replaceBonusTiles(G, p, room);
    G.hands[p].sort(tileSort);
  });
}

function resolveAmericanBlindPass(G, info, offers, room = null) {
  const passOrder = [];
  let cursor = PLAYERS[0];
  while (cursor && !passOrder.includes(cursor) && passOrder.length < PLAYERS.length) {
    passOrder.push(cursor);
    cursor = info.mapping[cursor];
  }
  if (passOrder.length !== PLAYERS.length) passOrder.splice(0, passOrder.length, ...PLAYERS);

  const needs = PLAYERS.reduce((acc, p) => {
    acc[p] = Math.min(3, (offers[p] || []).length);
    return acc;
  }, {});
  const delivered = PLAYERS.reduce((acc, p) => {
    acc[p] = [];
    return acc;
  }, {});
  const transfers = [];

  for (let idx = 0; idx < 3; idx++) {
    passOrder.forEach(source => {
      const tile = (offers[source] || [])[idx];
      if (!tile) return;

      let target = info.mapping[source];
      while (target && target !== source && needs[target] <= 0) {
        target = info.mapping[target];
      }

      if (target && target !== source && needs[target] > 0) {
        needs[target]--;
        delivered[target].push({ ...tile, _from: source, _sourceArea: undefined });
        transfers.push({
          from: source,
          to: target,
          sourceArea: tile._sourceArea || 'outgoing',
          targetArea: 'incoming',
        });
      } else {
        G.hands[source].push({ ...tile, _from: undefined, _sourceArea: undefined });
        transfers.push({
          from: source,
          to: source,
          sourceArea: tile._sourceArea || 'outgoing',
          targetArea: 'rack',
          returned: true,
        });
      }
    });
  }

  mergeRemainingReceivedIntoHands(G, room);
  PLAYERS.forEach(target => {
    delivered[target].forEach(t => {
      G.receivedExchanges[target].push({ ...t, _inHand: undefined });
    });
    G.hands[target].sort(tileSort);
  });

  return transfers;
}

function performAmericanCharleston(G, info, room = null) {
  const passing = {};
  const transfers = [];

  PLAYERS.forEach(p => {
    const ids = G.exchangeSelections[p] || [];
    const selected = takeTilesByIdsFromHand(G, p, ids);
    if (info.blind) {
      const selectedIds = new Set(selected.map(t => t.id));
      selected.push(...takeTilesByIdsFromReceived(G, p, ids, selectedIds));
    }
    passing[p] = selected;

    if (!info.blind) {
      const receivedIds = new Set(ids.filter(id => (G.receivedExchanges[p] || []).some(t => t.id === id)));
      G.receivedExchanges[p] = (G.receivedExchanges[p] || []).filter(t => {
        if (receivedIds.has(t.id)) {
          passing[p].push({ ...t, _inHand: undefined, _from: undefined });
          return false;
        }
        return true;
      });
    }

    if (!info.blind && G.receivedExchanges[p].length > 0) {
      G.receivedExchanges[p].forEach(t => {
        if (!G.hands[p].some(handTile => handTile.id === t.id)) {
          G.hands[p].push({ ...t, _inHand: undefined, _from: undefined, _blind: undefined });
        }
      });
      G.receivedExchanges[p] = [];
    }
    G.hands[p].sort(tileSort);
  });

  if (info.blind) {
    return { mapping: info.mapping, transfers: resolveAmericanBlindPass(G, info, passing, room) };
  }

  PLAYERS.forEach(source => {
    const target = info.mapping[source];
    (passing[source] || []).slice(0, 3).forEach(tile => {
      const originalSource = tile._blindSource || source;
      const routeSource = source;
      G.receivedExchanges[target].push({
        ...tile,
        _from: originalSource,
        _blind: undefined,
        _blindSource: undefined,
        _inHand: undefined,
      });
      transfers.push({
        from: routeSource,
        to: target,
        sourceArea: tile._blindSource ? 'incoming' : 'outgoing',
        targetArea: 'incoming',
      });
    });
  });
  return { mapping: info.mapping, transfers };
}

function performAmericanCourtesyPass(G) {
  const transfers = [];
  const pairs = americanCourtesyPairs();
  pairs.forEach(([a, b]) => {
    const count = G.americanCourtesyFinalCounts?.[a] || 0;
    if (count <= 0) return;
    const aTiles = takeTilesByIdsFromHand(G, a, (G.exchangeSelections[a] || []).slice(0, count));
    const bTiles = takeTilesByIdsFromHand(G, b, (G.exchangeSelections[b] || []).slice(0, count));
    G.hands[a].push(...bTiles.map(t => ({ ...t, _from: b })));
    G.hands[b].push(...aTiles.map(t => ({ ...t, _from: a })));
    aTiles.forEach(() => transfers.push({ from: a, to: b }));
    bTiles.forEach(() => transfers.push({ from: b, to: a }));
    G.hands[a].sort(tileSort);
    G.hands[b].sort(tileSort);
  });
  return {
    mapping: { east: 'west', west: 'east', north: 'south', south: 'north' },
    transfers
  };
}

function buildRoutesFromTransfers(transfers) {
  const routes = [];
  const sourceCounts = {};
  const targetCounts = {};
  (transfers || []).forEach((transfer, order) => {
    const from = transfer.from;
    const to = transfer.to;
    const sourceArea = transfer.sourceArea || null;
    const targetArea = transfer.targetArea || null;
    const sourceKey = `${from}:${sourceArea || ''}`;
    const targetKey = `${to}:${targetArea || ''}`;
    const sourceIndex = sourceCounts[sourceKey] || 0;
    const targetIndex = targetCounts[targetKey] || 0;
    sourceCounts[sourceKey] = sourceIndex + 1;
    targetCounts[targetKey] = targetIndex + 1;
    routes.push({
      phase: 'direct',
      from,
      to,
      sourceIndex,
      targetIndex,
      sourceArea,
      targetArea,
      order,
    });
  });
  return { routes, totalDuration: routes.length > 0 ? 1500 : 250 };
}

function buildCharlestonRoutes(mapping, count = 3) {
  const transfers = [];
  PLAYERS.forEach(source => {
    const target = mapping[source];
    for (let i = 0; i < count; i++) {
      transfers.push({ from: source, to: target });
    }
  });
  return buildRoutesFromTransfers(transfers);
}

function performTicTacToe(G, room = null) {
  const passing = resolveExchangePasses(G, room);
  const mapping = {};
  PLAYERS.forEach(p => {
    const others = PLAYERS.filter(x => x !== p);
    G.receivedExchanges[others[0]].push({...passing[p][0], _from: p});
    G.receivedExchanges[others[1]].push({...passing[p][1], _from: p});
    G.receivedExchanges[others[2]].push({...passing[p][2], _from: p});
    mapping[p] = 'all';
  });
  return mapping;
}

function buildTicTacToeRoutes() {
  const routes = [];
  const targetCounts = { east: 0, south: 0, west: 0, north: 0 };
  PLAYERS.forEach((source, sourceOrder) => {
    const others = PLAYERS.filter(x => x !== source);
    for (let i = 0; i < 3; i++) {
      const target = others[i];
      routes.push({
        phase: 'direct',
        from: source,
        to: target,
        sourceIndex: i,
        targetIndex: targetCounts[target]++,
        order: sourceOrder * 3 + i,
      });
    }
  });
  return { routes, totalDuration: 1550 };
}

function performWalling(G, room = null) {
  const passing = resolveExchangePasses(G, room);
  const mapping = {};
  PLAYERS.forEach(p => {
    for (const t of passing[p]) {
      const startPos = G.wallIdx;
      const endPos = G.wall.length - G.flowerPulls;
      if (endPos > startPos) {
         const insertAt = startPos + Math.floor(Math.random() * (endPos - startPos + 1));
         G.wall.splice(insertAt, 0, t);
      } else { G.wall.push(t); }
    }
    for (let i=0; i<3; i++) {
       const t = drawWall(G);
       if (t) G.receivedExchanges[p].push({...t, _from: 'wall'});
    }
    mapping[p] = 'wall';
  });
  return mapping;
}

function buildWallRoutes() {
  const routes = [];
  PLAYERS.forEach((seat, seatOrder) => {
    for (let i = 0; i < 3; i++) {
      routes.push({
        phase: 'to_wall',
        from: seat,
        to: 'wall',
        sourceIndex: i,
        targetIndex: i,
        order: seatOrder * 3 + i,
      });
    }
  });
  const outboundCount = routes.length;
  PLAYERS.forEach((seat, seatOrder) => {
    for (let i = 0; i < 3; i++) {
      routes.push({
        phase: 'from_wall',
        from: 'wall',
        to: seat,
        sourceIndex: i,
        targetIndex: i,
        order: outboundCount + seatOrder * 3 + i,
      });
    }
  });
  return { routes, totalDuration: 2350 };
}

function resolveDealerDecision(room, decision) {
  const G = room.G;
  if (!isSouthDealerPromptPhase(G.globalPhase)) return;

  if (G.globalPhase === 'ttt_prompt') {
    if (decision === 'yes') {
      mergeReceivedExchangesIntoHands(G, room);
      G.tttRemaining = 1;
      startExchangePhase(room, 'ttt_exchange');
    } else {
      mergeReceivedExchangesIntoHands(G, room);
      startExchangePhase(room, 'wall_prompt');
    }
  } else if (G.globalPhase === 'ttt_prompt_more') {
    if (decision === 'yes') { G.tttRemaining = 2; startExchangePhase(room, 'ttt_exchange'); }
    else {
      mergeReceivedExchangesIntoHands(G, room);
      startExchangePhase(room, 'wall_prompt');
    }
  } else if (G.globalPhase === 'wall_prompt') {
    if (decision === 'yes') {
      mergeReceivedExchangesIntoHands(G, room);
      G.wallRemaining = 1;
      startExchangePhase(room, 'wall_exchange');
    }
    else finishExchangesAndStartClassic(room);
  } else if (G.globalPhase === 'wall_prompt_more') {
    if (decision === 'yes') { G.wallRemaining = 2; startExchangePhase(room, 'wall_exchange'); }
    else finishExchangesAndStartClassic(room);
  }
}

function resolveAmericanCharleston2Votes(room) {
  const G = room.G;
  if (!G || G.globalPhase !== 'american_charleston_2_prompt') return;
  const votes = G.americanCharleston2Votes || {};
  if (!PLAYERS.every(p => votes[p] !== null && votes[p] !== undefined)) {
    broadcastState(room);
    return;
  }
  mergeReceivedExchangesIntoHands(G, room);
  if (PLAYERS.every(p => votes[p] === true)) {
    sendGameLog(room, 'All players agreed to continue to Charleston 2.');
    startExchangePhase(room, 'charleston_2_1');
  } else {
    sendGameLog(room, 'Charleston 2 declined. Moving to courtesy pass.');
    startExchangePhase(room, 'american_courtesy_prompt');
  }
}

function resolveAmericanCourtesyCounts(room) {
  const G = room.G;
  if (!G || G.globalPhase !== 'american_courtesy_prompt') return;
  const counts = G.americanCourtesyCounts || {};
  if (!PLAYERS.every(p => Number.isInteger(counts[p]) && counts[p] >= 0 && counts[p] <= 3)) {
    broadcastState(room);
    return;
  }
  const finals = { east: 0, south: 0, west: 0, north: 0 };
  americanCourtesyPairs().forEach(([a, b]) => {
    const count = Math.min(counts[a] || 0, counts[b] || 0);
    finals[a] = count;
    finals[b] = count;
  });
  G.americanCourtesyFinalCounts = finals;
  if (!PLAYERS.some(p => finals[p] > 0)) {
    sendGameLog(room, 'Courtesy pass skipped.');
    finishExchangesAndStartClassic(room);
    return;
  }
  sendGameLog(room, 'Courtesy pass agreed.');
  startExchangePhase(room, 'american_courtesy_select');
}

function finishExchangesAndStartClassic(room) {
  const G = room.G;
  mergeReceivedExchangesIntoHands(G, room);
  startGameFlowClassic(room);
}

function checkExchangeComplete(room) {
  const G = room.G;
  if (!G.globalPhase || isSouthDealerPromptPhase(G.globalPhase)) return;
  const americanInfo = G.americanRoundEnabled ? americanPhaseInfo(G.globalPhase) : null;
  const isCourtesySelect = G.americanRoundEnabled && G.globalPhase === 'american_courtesy_select';
  const exchangeReady = PLAYERS.every(p => {
    const sel = G.exchangeSelections[p];
    if (!Array.isArray(sel)) return false;
    if (isCourtesySelect) return sel.length === (G.americanCourtesyFinalCounts?.[p] || 0);
    if (americanInfo?.blind) return sel.length >= 0 && sel.length <= 3;
    return sel.length === 3;
  });
  if (!exchangeReady) return;

  if (G.isAnimatingExchange) return;
  G.isAnimatingExchange = true;

  const phase = G.globalPhase;
  let nextPhase = null;
  let mapping = null;
  let animation = { routes: [], totalDuration: 1500 };
  let msg = '';

  if (americanInfo) {
    msg = `${americanInfo.label} completed.`;
    const result = performAmericanCharleston(G, americanInfo, room);
    mapping = result.mapping;
    animation = buildRoutesFromTransfers(result.transfers);
    nextPhase = americanInfo.next;
  } else if (phase === 'american_courtesy_select') {
    msg = 'Courtesy pass completed.';
    const result = performAmericanCourtesyPass(G);
    mapping = result.mapping;
    animation = buildRoutesFromTransfers(result.transfers);
    nextPhase = 'classic';
  } else if (phase === 'charleston_1') {
    msg = 'Charleston phase 1 completed.';
    mapping = performCharleston(G, {east:'south', south:'east', north:'west', west:'north'}, room);
    animation = buildCharlestonRoutes(mapping);
    nextPhase = 'charleston_2';
  } else if (phase === 'charleston_2') {
    msg = 'Charleston phase 2 completed.';
    mapping = performCharleston(G, {east:'north', north:'east', south:'west', west:'south'}, room);
    animation = buildCharlestonRoutes(mapping);
    nextPhase = 'charleston_3';
  } else if (phase === 'charleston_3') {
    msg = 'Charleston phase 3 completed.';
    mapping = performCharleston(G, {east:'west', west:'east', south:'north', north:'south'}, room);
    animation = buildCharlestonRoutes(mapping);
    nextPhase = 'ttt_prompt';
  } else if (phase === 'ttt_exchange') {
    msg = 'Tic Tac Toe exchange completed.';
    mapping = performTicTacToe(G, room);
    animation = buildTicTacToeRoutes();
    G.tttRemaining--;
    if (G.tttRemaining > 0) nextPhase = 'ttt_exchange';
    else if (!G.tttMoreGiven) {
      G.tttMoreGiven = true;
      nextPhase = 'ttt_prompt_more';
    } else {
      nextPhase = 'wall_prompt';
    }
  } else if (phase === 'wall_exchange') {
    msg = 'Walling exchange completed.';
    mapping = performWalling(G, room);
    animation = buildWallRoutes();
    G.wallRemaining--;
    if (G.wallRemaining > 0) nextPhase = 'wall_exchange';
    else if (!G.wallMoreGiven) {
      G.wallMoreGiven = true;
      nextPhase = 'wall_prompt_more';
    } else {
      nextPhase = 'classic';
    }
  }

  sendGameLog(room, msg);
  PLAYERS.forEach(p => { G.exchangeSelections[p] = null; });
  
  io.to(room.code).emit('exchangeAnimations', { type: phase, mapping, routes: animation.routes, totalDuration: animation.totalDuration });
  
  setTimeout(() => {
    G.isAnimatingExchange = false;
    if (nextPhase === 'classic') {
      finishExchangesAndStartClassic(room);
    } else if (nextPhase === 'american_charleston_2_prompt' || nextPhase === 'american_courtesy_prompt') {
      mergeReceivedExchangesIntoHands(G, room);
      startExchangePhase(room, nextPhase);
    } else {
      const needsReviewPause = nextPhase === 'ttt_prompt'
        || nextPhase === 'ttt_prompt_more'
        || nextPhase === 'wall_prompt'
        || nextPhase === 'wall_prompt_more';
      if (needsReviewPause) {
        broadcastState(room);
        setTimeout(() => {
          if (!room.G || room.G.gameOver || room.G !== G) return;
          startExchangePhase(room, nextPhase);
        }, EXCHANGE_REVIEW_MS);
      } else {
        startExchangePhase(room, nextPhase);
      }
    }
  }, animation.totalDuration + 250);
}

function startGameFlow(room) {
  if (room.G.americanRoundEnabled) {
    room.G.tttMoreGiven = false;
    room.G.wallMoreGiven = false;
    room.G.tttRemaining = 0;
    room.G.wallRemaining = 0;
    startExchangePhase(room, 'charleston_1_1');
    return;
  }
  if (usesExchangeFlow(room.G)) {
    room.G.tttMoreGiven = false;
    room.G.wallMoreGiven = false;
    room.G.tttRemaining = 0;
    room.G.wallRemaining = 0;
    startExchangePhase(room, 'charleston_1');
  } else {
    startGameFlowClassic(room);
  }
}

function startPreparedRound(room) {
  if (!room?.G) return;
  if (room.G.northWestRoundEnabled && !room.G.northWestJokerNumber) {
    startNorthWestJokerSelectPhase(room);
  } else if (room.G.southRoundEnabled) {
    startCardSelectPhase(room);
  } else {
    dealGame(room.G, room);
    startGameFlow(room);
  }
}

function northWestEastSeat(G) {
  return Object.keys(G.windMap || {}).find(seat => G.windMap[seat] === 'east') || G.currentPlayer || 'east';
}

function startNorthWestJokerSelectPhase(room) {
  const G = room.G;
  G.globalPhase = 'north_west_joker_select';
  PLAYERS.forEach(p => { G.humanPhase[p] = 'wait'; });
  const eastSeat = northWestEastSeat(G);
  G.humanPhase[eastSeat] = 'joker_select';
  broadcastState(room);

  if (isBot(room, eastSeat)) {
    setTimeout(() => {
      if (!room.G || room.G !== G || G.gameOver || G.globalPhase !== 'north_west_joker_select') return;
      resolveNorthWestJokerChoice(room, eastSeat, 2 + Math.floor(Math.random() * 7));
    }, BOT_THINK);
  }
}

function resolveNorthWestJokerChoice(room, seat, number) {
  const G = room.G;
  const jokerNumber = Number(number);
  if (!G || G.globalPhase !== 'north_west_joker_select') return false;
  if (seat !== northWestEastSeat(G)) return false;
  if (!NorthWestRules.JOKER_VALUES.includes(jokerNumber)) return false;

  G.northWestJokerNumber = jokerNumber;
  G.globalPhase = null;
  PLAYERS.forEach(p => { G.humanPhase[p] = 'wait'; });
  sendGameLog(room, `${getPlayerLogName(room, seat)} chose ${jokerNumber} as the North (West) joker.`);
  dealGame(G, room);
  startGameFlow(room);
  return true;
}

function primePassportGuideAcks(room) {
  const pendingSeats = room.players
    .filter(p => !p.isBot)
    .map(p => p.seat)
    .filter(Boolean);
  room.pendingPassportGuideAcks = new Set(pendingSeats);
}

function maybeStartPreparedRound(room) {
  if (!room?.G) return;
  if (room.G.passportEnabled && !room.G.southRoundEnabled) {
    if (room.pendingPassportGuideAcks && room.pendingPassportGuideAcks.size > 0) return;
    room.pendingPassportGuideAcks = null;
  }
  startPreparedRound(room);
}

function startGameFlowClassic(room) {
  const G = room.G;
  G.globalPhase = null;
  PLAYERS.forEach(p => { G.humanPhase[p] = 'wait'; });
  G.humanPhase[G.currentPlayer] = 'discard'; // dealer starts with 14 tiles, discards first

  broadcastState(room);

  if (isBot(room, G.currentPlayer)) {
    // Bot dealer: decide then discard (no draw needed on first turn)
    tracePassport(room, 'dealer_timer_scheduled', { player: G.currentPlayer, delay: botThinkMs(G) });
    setTimeout(() => {
      if (G.gameOver) return;
      tracePassport(room, 'dealer_timer_fired', { player: G.currentPlayer });
      const canWin = !G.dead[G.currentPlayer] && profilePassport(room, 'dealer_canWinCheck', () => canWinCheck(G, G.currentPlayer));
      if (canWin) {
        declareWin(room, G.currentPlayer, G.displayed[G.currentPlayer].length === 0, true);
        return;
      }
      botExecuteDiscard(room, G.currentPlayer);
    }, botThinkMs(G));
  }
}

function startCardSelectPhase(room) {
  const G = room.G;
  G.southCardOptions = dealSouthCards(PLAYERS);
  G.southChosenCards = { east: null, south: null, west: null, north: null };
  G.globalPhase = 'card_select';
  PLAYERS.forEach(p => { G.humanPhase[p] = 'card_select'; });
  broadcastState(room);

  PLAYERS.forEach(p => {
    if (!isBot(room, p)) return;
    const delay = BOT_THINK + Math.random() * 1000;
    setTimeout(() => {
      if (G.gameOver || G.globalPhase !== 'card_select') return;
      const cards = G.southCardOptions[p];
      const pick = cards[Math.floor(Math.random() * cards.length)];
      resolveSouthCardChoice(room, p, pick.id);
    }, delay);
  });
}

function resolveSouthCardChoice(room, player, cardId) {
  const G = room.G;
  if (G.globalPhase !== 'card_select') return;
  if (G.southChosenCards[player]) return;
  const card = (G.southCardOptions[player] || []).find(c => c.id === cardId);
  if (!card) return;

  G.southChosenCards[player] = card;
  G.humanPhase[player] = 'wait';
  broadcastState(room);

  if (PLAYERS.every(p => G.southChosenCards[p] !== null)) {
    G.globalPhase = null;
    dealGame(G, room);
    startGameFlow(room);
  }
}

function scheduleBotTurn(room, player) {
  tracePassport(room, 'bot_turn_scheduled', { player, delay: botThinkMs(room.G) });
  setTimeout(() => {
    const G = room.G;
    if (G.gameOver || G.declWindow || G.declaringMahjong) return;
    if (G.currentPlayer !== player) return; // stale timer: another turn already started
    if (wallLeft(G) <= 0) { endDraw(room); return; }
    tracePassport(room, 'bot_turn_fired', { player });

    if (G.southRoundEnabled && shouldBotBuySouthTile(G, player)) {
      const disc = G.lastDiscard;
      const discBy = G.lastDiscardPlayer;
      if (disc && discBy) {
        removeLastDiscard(G, discBy, disc);
        G.hands[player].push(disc);
        G.scores[player] -= 100;
        bumpStat(G, player, 'buys');
        noteClaimFromStat(G, player, discBy);
        sendGameLog(room, `${getPlayerLogName(room, player)} bought ${getTileName(disc)} for 100 points`);
        G.lastDiscard = null;
        G.lastDiscardPlayer = null;
        G.humanPhase[player] = 'discard';
        broadcastState(room);
        setTimeout(() => botExecuteDiscard(room, player), botPostClaimMs(G));
        return;
      }
    }

    G.lastDrawWasLastWall = wallLeft(G) === 1;
    let t = drawWall(G);
    if (!t) { endDraw(room); return; }

    while (t && isBonus(t)) {
      if (G.americanRoundEnabled) break;
      G.bonus[player].push(t);
      if (!G.westRoundEnabled) sendGameLog(room, `${getPlayerLogName(room, player)} revealed ${getTileName(t)}`);
      t = drawFlowerWall(G) || drawWall(G);
    }
    if (!t) { endDraw(room); return; }
    if (t) {
      G.hands[player].push(t);
    }
    bumpStat(G, player, 'draws');
    G.hands[player].sort(tileSort);
    G.humanPhase[player] = 'discard';
    if (G.americanRoundEnabled) G.jokerExchangeAvailable[player] = true;
    
    sendGameLog(room, `${getPlayerLogName(room, player)} picked a tile`);
    broadcastState(room);
    tracePassport(room, 'bot_draw_broadcast', { player, tile: tileKey(t) });

    const continueAfterDraw = () => {
      if (!room.G || room.G !== G || G.gameOver || G.declaringMahjong) return;
      if (G.currentPlayer !== player) return;
      if (G.americanRoundEnabled) {
        const discardDelay = Math.max(250, botDiscardMs(G) - botThinkMs(G));
        tracePassport(room, 'bot_discard_scheduled_after_draw', { player, delay: discardDelay, precompute: true });
        setTimeout(() => botExecuteDiscard(room, player), discardDelay);
        setTimeout(() => {
          if (!room.G || room.G !== G || G.gameOver || G.declaringMahjong) return;
          if (G.currentPlayer !== player) return;
          const canWin = !G.dead[player] && profilePassport(room, 'bot_draw_canWinCheck', () => canWinCheck(G, player));
          if (canWin) {
            setTimeout(() => declareWin(room, player, G.displayed[player].length === 0, true), 600);
            return;
          }
          const exchanges = performBotAmericanJokerExchanges(G, player, room);
          if (exchanges > 0) broadcastState(room);
          queueAmericanDiscardPrecompute(room, G, player);
        }, 0);
        return;
      }
      const canWin = !G.dead[player] && profilePassport(room, 'bot_draw_canWinCheck', () => canWinCheck(G, player));
      if (canWin) {
        setTimeout(() => declareWin(room, player, G.displayed[player].length === 0, true), 600);
        return;
      }
      queuePassportDiscardPrecompute(room, G, player);
      const discardDelay = Math.max(250, botDiscardMs(G) - botThinkMs(G));
      tracePassport(room, 'bot_discard_scheduled_after_draw', { player, delay: discardDelay });
      setTimeout(() => botExecuteDiscard(room, player), discardDelay);
    };

    if (G.passportEnabled && !G.southRoundEnabled) {
      setTimeout(continueAfterDraw, 0);
    } else {
      continueAfterDraw();
    }
  }, botThinkMs(room.G));
}

function botExecuteDiscard(room, player) {
  const G = room.G;
  if (G.gameOver || G.declaringMahjong) return;
  if (G.currentPlayer !== player) return; // stale timer: turn has already moved on
  if (!G.hands[player].length) return;
  tracePassport(room, 'bot_discard_start', { player, hand: G.hands[player].length });
  if (G.americanRoundEnabled && G.humanPhase[player] === 'discard') {
    const exchanges = performBotAmericanJokerExchanges(G, player, room);
    if (exchanges > 0) {
      precomputeAmericanBotDiscardPlan(G, player);
      broadcastState(room);
    }
  }
  if ((G.southRoundEnabled || G.westRoundEnabled) && G.humanPhase[player] === 'discard') {
    const selfKongKey = pickBotSelfKongKeySouth(G, player);
    if (selfKongKey) {
      if (doSelfKong(G, player, selfKongKey, room)) {
        const replacement = drawSouthReplacementTile(G, player, room);
        if (G.gameOver || !replacement) return;
        G.humanPhase[player] = 'discard';
        if (!G.dead[player] && canWinCheck(G, player)) {
          broadcastState(room);
          setTimeout(() => declareWin(room, player, G.displayed[player].length === 0, true), 600);
          return;
        }
        broadcastState(room);
        setTimeout(() => botExecuteDiscard(room, player), botPostClaimMs(G));
        return;
      }
      // If the self-kong became invalid before execution, keep the turn moving by discarding.
    }
  }

  const discardIdx = profilePassport(room, 'botPickDiscard', () => botPickDiscard(G, player));
  const tile = G.hands[player].splice(discardIdx, 1)[0];
  if (!tile) return;
  updateWestCallingStates(G, player);
  G.globalDiscards.push(tile);
  G.lastDiscard = tile;
  G.lastDiscardPlayer = player;
  noteDiscardStat(G, player, tile);
  if (G.westRoundEnabled && isEast(G, player) && G.globalDiscards.length === 1) {
    G.firstEastDiscardId = tile.id;
  }
  G.humanPhase[player] = 'wait';
  if (G.jokerExchangeAvailable) G.jokerExchangeAvailable[player] = false;
  
  sendGameLog(room, `${getPlayerLogName(room, player)} discarded a tile`);
  tracePassport(room, 'bot_discard_done', { player, tile: tileKey(tile), discardIdx });

  openClaimWindow(room, player);
}

function scheduleBotPostClaimDiscard(room, player) {
  tracePassport(room, 'bot_post_claim_discard_scheduled', { player, delay: botPostClaimMs(room.G) });
  setTimeout(() => {
    const G = room.G;
    if (!G || G.gameOver || G.declaringMahjong) return;
    if (G.currentPlayer !== player || G.humanPhase[player] !== 'discard') return;
    if (G.declWindow) return;

    if (!G.hands[player] || G.hands[player].length === 0) {
      if (!G.dead[player] && canWinCheck(G, player)) {
        declareWin(room, player, G.displayed[player].length === 0, false);
        return;
      }
      sendGameLog(room, `${getPlayerLogName(room, player)} had no tile to discard after claiming`);
      nextTurn(room, player);
      return;
    }

    botExecuteDiscard(room, player);
  }, botPostClaimMs(room.G));
}

function hasAnyClaimThreat(room, claimers, disc) {
  return (claimers || []).some(p => hasClaimThreat(room, p, disc));
}

function hasClaimThreat(room, player, disc) {
  const G = room.G;
  if (G.americanRoundEnabled) {
    if (!isAmericanJoker(disc) && profilePassport(room, 'claim_threat_canWinCheck', () => canWinCheck(G, player, disc))) return true;
    return Object.keys(AMERICAN_CLAIM_SIZES).some(kind => canAmericanClaimSet(G, player, disc, kind));
  }
  if (profilePassport(room, 'claim_threat_canWinCheck', () => canWinCheck(G, player, disc))) return true;
  if (canClaimKong(G, player, disc)) return true;
  if (canPung(G, player, disc)) return true;
  return !isBot(room, player) && canChowFrom(G, player, disc, G.lastDiscardPlayer);
}

// Open claim window for all non-dead humans after any discard.
// - If the next player is human: no timer — window stays open until that player draws or claims
// - If the next player is a bot: humans get a 3.5s timer to claim before bots auto-act
function openClaimWindow(room, fromPlayer) {
  const G = room.G;
  if (G.gameOver || !G.lastDiscard) { nextTurn(room, fromPlayer); return; }

  const claimers = PLAYERS.filter(p => p !== fromPlayer && !G.dead[p]);
  const humans = claimers.filter(p => !isBot(room, p));
  const order = G.turnOrder;
  const nextSeat = order[(order.indexOf(fromPlayer) + 1) % 4];
  const humanClaimers = humans.filter(p => hasClaimThreat(room, p, G.lastDiscard));
  if (!isBot(room, nextSeat) && humans.includes(nextSeat) && !humanClaimers.includes(nextSeat)) {
    humanClaimers.push(nextSeat);
  }
  const anyClaimThreat = hasAnyClaimThreat(room, claimers, G.lastDiscard);
  tracePassport(room, 'claim_window_open', {
    fromPlayer,
    discard: tileKey(G.lastDiscard),
    humans,
    humanClaimers,
    claimers,
    anyClaimThreat,
  });

  // Open the human window only for real human claims, or for the next human's draw/buy choice.
  // Bot-only threats are handled below on the short auto-claim path.
  if (humanClaimers.length > 0) {
    if (isBot(room, nextSeat)) {
      // Next player is a bot — keep a visible 3.5s claim window before bots auto-act.
      G.declWindow = true;
      G.declWindowFor = new Set(humanClaimers);
      const claimDelay = botClaimMs(G);
      tracePassport(room, 'claim_window_timer_scheduled', { fromPlayer, nextSeat, delay: claimDelay, reason: 'next_bot_human_claimers' });
      G.declWindowDeadline = Date.now() + claimDelay;
      G.currentPlayer = nextSeat;
      PLAYERS.forEach(p => { G.humanPhase[p] = 'wait'; });
      G.humanPhase[nextSeat] = 'draw';
      G.declWindowTimer = setTimeout(() => {
        if (G.gameOver) return;
        tracePassport(room, 'claim_window_timer_fired', { fromPlayer, nextSeat });
        closeDeclWindow(room);
        doBotActions(room, fromPlayer);
      }, claimDelay);
      broadcastState(room);
      return;
    }

    // Next player is a human — no deadline, no auto-close timer.
    // The window stays open until the human acts (Pung or Draw).
    // Bots get a short window to claim; if none do, the human decides at their own pace.
    G.declWindow = true;
    G.declWindowFor = new Set(humanClaimers);
    G.declWindowDeadline = null;
    G.currentPlayer = nextSeat;
    PLAYERS.forEach(p => { G.humanPhase[p] = 'wait'; });
    G.humanPhase[nextSeat] = 'draw';
    G.declWindowTimer = setTimeout(() => {
      if (G.gameOver || !G.declWindow) return;
      tracePassport(room, 'human_next_bot_claim_timer_fired', { fromPlayer, nextSeat });
      const disc = G.lastDiscard;
      if (!disc) return;
      const botMj = claimers.find(p => isBot(room, p) && !(G.americanRoundEnabled && isAmericanJoker(disc)) && profilePassport(room, 'bot_claim_canWinCheck', () => canWinCheck(G, p, disc)));
      if (botMj) {
        closeDeclWindow(room);
        declareWin(room, botMj, G.displayed[botMj].length === 0, false, disc, fromPlayer);
        return;
      }
      if (G.americanRoundEnabled) {
        const botClaim = claimers
          .filter(p => isBot(room, p))
          .map(p => ({ player: p, choice: bestAmericanClaimChoice(G, p, disc) }))
          .filter(x => x.choice)
          .sort((a, b) => b.choice.score - a.choice.score)[0];
        if (botClaim) {
          closeDeclWindow(room);
          doAmericanClaimSet(G, botClaim.player, disc, fromPlayer, botClaim.choice.kind, room);
          G.humanPhase[botClaim.player] = 'discard';
          PLAYERS.filter(p => p !== botClaim.player).forEach(p => { G.humanPhase[p] = 'wait'; });
          G.currentPlayer = botClaim.player;
          broadcastState(room);
          queueAmericanDiscardPrecompute(room, G, botClaim.player);
          scheduleBotPostClaimDiscard(room, botClaim.player);
          return;
        }
      }
      const botKong = (G.southRoundEnabled || G.westRoundEnabled)
        ? claimers.find(p => isBot(room, p) && canClaimKong(G, p, disc) && shouldBotClaimSouthKong(G, p, disc))
        : null;
      if (botKong) {
        closeDeclWindow(room);
        doClaimKong(G, botKong, disc, fromPlayer, room);
        const replacement = drawSouthReplacementTile(G, botKong, room);
        if (G.gameOver || !replacement) return;
        G.humanPhase[botKong] = 'discard';
        PLAYERS.filter(p => p !== botKong).forEach(p => { G.humanPhase[p] = 'wait'; });
        G.currentPlayer = botKong;
        if (!G.dead[botKong] && canWinCheck(G, botKong)) {
          broadcastState(room);
          setTimeout(() => declareWin(room, botKong, G.displayed[botKong].length === 0, true), 600);
          return;
        }
        broadcastState(room);
        scheduleBotPostClaimDiscard(room, botKong);
        return;
      }
      const botPung = claimers.find(p => isBot(room, p) && canPung(G, p, disc) && botShouldClaimPung(G, p, disc));
      if (botPung) {
        closeDeclWindow(room);
        doPung(G, botPung, disc, fromPlayer, room);
        G.humanPhase[botPung] = 'discard';
        PLAYERS.filter(p => p !== botPung).forEach(p => { G.humanPhase[p] = 'wait'; });
        G.currentPlayer = botPung;
        broadcastState(room);
        queuePassportDiscardPrecompute(room, G, botPung);
        scheduleBotPostClaimDiscard(room, botPung);
        return;
      }
      // No bot claimed — window remains open; human can Pung or Draw freely.
      G.declWindowTimer = null;
    }, botClaimMs(G));
    tracePassport(room, 'claim_window_timer_scheduled', { fromPlayer, nextSeat, delay: botClaimMs(G), reason: 'next_human_bot_claimers' });
    broadcastState(room);
    return;
  }

  // No human claimers — bots can still auto-claim, but they do not need the full human timer.
  const botOnlyDelay = humans.length > 0 ? botClaimMs(G) : NO_CLAIM_NEXT_TURN_MS;
  tracePassport(room, 'bot_only_claim_delay_scheduled', { fromPlayer, delay: botOnlyDelay, anyClaimThreat });
  if (humans.length > 0) {
    G.declWindow = true;
    G.declWindowFor = new Set(humans);
    G.declWindowDeadline = Date.now() + botOnlyDelay;
    G.currentPlayer = nextSeat;
    PLAYERS.forEach(p => { G.humanPhase[p] = 'wait'; });
    G.humanPhase[nextSeat] = 'draw';
  }
  broadcastState(room);
  G.declWindowTimer = setTimeout(() => {
    closeDeclWindow(room);
    runBotClaimsOrNextTurn(room, fromPlayer);
  }, botOnlyDelay);
}

// After the claim window closes (timer or all humans passed), let bots act.
function runBotClaimsOrNextTurn(room, fromPlayer) {
  const G = room.G;
  if (G.gameOver || G.declaringMahjong) return;
  if (!G.lastDiscard || G.lastDiscardPlayer !== fromPlayer) return;
  doBotActions(room, fromPlayer);
}

function doBotActions(room, fromPlayer) {
  const G = room.G;
  if (G.gameOver || G.declaringMahjong) return;
  if (!G.lastDiscard) return;
  tracePassport(room, 'bot_actions_start', { fromPlayer, discard: tileKey(G.lastDiscard) });

  const disc = G.lastDiscard;
  const claimers = PLAYERS.filter(p => p !== fromPlayer && !G.dead[p]);

  const botMj = claimers.find(p => isBot(room, p) && !(G.americanRoundEnabled && isAmericanJoker(disc)) && profilePassport(room, 'bot_actions_canWinCheck', () => canWinCheck(G, p, disc)));
  if (botMj) {
    declareWin(room, botMj, G.displayed[botMj].length === 0, false, disc, fromPlayer);
    return;
  }

  if (G.americanRoundEnabled) {
    const choices = claimers
      .filter(p => isBot(room, p))
      .map(p => ({ player: p, choice: bestAmericanClaimChoice(G, p, disc) }))
      .filter(x => x.choice)
      .sort((a, b) => b.choice.score - a.choice.score);
    const botClaim = choices[0];
    if (botClaim) {
      doAmericanClaimSet(G, botClaim.player, disc, fromPlayer, botClaim.choice.kind, room);
      G.humanPhase[botClaim.player] = 'discard';
      PLAYERS.filter(p => p !== botClaim.player).forEach(p => { G.humanPhase[p] = 'wait'; });
      G.currentPlayer = botClaim.player;
      broadcastState(room);
      queueAmericanDiscardPrecompute(room, G, botClaim.player);
      scheduleBotPostClaimDiscard(room, botClaim.player);
      return;
    }
    nextTurn(room, fromPlayer);
    return;
  }

  if (G.southRoundEnabled || G.westRoundEnabled) {
    const botKong = claimers.find(p => isBot(room, p) && canClaimKong(G, p, disc) && shouldBotClaimSouthKong(G, p, disc));
    if (botKong) {
      doClaimKong(G, botKong, disc, fromPlayer, room);
      const replacement = drawSouthReplacementTile(G, botKong, room);
      if (G.gameOver || !replacement) return;
      G.humanPhase[botKong] = 'discard';
      PLAYERS.filter(p => p !== botKong).forEach(p => { G.humanPhase[p] = 'wait'; });
      G.currentPlayer = botKong;
      if (!G.dead[botKong] && canWinCheck(G, botKong)) {
        broadcastState(room);
        setTimeout(() => declareWin(room, botKong, G.displayed[botKong].length === 0, true), 600);
        return;
      }
      broadcastState(room);
      scheduleBotPostClaimDiscard(room, botKong);
      return;
    }
  }

  const botPung = claimers.find(p => isBot(room, p) && canPung(G, p, disc) && botShouldClaimPung(G, p, disc));
  if (botPung) {
    doPung(G, botPung, disc, fromPlayer, room);
    G.humanPhase[botPung] = 'discard';
    PLAYERS.filter(p => p !== botPung).forEach(p => { G.humanPhase[p] = 'wait'; });
    G.currentPlayer = botPung;
    broadcastState(room);
    queuePassportDiscardPrecompute(room, G, botPung);
    scheduleBotPostClaimDiscard(room, botPung);
    return;
  }

  if (G.southRoundEnabled) {
    const botChow = claimers.find(p => isBot(room, p) && canChowFrom(G, p, disc, fromPlayer));
    if (botChow) {
      const chowCombo = botBestSouthChowCombo(G, botChow, disc, fromPlayer);
      if (chowCombo) {
        if (!doChow(G, botChow, disc, fromPlayer, chowCombo, room)) {
          nextTurn(room, fromPlayer);
          return;
        }
        G.humanPhase[botChow] = 'discard';
        PLAYERS.filter(p => p !== botChow).forEach(p => { G.humanPhase[p] = 'wait'; });
        G.currentPlayer = botChow;
        broadcastState(room);
        scheduleBotPostClaimDiscard(room, botChow);
        return;
      }
    }
  }

  const botPassportChow = G.westRoundEnabled ? null : claimers.find(p => isBot(room, p) && canChowFrom(G, p, disc, fromPlayer));
  if (botPassportChow) {
    const chowCombo = botBestChowCombo(G, botPassportChow, disc, fromPlayer);
    if (chowCombo) {
      if (!doChow(G, botPassportChow, disc, fromPlayer, chowCombo, room)) {
        nextTurn(room, fromPlayer);
        return;
      }
      G.humanPhase[botPassportChow] = 'discard';
      PLAYERS.filter(p => p !== botPassportChow).forEach(p => { G.humanPhase[p] = 'wait'; });
      G.currentPlayer = botPassportChow;
      broadcastState(room);
      queuePassportDiscardPrecompute(room, G, botPassportChow);
      scheduleBotPostClaimDiscard(room, botPassportChow);
      return;
    }
  }

  nextTurn(room, fromPlayer);
  tracePassport(room, 'bot_actions_next_turn', { fromPlayer });
}

function closeDeclWindow(room) {
  const G = room.G;
  if (G.declWindowTimer) { clearTimeout(G.declWindowTimer); G.declWindowTimer = null; }
  G.declWindowDeadline = null;
  G.declWindow = false;
  G.declWindowFor = new Set();
}

function nextTurn(room, fromPlayer) {
  const G = room.G;
  if (G.gameOver) return;
  closeDeclWindow(room);
  G.lastDiscard = null;
  G.lastDiscardPlayer = null;
  if (G.jokerExchangeAvailable) PLAYERS.forEach(p => { G.jokerExchangeAvailable[p] = false; });

  const order = G.turnOrder;
  const next = order[(order.indexOf(fromPlayer) + 1) % 4];
  G.currentPlayer = next;
  PLAYERS.forEach(p => { G.humanPhase[p] = 'wait'; });
  tracePassport(room, 'next_turn', { fromPlayer, next, isBot: isBot(room, next) });

  if (wallLeft(G) <= 0) { endDraw(room); return; }

  if (isBot(room, next)) {
    scheduleBotTurn(room, next);
    broadcastState(room);
  } else {
    G.humanPhase[next] = 'draw';
    broadcastState(room);
  }
}

function declareWin(room, winner, isConc, isSelf, discTile = null, discBy = null) {
  const G = room.G;
  if (G.gameOver) return;
  G.gameOver = true;
  G.roundCompleted = true;
  closeDeclWindow(room);

  const winnerHasNoExposedMelds = (G.displayed[winner] || []).length === 0;
  const scoresAsConcealedDiscard = !!isConc && winnerHasNoExposedMelds;
  const scoresAsFullyConcealedSelfDraw = !!isSelf && winnerHasNoExposedMelds;
  const actualSelfDraw = !discTile;

  if (discTile && discBy) {
    removeLastDiscard(G, discBy, discTile);
    G.lastDiscard = null;
    G.hands[winner].push(discTile); // include winning tile so client has full 14-tile hand
  }

  const westWinOpts = G.westRoundEnabled ? {
    concealedMahjong: scoresAsFullyConcealedSelfDraw || scoresAsConcealedDiscard,
    lastWallMahjong: !!G.lastDrawWasLastWall,
    earthBlessing: !!(discTile && G.firstEastDiscardId === discTile.id),
    heavenBlessing: scoresAsFullyConcealedSelfDraw && !discTile && G.globalDiscards.length === 0,
    penalty: (discTile && discBy && westExposedPungKongCount(G, winner) >= 3 && !G.calling[discBy])
      ? { discarder: discBy }
      : null,
  } : null;
  const sd = G.westRoundEnabled
    ? scoreWestRound(G, winner, westWinOpts)
    : scoreWin(G, winner, scoresAsConcealedDiscard, scoresAsFullyConcealedSelfDraw);
  sd.isSelf = actualSelfDraw;
  applyScores(G, winner, sd);
  if (!G.westRoundEnabled) payFlowerBonuses(G);
  if (G.westRoundEnabled) G.westRevealAll = true;
  broadcastState(room);

  sendGameLog(room, `🀄 ${getPlayerLogName(room, winner)} won!`);
  const roundResult = buildRoundResult(room, {
    winner,
    scoreData: sd,
    isSelfDraw: actualSelfDraw,
    discarder: discBy,
    winningDiscard: discTile,
  });
  persistRoundStats(room, roundResult);
  const winnerName = room.players.find(p => p.seat === winner)?.name || winner;
  // Send winner's full hand so clients can display it
  const gameOverData = {
    winner, winnerName, scoreData: sd, scores: G.scores,
    winnerHand: G.hands[winner],
    winnerDisplayed: G.displayed[winner],
    concealedKongs: G.concealedKongs,
  };
  if (G.southRoundEnabled && G.southChosenCards && G.southChosenCards[winner]) {
    gameOverData.southWinningCard = G.southChosenCards[winner];
  }
  // Include passport info if applicable
  if (G.passportEnabled && G.winningPassportInfo) {
    gameOverData.passportSlots = G.winningPassportInfo.passportSlots;
    gameOverData.remainingSlots = G.winningPassportInfo.remainingSlots;
    gameOverData.passportClaim = G.winningPassportInfo.passportClaim;
  }
  if (G.northRoundEnabled && G.winningNorthInfo) {
    gameOverData.northClaims = G.winningNorthInfo.claims;
    gameOverData.northPassportSlots = G.winningNorthInfo.passportSlots;
    gameOverData.northRemainderSlot = G.winningNorthInfo.remainderSlot;
  }
  io.to(room.code).emit('gameOver', gameOverData);
}

function endDraw(room) {
  const G = room.G;
  if (G.gameOver) return;
  G.gameOver = true;
  G.roundCompleted = true;
  closeDeclWindow(room);
  let scoreData = null;
  if (G.westRoundEnabled) {
    updateWestCallingStates(G);
    scoreData = scoreWestDraw(G);
    applyWestDrawScores(G, scoreData);
    G.westRevealAll = true;
  } else {
    payFlowerBonuses(G);
  }
  broadcastState(room);
  sendGameLog(room, `Draw: Wall ran out, no winner this round.`);
  const roundResult = buildRoundResult(room, { winner: null, scoreData });
  persistRoundStats(room, roundResult);
  io.to(room.code).emit('gameOver', { winner: null, scoreData, scores: G.scores });
}

function removePlayerFromRoom(room, socketId) {
  const idx = room.players.findIndex(p => p.id === socketId);
  if (idx === -1) return false;

  const leaving = room.players[idx];
  const seat = leaving.seat;
  const remainingHumans = room.players.filter((p, i) => i !== idx && !p.isBot).length;

  if (!room.started) {
    room.players.splice(idx, 1);
    if (room.players.filter(p => !p.isBot).length === 0) {
      delete rooms[room.code];
      return true;
    }
    room.hostId = room.players.find(p => !p.isBot)?.id || room.hostId;
    io.to(room.code).emit('playerJoined', { code: room.code, players: room.players });
    return true;
  }

  if (remainingHumans === 0) {
    if (room.G && !room.G.gameOver) persistPlayerAbandonment(room, leaving);
    if (room.G) {
      room.G.gameOver = true;
      if (room.G.declWindowTimer) {
        clearTimeout(room.G.declWindowTimer);
        room.G.declWindowTimer = null;
      }
    }
    io.to(room.code).emit('roomClosed', { reason: 'All human players left the game.' });
    delete rooms[room.code];
    return true;
  }

  const sLabel = { south: 'South', east: 'East', north: 'North', west: 'West' };
  if (room.G && !room.G.gameOver) persistPlayerAbandonment(room, leaving);
  room.players[idx] = { id: null, name: `Bot (${sLabel[seat]})`, seat, wind: leaving.wind, isBot: true, replacedUid: leaving.uid || null, abandoned: true };
  room.hostId = room.players.find(p => !p.isBot)?.id || null;
  console.log(`Replaced leaving player with bot at seat ${seat}`);

  if (room.G && !room.G.gameOver) {
    if (room.G.declaringMahjong === seat) {
      room.G.declaringMahjong = null;
      if (room.G.lastDiscard && room.G.lastDiscardPlayer) {
        doBotActions(room, room.G.lastDiscardPlayer);
        return true;
      }
    }

    if (room.G.declWindow && room.G.declWindowFor.has(seat)) {
      room.G.declWindowFor.delete(seat);
      const humanRemaining = [...room.G.declWindowFor].some(s => !isBot(room, s));
      if (!humanRemaining) {
        const from = room.G.lastDiscardPlayer;
        closeDeclWindow(room);
        doBotActions(room, from);
        return true;
      }
      broadcastState(room);
    }

    if (room.G.currentPlayer === seat) {
      if (room.G.humanPhase[seat] === 'discard') {
        broadcastState(room);
        setTimeout(() => botExecuteDiscard(room, seat), botThinkMs(room.G));
      } else {
        scheduleBotTurn(room, seat);
      }
    } else {
      if (room.G && room.G.declaringMahjong === seat) {
        room.G.declaringMahjong = null;
      }
      broadcastState(room);
    }
    return true;
  }
  return false;
}

// ─── DODO PAYMENTS WEBHOOK ───────────────────────────────────────────────────
const DODO_SUBSCRIPTION_EVENTS = new Set([
  'payment.succeeded',
  'subscription.active',
  'subscription.renewed',
  'subscription.updated',
]);

function dodoEventEmail(event) {
  return event?.data?.customer?.email
    || event?.data?.customer_email
    || event?.data?.email
    || event?.data?.billing?.email
    || event?.data?.customer?.customer_email
    || '';
}

async function resolveDodoUid(event) {
  const metadata = event?.data?.metadata || {};
  const metadataUid = metadata.uid || metadata.firebase_uid || metadata.firebaseUid;
  if (metadataUid) return metadataUid;

  const email = String(dodoEventEmail(event) || '').trim().toLowerCase();
  if (!email) return '';

  const snap = await adminDb().collection('users').where('email', '==', email).limit(1).get();
  return snap.empty ? '' : snap.docs[0].id;
}

function dodoWebhookSecretBytes(secret) {
  if (secret.startsWith('whsec_')) {
    return Buffer.from(secret.slice('whsec_'.length), 'base64');
  }
  return Buffer.from(secret, 'utf8');
}

function dodoSignatureCandidates(signatureHeader) {
  return String(signatureHeader || '')
    .split(/\s+/)
    .flatMap(part => part.split(','))
    .map(part => part.trim())
    .filter(Boolean)
    .map(part => part.startsWith('v1,') ? part.slice(3) : part);
}

function timingSafeEqualString(a, b) {
  const aBuf = Buffer.from(String(a));
  const bBuf = Buffer.from(String(b));
  return aBuf.length === bBuf.length && crypto.timingSafeEqual(aBuf, bBuf);
}

function verifyDodoWebhook(req, secret) {
  const signatureHeader = req.headers['webhook-signature'] || req.headers['x-dodo-signature'] || '';
  const webhookId = req.headers['webhook-id'];
  const webhookTimestamp = req.headers['webhook-timestamp'];
  const body = req.body.toString();

  const candidates = dodoSignatureCandidates(signatureHeader);
  if (webhookId && webhookTimestamp && candidates.length) {
    const signedPayload = `${webhookId}.${webhookTimestamp}.${body}`;
    const expected = crypto
      .createHmac('sha256', dodoWebhookSecretBytes(secret))
      .update(signedPayload)
      .digest('base64');
    if (candidates.some(sig => timingSafeEqualString(sig, expected))) return true;
  }

  // Backward compatibility for older/local webhook tests that signed only the body.
  const legacyHex = crypto.createHmac('sha256', secret).update(req.body).digest('hex');
  return candidates.some(sig =>
    timingSafeEqualString(sig, legacyHex) ||
    timingSafeEqualString(sig, `sha256=${legacyHex}`)
  );
}

app.post('/webhook/dodo', express.raw({ type: 'application/json' }), async (req, res) => {
  const secret = process.env.DODO_WEBHOOK_SECRET;
  if (!secret) { console.error('DODO_WEBHOOK_SECRET not set'); return res.sendStatus(500); }

  if (!verifyDodoWebhook(req, secret)) {
    console.warn('Dodo webhook: invalid signature');
    return res.sendStatus(400);
  }

  let event;
  try { event = JSON.parse(req.body.toString()); } catch { return res.sendStatus(400); }

  if (DODO_SUBSCRIPTION_EVENTS.has(event.type)) {
    const uid = await resolveDodoUid(event);
    if (uid) {
      try {
        await adminDb().collection('users').doc(uid).update({
          isSubscribed: true,
          subscribedAt: admin.firestore.FieldValue.serverTimestamp(),
          subscriptionId: event.data?.subscription_id || event.data?.id || '',
          subscriptionEventType: event.type
        });
        console.log(`Subscription activated: ${uid}`);
      } catch (e) {
        console.error('Firestore subscription update failed:', e);
        return res.sendStatus(500);
      }
    } else {
      console.error('Dodo webhook: could not resolve Firebase user from metadata or customer email');
    }
  }

  res.sendStatus(200);
});

// ─── SOCKET HANDLERS ─────────────────────────────────────────────────────────
io.on('connection', (socket) => {
  console.log('Player connected:', socket.id);

  socket.on('verifyAccess', async ({ token } = {}) => {
    if (!token || !process.env.FIREBASE_PROJECT_ID) {
      // Firebase not configured — grant access in dev mode
      socket.data.accessGranted = true;
      socket.emit('accessGranted', { daysLeft: null });
      return;
    }
    try {
      const decoded = await admin.auth().verifyIdToken(token);
      const uid = decoded.uid;
      const snap = await adminDb().collection('users').doc(uid).get();
      if (!snap.exists) { socket.emit('accessDenied'); return; }

      const data = snap.data();
      const now = Date.now();
      const isSubscribed = data.isSubscribed === true;
      const trialMs = data.trialEndsAt ? data.trialEndsAt.toMillis() : 0;
      const trialActive = trialMs > now;
      const hasAccess = isSubscribed || trialActive;

      if (hasAccess) {
        socket.data.uid = uid;
        socket.data.accessGranted = true;
        const daysLeft = !isSubscribed && trialActive
          ? Math.ceil((trialMs - now) / (1000 * 60 * 60 * 24))
          : null;
        socket.emit('accessGranted', { daysLeft, isSubscribed });
      } else {
        socket.emit('accessDenied');
      }
    } catch (e) {
      console.error('verifyAccess error:', e);
      socket.emit('accessDenied');
    }
  });

  socket.on('createRoom', ({ playerName }) => {
    if (!socket.data.accessGranted) { socket.emit('error', 'Access denied.'); return; }
    const code = generateCode();
    rooms[code.toUpperCase()] = {
      code, started: false, G: null, hostId: socket.id,
      players: [{ id: socket.id, uid: socket.data.uid || null, name: playerName, seat: 'south', wind: 'S', isBot: false }],
      initialSeatsAssigned: false,
      roomScores: { east: 0, south: 0, west: 0, north: 0 }, // Room-level scores
    };
    socket.join(code);
    socket.emit('roomCreated', { code, players: rooms[code.toUpperCase()].players });
    console.log(`Room ${code} created by ${playerName}`);
  });

  socket.on('joinRoom', ({ code, playerName }) => {
    if (!socket.data.accessGranted) { socket.emit('error', 'Access denied.'); return; }
    const room = rooms[code.toUpperCase()];
    if (!room) { socket.emit('error', 'Room not found'); return; }

    if (room.started) { socket.emit('error', 'Game already started'); return; }
    if (room.players.filter(p => !p.isBot).length >= 4) { socket.emit('error', 'Room is full'); return; }
    const seats = ['south', 'east', 'north', 'west'];
    const winds = ['S', 'E', 'N', 'W'];
    const idx = room.players.length;
    room.players.push({ id: socket.id, uid: socket.data.uid || null, name: playerName, seat: seats[idx], wind: winds[idx], isBot: false });
    socket.join(code.toUpperCase());
    io.to(code.toUpperCase()).emit('playerJoined', { code: code.toUpperCase(), players: room.players });
    console.log(`${playerName} joined room ${code} as ${seats[idx]}`);
  });

  socket.on('startGame', ({ code, passportEnabled, southRoundEnabled, westRoundEnabled, northRoundEnabled, northWestRoundEnabled, americanRoundEnabled, botDifficulty }) => {
    const room = rooms[code.toUpperCase()];
    if (!room || room.started) return;
    if (room.hostId && room.hostId !== socket.id) {
      socket.emit('error', 'Only the room creator can start the game.');
      return;
    }
    const wantsPassport = passportEnabled === true;
    const wantsSouth = southRoundEnabled === true;
    const wantsNorthWest = northWestRoundEnabled === true;
    const wantsAmerican = americanRoundEnabled === true;
    const wantsWest = westRoundEnabled === true || wantsNorthWest;
    const selectedBotDifficulty = normalizeBotDifficulty(botDifficulty);
    // North (East) is parked for now; ignore old clients that still try to request it.
    const wantsNorth = false;
    room.started = true;
    room.passportEnabled = wantsPassport;
    room.southRoundEnabled = wantsSouth;
    room.westRoundEnabled = wantsWest;
    room.northRoundEnabled = wantsNorth;
    room.northWestRoundEnabled = wantsNorthWest;
    room.americanRoundEnabled = wantsAmerican;
    room.botDifficulty = selectedBotDifficulty;
    // Fill empty seats with bots (south first so player 1 is always at bottom)
    const seats = ['south', 'east', 'north', 'west'];
    const winds = ['S', 'E', 'N', 'W'];
    const seatLabel = { south: 'South', east: 'East', north: 'North', west: 'West' };
    while (room.players.length < 4) {
      const idx = room.players.length;
      room.players.push({ id: null, name: `Bot (${seatLabel[seats[idx]]})`, seat: seats[idx], wind: winds[idx], isBot: true });
    }
    if (!room.initialSeatsAssigned) {
      assignRandomInitialSeats(room);
      room.initialSeatsAssigned = true;
    }
    // Completed rounds advance the room's game number and rotation.
    // Abandoned rounds restart with the same game number and rotation.
    const hadPreviousGame = !!room.G;
    const previousRoundCompleted = !!(room.G && room.G.roundCompleted);
    const prevG = hadPreviousGame
      ? { ...room.G, scores: { ...room.roomScores } }
      : { scores: { ...room.roomScores }, gameNum: 0, rotation: 0 };
    const nextRotation = !hadPreviousGame
      ? 0
      : previousRoundCompleted
        ? ((room.G.rotation || 0) + 1) % 4
        : (room.G.rotation || 0);
    room.G = initGameState(true, nextRotation, prevG);
    if (hadPreviousGame && !previousRoundCompleted) {
      room.G.gameNum = prevG.gameNum || 1;
    }
    room.G.passportEnabled = !!passportEnabled;
    room.G.southRoundEnabled = !!southRoundEnabled;
    room.G.westRoundEnabled = wantsWest;
    room.G.northRoundEnabled = wantsNorth;
    room.G.northWestRoundEnabled = wantsNorthWest;
    room.G.americanRoundEnabled = wantsAmerican;
    resetWallForRound(room.G);
    room.G.botDifficulty = selectedBotDifficulty;
    room.G.northWestJokerNumber = null;
    initRoundStats(room);
    room.pendingPassportGuideAcks = null;
    sendGameLog(room, `─── Game ${room.G.gameNum} started ───`);
    if (room.G.passportEnabled && !room.G.southRoundEnabled) {
      primePassportGuideAcks(room);
    }
    io.to(code).emit('gameStart', {
      players: room.players,
      gameNum: room.G.gameNum,
      passportEnabled: !!room.G.passportEnabled,
      botDifficulty: normalizeBotDifficulty(room.G.botDifficulty),
      southRoundEnabled: !!room.G.southRoundEnabled,
      westRoundEnabled: !!room.G.westRoundEnabled,
      northRoundEnabled: !!room.G.northRoundEnabled,
      northWestRoundEnabled: !!room.G.northWestRoundEnabled,
      americanRoundEnabled: !!room.G.americanRoundEnabled,
      awaitingPassportGuide: !!(room.pendingPassportGuideAcks && room.pendingPassportGuideAcks.size > 0),
    });
    if (room.G.passportEnabled && !room.G.southRoundEnabled) {
      maybeStartPreparedRound(room);
    } else {
      startPreparedRound(room);
    }
  });

  socket.on('passportOptionsClosed', ({ code }) => {
    const room = rooms[code?.toUpperCase()];
    if (!room?.G || !room.G.passportEnabled || room.G.southRoundEnabled) return;
    const seat = getSeat(room, socket.id);
    if (!seat || !(room.pendingPassportGuideAcks instanceof Set)) return;
    room.pendingPassportGuideAcks.delete(seat);
    maybeStartPreparedRound(room);
  });

  // ── EXCHANGES ──────────────────────────────────────────────────────────────
  socket.on('chooseNorthWestJoker', ({ code, number }) => {
    const room = rooms[code?.toUpperCase()];
    if (!room?.G) return;
    const seat = getSeat(room, socket.id);
    if (!seat) return;
    resolveNorthWestJokerChoice(room, seat, number);
  });

  socket.on('submitExchange', ({ code, tiles }) => {
    const room = rooms[code?.toUpperCase()];
    if (!room?.G) return;
    const G = room.G;
    const seat = getSeat(room, socket.id);
    if (!seat || !Array.isArray(tiles)) return;
    const americanInfo = G.americanRoundEnabled ? americanPhaseInfo(G.globalPhase) : null;
    const courtesyCount = G.globalPhase === 'american_courtesy_select'
      ? (G.americanCourtesyFinalCounts?.[seat] || 0)
      : null;
    if (G.americanRoundEnabled) {
      if (courtesyCount !== null) {
        if (tiles.length !== courtesyCount) return;
      } else if (americanInfo?.blind) {
        if (tiles.length < 0 || tiles.length > 3) return;
      } else if (tiles.length !== 3) return;
    } else if (tiles.length !== 3) return;
    const availableTiles = [...(G.hands[seat] || []), ...(G.receivedExchanges?.[seat] || [])];
    const selectedTiles = tiles
      .map(id => availableTiles.find(t => t.id === id))
      .filter(Boolean);
    if (selectedTiles.length !== tiles.length) return;
    if (G.americanRoundEnabled && selectedTiles.some(isAmericanJoker)) {
      socket.emit('error', 'Jokers cannot be passed in American Mahjong.');
      return;
    }
    G.exchangeSelections[seat] = tiles;
    G.humanPhase[seat] = 'exchange_wait';
    broadcastState(room);
    checkExchangeComplete(room);
  });

  socket.on('americanCharleston2Decision', ({ code, decision }) => {
    const room = rooms[code?.toUpperCase()];
    if (!room?.G || !room.G.americanRoundEnabled || room.G.globalPhase !== 'american_charleston_2_prompt') return;
    const seat = getSeat(room, socket.id);
    if (!seat || isBot(room, seat)) return;
    room.G.americanCharleston2Votes[seat] = decision === 'yes';
    room.G.humanPhase[seat] = 'exchange_wait';
    resolveAmericanCharleston2Votes(room);
  });

  socket.on('americanCourtesyCount', ({ code, count }) => {
    const room = rooms[code?.toUpperCase()];
    if (!room?.G || !room.G.americanRoundEnabled || room.G.globalPhase !== 'american_courtesy_prompt') return;
    const seat = getSeat(room, socket.id);
    const n = Number(count);
    if (!seat || isBot(room, seat) || !Number.isInteger(n) || n < 0 || n > 3) return;
    room.G.americanCourtesyCounts[seat] = n;
    room.G.humanPhase[seat] = 'exchange_wait';
    resolveAmericanCourtesyCounts(room);
  });

  socket.on('dealerExchangeDecision', ({ code, decision }) => {
    const room = rooms[code?.toUpperCase()];
    if (!room?.G) return;
    const seat = getSeat(room, socket.id);
    if (!seat) return;

    const isMeEast = seat === Object.keys(room.G.windMap).find(k => room.G.windMap[k] === 'east');
    if (!isMeEast || !isSouthDealerPromptPhase(room.G.globalPhase)) return;

    resolveDealerDecision(room, decision);
  });

  socket.on('moveReceivedTileToHand', ({ code, tileId }) => {
    const room = rooms[code?.toUpperCase()];
    if (!room?.G) return;
    const seat = getSeat(room, socket.id);
    if (!seat || !room.G.receivedExchanges || !room.G.receivedExchanges[seat]) return;

    const tile = room.G.receivedExchanges[seat].find(t => t.id === tileId);
    if (tile && !tile._inHand) {
      tile._inHand = true;
      room.G.hands[seat].push({ ...tile });
      replaceBonusTiles(room.G, seat, room);
      broadcastState(room);
    }
  });

  // ── PLAYER DRAW ────────────────────────────────────────────────────────────
  socket.on('playerDraw', ({ code }) => {
    const room = rooms[code.toUpperCase()];
    if (!room?.G) return;
    const G = room.G;
    const seat = getSeat(room, socket.id);
    if (!seat) return;

    // Normal draw
    if (G.currentPlayer !== seat || G.humanPhase[seat] !== 'draw') return;
    if (G.declaringMahjong) return; // game is paused while someone arranges tiles

    // Drawing closes the claim window (acts as a natural pass — all-human games)
    if (G.declWindow && G.declWindowFor.has(seat)) {
      closeDeclWindow(room);
    }
    if (wallLeft(G) <= 0) { endDraw(room); return; }

    G.lastDrawWasLastWall = wallLeft(G) === 1;
    let t = drawWall(G);
    if (!t) { endDraw(room); return; }

    while (t && isBonus(t)) {
      if (G.americanRoundEnabled) break;
      G.bonus[seat].push(t);
      if (!G.westRoundEnabled) sendGameLog(room, `${getPlayerLogName(room, seat)} revealed ${getTileName(t)}`);
      t = drawFlowerWall(G) || drawWall(G);
    }
    if (!t) { endDraw(room); return; }
    if (t) {
      G.hands[seat].push(t);
    }
    bumpStat(G, seat, 'draws');
    
    sendGameLog(room, `${getPlayerLogName(room, seat)} picked a tile`);

    G.lastDiscard = null;
    G.lastDiscardPlayer = null;
    G.humanPhase[seat] = 'discard';
    if (G.americanRoundEnabled) G.jokerExchangeAvailable[seat] = true;
    broadcastState(room);
  });

  // ── PLAYER BUY ───────────────────────────────────────────────────────────
  socket.on('playerBuy', ({ code }) => {
    const room = rooms[code.toUpperCase()];
    if (!room?.G) return;
    const G = room.G;
    const seat = getSeat(room, socket.id);
    if (!seat || !canBuyTile(G, seat)) return;

    const disc = G.lastDiscard;
    const discBy = G.lastDiscardPlayer;
    if (!disc || !discBy) return;

    if (G.declWindow && G.declWindowFor.has(seat)) {
      closeDeclWindow(room);
    }

    removeLastDiscard(G, discBy, disc);
    G.hands[seat].push(disc);
    G.scores[seat] -= 100;
    bumpStat(G, seat, 'buys');
    noteClaimFromStat(G, seat, discBy);

    sendGameLog(room, `${getPlayerLogName(room, seat)} bought ${getTileName(disc)} for 100 points`);

    G.lastDiscard = null;
    G.lastDiscardPlayer = null;
    G.humanPhase[seat] = 'discard';
    if (G.jokerExchangeAvailable) G.jokerExchangeAvailable[seat] = false;
    broadcastState(room);
  });

  // ── PLAYER DISCARD ────────────────────────────────────────────────────────
  socket.on('playerDiscard', ({ code, tileId }) => {
    const room = rooms[code.toUpperCase()];
    if (!room?.G) return;
    const G = room.G;
    const seat = getSeat(room, socket.id);
    if (!seat || G.currentPlayer !== seat || G.humanPhase[seat] !== 'discard') return;
    if (G.declaringMahjong) return; // game is paused while someone arranges tiles

    const idx = G.hands[seat].findIndex(t => t.id === tileId);
    if (idx === -1) return;

    const tile = G.hands[seat].splice(idx, 1)[0];
    updateWestCallingStates(G, seat);
    G.globalDiscards.push(tile);
    G.lastDiscard = tile;
    G.lastDiscardPlayer = seat;
    noteDiscardStat(G, seat, tile);
    if (G.westRoundEnabled && isEast(G, seat) && G.globalDiscards.length === 1) {
      G.firstEastDiscardId = tile.id;
    }
    
    // Log before closing phase so client sees it
    sendGameLog(room, `${getPlayerLogName(room, seat)} discarded a tile`);

    G.humanPhase[seat] = 'wait';
    if (G.jokerExchangeAvailable) G.jokerExchangeAvailable[seat] = false;
    openClaimWindow(room, seat);
  });

  // ── PLAYER PUNG ──────────────────────────────────────────────────────────
  socket.on('playerPung', ({ code }) => {
    const room = rooms[code.toUpperCase()];
    if (!room?.G) return;
    const G = room.G;
    const seat = getSeat(room, socket.id);
    if (!seat || !G.declWindow || !G.declWindowFor.has(seat)) return;
    if (G.declaringMahjong) return; // game is paused while someone arranges tiles
    if (!canPung(G, seat, G.lastDiscard)) return;

    const discBy = G.lastDiscardPlayer;
    closeDeclWindow(room);
    doPung(G, seat, G.lastDiscard, discBy, room);
    G.humanPhase[seat] = 'discard';
    PLAYERS.filter(p => p !== seat).forEach(p => { G.humanPhase[p] = 'wait'; });
    broadcastState(room);
  });

  // ── PLAYER KONG ──────────────────────────────────────────────────────────
  socket.on('playerKong', ({ code, tileId }) => {
    const room = rooms[code.toUpperCase()];
    if (!room?.G) return;
    const G = room.G;
    const seat = getSeat(room, socket.id);
    if (!seat || G.declaringMahjong) return;

    const canClaim = G.declWindow && G.declWindowFor.has(seat) && canClaimKong(G, seat, G.lastDiscard);
    const canSelf = canSelfKong(G, seat, tileId);
    if (!canClaim && !canSelf) return;

    if (canClaim) {
      const discBy = G.lastDiscardPlayer;
      closeDeclWindow(room);
      doClaimKong(G, seat, G.lastDiscard, discBy, room);
    } else {
      const selectedTile = tileId != null ? (G.hands[seat] || []).find(t => t.id === tileId) : null;
      const kongKey = selectedTile ? tileKey(selectedTile) : getSelfKongKeys(G, seat)[0];
      if (!kongKey || !doSelfKong(G, seat, kongKey, room)) return;
    }

    const replacement = drawSouthReplacementTile(G, seat, room);
    if (G.gameOver || !replacement) return;

    G.humanPhase[seat] = 'discard';
    PLAYERS.filter(p => p !== seat).forEach(p => { G.humanPhase[p] = 'wait'; });
    broadcastState(room);
  });

  // ── PLAYER CHOW ──────────────────────────────────────────────────────────
  socket.on('playerChow', ({ code, combo }) => {
    const room = rooms[code.toUpperCase()];
    if (!room?.G) return;
    const G = room.G;
    const seat = getSeat(room, socket.id);
    if (!seat || !G.declWindow || !G.declWindowFor.has(seat)) return;
    if (G.declaringMahjong) return; // game is paused while someone arranges tiles
    if (!canChowFrom(G, seat, G.lastDiscard, G.lastDiscardPlayer)) return;

    // Validate requested combo if provided
    const requestedCombo = (Array.isArray(combo) && combo.length === 3) ? combo.map(Number) : null;

    const discBy = G.lastDiscardPlayer;
    closeDeclWindow(room);
    if (!doChow(G, seat, G.lastDiscard, discBy, requestedCombo, room)) return;
    G.humanPhase[seat] = 'discard';
    PLAYERS.filter(p => p !== seat).forEach(p => { G.humanPhase[p] = 'wait'; });
    broadcastState(room);
  });

  // ── PLAYER AMERICAN CLAIM INTENT ─────────────────────────────────────────
  socket.on('playerAmericanClaimIntent', ({ code }) => {
    const room = rooms[code?.toUpperCase()];
    if (!room?.G) return;
    const G = room.G;
    const seat = getSeat(room, socket.id);
    if (!seat || !G.americanRoundEnabled || G.declaringMahjong) return;
    if (!G.declWindow || !G.declWindowFor.has(seat)) return;
    const canClaim = Object.keys(AMERICAN_CLAIM_SIZES).some(kind => canAmericanClaimSet(G, seat, G.lastDiscard, kind));
    if (!canClaim) return;

    if (G.declWindowTimer) {
      clearTimeout(G.declWindowTimer);
      G.declWindowTimer = null;
    }
    G.declWindowDeadline = null;
    G.declWindowFor = new Set([seat]);
    G.currentPlayer = seat;
    PLAYERS.forEach(p => { G.humanPhase[p] = 'wait'; });
    G.humanPhase[seat] = 'wait';
    broadcastState(room);
  });

  // ── PLAYER AMERICAN CLAIM ────────────────────────────────────────────────
  socket.on('playerAmericanClaim', ({ code, kind }) => {
    const room = rooms[code.toUpperCase()];
    if (!room?.G) return;
    const G = room.G;
    const seat = getSeat(room, socket.id);
    if (!seat || !G.americanRoundEnabled || G.declaringMahjong) return;
    if (!G.declWindow || !G.declWindowFor.has(seat)) return;
    if (!AMERICAN_CLAIM_SIZES[kind]) return;
    if (!canAmericanClaimSet(G, seat, G.lastDiscard, kind)) return;

    const discBy = G.lastDiscardPlayer;
    closeDeclWindow(room);
    if (!doAmericanClaimSet(G, seat, G.lastDiscard, discBy, kind, room)) return;
    G.humanPhase[seat] = 'discard';
    PLAYERS.filter(p => p !== seat).forEach(p => { G.humanPhase[p] = 'wait'; });
    broadcastState(room);
  });

  // ── PLAYER AMERICAN JOKER EXCHANGE ───────────────────────────────────────
  socket.on('playerJokerExchange', ({ code, targetSeat, setIndex, jokerTileId, replacementTileId }) => {
    const room = rooms[code?.toUpperCase()];
    if (!room?.G) return;
    const G = room.G;
    const seat = getSeat(room, socket.id);
    if (!seat || G.declaringMahjong) return;

    const result = doAmericanJokerExchange(
      G,
      seat,
      targetSeat,
      Number(setIndex),
      Number(jokerTileId),
      Number(replacementTileId),
      room
    );
    if (!result.ok) {
      socket.emit('error', result.reason || 'Joker exchange is not available.');
      return;
    }
    queueAmericanDiscardPrecompute(room, G, seat);
    broadcastState(room);
  });

  // ── PLAYER MAHJONG ───────────────────────────────────────────────────────
  socket.on('playerMahjong', ({ code, slots, passportClaim, passportSlots, remainingSlots, northClaims, northPassportSlots, northRemainderSlot }) => {
    const room = rooms[code.toUpperCase()];
    if (!room?.G) return;
    const G = room.G;
    const seat = getSeat(room, socket.id);
    if (!seat) return;

    const isSelfDraw = G.currentPlayer === seat && G.humanPhase[seat] === 'discard';
    const isDiscClaim = !!G.lastDiscard && G.lastDiscardPlayer !== seat;
    if (!isSelfDraw && !isDiscClaim) return;
    if (G.americanRoundEnabled && isDiscClaim && G.lastDiscard?.suit === 'joker') return;

    const claimTile = isDiscClaim ? G.lastDiscard : null;
    const claimFrom = isDiscClaim ? G.lastDiscardPlayer : null;
    const noMelds = G.displayed[seat].length === 0;
    const isConc = noMelds && isDiscClaim;
    const isSelf = noMelds && isSelfDraw;

    // Validate the submitted arrangement
    // Classic slots contain only unlocked tiles; passport slots contain all tiles,
    // including exposed melds as whole movable groups.
    const displayed = G.displayed[seat];
    const lockedCount = displayed.length;
    const neededSets = 4 - lockedCount;
    const usesGroupedPassportDecl = G.passportEnabled || G.northRoundEnabled;
    const allowedTiles = usesGroupedPassportDecl
      ? [...G.hands[seat], ...displayed.flat(), ...(claimTile ? [claimTile] : [])]
      : [...G.hands[seat], ...(claimTile ? [claimTile] : [])];
    const allowedById = new Map(allowedTiles.map(t => [t.id, t]));
    const rawNorthPassportSlots = Array.isArray(northPassportSlots) ? northPassportSlots.flat() : [];
    const rawNorthRemainder = Array.isArray(northRemainderSlot) && northRemainderSlot.length ? [northRemainderSlot] : [];
    const rawSubmittedSlots = G.northRoundEnabled
      ? [...rawNorthPassportSlots, ...rawNorthRemainder]
      : G.passportEnabled ? [...(passportSlots || []), ...(remainingSlots || [])] : (slots || []);
    const submittedSlots = rawSubmittedSlots.map(slot =>
      Array.isArray(slot) ? slot.map(t => allowedById.get(t.id) || t) : slot
    );
    const normalizedPassportSlots = G.passportEnabled
      ? (passportSlots || []).map(slot => Array.isArray(slot) ? slot.map(t => allowedById.get(t.id) || t) : slot)
      : [];
    const normalizedRemainingSlots = G.passportEnabled
      ? (remainingSlots || []).map(slot => Array.isArray(slot) ? slot.map(t => allowedById.get(t.id) || t) : slot)
      : [];
    const normalizedNorthPassportSlots = G.northRoundEnabled
      ? (northPassportSlots || []).map(group => Array.isArray(group) ? group.map(slot => Array.isArray(slot) ? slot.map(t => allowedById.get(t.id) || t) : slot) : group)
      : [];
    const normalizedNorthRemainderSlot = G.northRoundEnabled && Array.isArray(northRemainderSlot)
      ? northRemainderSlot.map(t => allowedById.get(t.id) || t)
      : [];
    const setSlots = usesGroupedPassportDecl ? [] : submittedSlots.slice(0, neededSets);
    const pairSlot = usesGroupedPassportDecl ? [] : submittedSlots[submittedSlots.length - 1];
    const allSets = [...displayed, ...setSlots];

    const allowedIds = new Set(allowedTiles.map(t => t.id));
    const allSlotTiles = submittedSlots.flat();
    const submittedIds = allSlotTiles.map(t => t.id);

    let valid = true;
    let passportFailReason = null;

    if (G.northRoundEnabled) {
      if (!allSlotTiles.every(t => t && allowedIds.has(t.id))) valid = false;
      if (new Set(submittedIds).size !== submittedIds.length) valid = false;
      if (allSlotTiles.length !== allowedTiles.length) valid = false;
      if (valid && !displayedSetsKeptWhole(displayed, submittedSlots)) {
        valid = false;
        passportFailReason = 'Exposed sets must be moved as whole sets.';
      }
      if (valid) {
        const northResult = validateNorthEastSlots(northClaims, normalizedNorthPassportSlots, normalizedNorthRemainderSlot);
        if (!northResult.ok) {
          valid = false;
          passportFailReason = northResult.reason || 'Your hand does not satisfy North Round.';
        }
      }
    } else if (G.americanRoundEnabled) {
      const result = AmericanRules.validateMahjong({
        hand: G.hands[seat],
        displayed: G.displayed[seat],
        concealedKongs: G.concealedKongs?.[seat] || [],
        extraTile: claimTile,
        seat,
      });
      if (!result.ok) {
        valid = false;
        passportFailReason = result.reason || 'Hand does not match any American 2026 card pattern.';
      }
    } else if (G.westRoundEnabled) {
      const rules = G.northWestRoundEnabled ? NorthWestRules : WestRules;
      const result = rules.validateMahjong({
        hand: G.hands[seat],
        displayed: G.displayed[seat],
        concealedKongs: G.concealedKongs?.[seat] || [],
        bonus: G.bonus[seat],
        extraTile: claimTile,
        seat,
        windMap: G.windMap,
        jokerNumber: G.northWestJokerNumber,
      });
      if (!result.ok) {
        valid = false;
        passportFailReason = result.reason || `Hand does not satisfy ${G.northWestRoundEnabled ? 'North (West)' : 'West/Goulash'} rules.`;
      }
    } else if (G.southRoundEnabled) {
      // South round: validate from authoritative server state — ignore submitted slot layout
      const card = G.southChosenCards && G.southChosenCards[seat];
      if (!card) {
        valid = false;
        passportFailReason = 'No card selected for this round.';
      } else {
        const allTiles = fullHand(G, seat);
        if (claimTile) allTiles.push(claimTile);
        const result = validateSouthCard(card, allTiles, G, seat, { displayedMelds: G.displayed[seat] || [] });
        if (!result.ok) {
          valid = false;
          passportFailReason = result.reason || `Hand does not satisfy ${card.name}.`;
        }
      }
    } else {
      if (!allSlotTiles.every(t => t && allowedIds.has(t.id))) valid = false;
      if (new Set(submittedIds).size !== submittedIds.length) valid = false;
      if (allSlotTiles.length !== allowedTiles.length) valid = false;

      if (valid) {
        if (G.passportEnabled) {
          if (!passportClaim || !ACTIVE_PASSPORT_KEYS.includes(passportClaim)) {
            valid = false;
            passportFailReason = 'No passport combination was declared.';
          } else if (!displayedSetsKeptWhole(displayed, submittedSlots)) {
            valid = false;
            passportFailReason = 'Exposed sets must be moved as whole sets.';
          } else {
            const passportResult = validatePassportClaimSlots(normalizedPassportSlots, normalizedRemainingSlots, passportClaim);
            if (!passportResult.ok) {
              valid = false;
              passportFailReason = passportResult.reason || 'Your hand does not satisfy the declared passport combination.';
            }
          }
        } else {
          // Classic mode: neededSets unlocked sets + 1 pair
          if (slots.length !== neededSets + 1) {
            valid = false;
          } else {
            for (const s of setSlots) { if (!validateSlot(s, 'set')) { valid = false; break; } }
            if (valid && !validateSlot(pairSlot, 'pair')) {
              if (pairSlot.length === 2 && hasCrochet(allSets)) {
                const [a, b] = pairSlot;
                const ok = ['char', 'bam', 'circ'].includes(a.suit) && ['char', 'bam', 'circ'].includes(b.suit)
                  && a.value === b.value && a.suit !== b.suit;
                if (!ok) valid = false;
              } else { valid = false; }
            }
          }
        }
      }
    }

    G.declaringMahjong = null;
    if (valid) {
      closeDeclWindow(room);
      // Store passport info for display in win modal
      if (G.passportEnabled) {
        G.winningPassportInfo = {
          passportSlots: normalizedPassportSlots,
          remainingSlots: normalizedRemainingSlots,
          passportClaim: passportClaim,
        };
      }
      if (G.northRoundEnabled) {
        G.winningNorthInfo = {
          claims: northClaims,
          passportSlots: normalizedNorthPassportSlots,
          remainderSlot: normalizedNorthRemainderSlot,
        };
      }
      declareWin(room, seat, isConc, isSelf, claimTile, claimFrom);
    } else {
      // Wrong Mahjong → dead hand
      closeDeclWindow(room);
      if (passportFailReason) {
        sendGameLog(room, `❌ ${getPlayerLogName(room, seat)} - Passport not satisfied (dead)`);
      } else {
        sendGameLog(room, `❌ ${getPlayerLogName(room, seat)} - Invalid hand (dead)`);
      }
      G.dead[seat] = true;
      bumpStat(G, seat, 'wrongMahjongs');
      G.stats?.wrongMahjongEvents?.push({
        seat,
        reason: passportFailReason || 'Invalid hand',
        atMs: Date.now(),
        mode: getModeKey(G),
      });
      G.lastDiscard = null;
      G.lastDiscardPlayer = null;
      io.to(room.code).emit('wrongMahjong', { seat, name: getPlayerLogName(room, seat), passportFailReason });
      broadcastState(room);
      nextTurn(room, isDiscClaim ? claimFrom : seat);
    }
  });

  // ── NEXT GAME ────────────────────────────────────────────────────────────
  socket.on('nextGame', ({ code }) => {
    const room = rooms[code.toUpperCase()];
    if (!room?.G?.gameOver) return;
    // Save scores to room level, then start a fresh game round preserving them
    room.roomScores = { ...room.G.scores };
    const nextRotation = (room.G.rotation + 1) % 4;
    const prevG = room.G; // carries scores, gameNum, and selected mode
    room.G = initGameState(true, nextRotation, prevG);
    initRoundStats(room);
    room.pendingPassportGuideAcks = null;
    sendGameLog(room, `─── Game ${room.G.gameNum} started ───`);
    if (room.G.passportEnabled && !room.G.southRoundEnabled) {
      primePassportGuideAcks(room);
    }
    io.to(room.code).emit('gameStart', {
      players: room.players,
      gameNum: room.G.gameNum,
      passportEnabled: !!room.G.passportEnabled,
      botDifficulty: normalizeBotDifficulty(room.G.botDifficulty),
      southRoundEnabled: !!room.G.southRoundEnabled,
      westRoundEnabled: !!room.G.westRoundEnabled,
      northRoundEnabled: !!room.G.northRoundEnabled,
      northWestRoundEnabled: !!room.G.northWestRoundEnabled,
      americanRoundEnabled: !!room.G.americanRoundEnabled,
      awaitingPassportGuide: !!(room.pendingPassportGuideAcks && room.pendingPassportGuideAcks.size > 0),
    });
    if (room.G.passportEnabled && !room.G.southRoundEnabled) {
      maybeStartPreparedRound(room);
    } else {
      startPreparedRound(room);
    }
  });

  socket.on('returnToLobby', ({ code }) => {
    const room = rooms[code.toUpperCase()];
    if (!room) return;
    // End any active game and save scores. Do NOT null room.G here — pending bot
    // setTimeout callbacks reference room.G and would throw if it becomes null,
    // crashing the server. Setting gameOver:true is enough; every callback checks it.
    if (room.G) {
      if (room.G.declWindowTimer) {
        clearTimeout(room.G.declWindowTimer);
        room.G.declWindowTimer = null;
      }
      room.G.gameOver = true;
      if (room.G.roundCompleted) {
        room.roomScores = { ...room.G.scores };
      }
    }
    room.started = false;
    // room.G intentionally kept (with gameOver:true) — overwritten by startGame
    io.to(room.code).emit('returnedToLobby', { roomScores: room.roomScores });
  });

  // ── SOUTH ROUND CARD SELECTION ───────────────────────────────────────────
  socket.on('selectSouthCard', ({ code, cardId }) => {
    const room = rooms[code?.toUpperCase()];
    if (!room?.G) return;
    const seat = getSeat(room, socket.id);
    if (!seat) return;
    resolveSouthCardChoice(room, seat, cardId);
  });

  // ── MAHJONG DECLARING NOTIFICATION ──────────────────────────────────────
  socket.on('mahjongDeclaring', ({ code }) => {
    const room = rooms[code.toUpperCase()];
    if (!room?.G) return;
    const player = room.players.find(p => p.id === socket.id);
    if (!player) return;
    const G = room.G;
    const seat = player.seat;
    // Validate: must be claiming a live discard OR own discard turn with a winning hand.
    const isSelfDraw = G.currentPlayer === seat && G.humanPhase[seat] === 'discard';
    const isDiscClaim = !!G.lastDiscard && G.lastDiscardPlayer !== seat;
    
    // Safety: ignore if not a valid moment OR someone else is already arranging
    if (!isSelfDraw && !isDiscClaim) return; 
    if (G.declaringMahjong && G.declaringMahjong !== seat) return;

    // Pause the game — cancel timer and mark who is declaring
    if (G.declWindowTimer) { clearTimeout(G.declWindowTimer); G.declWindowTimer = null; }
    G.declaringMahjong = seat;
    broadcastState(room);
    // Also broadcast the legacy notification so the banner shows
    io.to(room.code).emit('mahjongDeclaring', { name: player.name, seat });
  });

  socket.on('mahjongDeclCancelled', ({ code }) => {
    const room = rooms[code.toUpperCase()];
    if (!room?.G) return;
    const player = room.players.find(p => p.id === socket.id);
    if (!player) return;
    const G = room.G;
    if (G.declaringMahjong === player.seat) {
      G.declaringMahjong = null;
      // If we were in a claim window, we should technically resume it, 
      // but simpler to just broadcast state and let humans click "Mahjong" again.
      broadcastState(room);
    }
  });

  // ── CHAT ─────────────────────────────────────────────────────────────────
  socket.on('chatMessage', ({ code, message }) => {
    const room = rooms[code.toUpperCase()];
    if (!room) return;
    const player = room.players.find(p => p.id === socket.id);
    if (!player) return;
    io.to(code).emit('chatMessage', { name: player.name, message });
  });

  // ── LEAVE ROOM / RETURN HOME ─────────────────────────────────────────────
  socket.on('hostEnteredLobby', ({ code }) => {
    const room = rooms[String(code || '').toUpperCase()];
    if (!room) return;
    if (room.players[0]?.id !== socket.id) return; // only the host may broadcast this
    socket.to(room.code).emit('hostEnteredLobby');
  });

  socket.on('leaveRoom', ({ code }) => {
    const room = rooms[String(code || '').toUpperCase()];
    if (!room) return;
    socket.leave(room.code);
    removePlayerFromRoom(room, socket.id);
  });

  // ── DISCONNECT ───────────────────────────────────────────────────────────
  socket.on('disconnect', () => {
    console.log('Player disconnected:', socket.id);
    for (const [, room] of Object.entries(rooms)) {
      if (removePlayerFromRoom(room, socket.id)) break;
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Mahjong server running on port ${PORT}`));
