'use strict';

(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WestRules = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  const PLAYERS = ['east', 'south', 'west', 'north'];
  const NUMBERED = ['char', 'bam', 'circ'];
  const SEAT_NUM = { east: 1, south: 2, west: 3, north: 4 };
  const WIND_TILE = { east: 'E', south: 'S', west: 'W', north: 'N' };
  const ROUND_FLOWER = 3;
  const ROUND_WIND = 'W';

  function tileKey(t) {
    if (!t) return '';
    if (t.suit === 'wind') return `wind-${t.value}`;
    if (t.suit === 'dragon') return `dragon-${t.value}`;
    return `${t.suit}-${t.value}`;
  }

  function isBonus(t) { return t && (t.suit === 'flower' || t.suit === 'season'); }
  function isNumbered(t) { return t && NUMBERED.includes(t.suit); }
  function isHonour(t) { return t && (t.suit === 'wind' || t.suit === 'dragon'); }
  function isWind(t) { return t && t.suit === 'wind'; }
  function isDragon(t) { return t && t.suit === 'dragon'; }
  function isTerminal(t) { return isNumbered(t) && (t.value === 1 || t.value === 9); }
  function isMajor(t) { return isHonour(t) || isTerminal(t); }

  function countByKey(tiles) {
    const m = new Map();
    (tiles || []).forEach(t => {
      const k = tileKey(t);
      m.set(k, (m.get(k) || 0) + 1);
    });
    return m;
  }

  function removeByKey(tiles, key, n) {
    const out = [];
    const used = [];
    let removed = 0;
    for (const t of tiles) {
      if (removed < n && tileKey(t) === key) {
        used.push(t);
        removed++;
      } else {
        out.push(t);
      }
    }
    return removed === n ? { rest: out, used } : null;
  }

  function meldKind(set) {
    if (!Array.isArray(set) || (set.length !== 3 && set.length !== 4)) return null;
    if (!set.every(t => tileKey(t) === tileKey(set[0]))) return null;
    return set.length === 4 ? 'kong' : 'pung';
  }

  function findPungKongArrangement(handTiles, fixedSets) {
    const fixed = (fixedSets || []).filter(s => meldKind(s));
    if (fixed.length > 4) return null;
    const neededSets = 4 - fixed.length;
    const tiles = (handTiles || []).filter(t => !isBonus(t));

    function chooseSets(rest, sets) {
      if (sets.length === neededSets) {
        const counts = countByKey(rest);
        for (const [key, count] of counts.entries()) {
          if (count >= 2) {
            const pairPick = removeByKey(rest, key, 2);
            if (pairPick && pairPick.rest.length === 0) {
              return { sets: [...fixed, ...sets], pair: pairPick.used };
            }
          }
        }
        return null;
      }

      const counts = countByKey(rest);
      for (const [key, count] of counts.entries()) {
        if (count >= 4) {
          const pick = removeByKey(rest, key, 4);
          const res = chooseSets(pick.rest, [...sets, pick.used]);
          if (res) return res;
        }
        if (count >= 3) {
          const pick = removeByKey(rest, key, 3);
          const res = chooseSets(pick.rest, [...sets, pick.used]);
          if (res) return res;
        }
      }
      return null;
    }

    return chooseSets(tiles, []);
  }

  function classifyTiles(tiles) {
    const nonBonus = (tiles || []).filter(t => !isBonus(t));
    const numbered = nonBonus.filter(isNumbered);
    const honours = nonBonus.filter(isHonour);
    const suits = new Set(numbered.map(t => t.suit));
    const hasMinor = numbered.some(t => t.value >= 2 && t.value <= 8);
    const hasTerminal = numbered.some(t => t.value === 1 || t.value === 9);

    if (nonBonus.length && nonBonus.every(isTerminal)) return 'terminal';
    if (nonBonus.length && nonBonus.every(isHonour)) return 'honour';
    if (numbered.length && honours.length === 0 && suits.size === 1) return 'ordinary';
    if (honours.length && numbered.length && suits.size === 1 && hasTerminal && !hasMinor) return 'major';
    if (suits.size <= 1) return 'mixed';
    return 'dirty';
  }

  function windForSeat(windMap, seat) {
    const windWord = (windMap && windMap[seat]) || seat;
    return WIND_TILE[windWord] || 'E';
  }

  function ownFlowerNumber(windMap, seat) {
    const windWord = (windMap && windMap[seat]) || seat;
    return SEAT_NUM[windWord] || SEAT_NUM[seat] || 1;
  }

  function allSetsFromTiles(sets) {
    return (sets || []).flat().filter(t => !isBonus(t));
  }

  function setSignature(set) {
    return (set || [])
      .map(t => t && t.id != null ? `id-${t.id}` : tileKey(t))
      .sort()
      .join('|');
  }

  function makeSetCounter(sets) {
    const counts = new Map();
    (sets || []).forEach(set => {
      const sig = setSignature(set);
      counts.set(sig, (counts.get(sig) || 0) + 1);
    });
    return counts;
  }

  function consumeSet(counts, set) {
    const sig = setSignature(set);
    const count = counts.get(sig) || 0;
    if (!count) return false;
    if (count === 1) counts.delete(sig);
    else counts.set(sig, count - 1);
    return true;
  }

  function countEligibilityDoubles(ctx) {
    const sets = ctx.sets || [];
    const bonus = ctx.bonus || [];
    const ownNum = ownFlowerNumber(ctx.windMap, ctx.seat);
    const ownWind = windForSeat(ctx.windMap, ctx.seat);
    let doubles = 0;
    const labels = [];

    if (bonus.some(t => t.value === ownNum)) {
      doubles++;
      labels.push('Own Flower/Season');
    }
    const roundFlower = ctx.roundFlower || ROUND_FLOWER;
    const roundWind = ctx.roundWind || ROUND_WIND;
    if (bonus.some(t => t.value === roundFlower)) {
      doubles++;
      labels.push('Round Flower/Season');
    }
    if (sets.some(s => meldKind(s) && tileKey(s[0]) === `wind-${ownWind}`)) {
      doubles++;
      labels.push('Own Wind Pung/Kong');
    }
    if (sets.some(s => meldKind(s) && tileKey(s[0]) === `wind-${roundWind}`)) {
      doubles++;
      labels.push('Round Wind Pung/Kong');
    }
    const dragonTypes = new Set(sets.filter(s => meldKind(s) && isDragon(s[0])).map(s => s[0].value));
    if (dragonTypes.size > 0) {
      doubles++;
      labels.push('Dragon Pung/Kong');
    }
    const terminalSuit = NUMBERED.find(suit =>
      sets.some(s => meldKind(s) && s[0].suit === suit && s[0].value === 1) &&
      sets.some(s => meldKind(s) && s[0].suit === suit && s[0].value === 9)
    );
    if (terminalSuit) {
      doubles++;
      labels.push('1 and 9 Pung/Kong');
    }
    return { doubles, labels };
  }

  function validateMahjong(ctx) {
    const fixedSets = [...(ctx.displayed || []), ...(ctx.concealedKongs || [])].filter(s => meldKind(s));
    const handTiles = [...(ctx.hand || []).filter(t => !isBonus(t))];
    if (ctx.extraTile) handTiles.push(ctx.extraTile);
    const arrangement = findPungKongArrangement(handTiles, fixedSets);
    if (!arrangement) return { ok: false, reason: 'West/Goulash requires four Pungs/Kongs and one identical pair.' };

    const allTiles = [...allSetsFromTiles(arrangement.sets), ...arrangement.pair];
    const category = classifyTiles(allTiles);
    if (category === 'dirty') return { ok: false, reason: 'West/Goulash hand must use one suit only, unless it is a terminal hand.' };

    const eligibility = countEligibilityDoubles({
      sets: arrangement.sets,
      bonus: ctx.bonus || [],
      seat: ctx.seat,
      windMap: ctx.windMap,
    });
    if (category === 'mixed' && eligibility.doubles < 3) {
      return { ok: false, reason: 'Mixed Hand needs 3 eligibility doubles.' };
    }
    return { ok: true, category, arrangement, eligibility };
  }

  function isCalling(ctx) {
    const pool = [];
    NUMBERED.forEach(suit => {
      for (let value = 1; value <= 9; value++) pool.push({ suit, value, id: -10000 - pool.length });
    });
    ['E', 'S', 'W', 'N'].forEach(value => pool.push({ suit: 'wind', value, id: -10000 - pool.length }));
    ['green', 'red', 'white'].forEach(value => pool.push({ suit: 'dragon', value, id: -10000 - pool.length }));
    return pool.some(t => validateMahjong({ ...ctx, extraTile: t }).ok);
  }

  function optimalLooseGroups(tiles) {
    const groups = [];
    const counts = countByKey((tiles || []).filter(t => !isBonus(t)));
    for (const [key, count] of counts.entries()) {
      const matching = tiles.filter(t => tileKey(t) === key);
      if (count >= 4) groups.push(matching.slice(0, 4));
      else if (count >= 3) groups.push(matching.slice(0, 3));
      else if (count >= 2 && isMajor(matching[0])) groups.push(matching.slice(0, 2));
    }
    return groups;
  }

  function countablePartialCategory(tiles) {
    const category = classifyTiles(tiles);
    return category === 'dirty' ? null : category;
  }

  function baseForSet(set, concealed) {
    const kind = meldKind(set);
    if (!kind) return 0;
    const major = isMajor(set[0]);
    if (kind === 'kong') return major ? (concealed ? 32 : 16) : (concealed ? 16 : 8);
    return major ? (concealed ? 8 : 4) : (concealed ? 4 : 2);
  }

  function baseBreakdownForSet(set, concealed) {
    const kind = meldKind(set);
    if (!kind) return null;
    return {
      type: kind,
      tile: set[0],
      concealed: !!concealed,
      major: isMajor(set[0]),
      points: baseForSet(set, concealed),
    };
  }

  function handCategoryDoubles(category) {
    if (category === 'ordinary' || category === 'honour' || category === 'major') return 3;
    return 0;
  }

  function scoringDoubles(ctx) {
    const sets = ctx.sets || [];
    const bonus = ctx.bonus || [];
    const category = ctx.category;
    const ownNum = ownFlowerNumber(ctx.windMap, ctx.seat);
    const ownWind = windForSeat(ctx.windMap, ctx.seat);
    let doubles = handCategoryDoubles(category);
    const labels = [];
    if (doubles) labels.push(`${category} hand (+${doubles})`);

    const terminalSuit = NUMBERED.find(suit =>
      sets.some(s => meldKind(s) && s[0].suit === suit && s[0].value === 1) &&
      sets.some(s => meldKind(s) && s[0].suit === suit && s[0].value === 9)
    );
    if (terminalSuit) { doubles += 1; labels.push('1 and 9 in one suit (+1)'); }

    const dragonTypes = new Set(sets.filter(s => meldKind(s) && isDragon(s[0])).map(s => s[0].value));
    if (dragonTypes.size === 3) { doubles += 4; labels.push('All three dragons (+4)'); }
    else if (dragonTypes.size > 0) { doubles += dragonTypes.size; labels.push(`Dragon Pung/Kong (+${dragonTypes.size})`); }

    const windSets = sets.filter(s => meldKind(s) && isWind(s[0]));
    const hasDragonPair = ctx.pair && ctx.pair.length === 2 && isDragon(ctx.pair[0]);
    if (windSets.length >= 4 && hasDragonPair) { doubles += 7; labels.push('Four winds and dragon pair (+7)'); }
    else if (windSets.length >= 4) { doubles += 2; labels.push('Four wind Pungs/Kongs (+2)'); }
    else if (windSets.length >= 3) { doubles += 1; labels.push('Three wind Pungs/Kongs (+1)'); }

    const isConcealed = ctx.isConcealedSet || (() => false);
    const concealedPungs = sets.filter(s => s.length === 3 && isConcealed(s)).length;
    if (concealedPungs >= 4) { doubles += 2; labels.push('Four concealed Pungs (+2)'); }
    else if (concealedPungs >= 3) { doubles += 1; labels.push('Three concealed Pungs (+1)'); }

    const concealedKongs = sets.filter(s => s.length === 4 && isConcealed(s)).length;
    if (concealedKongs >= 4) { doubles += 4; labels.push('Four concealed Kongs (+4)'); }
    else if (concealedKongs >= 3) { doubles += 3; labels.push('Three concealed Kongs (+3)'); }

    const exposedKongs = sets.filter(s => s.length === 4 && !isConcealed(s)).length;
    if (exposedKongs >= 4) { doubles += 3; labels.push('Four exposed Kongs (+3)'); }
    else if (exposedKongs >= 3) { doubles += 2; labels.push('Three exposed Kongs (+2)'); }

    if (bonus.some(t => t.value === ownNum)) { doubles += 1; labels.push('Own flower/season (+1)'); }
    const roundFlower = ctx.roundFlower || ROUND_FLOWER;
    const roundWind = ctx.roundWind || ROUND_WIND;
    if (bonus.some(t => t.value === roundFlower)) { doubles += 1; labels.push('Round flower/season (+1)'); }
    if (sets.some(s => meldKind(s) && tileKey(s[0]) === `wind-${ownWind}`)) { doubles += 1; labels.push('Own wind Pung/Kong (+1)'); }
    if (sets.some(s => meldKind(s) && tileKey(s[0]) === `wind-${roundWind}`)) { doubles += 1; labels.push('Round wind Pung/Kong (+1)'); }
    if (['flower', 'season'].some(suit => [1,2,3,4].every(v => bonus.some(t => t.suit === suit && t.value === v)))) {
      doubles += 3;
      labels.push('Complete flower/season set (+3)');
    }
    if (ctx.concealedMahjong) { doubles += 3; labels.push('Concealed Mahjong (+3)'); }
    if (ctx.lastWallMahjong) { doubles += 1; labels.push('Last wall Mahjong (+1)'); }
    if (ctx.earthBlessing) { doubles += 8; labels.push('Earth blessing (+8)'); }
    if (ctx.heavenBlessing) { doubles += 9; labels.push('Heaven blessing (+9)'); }
    return { doubles, labels };
  }

  function scorePlayer(ctx) {
    const fixedSets = [...(ctx.displayed || []), ...(ctx.concealedKongs || [])].filter(s => meldKind(s));
    const handTiles = [...(ctx.hand || []).filter(t => !isBonus(t))];
    const arrangement = ctx.isWinner
      ? validateMahjong(ctx).arrangement
      : null;
    const looseGroups = ctx.isWinner && arrangement
      ? []
      : optimalLooseGroups(handTiles);
    const sets = ctx.isWinner && arrangement
      ? arrangement.sets
      : [...fixedSets, ...looseGroups.filter(g => g.length >= 3)];
    const pair = ctx.isWinner && arrangement
      ? arrangement.pair
      : looseGroups.find(g => g.length === 2) || null;
    const allTiles = [...allSetsFromTiles(sets), ...(pair || []), ...handTiles];
    const category = ctx.isWinner && arrangement
      ? classifyTiles([...allSetsFromTiles(sets), ...pair])
      : countablePartialCategory(allTiles);

    if (!category) return null;
    if (category === 'terminal') {
      if (ctx.isWinner) return { seat: ctx.seat, category, fixed: true, final: 5000, base: 5000, doubles: 0, breakdown: { fixed: 'Terminal Mahjong', baseTotal: 5000, doublesTotal: 0, final: 5000 } };
      if (ctx.calling) return { seat: ctx.seat, category, fixed: true, final: 2500, base: 2500, doubles: 0, breakdown: { fixed: 'Terminal calling hand', baseTotal: 2500, doublesTotal: 0, final: 2500 } };
      return null;
    }

    const eligibility = countEligibilityDoubles({ sets, bonus: ctx.bonus || [], seat: ctx.seat, windMap: ctx.windMap });
    if (category === 'mixed' && eligibility.doubles < 3) return null;

    const displayedCounts = makeSetCounter((ctx.displayed || []).filter(s => meldKind(s)));
    const concealedKongCounts = makeSetCounter((ctx.concealedKongs || []).filter(s => meldKind(s)));
    const concealedSetSignatures = new Set();
    sets.forEach(set => {
      const sig = setSignature(set);
      if (consumeSet(concealedKongCounts, set)) {
        concealedSetSignatures.add(sig);
        return;
      }
      if (consumeSet(displayedCounts, set)) return;
      concealedSetSignatures.add(sig);
    });
    const isConcealedSet = set => concealedSetSignatures.has(setSignature(set));

    let base = 0;
    const setBreakdown = [];
    sets.forEach(set => {
      const item = baseBreakdownForSet(set, isConcealedSet(set));
      if (!item) return;
      setBreakdown.push(item);
      base += item.points;
    });
    const pairPoints = pair && pair.length === 2 && isMajor(pair[0]) ? 2 : 0;
    if (pairPoints) base += pairPoints;
    const bonusPoints = (ctx.bonus || []).length * 4;
    base += bonusPoints;
    const mahjongPoints = ctx.isWinner ? 20 : 0;
    base += mahjongPoints;

    const dbl = scoringDoubles({
      ...ctx,
      sets,
      pair,
      category,
      isConcealedSet,
    });
    const final = base * Math.pow(2, dbl.doubles);
    return {
      seat: ctx.seat,
      category,
      base,
      doubles: dbl.doubles,
      final,
      eligibility: eligibility.doubles,
      labels: dbl.labels,
      breakdown: {
        sets: setBreakdown,
        pair: pair ? { tile: pair[0], major: isMajor(pair[0]), points: pairPoints } : null,
        bonus: { count: (ctx.bonus || []).length, tiles: ctx.bonus || [], points: bonusPoints },
        mahjong: { isWinner: !!ctx.isWinner, points: mahjongPoints },
        baseTotal: base,
        doubles: dbl.labels,
        doublesTotal: dbl.doubles,
        final,
      },
    };
  }

  return {
    PLAYERS,
    ROUND_FLOWER,
    ROUND_WIND,
    tileKey,
    isBonus,
    isNumbered,
    isHonour,
    isTerminal,
    meldKind,
    validateMahjong,
    isCalling,
    scorePlayer,
    countEligibilityDoubles,
  };
});
