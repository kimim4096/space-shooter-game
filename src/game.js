'use strict';

// ---------------------------------------------------------------- setup
const W = 256, H = 352;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const TAU = Math.PI * 2;

const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Scale by whole device pixels so every sprite pixel is the same size.
function fitCanvas() {
  const dpr = window.devicePixelRatio || 1;
  const s = Math.min(innerWidth * dpr / W, innerHeight * dpr / H);
  const scale = (s >= 1 ? Math.floor(s) : s) / dpr;
  canvas.style.width = W * scale + 'px';
  canvas.style.height = H * scale + 'px';
}
addEventListener('resize', fitCanvas);
fitCanvas();

// ---------------------------------------------------------------- assets
// name: [file, frame width, frame height]
const SHEETS = {
  player: ['player', 48, 48], thrust: ['player-thrust', 16, 10],
  bug: ['enemy-1', 48, 48], robot: ['enemy-2', 48, 48], eye: ['enemy-3', 48, 48],
  boss: ['boss', 192, 144], bossThrust: ['boss-thrust', 128, 48], beam: ['boss-beam', 64, 224],
  cannonL: ['cannon-left', 48, 48], cannonR: ['cannon-right', 48, 48], helmet: ['helmet', 64, 56],
  bullet: ['enemy-bullet', 8, 8], spark: ['spark', 63, 32], hit: ['hit', 32, 32],
  explosion: ['explosion', 80, 80], explosionSmall: ['explosion-small', 32, 32],
  gems: ['gems', 16, 16], background: ['background', 256, 320],
  rock1: ['asteroid-1', 67, 63], rock2: ['asteroid-2', 49, 40], rock3: ['asteroid-3', 46, 40],
  rock4: ['asteroid-4', 32, 40], rock5: ['asteroid-5', 42, 40],
  planet: ['planet', 63, 61], eclipse1: ['eclipse-1', 63, 61], eclipse2: ['eclipse-2', 63, 61],
};
const FLASHING = ['bug', 'robot', 'eye', 'boss', 'rock1', 'rock2', 'rock3', 'rock4', 'rock5'];
const sheets = {};

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function loadAssets() {
  return Promise.all(Object.entries(SHEETS).map(([name, [file, w, h]]) => new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => { sheets[name] = { img, w, h, n: Math.floor(img.width / w) }; ok(); };
    img.onerror = () => fail(new Error(`assets/${file}.png`));
    img.src = `assets/${file}.png`;
  }))).then(() => {
    // All-white copies, shown for a moment when something is hit.
    for (const name of FLASHING) {
      const { img } = sheets[name];
      const c = makeCanvas(img.width, img.height), g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      sheets[name].flash = c;
    }
    // The spark art points right: keep its front half and turn it to point up.
    const n = 5, c = makeCanvas(32 * n, 32), g = c.getContext('2d');
    for (let i = 0; i < n; i++) {
      g.save();
      g.translate(32 * i + 16, 16);
      g.rotate(-Math.PI / 2);
      g.drawImage(sheets.spark.img, i * 63 + 28, 0, 32, 32, -16, -16, 32, 32);
      g.restore();
    }
    sheets.shot = { img: c, w: 32, h: 32, n };
  });
}

// Draws one frame centred on x, y.
function sprite(name, frame, x, y, { flip = false, flash = false, alpha = 1 } = {}) {
  const s = sheets[name];
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(Math.round(x), Math.round(y));
  if (flip) ctx.scale(-1, 1);
  ctx.drawImage(flash ? s.flash : s.img, frame * s.w, 0, s.w, s.h,
    -Math.floor(s.w / 2), -Math.floor(s.h / 2), s.w, s.h);
  ctx.restore();
}

// ---------------------------------------------------------------- input
const keys = new Set();
const pointer = { down: false, dx: 0, dy: 0, x: 0, y: 0 };
const GAME_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter'];

