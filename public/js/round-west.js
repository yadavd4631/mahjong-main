(function() {
  function applyGameStateUI({ G }) {
    const optionsBtn = document.getElementById('passportGuideBtn');
    if (optionsBtn) optionsBtn.style.display = 'none';
    const southCardBtn = document.getElementById('southCardGuideBtn');
    if (southCardBtn) southCardBtn.style.display = 'none';
    const jokerBtn = document.getElementById('northWestJokerBtn');
    if (jokerBtn) jokerBtn.style.display = 'none';

    document.getElementById('southDealerPromptOverlay')?.classList.add('hidden');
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
      titleEl.textContent = 'West Hand Not Met!';
      msgEl.textContent = `${passportFailReason || 'Your hand is not a legal Goulash hand.'} You are now dead and cannot win this round.`;
    } else {
      titleEl.textContent = `${name} declared the wrong West hand!`;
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
    const rules = window.WestRules;
    const tileKeyFn = rules?.tileKey || (t => {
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
    const groupWithExposure = set => {
      if (!isPungKong(set)) return groupHTML(set);
      if (consume(displayedCounts, set)) return groupHTML(set, { labelSuffix: 'Exposed' });
      if (consume(concealedKongCounts, set)) return groupHTML(set, { labelSuffix: 'Concealed' });
      return groupHTML(set, { labelSuffix: 'Concealed' });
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
    });

    if (result?.ok && result.arrangement) {
      let arranged = '';
      result.arrangement.sets.forEach(set => { arranged += groupWithExposure(set); });
      if (result.arrangement.pair?.length) arranged += groupHTML(result.arrangement.pair);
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

  registerRoundMode({
    key: 'west',
    getRoundLabel: () => 'West Round - Goulash',
    getWaitOverlayMessage: () => 'Checking West/Goulash hand... please wait.',
    applyGameStateUI,
    handleGameOverPayload,
    showWrongMahjongOverlay,
    openMahjongDeclaration,
    buildWinningHandHTML,
  });
})();
