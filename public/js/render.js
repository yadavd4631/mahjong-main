// ═══════════════════════════════════════════════════════
// RENDERING
// ═══════════════════════════════════════════════════════

const SIZE_MAP = {
  lg: { w: 44, h: 62 },
  md: { w: 31, h: 44 },
  sm: { w: 23, h: 32 },
};

// Perspective map: for each mySeat, maps displaySlot → actualSeat
// Display slots: south=bottom, east=left, north=top, west=right
// Turn order: east→south→west→north (so "before me" is to my left, "after me" is to my right)
const PERSPECTIVE_MAP = {
  south: { south:'south', east:'east',  north:'north', west:'west'  },
  east:  { south:'east',  east:'north', north:'west',  west:'south' },
  north: { south:'north', east:'west',  north:'south', west:'east'  },
  west:  { south:'west',  east:'south', north:'east',  west:'north' },
};

function getDisplayMap() {
  const mySeat = G.mySeat || 'south';
  return PERSPECTIVE_MAP[mySeat] || PERSPECTIVE_MAP.south;
}

// Expose for fx.js: given an actual seat, returns the display slot
function getSeatDisplaySlot(actualSeat) {
  const displayMap = getDisplayMap();
  return Object.entries(displayMap).find(([, s]) => s === actualSeat)?.[0] || actualSeat;
}
window.getSeatDisplaySlot = getSeatDisplaySlot;

function getAmericanExchangeDirection(phase) {
  const outgoingByPhase = {
    charleston_1_1: 'right',
    charleston_1_2: 'across',
    charleston_1_3: 'left',
    charleston_2_1: 'left',
    charleston_2_2: 'across',
    charleston_2_3: 'right',
    american_courtesy_select: 'across'
  };
  const incomingByPhase = {
    charleston_1_1: 'left',
    charleston_1_2: 'left',
    charleston_1_3: 'across',
    charleston_2_1: 'right',
    charleston_2_2: 'right',
    charleston_2_3: 'across',
    american_courtesy_select: 'across'
  };
  const outgoing = outgoingByPhase[phase] || null;
  if (!outgoing) return null;
  const incoming = incomingByPhase[phase] || 'across';
  return { outgoing, incoming };
}

function tileCornerLabel(t) {
  if (['char', 'bam', 'circ'].includes(t.suit)) return String(t.value);
  if (t.suit === 'wind') return t.value;
  if (t.suit === 'dragon') return t.value === 'green' ? '發' : t.value === 'red' ? '中' : '白';
  if (t.suit === 'flower' || t.suit === 'season') return String(t.value);
  if (t.suit === 'joker') return '';
  return '';
}

function renderTile(t, { size = 'lg', selectable = false, selected = false, isStatic = false, facedown = false, draggable = false, small = false } = {}) {
  if (facedown || t.suit === 'back') return `<div class="tile-back ${size}"></div>`;
  const { w, h } = SIZE_MAP[size] || SIZE_MAP.md;
  const art = getTileArt(t, w, h, small, size);
  const corner = tileCornerLabel(t);
  const numLabel = corner ? `<div class="tile-corner">${corner}</div>` : '';
  const statCls = isStatic ? ' static' : '';
  const selCls  = selected ? ' selected' : '';
  const dragAttr = draggable
    ? `draggable="true" ondragstart="dragStart(event,${t.id})" ondragend="dragEnd(event)"`
    : '';
  const clickAttr = selectable ? `onclick="selectTile(${t.id})"` : '';
  return `<div class="tile ${size}${statCls}${selCls}" data-id="${t.id}" ${clickAttr} ${dragAttr}>
    ${numLabel}${art}
  </div>`;
}

function renderAll() {
  const displayMap = getDisplayMap(); // displaySlot → actualSeat
  Object.entries(displayMap).forEach(([displaySlot, actualSeat]) => {
    renderPlayer(actualSeat, displaySlot);
  });
  renderDiscards();
  // wallCount updated here as a fallback; primary update is in gameState handler
  const wc = document.getElementById('wallCount');
  if (wc && G.wallLeft !== undefined) wc.textContent = G.wallLeft;
  renderActions();
  if (typeof renderExchangePanel === 'function') renderExchangePanel();
  if (typeof renderReceivedPanel === 'function') renderReceivedPanel();
}

