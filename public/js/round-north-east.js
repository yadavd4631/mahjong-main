(function() {
  const PASSPORT_LABELS = {
    three_pungs_diff_suits: 'Three Pungs (Different Suits)',
    three_pungs_same_suit: 'Three Pungs (Same Suit)',
    three_chows_diff_suits: 'Three Chows (Different Suits)',
    three_chows_same_suit: 'Three Chows (Same Suit)',
    three_crochets: 'Three Crochets',
    three_mixed_chows: 'Three Mixed Chows',
    three_pairs_same_suit: 'Three Pairs (Same Suit)',
    three_pairs_diff_suits: 'Three Pairs (Different Suits)',
    three_knits_same_two_suits: 'Three Knits (Two Suits)',
    honour_pung_honour_pair: 'Honour Pung + Honour Pair',
    news_plus_wind: 'NEWS + Wind',
    grw_honour_pair: 'GRW + Honour Pair',
    crochet_knit: 'Crochet + Knit Pair',
  };

  function applyGameStateUI({ G }) {
    const optionsBtn = document.getElementById('passportGuideBtn');
    if (optionsBtn) {
      optionsBtn.style.display = 'block';
      optionsBtn.textContent = 'Passport Options';
    }
    const southCardBtn = document.getElementById('southCardGuideBtn');
    if (southCardBtn) southCardBtn.style.display = 'none';
    document.getElementById('southDealerPromptOverlay')?.classList.add('hidden');
    document.getElementById('southCardSelectOverlay')?.classList.add('hidden');
    G._winningPassportInfo = null;
    G._winningSouthCard = null;
  }

  function handleGameOverPayload({ G, winner, winnerHand, winnerDisplayed, concealedKongs, northClaims, northPassportSlots, northRemainderSlot }) {
    if (winner && winner !== (G.mySeat || 'south')) {
      G.hands[winner] = winnerHand || G.hands[winner];
      G.displayed[winner] = winnerDisplayed || G.displayed[winner];
      G._winningArrangement = null;
    }
    if (concealedKongs) G.concealedKongs = concealedKongs;
    G._winningNorthInfo = (northClaims && northPassportSlots)
      ? { northClaims, northPassportSlots, northRemainderSlot: northRemainderSlot || [] }
      : null;
    G._winningPassportInfo = null;
    G._winningSouthCard = null;
  }

  function showWrongMahjongOverlay({ seat, name, mySeat, passportFailReason }) {
    const overlay = document.getElementById('passportDeadOverlay');
    const titleEl = document.getElementById('passportDeadTitle');
    const msgEl = document.getElementById('passportDeadMsg');
    const reasonEl = document.getElementById('passportDeadReason');

    if (seat === mySeat) {
      titleEl.textContent = 'North Hand Not Met!';
      msgEl.textContent = 'Your hand must complete two valid passports. You are now dead and cannot win this round.';
      reasonEl.textContent = passportFailReason || '';
    } else {
      titleEl.textContent = `${name}'s North hand was not satisfied!`;
      msgEl.textContent = `${name} is now dead and cannot win this round.`;
      reasonEl.textContent = '';
    }

    overlay.classList.remove('hidden');
    setTimeout(() => overlay.classList.add('hidden'), 4000);
  }

  function openMahjongDeclaration() {
    const passportModule = document.getElementById('passportModule');
    if (passportModule) {
      passportModule.classList.remove('hidden');
      passportModule.innerHTML = `
        <div class="passport-decl-title">Arrange North (East)</div>
        <p class="passport-decl-copy">Select two passports you completed.</p>
        <select id="northPassportOne" class="passport-decl-select" onchange="onNorthPassportChange()">
          ${window.getPassportSelectOptionsHTML?.('First passport') || ''}
        </select>
        <select id="northPassportTwo" class="passport-decl-select" onchange="onNorthPassportChange()">
          ${window.getPassportSelectOptionsHTML?.('Second passport') || ''}
        </select>`;
    }

    declSlots = [];
    declSlotDefs = [];
    window.buildNorthDeclSlots?.(null, null);
    renderPassportDeclTiles();
    document.getElementById('mahjongDeclInstruction').textContent =
      'Choose two passports, then drag tiles or whole exposed sets into the North spaces.';
    document.getElementById('mahjongDeclOverlay').classList.remove('hidden');
    setupDeclTouchDnd();
    return true;
  }

  function buildWinningHandHTML({ G, groupHTML }) {
    const info = G._winningNorthInfo;
    if (!(info && info.northPassportSlots)) return '';

    let html = '';
    info.northPassportSlots.forEach((passportGroup, i) => {
      const claim = info.northClaims?.[i];
      const tiles = (passportGroup || []).flat();
      if (!tiles.length) return;
      html += `<div class="win-hand-group passport-section">
        <div class="win-hand-set-label">北 Passport ${i + 1}: ${PASSPORT_LABELS[claim] || claim || ''}</div>
        <div class="win-hand-set">${tiles.map(t => renderTile(t, { size:'sm', isStatic:true })).join('')}</div>
      </div>`;
    });

    if (info.northRemainderSlot && info.northRemainderSlot.length) {
      html += groupHTML(info.northRemainderSlot);
    }
    return html;
  }

  registerRoundMode({
    key: 'north',
    getRoundLabel: () => 'North (East)',
    getWaitOverlayMessage: () => 'Checking North passports... please wait.',
    applyGameStateUI,
    handleGameOverPayload,
    showWrongMahjongOverlay,
    openMahjongDeclaration,
    buildWinningHandHTML,
  });
})();
