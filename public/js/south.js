// ═══════════════════════════════════════════════════════
// SOUTH ROUND LOGIC
// ═══════════════════════════════════════════════════════

function getSouthSocket() {
  return (typeof window !== 'undefined' && window.socket) ? window.socket : null;
}

/**
 * humanPass
 * Called by the "Pass" button during an exchange phase.
 * It submits the selected exchange tiles to the server.
 */
function humanPass() {
  const selectedCount = G.selectedExchangeTiles ? G.selectedExchangeTiles.length : 0;
  const isAmericanBlind = !!(G.americanRoundEnabled && /^charleston_[12]_3$/.test(G.globalPhase || ''));
  const isAmericanCourtesy = !!(G.americanRoundEnabled && G.globalPhase === 'american_courtesy_select');
  const requiredCount = isAmericanCourtesy ? (G.americanCourtesyPassCount || 0) : 3;
  const canSubmit = isAmericanBlind
    ? selectedCount >= 0 && selectedCount <= 3
    : selectedCount === requiredCount;
  if (G.selectedExchangeTiles && canSubmit) {
    if (G.americanRoundEnabled) {
      const mySeat = G.mySeat || 'south';
      const selected = G.selectedExchangeTiles
        .map(id => (G.hands[mySeat] || []).find(t => t.id === id)
          || (G.receivedExchanges?.[mySeat] || []).find(t => t.id === id))
        .filter(Boolean);
      if (selected.some(t => t.suit === 'joker')) {
        showToast?.('Jokers cannot be passed in American Mahjong.');
        return;
      }
    }
    const socketRef = getSouthSocket();
    if (!socketRef) return;
    socketRef.emit('submitExchange', { code: currentRoom, tiles: G.selectedExchangeTiles });
    G.humanPhase = 'exchange_wait';
    if (typeof renderPlayer === 'function') renderPlayer(G.mySeat || 'south');
    if (typeof renderActions === 'function') renderActions();
    if (typeof window.renderExchangePanel === 'function') window.renderExchangePanel();
    if (typeof window.renderReceivedPanel === 'function') window.renderReceivedPanel();
    // The server will respond by setting G.humanPhase to 'exchange_wait'
  }
}

/**
 * submitDealerDecision
 * Called by the Yes / No buttons in the South Round Prompt overlay 
 * (Tic Tac Toe, Walling, etc.)
 */
function submitDealerDecision(decision) {
  const socketRef = getSouthSocket();
  if (!socketRef) return;
  socketRef.emit('dealerExchangeDecision', { code: currentRoom, decision });
  document.getElementById('southDealerPromptOverlay').classList.add('hidden');
}

// ── EXCHANGE ANIMATIONS ────────────────────────────
let _southExchangeAnimationBound = false;
function bindSouthExchangeAnimations() {
  const liveSocket = getSouthSocket();
  if (!liveSocket || _southExchangeAnimationBound) return false;
  _southExchangeAnimationBound = true;
  liveSocket.on('exchangeAnimations', (data) => {
    if (typeof FX !== 'undefined' && FX.exchangeAnimate) {
      requestAnimationFrame(() => {
        FX.exchangeAnimate(data, () => {
          // The server will naturally broadcast the next state after the delay
        });
      });
    }
  });
  return true;
}

if (!bindSouthExchangeAnimations()) {
  window.addEventListener('load', bindSouthExchangeAnimations, { once: true });
}

let lastGlobalPhase = null;
function detectPhaseChange(currentPhase) {
  if (currentPhase !== lastGlobalPhase) {
    lastGlobalPhase = currentPhase;
  }
}

// Hook into the main gameState listener in client-v2.js by adding this call to state processing
window.southDetectPhaseChange = detectPhaseChange;

// ── CARD SELECTION ────────────────────────────────────

var _southCardViewOpen = false;
var _myChosenSouthCard = null;

function getSharedGameState() {
  return (typeof G !== 'undefined') ? G : (typeof window !== 'undefined' ? window.G : null);
}

function getSouthPreviewOwnWindKey() {
  const state = getSharedGameState();
  if (typeof getPlayerWindKey === 'function') {
    return getPlayerWindKey(state || null, 'south');
  }
  return 'wind-S';
}

function southPreviewRun(suit, start, end) {
  const tiles = [];
  for (let value = start; value <= end; value++) tiles.push(`${suit}-${value}`);
  return tiles;
}

function southPreviewPung(key) {
  return [key, key, key];
}

function southPreviewPair(key) {
  return [key, key];
}

