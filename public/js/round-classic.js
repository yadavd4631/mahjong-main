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

  function showWrongMahjongOverlay({ seat, name, mySeat }) {
    const overlay = document.getElementById('deadHandOverlay');
    const titleEl = document.getElementById('deadHandTitle');
    const msgEl = document.getElementById('deadHandMsg');

    if (seat === mySeat) {
      titleEl.textContent = 'Invalid Hand!';
      msgEl.textContent = 'Your arrangement was invalid. You are now dead and cannot win this round.';
    } else {
      titleEl.textContent = `${name} declared an invalid hand!`;
      msgEl.textContent = `${name} is now dead and cannot win this round.`;
    }

    overlay.classList.remove('hidden');
    setTimeout(() => overlay.classList.add('hidden'), 4000);
  }

  function openMahjongDeclaration({ hand, displayed, hasExtDisc, claimTile }) {
    const container = document.getElementById('declSetsContainer');
    const passportModule = document.getElementById('passportModule');
    const passportDropdown = document.getElementById('passportDropdown');
    if (passportModule) passportModule.classList.add('hidden');
    if (passportDropdown) passportDropdown.value = '';

    document.getElementById('mahjongDeclInstruction').textContent = 'Drag tiles from your hand into the slots.';

    declSlots = [];
    declSlotDefs = [];

    const lockedCount = displayed.length;
    const neededSets = 4 - lockedCount;
    for (let i = 0; i < neededSets; i++) declSlots.push([]);
    declSlots.push([]);

    container.innerHTML = '';

    displayed.forEach((set, i) => {
      const row = document.createElement('div');
      row.className = 'decl-set-row';
      row.innerHTML = `
        <div class="decl-set-label">Set ${i + 1} <span class="lock-icon">🔒</span></div>
        <div class="decl-slot locked">
          ${set.map(t => renderTile(t, { size: 'md', isStatic: true })).join('')}
        </div>`;
      container.appendChild(row);
    });

    for (let i = 0; i < neededSets; i++) {
      const setNum = lockedCount + i + 1;
      const row = document.createElement('div');
      row.className = 'decl-set-row';
      row.innerHTML = `
        <div class="decl-set-label">Set ${setNum}</div>
        <div class="decl-slot" id="declSlot-${i}"
          ondragover="declDragOver(event,${i})"
          ondragleave="declDragLeave(event,${i})"
          ondrop="declDrop(event,${i})">
          <div class="decl-slot-placeholder">Drag 3 tiles here</div>
        </div>`;
      container.appendChild(row);
    }

    const pairRow = document.createElement('div');
    pairRow.className = 'decl-set-row';
    pairRow.innerHTML = `
      <div class="decl-set-label">Pair</div>
      <div class="decl-slot" id="declSlot-pair"
        ondragover="declDragOver(event,'pair')"
        ondragleave="declDragLeave(event,'pair')"
        ondrop="declDrop(event,'pair')">
        <div class="decl-slot-placeholder">Drag 2 tiles here</div>
      </div>`;
    container.appendChild(pairRow);

    const handEl = document.getElementById('declHandTiles');
    const allDraggable = hasExtDisc ? [...hand, claimTile] : hand;
    handEl.innerHTML = allDraggable.map(t => {
      const isDisc = claimTile && t.id === claimTile.id;
      const style = isDisc ? 'style="outline:2px solid var(--rose);border-radius:8px;padding:2px;"' : '';
      return `<div draggable="true" ondragstart="declHandDragStart(event,${t.id})" id="declhand-${t.id}" data-tile-id="${t.id}" data-drag-from="hand" ${style}>
        ${renderTile(t, { size: 'md', isStatic: true })}
      </div>`;
    }).join('');

    document.getElementById('mahjongDeclOverlay').classList.remove('hidden');
    setupDeclTouchDnd();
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
    key: 'classic',
    getRoundLabel: () => 'East Round',
    getWaitOverlayMessage: () => 'Arranging tiles… please wait.',
    applyGameStateUI,
    handleGameOverPayload,
    showWrongMahjongOverlay,
    openMahjongDeclaration,
    buildWinningHandHTML,
  });
})();
