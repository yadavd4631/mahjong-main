'use strict';

const WestRules = require('./west');

const NUMBERED = ['char', 'bam', 'circ'];
const WIND_TILE = { east: 'E', south: 'S', west: 'W', north: 'N' };
const BOT_DIFFICULTY_RANK = { easy: 0, medium: 1, hard: 2 };
const DRAW_TYPES = (() => {
  const tiles = [];
  NUMBERED.forEach(suit => {
    for (let value = 1; value <= 9; value++) tiles.push({ suit, value });
  });
  ['E', 'S', 'W', 'N'].forEach(value => tiles.push({ suit: 'wind', value }));
  ['green', 'red', 'white'].forEach(value => tiles.push({ suit: 'dragon', value }));
  return tiles;
})();

function tileKey(t) {
  return WestRules.tileKey(t);
}

function isNumbered(t) {
  return t && NUMBERED.includes(t.suit);
}

function isHonour(t) {
  return t && (t.suit === 'wind' || t.suit === 'dragon');
}

function isTerminal(t) {
  return isNumbered(t) && (t.value === 1 || t.value === 9);
}

function isDragon(t) {
  return t && t.suit === 'dragon';
}

function isWind(t) {
  return t && t.suit === 'wind';
}

function countByKey(tiles) {
  const counts = new Map();
  (tiles || []).forEach(tile => {
    const key = tileKey(tile);
    counts.set(key, (counts.get(key) || 0) + 1);
  });
  return counts;
}

function normalizeDifficulty(options, G) {
  const value = options?.difficulty || G?.botDifficulty || 'hard';
  return BOT_DIFFICULTY_RANK[value] != null ? value : 'hard';
}

function difficultyRank(options, G) {
  return BOT_DIFFICULTY_RANK[normalizeDifficulty(options, G)] || 0;
}

function knownTiles(G, player, handTiles = null, displayedMelds = null) {
  const tiles = [];
  const ownHand = handTiles || G.hands[player] || [];
  tiles.push(...ownHand.filter(t => t && !WestRules.isBonus(t)));
  tiles.push(...(G.globalDiscards || []).filter(t => t && !WestRules.isBonus(t)));
  Object.entries(G.displayed || {}).forEach(([seat, sets]) => {
    const visibleSets = seat === player && displayedMelds ? displayedMelds : sets;
    (visibleSets || []).forEach(set => tiles.push(...(set || []).filter(t => t && !WestRules.isBonus(t))));
  });
  Object.values(G.concealedKongs || {}).forEach(sets => {
    (sets || []).forEach(set => tiles.push(...(set || []).filter(t => t && !WestRules.isBonus(t))));
  });
  return tiles;
}

function tableVisibleTiles(G) {
  const tiles = [...(G.globalDiscards || []).filter(t => t && !WestRules.isBonus(t))];
  Object.values(G.displayed || {}).forEach(sets => {
    (sets || []).forEach(set => tiles.push(...(set || []).filter(t => t && !WestRules.isBonus(t))));
  });
  Object.values(G.concealedKongs || {}).forEach(sets => {
    (sets || []).forEach(set => tiles.push(...(set || []).filter(t => t && !WestRules.isBonus(t))));
  });
  return tiles;
}

function remainingCopies(G, player, key, handTiles = null, displayedMelds = null) {
  const seen = countByKey(knownTiles(G, player, handTiles, displayedMelds)).get(key) || 0;
  return Math.max(0, 4 - seen);
}

function availabilityScore(G, player, handTiles = [], options = {}) {
  const rank = difficultyRank(options, G);
  if (!rank) return 0;
  const counts = countByKey((handTiles || []).filter(t => t && !WestRules.isBonus(t)));
  const reps = new Map();
  (handTiles || []).forEach(tile => {
    if (tile && !WestRules.isBonus(tile) && !reps.has(tileKey(tile))) reps.set(tileKey(tile), tile);
  });
  let score = 0;
  reps.forEach((tile, key) => {
    const copies = counts.get(key) || 0;
    const remaining = remainingCopies(G, player, key, handTiles);
    if (copies >= 3) score += remaining * (rank === 2 ? 16 : 8);
    else if (copies === 2) score += remaining * (rank === 2 ? 9 : 4);
    else score += remaining * (rank === 2 ? 1.2 : 0.5);
  });
  return score;
}

