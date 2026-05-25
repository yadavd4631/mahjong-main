// ═══════════════════════════════════════════════════════
// PASSPORT — all client-side passport logic
//
// Responsibilities:
//   • Passport option definitions and categories
//   • Set-type helpers (_isSetPung etc.)
//   • checkPassportFromArrangement — validates claimed passport
//   • anyPassportSatisfied — checks if any passport exists (for button pulsing)
//   • Passport selector popup UI flow
//   • Lobby game-mode card handling
//   • In-game passport badge update
//   • Dead-hand overlay messaging for passport failures
//
// Depends on: G (global, from client-v2.js), tileKey (tiles.js),
//             findWinArrangement (engine.js), socket + currentRoom (client-v2.js)
// ═══════════════════════════════════════════════════════

// ── PASSPORT OPTION DEFINITIONS ──────────────────────

const PASSPORT_KEYS = [
  'three_pungs_diff_suits', 'three_pungs_same_suit',
  'three_chows_diff_suits', 'three_chows_same_suit',
  'three_crochets', 'three_mixed_chows',
  'three_pairs_same_suit', 'three_pairs_diff_suits', 'three_knits_same_two_suits',
  'honour_pung_honour_pair', 'news_plus_wind', 'grw_honour_pair', 'crochet_knit',
];

const INACTIVE_PASSPORT_KEYS = new Set([
  'three_pungs_diff_suits',
  'three_pungs_same_suit',
  'three_crochets',
  'crochet_knit',
]);

const ACTIVE_PASSPORT_KEYS = PASSPORT_KEYS.filter(key => !INACTIVE_PASSPORT_KEYS.has(key));

// ── SET-TYPE HELPERS ──────────────────────────────────

function _isSetPung(set) {
  return set.length === 3
    && tileKey(set[0]) === tileKey(set[1])
    && tileKey(set[1]) === tileKey(set[2]);
}

function _isSetPureChow(set) {
  if (set.length !== 3) return false;
  if (!set.every(t => ['char', 'bam', 'circ'].includes(t.suit))) return false;
  if (!set.every(t => t.suit === set[0].suit)) return false;
  const sv = [...set.map(t => t.value)].sort((a, b) => a - b);
  return sv[1] === sv[0] + 1 && sv[2] === sv[0] + 2;
}

function _isSetMixedChow(set) {
  if (set.length !== 3) return false;
  if (!set.every(t => ['char', 'bam', 'circ'].includes(t.suit))) return false;
  const suits = set.map(t => t.suit);
  if (new Set(suits).size !== 3) return false;
  const sv = [...set.map(t => t.value)].sort((a, b) => a - b);
  return sv[1] === sv[0] + 1 && sv[2] === sv[0] + 2;
}

function _isSetCrochet(set) {
  if (set.length !== 3) return false;
  if (!set.every(t => ['char', 'bam', 'circ'].includes(t.suit))) return false;
  const suits = set.map(t => t.suit);
  const vals  = set.map(t => t.value);
  return new Set(suits).size === 3 && vals.every(v => v === vals[0]);
}

function _isHonour(t) {
  return t.suit === 'wind' || t.suit === 'dragon';
}

// ── PASSPORT VALIDATION ───────────────────────────────

/**
 * Check if the given winning arrangement satisfies the specified passport.
 * @param {Array[]} allSets   — 4 arrays of 3 tiles each (displayed + submitted sets)
 * @param {Array}   pairSlot  — 2-tile array (the pair)
 * @param {string}  passportType — one of PASSPORT_KEYS
 */
