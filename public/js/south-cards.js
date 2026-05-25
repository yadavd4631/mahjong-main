// ═══════════════════════════════════════════════════════
// SOUTH ROUND — CARD DEFINITIONS
// ═══════════════════════════════════════════════════════
//
// Each player is dealt 3 random cards (no duplicates across players),
// chooses 1, and must build exactly that hand to declare Mahjong.
//
// constraints fields:
//   allFromWall      — no Pung/Chow/Kong claims allowed at all
//   noPung           — Pung claims disabled (but Chow/Kong may still be allowed)
//   noKong           — Kong claims disabled
//   pungableTileKeys — string[] of tileKeys that MAY be Punged; all others blocked
//   lastFromDiscard  — winning tile (14th) must come from a discard
//   concealedPungs   — all Pungs in the hand must be self-drawn (never claimed)
//   littleRobert     — special rule: suit-pair variant requires allFromWall;
//                      own-wind-pair variant allows lastFromDiscard
//
// scoring fields:
//   base             — default points awarded on win
//   ifConcealed      — override when all Pungs are self-drawn (no claimed Pungs)
//   ifOwnWindPaired  — override when the paired tile is the player's own seat Wind
//
// Green Bamboos = 2, 3, 4, 6, 8 Bamboo
// Red   Bamboos = 1, 5, 7, 9 Bamboo

'use strict';