addEventListener('keydown', e => {
  if (GAME_KEYS.includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  Sound.unlock();
  if (e.code === 'KeyM') Sound.toggle();
  if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
  if (e.code === 'Enter' || e.code === 'Space') confirm_();
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => {
  keys.clear();
  pointer.down = false;
  if (mode === 'play') mode = 'paused';
});

canvas.addEventListener('pointerdown', e => {
  Sound.unlock();
  canvas.setPointerCapture(e.pointerId);
  const wasPlaying = mode === 'play';
  confirm_();
  pointer.down = wasPlaying || mode === 'play';
  pointer.x = e.clientX;
  pointer.y = e.clientY;
});
canvas.addEventListener('pointermove', e => {
  if (!pointer.down) return;
  const k = W / canvas.clientWidth;
  pointer.dx += (e.clientX - pointer.x) * k;
  pointer.dy += (e.clientY - pointer.y) * k;
  pointer.x = e.clientX;
  pointer.y = e.clientY;
});
for (const type of ['pointerup', 'pointercancel']) {
  canvas.addEventListener(type, () => { pointer.down = false; });
}

const held = (...codes) => codes.some(c => keys.has(c));

function confirm_() {
  if (mode === 'title' || (mode === 'over' && modeTime > 0.8)) startGame();
  else if (mode === 'paused') mode = 'play';
}
function togglePause() {
  if (mode === 'play') mode = 'paused';
  else if (mode === 'paused') mode = 'play';
}

// ---------------------------------------------------------------- state
let mode = 'loading';           // loading, title, play, paused, over, error
let modeTime = 0, clock = 0, shake = 0;
let score = 0, best = 0, newBest = false;
let loop = 0;                   // how many times the boss has been beaten
let waveIndex = 0, waveTime = 0, queue = [], waveGap = 0;
let banner = null;              // { text, sub, t }
let player, boss, enemies, shots, bullets, effects, pickups, debris;

try { best = Number(localStorage.getItem('space-shooter-best')) || 0; } catch { /* storage blocked */ }

function resetWorld() {
  boss = null;
  enemies = []; shots = []; bullets = []; effects = []; pickups = []; debris = [];
  player = {
    x: W / 2, y: H - 50, bank: 0, power: 1, lives: 3, shield: false,
    cooldown: 0, safe: 2, dead: 0,
  };
}

function startGame() {
  resetWorld();
  score = 0; loop = 0; newBest = false; shake = 0;
  mode = 'play';
  modeTime = 0;
  startWave(0);
}

function gameOver() {
  mode = 'over';
  modeTime = 0;
  if (score > best) {
    best = score;
    newBest = true;
    try { localStorage.setItem('space-shooter-best', best); } catch { /* storage blocked */ }
  }
}

// ---------------------------------------------------------------- waves
// Each entry is [seconds, type, x, options]. The boss follows the last wave.
const row = (type, xs, t = 0, gap = 0, opt = {}) => xs.map((x, i) => [t + i * gap, type, x, opt]);

const WAVES = [
  () => [...row('bug', [60, 60, 60, 60], 0, 0.6), ...row('bug', [196, 196, 196, 196], 3, 0.6)],
  () => [...row('eye', [50, 206, 90, 166, 128], 0, 0.7), ...row('bug', [70, 128, 186], 4.5, 0.2)],
  () => [...row('robot', [70, 186], 0, 0.3), ...row('bug', [40, 100, 156, 216], 3, 0.4)],
  () => [...Array.from({ length: 12 }, (_, i) => [i * 0.65, 'rock', rand(25, W - 25)]),
    ...row('eye', [60, 196], 4, 1)],
  () => [...row('robot', [50, 128, 206], 0, 0.3), ...row('eye', [80, 176, 40, 216], 3, 0.7)],
  () => [...row('bug', [40, 84, 128, 172, 216], 0, 0.15), ...row('robot', [80, 176], 2.5, 0.3),
    ...row('eye', [30, 226, 100, 156], 4, 0.6), ...row('bug', [60, 128, 196], 7, 0.2)],
];

function startWave(i) {
  waveIndex = i;
  waveTime = 0;
  waveGap = 1.5;
  if (i < WAVES.length) {
    queue = WAVES[i]().sort((a, b) => a[0] - b[0]);
    banner = { text: `WAVE ${i + 1}`, sub: loop ? `LOOP ${loop + 1}` : '', t: 1.8 };
  } else {
    queue = [];
    boss = newBoss();
    banner = { text: 'WARNING', sub: 'BOSS APPROACHING', t: 2.6 };
    Sound.warning();
  }
}

function updateWaves(dt) {
  if (boss) return;
  waveTime += dt;
  while (queue.length && queue[0][0] + 1 <= waveTime) {
    const [, type, x] = queue.shift();
    enemies.push(newEnemy(type, x));
  }
  if (!queue.length && !enemies.length) {
    waveGap -= dt;
    if (waveGap <= 0) startWave(waveIndex + 1 > WAVES.length ? 0 : waveIndex + 1);
  }
}

// ---------------------------------------------------------------- enemies
const ENEMIES = {
  bug: { hp: 2, r: 13, score: 100 },
  robot: { hp: 7, r: 15, score: 300 },
  eye: { hp: 3, r: 13, score: 150 },
};
const ROCKS = { rock1: [10, 27], rock2: [5, 18], rock3: [5, 17], rock4: [4, 14], rock5: [5, 16] };

const toughness = () => 1 + loop * 0.35;
const bulletSpeed = v => v * (1 + Math.min(loop, 5) * 0.12);

function newEnemy(type, x) {
  const e = { type, x, x0: x, y: -30, t: 0, vx: 0, vy: 0, flash: 0, stage: 0, fire: rand(0.8, 2) };
  if (type === 'rock') {
    e.art = pick(Object.keys(ROCKS));
    [e.hp, e.r] = ROCKS[e.art];
    e.score = e.hp * 10;
    e.vx = rand(-14, 14);
    e.vy = rand(45, 85);
  } else {
    Object.assign(e, ENEMIES[type]);
  }
  e.hp = Math.ceil(e.hp * toughness());
  return e;
}

const AI = {
  // Weaves down the screen, dropping the odd shot.
  bug(e, dt) {
    e.y += 52 * dt;
    e.vx = Math.cos(e.t * 2.2) * 60;
    e.x = clamp(e.x + e.vx * dt, 16, W - 16);
    if ((e.fire -= dt) <= 0 && e.y < H * 0.6) {
      fireAt(e.x, e.y + 14, Math.PI / 2, 95);
      e.fire = rand(1.8, 3);
    }
  },
  // Parks near the top, fires aimed bursts, then leaves.
  robot(e, dt) {
    if (e.t < 1.6) e.y += (75 - e.y) * 2.5 * dt;
    else if (e.t < 9) {
      e.x = clamp(e.x0 + Math.sin((e.t - 1.6) * 1.1) * 34, 20, W - 20);
      if ((e.fire -= dt) <= 0) {
        fireAt(e.x, e.y + 14, aim(e.x, e.y + 14), 110);
        e.stage = (e.stage + 1) % 3;
        e.fire = e.stage ? 0.18 : 1.7;
      }
    } else e.y += 90 * dt;
  },
  // Hovers for a moment, then dives at the player.
  eye(e, dt) {
    if (e.stage === 0) {
      e.y += (60 - e.y) * 3 * dt;
      if (e.t > 1.3) {
        const a = clamp(aim(e.x, e.y), Math.PI * 0.2, Math.PI * 0.8);
        e.vx = Math.cos(a);
        e.vy = Math.sin(a);
        e.stage = 1;
        e.speed = 40;
      }
    } else {
      e.speed = Math.min(e.speed + 260 * dt, 210);
      e.x += e.vx * e.speed * dt;
      e.y += e.vy * e.speed * dt;
    }
  },
  rock(e, dt) {
    e.x += e.vx * dt;
    e.y += e.vy * dt;
  },
};

const aim = (x, y) => Math.atan2(player.y - y, player.x - x);

function fireAt(x, y, angle, speed) {
  const v = bulletSpeed(speed);
  bullets.push({ x, y, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v });
}

function updateEnemies(dt) {
  for (const e of enemies) {
    e.t += dt;
    e.flash -= dt;
    AI[e.type](e, dt);
    if (e.y > H + 40 || e.x < -50 || e.x > W + 50) e.gone = true;
    else if (hitsPlayer(e.x, e.y, e.r * 0.8)) {
      if (hurtPlayer()) damageEnemy(e, 10);
    }
  }
}

function damageEnemy(e, dmg) {
  if (e.gone) return;
  e.hp -= dmg;
  e.flash = 0.06;
  if (e.hp > 0) { Sound.hit(); return; }
  e.gone = true;
  score += e.score;
  effect(e.type === 'rock' && e.r < 20 ? 'explosionSmall' : 'explosion', e.x, e.y);
  Sound.boom();
  dropPickup(e);
}

// ---------------------------------------------------------------- boss
const BOSS_PHASES = 5;

function newBoss() {
  const hp = Math.ceil(150 * toughness());
  return { x: W / 2, y: -90, t: 0, phase: 0, hp, maxHp: hp, flash: 0, fire: 1.5, side: 1,
    spin: 0, beam: null, beamWait: 3, pause: 0, dying: 0 };
}

// Every phase matches one damage frame of the boss art.
const BOSS_ATTACKS = [
  b => { // twin cannons
    b.side = -b.side;
    const x = b.x + 57 * b.side, y = b.y + 50;
    const a = aim(x, y);
    [-0.13, 0.13].forEach(o => fireAt(x, y, a + o, 115));
    return 0.65;
  },
  b => { fan(b.x, b.y + 58, 7, 1.5, 105); return 1.15; },
  b => { fan(b.x, b.y + 58, 3, 0.4, 130, aim(b.x, b.y + 58)); return 1.1; },
  b => {
    b.side = -b.side;
    fan(b.x + 50 * b.side, b.y + 10, 5, 1.1, 105);
    return 0.95;
  },
  b => { // spiral from the exposed core
    b.spin += 0.37;
    for (let i = 0; i < 4; i++) fireAt(b.x, b.y + 39, b.spin + i * TAU / 4, 90);
    return 0.2;
  },
];

function fan(x, y, n, spread, speed, centre = Math.PI / 2) {
  for (let i = 0; i < n; i++) fireAt(x, y, centre + spread * (i / (n - 1) - 0.5), speed);
}

const beamY = b => b.y + (b.phase === 4 ? 39 : 58);

function updateBoss(dt) {
  const b = boss;
  b.t += dt;
  b.flash -= dt;

  if (b.dying) {
    b.dying += dt;
    b.y += 6 * dt;
    b.fire -= dt;
    if (b.fire <= 0) {
      b.fire = 0.13;
      effect('explosion', b.x + rand(-75, 75), b.y + rand(-55, 50));
      Sound.boom();
      shake = Math.max(shake, 3);
    }
    if (b.dying > 3) {
      for (let i = 0; i < 12; i++) effect('explosion', b.x + rand(-80, 80), b.y + rand(-60, 60), rand(0, 0.3));
      Sound.bigBoom();
      shake = 10;
      score += 10000 * (loop + 1);
      for (let i = 0; i < 8; i++) addPickup(b.x + rand(-60, 60), b.y + rand(-30, 30), 'points');
      addPickup(b.x, b.y, 'life');
      boss = null;
      loop++;
      waveIndex = WAVES.length;
      waveGap = 4.5;
      banner = { text: 'BOSS DESTROYED', sub: `BONUS ${10000 * loop}`, t: 4 };
    }
    return;
  }

  if (b.y < 80) b.y = Math.min(80, b.y + 45 * dt);
  if (b.t < 4) return;

  const firing = b.beam && b.beam.t > b.beam.charge;
  const sway = Math.sin((b.t - 4) * 0.7) * 32;
  b.x += clamp(W / 2 + sway - b.x, -40 * dt, 40 * dt) * (firing ? 0.5 : 1);

  if (hitsBossBody(player.x, player.y, 3)) hurtPlayer();

  if (b.pause > 0) { b.pause -= dt; return; }

  if ((b.fire -= dt) <= 0) b.fire = BOSS_ATTACKS[b.phase](b);

  if (b.phase >= 2) {
    if (b.beam) {
      const wasCharging = b.beam.t <= b.beam.charge;
      b.beam.t += dt;
      if (b.beam.t > b.beam.charge) {
        if (wasCharging) { Sound.beam(); shake = Math.max(shake, 4); }
        if (Math.abs(player.x - b.x) < 12 && player.y > beamY(b)) hurtPlayer();
      }
      if (b.beam.t > b.beam.charge + 1.3) { b.beam = null; b.beamWait = 3; }
    } else if ((b.beamWait -= dt) <= 0) {
      b.beam = { t: 0, charge: 1.1 };
      Sound.charge();
    }
  }
}

function hitsBossBody(x, y, r) {
  const b = boss, dx = Math.abs(x - b.x), dy = y - b.y;
  const low = b.phase === 4 ? 30 : 48;
  return (dx < 72 + r && dy > -55 - r && dy < low - 14 + r) || (dx < 36 + r && dy > 0 && dy < low + r);
}

function damageBoss(dmg) {
  const b = boss;
  if (b.dying || b.t < 4 || b.pause > 0) return;
  b.hp -= dmg;
  b.flash = 0.04;
  score += 10;
  if (b.hp > 0) return;

  bullets.forEach(k => effect('hit', k.x, k.y));
  bullets = [];
  b.beam = null;
  score += 1000;
  if (b.phase === BOSS_PHASES - 1) {
    b.dying = 0.001;
    b.fire = 0;
    return;
  }
  if (b.phase === 0) {
    debris.push({ art: 'cannonL', x: b.x - 57, y: b.y + 38, vx: -30, vy: -20, t: 0 });
    debris.push({ art: 'cannonR', x: b.x + 57, y: b.y + 38, vx: 30, vy: -20, t: 0 });
  }
  if (b.phase === 1) debris.push({ art: 'helmet', x: b.x, y: b.y - 2, vx: 18, vy: -40, t: 0 });
  b.phase++;
  b.hp = b.maxHp;
  b.pause = 1.3;
  b.fire = 0.4;
  b.beamWait = 1.5;
  for (let i = 0; i < 6; i++) effect('explosion', b.x + rand(-60, 60), b.y + rand(-40, 50), i * 0.09);
  addPickup(b.x, b.y + 50, b.phase % 2 ? 'power' : 'shield');
  Sound.bigBoom();
  shake = 7;
}

// ---------------------------------------------------------------- player
const HIT_RADIUS = 4;

function hitsPlayer(x, y, r) {
  const dx = x - player.x, dy = y - player.y, d = r + HIT_RADIUS;
  return !player.dead && dx * dx + dy * dy < d * d;
}

// Returns true if the hit landed.
function hurtPlayer() {
  const p = player;
  if (p.dead || p.safe > 0) return false;
  if (p.shield) {
    p.shield = false;
    p.safe = 1.2;
    shake = 4;
    Sound.shieldBreak();
    return true;
  }
  p.lives--;
  p.dead = 1.3;
  p.power = Math.max(1, p.power - 1);
  shake = 8;
  effect('explosion', p.x, p.y);
  Sound.hurt();
  return true;
}

function updatePlayer(dt) {
  const p = player;
  p.safe -= dt;
  if (p.dead) {
    p.dead -= dt;
    if (p.dead <= 0) {
      p.dead = 0;
      if (p.lives <= 0) { gameOver(); return; }
      p.x = W / 2;
      p.y = H - 50;
      p.safe = 2.5;
    }
    pointer.dx = pointer.dy = 0;
    return;
  }

  let dx = held('ArrowRight', 'KeyD') - held('ArrowLeft', 'KeyA');
  let dy = held('ArrowDown', 'KeyS') - held('ArrowUp', 'KeyW');
  if (dx && dy) { dx *= Math.SQRT1_2; dy *= Math.SQRT1_2; }
  p.focus = held('ShiftLeft', 'ShiftRight');
  const speed = (p.focus ? 70 : 150) * dt;
  const mx = dx * speed + pointer.dx, my = dy * speed + pointer.dy;
  pointer.dx = pointer.dy = 0;
  p.x = clamp(p.x + mx, 16, W - 16);
  p.y = clamp(p.y + my, 24, H - 18);

  const lean = clamp(mx / (150 * dt), -1, 1);
  p.bank += clamp(lean - p.bank, -7 * dt, 7 * dt);

  p.cooldown -= dt;
  if ((held('Space', 'KeyZ') || pointer.down) && p.cooldown <= 0) {
    p.cooldown = 0.13;
    const add = (ox, vx) => shots.push({ x: p.x + ox, y: p.y - 24, vx, vy: -400, t: 0 });
    if (p.power === 1) add(0, 0);
    else { add(-7, 0); add(7, 0); }
    if (p.power === 3) { add(-12, -80); add(12, 80); }
    Sound.shoot();
  }
}

// ---------------------------------------------------------------- shots, bullets, pickups
function updateShots(dt) {
  for (const s of shots) {
    s.t += dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    if (s.y < -20) { s.gone = true; continue; }
    for (const e of enemies) {
      if (!e.gone && e.y > 8 && Math.abs(e.x - s.x) < e.r + 3 && Math.abs(e.y - s.y) < e.r + 8) {
        s.gone = true;
        effect('hit', s.x, s.y - 8);
        damageEnemy(e, 1);
        break;
      }
    }
    if (!s.gone && boss && !boss.dying && hitsBossBody(s.x, s.y - 12, 0)) {
      s.gone = true;
      effect('hit', s.x, s.y - 12);
      damageBoss(1);
    }
  }
}

function updateBullets(dt) {
  for (const b of bullets) {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.x < -8 || b.x > W + 8 || b.y < -8 || b.y > H + 8) b.gone = true;
    else if (hitsPlayer(b.x, b.y, 2) && hurtPlayer()) b.gone = true;
  }
}

// x offset of each gem colour in the sheet, and the HUD label shown on pickup
const PICKUPS = {
  power: [320, 'POWER UP'], shield: [704, 'SHIELD'], points: [448, '+500'], life: [64, 'EXTRA LIFE'],
};

function addPickup(x, y, type) {
  pickups.push({ x: clamp(x, 12, W - 12), y, type, t: 0 });
}

function dropPickup(e) {
  const chance = { robot: 0.6, eye: 0.15, bug: 0.14, rock: 0.12 }[e.type];
  if (Math.random() > chance) return;
  const r = Math.random();
  let type = 'points';
  if (r < 0.45) type = 'power';
  else if (r < 0.65) type = 'shield';
  if (type === 'power' && player.power === 3) type = 'points';
  if (type === 'shield' && player.shield) type = 'points';
  addPickup(e.x, e.y, type);
}

function updatePickups(dt) {
  for (const k of pickups) {
    k.t += dt;
    k.y += 42 * dt;
    const dx = player.x - k.x, dy = player.y - k.y, d = Math.hypot(dx, dy) || 1;
    if (!player.dead && d < 48) {
      k.x += dx / d * 110 * dt;
      k.y += dy / d * 110 * dt;
    }
    if (k.y > H + 12) k.gone = true;
    else if (hitsPlayer(k.x, k.y, 14)) {
      k.gone = true;
      if (k.type === 'power') {
        if (player.power < 3) player.power++;
        else score += 500;
      }
      if (k.type === 'shield') player.shield = true;
      if (k.type === 'points') score += 500;
      if (k.type === 'life') player.lives = Math.min(player.lives + 1, 6);
      effects.push({ text: PICKUPS[k.type][1], x: k.x, y: k.y - 14, t: 0 });
      Sound.pickup();
    }
  }
}

const FX_FPS = { hit: 30, explosion: 15, explosionSmall: 18 };

function effect(art, x, y, delay = 0) {
  effects.push({ art, x, y, t: -delay });
}

function updateEffects(dt) {
  for (const f of effects) {
    f.t += dt;
    if (f.text) { f.y -= 18 * dt; f.gone = f.t > 0.9; }
    else f.gone = f.t * FX_FPS[f.art] >= sheets[f.art].n;
  }
  for (const d of debris) {
    d.t += dt;
    d.vy += 120 * dt;
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    d.gone = d.y > H + 40;
  }
}

// ---------------------------------------------------------------- background
const stars = Array.from({ length: 45 }, () => ({ x: rand(0, W), y: rand(0, H), v: rand(25, 110) }));
const scenery = [
  { art: 'planet', x: 200, y: 90 }, { art: 'eclipse1', x: 50, y: -150 }, { art: 'eclipse2', x: 190, y: -390 },
];
let scroll = 0;

function updateBackground(dt) {
  scroll = (scroll + 12 * dt) % 320;
  for (const s of stars) {
    s.y += s.v * dt;
    if (s.y > H) { s.y = -2; s.x = rand(0, W); }
  }
  for (const s of scenery) {
    s.y += 20 * dt;
    if (s.y > H + 40) { s.y -= 720; s.x = rand(30, W - 30); }
  }
}

// ---------------------------------------------------------------- update
function update(dt) {
  if (mode === 'loading' || mode === 'error' || mode === 'paused') return;
  clock += dt;
  modeTime += dt;
  shake = Math.max(0, shake - 18 * dt);
  updateBackground(dt);
  if (mode === 'title') return;

  if (mode === 'play') {
    updatePlayer(dt);
    if (mode === 'play') updateWaves(dt);
  }
  updateEnemies(dt);
  if (boss) updateBoss(dt);
  updateShots(dt);
  updateBullets(dt);
  updatePickups(dt);
  updateEffects(dt);
  if (banner && (banner.t -= dt) <= 0) banner = null;

  const alive = o => !o.gone;
  enemies = enemies.filter(alive);
  shots = shots.filter(alive);
  bullets = bullets.filter(alive);
  effects = effects.filter(alive);
  pickups = pickups.filter(alive);
  debris = debris.filter(alive);
}

// ---------------------------------------------------------------- render
function drawBackground() {
  const y = Math.floor(scroll);
  for (let ty = y - 320; ty < H; ty += 320) ctx.drawImage(sheets.background.img, 0, ty);
  for (const s of scenery) sprite(s.art, 0, s.x, s.y);
  for (const s of stars) {
    ctx.fillStyle = s.v > 75 ? '#9fe8e0' : '#3f8f9c';
    ctx.fillRect(Math.floor(s.x), Math.floor(s.y), 1, s.v > 90 ? 2 : 1);
  }
}

function drawPlayer() {
  const p = player;
  if (p.dead || (p.safe > 0 && Math.floor(clock * 15) % 2)) return;
  // Frames 1-2 lean left; mirror them to lean right.
  const lean = Math.abs(p.bank), frame = lean > 0.75 ? 2 : lean > 0.3 ? 1 : 0;
  sprite('thrust', Math.floor(clock * 14) % 2, p.x, p.y + 16);
  sprite('player', frame, p.x, p.y - 10, { flip: p.bank > 0 });
  if (p.shield) {
    for (let i = 0; i < 40; i++) {
      const a = i / 40 * TAU + clock * 1.5;
      ctx.fillStyle = i % 5 ? '#4fb7ff' : '#ffffff';
      ctx.fillRect(Math.round(p.x + Math.cos(a) * 24), Math.round(p.y + Math.sin(a) * 24), 1, 1);
    }
  }
  if (p.focus) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(Math.round(p.x) - 2, Math.round(p.y) - 2, 4, 4);
  }
}