function checkPassportFromArrangement(allSets, pairSlot, passportType) {
  if (INACTIVE_PASSPORT_KEYS.has(passportType)) return false;

  const NS       = ['char', 'bam', 'circ'];
  const allTiles = [...allSets.flat(), ...pairSlot];

  switch (passportType) {

    // ── 9-CARD ──────────────────────────────────────
    case 'three_pungs_diff_suits': {
      const suits = allSets.filter(_isSetPung).map(s => s[0].suit).filter(s => NS.includes(s));
      return new Set(suits).size >= 3;
    }
    case 'three_pungs_same_suit':
      return NS.some(suit =>
        allSets.filter(s => _isSetPung(s) && s[0].suit === suit).length >= 3
      );
    case 'three_chows_diff_suits': {
      const suits = allSets.filter(_isSetPureChow).map(s => s[0].suit);
      return new Set(suits).size >= 3;
    }
    case 'three_chows_same_suit':
      return NS.some(suit =>
        allSets.filter(s => _isSetPureChow(s) && s[0].suit === suit).length >= 3
      );
    case 'three_crochets':
      return allSets.filter(_isSetCrochet).length >= 3;
    case 'three_mixed_chows':
      return allSets.filter(_isSetMixedChow).length >= 3;

    // ── 6-CARD ──────────────────────────────────────
    case 'three_pairs_same_suit':
      return NS.some(suit => {
        const counts = {};
        allTiles.filter(t => t.suit === suit)
                .forEach(t => { counts[t.value] = (counts[t.value] || 0) + 1; });
        return Object.values(counts).filter(c => c >= 2).length >= 3;
      });
    case 'three_pairs_diff_suits': {
      const suitsWithPair = NS.filter(suit => {
        const counts = {};
        allTiles.filter(t => t.suit === suit)
                .forEach(t => { counts[t.value] = (counts[t.value] || 0) + 1; });
        return Object.values(counts).some(c => c >= 2);
      });
      return suitsWithPair.length >= 3;
    }
    case 'three_knits_same_two_suits': {
      // Check for 3 knits in the same two suits (6 tiles total)
      // The remaining pair can be either an identical pair or a knit pair using the same suits
      for (let si = 0; si < NS.length; si++) {
        for (let sj = si + 1; sj < NS.length; sj++) {
          let knitCount = 0;
          for (let v = 1; v <= 9; v++) {
            if (allTiles.some(t => t.suit === NS[si] && t.value === v) &&
                allTiles.some(t => t.suit === NS[sj] && t.value === v)) knitCount++;
          }
          if (knitCount >= 3) return true;
        }
      }
      return false;
    }

    // ── 5-CARD ──────────────────────────────────────
    case 'honour_pung_honour_pair':
      return allSets.some(s => _isSetPung(s) && _isHonour(s[0]))
          && pairSlot.length === 2 && _isHonour(pairSlot[0]);

    case 'news_plus_wind': {
      const windTiles = allTiles.filter(t => t.suit === 'wind');
      const dirs = new Set(windTiles.map(t => t.value));
      return dirs.has('N') && dirs.has('E') && dirs.has('W') && dirs.has('S')
          && windTiles.length >= 5;
    }
    case 'grw_honour_pair': {
      const dragTypes = new Set(allTiles.filter(t => t.suit === 'dragon').map(t => t.value));
      return dragTypes.has('green') && dragTypes.has('red') && dragTypes.has('white')
          && pairSlot.length === 2 && _isHonour(pairSlot[0]);
    }
    case 'crochet_knit': {
      if (!allSets.some(_isSetCrochet)) return false;
      if (pairSlot.length !== 2) return false;
      const [a, b] = pairSlot;
      return NS.includes(a.suit) && NS.includes(b.suit)
          && a.suit !== b.suit && a.value === b.value;
    }

    default: return true;
  }
}

/**
 * Returns true if the winning arrangement satisfies at least one passport.
 * Used for the Mahjong button pulsing check in passport mode.
 */
function anyPassportSatisfied(allSets, pairSlot) {
  return ACTIVE_PASSPORT_KEYS.some(key => checkPassportFromArrangement(allSets, pairSlot, key));
}

// ── PASSPORT SELECTOR STATE ───────────────────────────

let _pendingPassportClaim = null;

function getPassportClaim()  { return _pendingPassportClaim; }
function clearPassportClaim() { _pendingPassportClaim = null; }

// ── PASSPORT SELECTOR UI ──────────────────────────────

function openPassportSelector() {
  document.querySelectorAll('input[name="passportClaim"]').forEach(r => { r.checked = false; });
  _pendingPassportClaim = null;
  document.getElementById('passportSelectorOverlay').classList.remove('hidden');
}

