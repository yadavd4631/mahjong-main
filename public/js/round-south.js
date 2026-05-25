(function() {
  function applyGameStateUI({ G }) {
    const optionsBtn = document.getElementById('passportGuideBtn');
    if (optionsBtn) optionsBtn.style.display = 'none';

    const southCardBtn = document.getElementById('southCardGuideBtn');
    if (southCardBtn) southCardBtn.style.display = G.southChosenCard ? 'block' : 'none';
    const jokerBtn = document.getElementById('northWestJokerBtn');
    if (jokerBtn) jokerBtn.style.display = 'none';

    if (G.globalPhase === 'card_select' && G.humanPhase === 'card_select') {
      showSouthCardSelectOverlay(G.southCardOptions, null);
    } else {
      autoHideSouthCardSelectOverlay();
    }

    document.getElementById('southDealerPromptOverlay')?.classList.add('hidden');
  }

  function handleGameOverPayload({ G, winner, winnerHand, winnerDisplayed, southWinningCard }) {
    if (winner && winner !== (G.mySeat || 'south')) {
      G.hands[winner] = winnerHand || G.hands[winner];
      G.displayed[winner] = winnerDisplayed || G.displayed[winner];
      G._winningArrangement = null;
    }
    G._winningPassportInfo = null;
    G._winningSouthCard = southWinningCard || null;
  }

  function showWrongMahjongOverlay({ seat, name, mySeat, passportFailReason }) {
    const overlay = document.getElementById('deadHandOverlay');
    const titleEl = document.getElementById('deadHandTitle');
    const msgEl = document.getElementById('deadHandMsg');

    if (seat === mySeat) {
      titleEl.textContent = 'South Hand Not Met!';
      msgEl.textContent = `${passportFailReason} You are now dead and cannot win this round.`;
    } else {
      titleEl.textContent = `${name} declared the wrong South hand!`;
      msgEl.textContent = `${passportFailReason} ${name} is now dead and cannot win this round.`;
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

  function buildWinningHandHTML({ G, winner, groupHTML, findWinArrangement }) {
    let handHTML = '';

    if (G._winningArrangement && G._winningArrangement.length > 0) {
      G._winningArrangement.forEach(group => { if (group?.length) handHTML += groupHTML(group); });
      return handHTML;
    }

    (G.displayed[winner] || []).forEach(set => { handHTML += groupHTML(set); });
    const ht = G.hands[winner] || [];
    if (ht.length > 0) {
      const arrangement = findWinArrangement(ht);
      if (arrangement) arrangement.forEach(group => { handHTML += groupHTML(group); });
      else handHTML += groupHTML(ht);
    }
    return handHTML;
  }

  registerRoundMode({
    key: 'south',
    getRoundLabel: () => 'South Round',
    getWaitOverlayMessage: () => 'Arranging tiles… please wait.',
    applyGameStateUI,
    handleGameOverPayload,
    showWrongMahjongOverlay,
    openMahjongDeclaration,
    buildWinningHandHTML,
  });
})();