function southPreviewSingle(key) {
  return [key];
}

function southPreviewMixedRun(start, order) {
  return order.map((suit, idx) => `${suit}-${start + idx}`);
}

function southPreviewCrochet(value) {
  return [`char-${value}`, `bam-${value}`, `circ-${value}`];
}

function southPreviewKnitPair(value, suits) {
  return suits.map(suit => `${suit}-${value}`);
}

function buildSouthCardPreview(card) {
  if (!card || !card.id) return [];

  const ownWind = getSouthPreviewOwnWindKey();

  switch (card.id) {
    case 'hitlers_blunder':
      return [
        ...southPreviewSingle('dragon-green'),
        ...southPreviewSingle('dragon-red'),
        ...southPreviewSingle('dragon-white'),
        ...southPreviewSingle('wind-E'),
        ...southPreviewSingle('wind-S'),
        ...southPreviewSingle('wind-W'),
        ...southPreviewSingle('wind-N'),
        ...southPreviewRun('char', 1, 7),
      ];
    case 'heavenly_twins':
      return [1, 2, 3, 4, 5, 6, 7].flatMap(v => southPreviewPair(`bam-${v}`));
    case 'imperial_jade':
      return [
        ...southPreviewPung('dragon-green'),
        ...southPreviewPung('bam-2'),
        ...southPreviewPung('bam-3'),
        ...southPreviewPung('bam-4'),
        ...southPreviewPair('bam-6'),
      ];
    case 'four_blessings':
      return [
        ...southPreviewPung('wind-E'),
        ...southPreviewPung('wind-S'),
        ...southPreviewPung('wind-W'),
        ...southPreviewPung('wind-N'),
        ...southPreviewPair('dragon-red'),
      ];
    case 'unique_wonder':
      return [
        'char-1', 'char-9', 'bam-1', 'bam-9', 'circ-1', 'circ-9',
        'wind-E', 'wind-S', 'wind-W', 'wind-N',
        'dragon-green', 'dragon-red', 'dragon-white', 'dragon-red',
      ];
    case 'royal_ruby':
      return [
        ...southPreviewPung('dragon-red'),
        ...southPreviewPung('bam-1'),
        ...southPreviewPung('bam-5'),
        ...southPreviewPung('bam-7'),
        ...southPreviewPair('bam-9'),
      ];
    case 'lily_of_the_valley':
      return [
        ...southPreviewPung('dragon-green'),
        ...southPreviewPung('dragon-white'),
        ...southPreviewPung('bam-2'),
        ...southPreviewPung('bam-3'),
        ...southPreviewPair('bam-4'),
      ];
    case 'red_lily':
      return [
        ...southPreviewPung('dragon-red'),
        ...southPreviewPung('dragon-white'),
        ...southPreviewPung('bam-1'),
        ...southPreviewPung('bam-5'),
        ...southPreviewPair('bam-7'),
      ];
    case 'apple_blossom':
      return [
        ...southPreviewPung('dragon-white'),
        ...southPreviewPair('dragon-green'),
        ...southPreviewMixedRun(1, ['char', 'bam', 'circ']),
        ...southPreviewMixedRun(4, ['bam', 'circ', 'char']),
        ...southPreviewMixedRun(7, ['circ', 'char', 'bam']),
      ];
    case 'windy_chows':
      return [
        ...southPreviewRun('char', 1, 3),
        ...southPreviewRun('bam', 4, 6),
        ...southPreviewRun('circ', 7, 9),
        'wind-E', 'wind-S', 'wind-W', 'wind-N', 'wind-S',
      ];
    case 'red_lantern':
      return [
        ...southPreviewPung('dragon-red'),
        ...southPreviewPung(ownWind),
        ...southPreviewRun('char', 1, 7),
        ...southPreviewSingle('char-4'),
      ];
    case 'mixed_blossom':
      return [
        ...southPreviewPung('dragon-red'),
        ...southPreviewPair('dragon-green'),
        ...southPreviewMixedRun(1, ['char', 'bam', 'circ']),
        ...southPreviewMixedRun(4, ['circ', 'char', 'bam']),
        ...southPreviewMixedRun(7, ['bam', 'circ', 'char']),
      ];
    case 'eternal_triangle':
      return [
        'wind-E', 'wind-S', 'wind-W', 'wind-N',
        'dragon-green', 'dragon-red', 'dragon-white',
        'wind-S',
        'char-5', 'char-5',
        'bam-6', 'bam-6',
        'circ-7', 'circ-7',
      ];
    case 'three_philosophers':
      return [
        'dragon-green', 'dragon-red', 'dragon-white',
        ...southPreviewPair('wind-S'),
        ...southPreviewRun('char', 1, 3),
        ...southPreviewRun('bam', 1, 3),
        ...southPreviewRun('circ', 1, 3),
      ];
    case 'mixed_pung':
      return [
        ...southPreviewPung('char-3'),
        ...southPreviewPung('bam-5'),
        ...southPreviewPung('circ-7'),
        ...southPreviewPung('dragon-green'),
        ...southPreviewPair('wind-E'),
      ];
    case 'roberts':
      return [
        'dragon-red', 'dragon-green',
        ...southPreviewMixedRun(1, ['char', 'bam', 'circ']),
        ...southPreviewMixedRun(2, ['bam', 'circ', 'char']),
        ...southPreviewMixedRun(3, ['circ', 'char', 'bam']),
        ...southPreviewMixedRun(4, ['char', 'circ', 'bam']),
      ];
    case 'gerties_garter':
      return [
        ...southPreviewRun('char', 1, 7),
        ...southPreviewRun('bam', 1, 7),
      ];
    case 'sparrows_sanctuary':
      return [
        'bam-1', 'bam-1', 'bam-1', 'bam-1',
        'bam-2', 'bam-2',
        'bam-3', 'bam-3',
        'bam-4', 'bam-4',
        'bam-6', 'bam-6',
        'bam-8', 'bam-8',
      ];
    case 'gretas_garden':
      return [
        'wind-E', 'wind-S', 'wind-W', 'wind-N',
        'dragon-green', 'dragon-red', 'dragon-white',
        ...southPreviewRun('bam', 1, 7),
      ];
    case 'buried_treasure_d':
      return [
        ...southPreviewPung('char-2'),
        ...southPreviewPung('char-4'),
        ...southPreviewPung('char-6'),
        ...southPreviewPung('dragon-white'),
        ...southPreviewPair('char-8'),
      ];
    case 'run_pung_pair':
      return [
        ...southPreviewRun('char', 1, 9),
        ...southPreviewPung('char-5'),
        ...southPreviewPair('char-7'),
      ];
    case 'dragon_fly_1':
      return [
        'dragon-green', 'dragon-red', 'dragon-white',
        ...southPreviewPung('char-3'),
        ...southPreviewPung('bam-4'),
        ...southPreviewPung('circ-5'),
        ...southPreviewPair('bam-7'),
      ];
    case 'all_pair_jade':
      return [
        ...southPreviewPair('dragon-green'),
        'bam-2', 'bam-2', 'bam-2', 'bam-2',
        ...southPreviewPair('bam-3'),
        ...southPreviewPair('bam-4'),
        ...southPreviewPair('bam-6'),
        ...southPreviewPair('bam-8'),
      ];
    case 'buried_treasure':
      return [
        ...southPreviewRun('char', 1, 3),
        ...southPreviewRun('char', 4, 6),
        ...southPreviewRun('char', 7, 9),
        ...southPreviewPung('dragon-red'),
        ...southPreviewPair('wind-E'),
      ];
    case 'all_winds_dragons':
      return [
        ...southPreviewPung('wind-E'),
        ...southPreviewPung('wind-S'),
        ...southPreviewPung('dragon-green'),
        ...southPreviewPung('dragon-red'),
        ...southPreviewPair('dragon-white'),
      ];
    case 'golden_staircase':
      return [
        ...southPreviewRun('char', 1, 9),
        ...southPreviewPung('wind-S'),
        ...southPreviewPair('dragon-green'),
      ];
    case 'all_pair_ruby_jade':
      return [
        ...southPreviewPair('dragon-red'),
        ...southPreviewPair('dragon-green'),
        ...southPreviewPair('bam-1'),
        ...southPreviewPair('bam-2'),
        ...southPreviewPair('bam-5'),
        ...southPreviewPair('bam-6'),
        ...southPreviewPair('bam-8'),
      ];
    case 'ringlet':
      return [
        ...southPreviewPung('dragon-red'),
        ...southPreviewRun('char', 1, 3),
        ...southPreviewMixedRun(4, ['char', 'bam', 'circ']),
        ...southPreviewCrochet(7),
        ...southPreviewKnitPair(9, ['char', 'bam']),
      ];
    case 'windy_nines':
      return [
        ...southPreviewPung('char-9'),
        ...southPreviewPung('bam-9'),
        ...southPreviewPung('circ-9'),
        'wind-E', 'wind-S', 'wind-W', 'wind-N', 'wind-S',
      ];
    case 'all_pair_hand':
      return [
        ...southPreviewPair('char-1'),
        ...southPreviewPair('char-2'),
        ...southPreviewPair('char-3'),
        ...southPreviewPair('char-4'),
        ...southPreviewPair('wind-E'),
        ...southPreviewPair('dragon-red'),
        ...southPreviewPair('dragon-green'),
      ];
    case 'ordinary_suit_hand':
      return [
        ...southPreviewRun('char', 1, 3),
        ...southPreviewRun('char', 4, 6),
        ...southPreviewPung('char-7'),
        ...southPreviewPung('dragon-green'),
        ...southPreviewPair('wind-E'),
      ];
    case 'windy_ones':
      return [
        ...southPreviewPung('char-1'),
        ...southPreviewPung('bam-1'),
        ...southPreviewPung('circ-1'),
        'wind-E', 'wind-S', 'wind-W', 'wind-N', 'wind-S',
      ];
    case 'dirty_pairs':
      return [
        ...southPreviewPair('char-2'),
        ...southPreviewPair('char-5'),
        ...southPreviewPair('bam-3'),
        ...southPreviewPair('circ-7'),
        ...southPreviewPair('wind-E'),
        ...southPreviewPair('dragon-red'),
        ...southPreviewPair('dragon-white'),
      ];
    case 'willingdon_club':
      return [
        'dragon-green', 'dragon-red', 'dragon-white',
        'wind-N', 'wind-E', 'wind-W', 'wind-S',
        'char-8',
        'bam-1', 'bam-2',
        'circ-1', 'circ-1', 'circ-9', 'circ-7',
      ];
    case 'bomb_shell':
      return [
        ...southPreviewRun('char', 1, 3),
        ...southPreviewRun('bam', 4, 6),
        ...southPreviewRun('circ', 7, 9),
        'dragon-green', 'dragon-red', 'dragon-white',
        ...southPreviewPair('wind-S'),
      ];
    case 'little_robert':
      return [
        ...southPreviewRun('char', 1, 3),
        ...southPreviewRun('char', 4, 6),
        ...southPreviewRun('char', 7, 9),
        ...southPreviewPung('char-5'),
        ...southPreviewPair('char-7'),
      ];
    case 'triple_knitting':
      return [
        ...southPreviewCrochet(1),
        ...southPreviewCrochet(3),
        ...southPreviewCrochet(5),
        ...southPreviewCrochet(7),
        ...southPreviewKnitPair(9, ['char', 'bam']),
      ];
    case 'little_bastard':
      return [
        ...southPreviewRun('char', 1, 3),
        ...southPreviewRun('bam', 1, 3),
        ...southPreviewRun('circ', 1, 3),
        ...southPreviewMixedRun(4, ['char', 'bam', 'circ']),
        ...southPreviewPair('char-9'),
      ];
    case 'silly_bee':
      return [
        ...southPreviewRun('char', 1, 3),
        ...southPreviewRun('bam', 1, 3),
        ...southPreviewRun('circ', 1, 3),
        ...southPreviewMixedRun(4, ['char', 'bam', 'circ']),
        ...southPreviewPair('bam-5'),
      ];
    case 'western_command':
      return [
        ...southPreviewPung('dragon-red'),
        ...southPreviewPung('wind-S'),
        ...southPreviewPung('char-7'),
        ...southPreviewRun('bam', 1, 3),
        ...southPreviewPair('circ-5'),
      ];
    case 'all_honour_hand':
      return [
        ...southPreviewPung('char-1'),
        ...southPreviewPung('char-9'),
        ...southPreviewPung('wind-E'),
        ...southPreviewPung('dragon-red'),
        ...southPreviewPair('dragon-green'),
      ];
    case 'heads_tails':
      return [
        ...southPreviewPung('char-1'),
        ...southPreviewPung('bam-1'),
        ...southPreviewPung('circ-9'),
        ...southPreviewPung('char-9'),
        ...southPreviewPair('wind-S'),
      ];
    case 'purity_hand':
      return [
        ...southPreviewPung('char-1'),
        ...southPreviewPung('char-2'),
        ...southPreviewPung('char-3'),
        ...southPreviewPung('char-4'),
        ...southPreviewPair('char-5'),
      ];
    case 'all_pair_major':
      return [
        ...southPreviewPair('char-1'),
        ...southPreviewPair('char-9'),
        ...southPreviewPair('bam-1'),
        ...southPreviewPair('bam-9'),
        ...southPreviewPair('wind-E'),
        ...southPreviewPair('dragon-red'),
        ...southPreviewPair('dragon-green'),
      ];
    case 'chinese_odds':
      return [
        ...southPreviewPung('char-1'),
        ...southPreviewPung('char-3'),
        ...southPreviewPung('char-5'),
        ...southPreviewPung('char-7'),
        ...southPreviewPair('char-9'),
      ];
    case 'windy_dragons':
      return [
        ...southPreviewPung('dragon-green'),
        ...southPreviewPung('dragon-red'),
        ...southPreviewPair('wind-E'),
        ...southPreviewPair('wind-S'),
        ...southPreviewPair('wind-W'),
        ...southPreviewPair('wind-N'),
      ];
    case 'gates_of_heaven':
      return [
        ...southPreviewPung('char-1'),
        ...southPreviewRun('char', 2, 8),
        ...southPreviewPung('char-9'),
        ...southPreviewPair('char-5'),
      ];
    case 'hovering_angels':
      return [
        ...southPreviewPung('wind-S'),
        ...southPreviewPair('dragon-green'),
        ...southPreviewRun('char', 1, 3),
        ...southPreviewRun('bam', 1, 3),
        ...southPreviewRun('circ', 1, 3),
      ];
    case 'windy_wonders':
      return [
        ...southPreviewPung('wind-E'),
        ...southPreviewPair('wind-S'),
        ...southPreviewMixedRun(1, ['char', 'bam', 'circ']),
        ...southPreviewMixedRun(4, ['circ', 'char', 'bam']),
        ...southPreviewMixedRun(7, ['bam', 'circ', 'char']),
      ];
    case 'knitting':
      return [
        'char-1', 'bam-1',
        'char-2', 'bam-2',
        'char-3', 'bam-3',
        'char-5', 'bam-5',
        'char-6', 'bam-6',
        'char-7', 'bam-7',
        'char-9', 'bam-9',
      ];
    case 'dragon_fly_2':
      return [
        ...southPreviewPung('dragon-red'),
        'dragon-green',
        'dragon-white',
        ...southPreviewMixedRun(1, ['char', 'bam', 'circ']),
        ...southPreviewMixedRun(4, ['bam', 'circ', 'char']),
        ...southPreviewMixedRun(7, ['circ', 'char', 'bam']),
      ];
    case 'seventh_heaven':
      return [
        ...southPreviewRun('bam', 1, 7),
        'wind-E', 'wind-S', 'wind-W', 'wind-N',
        'dragon-green', 'dragon-red', 'dragon-white',
      ];
    case 'windy_chee':
      return [
        ...southPreviewRun('char', 1, 3),
        ...southPreviewRun('bam', 4, 6),
        ...southPreviewRun('circ', 7, 9),
        'wind-E', 'wind-S', 'wind-W', 'wind-N', 'wind-S',
      ];
    case 'three_scholars':
      return [
        ...southPreviewPung('dragon-green'),
        ...southPreviewPung('dragon-red'),
        ...southPreviewPung('dragon-white'),
        ...southPreviewRun('char', 1, 3),
        ...southPreviewPair('wind-E'),
      ];
    case 'wriggly_snake':
      return [
        ...southPreviewRun('char', 1, 9),
        'wind-E', 'wind-S', 'wind-W', 'wind-N',
        'char-5',
      ];
    default:
      return [];
  }
}

