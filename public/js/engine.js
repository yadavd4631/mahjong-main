// ═══════════════════════════════════════════════════════
// GAME ENGINE — state, dealing, win detection, scoring
// ═══════════════════════════════════════════════════════

const PLAYERS = ['east', 'south', 'west', 'north'];
const PLAYER_WINDS = { east: 'E', south: 'S', west: 'W', north: 'N' };

// Wind rotation: dealer passes to the next player in physical play order
// (Left→Bottom→Right→Top). Wind labels follow East→South→West→North.
// Index = rotation (0-3). Value = { codePlayer: displayedWind }.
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
const WIND_CHARS = { east: '東', south: '南', west: '西', north: '北' };

function dealerOf(rotation) {
  const wm = WIND_MAPS[rotation % 4];
  return PLAYERS.find(p => wm[p] === 'east');
}

function turnOrderOf(rotation) {
  const wm = WIND_MAPS[rotation % 4];
  return ['east', 'south', 'west', 'north'].map(w => PLAYERS.find(p => wm[p] === w));
}

function isEast(player) {
  return (G.windMap || WIND_MAPS[0])[player] === 'east';
}

// G is declared and managed by client.js (multiplayer mirror from server)
// All engine functions below reference the global G set there.

function initGame(keepScores = false, rotation = 0) {
  const wall = buildWall();
  const prevScores = keepScores ? { ...G.scores } : { east: 0, south: 0, west: 0, north: 0 };
  const prevGame = keepScores ? (G.gameNum || 0) : 0;
  const rot = ((rotation % 4) + 4) % 4;

  G = {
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
    gameNum: prevGame + 1,
    passportRequired: passportOn,
    selectedTile: null,
    humanPhase: 'discard',
    eastFirstTurn: true,
    lastDiscard: null,
    lastDiscardPlayer: null,
    declWindow: false,
    turnOrder: turnOrderOf(rot),
  };
}

function drawWall() {
  if (G.wallIdx >= G.wall.length) return null;
  return G.wall[G.wallIdx++];
}

function drawFlowerWall() {
  const ei = G.wall.length - 1 - G.flowerPulls;
  if (ei < G.wallIdx) return null;
  G.flowerPulls++;
  return G.wall[ei];
}

function wallLeft() {
  return G.wall.length - G.wallIdx - G.flowerPulls;
}

function dealGame() {
  const order = ['east', 'south', 'west', 'north'];
  for (let r = 0; r < 3; r++)
    order.forEach(p => {
      for (let i = 0; i < 4; i++) {
        const t = drawWall();
        if (t) G.hands[p].push(t);
      }
    });
  order.forEach(p => { const t = drawWall(); if (t) G.hands[p].push(t); });
  const ex = drawWall(); if (ex) G.hands['east'].push(ex);
  order.forEach(p => replaceBonusTiles(p));
  order.forEach(p => G.hands[p].sort(tileSort));
}

function replaceBonusTiles(player) {
  const bonus = G.hands[player].filter(isBonus);
  if (!bonus.length) return;
  G.hands[player] = G.hands[player].filter(t => !isBonus(t));
  G.bonus[player].push(...bonus);
  bonus.forEach(() => {
    let rep = drawFlowerWall() || drawWall();
    while (rep && isBonus(rep)) {
      G.bonus[player].push(rep);
      rep = drawFlowerWall() || drawWall();
    }
    if (rep) {
      G.hands[player].push(rep);
    }
  });
  G.hands[player].sort(tileSort);
}

// ── WIN DETECTION ─────────────────────────────────────
// FIXED: counts displayed sets + hand tiles = full 14

function fullHand(player) {
  // Combine tiles in hand with all displayed sets flattened
  const inHand = G.hands[player].filter(t => !isBonus(t));
  const inDisplay = G.displayed[player].flat();
  return [...inHand, ...inDisplay];
}

// Passport helpers (PASSPORT_KEYS, checkPassportFromArrangement, anyPassportSatisfied)
// live in public/js/passport.js and are available as globals.

