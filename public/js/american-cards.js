// ═══════════════════════════════════════════════════════
// AMERICAN MAHJONG — 2026 CARD DEFINITIONS
// ═══════════════════════════════════════════════════════
//
// This file stores the American card one section at a time as we confirm it.
// Card colors are suit variables, not fixed tile suits:
//   same variable = same numbered suit
//   different variables = different numbered suits
//
// Jokers are allowed only in groups of 3+ tiles: pungs, kongs, quints,
// sextets, etc. Jokers are not allowed in singles or pairs.

'use strict';

const AMERICAN_CARD_YEAR = 2026;

const AMERICAN_MATCHING_DRAGONS = {
  char: 'red-dragon',
  bam: 'green-dragon',
  circ: 'white-dragon',
};

const AMERICAN_OPPOSITE_DRAGONS = {
  char: ['green-dragon', 'white-dragon'],
  bam: ['red-dragon', 'white-dragon'],
  circ: ['red-dragon', 'green-dragon'],
};

const AMERICAN_CARDS = [
  {
    id: '2026_1',
    section: '2026',
    pattern: '222 000 2222 6666',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 2 suits. Pung of 2s is one suit; kong of 2s and kong of 6s are the other suit. White dragons are zeroes.',
    groups: [
      { type: 'pung', tile: '2', suit: 'A', jokersAllowed: true },
      { type: 'pung', tile: 'white-dragon', role: 'zero', jokersAllowed: true },
      { type: 'kong', tile: '2', suit: 'B', jokersAllowed: true },
      { type: 'kong', tile: '6', suit: 'B', jokersAllowed: true },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
    ],
  },

  {
    id: '2026_2',
    section: '2026',
    pattern: '2026 DDD 2222 DDD',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 2 suits with matching dragons. Kong may be 2 or 6.',
    groups: [
      { type: 'singles', tiles: ['2', 'white-dragon', '2', '6'], suit: 'A', jokersAllowed: false },
      { type: 'pung', tile: 'matching-dragon', matchesSuit: 'A', jokersAllowed: true },
      { type: 'kong', tileOptions: ['2', '6'], suit: 'B', jokersAllowed: true },
      { type: 'pung', tile: 'matching-dragon', matchesSuit: 'B', jokersAllowed: true },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
    ],
  },

  {
    id: '2026_3',
    section: '2026',
    pattern: 'FFF 2026 222 6666',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 3 suits.',
    groups: [
      { type: 'pung', tile: 'flower', jokersAllowed: true },
      { type: 'singles', tiles: ['2', 'white-dragon', '2', '6'], suit: 'A', jokersAllowed: false },
      { type: 'pung', tile: '2', suit: 'B', jokersAllowed: true },
      { type: 'kong', tile: '6', suit: 'C', jokersAllowed: true },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
      ['A', '!=', 'C'],
      ['B', '!=', 'C'],
    ],
  },

  {
    id: '2026_4',
    section: '2026',
    pattern: '22 00 222 666 NEWS',
    exposure: 'exposed',
    points: 30,
    notes: 'Any 2 suits.',
    groups: [
      { type: 'pair', tile: '2', suit: 'A', jokersAllowed: false },
      { type: 'pair', tile: 'white-dragon', role: 'zero', jokersAllowed: false },
      { type: 'pung', tile: '2', suit: 'B', jokersAllowed: true },
      { type: 'pung', tile: '6', suit: 'B', jokersAllowed: true },
      { type: 'singles', tiles: ['N', 'E', 'W', 'S'], jokersAllowed: false },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
    ],
  },

  {
    id: '2468_1',
    section: '2468',
    pattern: '222 444 6666 8888',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 1 or 2 suits.',
    variants: [
      {
        name: 'one_suit',
        groups: [
          { type: 'pung', tile: '2', suit: 'A', jokersAllowed: true },
          { type: 'pung', tile: '4', suit: 'A', jokersAllowed: true },
          { type: 'kong', tile: '6', suit: 'A', jokersAllowed: true },
          { type: 'kong', tile: '8', suit: 'A', jokersAllowed: true },
        ],
      },
      {
        name: 'two_suits',
        groups: [
          { type: 'pung', tile: '2', suit: 'A', jokersAllowed: true },
          { type: 'pung', tile: '4', suit: 'A', jokersAllowed: true },
          { type: 'kong', tile: '6', suit: 'B', jokersAllowed: true },
          { type: 'kong', tile: '8', suit: 'B', jokersAllowed: true },
        ],
        suitConstraints: [
          ['A', '!=', 'B'],
        ],
      },
    ],
  },

  {
    id: '2468_2',
    section: '2468',
    pattern: 'FF 2222 44 66 8888',
    exposure: 'exposed',
    points: 30,
    notes: 'Any 2 suits.',
    groups: [
      { type: 'pair', tile: 'flower', jokersAllowed: false },
      { type: 'kong', tile: '2', suit: 'A', jokersAllowed: true },
      { type: 'pair', tile: '4', suit: 'B', jokersAllowed: false },
      { type: 'pair', tile: '6', suit: 'B', jokersAllowed: false },
      { type: 'kong', tile: '8', suit: 'A', jokersAllowed: true },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
    ],
  },

  {
    id: '2468_3',
    section: '2468',
    pattern: 'EE 22 444 666 88 WWW',
    exposure: 'exposed',
    points: 30,
    notes: 'Any 1 suit. East and West only.',
    groups: [
      { type: 'pair', tile: 'wind-E', jokersAllowed: false },
      { type: 'pair', tile: '2', suit: 'A', jokersAllowed: false },
      { type: 'pung', tile: '4', suit: 'A', jokersAllowed: true },
      { type: 'pung', tile: '6', suit: 'A', jokersAllowed: true },
      { type: 'pair', tile: '8', suit: 'A', jokersAllowed: false },
      { type: 'pung', tile: 'wind-W', jokersAllowed: true },
    ],
  },

  {
    id: '2468_4',
    section: '2468',
    pattern: '2222 DDD 8888 DDD',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 2 suits with matching dragons. These numbers only.',
    groups: [
      { type: 'kong', tile: '2', suit: 'A', jokersAllowed: true },
      { type: 'pung', tile: 'matching-dragon', matchesSuit: 'A', jokersAllowed: true },
      { type: 'kong', tile: '8', suit: 'B', jokersAllowed: true },
      { type: 'pung', tile: 'matching-dragon', matchesSuit: 'B', jokersAllowed: true },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
    ],
  },

  {
    id: '2468_5',
    section: '2468',
    pattern: 'FFF 22 44 666 8888',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 1 suit.',
    groups: [
      { type: 'pung', tile: 'flower', jokersAllowed: true },
      { type: 'pair', tile: '2', suit: 'A', jokersAllowed: false },
      { type: 'pair', tile: '4', suit: 'A', jokersAllowed: false },
      { type: 'pung', tile: '6', suit: 'A', jokersAllowed: true },
      { type: 'kong', tile: '8', suit: 'A', jokersAllowed: true },
    ],
  },

  {
    id: '2468_6',
    section: '2468',
    pattern: '2468 2222 D 2222 D',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 3 suits. Like kongs may be 2, 4, 6, or 8 with matching dragons.',
    groups: [
      { type: 'singles', tiles: ['2', '4', '6', '8'], suit: 'A', jokersAllowed: false },
      { type: 'kong', tileVariable: 'N', tileOptions: ['2', '4', '6', '8'], suit: 'B', jokersAllowed: true },
      { type: 'single', tile: 'matching-dragon', matchesSuit: 'B', jokersAllowed: false },
      { type: 'kong', tileVariable: 'N', tileOptions: ['2', '4', '6', '8'], suit: 'C', jokersAllowed: true },
      { type: 'single', tile: 'matching-dragon', matchesSuit: 'C', jokersAllowed: false },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
      ['A', '!=', 'C'],
      ['B', '!=', 'C'],
    ],
  },

  {
    id: '2468_7',
    section: '2468',
    pattern: 'FFF 2468 FFF 2222',
    exposure: 'exposed',
    points: 30,
    notes: 'Any 2 suits. Kong may be 2, 4, 6, or 8.',
    groups: [
      { type: 'pung', tile: 'flower', jokersAllowed: true },
      { type: 'singles', tiles: ['2', '4', '6', '8'], suit: 'A', jokersAllowed: false },
      { type: 'pung', tile: 'flower', jokersAllowed: true },
      { type: 'kong', tileVariable: 'N', tileOptions: ['2', '4', '6', '8'], suit: 'B', jokersAllowed: true },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
    ],
  },

  {
    id: '2468_8',
    section: '2468',
    pattern: 'FF 246 888 246 888',
    exposure: 'concealed',
    points: 30,
    notes: 'Any 2 suits.',
    groups: [
      { type: 'pair', tile: 'flower', jokersAllowed: false },
      { type: 'singles', tiles: ['2', '4', '6'], suit: 'A', jokersAllowed: false },
      { type: 'pung', tile: '8', suit: 'A', jokersAllowed: true },
      { type: 'singles', tiles: ['2', '4', '6'], suit: 'B', jokersAllowed: false },
      { type: 'pung', tile: '8', suit: 'B', jokersAllowed: true },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
    ],
  },

  {
    id: 'any_like_numbers_1',
    section: 'ANY LIKE NUMBERS',
    pattern: '1111 FFFFFF 1111',
    exposure: 'exposed',
    points: 30,
    notes: 'Any 2 suits. Printed 1s represent any like number.',
    groups: [
      { type: 'kong', tileVariable: 'N', tileOptions: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], suit: 'A', jokersAllowed: true },
      { type: 'sextet', tile: 'flower', jokersAllowed: true },
      { type: 'kong', tileVariable: 'N', tileOptions: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], suit: 'B', jokersAllowed: true },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
    ],
  },

  {
    id: 'any_like_numbers_2',
    section: 'ANY LIKE NUMBERS',
    pattern: '1111 D 111 D 1111 D',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 3 suits with matching dragons. Printed 1s represent any like number.',
    groups: [
      { type: 'kong', tileVariable: 'N', tileOptions: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], suit: 'A', jokersAllowed: true },
      { type: 'single', tile: 'matching-dragon', matchesSuit: 'A', jokersAllowed: false },
      { type: 'pung', tileVariable: 'N', tileOptions: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], suit: 'B', jokersAllowed: true },
      { type: 'single', tile: 'matching-dragon', matchesSuit: 'B', jokersAllowed: false },
      { type: 'kong', tileVariable: 'N', tileOptions: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], suit: 'C', jokersAllowed: true },
      { type: 'single', tile: 'matching-dragon', matchesSuit: 'C', jokersAllowed: false },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
      ['A', '!=', 'C'],
      ['B', '!=', 'C'],
    ],
  },

  {
    id: 'any_like_numbers_3',
    section: 'ANY LIKE NUMBERS',
    pattern: 'FF 1111 11 1111 DD',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 3 suits with any dragon. Printed 1s represent any like number.',
    groups: [
      { type: 'pair', tile: 'flower', jokersAllowed: false },
      { type: 'kong', tileVariable: 'N', tileOptions: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], suit: 'A', jokersAllowed: true },
      { type: 'pair', tileVariable: 'N', tileOptions: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], suit: 'B', jokersAllowed: false },
      { type: 'kong', tileVariable: 'N', tileOptions: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], suit: 'C', jokersAllowed: true },
      { type: 'pair', tile: 'any-dragon', jokersAllowed: false },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
      ['A', '!=', 'C'],
      ['B', '!=', 'C'],
    ],
  },

  {
    id: 'quints_1',
    section: 'QUINTS',
    pattern: '11111 1111 11111',
    exposure: 'exposed',
    points: 40,
    notes: 'Any 3 suits, any like numbers.',
    groups: [
      { type: 'quint', tileVariable: 'N', tileOptions: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], suit: 'A', jokersAllowed: true },
      { type: 'kong', tileVariable: 'N', tileOptions: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], suit: 'B', jokersAllowed: true },
      { type: 'quint', tileVariable: 'N', tileOptions: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], suit: 'C', jokersAllowed: true },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
      ['A', '!=', 'C'],
      ['B', '!=', 'C'],
    ],
  },

  {
    id: 'quints_2',
    section: 'QUINTS',
    pattern: 'FF 11111 22 33333',
    exposure: 'exposed',
    points: 45,
    notes: 'Any 1 suit, any 3 consecutive numbers.',
    groups: [
      { type: 'pair', tile: 'flower', jokersAllowed: false },
      { type: 'quint', tileVariable: 'N', sequenceRole: 'first', suit: 'A', jokersAllowed: true },
      { type: 'pair', tileVariable: 'N+1', sequenceRole: 'middle', suit: 'A', jokersAllowed: false },
      { type: 'quint', tileVariable: 'N+2', sequenceRole: 'last', suit: 'A', jokersAllowed: true },
    ],
    sequenceConstraints: [
      { variables: ['N', 'N+1', 'N+2'], type: 'consecutive', min: 1, max: 9 },
    ],
  },

  {
    id: 'quints_3',
    section: 'QUINTS',
    pattern: '11111 44444 DDDD',
    exposure: 'exposed',
    points: 40,
    notes: 'Any 2 numbers in any 1 suit with opposite dragon.',
    groups: [
      { type: 'quint', tileVariable: 'N', tileOptions: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], suit: 'A', jokersAllowed: true },
      { type: 'quint', tileVariable: 'M', tileOptions: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], suit: 'A', jokersAllowed: true },
      { type: 'kong', tile: 'opposite-dragon', oppositeOfSuit: 'A', jokersAllowed: true },
    ],
    variableConstraints: [
      ['N', '!=', 'M'],
    ],
  },

  {
    id: 'consecutive_run_1',
    section: 'CONSECUTIVE RUN',
    pattern: '11 222 33 444 5555 -or- 55 666 77 888 9999',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 1 suit. These numbers only.',
    variants: [
      {
        name: 'low',
        groups: [
          { type: 'pair', tile: '1', suit: 'A', jokersAllowed: false },
          { type: 'pung', tile: '2', suit: 'A', jokersAllowed: true },
          { type: 'pair', tile: '3', suit: 'A', jokersAllowed: false },
          { type: 'pung', tile: '4', suit: 'A', jokersAllowed: true },
          { type: 'kong', tile: '5', suit: 'A', jokersAllowed: true },
        ],
      },
      {
        name: 'high',
        groups: [
          { type: 'pair', tile: '5', suit: 'A', jokersAllowed: false },
          { type: 'pung', tile: '6', suit: 'A', jokersAllowed: true },
          { type: 'pair', tile: '7', suit: 'A', jokersAllowed: false },
          { type: 'pung', tile: '8', suit: 'A', jokersAllowed: true },
          { type: 'kong', tile: '9', suit: 'A', jokersAllowed: true },
        ],
      },
    ],
  },

  {
    id: 'consecutive_run_2',
    section: 'CONSECUTIVE RUN',
    pattern: 'FFF 1111 234 5555',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 1 or 2 suits, any 5 consecutive numbers.',
    variants: [
      {
        name: 'one_suit',
        groups: [
          { type: 'pung', tile: 'flower', jokersAllowed: true },
          { type: 'kong', tileVariable: 'N', sequenceRole: 'first', suit: 'A', jokersAllowed: true },
          { type: 'singles', tileVariables: ['N+1', 'N+2', 'N+3'], suit: 'A', jokersAllowed: false },
          { type: 'kong', tileVariable: 'N+4', sequenceRole: 'last', suit: 'A', jokersAllowed: true },
        ],
      },
      {
        name: 'two_suits',
        groups: [
          { type: 'pung', tile: 'flower', jokersAllowed: true },
          { type: 'kong', tileVariable: 'N', sequenceRole: 'first', suit: 'A', jokersAllowed: true },
          { type: 'singles', tileVariables: ['N+1', 'N+2', 'N+3'], suit: 'B', jokersAllowed: false },
          { type: 'kong', tileVariable: 'N+4', sequenceRole: 'last', suit: 'A', jokersAllowed: true },
        ],
        suitConstraints: [
          ['A', '!=', 'B'],
        ],
      },
    ],
    sequenceConstraints: [
      { variables: ['N', 'N+1', 'N+2', 'N+3', 'N+4'], type: 'consecutive', min: 1, max: 9 },
    ],
  },

  {
    id: 'consecutive_run_3',
    section: 'CONSECUTIVE RUN',
    pattern: '11 22 111 222 3333',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 3 suits, any 3 consecutive numbers.',
    groups: [
      { type: 'pair', tileVariable: 'N', sequenceRole: 'first', suit: 'A', jokersAllowed: false },
      { type: 'pair', tileVariable: 'N+1', sequenceRole: 'middle', suit: 'A', jokersAllowed: false },
      { type: 'pung', tileVariable: 'N', sequenceRole: 'first', suit: 'B', jokersAllowed: true },
      { type: 'pung', tileVariable: 'N+1', sequenceRole: 'middle', suit: 'B', jokersAllowed: true },
      { type: 'kong', tileVariable: 'N+2', sequenceRole: 'last', suit: 'C', jokersAllowed: true },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
      ['A', '!=', 'C'],
      ['B', '!=', 'C'],
    ],
    sequenceConstraints: [
      { variables: ['N', 'N+1', 'N+2'], type: 'consecutive', min: 1, max: 9 },
    ],
  },

  {
    id: 'consecutive_run_4',
    section: 'CONSECUTIVE RUN',
    pattern: '111 222 3333 4444',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 1 or 2 suits, any 4 consecutive numbers.',
    variants: [
      {
        name: 'one_suit',
        groups: [
          { type: 'pung', tileVariable: 'N', sequenceRole: 'first', suit: 'A', jokersAllowed: true },
          { type: 'pung', tileVariable: 'N+1', suit: 'A', jokersAllowed: true },
          { type: 'kong', tileVariable: 'N+2', suit: 'A', jokersAllowed: true },
          { type: 'kong', tileVariable: 'N+3', sequenceRole: 'last', suit: 'A', jokersAllowed: true },
        ],
      },
      {
        name: 'two_suits',
        groups: [
          { type: 'pung', tileVariable: 'N', sequenceRole: 'first', suit: 'A', jokersAllowed: true },
          { type: 'pung', tileVariable: 'N+1', suit: 'A', jokersAllowed: true },
          { type: 'kong', tileVariable: 'N+2', suit: 'B', jokersAllowed: true },
          { type: 'kong', tileVariable: 'N+3', sequenceRole: 'last', suit: 'B', jokersAllowed: true },
        ],
        suitConstraints: [
          ['A', '!=', 'B'],
        ],
      },
    ],
    sequenceConstraints: [
      { variables: ['N', 'N+1', 'N+2', 'N+3'], type: 'consecutive', min: 1, max: 9 },
    ],
  },

  {
    id: 'consecutive_run_5',
    section: 'CONSECUTIVE RUN',
    pattern: 'FFF 11 22 333 DDDD',
    exposure: 'exposed',
    points: 25,
    notes: '1 or 2 suits, any run. Dragons match the middle number.',
    variants: [
      {
        name: 'one_suit',
        groups: [
          { type: 'pung', tile: 'flower', jokersAllowed: true },
          { type: 'pair', tileVariable: 'N', sequenceRole: 'first', suit: 'A', jokersAllowed: false },
          { type: 'pair', tileVariable: 'N+1', sequenceRole: 'middle', suit: 'A', jokersAllowed: false },
          { type: 'pung', tileVariable: 'N+2', sequenceRole: 'last', suit: 'A', jokersAllowed: true },
          { type: 'kong', tile: 'matching-dragon', matchesSuit: 'A', jokersAllowed: true },
        ],
      },
      {
        name: 'two_suits',
        groups: [
          { type: 'pung', tile: 'flower', jokersAllowed: true },
          { type: 'pair', tileVariable: 'N', sequenceRole: 'first', suit: 'A', jokersAllowed: false },
          { type: 'pair', tileVariable: 'N+1', sequenceRole: 'middle', suit: 'B', jokersAllowed: false },
          { type: 'pung', tileVariable: 'N+2', sequenceRole: 'last', suit: 'A', jokersAllowed: true },
          { type: 'kong', tile: 'matching-dragon', matchesSuit: 'B', jokersAllowed: true },
        ],
        suitConstraints: [
          ['A', '!=', 'B'],
        ],
      },
    ],
    sequenceConstraints: [
      { variables: ['N', 'N+1', 'N+2'], type: 'consecutive', min: 1, max: 9 },
    ],
  },

  {
    id: 'consecutive_run_6',
    section: 'CONSECUTIVE RUN',
    pattern: '1111 FFFFFF 2222',
    exposure: 'exposed',
    points: 30,
    notes: 'Any 1 suit, any 2 consecutive numbers.',
    groups: [
      { type: 'kong', tileVariable: 'N', sequenceRole: 'first', suit: 'A', jokersAllowed: true },
      { type: 'sextet', tile: 'flower', jokersAllowed: true },
      { type: 'kong', tileVariable: 'N+1', sequenceRole: 'last', suit: 'A', jokersAllowed: true },
    ],
    sequenceConstraints: [
      { variables: ['N', 'N+1'], type: 'consecutive', min: 1, max: 9 },
    ],
  },

  {
    id: 'consecutive_run_7',
    section: 'CONSECUTIVE RUN',
    pattern: 'FF 1111 2222 3333',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 1 or 3 suits, any 3 consecutive numbers.',
    variants: [
      {
        name: 'one_suit',
        groups: [
          { type: 'pair', tile: 'flower', jokersAllowed: false },
          { type: 'kong', tileVariable: 'N', sequenceRole: 'first', suit: 'A', jokersAllowed: true },
          { type: 'kong', tileVariable: 'N+1', suit: 'A', jokersAllowed: true },
          { type: 'kong', tileVariable: 'N+2', sequenceRole: 'last', suit: 'A', jokersAllowed: true },
        ],
      },
      {
        name: 'three_suits',
        groups: [
          { type: 'pair', tile: 'flower', jokersAllowed: false },
          { type: 'kong', tileVariable: 'N', sequenceRole: 'first', suit: 'A', jokersAllowed: true },
          { type: 'kong', tileVariable: 'N+1', suit: 'B', jokersAllowed: true },
          { type: 'kong', tileVariable: 'N+2', sequenceRole: 'last', suit: 'C', jokersAllowed: true },
        ],
        suitConstraints: [
          ['A', '!=', 'B'],
          ['A', '!=', 'C'],
          ['B', '!=', 'C'],
        ],
      },
    ],
    sequenceConstraints: [
      { variables: ['N', 'N+1', 'N+2'], type: 'consecutive', min: 1, max: 9 },
    ],
  },

  {
    id: 'consecutive_run_8',
    section: 'CONSECUTIVE RUN',
    pattern: '1 22 333 1 22 333 44',
    exposure: 'concealed',
    points: 35,
    notes: 'Any 3 suits, any 4 consecutive numbers.',
    groups: [
      { type: 'single', tileVariable: 'N', sequenceRole: 'first', suit: 'A', jokersAllowed: false },
      { type: 'pair', tileVariable: 'N+1', suit: 'A', jokersAllowed: false },
      { type: 'pung', tileVariable: 'N+2', suit: 'A', jokersAllowed: true },
      { type: 'single', tileVariable: 'N', sequenceRole: 'first', suit: 'B', jokersAllowed: false },
      { type: 'pair', tileVariable: 'N+1', suit: 'B', jokersAllowed: false },
      { type: 'pung', tileVariable: 'N+2', suit: 'B', jokersAllowed: true },
      { type: 'pair', tileVariable: 'N+3', sequenceRole: 'last', suit: 'C', jokersAllowed: false },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
      ['A', '!=', 'C'],
      ['B', '!=', 'C'],
    ],
    sequenceConstraints: [
      { variables: ['N', 'N+1', 'N+2', 'N+3'], type: 'consecutive', min: 1, max: 9 },
    ],
  },

  {
    id: '13579_1',
    section: '13579',
    pattern: '11 333 55 777 9999',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 1 or 3 suits.',
    variants: [
      {
        name: 'one_suit',
        groups: [
          { type: 'pair', tile: '1', suit: 'A', jokersAllowed: false },
          { type: 'pung', tile: '3', suit: 'A', jokersAllowed: true },
          { type: 'pair', tile: '5', suit: 'A', jokersAllowed: false },
          { type: 'pung', tile: '7', suit: 'A', jokersAllowed: true },
          { type: 'kong', tile: '9', suit: 'A', jokersAllowed: true },
        ],
      },
      {
        name: 'three_suits',
        groups: [
          { type: 'pair', tile: '1', suit: 'A', jokersAllowed: false },
          { type: 'pung', tile: '3', suit: 'A', jokersAllowed: true },
          { type: 'pair', tile: '5', suit: 'B', jokersAllowed: false },
          { type: 'pung', tile: '7', suit: 'B', jokersAllowed: true },
          { type: 'kong', tile: '9', suit: 'C', jokersAllowed: true },
        ],
        suitConstraints: [
          ['A', '!=', 'B'],
          ['A', '!=', 'C'],
          ['B', '!=', 'C'],
        ],
      },
    ],
  },

  {
    id: '13579_2',
    section: '13579',
    pattern: '111 333 3333 5555 -or- 555 777 7777 9999',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 2 suits.',
    variants: [
      {
        name: 'low',
        groups: [
          { type: 'pung', tile: '1', suit: 'A', jokersAllowed: true },
          { type: 'pung', tile: '3', suit: 'A', jokersAllowed: true },
          { type: 'kong', tile: '3', suit: 'B', jokersAllowed: true },
          { type: 'kong', tile: '5', suit: 'B', jokersAllowed: true },
        ],
        suitConstraints: [
          ['A', '!=', 'B'],
        ],
      },
      {
        name: 'high',
        groups: [
          { type: 'pung', tile: '5', suit: 'A', jokersAllowed: true },
          { type: 'pung', tile: '7', suit: 'A', jokersAllowed: true },
          { type: 'kong', tile: '7', suit: 'B', jokersAllowed: true },
          { type: 'kong', tile: '9', suit: 'B', jokersAllowed: true },
        ],
        suitConstraints: [
          ['A', '!=', 'B'],
        ],
      },
    ],
  },

  {
    id: '13579_3',
    section: '13579',
    pattern: 'NN 1111 33 5555 SS -or- NN 5555 77 9999 SS',
    exposure: 'exposed',
    points: 30,
    notes: 'Any 1 suit. North and South only.',
    variants: [
      {
        name: 'low',
        groups: [
          { type: 'pair', tile: 'wind-N', jokersAllowed: false },
          { type: 'kong', tile: '1', suit: 'A', jokersAllowed: true },
          { type: 'pair', tile: '3', suit: 'A', jokersAllowed: false },
          { type: 'kong', tile: '5', suit: 'A', jokersAllowed: true },
          { type: 'pair', tile: 'wind-S', jokersAllowed: false },
        ],
      },
      {
        name: 'high',
        groups: [
          { type: 'pair', tile: 'wind-N', jokersAllowed: false },
          { type: 'kong', tile: '5', suit: 'A', jokersAllowed: true },
          { type: 'pair', tile: '7', suit: 'A', jokersAllowed: false },
          { type: 'kong', tile: '9', suit: 'A', jokersAllowed: true },
          { type: 'pair', tile: 'wind-S', jokersAllowed: false },
        ],
      },
    ],
  },

  {
    id: '13579_4',
    section: '13579',
    pattern: '11 3579 1111 1111',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 3 suits. Pair any odd number; kongs match pair; singles are the remaining odd numbers.',
    groups: [
      { type: 'pair', tileVariable: 'N', tileOptions: ['1', '3', '5', '7', '9'], suit: 'A', jokersAllowed: false },
      { type: 'singles', tileSet: 'odd-except-N', tilesFrom: ['1', '3', '5', '7', '9'], excludeVariable: 'N', suit: 'A', jokersAllowed: false },
      { type: 'kong', tileVariable: 'N', suit: 'B', jokersAllowed: true },
      { type: 'kong', tileVariable: 'N', suit: 'C', jokersAllowed: true },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
      ['A', '!=', 'C'],
      ['B', '!=', 'C'],
    ],
  },

  {
    id: '13579_5',
    section: '13579',
    pattern: 'FFF 11 33 555 DDDD -or- FFF 55 77 999 DDDD',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 1 suit with matching dragon.',
    variants: [
      {
        name: 'low',
        groups: [
          { type: 'pung', tile: 'flower', jokersAllowed: true },
          { type: 'pair', tile: '1', suit: 'A', jokersAllowed: false },
          { type: 'pair', tile: '3', suit: 'A', jokersAllowed: false },
          { type: 'pung', tile: '5', suit: 'A', jokersAllowed: true },
          { type: 'kong', tile: 'matching-dragon', matchesSuit: 'A', jokersAllowed: true },
        ],
      },
      {
        name: 'high',
        groups: [
          { type: 'pung', tile: 'flower', jokersAllowed: true },
          { type: 'pair', tile: '5', suit: 'A', jokersAllowed: false },
          { type: 'pair', tile: '7', suit: 'A', jokersAllowed: false },
          { type: 'pung', tile: '9', suit: 'A', jokersAllowed: true },
          { type: 'kong', tile: 'matching-dragon', matchesSuit: 'A', jokersAllowed: true },
        ],
      },
    ],
  },

  {
    id: '13579_6',
    section: '13579',
    pattern: '11 33 111 333 5555 -or- 55 77 555 777 9999',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 3 suits.',
    variants: [
      {
        name: 'low',
        groups: [
          { type: 'pair', tile: '1', suit: 'A', jokersAllowed: false },
          { type: 'pair', tile: '3', suit: 'A', jokersAllowed: false },
          { type: 'pung', tile: '1', suit: 'B', jokersAllowed: true },
          { type: 'pung', tile: '3', suit: 'B', jokersAllowed: true },
          { type: 'kong', tile: '5', suit: 'C', jokersAllowed: true },
        ],
        suitConstraints: [
          ['A', '!=', 'B'],
          ['A', '!=', 'C'],
          ['B', '!=', 'C'],
        ],
      },
      {
        name: 'high',
        groups: [
          { type: 'pair', tile: '5', suit: 'A', jokersAllowed: false },
          { type: 'pair', tile: '7', suit: 'A', jokersAllowed: false },
          { type: 'pung', tile: '5', suit: 'B', jokersAllowed: true },
          { type: 'pung', tile: '7', suit: 'B', jokersAllowed: true },
          { type: 'kong', tile: '9', suit: 'C', jokersAllowed: true },
        ],
        suitConstraints: [
          ['A', '!=', 'B'],
          ['A', '!=', 'C'],
          ['B', '!=', 'C'],
        ],
      },
    ],
  },

  {
    id: '13579_7',
    section: '13579',
    pattern: '1111 33 55 77 9999',
    exposure: 'exposed',
    points: 30,
    notes: 'Any 1 or 2 suits.',
    variants: [
      {
        name: 'one_suit',
        groups: [
          { type: 'kong', tile: '1', suit: 'A', jokersAllowed: true },
          { type: 'pair', tile: '3', suit: 'A', jokersAllowed: false },
          { type: 'pair', tile: '5', suit: 'A', jokersAllowed: false },
          { type: 'pair', tile: '7', suit: 'A', jokersAllowed: false },
          { type: 'kong', tile: '9', suit: 'A', jokersAllowed: true },
        ],
      },
      {
        name: 'two_suits',
        groups: [
          { type: 'kong', tile: '1', suit: 'A', jokersAllowed: true },
          { type: 'pair', tile: '3', suit: 'B', jokersAllowed: false },
          { type: 'pair', tile: '5', suit: 'B', jokersAllowed: false },
          { type: 'pair', tile: '7', suit: 'B', jokersAllowed: false },
          { type: 'kong', tile: '9', suit: 'A', jokersAllowed: true },
        ],
        suitConstraints: [
          ['A', '!=', 'B'],
        ],
      },
    ],
  },

  {
    id: '13579_8',
    section: '13579',
    pattern: 'FF 11 33 55 111 111 -or- FF 55 77 99 555 555',
    exposure: 'concealed',
    points: 35,
    notes: 'Any 3 suits. These numbers only.',
    variants: [
      {
        name: 'low',
        groups: [
          { type: 'pair', tile: 'flower', jokersAllowed: false },
          { type: 'pair', tile: '1', suit: 'A', jokersAllowed: false },
          { type: 'pair', tile: '3', suit: 'A', jokersAllowed: false },
          { type: 'pair', tile: '5', suit: 'A', jokersAllowed: false },
          { type: 'pung', tile: '1', suit: 'B', jokersAllowed: true },
          { type: 'pung', tile: '1', suit: 'C', jokersAllowed: true },
        ],
        suitConstraints: [
          ['A', '!=', 'B'],
          ['A', '!=', 'C'],
          ['B', '!=', 'C'],
        ],
      },
      {
        name: 'high',
        groups: [
          { type: 'pair', tile: 'flower', jokersAllowed: false },
          { type: 'pair', tile: '5', suit: 'A', jokersAllowed: false },
          { type: 'pair', tile: '7', suit: 'A', jokersAllowed: false },
          { type: 'pair', tile: '9', suit: 'A', jokersAllowed: false },
          { type: 'pung', tile: '5', suit: 'B', jokersAllowed: true },
          { type: 'pung', tile: '5', suit: 'C', jokersAllowed: true },
        ],
        suitConstraints: [
          ['A', '!=', 'B'],
          ['A', '!=', 'C'],
          ['B', '!=', 'C'],
        ],
      },
    ],
  },

  {
    id: '13579_9',
    section: '13579',
    pattern: 'FF 135 777 999 DDD',
    exposure: 'concealed',
    points: 30,
    notes: 'Any 1 suit with opposite dragon.',
    groups: [
      { type: 'pair', tile: 'flower', jokersAllowed: false },
      { type: 'singles', tiles: ['1', '3', '5'], suit: 'A', jokersAllowed: false },
      { type: 'pung', tile: '7', suit: 'A', jokersAllowed: true },
      { type: 'pung', tile: '9', suit: 'A', jokersAllowed: true },
      { type: 'pung', tile: 'opposite-dragon', oppositeOfSuit: 'A', jokersAllowed: true },
    ],
  },

  {
    id: 'winds_dragons_1',
    section: 'WINDS - DRAGONS',
    pattern: 'NNNN EEE WWW SSSS -or- NNN EEEE WWWW SSS',
    exposure: 'exposed',
    points: 25,
    notes: 'Winds only.',
    variants: [
      {
        name: 'north_south_kongs',
        groups: [
          { type: 'kong', tile: 'wind-N', jokersAllowed: true },
          { type: 'pung', tile: 'wind-E', jokersAllowed: true },
          { type: 'pung', tile: 'wind-W', jokersAllowed: true },
          { type: 'kong', tile: 'wind-S', jokersAllowed: true },
        ],
      },
      {
        name: 'east_west_kongs',
        groups: [
          { type: 'pung', tile: 'wind-N', jokersAllowed: true },
          { type: 'kong', tile: 'wind-E', jokersAllowed: true },
          { type: 'kong', tile: 'wind-W', jokersAllowed: true },
          { type: 'pung', tile: 'wind-S', jokersAllowed: true },
        ],
      },
    ],
  },

  {
    id: 'winds_dragons_2',
    section: 'WINDS - DRAGONS',
    pattern: '1234 DDD DDD DDDD',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 4 consecutive numbers in any 1 suit, any 3 dragons.',
    groups: [
      { type: 'singles', tileVariables: ['N', 'N+1', 'N+2', 'N+3'], suit: 'A', jokersAllowed: false },
      { type: 'pung', tileVariable: 'D1', tileOptions: ['red-dragon', 'green-dragon', 'white-dragon'], jokersAllowed: true },
      { type: 'pung', tileVariable: 'D2', tileOptions: ['red-dragon', 'green-dragon', 'white-dragon'], jokersAllowed: true },
      { type: 'kong', tileVariable: 'D3', tileOptions: ['red-dragon', 'green-dragon', 'white-dragon'], jokersAllowed: true },
    ],
    sequenceConstraints: [
      { variables: ['N', 'N+1', 'N+2', 'N+3'], type: 'consecutive', min: 1, max: 9 },
    ],
    variableConstraints: [
      ['D1', '!=', 'D2'],
      ['D1', '!=', 'D3'],
      ['D2', '!=', 'D3'],
    ],
  },

  {
    id: 'winds_dragons_3',
    section: 'WINDS - DRAGONS',
    pattern: 'NNN 1111 1111 SSS',
    exposure: 'exposed',
    points: 25,
    notes: 'Any like odd numbers in any 2 suits.',
    groups: [
      { type: 'pung', tile: 'wind-N', jokersAllowed: true },
      { type: 'kong', tileVariable: 'N', tileOptions: ['1', '3', '5', '7', '9'], suit: 'A', jokersAllowed: true },
      { type: 'kong', tileVariable: 'N', tileOptions: ['1', '3', '5', '7', '9'], suit: 'B', jokersAllowed: true },
      { type: 'pung', tile: 'wind-S', jokersAllowed: true },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
    ],
  },

  {
    id: 'winds_dragons_4',
    section: 'WINDS - DRAGONS',
    pattern: 'EEE 2222 2222 WWW',
    exposure: 'exposed',
    points: 25,
    notes: 'Any like even numbers in any 2 suits.',
    groups: [
      { type: 'pung', tile: 'wind-E', jokersAllowed: true },
      { type: 'kong', tileVariable: 'N', tileOptions: ['2', '4', '6', '8'], suit: 'A', jokersAllowed: true },
      { type: 'kong', tileVariable: 'N', tileOptions: ['2', '4', '6', '8'], suit: 'B', jokersAllowed: true },
      { type: 'pung', tile: 'wind-W', jokersAllowed: true },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
    ],
  },

  {
    id: 'winds_dragons_5',
    section: 'WINDS - DRAGONS',
    pattern: 'FFF NNNN FFF DDDD',
    exposure: 'exposed',
    points: 25,
    notes: 'Any wind, any dragon.',
    groups: [
      { type: 'pung', tile: 'flower', jokersAllowed: true },
      { type: 'kong', tile: 'any-wind', jokersAllowed: true },
      { type: 'pung', tile: 'flower', jokersAllowed: true },
      { type: 'kong', tile: 'any-dragon', jokersAllowed: true },
    ],
  },

  {
    id: 'winds_dragons_6',
    section: 'WINDS - DRAGONS',
    pattern: '1 N 2 EE 3 WWWW 4 SSSS',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 1 suit, these numbers only.',
    groups: [
      { type: 'single', tile: '1', suit: 'A', jokersAllowed: false },
      { type: 'single', tile: 'wind-N', jokersAllowed: false },
      { type: 'single', tile: '2', suit: 'A', jokersAllowed: false },
      { type: 'pair', tile: 'wind-E', jokersAllowed: false },
      { type: 'single', tile: '3', suit: 'A', jokersAllowed: false },
      { type: 'kong', tile: 'wind-W', jokersAllowed: true },
      { type: 'single', tile: '4', suit: 'A', jokersAllowed: false },
      { type: 'kong', tile: 'wind-S', jokersAllowed: true },
    ],
  },

  {
    id: 'winds_dragons_7',
    section: 'WINDS - DRAGONS',
    pattern: 'FF NNNN SSSS DD DD -or- FF EEEE WWWW DD DD',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 2 dragons.',
    variants: [
      {
        name: 'north_south',
        groups: [
          { type: 'pair', tile: 'flower', jokersAllowed: false },
          { type: 'kong', tile: 'wind-N', jokersAllowed: true },
          { type: 'kong', tile: 'wind-S', jokersAllowed: true },
          { type: 'pair', tileVariable: 'D1', tileOptions: ['red-dragon', 'green-dragon', 'white-dragon'], jokersAllowed: false },
          { type: 'pair', tileVariable: 'D2', tileOptions: ['red-dragon', 'green-dragon', 'white-dragon'], jokersAllowed: false },
        ],
        variableConstraints: [
          ['D1', '!=', 'D2'],
        ],
      },
      {
        name: 'east_west',
        groups: [
          { type: 'pair', tile: 'flower', jokersAllowed: false },
          { type: 'kong', tile: 'wind-E', jokersAllowed: true },
          { type: 'kong', tile: 'wind-W', jokersAllowed: true },
          { type: 'pair', tileVariable: 'D1', tileOptions: ['red-dragon', 'green-dragon', 'white-dragon'], jokersAllowed: false },
          { type: 'pair', tileVariable: 'D2', tileOptions: ['red-dragon', 'green-dragon', 'white-dragon'], jokersAllowed: false },
        ],
        variableConstraints: [
          ['D1', '!=', 'D2'],
        ],
      },
    ],
  },

  {
    id: 'winds_dragons_8',
    section: 'WINDS - DRAGONS',
    pattern: 'NN EEE 2026 WWW SS',
    exposure: 'concealed',
    points: 30,
    notes: '2026 in any 1 suit.',
    groups: [
      { type: 'pair', tile: 'wind-N', jokersAllowed: false },
      { type: 'pung', tile: 'wind-E', jokersAllowed: true },
      { type: 'singles', tiles: ['2', 'white-dragon', '2', '6'], suit: 'A', jokersAllowed: false },
      { type: 'pung', tile: 'wind-W', jokersAllowed: true },
      { type: 'pair', tile: 'wind-S', jokersAllowed: false },
    ],
  },

  {
    id: '369_1',
    section: '369',
    pattern: '333 666 6666 9999',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 2 or 3 suits.',
    variants: [
      {
        name: 'two_suits',
        groups: [
          { type: 'pung', tile: '3', suit: 'A', jokersAllowed: true },
          { type: 'pung', tile: '6', suit: 'A', jokersAllowed: true },
          { type: 'kong', tile: '6', suit: 'B', jokersAllowed: true },
          { type: 'kong', tile: '9', suit: 'B', jokersAllowed: true },
        ],
        suitConstraints: [
          ['A', '!=', 'B'],
        ],
      },
      {
        name: 'three_suits',
        groups: [
          { type: 'pung', tile: '3', suit: 'A', jokersAllowed: true },
          { type: 'pung', tile: '6', suit: 'A', jokersAllowed: true },
          { type: 'kong', tile: '6', suit: 'B', jokersAllowed: true },
          { type: 'kong', tile: '9', suit: 'C', jokersAllowed: true },
        ],
        suitConstraints: [
          ['A', '!=', 'B'],
          ['A', '!=', 'C'],
          ['B', '!=', 'C'],
        ],
      },
    ],
  },

  {
    id: '369_2',
    section: '369',
    pattern: '33 66 333 666 9999',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 3 suits.',
    groups: [
      { type: 'pair', tile: '3', suit: 'A', jokersAllowed: false },
      { type: 'pair', tile: '6', suit: 'A', jokersAllowed: false },
      { type: 'pung', tile: '3', suit: 'B', jokersAllowed: true },
      { type: 'pung', tile: '6', suit: 'B', jokersAllowed: true },
      { type: 'kong', tile: '9', suit: 'C', jokersAllowed: true },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
      ['A', '!=', 'C'],
      ['B', '!=', 'C'],
    ],
  },

  {
    id: '369_3',
    section: '369',
    pattern: 'FFF 33 666 99 DDDD',
    exposure: 'exposed',
    points: 25,
    notes: '1 suit with matching or opposite dragon.',
    variants: [
      {
        name: 'matching_dragon',
        groups: [
          { type: 'pung', tile: 'flower', jokersAllowed: true },
          { type: 'pair', tile: '3', suit: 'A', jokersAllowed: false },
          { type: 'pung', tile: '6', suit: 'A', jokersAllowed: true },
          { type: 'pair', tile: '9', suit: 'A', jokersAllowed: false },
          { type: 'kong', tile: 'matching-dragon', matchesSuit: 'A', jokersAllowed: true },
        ],
      },
      {
        name: 'opposite_dragon',
        groups: [
          { type: 'pung', tile: 'flower', jokersAllowed: true },
          { type: 'pair', tile: '3', suit: 'A', jokersAllowed: false },
          { type: 'pung', tile: '6', suit: 'A', jokersAllowed: true },
          { type: 'pair', tile: '9', suit: 'A', jokersAllowed: false },
          { type: 'kong', tile: 'opposite-dragon', oppositeOfSuit: 'A', jokersAllowed: true },
        ],
      },
    ],
  },

  {
    id: '369_4',
    section: '369',
    pattern: '33 66 666 999 NEWS',
    exposure: 'exposed',
    points: 30,
    notes: 'Any 2 suits.',
    groups: [
      { type: 'pair', tile: '3', suit: 'A', jokersAllowed: false },
      { type: 'pair', tile: '6', suit: 'A', jokersAllowed: false },
      { type: 'pung', tile: '6', suit: 'B', jokersAllowed: true },
      { type: 'pung', tile: '9', suit: 'B', jokersAllowed: true },
      { type: 'singles', tiles: ['N', 'E', 'W', 'S'], jokersAllowed: false },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
    ],
  },

  {
    id: '369_5',
    section: '369',
    pattern: 'FF 3369 3333 3333',
    exposure: 'exposed',
    points: 25,
    notes: 'Any 3 suits. Pair 3, 6, or 9; kongs match pair.',
    groups: [
      { type: 'pair', tile: 'flower', jokersAllowed: false },
      { type: 'pair', tileVariable: 'N', tileOptions: ['3', '6', '9'], suit: 'A', jokersAllowed: false },
      { type: 'singles', tileSet: '369-except-N', tilesFrom: ['3', '6', '9'], excludeVariable: 'N', suit: 'A', jokersAllowed: false },
      { type: 'kong', tileVariable: 'N', suit: 'B', jokersAllowed: true },
      { type: 'kong', tileVariable: 'N', suit: 'C', jokersAllowed: true },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
      ['A', '!=', 'C'],
      ['B', '!=', 'C'],
    ],
  },

  {
    id: '369_6',
    section: '369',
    pattern: 'FF 333 666 999 369',
    exposure: 'concealed',
    points: 30,
    notes: 'Any 2 suits.',
    groups: [
      { type: 'pair', tile: 'flower', jokersAllowed: false },
      { type: 'pung', tile: '3', suit: 'A', jokersAllowed: true },
      { type: 'pung', tile: '6', suit: 'A', jokersAllowed: true },
      { type: 'pung', tile: '9', suit: 'A', jokersAllowed: true },
      { type: 'singles', tiles: ['3', '6', '9'], suit: 'B', jokersAllowed: false },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
    ],
  },

  {
    id: 'singles_pairs_1',
    section: 'SINGLES AND PAIRS',
    pattern: 'NN EE WW SS 1D 1D 1D',
    exposure: 'concealed',
    points: 50,
    notes: 'Any 3 suits, any like number with matching dragon.',
    groups: [
      { type: 'pair', tile: 'wind-N', jokersAllowed: false },
      { type: 'pair', tile: 'wind-E', jokersAllowed: false },
      { type: 'pair', tile: 'wind-W', jokersAllowed: false },
      { type: 'pair', tile: 'wind-S', jokersAllowed: false },
      { type: 'single', tileVariable: 'N', tileOptions: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], suit: 'A', jokersAllowed: false },
      { type: 'single', tile: 'matching-dragon', matchesSuit: 'A', jokersAllowed: false },
      { type: 'single', tileVariable: 'N', tileOptions: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], suit: 'B', jokersAllowed: false },
      { type: 'single', tile: 'matching-dragon', matchesSuit: 'B', jokersAllowed: false },
      { type: 'single', tileVariable: 'N', tileOptions: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], suit: 'C', jokersAllowed: false },
      { type: 'single', tile: 'matching-dragon', matchesSuit: 'C', jokersAllowed: false },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
      ['A', '!=', 'C'],
      ['B', '!=', 'C'],
    ],
  },

  {
    id: 'singles_pairs_2',
    section: 'SINGLES AND PAIRS',
    pattern: '2 4 66 88 2 4 66 88 88',
    exposure: 'concealed',
    points: 50,
    notes: 'Any 3 suits. These numbers only.',
    groups: [
      { type: 'single', tile: '2', suit: 'A', jokersAllowed: false },
      { type: 'single', tile: '4', suit: 'A', jokersAllowed: false },
      { type: 'pair', tile: '6', suit: 'A', jokersAllowed: false },
      { type: 'pair', tile: '8', suit: 'A', jokersAllowed: false },
      { type: 'single', tile: '2', suit: 'B', jokersAllowed: false },
      { type: 'single', tile: '4', suit: 'B', jokersAllowed: false },
      { type: 'pair', tile: '6', suit: 'B', jokersAllowed: false },
      { type: 'pair', tile: '8', suit: 'B', jokersAllowed: false },
      { type: 'pair', tile: '8', suit: 'C', jokersAllowed: false },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
      ['A', '!=', 'C'],
      ['B', '!=', 'C'],
    ],
  },

  {
    id: 'singles_pairs_3',
    section: 'SINGLES AND PAIRS',
    pattern: 'FF 3369 3669 3699',
    exposure: 'concealed',
    points: 50,
    notes: 'Any 3 suits.',
    groups: [
      { type: 'pair', tile: 'flower', jokersAllowed: false },
      { type: 'pair', tile: '3', suit: 'A', jokersAllowed: false },
      { type: 'single', tile: '6', suit: 'A', jokersAllowed: false },
      { type: 'single', tile: '9', suit: 'A', jokersAllowed: false },
      { type: 'single', tile: '3', suit: 'B', jokersAllowed: false },
      { type: 'pair', tile: '6', suit: 'B', jokersAllowed: false },
      { type: 'single', tile: '9', suit: 'B', jokersAllowed: false },
      { type: 'single', tile: '3', suit: 'C', jokersAllowed: false },
      { type: 'single', tile: '6', suit: 'C', jokersAllowed: false },
      { type: 'pair', tile: '9', suit: 'C', jokersAllowed: false },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
      ['A', '!=', 'C'],
      ['B', '!=', 'C'],
    ],
  },

  {
    id: 'singles_pairs_4',
    section: 'SINGLES AND PAIRS',
    pattern: '11 22 33 44 55 66 77',
    exposure: 'concealed',
    points: 50,
    notes: 'Any 1 suit, any 7 consecutive numbers.',
    groups: [
      { type: 'pair', tileVariable: 'N', sequenceRole: 'first', suit: 'A', jokersAllowed: false },
      { type: 'pair', tileVariable: 'N+1', suit: 'A', jokersAllowed: false },
      { type: 'pair', tileVariable: 'N+2', suit: 'A', jokersAllowed: false },
      { type: 'pair', tileVariable: 'N+3', suit: 'A', jokersAllowed: false },
      { type: 'pair', tileVariable: 'N+4', suit: 'A', jokersAllowed: false },
      { type: 'pair', tileVariable: 'N+5', suit: 'A', jokersAllowed: false },
      { type: 'pair', tileVariable: 'N+6', sequenceRole: 'last', suit: 'A', jokersAllowed: false },
    ],
    sequenceConstraints: [
      { variables: ['N', 'N+1', 'N+2', 'N+3', 'N+4', 'N+5', 'N+6'], type: 'consecutive', min: 1, max: 9 },
    ],
  },

  {
    id: 'singles_pairs_5',
    section: 'SINGLES AND PAIRS',
    pattern: '11 357 99 11 357 99',
    exposure: 'concealed',
    points: 50,
    notes: 'Any 2 suits.',
    groups: [
      { type: 'pair', tile: '1', suit: 'A', jokersAllowed: false },
      { type: 'singles', tiles: ['3', '5', '7'], suit: 'A', jokersAllowed: false },
      { type: 'pair', tile: '9', suit: 'A', jokersAllowed: false },
      { type: 'pair', tile: '1', suit: 'B', jokersAllowed: false },
      { type: 'singles', tiles: ['3', '5', '7'], suit: 'B', jokersAllowed: false },
      { type: 'pair', tile: '9', suit: 'B', jokersAllowed: false },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
    ],
  },

  {
    id: 'singles_pairs_6',
    section: 'SINGLES AND PAIRS',
    pattern: 'FF 2026 2026 2026',
    exposure: 'concealed',
    points: 75,
    notes: 'Any 3 suits.',
    groups: [
      { type: 'pair', tile: 'flower', jokersAllowed: false },
      { type: 'singles', tiles: ['2', 'white-dragon', '2', '6'], suit: 'A', jokersAllowed: false },
      { type: 'singles', tiles: ['2', 'white-dragon', '2', '6'], suit: 'B', jokersAllowed: false },
      { type: 'singles', tiles: ['2', 'white-dragon', '2', '6'], suit: 'C', jokersAllowed: false },
    ],
    suitConstraints: [
      ['A', '!=', 'B'],
      ['A', '!=', 'C'],
      ['B', '!=', 'C'],
    ],
  },
];

if (typeof window !== 'undefined') {
  window.AMERICAN_CARD_YEAR = AMERICAN_CARD_YEAR;
  window.AMERICAN_MATCHING_DRAGONS = AMERICAN_MATCHING_DRAGONS;
  window.AMERICAN_OPPOSITE_DRAGONS = AMERICAN_OPPOSITE_DRAGONS;
  window.AMERICAN_CARDS = AMERICAN_CARDS;
}

if (typeof module !== 'undefined') {
  module.exports = { AMERICAN_CARD_YEAR, AMERICAN_MATCHING_DRAGONS, AMERICAN_OPPOSITE_DRAGONS, AMERICAN_CARDS };
}