function closePassportSelector() {
  document.getElementById('passportSelectorOverlay')?.classList.add('hidden');
}

function confirmPassportAndArrange() {
  const sel = document.querySelector('input[name="passportClaim"]:checked');
  if (!sel) { showToast('Please select a passport combination first.'); return; }
  if (!ACTIVE_PASSPORT_KEYS.includes(sel.value)) { showToast('That passport combination is not available.'); return; }
  _pendingPassportClaim = sel.value;
  closePassportSelector();
  openMahjongDecl(); // from client-v2.js
}

function cancelPassportSelector() {
  closePassportSelector();
  _pendingPassportClaim = null;
  socket.emit('mahjongDeclCancelled', { code: currentRoom });
}

// ── LOBBY GAME-MODE HANDLING ──────────────────────────

function onGameModeChange() {
  // No-op — mode is read at startGame time
}

function getSelectedPassportEnabled() {
  const modeEl = document.querySelector('input[name="lobbyGameMode"]:checked');
  return modeEl ? modeEl.value === 'passport' : false;
}

function showWaitingModeBadge() {
  const isPassport = getSelectedPassportEnabled();
  const badge = document.getElementById('waitingModeBadge');
  if (!badge) return;
  badge.textContent = isPassport ? '🔑 East Round with Passport' : '🀄 East Round (Classic)';
  badge.classList.remove('hidden');
}

function hideLobbyModeSelector() {
  document.querySelector('.lobby-mode-selector')?.classList.add('hidden');
}

// ── IN-GAME PASSPORT BADGE ────────────────────────────

function updatePassportBadge(_passportEnabled) {
  // Round badge text is now managed in client-v2.js gameState handler
}

// ── DEAD-HAND OVERLAY: PASSPORT MESSAGING ─────────────

/**
 * Update the dead-hand overlay when passport is the failure reason.
 * Returns true if it handled the passport case, false for regular invalid hand.
 */
// Dead-hand UI for passport failures is now handled directly in the
// wrongMahjong socket handler in client-v2.js using #passportDeadOverlay.
function applyPassportDeadHandUI() {}

// ── PASSPORT GUIDE MODAL ──────────────────────────────

