---
name: South Round Card System
description: Architecture and build plan for South Round's card-based Mahjong declaration system
type: project
---

South Round players each receive 3 random cards (no duplicates across players), choose 1, and must build exactly that hand to declare Mahjong.

**Why:** South Round works fundamentally differently from East/Normal — hand validation, bot AI, claim rules, and scoring are all driven by the chosen card.

**How to apply:** Build in 6 phases, never mixing phases. Do not touch Normal East or Passport East code.

## Card file
`public/js/south-cards.js` — 55 card definitions (Joker excluded). Dual-use (browser + Node.js via `module.exports`).

## Phases
1. ✅ Card data layer (`south-cards.js`) — done
2. Card selection UI — pre-deal screen, 3 cards per player, bots auto-pick
3. Constraint enforcement — disable Pung/Chow/Kong per card rules during play
4. Hand validation — strict per-card validator functions at Mahjong declaration
5. Bot AI — bots actively build toward their chosen card
6. Scoring — points from `card.scoring` (500 / 1000 / 2000)

## Key constraint flags (on each card)
- `allFromWall` — no claims at all
- `noPung` / `noKong` — specific claim types blocked
- `pungableTileKeys` — only these tile keys may be Punged (e.g. windy_dragons)
- `lastFromDiscard` — 14th tile must be a discard
- `concealedPungs` — all Pungs must be self-drawn
- `littleRobert` — special dual-variant rule (suit pair = allFromWall; own-wind pair = lastFromDiscard)

## Scoring
- `scoring.base` — default points
- `scoring.ifConcealed` — override when all Pungs self-drawn
- `scoring.ifOwnWindPaired` — override when paired tile = player's own seat Wind

## Tile conventions
- Green Bamboos: 2,3,4,6,8 bam
- Red Bamboos: 1,5,7,9 bam
- Wind of the round in South Round = South ('S')
- tileKey format: 'bam-2', 'dragon-green', 'wind-S', etc.
