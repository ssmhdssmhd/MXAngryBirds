/*!
 * MX Angry Birds · levels.js
 * 关卡生成器：共 100 关，结构与强度随关数递增。
 * 使用确定性随机（seed 由关卡号推导），保证同一关布局稳定、可复现。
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

  function buildBox(list, x, y, w, h, material, tag) {
    list.push({
      shape: 'box',
      x: x, y: y,
      w: w, h: h,
      material: material,
      tag: tag || ''
    });
  }

  function buildPig(list, x, y, r) {
    list.push({
      shape: 'circle',
      x: x, y: y,
      r: r,
      material: 'pig',
      tag: 'pig'
    });
  }

  /** 生成单座塔：柱 + 梁，可含猪与 TNT */
  function buildTower(state, bx, floors, pigFloors, tntFloor) {
    var colW = 30;
    var colH = 78;
    var beamW = 200;
    var beamH = 26;
    // 上层立柱必须落在下层横梁的中部区域，留足边距，否则塔会自然倾倒
    var halfInner = beamW * 0.31;
    var top = 0;
    var list = state.bodies;

    for (var f = 0; f < floors; f++) {
      var mat = state.materialFor(f);
      var colTop = top - colH;

      buildBox(list, bx - halfInner, top - colH * 0.5, colW, colH, mat, 'tower');
      buildBox(list, bx + halfInner, top - colH * 0.5, colW, colH, mat, 'tower');

      buildBox(list, bx, colTop - beamH * 0.5, beamW, beamH, mat, 'tower');

      var beamTop = colTop - beamH;

      if (pigFloors.indexOf(f) >= 0) {
        buildPig(list, bx, beamTop - 17, 16);
      }
      if (tntFloor === f) {
        buildBox(list, bx, beamTop - 15, 30, 30, 'tnt', 'tnt');
      }

      top = beamTop;
    }
  }

  function generateLevel(n) {
    n = U.clamp(n, 1, TOTAL_LEVELS);
    var rng = U.mulberry32(n * 9176 + 4211);

    var towers = 1 + Math.min(2, Math.floor((n - 1) / 25));      // 1 → 3
    var floors = 1 + Math.min(2, Math.floor((n - 1) / 18));      // 1 → 3
    var birds = 3 + Math.min(3, Math.floor((n - 1) / 20));       // 3 → 6
    var tier = Math.min(4, Math.floor((n - 1) / 20));            // 0 → 4

    var pigsPerTower = U.clamp(1 + Math.floor((n - 1) / 28), 1, 3);
    var useTnt = n >= 14;

    var materialFor = function (floor) {
      var r = rng();
      if (tier <= 0) return 'wood';
      if (tier === 1) return r < 0.72 ? 'wood' : 'ice';
      if (tier === 2) return r < 0.5 ? 'wood' : (r < 0.8 ? 'ice' : 'stone');
      if (tier === 3) return r < 0.34 ? 'wood' : (r < 0.62 ? 'ice' : 'stone');
      // tier 4：石头为主
      return r < 0.2 ? 'wood' : (r < 0.42 ? 'ice' : 'stone');
    };

    var bodies = [];
    var startX = 780;
    var gap = 250;
    var totalPigs = 0;

    for (var t = 0; t < towers; t++) {
      var bx = startX + t * gap;

      // 随机挑选放猪的楼层
      var available = [];
      for (var i = 0; i < floors; i++) available.push(i);
      var pigFloors = [];
      var pigCount = Math.min(pigsPerTower, floors);
      for (var p = 0; p < pigCount; p++) {
        var idx = Math.floor(rng() * available.length);
        pigFloors.push(available[idx]);
        available.splice(idx, 1);
      }
      totalPigs += pigFloors.length;

      var tntFloor = (useTnt && rng() < 0.42) ? Math.floor(rng() * floors) : -1;
      if (tntFloor >= 0 && pigFloors.indexOf(tntFloor) >= 0) tntFloor = -1;

      buildTower({
        bodies: bodies,
        materialFor: materialFor
      }, bx, floors, pigFloors, tntFloor);
    }

    // 每关至少保证 1 只猪
    if (totalPigs === 0) {
      buildPig(bodies, startX, -17, 16);
      totalPigs = 1;
    }

    var worldWidth = Math.max(1800, startX + (towers - 1) * gap + 520);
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
