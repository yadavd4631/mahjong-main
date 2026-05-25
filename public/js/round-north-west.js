(function() {
  function ensureJokerOverlay() {
    let overlay = document.getElementById('northWestJokerOverlay');
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'northWestJokerOverlay';
    overlay.className = 'overlay hidden';
    overlay.innerHTML = `
      <div class="modal-box" style="max-width:460px;text-align:center;">
        <h2>Choose Joker</h2>
        <p id="northWestJokerMsg" style="color:var(--text3);font-size:13px;margin-bottom:16px;"></p>
        <div class="modal-actions" style="justify-content:center;flex-wrap:wrap;">
          ${[2, 3, 4, 5, 6, 7, 8].map(n => `<button class="btn btn-outline" onclick="chooseNorthWestJoker(${n})">${n}</button>`).join('')}
        </div>
      </div>`;
    document.body.appendChild(overlay);
    return overlay;
  }

  function ensureJokerInfoOverlay() {
    let overlay = document.getElementById('northWestJokerInfoOverlay');
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'northWestJokerInfoOverlay';
    overlay.className = 'overlay hidden';
    overlay.innerHTML = `
      <div class="modal-box" style="max-width:420px;text-align:center;position:relative;">
        <button type="button" class="po-close-btn" onclick="hideNorthWestJokerInfo()" aria-label="Close">✕</button>
        <h2>Joker</h2>
        <p id="northWestJokerInfoMsg" style="color:var(--text3);font-size:13px;margin-bottom:14px;"></p>
        <div id="northWestJokerValue" style="font-size:46px;font-weight:800;color:var(--rose);line-height:1;"></div>
      </div>`;
    document.body.appendChild(overlay);
    return overlay;
  }

  function updateJokerInfo(G) {
    const overlay = ensureJokerInfoOverlay();
    const msg = document.getElementById('northWestJokerInfoMsg');
    const value = document.getElementById('northWestJokerValue');
    const jokerNumber = G?.northWestJokerNumber;
    if (msg) msg.textContent = jokerNumber
      ? `All ${jokerNumber}s across the three suits are jokers for Mahjong verification.`
      : 'East has not selected the joker yet.';
    if (value) value.textContent = jokerNumber ? String(jokerNumber) : '-';
    return overlay;
  }

  function eastSeatOf(G) {
    return Object.keys(G.windMap || {}).find(seat => G.windMap[seat] === 'east') || 'east';
  }

  function applyGameStateUI({ G }) {
    const optionsBtn = document.getElementById('passportGuideBtn');
    if (optionsBtn) optionsBtn.style.display = 'none';
    const southCardBtn = document.getElementById('southCardGuideBtn');
    if (southCardBtn) southCardBtn.style.display = 'none';
    const jokerBtn = document.getElementById('northWestJokerBtn');
    if (jokerBtn) jokerBtn.style.display = G.northWestJokerNumber ? 'block' : 'none';
    document.getElementById('southDealerPromptOverlay')?.classList.add('hidden');
    updateJokerInfo(G);

    if (G.northWestJokerNumber && window.__northWestSeenJoker !== G.northWestJokerNumber) {
      window.__northWestSeenJoker = G.northWestJokerNumber;
      if (typeof showToast === 'function') showToast(`Joker is ${G.northWestJokerNumber}`, 4000);
    }

    const overlay = ensureJokerOverlay();
    if (G.globalPhase !== 'north_west_joker_select') {
      overlay.classList.add('hidden');
      return;
    }
    const eastSeat = eastSeatOf(G);
    const eastName = G.playerNames?.[eastSeat] || 'East';
    const msg = document.getElementById('northWestJokerMsg');
    if (msg) {
      msg.textContent = eastSeat === G.mySeat
        ? 'Pick a joker number from 2 to 8 before the tiles are dealt.'
        : `Waiting for ${eastName} (East) to pick the joker.`;
    }
    overlay.classList.toggle('hidden', eastSeat !== G.mySeat);
  }

  function handleGameOverPayload({ G, winner, winnerHand, winnerDisplayed, concealedKongs }) {
    if (winner && winner !== (G.mySeat || 'south')) {
      G.hands[winner] = winnerHand || G.hands[winner];
      G.displayed[winner] = winnerDisplayed || G.displayed[winner];
      G._winningArrangement = null;
    }
    if (concealedKongs) G.concealedKongs = concealedKongs;
    G._winningPassportInfo = null;
    G._winningSouthCard = null;
  }

  function showWrongMahjongOverlay({ seat, name, mySeat, passportFailReason }) {
    const overlay = document.getElementById('deadHandOverlay');
    const titleEl = document.getElementById('deadHandTitle');
    const msgEl = document.getElementById('deadHandMsg');
    if (seat === mySeat) {
      titleEl.textContent = 'North (West) Hand Not Met!';
      msgEl.textContent = `${passportFailReason || 'Your hand is not a legal North (West) hand.'} You are now dead and cannot win this round.`;
    } else {
      titleEl.textContent = `${name} declared the wrong North (West) hand!`;
      msgEl.textContent = `${passportFailReason || ''} ${name} is now dead and cannot win this round.`;
    }
    overlay.classList.remove('hidden');
    setTimeout(() => overlay.classList.add('hidden'), 4000);
  }

  function openMahjongDeclaration({ G, socket, currentRoom, hand, displayed, hasExtDisc, claimTile }) {
    const allTiles = hasExtDisc ? [...hand, ...displayed.flat(), claimTile] : [...hand, ...displayed.flat()];
    socket.emit('playerMahjong', { code: currentRoom, slots: [allTiles] });
    G._claimedDiscard = null;
    return true;
  }

  function buildWinningHandHTML({ G, winner, groupHTML }) {
    const rules = window.NorthWestRules;
    const westRules = window.WestRules;
    const tileKeyFn = rules?.tileKey || westRules?.tileKey || (t => {
      if (!t) return '';
      if (t.suit === 'wind') return `wind-${t.value}`;
      if (t.suit === 'dragon') return `dragon-${t.value}`;
      return `${t.suit}-${t.value}`;
    });
    const isPungKong = set => Array.isArray(set)
      && (set.length === 3 || set.length === 4)
      && set.every(t => tileKeyFn(t) === tileKeyFn(set[0]));
    const setSignature = set => `${set.length}:${tileKeyFn(set?.[0])}`;
    const makeCounts = sets => {
      const counts = new Map();
      (sets || []).filter(isPungKong).forEach(set => {
        const sig = setSignature(set);
        counts.set(sig, (counts.get(sig) || 0) + 1);
      });
      return counts;
    };
    const displayedCounts = makeCounts(G.displayed[winner] || []);
    const concealedKongCounts = makeCounts(G.concealedKongs?.[winner] || []);
    const consume = (counts, set) => {
      const sig = setSignature(set);
      const count = counts.get(sig) || 0;
      if (!count) return false;
      if (count === 1) counts.delete(sig);
      else counts.set(sig, count - 1);
      return true;
    };
    const originalTilesById = new Map([
      ...(G.hands[winner] || []),
      ...(G.displayed[winner] || []).flat(),
      ...(G.concealedKongs?.[winner] || []).flat(),
    ].map(t => [t.id, t]));
    const restoreOriginalTiles = set => (set || []).map(t => originalTilesById.get(t.id) || t);
    const groupWithExposure = (displaySet, arrangementSet = displaySet) => {
      if (!isPungKong(arrangementSet)) return groupHTML(displaySet);
      if (consume(displayedCounts, arrangementSet)) return groupHTML(displaySet, { labelSuffix: 'Exposed' });
      if (consume(concealedKongCounts, arrangementSet)) return groupHTML(displaySet, { labelSuffix: 'Concealed' });
      return groupHTML(displaySet, { labelSuffix: 'Concealed' });
    };
    const bonusTiles = G.bonus?.[winner] || [];
    const bonusHTML = bonusTiles.length ? groupHTML(bonusTiles, { label: 'Flowers / Seasons' }) : '';

    const result = rules?.validateMahjong?.({
      hand: G.hands[winner] || [],
      displayed: G.displayed[winner] || [],
      concealedKongs: G.concealedKongs?.[winner] || [],
      bonus: G.bonus?.[winner] || [],
      seat: winner,
      windMap: G.windMap,
      jokerNumber: G.northWestJokerNumber,
    });

    if (result?.ok && result.arrangement) {
      let arranged = '';
      result.arrangement.sets.forEach(set => { arranged += groupWithExposure(restoreOriginalTiles(set), set); });
      if (result.arrangement.pair?.length) arranged += groupHTML(restoreOriginalTiles(result.arrangement.pair));
      arranged += bonusHTML;
      return arranged;
    }

    let html = '';
    (G.displayed[winner] || []).forEach(set => { html += groupHTML(set, { labelSuffix: 'Exposed' }); });
    (G.concealedKongs?.[winner] || []).forEach(set => { html += groupHTML(set, { labelSuffix: 'Concealed' }); });
    const hand = G.hands[winner] || [];
    if (hand.length) html += groupHTML(hand);
    html += bonusHTML;
    return html;
  }

  window.chooseNorthWestJoker = function(number) {
    if (!window.socket || !window.currentRoom) return;
    window.socket.emit('chooseNorthWestJoker', { code: window.currentRoom, number });
  };

  window.showNorthWestJokerInfo = function() {
    const overlay = updateJokerInfo(window.G || {});
    overlay.classList.remove('hidden');
  };

  window.hideNorthWestJokerInfo = function() {
    document.getElementById('northWestJokerInfoOverlay')?.classList.add('hidden');
  };

  registerRoundMode({
    key: 'north-west',
    getRoundLabel: G => `North (West)${G?.northWestJokerNumber ? ` - Joker ${G.northWestJokerNumber}` : ''}`,
    getWaitOverlayMessage: () => 'Checking North (West) hand... please wait.',
    applyGameStateUI,
    handleGameOverPayload,
    showWrongMahjongOverlay,
    openMahjongDeclaration,
    buildWinningHandHTML,
  });
})();
