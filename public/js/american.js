'use strict';

(function(root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./american-cards'));
  } else {
    root.AmericanRules = factory(root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function(cardData) {
  const NUMBERED_SUITS = ['char', 'bam', 'circ'];
  const DRAGON_BY_SUIT = { char: 'red-dragon', bam: 'green-dragon', circ: 'white-dragon' };
  const OPPOSITE_DRAGONS = {
    char: ['green-dragon', 'white-dragon'],
    bam: ['red-dragon', 'white-dragon'],
    circ: ['red-dragon', 'green-dragon'],
  };
  const GROUP_SIZE = { single: 1, pair: 2, pung: 3, kong: 4, quint: 5, sextet: 6 };
  const CARDS = cardData.AMERICAN_CARDS || [];

  function tileKey(t) {
    if (!t) return '';
    if (t.suit === 'wind') return `wind-${t.value}`;
    if (t.suit === 'dragon') return `dragon-${t.value}`;
    return `${t.suit}-${t.value}`;
  }

  function isJoker(t) { return t && t.suit === 'joker'; }
  function isFlower(t) { return t && (t.suit === 'flower' || t.suit === 'season'); }

  function countTiles(tiles) {
    const counts = new Map();
    (tiles || []).forEach(t => {
      const k = isFlower(t) ? 'flower' : tileKey(t);
      counts.set(k, (counts.get(k) || 0) + 1);
    });
    return counts;
  }

  function cloneCounts(counts) { return new Map(counts); }
  function getCount(counts, key) { return counts.get(key) || 0; }
  function use(counts, key, n) {
    if (getCount(counts, key) < n) return false;
    const next = getCount(counts, key) - n;
    if (next) counts.set(key, next);
    else counts.delete(key);
    return true;
  }

  function groupSize(group) {
    if (group.tileSet && group.tilesFrom && group.excludeVariable) return group.tilesFrom.length - 1;
    if (group.type === 'singles') return (group.tiles || group.tileVariables || []).length;
    return GROUP_SIZE[group.type] || 0;
  }

  function offsetOf(ref) {
    const m = String(ref || '').match(/^([A-Z]\w*)(?:\+(\d+))?$/);
    return m ? { base: m[1], offset: Number(m[2] || 0) } : null;
  }

  function variableRefsForGroups(groups) {
    const refs = new Set();
    groups.forEach(g => {
      if (g.tileVariable) refs.add(g.tileVariable);
      (g.tileVariables || []).forEach(v => refs.add(v));
    });
    return refs;
  }

  function variableDomains(def, groups) {
    const domains = new Map();
    const refs = variableRefsForGroups(groups);

    (def.sequenceConstraints || []).forEach(c => {
      if (c.type !== 'consecutive') return;
      const parsed = (c.variables || []).map(offsetOf).filter(Boolean);
      if (!parsed.length) return;
      const base = parsed[0].base;
      const maxOffset = Math.max(...parsed.map(p => p.offset));
      const min = c.min || 1;
      const max = (c.max || 9) - maxOffset;
      const values = [];
      for (let v = min; v <= max; v++) values.push(String(v));
      domains.set(base, values);
    });

    groups.forEach(g => {
      if (!g.tileVariable || domains.has(g.tileVariable)) return;
      if (g.tileOptions) domains.set(g.tileVariable, g.tileOptions.map(String));
    });

    refs.forEach(ref => {
      const parsed = offsetOf(ref);
      if (parsed && parsed.offset && !domains.has(parsed.base)) {
        domains.set(parsed.base, ['1', '2', '3', '4', '5', '6', '7', '8', '9'].filter(v => Number(v) + parsed.offset <= 9));
      } else if (parsed && !domains.has(parsed.base)) {
        domains.set(parsed.base, ['1', '2', '3', '4', '5', '6', '7', '8', '9']);
      }
    });

    return domains;
  }

  function expandAssignments(domains, constraints) {
    const keys = [...domains.keys()];
    const out = [];
    function ok(assign) {
      return (constraints || []).every(([a, op, b]) => {
        if (!(a in assign) || !(b in assign)) return true;
        if (op === '!=') return assign[a] !== assign[b];
        if (op === '=') return assign[a] === assign[b];
        return true;
      });
    }
    function walk(idx, assign) {
      if (idx === keys.length) {
        if (ok(assign)) out.push({ ...assign });
        return;
      }
      const key = keys[idx];
      for (const value of domains.get(key)) {
        assign[key] = value;
        if (ok(assign)) walk(idx + 1, assign);
      }
      delete assign[key];
    }
    walk(0, {});
    return out.length ? out : [{}];
  }

  function suitAssignments(groups, constraints) {
    const vars = [...new Set(groups.map(g => g.suit).filter(Boolean))];
    const out = [];
    function ok(assign) {
      return (constraints || []).every(([a, op, b]) => {
        if (!(a in assign) || !(b in assign)) return true;
        if (op === '!=') return assign[a] !== assign[b];
        if (op === '=') return assign[a] === assign[b];
        return true;
      });
    }
    function walk(idx, assign) {
      if (idx === vars.length) {
        if (ok(assign)) out.push({ ...assign });
        return;
      }
      const key = vars[idx];
      for (const suit of NUMBERED_SUITS) {
        assign[key] = suit;
        if (ok(assign)) walk(idx + 1, assign);
      }
      delete assign[key];
    }
    walk(0, {});
    return out.length ? out : [{}];
  }

  function resolveVariable(ref, vars) {
    const parsed = offsetOf(ref);
    if (!parsed) return vars[ref];
    const base = vars[parsed.base];
    if (base == null) return undefined;
    const n = Number(base);
    return Number.isFinite(n) ? String(n + parsed.offset) : base;
  }

  function dragonKey(name) {
    if (name === 'red-dragon') return 'dragon-red';
    if (name === 'green-dragon') return 'dragon-green';
    if (name === 'white-dragon') return 'dragon-white';
    return name;
  }

  function fixedTileKeys(token, group, suits, vars) {
    if (token === 'flower') return ['flower'];
    if (token === 'any-wind') return ['wind-E', 'wind-S', 'wind-W', 'wind-N'];
    if (token === 'any-dragon') return ['dragon-red', 'dragon-green', 'dragon-white'];
    if (token === 'matching-dragon') return [dragonKey(DRAGON_BY_SUIT[suits[group.matchesSuit]])];
    if (token === 'opposite-dragon') return (OPPOSITE_DRAGONS[suits[group.oppositeOfSuit]] || []).map(dragonKey);
    if (String(token).startsWith('wind-')) return [token];
    if (String(token).endsWith('-dragon')) return [dragonKey(token)];
    if (/^\d$/.test(String(token))) return [`${suits[group.suit]}-${token}`];
    if (['N', 'E', 'W', 'S'].includes(token)) return [`wind-${token}`];
    const resolved = resolveVariable(token, vars);
    if (resolved != null) return fixedTileKeys(resolved, group, suits, vars);
    return [];
  }

  function groupTargetOptions(group, suits, vars) {
    if (group.type === 'singles') {
      const refs = group.tiles || group.tileVariables || [];
      const lists = refs.map(ref => fixedTileKeys(ref, group, suits, vars));
      if (group.tileSet && group.tilesFrom && group.excludeVariable) {
        const excluded = resolveVariable(group.excludeVariable, vars);
        lists.splice(0, lists.length, ...group.tilesFrom.filter(v => String(v) !== String(excluded)).map(v => fixedTileKeys(v, group, suits, vars)));
      }
      return cartesian(lists);
    }

    let tokens = [];
    if (group.tileOptions && group.tileVariable && vars[group.tileVariable] == null) tokens = group.tileOptions;
    else if (group.tileVariable) tokens = [resolveVariable(group.tileVariable, vars)];
    else if (group.tileOptions) tokens = group.tileOptions;
    else tokens = [group.tile];

    const size = groupSize(group);
    return tokens.flatMap(token => fixedTileKeys(token, group, suits, vars).map(key => Array(size).fill(key)));
  }

  function cartesian(lists) {
    if (lists.some(list => !list.length)) return [];
    let out = [[]];
    lists.forEach(list => {
      const next = [];
      out.forEach(prefix => list.forEach(item => next.push([...prefix, item])));
      out = next;
    });
    return out;
  }

  function consumeTargets(counts, targets, jokersAllowed, size) {
    const next = cloneCounts(counts);
    const jokerKey = 'joker-joker';
    const needed = new Map();
    targets.forEach(key => needed.set(key, (needed.get(key) || 0) + 1));

    let missing = 0;
    for (const [key, amount] of needed.entries()) {
      const natural = Math.min(getCount(next, key), amount);
      if (natural) use(next, key, natural);
      missing += amount - natural;
    }

    if (missing) {
      if (!jokersAllowed || size < 3 || getCount(next, jokerKey) < missing) return null;
      use(next, jokerKey, missing);
    }
    return next;
  }

  function matchesDefinition(def, counts, displayedCount) {
    if (def.exposure === 'concealed' && displayedCount > 0) return null;
    const groups = def.groups || [];
    const total = groups.reduce((sum, g) => sum + groupSize(g), 0);
    if (total !== 14) return null;

    const suitCombos = suitAssignments(groups, def.suitConstraints);
    const variableCombos = expandAssignments(variableDomains(def, groups), def.variableConstraints);

    for (const suits of suitCombos) {
      for (const vars of variableCombos) {
        const res = matchGroups(groups, counts, suits, vars);
        if (res) return { groups: res, suits, variables: vars };
      }
    }
    return null;
  }

  function matchGroups(groups, counts, suits, vars) {
    function walk(idx, currentCounts, arrangement) {
      if (idx === groups.length) {
        return [...currentCounts.values()].reduce((a, b) => a + b, 0) === 0 ? arrangement : null;
      }
      const group = groups[idx];
      const size = groupSize(group);
      if (!group.jokersAllowed && size >= 3 && groupTargetOptions(group, suits, vars).some(keys => keys.includes('joker-joker'))) return null;
      for (const targets of groupTargetOptions(group, suits, vars)) {
        const next = consumeTargets(currentCounts, targets, !!group.jokersAllowed, size);
        if (!next) continue;
        const res = walk(idx + 1, next, [...arrangement, { definition: group, keys: targets }]);
        if (res) return res;
      }
      return null;
    }
    return walk(0, counts, []);
  }

  function candidateDefinitions(card) {
    if (!card.variants) return [card];
    return card.variants.map(variant => ({
      ...card,
      ...variant,
      id: `${card.id}:${variant.name}`,
      baseId: card.id,
      variantName: variant.name,
      groups: variant.groups,
      suitConstraints: variant.suitConstraints || card.suitConstraints,
      variableConstraints: variant.variableConstraints || card.variableConstraints,
      sequenceConstraints: variant.sequenceConstraints || card.sequenceConstraints,
    }));
  }

  function validateMahjong(ctx) {
    const tiles = [
      ...(ctx.hand || []),
      ...(ctx.displayed || []).flat(),
      ...(ctx.concealedKongs || []).flat(),
    ];
    if (ctx.extraTile) tiles.push(ctx.extraTile);
    if (tiles.length !== 14) return { ok: false, reason: 'American Mahjong requires exactly 14 tiles.' };

    const counts = countTiles(tiles);
    const displayedCount = (ctx.displayed || []).length;
    for (const card of CARDS) {
      for (const def of candidateDefinitions(card)) {
        const match = matchesDefinition(def, counts, displayedCount);
        if (match) {
          return { ok: true, card, definition: def, arrangement: match.groups, suits: match.suits, variables: match.variables };
        }
      }
    }
    return { ok: false, reason: 'Hand does not match any American 2026 card pattern.' };
  }

  function isCalling(ctx) {
    const pool = [];
    NUMBERED_SUITS.forEach(suit => {
      for (let value = 1; value <= 9; value++) pool.push({ suit, value });
    });
    ['E', 'S', 'W', 'N'].forEach(value => pool.push({ suit: 'wind', value }));
    ['green', 'red', 'white'].forEach(value => pool.push({ suit: 'dragon', value }));
    for (let value = 1; value <= 4; value++) {
      pool.push({ suit: 'flower', value });
      pool.push({ suit: 'season', value });
    }
    pool.push({ suit: 'joker', value: 'joker' });
    return pool.some(extraTile => validateMahjong({ ...ctx, extraTile }).ok);
  }

  return {
    tileKey,
    isJoker,
    isFlower,
    validateMahjong,
    isCalling,
  };
});