function discardDangerScore(G, player, tile, options = {}) {
  const rank = difficultyRank(options, G);
  if (!rank || !tile || WestRules.isBonus(tile)) return 0;
  const key = tileKey(tile);
  const previousSameDiscard = (G.globalDiscards || []).some(t => tileKey(t) === key);
  const tableSeen = countByKey(tableVisibleTiles(G)).get(key) || 0;
  const lateHand = (G.globalDiscards || []).length >= (rank === 2 ? 42 : 52);
  let danger = 0;

  ['east', 'south', 'west', 'north'].forEach(opponent => {
    if (opponent === player || G.dead?.[opponent]) return;
    const melds = G.displayed?.[opponent] || [];
    const exposedTiles = melds.flat();
    const numbered = exposedTiles.filter(isNumbered);
    const suits = new Set(numbered.map(t => t.suit));
    const honours = exposedTiles.filter(isHonour);
    let score = Math.min(3, melds.length) * (rank === 2 ? 4 : 2);
    if (G.calling?.[opponent]) score += rank === 2 ? 18 : 8;
    if (lateHand) score += rank === 2 ? 5 : 2;
    if (tableSeen === 0) score += rank === 2 ? 4 : 2;
    if (previousSameDiscard) score -= rank === 2 ? 9 : 5;
    if (isNumbered(tile) && suits.size === 1) score += suits.has(tile.suit) ? (rank === 2 ? 10 : 4) : -2;
    if (isHonour(tile) && honours.length) score += rank === 2 ? 7 : 3;
    danger += Math.max(0, score);
  });

  return danger * (rank === 2 ? 1.25 : 0.55);
}