const SOUTH_CARDS = [

  // ── PAGE 1 ────────────────────────────────────────────────────────────────

  {
    id: 'hitlers_blunder',
    name: "Hitler's Blunder",
    description: 'A Pung of Dragons, one of each Wind and a Run of 1 to 7 in any one suit. No pair.',
    constraints: { lastFromDiscard: true },
    scoring: { base: 1000 },
  },

  {
    id: 'heavenly_twins',
    name: 'Heavenly Twins',
    description: 'Seven Pairs, all in one numbered suit only.',
    constraints: { lastFromDiscard: true },
    scoring: { base: 1000 },
  },

  {
    id: 'imperial_jade',
    name: 'Imperial Jade',
    description: 'Pung of Green Dragons, three Pungs and a Pair of Green Bamboos (2,3,4,6,8).',
    constraints: {},
    scoring: { base: 2000 },
  },

  {
    id: 'four_blessings',
    name: 'Four Blessings',
    description: 'Four Pungs/Kongs of Winds (all four) and any Pair.',
    constraints: {},
    scoring: { base: 2000 },
  },

  {
    id: 'unique_wonder',
    name: 'Unique Wonder',
    description: 'One each of 1s and 9s of each suit, one each of Winds and Dragons. Any one tile to be Paired.',
    constraints: { lastFromDiscard: true },
    scoring: { base: 2000 },
  },

  {
    id: 'royal_ruby',
    name: 'Royal Ruby',
    description: 'Pung of Red Dragons, three Pungs and a Pair of Red Bamboos (1,5,7,9).',
    constraints: {},
    scoring: { base: 2000 },
  },

  {
    id: 'lily_of_the_valley',
    name: 'Lily of the Valley',
    description: 'Pung of Green Dragons, Pung of White Dragons, two Pungs and a Pair of Green Bamboos (2,3,4,6,8).',
    constraints: {},
    scoring: { base: 2000 },
  },

  {
    id: 'red_lily',
    name: 'Red Lily',
    description: 'Pung of Red Dragons, Pung of White Dragons, two Pungs and a Pair of Red Bamboos (1,5,7,9).',
    constraints: {},
    scoring: { base: 2000 },
  },

  // ── PAGE 2 ────────────────────────────────────────────────────────────────

  {
    id: 'apple_blossom',
    name: 'Apple Blossom',
    description: 'Pung of White Dragon, Pair of Green Dragon and 3 Mixed Runs.',
    constraints: {},
    scoring: { base: 1000 },
  },

  {
    id: 'windy_chows',
    name: 'Windy Chows',
    description: 'A Run in each suit, one each of the Winds plus one Wind to be Paired. Limit if own Wind paired, else Half Limit.',
    constraints: {},
    scoring: { base: 500, ifOwnWindPaired: 1000 },
  },

  {
    id: 'red_lantern',
    name: 'Red Lantern',
    description: 'Pung of Red Dragons, Pung of own Wind, Run of 1 to 7 in one suit. One Run tile to be Paired.',
    constraints: {},
    scoring: { base: 1000 },
  },

  {
    id: 'mixed_blossom',
    name: 'Mixed Blossom',
    description: 'Pung of Red Dragon and Pair of Green Dragon (or vice-versa) with 3 Mixed Runs.',
    constraints: {},
    scoring: { base: 1000 },
  },

  {
    id: 'eternal_triangle',
    name: 'Eternal Triangle',
    description: 'One each of the Winds, one each of the Dragons, a Pair in each suit. One Honour tile must be Paired (doubled).',
    constraints: {},
    scoring: { base: 1000 },
  },

  {
    id: 'three_philosophers',
    name: 'Three Philosophers',
    description: 'One each of Dragons, a Pair of Winds and a Run in each suit. Limit if own Wind paired, else Half Limit.',
    constraints: { lastFromDiscard: true },
    scoring: { base: 500, ifOwnWindPaired: 1000 },
  },

  {
    id: 'mixed_pung',
    name: 'Mixed Pung',
    description: 'Four Pungs and a Pair in any or all three suits (Winds/Dragons allowed). All tiles from wall.',
    constraints: { allFromWall: true },
    scoring: { base: 1000 },
  },

  {
    id: 'roberts',
    name: 'Roberts',
    description: '1 Red Dragon and 1 Green Dragon (or a Pair of White Dragons) with 4 Mixed Runs. All tiles from wall.',
    constraints: { allFromWall: true },
    scoring: { base: 1000 },
  },

  // ── PAGE 3 ────────────────────────────────────────────────────────────────

  {
    id: 'gerties_garter',
    name: "Gertie's Garter",
    description: 'Run of 1 to 7 in exactly two suits (no pair, 14 tiles total).',
    constraints: { lastFromDiscard: true },
    scoring: { base: 1000 },
  },

  {
    id: 'sparrows_sanctuary',
    name: "Sparrows' Sanctuary",
    description: 'Two Pairs of 1 Bamboo (4 tiles) plus one Pair each of Green Bamboos 2, 3, 4, 6, 8 (10 tiles).',
    constraints: { lastFromDiscard: true },
    scoring: { base: 1000 },
  },

  {
    id: 'gretas_garden',
    name: "Greta's Garden",
    description: 'One of each Wind, one of each Dragon, and a Run of 1 to 7 in one suit (no pair, 14 tiles total).',
    constraints: { lastFromDiscard: true },
    scoring: { base: 1000 },
  },

  {
    id: 'buried_treasure_d',
    name: 'Buried Treasure-D',
    description: 'Four concealed (hidden) Pungs and a Pair. Any mix of suits, Winds and Dragons. All tiles from wall.',
    constraints: { allFromWall: true, concealedPungs: true },
    scoring: { base: 2000 },
  },

  {
    id: 'run_pung_pair',
    name: 'A Run, A Pung, A Pair',
    description: 'Run of 1 to 9, a Pung, and a Pair — all in one suit.',
    constraints: { lastFromDiscard: true },
    scoring: { base: 1000 },
  },

  {
    id: 'dragon_fly_1',
    name: 'Dragon Fly I',
    description: 'One each of the three Dragons, a Pung in each of the three suits, and a Pair of any suited tile. Limit if concealed, Half Limit if Punged.',
    constraints: {},
    scoring: { base: 500, ifConcealed: 1000 },
  },

  {
    id: 'all_pair_jade',
    name: 'All Pair Jade Hand',
    description: 'Seven Pairs using only Green Bamboos (2,3,4,6,8) and Green Dragons. Must include a Pair of Green Dragons and one Pair of each Green Bamboo; one pair is repeated.',
    constraints: { lastFromDiscard: true },
    scoring: { base: 1000 },
  },

  {
    id: 'buried_treasure',
    name: 'Buried Treasure',
    description: 'One suit and/or Winds and Dragons. Runs and Pungs may be used but all 14 tiles from wall. No Kongs.',
    constraints: { allFromWall: true, noKong: true },
    scoring: { base: 1000 },
  },

  // ── PAGE 4 ────────────────────────────────────────────────────────────────

  {
    id: 'all_winds_dragons',
    name: 'All Winds & Dragons',
    description: 'Four Pungs/Kongs and a Pair composed entirely of Winds and Dragons.',
    constraints: {},
    scoring: { base: 1000 },
  },

  {
    id: 'golden_staircase',
    name: 'Golden Staircase',
    description: 'Run of 1 to 9 in one suit, a Concealed Pung of Dragons/Winds, and a Pair of Winds/Dragons. Last tile from discard (not the Pung).',
    constraints: { lastFromDiscard: true, concealedPungs: true, noPung: true },
    scoring: { base: 1000 },
  },

  {
    id: 'all_pair_ruby_jade',
    name: 'All Pair Ruby Jade Hand',
    description: 'Seven Pairs. Must include Pair of Red Dragon, Pair of Green Dragon, Pair of a Red Bamboo (1,5,7,9) and Pair of a Green Bamboo (2,3,4,6,8). Remaining 3 pairs from bamboos or dragons.',
    constraints: {},
    scoring: { base: 1000 },
  },

  {
    id: 'ringlet',
    name: 'Ringlet',
    description: 'Any Pung, one Run, one Mixed Run, one Crochet (same number all 3 suits) and one Knit Pair (same number 2 suits). All tiles from wall.',
    constraints: { allFromWall: true },
    scoring: { base: 1000 },
  },

  {
    id: 'windy_nines',
    name: 'Windy Nines',
    description: 'Pungs/Kongs of 9s in all three suits, one each of the Winds plus any one Wind Paired. Limit if concealed, Half Limit if Punged.',
    constraints: {},
    scoring: { base: 500, ifConcealed: 1000 },
  },

  {
    id: 'all_pair_hand',
    name: 'All Pair Hand',
    description: 'Seven Pairs in one numbered suit, with Winds and/or Dragons. Last tile from discard.',
    constraints: { lastFromDiscard: true },
    scoring: { base: 500 },
  },

  {
    id: 'ordinary_suit_hand',
    name: 'Ordinary Suit Hand',
    description: 'Four Pungs/Kongs in one suit only, with Winds/Dragons allowed, one optional Run and a Pair.',
    constraints: {},
    scoring: { base: 1000 },
  },

  {
    id: 'windy_ones',
    name: 'Windy Ones',
    description: 'Pungs of 1s in all three suits, one each of the Winds plus any one Wind Paired. Limit if concealed, Half Limit if Punged.',
    constraints: {},
    scoring: { base: 500, ifConcealed: 1000 },
  },

  // ── PAGE 5 ────────────────────────────────────────────────────────────────

  {
    id: 'dirty_pairs',
    name: 'Dirty Pairs',
    description: 'Any seven pairs.',
    constraints: {},
    scoring: { base: 500 },
  },

  {
    id: 'willingdon_club',
    name: 'Willingdon Club Hand',
    description: 'One each of Green, Red, White Dragon; one each of N,E,W,S Wind; 8 Characters; 1 Bamboo; 2 Bamboo; two 1 Circles; one 9 Circle; one 7 Circle. Fully concealed.',
    constraints: { allFromWall: true },
    scoring: { base: 2000 },
  },

  {
    id: 'bomb_shell',
    name: 'Bomb Shell',
    description: '3 Runs in 3 suits, one each of the Dragons and a Pair of Winds. Last tile from discard.',
    constraints: { lastFromDiscard: true },
    scoring: { base: 500 },
  },

  {
    id: 'little_robert',
    name: 'Little Robert',
    description: 'Three Runs, a Pung and a Pair in one suit only. If Pair is own Wind: last tile may be from discard. Otherwise all tiles from wall.',
    constraints: { littleRobert: true },
    scoring: { base: 500 },
  },

  {
    id: 'triple_knitting',
    name: 'Triple Knitting (Crochet)',
    description: 'Four Crochets (same number, all 3 suits) and a Knit Pair (same number, 2 suits). Last tile from discard.',
    constraints: { lastFromDiscard: true },
    scoring: { base: 500 },
  },

  {
    id: 'little_bastard',
    name: 'Little Bastard',
    description: 'A Run in each suit, one Mixed Run and a Pair of 1s or 9s only. Last tile from discard.',
    constraints: { lastFromDiscard: true },
    scoring: { base: 500 },
  },

  {
    id: 'silly_bee',
    name: 'Silly Bee',
    description: 'A Run in each suit, one Mixed Run and any Pair — except 1s or 9s.',
    constraints: {},
    scoring: { base: 1000 },
  },

  {
    id: 'western_command',
    name: 'Western Command',
    description: 'Any three Pungs, one Run and any Pair.',
    constraints: {},
    scoring: { base: 1000 },
  },

  // ── PAGE 6 ────────────────────────────────────────────────────────────────
  // Joker Hand excluded per game rules.

  {
    id: 'all_honour_hand',
    name: 'All Honour Hand',
    description: 'Four Pungs and a Pair of Ones, Nines, Winds and/or Dragons. Numbered tiles must all be from one suit.',
    constraints: {},
    scoring: { base: 1000 },
  },

  {
    id: 'heads_tails',
    name: 'Heads & Tails',
    description: 'Four Pungs of Ones and Nines (any mix of suits) and a Pair of any Wind.',
    constraints: {},
    scoring: { base: 1000 },
  },

  {
    id: 'purity_hand',
    name: 'Purity Hand',
    description: 'Four Pungs and a Pair in one numbered suit only.',
    constraints: {},
    scoring: { base: 1000 },
  },

  {
    id: 'all_pair_major',
    name: 'All Pair Major Hand',
    description: 'Seven Pairs of Majors only (1s, 9s, Winds, Dragons). Last tile from discard.',
    constraints: { lastFromDiscard: true },
    scoring: { base: 1000 },
  },

  {
    id: 'chinese_odds',
    name: 'Chinese Odds',
    description: 'One suit only. Four Pungs and a Pair of odd-numbered tiles (1, 3, 5, 7, 9).',
    constraints: {},
    scoring: { base: 1000 },
  },

  {
    id: 'windy_dragons',
    name: 'Windy Dragons',
    description: 'Two Pungs of Dragons and one Pair of each of the four Winds. Dragon Pungs may be claimed; Wind Pairs must come from wall.',
    constraints: { pungableTileKeys: ['dragon-green', 'dragon-red', 'dragon-white'] },
    scoring: { base: 1000 },
  },

  {
    id: 'gates_of_heaven',
    name: 'Gates of Heaven',
    description: 'One suit only. Pung of 1s, Pung of 9s, Run from 2 to 8, and a Pair of any Run tile (2–8).',
    constraints: {},
    scoring: { base: 1000 },
  },

  // ── PAGE 7 ────────────────────────────────────────────────────────────────

  {
    id: 'hovering_angels',
    name: 'Hovering Angels',
    description: 'Pung of own Wind or Wind of the round (South), Pair of any Dragon and a Run in each suit.',
    constraints: {},
    scoring: { base: 1000 },
  },

  {
    id: 'windy_wonders',
    name: 'Windy Wonders',
    description: 'A Pung of one Wind and a Pair of another Wind with 3 Mixed Runs.',
    constraints: {},
    scoring: { base: 1000 },
  },

  {
    id: 'knitting',
    name: 'Knitting',
    description: 'Seven knit pairs in exactly two numbered suits. All seven knits must use the same two suits. Last tile from discard.',
    constraints: { lastFromDiscard: true },
    scoring: { base: 500 },
  },

  {
    id: 'dragon_fly_2',
    name: 'Dragon Fly II',
    description: 'A Pung of one Dragon and one each of the other two Dragons with 3 Mixed Runs.',
    constraints: {},
    scoring: { base: 1000 },
  },

  {
    id: 'seventh_heaven',
    name: 'Seventh Heaven',
    description: 'Run of 1 to 7 in one suit, one each of all four Winds and all three Dragons (no pair, 14 tiles total).',
    constraints: {},
    scoring: { base: 1000 },
  },

  {
    id: 'windy_chee',
    name: 'Windy Chee',
    description: 'All four Winds plus one Wind Paired (own Wind or Wind of round = South), and a Run in each suit.',
    constraints: {},
    scoring: { base: 1000 },
  },

  {
    id: 'three_scholars',
    name: 'Three Scholars',
    description: '3 Pungs/Kongs of all three Dragons, plus one Pung/Run and a Pair of any suit or Wind.',
    constraints: {},
    scoring: { base: 1000 },
  },

  {
    id: 'wriggly_snake',
    name: 'Wriggly Snake',
    description: 'One suit only. Run of 1 to 9, one each of the four Winds, and any one tile Paired. Last tile from discard.',
    constraints: { lastFromDiscard: true },
    scoring: { base: 1000 },
  },

];

// ── HELPERS ───────────────────────────────────────────────────────────────────

function isSelectableSouthCard(card) {
  return (card && card.scoring && card.scoring.base) !== 2000;
}

/**
 * Deal 3 unique random cards to each of the given player seats.
 * No two players receive the same card.
 * Returns { east: [card, card, card], south: [...], west: [...], north: [...] }
 */
function dealSouthCards(seats) {
  const shuffled = SOUTH_CARDS.filter(isSelectableSouthCard).sort(() => Math.random() - 0.5);
  const result = {};
  let idx = 0;
  for (const seat of seats) {
    result[seat] = [shuffled[idx++], shuffled[idx++], shuffled[idx++]];
  }
  return result;
}

// ── EXPORTS ───────────────────────────────────────────────────────────────────

if (typeof module !== 'undefined') {
  module.exports = { SOUTH_CARDS, dealSouthCards, isSelectableSouthCard };
}
