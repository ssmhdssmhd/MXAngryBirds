/*!
 * MX Angry Birds · game.js
 * 游戏主循环、输入、渲染与关卡流程
 */
(function (global) {
  'use strict';

  var AB = global.AB;
  var U = AB.util;
  var Sfx = AB.Sfx;

  /* ---------------- 存档 ---------------- */
  var STORAGE_KEY = 'mxangrybirds.save.v1';

  function defaultSave() {
    return { unlocked: 1, stars: {}, best: {}, sound: true };
  }

  var save = (function loadSave() {
    try {
      var raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultSave();
      var d = JSON.parse(raw);
      return {
        unlocked: U.clamp(d.unlocked || 1, 1, AB.Levels.TOTAL),
        stars: d.stars || {},
        best: d.best || {},
        sound: d.sound !== false
      };
    } catch (e) {
      return defaultSave();
    }
  })();

  function persist() {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
    } catch (e) { /* 忽略隐私模式等异常 */ }
  }

  /* ---------------- DOM ---------------- */
  var canvas, ctx;
  var dom = {};
  var overlay;

  var W = 0;
  var H = 0;
  var dpr = 1;

  /* ---------------- 运行时状态 ---------------- */
  var view = { scale: 0.7, camX: 400, camY: -240, targetX: 400, targetY: -240 };
  var world = null;
  var level = null;
  var phase = 'idle';      // idle | aim | flying | settling | won | lost
  var pendingBird = null;
  var activeBird = null;
  var birdsLeft = 0;
  var dragging = false;
  var dragPos = { x: 0, y: 0 };
  var anchor = { x: 200, y: -230 };
  var maxPull = 120;
  var shotPower = 14.5;
  var score = 0;
  var pigsLeft = 0;
  var settleTimer = 0;
  var victoryTimer = 0;
  var birdIdleTimer = 0;
  var flightTimer = 0;
  var shakeTime = 0;
  var shakePower = 0;
  var paused = false;
  var particles = [];
  var floaters = [];
  var explosions = [];
  var aimCamX = 400;
  var running = false;
  var lastTime = 0;

  /* ---------------- 工具 ---------------- */
  function screenToWorld(sx, sy) {
    return {
      x: (sx - W * 0.5) / view.scale + view.camX,
      y: (sy - H * 0.62) / view.scale + view.camY
    };
  }

  function clampCam() {
    var viewW = W / view.scale;
    var minX = viewW * 0.5 - 120;
    var maxX = (level ? level.worldWidth : 2000) - viewW * 0.5 + 60;
    if (maxX < minX) maxX = minX;
    view.targetX = U.clamp(view.targetX, minX, maxX);
  }

  function addFloater(x, y, text, color) {
    floaters.push({ x: x, y: y, text: text, color: color || '#ffe14d', life: 1.1, max: 1.1 });
  }

  function spawnParticles(x, y, color, count, power) {
    for (var i = 0; i < count; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = U.rand(60, 320) * (power || 1);
      particles.push({
        x: x, y: y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 80,
        size: U.rand(2, 6),
        rot: Math.random() * Math.PI,
        vr: U.rand(-8, 8),
        color: color,
        life: U.rand(0.5, 1.1),
        max: 1.1
      });
    }
  }

  function addShake(power) {
    shakePower = Math.max(shakePower, power);
    shakeTime = Math.max(shakeTime, 0.35);
  }

  /* ---------------- 关卡控制 ---------------- */
  function startLevel(index) {
    level = AB.Levels.generate(index);
    world = new AB.World({ gravityY: 2100 });
    world.onImpact = onImpact;

    score = 0;
    pigsLeft = 0;
    particles.length = 0;
    floaters.length = 0;
    explosions.length = 0;
    pendingBird = null;
    activeBird = null;
    dragging = false;
    settleTimer = 0;
    victoryTimer = 0;
    birdIdleTimer = 0;
    flightTimer = 0;
    shakeTime = 0;
    shakePower = 0;
    paused = false;
    phase = 'aim';

    anchor = { x: level.slingshot.x, y: level.slingshot.y };

    // 地面
    world.add(new AB.Body({
      shape: 'box',
      x: level.worldWidth * 0.5,
      y: 260,
      w: level.worldWidth * 3,
      h: 520,
      isStatic: true,
      material: 'stone',
      friction: 0.85,
      restitution: 0.05,
      tag: 'ground'
    }));

    // 关卡物体
    level.bodies.forEach(function (spec) {
      var body = new AB.Body({
        shape: spec.shape,
        x: spec.x,
        y: spec.y,
        w: spec.w,
        h: spec.h,
        r: spec.r,
        material: spec.material,
        tag: spec.tag,
        isStatic: !!spec.isStatic
      });
      if (spec.tag === 'pig') {
        pigsLeft++;
        body.userData = { kind: 'pig' };
      } else if (spec.tag === 'tnt') {
        body.userData = { kind: 'tnt' };
      } else {
        body.userData = { kind: 'block' };
      }
      world.add(body);
    });

    birdsLeft = level.birds;

    // 相机初始位置：保证弹弓在屏幕左侧三分之一处
    var viewW = W / view.scale;
    aimCamX = anchor.x + viewW * 0.16;
    view.camX = view.targetX = aimCamX;
    view.camY = view.targetY = -250;

    spawnBird();
    updateHud();
    hideOverlay();
  }

  function spawnBird() {
    if (birdsLeft <= 0) {
      activeBird = null;
      pendingBird = null;
      phase = 'settling';
      settleTimer = 0;
      return;
    }
    birdsLeft--;
    pendingBird = new AB.Body({
      shape: 'circle',
      x: anchor.x,
      y: anchor.y,
      r: 17,
      material: 'bird',
      tag: 'bird'
    });
    pendingBird.userData = { kind: 'bird' };
    pendingBird.sleeping = true;
    dragPos.x = anchor.x;
    dragPos.y = anchor.y;
    activeBird = null;
    phase = 'aim';
    updateHud();
  }

  function launchBird() {
    if (!pendingBird) return;
    var dx = anchor.x - dragPos.x;
    var dy = anchor.y - dragPos.y;
    var pull = Math.sqrt(dx * dx + dy * dy);
    if (pull < 12) {
      dragPos.x = anchor.x;
      dragPos.y = anchor.y;
      return;
    }
    var bird = pendingBird;
    bird.sleeping = false;
    bird.x = dragPos.x;
    bird.y = dragPos.y;
    bird.vx = dx * shotPower;
    bird.vy = dy * shotPower;
    bird.av = dx * 0.02;
    world.add(bird);
    activeBird = bird;
    pendingBird = null;
    birdIdleTimer = 0;
    flightTimer = 0;
    phase = 'flying';
    Sfx.launch();
    updateHud();
  }

  /* ---------------- 伤害与破坏 ---------------- */
  function onImpact(a, b, impulse) {
    var power = impulse;

    if (power > 260) {
      var matA = a.material;
      var matB = b.material;
      var p = U.clamp(power / 1200, 0.25, 1.4);
      if (matA === 'ice' || matB === 'ice') Sfx.hitIce(p);
      else if (matA === 'stone' || matB === 'stone' || matA === 'metal' || matB === 'metal') Sfx.hitStone(p);
      else Sfx.hitWood(p);
    }

    if (power > 100) {
      damageBody(a, b, power);
      damageBody(b, a, power);
    }
  }

  function damageBody(target, other, impulse) {
    if (!target.alive || target.isStatic || target.tag === 'ground' || target.tag === 'bird') return;

    var kind = target.userData ? target.userData.kind : 'block';
    var dmg = 0;

    if (kind === 'pig') {
      if (impulse < 95) return;
      dmg = impulse * 0.36;
    } else if (kind === 'tnt') {
      if (impulse < 160) return;
      triggerExplosion(target);
      return;
    } else {
      if (impulse < 200) return;
      dmg = (impulse - 120) * 0.32;
    }

    if (dmg <= 0) return;
    target.hp -= dmg;

    if (target.hp <= 0) {
      destroyBody(target);
    } else if (kind === 'pig' && impulse > 200) {
      Sfx.pigHurt();
    }
  }

  function destroyBody(body) {
    if (!body.alive) return;
    body.alive = false;
    var kind = body.userData ? body.userData.kind : 'block';
    var color = body.mat.color;

    if (kind === 'pig') {
      pigsLeft = Math.max(0, pigsLeft - 1);
      score += 5000;
      addFloater(body.x, body.y - 20, '+5000', '#b6ff6b');
      spawnParticles(body.x, body.y, '#8fd64a', 16, 1.1);
      spawnParticles(body.x, body.y, '#d8ffb0', 8, 0.8);
      Sfx.pigPop();
      updateHud();
    } else if (kind === 'tnt') {
      triggerExplosion(body);
    } else {
      score += 500;
      addFloater(body.x, body.y, '+500', '#ffd95c');
      spawnParticles(body.x, body.y, color, 12, 0.9);
      if (body.tag === 'tower') { /* 塔块碎裂音已由撞击提供 */ }
      updateHud();
    }
  }

  function triggerExplosion(body) {
    if (!body.alive) return;
    body.alive = false;
    explosions.push({ x: body.x, y: body.y });
    score += 1000;
    addFloater(body.x, body.y - 30, '+1000 爆破!', '#ff9f43');
    spawnParticles(body.x, body.y, '#ffd166', 26, 1.8);
    spawnParticles(body.x, body.y, '#ff7043', 18, 1.5);
    addShake(26);
    Sfx.explode();
    updateHud();
  }

  function processExplosions() {
    if (!explosions.length) return;
    var list = explosions.slice();
    explosions.length = 0;
    var radius = 190;

    list.forEach(function (ex) {
      world.bodies.forEach(function (b) {
        if (!b.alive || b.isStatic) return;
        var dx = b.x - ex.x;
        var dy = b.y - ex.y;
        var d = Math.sqrt(dx * dx + dy * dy);
        if (d > radius) return;
        var f = 1 - d / radius;
        if (d < 0.001) { dx = 0; dy = -1; d = 1; }
        var nx = dx / d;
        var ny = dy / d;
        var force = 2400 * f;
        b.wake();
        b.vx += nx * force;
        b.vy += ny * force - 220 * f;
        b.av += U.rand(-6, 6) * f;
        b.clampSpeed();

        var kind = b.userData ? b.userData.kind : 'block';
        if (kind === 'pig') {
          b.hp -= 140 * f;
          if (b.hp <= 0) destroyBody(b);
        } else if (kind === 'tnt') {
          triggerExplosion(b);
        } else {
          b.hp -= 190 * f;
          if (b.hp <= 0) destroyBody(b);
        }
      });
    });
  }

  /* ---------------- 主更新 ---------------- */
  function update(dt) {
    if (!world) return;

    world.step(dt);
    processExplosions();

    // 移除死亡物体
    for (var i = world.bodies.length - 1; i >= 0; i--) {
      var b = world.bodies[i];
      if (!b.alive) world.bodies.splice(i, 1);
      else if (!b.isStatic && b.y > 900) world.bodies.splice(i, 1);
    }

    // 粒子
    for (i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.vy += 1400 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }

    // 飘字
    for (i = floaters.length - 1; i >= 0; i--) {
      var f = floaters[i];
      f.life -= dt;
      if (f.life <= 0) { floaters.splice(i, 1); continue; }
      f.y -= 42 * dt;
    }

    // 相机
    updateCamera(dt);

    // 屏幕震动
    if (shakeTime > 0) {
      shakeTime -= dt;
      shakePower *= 0.9;
      if (shakeTime <= 0) shakePower = 0;
    }

    // 阶段推进
    if (phase === 'flying') {
      updateFlying(dt);
    } else if (phase === 'settling') {
      settleTimer += dt;
      if (settleTimer > 0.7) {
        if (pigsLeft <= 0) endLevel(true);
        else if (birdsLeft > 0) spawnBird();
        else endLevel(false);
      }
    }

    // 胜利检测（猪可能在倒塌中陆续死亡）
    if (pigsLeft <= 0 && phase !== 'won' && phase !== 'lost') {
      victoryTimer += dt;
      if (victoryTimer > 0.85) endLevel(true);
    } else {
      victoryTimer = 0;
    }
  }

  function updateFlying(dt) {
    var bird = activeBird;
    if (!bird) return;

    // 保险：小鸟在废墟里卡住打转时，也要在数秒后进入结算阶段
    flightTimer += dt;
    if (flightTimer > 4) {
      activeBird = null;
      phase = 'settling';
      settleTimer = 0;
      return;
    }

    var outOfBounds = bird.x > level.worldWidth + 500 || bird.x < -600 || bird.y > 900;
    var speed = Math.sqrt(bird.vx * bird.vx + bird.vy * bird.vy);

    if (outOfBounds) {
      var idx = world.bodies.indexOf(bird);
      if (idx >= 0) world.bodies.splice(idx, 1);
      activeBird = null;
      phase = 'settling';
      settleTimer = 0;
      return;
    }

    if (speed < 30) birdIdleTimer += dt;
    else birdIdleTimer = 0;

    if (birdIdleTimer > 0.5) {
      activeBird = null;
      phase = 'settling';
      settleTimer = 0;
    }
  }

  function updateCamera(dt) {
    var viewW = W / view.scale;
    if (phase === 'flying' && activeBird) {
      view.targetX = activeBird.x + viewW * 0.12;
      view.targetY = U.clamp(activeBird.y - 60, -520, -140);
    } else if (phase === 'settling' || phase === 'aim') {
      // 小鸟结束后把镜头拉回弹弓区域，
      // 否则下一只小鸟会在镜头外就位，玩家看不到
      view.targetX = anchor.x + viewW * 0.16;
      view.targetY = -250;
    }
    clampCam();
    var k = 1 - Math.pow(0.0015, dt);
    view.camX += (view.targetX - view.camX) * k;
    view.camY += (view.targetY - view.camY) * k;
  }

  function endLevel(win) {
    if (phase === 'won' || phase === 'lost') return;
    phase = win ? 'won' : 'lost';

    if (win) {
      var bonus = birdsLeft * 10000;
      score += bonus;
      if (birdsLeft > 0) addFloater(anchor.x + 60, anchor.y - 40, '剩余小鸟 +' + bonus, '#ffe14d');
      Sfx.win();

      var stars = 1;
      if (score >= level.starScores[2]) stars = 3;
      else if (score >= level.starScores[1]) stars = 2;

      var prevStars = save.stars[level.index] || 0;
      save.stars[level.index] = Math.max(prevStars, stars);
      var prevBest = save.best[level.index] || 0;
      save.best[level.index] = Math.max(prevBest, Math.round(score));
      save.unlocked = Math.max(save.unlocked, Math.min(AB.Levels.TOTAL, level.index + 1));
      persist();
      updateHud();
      setTimeout(function () { showResult(true, stars); }, 500);
    } else {
      Sfx.lose();
      setTimeout(function () { showResult(false, 0); }, 400);
    }
  }

  /* ---------------- 输入 ---------------- */
  function onPointerDown(e) {
    Sfx.init();
    if (paused) return;
    if (phase !== 'aim' || !pendingBird) return;

    var rect = canvas.getBoundingClientRect();
    var sx = (e.clientX || (e.touches && e.touches[0].clientX)) - rect.left;
    var sy = (e.clientY || (e.touches && e.touches[0].clientY)) - rect.top;
    var wp = screenToWorld(sx, sy);
    var d = U.dist(wp.x, wp.y, anchor.x, anchor.y);

    if (d < maxPull * 1.9 || d < 140) {
      dragging = true;
      updateDrag(sx, sy);
      e.preventDefault();
    }
  }

  function onPointerMove(e) {
    if (!dragging) return;
    var rect = canvas.getBoundingClientRect();
    var sx = (e.clientX || (e.touches && e.touches[0].clientX)) - rect.left;
    var sy = (e.clientY || (e.touches && e.touches[0].clientY)) - rect.top;
    updateDrag(sx, sy);
    e.preventDefault();
  }

  function updateDrag(sx, sy) {
    var wp = screenToWorld(sx, sy);
    var dx = wp.x - anchor.x;
    var dy = wp.y - anchor.y;
    var d = Math.sqrt(dx * dx + dy * dy);
    if (d > maxPull) {
      dx = dx / d * maxPull;
      dy = dy / d * maxPull;
    }
    dragPos.x = anchor.x + dx;
    dragPos.y = anchor.y + dy;
  }

  function onPointerUp(e) {
    if (!dragging) return;
    dragging = false;
    launchBird();
    if (e && e.preventDefault) e.preventDefault();
  }

  /* ---------------- HUD / Overlay ---------------- */
  function updateHud() {
    if (dom.score) dom.score.textContent = U.formatScore(score);
    if (dom.levelLabel) {
      dom.levelLabel.textContent = level ? level.name : '';
    }
    if (dom.birdCount) {
      var total = birdsLeft + (pendingBird ? 1 : 0);
      var html = '';
      for (var i = 0; i < total; i++) html += '<i class="bird-dot"></i>';
      dom.birdCount.innerHTML = html;
    }
    if (dom.pigCount) {
      dom.pigCount.textContent = String(pigsLeft);
    }
  }

  function showOverlay(html) {
    overlay.innerHTML = html;
    overlay.classList.remove('hidden');
  }

  function hideOverlay() {
    overlay.classList.add('hidden');
    overlay.innerHTML = '';
  }

  function screenHome() {
    Sfx.click();
    var stars = 0;
    for (var k in save.stars) stars += save.stars[k];
    showOverlay(
      '<div class="panel">' +
        '<img class="logo" src="https://cdn.jsdelivr.net/gh/ssmhdssmhd/MXLOGO@main/web/web-logo.svg" alt="MX">' +
        '<h1>愤怒的小鸟</h1>' +
        '<p class="sub">100 关挑战 · 难度随关数递增</p>' +
        '<div class="stat-row">' +
          '<div class="stat"><b>' + (save.unlocked - 1) + '</b><span>已通关</span></div>' +
          '<div class="stat"><b>' + stars + '</b><span>获得星星</span></div>' +
        '</div>' +
        '<div class="btns">' +
          '<button class="btn primary" data-act="continue">' +
            (save.unlocked > 1 ? '继续第 ' + save.unlocked + ' 关' : '开始游戏') +
          '</button>' +
          '<button class="btn" data-act="levels">选择关卡</button>' +
          '<button class="btn ghost" data-act="sound">音效：' + (save.sound ? '开' : '关') + '</button>' +
        '</div>' +
        '<p class="tip">拖拽小鸟蓄力瞄准，松手发射。消灭场上全部绿猪即可过关。</p>' +
        '<p class="credit">Logo by <a href="https://github.com/ssmhdssmhd/MXLOGO" target="_blank" rel="noopener">MXLOGO</a></p>' +
      '</div>'
    );
  }

  function screenLevels() {
    Sfx.click();
    var cells = '';
    for (var i = 1; i <= AB.Levels.TOTAL; i++) {
      var unlocked = i <= save.unlocked;
      var stars = save.stars[i] || 0;
      var starHtml = '';
      for (var s = 0; s < 3; s++) {
        starHtml += '<em class="' + (s < stars ? 'on' : '') + '">★</em>';
      }
      cells += '<button class="lvl' + (unlocked ? '' : ' locked') + '" data-act="level" data-level="' + i + '"' +
        (unlocked ? '' : ' disabled') + '>' +
        '<span class="num">' + i + '</span>' +
        '<span class="stars">' + starHtml + '</span>' +
      '</button>';
    }
    showOverlay(
      '<div class="panel wide">' +
        '<h2>选择关卡</h2>' +
        '<p class="sub">共 ' + AB.Levels.TOTAL + ' 关 · 已解锁 ' + save.unlocked + ' 关</p>' +
        '<div class="level-grid">' + cells + '</div>' +
        '<div class="btns"><button class="btn ghost" data-act="home">返回</button></div>' +
      '</div>'
    );
  }

  function screenResult(win, stars) {
    var starHtml = '';
    for (var i = 0; i < 3; i++) {
      starHtml += '<span class="big-star' + (i < stars ? ' on' : '') + '" style="animation-delay:' + (i * 0.16) + 's">★</span>';
    }
    var hasNext = win && level.index < AB.Levels.TOTAL;
    showOverlay(
      '<div class="panel">' +
        '<h2 class="' + (win ? 'win' : 'lose') + '">' + (win ? '过关！' : '挑战失败') + '</h2>' +
        (win ? '<div class="star-row">' + starHtml + '</div>' : '<p class="sub">小鸟用完了，绿猪还在偷笑</p>') +
        '<div class="score-box">' +
          '<span>本关得分</span>' +
          '<b>' + U.formatScore(score) + '</b>' +
          '<span class="best">最佳 ' + U.formatScore(save.best[level.index] || score) + '</span>' +
        '</div>' +
        '<div class="btns">' +
          (hasNext ? '<button class="btn primary" data-act="next">下一关</button>' : '') +
          '<button class="btn" data-act="retry">重新挑战</button>' +
          '<button class="btn ghost" data-act="levels">选择关卡</button>' +
        '</div>' +
        (win && !hasNext ? '<p class="sub">恭喜通关全部 ' + AB.Levels.TOTAL + ' 关！</p>' : '') +
      '</div>'
    );
  }

  function screenPause() {
    Sfx.click();
    paused = true;
    showOverlay(
      '<div class="panel">' +
        '<h2>已暂停</h2>' +
        '<div class="btns">' +
          '<button class="btn primary" data-act="resume">继续游戏</button>' +
          '<button class="btn" data-act="retry">重新开始</button>' +
          '<button class="btn ghost" data-act="levels">选择关卡</button>' +
          '<button class="btn ghost" data-act="sound">音效：' + (save.sound ? '开' : '关') + '</button>' +
        '</div>' +
        '<p class="tip">当前关卡：' + (level ? level.name : '-') + '</p>' +
      '</div>'
    );
  }

  function showResult(win, stars) {
    screenResult(win, stars);
  }

  function handleOverlayClick(e) {
    var t = e.target.closest('[data-act]');
    if (!t) return;
    var act = t.getAttribute('data-act');

    if (act === 'continue') {
      hideOverlay();
      startLevel(save.unlocked);
    } else if (act === 'levels') {
      screenLevels();
    } else if (act === 'level') {
      var n = parseInt(t.getAttribute('data-level'), 10);
      hideOverlay();
      startLevel(n);
    } else if (act === 'home') {
      screenHome();
    } else if (act === 'next') {
      hideOverlay();
      startLevel(Math.min(AB.Levels.TOTAL, level.index + 1));
    } else if (act === 'retry') {
      hideOverlay();
      startLevel(level.index);
    } else if (act === 'resume') {
      paused = false;
      hideOverlay();
    } else if (act === 'pause') {
      screenPause();
    } else if (act === 'sound') {
      save.sound = Sfx.toggle();
      persist();
      if (save.sound) Sfx.init();
      var label = '音效：' + (save.sound ? '开' : '关');
      t.textContent = label;
    }
  }

  /* ---------------- 渲染 ---------------- */
  function draw() {
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    var theme = level ? level.theme : AB.Levels.themes[0];

    // 天空
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, theme.skyTop);
    g.addColorStop(1, theme.skyBottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // 远景山（视差）
    drawHills(theme);

    // 屏幕震动
    var sx = 0;
    var sy = 0;
    if (shakeTime > 0) {
      sx = U.rand(-1, 1) * shakePower;
      sy = U.rand(-1, 1) * shakePower;
    }

    ctx.save();
    ctx.translate(W * 0.5 + sx, H * 0.62 + sy);
    ctx.scale(view.scale, view.scale);
    ctx.translate(-view.camX, -view.camY);

    drawGround(theme);
    drawSlingshotBack();
    drawBodies();
    drawSlingshotFront();
    drawAimGuide();
    drawParticles();
    drawFloaters();

    ctx.restore();
  }

  function drawHills(theme) {
    var offset = (view.camX * view.scale) * 0.18;
    ctx.save();
    ctx.fillStyle = theme.hill2;
    ctx.globalAlpha = 0.55;
    var baseY = H * 0.62 + 40;
    for (var i = -1; i < 8; i++) {
      var cx = i * 320 - (offset % 320);
      ctx.beginPath();
      ctx.arc(cx, baseY + 60, 220, Math.PI, 0);
      ctx.fill();
    }
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = theme.hill;
    var offset2 = (view.camX * view.scale) * 0.3;
    for (var j = -1; j < 9; j++) {
      var cx2 = j * 280 - (offset2 % 280);
      ctx.beginPath();
      ctx.arc(cx2, baseY + 110, 170, Math.PI, 0);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawGround(theme) {
    var left = view.camX - W / view.scale;
    var right = view.camX + W / view.scale;
    var width = right - left;

    ctx.fillStyle = theme.ground;
    ctx.fillRect(left, 0, width, 900);

    var gg = ctx.createLinearGradient(0, 0, 0, 260);
    gg.addColorStop(0, theme.ground);
    gg.addColorStop(1, theme.groundDark);
    ctx.fillStyle = gg;
    ctx.fillRect(left, 0, width, 260);

    // 草皮
    ctx.fillStyle = theme.groundDark;
    ctx.beginPath();
    for (var x = Math.floor(left / 22) * 22; x < right; x += 22) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 11, -9);
      ctx.lineTo(x + 22, 0);
    }
    ctx.fill();
  }

  function drawBodies() {
    if (!world) return;
    // 先画静态与方块，再画圆
    for (var i = 0; i < world.bodies.length; i++) {
      var b = world.bodies[i];
      if (b.tag === 'ground') continue;
      if (b.shape === 'box') drawBoxBody(b);
    }
    for (var j = 0; j < world.bodies.length; j++) {
      var c = world.bodies[j];
      if (c.tag === 'ground') continue;
      if (c.shape === 'circle') drawCircleBody(c);
    }
    if (pendingBird) {
      var bp = dragging ? dragPos : anchor;
      drawBird(bp.x, bp.y, 0);
    }
  }

  function drawBoxBody(b) {
    var w = b.w;
    var h = b.h;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.angle);

    var mat = b.material;
    if (mat === 'tnt') {
      ctx.fillStyle = '#c9342b';
      ctx.strokeStyle = '#7c1c16';
    } else if (mat === 'ice') {
      ctx.fillStyle = 'rgba(168, 226, 244, 0.72)';
      ctx.strokeStyle = 'rgba(96, 174, 202, 0.95)';
    } else if (mat === 'stone') {
      ctx.fillStyle = '#9aa1a8';
      ctx.strokeStyle = '#6d747b';
    } else {
      ctx.fillStyle = '#bc7d42';
      ctx.strokeStyle = '#8a5627';
    }

    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.rect(-w / 2, -h / 2, w, h);
    ctx.fill();
    ctx.stroke();

    // 纹理
    if (mat === 'wood') {
      ctx.strokeStyle = 'rgba(122, 74, 32, 0.55)';
      ctx.lineWidth = 1;
      var lines = Math.max(2, Math.floor(h / 22));
      for (var i = 1; i < lines; i++) {
        var yy = -h / 2 + (h / lines) * i;
        ctx.beginPath();
        ctx.moveTo(-w / 2 + 2, yy);
        ctx.lineTo(w / 2 - 2, yy);
        ctx.stroke();
      }
    } else if (mat === 'ice') {
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-w / 2 + 4, h / 2 - 4);
      ctx.lineTo(w / 2 - 4, -h / 2 + 4);
      ctx.stroke();
    } else if (mat === 'stone') {
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(-w / 2 + 3, -h / 2 + 3, w - 6, Math.min(6, h / 3));
    } else if (mat === 'tnt') {
      ctx.fillStyle = '#ffe6b0';
      ctx.font = 'bold ' + Math.max(10, Math.min(w, h) * 0.5) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('TNT', 0, 1);
    }

    // 受损裂纹
    var ratio = b.hp / b.maxHp;
    if (ratio < 0.6 && mat !== 'tnt') {
      ctx.strokeStyle = 'rgba(40,30,20,' + (0.65 * (1 - ratio)) + ')';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-w * 0.25, -h * 0.45);
      ctx.lineTo(-w * 0.05, -h * 0.1);
      ctx.lineTo(-w * 0.2, h * 0.15);
      ctx.lineTo(w * 0.05, h * 0.45);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawCircleBody(b) {
    if (b.material === 'pig') {
      drawPig(b.x, b.y, b.r, b.angle, b.hp / b.maxHp);
    } else {
      drawBird(b.x, b.y, b.angle);
    }
  }

  function drawPig(x, y, r, angle, hpRatio) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle * 0.35);

    // 受伤变红
    var hurt = hpRatio < 0.55;
    var body = hurt ? '#7fa83a' : '#8ccb44';

    // 耳朵
    ctx.fillStyle = '#6aa832';
    ctx.beginPath();
    ctx.arc(-r * 0.62, -r * 0.72, r * 0.3, 0, Math.PI * 2);
    ctx.arc(r * 0.62, -r * 0.72, r * 0.3, 0, Math.PI * 2);
    ctx.fill();

    // 身体
    var grad = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.2, 0, 0, r * 1.1);
    grad.addColorStop(0, '#c3ee7f');
    grad.addColorStop(1, body);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#5d932c';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 眼睛
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-r * 0.36, -r * 0.18, r * 0.26, 0, Math.PI * 2);
    ctx.arc(r * 0.36, -r * 0.18, r * 0.26, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#1d2b12';
    ctx.beginPath();
    ctx.arc(-r * 0.31, -r * 0.15, r * 0.11, 0, Math.PI * 2);
    ctx.arc(r * 0.41, -r * 0.15, r * 0.11, 0, Math.PI * 2);
    ctx.fill();

    // 鼻子
    ctx.fillStyle = '#79b83a';
    ctx.beginPath();
    ctx.ellipse(0, r * 0.18, r * 0.36, r * 0.26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#5d932c';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = '#4e7d26';
    ctx.beginPath();
    ctx.arc(-r * 0.13, r * 0.18, r * 0.07, 0, Math.PI * 2);
    ctx.arc(r * 0.13, r * 0.18, r * 0.07, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawBird(x, y, angle) {
    var r = 17;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    // 身体
    var grad = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.2, 0, 0, r * 1.2);
    grad.addColorStop(0, '#ff7a6b');
    grad.addColorStop(1, '#d8352c');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#a3221b';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 腹部
    ctx.fillStyle = '#ffe6c9';
    ctx.beginPath();
    ctx.ellipse(0, r * 0.42, r * 0.58, r * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    // 眼睛
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-r * 0.2, -r * 0.24, r * 0.3, 0, Math.PI * 2);
    ctx.arc(r * 0.32, -r * 0.24, r * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#231a16';
    ctx.beginPath();
    ctx.arc(-r * 0.14, -r * 0.22, r * 0.13, 0, Math.PI * 2);
    ctx.arc(r * 0.38, -r * 0.22, r * 0.13, 0, Math.PI * 2);
    ctx.fill();

    // 眉毛
    ctx.strokeStyle = '#3a221c';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-r * 0.52, -r * 0.62);
    ctx.lineTo(-r * 0.05, -r * 0.42);
    ctx.moveTo(r * 0.6, -r * 0.62);
    ctx.lineTo(r * 0.14, -r * 0.42);
    ctx.stroke();

    // 喙
    ctx.fillStyle = '#f5a623';
    ctx.beginPath();
    ctx.moveTo(r * 0.45, r * 0.06);
    ctx.lineTo(r * 1.12, r * 0.2);
    ctx.lineTo(r * 0.45, r * 0.36);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#c47f12';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // 尾羽
    ctx.fillStyle = '#b8261f';
    ctx.beginPath();
    ctx.moveTo(-r * 0.95, -r * 0.2);
    ctx.lineTo(-r * 1.5, -r * 0.5);
    ctx.lineTo(-r * 1.15, r * 0.15);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  function drawSlingshotBack() {
    if (!level) return;
    var ax = anchor.x;
    var ay = anchor.y;

    ctx.save();
    // 木杆
    ctx.strokeStyle = '#6b4423';
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ax, ay + 12);
    ctx.lineTo(ax, -6);
    ctx.stroke();

    // 后叉
    ctx.strokeStyle = '#7d5228';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(ax, ay + 14);
    ctx.lineTo(ax - 22, ay - 28);
    ctx.stroke();

    // 后皮筋
    var bp = pendingBird ? dragPos : anchor;
    ctx.strokeStyle = '#4a2f1a';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(ax - 22, ay - 28);
    ctx.lineTo(bp.x, bp.y);
    ctx.stroke();
    ctx.restore();
  }

  function drawSlingshotFront() {
    if (!level) return;
    var ax = anchor.x;
    var ay = anchor.y;

    ctx.save();
    // 前叉
    ctx.strokeStyle = '#8a5c2f';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ax, ay + 14);
    ctx.lineTo(ax + 18, ay - 30);
    ctx.stroke();

    // 前皮筋
    var bp = pendingBird ? dragPos : anchor;
    ctx.strokeStyle = '#5a3a21';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(ax + 18, ay - 30);
    ctx.lineTo(bp.x, bp.y);
    ctx.stroke();
    ctx.restore();
  }

  function drawAimGuide() {
    if (phase !== 'aim' || !pendingBird || !dragging) return;
    var dx = anchor.x - dragPos.x;
    var dy = anchor.y - dragPos.y;
    var vx = dx * shotPower;
    var vy = dy * shotPower;

    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    var px = dragPos.x;
    var py = dragPos.y;
    var dt = 0.06;
    for (var i = 0; i < 26; i++) {
      px += vx * dt;
      py += vy * dt;
      vy += 2100 * dt;
      if (py > 0) break;
      var alpha = 0.8 - i * 0.028;
      if (alpha <= 0) break;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(px, py, 4 - i * 0.09, 0, Math.PI * 2);
      ctx.fill();
    }

    // 力度指示
    var pull = Math.min(1, U.dist(dragPos.x, dragPos.y, anchor.x, anchor.y) / maxPull);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = pull > 0.85 ? '#ff5252' : (pull > 0.5 ? '#ffc107' : '#8bc34a');
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(anchor.x - 60, anchor.y + 90, 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pull);
    ctx.stroke();
    ctx.restore();
  }

  function drawParticles() {
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      var a = U.clamp(p.life / p.max, 0, 1);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      ctx.restore();
    }
  }

  function drawFloaters() {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
    for (var i = 0; i < floaters.length; i++) {
      var f = floaters[i];
      ctx.globalAlpha = U.clamp(f.life / f.max, 0, 1);
      ctx.fillStyle = f.color;
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 3;
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.restore();
  }

  /* ---------------- 主循环 ---------------- */
  function loop(t) {
    if (!running) return;
    requestAnimationFrame(loop);
    var dt = (t - lastTime) / 1000;
    lastTime = t;
    if (!isFinite(dt) || dt <= 0) return;
    dt = Math.min(dt, 0.05);

    if (!paused) update(dt);
    draw();
  }

  /* ---------------- 初始化 ---------------- */
  function resize() {
    var rect = canvas.getBoundingClientRect();
    W = Math.max(320, rect.width);
    H = Math.max(320, rect.height);
    dpr = Math.min(global.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    view.scale = U.clamp(Math.min(W / 1500, H / 880), 0.4, 1.05);
    clampCam();
  }

  function init() {
    canvas = document.getElementById('game');
    if (!canvas) return;
    ctx = canvas.getContext('2d');
    overlay = document.getElementById('overlay');

    dom.score = document.getElementById('score');
    dom.levelLabel = document.getElementById('level-label');
    dom.birdCount = document.getElementById('bird-count');
    dom.pigCount = document.getElementById('pig-count');

    resize();
    global.addEventListener('resize', resize);
    global.addEventListener('orientationchange', function () {
      setTimeout(resize, 120);
    });

    canvas.addEventListener('pointerdown', onPointerDown);
    global.addEventListener('pointermove', onPointerMove);
    global.addEventListener('pointerup', onPointerUp);
    global.addEventListener('pointercancel', onPointerUp);

    // 触摸回退
    canvas.addEventListener('touchstart', function (e) {
      if (global.PointerEvent) return;
      onPointerDown(e);
    }, { passive: false });
    global.addEventListener('touchmove', function (e) {
      if (global.PointerEvent) return;
      onPointerMove(e);
    }, { passive: false });
    global.addEventListener('touchend', function (e) {
      if (global.PointerEvent) return;
      onPointerUp(e);
    }, { passive: false });

    overlay.addEventListener('click', handleOverlayClick);

    var pauseBtn = document.getElementById('btn-pause');
    if (pauseBtn) {
      pauseBtn.addEventListener('click', function () {
        if (phase === 'won' || phase === 'lost') return;
        if (!level) return;
        if (paused) {
          paused = false;
          hideOverlay();
        } else {
          screenPause();
        }
      });
    }

    var soundBtn = document.getElementById('btn-sound');
    if (soundBtn) {
      soundBtn.addEventListener('click', function () {
        save.sound = Sfx.toggle();
        persist();
        soundBtn.classList.toggle('off', !save.sound);
      });
    }

    if (!save.sound) {
      // 静音状态：把总线音量归零但不关闭开关
      Sfx.toggle();
    }

    // 键盘
    global.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (level && phase !== 'won' && phase !== 'lost') {
          if (paused) { paused = false; hideOverlay(); }
          else screenPause();
        }
      }
    });

    lastTime = U.now();
    running = true;
    requestAnimationFrame(loop);

    screenHome();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
