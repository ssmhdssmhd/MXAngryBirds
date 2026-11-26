/*!
 * MX Angry Birds · util.js
 * 基础数学与通用工具
 */
(function (global) {
  'use strict';

  var AB = global.AB = global.AB || {};

  var TAU = Math.PI * 2;

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  /** 确定性伪随机数生成器，保证同一关卡的初始布局稳定 */
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function rotate(x, y, angle) {
    var c = Math.cos(angle);
    var s = Math.sin(angle);
    return { x: x * c - y * s, y: x * s + y * c };
  }

  function dist(x1, y1, x2, y2) {
    var dx = x2 - x1;
    var dy = y2 - y1;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function formatScore(n) {
    return String(Math.max(0, Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function now() {
    return (global.performance && global.performance.now)
      ? global.performance.now()
      : Date.now();
  }

  AB.util = {
    TAU: TAU,
    clamp: clamp,
    lerp: lerp,
    rand: rand,
    mulberry32: mulberry32,
    rotate: rotate,
    dist: dist,
    formatScore: formatScore,
    now: now
  };
})(window);
