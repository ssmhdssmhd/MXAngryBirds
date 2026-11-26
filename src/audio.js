/*!
 * MX Angry Birds · audio.js
 * 全部音效由 WebAudio 实时合成，无外部音频资源依赖。
 */
(function (global) {
  'use strict';

  var AB = global.AB = global.AB || {};

  var ctx = null;
  var master = null;
  var enabled = true;

  function ensure() {
    if (ctx) return ctx;
    var AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.32;
      master.connect(ctx.destination);
    } catch (e) {
      ctx = null;
    }
    return ctx;
  }

  function resume() {
    if (ctx && ctx.state === 'suspended') {
      ctx.resume();
    }
  }

  function tone(opts) {
    if (!enabled) return;
    var c = ensure();
    if (!c) return;
    resume();
    var now = c.currentTime;
    var osc = c.createOscillator();
    var gain = c.createGain();
    osc.type = opts.type || 'sine';
    osc.frequency.setValueAtTime(opts.freq, now);
    if (opts.to) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.to), now + opts.dur);
    }
    var peak = opts.gain != null ? opts.gain : 0.5;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + opts.dur);
    osc.connect(gain);
    gain.connect(master);
    osc.start(now);
    osc.stop(now + opts.dur + 0.02);
  }

  function noise(dur, gainValue, filterFreq) {
    if (!enabled) return;
    var c = ensure();
    if (!c) return;
    resume();
    var length = Math.floor(c.sampleRate * dur);
    var buffer = c.createBuffer(1, length, c.sampleRate);
    var data = buffer.getChannelData(0);
    for (var i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    }
    var src = c.createBufferSource();
    src.buffer = buffer;
    var lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = filterFreq || 1200;
    var g = c.createGain();
    g.gain.value = gainValue != null ? gainValue : 0.4;
    src.connect(lp);
    lp.connect(g);
    g.connect(master);
    src.start();
  }

  var Sfx = {
    init: function () { ensure(); },
    resume: resume,
    toggle: function () {
      enabled = !enabled;
      if (master) master.gain.value = enabled ? 0.32 : 0;
      return enabled;
    },
    isEnabled: function () { return enabled; },

    stretch: function () {
      tone({ freq: 180, to: 90, dur: 0.08, type: 'triangle', gain: 0.16 });
    },
    launch: function () {
      tone({ freq: 420, to: 120, dur: 0.18, type: 'sawtooth', gain: 0.2 });
      noise(0.12, 0.18, 900);
    },
    hitWood: function (power) {
      tone({ freq: 220 + Math.random() * 40, to: 120, dur: 0.09, type: 'square', gain: 0.18 * (power || 1) });
    },
    hitStone: function (power) {
      tone({ freq: 120, to: 60, dur: 0.1, type: 'square', gain: 0.2 * (power || 1) });
      noise(0.06, 0.15 * (power || 1), 700);
    },
    hitIce: function (power) {
      tone({ freq: 1400, to: 2200, dur: 0.12, type: 'sine', gain: 0.14 * (power || 1) });
    },
    pigHurt: function () {
      tone({ freq: 300, to: 180, dur: 0.1, type: 'triangle', gain: 0.22 });
    },
    pigPop: function () {
      tone({ freq: 520, to: 900, dur: 0.1, type: 'sine', gain: 0.25 });
      tone({ freq: 780, to: 1400, dur: 0.12, type: 'triangle', gain: 0.16 });
    },
    explode: function () {
      noise(0.45, 0.6, 600);
      tone({ freq: 140, to: 40, dur: 0.4, type: 'sine', gain: 0.35 });
    },
    win: function () {
      var notes = [523, 659, 784, 1047];
      notes.forEach(function (f, i) {
        setTimeout(function () {
          tone({ freq: f, dur: 0.22, type: 'triangle', gain: 0.3 });
        }, i * 110);
      });
    },
    lose: function () {
      var notes = [392, 330, 262];
      notes.forEach(function (f, i) {
        setTimeout(function () {
          tone({ freq: f, dur: 0.26, type: 'sawtooth', gain: 0.16 });
        }, i * 150);
      });
    },
    click: function () {
      tone({ freq: 660, dur: 0.05, type: 'square', gain: 0.12 });
    }
  };

  AB.Sfx = Sfx;
})(window);