// Render actualSeat's game data into the DOM elements identified by displaySlot.
// If displaySlot is omitted, it is derived from the current perspective.
function renderPlayer(actualSeat, displaySlot) {
  if (displaySlot === undefined) {
    const displayMap = getDisplayMap();
    displaySlot = Object.entries(displayMap).find(([, s]) => s === actualSeat)?.[0] || actualSeat;
  }

  const mySeat   = G.mySeat || 'south';
  const isHuman  = actualSeat === mySeat;
  const visualActiveSeat = window.__earlyActiveSeat || G.currentPlayer;
  const isActive = visualActiveSeat === actualSeat;

  // Wind chip
  const wc = document.getElementById(`wchip-${displaySlot}`);
  if (wc) {
    wc.className = 'wind-chip' + (isActive ? ' active' : '');
    wc.textContent = WIND_CHARS[(G.windMap || {})[actualSeat] || actualSeat];
  }

  // Panel highlight
  const panel = document.getElementById(`panel-${displaySlot}`);
  if (panel) {
    if (isHuman) {
      panel.className = `player-panel bottom${isActive ? ' active' : ''}`;
    } else {
      const pos = displaySlot === 'north' ? 'top' : displaySlot === 'east' ? 'left' : 'right';
      panel.className = `player-panel ${pos}${isActive ? ' active' : ''}`;
    }
  }

  // Player name label — show "You (Wind)" for own seat, player name for others
  const nameEl = document.getElementById(`pname-${displaySlot}`);
  if (nameEl && G.windMap) {
    const windWord = G.windMap[actualSeat];
    const windCap  = windWord ? windWord.charAt(0).toUpperCase() + windWord.slice(1) : actualSeat;
    if (isHuman) {
      nameEl.textContent = `You (${windCap})`;
    } else {
      const nameInG = G.playerNames ? G.playerNames[actualSeat] : null;
      const storedName = nameInG || '';
      // Bots are named 'Bot (SeatName)' — show wind instead so it updates each game
      const isBot = !nameInG || (typeof nameInG === 'string' && nameInG.startsWith('Bot '));
      nameEl.textContent = isBot ? windCap : `${storedName} (${windCap})`;
    }
  }

  // Score
  const sc = document.getElementById(`score-${displaySlot}`);
  if (sc) sc.textContent = G.scores[actualSeat];

  // Bonus tiles — re-render when the visible tile identities change. Count alone
  // is not enough because West/North can temporarily render opponent bonuses as backs.
  const bonEl = document.getElementById(`bonus-${displaySlot}`);
  if (bonEl) {
    const bonusTiles = G.bonus[actualSeat] || [];
    const bonCount = bonusTiles.length;
    const bonusHidden = !!(G.westRoundEnabled || G.northRoundEnabled || G.northWestRoundEnabled);
    const bonusKey = bonusTiles.map(t => `${t.id}:${t.suit}:${t.value}`).join(',');
    bonEl.classList.toggle('hidden-bonus-row', bonusHidden);
    if (bonEl.dataset.key !== bonusKey || bonEl.dataset.hidden !== String(bonusHidden)) {
      bonEl.dataset.count = bonCount;
      bonEl.dataset.key = bonusKey;
      bonEl.dataset.hidden = String(bonusHidden);
      bonEl.innerHTML = bonusTiles.map(t => renderTile(t, { size: 'sm', isStatic: true })).join('');
    }
  }

  // Hand
  const handEl = document.getElementById(`hand-${displaySlot}`);
  if (!handEl) return;

  if (isHuman) {
    const isExchangePhase = G.globalPhase && (
      G.globalPhase.startsWith('charleston') || 
      G.globalPhase.startsWith('ttt_exchange') || 
      G.globalPhase.startsWith('wall_exchange') ||
      G.globalPhase === 'american_courtesy_select'
    );
    
    let renderTiles = [...G.hands[actualSeat]];
    
    if (isExchangePhase) {
      const selIds = G.selectedExchangeTiles || [];
      renderTiles = renderTiles.filter(t => !selIds.includes(t.id));
    }

    const newIds = renderTiles.map(t => t.id);
    const domIds = [...handEl.querySelectorAll('.tile[data-id]')]
      .map(el => parseInt(el.getAttribute('data-id')));
    const sameSet =
      newIds.length === domIds.length &&
      newIds.slice().sort((a, b) => a - b).join() === domIds.slice().sort((a, b) => a - b).join();

    if (!sameSet) {
      const newlyAdded = newIds.filter(id => !domIds.includes(id));
      handEl.innerHTML = renderTiles.map(t => {
        const isSelected = G.selectedTile === t.id;
        return renderTile(t, { size: 'lg', selectable: true, selected: isSelected, draggable: true });
      }).join('');
      setupDragDrop();
      // Animate newly drawn tile(s)
      if (newlyAdded.length > 0 && typeof FX !== 'undefined' && !isExchangePhase) {
        const suppressedDrawIds = window.__suppressHandDrawIds instanceof Set
          ? window.__suppressHandDrawIds
          : null;
        newlyAdded.forEach(id => {
          if (suppressedDrawIds && suppressedDrawIds.has(id)) {
            suppressedDrawIds.delete(id);
            const pendingBoughtTile = window.__pendingBoughtTile;
            const tileEl = handEl.querySelector(`.tile[data-id="${id}"]`);
            if (pendingBoughtTile && pendingBoughtTile.id === id && tileEl &&
                typeof FX !== 'undefined' && typeof FX.receiveToHand === 'function') {
              FX.receiveToHand(tileEl, pendingBoughtTile.sourceRect);
              window.__pendingBoughtTile = null;
            }
            return;
          }
          const tileEl = handEl.querySelector(`.tile[data-id="${id}"]`);
          if (tileEl) FX.draw(tileEl);
        });
      }
    } else {
      handEl.querySelectorAll('.tile[data-id]').forEach(el => {
        const id = parseInt(el.getAttribute('data-id'));
        const isSelected = G.selectedTile === id;
        el.classList.toggle('selected', isSelected);
        // Clear stale dragging state if not actively dragging this tile
        if (dragSrcId === null || dragSrcId !== id) el.classList.remove('dragging');
      });
    }
  } else {
    // Opponent: facedown backs — only re-render if count changed
    const newCount = G.hands[actualSeat].length;
    const prevCount = parseInt(handEl.dataset.count || 0);
    if (prevCount !== newCount) {
      handEl.dataset.count = newCount;
      handEl.innerHTML = G.hands[actualSeat].map(() => `<div class="tile-back sm"></div>`).join('');
      // Animate draw: exactly one tile was added (not initial deal)
      if (newCount === prevCount + 1 && prevCount > 0 && typeof FX !== 'undefined') {
        const newTileEl = handEl.lastElementChild;
        if (newTileEl) {
          const r = newTileEl.getBoundingClientRect();
          if (r.width > 0) {
            FX.drawBot(newTileEl);
          } else {
            // Hand row is hidden on mobile — animate to panel center instead
            const panelEl = handEl.closest('.player-panel');
            if (panelEl) {
              const pr = panelEl.getBoundingClientRect();
              const tW = 17, tH = 24;
              const vv = window.visualViewport;
              const proxyL = Math.round(pr.left + pr.width / 2 - tW / 2 - (vv ? vv.offsetLeft : 0));
              const proxyT = Math.round(pr.top + 4 - (vv ? vv.offsetTop : 0));
              const proxy = document.createElement('div');
              proxy.style.cssText = `position:fixed;left:${proxyL}px;top:${proxyT}px;width:${tW}px;height:${tH}px;pointer-events:none;z-index:1;opacity:0;`;
              document.body.appendChild(proxy);
              FX.drawBot(proxy);
              setTimeout(() => { if (proxy.parentNode) proxy.parentNode.removeChild(proxy); }, 600);
            }
          }
        }
      }
    }
  }

  // Displayed sets — only re-render if set count or tile IDs changed
  const dispSize = isHuman ? 'md' : 'sm';
  const dispEl   = document.getElementById(`disp-${displaySlot}`);
  if (dispEl) {
    const visibleSets = [
      ...(G.displayed[actualSeat] || []),
      ...((G.concealedKongs && G.concealedKongs[actualSeat]) || []),
    ];
    const exchangeKey = G._jokerExchangeMode ? `jx:${G._jokerExchangeTileId || ''}` : '';
    const dispKey     = `${visibleSets.flat().map(t => t.id).join(',')}|${exchangeKey}`;
    if (dispEl.dataset.key !== dispKey) {
      const prevSetCount = parseInt(dispEl.dataset.setCount ?? -1);
      const newSetCount  = visibleSets.length;
      dispEl.dataset.key      = dispKey;
      dispEl.dataset.setCount = newSetCount;
      dispEl.innerHTML = visibleSets.map((set, setIndex) =>
        `<div class="set-group">${set.map(t => {
          const isExchangeJoker = !!(G.americanRoundEnabled && G._jokerExchangeMode && t.suit === 'joker' && !(G.concealedKongs?.[actualSeat] || []).some(kong => kong.some(kt => kt.id === t.id)));
          const html = renderTile(t, { size: dispSize, isStatic: true, small: true });
          if (!isExchangeJoker) return html;
          const cls = G._jokerExchangeTileId ? ' joker-exchange-target' : ' joker-exchange-pending';
          return html.replace('class="tile ', `class="tile${cls} `)
            .replace('>', ` onclick="clickExposedJoker('${actualSeat}',${setIndex},${t.id})" title="Exchange this joker">`);
        }).join('')}</div>`
      ).join('');

      // Play claim sound when any player gains a new exposed set
      if (newSetCount > prevSetCount && prevSetCount >= 0 && typeof FX !== 'undefined') {
        const newSet = visibleSets[newSetCount - 1];
        if (newSet && newSet.length >= 3) {
          const isPung = newSet.every(t => t.suit === newSet[0].suit && t.value === newSet[0].value);
          if (isHuman) {
            // Human pung/chow FX already fired from humanPung/humanChow;
            // only fire here if it wasn't (e.g. re-render edge cases)
          } else {
            FX.opponentClaim(isPung, dispEl);
          }
        }
      }
    }
  }
}

function renderDiscards() {
  const el = document.getElementById('discardPool');
  if (!el) return;
  const lastId = G.lastDiscard ? G.lastDiscard.id : -1;
  const mySeat = G.mySeat || 'south';
  const discards = G.globalDiscards || [];
  
  if (G.globalPhase) {
    let msg = '';
    const eastActor = (G.playerNames && G.windMap) ? 
        Object.keys(G.windMap).find(k => G.windMap[k] === 'east') : 'east';
    const eastName = (eastActor && G.playerNames && G.playerNames[eastActor]) || 'East';
    const isDealerPrompt = !G.americanRoundEnabled && (G.globalPhase.endsWith('_prompt') || G.globalPhase.endsWith('_prompt_more'));

    const charlestonMappings = {
      'charleston_1': {east:'south', south:'east', north:'west', west:'north'},
      'charleston_2': {east:'north', north:'east', south:'west', west:'south'},
      'charleston_3': {east:'west', west:'east', south:'north', north:'south'},
      'charleston_1_1': {east:'south', south:'west', west:'north', north:'east'},
      'charleston_1_2': {east:'west', west:'east', south:'north', north:'south'},
      'charleston_1_3': {east:'north', north:'west', west:'south', south:'east'},
      'charleston_2_1': {east:'north', north:'west', west:'south', south:'east'},
      'charleston_2_2': {east:'west', west:'east', south:'north', north:'south'},
      'charleston_2_3': {east:'south', south:'west', west:'north', north:'east'}
    };

    let passToName = '';
    let passToWind = '';
    if (G.globalPhase.startsWith('charleston')) {
      const mapping = charlestonMappings[G.globalPhase] || charlestonMappings.charleston_1;
      const targetSeat = mapping[mySeat];
      const fallbackName = targetSeat.charAt(0).toUpperCase() + targetSeat.slice(1);
      passToName = (G.playerNames && G.playerNames[targetSeat]) || fallbackName;
      if (passToName.startsWith('Bot (')) passToName = passToName.replace('Bot (', '').replace(')', '');
      passToWind = fallbackName;
    }

    if (G.globalPhase === 'charleston_1_1') msg = 'Charleston 1-1<br/><span style="font-size:16px;font-weight:normal;">Pass 3 tiles to the right.</span>';
    else if (G.globalPhase === 'charleston_1_2') msg = 'Charleston 1-2<br/><span style="font-size:16px;font-weight:normal;">Pass 3 tiles across.</span>';
    else if (G.globalPhase === 'charleston_1_3') msg = 'Charleston 1-3 (optional blind pass)<br/><span style="font-size:16px;font-weight:normal;">Pass 3 tiles to the left. Select 0-3 from your rack; any unselected tiles are passed blind.</span>';
    else if (G.globalPhase === 'american_charleston_2_prompt') msg = 'Continue Charleston?<br/><span style="font-size:16px;font-weight:normal;">All players must agree to play Charleston 2.</span>';
    else if (G.globalPhase === 'charleston_2_1') msg = 'Charleston 2-1<br/><span style="font-size:16px;font-weight:normal;">Pass 3 tiles to the left.</span>';
    else if (G.globalPhase === 'charleston_2_2') msg = 'Charleston 2-2<br/><span style="font-size:16px;font-weight:normal;">Pass 3 tiles across.</span>';
    else if (G.globalPhase === 'charleston_2_3') msg = 'Charleston 2-3 (optional blind pass)<br/><span style="font-size:16px;font-weight:normal;">Pass 3 tiles to the right. Select 0-3 from your rack; any unselected tiles are passed blind.</span>';
    else if (G.globalPhase === 'american_courtesy_prompt') msg = 'Courtesy Pass<br/><span style="font-size:16px;font-weight:normal;">Choose how many tiles you are willing to exchange with your opposite player.</span>';
    else if (G.globalPhase === 'american_courtesy_select') {
      const oppositeSeat = ({ east: 'west', west: 'east', south: 'north', north: 'south' })[mySeat];
      const oppositeCount = G.americanCourtesyCounts?.[oppositeSeat] ?? 0;
      const finalCount = G.americanCourtesyPassCount || 0;
      const finalWord = finalCount === 1 ? 'tile' : 'tiles';
      msg = `Courtesy Pass<br/><span style="font-size:16px;font-weight:normal;">Player across chose ${oppositeCount}. Since ${finalCount} is the lower number, ${finalCount} ${finalWord} will be exchanged. Select exactly ${finalCount} ${finalWord}.</span>`;
    }
    else if (G.globalPhase.startsWith('charleston_1')) msg = `Charleston (1/3)<br/><span style="font-size:16px;font-weight:normal;">Select 3 tiles to pass to ${passToName} (${passToWind})</span>`;
    else if (G.globalPhase.startsWith('charleston_2')) msg = `Charleston (2/3)<br/><span style="font-size:16px;font-weight:normal;">Select 3 tiles to pass to ${passToName} (${passToWind})</span>`;
    else if (G.globalPhase.startsWith('charleston_3')) msg = `Charleston (3/3)<br/><span style="font-size:16px;font-weight:normal;">Select 3 tiles to pass to ${passToName} (${passToWind})</span>`;
    else if (G.globalPhase === 'ttt_prompt' || G.globalPhase === 'ttt_prompt_more') msg = isDealerPrompt && eastActor !== mySeat ? `Waiting for ${eastName} (East) to decide on Tic Tac Toe...` : `${G.globalPhase === 'ttt_prompt_more' ? 'Tic Tac Toe x2?' : 'Play Tic Tac Toe?'}<br/><span style="font-size:16px;font-weight:normal;">${G.globalPhase === 'ttt_prompt_more' ? 'Do you want to do it 2 more times?' : 'Do you want to initiate Tic Tac Toe?'}</span>`;
    else if (G.globalPhase === 'ttt_exchange' || G.globalPhase === 'ttt_exchange_more') msg = 'Tic Tac Toe!<br/><span style="font-size:16px;font-weight:normal;">Select 1 tile for each player.</span>';
    else if (G.globalPhase === 'wall_prompt' || G.globalPhase === 'wall_prompt_more') msg = isDealerPrompt && eastActor !== mySeat ? `Waiting for ${eastName} (East) to decide on Walling...` : `${G.globalPhase === 'wall_prompt_more' ? 'Walling Phase x2?' : 'Walling Phase?'}<br/><span style="font-size:16px;font-weight:normal;">${G.globalPhase === 'wall_prompt_more' ? 'Do you want to do it 2 more times?' : 'Do you want to exchange tiles with the wall?'}</span>`;
    else if (G.globalPhase === 'wall_exchange' || G.globalPhase === 'wall_exchange_more') msg = 'Walling Phase<br/><span style="font-size:16px;font-weight:normal;">Select 3 tiles to exchange with the Wall.</span>';
    else if (G.globalPhase === 'north_west_joker_select') msg = eastActor !== mySeat ? `Waiting for ${eastName} (East) to choose the joker...` : 'Choose Joker<br/><span style="font-size:16px;font-weight:normal;">Pick a number from 2 to 8.</span>';

    if (msg) {
      const [title, subtitleHtml = ''] = msg.split('<br/>');
      const subtitle = subtitleHtml.replace(/^<span[^>]*>/, '').replace(/<\/span>$/, '');
      const showDealerDecision = isDealerPrompt && eastActor === mySeat;
      const showAmericanCharlestonPrompt = G.globalPhase === 'american_charleston_2_prompt' && G.humanPhase !== 'exchange_wait';
      const showCourtesyPrompt = G.globalPhase === 'american_courtesy_prompt' && G.humanPhase !== 'exchange_wait';
      const waitingBadge = G.humanPhase === 'exchange_wait'
        ? '<div class="phase-center-status">Waiting For Others</div>'
        : '';
      const decisionActions = showAmericanCharlestonPrompt
        ? `<div class="phase-center-actions">
            <button class="btn btn-outline" onclick="submitAmericanCharleston2Decision('no')">No</button>
            <button class="btn btn-rose" onclick="submitAmericanCharleston2Decision('yes')">Yes</button>
          </div>`
        : showCourtesyPrompt
          ? `<div class="phase-center-actions">
              ${[0, 1, 2, 3].map(n => `<button class="btn btn-outline" onclick="submitAmericanCourtesyCount(${n})">${n}</button>`).join('')}
            </div>`
          : showDealerDecision
        ? `<div class="phase-center-actions">
            <button class="btn btn-outline" onclick="submitDealerDecision('no')">No / Stop</button>
            <button class="btn btn-rose" onclick="submitDealerDecision('yes')">Yes</button>
          </div>`
        : '';
      const kicker = G.americanRoundEnabled ? 'American Mahjong' : G.northWestRoundEnabled ? 'North (West)' : G.westRoundEnabled ? 'West Round' : 'South Round';

      // Mobile landscape: render pool as three columns (FROM | card | TO) so
      // the exchange sections live inside the pool and need no overlay or fixed positioning.
      const isActualExchangePhase =
        G.globalPhase.startsWith('charleston') ||
        G.globalPhase.startsWith('ttt_exchange') ||
        G.globalPhase.startsWith('wall_exchange') ||
        G.globalPhase === 'american_courtesy_select';
      if (window.innerHeight <= 500 && isActualExchangePhase) {
        // Inline styles on every element so base CSS min-width/padding never wins.
        // Percentages make the layout adapt to any phone screen.
        const secStyle = 'flex:0 0 27%;max-width:27%;min-width:0;width:27%;overflow:hidden;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;gap:2px;padding:4px 3px;border-radius:10px;background:rgba(255,255,255,0.76);';
        const slotsStyle = 'display:flex;flex-direction:row;flex-wrap:nowrap;justify-content:center;align-items:flex-start;gap:2px;min-height:0;width:100%;';
        el.innerHTML = `<div style="display:flex;flex-direction:row;width:100%;height:100%;align-items:center;gap:3px;box-sizing:border-box;padding:4px;overflow:hidden;">
          <div id="mobileIncomingPanel" class="exchange-section-incoming" style="${secStyle}border:1.5px solid rgba(90,176,164,0.4);">
            <div id="mobileIncomingSlots" style="${slotsStyle}"></div>
          </div>
          <div style="flex:1;min-width:0;display:flex;align-items:center;justify-content:center;overflow:hidden;">
            <div class="phase-center-card" style="width:100%;max-width:100%;box-sizing:border-box;padding:6px 8px;text-align:center;">
              <div class="phase-center-kicker">${kicker}</div>
              <div class="phase-center-title">${title}</div>
              ${subtitle ? `<div class="phase-center-subtitle">${subtitle}</div>` : ''}
              ${waitingBadge}
            </div>
          </div>
          <div id="mobileOutgoingPanel" class="exchange-section-outgoing" style="${secStyle}border:1.5px solid rgba(232,132,154,0.4);">
            <div id="mobileOutgoingSlots" style="${slotsStyle}"></div>
          </div>
        </div>`;
        el.dataset.tileKey = 'phase-' + G.globalPhase + '-' + G.humanPhase;
        return;
      }

      el.innerHTML = `<div class="phase-center-msg">
        <div class="phase-center-card${showDealerDecision ? ' phase-center-card--decision' : ''}">
          <div class="phase-center-kicker">${kicker}</div>
          <div class="phase-center-title">${title}</div>
          ${subtitle ? `<div class="phase-center-subtitle">${subtitle}</div>` : ''}
          ${decisionActions}
          ${waitingBadge}
        </div>
      </div>`;
      el.dataset.tileKey = 'phase-' + G.globalPhase + '-' + G.humanPhase;
      return;
    }
  }

  const tileKey  = discards.filter(t => t && t.id !== undefined).map(t => t.id).join(',');

  if (el.dataset.tileKey !== tileKey) {
    // Detect if a new discard was added from an opponent (ambient sound)
    const prevKey = el.dataset.tileKey || '';
    const prevIds = new Set(
      prevKey
        .split(',')
        .map(Number)
        .filter(n => !Number.isNaN(n))
    );
    const newestDiscard = discards.length > 0 ? discards[discards.length - 1] : null;
    const isNewOpponentDiscard =
      !!G.lastDiscard &&
      !!newestDiscard &&
      newestDiscard.id === G.lastDiscard.id &&
      !prevIds.has(G.lastDiscard.id) &&
      G.lastDiscardPlayer &&
      G.lastDiscardPlayer !== mySeat;

    // Tile list changed — full re-render (new discard added or tile claimed)
    el.dataset.tileKey = tileKey;
    el.innerHTML = discards.map(t =>
      `<div data-id="${t.id}">${renderTile(t, { size: 'md', isStatic: true })}</div>`
    ).join('');
    // Auto-scroll to the newest tiles if overflowed
    el.scrollTop = el.scrollHeight;

    // Animate opponent discard: fly from their panel to exact pool position
    if (isNewOpponentDiscard && typeof FX !== 'undefined') {
      const lastWrapper = el.querySelector(':scope > div[data-id]:last-child');
      const lastTileEl  = lastWrapper ? lastWrapper.firstElementChild : null;
      if (lastTileEl) {
        FX.opponentDiscardAnimate(G.lastDiscardPlayer, lastTileEl);
      } else {
        // Fallback: sound only
        FX.opponentDiscardAnimate(G.lastDiscardPlayer, null);
      }
    }
  }

  // Update highlight on last tile without touching other DOM nodes
  el.querySelectorAll(':scope > div[data-id]').forEach(div => {
    const id = parseInt(div.getAttribute('data-id'));
    const isLast = discards.length > 0 && id === discards[discards.length - 1].id && id === lastId;
    div.style.outline      = isLast ? '2px solid var(--rose)' : '';
    div.style.outlineOffset = isLast ? '1px' : '';
    div.style.borderRadius  = isLast ? '4px' : '';
  });
}

function renderActions() {
  const mySeat   = G.mySeat || 'south';
  const isMyTurn = G.currentPlayer === mySeat;
  const isPaused = !!G.declaringMahjong;

  // Draw is enabled on your draw turn.
  const drawOk = isMyTurn && G.humanPhase === 'draw' && !isPaused;
  const buyOk = drawOk && !!G.southRoundEnabled && !!G.lastDiscard && !!G.lastDiscardPlayer && G.lastDiscardPlayer !== mySeat;
  const discOk = isMyTurn && G.humanPhase === 'discard' && G.selectedTile !== null && !isPaused;
  const selfKongOk = (() => {
    if (!(G.southRoundEnabled || G.westRoundEnabled) || !isMyTurn || G.humanPhase !== 'discard' || isPaused) return false;
    if (G.westRoundEnabled && G.canKongNow) return true;
    if (G.selectedTile == null) return false;
    const constraints = (G.southChosenCard && G.southChosenCard.constraints) || {};
    if (constraints.allFromWall || constraints.noKong || constraints.concealedPungs) return false;
    const selectedTile = (G.hands[mySeat] || []).find(tile => tile.id === G.selectedTile);
    if (!selectedTile) return false;
    const selectedKey = `${selectedTile.suit}-${selectedTile.value}`;
    const matchCount = (G.hands[mySeat] || []).filter(tile => `${tile.suit}-${tile.value}` === selectedKey).length;
    return matchCount >= 4;
  })();

  const drawBtn = document.getElementById('btnDraw');
  if (drawBtn) {
    drawBtn.disabled  = !drawOk;
    drawBtn.textContent = 'Draw';
    drawBtn.className = 'btn btn-outline' + (drawOk ? ' can-act' : '');
  }

  const discBtn = document.getElementById('btnDiscard');
  if (discBtn) {
    discBtn.disabled = !discOk;
    discBtn.className = 'btn btn-outline' + (discOk ? ' can-act' : '');
  }

  // Use server-provided flags for claim availability
  const canBuy = buyOk || G.canBuyNow || false;
  const claimKongOk = G.declWindow && !!G.canKongNow;
  const canK  = claimKongOk || selfKongOk || false;
  const canP  = G.canPungNow  || false;
  const canC  = G.canChowNow  || false;
  const mjOk  = G.canMahjongNow || false;

  const buyBtn  = document.getElementById('btnBuy');
  const claimBtn = document.getElementById('btnClaim');
  const kongBtn = document.getElementById('btnKong');
  const quintBtn = document.getElementById('btnQuint');
  const sextetBtn = document.getElementById('btnSextet');
  const jokerExchangeBtn = document.getElementById('btnJokerExchange');
  const pungBtn = document.getElementById('btnPung');
  const chowBtn = document.getElementById('btnChow');
  const mjBtn   = document.getElementById('btnMahjong');
  const passBtn = document.getElementById('btnPass');

  const isExchangePhase = G.globalPhase && (
    G.globalPhase.startsWith('charleston') || 
    G.globalPhase.startsWith('ttt_exchange') || 
    G.globalPhase.startsWith('wall_exchange') ||
    G.globalPhase === 'american_courtesy_select'
  );

  if (isExchangePhase) {
    if (drawBtn) drawBtn.style.display = 'none';
    if (buyBtn)  buyBtn.style.display  = 'none';
    if (discBtn) discBtn.style.display = 'none';
    if (claimBtn) claimBtn.style.display = 'none';
    if (kongBtn) kongBtn.style.display = 'none';
    if (quintBtn) quintBtn.style.display = 'none';
    if (sextetBtn) sextetBtn.style.display = 'none';
    if (jokerExchangeBtn) jokerExchangeBtn.style.display = 'none';
    if (pungBtn) pungBtn.style.display = 'none';
    if (chowBtn) chowBtn.style.display = 'none';
    if (mjBtn)   mjBtn.style.display   = 'none';

    if (passBtn) {
      passBtn.style.display = 'inline-block';
      const selectedCount = G.selectedExchangeTiles ? G.selectedExchangeTiles.length : 0;
      const isAmericanBlind = !!(G.americanRoundEnabled && /^charleston_[12]_3$/.test(G.globalPhase || ''));
      const requiredCount = G.globalPhase === 'american_courtesy_select'
        ? (G.americanCourtesyPassCount || 0)
        : 3;
      const canPass = G.humanPhase !== 'exchange_wait' && (
        isAmericanBlind ? selectedCount <= 3 : selectedCount === requiredCount
      );
      passBtn.disabled = !canPass;
      passBtn.className = 'btn btn-outline' + (canPass ? ' can-act' : '');
    }
  } else {
    // Normal play view
    const americanChoosingClaimSize = !!(G.americanRoundEnabled && G._americanClaimMode);
    if (drawBtn) drawBtn.style.display = americanChoosingClaimSize ? 'none' : 'inline-block';
    if (buyBtn)  buyBtn.style.display  = G.southRoundEnabled ? 'inline-block' : 'none';
    if (discBtn) discBtn.style.display = americanChoosingClaimSize ? 'none' : 'inline-block';
    if (claimBtn) claimBtn.style.display = (G.americanRoundEnabled && !G._americanClaimMode) ? 'inline-block' : 'none';
    if (kongBtn) kongBtn.style.display = G.americanRoundEnabled ? (G._americanClaimMode ? 'inline-block' : 'none') : ((G.southRoundEnabled || G.westRoundEnabled) ? 'inline-block' : 'none');
    if (quintBtn) quintBtn.style.display = (G.americanRoundEnabled && G._americanClaimMode) ? 'inline-block' : 'none';
    if (sextetBtn) sextetBtn.style.display = (G.americanRoundEnabled && G._americanClaimMode) ? 'inline-block' : 'none';
    if (jokerExchangeBtn) jokerExchangeBtn.style.display = (G.americanRoundEnabled && !G._americanClaimMode) ? 'inline-block' : 'none';
    if (pungBtn) pungBtn.style.display = (G.americanRoundEnabled && !G._americanClaimMode) ? 'none' : 'inline-block';
    if (chowBtn) chowBtn.style.display = (G.americanRoundEnabled || G.westRoundEnabled) ? 'none' : 'inline-block';
    if (mjBtn)   mjBtn.style.display   = 'inline-flex';
    if (passBtn) passBtn.style.display = 'none';
  }

  if (buyBtn) {
    buyBtn.disabled = !canBuy;
    buyBtn.className = 'btn btn-outline' + (canBuy ? ' can-act' : '');
  }
  if (jokerExchangeBtn) {
    const canJokerExchange = !!G.canJokerExchangeNow;
    jokerExchangeBtn.disabled = !canJokerExchange;
    jokerExchangeBtn.className = 'btn btn-outline' + (canJokerExchange ? ` can-act${G._jokerExchangeMode ? ' active' : ''}` : '');
  }

  // Pung shows a timer unless you are the next player to act (then you can Pung or draw at leisure).
  // Kong shares that timer only when it is available alongside a timed Pung claim.
  // Chow never shows a timer — by rule, Chow is only available to the next player to act.
  const isNextToAct = G.declWindow && G.currentPlayer === mySeat;
  const showPungTimer = !isNextToAct && G.declWindowTimeLeft && G.declWindowTimeLeft > 0;
  const canAmericanClaim = !!(G.americanRoundEnabled && G.declWindow && (canP || claimKongOk || G.canQuintNow || G.canSextetNow));
  const showClaimTimer = canAmericanClaim && showPungTimer && !G._americanClaimMode;
  const showSizeTimer = !G.americanRoundEnabled && showPungTimer;
  const showKongTimer = !G.americanRoundEnabled && claimKongOk && canP && showPungTimer;
  const americanClaimButtons = [
    { btn: quintBtn, can: !!G.canQuintNow },
    { btn: sextetBtn, can: !!G.canSextetNow },
  ];

  if (claimBtn) {
    claimBtn.disabled = !canAmericanClaim;
    claimBtn.textContent = 'Claim';
    claimBtn.className = 'btn btn-outline' + (canAmericanClaim ? ` can-act${showClaimTimer ? ' timed' : ''}${G._americanClaimMode ? ' active' : ''}` : '');
    if (showClaimTimer) claimBtn.style.setProperty('--drain-time', G.declWindowTimeLeft + 'ms');
    else claimBtn.style.removeProperty('--drain-time');
  }

  if (kongBtn) {
    kongBtn.disabled = !canK;
    kongBtn.className = 'btn btn-outline' + (canK ? ` can-act${showKongTimer ? ' timed' : ''}` : '');
    if (showKongTimer) kongBtn.style.setProperty('--drain-time', G.declWindowTimeLeft + 'ms');
    else kongBtn.style.removeProperty('--drain-time');
  }

  if (pungBtn) {
    pungBtn.disabled  = !canP;
    pungBtn.className = 'btn btn-outline' + (canP ? ` can-act${showSizeTimer ? ' timed' : ''}` : '');
    if (showSizeTimer) pungBtn.style.setProperty('--drain-time', G.declWindowTimeLeft + 'ms');
    else pungBtn.style.removeProperty('--drain-time');
  }
  americanClaimButtons.forEach(({ btn, can }) => {
    if (!btn) return;
    btn.disabled = !can;
    btn.className = 'btn btn-outline' + (can ? ' can-act' : '');
    if (can && showSizeTimer) btn.style.setProperty('--drain-time', G.declWindowTimeLeft + 'ms');
    else btn.style.removeProperty('--drain-time');
  });
  if (chowBtn) {
    chowBtn.disabled  = !canC;
    chowBtn.className = 'btn btn-outline' + (canC ? ' can-act' : '');
    chowBtn.style.removeProperty('--drain-time');
  }
  if (mjBtn) {
    const isDead = G.dead && G.dead[mySeat];
    const canClaimLiveDiscard = !!G.lastDiscard && G.lastDiscardPlayer !== mySeat;
    mjBtn.disabled  = isDead;
    // User requested: never show the timing slider on the Mahjong button
    mjBtn.className = 'btn btn-mahjong' + (!isDead && (mjOk || canClaimLiveDiscard) ? ' can-act' : '');
    mjBtn.style.removeProperty('--drain-time');
  }

  const hint = document.getElementById('actionHint');
  if (hint) {
    const cp = G.currentPlayer;
    if (G._americanClaimMode)           hint.textContent = 'Choose claim size';
    else if (G._jokerExchangeMode && !G._jokerExchangeTileId) hint.textContent = 'Choose a tile to exchange';
    else if (G._jokerExchangeMode)        hint.textContent = 'Tap an exposed joker';
    else if (G.dead && G.dead[mySeat])      hint.textContent = 'Dead hand — you cannot win';
    else if (mjOk)                     hint.textContent = 'You can declare Mahjong! \uD83C\uDC04';
    else if (G.lastDiscard && G.lastDiscardPlayer !== mySeat) hint.textContent = 'Claim Mahjong if this discard completes your hand';
    else if (canP || canC || canK || G.canQuintNow || G.canSextetNow) hint.textContent = 'Claim tile?';
    else if (!isMyTurn) {
      const name = (cp && G.playerNames && G.playerNames[cp]) || (cp ? cp.charAt(0).toUpperCase() + cp.slice(1) : 'Unknown');
      hint.textContent = `${name}'s turn\u2026`;
    }
    else if (isExchangePhase) {
      if (G.humanPhase === 'exchange_wait') hint.textContent = 'Waiting for others...';
      else hint.textContent = 'Select 3 tiles to put in the slots';
    }
    else if (G.humanPhase === 'draw')  hint.textContent = canBuy ? 'Draw a tile or buy the discard' : 'Draw a tile';
    else if (canK)                     hint.textContent = 'Discard a tile or make a Kong';
    else                               hint.textContent = 'Discard a tile';
  }
}