function drawEnemy(e) {
  let frame, flip = false;
  if (e.type === 'rock') frame = 0;
  else if (e.type === 'bug') {
    const lean = Math.abs(e.vx);
    frame = lean > 45 ? 2 : lean > 18 ? 1 : 0;
    flip = e.vx > 0;
  } else frame = Math.floor(e.t * 8) % sheets[e.type].n;
  sprite(e.art || e.type, frame, e.x, e.y, { flip, flash: e.flash > 0 });
}

function drawBoss() {
  const b = boss;
  sprite('bossThrust', Math.floor(clock * 12) % 2, b.x, b.y - 58);
  sprite('boss', b.phase, b.x, b.y);
  // Only a faint tint: a full white flash this big would strobe under constant fire.
  if (b.flash > 0 && !b.dying) sprite('boss', b.phase, b.x, b.y, { flash: true, alpha: 0.15 });
  if (!b.beam) return;
  const y = beamY(b), x = Math.round(b.x) - 32, img = sheets.beam.img;
  if (b.beam.t <= b.beam.charge) {
    sprite('beam', Math.floor(b.beam.t * 14) % 8, b.x, y + 79);
  } else {
    const sx = (8 + Math.floor(clock * 18) % 3) * 64, top = Math.round(y) - 33;
    ctx.drawImage(img, sx, 0, 64, 224, x, top, 64, 224);
    // The bolt repeats every 48px, so a slice of it extends the beam off screen.
    for (let ty = top + 224; ty < H; ty += 144) ctx.drawImage(img, sx, 80, 64, 144, x, ty, 64, 144);
  }
}