function southPreviewTileToFilename(tileKey) {
  const [suit, rawValue] = tileKey.split('-');
  if (suit === 'char') return `Man${rawValue}.svg`;
  if (suit === 'bam') return `Sou${rawValue}.svg`;
  if (suit === 'circ') return `Pin${rawValue}.svg`;
  if (suit === 'wind') return ({ E: 'Ton', S: 'Nan', W: 'Shaa', N: 'Pei' })[rawValue] + '.svg';
  if (suit === 'dragon') return ({ green: 'Hatsu', red: 'Chun', white: 'Haku' })[rawValue] + '.svg';
  return 'Blank.svg';
}

function southPreviewTileAssetUrl(tileKey) {
  const version = (typeof TILE_ART_VERSION !== 'undefined') ? TILE_ART_VERSION : '1';
  return `/images/tiles/${southPreviewTileToFilename(tileKey)}?v=${version}`;
}

function southPreviewTileClass(tileKey) {
  const [suit, rawValue] = tileKey.split('-');
  return `south-card-preview-img--${suit} south-card-preview-img--${suit}-${rawValue}`;
}

function getSouthPreviewCornerMark(tileKey) {
  const [suit, rawValue] = tileKey.split('-');
  if (suit === 'char' || suit === 'bam' || suit === 'circ') {
    return { text: rawValue, className: `south-card-corner--${suit}` };
  }
  if (suit === 'wind') {
    return { text: rawValue, className: 'south-card-corner--wind' };
  }
  if (suit === 'dragon') {
    const map = { green: 'G', red: 'R', white: 'W' };
    return { text: map[rawValue] || '', className: 'south-card-corner--dragon' };
  }
  return null;
}