// ── DRAG TO REORDER ───────────────────────────────────

let dragSrcId = null;

function rebuildHandOrderFromDom(mySeat, row, draggedTile, extraTiles = []) {
  const newOrder = [];
  const seenIds = new Set();
  row.querySelectorAll('.tile[data-id]').forEach(el => {
    const id = parseInt(el.getAttribute('data-id'));
    if (draggedTile && id === draggedTile.id) {
      newOrder.push(draggedTile);
      seenIds.add(id);
      return;
    }
    const t = G.hands[mySeat].find(x => x.id === id) || extraTiles.find(x => x.id === id);
    if (t) {
      newOrder.push(t);
      seenIds.add(id);
    }
  });

  // Keep any tiles that are intentionally hidden from the rack UI, such as
  // other exchange selections that still live in G.hands and must stay
  // renderable in the exchange panel.
  G.hands[mySeat].forEach(t => {
    if (!seenIds.has(t.id)) {
      newOrder.push(t);
      seenIds.add(t.id);
    }
  });

  extraTiles.forEach(t => {
    if (!seenIds.has(t.id)) {
      newOrder.push(t);
      seenIds.add(t.id);
    }
  });

  G.hands[mySeat] = newOrder;
  if (typeof window.rememberCurrentHandOrder === 'function') {
    window.rememberCurrentHandOrder(mySeat);
  }
}