function liveWinningDrawInfo(G, player, handTiles, displayedMelds = G.displayed[player] || []) {
  const normalizedCount = handTiles.length + displayedMelds.flat().length + (G.concealedKongs?.[player] || []).flat().length
    - displayedMelds.filter(m => Array.isArray(m) && m.length === 4).length
    - (G.concealedKongs?.[player] || []).length;
  if (normalizedCount !== 13) return { theoreticalTypes: 0, liveTypes: 0, liveCopies: 0, deadTypes: 0, keys: [] };

  let theoreticalTypes = 0;
  let liveTypes = 0;
  let liveCopies = 0;
  const keys = [];
  DRAW_TYPES.forEach((proto, idx) => {
    const key = tileKey(proto);
    const drawTile = { ...proto, id: -92000 - idx };
    const ok = WestRules.validateMahjong({
      hand: [...handTiles, drawTile],
      displayed: displayedMelds,
      concealedKongs: G.concealedKongs?.[player] || [],
      bonus: G.bonus[player] || [],
      seat: player,
      windMap: G.windMap,
    }).ok;
    if (!ok) return;
    theoreticalTypes++;
    const remaining = remainingCopies(G, player, key, handTiles, displayedMelds);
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

function adjustedStateScore(G, player, handTiles, displayedMelds, options = {}, discardedTile = null) {
  const base = stateScore(G, player, handTiles, displayedMelds);
  const rank = difficultyRank(options, G);
  if (!rank) return base;
  const live = liveWinningDrawInfo(G, player, handTiles, displayedMelds);
  const liveScore = (live.liveCopies * (rank === 2 ? 280 : 130))
    + (live.liveTypes * (rank === 2 ? 100 : 40))
    - (live.deadTypes * (rank === 2 ? 720 : 270));
  return base + availabilityScore(G, player, handTiles, options) + liveScore - discardDangerScore(G, player, discardedTile, options);
}

function windForSeat(G, player) {
  const windWord = (G.windMap && G.windMap[player]) || player;
  return WIND_TILE[windWord] || 'E';
}

function visibleTiles(G, player, handTiles = null, displayedMelds = null) {
  return [
    ...((handTiles || G.hands[player] || []).filter(t => !WestRules.isBonus(t))),
    ...((displayedMelds || G.displayed[player] || []).flat()),
    ...((G.concealedKongs?.[player] || []).flat()),
  ];
}

function fixedNumberedSuits(displayedMelds = []) {
  return new Set(displayedMelds.flat().filter(isNumbered).map(t => t.suit));
}

function bestSuitFor(tiles) {
  const score = { char: 0, bam: 0, circ: 0 };
  tiles.forEach(tile => {
    if (!isNumbered(tile)) return;
    const copies = tiles.filter(t => tileKey(t) === tileKey(tile)).length;
    score[tile.suit] += 3 + Math.min(copies, 4) * 5 + (isTerminal(tile) ? 3 : 0);
  });
  return Object.entries(score).sort((a, b) => b[1] - a[1])[0]?.[0] || 'bam';
}

function tilePatternScore(tile, tiles, G, player, target) {
  const key = tileKey(tile);
  const copies = tiles.filter(t => tileKey(t) === key).length;
  let score = copies >= 4 ? 95 : copies === 3 ? 76 : copies === 2 ? 42 : 8;
  const ownWind = windForSeat(G, player);

  if (target.type === 'terminal') {
    if (!isTerminal(tile)) return -80;
    return score + 24;
  }

  if (target.type === 'honour') {
    if (!isHonour(tile)) return -75;
    return score + (isDragon(tile) ? 16 : 12);
  }

  if (target.type === 'ordinary') {
    if (!isNumbered(tile) || tile.suit !== target.suit) return -75;
    return score + (isTerminal(tile) ? 6 : 2);
  }

  if (target.type === 'major') {
    if (isHonour(tile)) return score + (isDragon(tile) ? 16 : 12);
    if (isTerminal(tile) && tile.suit === target.suit) return score + 18;
    return -80;
  }

  if (target.type === 'mixed') {
    if (isNumbered(tile) && tile.suit !== target.suit) return -75;
    if (isNumbered(tile)) {
      const sameSuitOne = tiles.some(t => t.suit === tile.suit && t.value === 1);
      const sameSuitNine = tiles.some(t => t.suit === tile.suit && t.value === 9);
      return score + (isTerminal(tile) ? 12 : 2) + (sameSuitOne && sameSuitNine ? 10 : 0);
    }
    if (isDragon(tile)) return score + 22;
    if (isWind(tile) && tile.value === ownWind) return score + 24;
    if (isWind(tile) && tile.value === WestRules.ROUND_WIND) return score + 24;
    if (isWind(tile)) return score + 12;
  }

  return score;
}

function candidateTargets(G, player, tiles, displayedMelds) {
  const fixedSuits = fixedNumberedSuits(displayedMelds);
  const baseSuit = fixedSuits.size === 1 ? [...fixedSuits][0] : bestSuitFor(tiles);
  const targets = [
    { type: 'ordinary', suit: baseSuit },
    { type: 'mixed', suit: baseSuit },
    { type: 'major', suit: baseSuit },
    { type: 'honour' },
    { type: 'terminal' },
  ];
  return targets.filter(target => {
    if (fixedSuits.size > 1 && target.type !== 'terminal') return false;
    if (fixedSuits.size === 1 && target.suit && target.suit !== [...fixedSuits][0]) return false;
    return true;
  });
}

function eligibilityPotential(G, player, tiles, displayedMelds, target) {
  if (target.type !== 'mixed') return 0;
  const sets = (displayedMelds || []).filter(set => WestRules.meldKind(set));
  const counts = countByKey(tiles);
  const ownWind = windForSeat(G, player);
  let score = 0;

  if ((G.bonus[player] || []).some(t => t.value === (['east','south','west','north'].indexOf(player) + 1))) score += 28;
  if ((G.bonus[player] || []).some(t => t.value === WestRules.ROUND_FLOWER)) score += 28;
  if ((counts.get(`wind-${ownWind}`) || 0) >= 2 || sets.some(s => tileKey(s[0]) === `wind-${ownWind}`)) score += 34;
  if ((counts.get(`wind-${WestRules.ROUND_WIND}`) || 0) >= 2 || sets.some(s => tileKey(s[0]) === `wind-${WestRules.ROUND_WIND}`)) score += 34;
  if (['green', 'red', 'white'].some(d => (counts.get(`dragon-${d}`) || 0) >= 2 || sets.some(s => tileKey(s[0]) === `dragon-${d}`))) score += 32;
  if (
    ((counts.get(`${target.suit}-1`) || 0) >= 2 || sets.some(s => tileKey(s[0]) === `${target.suit}-1`)) &&
    ((counts.get(`${target.suit}-9`) || 0) >= 2 || sets.some(s => tileKey(s[0]) === `${target.suit}-9`))
  ) score += 32;
  return score;
}

function countWinningDraws(G, player, handTiles, displayedMelds = []) {
  const normalizedCount = handTiles.length + displayedMelds.flat().length + (G.concealedKongs?.[player] || []).flat().length
    - displayedMelds.filter(m => Array.isArray(m) && m.length === 4).length
    - (G.concealedKongs?.[player] || []).length;
  if (normalizedCount !== 13) return 0;
  let outs = 0;
  DRAW_TYPES.forEach((proto, idx) => {
    const drawTile = { ...proto, id: -72000 - idx };
    if (WestRules.validateMahjong({
      hand: [...handTiles, drawTile],
      displayed: displayedMelds,
      concealedKongs: G.concealedKongs?.[player] || [],
      bonus: G.bonus[player] || [],
      seat: player,
      windMap: G.windMap,
    }).ok) outs++;
  });
  return outs;
}

function winningDrawValue(G, player, handTiles, displayedMelds = []) {
  const normalizedCount = handTiles.length + displayedMelds.flat().length + (G.concealedKongs?.[player] || []).flat().length
    - displayedMelds.filter(m => Array.isArray(m) && m.length === 4).length
    - (G.concealedKongs?.[player] || []).length;
  if (normalizedCount !== 13) return 0;

  let best = 0;
  DRAW_TYPES.forEach((proto, idx) => {
    const drawTile = { ...proto, id: -82000 - idx };
    const validation = WestRules.validateMahjong({
      hand: [...handTiles, drawTile],
      displayed: displayedMelds,
      concealedKongs: G.concealedKongs?.[player] || [],
      bonus: G.bonus[player] || [],
      seat: player,
      windMap: G.windMap,
    });
    if (!validation.ok) return;
    const score = WestRules.scorePlayer({
      hand: [...handTiles, drawTile],
      displayed: displayedMelds,
      concealedKongs: G.concealedKongs?.[player] || [],
      bonus: G.bonus[player] || [],
      seat: player,
      windMap: G.windMap,
      isWinner: true,
      calling: true,
    })?.final || 0;
    best = Math.max(best, score);
  });
  return Math.min(best, 8000);
}

function stateScore(G, player, handTiles, displayedMelds = G.displayed[player] || []) {
  const tiles = visibleTiles(G, player, handTiles, displayedMelds);
  if (!tiles.length) return -100000;
  const targets = candidateTargets(G, player, tiles, displayedMelds);
  const counts = countByKey(tiles);
  const outs = countWinningDraws(G, player, handTiles, displayedMelds);
  const drawValue = winningDrawValue(G, player, handTiles, displayedMelds);
  let best = -100000;

  targets.forEach(target => {
    let score = 0;
    tiles.forEach(tile => { score += tilePatternScore(tile, tiles, G, player, target); });
    for (const count of counts.values()) {
      if (count >= 4) score += 75;
      else if (count >= 3) score += 55;
      else if (count >= 2) score += 22;
    }
    score += eligibilityPotential(G, player, tiles, displayedMelds, target);
    score += outs * 1150;
    score += drawValue * 0.4;
    score += displayedMelds.filter(set => WestRules.meldKind(set)).length * 24;
    best = Math.max(best, score);
  });

  return best;
}

function bestPostDiscardScore(G, player, handTiles, displayedMelds = G.displayed[player] || [], options = {}) {
  if (!Array.isArray(handTiles) || handTiles.length === 0) return -100000;
  let best = -100000;
  handTiles.forEach((tile, idx) => {
    const remaining = handTiles.filter((__, i) => i !== idx);
    best = Math.max(best, adjustedStateScore(G, player, remaining, displayedMelds, options, tile));
  });
  return best;
}

function pickDiscardIndex(G, player, options = {}) {
  const hand = G.hands[player] || [];
  if (!hand.length) return 0;
  let bestIdx = 0;
  let bestScore = -100000;
  let bestReport = null;
  hand.forEach((tile, idx) => {
    if (WestRules.isBonus(tile)) return;
    const remaining = hand.filter((_, i) => i !== idx);
    const score = adjustedStateScore(G, player, remaining, G.displayed[player] || [], options, tile);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
      bestReport = {
        tile: tileKey(tile),
        idx,
        score,
        live: liveWinningDrawInfo(G, player, remaining, G.displayed[player] || []),
      };
    }
  });
  if (bestReport && typeof options.onDecision === 'function') options.onDecision(bestReport);
  return bestIdx;
}

function shouldClaimPung(G, player, disc, options = {}) {
  const key = tileKey(disc);
  const matching = (G.hands[player] || []).filter(t => tileKey(t) === key).slice(0, 2);
  if (matching.length < 2) return false;
  const newPung = [...matching, disc];
  const afterDisplayed = [...(G.displayed[player] || []), newPung];
  const afterHand = G.hands[player].filter(t => !matching.some(m => m.id === t.id));
  const current = adjustedStateScore(G, player, G.hands[player], G.displayed[player] || [], options);
  const after = bestPostDiscardScore(G, player, afterHand, afterDisplayed, options);
  const currentOuts = countWinningDraws(G, player, G.hands[player], G.displayed[player] || []);
  const afterOuts = countWinningDraws(G, player, afterHand, afterDisplayed);
  if (afterOuts > currentOuts) return true;
  const rank = difficultyRank(options, G);
  return after >= current + (rank === 2 ? 8 : rank === 1 ? 0 : -4);
}

function shouldClaimKong(G, player, disc, options = {}) {
  const key = tileKey(disc);
  const matching = (G.hands[player] || []).filter(t => tileKey(t) === key).slice(0, 3);
  if (matching.length < 3) return false;
  const afterDisplayed = [...(G.displayed[player] || []), [...matching, disc]];
  const afterHand = G.hands[player].filter(t => !matching.some(m => m.id === t.id));
  const current = adjustedStateScore(G, player, G.hands[player], G.displayed[player] || [], options);
  const after = bestPostDiscardScore(G, player, afterHand, afterDisplayed, options);
  const rank = difficultyRank(options, G);
  return after >= current + (rank === 2 ? 10 : rank === 1 ? 3 : 0);
}

function pickSelfKongKey(G, player, keys, options = {}) {
  if (!keys || keys.length === 0) return null;
  const scored = keys.map(key => {
    const matching = (G.hands[player] || []).filter(t => tileKey(t) === key).slice(0, 4);
    const afterHand = G.hands[player].filter(t => !matching.some(m => m.id === t.id));
    const afterDisplayed = [...(G.displayed[player] || [])];
    return { key, score: adjustedStateScore(G, player, afterHand, afterDisplayed, options) + 70 };
  }).sort((a, b) => b.score - a.score);
  return scored[0]?.key || null;
}

function pickExchangeTilesFromPool(G, player, pool, count = 3, options = {}) {
  if (!Array.isArray(pool) || pool.length <= count) return (pool || []).slice(0, count);
  const scored = pool.map((tile, idx) => {
    const remaining = pool.filter((_, i) => i !== idx);
    return {
      tile,
      idx,
      score: adjustedStateScore(G, player, remaining, G.displayed[player] || [], options),
    };
  });
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return scored.slice(0, count).map(x => x.tile);
}

function pickExchangeTileIds(G, player, count = 3, options = {}) {
  const handTiles = [...(G.hands[player] || [])];
  const receivedTiles = [...((G.receivedExchanges && G.receivedExchanges[player]) || [])]
    .filter(t => !t._inHand)
    .map(t => ({ ...t, _inHand: undefined, _from: undefined }));
  const pool = [...handTiles, ...receivedTiles].filter(t => !WestRules.isBonus(t));
  return pickExchangeTilesFromPool(G, player, pool, count, options).map(t => t.id);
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

function simulateWallingScore(G, player, trials = 16) {
  const pool = [
    ...(G.hands[player] || []),
    ...(((G.receivedExchanges && G.receivedExchanges[player]) || []).filter(t => !t._inHand)),
  ].filter(t => !WestRules.isBonus(t));
  const pass = pickExchangeTilesFromPool(G, player, pool, 3);
  const wallTiles = G.wall.slice(G.wallIdx, G.wall.length - G.flowerPulls).filter(t => !WestRules.isBonus(t));
  if (pass.length < 3 || wallTiles.length < 3) return -100000;
  const remaining = pool.filter(t => !pass.some(p => p.id === t.id));
  let total = 0;
  for (let i = 0; i < trials; i++) {
    total += stateScore(G, player, [...remaining, ...sampleWithoutReplacement(wallTiles, 3)], G.displayed[player] || []);
  }
  return total / trials;
}

function simulateTicTacToeScore(G, player) {
  const pool = [
    ...(G.hands[player] || []),
    ...(((G.receivedExchanges && G.receivedExchanges[player]) || []).filter(t => !t._inHand)),
  ].filter(t => !WestRules.isBonus(t));
  const pass = pickExchangeTilesFromPool(G, player, pool, 3);
  if (pass.length < 3) return -100000;
  const remaining = pool.filter(t => !pass.some(p => p.id === t.id));
  const incoming = [];
  ['east', 'south', 'west', 'north'].forEach(source => {
    if (source === player) return;
    const sourcePool = [
      ...(G.hands[source] || []),
      ...(((G.receivedExchanges && G.receivedExchanges[source]) || []).filter(t => !t._inHand)),
    ].filter(t => !WestRules.isBonus(t));
    const sourcePass = pickExchangeTilesFromPool(G, source, sourcePool, 3);
    const others = ['east', 'south', 'west', 'north'].filter(x => x !== source);
    const targetIdx = others.indexOf(player);
    if (targetIdx !== -1 && sourcePass[targetIdx]) incoming.push(sourcePass[targetIdx]);
  });
  if (incoming.length !== 3) return -100000;
  return stateScore(G, player, [...remaining, ...incoming], G.displayed[player] || []);
}

function shouldTakePrompt(G, player, phase) {
  const baseline = stateScore(G, player, [
    ...(G.hands[player] || []),
    ...(((G.receivedExchanges && G.receivedExchanges[player]) || []).filter(t => !t._inHand)),
  ].filter(t => !WestRules.isBonus(t)), G.displayed[player] || []);
  const projected = (phase === 'wall_prompt' || phase === 'wall_prompt_more')
    ? simulateWallingScore(G, player)
    : simulateTicTacToeScore(G, player);
  if (!Number.isFinite(projected) || projected <= -100000) return false;
  const delta = projected - baseline;
  const repeat = phase.endsWith('_more');
  if (delta >= (repeat ? 35 : 18)) return true;
  if (baseline < 300 && delta >= (repeat ? 4 : -8)) return Math.random() < (repeat ? 0.25 : 0.45);
  return false;
}

module.exports = {
  stateScore,
  pickDiscardIndex,
  shouldClaimPung,
  shouldClaimKong,
  pickSelfKongKey,
  pickExchangeTileIds,
  pickExchangeTilesFromPool,
  shouldTakePrompt,
};
