# Mahjong Project — Current State

## Overview

This is a real-time multiplayer Traditional Mahjong web app built with Node.js, Express, Socket.io, and vanilla frontend code.

The project is no longer "East round only." It now supports three playable modes:

- Classic East Round
- East Round with Passport mode
- South Round with card-driven hand goals

The app supports human players, bots filling empty seats, live game log/chat sync, mobile-friendly UI, and PWA install support.

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Server | Node.js + Express |
| Real-time | Socket.io |
| Frontend | Vanilla HTML / CSS / JS |
| Service worker / PWA | Custom `sw.js` + `manifest.json` |
| Tile art | SVG Mahjong tile set in `public/images/tiles/` |

Key dependencies from `package.json`:

- `express`
- `socket.io`
- `socket.io-client` (dev dependency, useful for local verification scripts)

---

## Current Project Structure

```text
mahjong/
  server.js                    # authoritative game server, rules, timers, bot actions
  package.json
  mahjong.md
  memory/
    project_south_round_cards.md
  public/
    index.html                 # main UI shell
    manifest.json             # PWA manifest
    sw.js                     # service worker source
    css/
      game.css                # all styles
    js/
      tiles.js                # tile art helpers / client tile utilities
      engine.js               # shared hand arrangement + scoring helpers
      render.js               # shared board / action / modal rendering
      client-v2.js            # main client socket + state wiring
      rounds.js               # round-mode router
      round-classic.js        # Classic East-specific UI behavior
      round-passport.js       # Passport-specific UI behavior
      round-south.js          # South-specific UI behavior
      passport.js             # passport rules, helpers, selector/options logic
      south.js                # south round client flow + exchange helpers
      south-cards.js          # south card definitions / metadata
      south-validators.js     # south hand validators
      fx.js                   # animations, sound, feedback
    images/
      icons/
      tiles/
```

---

## Active Round Modes

## 1. Classic East Round

This is the standard Mahjong flow.

Implemented behavior:

- Normal dealing and turn flow
- Mahjong declaration popup with draggable arrangement
- Locked exposed melds in the declaration popup
- Dead-hand handling for invalid declarations
- Standard score modal with grouped winning hand display

Round-specific UI behavior now lives primarily in:

- `public/js/round-classic.js`

---

## 2. Passport Mode

Passport is built and playable.

Core idea:

- Players still play East Round Mahjong
- To win, the hand must satisfy a declared passport pattern
- The declaration UI separates passport tiles from the remaining hand

Implemented behavior:

- Passport mode selection from lobby
- Password-gated start flow for locked/test mode
- Passport options/help modal
- Passport-specific declaration layout
- Passport-specific validation on the server
- Passport-specific dead-hand overlay messaging
- Passport-specific winning hand display in the score modal
- Faster bot timing than the other modes

Primary files:

- `public/js/passport.js`
- `public/js/round-passport.js`
- Passport validation / AI support inside `server.js`

---

## 3. South Round

South Round is built and is the most custom mode in the project.

Core idea:

- Each player is dealt 3 South cards and chooses 1
- The chosen card defines the hand goal / constraints for that round
- Validation, bot behavior, claim permissions, and scoring depend on the selected card

Implemented South Round systems:

- Card selection phase before play starts
- 55-card South card data system in `south-cards.js`
- Strict server-side validation using `south-validators.js`
- Card previews / overlays on the client
- South-specific optional exchange phases:
  - Tic Tac Toe
  - Walling Phase
- Dealer prompt overlays for South exchange choices
- Buy action
- South-only Kong support
- South card-based scoring labels / win display support

Primary files:

- `public/js/south-cards.js`
- `public/js/south-validators.js`
- `public/js/south.js`
- `public/js/round-south.js`
- South-specific server logic in `server.js`

---

## Core Gameplay Rules Currently Implemented

## Tile Set

The game uses the full 144-tile Traditional Mahjong set:

- 108 suited tiles
- 16 winds
- 12 dragons
- 4 flowers
- 4 seasons

Flowers and seasons are treated as bonus tiles and replaced immediately.

---

## Turn Order

Turn order in code follows:

- East → South → West → North

The wind map rotates between games so each player becomes East over time.

---

## Supported Set Types

The code currently supports these set concepts in validation / arrangement logic:

- Pung
- Chow
- Mixed Chow
- Crochet
- Pair
- Knit pair

Kong support is currently implemented for South Round logic only.

---

## Claim / Declaration Rules

Current gameplay includes:

- Mahjong claim on a valid draw turn or claimable discard situation
- Pung claims
- Chow claims
- Mode-specific Kong handling
- Dead-hand state after invalid Mahjong declaration

Claim window behavior is live and mode-aware:

- Human claim windows
- Bot auto-claim windows
- Mahjong declaration pauses the game while a player arranges tiles

Current timing notes from code:

- General human claim window constant exists on the server
- Passport mode uses faster bot think / discard / claim timings
- Classic East and South currently share the slower bot claim timing

---

## Scoring

Implemented scoring includes:

- Normal hand
- Concealed hand
- Fully concealed self-draw hand
- Flower / season bonuses
- South Round card-based scoring overrides

East doubling logic is still part of core scoring.

The win modal shows:

- Hand label
- Self-draw status where applicable
- Grouped winning hand display
- Per-player score breakdown

---

## Multiplayer / Room Flow

The current room system supports:

- Create room
- Join room by code
- Host-controlled game start
- Automatic bot fill for empty seats
- Reconnect support
- Return to lobby while preserving room-level scores
- Next game flow while preserving score state

Important current behavior:

- If a player leaves during a live game and humans remain, that player can be replaced by a bot
- If all humans leave, the room is closed
- Completed rounds advance rotation and game number
- Abandoned rounds restart without incorrectly advancing the game number

---

## Client UX Features Already Built

- Drag-to-reorder hand
- Mahjong declaration overlay
- Passport declaration overlay
- South card selection overlay
- South dealer prompt overlay
- Win modal with grouped hand display
- Dead-hand overlays
- Action button hints and availability states
- Claim button visual timing state
- Chat panel
- Game log panel
- Turn toasts / sensory feedback
- Animations for draw, exchange, claims, and win events
- Mobile rotate-to-landscape overlay
- iOS "Add to Home Screen" nudge

---

## Chat / Logging

Chat is real-time over Socket.io now.

Also implemented:

- Server-pushed game log events
- Discard / reveal / win / wrong-Mahjong / exchange log messages

This is no longer just a local-only chat/log experience.

---

## PWA / Deployment

The app includes:

- `manifest.json`
- service worker registration in `index.html`
- cache-busted service worker versioning from deploy/runtime state
- icon assets for install

Service worker behavior:

- HTML is network-first
- CSS / JS / image assets are cache-first
- old caches are deleted on activate

---

## Current Round-Mode Architecture

To reduce feature spillover between modes, the frontend now has a round router:

- `public/js/rounds.js`

Round-specific UI behavior has been separated into:

- `round-classic.js`
- `round-passport.js`
- `round-south.js`

General rule:

- Shared client / render plumbing stays in `client-v2.js` and `render.js`
- Mode-specific UI flow belongs in the matching `round-*.js`
- Passport rules/helpers belong in `passport.js`
- South-specific gameplay helpers belong in `south.js`
- South card definitions belong in `south-cards.js`
- Authoritative rules, validation, timers, and bots remain in `server.js`

---

## What's Fully Real Today

- Real multiplayer synchronization
- Bot seat fill
- Classic East mode
- Passport mode
- South Round
- South card system
- South validators
- Real-time chat
- Real-time game log
- Next game / return to lobby flow
- PWA install support

---

## Important Current Limitations / Follow-Up Areas

These are the main areas that still need care:

- `mahjong.md` had fallen behind; keep it updated when architecture changes
- Server logic is still centralized in `server.js` and is large
- Not all mode-specific behavior is server-isolated yet
- Pung / claim timing still needs further round-specific tuning
- Service worker pre-cache list should be updated when new JS files are added
- No formal automated test suite is defined in `package.json`

Potential future cleanup:

- split server round logic more aggressively
- add documented smoke tests
- add a contributor-facing architecture guide for mode-specific changes

---

## Local Development

```bash
cd ~/Documents/mahjong
node server.js
```

Then open:

```text
http://localhost:3000
```

---

## Deployment

Typical deploy flow:

```bash
git add .
git commit -m "your message"
git push
```

The project is set up for Railway-style deployment behavior, and the server already includes deploy-aware service worker cache busting.