function drawHud() {
  drawText(ctx, String(score).padStart(7, '0'), 6, 6, '#fff', 2);
  drawText(ctx, `BEST ${Math.max(best, score)}`, W - 6, 6, '#7fd6d0', 1, 1);
  if (Sound.muted) drawText(ctx, 'MUTED', W - 6, 15, '#ff8a7a', 1, 1);

  drawText(ctx, `SHIPS ${Math.max(0, player.lives)}`, 6, H - 11, '#fff');
  drawText(ctx, 'POWER', W - 34, H - 11, '#fff', 1, 1);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i < player.power ? '#ff5a4a' : '#24445c';
    ctx.fillRect(W - 30 + i * 9, H - 11, 7, 5);
  }
  if (boss && boss.t > 3 && !boss.dying) {
    const w = 150, x = (W - w) / 2, seg = w / BOSS_PHASES;
    for (let i = 0; i < BOSS_PHASES; i++) {
      const phase = BOSS_PHASES - 1 - i;
      const fill = phase > boss.phase ? 1 : phase < boss.phase ? 0 : Math.max(0, boss.hp / boss.maxHp);
      ctx.fillStyle = '#1a1028';
      ctx.fillRect(x + i * seg, 22, seg - 2, 4);
      ctx.fillStyle = '#ff4a3a';
      ctx.fillRect(x + i * seg, 22, Math.ceil((seg - 2) * fill), 4);
    }
  }
}

