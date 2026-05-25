// Firebase Web Configuration
// For Android: Register SHA1 72:0F:30:37:3E:CB:F0:87:D4:16:E1:FA:35:AA:FE:19:24:CD:7B:B5 in Firebase Console
const _fbConfig = {
  apiKey: "AIzaSyA4XQcM4ddtzJGVVratUhkW53tqxqUkRj8",
  authDomain: "mahjo-app.firebaseapp.com",
  projectId: "mahjo-app",
  storageBucket: "mahjo-app.firebasestorage.app",
  messagingSenderId: "773473977215",
  appId: "1:773473977215:web:260a03b14aef9f3a22504a",
  measurementId: "G-7Y2S4TV8DQ"
};

firebase.initializeApp(_fbConfig);
const _auth = firebase.auth();
const _db = firebase.firestore();

let currentUser = null;
window.__mahjoSocketAuthed = false;

const _splashStart = Date.now();
function _afterSplash(fn) {
  const remaining = 1500 - (Date.now() - _splashStart);
  if (remaining <= 0) fn(); else setTimeout(fn, remaining);
}

const _isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';

const _isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());

let _isSigningIn = false;

async function signInWithGoogle() {
  if (_isSigningIn) return;
  const provider = new firebase.auth.GoogleAuthProvider();

  const el = document.getElementById('signinError');
  if (el) el.classList.add('hidden');

  if (_isNative) {
    _isSigningIn = true;
    try {
      const FA = window.Capacitor.Plugins.FirebaseAuthentication;
      const result = await FA.signInWithGoogle();
      const idToken = result && result.credential && result.credential.idToken;
      if (!idToken) throw new Error('no-idToken');
      const cred = firebase.auth.GoogleAuthProvider.credential(idToken);
      await _auth.signInWithCredential(cred);
    } catch (err) {
      if (el) {
        el.textContent = `Sign-in failed: ${err.code || err.message}`;
        el.classList.remove('hidden');
      }
      console.error('Native sign-in error:', err);
    } finally {
      _isSigningIn = false;
    }
    return;
  }

  // web (browser) — purana behavior, jaisa tha
  if (_isLocal) { _auth.signInWithRedirect(provider); return; }
  _auth.signInWithPopup(provider).catch(err => {
    const el = document.getElementById('signinError');
    el.textContent = err.code === 'auth/popup-blocked'
      ? 'Popup blocked — please allow popups for this site.'
      : `Sign-in failed: ${err.code}`;
    el.classList.remove('hidden');
  });
}

// On localhost, handle the redirect result on page load
if (_isLocal) {
  _auth.getRedirectResult().catch(err => {
    if (err.code && err.code !== 'auth/no-auth-event') {
      const el = document.getElementById('signinError');
      if (el) { el.textContent = `Sign-in failed: ${err.code}`; el.classList.remove('hidden'); }
      console.error('Redirect sign-in error:', err);
    }
  });
}

function signOutUser() {
  closeProfile();
  window.__mahjoSocketAuthed = false;
  _auth.signOut();
}