function renderSouthCardPreview(card) {
  const previewKeys = buildSouthCardPreview(card);
  if (!previewKeys.length) return '';
  return `
    <div class="south-card-preview" aria-hidden="true">
      ${previewKeys.map(tileKey => {
        const mark = getSouthPreviewCornerMark(tileKey);
        return `
          <span class="south-card-preview-tile">
            <span class="south-card-preview-tile-face">
              ${mark ? `<span class="south-card-preview-corner ${mark.className}">${mark.text}</span>` : ''}
              <img class="${southPreviewTileClass(tileKey)}" src="${southPreviewTileAssetUrl(tileKey)}" alt="">
            </span>
          </span>
        `;
      }).join('')}
    </div>
  `;
}

function renderSouthCardOption(card, extraClass, clickable = true) {
  const clickAttr = clickable ? ` onclick="selectSouthCard('${card.id}')"` : '';
  return `
    <div class="south-card-option ${extraClass || ''}"${clickAttr}>
      <div class="south-card-name">${card.name}</div>
      ${renderSouthCardPreview(card)}
      <div class="south-card-desc">${card.description}</div>
      <div class="south-card-points">${card.scoring.base.toLocaleString()} pts</div>
    </div>
  `;
}

function showSouthCardSelectOverlay(cardOptions, alreadyChosen) {
  const overlay = document.getElementById('southCardSelectOverlay');
  const list = document.getElementById('southCardOptionsList');
  const msg = document.getElementById('southCardSelectMsg');
  const title = document.getElementById('southCardSelectTitle');
  const closeX = document.getElementById('southCardCloseX');

  if (alreadyChosen) {
    if (title) title.textContent = 'Your Card';
    if (closeX) closeX.style.display = 'block';
    msg.classList.add('hidden');
    list.innerHTML = renderSouthCardOption(alreadyChosen, 'south-card-option--chosen', false);
  } else {
    _southCardViewOpen = false;
    if (title) title.textContent = 'Choose Your Card';
    if (closeX) closeX.style.display = 'none';
    msg.classList.remove('hidden');
    list.innerHTML = (cardOptions || []).map(card => renderSouthCardOption(card, '', true)).join('');
  }

  overlay.classList.remove('hidden');
}

