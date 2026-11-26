/*!
 * MX Angry Birds · levels.js
 * 关卡生成器：共 100 关。
 * 每关从多种建筑原型中随机组合，结构、材质、高度、高低台各不相同，
 * 避免千关一面；同时难度（结构数量 / 材质硬度 / 绿猪数量）随关数递增。
 * 使用确定性随机（seed 由关卡号推导），保证同一关布局固定可复现。
 */
(function (global) {
  'use strict';

  var AB = global.AB = global.AB || {};
  var U = AB.util;

  var TOTAL_LEVELS = 100;

  var THEMES = [
    { name: '晴空草原', skyTop: '#7ec8f0', skyBottom: '#dff3ff', hill: '#9ad08a', hill2: '#7cbb73', ground: '#6fae4f', groundDark: '#54903c' },
    { name: '黄昏峡谷', skyTop: '#f6a06a', skyBottom: '#ffe0b8', hill: '#c98f6a', hill2: '#a9744f', ground: '#a06b46', groundDark: '#7d5236' },
    { name: '星夜雪原', skyTop: '#1c2a4a', skyBottom: '#3d5680', hill: '#4c6188', hill2: '#3a4d70', ground: '#dfe9f5', groundDark: '#b9c9dd' },
    { name: '迷雾森林', skyTop: '#4c6b52', skyBottom: '#a9c9a6', hill: '#5c8259', hill2: '#486a46', ground: '#5f8c4f', groundDark: '#456b39' }
  ];

  /* ---------------- 基础构件 ---------------- */

  function buildBox(list, x, y, w, h, material, tag, isStatic) {
    list.push({
      shape: 'box',
      x: x, y: y,
      w: w, h: h,
      material: material,
      tag: tag || 'block',
      isStatic: !!isStatic
    });
  }

  function buildPig(list, x, y, r) {
    list.push({
      shape: 'circle',
      x: x, y: y,
      r: r || 16,
      material: 'pig',
      tag: 'pig'
    });
  }

  /* ---------------- 建筑原型 ---------------- */

  /** 柱梁塔：逐层柱 + 横梁，猪站在梁上 */
  function buildTower(list, cx, baseY, floors, mat, pigFloors) {
    var colW = 30;
    var colH = 78;
    var beamW = 200;
    var beamH = 26;
    var half = beamW * 0.31;
    var top = baseY;

    for (var f = 0; f < floors; f++) {
      var colTop = top - colH;
      buildBox(list, cx - half, top - colH * 0.5, colW, colH, mat);
      buildBox(list, cx + half, top - colH * 0.5, colW, colH, mat);
      buildBox(list, cx, colTop - beamH * 0.5, beamW, beamH, mat);
      var beamTop = colTop - beamH;
      if (pigFloors.indexOf(f) >= 0) buildPig(list, cx, beamTop - 17, 16);
      top = beamTop;
    }
    return beamW;
  }

  /** 小屋：两柱 + 平顶，猪躲在屋内 */
  function buildHut(list, cx, baseY, mat, pigCount, roofW) {
    var colW = 26;
    var colH = 96;
    var half = roofW * 0.33;
    var roofH = 28;

    buildBox(list, cx - half, baseY - colH * 0.5, colW, colH, mat);
    buildBox(list, cx + half, baseY - colH * 0.5, colW, colH, mat);
    buildBox(list, cx, baseY - colH - roofH * 0.5, roofW, roofH, mat);

    var n = Math.min(pigCount, 2);
    for (var i = 0; i < n; i++) {
      buildPig(list, cx - 19 + i * 38, baseY - 17, 17);
    }
    return roofW;
  }

  /** 金字塔：底层宽、逐层收窄，猪守在塔基旁 */
  function buildPyramid(list, cx, baseY, size, mat, sidePig) {
    var bw = 62;
    var bh = 44;

    for (var row = 0; row < size; row++) {
      var count = size - row;
      var startX = cx - (count - 1) * bw * 0.5;
      for (var i = 0; i < count; i++) {
        buildBox(list, startX + i * bw, baseY - row * bh - bh * 0.5, bw, bh, mat);
      }
    }
    if (sidePig) {
      buildPig(list, cx + size * bw * 0.5 + 18, baseY - 17, 16);
    }
    return size * bw;
  }

  /** 桥：两根高柱撑起横梁，梁上梁下各藏一只猪 */
  function buildBridge(list, cx, baseY, mat, lowerPig, span) {
    var colW = 34;
    var colH = 92;
    var beamW = span + 70;
    var beamH = 26;

    buildBox(list, cx - span * 0.5, baseY - colH * 0.5, colW, colH, mat);
    buildBox(list, cx + span * 0.5, baseY - colH * 0.5, colW, colH, mat);
    buildBox(list, cx, baseY - colH - beamH * 0.5, beamW, beamH, mat);
    buildPig(list, cx, baseY - colH - beamH - 16, 16);

    if (lowerPig) buildPig(list, cx, baseY - 17, 17);
    return beamW;
  }

  /** 砖墙：砖块对齐砌筑成实心墙，猪守在墙边 */
  function buildPile(list, cx, baseY, rows, mat, sidePig) {
    var bw = 108;
    var bh = 30;
    var gap = 6;

    for (var r = 0; r < rows; r++) {
      buildBox(list, cx - (bw + gap) * 0.5, baseY - r * bh - bh * 0.5, bw, bh, mat);
      buildBox(list, cx + (bw + gap) * 0.5, baseY - r * bh - bh * 0.5, bw, bh, mat);
    }
    if (sidePig) {
      buildPig(list, cx + (bw + gap) * 0.5 + bw * 0.5 + 26, baseY - 17, 16);
    }
    return Math.round(bw * 2 + gap + 52);
  }

  /** 独柱：矮胖立柱 + 顶盖，猪蹲在盖子上 */
  function buildPillar(list, cx, baseY, mat, pigOnTop, colH) {
    var colW = 34;
    var capW = 110;
    var capH = 24;

    buildBox(list, cx, baseY - colH * 0.5, colW, colH, mat);
    buildBox(list, cx, baseY - colH - capH * 0.5, capW, capH, mat);
    if (pigOnTop) buildPig(list, cx, baseY - colH - capH - 16, 16);
    return capW;
  }

  var STRUCT_WIDTH = {
    tower: 200,
    hut: 220,
    pyramid: 186,
    bridge: 290,
    pile: 280,
    pillar: 110
  };

  /* ---------------- 关卡生成 ---------------- */

  function materialFor(tier, rng) {
    var r = rng();
    if (tier <= 0) return 'wood';
    if (tier === 1) return r < 0.7 ? 'wood' : 'ice';
    if (tier === 2) return r < 0.45 ? 'wood' : (r < 0.78 ? 'ice' : 'stone');
    if (tier === 3) return r < 0.3 ? 'wood' : (r < 0.6 ? 'ice' : 'stone');
    return r < 0.16 ? 'wood' : (r < 0.38 ? 'ice' : 'stone');
  }

  function pickIndexes(total, count, rng) {
    var pool = [];
    for (var i = 0; i < total; i++) pool.push(i);
    var out = [];
    for (var k = 0; k < count && pool.length; k++) {
      var idx = Math.floor(rng() * pool.length);
      out.push(pool[idx]);
      pool.splice(idx, 1);
    }
    return out;
  }

  function generateLevel(n) {
    n = U.clamp(n, 1, TOTAL_LEVELS);
    var rng = U.mulberry32(n * 9176 + 4211);

    var tier = Math.min(4, Math.floor((n - 1) / 20));            // 0 → 4
    var birds = 3 + Math.min(3, Math.floor((n - 1) / 20));       // 3 → 6
    // 结构数量：前期 1~2 个，后期最多 3 个，保证每关布局不重样
    var structCount = 1 + (rng() < 0.4 ? 1 : 0) + Math.min(1, Math.floor((n - 1) / 40));

    // 可用的建筑原型随关数解锁，后期结构更复杂
    var basePool = ['tower', 'hut'];
    if (tier >= 1) basePool.push('pyramid');
    if (tier >= 2) basePool.push('bridge', 'pile');

    var bodies = [];
    var totalPigs = 0;
    var left = 700;
    var maxPigs = 1 + Math.min(2, Math.floor((n - 1) / 30));

    for (var s = 0; s < structCount; s++) {
      var type = basePool[Math.floor(rng() * basePool.length)];
      // 后期关卡在主结构之间穿插一些矮柱障碍
      if (s > 0 && tier >= 3 && rng() < 0.25) type = 'pillar';
      var w = STRUCT_WIDTH[type];
      var cx = left + w * 0.5;
      var mat = materialFor(tier, rng);

      // 部分结构坐落在静态高台上，制造高低错落
      var platformH = 0;
      if (n >= 8 && rng() < 0.3) {
        platformH = 60 + Math.floor(rng() * 3) * 30;
        buildBox(bodies, cx, -platformH * 0.5, w + 96, platformH, 'stone', 'platform', true);
      }
      var baseY = -platformH;

      var pigs = 1;
      if (maxPigs >= 2 && rng() < 0.5) pigs++;
      if (maxPigs >= 3 && rng() < 0.35) pigs++;

      if (type === 'tower') {
        var floors = 1 + Math.floor(rng() * 3);        // 1 → 3
        var pigFloors = pickIndexes(floors, Math.min(pigs, floors), rng);
        buildTower(bodies, cx, baseY, floors, mat, pigFloors);
        totalPigs += pigFloors.length;
      } else if (type === 'hut') {
        var roofW = 180 + Math.floor(rng() * 4) * 16;  // 180 → 228
        buildHut(bodies, cx, baseY, mat, pigs, roofW);
        totalPigs += Math.min(pigs, 2);
      } else if (type === 'pyramid') {
        var size = 2 + Math.floor(rng() * 2);          // 2 → 3
        buildPyramid(bodies, cx, baseY, size, mat, true);
        totalPigs += 1;
      } else if (type === 'bridge') {
        var lower = rng() < 0.6;
        var span = 160 + Math.floor(rng() * 3) * 26;   // 160 → 212
        buildBridge(bodies, cx, baseY, mat, lower, span);
        totalPigs += lower ? 2 : 1;
      } else if (type === 'pile') {
        var rows = 2 + Math.floor(rng() * 3);          // 2 → 4
        buildPile(bodies, cx, baseY, rows, mat, true);
        totalPigs += 1;
      } else {
        var pillarH = 90 + Math.floor(rng() * 3) * 18; // 90 → 126
        buildPillar(bodies, cx, baseY, mat, true, pillarH);
        totalPigs += 1;
      }

      // 地面上的 TNT，可作为连锁爆破的引子（放在高台右侧以外的空地上）
      if (n >= 12 && rng() < 0.4) {
        buildBox(bodies, cx + w * 0.5 + 74, -15, 30, 30, 'tnt', 'tnt');
      }

      left = cx + w * 0.5 + 140;
    }

    if (totalPigs === 0) {
      buildPig(bodies, 820, -17, 16);
      totalPigs = 1;
    }

    var worldWidth = Math.max(1800, Math.round(left + 320));
    var theme = THEMES[Math.floor((n - 1) / 25) % THEMES.length];

    // 预估满星基准分：击杀全部猪 + 击碎全部方块 + 剩余鸟奖励
    var maxBase = totalPigs * 5000 + bodies.length * 500 + birds * 10000;

    return {
      index: n,
      name: '第 ' + n + ' 关',
      theme: theme,
      birds: birds,
      slingshot: { x: 200, y: -230 },
      worldWidth: worldWidth,
      bodies: bodies,
      totalPigs: totalPigs,
      /** 三星分数阈值 */
      starScores: [
        Math.round(maxBase * 0.45),
        Math.round(maxBase * 0.68),
        Math.round(maxBase * 0.86)
      ]
    };
  }

  AB.Levels = {
    TOTAL: TOTAL_LEVELS,
    generate: generateLevel,
    themes: THEMES
  };
})(window);
