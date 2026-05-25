// ═══════════════════════════════════════════════════════
// TILE DEFINITIONS + ART
// ═══════════════════════════════════════════════════════

const SUITS = {
  CHAR:'char', BAM:'bam', CIRC:'circ',
  WIND:'wind', DRAGON:'dragon', FLOWER:'flower', SEASON:'season', JOKER:'joker'
};

const WINDS = ['E','S','W','N'];
// WIND_CHARS (word keys) is defined in engine.js and used by render.js
const WIND_NAMES = {E:'East',S:'South',W:'West',N:'North'};

const DRAGON_DATA = [
  {value:'green', sym:'發'},
  {value:'red',   sym:'中'},
  {value:'white', sym:'白'},
];

const FLOWER_DATA = [
  {value:1, sym:'梅'},
  {value:2, sym:'蘭'},
  {value:3, sym:'菊'},
  {value:4, sym:'竹'},
];

const SEASON_DATA = [
  {value:1, sym:'春'},
  {value:2, sym:'夏'},
  {value:3, sym:'秋'},
  {value:4, sym:'冬'},
];

let _uid = 0;

function mk(suit, value, extra={}) {
  return {id: _uid++, suit, value, ...extra};
}

function isBonus(t) {
  return t.suit === 'flower' || t.suit === 'season';
}

function tileKey(t) {
  if (t.suit === 'wind')   return `wind-${t.value}`;
  if (t.suit === 'dragon') return `dragon-${t.value}`;
  return `${t.suit}-${t.value}`;
}

const SUIT_ORDER = {char:0,bam:1,circ:2,wind:3,dragon:4,flower:5,season:6,joker:7};
const WIND_ORDER = {E:0,S:1,W:2,N:3};

function tileSort(a, b) {
  const d = SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
  if (d !== 0) return d;
  if (a.suit === 'wind') return WIND_ORDER[a.value] - WIND_ORDER[b.value];
  if (typeof a.value === 'number') return a.value - b.value;
  return String(a.value).localeCompare(String(b.value));
}

function buildWall() {
  _uid = 0;
  const tiles = [];
  ['char','bam','circ'].forEach(s => {
    for (let v=1; v<=9; v++)
      for (let i=0; i<4; i++)
        tiles.push(mk(s, v));
  });
  WINDS.forEach(w => {
    for (let i=0; i<4; i++) tiles.push(mk('wind', w));
  });
  DRAGON_DATA.forEach(d => {
    for (let i=0; i<4; i++) tiles.push(mk('dragon', d.value, {sym: d.sym}));
  });
  FLOWER_DATA.forEach(f => tiles.push(mk('flower', f.value, {sym: f.sym})));
  SEASON_DATA.forEach(s => tiles.push(mk('season', s.value, {sym: s.sym})));
  return shuffle(tiles);
}

function shuffle(a) {
  for (let i=a.length-1; i>0; i--) {
    const j = Math.floor(Math.random() * (i+1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ── TILE IMAGES ──────────────────────────────────────────

const TILE_ART_VERSION = 16;

function getTileFilename(t) {
  if (t.suit === 'char') return `Man${t.value}.svg`;
  if (t.suit === 'bam')  return `Sou${t.value}.svg`;
  if (t.suit === 'circ') return `Pin${t.value}.svg`;
  if (t.suit === 'wind') {
    const map = {E:'Ton', S:'Nan', W:'Shaa', N:'Pei'};
    return `${map[t.value]}.svg`;
  }
  if (t.suit === 'dragon') {
    if (t.value === 'green') return 'Hatsu.svg';
    if (t.value === 'red')   return 'Chun.svg';
    if (t.value === 'white') return 'Haku.svg';
  }
  if (t.suit === 'flower') return `Flower${t.value}.png`;
  if (t.suit === 'season') return `Season${t.value}.png`;
  if (t.suit === 'joker') return 'Joker.png';
  return 'Blank.svg';
}

function getTileArt(t, W, H, small=false, size='md') {
  // Inner-art dimensions are driven by CSS variables so a parent context
  // (e.g. phone landscape) can shrink them without applying CSS `zoom`,
  // which breaks touch-coordinate math on iOS Safari.
  const wVar = `var(--tile-art-${size}-w, ${W}px)`;
  const hVar = `var(--tile-art-${size}-h, ${H}px)`;

  if (t.suit === 'dragon' && t.value === 'white') {
    // Inline double-border design (two nested rectangles) — no file load needed.
    // Geometry uses calc() against the CSS variables so the design scales with
    // whatever the parent context resolves the variables to.
    return `<div style="width:${wVar};height:${hVar};display:flex;align-items:center;justify-content:center;">
      <div style="width:calc(${wVar} * 0.80);height:calc(${hVar} - ${wVar} * 0.20);border:calc(${wVar} * 0.055) solid #2a52a4;border-radius:calc(${wVar} * 0.08);display:flex;align-items:center;justify-content:center;">
        <div style="width:calc(${wVar} * 0.56);height:calc(${hVar} - ${wVar} * 0.44);border:calc(${wVar} * 0.055) solid #2a52a4;border-radius:calc(${wVar} * 0.05);"></div>
      </div>
    </div>`;
  }
  const filename = getTileFilename(t);
  const isBonusArt = t.suit === 'flower' || t.suit === 'season';
  const isJokerArt = t.suit === 'joker';
  const isGreenDragon = t.suit === 'dragon' && t.value === 'green';
  const isRedDragon = t.suit === 'dragon' && t.value === 'red';
  let scale = small ? 0.82 : 0.92;
  if (isBonusArt) {
    scale = small ? 1.12 : 1.22;
    if (typeof window !== 'undefined' && window.G?.americanRoundEnabled) scale *= 1.03;
  }
  else if (isJokerArt) scale = small ? 1.12 : 1.22;
  else if (isGreenDragon) scale = small ? 1.03 : 1.15;
  else if (isRedDragon) scale = small ? 0.94 : 1.06;
  const scalePct = (scale * 100).toFixed(2) + '%';
  const imgShift = isBonusArt ? 'transform:translateY(-5%);' : '';
  return `<div style="width:${wVar};height:${hVar};display:flex;align-items:center;justify-content:center;padding-top:4px;overflow:hidden;">
    <img src="/images/tiles/${filename}?v=${TILE_ART_VERSION}"
      style="display:block;border-radius:2px;width:${scalePct};height:${scalePct};object-fit:contain;${imgShift}"
      draggable="false"/>
  </div>`;
}