async function _ensureUserDoc(user) {
  const ref = _db.collection('users').doc(user.uid);
  const snap = await ref.get();
  if (!snap.exists) {
    const trialEndsAt = firebase.firestore.Timestamp.fromMillis(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const data = {
      uid: user.uid,
      displayName: user.displayName || '',
      email: user.email || '',
      photoURL: user.photoURL || '',
      totalPoints: 0,
      gamesPlayed: 0,
      gamesWon: 0,
      friends: [],
      isSubscribed: false,
      trialEndsAt,
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
      lastSeen: firebase.firestore.FieldValue.serverTimestamp()
    };
    await ref.set(data);
    return { ...data, trialEndsAt };
  } else {
    ref.update({
      displayName: user.displayName || snap.data().displayName,
      photoURL: user.photoURL || snap.data().photoURL,
      lastSeen: firebase.firestore.FieldValue.serverTimestamp()
    }).catch(() => {});
    return snap.data();
  }
}

// Call after a game ends: pointsDelta = points gained/lost, won = boolean
async function recordGameResult(pointsDelta, won) {
  if (!currentUser) return;
  try {
    await _db.collection('users').doc(currentUser.uid).update({
      totalPoints: firebase.firestore.FieldValue.increment(pointsDelta),
      gamesPlayed: firebase.firestore.FieldValue.increment(1),
      gamesWon: firebase.firestore.FieldValue.increment(won ? 1 : 0)
    });
  } catch (e) { /* silently fail — don't block game flow */ }
}

async function openProfile() {
  if (!currentUser) return;
  try {
    const snap = await _db.collection('users').doc(currentUser.uid).get();
    const p = snap.exists ? snap.data() : {};
    const stats = p.stats || {};
    const core = stats.core || {};
    const actions = stats.actions || {};
    const winTypes = stats.winTypes || {};
    const gamesPlayed = core.gamesPlayed ?? p.gamesPlayed ?? 0;
    const gamesWon = core.wins ?? p.gamesWon ?? 0;
    const totalPoints = core.netScore ?? p.totalPoints ?? 0;
    const winRate = gamesPlayed > 0
      ? Math.round((gamesWon / gamesPlayed) * 100)
      : 0;

    document.getElementById('profileAvatar').src = p.photoURL || '';
    document.getElementById('profileName').textContent = p.displayName || currentUser.displayName || '';
    document.getElementById('profileEmail').textContent = p.email || currentUser.email || '';
    document.getElementById('profileStatPoints').textContent = _formatStatNumber(totalPoints);
    document.getElementById('profileStatPlayed').textContent = _formatStatNumber(gamesPlayed);
    document.getElementById('profileStatWon').textContent = _formatStatNumber(gamesWon);
    document.getElementById('profileStatRate').textContent = winRate + '%';
    _setText('profileStatDraws', _formatStatNumber(core.draws || 0));
    _setText('profileStatAbandoned', _formatStatNumber(core.gamesAbandoned || 0));
    _setText('profileStatSelfDraw', _formatStatNumber(winTypes.selfDrawWins || 0));
    _setText('profileStatDiscardWin', _formatStatNumber(winTypes.discardWins || 0));
    _setText('profileActionPungs', _formatStatNumber(actions.pungs || 0));
    _setText('profileActionChows', _formatStatNumber(actions.chows || 0));
    _setText('profileActionKongs', _formatStatNumber(actions.kongs || 0));
    _setText('profileActionWrong', _formatStatNumber(actions.wrongMahjongs || 0));
    _setText('profileActionDrawDiscard', `${_formatStatNumber(actions.draws || 0)} / ${_formatStatNumber(actions.discards || 0)}`);
    _setText('profileActionBuys', _formatStatNumber(actions.buys || 0));
    _setText('profileActionKongTypes', `${_formatStatNumber(actions.claimKongs || 0)} / ${_formatStatNumber(actions.selfKongs || 0)}`);
    _setText('profileActionKongExposure', `${_formatStatNumber(actions.concealedKongs || 0)} / ${_formatStatNumber(actions.exposedKongs || 0)}`);
    _setText('profileActionBonus', `${_formatStatNumber(actions.flowersRevealed || 0)} / ${_formatStatNumber(actions.seasonsRevealed || 0)}`);
    _setText('profileDealtWinningDiscard', _formatStatNumber(winTypes.dealtWinningDiscard || 0));
    _setText('profilePassportWins', _formatStatNumber(stats.passport?.wins || 0));
    _setText('profileSouthWins', _formatStatNumber(stats.south?.wins || 0));
    _setText('profileWestWins', _formatStatNumber(stats.west?.wins || 0));
    _setText('profileNorthWestWins', _formatStatNumber(stats.northWest?.wins || 0));
    _setText('profileMostPassport', _formatTopEntry(stats.passport?.winsByType || stats.passport?.usedByType, _passportLabel));
    _setText('profileTopSouthCard', _formatTopEntry(stats.south?.selectedCards || stats.south?.winsByCard));
    _setText('profileBestWestHand', _formatTopEntry(stats.west?.winsByCategory));
    _setText('profileTopNorthWestJoker', _formatTopEntry(stats.northWest?.jokers, _jokerLabel));
    _renderProfileModes(stats.modes || {}, p);

    document.getElementById('profileOverlay').classList.remove('hidden');
  } catch (e) {
    console.error('Profile load error:', e);
  }
}

function _setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function _formatStatNumber(value) {
  return Number(value || 0).toLocaleString();
}

function _modeLabel(key) {
  return {
    legacy_total: 'All Games',
    classic: 'Classic',
    passport: 'Passport',
    south: 'South',
    west: 'West',
    north: 'North',
    'north-west': 'North (West)',
    american: 'American (2026)',
    vietnamese: 'Vietnamese'
  }[key] || key.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function _jokerLabel(key) {
  return key && key !== 'unknown' ? `Joker ${key}` : 'Unknown Joker';
}

function _passportLabel(key) {
  return {
    three_pungs_diff_suits: 'Three Pungs · Different Suits',
    three_pungs_same_suit: 'Three Pungs · Same Suit',
    three_chows_diff_suits: 'Three Chows · Different Suits',
    three_chows_same_suit: 'Three Chows · Same Suit',
    three_crochets: 'Three Crochets',
    three_mixed_chows: 'Three Mixed Chows',
    three_pairs_same_suit: 'Three Pairs · Same Suit',
    three_pairs_diff_suits: 'Three Pairs · Different Suits',
    three_knits_same_two_suits: 'Three Knits · Two Suits',
    honour_pung_honour_pair: 'Honour Pung + Pair',
    news_plus_wind: 'NEWS + Wind',
    grw_honour_pair: 'GRW + Honour Pair',
    crochet_knit: 'Crochet + Knit'
  }[key] || _modeLabel(key);
}

function _formatTopEntry(map, labelFn = _modeLabel) {
  const entries = Object.entries(map || {}).filter(([, value]) => Number(value || 0) > 0);
  if (!entries.length) return '—';
  entries.sort((a, b) => Number(b[1] || 0) - Number(a[1] || 0));
  const [key, value] = entries[0];
  return `${labelFn(key)} · ${_formatStatNumber(value)}`;
}

function _renderProfileModes(modes, profile = {}) {
  const container = document.getElementById('profileModeList');
  if (!container) return;
  let normalizedModes = modes || {};
  if (!Object.keys(normalizedModes).length && (profile.gamesPlayed || profile.gamesWon || profile.totalPoints)) {
    normalizedModes = {
      legacy_total: {
        gamesPlayed: profile.gamesPlayed || 0,
        wins: profile.gamesWon || 0,
        netScore: profile.totalPoints || 0,
        legacy: true
      }
    };
  }
  const entries = Object.entries(normalizedModes)
    .filter(([, data]) => data && (data.gamesPlayed || data.wins || data.netScore))
    .sort((a, b) => (b[1].gamesPlayed || 0) - (a[1].gamesPlayed || 0));

  if (!entries.length) {
    container.innerHTML = '<div class="profile-empty-state">Play a round to start filling this in.</div>';
    return;
  }

  container.innerHTML = entries.map(([key, data]) => {
    const played = data.gamesPlayed || 0;
    const wins = data.wins || 0;
    const rate = played ? Math.round((wins / played) * 100) : 0;
    const net = data.netScore || 0;
    const netClass = net > 0 ? 'positive' : (net < 0 ? 'negative' : '');
    return `
      <div class="profile-mode-row">
        <div>
          <div class="profile-mode-name">${_modeLabel(key)}</div>
          <div class="profile-mode-meta">${_formatStatNumber(played)} played · ${rate}% win${data.legacy ? ' · legacy total' : ''}</div>
        </div>
        <div class="profile-mode-score ${netClass}">${net > 0 ? '+' : ''}${_formatStatNumber(net)}</div>
      </div>`;
  }).join('');
}

function closeProfile() {
  document.getElementById('profileOverlay').classList.add('hidden');
}

function _showSignIn() {
  const screen = document.getElementById('signInScreen');
  screen.classList.remove('hidden');
  ['homeScreen', 'joinScreen', 'preLobbyScreen', 'roomLobbyScreen', 'rulesScreen', 'gameScreen', 'paywallScreen']
    .forEach(id => document.getElementById(id)?.classList.add('hidden'));
  _afterSplash(() => screen.classList.add('ready'));
}

const DODO_CHECKOUT_BASE = 'https://checkout.dodopayments.com/buy/pdt_0NdohgPlytqKXO15sZaVR?quantity=1';

function _checkoutUrl() {
  if (!currentUser) return DODO_CHECKOUT_BASE;
  const url = new URL(DODO_CHECKOUT_BASE);
  url.searchParams.set('metadata[uid]', currentUser.uid);
  if (currentUser.email) url.searchParams.set('customer[email]', currentUser.email);
  return url.toString();
}

function _wireCheckoutLink(link) {
  if (!link) return;
  link.href = _checkoutUrl();
  link.onclick = startDodoCheckout;
}

async function startDodoCheckout(event) {
  event?.preventDefault();
  if (!currentUser) {
    window.location.href = DODO_CHECKOUT_BASE;
    return;
  }

  const trigger = event?.currentTarget;
  const previousText = trigger?.textContent;
  if (trigger) {
    trigger.textContent = 'Opening checkout...';
    trigger.style.pointerEvents = 'none';
  }

  try {
    const token = await currentUser.getIdToken();
    const checkoutUrl = window.MAHJO_CONFIG
      ? window.MAHJO_CONFIG.urlFor('/api/dodo/checkout')
      : '/api/dodo/checkout';
    const res = await fetch(checkoutUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.checkoutUrl) {
      throw new Error(data.error || 'Could not start checkout.');
    }
    window.location.href = data.checkoutUrl;
  } catch (e) {
    console.error('Dodo checkout error:', e);
    const status = document.getElementById('lobbyStatus');
    if (status) status.textContent = 'Could not open checkout. Please try again.';
    if (trigger) {
      trigger.textContent = previousText;
      trigger.style.pointerEvents = '';
    }
  }
}

window.startDodoCheckout = startDodoCheckout;

function _showPaywall(user) {
  _afterSplash(() => {
    document.getElementById('signInScreen').classList.add('hidden');
    document.getElementById('paywallScreen').classList.remove('hidden');
    _wireCheckoutLink(document.getElementById('paywallSubscribeBtn'));
  });
}

function _showApp(user, daysLeft) {
  _afterSplash(() => {
    document.getElementById('signInScreen').classList.add('hidden');
    document.getElementById('paywallScreen').classList.add('hidden');

    // Populate header avatar + initial across all pre-game screens
    const initial = (user.displayName || user.email || '?').trim().charAt(0).toUpperCase();
    const photo = user.photoURL || '';
    document.querySelectorAll('.pregame-avatar-img').forEach(img => {
      if (photo) img.setAttribute('src', photo); else img.removeAttribute('src');
    });
    document.querySelectorAll('.pregame-avatar-initial').forEach(el => {
      el.textContent = initial;
    });

    // Profile menu identity
    const menuName = document.getElementById('pregameProfileMenuName');
    if (menuName) menuName.textContent = user.displayName || '';
    const menuEmail = document.getElementById('pregameProfileMenuEmail');
    if (menuEmail) menuEmail.textContent = user.email || '';

    const banner = document.getElementById('trialBanner');
    if (banner && daysLeft !== null) {
      const text = document.getElementById('trialBannerText');
      const link = document.getElementById('trialBannerLink');
      text.textContent = `${daysLeft} day${daysLeft === 1 ? '' : 's'} left in your free trial`;
      _wireCheckoutLink(link);
      banner.className = `trial-banner ${daysLeft <= 2 ? 'trial-banner--urgent' : ''}`;
    } else if (banner) {
      banner.classList.add('hidden');
    }

    // Gate home screen behind rotate overlay when auth finishes in portrait on a phone.
    // Once they rotate to landscape the overlay disappears and home is revealed.
    const isPortraitPhone = window.matchMedia('(orientation: portrait) and (max-width: 1024px)').matches;
    if (isPortraitPhone) {
      document.body.classList.add('pregame-portrait');
      function _checkLandscape() {
        if (window.matchMedia('(orientation: landscape)').matches) {
          document.body.classList.remove('pregame-portrait');
          window.removeEventListener('orientationchange', _checkLandscape);
          window.removeEventListener('resize', _checkLandscape);
          document.getElementById('homeScreen').classList.remove('hidden');
        }
      }
      window.addEventListener('orientationchange', _checkLandscape);
      window.addEventListener('resize', _checkLandscape);
    } else {
      document.getElementById('homeScreen').classList.remove('hidden');
    }
  });
}

function _clientDaysLeft(userData) {
  if (!userData || userData.isSubscribed) return null;
  const ts = userData.trialEndsAt;
  if (!ts) return null;
  const ms = ts.toMillis ? ts.toMillis() : Number(ts);
  const remaining = ms - Date.now();
  return remaining > 0 ? Math.ceil(remaining / (1000 * 60 * 60 * 24)) : 0;
}

async function _verifyWithServer(user, userData) {
  const sockEl = document.getElementById('signinError');
  const screen = document.getElementById('signInScreen');

  if (screen) screen.classList.add('ready'); // Hide spinner, show actions/error area

  const checkSocket = async () => {
    let attempts = 0;
    while ((!window.socket || !window.socket.connected) && attempts < 40) {
      if (sockEl) {
        let status = "Initializing...";
        if (window.socket) {
          status = window.socket.connected ? "Connected" : "Connecting...";
        }
        sockEl.textContent = `Server: ${status} (Attempt ${attempts + 1}/40)...`;
        sockEl.classList.remove('hidden');
      }
      if (window.initSocket) window.initSocket(); // Force retry if defined
      await new Promise(r => setTimeout(r, 1000));
      attempts++;
    }
    return window.socket && window.socket.connected ? window.socket : null;
  };

  const sock = await checkSocket();
  if (!sock) {
    if (sockEl) {
      sockEl.innerHTML = `
        <div style="margin-bottom:10px">Could not connect to game server.</div>
        <button onclick="location.reload()" class="btn-google-signin" style="background:#4d0d1e;color:white;margin-bottom:8px">Retry App</button>
        <button onclick="signOutUser()" class="btn-google-signin" style="background:transparent;border:1px solid white;color:white">Sign Out</button>
      `;
      sockEl.classList.remove('hidden');
    }
    return;
  }

  if (sockEl) sockEl.classList.add('hidden');

  // Fail-safe: if server doesn't respond in 15 seconds, show sign-in screen
  const failSafe = setTimeout(() => {
    console.warn('Socket verification timed out');
    if (sockEl) {
      sockEl.textContent = 'Server verification timed out. Retrying...';
      sockEl.classList.remove('hidden');
    }
    const screen = document.getElementById('signInScreen');
    if (screen) screen.classList.add('ready');
  }, 15000);

  const token = await user.getIdToken().catch(() => null);
  if (!token) {
    clearTimeout(failSafe);
    _showSignIn();
    return;
  }

  const onGranted = ({ daysLeft, isSubscribed }) => {
    clearTimeout(failSafe);
    sock.off('accessDenied', onDenied);
    window.__mahjoSocketAuthed = true;
    _showApp(user, isSubscribed ? null : (daysLeft !== null ? daysLeft : _clientDaysLeft(userData)));
    window.resumeCurrentRoom?.();
  };
  const onDenied = () => {
    clearTimeout(failSafe);
    sock.off('accessGranted', onGranted);
    window.__mahjoSocketAuthed = false;
    _showPaywall(user);
  };

  sock.once('accessGranted', onGranted);
  sock.once('accessDenied', onDenied);
  sock.emit('verifyAccess', { token });
}

window.verifySocketAccess = async function verifySocketAccess() {
  const user = _auth.currentUser;
  if (!user || !window.socket?.connected) return false;
  const token = await user.getIdToken().catch(() => null);
  if (!token) return false;
  return new Promise(resolve => {
    const sock = window.socket;
    const cleanup = () => {
      sock.off('accessGranted', onGranted);
      sock.off('accessDenied', onDenied);
    };
    const onGranted = () => {
      cleanup();
      window.__mahjoSocketAuthed = true;
      resolve(true);
    };
    const onDenied = () => {
      cleanup();
      window.__mahjoSocketAuthed = false;
      resolve(false);
    };
    sock.once('accessGranted', onGranted);
    sock.once('accessDenied', onDenied);
    sock.emit('verifyAccess', { token });
  });
};

_auth.onAuthStateChanged(async user => {
  currentUser = user;
  window.__mahjoSocketAuthed = false;
  if (user) {
    const userData = await _ensureUserDoc(user).catch(() => null);
    _verifyWithServer(user, userData);
  } else {
    _showSignIn();
  }
});