function isTileAvailableInHandForExchange(tileId, mySeat) {
  return !!((G.hands[mySeat] || []).find(t => t.id === tileId));
}

function getReceivedExchangeTile(tileId, mySeat) {
  return (G.receivedExchanges && G.receivedExchanges[mySeat] || []).find(t => t.id === tileId && !t._inHand) || null;
}

function stageReceivedTileForExchange(tileId, mySeat) {
  const rec = getReceivedExchangeTile(tileId, mySeat);
  if (!rec) return false;
  rec._inHand = true;
  G.hands[mySeat].push({ ...rec });
  socket.emit('moveReceivedTileToHand', { code: currentRoom || G.code || '', tileId });
  if (typeof window.selectTile === 'function') {
    const isSelected = G.selectedExchangeTiles && G.selectedExchangeTiles.includes(tileId);
    if (!isSelected) window.selectTile(tileId);
  }
  return true;
}

function moveSelectedExchangeTileBackToHand(mySeat, tileId, afterEl) {
  if (!G.selectedExchangeTiles || !G.selectedExchangeTiles.includes(tileId)) return false;
  const hand = [...(G.hands[mySeat] || [])];
  const fromIdx = hand.findIndex(t => t.id === tileId);
  if (fromIdx === -1) return false;

  const [draggedTile] = hand.splice(fromIdx, 1);
  const afterId = afterEl ? parseInt(afterEl.getAttribute('data-id')) : null;
  const insertIdx = afterId != null ? hand.findIndex(t => t.id === afterId) : -1;
  if (insertIdx > -1) hand.splice(insertIdx, 0, draggedTile);
  else hand.push(draggedTile);

  G.hands[mySeat] = hand;
  if (typeof window.rememberCurrentHandOrder === 'function') {
    window.rememberCurrentHandOrder(mySeat);
  }
  G.selectedExchangeTiles = G.selectedExchangeTiles.filter(id => id !== tileId);
  return true;
}

