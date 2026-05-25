'use strict';
// South Round — hand validators for all 55 cards.
// validateSouthCard(card, tiles, G, player, opts?) → { ok: bool, reason?: string }
// 'tiles' is the full 14-tile hand (hand + displayed melds + extra tile if any)

// ── TILE KEY ──────────────────────────────────────────────────────────────────
function tk(t) {
  if (t.suit === 'wind')   return `wind-${t.value}`;
  if (t.suit === 'dragon') return `dragon-${t.value}`;
  return `${t.suit}-${t.value}`;
}

// ── CLASSIFIERS ───────────────────────────────────────────────────────────────
const _GREEN_BAM = new Set([2, 3, 4, 6, 8]);
const _RED_BAM   = new Set([1, 5, 7, 9]);

function isGreenBam(t)  { return t.suit === 'bam' && _GREEN_BAM.has(t.value); }
function isRedBam(t)    { return t.suit === 'bam' && _RED_BAM.has(t.value); }
function isHonour(t)    { return t.suit === 'wind' || t.suit === 'dragon'; }
function isNumbered(t)  { return t.suit === 'char' || t.suit === 'bam' || t.suit === 'circ'; }
function isTerminal(t)  { return isNumbered(t) && (t.value === 1 || t.value === 9); }
function isDragon(t)    { return t.suit === 'dragon'; }
function isWind(t)      { return t.suit === 'wind'; }

function pass()         { return { ok: true }; }
function fail(reason)   { return { ok: false, reason }; }

function southCardAllowsKong(card) {
  if (!card) return false;
  const constraints = card.constraints || {};
  if (constraints.noKong) return false;
  return /\bkongs?\b/i.test(card.description || '');
}

function collapseDisplayedKongs(tiles, displayedMelds) {
  if (!Array.isArray(displayedMelds) || displayedMelds.length === 0) return [...tiles];
  let collapsed = [...tiles];
  displayedMelds.forEach(meld => {
    if (!Array.isArray(meld) || meld.length !== 4) return;
    if (!meld.every(t => tk(t) === tk(meld[0]))) return;
    let removed = false;
    collapsed = collapsed.filter(tile => {
      if (!removed && tk(tile) === tk(meld[0])) {
        removed = true;
        return false;
      }
      return true;
    });
  });
  return collapsed;
}

// ── TILE-POOL HELPERS ─────────────────────────────────────────────────────────

// Remove n copies of key; returns new array or null if not possible
function removeTiles(tiles, key, n) {
  const result = [];
  let removed = 0;
  for (const t of tiles) {
    if (removed < n && tk(t) === key) { removed++; }
    else result.push(t);
  }
  return removed === n ? result : null;
}
function removePung(tiles, key)   { return removeTiles(tiles, key, 3); }
function removePair(tiles, key)   { return removeTiles(tiles, key, 2); }
function removeSingle(tiles, key) { return removeTiles(tiles, key, 1); }

// Build Map<key, count>
function keyCount(tiles) {
  const m = new Map();
  for (const t of tiles) { const k = tk(t); m.set(k, (m.get(k) || 0) + 1); }
  return m;
}

function isSevenPairs(tiles) {
  if (tiles.length !== 14) return false;
  return [...keyCount(tiles).values()].every(c => c % 2 === 0);
}

// ── SET-REMOVAL HELPERS ───────────────────────────────────────────────────────

function removePureChow(tiles, suit, v) {
  let r = removeSingle(tiles, `${suit}-${v}`);   if (!r) return null;
  r     = removeSingle(r,     `${suit}-${v+1}`); if (!r) return null;
  return  removeSingle(r,     `${suit}-${v+2}`);
}

// Mixed chow: v, v+1, v+2 each from a different numbered suit
function removeMixedChowAtV(tiles, v) {
  if (v < 1 || v > 7) return null;
  const perms = [
    ['char','bam','circ'],['char','circ','bam'],
    ['bam','char','circ'],['bam','circ','char'],
    ['circ','char','bam'],['circ','bam','char'],
  ];
  for (const [s1,s2,s3] of perms) {
    let r = removeSingle(tiles, `${s1}-${v}`);   if (!r) continue;
    r     = removeSingle(r,     `${s2}-${v+1}`); if (!r) continue;
    r     = removeSingle(r,     `${s3}-${v+2}`); if (r) return r;
  }
  return null;
}

// Crochet: same number in all 3 suits
function removeCrochet(tiles, v) {
  let r = removeSingle(tiles, `char-${v}`); if (!r) return null;
  r     = removeSingle(r,     `bam-${v}`);  if (!r) return null;
  return  removeSingle(r,     `circ-${v}`);
}

// Knit pair: same number in exactly 2 of 3 suits
function removeKnitPair(tiles, v) {
  for (const [s1,s2] of [['char','bam'],['char','circ'],['bam','circ']]) {
    let r = removeSingle(tiles, `${s1}-${v}`); if (!r) continue;
    r     = removeSingle(r,     `${s2}-${v}`); if (r) return r;
  }
  return null;
}

// ── COMPOUND HELPERS ──────────────────────────────────────────────────────────

// Check exact tile-key counts
function checkExact(tiles, needed) {
  const counts = keyCount(tiles);
  const totalNeeded = Object.values(needed).reduce((a,b) => a+b, 0);
  if (tiles.length !== totalNeeded) return fail('Wrong tile count');
  for (const [k, n] of Object.entries(needed)) {
    if ((counts.get(k) || 0) !== n) return fail(`Need exactly ${n}× ${k}`);
  }
  return pass();
}

// Remove n mixed chows (backtracking over values 1-7)
function tryRemoveMixedChows(tiles, n) {
  if (n === 0) return tiles.length === 0 ? pass() : fail('Unexpected tiles remain');
  for (let v = 1; v <= 7; v++) {
    const r = removeMixedChowAtV(tiles, v);
    if (r) {
      const res = tryRemoveMixedChows(r, n - 1);
      if (res.ok) return res;
    }
  }
  return fail(`Could not form ${n} Mixed Run(s)`);
}

// One pure chow per suit from exactly 9 tiles
function tryRemovePureChowsOneSuit(tiles) {
  if (tiles.length !== 9) return fail('Expected 9 tiles for 3 pure runs');
  function go(remaining, suitIdx) {
    if (suitIdx === 3) return remaining.length === 0;
    const suit = ['char','bam','circ'][suitIdx];
    for (let v = 1; v <= 7; v++) {
      const r = removePureChow(remaining, suit, v);
      if (r && go(r, suitIdx + 1)) return true;
    }
    return false;
  }
  return go(tiles, 0) ? pass() : fail('Could not form one Pure Run in each suit');
}

