/* Fall Back Hero — original PewPlay game, deep visual rework: zero-bar
   lantern-sign HUD (mode + shaft progress top-left, big score top-centre,
   red fullscreen + pause/sound top-right, also in the menu), full-bleed
   shaft with rock, timber and crystals continuing past the walls, floating
   twin sticks + ghost BOMB button on touch (never on desktop). Gameplay,
   modes and saves unchanged.
   Wick, a little lantern robot, falls back down five collapsing mine shafts.
   The collapse front scrolls down from the top and never stops: reach the
   lift at the bottom of each shaft. Twin-stick shooting, limited bombs,
   spawning mounds, spitters, burrowers and mines. Graphics and sounds are
   generated from code only. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var clamp = function (v, a, b) { return v < a ? a : (v > b ? b : v); };
  var dist2 = function (ax, ay, bx, by) { var dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; };
  var TAU = Math.PI * 2;

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  var W = 640;                 // world width in logical units
  var FRONT = 46;              // collapse front lethal depth below camera top
  var MODES = {
    gentle: { label: 'Gentle', scroll: 25, lives: 5, hearts: 5, bombs: 5, mul: 1, enemy: 0.85 },
    classic: { label: 'Classic', scroll: 37, lives: 3, hearts: 4, bombs: 3, mul: 1, enemy: 1 },
    heroic: { label: 'Heroic', scroll: 47, lives: 3, hearts: 4, bombs: 3, mul: 1.5, enemy: 1.15 }
  };
  var SHAFT_NAMES = ['The Lantern Gallery', 'Crystal Throat', 'The Old Workings', 'Ember Deep', 'The Last Lift'];

  var canvas = $('game'), ctx = canvas.getContext('2d');
  var viewW = W, viewH = 720, scale = 1, offX = 0, offY = 0, dpr = 1;
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var PALETTES = {
    dark: {
      floor: '#2a1e47', floor2: '#241a3d', speckle: '#3a2c5c', crack: '#1b1233',
      wall: '#4a3a6b', wallEdge: '#6b559c', wallDark: '#33254f', outside: '#140d24',
      rubble: '#55427f', rubble2: '#3a2c5c', dark: 0.52
    },
    light: {
      floor: '#ecdcba', floor2: '#e6d3ab', speckle: '#d3bd8d', crack: '#bfa677',
      wall: '#b39d6d', wallEdge: '#cdb181', wallDark: '#97804f', outside: '#7d6742',
      rubble: '#96794f', rubble2: '#7c6238', dark: 0.16
    }
  };
  function pal() { return PALETTES[document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark']; }

  /* ---------- storage ---------- */
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem('fall-back-hero:' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('fall-back-hero:' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
    del: function (k) { try { localStorage.removeItem('fall-back-hero:' + k); } catch (e) { /* ignore */ } }
  };

  /* ---------- audio (all from code) ---------- */
  var audio = { ctx: null, master: null, muted: !!store.get('muted', false), lastShot: 0 };
  function audioInit() {
    if (audio.ctx) { if (audio.ctx.resume) audio.ctx.resume(); return; }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audio.ctx = new AC();
    audio.master = audio.ctx.createGain();
    audio.master.gain.value = audio.muted ? 0 : 0.5;
    audio.master.connect(audio.ctx.destination);
  }
  function tone(freq, dur, type, vol, slideTo) {
    if (!audio.ctx || audio.muted) return;
    var t = audio.ctx.currentTime;
    var o = audio.ctx.createOscillator(), g = audio.ctx.createGain();
    o.type = type || 'square'; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(vol || 0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(audio.master);
    o.start(t); o.stop(t + dur + 0.02);
  }
  function noiseBurst(dur, vol, low) {
    if (!audio.ctx || audio.muted) return;
    var t = audio.ctx.currentTime;
    var len = Math.floor(audio.ctx.sampleRate * dur);
    var buf = audio.ctx.createBuffer(1, len, audio.ctx.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    var src = audio.ctx.createBufferSource(); src.buffer = buf;
    var f = audio.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = low || 900;
    var g = audio.ctx.createGain(); g.gain.value = vol || 0.3;
    src.connect(f); f.connect(g); g.connect(audio.master);
    src.start(t);
  }
  var sfx = {
    shoot: function () { var n = performance.now(); if (n - audio.lastShot < 70) return; audio.lastShot = n; tone(880 + Math.random() * 160, 0.07, 'square', 0.05, 320); },
    hit: function () { tone(300, 0.06, 'triangle', 0.08, 180); },
    kill: function () { tone(520, 0.14, 'triangle', 0.12, 90); noiseBurst(0.12, 0.1, 1400); },
    boom: function () { noiseBurst(0.5, 0.5, 500); tone(90, 0.45, 'sine', 0.35, 40); },
    hurt: function () { tone(200, 0.22, 'sawtooth', 0.16, 70); },
    pickup: function () { tone(660, 0.09, 'sine', 0.14); setTimeout(function () { tone(990, 0.12, 'sine', 0.14); }, 70); },
    crystal: function () { tone(1320, 0.1, 'sine', 0.1, 1760); },
    spit: function () { tone(420, 0.12, 'sine', 0.07, 180); },
    warn: function () { tone(1180, 0.07, 'square', 0.05); },
    clear: function () { [523, 659, 784, 1046].forEach(function (f, i) { setTimeout(function () { tone(f, 0.22, 'triangle', 0.16); }, i * 110); }); },
    over: function () { [392, 330, 262, 196].forEach(function (f, i) { setTimeout(function () { tone(f, 0.3, 'triangle', 0.16); }, i * 160); }); }
  };

  /* ---------- game state ---------- */
  var G = {
    screen: 'start',          // start | playing | paused | panel
    mode: store.get('mode', 'classic'),
    level: 1, loop: 0, score: 0, lives: 3, hearts: 4, bombs: 3,
    camY: 0, autoY: 0, len: 3000, time: 0, shake: 0, frozen: false,
    wallsL: [], wallsR: [], rocks: [], enemies: [], bullets: [], orbs: [],
    bombsFlying: [], pickups: [], particles: [], floaters: [], rings: [],
    kills: 0, crystals: 0, warnT: 0, bannerT: 0, panelKind: ''
  };
  if (!MODES[G.mode]) G.mode = 'classic';
  var P = { x: 320, y: 200, vx: 0, vy: 0, r: 16, aim: Math.PI / 2, fireCd: 0, invuln: 0, moveAng: Math.PI / 2, moving: false };
  var input = { keys: {}, mouseX: 320, mouseY: 420, mouseDown: false, mouseSeen: false,
                stickMove: null, stickAim: null };

  function modeCfg() { return MODES[G.mode]; }
  function scrollSpeed() { return modeCfg().scroll + (G.level - 1) * 4 + G.loop * 7; }

  function wallInset(arr, y) {
    var i = clamp(Math.floor(y / 160), 0, arr.length - 2);
    var f = clamp((y - i * 160) / 160, 0, 1);
    return arr[i] * (1 - f) + arr[i + 1] * f;
  }
  function leftWall(y) { return wallInset(G.wallsL, y); }
  function rightWall(y) { return W - wallInset(G.wallsR, y); }

  /* ---------- level generation (seeded, always has a path) ---------- */
  function genLevel(level, loop) {
    var rng = mulberry32(7300 + level * 977 + loop * 131);
    G.len = 2400 + level * 450;
    var segs = Math.ceil(G.len / 160) + 2, i, y;
    G.wallsL = []; G.wallsR = [];
    var a = 40, b = 40;
    for (i = 0; i < segs; i++) {
      a = clamp(a + (rng() - 0.5) * 56, 22, 92);
      b = clamp(b + (rng() - 0.5) * 56, 22, 92);
      G.wallsL.push(a); G.wallsR.push(b);
    }
    // rocks, retrying until a top-to-bottom path exists on a coarse grid
    for (var attempt = 0; attempt < 60; attempt++) {
      G.rocks = [];
      var n = 9 + level * 3;
      for (i = 0; i < n; i++) {
        y = 520 + rng() * (G.len - 1050);
        var r = 26 + rng() * 34;
        var x = leftWall(y) + r + 14 + rng() * Math.max(10, (rightWall(y) - leftWall(y) - 2 * r - 28));
        G.rocks.push({ x: x, y: y, r: r, seed: rng() * 10 });
      }
      if (pathExists()) break;
    }
    G.enemies = []; G.bullets = []; G.orbs = []; G.bombsFlying = [];
    G.pickups = []; G.particles = []; G.floaters = []; G.rings = [];

    function freePos(yMin, yMax, clear) {
      for (var t = 0; t < 40; t++) {
        var yy = yMin + rng() * (yMax - yMin);
        var xx = leftWall(yy) + 46 + rng() * Math.max(10, rightWall(yy) - leftWall(yy) - 92);
        if (dist2(xx, yy, 320, 210) < 340 * 340) continue;
        var ok = true;
        for (var j = 0; j < G.rocks.length; j++) {
          if (dist2(xx, yy, G.rocks[j].x, G.rocks[j].y) < Math.pow(G.rocks[j].r + clear, 2)) { ok = false; break; }
        }
        if (ok) for (var k = 0; k < G.enemies.length; k++) {
          if (dist2(xx, yy, G.enemies[k].x, G.enemies[k].y) < 90 * 90) { ok = false; break; }
        }
        if (ok) return { x: xx, y: yy };
      }
      return null;
    }
    function addEnemy(type, pos) {
      if (!pos) return null;
      var hp = { shardling: 2, spitter: 6, burrower: 4, nest: 22, mine: 1 }[type];
      var e = { type: type, x: pos.x, y: pos.y, vx: 0, vy: 0, hp: hp, maxhp: hp,
                r: { shardling: 15, spitter: 20, burrower: 17, nest: 30, mine: 14 }[type],
                t: rng() * 10, state: type === 'burrower' ? 'hidden' : 'idle',
                cd: 1 + rng() * 2, spawns: 0, flash: 0, seed: rng() * 10 };
      G.enemies.push(e);
      return e;
    }
    var i2;
    for (i2 = 0; i2 < 2 + level; i2++) addEnemy('nest', freePos(800, G.len - 600, 60));
    for (i2 = 0; i2 < 2 + level; i2++) addEnemy('spitter', freePos(650, G.len - 520, 44));
    for (i2 = 0; i2 < 2 + level; i2++) addEnemy('burrower', freePos(700, G.len - 520, 40));
    for (i2 = 0; i2 < 4 + level * 2; i2++) addEnemy('mine', freePos(600, G.len - 480, 34));
    for (i2 = 0; i2 < 5 + level * 3; i2++) {
      var c = freePos(560, G.len - 520, 30);
      if (c) for (var s = 0; s < 3; s++) addEnemy('shardling', { x: c.x + (rng() - 0.5) * 90, y: c.y + (rng() - 0.5) * 90 });
    }
    // crystal arcs
    for (i2 = 0; i2 < 4 + level; i2++) {
      var base = freePos(480, G.len - 560, 20);
      if (!base) continue;
      var ang = rng() * TAU;
      for (var ci = 0; ci < 5; ci++) {
        var px = clamp(base.x + Math.cos(ang) * ci * 34, leftWall(base.y) + 30, rightWall(base.y) - 30);
        G.pickups.push({ type: 'crystal', x: px, y: base.y + Math.sin(ang) * ci * 34, t: rng() * 10 });
      }
    }
    for (i2 = 0; i2 < 2; i2++) { var m = freePos(900, G.len - 700, 30); if (m) G.pickups.push({ type: 'medkit', x: m.x, y: m.y, t: 0 }); }
    for (i2 = 0; i2 < 2; i2++) { var bc = freePos(800, G.len - 700, 30); if (bc) G.pickups.push({ type: 'bombs', x: bc.x, y: bc.y, t: 0 }); }

    P.x = 320; P.y = 210; P.vx = 0; P.vy = 0; P.invuln = 1.2; P.aim = Math.PI / 2;
    G.camY = 0; G.autoY = 0; G.time = 0; G.shake = 0;
  }
  function pathExists() {
    var cell = 40, cols = Math.ceil(W / cell), rows = Math.ceil(G.len / cell);
    var blocked = new Uint8Array(cols * rows);
    for (var ry = 0; ry < rows; ry++) for (var rx = 0; rx < cols; rx++) {
      var x = rx * cell + 20, y = ry * cell + 20;
      if (x < leftWall(y) + 24 || x > rightWall(y) - 24) { blocked[ry * cols + rx] = 1; continue; }
      for (var i = 0; i < G.rocks.length; i++) {
        if (dist2(x, y, G.rocks[i].x, G.rocks[i].y) < Math.pow(G.rocks[i].r + 22, 2)) { blocked[ry * cols + rx] = 1; break; }
      }
    }
    var seen = new Uint8Array(cols * rows), stack = [];
    for (var sx = 0; sx < cols; sx++) if (!blocked[sx]) { seen[sx] = 1; stack.push(sx); }
    while (stack.length) {
      var cur = stack.pop(), cx = cur % cols, cy = Math.floor(cur / cols);
      if (cy >= rows - 2) return true;
      var nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (var k = 0; k < 4; k++) {
        var nx = cx + nb[k][0], ny = cy + nb[k][1];
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        var idx = ny * cols + nx;
        if (!seen[idx] && !blocked[idx]) { seen[idx] = 1; stack.push(idx); }
      }
    }
    return false;
  }

  /* ---------- flow ---------- */
  function announce(msg) { $('live').textContent = msg; }
  function banner(text) {
    var b = $('banner'); b.textContent = text; b.classList.add('show');
    clearTimeout(G.bannerT);
    G.bannerT = setTimeout(function () { b.classList.remove('show'); }, 1600);
  }
  function saveProgress() {
    store.set('progress', { mode: G.mode, level: G.level, loop: G.loop, score: G.score,
                            lives: G.lives, hearts: G.hearts, bombs: G.bombs });
  }
  function startRun(mode) {
    G.mode = mode; store.set('mode', mode);
    var c = modeCfg();
    G.level = 1; G.loop = 0; G.score = 0; G.kills = 0; G.crystals = 0;
    G.lives = c.lives; G.hearts = c.hearts; G.bombs = c.bombs;
    startLevel();
  }
  function startLevel() {
    genLevel(G.level, G.loop);
    G.frozen = false;
    $('start').classList.add('hidden');
    $('hud-mode').classList.remove('hidden');
    $('scoreboard').classList.remove('hidden');
    $('btn-pause').classList.remove('hidden');
    $('overlay').classList.add('hidden');
    G.screen = 'playing';
    resize();
    banner('Shaft ' + G.level + ' — ' + SHAFT_NAMES[G.level - 1]);
    announce('Shaft ' + G.level + ', ' + SHAFT_NAMES[G.level - 1] + '. Fall back to the lift.');
    saveProgress();
    updateHud();
  }
  function showPanel(kind, eyebrow, title, text, primary, secondary, tertiary) {
    G.screen = 'panel'; G.panelKind = kind;
    $('ov-title').textContent = eyebrow;
    $('ov-name').textContent = title;
    $('ov-text').textContent = text;
    var p = $('ov-primary'), s = $('ov-secondary'), t = $('ov-tertiary');
    p.textContent = primary || ''; p.classList.toggle('hidden', !primary);
    s.textContent = secondary || ''; s.classList.toggle('hidden', !secondary);
    t.textContent = tertiary || ''; t.classList.toggle('hidden', !tertiary);
    $('overlay').classList.remove('hidden');
    if (primary) p.focus();
  }
  function toMenu() {
    G.screen = 'start';
    $('overlay').classList.add('hidden');
    $('hud-mode').classList.add('hidden');
    $('scoreboard').classList.add('hidden');
    $('btn-pause').classList.add('hidden');
    $('warn').classList.add('hidden');
    $('start').classList.remove('hidden');
    refreshStart();
  }
  function pauseGame() {
    if (G.screen !== 'playing') return;
    showPanel('pause', 'Paused', 'Fall Back Hero',
      'Shaft ' + G.level + ' of 5 · Score ' + G.score + ' · ' + G.lives + ' heroes left. The collapse front is waiting… politely, for once.',
      'Resume', 'Restart shaft', 'Main menu');
  }
  function addScore(n, x, y) {
    var v = Math.round(n * modeCfg().mul);
    G.score += v;
    if (x !== undefined) G.floaters.push({ x: x, y: y, text: '+' + v, t: 0 });
  }
  function levelClear() {
    var bonus = 250 + G.hearts * 25 + G.bombs * 10;
    addScore(bonus, P.x, P.y - 40);
    sfx.clear();
    if (G.level >= 5) {
      var best = Math.max(store.get('best-' + G.mode, 0), G.score);
      store.set('best-' + G.mode, best);
      store.del('progress');
      showPanel('victory', 'You made it out', 'The Last Lift rises!',
        'Wick rides the lift into daylight with ' + G.score + ' points, ' + G.kills + ' critters blasted and ' + G.crystals + ' crystals in the pack. Best on ' + modeCfg().label + ': ' + best + '. The mine below is still collapsing — fancy another fall, faster?',
        'Fall again (faster)', 'New run', 'Main menu');
      announce('Victory. Score ' + G.score + '.');
    } else {
      G.level++;
      saveProgress();
      showPanel('clear', 'Shaft cleared', 'Down to shaft ' + G.level,
        'Bonus +' + Math.round(bonus * modeCfg().mul) + ' for hearts and bombs to spare. Next: ' + SHAFT_NAMES[G.level - 1] + ' — longer, darker, and the front falls faster. Score ' + G.score + '.',
        'Keep falling', '', 'Main menu');
      announce('Shaft cleared. Score ' + G.score + '.');
    }
  }
  function gameOver(cause) {
    var best = Math.max(store.get('best-' + G.mode, 0), G.score);
    store.set('best-' + G.mode, best);
    store.del('progress');
    sfx.over();
    showPanel('over', cause, 'The mine keeps Wick',
      'You reached shaft ' + G.level + ' (' + SHAFT_NAMES[G.level - 1] + ') with ' + G.score + ' points, ' + G.kills + ' critters blasted and ' + G.crystals + ' crystals gathered. Best on ' + modeCfg().label + ': ' + best + '.',
      'Try again', '', 'Main menu');
    announce('Game over. Score ' + G.score + '.');
  }
  function loseLife(cause) {
    G.lives--;
    updateHud();
    if (G.lives <= 0) { gameOver(cause); return; }
    G.hearts = modeCfg().hearts;
    P.x = clamp(P.x, leftWall(G.camY + viewH * 0.45) + 40, rightWall(G.camY + viewH * 0.45) - 40);
    P.y = G.camY + viewH * 0.45;
    P.vx = 0; P.vy = 0; P.invuln = 2.5;
    banner(G.lives + (G.lives === 1 ? ' hero' : ' heroes') + ' left — fall back!');
    announce(cause + ' ' + G.lives + ' heroes left.');
    saveProgress();
  }
  function hurtPlayer(cause) {
    if (P.invuln > 0 || G.screen !== 'playing') return;
    G.hearts--;
    P.invuln = 0.9;
    G.shake = reduced ? 0 : Math.max(G.shake, 6);
    burst(P.x, P.y, '#ff7a66', 12, 160);
    sfx.hurt();
    updateHud();
    if (G.hearts <= 0) loseLife(cause || 'Wick went dark.');
  }

  /* ---------- combat helpers ---------- */
  function burst(x, y, color, n, speed) {
    if (reduced) n = Math.ceil(n / 3);
    for (var i = 0; i < n; i++) {
      var a = Math.random() * TAU, s = (0.3 + Math.random() * 0.7) * (speed || 140);
      G.particles.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
                         t: 0, life: 0.35 + Math.random() * 0.4, color: color, r: 2 + Math.random() * 3 });
    }
  }
  function explode(x, y, radius, dmg, hurtsPlayer) {
    G.rings.push({ x: x, y: y, r: 8, max: radius, t: 0 });
    burst(x, y, '#ffd166', 26, 300);
    burst(x, y, '#ff7a66', 18, 210);
    G.shake = reduced ? 0 : Math.max(G.shake, 9);
    sfx.boom();
    for (var i = G.enemies.length - 1; i >= 0; i--) {
      var e = G.enemies[i];
      var d = Math.sqrt(dist2(x, y, e.x, e.y));
      if (d < radius + e.r) {
        if (e.type === 'mine' && d > 4) { e.cd = Math.min(e.cd, 0.09); e.state = 'armed'; }
        else damageEnemy(e, dmg * (1 - 0.5 * d / (radius + e.r)), Math.atan2(e.y - y, e.x - x));
      }
    }
    G.orbs = G.orbs.filter(function (o) { return dist2(x, y, o.x, o.y) > radius * radius; });
    if (hurtsPlayer && dist2(x, y, P.x, P.y) < Math.pow(radius * 0.72, 2)) hurtPlayer('Caught in the blast.');
  }
  function damageEnemy(e, dmg, ang) {
    e.hp -= dmg; e.flash = 0.12;
    if (e.type === 'shardling' || e.type === 'burrower') {
      e.vx += Math.cos(ang) * 130; e.vy += Math.sin(ang) * 130;
    }
    if (e.hp <= 0 && !e.dead) {
      e.dead = true;
      G.kills++;
      var pts = { shardling: 10, spitter: 30, burrower: 25, nest: 50, mine: 5 }[e.type];
      addScore(pts, e.x, e.y - 18);
      var col = { shardling: '#a06ee8', spitter: '#e5484d', burrower: '#ffb020', nest: '#7a4fc9', mine: '#ffd166' }[e.type];
      burst(e.x, e.y, col, e.type === 'nest' ? 34 : 16, 200);
      if (e.type === 'mine') explode(e.x, e.y, 82, 12, true);
      else sfx.kill();
      if (e.type === 'nest') banner('Mound destroyed!');
    } else sfx.hit();
  }
  function throwBomb(tx, ty) {
    if (G.bombs <= 0 || G.screen !== 'playing') {
      if (G.bombs <= 0) { banner('No bombs — find a crate ●'); tone(220, 0.12, 'square', 0.08); }
      return;
    }
    var dx = tx - P.x, dy = ty - P.y, d = Math.sqrt(dx * dx + dy * dy);
    var maxR = 430;
    if (d > maxR) { tx = P.x + dx / d * maxR; ty = P.y + dy / d * maxR; }
    G.bombs--;
    G.bombsFlying.push({ x: P.x, y: P.y, sx: P.x, sy: P.y, tx: tx, ty: ty, t: 0, dur: 0.55 });
    tone(500, 0.18, 'sine', 0.1, 900);
    updateHud();
  }

  /* ---------- update ---------- */
  function collideRocks(o, r) {
    for (var i = 0; i < G.rocks.length; i++) {
      var rock = G.rocks[i];
      var d2 = dist2(o.x, o.y, rock.x, rock.y), min = rock.r + r;
      if (d2 < min * min && d2 > 0.01) {
        var d = Math.sqrt(d2);
        o.x = rock.x + (o.x - rock.x) / d * min;
        o.y = rock.y + (o.y - rock.y) / d * min;
      }
    }
    o.x = clamp(o.x, leftWall(o.y) + r, rightWall(o.y) - r);
  }
  function aimPoint() {
    // returns world aim target from mouse / aim stick / IJKL / facing
    if (input.stickAim) return { x: P.x + input.stickAim.x * 300, y: P.y + input.stickAim.y * 300, firing: true };
    var kx = (input.keys['KeyL'] ? 1 : 0) - (input.keys['KeyJ'] ? 1 : 0);
    var ky = (input.keys['KeyK'] ? 1 : 0) - (input.keys['KeyI'] ? 1 : 0);
    if (kx || ky) return { x: P.x + kx * 300, y: P.y + ky * 300, firing: true };
    if (input.mouseSeen) return { x: input.mouseX, y: input.mouseY + G.camY, firing: input.mouseDown };
    return { x: P.x + Math.cos(P.aim) * 300, y: P.y + Math.sin(P.aim) * 300, firing: false };
  }
  function update(dt) {
    G.time += dt;
    var cfg = modeCfg();

    /* movement */
    var mx = 0, my = 0;
    if (input.stickMove) { mx = input.stickMove.x; my = input.stickMove.y; }
    else {
      mx = ((input.keys['KeyD'] || input.keys['ArrowRight']) ? 1 : 0) - ((input.keys['KeyA'] || input.keys['ArrowLeft']) ? 1 : 0);
      my = ((input.keys['KeyS'] || input.keys['ArrowDown']) ? 1 : 0) - ((input.keys['KeyW'] || input.keys['ArrowUp']) ? 1 : 0);
      var ml = Math.sqrt(mx * mx + my * my);
      if (ml > 1) { mx /= ml; my /= ml; }
    }
    var speed = 222;
    P.vx += (mx * speed - P.vx) * Math.min(1, dt * 12);
    P.vy += (my * speed - P.vy) * Math.min(1, dt * 12);
    P.x += P.vx * dt; P.y += P.vy * dt;
    P.moving = Math.abs(P.vx) + Math.abs(P.vy) > 24;
    if (P.moving) P.moveAng = Math.atan2(P.vy, P.vx);
    P.y = Math.max(P.y, 60);
    collideRocks(P, P.r);
    if (P.invuln > 0) P.invuln -= dt;
    if (P.fireCd > 0) P.fireCd -= dt;

    /* aim + fire */
    var aim = aimPoint();
    P.aim = Math.atan2(aim.y - P.y, aim.x - P.x);
    if (aim.firing && P.fireCd <= 0) {
      P.fireCd = 0.135;
      var spread = (Math.random() - 0.5) * 0.055;
      var a = P.aim + spread;
      G.bullets.push({ x: P.x + Math.cos(P.aim) * 22, y: P.y + Math.sin(P.aim) * 22,
                       vx: Math.cos(a) * 640, vy: Math.sin(a) * 640, t: 0 });
      burst(P.x + Math.cos(P.aim) * 26, P.y + Math.sin(P.aim) * 26, '#ffd166', 2, 90);
      sfx.shoot();
    }

    /* camera + collapse front */
    G.autoY += scrollSpeed() * dt;
    var target = Math.max(G.autoY, P.y - viewH * 0.60);
    target = Math.min(target, Math.max(0, G.len - viewH + 160));
    if (target > G.camY) G.camY += (target - G.camY) * Math.min(1, dt * 3.2);
    if (P.y < G.camY + FRONT) {
      burst(P.x, G.camY + FRONT, '#ffd166', 30, 260);
      sfx.boom();
      loseLife('The collapse front caught Wick.');
      if (G.screen !== 'playing') return;
    }
    var danger = P.y - G.camY < 175;
    $('warn').classList.toggle('hidden', !danger);
    if (danger) { G.warnT -= dt; if (G.warnT <= 0) { G.warnT = 0.55; sfx.warn(); } }
    if (Math.random() < dt * 14 && !reduced) {
      G.particles.push({ x: leftWall(G.camY) + Math.random() * (rightWall(G.camY) - leftWall(G.camY)),
                         y: G.camY + FRONT + Math.random() * 10, vx: (Math.random() - 0.5) * 30,
                         vy: 40 + Math.random() * 60, t: 0, life: 0.7, color: '#cbb98f', r: 2 + Math.random() * 3 });
    }

    /* lift */
    if (P.y > G.len - 185 && Math.abs(P.x - 320) < 110) { levelClear(); return; }

    updateEnemies(dt, cfg);
    updateProjectiles(dt);

    /* pickups */
    for (var i = G.pickups.length - 1; i >= 0; i--) {
      var pk = G.pickups[i];
      pk.t += dt;
      if (pk.y < G.camY - 70) { G.pickups.splice(i, 1); continue; }
      if (dist2(pk.x, pk.y, P.x, P.y) < 34 * 34) {
        if (pk.type === 'crystal') { G.crystals++; addScore(15, pk.x, pk.y - 14); sfx.crystal(); }
        else if (pk.type === 'medkit') {
          if (G.hearts < cfg.hearts) { G.hearts = Math.min(cfg.hearts, G.hearts + 2); banner('Patched up ♥♥'); }
          else addScore(40, pk.x, pk.y - 14);
          sfx.pickup(); announce('Medkit. Hearts ' + G.hearts + '.');
        } else if (pk.type === 'bombs') {
          G.bombs += 2; banner('Bombs +2 ●'); sfx.pickup(); announce('Bomb crate. ' + G.bombs + ' bombs.');
        }
        burst(pk.x, pk.y, pk.type === 'crystal' ? '#39c2d7' : '#ffd166', 10, 130);
        G.pickups.splice(i, 1);
        updateHud();
      }
    }

    /* fx */
    G.particles = G.particles.filter(function (p) {
      p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= (1 - dt * 2.4); p.vy *= (1 - dt * 2.4);
      return p.t < p.life;
    });
    G.floaters = G.floaters.filter(function (f) { f.t += dt; f.y -= 42 * dt; return f.t < 0.95; });
    G.rings = G.rings.filter(function (r) { r.t += dt; r.r += (r.max - r.r) * dt * 9; return r.t < 0.42; });
    if (G.shake > 0) G.shake = Math.max(0, G.shake - dt * 26);
    $('progress-fill').style.width = clamp(P.y / (G.len - 185) * 100, 0, 100) + '%';
  }

  function updateEnemies(dt, cfg) {
    var i, e;
    for (i = G.enemies.length - 1; i >= 0; i--) {
      e = G.enemies[i];
      e.t += dt;
      if (e.flash > 0) e.flash -= dt;
      if (e.dead) { G.enemies.splice(i, 1); continue; }
      if (e.y < G.camY - 90) { G.enemies.splice(i, 1); continue; }   // crushed / left behind
      var dx = P.x - e.x, dy = P.y - e.y;
      var d = Math.sqrt(dx * dx + dy * dy) || 1;
      var active = e.y > G.camY - 40 && e.y < G.camY + viewH + 160;

      if (e.type === 'shardling') {
        var sp = (104 + G.level * 5) * cfg.enemy;
        e.vx += (dx / d * sp - e.vx) * Math.min(1, dt * 3.4);
        e.vy += (dy / d * sp - e.vy) * Math.min(1, dt * 3.4);
        // separation
        for (var j = 0; j < G.enemies.length; j++) {
          var o = G.enemies[j];
          if (o === e || o.type !== 'shardling') continue;
          var sd = dist2(e.x, e.y, o.x, o.y);
          if (sd < 34 * 34 && sd > 0.1) {
            var sdd = Math.sqrt(sd);
            e.vx += (e.x - o.x) / sdd * 90 * dt; e.vy += (e.y - o.y) / sdd * 90 * dt;
          }
        }
        e.x += e.vx * dt; e.y += e.vy * dt;
        collideRocks(e, e.r - 3);
        if (d < e.r + P.r - 2) { damageEnemy(e, 99, Math.atan2(dy, dx)); hurtPlayer('Shardlings swarmed Wick.'); }
      } else if (e.type === 'spitter') {
        e.cd -= dt;
        if (active && d < 440 && e.cd <= 0) {
          e.cd = 2.25 / cfg.enemy;
          var lead = clamp(d / 195, 0, 1.1) * 0.55;
          var tx = P.x + P.vx * lead, ty = P.y + P.vy * lead;
          var ta = Math.atan2(ty - e.y, tx - e.x);
          G.orbs.push({ x: e.x + Math.cos(ta) * 24, y: e.y + Math.sin(ta) * 24,
                        vx: Math.cos(ta) * 195, vy: Math.sin(ta) * 195, t: 0 });
          sfx.spit();
        }
      } else if (e.type === 'burrower') {
        if (e.state === 'hidden') {
          if (active && d < 270) { e.state = 'telegraph'; e.cd = 0.72; }
        } else if (e.state === 'telegraph') {
          e.cd -= dt;
          if (e.cd <= 0) {
            e.state = 'chase'; e.cd = 1.6;
            burst(e.x, e.y, '#cbb98f', 16, 190);
            tone(160, 0.16, 'sawtooth', 0.1, 320);
          }
        } else {
          e.cd -= dt;
          var bsp = e.cd > 1.25 ? 235 * cfg.enemy : 92 * cfg.enemy;   // lunge, then crawl
          e.vx += (dx / d * bsp - e.vx) * Math.min(1, dt * 4.5);
          e.vy += (dy / d * bsp - e.vy) * Math.min(1, dt * 4.5);
          e.x += e.vx * dt; e.y += e.vy * dt;
          collideRocks(e, e.r - 3);
          if (e.cd <= 0) e.cd = 2.4;
          if (d < e.r + P.r - 2) {
            hurtPlayer('A burrower mauled Wick.');
            e.vx = -dx / d * 200; e.vy = -dy / d * 200; e.cd = 1.2;
          }
        }
      } else if (e.type === 'nest') {
        e.cd -= dt;
        var alive = 0;
        for (var q = 0; q < G.enemies.length; q++) if (G.enemies[q].type === 'shardling') alive++;
        if (active && d < 540 && e.cd <= 0 && e.spawns < 8 && alive < 15) {
          e.cd = 3.1 / cfg.enemy;
          e.spawns++;
          var a = Math.random() * TAU;
          G.enemies.push({ type: 'shardling', x: e.x + Math.cos(a) * 34, y: e.y + Math.sin(a) * 34,
                           vx: Math.cos(a) * 90, vy: Math.sin(a) * 90, hp: 2, maxhp: 2, r: 15,
                           t: 0, state: 'idle', cd: 1, spawns: 0, flash: 0, seed: Math.random() * 10 });
          burst(e.x, e.y, '#a06ee8', 8, 120);
        }
      } else if (e.type === 'mine') {
        if (e.state === 'armed') {
          e.cd -= dt;
          if (e.cd <= 0 && !e.dead) damageEnemy(e, 99, 0);
        } else if (d < 40) { e.state = 'armed'; e.cd = 0.16; tone(1500, 0.06, 'square', 0.07); }
        else {
          for (var m = 0; m < G.enemies.length; m++) {
            var me = G.enemies[m];
            if (me !== e && me.type !== 'mine' && me.state !== 'hidden' &&
                dist2(e.x, e.y, me.x, me.y) < 36 * 36) { e.state = 'armed'; e.cd = 0.16; break; }
          }
        }
      }
    }
  }

  function updateProjectiles(dt) {
    var i, j;
    for (i = G.bullets.length - 1; i >= 0; i--) {
      var b = G.bullets[i];
      b.t += dt; b.x += b.vx * dt; b.y += b.vy * dt;
      var gone = b.t > 0.95 || b.x < leftWall(b.y) || b.x > rightWall(b.y) || b.y < G.camY - 30;
      if (!gone) for (j = 0; j < G.rocks.length; j++) {
        if (dist2(b.x, b.y, G.rocks[j].x, G.rocks[j].y) < Math.pow(G.rocks[j].r, 2)) { gone = true; break; }
      }
      if (!gone) for (j = 0; j < G.enemies.length; j++) {
        var e = G.enemies[j];
        if (e.dead || e.state === 'hidden') continue;
        if (dist2(b.x, b.y, e.x, e.y) < Math.pow(e.r + 4, 2)) {
          damageEnemy(e, 1, Math.atan2(b.vy, b.vx));
          gone = true; break;
        }
      }
      if (gone) G.bullets.splice(i, 1);
    }
    for (i = G.orbs.length - 1; i >= 0; i--) {
      var o = G.orbs[i];
      o.t += dt; o.x += o.vx * dt; o.y += o.vy * dt;
      var ogone = o.t > 4 || o.x < leftWall(o.y) || o.x > rightWall(o.y) || o.y < G.camY - 30;
      if (!ogone) for (j = 0; j < G.rocks.length; j++) {
        if (dist2(o.x, o.y, G.rocks[j].x, G.rocks[j].y) < Math.pow(G.rocks[j].r, 2)) { ogone = true; break; }
      }
      if (!ogone && dist2(o.x, o.y, P.x, P.y) < Math.pow(P.r + 8, 2)) {
        hurtPlayer('Spitter orbs melted Wick.');
        ogone = true;
      }
      if (ogone) { burst(o.x, o.y, '#ff5fa2', 6, 110); G.orbs.splice(i, 1); }
    }
    for (i = G.bombsFlying.length - 1; i >= 0; i--) {
      var fb = G.bombsFlying[i];
      fb.t += dt;
      var f = clamp(fb.t / fb.dur, 0, 1);
      fb.x = fb.sx + (fb.tx - fb.sx) * f;
      fb.y = fb.sy + (fb.ty - fb.sy) * f;
      if (f >= 1) {
        G.bombsFlying.splice(i, 1);
        explode(fb.tx, fb.ty, 118, 30, false);
      }
    }
  }

  /* ---------- drawing ---------- */
  var tile = null;
  function makeTile(p) {
    tile = document.createElement('canvas');
    tile.width = tile.height = 160;
    var c = tile.getContext('2d');
    c.fillStyle = p.floor; c.fillRect(0, 0, 160, 160);
    c.fillStyle = p.floor2;
    c.fillRect(0, 0, 80, 80); c.fillRect(80, 80, 80, 80);
    var rng = mulberry32(42);
    c.fillStyle = p.speckle;
    for (var i = 0; i < 90; i++) c.fillRect(rng() * 158, rng() * 158, 2.4, 2.4);
    c.strokeStyle = p.crack; c.lineWidth = 1.6;
    for (var k = 0; k < 4; k++) {
      c.beginPath();
      var x = rng() * 160, y = rng() * 160;
      c.moveTo(x, y);
      for (var s = 0; s < 4; s++) { x += (rng() - 0.5) * 44; y += (rng() - 0.5) * 44; c.lineTo(x, y); }
      c.stroke();
    }
  }
  function circle(x, y, r, fill, stroke, lw) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 2; ctx.stroke(); }
  }
  /* rock, strata, timber and crystals continuing past the shaft walls,
     so the full screen is mine, never empty bands */
  function drawOutside(p) {
    var w = window.innerWidth, h = window.innerHeight;
    var g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, p.wall); g.addColorStop(0.5, p.outside); g.addColorStop(1, p.wallDark);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    var rng = mulberry32(1234);
    ctx.strokeStyle = p.wallDark; ctx.lineWidth = 3;
    for (var i = 0; i < 46; i++) {
      var x = rng() * w, y = rng() * h, len = 30 + rng() * 90;
      ctx.globalAlpha = 0.35 + rng() * 0.4;
      ctx.beginPath(); ctx.moveTo(x, y);
      ctx.lineTo(x + (rng() - 0.5) * 36, y + len * 0.5);
      ctx.lineTo(x + (rng() - 0.5) * 50, y + len); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    /* wavy strata bands through the rock */
    ctx.strokeStyle = p.wallEdge; ctx.lineWidth = 5;
    for (var band = 0; band < 7; band++) {
      var by = 60 + band * (h / 6) + rng() * 30;
      ctx.globalAlpha = 0.28;
      ctx.beginPath(); ctx.moveTo(-10, by);
      for (var bx = 0; bx <= w + 80; bx += 80) ctx.quadraticCurveTo(bx + 40, by + (rng() - 0.5) * 34, bx + 80, by + (rng() - 0.5) * 18);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    /* crystal clusters glinting in the rock */
    for (var c = 0; c < 14; c++) {
      var cx2 = rng() * w, cy2 = rng() * h;
      if (cx2 > offX - 26 && cx2 < offX + W * scale + 26 && cy2 > offY - 10) continue;
      ctx.save(); ctx.translate(cx2, cy2); ctx.rotate((rng() - 0.5) * 0.9);
      ctx.fillStyle = c % 3 ? '#39c2d7' : '#a06ee8';
      ctx.globalAlpha = 0.75;
      ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(8, 4); ctx.lineTo(0, 14); ctx.lineTo(-8, 4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.75)';
      ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(4, 2); ctx.lineTo(0, 8); ctx.lineTo(-4, 2); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    /* timber frames flanking the shaft */
    var postW = Math.max(16, 26 * scale);
    [offX - postW - 10, offX + W * scale + 10].forEach(function (px) {
      if (px < -postW || px > w) return;
      ctx.fillStyle = '#5d3c20'; ctx.fillRect(px, 0, postW, h);
      ctx.fillStyle = '#8a5a33'; ctx.fillRect(px + 3, 0, 5, h);
      ctx.strokeStyle = 'rgba(36,20,8,.55)'; ctx.lineWidth = 2;
      for (var y2 = 26; y2 < h; y2 += 64) { ctx.beginPath(); ctx.moveTo(px, y2); ctx.lineTo(px + postW, y2 + 10); ctx.stroke(); }
      /* hanging lanterns */
      for (var ly = 120; ly < h; ly += 230) {
        var lx = px + postW / 2;
        var glow = ctx.createRadialGradient(lx, ly, 4, lx, ly, 74);
        glow.addColorStop(0, 'rgba(255,209,102,.55)'); glow.addColorStop(1, 'rgba(255,209,102,0)');
        ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(lx, ly, 74, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#241a3d'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(lx, ly - 34); ctx.lineTo(lx, ly - 12); ctx.stroke();
        ctx.fillStyle = '#ffd166';
        ctx.beginPath(); ctx.moveTo(lx - 9, ly + 12); ctx.lineTo(lx - 6, ly - 12); ctx.lineTo(lx + 6, ly - 12); ctx.lineTo(lx + 9, ly + 12); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#241a3d'; ctx.lineWidth = 2.4; ctx.stroke();
      }
    });
  }
  /* timber support frames + wall crystals inside the shaft, scrolling by */
  function drawTimber(p, camY) {
    var step = 380, first = Math.floor(camY / step) * step;
    for (var wy = first; wy < camY + viewH + step; wy += step) {
      var y = wy - camY;
      var lx = leftWall(wy + 60), rx = rightWall(wy + 60);
      ctx.fillStyle = 'rgba(93,60,32,.9)';
      ctx.fillRect(lx - 4, y, 17, 150); ctx.fillRect(rx - 13, y, 17, 150);
      /* short diagonal braces from the posts, never a barrier across */
      ctx.strokeStyle = 'rgba(93,60,32,.9)'; ctx.lineWidth = 13; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(lx + 8, y + 8); ctx.lineTo(lx + 74, y + 62); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(rx - 8, y + 8); ctx.lineTo(rx - 74, y + 62); ctx.stroke();
      ctx.fillStyle = 'rgba(138,90,51,.9)';
      ctx.fillRect(lx - 1, y + 2, 5, 146); ctx.fillRect(rx - 10, y + 2, 5, 146);
      /* lantern hanging from the crossbeam */
      var hx = lx + 30, hy = y + 96;
      var glow = ctx.createRadialGradient(hx, hy, 3, hx, hy, 58);
      glow.addColorStop(0, 'rgba(255,209,102,.5)'); glow.addColorStop(1, 'rgba(255,209,102,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(hx, hy, 58, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#241a3d'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(lx + 12, y + 62); ctx.lineTo(hx, hy - 10); ctx.stroke();
      ctx.fillStyle = '#ffd166';
      ctx.beginPath(); ctx.moveTo(hx - 8, hy + 11); ctx.lineTo(hx - 5, hy - 10); ctx.lineTo(hx + 5, hy - 10); ctx.lineTo(hx + 8, hy + 11); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#241a3d'; ctx.lineWidth = 2.2; ctx.stroke();
    }
    /* crystal clusters in the walls */
    var rng = mulberry32(777 + Math.floor(camY / 300));
    for (var i = 0; i < 10; i++) {
      var cy3 = rng() * (viewH + 120) - 60, left = rng() < 0.5;
      var edge = left ? leftWall(camY + cy3) : rightWall(camY + cy3);
      var cx3 = left ? edge - 16 - rng() * 26 : edge + 16 + rng() * 26;
      ctx.save(); ctx.translate(cx3, cy3); ctx.rotate((rng() - 0.5) * 1.1);
      ctx.fillStyle = i % 3 ? '#39c2d7' : '#a06ee8'; ctx.globalAlpha = 0.9;
      ctx.beginPath(); ctx.moveTo(0, -15); ctx.lineTo(7, 4); ctx.lineTo(0, 13); ctx.lineTo(-7, 4); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.8)';
      ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(3.5, 2); ctx.lineTo(0, 7); ctx.lineTo(-3.5, 2); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
  function draw() {
    var p = pal();
    if (!tile || tile._theme !== document.documentElement.getAttribute('data-theme')) {
      makeTile(p); tile._theme = document.documentElement.getAttribute('data-theme');
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawOutside(p);
    var shx = G.shake ? (Math.random() - 0.5) * G.shake : 0;
    var shy = G.shake ? (Math.random() - 0.5) * G.shake : 0;
    ctx.translate(offX + shx * scale, offY + shy * scale);
    ctx.scale(scale, scale);
    var camY = G.camY, top = camY - 10, bot = camY + viewH + 10;

    /* floor */
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, viewH); ctx.clip();
    var pat = ctx.createPattern(tile, 'repeat');
    ctx.save();
    ctx.translate(0, -(camY % 160));
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, W, viewH + 160);
    ctx.restore();

    /* walls */
    [true, false].forEach(function (isLeft) {
      ctx.beginPath();
      var y;
      if (isLeft) {
        ctx.moveTo(0, 0);
        for (y = 0; y <= viewH; y += 40) ctx.lineTo(leftWall(camY + y), y);
        ctx.lineTo(0, viewH);
      } else {
        ctx.moveTo(W, 0);
        for (y = 0; y <= viewH; y += 40) ctx.lineTo(rightWall(camY + y), y);
        ctx.lineTo(W, viewH);
      }
      ctx.closePath();
      ctx.fillStyle = p.wall; ctx.fill();
      ctx.strokeStyle = p.wallEdge; ctx.lineWidth = 4; ctx.stroke();
      // facets
      ctx.strokeStyle = p.wallDark; ctx.lineWidth = 2;
      var rng = mulberry32(isLeft ? 7 : 13);
      for (var i = 0; i < 26; i++) {
        var fy = ((rng() * 900 + Math.floor(camY / 900) * 0) % 900);
        var wy = camY + fy;
        var edge = isLeft ? leftWall(wy) : rightWall(wy);
        var fx = isLeft ? edge - 12 - rng() * 40 : edge + 12 + rng() * 40;
        ctx.beginPath();
        ctx.moveTo(fx, fy - (camY % 900) + (fy < (camY % 900) ? 900 : 0));
        ctx.lineTo(fx + (rng() - 0.5) * 30, fy - (camY % 900) + (fy < (camY % 900) ? 900 : 0) + 26);
        ctx.stroke();
      }
    });

    drawTimber(p, camY);

    /* lift */
    var liftY = G.len - 150 - camY;
    if (liftY > -160 && liftY < viewH + 80) {
      var glow = ctx.createRadialGradient(320, liftY + 30, 10, 320, liftY + 30, 190);
      glow.addColorStop(0, 'rgba(255,209,102,.5)'); glow.addColorStop(1, 'rgba(255,209,102,0)');
      ctx.fillStyle = glow; ctx.fillRect(110, liftY - 160, 420, 380);
      ctx.fillStyle = '#241a3d';
      ctx.fillRect(212, liftY - 66, 14, 130); ctx.fillRect(414, liftY - 66, 14, 130);
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(206, liftY + 52, 228, 16);
      for (var si = 0; si < 6; si++) {
        ctx.fillStyle = si % 2 ? '#241a3d' : '#ffd166';
        ctx.beginPath();
        ctx.moveTo(212 + si * 38, liftY + 68); ctx.lineTo(231 + si * 38, liftY + 52);
        ctx.lineTo(250 + si * 38, liftY + 52); ctx.lineTo(231 + si * 38, liftY + 68);
        ctx.fill();
      }
      ctx.fillStyle = '#fff';
      ctx.font = '900 26px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('▼ LIFT ▼', 320, liftY - 78);
      ctx.beginPath();
      ctx.moveTo(320, liftY + 34); ctx.lineTo(300, liftY + 8); ctx.lineTo(340, liftY + 8);
      ctx.closePath(); ctx.fillStyle = '#ffd166'; ctx.fill();
    }

    /* rocks */
    G.rocks.forEach(function (r) {
      var y = r.y - camY;
      if (y < -90 || y > viewH + 90) return;
      ctx.beginPath();
      for (var i = 0; i < 9; i++) {
        var a = i / 9 * TAU;
        var rr = r.r * (0.82 + 0.18 * Math.sin(r.seed * 7 + i * 2.3));
        var x = r.x + Math.cos(a) * rr, yy = y + Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
      }
      ctx.closePath();
      ctx.fillStyle = p.wall; ctx.fill();
      ctx.strokeStyle = p.wallEdge; ctx.lineWidth = 3; ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(r.x - r.r * 0.4, y - r.r * 0.2);
      ctx.lineTo(r.x, y + r.r * 0.15); ctx.lineTo(r.x + r.r * 0.42, y - r.r * 0.3);
      ctx.strokeStyle = p.wallDark; ctx.lineWidth = 2.4; ctx.stroke();
    });

    /* pickups */
    G.pickups.forEach(function (pk) {
      var y = pk.y - camY;
      if (y < -50 || y > viewH + 50) return;
      var bob = reduced ? 0 : Math.sin(pk.t * 3.4) * 3;
      if (pk.type === 'crystal') {
        ctx.save(); ctx.translate(pk.x, y + bob);
        ctx.beginPath();
        ctx.moveTo(0, -15); ctx.lineTo(10, 0); ctx.lineTo(0, 15); ctx.lineTo(-10, 0); ctx.closePath();
        ctx.fillStyle = '#39c2d7'; ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.2; ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, -7); ctx.lineTo(5, 0); ctx.lineTo(0, 7); ctx.lineTo(-5, 0); ctx.closePath();
        ctx.fillStyle = '#d8f6fb'; ctx.fill();
        ctx.restore();
      } else if (pk.type === 'medkit') {
        ctx.save(); ctx.translate(pk.x, y + bob);
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.roundRect(-16, -16, 32, 32, 8); ctx.fill();
        ctx.strokeStyle = '#e5484d'; ctx.lineWidth = 2.6; ctx.stroke();
        ctx.fillStyle = '#e5484d';
        ctx.fillRect(-4, -11, 8, 22); ctx.fillRect(-11, -4, 22, 8);
        ctx.restore();
      } else {
        ctx.save(); ctx.translate(pk.x, y + bob);
        ctx.fillStyle = '#8a5a33';
        ctx.beginPath(); ctx.roundRect(-17, -14, 34, 28, 5); ctx.fill();
        ctx.strokeStyle = '#5d3c20'; ctx.lineWidth = 2.6; ctx.stroke();
        circle(0, 2, 9, '#241a3d');
        ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(3, -6); ctx.quadraticCurveTo(10, -14, 14, -11); ctx.stroke();
        circle(15, -11, 3, '#ffd166');
        ctx.restore();
      }
    });

    G.enemies.forEach(function (e) { drawEnemy(e, camY); });

    /* orbs + bullets */
    G.orbs.forEach(function (o) {
      var y = o.y - camY;
      circle(o.x, y, 10, 'rgba(255,95,162,.35)');
      circle(o.x, y, 7, '#ff5fa2', '#fff', 2);
      circle(o.x, y, 2.6, '#fff');
    });
    ctx.lineCap = 'round';
    G.bullets.forEach(function (b) {
      var y = b.y - camY;
      ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 4.4;
      ctx.beginPath();
      ctx.moveTo(b.x - b.vx * 0.016, y - b.vy * 0.016);
      ctx.lineTo(b.x, y); ctx.stroke();
      circle(b.x, y, 2.6, '#fff');
    });
    G.bombsFlying.forEach(function (fb) {
      var f = clamp(fb.t / fb.dur, 0, 1);
      var lift = Math.sin(f * Math.PI) * 46;
      ctx.strokeStyle = 'rgba(255,209,102,.8)'; ctx.lineWidth = 2.4;
      ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.arc(fb.tx, fb.ty - camY, 30, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      circle(fb.x, fb.y - camY + 8, 8 - f * 2, 'rgba(0,0,0,.3)');
      circle(fb.x, fb.y - camY - lift, 11, '#241a3d', '#ffd166', 2.4);
      circle(fb.x + 8, fb.y - camY - lift - 10, 3.4, '#ffd166');
    });

    drawPlayer(camY);

    /* particles, rings, floaters */
    G.particles.forEach(function (pt) {
      ctx.globalAlpha = clamp(1 - pt.t / pt.life, 0, 1);
      circle(pt.x, pt.y - camY, pt.r, pt.color);
    });
    ctx.globalAlpha = 1;
    G.rings.forEach(function (r) {
      ctx.globalAlpha = clamp(1 - r.t / 0.42, 0, 1) * 0.85;
      ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(r.x, r.y - camY, r.r, 0, TAU); ctx.stroke();
    });
    ctx.globalAlpha = 1;
    ctx.font = '800 17px system-ui, sans-serif'; ctx.textAlign = 'center';
    G.floaters.forEach(function (f) {
      ctx.globalAlpha = clamp(1 - f.t / 0.95, 0, 1);
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = 'rgba(36,26,61,.8)'; ctx.lineWidth = 3.4;
      ctx.strokeText(f.text, f.x, f.y - camY);
      ctx.fillText(f.text, f.x, f.y - camY);
    });
    ctx.globalAlpha = 1;

    /* lantern darkness */
    var px = P.x, py = P.y - camY;
    var grad = ctx.createRadialGradient(px, py, 120, px, py, 460);
    grad.addColorStop(0, 'rgba(10,6,24,0)');
    grad.addColorStop(1, 'rgba(10,6,24,' + p.dark + ')');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, viewH);

    /* collapse front */
    drawFront(p, camY);

    /* aim reticle */
    if (input.mouseSeen && G.screen === 'playing' && !document.body.classList.contains('touch')) {
      ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(input.mouseX, input.mouseY, 11, 0, TAU); ctx.stroke();
      circle(input.mouseX, input.mouseY, 2, '#ffd166');
    }
    ctx.restore();
  }

  function drawFront(p, camY) {
    var rng = mulberry32(99 + Math.floor(camY / 26));
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(W, 0);
    for (var x = W; x >= 0; x -= 32) {
      ctx.lineTo(x, FRONT - 8 + rng() * 20);
    }
    ctx.closePath();
    ctx.fillStyle = p.rubble; ctx.fill();
    ctx.fillStyle = p.rubble2;
    for (var i = 0; i < 22; i++) {
      var rx = rng() * W, ry = rng() * (FRONT - 6);
      ctx.beginPath();
      ctx.moveTo(rx, ry); ctx.lineTo(rx + 16 + rng() * 22, ry + 4); ctx.lineTo(rx + 8, ry + 13 + rng() * 10);
      ctx.closePath(); ctx.fill();
    }
    // hazard stripes along the lethal edge
    for (var sx = -20; sx < W + 20; sx += 36) {
      ctx.fillStyle = ((sx / 36) % 2 === 0) ? '#ffd166' : '#241a3d';
      ctx.beginPath();
      ctx.moveTo(sx, FRONT + 8); ctx.lineTo(sx + 18, FRONT - 4);
      ctx.lineTo(sx + 36, FRONT - 4); ctx.lineTo(sx + 18, FRONT + 8);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#fff';
    var pulse = reduced ? 0 : Math.sin(G.time * 6) * 3;
    [150, 320, 490].forEach(function (cx) {
      ctx.beginPath();
      ctx.moveTo(cx, FRONT + 30 + pulse);
      ctx.lineTo(cx - 15, FRONT + 12 + pulse);
      ctx.lineTo(cx + 15, FRONT + 12 + pulse);
      ctx.closePath(); ctx.fill();
    });
  }

  function drawEnemy(e, camY) {
    var y = e.y - camY;
    if (y < -80 || y > viewH + 80) return;
    var flash = e.flash > 0;
    ctx.save();
    ctx.translate(e.x, y);
    if (e.type === 'shardling') {
      var wob = reduced ? 0 : Math.sin(e.t * 16 + e.seed) * 0.14;
      ctx.rotate(wob);
      ctx.strokeStyle = '#7a4fc9'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
      var lp = reduced ? 0 : Math.sin(e.t * 22 + e.seed) * 5;
      ctx.beginPath();
      ctx.moveTo(-8, 10); ctx.lineTo(-14, 20 + lp);
      ctx.moveTo(8, 10); ctx.lineTo(14, 20 - lp);
      ctx.moveTo(-12, 0); ctx.lineTo(-21, 6 - lp);
      ctx.moveTo(12, 0); ctx.lineTo(21, 6 + lp);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -19); ctx.lineTo(14, 0); ctx.lineTo(0, 19); ctx.lineTo(-14, 0); ctx.closePath();
      ctx.fillStyle = flash ? '#fff' : '#a06ee8'; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.2; ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -10); ctx.lineTo(7, 0); ctx.lineTo(0, 10); ctx.lineTo(-7, 0); ctx.closePath();
      ctx.fillStyle = flash ? '#a06ee8' : '#e4d4ff'; ctx.fill();
      circle(0, 0, 3.2, '#241a3d');
    } else if (e.type === 'spitter') {
      var ang = Math.atan2(P.y - e.y, P.x - e.x);
      var tele = e.cd < 0.45 && Math.sqrt(dist2(e.x, e.y, P.x, P.y)) < 440;
      ctx.save(); ctx.rotate(ang);
      ctx.fillStyle = '#8f2b31';
      ctx.beginPath(); ctx.roundRect(8, -7, 26, 14, 6); ctx.fill();
      if (tele) circle(36, 0, 6 + Math.sin(G.time * 26) * 1.6, '#ff5fa2', '#fff', 2);
      ctx.restore();
      circle(0, 0, 20, flash ? '#fff' : '#e5484d', '#ffb3ab', 3);
      circle(0, 0, 12, 'none', 'rgba(255,255,255,.55)', 2.4);
      circle(4, -5, 4.4, '#fff');
      circle(5.4, -5, 2, '#241a3d');
    } else if (e.type === 'burrower') {
      if (e.state === 'hidden' || e.state === 'telegraph') {
        var shake = e.state === 'telegraph' && !reduced ? (Math.random() - 0.5) * 5 : 0;
        ctx.translate(shake, 0);
        ctx.strokeStyle = '#5d3c20'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-24, 6); ctx.lineTo(-8, 0); ctx.lineTo(2, 8); ctx.lineTo(16, 0); ctx.lineTo(26, 7);
        ctx.moveTo(-14, 12); ctx.lineTo(-2, 4); ctx.lineTo(12, 13);
        ctx.stroke();
        ctx.strokeStyle = '#e5484d'; ctx.lineWidth = 4.4;
        var s = e.state === 'telegraph' ? 13 + Math.sin(G.time * 24) * 2.4 : 11;
        ctx.beginPath();
        ctx.moveTo(-s, -s - 8); ctx.lineTo(s, s - 8);
        ctx.moveTo(s, -s - 8); ctx.lineTo(-s, s - 8);
        ctx.stroke();
      } else {
        var bang = Math.atan2(e.vy, e.vx);
        ctx.rotate(bang);
        ctx.fillStyle = flash ? '#fff' : '#ffb020';
        ctx.beginPath(); ctx.roundRect(-16, -15, 32, 30, 7); ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.4; ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(16, -9); ctx.lineTo(34, 0); ctx.lineTo(16, 9); ctx.closePath();
        ctx.fillStyle = '#8a5a33'; ctx.fill();
        ctx.strokeStyle = '#5d3c20'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(21, -6); ctx.lineTo(25, 5); ctx.moveTo(26, -4); ctx.lineTo(29, 3); ctx.stroke();
        circle(-4, -6, 4, '#fff'); circle(-3, -6, 1.9, '#241a3d');
        ctx.fillStyle = 'rgba(36,26,61,.75)';
        ctx.fillRect(-13, 4, 18, 5);
      }
    } else if (e.type === 'nest') {
      ctx.beginPath();
      ctx.ellipse(0, 12, 40, 24, 0, Math.PI, 0);
      ctx.closePath();
      ctx.fillStyle = flash ? '#fff' : '#7a4fc9'; ctx.fill();
      ctx.strokeStyle = '#e4d4ff'; ctx.lineWidth = 2.6; ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, 10, 40, 10, 0, 0, TAU);
      ctx.fillStyle = 'rgba(36,26,61,.35)'; ctx.fill();
      circle(0, -2, 13, '#140d24', '#e4d4ff', 2.4);
      circle(-24, 2, 5, '#e4d4ff'); circle(24, 4, 5, '#e4d4ff'); circle(-13, -12, 4.4, '#e4d4ff');
      if (e.spawns >= 8) {
        ctx.strokeStyle = '#241a3d'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(-20, -18); ctx.lineTo(-6, -4); ctx.lineTo(-14, 8); ctx.stroke();
      }
    } else if (e.type === 'mine') {
      ctx.strokeStyle = '#241a3d'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      for (var i = 0; i < 8; i++) {
        var a = i / 8 * TAU + e.seed;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 10, Math.sin(a) * 10);
        ctx.lineTo(Math.cos(a) * 19, Math.sin(a) * 19);
        ctx.stroke();
      }
      circle(0, 0, 13, flash ? '#fff' : '#3a2c5c', '#fff', 2.2);
      var blink = e.state === 'armed' || Math.sin(G.time * 7 + e.seed * 5) > 0.25;
      ctx.strokeStyle = blink ? '#e5484d' : '#8f2b31'; ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-6, -6); ctx.lineTo(6, 6); ctx.moveTo(6, -6); ctx.lineTo(-6, 6);
      ctx.stroke();
    }
    ctx.restore();
    if ((e.type === 'nest' || e.type === 'spitter' || e.type === 'burrower') && e.hp < e.maxhp && e.state !== 'hidden') {
      var w = 44;
      ctx.fillStyle = 'rgba(20,13,36,.65)';
      ctx.fillRect(e.x - w / 2, y - e.r - 16, w, 6);
      ctx.fillStyle = '#7ee787';
      ctx.fillRect(e.x - w / 2 + 1, y - e.r - 15, (w - 2) * clamp(e.hp / e.maxhp, 0, 1), 4);
    }
  }

  function drawPlayer(camY) {
    var y = P.y - camY;
    if (P.invuln > 0 && Math.sin(G.time * 26) > 0.35 && G.screen === 'playing') ctx.globalAlpha = 0.45;
    ctx.save();
    ctx.translate(P.x, y);
    // lantern glow
    var g = ctx.createRadialGradient(0, 0, 4, 0, 0, 86);
    g.addColorStop(0, 'rgba(255,209,102,.5)'); g.addColorStop(1, 'rgba(255,209,102,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, 86, 0, TAU); ctx.fill();
    // scarf trailing opposite movement
    var back = P.moveAng + Math.PI;
    ctx.save(); ctx.rotate(back);
    ctx.beginPath();
    ctx.moveTo(10, -6);
    ctx.quadraticCurveTo(30, -10 + Math.sin(G.time * 9) * 4, 42, 2);
    ctx.quadraticCurveTo(28, 8, 10, 7);
    ctx.closePath();
    ctx.fillStyle = '#ff7a66'; ctx.fill();
    ctx.restore();
    // gun
    ctx.save(); ctx.rotate(P.aim);
    ctx.fillStyle = '#241a3d';
    ctx.beginPath(); ctx.roundRect(10, -5, 26, 10, 4); ctx.fill();
    ctx.fillStyle = '#ffd166'; ctx.fillRect(30, -3, 6, 6);
    ctx.restore();
    // body
    circle(0, 0, 17, '#2e9f8a', '#fff', 3);
    circle(0, 0, 11, '#35bfa3');
    // lantern on top
    ctx.beginPath();
    ctx.moveTo(-4, -16); ctx.lineTo(0, -27); ctx.lineTo(5, -16); ctx.closePath();
    ctx.fillStyle = '#ffd166'; ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.8; ctx.stroke();
    // eye towards aim
    var ex = Math.cos(P.aim) * 5, ey = Math.sin(P.aim) * 5;
    circle(ex, ey - 2, 5.4, '#fff');
    circle(ex + Math.cos(P.aim) * 2, ey - 2 + Math.sin(P.aim) * 2, 2.5, '#241a3d');
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  /* ---------- HUD / start screen ---------- */
  var hudCache = '';
  function updateHud() {
    var hearts = '';
    for (var i = 0; i < modeCfg().hearts; i++) hearts += i < G.hearts ? '♥' : '♡';
    var key = [G.mode, G.level, G.loop, G.score, hearts, G.lives, G.bombs].join('|');
    if (key === hudCache) return;
    hudCache = key;
    $('hud-mode-name').textContent = modeCfg().label + (modeCfg().mul > 1 ? ' ×' + modeCfg().mul : '');
    $('hud-mode-sub').textContent = 'Shaft ' + G.level + '/5' + (G.loop ? ' +' + G.loop : '') + ' · ' + SHAFT_NAMES[G.level - 1];
    $('stat-score').textContent = G.score;
    $('stat-hearts').textContent = hearts;
    $('stat-lives').textContent = G.lives;
    $('stat-bombs').textContent = G.bombs;
  }
  function refreshStart() {
    var seg = document.querySelectorAll('.pp-seg button');
    seg.forEach(function (btn) {
      var on = btn.getAttribute('data-mode') === G.mode;
      btn.classList.toggle('selected', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var prog = store.get('progress', null);
    var cont = $('btn-continue');
    if (prog && MODES[prog.mode]) {
      cont.classList.remove('hidden');
      cont.textContent = 'Continue — shaft ' + prog.level + ', ' + prog.score + ' pts (' + MODES[prog.mode].label + ')';
    } else cont.classList.add('hidden');
    var parts = [];
    ['gentle', 'classic', 'heroic'].forEach(function (m) {
      var best = store.get('best-' + m, 0);
      if (best) parts.push(MODES[m].label + ' best ' + best);
    });
    $('record').textContent = parts.length ? parts.join(' · ') : 'No escapes yet — the lift is waiting.';
  }
  function syncSoundBtn() {
    var b = $('btn-sound');
    b.classList.toggle('muted', audio.muted);
    b.setAttribute('aria-pressed', audio.muted ? 'false' : 'true');
    b.setAttribute('aria-label', audio.muted ? 'Sound off' : 'Sound on');
  }
  function toggleMute() {
    audio.muted = !audio.muted;
    store.set('muted', audio.muted);
    if (audio.master) audio.master.gain.value = audio.muted ? 0 : 0.5;
    syncSoundBtn();
  }

  /* ---------- input ---------- */
  function canvasPos(ev) {
    var r = canvas.getBoundingClientRect();
    return { x: (ev.clientX - r.left - offX) / scale, y: (ev.clientY - r.top - offY) / scale };
  }
  canvas.addEventListener('pointermove', function (ev) {
    if (ev.pointerType === 'touch') return;
    var pos = canvasPos(ev);
    input.mouseX = pos.x; input.mouseY = pos.y; input.mouseSeen = true;
  });
  canvas.addEventListener('pointerdown', function (ev) {
    audioInit();
    if (ev.pointerType === 'touch') { document.body.classList.add('touch'); return; }
    var pos = canvasPos(ev);
    input.mouseX = pos.x; input.mouseY = pos.y; input.mouseSeen = true;
    if (ev.button === 2) throwBomb(pos.x, pos.y + G.camY);
    else if (ev.button === 0) input.mouseDown = true;
  });
  window.addEventListener('pointerup', function (ev) { if (ev.button === 0) input.mouseDown = false; });
  canvas.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });

  /* floating twin sticks: the stick appears where the thumb lands in its
     half of the screen (ghost at rest in the corner), poco invasivi */
  function bindStick(zoneSel, id, key) {
    var zone = document.querySelector(zoneSel), el = $(id), knob = el.querySelector('.stick-knob'), pid = null, cx = 0, cy = 0;
    function place(x, y) {
      var r = el.offsetWidth / 2;
      cx = clamp(x, r + 6, window.innerWidth - r - 6);
      cy = clamp(y, r + 6, window.innerHeight - r - 26);
      el.style.left = cx + 'px'; el.style.top = cy + 'px';
      el.style.right = 'auto'; el.style.bottom = 'auto';
      el.classList.add('floating');
    }
    function setVec(ev) {
      var dx = ev.clientX - cx, dy = ev.clientY - cy;
      var d = Math.sqrt(dx * dx + dy * dy), max = el.offsetWidth / 2 - 8;
      if (d > max) { dx = dx / d * max; dy = dy / d * max; d = max; }
      knob.style.transform = 'translate(calc(-50% + ' + dx + 'px), calc(-50% + ' + dy + 'px))';
      var mag = d / max;
      input[key] = mag > 0.18 ? { x: dx / max, y: dy / max } : null;
      if (key === 'stickAim' && mag <= 0.35) input[key] = null;
    }
    zone.addEventListener('pointerdown', function (ev) {
      if (pid !== null || G.screen !== 'playing') return;
      audioInit(); document.body.classList.add('touch');
      pid = ev.pointerId; try { zone.setPointerCapture(pid); } catch (err) { /* synthetic pointer */ }
      place(ev.clientX, ev.clientY); el.classList.add('active'); setVec(ev); ev.preventDefault();
    });
    zone.addEventListener('pointermove', function (ev) { if (ev.pointerId === pid) setVec(ev); });
    function end(ev) {
      if (ev.pointerId !== pid) return;
      pid = null; input[key] = null;
      knob.style.transform = 'translate(-50%,-50%)';
      el.classList.remove('active', 'floating');
      el.style.left = el.style.top = el.style.right = el.style.bottom = '';
    }
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
  }
  bindStick('.tc-zone-move', 'stick-move', 'stickMove');
  bindStick('.tc-zone-aim', 'stick-aim', 'stickAim');
  $('btn-bomb').addEventListener('pointerdown', function (ev) {
    ev.preventDefault(); audioInit();
    $('btn-bomb').classList.add('on');
    var aim = aimPoint();
    throwBomb(aim.x, aim.y);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (t) {
    $('btn-bomb').addEventListener(t, function () { $('btn-bomb').classList.remove('on'); });
  });

  window.addEventListener('keydown', function (ev) {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].indexOf(ev.code) >= 0 &&
        G.screen === 'playing') ev.preventDefault();
    input.keys[ev.code] = true;
    audioInit();
    if (ev.repeat) return;
    if (ev.code === 'KeyM') toggleMute();
    if ((ev.code === 'Escape' || ev.code === 'KeyP')) {
      if (ev.code === 'Escape' && fsElement()) return; // Esc leaves fullscreen, no pause
      if (G.screen === 'playing') pauseGame();
      else if (G.screen === 'panel' && G.panelKind === 'pause') resumeGame();
    }
    if (G.screen === 'playing' && (ev.code === 'KeyE' || ev.code === 'ShiftLeft' || ev.code === 'ShiftRight' || ev.code === 'KeyB')) {
      var aim = aimPoint();
      throwBomb(aim.x, aim.y);
    }
  });
  window.addEventListener('keyup', function (ev) { input.keys[ev.code] = false; });
  window.addEventListener('blur', function () {
    input.keys = {}; input.mouseDown = false;
    if (G.screen === 'playing') pauseGame();
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && G.screen === 'playing') pauseGame();
  });

  function resumeGame() {
    $('overlay').classList.add('hidden');
    G.screen = 'playing';
  }
  $('btn-pause').addEventListener('click', function () { audioInit(); pauseGame(); });
  $('btn-sound').addEventListener('click', function () { audioInit(); toggleMute(); });
  document.querySelectorAll('.pp-seg button').forEach(function (btn) {
    btn.addEventListener('click', function () {
      G.mode = btn.getAttribute('data-mode');
      store.set('mode', G.mode);
      refreshStart();
    });
  });
  $('btn-play').addEventListener('click', function () { audioInit(); startRun(G.mode); });
  $('btn-continue').addEventListener('click', function () {
    audioInit();
    var prog = store.get('progress', null);
    if (!prog) return;
    G.mode = prog.mode; G.level = prog.level; G.loop = prog.loop || 0;
    G.score = prog.score; G.lives = prog.lives; G.hearts = prog.hearts; G.bombs = prog.bombs;
    G.kills = 0; G.crystals = 0;
    startLevel();
  });
  $('ov-primary').addEventListener('click', function () {
    audioInit();
    if (G.panelKind === 'pause') resumeGame();
    else if (G.panelKind === 'clear') startLevel();
    else if (G.panelKind === 'victory') { G.loop++; G.level = 1; G.lives = modeCfg().lives; G.hearts = modeCfg().hearts; startLevel(); }
    else if (G.panelKind === 'over') startRun(G.mode);
  });
  $('ov-secondary').addEventListener('click', function () {
    audioInit();
    if (G.panelKind === 'pause') { G.hearts = modeCfg().hearts; startLevel(); }
    else if (G.panelKind === 'victory') startRun(G.mode);
  });
  $('ov-tertiary').addEventListener('click', function () { toMenu(); });

  /* ---------- fullscreen: red button in-game, also in the menu ----------
     iPhone Safari has no element fullscreen: button hidden. If the request
     is refused (iframe without allowfullscreen) it hides itself. */
  var btnFs = $('btn-fullscreen');
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function () {
    audioInit();
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
    btnFs.blur();
  });

  /* ---------- sizing + loop ---------- */
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = window.innerWidth, h = window.innerHeight;
    if (!w || !h) return;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    /* the shaft lives below the HUD signs; rock and timber fill the rest */
    var sb = $('scoreboard');
    var hudTop = (G.screen !== 'start' && sb && !sb.classList.contains('hidden'))
      ? sb.getBoundingClientRect().bottom + 10
      : (w <= 640 ? 158 : h <= 520 ? 92 : 112);
    var availH = Math.max(200, h - hudTop);
    viewH = clamp(W * availH / w, 480, 1080);
    viewW = W;
    scale = Math.min(w / viewW, availH / viewH);
    offX = (w - viewW * scale) / 2;
    offY = hudTop + (availH - viewH * scale) / 2;
  }
  window.addEventListener('resize', resize);
  window.addEventListener('pewplay-theme', function () { tile = null; });

  var lastT = 0;
  function frame(t) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.05, lastT ? (t - lastT) / 1000 : 0.016);
    lastT = t;
    if (G.screen === 'playing' && !G.frozen) {
      var steps = Math.max(1, Math.ceil(dt / (1 / 60)));
      for (var i = 0; i < steps; i++) {
        if (G.screen !== 'playing') break;
        update(dt / steps);
      }
      updateHud();
    }
    if (G.screen !== 'start') draw();
  }

  /* ---------- test / screenshot hooks ---------- */
  function arrange(kind) {
    startRun('classic');
    if (kind === 'nest') { G.level = 3; genLevel(3, 0); }
    G.frozen = true;
    G.screen = 'playing';
    $('banner').classList.remove('show');
    $('overlay').classList.add('hidden');
    P.x = 300; P.y = 620; P.aim = -0.5; P.invuln = 0;
    G.camY = 240; G.autoY = 240;
    G.enemies = G.enemies.filter(function (e) { return e.y > 1500; });
    G.pickups = G.pickups.filter(function (pk) { return pk.y > 1500; });
    function add(type, x, y, state) {
      var hp = { shardling: 2, spitter: 6, burrower: 4, nest: 22, mine: 1 }[type];
      G.enemies.push({ type: type, x: x, y: y, vx: 0, vy: 0, hp: hp, maxhp: hp,
        r: { shardling: 15, spitter: 20, burrower: 17, nest: 30, mine: 14 }[type],
        t: 1.3, state: state || 'idle', cd: 2, spawns: 0, flash: 0, seed: 3 });
    }
    if (kind === 'lift') {
      P.y = G.len - 430; P.x = 290; P.aim = 0.7;
      G.camY = G.len - 430 - viewH * 0.52; G.autoY = G.camY;
      add('shardling', 430, G.len - 560);
      add('shardling', 470, G.len - 500);
      add('spitter', 150, G.len - 640);
      G.pickups = G.pickups.filter(function (pk) { return pk.y < G.len - 900; });
      for (var ci = 0; ci < 5; ci++) G.pickups.push({ type: 'crystal', x: 360 + ci * 30, y: G.len - 330 + Math.sin(ci) * 12, t: ci });
      G.pickups.push({ type: 'medkit', x: 180, y: G.len - 300, t: 0 });
      G.bullets.push({ x: 380, y: G.len - 470, vx: 500, vy: -260, t: 0 });
    } else if (kind === 'nest') {
      add('nest', 430, 520);
      add('shardling', 380, 600); add('shardling', 480, 640); add('shardling', 430, 700);
      add('burrower', 170, 760, 'hidden');
      add('mine', 520, 800);
      add('spitter', 140, 470);
      G.bombsFlying.push({ x: 360, y: 560, sx: 300, sy: 620, tx: 430, ty: 520, t: 0.3, dur: 0.55 });
      G.bullets.push({ x: 340, y: 600, vx: 560, vy: -180, t: 0 });
      G.orbs.push({ x: 210, y: 540, vx: 150, vy: 120, t: 0 });
    } else {
      add('shardling', 450, 520); add('shardling', 500, 610); add('shardling', 420, 700);
      add('spitter', 150, 500);
      add('burrower', 480, 820, 'hidden');
      add('mine', 180, 840);
      G.bullets.push({ x: 360, y: 590, vx: 580, vy: -220, t: 0 });
      G.bullets.push({ x: 390, y: 575, vx: 580, vy: -220, t: 0 });
      G.orbs.push({ x: 220, y: 560, vx: 160, vy: 110, t: 0 });
      for (var cj = 0; cj < 5; cj++) G.pickups.push({ type: 'crystal', x: 170 + cj * 30, y: 700 + Math.sin(cj * 1.2) * 16, t: cj });
    }
    G.score = 1230; G.hearts = 3; G.bombs = 2; G.lives = 3;
    updateHud();
    resize(); draw();
  }
  window.FallBackHero = {
    arrange: arrange,
    start: startRun,
    state: function () {
      return { screen: G.screen, mode: G.mode, level: G.level, loop: G.loop, score: G.score,
               lives: G.lives, hearts: G.hearts, bombs: G.bombs, camY: Math.round(G.camY),
               len: G.len, px: Math.round(P.x), py: Math.round(P.y),
               enemies: G.enemies.length, kills: G.kills, crystals: G.crystals,
               panel: G.panelKind };
    },
    debug: {
      setPlayer: function (x, y) { P.x = x; P.y = y; },
      setCam: function (y) { G.camY = y; G.autoY = y; },
      hurt: function () { P.invuln = 0; hurtPlayer('test'); },
      bomb: function (x, y) { throwBomb(x, y); },
      unfreeze: function () { G.frozen = false; },
      enemies: function () { return G.enemies.map(function (e) { return e.type + '@' + Math.round(e.x) + ',' + Math.round(e.y) + ' hp' + Math.ceil(e.hp); }); }
    }
  };

  /* ---------- init ---------- */
  if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
  genLevel(1, 0);
  refreshStart();
  syncSoundBtn();
  resize();
  requestAnimationFrame(frame);
})();
