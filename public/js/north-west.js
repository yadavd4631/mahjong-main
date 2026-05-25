'use strict';

(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./west'));
  else root.NorthWestRules = factory(root.WestRules);
})(typeof globalThis !== 'undefined' ? globalThis : this, function(WestRules) {
  const NUMBERED = ['char', 'bam', 'circ'];
  const JOKER_VALUES = [2, 3, 4, 5, 6, 7, 8];
  const ROUND_FLOWER = 4;
  const ROUND_WIND = 'N';
  const VALIDATION_CACHE_LIMIT = 2500;
  const validationCache = new Map();
  const TARGETS = [
    ...NUMBERED.flatMap(suit => Array.from({ length: 9 }, (_, i) => ({ suit, value: i + 1 }))),
    ...['E', 'S', 'W', 'N'].map(value => ({ suit: 'wind', value })),
    ...['green', 'red', 'white'].map(value => ({ suit: 'dragon', value })),
  ];

  function tileKey(t) {
    return WestRules.tileKey(t);
  }

  function isJokerTile(t, jokerNumber) {
    return t && NUMBERED.includes(t.suit) && t.value === jokerNumber;
  }

  function withRound(ctx) {
    return { ...ctx, roundFlower: ROUND_FLOWER, roundWind: ROUND_WIND };
  }

  function jokerLabel(jokerNumber) {
    return jokerNumber ? `${jokerNumber}s` : 'not chosen';
  }

  function setSignature(set) {
    return (set || []).map(t => `${t.id}:${tileKey(t)}`).sort().join(',');
  }

  function cacheKey(ctx) {
    const extra = ctx.extraTile ? `extra=${ctx.extraTile.id}:${tileKey(ctx.extraTile)}` : 'extra=';
    return [
      `j=${ctx.jokerNumber || ''}`,
      `seat=${ctx.seat || ''}`,
      `wind=${ctx.windMap ? JSON.stringify(ctx.windMap) : ''}`,
      `hand=${setSignature((ctx.hand || []).filter(t => !WestRules.isBonus(t)))}`,
      `disp=${(ctx.displayed || []).map(setSignature).sort().join('/')}`,
      `kong=${(ctx.concealedKongs || []).map(setSignature).sort().join('/')}`,
      extra,
    ].join('|');
  }

  function cacheGet(key) {
    if (!validationCache.has(key)) return null;
    const value = validationCache.get(key);
    validationCache.delete(key);
    validationCache.set(key, value);
    return value;
  }

  function cacheSet(key, value) {
    validationCache.set(key, value);
    if (validationCache.size > VALIDATION_CACHE_LIMIT) {
      validationCache.delete(validationCache.keys().next().value);
    }
    return value;
  }

  function materializedContexts(ctx) {
    const jokerNumber = ctx.jokerNumber;
    const baseHand = [...(ctx.hand || []).filter(t => !WestRules.isBonus(t))];
    if (ctx.extraTile) baseHand.push(ctx.extraTile);
    if (!JOKER_VALUES.includes(jokerNumber)) {
      return [{ ...ctx, hand: baseHand, extraTile: null, jokerUses: [] }];
    }

    const bySuit = {};
    NUMBERED.forEach(suit => {
      bySuit[suit] = baseHand.filter(t => isJokerTile(t, jokerNumber) && t.suit === suit);
    });
    const suits = NUMBERED.filter(suit => bySuit[suit].length > 0);
    const out = [];
    const naturalKeys = new Set(baseHand.filter(t => !isJokerTile(t, jokerNumber)).map(tileKey));
    const jokerCount = suits.reduce((sum, suit) => sum + bySuit[suit].length, 0);
    const targets = TARGETS.filter(t => naturalKeys.has(tileKey(t)) || jokerCount >= 2);

    function walk(idx, replacements) {
      if (idx >= suits.length) {
        const replacedIds = new Set(replacements.map(r => r.id));
        const byId = new Map(replacements.map(r => [r.id, r.as]));
        const hand = baseHand.map(t => {
          if (!replacedIds.has(t.id)) return t;
          const as = byId.get(t.id);
          return { ...t, suit: as.suit, value: as.value, _jokerAs: tileKey(as), _jokerOriginalSuit: t.suit, _jokerOriginalValue: t.value };
        });
        out.push({ ...ctx, hand, extraTile: null, jokerUses: replacements });
        return;
      }

      const suit = suits[idx];
      walk(idx + 1, replacements);
      for (const jokerTile of bySuit[suit]) {
        for (const target of targets) {
          walk(idx + 1, [...replacements, { id: jokerTile.id, suit, as: target }]);
        }
      }
    }

    walk(0, []);
    return out;
  }

  function jokerMaskFor(ctx, tiles) {
    let mask = 0;
    (tiles || []).forEach(t => {
      if (!isJokerTile(t, ctx.jokerNumber)) return;
      const idx = NUMBERED.indexOf(t.suit);
      if (idx >= 0) mask |= (1 << idx);
    });
    return mask;
  }

  function popcount(n) {
    let count = 0;
    while (n) {
      count += n & 1;
      n >>= 1;
    }
    return count;
  }

  function hasPungShapePotential(ctx) {
    const fixedSets = [...(ctx.displayed || []), ...(ctx.concealedKongs || [])]
      .filter(set => WestRules.meldKind(set));
    if (fixedSets.length > 4) return false;

    const handTiles = [...(ctx.hand || []).filter(t => !WestRules.isBonus(t))];
    if (ctx.extraTile) handTiles.push(ctx.extraTile);
    const normalizedCount = handTiles.length + fixedSets.flat().length - fixedSets.filter(set => set.length === 4).length;
    if (normalizedCount !== 14) return false;

    const neededSets = 4 - fixedSets.length;
    const counts = new Map();
    handTiles.forEach(t => counts.set(tileKey(t), (counts.get(tileKey(t)) || 0) + 1));
    const keys = [...new Set([...counts.keys(), ...TARGETS.map(tileKey)])];
    const startMask = jokerMaskFor(ctx, handTiles);
    const jokerSlots = popcount(startMask);

    for (const pairKey of keys) {
      const pairCount = counts.get(pairKey) || 0;
      const pairJokers = Math.max(0, 2 - pairCount);
      if (pairJokers > jokerSlots) continue;
      const jokersAfterPair = jokerSlots - pairJokers;
      let possibleSets = 0;
      keys.forEach(key => {
        const usedForPair = key === pairKey ? Math.min(2, pairCount) : 0;
        const count = Math.max(0, (counts.get(key) || 0) - usedForPair);
        if (count >= 3 || count + jokersAfterPair >= 3) possibleSets++;
      });
      if (possibleSets >= neededSets) return true;
    }
    return false;
  }

  function bestValidContext(ctx) {
    let best = null;
    for (const candidate of materializedContexts(ctx)) {
      const validation = WestRules.validateMahjong(withRound(candidate));
      if (!validation.ok) continue;
      const score = WestRules.scorePlayer(withRound({
        ...ctx,
        hand: candidate.hand,
        extraTile: null,
        isWinner: true,
      }));
      const useCount = candidate.jokerUses?.length || 0;
      const final = score?.final || 0;
      const base = score?.base || 0;
      const doubles = score?.doubles || 0;
      if (
        !best ||
        final > best.final ||
        (final === best.final && base > best.base) ||
        (final === best.final && base === best.base && doubles > best.doubles) ||
        (final === best.final && base === best.base && doubles === best.doubles && useCount < best.useCount)
      ) {
        best = { ctx: candidate, validation, score, final, base, doubles, useCount };
      }
    }
    return best;
  }

  function validateMahjong(ctx) {
    if (!hasPungShapePotential(ctx)) {
      return { ok: false, reason: `North (West) requires four Pungs/Kongs and a pair. Jokers are ${jokerLabel(ctx.jokerNumber)}.` };
    }

    const key = cacheKey(ctx);
    const cached = cacheGet(key);
    if (cached) return cached;

    const best = bestValidContext(ctx);
    if (!best) {
      return cacheSet(key, { ok: false, reason: `North (West) requires a legal West/Goulash hand. Jokers are ${jokerLabel(ctx.jokerNumber)}.` });
    }
    return cacheSet(key, {
      ...best.validation,
      jokerNumber: ctx.jokerNumber,
      jokerUses: best.ctx.jokerUses || [],
      materializedHand: best.ctx.hand,
    });
  }

  function isCalling(ctx) {
    return TARGETS.some((t, idx) => {
      const withExtra = { ...ctx, extraTile: { ...t, id: -10000 - idx } };
      return hasPungShapePotential(withExtra);
    });
  }

  function scorePlayer(ctx) {
    if (!ctx.isWinner) return WestRules.scorePlayer(withRound(ctx));
    const best = bestValidContext(ctx);
    if (!best) return null;
    return WestRules.scorePlayer(withRound({ ...ctx, hand: best.ctx.hand, extraTile: null }));
  }

  return {
    ROUND_FLOWER,
    ROUND_WIND,
    JOKER_VALUES,
    tileKey,
    isJokerTile,
    hasPungShapePotential,
    validateMahjong,
    isCalling,
    scorePlayer,
  };
});