function dragStart(e, tileId) {
  dragSrcId = tileId;
  e.dataTransfer.effectAllowed = 'move';
  // Build a full-opacity clone to use as the ghost image so the browser
  // renders a crisp tile following the cursor at 60fps.
  const src   = e.currentTarget;
  const clone = src.cloneNode(true);
  clone.style.cssText = 'position:absolute;top:-9999px;left:-9999px;margin:0;';
  document.body.appendChild(clone);
  e.dataTransfer.setDragImage(clone, e.offsetX, e.offsetY);
  // Fade the original in-place as a placeholder slot, after the ghost snapshot.
  setTimeout(() => {
    document.body.removeChild(clone);
    src.classList.add('dragging');
  }, 0);
}

function dragEnd(e) {
  e.currentTarget.classList.remove('dragging');
  dragSrcId = null;
}

// Named handlers so we can remove and re-add without cloning the DOM node
let _exchangeDragAfterEl = null; // drop position for exchange→rack drags

function _dragOverHandler(e) {
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  const row = document.getElementById('hand-south');
  if (!row) return;
  const draggingEl = row.querySelector('.dragging');
  if (draggingEl) {
    // Normal rack reorder — move the tile element to show drop position
    const afterEl = getDragAfterElement(row, e.clientX);
    if (afterEl == null) row.appendChild(draggingEl);
    else row.insertBefore(draggingEl, afterEl);
  } else if (dragSrcId !== null) {
    // Tile dragged from exchange panel — show indicator without moving the tile
    _exchangeDragAfterEl = getDragAfterElement(row, e.clientX);
    _showHandDropIndicator(row, _exchangeDragAfterEl);
  }
}
function _dropHandler(e) {
  e.preventDefault();
  // Remove drop indicator
  const indicator = document.getElementById('hand-drop-indicator');
  if (indicator && indicator.parentNode) indicator.parentNode.removeChild(indicator);

  const mySeat = G.mySeat || 'south';
  const row = document.getElementById('hand-south');
  if (!row) return;

  // Exchange panel → rack: tile was never moved into hand-south, handle separately
  if (dragSrcId !== null && G.receivedExchanges && G.receivedExchanges[mySeat]) {
    const rec = G.receivedExchanges[mySeat].find(x => x.id === dragSrcId && !x._inHand);
    if (rec) {
      const afterEl = _exchangeDragAfterEl;
      _exchangeDragAfterEl = null;
      const beforeId = afterEl ? parseInt(afterEl.getAttribute('data-id')) : null;
      if (typeof window.moveReceivedTileToHandLocally === 'function' &&
          window.moveReceivedTileToHandLocally(dragSrcId, { beforeId })) {
        return;
      }
    }
  }
  if (dragSrcId !== null && moveSelectedExchangeTileBackToHand(mySeat, dragSrcId, _exchangeDragAfterEl)) {
    _exchangeDragAfterEl = null;
    renderPlayer(mySeat, 'south');
    renderActions();
    if (typeof window.renderExchangePanel === 'function') window.renderExchangePanel();
    if (typeof window.renderReceivedPanel === 'function') window.renderReceivedPanel();
    return;
  }
  _exchangeDragAfterEl = null;

  rebuildHandOrderFromDom(mySeat, row, null);
  if (typeof window.renderExchangePanel === 'function') window.renderExchangePanel();
  renderPlayer(mySeat, 'south');
}

function _discardDragOverHandler(e) {
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  document.getElementById('discardPool')?.classList.add('drag-over');
}
function _discardDragLeaveHandler(e) {
  document.getElementById('discardPool')?.classList.remove('drag-over');
}
function _discardDropHandler(e) {
  e.preventDefault();
  document.getElementById('discardPool')?.classList.remove('drag-over');
  if (dragSrcId !== null) {
    performDiscard(dragSrcId);
  }
}

window.exchangeDragOver = function(e) {
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  document.getElementById('exchangeOutgoingPanel')?.classList.add('drag-over');
  document.getElementById('mobileOutgoingPanel')?.classList.add('drag-over');
}
window.exchangeDragLeave = function(e) {
  document.getElementById('exchangeOutgoingPanel')?.classList.remove('drag-over');
  document.getElementById('mobileOutgoingPanel')?.classList.remove('drag-over');
}
window.exchangeDrop = function(e) {
  e.preventDefault();
  document.getElementById('exchangeOutgoingPanel')?.classList.remove('drag-over');
  document.getElementById('mobileOutgoingPanel')?.classList.remove('drag-over');
  if (dragSrcId !== null) {
    const mySeat = G.mySeat || 'south';
    if (stageReceivedTileForExchange(dragSrcId, mySeat)) return;
    if (typeof window.selectTile === 'function' && isTileAvailableInHandForExchange(dragSrcId, mySeat)) {
      const isSelected = G.selectedExchangeTiles && G.selectedExchangeTiles.includes(dragSrcId);
      if (!isSelected) window.selectTile(dragSrcId);
    }
  }
}

function setupDragDrop() {
  const setupPanel = (id) => {
    const row = document.getElementById(id);
    if (!row) return;
    // Mouse/desktop drag-and-drop
    row.removeEventListener('dragover', _dragOverHandler);
    row.removeEventListener('drop', _dropHandler);
    row.addEventListener('dragover', _dragOverHandler);
    row.addEventListener('drop', _dropHandler);
    // Touch drag-and-drop (iOS/iPadOS Safari doesn't support HTML5 DnD)
    row.removeEventListener('touchstart', _touchStartHandler, { passive: false });
    row.removeEventListener('touchmove',  _touchMoveHandler,  { passive: false });
    row.removeEventListener('touchend',   _touchEndHandler,   { passive: false });
    row.addEventListener('touchstart', _touchStartHandler, { passive: false });
    row.addEventListener('touchmove',  _touchMoveHandler,  { passive: false });
    row.addEventListener('touchend',   _touchEndHandler,   { passive: false });
  };
  
  setupPanel('hand-south');
  setupPanel('exchangeIncomingPanel');

  // Exchange panel: accept drops from rack (rack → TO slot) and touch-drag FROM slots
  const exPanel = document.getElementById('exchangeOutgoingPanel');
  if (exPanel) {
    exPanel.removeEventListener('dragover',   window.exchangeDragOver);
    exPanel.removeEventListener('dragleave',  window.exchangeDragLeave);
    exPanel.removeEventListener('drop',       window.exchangeDrop);
    exPanel.addEventListener('dragover',  window.exchangeDragOver);
    exPanel.addEventListener('dragleave', window.exchangeDragLeave);
    exPanel.addEventListener('drop',      window.exchangeDrop);
    exPanel.removeEventListener('touchstart', _touchStartHandler, { passive: false });
    exPanel.removeEventListener('touchmove',  _touchMoveHandler,  { passive: false });
    exPanel.removeEventListener('touchend',   _touchEndHandler,   { passive: false });
    exPanel.addEventListener('touchstart', _touchStartHandler, { passive: false });
    exPanel.addEventListener('touchmove',  _touchMoveHandler,  { passive: false });
    exPanel.addEventListener('touchend',   _touchEndHandler,   { passive: false });
  }

  const pool = document.getElementById('discardPool');
  if (pool) {
    pool.removeEventListener('dragover', _discardDragOverHandler);
    pool.removeEventListener('dragleave', _discardDragLeaveHandler);
    pool.removeEventListener('drop', _discardDropHandler);
    pool.addEventListener('dragover', _discardDragOverHandler);
    pool.addEventListener('dragleave', _discardDragLeaveHandler);
    pool.addEventListener('drop', _discardDropHandler);
  }
}

// Set up drag/touch handlers for mobile pool exchange elements (created by renderDiscards,
// so must be called after renderDiscards runs, i.e. from renderExchangePanel).
function setupMobilePoolDragDrop() {
  const mobileInSlots = document.getElementById('mobileIncomingSlots');
  if (mobileInSlots) {
    mobileInSlots.removeEventListener('touchstart', _touchStartHandler, { passive: false });
    mobileInSlots.removeEventListener('touchmove',  _touchMoveHandler,  { passive: false });
    mobileInSlots.removeEventListener('touchend',   _touchEndHandler,   { passive: false });
    mobileInSlots.addEventListener('touchstart', _touchStartHandler, { passive: false });
    mobileInSlots.addEventListener('touchmove',  _touchMoveHandler,  { passive: false });
    mobileInSlots.addEventListener('touchend',   _touchEndHandler,   { passive: false });
  }
  const mobileOutSlots = document.getElementById('mobileOutgoingSlots');
  if (mobileOutSlots) {
    mobileOutSlots.removeEventListener('dragover',   window.exchangeDragOver);
    mobileOutSlots.removeEventListener('dragleave',  window.exchangeDragLeave);
    mobileOutSlots.removeEventListener('drop',       window.exchangeDrop);
    mobileOutSlots.addEventListener('dragover',  window.exchangeDragOver);
    mobileOutSlots.addEventListener('dragleave', window.exchangeDragLeave);
    mobileOutSlots.addEventListener('drop',      window.exchangeDrop);
    mobileOutSlots.removeEventListener('touchstart', _touchStartHandler, { passive: false });
    mobileOutSlots.removeEventListener('touchmove',  _touchMoveHandler,  { passive: false });
    mobileOutSlots.removeEventListener('touchend',   _touchEndHandler,   { passive: false });
    mobileOutSlots.addEventListener('touchstart', _touchStartHandler, { passive: false });
    mobileOutSlots.addEventListener('touchmove',  _touchMoveHandler,  { passive: false });
    mobileOutSlots.addEventListener('touchend',   _touchEndHandler,   { passive: false });
  }
}

// ── TOUCH DRAG SUPPORT ────────────────────────────────
let _touchDragEl     = null;  // tile element touched
let _touchClone      = null;  // floating visual clone
let _touchOffsetX    = 0;
let _touchOffsetY    = 0;
let _touchStartX     = 0;
let _touchStartY     = 0;
let _touchDragging   = false; // true once finger moves past threshold
let _touchRafId      = null;
let _touchDropAfterEl = null; // element to insert before on drop (null = end)
const _DRAG_THRESHOLD = 8;  // px of movement before drag mode activates

function _touchStartHandler(e) {
  const tile = e.target.closest('.tile[data-id]');
  if (!tile) return;
  e.preventDefault(); // block iOS image long-press zoom / context menu
  const touch  = e.touches[0];
  _touchDragEl  = tile;
  _touchStartX  = touch.clientX;
  _touchStartY  = touch.clientY;
  _touchDragging = false;
}