// Run minV-maxV in one suit + one tile of the run doubled (run-length + 1 tiles)
function tryRunPlusPair(tiles, minV, maxV) {
  const runLen = maxV - minV + 1;
  if (tiles.length !== runLen + 1) return fail(`Expected ${runLen + 1} tiles`);
  for (const suit of ['char','bam','circ']) {
    if (!tiles.every(t => t.suit === suit)) continue;
    const counts = keyCount(tiles);
    let doubled = null; let ok = true;
    for (let v = minV; v <= maxV; v++) {
      const c = counts.get(`${suit}-${v}`) || 0;
      if (c === 0)      { ok = false; break; }
      if (c === 2)      { if (doubled !== null) { ok = false; break; } doubled = v; }
      else if (c !== 1) { ok = false; break; }
    }
    if (ok && doubled !== null) return pass();
  }
  return fail(`Need Run ${minV}–${maxV} in one suit with one tile Paired`);
}

// Try to remove n pungs (backtracking)
function tryRemovePungs(tiles, n) {
  if (n === 0) return tiles.length === 0;
  for (const [k, cnt] of keyCount(tiles)) {
    if (cnt < 3) continue;
    const r = removePung(tiles, k);
    if (r && tryRemovePungs(r, n - 1)) return true;
  }
  return false;
}

// 4 pungs + 1 pair
function tryFourPungsPair(tiles) {
  if (tiles.length !== 14) return fail('Expected 14 tiles');
  for (const [k, cnt] of keyCount(tiles)) {
    if (cnt < 2) continue;
    const rp = removePair(tiles, k);
    if (rp && tryRemovePungs(rp, 4)) return pass();
  }
  return fail('Could not form 4 Pungs and a Pair');
}

// One pung per numbered suit + pair from 11 remaining tiles
function tryThreeSuitPungsPair(tiles) {
  for (const [pairKey] of keyCount(tiles)) {
    const rp = removePair(tiles, pairKey); if (!rp) continue;
    let rest = rp; let ok = true;
    for (const suit of ['char','bam','circ']) {
      let found = false;
      for (const [sk, sc] of keyCount(rest.filter(t => t.suit === suit))) {
        if (sc >= 3) { const x = removePung(rest, sk); if (x) { rest = x; found = true; break; } }
      }
      if (!found) { ok = false; break; }
    }
    if (ok && rest.length === 0) return pass();
  }
  return fail('Could not form Pung in each suit plus Pair');
}

// 3 pure chows (one per suit) + 1 mixed chow from 12 tiles
function tryThreePureOneMixed(tiles) {
  if (tiles.length !== 12) return fail('Expected 12 tiles');
  for (let mv = 1; mv <= 7; mv++) {
    const r = removeMixedChowAtV(tiles, mv); if (!r) continue;
    const res = tryRemovePureChowsOneSuit(r);
    if (res.ok) return res;
  }
  return fail('Could not form 3 Pure Runs (one per suit) and 1 Mixed Run');
}

// Standard 4-sets+pair (mirrors server's checkWin/checkSets)
function tryStandardHand(tiles) {
  if (tiles.length !== 14) return fail('Expected 14 tiles');
  const seen = new Set();
  for (let i = 0; i < tiles.length; i++) {
    const k = tk(tiles[i]);
    if (seen.has(k)) continue;
    seen.add(k);
    for (let j = i + 1; j < tiles.length; j++) {
      if (tk(tiles[j]) !== k) continue;
      const rest = tiles.filter((_, idx) => idx !== i && idx !== j);
      if (_checkSets(rest)) return pass();
      break;
    }
  }
  return fail('Could not form 4 sets and a Pair');
}

function _checkSets(tiles) {
  if (tiles.length === 0) return true;
  if (tiles.length % 3 !== 0) return false;
  const sorted = [...tiles].sort((a, b) => {
    const ord = { char:0, bam:1, circ:2, wind:3, dragon:4 };
    const d = (ord[a.suit] || 0) - (ord[b.suit] || 0);
    if (d !== 0) return d;
    if (a.suit === 'wind') { const wo = {E:0,S:1,W:2,N:3}; return (wo[a.value]||0) - (wo[b.value]||0); }
    if (typeof a.value === 'number') return a.value - b.value;
    return String(a.value).localeCompare(String(b.value));
  });
  const first = sorted[0]; const k = tk(first);
  const sameK = sorted.filter(t => tk(t) === k);
  if (sameK.length >= 3) {
    const used = new Set(sameK.slice(0, 3).map(t => t.id));
    if (_checkSets(sorted.filter(t => !used.has(t.id)))) return true;
  }
  if (['char','bam','circ'].includes(first.suit)) {
    const v = first.value;
    const t2 = sorted.find(t => t.suit === first.suit && t.value === v+1 && t.id !== first.id);
    if (t2) {
      const t3 = sorted.find(t => t.suit === first.suit && t.value === v+2 && t.id !== first.id && t.id !== t2.id);
      if (t3) {
        const used = new Set([first.id, t2.id, t3.id]);
        if (_checkSets(sorted.filter(t => !used.has(t.id)))) return true;
      }
    }
    const others = ['char','bam','circ'].filter(s => s !== first.suit);
    for (const s2 of others) {
      for (const s3 of others.filter(s => s !== s2)) {
        const tm2 = sorted.find(t => t.suit === s2 && t.value === v+1);
        const tm3 = sorted.find(t => t.suit === s3 && t.value === v+2);
        if (tm2 && tm3) {
          const used = new Set([first.id, tm2.id, tm3.id]);
          if (_checkSets(sorted.filter(t => !used.has(t.id)))) return true;
        }
      }
    }
    const ot = ['char','bam','circ'].filter(s => s !== first.suit);
    const tc1 = sorted.find(t => t.suit === ot[0] && t.value === v);
    const tc2 = sorted.find(t => t.suit === ot[1] && t.value === v);
    if (tc1 && tc2) {
      const used = new Set([first.id, tc1.id, tc2.id]);
      if (_checkSets(sorted.filter(t => !used.has(t.id)))) return true;
    }
  }
  return false;
}