function hideSouthCardSelectOverlay() {
  _southCardViewOpen = false;
  document.getElementById('southCardSelectOverlay').classList.add('hidden');
}

// Called by game state updates — never closes an overlay the user intentionally opened
function autoHideSouthCardSelectOverlay() {
  if (_southCardViewOpen) return;
  document.getElementById('southCardSelectOverlay').classList.add('hidden');
}

function toggleSouthCardView() {
  const overlay = document.getElementById('southCardSelectOverlay');
  if (!overlay) return;
  const state = getSharedGameState();
  const card = _myChosenSouthCard || (state && state.southChosenCard);
  if (overlay.classList.contains('hidden')) {
    if (card) {
      _southCardViewOpen = true;
      showSouthCardSelectOverlay(null, card);
    }
  } else {
    hideSouthCardSelectOverlay();
  }
}

function selectSouthCard(cardId) {
  const state = getSharedGameState();
  const opts = state && state.southCardOptions;
  if (opts) _myChosenSouthCard = opts.find(c => c.id === cardId) || null;
  const socketRef = getSouthSocket();
  if (!socketRef) return;
  socketRef.emit('selectSouthCard', { code: currentRoom, cardId });
  hideSouthCardSelectOverlay();
}

window.selectSouthCard = selectSouthCard;
window.showSouthCardSelectOverlay = showSouthCardSelectOverlay;
window.hideSouthCardSelectOverlay = hideSouthCardSelectOverlay;
window.autoHideSouthCardSelectOverlay = autoHideSouthCardSelectOverlay;
window.toggleSouthCardView = toggleSouthCardView;