function _touchMoveHandler(e) {
  if (!_touchDragEl) return;
  const touch = e.touches[0];

  if (!_touchDragging) {
    const dx = touch.clientX - _touchStartX;
    const dy = touch.clientY - _touchStartY;
    if (Math.sqrt(dx * dx + dy * dy) < _DRAG_THRESHOLD) return; // still a tap
    // Crossed threshold — switch to drag mode
    _touchDragging = true;
    const rect = _touchDragEl.getBoundingClientRect();
    _touchOffsetX = _touchStartX - rect.left;
    _touchOffsetY = _touchStartY - rect.top;
    // Compute natural (pre-zoom) dimensions so the clone renders content
    // correctly when detached from the ancestor zoom context.
    const tileZoom = parseFloat(getComputedStyle(_touchDragEl).zoom) || 1;
    const ow = _touchDragEl.offsetWidth  || rect.width;
    const oh = _touchDragEl.offsetHeight || rect.height;
    const natW = tileZoom !== 1 ? ow / tileZoom : ow;
    const natH = tileZoom !== 1 ? oh / tileZoom : oh;
    const sx = natW > 0 ? (rect.width  / natW) * 1.08 : 1.08;
    const sy = natH > 0 ? (rect.height / natH) * 1.08 : 1.08;
    _touchClone = _touchDragEl.cloneNode(true);
    _touchClone.style.cssText = `
      position:fixed;z-index:9999;pointer-events:none;margin:0;
      left:${rect.left}px;top:${rect.top}px;
      width:${natW}px;height:${natH}px;
      transform:scale(${sx},${sy});transform-origin:top left;
      opacity:0.85;
      box-shadow:0 8px 24px rgba(0,0,0,0.35);transition:none;
    `;
    document.body.appendChild(_touchClone);
    _touchDragEl.classList.add('dragging');
  }

  e.preventDefault(); // suppress scroll only when actually dragging
  if (_touchRafId) cancelAnimationFrame(_touchRafId);
  const cx = touch.clientX;
  const cy = touch.clientY;
  _touchRafId = requestAnimationFrame(() => {
    _touchRafId = null;
    if (!_touchClone || !_touchDragEl) return;
    _touchClone.style.left = (cx - _touchOffsetX) + 'px';
    _touchClone.style.top  = (cy - _touchOffsetY) + 'px';
    const row = document.getElementById('hand-south');
    if (!row) return;

    // Check if dragging over discard pool
    const pool = document.getElementById('discardPool');
    if (pool) {
      const rect = pool.getBoundingClientRect();
      const inPool = cx >= rect.left && cx <= rect.right && cy >= rect.top && cy <= rect.bottom;
      pool.classList.toggle('drag-over', inPool);
    }

    // Track drop position without moving the tile in the DOM (prevents jitter)
    _touchDropAfterEl = getDragAfterElement(row, cx);
    _showHandDropIndicator(row, _touchDropAfterEl);
  });
}

function _touchEndHandler(_e) {
  if (!_touchDragEl) return;

  if (!_touchDragging) {
    // Tap — manually fire the right handler since we suppressed the click with preventDefault
    const id = parseInt(_touchDragEl.getAttribute('data-id'));
    if (!isNaN(id)) {
      if (_touchDragEl.closest('#mobileIncomingSlots') && typeof window.receiveTileClick === 'function') {
        window.receiveTileClick(id); // FROM panel: move received tile to rack
      } else {
        selectTile(id);
      }
    }
  } else {
    // Drag ended — clean up and commit new order
    if (_touchRafId) { cancelAnimationFrame(_touchRafId); _touchRafId = null; }
    _touchDragEl.classList.remove('dragging');
    if (_touchClone) { document.body.removeChild(_touchClone); _touchClone = null; }

    // Remove drop indicator
    const indicator = document.getElementById('hand-drop-indicator');
    if (indicator && indicator.parentNode) indicator.parentNode.removeChild(indicator);

    const touch = _e.changedTouches ? _e.changedTouches[0] : null;
    let droppedInPool = false;

    // Recalculate drop position from actual finger-lift location (indicator already removed)
    if (touch) {
      const row = document.getElementById('hand-south');
      if (row) _touchDropAfterEl = getDragAfterElement(row, touch.clientX);
    }

    if (touch) {
      // Check mobile pool outgoing FIRST — it lives inside the discardPool rect
      // so the broader pool check must not fire when the user drops on an exchange slot.
      const mobileOutSlots = document.getElementById('mobileOutgoingSlots');
      if (mobileOutSlots) {
        const rect = mobileOutSlots.getBoundingClientRect();
        if (touch.clientX >= rect.left && touch.clientX <= rect.right &&
            touch.clientY >= rect.top && touch.clientY <= rect.bottom) {
          const id = parseInt(_touchDragEl.getAttribute('data-id'));
          const mySeat = G.mySeat || 'south';
          if (!isNaN(id)) {
            if (stageReceivedTileForExchange(id, mySeat)) {
              droppedInPool = true;
            } else if (typeof window.selectTile === 'function' && isTileAvailableInHandForExchange(id, mySeat)) {
              if (!(G.selectedExchangeTiles && G.selectedExchangeTiles.includes(id))) window.selectTile(id);
              droppedInPool = true;
            }
          }
        }
      }

      const pool = document.getElementById('discardPool');
      if (pool && !droppedInPool) {
        const rect = pool.getBoundingClientRect();
        if (touch.clientX >= rect.left && touch.clientX <= rect.right &&
            touch.clientY >= rect.top && touch.clientY <= rect.bottom) {
          droppedInPool = true;
          pool.classList.remove('drag-over');
          const id = parseInt(_touchDragEl.getAttribute('data-id'));
          if (!isNaN(id)) performDiscard(id);
        }
      }

      const exPanel = document.getElementById('exchangeOutgoingPanel');
      if (exPanel && !exPanel.classList.contains('hidden') && !droppedInPool) {
        const rect = exPanel.getBoundingClientRect();
        if (touch.clientX >= rect.left && touch.clientX <= rect.right &&
            touch.clientY >= rect.top && touch.clientY <= rect.bottom) {
          const id = parseInt(_touchDragEl.getAttribute('data-id'));
          const mySeat = G.mySeat || 'south';
          if (!isNaN(id) && (stageReceivedTileForExchange(id, mySeat) || (typeof window.selectTile === 'function' && isTileAvailableInHandForExchange(id, mySeat)))) {
            droppedInPool = true;
            exPanel.classList.remove('drag-over');
            if (isTileAvailableInHandForExchange(id, mySeat) && !(G.selectedExchangeTiles && G.selectedExchangeTiles.includes(id))) {
              window.selectTile(id);
            }
          }
        }
      }
    }

    if (!droppedInPool) {
      const mySeat = G.mySeat || 'south';
      const row = document.getElementById('hand-south');
      if (row) {
        const tId = parseInt(_touchDragEl.getAttribute('data-id'));
        if (!isNaN(tId) && moveSelectedExchangeTileBackToHand(mySeat, tId, _touchDropAfterEl)) {
          renderPlayer(mySeat, 'south');
          renderActions();
          if (typeof window.renderExchangePanel === 'function') window.renderExchangePanel();
          if (typeof window.renderReceivedPanel === 'function') window.renderReceivedPanel();
          _touchDropAfterEl = null;
          _touchDragEl = null;
          _touchDragging = false;
          return;
        }
        const receivedTilesMovedToHand = [];
        // Commit the tile to its final position (single DOM op, no jitter)
        if (_touchDropAfterEl && _touchDropAfterEl.parentNode === row) {
          row.insertBefore(_touchDragEl, _touchDropAfterEl);
        } else {
          row.appendChild(_touchDragEl);
        }
        row.querySelectorAll('.tile[data-id]').forEach(el => {
          const id = parseInt(el.getAttribute('data-id'));
          let t = G.hands[mySeat].find(x => x.id === id);
          
          if (!t && G.receivedExchanges && G.receivedExchanges[mySeat]) {
            const rec = G.receivedExchanges[mySeat].find(x => x.id === id && !x._inHand);
            if (rec) {
              rec._inHand = true;
              t = rec;
              if (window.__suppressHandDrawIds instanceof Set) window.__suppressHandDrawIds.add(id);
              receivedTilesMovedToHand.push(rec);
              socket.emit('moveReceivedTileToHand', { code: currentRoom || G.code || '', tileId: id });
            }
          }
        });
        rebuildHandOrderFromDom(mySeat, row, null, receivedTilesMovedToHand);
        if (typeof window.renderExchangePanel === 'function') window.renderExchangePanel();
        renderPlayer(mySeat, 'south');
        if (receivedTilesMovedToHand.length > 0 && window.__suppressHandDrawIds instanceof Set) {
          receivedTilesMovedToHand.forEach(t => window.__suppressHandDrawIds.delete(t.id));
          const receivedId = parseInt(_touchDragEl.getAttribute('data-id'));
          const sourceRect = _touchDragEl.getBoundingClientRect();
          const targetEl = row.querySelector(`.tile[data-id="${receivedId}"]`);
          if (!Number.isNaN(receivedId) && targetEl && typeof FX !== 'undefined' && typeof FX.receiveToHand === 'function') {
            FX.receiveToHand(targetEl, sourceRect);
          }
        }
      }
    }
    _touchDropAfterEl = null;
  }

  _touchDragEl   = null;
  _touchDragging = false;
}

function _showHandDropIndicator(row, afterEl) {
  let indicator = document.getElementById('hand-drop-indicator');
  if (!indicator) {
    indicator = document.createElement('div');
    indicator.id = 'hand-drop-indicator';
    indicator.className = 'hand-drop-indicator';
  }
  if (afterEl && afterEl.parentNode === row) {
    if (indicator !== afterEl) row.insertBefore(indicator, afterEl);
  } else {
    row.appendChild(indicator);
  }
}

function getDragAfterElement(container, x) {
  const els = [...container.querySelectorAll('.tile:not(.dragging)')];
  if (els.length === 0) return null;
  // Thumb-reach edge snap: if x is on or past the rightmost remaining tile's
  // left edge, drop at end. The rack fills the screen on phone landscape, so
  // pushing a finger past the rightmost tile's center (the old threshold) is
  // physically impossible. With this snap, "anywhere on the rightmost tile"
  // also counts as "drop at end".
  const lastEl = els[els.length - 1];
  if (x >= lastEl.getBoundingClientRect().left) return null;
  return els.reduce((closest, el) => {
    const box    = el.getBoundingClientRect();
    const offset = x - box.left - box.width / 2;
    if (offset < 0 && offset > closest.offset) return { offset, element: el };
    return closest;
  }, { offset: -Infinity }).element;
}

// ── CHAT TOGGLE ───────────────────────────────────────

// switchTab and toggleChat are now primarily managed in client-v2.js to avoid duplication.

// ── TOAST ─────────────────────────────────────────────

let _toastTimer = null;
function showToast(msg, dur = 3000) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.remove('show'), dur);
}

// ── WIN MODAL ─────────────────────────────────────────

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

function westScoreTileName(tile) {
  if (typeof getTileName === 'function') return getTileName(tile);
  if (!tile) return '?';
  if (tile.suit === 'wind') return `${tile.value} Wind`;
  if (tile.suit === 'dragon') return `${tile.value} Dragon`;
  if (tile.suit === 'flower') return `Flower ${tile.value}`;
  if (tile.suit === 'season') return `Season ${tile.value}`;
  return `${tile.value} ${tile.suit}`;
}