const PASSPORT_OPTION_INFO = {
  'three_pungs_diff_suits': {
    name: 'Three Pungs (Different Suits)',
    tileGroups: [3, 3, 3],
    example: [
      { suit: 'char', value: 5 }, { suit: 'char', value: 5 }, { suit: 'char', value: 5 },
      { suit: 'bam', value: 2 }, { suit: 'bam', value: 2 }, { suit: 'bam', value: 2 },
      { suit: 'circ', value: 8 }, { suit: 'circ', value: 8 }, { suit: 'circ', value: 8 }
    ]
  },
  'three_pungs_same_suit': {
    name: 'Three Pungs (Same Suit)',
    tileGroups: [3, 3, 3],
    example: [
      { suit: 'char', value: 1 }, { suit: 'char', value: 1 }, { suit: 'char', value: 1 },
      { suit: 'char', value: 5 }, { suit: 'char', value: 5 }, { suit: 'char', value: 5 },
      { suit: 'char', value: 9 }, { suit: 'char', value: 9 }, { suit: 'char', value: 9 }
    ]
  },
  'three_chows_diff_suits': {
    name: 'Three Chows (Different Suits)',
    tileGroups: [3, 3, 3],
    example: [
      { suit: 'char', value: 1 }, { suit: 'char', value: 2 }, { suit: 'char', value: 3 },
      { suit: 'bam', value: 4 }, { suit: 'bam', value: 5 }, { suit: 'bam', value: 6 },
      { suit: 'circ', value: 7 }, { suit: 'circ', value: 8 }, { suit: 'circ', value: 9 }
    ]
  },
  'three_chows_same_suit': {
    name: 'Three Chows (Same Suit)',
    tileGroups: [3, 3, 3],
    example: [
      { suit: 'char', value: 1 }, { suit: 'char', value: 2 }, { suit: 'char', value: 3 },
      { suit: 'char', value: 4 }, { suit: 'char', value: 5 }, { suit: 'char', value: 6 },
      { suit: 'char', value: 7 }, { suit: 'char', value: 8 }, { suit: 'char', value: 9 }
    ]
  },
  'three_crochets': {
    name: 'Three Crochets',
    tileGroups: [3, 3, 3],
    example: [
      { suit: 'char', value: 1 }, { suit: 'bam', value: 1 }, { suit: 'circ', value: 1 },
      { suit: 'char', value: 5 }, { suit: 'bam', value: 5 }, { suit: 'circ', value: 5 },
      { suit: 'char', value: 9 }, { suit: 'bam', value: 9 }, { suit: 'circ', value: 9 }
    ]
  },
  'three_mixed_chows': {
    name: 'Three Mixed Chows',
    tileGroups: [3, 3, 3],
    example: [
      { suit: 'char', value: 1 }, { suit: 'bam', value: 2 }, { suit: 'circ', value: 3 },
      { suit: 'char', value: 4 }, { suit: 'bam', value: 5 }, { suit: 'circ', value: 6 },
      { suit: 'char', value: 7 }, { suit: 'bam', value: 8 }, { suit: 'circ', value: 9 }
    ]
  },
  'three_pairs_same_suit': {
    name: 'Three Pairs (Same Suit)',
    tileGroups: [2, 2, 2],
    example: [
      { suit: 'char', value: 2 }, { suit: 'char', value: 2 },
      { suit: 'char', value: 5 }, { suit: 'char', value: 5 },
      { suit: 'char', value: 8 }, { suit: 'char', value: 8 }
    ]
  },
  'three_pairs_diff_suits': {
    name: 'Three Pairs (Different Suits)',
    tileGroups: [2, 2, 2],
    example: [
      { suit: 'char', value: 3 }, { suit: 'char', value: 3 },
      { suit: 'bam', value: 5 }, { suit: 'bam', value: 5 },
      { suit: 'circ', value: 7 }, { suit: 'circ', value: 7 }
    ]
  },
  'three_knits_same_two_suits': {
    name: 'Three Knits (Same 2 Suits)',
    tileGroups: [2, 2, 2],
    example: [
      { suit: 'char', value: 1 }, { suit: 'bam', value: 1 },
      { suit: 'char', value: 5 }, { suit: 'bam', value: 5 },
      { suit: 'char', value: 9 }, { suit: 'bam', value: 9 }
    ]
  },
  'honour_pung_honour_pair': {
    name: 'Honour Pung + Honour Pair',
    tileGroups: [3, 2],
    example: [
      { suit: 'wind', value: 'E' }, { suit: 'wind', value: 'E' }, { suit: 'wind', value: 'E' },
      { suit: 'dragon', value: 'red' }, { suit: 'dragon', value: 'red' }
    ]
  },
  'news_plus_wind': {
    name: 'NEWS + Wind',
    tileGroups: [4, 1],
    example: [
      { suit: 'wind', value: 'N' }, { suit: 'wind', value: 'E' },
      { suit: 'wind', value: 'W' }, { suit: 'wind', value: 'S' },
      { suit: 'wind', value: 'E' }
    ]
  },
  'grw_honour_pair': {
    name: 'GRW + Honour Pair',
    tileGroups: [3, 2],
    example: [
      { suit: 'dragon', value: 'green' }, { suit: 'dragon', value: 'red' },
      { suit: 'dragon', value: 'white' },
      { suit: 'wind', value: 'E' }, { suit: 'wind', value: 'E' }
    ]
  },
  'crochet_knit': {
    name: 'Crochet + Knit',
    tileGroups: [3, 2],
    example: [
      { suit: 'char', value: 3 }, { suit: 'bam', value: 3 }, { suit: 'circ', value: 3 },
      { suit: 'char', value: 7 }, { suit: 'bam', value: 7 }
    ]
  }
};