function dim(alpha) {
  ctx.fillStyle = `rgba(3, 8, 24, ${alpha})`;
  ctx.fillRect(0, 0, W, H);
}
const centred = (str, y, color, scale) => drawText(ctx, str, W / 2, y, color, scale, 0.5);
const blink = () => Math.floor(modeTime * 2) % 2 === 0;

function drawTitle() {
  centred('SPACE', 62, '#ffffff', 7);
  centred('SHOOTER', 104, '#ff5a4a', 6);
  sprite('thrust', Math.floor(clock * 14) % 2, W / 2, 186 + Math.sin(clock * 2) * 3);
  sprite('player', 0, W / 2, 160 + Math.sin(clock * 2) * 3);
  if (blink()) centred('PRESS SPACE OR TAP TO START', 210, '#fff');
  centred('ARROWS OR WASD: MOVE   SPACE: FIRE', 236, '#7fd6d0');
  centred('SHIFT: SLOW   P: PAUSE   M: MUTE', 247, '#7fd6d0');
  [['power', 'POWER'], ['shield', 'SHIELD'], ['points', 'POINTS'], ['life', 'LIFE']].forEach(([type, label], i) => {
    const x = 44 + i * 56;
    drawGem(type, x, 280);
    drawText(ctx, label, x, 294, '#fff', 1, 0.5);
  });
  if (best) centred(`BEST ${best}`, 322, '#ffd86a');
}