function westScoreSetName(item) {
  const kind = item.type === 'kong' ? 'Kong' : 'Pung';
  const exposure = item.concealed ? 'concealed' : 'exposed';
  const tileName = westScoreTileName(item.tile);
  const major = item.major ? 'major' : 'minor';
  return `${escapeHTML(tileName)} ${kind} (${exposure}, ${major})`;
}

function showWestScoreBreakdown(seat) {
  const panel = document.getElementById('westScoreBreakdown');
  const data = window.__westScoreBreakdowns?.[seat];
  if (!panel || !data) return;

  if (!panel.classList.contains('hidden') && panel.dataset.seat === seat) {
    panel.classList.add('hidden');
    panel.dataset.seat = '';
    return;
  }

  const row = data.row || {};
  const closeButton = '<button class="west-score-breakdown-close" type="button" onclick="closeWestScoreBreakdown()" aria-label="Close score breakdown">&times;</button>';
  const freshRow = !data.breakdown && window.WestRules?.scorePlayer && window.G
    ? window.WestRules.scorePlayer({
        hand: G.hands?.[seat] || [],
        displayed: G.displayed?.[seat] || [],
        concealedKongs: G.concealedKongs?.[seat] || [],
        bonus: G.bonus?.[seat] || [],
        seat,
        windMap: G.windMap,
        isWinner: seat === data.winner,
        calling: !!G.calling?.[seat],
      })
    : null;
  const b = data.breakdown || freshRow?.breakdown || {};
  const hasDetailedBreakdown = b.baseTotal != null && b.doublesTotal != null && b.final != null;
  if (b.fixed) {
    panel.innerHTML = `${closeButton}<div class="west-score-breakdown-title">${escapeHTML(data.label)} score breakdown</div>
      <div class="west-score-breakdown-line">${escapeHTML(b.fixed)}: ${b.baseTotal}</div>`;
    panel.dataset.seat = seat;
    panel.classList.remove('hidden');
    return;
  }

  if (!hasDetailedBreakdown) {
    const labels = row.labels || [];
    const doubleLines = labels.length
      ? labels.map(label => `<li>${escapeHTML(label)}</li>`).join('')
      : '<li>Detailed double breakdown will appear on the next freshly-scored West hand.</li>';
    panel.innerHTML = `${closeButton}<div class="west-score-breakdown-title">${escapeHTML(data.label)} score breakdown</div>
      <div class="west-score-breakdown-grid">
        <div>
          <div class="west-score-breakdown-heading">Base</div>
          <div class="west-score-breakdown-line">Base total: ${row.base ?? '\u2014'}</div>
        </div>
        <div>
          <div class="west-score-breakdown-heading">Doubles</div>
          <ul class="west-score-double-list">${doubleLines}</ul>
          <div class="west-score-breakdown-total">Doubles total: ${row.doubles ?? '\u2014'}</div>
        </div>
      </div>
      <div class="west-score-final">${row.final != null ? `Final score: ${row.final}` : 'Detailed score breakdown will appear on the next freshly-scored West hand.'}</div>`;
    panel.dataset.seat = seat;
    panel.classList.remove('hidden');
    return;
  }

  const setLines = (b.sets || []).map(item =>
    `<li><span>${westScoreSetName(item)}</span><strong>${item.points}</strong></li>`
  ).join('');
  const pairLine = b.pair && b.pair.points
    ? `<li><span>${escapeHTML(westScoreTileName(b.pair.tile))} pair (major)</span><strong>${b.pair.points}</strong></li>`
    : '';
  const bonusLine = b.bonus && b.bonus.points
    ? `<li><span>${b.bonus.count} flower/season tile${b.bonus.count === 1 ? '' : 's'} x 4</span><strong>${b.bonus.points}</strong></li>`
    : '';
  const mahjongLine = b.mahjong && b.mahjong.points
    ? `<li><span>Mahjong bonus</span><strong>${b.mahjong.points}</strong></li>`
    : '';
  const doubleLines = (b.doubles || []).length
    ? b.doubles.map(label => `<li>${escapeHTML(label)}</li>`).join('')
    : '<li>No doubles</li>';

  panel.innerHTML = `${closeButton}<div class="west-score-breakdown-title">${escapeHTML(data.label)} score breakdown</div>
    <div class="west-score-breakdown-grid">
      <div>
        <div class="west-score-breakdown-heading">Base</div>
        <ul class="west-score-base-list">${setLines}${pairLine}${bonusLine}${mahjongLine}</ul>
        <div class="west-score-breakdown-total">Base total: ${b.baseTotal}</div>
      </div>
      <div>
        <div class="west-score-breakdown-heading">Doubles</div>
        <ul class="west-score-double-list">${doubleLines}</ul>
        <div class="west-score-breakdown-total">Doubles total: ${b.doublesTotal}</div>
      </div>
    </div>
    <div class="west-score-final">${b.baseTotal} x 2^${b.doublesTotal} = ${b.final}</div>`;
  panel.dataset.seat = seat;
  panel.classList.remove('hidden');
}

function closeWestScoreBreakdown() {
  const panel = document.getElementById('westScoreBreakdown');
  if (!panel) return;
  panel.classList.add('hidden');
  panel.dataset.seat = '';
}

window.showWestScoreBreakdown = showWestScoreBreakdown;
window.closeWestScoreBreakdown = closeWestScoreBreakdown;

function showWinModal(winner, sd) {
  const roundMode = getCurrentRoundMode(G);
  const mySeat = G.mySeat || 'south';
  const isMe   = winner === mySeat;

  function playerResultLabel(seat) {
    const windWord = G.windMap ? G.windMap[seat] : seat;
    const windCap = windWord ? windWord.charAt(0).toUpperCase() + windWord.slice(1) : seat;
    if (seat === mySeat) return `You (${windCap})`;
    const rawName = (G.playerNames && G.playerNames[seat]) || '';
    const isBotName = !rawName || (typeof rawName === 'string' && rawName.startsWith('Bot '));
    return isBotName ? `Bot (${windCap})` : `${rawName} (${windCap})`;
  }

  const wname  = isMe ? 'You' : playerResultLabel(winner);
  document.getElementById('winTitle').textContent = `\uD83C\uDC04 ${wname} win${isMe ? '!' : 's!'}`;
  const southCard = G._winningSouthCard || null;
  const baseMsg = sd.label + (sd.isSelf ? ' \u00b7 Self-draw' : '');
  document.getElementById('winMsg').textContent = southCard
    ? `${baseMsg} — ${southCard.name}: ${southCard.description}`
    : baseMsg;

  function setLabel(group) {
    if (!group || group.length === 0) return '';
    const suits = group.map(t => t.suit);
    const vals  = group.map(t => t.value);
    const allNumbered  = suits.every(s => ['char','bam','circ'].includes(s));
    const allDiffSuits = new Set(suits).size === suits.length;
    if (group.length === 2) {
      if (tileKey(group[0]) === tileKey(group[1])) return 'Pair';
      if (allNumbered && vals[0] === vals[1] && suits[0] !== suits[1]) return 'Knit';
      return 'Pair';
    }
    if (group.length === 3) {
      if (group.every(t => tileKey(t) === tileKey(group[0]))) return 'Pung';
      if (!allNumbered) return 'Pung';
      const sv      = [...vals].sort((a,b) => a - b);
      const isConsec = sv[1] === sv[0]+1 && sv[2] === sv[0]+2;
      const sameSuit = suits.every(s => s === suits[0]);
      if (allDiffSuits && vals.every(v => v === vals[0])) return 'Crochet';
      if (sameSuit && isConsec) return 'Chow';
      if (allDiffSuits && isConsec) return 'Mixed Chow';
      return 'Chow';
    }
    if (group.length === 4 && group.every(t => tileKey(t) === tileKey(group[0]))) return 'Kong';
    return 'Set';
  }

  function groupHTML(group, opts = {}) {
    const label = opts.label || setLabel(group);
    const suffix = opts.labelSuffix ? ` (${opts.labelSuffix})` : '';
    return `<div class="win-hand-group">
      <div class="win-hand-set-label">${label}${suffix}</div>
      <div class="win-hand-set">${group.map(t => renderTile(t, { size:'sm', isStatic:true })).join('')}</div>
    </div>`;
  }

  const handSection = document.getElementById('winHandSection');
  const handTilesEl = document.getElementById('winHandTiles');
  const handHTML = roundMode?.buildWinningHandHTML?.({
    G, winner, groupHTML, findWinArrangement
  }) || '';

  handTilesEl.innerHTML = handHTML;
  handSection.classList.remove('hidden');
  const westScoreBreakdown = document.getElementById('westScoreBreakdown');
  westScoreBreakdown?.classList.add('hidden');
  if (westScoreBreakdown) westScoreBreakdown.dataset.seat = '';

  if (sd.west && sd.scoreByPlayer) {
    window.__westScoreBreakdowns = {};
    let html = `<tr><th>Player</th><th>Hand</th><th>Base</th><th>Doubles</th><th>Info</th><th>Total</th></tr>`;
    PLAYERS.forEach(p => {
      const row = sd.scoreByPlayer[p];
      const label = playerResultLabel(p);
      if (row) window.__westScoreBreakdowns[p] = { label, row, breakdown: row.breakdown, winner };
      html += `<tr class="${p === winner ? 'win-row' : 'loss-row'}">
        <td>${escapeHTML(label)}</td>
        <td>${row ? row.category : 'No count'}</td>
        <td>${row ? row.base : '\u2014'}</td>
        <td>${row ? row.doubles : '\u2014'}</td>
        <td class="west-score-info-cell">${row ? `<button class="west-score-info-btn" type="button" onclick="showWestScoreBreakdown('${p}')" aria-label="Show ${escapeHTML(label)} score breakdown">i</button>` : '\u2014'}</td>
        <td>${G.scores[p]}</td>
      </tr>`;
    });
    document.getElementById('scoreTable').innerHTML = html;
    document.getElementById('winOverlay').classList.remove('hidden');
    return;
  }

  // Score table
  const isEastWin = isEast(winner);
  const bonusByPlayer = sd.bonusByPlayer || {};
  let html = `<tr><th>Player</th><th>Hand</th><th>Bonus</th><th>Total</th></tr>`;
  PLAYERS.forEach(p => {
    const win  = p === winner;
    const mult = (isEast(p) || isEastWin) ? 2 : 1;
    const handDelta = win
      ? PLAYERS.filter(x => x !== winner).reduce((s, x) => s + sd.base * ((isEast(x) || isEastWin) ? 2 : 1), 0)
      : -(sd.base * mult);
    // Each player receives their own bonus from all others, and pays all others' bonuses
    const bonusDelta = PLAYERS.filter(x => x !== p).reduce((s, x) => {
      const m = (isEast(p) || isEast(x)) ? 2 : 1;
      return s + (bonusByPlayer[p] || 0) * m - (bonusByPlayer[x] || 0) * m;
    }, 0);
    const sign     = v => v >= 0 ? `+${v}` : `${v}`;
    const label    = playerResultLabel(p);
    html += `<tr class="${win ? 'win-row' : 'loss-row'}">
      <td>${escapeHTML(label)}</td>
      <td>${sign(handDelta)}</td>
      <td>${bonusDelta !== 0 ? sign(bonusDelta) : '\u2014'}</td>
      <td>${G.scores[p]}</td>
    </tr>`;
  });
  document.getElementById('scoreTable').innerHTML = html;
  document.getElementById('winOverlay').classList.remove('hidden');
}