function canWin(player, extraTile = null) {
  const tiles = fullHand(player);
  if (extraTile) tiles.push(extraTile);
  // Must have exactly 14 non-bonus tiles
  if (tiles.length !== 14) return false;
  if (!checkWin(tiles)) return false;
  // In passport mode, also verify at least one passport is achievable
  if (G.passportEnabled) {
    const arr = findWinArrangement(tiles);
    if (!arr) return false;
    const [pair, ...sets] = arr;
    return anyPassportSatisfied(sets, pair);
  }
  return true;
}

function checkWin(tiles) {
  // Try every possible pair combination
  const seen = new Set();
  for (let i = 0; i < tiles.length; i++) {
    const k = tileKey(tiles[i]);
    if (seen.has(k)) continue;
    seen.add(k);
    for (let j = i + 1; j < tiles.length; j++) {
      if (tileKey(tiles[j]) !== k) continue;
      // tiles[i] and tiles[j] form the pair
      const rest = tiles.filter((_, idx) => idx !== i && idx !== j);
      if (checkSets(rest)) return true;
      break; // only need one pair attempt per key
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

  // Try pung
  const sameK = sorted.filter(t => tileKey(t) === k);
  if (sameK.length >= 3) {
    const used = new Set(sameK.slice(0, 3).map(t => t.id));
    if (checkSets(sorted.filter(t => !used.has(t.id)))) return true;
  }

  // Numbered suits only for chow/mixed/crochet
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

    // Mixed chow — consecutive, different suits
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

    // Crochet — same value, all 3 different suits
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

// Returns the winning arrangement as an array of groups, or null if no valid win.
// e.g. [[pair_tile, pair_tile], [set1_t1, set1_t2, set1_t3], ...]
function findWinArrangement(tiles) {
  const seen = new Set();
  for (let i = 0; i < tiles.length; i++) {
    const k = tileKey(tiles[i]);
    if (seen.has(k)) continue;
    seen.add(k);
    for (let j = i + 1; j < tiles.length; j++) {
      if (tileKey(tiles[j]) !== k) continue;
      const pair = [tiles[i], tiles[j]];
      const rest = tiles.filter((_, idx) => idx !== i && idx !== j);
      const sets = findSetsArr(rest);
      if (sets !== null) return [pair, ...sets];
      break;
    }
  }
  return null;
}

function findSetsArr(tiles) {
  if (tiles.length === 0) return [];
  if (tiles.length % 3 !== 0) return null;
  const sorted = [...tiles].sort(tileSort);
  const first = sorted[0];
  const k = tileKey(first);

  // Try pung
  const sameK = sorted.filter(t => tileKey(t) === k);
  if (sameK.length >= 3) {
    const pung = sameK.slice(0, 3);
    const used = new Set(pung.map(t => t.id));
    const rest = findSetsArr(sorted.filter(t => !used.has(t.id)));
    if (rest !== null) return [pung, ...rest];
  }

  if (['char', 'bam', 'circ'].includes(first.suit)) {
    const v = first.value;

    // Pure chow
    const t2 = sorted.find(t => t.suit === first.suit && t.value === v + 1 && t.id !== first.id);
    if (t2) {
      const t3 = sorted.find(t => t.suit === first.suit && t.value === v + 2 && t.id !== first.id && t.id !== t2.id);
      if (t3) {
        const chow = [first, t2, t3];
        const used = new Set(chow.map(t => t.id));
        const rest = findSetsArr(sorted.filter(t => !used.has(t.id)));
        if (rest !== null) return [chow, ...rest];
      }
    }

    // Mixed chow — consecutive, different suits
    const others = ['char', 'bam', 'circ'].filter(s => s !== first.suit);
    for (const s2 of others) {
      for (const s3 of ['char', 'bam', 'circ'].filter(s => s !== first.suit && s !== s2)) {
        const tm2 = sorted.find(t => t.suit === s2 && t.value === v + 1);
        const tm3 = sorted.find(t => t.suit === s3 && t.value === v + 2);
        if (tm2 && tm3) {
          const chow = [first, tm2, tm3];
          const used = new Set(chow.map(t => t.id));
          const rest = findSetsArr(sorted.filter(t => !used.has(t.id)));
          if (rest !== null) return [chow, ...rest];
        }
      }
    }

    // Crochet — same value, all 3 different suits
    const ot = ['char', 'bam', 'circ'].filter(s => s !== first.suit);
    const tc1 = sorted.find(t => t.suit === ot[0] && t.value === v);
    const tc2 = sorted.find(t => t.suit === ot[1] && t.value === v);
    if (tc1 && tc2) {
      const croc = [first, tc1, tc2];
      const used = new Set(croc.map(t => t.id));
      const rest = findSetsArr(sorted.filter(t => !used.has(t.id)));
      if (rest !== null) return [croc, ...rest];
    }
  }

  return null;
}

function canPung(player, disc) {
  if (!disc) return false;
  return G.hands[player].filter(t => tileKey(t) === tileKey(disc)).length >= 2;
}

function canChowFrom(player, disc, discBy) {
  const order = G.turnOrder;
  const myIdx = order.indexOf(player);
  const leftOf = order[(myIdx + order.length - 1) % order.length];
  if (leftOf !== discBy) return false;
  if (!['char', 'bam', 'circ'].includes(disc.suit)) return false;
  const v = disc.value;
  const has = val => G.hands[player].some(t => t.suit === disc.suit && t.value === val);
  return (has(v - 2) && has(v - 1)) || (has(v - 1) && has(v + 1)) || (has(v + 1) && has(v + 2));
}

// ── SCORING ───────────────────────────────────────────

/**
 * scoreWin — determine hand type and label.
 *   isConc : no melds were displayed AND the winning tile came from a discard
 *   isSelf : no melds displayed AND winning tile drawn from wall (fully concealed)
 *
 * Base amounts are for non-East losers paying a non-East winner.
 * East always doubles (pays/receives ×2), handled in applyScores.
 *
 *   Normal hand          → 500  (East: 1000)
 *   Concealed hand       → 1000 (East: 2000)
 *   Fully Concealed hand → 2000 (East: 4000)
 */
function scoreWin(_winner, isConc, isSelf) {
  let base, label;
  if (isSelf) {
    base = 2000; label = 'Fully Concealed Hand (self-draw)';
  } else if (isConc) {
    base = 1000; label = 'Concealed Hand';
  } else {
    base = 500; label = 'Normal Hand';
  }
  const bonusByPlayer = {};
  PLAYERS.forEach(p => { bonusByPlayer[p] = calcFlowerBonus(p); });
  return { base, label, bonusByPlayer };
}

/**
 * calcFlowerBonus — evaluate bonus tiles held by a player.
 *
 * Tiers (can stack if multiple conditions apply):
 *   Own pair  : player holds their own-seat flower AND own-seat season → +500
 *   Mixed     : holds at least 1 flower AND at least 1 season (not pure) → +500
 *   Pure      : holds all 4 flowers OR all 4 seasons → +1000
 *
 * "Own flower/season" = tile whose value matches the player's seat number
 *   East=1, South=2, West=3, North=4
 */
function calcFlowerBonus(player) {
  const tiles    = G.bonus[player] || [];
  if (!tiles.length) return 0;
  const windWord = (G.windMap && G.windMap[player]) || player;
  const windIdx  = ['east', 'south', 'west', 'north'].indexOf(windWord);
  const seatNum  = windIdx >= 0 ? windIdx + 1 : ['east', 'south', 'west', 'north'].indexOf(player) + 1;
  const roundNum = G.southRoundEnabled ? 2 : 1;
  
  const flowers  = tiles.filter(t => t.suit === 'flower');
  const seasons  = tiles.filter(t => t.suit === 'season');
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

/**
 * applyScores — transfer points from losers to winner.
 *
 * Payment rule (East always pays/receives double):
 *   Non-East winner:
 *     - Each non-East loser pays `base`
 *     - East loser pays `base × 2`
 *   East winner:
 *     - Every loser pays `base × 2`
 *
 * Flower/season bonus is paid separately by each loser
 * with the same East-double rule applied.
 */
function applyScores(winner, sd) {
  const isEastWin = isEast(winner);
  PLAYERS.forEach(p => {
    if (p === winner) return;
    const mult = (isEast(p) || isEastWin) ? 2 : 1;
    const handPay = sd.base * mult;
    G.scores[winner] += handPay;
    G.scores[p] -= handPay;
  });
}

/**
 * payFlowerBonuses — pay out flower/season bonuses from all players
 * to each player who holds them. Called on draw (no winner) so that
 * bonus tiles always pay regardless of game outcome.
 */
function payFlowerBonuses() {
  PLAYERS.forEach(recipient => {
    const bonus = calcFlowerBonus(recipient);
    if (!bonus) return;
    PLAYERS.forEach(payer => {
      if (payer === recipient) return;
      const mult = (isEast(payer) || isEast(recipient)) ? 2 : 1;
      const pay = bonus * mult;
      G.scores[recipient] += pay;
      G.scores[payer] -= pay;
    });
  });
}

// ── SET OPERATIONS ────────────────────────────────────

function doPung(player, disc, discBy) {
  const k = tileKey(disc);
  const matching = G.hands[player].filter(t => tileKey(t) === k).slice(0, 2);
  G.hands[player] = G.hands[player].filter(t => !matching.map(m => m.id).includes(t.id));
  G.displayed[player].push([...matching, disc].sort(tileSort));
  removeLastDiscard(discBy, disc);
  G.currentPlayer = player;
  G.lastDiscard = null;
}

function doChow(player, disc, discBy) {
  const v = disc.value, s = disc.suit;
  const combos = [[v - 2, v - 1, v], [v - 1, v, v + 1], [v, v + 1, v + 2]];
  for (const combo of combos) {
    const handTiles = combo
      .filter(val => val !== v)
      .map(val => G.hands[player].find(t => t.suit === s && t.value === val));
    if (handTiles.every(Boolean)) {
      G.hands[player] = G.hands[player].filter(t => !handTiles.map(a => a.id).includes(t.id));
      G.displayed[player].push([...handTiles, disc].sort(tileSort));
      removeLastDiscard(discBy, disc);
      G.currentPlayer = player;
      G.lastDiscard = null;
      return;
    }
  }
}

function removeLastDiscard(discBy, disc) {
  const di = G.globalDiscards.findIndex(t => t.id === disc.id);
  if (di !== -1) G.globalDiscards.splice(di, 1);
}

// ── SLOT VALIDATION ───────────────────────────────────

function validateSlot(tiles, type) {
  // type: 'set' or 'pair'
  if (type === 'pair') {
    if (tiles.length !== 2) return false;
    // Normal pair: identical
    if (tileKey(tiles[0]) === tileKey(tiles[1])) return true;
    // Knit: different tiles allowed only if a crochet exists in sets (checked externally)
    return false;
  }
  if (tiles.length !== 3) return false;

  // Pung: all 3 identical
  if (tiles.every(t => tileKey(t) === tileKey(tiles[0]))) return true;

  // Only numbered suits for chow/mixed/crochet
  const suits = tiles.map(t => t.suit);
  const vals = tiles.map(t => t.value);
  const allNumbered = suits.every(s => ['char', 'bam', 'circ'].includes(s));
  if (!allNumbered) return false;

  const sortedVals = [...vals].sort((a, b) => a - b);

  // Pure chow: same suit, consecutive
  if (suits.every(s => s === suits[0])) {
    if (sortedVals[1] === sortedVals[0] + 1 && sortedVals[2] === sortedVals[0] + 2) return true;
  }

  // Sort tiles by value for mixed checks
  const sorted = [...tiles].sort((a, b) => a.value - b.value);

  // Mixed chow: consecutive values, all different suits
  const allDiffSuits = new Set(suits).size === 3;
  if (allDiffSuits && sorted[1].value === sorted[0].value + 1 && sorted[2].value === sorted[0].value + 2) return true;

  // Crochet: same value, all 3 different suits
  if (allDiffSuits && vals.every(v => v === vals[0])) return true;

  return false;
}

function hasCrochet(sets) {
  return sets.some(tiles => {
    if (tiles.length !== 3) return false;
    const suits = tiles.map(t => t.suit);
    const vals = tiles.map(t => t.value);
    const allDiffSuits = new Set(suits).size === 3;
    const allNumbered = suits.every(s => ['char', 'bam', 'circ'].includes(s));
    return allNumbered && allDiffSuits && vals.every(v => v === vals[0]);
  });
}