// 3 pure runs + pung + pair, all tiles in one suit (tile count may be 12 or 14)
function _tryRunsPungMaybe(tiles, suit, wantPair) {
  function go(remaining, runsLeft) {
    if (runsLeft === 0) {
      if (wantPair) {
        const counts = keyCount(remaining);
        if (remaining.length !== 5 || counts.size !== 2) return false;
        const vals = [...counts.values()].sort((a,b)=>a-b);
        return vals[0] === 2 && vals[1] === 3;
      } else {
        const counts = keyCount(remaining);
        return remaining.length === 3 && counts.size === 1 && [...counts.values()][0] === 3;
      }
    }
    for (let v = 1; v <= 7; v++) {
      const r = removePureChow(remaining, suit, v);
      if (r && go(r, runsLeft - 1)) return true;
    }
    return false;
  }
  if (!tiles.every(t => t.suit === suit)) return false;
  return go(tiles, 3);
}

// Player wind key from G
function getPlayerWindKey(G, player) {
  const windMap = G && G.windMap;
  const label = windMap ? windMap[player] : player;
  const map = { east:'E', south:'S', west:'W', north:'N' };
  return `wind-${map[label] || 'E'}`;
}

const windKeys_s = ['wind-E','wind-S','wind-W','wind-N'];

// ── VALIDATORS ────────────────────────────────────────────────────────────────

