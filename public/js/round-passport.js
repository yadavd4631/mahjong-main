(function() {
  function applyGameStateUI({ G, wasPassportSet }) {
    const optionsBtn = document.getElementById('passportGuideBtn');
    if (optionsBtn) {
      optionsBtn.style.display = 'block';
      if (!wasPassportSet && !window.__passportGuideClosedOnce) {
        window.__passportGuideClosePending = true;
        renderPassportOptions();
        document.getElementById('passportOptionsOverlay')?.classList.remove('hidden');
      }
    }

    const southCardBtn = document.getElementById('southCardGuideBtn');
    if (southCardBtn) southCardBtn.style.display = 'none';
    const jokerBtn = document.getElementById('northWestJokerBtn');
    if (jokerBtn) jokerBtn.style.display = 'none';
    document.getElementById('southDealerPromptOverlay')?.classList.add('hidden');
    document.getElementById('southCardSelectOverlay')?.classList.add('hidden');
    G._winningSouthCard = null;
  }

  function handleGameOverPayload({ G, winner, winnerHand, winnerDisplayed, passportSlots, remainingSlots, passportClaim }) {
    if (winner && winner !== (G.mySeat || 'south')) {
      G.hands[winner] = winnerHand || G.hands[winner];
      G.displayed[winner] = winnerDisplayed || G.displayed[winner];
      G._winningArrangement = null;
    }
    G._winningPassportInfo = (passportSlots && remainingSlots && passportClaim)
      ? { passportSlots, remainingSlots, passportClaim }
      : null;
    G._winningSouthCard = null;
  }

  function showWrongMahjongOverlay({ seat, name, mySeat, passportFailReason }) {
    const overlay = document.getElementById('passportDeadOverlay');
    const titleEl = document.getElementById('passportDeadTitle');
    const msgEl = document.getElementById('passportDeadMsg');
    const reasonEl = document.getElementById('passportDeadReason');

    if (seat === mySeat) {
      titleEl.textContent = 'Passport Not Met!';
      msgEl.textContent = 'Your hand does not satisfy the declared passport. You are now dead and cannot win this round.';
      reasonEl.textContent = passportFailReason || '';
    } else {
      titleEl.textContent = `${name}'s passport was not satisfied!`;
      msgEl.textContent = `${name} is now dead and cannot win this round.`;
      reasonEl.textContent = '';
    }

    overlay.classList.remove('hidden');
    setTimeout(() => overlay.classList.add('hidden'), 4000);
  }

  function openMahjongDeclaration() {
    const passportModule = document.getElementById('passportModule');
    if (typeof window.configurePassportDeclModule === 'function') window.configurePassportDeclModule();
    if (passportModule) passportModule.classList.remove('hidden');
    const freshPassportDropdown = document.getElementById('passportDropdown');
    if (freshPassportDropdown) freshPassportDropdown.value = '';

    declSlots = [];
    declSlotDefs = [];
    buildPassportDeclSlots(null);
    renderPassportDeclTiles();
    document.getElementById('mahjongDeclInstruction').textContent =
      'Choose the passport you built, then drag tiles or whole exposed sets into the matching spaces.';
    document.getElementById('mahjongDeclOverlay').classList.remove('hidden');
    setupDeclTouchDnd();
    return true;
  }

  function buildWinningHandHTML({ G, winner, groupHTML }) {
    if (!(G._winningPassportInfo && G._winningPassportInfo.passportSlots && G._winningPassportInfo.remainingSlots)) {
      return '';
    }

    const passportLabels = {
      'three_pungs_diff_suits': 'Three Pungs (Different Suits)',
      'three_pungs_same_suit': 'Three Pungs (Same Suit)',
      'three_chows_diff_suits': 'Three Chows (Different Suits)',
      'three_chows_same_suit': 'Three Chows (Same Suit)',
      'three_crochets': 'Three Crochets',
      'three_mixed_chows': 'Three Mixed Chows',
      'three_pairs_same_suit': 'Three Pairs (Same Suit)',
      'three_pairs_diff_suits': 'Three Pairs (Different Suits)',
      'three_knits_same_two_suits': 'Three Knits (Two Suits)',
      'honour_pung_honour_pair': 'Honour Pung + Honour Pair',
      'news_plus_wind': 'NEWS + Wind',
      'grw_honour_pair': 'GRW + Honour Pair',
      'crochet_knit': 'Crochet + Knit Pair',
    };

    const { passportSlots, remainingSlots, passportClaim } = G._winningPassportInfo;
    let passportHTML = '';
    let remainderHTML = '';
    const passportTiles = passportSlots.flat();
    if (passportTiles.length > 0) {
      const passportLabel = passportLabels[passportClaim] || passportClaim;
      passportHTML = `<div class="win-hand-group passport-section">
        <div class="win-hand-set-label">🔑 ${passportLabel}</div>
        <div class="win-hand-set">${passportTiles.map(t => renderTile(t, { size:'sm', isStatic:true })).join('')}</div>
      </div>`;
    }

    remainingSlots.forEach(slot => {
      if (slot && slot.length > 0) remainderHTML += groupHTML(slot);
    });

    (G.displayed[winner] || []).forEach(set => {
      const setIds = new Set(set.map(t => t.id));
      const passportIds = new Set(passportTiles.map(t => t.id));
      const remainingIds = new Set(remainingSlots.flat().map(t => t.id));
      if (!Array.from(setIds).every(id => passportIds.has(id) || remainingIds.has(id))) {
        remainderHTML += groupHTML(set);
      }
    });

    return `<div class="passport-win-rows">
      ${passportHTML ? `<div class="passport-win-row passport-win-row-primary">${passportHTML}</div>` : ''}
      ${remainderHTML ? `<div class="passport-win-row passport-win-row-remainder">${remainderHTML}</div>` : ''}
    </div>`;
  }

  registerRoundMode({
    key: 'passport',
    getRoundLabel: () => 'East Round · Passport Mode',
    getWaitOverlayMessage: () => 'Arranging tiles (Passport Mode)… please wait.',
    applyGameStateUI,
    handleGameOverPayload,
    showWrongMahjongOverlay,
    openMahjongDeclaration,
    buildWinningHandHTML,
  });
})();
