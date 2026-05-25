(function() {
  function applyGameStateUI({ G }) {
    const optionsBtn = document.getElementById('passportGuideBtn');
    if (optionsBtn) optionsBtn.style.display = 'none';
    const southCardBtn = document.getElementById('southCardGuideBtn');
    if (southCardBtn) southCardBtn.style.display = 'none';
    const jokerBtn = document.getElementById('northWestJokerBtn');
    if (jokerBtn) jokerBtn.style.display = 'none';

    document.getElementById('southDealerPromptOverlay')?.classList.add('hidden');
    document.getElementById('passportOptionsOverlay')?.classList.add('hidden');
    document.getElementById('southCardSelectOverlay')?.classList.add('hidden');

    G._winningPassportInfo = null;
    G._winningSouthCard = null;
  }

  function handleGameOverPayload({ G, winner, winnerHand, winnerDisplayed }) {
    if (winner && winner !== (G.mySeat || 'south')) {
      G.hands[winner] = winnerHand || G.hands[winner];
      G.displayed[winner] = winnerDisplayed || G.displayed[winner];
      G._winningArrangement = null;
    }
    G._winningPassportInfo = null;
    G._winningSouthCard = null;
  }

  function showWrongMahjongOverlay({ seat, name, mySeat, passportFailReason }) {
    const overlay = document.getElementById('deadHandOverlay');
    const titleEl = document.getElementById('deadHandTitle');
    const msgEl = document.getElementById('deadHandMsg');

    if (seat === mySeat) {
      titleEl.textContent = 'American Hand Not Met';
      msgEl.textContent = `${passportFailReason || 'Your hand does not match the American 2026 card.'} You are now dead for this round.`;
    } else {
      titleEl.textContent = `${name} declared an invalid American hand`;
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
    let html = '';
    (G.displayed[winner] || []).forEach(set => { html += groupHTML(set); });
    const hand = G.hands[winner] || [];
    if (hand.length) html += groupHTML(hand);
    return html;
  }

  registerRoundMode({
    key: 'american',
    getRoundLabel: () => 'American (2026)',
    getWaitOverlayMessage: () => 'Charleston in progress… please wait.',
    applyGameStateUI,
    handleGameOverPayload,
    showWrongMahjongOverlay,
    openMahjongDeclaration,
    buildWinningHandHTML,
  });
})();
