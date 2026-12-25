/**
 * Playlog Flagship Theme & Visual Engine
 * Supports: Soft Library (default), Cozy Winter (Aurora & 3D Snow), Wizarding World (Cinzel & Lumos Sparks), Classic.
 * Features: Multi-depth particle shaders, dynamic ambient color extraction, haptic feedback, and count-up physics.
 */

(function (window, document) {
  'use strict';

  var THEMES = {
    library: {
      name: 'Soft Library',
      font: 'https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;600;700;800&display=swap',
      particles: null
    },
    winter: {
      name: 'Cozy Winter',
      font: 'https://fonts.googleapis.com/css2?family=DM+Serif+Display:ital@0;1&display=swap',
      particles: 'snow'
    },
    wizarding: {
      name: 'Harry Potter',
      font: 'https://fonts.googleapis.com/css2?family=Cinzel+Decorative:wght@700;900&family=Cinzel:wght@600;700;800&family=EB+Garamond:ital,wght@0,400;0,600;1,400&display=swap',
      particles: 'sparkles'
    },
    kyoto: {
      name: 'Kyoto Rain',
      font: 'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,600;0,700;1,600&display=swap',
      particles: 'rain'
    },
    sakura: {
      name: 'Midnight Sakura',
      font: 'https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,600;0,700;0,800;1,600&display=swap',
      particles: 'petals'
    },
    herbarium: {
      name: 'Herbarium',
      font: 'https://fonts.googleapis.com/css2?family=Libre+Baskerville:ital,wght@0,400;0,700;1,400&display=swap',
      particles: 'herbarium'
    },
    glass: {
      name: 'Liquid Glass',
      font: null,
      particles: 'liquid'
    },
    classic: {
      name: 'Liquid Glass',
      font: null,
      particles: 'liquid'
    }
  };

  var particleAnimId = null;
  var particleCanvas = null;
  var particleCtx = null;
  var particles = [];
  var currentParticleMode = null;
  var windVelocity = 0;
  var lastPointerX = null;
  var lastPointerY = null;
  var lastFrameTime = 0;
  var frameInterval = 1000 / 38; // 38fps cap keeps GPU light while running smoothly on scroll

  // Ultra-lightweight interactive snowdrift heightmaps (Winter theme, Homepage ONLY)
  // Bottom bank renders in fixed particleCanvas; .stat-strip snow cap renders in a
  // document-absolute DPR-crisp canvas (#winter-cap-canvas) with its own 60/120Hz rAF loop!
  var DRIFT_BINS = 72;
  var DRIFT_CAP_H = 76;
  var CAP_FLOOR = 1.6;
  var driftBottom = null;
  var driftBottomCanvas = null;
  var driftBottomCtx = null;
  var driftBottomDirty = true;
  var driftBottomLight = null;
  var driftCap = null;
  var driftCapCanvas = null;
  var driftCapCtx = null;
  var driftCapEl = null;
  var driftCapPos = null;
  var driftCapDpr = 1;
  var touchMoveBound = false;
  var driftFrameCount = 0;
  var driftPuffs = [];
  var capPuffs = [];
  var driftResizeBound = false;
  var snowListenersBound = false;
  var snowBalls = []; // { x, drawX, vx, mass, r, targetR, angle, specks }
  var snowMen = [];   // { x, fromX, r1, r2, dir, mergeT, alpha, fadeOut }
  var dragState = null;
  var hoverState = null;
  var hoverCooldownUntil = 0;
  var capAnimId = null;
  var capLastTs = 0;
  var seasonalCapCanvas = null;
  var seasonalCapCtx = null;
  var seasonalCapPos = null;
  var seasonalCapEl = null;
  var seasonalFrameTick = 0;
  var seasonalItems = [];

  function clearSeasonalCap() {
    seasonalItems = [];
    seasonalCapPos = null;
    seasonalCapEl = null;
    if (seasonalCapCanvas) seasonalCapCanvas.style.display = 'none';
  }

  function ensureSeasonalCap(mode) {
    if (!isSnowDriftPage() || (mode !== 'petals' && mode !== 'rain')) {
      clearSeasonalCap();
      return null;
    }
    seasonalFrameTick++;
    // Only query DOM/layout when missing or every ~90 frames (zero forced layout thrash!)
    if (!seasonalCapPos || !seasonalCapEl || !seasonalCapEl.isConnected || seasonalFrameTick % 90 === 0) {
      var el = document.querySelector('.stat-strip');
      if (!el) { clearSeasonalCap(); return null; }
      var r = el.getBoundingClientRect();
      if (r.width < 120 || r.height < 24) { clearSeasonalCap(); return null; }
      if (!seasonalCapCanvas) {
        seasonalCapCanvas = document.createElement('canvas');
        seasonalCapCanvas.id = 'seasonal-cap-canvas';
        seasonalCapCanvas.setAttribute('aria-hidden', 'true');
        seasonalCapCanvas.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:4;contain:strict;transform:translateZ(0);';
        document.body.appendChild(seasonalCapCanvas);
        seasonalCapCtx = seasonalCapCanvas.getContext('2d');
        window.addEventListener('resize', function () { seasonalCapPos = null; }, { passive: true });
      }
      var docLeft = r.left + window.scrollX + 10;
      var docTop = r.top + window.scrollY;
      var w = Math.max(80, Math.round(r.width - 20));
      var h = 28;
      if (!seasonalCapPos || Math.abs(docLeft - seasonalCapPos.left) > 0.5 || Math.abs(docTop - seasonalCapPos.top) > 0.5 || w !== seasonalCapPos.width || seasonalCapCanvas.style.display !== 'block') {
        seasonalCapCanvas.style.display = 'block';
        seasonalCapCanvas.style.left = docLeft + 'px';
        seasonalCapCanvas.style.top = (docTop - h + 4) + 'px';
        seasonalCapCanvas.style.width = w + 'px';
        seasonalCapCanvas.style.height = h + 'px';
        seasonalCapCanvas.width = w;
        seasonalCapCanvas.height = h;
        seasonalCapPos = { left: docLeft, top: docTop, width: w, height: h };
      }
      seasonalCapEl = el;
    }
    if (!seasonalItems.length) {
      var n = mode === 'petals' ? 9 : 7;
      for (var i = 0; i < n; i++) {
        seasonalItems.push(mode === 'petals'
          ? { u: 0.08 + Math.random() * 0.84, rot: (Math.random() - 0.5) * 1.4, phase: Math.random() * 6.28, sz: 4.2 + Math.random() * 2.4, lift: 0 }
          : { u: 0.06 + Math.random() * 0.88, r: 1, maxR: 6 + Math.random() * 5, a: Math.random() * 0.7, speed: 0.04 + Math.random() * 0.03 });
      }
    }
    return seasonalCapPos;
  }

  function drawSeasonalCap(mode, isLight) {
    var pos = ensureSeasonalCap(mode);
    if (!pos || !seasonalCapCtx) return;
    var ctx = seasonalCapCtx, w = pos.width, h = pos.height;
    ctx.clearRect(0, 0, w, h);
    if (mode === 'petals') {
      ctx.fillStyle = isLight ? 'rgba(205, 92, 128, 0.72)' : 'rgba(244, 174, 198, 0.85)';
      for (var i = 0; i < seasonalItems.length; i++) {
        var pt = seasonalItems[i];
        pt.phase += 0.045;
        if (Math.random() < 0.002 && pt.lift === 0) pt.lift = 0.01;
        if (pt.lift > 0) {
          pt.lift += 0.035;
          if (pt.lift >= 1) { pt.lift = 0; pt.u = 0.08 + Math.random() * 0.84; }
        }
        var px = pt.u * w + Math.sin(pt.phase) * (pt.lift ? 14 * pt.lift : 1.5);
        var py = h - 4 - pt.lift * 20;
        ctx.save();
        ctx.globalAlpha = 1 - pt.lift * 0.9;
        ctx.translate(px, py);
        ctx.rotate(pt.rot + Math.sin(pt.phase) * 0.14);
        ctx.beginPath();
        ctx.ellipse(0, 0, pt.sz, pt.sz * 0.54, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    } else if (mode === 'rain') {
      var grad = ctx.createLinearGradient(0, h - 5, 0, h);
      grad.addColorStop(0, 'rgba(170, 215, 205, 0)');
      grad.addColorStop(1, isLight ? 'rgba(60, 110, 96, 0.28)' : 'rgba(165, 215, 200, 0.36)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, h - 5, w, 5);
      ctx.strokeStyle = isLight ? 'rgba(55, 108, 92, 0.52)' : 'rgba(175, 222, 208, 0.62)';
      ctx.lineWidth = 1;
      for (var j = 0; j < seasonalItems.length; j++) {
        var rd = seasonalItems[j];
        rd.r += rd.speed * 2.2;
        if (rd.r >= rd.maxR) {
          rd.r = 1;
          rd.u = 0.06 + Math.random() * 0.88;
        }
        ctx.globalAlpha = Math.max(0, 0.65 * (1 - rd.r / rd.maxR));
        ctx.beginPath();
        ctx.ellipse(rd.u * w, h - 3, rd.r, Math.max(1, rd.r * 0.26), 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  }

  function isSnowDriftPage() {
    var p = (window.location.pathname || '').toLowerCase();
    return /\/home(\.html)?$/.test(p);
  }

  function makeSnowSpecks() {
    return [
      { a: 0.4, d: 0.42, s: 0.12 },
      { a: 2.3, d: 0.52, s: 0.10 },
      { a: 4.1, d: 0.36, s: 0.09 }
    ];
  }

  function clearSnowDrifts() {
    if (capAnimId) {
      cancelAnimationFrame(capAnimId);
      capAnimId = null;
    }
    dragState = null;
    hoverState = null;
    hoverCooldownUntil = 0;
    driftBottom = null;
    driftBottomDirty = true;
    driftCap = null;
    driftPuffs = [];
    capPuffs = [];
    snowBalls = [];
    snowMen = [];
    driftCapEl = null;
    driftCapPos = null;
    if (driftCapCanvas) driftCapCanvas.style.display = 'none';
    bindSnowListeners(false);
  }

  function resetDrifts() {
    if (!isSnowDriftPage()) {
      clearSnowDrifts();
      return;
    }
    var bins = window.innerWidth < 600 ? 60 : 84;
    DRIFT_BINS = bins;
    driftBottom = new Float32Array(bins);
    driftCap = new Float32Array(bins);
    driftPuffs = [];
    capPuffs = [];
    snowBalls = [];
    snowMen = [];
    dragState = null;
    for (var i = 0; i < bins; i++) {
      var t = i / (bins - 1);
      var edge = Math.min(1, t / 0.06, (1 - t) / 0.06);
      driftBottom[i] = 10 + Math.sin(t * Math.PI * 3.1 + 0.4) * 5.2 + Math.cos(t * Math.PI * 6.5) * 2.0;
      driftCap[i] = (4.5 + Math.sin(t * Math.PI) * (9.5 + Math.sin(t * Math.PI * 5.2) * 2.2)) * edge;
    }
    driftCapEl = null;
    driftCapPos = null;
    syncCapCanvasPos();
    bindSnowListeners(true);
    scheduleCapDraw();
  }

  function clampCapU(u, rPx, wPx) {
    var pad = Math.min(0.18, Math.max(0.025, (rPx + 4) / Math.max(60, wPx)));
    return Math.min(1 - pad, Math.max(pad, u));
  }

  function findNearestSnowBall(u, wPx) {
    var nearest = null;
    var bestPx = Infinity;
    for (var i = 0; i < snowBalls.length; i++) {
      var b = snowBalls[i];
      var dPx = Math.abs(b.drawX - u) * wPx;
      var reach = Math.max(18, b.r + 14);
      if (dPx <= reach && dPx < bestPx) {
        bestPx = dPx;
        nearest = b;
      }
    }
    return nearest;
  }

  // Swept continuous harvesting in real px^2 area so ball growth faithfully matches cleared snow
  function harvestSnowRange(u0, u1, halfPx, wPx) {
    if (!driftCap || wPx < 20) return 0;
    var maxIdx = DRIFT_BINS - 1;
    var binW = wPx / maxIdx;
    var loPx = Math.min(u0, u1) * wPx - halfPx;
    var hiPx = Math.max(u0, u1) * wPx + halfPx;
    var i0 = Math.max(0, Math.floor(loPx / binW));
    var i1 = Math.min(maxIdx, Math.ceil(hiPx / binW));
    var centerPx = u1 * wPx;
    var area = 0;
    for (var k = i0; k <= i1; k++) {
      var avail = driftCap[k] - CAP_FLOOR;
      if (avail <= 0.02) continue;
      var binPx = k * binW;
      var distOut = 0;
      if (binPx < Math.min(u0, u1) * wPx) distOut = Math.min(u0, u1) * wPx - binPx;
      else if (binPx > Math.max(u0, u1) * wPx) distOut = binPx - Math.max(u0, u1) * wPx;
      else distOut = Math.abs(binPx - centerPx) * 0.2;
      var falloff = Math.max(0.18, 1 - distOut / Math.max(6, halfPx * 1.15));
      var take = Math.min(avail, avail * 0.88 * falloff);
      driftCap[k] -= take;
      area += take * binW;
    }
    return area;
  }

  function spawnCapPuffs(xPx, yPx, count, spreadVx) {
    for (var i = 0; i < count && capPuffs.length < 28; i++) {
      capPuffs.push({
        x: xPx + (Math.random() - 0.5) * 6,
        y: yPx,
        vx: (Math.random() - 0.5) * spreadVx,
        vy: -(38 + Math.random() * 58),
        r: 1.4 + Math.random() * 1.8,
        a: 0.85
      });
    }
  }

  function mergeSnowBallsIfNeeded(wPx) {
    if (snowBalls.length < 2 || wPx < 40) return false;
    for (var i = 0; i < snowBalls.length; i++) {
      for (var j = i + 1; j < snowBalls.length; j++) {
        var a = snowBalls[i], b = snowBalls[j];
        if (a.r < 3.6 || b.r < 3.6) continue;
        var distPx = Math.abs(a.drawX - b.drawX) * wPx;
        if (distPx <= (a.r + b.r) * 0.9) {
          var big = a.r >= b.r ? a : b;
          var small = a.r >= b.r ? b : a;
          var mx = (big.drawX * 0.72 + small.drawX * 0.28);
          var r1 = Math.min(16.5, Math.max(7.2, big.targetR));
          var r2 = Math.min(11.5, Math.max(4.8, Math.min(r1 * 0.72, small.targetR)));
          var dir = small.drawX >= big.drawX ? -1 : 1;
          snowMen.push({
            x: mx,
            baseFromX: big.drawX,
            headFromX: small.drawX,
            r1: r1,
            r2: r2,
            dir: dir,
            mergeT: 0,
            alpha: 1,
            fadeOut: false
          });
          if (snowMen.length > 3) {
            snowMen[0].fadeOut = true;
          }
          snowBalls.splice(j, 1);
          snowBalls.splice(i, 1);
          var gy = DRIFT_CAP_H - 6;
          spawnCapPuffs(mx * wPx, gy - r1, 8, 95);
          return true;
        }
      }
    }
    return false;
  }

  function drawSnowBallAndMen(ctx, w, h, isLight) {
    var shadowBase = isLight ? '#d1deec' : '#cbd5e2';
    var fillCol = isLight ? '#ffffff' : '#f6f8fb';
    var outlineCol = isLight ? 'rgba(110, 145, 185, 0.28)' : 'rgba(255, 255, 255, 0.32)';
    var dimpleCol = isLight ? 'rgba(130, 160, 198, 0.24)' : 'rgba(150, 168, 192, 0.24)';
    var contactCol = isLight ? 'rgba(95, 125, 165, 0.22)' : 'rgba(0, 0, 0, 0.22)';

    function getGroundY(u) {
      var ci = Math.min(DRIFT_BINS - 1, Math.max(0, Math.round(u * (DRIFT_BINS - 1))));
      return h - 2 - Math.max(CAP_FLOOR, driftCap ? driftCap[ci] : CAP_FLOOR) * 0.58;
    }

    function drawSphere(cx, cy, r, angle, specks, sx, sy) {
      ctx.save();
      ctx.translate(cx, cy);
      if (sx && sy) ctx.scale(sx, sy);
      // Matte shadow base
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = shadowBase;
      ctx.fill();
      // Lit upper-left body
      ctx.beginPath();
      ctx.arc(-r * 0.11, -r * 0.12, r * 0.89, 0, Math.PI * 2);
      ctx.fillStyle = fillCol;
      ctx.fill();
      // Rotating snow dimples (clamped inside sphere — zero ctx.clip() mask allocation!)
      if (specks && r >= 4) {
        var ang = angle || 0;
        ctx.fillStyle = dimpleCol;
        for (var sp = 0; sp < specks.length; sp++) {
          var s = specks[sp];
          var px = Math.cos(s.a + ang) * s.d * r;
          var py = Math.sin(s.a + ang) * s.d * r;
          ctx.beginPath();
          ctx.arc(px, py, Math.max(0.7, r * s.s), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.strokeStyle = outlineCol;
      ctx.lineWidth = 0.7;
      ctx.stroke();
      ctx.restore();
    }

    // Draw parked / rolling snowballs
    for (var i = 0; i < snowBalls.length; i++) {
      var b = snowBalls[i];
      if (b.r < 0.8) continue;
      var bx = b.drawX * w;
      var gy = getGroundY(b.drawX);
      // Soft ground contact shadow
      ctx.fillStyle = contactCol;
      ctx.beginPath();
      ctx.ellipse(bx, gy + 1.2, b.r * 0.82, Math.max(1.2, b.r * 0.2), 0, 0, Math.PI * 2);
      ctx.fill();
      drawSphere(bx, gy - b.r + 1.8, b.r, b.angle, b.specks);
    }

    // Draw merged snowmen with smooth arc-stack + bounce
    for (var m = 0; m < snowMen.length; m++) {
      var sm = snowMen[m];
      var t = Math.min(1, sm.mergeT);
      var easeOut = 1 - Math.pow(1 - t, 3);
      var landBounce = t < 0.65 ? 0 : Math.sin(((t - 0.65) / 0.35) * Math.PI);
      var sx = (sm.baseFromX + (sm.x - sm.baseFromX) * easeOut) * w;
      var gyS = getGroundY(sm.baseFromX + (sm.x - sm.baseFromX) * easeOut);
      var r1 = sm.r1;
      var r2 = sm.r2;
      var squashX = 1 + landBounce * 0.1;
      var squashY = 1 - landBounce * 0.1;
      var bodyY = gyS - r1 * squashY + 1.8;

      var headTargetX = sm.x * w;
      var headTargetY = bodyY - r1 * squashY - r2 * 0.66;
      var headStartX = sm.headFromX * w;
      var headStartY = gyS - r2 + 1.8;
      var arcLift = Math.sin(t * Math.PI) * (r1 * 1.15 + 10);
      var hx = headStartX + (headTargetX - headStartX) * easeOut;
      var hy = headStartY + (headTargetY - headStartY) * easeOut - arcLift * (1 - t * 0.35);

      ctx.save();
      ctx.globalAlpha = Math.max(0, sm.alpha);

      // Contact shadow
      ctx.fillStyle = contactCol;
      ctx.beginPath();
      ctx.ellipse(sx, gyS + 1.2, r1 * 0.9, Math.max(1.4, r1 * 0.2), 0, 0, Math.PI * 2);
      ctx.fill();

      // Stick arms grow out after head lands
      if (t > 0.55) {
        var armP = Math.min(1, (t - 0.55) / 0.45);
        ctx.strokeStyle = '#6c4f3d';
        ctx.lineWidth = 1.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(sx - r1 * 0.78, bodyY - r1 * 0.12);
        ctx.lineTo(sx - r1 * (0.78 + 0.68 * armP), bodyY - r1 * (0.12 + 0.48 * armP));
        ctx.moveTo(sx + r1 * 0.78, bodyY - r1 * 0.12);
        ctx.lineTo(sx + r1 * (0.78 + 0.68 * armP), bodyY - r1 * (0.12 + 0.48 * armP));
        ctx.stroke();
      }

      drawSphere(sx, bodyY, r1, 0, null, squashX, squashY);
      drawSphere(hx, hy, r2, t * 2.2, null, 1, 1);

      // Coal eyes, carrot nose, buttons fade in smoothly
      if (t > 0.45) {
        ctx.globalAlpha = Math.max(0, sm.alpha * Math.min(1, (t - 0.45) / 0.4));
        ctx.fillStyle = '#22262d';
        ctx.beginPath();
        ctx.arc(hx - r2 * 0.28 * sm.dir + 0.5 * sm.dir, hy - r2 * 0.16, Math.max(1.05, r2 * 0.12), 0, Math.PI * 2);
        ctx.arc(hx + r2 * 0.28 * sm.dir + 0.5 * sm.dir, hy - r2 * 0.16, Math.max(1.05, r2 * 0.12), 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#f07b2d';
        ctx.beginPath();
        ctx.moveTo(hx + sm.dir * 0.4, hy + r2 * 0.04);
        ctx.lineTo(hx + sm.dir * (r2 * 0.74), hy + r2 * 0.16);
        ctx.lineTo(hx + sm.dir * 0.4, hy + r2 * 0.28);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#22262d';
        ctx.beginPath();
        ctx.arc(sx, bodyY - r1 * 0.22, Math.max(0.95, r1 * 0.085), 0, Math.PI * 2);
        ctx.arc(sx, bodyY + r1 * 0.22, Math.max(0.95, r1 * 0.085), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Native-speed snow spray puffs
    if (capPuffs.length > 0) {
      ctx.fillStyle = isLight ? '#f8fbff' : '#f5f7fa';
      for (var pf = 0; pf < capPuffs.length; pf++) {
        var puff = capPuffs[pf];
        ctx.globalAlpha = Math.max(0, puff.a);
        ctx.beginPath();
        ctx.arc(puff.x, puff.y, puff.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }

  function relaxDrift(arr, maxH) {
    if (!arr) return false;
    var moved = false;
    for (var i = 1; i < arr.length - 1; i++) {
      var avgN = (arr[i - 1] + arr[i + 1]) * 0.5;
      if (arr[i] - avgN > 4.2) {
        var spill = (arr[i] - avgN - 4.2) * 0.34;
        arr[i] -= spill;
        arr[i - 1] += spill * 0.5;
        arr[i + 1] += spill * 0.5;
        if (spill > 0.08) moved = true;
      }
      if (arr[i] < 0) arr[i] = 0;
      if (arr[i] > maxH) arr[i] = maxH;
    }
    return moved;
  }

  function findSnowAnchorEl() {
    if (!isSnowDriftPage()) return null;
    var el = document.querySelector('.stat-strip');
    if (!el) return null;
    var r = el.getBoundingClientRect();
    return (r.width > 120 && r.height > 24) ? el : null;
  }

  function ensureCapCanvas() {
    if (driftCapCanvas) return driftCapCanvas;
    driftCapCanvas = document.createElement('canvas');
    driftCapCanvas.id = 'winter-cap-canvas';
    driftCapCanvas.setAttribute('aria-hidden', 'true');
    driftCapCanvas.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:4;contain:strict;transform:translateZ(0);';
    document.body.appendChild(driftCapCanvas);
    driftCapCtx = driftCapCanvas.getContext('2d');
    if (!driftResizeBound) {
      driftResizeBound = true;
      window.addEventListener('resize', function () {
        syncCapCanvasPos();
        scheduleCapDraw();
      }, { passive: true });
    }
    return driftCapCanvas;
  }

  function syncCapCanvasPos() {
    if (currentParticleMode !== 'snow' || !isSnowDriftPage()) {
      if (driftCapCanvas) driftCapCanvas.style.display = 'none';
      return;
    }
    var el = findSnowAnchorEl();
    if (!el) {
      if (driftCapCanvas) driftCapCanvas.style.display = 'none';
      driftCapEl = null;
      driftCapPos = null;
      return;
    }
    var r = el.getBoundingClientRect();
    var docLeft = r.left + window.scrollX + 8;
    var docTop = r.top + window.scrollY;
    var w = Math.max(80, Math.round(r.width - 16));
    var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    var c = ensureCapCanvas();
    var bw = Math.round(w * dpr);
    var bh = Math.round(DRIFT_CAP_H * dpr);
    var newTop = docTop - DRIFT_CAP_H + 2;
    if (!driftCapPos || Math.abs(docLeft - driftCapPos.left) > 0.5 || Math.abs(docTop - driftCapPos.top) > 0.5 || w !== driftCapPos.width || c.style.display !== 'block') {
      c.style.display = 'block';
      c.style.left = docLeft + 'px';
      c.style.top = newTop + 'px';
      c.style.width = w + 'px';
      c.style.height = DRIFT_CAP_H + 'px';
    }
    if (c.width !== bw || c.height !== bh || driftCapDpr !== dpr) {
      c.width = bw;
      c.height = bh;
      driftCapDpr = dpr;
      if (driftCapCtx) driftCapCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    driftCapEl = el;
    driftCapPos = { left: docLeft, top: docTop, width: w };
  }

  function scheduleCapDraw() {
    if (currentParticleMode !== 'snow' || !isSnowDriftPage() || !driftCap || document.hidden) return;
    if (!capAnimId) {
      capLastTs = 0;
      capAnimId = requestAnimationFrame(stepCapFrame);
    }
  }

  function stepCapFrame(ts) {
    capAnimId = null;
    if (currentParticleMode !== 'snow' || !isSnowDriftPage() || !driftCap || !driftCapCanvas || !driftCapCtx) return;
    if (driftCapCanvas.style.display === 'none') return;

    var dt = capLastTs ? Math.min(0.05, Math.max(0.001, (ts - capLastTs) / 1000)) : (1 / 60);
    capLastTs = ts;
    var dtMs = dt * 1000;
    var w = driftCapPos ? driftCapPos.width : parseFloat(driftCapCanvas.style.width) || 300;
    var h = DRIFT_CAP_H;
    var keepRunning = !!(
      (dragState && dragState.locked && dragState.mode === 'cap') ||
      (hoverState && hoverState.mode === 'cap')
    );

    // Coast, ease, rotate & harvest snowballs at native 60/120Hz
    var posSmooth = 1 - Math.exp(-dt * 28);
    var radSmooth = 1 - Math.exp(-dt * 18);
    var vxDamp = Math.exp(-dt * 4.2);

    for (var i = 0; i < snowBalls.length; i++) {
      var b = snowBalls[i];
      var isHeld = (dragState && dragState.ball === b) || (hoverState && hoverState.ball === b);
      if (!isHeld) {
        if (Math.abs(b.vx) > 0.004) {
          var prevU = b.x;
          var dxPx = b.vx * dtMs;
          var nextU = b.x + dxPx / Math.max(60, w);
          var clampedU = clampCapU(nextU, b.r, w);
          if (clampedU !== nextU) {
            b.vx *= -0.22; // gentle stop/bounce at card corner
          }
          var actualDx = (clampedU - prevU) * w;
          b.x = clampedU;
          var area = harvestSnowRange(prevU, clampedU, Math.max(5, b.r * 0.9), w);
          if (area > 0) {
            b.mass += area * 0.28;
            b.targetR = Math.min(22, Math.sqrt(Math.max(10, b.mass) / Math.PI));
          }
          b.angle += actualDx / Math.max(2.5, b.r);
          b.vx *= vxDamp;
          if (Math.abs(b.vx) > 0.08 && Math.random() < 0.35) {
            spawnCapPuffs(clampedU * w, h - 5, 1, 35);
          }
          keepRunning = true;
        } else {
          b.vx = 0;
        }
      }
      var dX = b.x - b.drawX;
      var dR = b.targetR - b.r;
      if (Math.abs(dX) > 0.0004) {
        b.drawX += dX * posSmooth;
        keepRunning = true;
      } else {
        b.drawX = b.x;
      }
      if (Math.abs(dR) > 0.03) {
        b.r += dR * radSmooth;
        keepRunning = true;
      } else {
        b.r = b.targetR;
      }
    }

    if (mergeSnowBallsIfNeeded(w)) {
      if (dragState && dragState.mode === 'cap') {
        dragState.ball = null;
        dragState.locked = false;
      }
      if (hoverState && hoverState.mode === 'cap') {
        hoverState.ball = null;
        hoverState = null;
      }
      hoverCooldownUntil = performance.now() + 260;
      keepRunning = true;
    }

    // Advance snowman merge pop & fade-out animations
    for (var m = snowMen.length - 1; m >= 0; m--) {
      var sm = snowMen[m];
      if (sm.mergeT < 1) {
        sm.mergeT = Math.min(1, sm.mergeT + dt * 2.5);
        keepRunning = true;
      }
      if (sm.fadeOut) {
        sm.alpha -= dt * 2.2;
        keepRunning = true;
        if (sm.alpha <= 0) snowMen.splice(m, 1);
      }
    }

    // Advance cap snow spray puffs
    for (var pf = capPuffs.length - 1; pf >= 0; pf--) {
      var puff = capPuffs[pf];
      puff.x += puff.vx * dt;
      puff.y += puff.vy * dt;
      puff.vy += 190 * dt;
      puff.a -= dt * 2.0;
      if (puff.a <= 0) {
        capPuffs.splice(pf, 1);
      } else {
        keepRunning = true;
      }
    }

    if (relaxDrift(driftCap, 34)) keepRunning = true;

    // Render crisp DPR snow cap + snowballs + snowmen
    var isLight = document.documentElement.getAttribute('data-theme') === 'light';
    driftCapCtx.clearRect(0, 0, w, h);
    drawLayeredDrift(driftCapCtx, driftCap, 0, h - 1, w, 1, isLight, true);
    drawSnowBallAndMen(driftCapCtx, w, h, isLight);

    if (keepRunning && !document.hidden) {
      capAnimId = requestAnimationFrame(stepCapFrame);
    }
  }

  function plowBottomBank(x0, x1) {
    if (!driftBottom || !particleCanvas) return;
    var vw = window.innerWidth, vh = window.innerHeight;
    var dir = x1 >= x0 ? 1 : -1;
    var force = Math.min(5.2, Math.max(1.4, Math.abs(x1 - x0) * 0.28));
    var lo = Math.max(0, Math.floor((Math.min(x0, x1) / Math.max(1, vw)) * (DRIFT_BINS - 1)) - 1);
    var hi = Math.min(DRIFT_BINS - 1, Math.ceil((Math.max(x0, x1) / Math.max(1, vw)) * (DRIFT_BINS - 1)) + 1);
    for (var idx = lo; idx <= hi; idx++) {
      var take = Math.min(driftBottom[idx], force * 0.72);
      driftBottom[idx] -= take;
      var dest = idx + dir * 2;
      if (dest >= 0 && dest < DRIFT_BINS) driftBottom[dest] = Math.min(42, driftBottom[dest] + take * 0.85);
    }
    var scale = particleCanvas.width / Math.max(1, vw);
    if (driftPuffs.length < 18) {
      driftPuffs.push({ x: x1 * scale, y: (vh - 14) * scale, vx: dir * (1 + Math.random() * 1.5), vy: -(1 + Math.random() * 1.4), r: 1.8 + Math.random() * 1.6, a: 0.9 });
    }
  }

  function releaseCapBall(state) {
    if (!state || state.mode !== 'cap' || !state.ball || snowBalls.indexOf(state.ball) === -1) return;
    var v = Math.max(-0.42, Math.min(0.42, state.velPxMs * 0.85));
    state.ball.vx = Math.abs(v) > 0.03 ? v : 0;
    scheduleCapDraw();
  }

  function setTouchMoveGuard(active) {
    if (active && !touchMoveBound) {
      touchMoveBound = true;
      window.addEventListener('touchmove', onSnowTouchMove, { passive: false });
    } else if (!active && touchMoveBound) {
      touchMoveBound = false;
      window.removeEventListener('touchmove', onSnowTouchMove);
    }
  }

  function advanceCapState(state, clientX, capLeft, w) {
    var rawU = Math.min(0.98, Math.max(0.02, (clientX - capLeft) / Math.max(1, w)));
    var prevU = state.lastU;
    var dxPx = clientX - state.lastX;
    var now = performance.now();
    var dtMs = Math.max(4, now - state.lastTime);
    state.velPxMs = state.velPxMs * 0.65 + (dxPx / dtMs) * 0.35;

    if (!state.ball || snowBalls.indexOf(state.ball) === -1) {
      state.accumPx += Math.abs(dxPx);
      state.pendingArea += harvestSnowRange(prevU, rawU, 5, w);
      if (state.accumPx >= 6) {
        var initMass = Math.max(12, state.pendingArea * 0.28);
        var initR = Math.min(4.2, Math.sqrt(initMass / Math.PI));
        var spawnU = clampCapU(rawU, initR, w);
        var newBall = {
          x: spawnU,
          drawX: spawnU,
          vx: 0,
          mass: initMass,
          r: Math.max(1.6, initR * 0.72),
          targetR: Math.max(2.2, initR),
          angle: 0,
          specks: makeSnowSpecks()
        };
        snowBalls.push(newBall);
        if (snowBalls.length > 5) snowBalls.shift();
        state.ball = newBall;
      }
    } else {
      var ball = state.ball;
      var clampedU = clampCapU(rawU, ball.r, w);
      var sweptPx = (clampedU - prevU) * w;
      ball.x = clampedU;
      ball.vx = 0;
      var area = harvestSnowRange(prevU, clampedU, Math.max(5, ball.r * 0.92), w);
      if (area > 0) {
        ball.mass += area * 0.28;
        ball.targetR = Math.min(22, Math.sqrt(Math.max(10, ball.mass) / Math.PI));
      }
      ball.angle += sweptPx / Math.max(2.5, ball.r);
      if (Math.abs(dxPx) > 4 && Math.random() < 0.35) {
        spawnCapPuffs(clampedU * w, DRIFT_CAP_H - 5, 1, 42);
      }
    }

    state.lastX = clientX;
    state.lastU = rawU;
    state.lastTime = now;
    scheduleCapDraw();
  }

  function getCachedCapViewport() {
    if (!driftCapPos || !driftCapEl || !driftCapEl.isConnected) return null;
    return {
      left: driftCapPos.left - window.scrollX,
      top: driftCapPos.top - window.scrollY,
      width: driftCapPos.width
    };
  }

  function onSnowPointerDown(e) {
    if (currentParticleMode !== 'snow' || !isSnowDriftPage() || !driftBottom) return;
    if (e.pointerType !== 'touch') return; // mouse/pen work directly on hover

    var vp = getCachedCapViewport();
    if (vp && e.clientX >= vp.left - 16 && e.clientX <= vp.left + vp.width + 16 && e.clientY >= vp.top - 52 && e.clientY <= vp.top + 24) {
      var u = Math.min(0.98, Math.max(0.02, (e.clientX - vp.left) / Math.max(1, vp.width)));
      dragState = {
        id: e.pointerId,
        type: e.pointerType,
        mode: 'cap',
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastU: u,
        lastTime: performance.now(),
        accumPx: 0,
        pendingArea: 0,
        velPxMs: 0,
        locked: false,
        ball: findNearestSnowBall(u, vp.width)
      };
      setTouchMoveGuard(true);
      return;
    }

    if (e.clientY > window.innerHeight - 76) {
      dragState = {
        id: e.pointerId,
        type: e.pointerType,
        mode: 'bottom',
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        locked: false
      };
    }
  }

  function onSnowPointerMove(e) {
    if (currentParticleMode !== 'snow' || !isSnowDriftPage()) { dragState = null; hoverState = null; setTouchMoveGuard(false); return; }

    // Mouse / pen hover-to-roll (ZERO getBoundingClientRect calls!)
    if (e.pointerType !== 'touch') {
      var vp = getCachedCapViewport();
      var inCap = !!(vp && e.clientX >= vp.left - 16 && e.clientX <= vp.left + vp.width + 16 && e.clientY >= vp.top - 52 && e.clientY <= vp.top + 24);
      if (inCap) {
        if (performance.now() < hoverCooldownUntil) return;
        if (!hoverState || hoverState.mode !== 'cap') {
          var u0 = Math.min(0.98, Math.max(0.02, (e.clientX - vp.left) / Math.max(1, vp.width)));
          hoverState = {
            mode: 'cap',
            lastX: e.clientX,
            lastU: u0,
            lastTime: performance.now(),
            accumPx: 0,
            pendingArea: 0,
            velPxMs: 0,
            ball: findNearestSnowBall(u0, vp.width)
          };
          return;
        }
        advanceCapState(hoverState, e.clientX, vp.left, vp.width);
        return;
      }
      if (e.clientY > window.innerHeight - 76) {
        if (!hoverState || hoverState.mode !== 'bottom') {
          releaseCapBall(hoverState);
          hoverState = { mode: 'bottom', lastX: e.clientX };
          return;
        }
        if (Math.abs(e.clientX - hoverState.lastX) > 1.5) {
          plowBottomBank(hoverState.lastX, e.clientX);
          driftBottomDirty = true;
          hoverState.lastX = e.clientX;
        }
        return;
      }
      if (hoverState) {
        releaseCapBall(hoverState);
        hoverState = null;
      }
      return;
    }

    // Touch swipe-to-roll (keeps vertical page scrolling smooth)
    if (!dragState || e.pointerId !== dragState.id) return;

    var dxTotal = e.clientX - dragState.startX;
    var dyTotal = e.clientY - dragState.startY;
    if (!dragState.locked) {
      if (Math.abs(dyTotal) > 8 && Math.abs(dyTotal) > Math.abs(dxTotal) * 1.15) {
        dragState = null;
        setTouchMoveGuard(false);
        return;
      }
      if (Math.abs(dxTotal) < 6 || Math.abs(dxTotal) < Math.abs(dyTotal) * 0.9) return;
      dragState.locked = true;
      dragState.lastX = e.clientX;
      dragState.lastTime = performance.now();
      var vp0 = getCachedCapViewport();
      if (dragState.mode === 'cap' && vp0) {
        dragState.lastU = Math.min(0.98, Math.max(0.02, (e.clientX - vp0.left) / Math.max(1, vp0.width)));
      }
    }

    if (dragState.mode === 'bottom') {
      plowBottomBank(dragState.lastX, e.clientX);
      driftBottomDirty = true;
      dragState.lastX = e.clientX;
      return;
    }

    var vp2 = getCachedCapViewport();
    if (!vp2) return;
    advanceCapState(dragState, e.clientX, vp2.left, vp2.width);
  }

  function onSnowPointerUp(e) {
    if (!dragState || e.pointerId !== dragState.id) return;
    if (dragState.locked) releaseCapBall(dragState);
    dragState = null;
    setTouchMoveGuard(false);
  }

  function onSnowPointerLeave() {
    if (hoverState) {
      releaseCapBall(hoverState);
      hoverState = null;
    }
  }

  function onSnowTouchMove(e) {
    if (dragState && dragState.locked && dragState.mode === 'cap' && e.cancelable) {
      e.preventDefault();
    }
  }

  function bindSnowListeners(active) {
    if (active && !snowListenersBound) {
      snowListenersBound = true;
      window.addEventListener('pointerdown', onSnowPointerDown, { passive: true });
      window.addEventListener('pointermove', onSnowPointerMove, { passive: true });
      window.addEventListener('pointerup', onSnowPointerUp, { passive: true });
      window.addEventListener('pointercancel', onSnowPointerUp, { passive: true });
      document.addEventListener('pointerleave', onSnowPointerLeave, { passive: true });
    } else if (!active && snowListenersBound) {
      snowListenersBound = false;
      window.removeEventListener('pointerdown', onSnowPointerDown);
      window.removeEventListener('pointermove', onSnowPointerMove);
      window.removeEventListener('pointerup', onSnowPointerUp);
      window.removeEventListener('pointercancel', onSnowPointerUp);
      document.removeEventListener('pointerleave', onSnowPointerLeave);
      setTouchMoveGuard(false);
    }
  }

  function drawLayeredDrift(ctx, arr, x0, yBase, width, scale, isLight, roundEnds) {
    if (!arr || arr.length < 2) return;
    function trace(factor, phaseShift) {
      ctx.beginPath();
      ctx.moveTo(x0, yBase);
      for (var i = 0; i < arr.length; i++) {
        var t = i / (arr.length - 1);
        var edge = roundEnds ? Math.min(1, t / 0.05, (1 - t) / 0.05) : 1;
        var px = x0 + t * width;
        var hVal = (arr[i] * factor + (phaseShift ? Math.sin(i * 0.42 + phaseShift) * 1.6 : 0)) * edge;
        if (hVal < 0) hVal = 0;
        var py = yBase - hVal * scale;
        if (i === 0) ctx.lineTo(px, py);
        else {
          var prevT = (i - 1) / (arr.length - 1);
          var prevEdge = roundEnds ? Math.min(1, prevT / 0.05, (1 - prevT) / 0.05) : 1;
          var prevX = x0 + prevT * width;
          var prevH = (arr[i - 1] * factor + (phaseShift ? Math.sin((i - 1) * 0.42 + phaseShift) * 1.6 : 0)) * prevEdge;
          if (prevH < 0) prevH = 0;
          var prevY = yBase - prevH * scale;
          ctx.quadraticCurveTo(prevX, prevY, (prevX + px) * 0.5, (prevY + py) * 0.5);
        }
      }
      ctx.lineTo(x0 + width, yBase);
      ctx.closePath();
    }
    trace(0.86, 1.3);
    ctx.fillStyle = isLight ? '#d3dfed' : '#dce3ec';
    ctx.fill();
    trace(1.0, 0);
    ctx.fillStyle = isLight ? '#f8fbff' : '#f5f7fa';
    ctx.fill();
    ctx.strokeStyle = isLight ? 'rgba(130, 165, 205, 0.28)' : 'rgba(255, 255, 255, 0.58)';
    ctx.lineWidth = Math.max(0.75, scale * 0.85);
    ctx.stroke();
  }

  // Inject bespoke Harry Potter SVGs (Hogwarts skyline horizon, Marauder corners & Deathly Hallows seal)
  function syncWizardingDecor(active) {
    if (!document.body) return;
    var stage = document.getElementById('hp-decor-stage');
    var divider = document.getElementById('hp-hallows-divider');
    if (!active) {
      if (stage) stage.style.display = 'none';
      if (divider) divider.remove();
      return;
    }
    if (!stage) {
      stage = document.createElement('div');
      stage.id = 'hp-decor-stage';
      stage.className = 'hp-decor-stage';
      stage.setAttribute('aria-hidden', 'true');
      var cornerSvg =
        '<svg viewBox="0 0 80 80" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">' +
        '<path d="M6 68 V18 Q6 6 18 6 H68"/>' +
        '<path d="M12 52 V22 Q12 12 22 12 H52" opacity="0.65"/>' +
        '<path d="M18 6 C22 18 14 26 26 26 C18 22 24 14 34 12" opacity="0.75"/>' +
        '<circle cx="15" cy="15" r="2.2" fill="currentColor"/>' +
        '<path d="M6 42 Q14 36 10 28" opacity="0.55"/></svg>';
      stage.innerHTML =
        '<div class="hp-corner hp-corner-tl">' + cornerSvg + '</div>' +
        '<div class="hp-corner hp-corner-tr">' + cornerSvg + '</div>' +
        '<div class="hp-corner hp-corner-bl">' + cornerSvg + '</div>' +
        '<div class="hp-corner hp-corner-br">' + cornerSvg + '</div>' +
        '<svg class="hp-castle-horizon" viewBox="0 0 1200 220" preserveAspectRatio="xMidYMax meet">' +
        '<g fill="currentColor" opacity="0.7">' +
        '<circle cx="965" cy="48" r="16" opacity="0.22"/>' +
        '<path d="M972 34 A15 15 0 1 0 980 60 A12 12 0 1 1 972 34 Z" opacity="0.7"/>' +
        '<path d="M210 56 Q219 49 228 55 Q237 49 246 56 Q237 53 228 58 Q219 53 210 56 Z" opacity="0.55"/>' +
        '</g>' +
        '<path class="hp-silhouette" d="' +
        'M0 220 L0 192 L45 184 L68 156 L82 184 L120 176 L142 146 L158 178 L210 182 L240 162 L265 185 ' +
        'L320 185 L345 162 L345 142 L358 112 L371 142 L371 168 L398 168 ' +
        'L404 122 L418 74 L432 122 L432 146 L455 146 L462 118 L474 52 L486 118 L486 144 ' +
        'L512 138 L528 96 L546 138 L546 154 L575 154 L584 92 L600 26 L616 92 L616 142 ' +
        'L638 142 L646 108 L658 64 L670 108 L670 148 L698 152 L714 88 L732 152 L732 168 ' +
        'L758 168 L770 132 L784 168 L830 174 L848 154 L872 178 L930 184 ' +
        'L968 186 L992 158 L1012 186 L1056 172 L1074 148 L1092 178 L1145 185 L1200 178 L1200 220 Z"/>' +
        '<g class="hp-win">' +
        '<rect x="415" y="132" width="4" height="8" rx="1"/>' +
        '<rect x="472" y="108" width="4" height="10" rx="1"/>' +
        '<rect x="526" y="118" width="4" height="8" rx="1"/>' +
        '<rect x="597" y="76" width="5" height="12" rx="1.5"/>' +
        '<rect x="598" y="102" width="4" height="9" rx="1"/>' +
        '<rect x="656" y="114" width="4" height="9" rx="1"/>' +
        '<rect x="712" y="128" width="4" height="8" rx="1"/>' +
        '<rect x="556" y="164" width="4" height="7" rx="1"/>' +
        '<rect x="626" y="162" width="4" height="8" rx="1"/>' +
        '</g>' +
        '</svg>';
      document.body.appendChild(stage);
    } else {
      stage.style.display = 'block';
    }
    if (!divider) {
      var header = document.querySelector('main .page-header');
      if (header && header.parentNode) {
        divider = document.createElement('div');
        divider.id = 'hp-hallows-divider';
        divider.className = 'hp-hallows-divider';
        divider.setAttribute('aria-hidden', 'true');
        divider.innerHTML =
          '<i></i>' +
          '<svg viewBox="0 0 28 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">' +
          '<polygon points="14,2 25,21 3,21"/>' +
          '<circle cx="14" cy="14.7" r="6"/>' +
          '<line x1="14" y1="2" x2="14" y2="21"/>' +
          '</svg>' +
          '<i></i>';
        header.parentNode.insertBefore(divider, header.nextSibling);
      }
    }
  }

  // Offscreen cached particle sprite stamps (dark + light theme variants, zero ctx.shadowBlur)
  var PARTICLE_STAMPS = null;
  function getParticleStamps() {
    if (PARTICLE_STAMPS) return PARTICLE_STAMPS;
    function mk(size, drawFn) {
      var c = document.createElement('canvas');
      c.width = size; c.height = size;
      drawFn(c.getContext('2d'), size / 2);
      return c;
    }
    var snowSoftDark = mk(36, function (g, cx) {
      var grad = g.createRadialGradient(cx, cx, 1, cx, cx, cx);
      grad.addColorStop(0, 'rgba(235, 248, 255, 0.95)');
      grad.addColorStop(0.45, 'rgba(200, 235, 255, 0.45)');
      grad.addColorStop(1, 'rgba(180, 225, 255, 0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(cx, cx, cx, 0, Math.PI * 2); g.fill();
    });
    var snowCrispDark = mk(16, function (g, cx) {
      g.fillStyle = 'rgba(235, 248, 255, 0.95)';
      g.beginPath(); g.arc(cx, cx, 4, 0, Math.PI * 2); g.fill();
    });
    var snowSoftLight = mk(36, function (g, cx) {
      var grad = g.createRadialGradient(cx, cx, 1, cx, cx, cx);
      grad.addColorStop(0, 'rgba(56, 136, 214, 0.65)');
      grad.addColorStop(0.5, 'rgba(120, 182, 240, 0.28)');
      grad.addColorStop(1, 'rgba(120, 182, 240, 0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(cx, cx, cx, 0, Math.PI * 2); g.fill();
    });
    var snowCrispLight = mk(16, function (g, cx) {
      g.fillStyle = 'rgba(28, 108, 190, 0.72)';
      g.beginPath(); g.arc(cx, cx, 3.8, 0, Math.PI * 2); g.fill();
    });

    var emberDark = mk(28, function (g, cx) {
      var grad = g.createRadialGradient(cx, cx, 0.5, cx, cx, cx);
      grad.addColorStop(0, 'rgba(255, 245, 200, 1)');
      grad.addColorStop(0.32, 'rgba(235, 190, 85, 0.65)');
      grad.addColorStop(1, 'rgba(212, 168, 67, 0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(cx, cx, cx, 0, Math.PI * 2); g.fill();
    });
    var emberLight = mk(28, function (g, cx) {
      var grad = g.createRadialGradient(cx, cx, 0.5, cx, cx, cx);
      grad.addColorStop(0, 'rgba(166, 98, 16, 0.85)');
      grad.addColorStop(0.4, 'rgba(180, 118, 28, 0.35)');
      grad.addColorStop(1, 'rgba(180, 118, 28, 0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(cx, cx, cx, 0, Math.PI * 2); g.fill();
    });
    var starDark = mk(40, function (g, cx) {
      var glow = g.createRadialGradient(cx, cx, 1, cx, cx, cx);
      glow.addColorStop(0, 'rgba(255, 240, 175, 0.7)');
      glow.addColorStop(0.5, 'rgba(229, 185, 88, 0.25)');
      glow.addColorStop(1, 'rgba(229, 185, 88, 0)');
      g.fillStyle = glow;
      g.beginPath(); g.arc(cx, cx, cx, 0, Math.PI * 2); g.fill();
      var arm = 12;
      g.fillStyle = 'rgba(255, 248, 215, 0.98)';
      g.translate(cx, cx);
      g.beginPath();
      g.moveTo(0, -arm); g.lineTo(arm * 0.24, -arm * 0.24);
      g.lineTo(arm, 0); g.lineTo(arm * 0.24, arm * 0.24);
      g.lineTo(0, arm); g.lineTo(-arm * 0.24, arm * 0.24);
      g.lineTo(-arm, 0); g.lineTo(-arm * 0.24, -arm * 0.24);
      g.closePath(); g.fill();
    });
    var starLight = mk(40, function (g, cx) {
      var glow = g.createRadialGradient(cx, cx, 1, cx, cx, cx);
      glow.addColorStop(0, 'rgba(180, 115, 24, 0.35)');
      glow.addColorStop(1, 'rgba(180, 115, 24, 0)');
      g.fillStyle = glow;
      g.beginPath(); g.arc(cx, cx, cx, 0, Math.PI * 2); g.fill();
      var arm = 11;
      g.fillStyle = 'rgba(148, 86, 12, 0.9)';
      g.translate(cx, cx);
      g.beginPath();
      g.moveTo(0, -arm); g.lineTo(arm * 0.24, -arm * 0.24);
      g.lineTo(arm, 0); g.lineTo(arm * 0.24, arm * 0.24);
      g.lineTo(0, arm); g.lineTo(-arm * 0.24, arm * 0.24);
      g.lineTo(-arm, 0); g.lineTo(-arm * 0.24, -arm * 0.24);
      g.closePath(); g.fill();
    });

    function mkRain(color) {
      return mk(32, function (g) {
        var grad = g.createLinearGradient(0, 0, 0, 30);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(0.65, color);
        grad.addColorStop(1, color);
        g.strokeStyle = grad;
        g.lineWidth = 1.6;
        g.lineCap = 'round';
        g.beginPath(); g.moveTo(16, 2); g.lineTo(13, 30); g.stroke();
      });
    }
    var rainDark = mkRain('rgba(178, 218, 206, 0.72)');
    var rainLight = mkRain('rgba(46, 98, 82, 0.52)');

    function mkPetal(c0, c1) {
      return mk(28, function (g, cx) {
        g.translate(cx, cx);
        var grad = g.createLinearGradient(-8, -10, 8, 10);
        grad.addColorStop(0, c0); grad.addColorStop(1, c1);
        g.fillStyle = grad;
        g.beginPath();
        g.moveTo(0, -10);
        g.bezierCurveTo(9, -6, 10, 6, 0, 10);
        g.bezierCurveTo(-10, 6, -9, -6, 0, -10);
        g.fill();
      });
    }
    var petalDark = mkPetal('rgba(250, 198, 214, 0.9)', 'rgba(232, 146, 174, 0.65)');
    var petalLight = mkPetal('rgba(204, 88, 126, 0.72)', 'rgba(226, 134, 162, 0.5)');

    function mkLeaf(c0, c1) {
      return mk(28, function (g, cx) {
        g.translate(cx, cx);
        g.fillStyle = c0;
        g.beginPath();
        g.moveTo(0, -11);
        g.quadraticCurveTo(8, -2, 0, 11);
        g.quadraticCurveTo(-8, -2, 0, -11);
        g.fill();
        g.strokeStyle = c1; g.lineWidth = 0.9;
        g.beginPath(); g.moveTo(0, -8); g.lineTo(0, 9); g.stroke();
      });
    }
    var leafDark = mkLeaf('rgba(154, 182, 134, 0.75)', 'rgba(220, 232, 205, 0.45)');
    var leafLight = mkLeaf('rgba(78, 112, 62, 0.62)', 'rgba(42, 68, 34, 0.4)');
    var fleckDark = mk(16, function (g, cx) {
      g.fillStyle = 'rgba(214, 194, 145, 0.78)';
      g.beginPath(); g.arc(cx, cx, 3.2, 0, Math.PI * 2); g.fill();
    });
    var fleckLight = mk(16, function (g, cx) {
      g.fillStyle = 'rgba(148, 92, 60, 0.58)';
      g.beginPath(); g.arc(cx, cx, 3.2, 0, Math.PI * 2); g.fill();
    });

    function mkCandle(wax, halo0, halo1) {
      return mk(36, function (g, cx) {
        var grad = g.createRadialGradient(cx, 11, 0.5, cx, 11, 13);
        grad.addColorStop(0, halo0); grad.addColorStop(0.5, halo1); grad.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grad;
        g.beginPath(); g.arc(cx, 11, 13, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#fff5cc';
        g.beginPath();
        g.moveTo(cx, 5); g.quadraticCurveTo(cx + 3.2, 10, cx, 13.5);
        g.quadraticCurveTo(cx - 3.2, 10, cx, 5); g.fill();
        g.fillStyle = wax;
        g.fillRect(cx - 2.3, 14, 4.6, 15);
      });
    }
    var candleDark = mkCandle('rgba(248, 240, 220, 0.92)', 'rgba(255, 224, 132, 0.92)', 'rgba(235, 165, 58, 0.32)');
    var candleLight = mkCandle('rgba(116, 86, 56, 0.72)', 'rgba(218, 128, 22, 0.68)', 'rgba(218, 128, 22, 0.16)');

    function mkSnitch(ball, wing) {
      return mk(44, function (g, cx) {
        g.strokeStyle = wing; g.fillStyle = wing; g.lineWidth = 1.2;
        g.beginPath(); g.moveTo(cx - 4, cx); g.quadraticCurveTo(cx - 14, cx - 10, cx - 20, cx - 4); g.quadraticCurveTo(cx - 12, cx + 1, cx - 4, cx + 1); g.fill();
        g.beginPath(); g.moveTo(cx + 4, cx); g.quadraticCurveTo(cx + 14, cx - 10, cx + 20, cx - 4); g.quadraticCurveTo(cx + 12, cx + 1, cx + 4, cx + 1); g.fill();
        var grad = g.createRadialGradient(cx - 1.5, cx - 1.5, 0.5, cx, cx, 5.5);
        grad.addColorStop(0, '#fff7cc'); grad.addColorStop(1, ball);
        g.fillStyle = grad;
        g.beginPath(); g.arc(cx, cx, 4.8, 0, Math.PI * 2); g.fill();
      });
    }
    var snitchDark = mkSnitch('#d99b26', 'rgba(255, 244, 214, 0.65)');
    var snitchLight = mkSnitch('#b57414', 'rgba(130, 82, 34, 0.45)');

    function mkLiquidDrop(edge, glint) {
      return mk(34, function (g, cx) {
        g.strokeStyle = edge; g.lineWidth = 1.2;
        g.beginPath(); g.arc(cx, cx, 11, 0, Math.PI * 2); g.stroke();
        g.strokeStyle = glint; g.lineWidth = 1.5; g.lineCap = 'round';
        g.beginPath(); g.arc(cx, cx, 8, -2.5, -1.4); g.stroke();
      });
    }
    var liquidDark = mkLiquidDrop('rgba(255, 255, 255, 0.24)', 'rgba(255, 255, 255, 0.58)');
    var liquidLight = mkLiquidDrop('rgba(78, 122, 185, 0.26)', 'rgba(255, 255, 255, 0.85)');

    PARTICLE_STAMPS = {
      dark: {
        snowSoft: snowSoftDark, snowCrisp: snowCrispDark,
        ember: emberDark, star: starDark, candle: candleDark, snitch: snitchDark,
        rain: rainDark, petal: petalDark,
        leaf: leafDark, fleck: fleckDark,
        liquid: liquidDark
      },
      light: {
        snowSoft: snowSoftLight, snowCrisp: snowCrispLight,
        ember: emberLight, star: starLight, candle: candleLight, snitch: snitchLight,
        rain: rainLight, petal: petalLight,
        leaf: leafLight, fleck: fleckLight,
        liquid: liquidLight
      }
    };
    return PARTICLE_STAMPS;
  }

  /* --------------------------------------------------------------------------
     2. Dynamic Ambient Color Extraction
     -------------------------------------------------------------------------- */
  function samplePosterGlow() {
    var img = document.querySelector('.recent-item img, .preview-poster-img, .detail-poster, .poster-img');
    if (!img || !img.complete || img.naturalWidth === 0) return;

    try {
      var canvas = document.createElement('canvas');
      var ctx = canvas.getContext('2d');
      canvas.width = 16;
      canvas.height = 24;
      ctx.drawImage(img, 0, 0, 16, 24);
      var data = ctx.getImageData(0, 0, 16, 24).data;
      var r = 0, g = 0, b = 0, count = 0;

      for (var i = 0; i < data.length; i += 16) {
        var max = Math.max(data[i], data[i + 1], data[i + 2]);
        var min = Math.min(data[i], data[i + 1], data[i + 2]);
        // Extract rich chromatic color (avoid pitch black and pure white)
        if (max > 35 && min < 235) {
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
          count++;
        }
      }

      if (count > 0) {
        r = Math.round(r / count);
        g = Math.round(g / count);
        b = Math.round(b / count);
        var glowRgba = 'rgba(' + r + ',' + g + ',' + b + ', 0.2)';
        document.documentElement.style.setProperty('--ambient-art-glow', glowRgba);
      }
    } catch (e) {
      // Safe cross-origin fallback
    }
  }

  function loadFont(url) {
    if (!url) return;
    var existing = document.getElementById('pl-theme-font');
    if (existing) {
      if (existing.href === url) return;
      existing.href = url;
    } else {
      var link = document.createElement('link');
      link.id = 'pl-theme-font';
      link.rel = 'stylesheet';
      link.href = url;
      document.head.appendChild(link);
    }
  }

  /* --------------------------------------------------------------------------
     3. Advanced Particle Shaders: 3D Aurora Snow & Lumos Wand Sparks
     -------------------------------------------------------------------------- */
  function initParticles(mode) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      stopParticles();
      return;
    }

    if (!mode) {
      stopParticles();
      return;
    }

    currentParticleMode = mode;
    if (!particleCanvas) {
      particleCanvas = document.createElement('canvas');
      particleCanvas.id = 'theme-particles-canvas';
      document.body.appendChild(particleCanvas);
      particleCtx = particleCanvas.getContext('2d');
      window.addEventListener('resize', resizeCanvas, { passive: true });

      // Interactive wind drift (snow interaction uses dedicated press-and-drag listeners)
      window.addEventListener('pointermove', function (e) {
        if (lastPointerX !== null) {
          var delta = e.clientX - lastPointerX;
          windVelocity += delta * 0.008;
          windVelocity = Math.max(-1.5, Math.min(1.5, windVelocity));
        }
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;
      }, { passive: true });
    }

    particleCanvas.style.display = 'block';
    resizeCanvas();
    clearSeasonalCap();
    if (mode === 'snow' && isSnowDriftPage()) resetDrifts();
    else clearSnowDrifts();
    createParticles(mode);

    if (!particleAnimId) {
      loopParticles();
    }
  }

  function resizeCanvas() {
    if (!particleCanvas) return;
    var isMobile = window.innerWidth < 600;
    // Render at half/sub-resolution on mobile, scaled up with CSS: saves 70% pixel fill rate
    var scale = isMobile ? 0.6 : 0.65;
    particleCanvas.width = Math.round(window.innerWidth * scale);
    particleCanvas.height = Math.round(window.innerHeight * scale);
  }

  function stopParticles() {
    if (particleAnimId) {
      cancelAnimationFrame(particleAnimId);
      particleAnimId = null;
    }
    if (particleCanvas) {
      particleCanvas.style.display = 'none';
      if (particleCtx) {
        particleCtx.clearRect(0, 0, particleCanvas.width, particleCanvas.height);
      }
    }
    particles = [];
    clearSnowDrifts();
    clearSeasonalCap();
    currentParticleMode = null;
  }

  function createParticles(mode) {
    var isMobile = window.innerWidth < 600;
    // Ultra-optimized particle count (18 on mobile, 30 on desktop)
    var count = isMobile ? 18 : 30;
    particles = [];
    var w = particleCanvas.width || window.innerWidth;
    var h = particleCanvas.height || window.innerHeight;

    for (var i = 0; i < count; i++) {
      if (mode === 'snow') {
        // 3 Depths: 0 (Far crystal), 1 (Mid crystal), 2 (Near soft flake)
        var depth = Math.random() < 0.2 ? 2 : (Math.random() < 0.6 ? 1 : 0);
        particles.push({
          depth: depth,
          x: Math.random() * w,
          y: Math.random() * h,
          r: depth === 2 ? (Math.random() * 2.5 + 3.2) : (depth === 1 ? (Math.random() * 1.5 + 1.4) : (Math.random() * 0.9 + 0.6)),
          speed: depth === 2 ? (Math.random() * 0.7 + 1.2) : (depth === 1 ? (Math.random() * 0.5 + 0.6) : (Math.random() * 0.3 + 0.3)),
          swing: Math.random() * Math.PI * 2,
          swingSpeed: Math.random() * 0.02 + 0.008,
          alpha: depth === 2 ? 0.35 : (depth === 1 ? 0.75 : 0.45)
        });
      } else if (mode === 'sparkles') {
        // Harry Potter: Enchanted Great Hall Candles, darting Golden Snitches & Lumos stars
        var roll = Math.random();
        var kind = roll < 0.14 ? 'snitch' : (roll < 0.36 ? 'candle' : (roll < 0.64 ? 'star' : 'ember'));
        particles.push({
          kind: kind,
          x: Math.random() * w,
          y: kind === 'candle' ? (Math.random() * h * 0.65) : (Math.random() * h),
          r: kind === 'snitch' ? (Math.random() * 4 + 18) : (kind === 'candle' ? (Math.random() * 5 + 22) : (kind === 'star' ? (Math.random() * 1.6 + 2.2) : (Math.random() * 1.5 + 0.9))),
          speed: kind === 'snitch' ? (Math.random() * 1.2 + 1.1) : (kind === 'candle' ? (Math.random() * 0.25 + 0.15) : (Math.random() * 0.45 + 0.25)),
          dir: Math.random() < 0.5 ? 1 : -1,
          swing: Math.random() * Math.PI * 2,
          swingSpeed: Math.random() * 0.03 + 0.014,
          alpha: kind === 'candle' || kind === 'snitch' ? (Math.random() * 0.25 + 0.7) : (Math.random() * 0.7 + 0.25),
          pulse: Math.random() * 0.03 + 0.012
        });
      } else if (mode === 'liquid') {
        // Subtle floating optical glass refraction droplets
        particles.push({
          x: Math.random() * w,
          y: Math.random() * h,
          r: Math.random() * 10 + 14,
          speed: Math.random() * 0.32 + 0.18,
          swing: Math.random() * Math.PI * 2,
          swingSpeed: Math.random() * 0.015 + 0.008,
          alpha: Math.random() * 0.3 + 0.28
        });
      } else if (mode === 'rain') {
        // Kyoto Rain streaks + soft puddle ripples
        var isRipple = i < Math.max(3, Math.floor(count * 0.2));
        particles.push({
          isRipple: isRipple,
          x: Math.random() * w,
          y: isRipple ? (h * (0.76 + Math.random() * 0.22)) : (Math.random() * h),
          r: isRipple ? (Math.random() * 10 + 3) : (Math.random() * 0.4 + 0.85),
          maxR: Math.random() * 14 + 14,
          speed: Math.random() * 3.2 + 5.8,
          alpha: isRipple ? (Math.random() * 0.35 + 0.15) : (Math.random() * 0.35 + 0.35)
        });
      } else if (mode === 'petals') {
        // Midnight Sakura gently swaying petals
        particles.push({
          x: Math.random() * w,
          y: Math.random() * h,
          r: Math.random() * 3.5 + 6,
          speedY: Math.random() * 0.6 + 0.55,
          speedX: Math.random() * 0.35 + 0.2,
          rot: Math.random() * Math.PI * 2,
          rotSpeed: (Math.random() - 0.5) * 0.035,
          swing: Math.random() * Math.PI * 2,
          swingSpeed: Math.random() * 0.022 + 0.01,
          alpha: Math.random() * 0.35 + 0.45
        });
      } else if (mode === 'herbarium') {
        // Pressed botanical leaves and faint warm dust flecks
        var isLeaf = Math.random() < 0.45;
        particles.push({
          isLeaf: isLeaf,
          x: Math.random() * w,
          y: Math.random() * h,
          r: isLeaf ? (Math.random() * 3.2 + 5.5) : (Math.random() * 2 + 2.5),
          speed: Math.random() * 0.32 + 0.2,
          rot: Math.random() * Math.PI * 2,
          rotSpeed: (Math.random() - 0.5) * 0.015,
          swing: Math.random() * Math.PI * 2,
          swingSpeed: Math.random() * 0.015 + 0.008,
          alpha: Math.random() * 0.35 + 0.35
        });
      }
    }
  }

  function loopParticles(timestamp) {
    if (!currentParticleMode || !particleCtx || !particleCanvas) return;
    particleAnimId = requestAnimationFrame(loopParticles);

    // Throttle to 38fps target (runs smoothly right through touch scroll)
    if (timestamp && (timestamp - lastFrameTime < frameInterval)) return;
    lastFrameTime = timestamp || 0;

    var w = particleCanvas.width;
    var h = particleCanvas.height;
    particleCtx.clearRect(0, 0, w, h);

    // Dampen interactive wind velocity
    windVelocity *= 0.96;

    var isLight = document.documentElement.getAttribute('data-theme') === 'light';
    var stamps = getParticleStamps()[isLight ? 'light' : 'dark'];
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];

      if (currentParticleMode === 'snow') {
        p.y += p.speed;
        p.swing += p.swingSpeed;
        p.x += Math.sin(p.swing) * (p.depth + 0.6) + windVelocity;

        if (p.y > h + 10) {
          if (driftBottom) {
            var bi = Math.min(DRIFT_BINS - 1, Math.max(0, Math.floor((p.x / Math.max(1, w)) * DRIFT_BINS)));
            driftBottom[bi] = Math.min(42, driftBottom[bi] + 1.2);
            driftBottomDirty = true;
          }
          p.y = -8;
          p.x = Math.random() * w;
        }
        if (p.x > w + 10) p.x = -8;
        if (p.x < -10) p.x = w + 8;

        particleCtx.globalAlpha = p.alpha;
        if (p.depth === 2) {
          var sSoft = p.r * 3.4;
          particleCtx.drawImage(stamps.snowSoft, p.x - sSoft * 0.5, p.y - sSoft * 0.5, sSoft, sSoft);
        } else {
          var sCrisp = p.r * 3.2;
          particleCtx.drawImage(stamps.snowCrisp, p.x - sCrisp * 0.5, p.y - sCrisp * 0.5, sCrisp, sCrisp);
        }

      } else if (currentParticleMode === 'sparkles') {
        p.swing += p.swingSpeed;
        if (p.kind === 'snitch') {
          p.x += p.speed * p.dir + windVelocity * 0.8;
          p.y += Math.sin(p.swing * 1.8) * 1.1;
          if (p.x > w + 28) { p.x = -24; p.y = Math.random() * h * 0.75; }
          if (p.x < -28) { p.x = w + 24; p.y = Math.random() * h * 0.75; }
          particleCtx.globalAlpha = p.alpha;
          particleCtx.drawImage(stamps.snitch, p.x - p.r * 0.5, p.y - p.r * 0.5, p.r, p.r);
        } else if (p.kind === 'candle') {
          p.y += Math.sin(p.swing) * 0.25;
          p.x += windVelocity * 0.2;
          if (p.x > w + 20) p.x = -16;
          if (p.x < -20) p.x = w + 16;
          particleCtx.globalAlpha = Math.max(0.45, Math.min(0.95, p.alpha + Math.sin(p.swing * 3) * 0.08));
          particleCtx.drawImage(stamps.candle, p.x - p.r * 0.5, p.y - p.r * 0.5, p.r, p.r);
        } else {
          p.y -= p.speed;
          p.x += Math.cos(p.swing) * 0.45 + (windVelocity * 0.5);
          p.alpha += Math.sin(p.swing * 2) * p.pulse;
          if (p.y < -12) { p.y = h + 10; p.x = Math.random() * w; }
          particleCtx.globalAlpha = Math.max(0.12, Math.min(0.95, p.alpha));
          if (p.kind === 'star') {
            var sStar = p.r * 5.2;
            particleCtx.drawImage(stamps.star, p.x - sStar * 0.5, p.y - sStar * 0.5, sStar, sStar);
          } else {
            var sDot = p.r * 5.4;
            particleCtx.drawImage(stamps.ember, p.x - sDot * 0.5, p.y - sDot * 0.5, sDot, sDot);
          }
        }
      } else if (currentParticleMode === 'liquid') {
        p.y -= p.speed;
        p.swing += p.swingSpeed;
        p.x += Math.sin(p.swing) * 0.35 + windVelocity * 0.45;
        if (p.y < -20) { p.y = h + 18; p.x = Math.random() * w; }
        particleCtx.globalAlpha = p.alpha;
        particleCtx.drawImage(stamps.liquid, p.x - p.r * 0.5, p.y - p.r * 0.5, p.r, p.r);
      } else if (currentParticleMode === 'rain') {
        if (p.isRipple) {
          p.r += 0.35;
          p.alpha = Math.max(0, 0.36 * (1 - p.r / p.maxR));
          if (p.r >= p.maxR) {
            p.r = 2;
            p.x = Math.random() * w;
            p.y = h * (0.76 + Math.random() * 0.22);
          }
          particleCtx.globalAlpha = p.alpha;
          particleCtx.strokeStyle = isLight ? 'rgba(46, 98, 82, 0.65)' : 'rgba(165, 208, 194, 0.6)';
          particleCtx.lineWidth = 1;
          particleCtx.beginPath();
          particleCtx.ellipse(p.x, p.y, p.r, p.r * 0.36, 0, 0, Math.PI * 2);
          particleCtx.stroke();
        } else {
          p.y += p.speed * 2.1;
          p.x += -0.65 + windVelocity * 0.65;
          if (p.y > h + 20) {
            p.y = -24;
            p.x = Math.random() * (w + 40);
          }
          if (p.x < -20) p.x = w + 10;
          particleCtx.globalAlpha = p.alpha;
          var rs = 26 * p.r;
          particleCtx.drawImage(stamps.rain, p.x - rs * 0.5, p.y - rs * 0.5, rs, rs);
        }
      } else if (currentParticleMode === 'petals') {
        p.y += p.speedY;
        p.swing += p.swingSpeed;
        p.x += p.speedX + Math.sin(p.swing) * 0.8 + windVelocity * 0.85;
        p.rot += p.rotSpeed;
        if (p.y > h + 16) {
          p.y = -14;
          p.x = Math.random() * w;
        }
        if (p.x > w + 16) p.x = -12;
        if (p.x < -16) p.x = w + 12;
        particleCtx.globalAlpha = p.alpha;
        particleCtx.save();
        particleCtx.translate(p.x, p.y);
        particleCtx.rotate(p.rot);
        var ps = p.r * 2.1;
        particleCtx.drawImage(stamps.petal, -ps * 0.5, -ps * 0.5, ps, ps);
        particleCtx.restore();
      } else if (currentParticleMode === 'herbarium') {
        p.y += p.speed;
        p.swing += p.swingSpeed;
        p.x += Math.cos(p.swing) * 0.35 + windVelocity * 0.4;
        p.rot += p.rotSpeed;
        if (p.y > h + 14) {
          p.y = -12;
          p.x = Math.random() * w;
        }
        if (p.x > w + 14) p.x = -10;
        if (p.x < -14) p.x = w + 10;
        particleCtx.globalAlpha = p.alpha;
        if (p.isLeaf) {
          particleCtx.save();
          particleCtx.translate(p.x, p.y);
          particleCtx.rotate(p.rot);
          var ls = p.r * 2.2;
          particleCtx.drawImage(stamps.leaf, -ls * 0.5, -ls * 0.5, ls, ls);
          particleCtx.restore();
        } else {
          var fs = p.r * 3;
          particleCtx.drawImage(stamps.fleck, p.x - fs * 0.5, p.y - fs * 0.5, fs, fs);
        }
      }
    }
    particleCtx.globalAlpha = 1;

    // #19: Subtle seasonal .stat-strip cap effects for Sakura & Kyoto (Homepage ONLY)
    if ((currentParticleMode === 'petals' || currentParticleMode === 'rain') && isSnowDriftPage()) {
      drawSeasonalCap(currentParticleMode, isLight);
    } else if (seasonalCapCanvas && seasonalCapCanvas.style.display !== 'none') {
      clearSeasonalCap();
    }

    // Render crisp, matte, continuously accumulating interactive snowdrifts (Homepage ONLY)
    if (currentParticleMode === 'snow' && isSnowDriftPage() && driftBottom && driftCap) {
      driftFrameCount++;
      // Re-sync anchor only if missing, disconnected, or every ~90 frames (no forced reflow!)
      if (!driftCapEl || !driftCapEl.isConnected || driftFrameCount % 90 === 0) {
        syncCapCanvasPos();
      }
      // Steady gentle refill (~12Hz) without waking the 60/120Hz interactive cap loop!
      var capRefilled = false;
      if (driftFrameCount % 3 === 0) {
        for (var d = 0; d < 2; d++) {
          var rbi = Math.floor(Math.random() * DRIFT_BINS);
          if (driftBottom[rbi] < 24) { driftBottom[rbi] += 0.35; driftBottomDirty = true; }
          var rci = Math.floor(Math.random() * DRIFT_BINS);
          var edgeBias = Math.min(1, rci / 5, (DRIFT_BINS - 1 - rci) / 5);
          var centerBias = 1 - Math.abs((rci / (DRIFT_BINS - 1)) * 2 - 1);
          var capTarget = (5.5 + centerBias * 12) * edgeBias;
          if (driftCap[rci] < capTarget) {
            driftCap[rci] += 0.35;
            capRefilled = true;
          }
        }
        if (relaxDrift(driftBottom, 42)) driftBottomDirty = true;
      }

      var scale = w / Math.max(1, window.innerWidth);
      var bH = Math.max(48, Math.round(52 * scale));
      if (!driftBottomCanvas) {
        driftBottomCanvas = document.createElement('canvas');
        driftBottomCtx = driftBottomCanvas.getContext('2d');
        driftBottomDirty = true;
      }
      if (driftBottomCanvas.width !== w || driftBottomCanvas.height !== bH || driftBottomLight !== isLight) {
        driftBottomCanvas.width = w;
        driftBottomCanvas.height = bH;
        driftBottomLight = isLight;
        driftBottomDirty = true;
      }
      if (driftBottomDirty && driftBottomCtx) {
        driftBottomCtx.clearRect(0, 0, w, bH);
        drawLayeredDrift(driftBottomCtx, driftBottom, 0, bH, w, scale, isLight, false);
        driftBottomDirty = false;
      }
      // Single cached drawImage instead of 168 quadratic bezier curves per frame!
      particleCtx.drawImage(driftBottomCanvas, 0, h - bH);

      // Draw idle cap refill directly when interactive 60/120Hz loop is sleeping
      if (capRefilled && !capAnimId && driftCapCanvas && driftCapCtx && driftCapCanvas.style.display !== 'none') {
        var cw = driftCapPos ? driftCapPos.width : parseFloat(driftCapCanvas.style.width) || 300;
        driftCapCtx.clearRect(0, 0, cw, DRIFT_CAP_H);
        drawLayeredDrift(driftCapCtx, driftCap, 0, DRIFT_CAP_H - 1, cw, 1, isLight, true);
        drawSnowBallAndMen(driftCapCtx, cw, DRIFT_CAP_H, isLight);
      }

      // Subtle scattered snow puffs from bottom bank dragging
      for (var pf = driftPuffs.length - 1; pf >= 0; pf--) {
        var puff = driftPuffs[pf];
        puff.x += puff.vx;
        puff.y += puff.vy;
        puff.vy += 0.08;
        puff.a -= 0.04;
        if (puff.a <= 0) { driftPuffs.splice(pf, 1); continue; }
        particleCtx.globalAlpha = puff.a;
        particleCtx.fillStyle = isLight ? '#f4f8fc' : '#f5f7fa';
        particleCtx.beginPath();
        particleCtx.arc(puff.x, puff.y, puff.r, 0, Math.PI * 2);
        particleCtx.fill();
      }
      particleCtx.globalAlpha = 1;
    }
  }

  // Handle tab visibility to save 100% battery when in background
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (particleAnimId) {
        cancelAnimationFrame(particleAnimId);
        particleAnimId = null;
      }
      if (capAnimId) {
        cancelAnimationFrame(capAnimId);
        capAnimId = null;
      }
    } else if (currentParticleMode) {
      if (!particleAnimId) loopParticles();
      if (currentParticleMode === 'snow' && isSnowDriftPage()) scheduleCapDraw();
    }
  });

  /* --------------------------------------------------------------------------
     4. Number Count-Up Animation (Runs ONCE per data change)
     -------------------------------------------------------------------------- */
  function animateNumberEl(el, duration) {
    if (!el || el.dataset.animating === '1') return;
    var rawText = (el.textContent || '').trim();
    if (!rawText || rawText === '—') {
      el.dataset.lastAnimatedVal = rawText;
      return;
    }

    if (el.dataset.lastAnimatedVal === rawText) return;

    if (rawText.indexOf('·') !== -1) {
      var parts = rawText.split('·');
      var n1 = parseFloat(parts[0]);
      var n2 = parseFloat(parts[1]);
      if (!isNaN(n1) && !isNaN(n2)) {
        el.dataset.animating = '1';
        el.dataset.lastAnimatedVal = rawText;
        var startTimeCompound = null;
        var durCompound = duration || 600;

        function stepCompound(timestamp) {
          if (!startTimeCompound) startTimeCompound = timestamp;
          var progress = Math.min((timestamp - startTimeCompound) / durCompound, 1);
          var ease = 1 - Math.pow(1 - progress, 3);
          el.textContent = Math.round(n1 * ease) + ' · ' + Math.round(n2 * ease);

          if (progress < 1) {
            requestAnimationFrame(stepCompound);
          } else {
            el.textContent = rawText;
            el.dataset.animating = '0';
            el.classList.add('anim-pop');
            setTimeout(function () { el.classList.remove('anim-pop'); }, 300);
          }
        }
        requestAnimationFrame(stepCompound);
        return;
      }
    }

    var numMatch = rawText.match(/^([^\d]*)(\d+(?:\.\d+)?)(.*)$/);
    if (!numMatch) {
      el.dataset.lastAnimatedVal = rawText;
      return;
    }

    var prefix = numMatch[1] || '';
    var target = parseFloat(numMatch[2]);
    var suffix = numMatch[3] || '';
    if (isNaN(target)) {
      el.dataset.lastAnimatedVal = rawText;
      return;
    }

    var isFloat = numMatch[2].indexOf('.') !== -1;
    var startTime = null;
    var dur = duration || 650;

    el.dataset.animating = '1';
    el.dataset.lastAnimatedVal = rawText;

    function step(timestamp) {
      if (!startTime) startTime = timestamp;
      var progress = Math.min((timestamp - startTime) / dur, 1);
      var ease = 1 - Math.pow(1 - progress, 3);
      var currentVal = target * ease;

      el.textContent = prefix + (isFloat ? currentVal.toFixed(1) : Math.round(currentVal)) + suffix;

      if (progress < 1) {
        requestAnimationFrame(step);
      } else {
        el.textContent = rawText;
        el.dataset.animating = '0';
        el.classList.add('anim-pop');
        setTimeout(function () {
          el.classList.remove('anim-pop');
        }, 300);
      }
    }

    requestAnimationFrame(step);
  }

  function setupNumberObserver() {
    var observer = new MutationObserver(function (mutations) {
      mutations.forEach(function (m) {
        var targetEl = m.target.nodeType === 3 ? m.target.parentElement : m.target;
        if (!targetEl || !targetEl.classList || !targetEl.classList.contains('stat-number')) return;
        if (targetEl.dataset.animating === '1') return;
        var currentText = (targetEl.textContent || '').trim();
        if (!currentText || currentText === '—' || targetEl.dataset.lastAnimatedVal === currentText) return;
        animateNumberEl(targetEl);
      });
    });

    document.querySelectorAll('.stat-number').forEach(function (el) {
      el.dataset.lastAnimatedVal = (el.textContent || '').trim();
      observer.observe(el, { childList: true, characterData: true, subtree: true });
    });
  }

  /* --------------------------------------------------------------------------
     5. Staggered Grid Item Animations
     -------------------------------------------------------------------------- */
  function observeStaggerGrids() {
    if (!('IntersectionObserver' in window)) return;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          var children = entry.target.children;
          for (var i = 0; i < children.length; i++) {
            if (!children[i].classList.contains('anim-stagger-item')) {
              children[i].style.setProperty('--i', Math.min(i, 12));
              children[i].classList.add('anim-stagger-item');
            }
          }
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1 });

    document.querySelectorAll('#playlists-grid, #entries-container .grid-2, #top-picks, .recent-row').forEach(function (g) {
      io.observe(g);
    });
  }

  /* --------------------------------------------------------------------------
     6. Core Theme API
     -------------------------------------------------------------------------- */
  function apply(themeName) {
    if (themeName === 'classic') themeName = 'glass';
    if (!THEMES[themeName]) themeName = 'library';
    document.documentElement.setAttribute('data-visual-theme', themeName);
    try {
      localStorage.setItem('pl-visual-theme', themeName);
    } catch (e) { }

    var conf = THEMES[themeName];
    if (conf.font) {
      loadFont(conf.font);
    }
    syncWizardingDecor(themeName === 'wizarding');
    initParticles(conf.particles);

    if (typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent('playlog:visual-theme', { detail: { theme: themeName } }));
    }
  }

  function get() {
    return document.documentElement.getAttribute('data-visual-theme') ||
      localStorage.getItem('pl-visual-theme') ||
      'library';
  }

  // Initialize on script execution
  var initial = get();
  apply(initial);

  document.addEventListener('DOMContentLoaded', function () {
    setupNumberObserver();
    observeStaggerGrids();
  });

  window.PlaylogThemeEngine = {
    apply: apply,
    get: get,
    list: function () {
      return Object.keys(THEMES).filter(function (k) { return k !== 'classic'; }).map(function (k) {
        return { id: k, name: THEMES[k].name };
      });
    },
    animateNumbers: function () {
      document.querySelectorAll('.stat-number').forEach(function (el) {
        animateNumberEl(el);
      });
    },
    samplePosterGlow: samplePosterGlow
  };

})(window, document);
