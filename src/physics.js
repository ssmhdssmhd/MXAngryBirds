/*!
 * MX Angry Birds · physics.js
 * 轻量 2D 刚体物理：圆形 + 带旋转的矩形(OBB)，顺序冲量求解。
 * 坐标系：y 轴向下为正，地面 y = 0，物体在地面之上为负 y。
 */
(function (global) {
  'use strict';

  var AB = global.AB = global.AB || {};
  var clamp = AB.util.clamp;

  /** 材质参数表：密度越大越重、越难打碎 */
  var MATERIALS = {
    wood:  { density: 0.55, restitution: 0.10, friction: 0.60, hp: 110, color: '#b8793f' },
    ice:   { density: 0.36, restitution: 0.04, friction: 0.38, hp: 55,  color: '#9fdcf0' },
    stone: { density: 1.45, restitution: 0.06, friction: 0.70, hp: 260, color: '#9aa1a8' },
    metal: { density: 2.20, restitution: 0.04, friction: 0.75, hp: 999999, color: '#6d757e' },
    pig:   { density: 0.70, restitution: 0.18, friction: 0.55, hp: 55,  color: '#86c93f' },
    bird:  { density: 1.05, restitution: 0.38, friction: 0.55, hp: 999999, color: '#e5463c' },
    tnt:   { density: 0.60, restitution: 0.12, friction: 0.60, hp: 40,  color: '#d5342b' }
  };

  var INV_6 = 1 / 6;
  var MAX_SPEED = 2600;
  var bodyIdCounter = 0;

  function Body(opts) {
    opts = opts || {};
    this.id = ++bodyIdCounter;
    this.shape = opts.shape === 'circle' ? 'circle' : 'box';
    this.x = opts.x || 0;
    this.y = opts.y || 0;
    this.angle = opts.angle || 0;
    this.vx = 0;
    this.vy = 0;
    this.av = 0;

    this.w = opts.w || 0;
    this.h = opts.h || 0;
    this.r = opts.r || 0;

    this.isStatic = !!opts.isStatic;
    this.material = opts.material || 'wood';
    this.mat = MATERIALS[this.material] || MATERIALS.wood;

    this.restitution = opts.restitution != null ? opts.restitution : this.mat.restitution;
    this.friction = opts.friction != null ? opts.friction : this.mat.friction;

    this.maxHp = opts.hp != null ? opts.hp : this.mat.hp;
    this.hp = this.maxHp;

    this.alive = true;
    this.isDead = false;
    this.sleeping = false;
    this.sleepTime = 0;
    this.tag = opts.tag || '';
    this.userData = opts.userData || null;

    // 质量与转动惯量
    var area = this.shape === 'circle'
      ? Math.PI * this.r * this.r
      : this.w * this.h;
    var density = opts.density != null ? opts.density : this.mat.density;
    var mass = this.isStatic ? 0 : area * density * 0.001;
    this.mass = mass;
    this.invMass = mass > 0 ? 1 / mass : 0;

    var inertia = 0;
    if (!this.isStatic) {
      inertia = this.shape === 'circle'
        ? 0.5 * mass * this.r * this.r
        : mass * (this.w * this.w + this.h * this.h) * INV_6 * 0.5;
    }
    this.invInertia = inertia > 0 ? 1 / inertia : 0;

    // 包围圆半径（宽相位用）
    this.boundR = this.shape === 'circle'
      ? this.r
      : Math.sqrt(this.w * this.w + this.h * this.h) * 0.5;
  }

  Body.prototype.setPosition = function (x, y) {
    this.x = x;
    this.y = y;
  };

  Body.prototype.wake = function () {
    this.sleeping = false;
    this.sleepTime = 0;
  };

  Body.prototype.clampSpeed = function () {
    var sp = Math.sqrt(this.vx * this.vx + this.vy * this.vy);
    if (sp > MAX_SPEED) {
      var k = MAX_SPEED / sp;
      this.vx *= k;
      this.vy *= k;
    }
    if (this.av > 40) this.av = 40;
    if (this.av < -40) this.av = -40;
  };

  function World(opts) {
    opts = opts || {};
    this.gravityY = opts.gravityY != null ? opts.gravityY : 2100;
    this.bodies = [];
    this.fixedDt = 1 / 120;
    this.accumulator = 0;
    this.iterations = 10;
    this.contacts = [];
    this.impulseCache = new Map();
    this.onImpact = null;
  }

  World.prototype.add = function (body) {
    this.bodies.push(body);
    return body;
  };

  World.prototype.remove = function (body) {
    var i = this.bodies.indexOf(body);
    if (i >= 0) this.bodies.splice(i, 1);
  };

  World.prototype.clear = function () {
    this.bodies.length = 0;
    this.contacts.length = 0;
    this.accumulator = 0;
  };

  World.prototype.step = function (dt) {
    if (dt > 0.1) dt = 0.1;
    this.accumulator += dt;
    var steps = 0;
    while (this.accumulator >= this.fixedDt && steps < 6) {
      this.substep(this.fixedDt);
      this.accumulator -= this.fixedDt;
      steps++;
    }
    if (steps === 6) this.accumulator = 0;
  };

  World.prototype.substep = function (dt) {
    var bodies = this.bodies;
    var i, j, b;

    // 1. 施加重力与阻尼
    for (i = 0; i < bodies.length; i++) {
      b = bodies[i];
      if (b.isStatic || !b.alive) continue;
      if (b.sleeping) continue;
      b.vy += this.gravityY * dt;
      b.vx *= 0.9995;
      b.vy *= 0.9995;
      // 圆形刚体额外增加滚动阻力，避免静止的圆在平面上因数值误差越滚越远
      b.av *= b.shape === 'circle' ? 0.988 : 0.998;
      b.clampSpeed();
    }

    // 2. 碰撞检测（带跨帧冲量缓存 warm starting）
    var contacts = this.contacts;
    contacts.length = 0;
    var prevCache = this.impulseCache;
    var nextCache = new Map();

    for (i = 0; i < bodies.length; i++) {
      var a = bodies[i];
      if (!a.alive) continue;
      for (j = i + 1; j < bodies.length; j++) {
        var bb = bodies[j];
        if (!bb.alive) continue;
        if (a.isStatic && bb.isStatic) continue;
        if (a.sleeping && bb.sleeping) continue;
        // 宽相位
        var rr = a.boundR + bb.boundR;
        var dx = bb.x - a.x;
        var dy = bb.y - a.y;
        if (dx * dx + dy * dy > rr * rr) continue;

        var c = collide(a, bb);
        if (!c) continue;

        if (a.sleeping && !bb.isStatic) a.wake();
        if (bb.sleeping && !a.isStatic) bb.wake();

        var list = Array.isArray(c) ? c : [c];
        for (var k = 0; k < list.length; k++) {
          var ct = list[k];
          ct.normalImpulse = 0;
          ct.tangentImpulse = 0;

          // 沿用上一子步的冲量，让叠放的方块更稳定
          var key = ct.a.id + '_' + ct.b.id;
          var old = prevCache.get(key);
          if (old && (old.nx * ct.normal.x + old.ny * ct.normal.y) > 0.95) {
            ct.normalImpulse = old.jn;
            ct.tangentImpulse = old.jt;
            warmStart(ct);
          }
          contacts.push(ct);
          nextCache.set(key, {
            jn: ct.normalImpulse,
            jt: ct.tangentImpulse,
            nx: ct.normal.x,
            ny: ct.normal.y
          });
        }
      }
    }
    this.impulseCache = nextCache;

    // 3. 顺序冲量求解（带冲量累积，显著提升堆叠稳定性）
    for (var it = 0; it < this.iterations; it++) {
      for (i = 0; i < contacts.length; i++) {
        this.resolve(contacts[i]);
      }
    }

    // 求解后回写本次冲量，供下一子步 warm start 使用
    for (i = 0; i < contacts.length; i++) {
      var cc = contacts[i];
      var rec = nextCache.get(cc.a.id + '_' + cc.b.id);
      if (rec) {
        rec.jn = cc.normalImpulse;
        rec.jt = cc.tangentImpulse;
      }
    }

    // 4. 位置积分
    for (i = 0; i < bodies.length; i++) {
      b = bodies[i];
      if (b.isStatic || !b.alive || b.sleeping) continue;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.angle += b.av * dt;
    }

    // 5. 位置修正（修正穿透，不注入能量）
    for (i = 0; i < contacts.length; i++) {
      correctPosition(contacts[i]);
    }

    // 6. 睡眠判定（消除堆叠抖动）
    for (i = 0; i < bodies.length; i++) {
      b = bodies[i];
      if (b.isStatic || !b.alive) continue;
      var speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      if (speed < 6 && Math.abs(b.av) < 0.12) {
        b.sleepTime += dt;
        if (b.sleepTime > 0.55) {
          b.sleeping = true;
          b.vx = 0; b.vy = 0; b.av = 0;
        }
      } else {
        b.sleepTime = 0;
      }
    }

    // 7. 冲击事件回调
    if (this.onImpact) {
      for (i = 0; i < contacts.length; i++) {
        var ct = contacts[i];
        if (ct.normalImpulse > 0) this.onImpact(ct.a, ct.b, ct.normalImpulse, ct);
      }
    }
  };

  World.prototype.resolve = function (c) {
    var a = c.a;
    var b = c.b;
    var nx = c.normal.x;
    var ny = c.normal.y;

    var rax = c.point.x - a.x;
    var ray = c.point.y - a.y;
    var rbx = c.point.x - b.x;
    var rby = c.point.y - b.y;

    // 接触点相对速度
    var vax = a.vx - a.av * ray;
    var vay = a.vy + a.av * rax;
    var vbx = b.vx - b.av * rby;
    var vby = b.vy + b.av * rbx;
    var rvx = vbx - vax;
    var rvy = vby - vay;
    var vn = rvx * nx + rvy * ny;

    var raCrossN = rax * ny - ray * nx;
    var rbCrossN = rbx * ny - rby * nx;
    var invSum = a.invMass + b.invMass
      + raCrossN * raCrossN * a.invInertia
      + rbCrossN * rbCrossN * b.invInertia;
    if (invSum <= 0) return;

    var e = vn < -140 ? Math.min(a.restitution, b.restitution) : 0;
    var jn = -(1 + e) * vn / invSum;

    // 累积法向冲量，限制为非负（只推不拉）
    var oldN = c.normalImpulse;
    var accN = Math.max(oldN + jn, 0);
    var appliedN = accN - oldN;
    c.normalImpulse = accN;

    applyImpulse(a, -appliedN * nx, -appliedN * ny, rax, ray);
    applyImpulse(b, appliedN * nx, appliedN * ny, rbx, rby);

    // 摩擦（库仑），上限取决于当前法向冲量
    var tx = -ny;
    var ty = nx;
    var vat = (a.vx - a.av * ray) * tx + (a.vy + a.av * rax) * ty;
    var vbt = (b.vx - b.av * rby) * tx + (b.vy + b.av * rbx) * ty;
    var vt = vbt - vat;
    var raCrossT = rax * ty - ray * tx;
    var rbCrossT = rbx * ty - rby * tx;
    var invSumT = a.invMass + b.invMass
      + raCrossT * raCrossT * a.invInertia
      + rbCrossT * rbCrossT * b.invInertia;
    if (invSumT > 0) {
      var mu = Math.sqrt(a.friction * b.friction);
      var maxF = accN * mu;
      var oldT = c.tangentImpulse;
      var accT = clamp(oldT - vt / invSumT, -maxF, maxF);
      var appliedT = accT - oldT;
      c.tangentImpulse = accT;
      applyImpulse(a, -appliedT * tx, -appliedT * ty, rax, ray);
      applyImpulse(b, appliedT * tx, appliedT * ty, rbx, rby);
    }
  };

  function correctPosition(c) {
    var a = c.a;
    var b = c.b;
    var invSum = a.invMass + b.invMass;
    if (invSum <= 0) return;
    var slop = 0.06;
    var pen = c.penetration - slop;
    if (pen <= 0) return;
    var corr = (pen / invSum) * 0.25;
    a.x -= c.normal.x * corr * a.invMass;
    a.y -= c.normal.y * corr * a.invMass;
    b.x += c.normal.x * corr * b.invMass;
    b.y += c.normal.y * corr * b.invMass;
  }

  function applyImpulse(body, ix, iy, rx, ry) {
    if (body.isStatic || body.invMass === 0) return;
    body.vx += ix * body.invMass;
    body.vy += iy * body.invMass;
    body.av += (rx * iy - ry * ix) * body.invInertia;
  }

  /** 用上一子步的冲量预施加，帮助堆叠结构快速收敛 */
  function warmStart(c) {
    var a = c.a;
    var b = c.b;
    var nx = c.normal.x;
    var ny = c.normal.y;
    var rax = c.point.x - a.x;
    var ray = c.point.y - a.y;
    var rbx = c.point.x - b.x;
    var rby = c.point.y - b.y;

    var jn = c.normalImpulse * 0.85;
    applyImpulse(a, -jn * nx, -jn * ny, rax, ray);
    applyImpulse(b, jn * nx, jn * ny, rbx, rby);

    var jt = c.tangentImpulse * 0.85;
    var tx = -ny;
    var ty = nx;
    applyImpulse(a, -jt * tx, -jt * ty, rax, ray);
    applyImpulse(b, jt * tx, jt * ty, rbx, rby);
  }

  /* ---------------- 碰撞检测 ---------------- */

  function collide(a, b) {
    if (a.shape === 'circle' && b.shape === 'circle') return circleVsCircle(a, b);
    if (a.shape === 'circle' && b.shape === 'box') return circleVsBox(a, b, true);
    if (a.shape === 'box' && b.shape === 'circle') return circleVsBox(b, a, false);
    return boxVsBox(a, b);
  }

  function circleVsCircle(a, b) {
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var rsum = a.r + b.r;
    var d2 = dx * dx + dy * dy;
    if (d2 > rsum * rsum) return null;
    var d = Math.sqrt(d2) || 0.0001;
    var nx = dx / d;
    var ny = dy / d;
    var pen = rsum - d;
    return {
      a: a, b: b,
      normal: { x: nx, y: ny },
      penetration: pen,
      point: { x: a.x + nx * (a.r - pen * 0.5), y: a.y + ny * (a.r - pen * 0.5) }
    };
  }

  function boxAxes(b) {
    var c = Math.cos(b.angle);
    var s = Math.sin(b.angle);
    return [{ x: c, y: s }, { x: -s, y: c }];
  }

  /** 圆 vs 矩形；circle 为 a 时 normal 从圆指向矩形 */
  function circleVsBox(circle, box, circleIsA) {
    var local = AB.util.rotate(circle.x - box.x, circle.y - box.y, -box.angle);
    var hw = box.w * 0.5;
    var hh = box.h * 0.5;
    var cx = clamp(local.x, -hw, hw);
    var cy = clamp(local.y, -hh, hh);
    var dx = local.x - cx;
    var dy = local.y - cy;
    var d2 = dx * dx + dy * dy;
    var r = circle.r;

    var nx, ny, pen, pointLocal;

    if (d2 > r * r) return null;

    if (d2 > 0.0000001) {
      var d = Math.sqrt(d2);
      nx = dx / d;   // 从矩形指向圆（局部坐标）
      ny = dy / d;
      pen = r - d;
      pointLocal = { x: cx, y: cy };
    } else {
      // 圆心在矩形内部，取最近的边
      var left = local.x + hw;
      var right = hw - local.x;
      var top = local.y + hh;
      var bottom = hh - local.y;
      var m = Math.min(left, right, top, bottom);
      if (m === left) { nx = 1; ny = 0; pen = left + r; pointLocal = { x: -hw, y: local.y }; }
      else if (m === right) { nx = -1; ny = 0; pen = right + r; pointLocal = { x: hw, y: local.y }; }
      else if (m === top) { nx = 0; ny = 1; pen = top + r; pointLocal = { x: local.x, y: -hh }; }
      else { nx = 0; ny = -1; pen = bottom + r; pointLocal = { x: local.x, y: hh }; }
    }

    var nWorld = AB.util.rotate(nx, ny, box.angle);
    var pWorld = AB.util.rotate(pointLocal.x, pointLocal.y, box.angle);
    pWorld.x += box.x;
    pWorld.y += box.y;

    if (circleIsA) {
      // normal 需要从 a(圆) 指向 b(矩形)
      return {
        a: circle, b: box,
        normal: { x: -nWorld.x, y: -nWorld.y },
        penetration: pen,
        point: pWorld
      };
    }
    return {
      a: box, b: circle,
      normal: nWorld,
      penetration: pen,
      point: pWorld
    };
  }

  function projectRadius(b, axis) {
    var ax = boxAxes(b);
    var hw = b.w * 0.5;
    var hh = b.h * 0.5;
    return Math.abs(ax[0].x * axis.x + ax[0].y * axis.y) * hw
      + Math.abs(ax[1].x * axis.x + ax[1].y * axis.y) * hh;
  }

  /** 计算矩形在给定轴上的投影区间 [min, max] */
  function projectInterval(b, axis) {
    var c = b.x * axis.x + b.y * axis.y;
    var r = projectRadius(b, axis);
    return [c - r, c + r];
  }

  function boxVsBox(a, b) {
    var axesA = boxAxes(a);
    var axesB = boxAxes(b);
    var axes = [axesA[0], axesA[1], axesB[0], axesB[1]];
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var bestDepth = Infinity;
    var bestNormal = null;

    for (var i = 0; i < axes.length; i++) {
      var axis = axes[i];
      var ra = projectRadius(a, axis);
      var rb = projectRadius(b, axis);
      var d = Math.abs(dx * axis.x + dy * axis.y);
      var overlap = ra + rb - d;
      if (overlap <= 0) return null;
      if (overlap < bestDepth) {
        bestDepth = overlap;
        bestNormal = (dx * axis.x + dy * axis.y) < 0
          ? { x: -axis.x, y: -axis.y }
          : { x: axis.x, y: axis.y };
      }
    }

    if (!bestNormal) return null;

    // 接触点：沿切线方向取两者投影区间的重叠段。
    // 重叠段足够宽时生成两个接触点（像真实的面接触），
    // 明显提升方块堆叠的稳定性；较窄时退化为单点。
    var nx = bestNormal.x;
    var ny = bestNormal.y;
    var tx = -ny;
    var ty = nx;

    var ia = projectInterval(a, { x: tx, y: ty });
    var ib = projectInterval(b, { x: tx, y: ty });
    var lo = Math.max(ia[0], ib[0]);
    var hi = Math.min(ia[1], ib[1]);

    var nc = (a.x * nx + a.y * ny) + projectRadius(a, bestNormal);
    var baseX = nx * nc;
    var baseY = ny * nc;

    function makeContact(tc) {
      return {
        a: a, b: b,
        normal: bestNormal,
        penetration: bestDepth,
        point: { x: tx * tc + baseX, y: ty * tc + baseY }
      };
    }

    if (lo > hi) {
      // 退化情况：用两者中心的平均值
      return makeContact((ia[0] + ia[1] + ib[0] + ib[1]) * 0.25);
    }
    return makeContact((lo + hi) * 0.5);
  }

  AB.Body = Body;
  AB.World = World;
  AB.MATERIALS = MATERIALS;
})(window);