function renderExchangePanel() {
  const panel = document.getElementById('exchangePanel');
  if (!panel) return;

  // On mobile landscape the pool itself has the three-column layout;
  // redirect slot targets there so all tile rendering logic stays identical.
  const usingMobilePool = window.innerHeight <= 500 &&
    !!document.getElementById('mobileIncomingSlots');
  const incomingPanel = usingMobilePool
    ? document.getElementById('mobileIncomingSlots')
    : document.getElementById('exchangeIncomingPanel');
  const outgoingPanel = usingMobilePool
    ? document.getElementById('mobileOutgoingSlots')
    : document.getElementById('exchangeOutgoingPanel');
  if (!incomingPanel || !outgoingPanel) return;
  const incomingSection = usingMobilePool
    ? document.getElementById('mobileIncomingSlots')?.parentElement
    : incomingPanel.parentElement;
  const outgoingSection = usingMobilePool
    ? document.getElementById('mobileOutgoingSlots')?.parentElement
    : outgoingPanel.parentElement;
  const tileSize = usingMobilePool ? 'lg' : 'md';
  const recTiles = G.receivedExchanges && G.receivedExchanges[G.mySeat] ? G.receivedExchanges[G.mySeat] : [];
  const isExchangePhase = G.globalPhase && (
    G.globalPhase.startsWith('charleston') || 
    G.globalPhase.startsWith('ttt_exchange') || 
    G.globalPhase.startsWith('wall_exchange') ||
    G.globalPhase === 'american_courtesy_select'
  );
  const isPromptPhase = G.globalPhase && (G.globalPhase.endsWith('_prompt') || G.globalPhase.endsWith('_prompt_more'));
  const shouldShowPanel = isExchangePhase || (isPromptPhase && recTiles.length > 0);

  if (!shouldShowPanel) {
    panel.classList.add('hidden');
    panel.style.cssText = '';
    document.body.classList.remove('exchange-active');
    return;
  }
  
  if (G.humanPhase === 'exchange_wait' || isPromptPhase) {
    panel.classList.add('disabled-panel');
  } else {
    panel.classList.remove('disabled-panel');
  }
  
  if (usingMobilePool) {
    panel.classList.add('hidden');
    panel.style.cssText = '';
  } else {
    panel.classList.remove('hidden');
  }
  document.body.classList.add('exchange-active');
  incomingPanel.innerHTML = '';
  outgoingPanel.innerHTML = '';
  
  let targets = [];
  if (G.globalPhase === 'charleston_1_1') {
     const destMapping = {east:'south', south:'west', west:'north', north:'east'};
     targets = [destMapping[G.mySeat], destMapping[G.mySeat], destMapping[G.mySeat]];
  } else if (G.globalPhase === 'charleston_1_2' || G.globalPhase === 'charleston_2_2' || G.globalPhase === 'american_courtesy_select') {
     const destMapping = {east:'west', west:'east', south:'north', north:'south'};
     targets = [destMapping[G.mySeat], destMapping[G.mySeat], destMapping[G.mySeat]];
  } else if (G.globalPhase === 'charleston_1_3' || G.globalPhase === 'charleston_2_1') {
     const destMapping = {east:'north', north:'west', west:'south', south:'east'};
     targets = [destMapping[G.mySeat], destMapping[G.mySeat], destMapping[G.mySeat]];
  } else if (G.globalPhase === 'charleston_2_3') {
     const destMapping = {east:'south', south:'west', west:'north', north:'east'};
     targets = [destMapping[G.mySeat], destMapping[G.mySeat], destMapping[G.mySeat]];
  } else if (G.globalPhase === 'charleston_1') {
     const destMapping = {east:'south', south:'east', north:'west', west:'north'};
     targets = [destMapping[G.mySeat], destMapping[G.mySeat], destMapping[G.mySeat]];
  } else if (G.globalPhase === 'charleston_2') {
     const destMapping = {east:'north', north:'east', south:'west', west:'south'};
     targets = [destMapping[G.mySeat], destMapping[G.mySeat], destMapping[G.mySeat]];
  } else if (G.globalPhase === 'charleston_3') {
     const destMapping = {east:'west', west:'east', south:'north', north:'south'};
     targets = [destMapping[G.mySeat], destMapping[G.mySeat], destMapping[G.mySeat]];
  } else if (G.globalPhase.startsWith('ttt')) {
     targets = Object.keys(G.windMap || {east:'',south:'',west:'',north:''}).filter(k => k !== G.mySeat);
  } else {
     targets = ['wall', 'wall', 'wall'];
  }
  
  const selIds = G.selectedExchangeTiles || [];
  const handTiles = G.hands[G.mySeat] || [];
  const isTttExchange = G.globalPhase && G.globalPhase.startsWith('ttt_exchange');
  const isWallExchange = G.globalPhase && G.globalPhase.startsWith('wall_exchange');
  const isTttPrompt = G.globalPhase && (G.globalPhase === 'ttt_prompt' || G.globalPhase === 'ttt_prompt_more');
  const isWallPrompt = G.globalPhase && (G.globalPhase === 'wall_prompt' || G.globalPhase === 'wall_prompt_more');
  const isAmericanBlind = !!(G.americanRoundEnabled && /^charleston_[12]_3$/.test(G.globalPhase || ''));
  const americanDirection = G.americanRoundEnabled ? getAmericanExchangeDirection(G.globalPhase) : null;
  const courtesyCount = G.globalPhase === 'american_courtesy_select' ? (G.americanCourtesyPassCount || 0) : 3;
  const showIncoming = isPromptPhase ? recTiles.length > 0 : (isWallExchange || recTiles.length > 0 || !isTttExchange);
  const showOutgoing = !isPromptPhase;

  incomingSection?.classList.toggle('hidden', !showIncoming);
  outgoingSection?.classList.toggle('hidden', !showOutgoing);

  for (let i = 0; i < 3; i++) {
     if (showIncoming) {
       const recTile = recTiles[i] || null;
       const inSlot = document.createElement('div');
       inSlot.className = 'exchange-slot';
       const inLbl = document.createElement('div');
       inLbl.className = 'exchange-slot-label';
       const inBox = document.createElement('div');
       inBox.className = 'exchange-slot-box exchange-slot-box-incoming';

       if (recTile) {
          let fromName = recTile._from ? ((G.playerNames && G.playerNames[recTile._from]) || recTile._from) : 'Wall';
          if (fromName.startsWith('Bot (')) fromName = fromName.replace('Bot (', '').replace(')', '');
          inLbl.textContent = americanDirection
            ? `FROM ${americanDirection.incoming.toUpperCase()}`
            : `FROM ${fromName.substring(0, 10)}`;
	          if (!recTile._inHand) {
	            inBox.classList.add('has-tile');
            const tileEl = document.createElement('div');
            tileEl.innerHTML = renderTile(recTile, { size: tileSize, selectable: false, selected: false, draggable: true });
            const realTile = tileEl.firstElementChild;
            if (selIds.includes(recTile.id)) realTile.classList.add('selected');
            realTile.onclick = () => {
              if (typeof window.receiveTileClick === 'function') window.receiveTileClick(recTile.id);
            };
            inBox.appendChild(realTile);
          } else {
            inBox.classList.add('exchange-slot-box-empty');
          }
       } else {
          inLbl.textContent = americanDirection
            ? `FROM ${americanDirection.incoming.toUpperCase()}`
            : ((isWallExchange || isWallPrompt) ? 'FROM WALL' : (isTttPrompt ? 'FROM' : 'FROM'));
          inBox.classList.add('exchange-slot-box-empty');
       }

       inSlot.appendChild(inLbl);
       inSlot.appendChild(inBox);
       incomingPanel.appendChild(inSlot);
     }

     if (!showOutgoing) continue;

     const slot = document.createElement('div');
     slot.className = 'exchange-slot';
     const lbl = document.createElement('div');
     lbl.className = 'exchange-slot-label';
     const box = document.createElement('div');
     box.className = 'exchange-slot-box exchange-slot-box-outgoing';
     const tgtSeat = targets[i];
     let tgtName = tgtSeat === 'wall' ? 'Wall' : ((G.playerNames && G.playerNames[tgtSeat]) || tgtSeat);
     if (tgtName.startsWith('Bot (')) tgtName = tgtName.replace('Bot (', '').replace(')', '');
     lbl.textContent = americanDirection
       ? `TO ${americanDirection.outgoing.toUpperCase()}`
       : `TO ${tgtName.substring(0, 10)}`;

	     if (i >= courtesyCount) {
	        box.classList.add('exchange-slot-box-empty');
	     } else if (i < selIds.length) {
	        const id = selIds[i];
        const t = handTiles.find(x => x.id === id) || recTiles.find(x => x.id === id && !x._inHand);
        if (t) {
          const tileEl = document.createElement('div');
          tileEl.innerHTML = renderTile(t, { size: tileSize, selectable: false, selected: false, draggable: true });
          const realTile = tileEl.firstElementChild;
          realTile.classList.add('selected');
          realTile.onclick = () => selectTile(t.id);
          box.classList.add('has-tile');
          box.appendChild(realTile);
	     } else {
	        box.classList.add('exchange-slot-box-empty');
	     }
     } else {
        box.classList.add('exchange-slot-box-empty');
     }
     
     slot.appendChild(lbl);
     slot.appendChild(box);
     outgoingPanel.appendChild(slot);
  }

  // Mobile pool only: wire up drag/touch handlers on the now-populated pool elements.
  if (usingMobilePool) {
    setupMobilePoolDragDrop();
  }

}

window.renderExchangePanel = renderExchangePanel;
window.renderReceivedPanel = function() {};

// Tile image retry — if a tile <img> fails to load (flaky cellular, transient
// server hiccup), retry up to 2 times with backoff. After that, the service
// worker's Blank.svg fallback fills in. Without this, a single failed image
// stays broken until the tile is re-rendered.
document.addEventListener('error', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement)) return;
  if (!/\/images\/tiles\//.test(img.src)) return;
  const tries = (img.__tileRetries || 0) + 1;
  if (tries > 2) return;
  img.__tileRetries = tries;
  const baseSrc = img.src.replace(/[?&]_r=\d+/, '');
  const sep = baseSrc.includes('?') ? '&' : '?';
  setTimeout(() => { img.src = baseSrc + sep + '_r=' + tries; }, 250 * tries);
}, /* useCapture */ true);