const VALIDATORS = {

  hitlers_blunder(tiles) {
    // 1× each dragon + 1× each wind + Run 1-7 in one suit (14, no pair)
    let r = removeSingle(tiles, 'dragon-green'); if (!r) return fail('Need one Green Dragon');
    r = removeSingle(r, 'dragon-red');           if (!r) return fail('Need one Red Dragon');
    r = removeSingle(r, 'dragon-white');         if (!r) return fail('Need one White Dragon');
    for (const w of ['E','S','W','N']) {
      r = removeSingle(r, `wind-${w}`); if (!r) return fail('Need one of each Wind');
    }
    if (r.length !== 7) return fail('Tile count mismatch');
    for (const suit of ['char','bam','circ']) {
      let ok = true; let copy = [...r];
      for (let v = 1; v <= 7; v++) { const x = removeSingle(copy, `${suit}-${v}`); if (!x) { ok = false; break; } copy = x; }
      if (ok && copy.length === 0) return pass();
    }
    return fail('Remaining 7 tiles must form Run 1–7 in one suit');
  },

  heavenly_twins(tiles) {
    // 7 pairs, all one numbered suit
    for (const suit of ['char','bam','circ']) {
      if (!tiles.every(t => t.suit === suit)) continue;
      if (isSevenPairs(tiles)) return pass();
    }
    return fail('Need Seven Pairs all in one numbered suit');
  },

  imperial_jade(tiles) {
    // Pung dragon-green + 3 Pungs green bam + Pair green bam
    let r = removePung(tiles, 'dragon-green'); if (!r) return fail('Need Pung of Green Dragons');
    if (!r.every(isGreenBam)) return fail('Remaining tiles must be Green Bamboos (2,3,4,6,8)');
    for (const pk of ['bam-2','bam-3','bam-4','bam-6','bam-8']) {
      const rp = removePair(r, pk); if (!rp) continue;
      if (tryRemovePungs(rp, 3)) return pass();
    }
    return fail('Need Pung of Green Dragons, 3 Pungs and 1 Pair of Green Bamboos');
  },

  four_blessings(tiles) {
    // Pungs of all four Winds + any Pair
    let r = tiles;
    for (const w of ['E','S','W','N']) { r = removePung(r, `wind-${w}`); if (!r) return fail('Need Pung of each Wind'); }
    if (r.length !== 2) return fail('Tile count error');
    const c = keyCount(r);
    return c.size === 1 && [...c.values()][0] === 2 ? pass() : fail('Need a Pair after Wind Pungs');
  },

  unique_wonder(tiles) {
    // 1× each of 13 unique tiles + one of them repeated
    const req = ['char-1','char-9','bam-1','bam-9','circ-1','circ-9','wind-E','wind-S','wind-W','wind-N','dragon-green','dragon-red','dragon-white'];
    let r = [...tiles];
    for (const k of req) { const x = removeSingle(r, k); if (!x) return fail(`Need one ${k}`); r = x; }
    if (r.length !== 1) return fail('Tile count mismatch');
    return req.includes(tk(r[0])) ? pass() : fail('Extra tile must be one of the 13 unique tiles');
  },

  royal_ruby(tiles) {
    // Pung dragon-red + 3 Pungs red bam + Pair red bam
    let r = removePung(tiles, 'dragon-red'); if (!r) return fail('Need Pung of Red Dragons');
    if (!r.every(isRedBam)) return fail('Remaining tiles must be Red Bamboos (1,5,7,9)');
    for (const pk of ['bam-1','bam-5','bam-7','bam-9']) {
      const rp = removePair(r, pk); if (!rp) continue;
      if (tryRemovePungs(rp, 3)) return pass();
    }
    return fail('Need Pung of Red Dragons, 3 Pungs and 1 Pair of Red Bamboos');
  },

  lily_of_the_valley(tiles) {
    // Pung dragon-green + Pung dragon-white + 2 Pungs green bam + Pair green bam
    let r = removePung(tiles, 'dragon-green'); if (!r) return fail('Need Pung of Green Dragons');
    r = removePung(r, 'dragon-white');         if (!r) return fail('Need Pung of White Dragons');
    if (!r.every(isGreenBam)) return fail('Remaining tiles must be Green Bamboos');
    for (const pk of ['bam-2','bam-3','bam-4','bam-6','bam-8']) {
      const rp = removePair(r, pk); if (!rp) continue;
      if (tryRemovePungs(rp, 2)) return pass();
    }
    return fail('Need Green & White Dragon Pungs, 2 Pungs and 1 Pair of Green Bamboos');
  },

  red_lily(tiles) {
    // Pung dragon-red + Pung dragon-white + 2 Pungs red bam + Pair red bam
    let r = removePung(tiles, 'dragon-red');   if (!r) return fail('Need Pung of Red Dragons');
    r = removePung(r, 'dragon-white');         if (!r) return fail('Need Pung of White Dragons');
    if (!r.every(isRedBam)) return fail('Remaining tiles must be Red Bamboos');
    for (const pk of ['bam-1','bam-5','bam-7','bam-9']) {
      const rp = removePair(r, pk); if (!rp) continue;
      if (tryRemovePungs(rp, 2)) return pass();
    }
    return fail('Need Red & White Dragon Pungs, 2 Pungs and 1 Pair of Red Bamboos');
  },

  apple_blossom(tiles) {
    // Pung dragon-white + Pair dragon-green + 3 Mixed Runs
    let r = removePung(tiles, 'dragon-white'); if (!r) return fail('Need Pung of White Dragons');
    r = removePair(r, 'dragon-green');         if (!r) return fail('Need Pair of Green Dragons');
    return tryRemoveMixedChows(r, 3);
  },

  windy_chows(tiles) {
    // Run in each suit + all 4 Winds + one Wind paired (5 wind tiles total)
    const windKeys = ['wind-E','wind-S','wind-W','wind-N'];
    const wc = keyCount(tiles.filter(isWind));
    for (const w of windKeys) { if (!wc.get(w)) return fail('Need one of each Wind'); }
    if (!windKeys.some(w => (wc.get(w) || 0) === 2)) return fail('One Wind must be Paired');
    if ([...wc.values()].reduce((a,b)=>a+b,0) !== 5) return fail('Exactly 5 Wind tiles required');
    let r = [...tiles];
    for (const [w, n] of wc) { r = removeTiles(r, w, n); }
    if (!r || r.length !== 9) return fail('Tile count mismatch after Winds');
    return tryRemovePureChowsOneSuit(r);
  },

  red_lantern(tiles, G, player) {
    // Pung dragon-red + Pung own Wind + Run 1-7 in one suit + one Run tile doubled
    const ownWind = getPlayerWindKey(G, player);
    let r = removePung(tiles, 'dragon-red'); if (!r) return fail('Need Pung of Red Dragons');
    r = removePung(r, ownWind);              if (!r) return fail(`Need Pung of own Wind (${ownWind})`);
    return tryRunPlusPair(r, 1, 7);
  },

  mixed_blossom(tiles) {
    // (Pung dragon-red + Pair dragon-green) OR (Pung dragon-green + Pair dragon-red) + 3 Mixed Runs
    for (const [pd, qd] of [['dragon-red','dragon-green'],['dragon-green','dragon-red']]) {
      const rp = removePung(tiles, pd); if (!rp) continue;
      const rq = removePair(rp, qd);   if (!rq) continue;
      const res = tryRemoveMixedChows(rq, 3); if (res.ok) return res;
    }
    return fail('Need (Pung Red/Pair Green Dragon or vice versa) and 3 Mixed Runs');
  },

  eternal_triangle(tiles) {
    // 1× each Wind & Dragon (7) + Pair in each suit (6) + 1 extra Honour tile doubled = 14
    const honours = ['wind-E','wind-S','wind-W','wind-N','dragon-green','dragon-red','dragon-white'];
    let r = [...tiles];
    for (const k of honours) { const x = removeSingle(r, k); if (!x) return fail(`Need one ${k}`); r = x; }
    const extraH = r.filter(isHonour);
    const extraN = r.filter(isNumbered);
    if (extraH.length !== 1 || !honours.includes(tk(extraH[0]))) return fail('Exactly one Honour must be doubled');
    if (extraN.length !== 6) return fail('Need one Pair in each numbered suit');
    for (const suit of ['char','bam','circ']) {
      const st = extraN.filter(t => t.suit === suit);
      if (st.length !== 2 || tk(st[0]) !== tk(st[1])) return fail(`Need matching Pair in ${suit}`);
    }
    return pass();
  },

  three_philosophers(tiles) {
    // 1× each Dragon + Pair of one Wind + Run in each suit
    let r = removeSingle(tiles, 'dragon-green'); if (!r) return fail('Need one Green Dragon');
    r = removeSingle(r, 'dragon-red');           if (!r) return fail('Need one Red Dragon');
    r = removeSingle(r, 'dragon-white');         if (!r) return fail('Need one White Dragon');
    for (const w of ['E','S','W','N']) {
      const rw = removePair(r, `wind-${w}`); if (!rw) continue;
      const res = tryRemovePureChowsOneSuit(rw); if (res.ok) return res;
    }
    return fail('Need 1× each Dragon, Pair of a Wind, and Run in each suit');
  },

  mixed_pung(tiles) {
    return tryFourPungsPair(tiles);
  },

  roberts(tiles) {
    // (1× dragon-red + 1× dragon-green) OR Pair dragon-white + 4 Mixed Runs
    const optA = (() => { let r = removeSingle(tiles,'dragon-red'); if (!r) return null; return removeSingle(r,'dragon-green'); })();
    if (optA) { const res = tryRemoveMixedChows(optA, 4); if (res.ok) return res; }
    const optB = removePair(tiles, 'dragon-white');
    if (optB) { const res = tryRemoveMixedChows(optB, 4); if (res.ok) return res; }
    return fail('Need (1 Red + 1 Green Dragon or Pair White Dragon) and 4 Mixed Runs');
  },

  gerties_garter(tiles) {
    // Run 1-7 in exactly two suits, no pair, 14 tiles
    const suits = ['char','bam','circ'];
    for (let i = 0; i < 3; i++) for (let j = i+1; j < 3; j++) {
      let r = [...tiles]; let ok = true;
      for (const suit of [suits[i], suits[j]]) {
        for (let v = 1; v <= 7; v++) { const x = removeSingle(r, `${suit}-${v}`); if (!x) { ok = false; break; } r = x; }
        if (!ok) break;
      }
      if (ok && r.length === 0) return pass();
    }
    return fail('Need Run 1–7 in exactly two suits, no pair');
  },

  sparrows_sanctuary(tiles) {
    return checkExact(tiles, {'bam-1':4,'bam-2':2,'bam-3':2,'bam-4':2,'bam-6':2,'bam-8':2});
  },

  gretas_garden(tiles) {
    // 1× each Wind + 1× each Dragon + Run 1-7 in one suit, no pair
    let r = [...tiles];
    for (const w of ['E','S','W','N']) { r = removeSingle(r, `wind-${w}`); if (!r) return fail('Need one of each Wind'); }
    for (const d of ['green','red','white']) { r = removeSingle(r, `dragon-${d}`); if (!r) return fail('Need one of each Dragon'); }
    if (r.length !== 7) return fail('Tile count mismatch');
    for (const suit of ['char','bam','circ']) {
      let ok = true; let copy = [...r];
      for (let v = 1; v <= 7; v++) { const x = removeSingle(copy, `${suit}-${v}`); if (!x) { ok = false; break; } copy = x; }
      if (ok && copy.length === 0) return pass();
    }
    return fail('Remaining 7 tiles must form Run 1–7 in one suit');
  },

  buried_treasure_d(tiles) {
    return tryFourPungsPair(tiles);
  },

  run_pung_pair(tiles) {
    // Run 1-9 + Pung + Pair, all in one suit
    for (const suit of ['char','bam','circ']) {
      if (!tiles.every(t => t.suit === suit)) continue;
      let r = [...tiles]; let ok = true;
      for (let v = 1; v <= 9; v++) { const x = removeSingle(r, `${suit}-${v}`); if (!x) { ok = false; break; } r = x; }
      if (!ok || r.length !== 5) continue;
      const counts = keyCount(r);
      if (counts.size !== 2) continue;
      const vals = [...counts.values()].sort((a,b)=>a-b);
      if (vals[0] === 2 && vals[1] === 3) return pass();
    }
    return fail('Need Run 1–9, Pung and Pair all in one suit');
  },

  dragon_fly_1(tiles) {
    // 1× each Dragon + Pung in each suit + Pair of any suited tile
    let r = removeSingle(tiles, 'dragon-green'); if (!r) return fail('Need one Green Dragon');
    r = removeSingle(r, 'dragon-red');           if (!r) return fail('Need one Red Dragon');
    r = removeSingle(r, 'dragon-white');         if (!r) return fail('Need one White Dragon');
    return tryThreeSuitPungsPair(r);
  },

  all_pair_jade(tiles) {
    // 7 pairs from {dragon-green, bam-2,3,4,6,8}; all 6 must be present, one repeated
    const allowed = new Set(['dragon-green','bam-2','bam-3','bam-4','bam-6','bam-8']);
    if (!tiles.every(t => allowed.has(tk(t)))) return fail('All tiles must be Green Bamboos or Green Dragons');
    const counts = keyCount(tiles);
    if (tiles.length !== 14) return fail('Must have exactly 14 tiles');
    if (![...counts.values()].every(c => c % 2 === 0)) return fail('All tiles must appear an even number of times');
    for (const k of allowed) { if ((counts.get(k) || 0) < 2) return fail(`Need Pair of ${k}`); }
    return pass();
  },

  buried_treasure(tiles) {
    // Any numbered tiles must all be from one suit; standard 4-sets+pair structure
    const numbered = tiles.filter(isNumbered);
    if (numbered.length > 0 && new Set(numbered.map(t => t.suit)).size > 1) {
      return fail('All numbered tiles must be from one suit');
    }
    return tryStandardHand(tiles);
  },

  all_winds_dragons(tiles) {
    if (!tiles.every(isHonour)) return fail('All tiles must be Winds or Dragons');
    return tryFourPungsPair(tiles);
  },

  golden_staircase(tiles) {
    // Run 1-9 one suit + Concealed Pung of Wind/Dragon + Pair of Wind/Dragon
    for (const suit of ['char','bam','circ']) {
      let r = [...tiles]; let ok = true;
      for (let v = 1; v <= 9; v++) { const x = removeSingle(r, `${suit}-${v}`); if (!x) { ok = false; break; } r = x; }
      if (!ok || r.length !== 5 || !r.every(isHonour)) continue;
      const counts = keyCount(r);
      if (counts.size !== 2) continue;
      const vals = [...counts.values()].sort((a,b)=>a-b);
      if (vals[0] === 2 && vals[1] === 3) return pass();
    }
    return fail('Need Run 1–9 in one suit, Concealed Pung and Pair of Winds/Dragons');
  },

  all_pair_ruby_jade(tiles) {
    // 7 pairs from bam/dragon; must include Pair dragon-red, Pair dragon-green,
    // Pair of a red bam, Pair of a green bam
    if (!tiles.every(t => t.suit === 'bam' || t.suit === 'dragon')) return fail('All tiles must be Bamboos or Dragons');
    const counts = keyCount(tiles);
    if (!isSevenPairs(tiles)) return fail('Need exactly 7 pairs');
    if ((counts.get('dragon-red') || 0) < 2)   return fail('Need Pair of Red Dragons');
    if ((counts.get('dragon-green') || 0) < 2) return fail('Need Pair of Green Dragons');
    if (!['bam-1','bam-5','bam-7','bam-9'].some(k => (counts.get(k)||0) >= 2)) return fail('Need Pair of a Red Bamboo');
    if (!['bam-2','bam-3','bam-4','bam-6','bam-8'].some(k => (counts.get(k)||0) >= 2)) return fail('Need Pair of a Green Bamboo');
    return pass();
  },

  ringlet(tiles) {
    // Pung(3) + Pure Run(3) + Mixed Run(3) + Crochet(3) + Knit Pair(2) = 14
    for (const [pungKey] of keyCount(tiles)) {
      const afterPung = removePung(tiles, pungKey); if (!afterPung) continue;
      for (let cv = 1; cv <= 9; cv++) {
        const afterCrochet = removeCrochet(afterPung, cv); if (!afterCrochet) continue;
        for (let kv = 1; kv <= 9; kv++) {
          const afterKnit = removeKnitPair(afterCrochet, kv); if (!afterKnit) continue;
          // remaining 6 = pure run + mixed run (either order)
          for (const suit of ['char','bam','circ']) {
            for (let rv = 1; rv <= 7; rv++) {
              const afterPure = removePureChow(afterKnit, suit, rv); if (!afterPure) continue;
              for (let mv = 1; mv <= 7; mv++) {
                if (removeMixedChowAtV(afterPure, mv)?.length === 0) return pass();
              }
            }
          }
          for (let mv = 1; mv <= 7; mv++) {
            const afterMixed = removeMixedChowAtV(afterKnit, mv); if (!afterMixed) continue;
            for (const suit of ['char','bam','circ']) {
              for (let rv = 1; rv <= 7; rv++) {
                if (removePureChow(afterMixed, suit, rv)?.length === 0) return pass();
              }
            }
          }
        }
      }
    }
    return fail('Need any Pung, Pure Run, Mixed Run, Crochet and Knit Pair');
  },

  windy_nines(tiles) {
    // Pung 9s all 3 suits + all 4 Winds + one Wind paired (5 wind tiles)
    let r = removePung(tiles, 'char-9'); if (!r) return fail('Need Pung of 9 Characters');
    r = removePung(r, 'bam-9');          if (!r) return fail('Need Pung of 9 Bamboos');
    r = removePung(r, 'circ-9');         if (!r) return fail('Need Pung of 9 Circles');
    if (r.length !== 5 || !r.every(isWind)) return fail('Remaining 5 tiles must be Winds');
    const wc = keyCount(r);
    for (const w of ['wind-E','wind-S','wind-W','wind-N']) { if (!wc.get(w)) return fail('Need one of each Wind'); }
    if (!windKeys_s.some(w => (wc.get(w)||0) === 2)) return fail('One Wind must be Paired');
    return pass();
  },

  all_pair_hand(tiles) {
    // 7 pairs in one numbered suit + Winds/Dragons allowed
    const numbered = tiles.filter(isNumbered);
    if (numbered.length === 0) return fail('Must include numbered tiles');
    if (new Set(numbered.map(t => t.suit)).size > 1) return fail('Numbered tiles must be from one suit');
    if (!isSevenPairs(tiles)) return fail('Need exactly 7 pairs');
    return pass();
  },

  ordinary_suit_hand(tiles) {
    // 4 sets + pair; numbered tiles must all be from one suit
    const numbered = tiles.filter(isNumbered);
    if (numbered.length > 0 && new Set(numbered.map(t => t.suit)).size > 1) {
      return fail('Numbered tiles must all be from one suit');
    }
    return tryStandardHand(tiles);
  },

  windy_ones(tiles) {
    // Pung 1s all 3 suits + all 4 Winds + one Wind paired
    let r = removePung(tiles, 'char-1'); if (!r) return fail('Need Pung of 1 Characters');
    r = removePung(r, 'bam-1');          if (!r) return fail('Need Pung of 1 Bamboos');
    r = removePung(r, 'circ-1');         if (!r) return fail('Need Pung of 1 Circles');
    if (r.length !== 5 || !r.every(isWind)) return fail('Remaining 5 tiles must be Winds');
    const wc = keyCount(r);
    for (const w of ['wind-E','wind-S','wind-W','wind-N']) { if (!wc.get(w)) return fail('Need one of each Wind'); }
    if (!windKeys_s.some(w => (wc.get(w)||0) === 2)) return fail('One Wind must be Paired');
    return pass();
  },

  dirty_pairs(tiles) {
    if (!isSevenPairs(tiles)) return fail('Need exactly 7 pairs');
    return pass();
  },

  willingdon_club(tiles) {
    return checkExact(tiles, {
      'dragon-green':1,'dragon-red':1,'dragon-white':1,
      'wind-N':1,'wind-E':1,'wind-W':1,'wind-S':1,
      'char-8':1,'bam-1':1,'bam-2':1,'circ-1':2,'circ-9':1,'circ-7':1,
    });
  },

  bomb_shell(tiles) {
    // Run in each suit + 1× each Dragon + Pair of one Wind
    let r = removeSingle(tiles, 'dragon-green'); if (!r) return fail('Need one Green Dragon');
    r = removeSingle(r, 'dragon-red');           if (!r) return fail('Need one Red Dragon');
    r = removeSingle(r, 'dragon-white');         if (!r) return fail('Need one White Dragon');
    for (const w of ['E','S','W','N']) {
      const rw = removePair(r, `wind-${w}`); if (!rw) continue;
      const res = tryRemovePureChowsOneSuit(rw); if (res.ok) return res;
    }
    return fail('Need Run in each suit, 1× each Dragon, and Pair of a Wind');
  },

  little_robert(tiles, G, player) {
    // Variant A: 3 Runs + Pung + Pair, all in one numbered suit (allFromWall)
    for (const suit of ['char','bam','circ']) {
      if (_tryRunsPungMaybe(tiles, suit, true)) return pass();
    }
    // Variant B: 3 Runs + Pung in one suit + Pair of own Wind (lastFromDiscard)
    const ownWind = getPlayerWindKey(G, player);
    const rWind = removePair(tiles, ownWind);
    if (rWind && rWind.length === 12) {
      for (const suit of ['char','bam','circ']) {
        if (_tryRunsPungMaybe(rWind, suit, false)) return pass();
      }
    }
    return fail('Need 3 Runs, 1 Pung and 1 Pair all in one suit (or own Wind as pair)');
  },

  triple_knitting(tiles) {
    // 4 Crochets + 1 Knit Pair = 14 numbered tiles
    if (tiles.some(isHonour)) return fail('Triple Knitting uses numbered tiles only');
    function solve(remaining, crochetsLeft, knitDone) {
      if (crochetsLeft === 0 && knitDone && remaining.length === 0) return true;
      if (remaining.length === 0) return false;
      const v = remaining.reduce((min, t) => t.value < min ? t.value : min, 10);
      if (crochetsLeft > 0) {
        const r = removeCrochet(remaining, v);
        if (r && solve(r, crochetsLeft - 1, knitDone)) return true;
      }
      if (!knitDone) {
        const r = removeKnitPair(remaining, v);
        if (r && solve(r, crochetsLeft, true)) return true;
      }
      return false;
    }
    return solve([...tiles], 4, false)
      ? pass()
      : fail('Need 4 Crochets (same number, 3 suits) and 1 Knit Pair (same number, 2 suits)');
  },

  little_bastard(tiles) {
    // Run in each suit + Mixed Run + Pair of 1 or 9
    for (const pk of ['char-1','char-9','bam-1','bam-9','circ-1','circ-9']) {
      const rp = removePair(tiles, pk); if (!rp) continue;
      const res = tryThreePureOneMixed(rp); if (res.ok) return res;
    }
    return fail('Need Run in each suit, 1 Mixed Run and Pair of 1 or 9');
  },

  silly_bee(tiles) {
    // Run in each suit + Mixed Run + Pair (not 1 or 9)
    for (const [pk] of keyCount(tiles)) {
      const t = tiles.find(x => tk(x) === pk);
      if (!t || isTerminal(t)) continue;
      const rp = removePair(tiles, pk); if (!rp) continue;
      const res = tryThreePureOneMixed(rp); if (res.ok) return res;
    }
    return fail('Need Run in each suit, 1 Mixed Run and Pair (not 1 or 9)');
  },

  western_command(tiles) {
    // 3 Pungs + 1 pure Run + 1 Pair
    if (tiles.length !== 14) return fail('Expected 14 tiles');
    for (const [pk] of keyCount(tiles)) {
      const rp = removePair(tiles, pk); if (!rp) continue;
      for (const [pk1] of keyCount(rp)) {
        const r1 = removePung(rp, pk1); if (!r1) continue;
        for (const [pk2] of keyCount(r1)) {
          const r2 = removePung(r1, pk2); if (!r2) continue;
          for (const [pk3] of keyCount(r2)) {
            const r3 = removePung(r2, pk3); if (!r3 || r3.length !== 3) continue;
            const [a,b,c] = [...r3].sort((x,y) => x.value - y.value);
            if (isNumbered(a) && a.suit === b.suit && b.suit === c.suit &&
                b.value === a.value+1 && c.value === a.value+2) return pass();
          }
        }
      }
    }
    return fail('Need 3 Pungs, 1 Run and any Pair');
  },

  all_honour_hand(tiles) {
    // 4 Pungs + Pair of 1s/9s/Winds/Dragons; numbered tiles must be from one suit
    if (!tiles.every(t => isHonour(t) || t.value === 1 || t.value === 9)) {
      return fail('Only 1s, 9s, Winds and Dragons allowed');
    }
    const numbered = tiles.filter(isNumbered);
    if (numbered.length > 0 && new Set(numbered.map(t => t.suit)).size > 1) {
      return fail('All numbered tiles must be from one suit');
    }
    return tryFourPungsPair(tiles);
  },

  heads_tails(tiles) {
    // 4 Pungs of 1s/9s + Pair of one Wind
    if (tiles.some(isDragon)) return fail('No Dragons allowed');
    const winds   = tiles.filter(isWind);
    const numbered = tiles.filter(isNumbered);
    if (!numbered.every(t => t.value === 1 || t.value === 9)) return fail('Numbered tiles must be 1s or 9s');
    if (winds.length !== 2) return fail('Need Pair of one Wind (2 wind tiles)');
    if (keyCount(winds).size !== 1) return fail('Need 2 of the same Wind');
    if (!tryRemovePungs(numbered, 4)) return fail('Need 4 Pungs of 1s and/or 9s');
    return pass();
  },

  purity_hand(tiles) {
    // 4 Pungs + Pair in one numbered suit only
    if (tiles.some(isHonour)) return fail('No Winds or Dragons allowed');
    if (new Set(tiles.map(t => t.suit)).size !== 1) return fail('All tiles must be from one numbered suit');
    return tryFourPungsPair(tiles);
  },

  all_pair_major(tiles) {
    // 7 pairs of Majors (1s, 9s, Winds, Dragons)
    if (!tiles.every(t => isHonour(t) || t.value === 1 || t.value === 9)) {
      return fail('All tiles must be Majors (1s, 9s, Winds, Dragons)');
    }
    if (!isSevenPairs(tiles)) return fail('Need exactly 7 pairs');
    return pass();
  },

  chinese_odds(tiles) {
    // One suit, 4 Pungs + Pair of odd tiles (1,3,5,7,9)
    if (tiles.some(isHonour)) return fail('No Winds or Dragons allowed');
    if (new Set(tiles.map(t => t.suit)).size !== 1) return fail('All tiles must be from one suit');
    if (!tiles.every(t => t.value % 2 === 1)) return fail('All tiles must be odd (1,3,5,7,9)');
    return tryFourPungsPair(tiles);
  },

  windy_dragons(tiles) {
    // 2 Dragon Pungs + Pair of each of 4 Winds = 6+8=14
    const dragons = tiles.filter(isDragon);
    const winds   = tiles.filter(isWind);
    if (dragons.length !== 6 || winds.length !== 8) {
      return fail('Need 2 Dragon Pungs (6 tiles) and Pairs of all 4 Winds (8 tiles)');
    }
    const wc = keyCount(winds);
    for (const w of ['wind-E','wind-S','wind-W','wind-N']) {
      if ((wc.get(w)||0) !== 2) return fail('Need exactly one Pair of each Wind');
    }
    const dc = keyCount(dragons);
    if (dc.size !== 2) return fail('Need Pungs of exactly two different Dragons');
    for (const [dk, cnt] of dc) { if (cnt !== 3) return fail(`Need Pung of ${dk}`); }
    return pass();
  },

  gates_of_heaven(tiles) {
    // One suit: Pung 1s + Pung 9s + Run 2-8 + one tile of 2-8 doubled
    for (const suit of ['char','bam','circ']) {
      if (!tiles.every(t => t.suit === suit)) continue;
      let r = removePung(tiles, `${suit}-1`); if (!r) continue;
      r = removePung(r, `${suit}-9`);         if (!r) continue;
      const res = tryRunPlusPair(r, 2, 8);    if (res.ok) return res;
    }
    return fail('Need Pung of 1s, Pung of 9s, Run 2–8 and Pair of one 2–8 tile, all one suit');
  },

  hovering_angels(tiles, G, player) {
    // Pung of own Wind or South + Pair of any Dragon + Run in each suit
    const ownWind     = getPlayerWindKey(G, player);
    const windOfRound = 'wind-S';
    const candidates  = [...new Set([ownWind, windOfRound])];
    for (const wp of candidates) {
      const rw = removePung(tiles, wp); if (!rw) continue;
      for (const d of ['green','red','white']) {
        const rd = removePair(rw, `dragon-${d}`); if (!rd) continue;
        const res = tryRemovePureChowsOneSuit(rd); if (res.ok) return res;
      }
    }
    return fail('Need Pung of own/round Wind, Pair of a Dragon, and Run in each suit');
  },

  windy_wonders(tiles) {
    // Pung of one Wind + Pair of another Wind + 3 Mixed Runs
    const wks = ['wind-E','wind-S','wind-W','wind-N'];
    for (const wp of wks) {
      const rp = removePung(tiles, wp); if (!rp) continue;
      for (const wq of wks) {
        if (wq === wp) continue;
        const rq = removePair(rp, wq); if (!rq) continue;
        const res = tryRemoveMixedChows(rq, 3); if (res.ok) return res;
      }
    }
    return fail('Need Pung of one Wind, Pair of another Wind and 3 Mixed Runs');
  },

  knitting(tiles) {
    // 7 knit pairs in exactly two numbered suits, all using the same two suits
    if (tiles.some(isHonour)) return fail('Knitting uses numbered suits only');
    if (tiles.length !== 14) return fail('Expected 14 tiles');
    const suits = [...new Set(tiles.map(t => t.suit))];
    if (suits.length !== 2 || !suits.every(s => ['char', 'bam', 'circ'].includes(s))) {
      return fail('Must use exactly two numbered suits');
    }
    const valueCounts = new Map();
    for (const tile of tiles) {
      const v = tile.value;
      if (typeof v !== 'number') return fail('Knitting uses numbered tiles only');
      if (!valueCounts.has(v)) valueCounts.set(v, new Set());
      valueCounts.get(v).add(tile.suit);
    }
    if (valueCounts.size !== 7) return fail('Need exactly 7 knit pairs');
    for (const suitsForValue of valueCounts.values()) {
      if (suitsForValue.size !== 2) return fail('Each knit pair must use both suits exactly once');
    }
    return pass();
  },

  dragon_fly_2(tiles) {
    // Pung of one Dragon + 1× each other two Dragons + 3 Mixed Runs
    for (const pd of ['dragon-green','dragon-red','dragon-white']) {
      const rp = removePung(tiles, pd); if (!rp) continue;
      const others = ['dragon-green','dragon-red','dragon-white'].filter(d => d !== pd);
      let r = removeSingle(rp, others[0]); if (!r) continue;
      r     = removeSingle(r,  others[1]); if (!r) continue;
      const res = tryRemoveMixedChows(r, 3); if (res.ok) return res;
    }
    return fail('Need Pung of one Dragon, 1× each other Dragon and 3 Mixed Runs');
  },

  seventh_heaven(tiles) {
    // Run 1-7 in one suit + 1× each Wind + 1× each Dragon (no pair)
    let r = [...tiles];
    for (const w of ['E','S','W','N'])     { r = removeSingle(r, `wind-${w}`);    if (!r) return fail('Need one of each Wind'); }
    for (const d of ['green','red','white']) { r = removeSingle(r, `dragon-${d}`); if (!r) return fail('Need one of each Dragon'); }
    if (r.length !== 7) return fail('Tile count mismatch');
    for (const suit of ['char','bam','circ']) {
      let ok = true; let copy = [...r];
      for (let v = 1; v <= 7; v++) { const x = removeSingle(copy, `${suit}-${v}`); if (!x) { ok = false; break; } copy = x; }
      if (ok && copy.length === 0) return pass();
    }
    return fail('Remaining 7 tiles must form Run 1–7 in one suit');
  },

  windy_chee(tiles, G, player) {
    // All 4 Winds + one Wind Paired (own Wind or South) + Run in each suit
    const ownWind     = getPlayerWindKey(G, player);
    const windOfRound = 'wind-S';
    const windKeys    = ['wind-E','wind-S','wind-W','wind-N'];
    const wc = keyCount(tiles.filter(isWind));
    for (const w of windKeys) { if (!wc.get(w)) return fail('Need all four Winds'); }
    const pairedWind = windKeys.find(w => (wc.get(w)||0) === 2);
    if (!pairedWind) return fail('One Wind must be Paired');
    if (pairedWind !== ownWind && pairedWind !== windOfRound) {
      return fail('Paired Wind must be own Wind or Wind of Round (South)');
    }
    if ([...wc.values()].reduce((a,b)=>a+b,0) !== 5) return fail('Exactly 5 Wind tiles required');
    let r = [...tiles];
    for (const [w, n] of wc) { r = removeTiles(r, w, n); }
    if (!r || r.length !== 9) return fail('Tile count mismatch after Winds');
    return tryRemovePureChowsOneSuit(r);
  },

  three_scholars(tiles) {
    // 3 Dragon Pungs + (Pung or Run or Crochet or Mixed Run) + Pair
    let r = removePung(tiles, 'dragon-green'); if (!r) return fail('Need Pung of Green Dragons');
    r = removePung(r, 'dragon-red');           if (!r) return fail('Need Pung of Red Dragons');
    r = removePung(r, 'dragon-white');         if (!r) return fail('Need Pung of White Dragons');
    if (r.length !== 5) return fail('Tile count error');
    // find pair + set
    for (const [pk] of keyCount(r)) {
      const rp = removePair(r, pk); if (!rp || rp.length !== 3) continue;
      const [a,b,c] = [...rp].sort((x,y) => x.value - y.value);
      // pung
      if (tk(a) === tk(b) && tk(b) === tk(c)) return pass();
      if (!isNumbered(a)) continue;
      // pure run
      if (a.suit === b.suit && b.suit === c.suit && b.value === a.value+1 && c.value === a.value+2) return pass();
      // mixed run
      if (a.suit !== b.suit && b.suit !== c.suit && a.suit !== c.suit && b.value === a.value+1 && c.value === a.value+2) return pass();
      // crochet
      if (a.value === b.value && b.value === c.value && a.suit !== b.suit && b.suit !== c.suit && a.suit !== c.suit) return pass();
    }
    return fail('Need 3 Dragon Pungs, one more set (Pung/Run/Crochet) and a Pair');
  },

  wriggly_snake(tiles, G, player) {
    // One suit: Run 1-9 + 1× each Wind + one tile Paired
    for (const suit of ['char','bam','circ']) {
      let r = [...tiles]; let ok = true;
      for (let v = 1; v <= 9; v++) { const x = removeSingle(r, `${suit}-${v}`); if (!x) { ok = false; break; } r = x; }
      if (!ok) continue;
      for (const w of ['E','S','W','N']) { r = removeSingle(r, `wind-${w}`); if (!r) { ok = false; break; } }
      if (!ok || !r || r.length !== 1) continue;
      const extra = r[0];
      if (extra.suit === suit || isWind(extra)) return pass();
    }
    return fail('Need Run 1–9 in one suit, one of each Wind, and one tile Paired');
  },

};

// ── MAIN ENTRY POINT ──────────────────────────────────────────────────────────

function validateSouthCard(card, tiles, G, player, opts = {}) {
  const validator = VALIDATORS[card.id];
  if (!validator) return { ok: false, reason: `No validator for card: ${card.id}` };
  try {
    const displayedMelds = Array.isArray(opts.displayedMelds)
      ? opts.displayedMelds
      : (G && G.displayed && player ? G.displayed[player] : null);
    const hasDisplayedKong = Array.isArray(displayedMelds) &&
      displayedMelds.some(meld =>
        Array.isArray(meld) &&
        meld.length === 4 &&
        meld.every(t => tk(t) === tk(meld[0]))
      );
    if (hasDisplayedKong && !southCardAllowsKong(card)) {
      return fail(`${card.name} does not allow Kongs`);
    }
    const normalizedTiles = collapseDisplayedKongs(tiles, displayedMelds);
    return validator(normalizedTiles, G, player);
  } catch (e) {
    return { ok: false, reason: `Validation error: ${e.message}` };
  }
}

// ── EXPORTS ───────────────────────────────────────────────────────────────────
if (typeof module !== 'undefined') {
  module.exports = { validateSouthCard, getPlayerWindKey };
}
