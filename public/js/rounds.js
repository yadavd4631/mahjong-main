(function() {
  const registry = Object.create(null);

  function registerRoundMode(mode) {
    if (!mode || !mode.key) throw new Error('Round mode must include a key');
    registry[mode.key] = mode;
  }

  function getRoundModeKey(state = window.G) {
    if (state && state.northWestRoundEnabled) return 'north-west';
    if (state && state.americanRoundEnabled) return 'american';
    if (state && state.northRoundEnabled) return 'north';
    if (state && state.westRoundEnabled) return 'west';
    if (state && state.southRoundEnabled) return 'south';
    if (state && state.passportEnabled) return 'passport';
    return 'classic';
  }

  function getRoundMode(state = window.G) {
    return registry[getRoundModeKey(state)] || registry.classic || null;
  }

  window.RoundModes = registry;
  window.registerRoundMode = registerRoundMode;
  window.getRoundModeKey = getRoundModeKey;
  window.getCurrentRoundMode = getRoundMode;
})();