function togglePassportOptions() {
  const overlay = document.getElementById('passportOptionsOverlay');
  if (!overlay) return;
  const willOpen = overlay.classList.contains('hidden');
  overlay.classList.toggle('hidden');
  if (willOpen) {
    renderPassportOptions();
  } else if (window.__passportGuideClosePending && window.socket && window.currentRoom) {
    window.__passportGuideClosePending = false;
    window.__passportGuideClosedOnce = true;
    window.socket.emit('passportOptionsClosed', { code: window.currentRoom });
  }
}

function renderPassportOptions() {
  const container = document.getElementById('passportOptionsContent');
  if (!container) return;

  const isMobile = window.innerWidth < 600;
  const TW = isMobile ? 18 : 24;
  const TH = isMobile ? 25 : 34;

  function tileNumLabel(tile) {
    if (['char', 'bam', 'circ'].includes(tile.suit)) return String(tile.value);
    if (tile.suit === 'wind') return tile.value;
    return '';
  }

  function renderOneTile(tile) {
    const art = getTileArt(tile, TW, TH, true);
    const num = tileNumLabel(tile);
    const badge = num ? `<span class="po-tile-num">${num}</span>` : '';
    const whiteDragonClass = tile.suit === 'dragon' && tile.value === 'white' ? ' po-white-dragon' : '';
    return `<span class="passport-option-tile${whiteDragonClass}">${art}${badge}</span>`;
  }

  function renderTiles(tiles, groups) {
    if (!groups) return tiles.map(renderOneTile).join('');
    let html = '';
    let idx = 0;
    groups.forEach((size, gi) => {
      if (gi > 0) html += '<span class="po-tile-sep"></span>';
      for (let i = 0; i < size; i++) html += renderOneTile(tiles[idx++]);
    });
    return html;
  }

  const sections = [
    {
      title: '9-Card Combinations', cols: 3,
      keys: [
        'three_chows_diff_suits', 'three_chows_same_suit',
        'three_mixed_chows'
      ]
    },
    {
      title: '6-Card Combinations', cols: 3,
      keys: ['three_pairs_same_suit', 'three_pairs_diff_suits', 'three_knits_same_two_suits']
    },
    {
      title: '5-Card Combinations', cols: 4,
      keys: ['honour_pung_honour_pair', 'news_plus_wind', 'grw_honour_pair']
    }
  ];

  let html = '<div class="passport-options-layout">';
  sections.forEach(section => {
    html += `<div class="passport-group">`;
    html += `<div class="passport-group-title">${section.title}</div>`;
    html += `<div class="passport-group-grid${section.cols === 4 ? ' passport-group-grid-4' : ''}">`;
    section.keys.forEach(key => {
      const info = PASSPORT_OPTION_INFO[key];
      if (!info) return;
      html += `<div class="passport-option-card">`;
      html += `<div class="passport-option-title">${info.name}</div>`;
      html += `<div class="passport-option-tiles">${renderTiles(info.example, info.tileGroups)}</div>`;
      html += `</div>`;
    });
    html += `</div></div>`;
  });
  html += '</div>';

  container.innerHTML = html;
}

// ── EXPOSE GLOBALS ────────────────────────────────────

window.PASSPORT_KEYS                = PASSPORT_KEYS;
window.ACTIVE_PASSPORT_KEYS         = ACTIVE_PASSPORT_KEYS;
window.checkPassportFromArrangement = checkPassportFromArrangement;
window.anyPassportSatisfied         = anyPassportSatisfied;
window.getPassportClaim             = getPassportClaim;
window.clearPassportClaim           = clearPassportClaim;
window.openPassportSelector         = openPassportSelector;
window.closePassportSelector        = closePassportSelector;
window.confirmPassportAndArrange    = confirmPassportAndArrange;
window.cancelPassportSelector       = cancelPassportSelector;
window.onGameModeChange             = onGameModeChange;
window.getSelectedPassportEnabled   = getSelectedPassportEnabled;
window.showWaitingModeBadge         = showWaitingModeBadge;
window.hideLobbyModeSelector        = hideLobbyModeSelector;
window.updatePassportBadge          = updatePassportBadge;
window.togglePassportOptions        = togglePassportOptions;
window.renderPassportOptions        = renderPassportOptions;
window.applyPassportDeadHandUI      = applyPassportDeadHandUI;
