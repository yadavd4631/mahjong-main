# Pre-Game UI/UX Redesign — Handoff

Working doc to continue this redesign in a new chat. As of 2026-05-12, uncommitted on `main`.

## What this is

Replacement of the pre-game screens (home, join, pre-lobby, lobby) based on 4 HTML mockups the user provided. **Gameplay/round UI is out of scope** — the actual game flow has not changed.

## Hard rules from the user

- **Never touch the normal East round or East+Passport unless explicitly asked.** Strict scope boundary.
- **Game flow itself is unchanged.** Seats still randomize at Start Game; pre-lobby/lobby seat labels are positional only.
- **Mockup layout drives the redesign**, but keep the app's existing Classic-theme fonts/colors/spacing. Ask on visual conflicts.
- **No "Free / Pro / 🔒 / 1 round / solo / v2" badges** anywhere. Mode tiles = wind symbol + name only.
- **Replace in-place** on `main`. No flag, no parallel implementation.
- **Ask before building.** Don't go beyond what was requested.

## Screens & flow

```
signIn → home → ( create → preLobby → roomLobby → game )
                ( join   → preLobby → roomLobby → game )

home / join / roomLobby / rules → all show full header
                                  (M-logo · Rules · Stats · Settings · avatar)
preLobby                        → slim header (M-logo + Exit ← on left)
```

Pre-lobby is its own screen (round/square table + big room code in center, 4 seats arranged around it, chat rail on iPad/laptop). Only the **host** sees the `Enter Lobby` button; joiners stay in pre-lobby until Start.

## Decisions locked in

| Question                                | Answer                                                                          |
| --------------------------------------- | ------------------------------------------------------------------------------- |
| Pre-lobby & lobby seat labels           | Generic Seat 1/2/3/4. No 東/南/西/北 chips pre-game.                            |
| Pre-lobby is its own screen?            | Yes — two screens (pre-lobby then lobby).                                       |
| Header Rules / Stats / Settings / avatar wired? | All wired. Stats → existing `openProfile()`. Settings → existing `openSettings()`. Avatar → profile menu (name + sign out). Rules → new empty scaffold screen. |
| Bot fill behavior                       | Auto-fills with bots on Start. No toggle. Descriptive footer text only.         |
| Host pre-seated at East?                | No. Mockup's "東 = You" is illustrative. Seats randomized at Start, as today.   |
| Mode tiles to render                    | East / South / West / North / Passport / American (American = visual placeholder, click is inert). |
| Game-mode → existing round mapping      | East → `classic` (normal East), South → `south`, West → `west`, North → `north-west`, Passport → `passport`. American → not implemented. |
| Bot difficulty selector                 | **Removed from UI**. Defaulted to `'easy'` in `startGameFromLobby`. Easy to add back. |
| Chat in lobby + pre-lobby               | **Functional** — same `chatMessage` socket event as in-game chat.               |
| Rollout strategy                        | Replace existing screens in-place on `main`.                                    |
| iPhone landscape lock                   | Extended to whole app (not just `#gameScreen`).                                 |
| Laptop / desktop layout                 | Stretch on wide screens. Iter 1 added max-width:1280, max-height:560 to keep proportions sane. |

## Files modified (uncommitted)

- `public/index.html`
  - Replaced `#lobbyScreen` + `#roomLobbyScreen` markup with new `#homeScreen`, `#joinScreen`, `#preLobbyScreen`, redesigned `#roomLobbyScreen`, plus `#rulesScreen` scaffold.
  - Landscape lock script extended to whole app on phone (`max-height: 600px`), not just when `#gameScreen` is visible.
  - `body.game-running` class still kicks in only during gameplay, preserving existing rotate-overlay rules.
  - CSS cache buster bumped to `v=21`.
- `public/css/game.css`
  - Appended ~700+ lines of pre-game CSS using Classic tokens (`--bg`, `--gold`, `--gold-lt`, `--bg3`, `--teal`, `--text`, `--text2`, `--text3`, `--panel-bg`).
  - Phone variants under `@media (max-height: 600px)`.
  - Multiple iteration blocks at the bottom; iter 3 is the most recent.
- `public/js/client-v2.js`
  - New routing: `showHome`, `showJoin`, `showRules`, `showPreLobby`, `hideAllPregameScreens`, `resetPreLobbyView`, `togglePregameProfileMenu`.
  - `createRoom` / `joinRoom` refactored to source player name from `currentUser.displayName` (Firebase) instead of a name input field.
  - Join-code wiring: 4 input boxes with auto-advance, Backspace-back, Enter-to-submit, paste support, arrow-key navigation.
  - `selectLobbyMode(tileEl)` for tile click → adds `.selected` class.
  - `updatePlayerList` rewritten to fill the 4 pre-lobby seat pills positionally (north/west/east/south slots).
  - `updateLobbyPlayerList` rewritten for the new Players panel rows (seat number circles, host highlight, empty seat dashed).
  - `addChatMessage` now mirrors incoming chat into `#lobbyChatMessages` and `#preLobbyChatMessages` in addition to the in-game `#chatMessages`.
  - New `sendLobbyChat(inputEl)` emits the existing `chatMessage` socket event.
  - `returnToHome` / `showLobbyAfterLeavingLiveGame` / `gameState` handler updated for the new screen IDs.