function drawGem(type, x, y) {
  const sx = PICKUPS[type][0] + (Math.floor(clock * 10) % 7) * 16;
  ctx.drawImage(sheets.gems.img, sx, 32, 16, 16, Math.round(x) - 8, Math.round(y) - 8, 16, 16);
}

function render() {
  ctx.imageSmoothingEnabled = false;
  if (mode === 'loading' || mode === 'error') {
    ctx.fillStyle = '#050a18';
    ctx.fillRect(0, 0, W, H);
    centred(mode === 'loading' ? 'LOADING' : 'COULD NOT LOAD THE ART', H / 2, '#fff');
    if (mode === 'error') centred('KEEP THE ASSETS FOLDER NEXT TO INDEX.HTML', H / 2 + 12, '#7fd6d0');
    return;
  }

  drawBackground();
  if (mode === 'title') { drawTitle(); return; }

  ctx.save();
  if (shake > 0 && mode !== 'paused') {
    ctx.translate(Math.round(rand(-shake, shake) / 2), Math.round(rand(-shake, shake) / 2));
  }
  // Shots go under the enemies, using the two slimmest spark frames.
  shots.forEach(s => sprite('shot', Math.floor(s.t * 20) % 2 ? 3 : 1, s.x, s.y));
  if (boss) drawBoss();
  enemies.forEach(drawEnemy);
  debris.forEach(d => sprite(d.art, 0, d.x, d.y, { alpha: clamp(1.6 - d.t, 0, 1) }));
  pickups.forEach(k => drawGem(k.type, k.x, k.y));
  if (mode !== 'over') drawPlayer();
  for (const f of effects) {
    if (f.text) drawText(ctx, f.text, f.x, f.y, '#ffd86a', 1, 0.5);
    else if (f.t >= 0) sprite(f.art, Math.floor(f.t * FX_FPS[f.art]), f.x, f.y);
  }
  // Enemy bullets go last so nothing hides them.
  bullets.forEach(b => sprite('bullet', Math.floor(clock * 12) % 2, b.x, b.y));
  ctx.restore();

  drawHud();
  if (banner && mode !== 'over') {
    centred(banner.text, 170, banner.text === 'WARNING' ? '#ff5a4a' : '#fff', 3);
    if (banner.sub) centred(banner.sub, 192, '#ffd86a');
  }
  if (mode === 'paused') {
    dim(0.6);
    centred('PAUSED', 150, '#fff', 4);
    centred('PRESS P OR TAP TO RESUME', 180, '#7fd6d0');
  }
  if (mode === 'over') {
    dim(Math.min(0.6, modeTime));
    centred('GAME OVER', 120, '#ff5a4a', 4);
    centred(String(score), 158, '#fff', 3);
    centred(newBest ? 'NEW BEST!' : `BEST ${best}`, 182, '#ffd86a');
    if (modeTime > 0.8 && blink()) centred('PRESS SPACE OR TAP TO RETRY', 212, '#fff');
  }
}

// ---------------------------------------------------------------- main loop
const STEP = 1 / 60;
let last = 0, pending = 0;

function tick(now) {
  pending = Math.min(pending + (now - last) / 1000, 0.1);
  last = now;
  while (pending >= STEP) { update(STEP); pending -= STEP; }
  render();
  requestAnimationFrame(tick);
}

loadAssets()
  .then(() => { mode = 'title'; })
  .catch(err => { mode = 'error'; console.error('Failed to load', err.message); });
requestAnimationFrame(t => { last = t; tick(t); });