- `public/js/firebase-auth.js`
  - `_showApp` reveals `#homeScreen` instead of the old `#lobbyScreen` and populates avatar / initial / profile-menu identity across all pre-game headers.
  - `_showSignIn` hides all the new pre-game screen IDs.

## Open issues (from the last screenshot exchange, before iter 3 was tested)

The user has not yet confirmed iter 3 is good. The previous (iter 2) issues they flagged:

1. **Vertical-line texture overlay** I'd added didn't match the logo color — they want the original body bg through. → Fixed in iter 3 by making `.pregame-screen` background transparent and removing the `::before` pseudo-element with `!important`.
2. **Hairline divider** wasn't spanning full viewport because the gradient tapered to transparent at the edges. → Fixed in iter 3: solid `var(--bg3)` at opacity 0.55, with negative horizontal margins to extend past the screen padding.
3. **`Return Home` / `Start Game` still left-aligned** despite iter 2 setting `justify-content: center`. → Iter 3 added `!important`. If still broken after refresh, suspect a more-specific selector elsewhere — have user inspect in DevTools and tell us which rule wins.
4. **`Enter Lobby` button looked too small / not arranged**. → Iter 3 scaled it up: `padding:12px 56px; font-size:16px; min-width:240px`. Footer also force-centered.

## Things to double-check after iter 3 testing

- Logo image renders correctly at 36×36 on all five pre-game headers (file is `public/images/brand/mahjo-icon.png`, actually JPEG 2048×2048 — fine, but no transparency). Alternative: `public/images/brand/mahjo-icon.svg` (1024×1024, just the icon mark, fill `#0B3B2C` background + gold lines).
- The hairline is visible end-to-end on the lobby screen.
- Footer buttons (Return Home, Start Game) are visually centered.
- Enter Lobby button reads as the primary CTA.
- Body's Classic theme background (warm brown stripes + ambient gradients) shows through.
- Chat actually delivers between two browser tabs in the same room.
- Pre-lobby table square (border-radius:14px) still looks like a mahjong table.

## Pitfalls / lessons from this chat

- **`cat >> file << 'EOF'` wiped `game.css` once** — went from 5819 lines to 444. Restored from `git checkout HEAD`. Now using Python for any multi-line CSS appends to be safe: `python3 << 'PYEOF' ... PYEOF`.
- **Edit tool unicode-escape mismatch** — `client-v2.js` had literal `…` / `—` escape sequences in source; Read renders them as `…` / `—`. Neither swap worked in `old_string`. Worked around by using Python for the replacement.
- **`.lobby-footer` rule ordering** — original styles are still in the file (e.g., `.lobby-box`, old `.lobby-mode-card`, etc.) as dead CSS pointing at removed markup. Safe to leave; clean up later if anyone wants.
- **Old DOM IDs preserved deliberately for back-compat**: `lobbyStatus`, `lobbyDisplayCode`, `lobbyPlayerList`, `displayCode`, `playerList` (hidden compat div), `enterLobbyBtn`, `waitingMsg`, `roomLobbyStatus`, `roomScores`, `scoreDisplay`. They're referenced from several places in `client-v2.js`; renaming would be a wider refactor.

## How to continue in a new chat

Paste this at the top of the new chat:

> Continuing work on the Mahjo pre-game UI/UX redesign. Read `PREGAME_REDESIGN_HANDOFF.md` at repo root for the full handoff. The 4 mockup HTML files from the original chat are: `mahjo_home_phone_and_ipad_landscape.html`, `mahjo_join_table_phone_and_ipad_landscape.html`, `mahjo_create_table_lobby_phone_and_ipad_landscape.html`, `mahjo_lobby_game_modes_phone_and_ipad_landscape.html` — paste them again if needed for reference. Current state: iter 3 CSS just landed (cache buster `v=21`), waiting on smoke-test feedback.

Then either smoke-test in the browser and report what's broken, or describe the next change you want.

## Useful commands

```bash
# Start server (already runs on :3000)
node server.js

# Bump CSS cache buster after CSS edits
sed -i '' 's/game.css?v=[0-9]*/game.css?v=NEW/' public/index.html

# Syntax-check JS after edits
node -c public/js/client-v2.js
node -c public/js/firebase-auth.js

# Verify served CSS contains a rule
curl -s "http://localhost:3000/css/game.css?v=21" | grep -n "your-selector"
```

## Memory entries created

- `~/.claude/projects/-Users-tirthwork-Documents-mahjong/memory/project_pregame_redesign.md` — project-type memory describing the redesign, decisions, and pending state.
- Existing rules continue to apply: `feedback_east_normal_vs_passport.md` (strict scope), `user_profile.md` (ask before building, keep changes non-breaking), `project_passport.md` (Passport rules).
