/*
 * 증강 알까기: 12/9 6판 맵 그림(바다, 숲)과 판 중간에 생기는 것, 맵 증강의 그림
 * 크리스마스 판의 그림 방식(look.js)을 그대로 따른다: canvas 도형으로 직접 그리고, 밖에서 그림을 받아 오지 않는다.
 * 규칙 계산과 두 기기 맞춤에는 끼어들지 않는다(이 파일은 그리기만 한다).
 */
(function (root) {
  'use strict';

  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y);
    c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r);
    c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r);
    c.quadraticCurveTo(x, y, x + r, y);
    c.closePath();
  }
  function shadow(c, w, h) {
    c.fillStyle = 'rgba(10, 30, 40, 0.22)';
    c.beginPath();
    c.ellipse(0, 2, w, h, 0, 0, Math.PI * 2);
    c.fill();
  }

  // ---------- 바다 둘레 풍경(옆에서 본 모습, 화면 좌표) ----------
  function island(c, x, y, s, rnd) {
    c.save();
    c.translate(x, y);
    c.fillStyle = 'rgba(255,255,255,0.45)';
    c.beginPath();
    c.ellipse(0, 0, s * 0.56, s * 0.15, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#f1d9a0';
    c.beginPath();
    c.ellipse(0, -s * 0.02, s * 0.5, s * 0.13, 0, Math.PI, 0);
    c.fill();
    // 야자나무
    var lean = (rnd() - 0.5) * 0.4;
    c.strokeStyle = '#8d6e4a';
    c.lineWidth = Math.max(2, s * 0.05);
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(0, -s * 0.12);
    c.quadraticCurveTo(s * lean, -s * 0.45, s * lean * 1.4, -s * 0.72);
    c.stroke();
    var tx = s * lean * 1.4, ty = -s * 0.72;
    c.strokeStyle = '#2e8b4c';
    c.lineWidth = Math.max(2, s * 0.06);
    for (var i = 0; i < 5; i++) {
      var a = -Math.PI + (i / 4) * Math.PI;
      c.beginPath();
      c.moveTo(tx, ty);
      c.quadraticCurveTo(tx + Math.cos(a) * s * 0.22, ty - s * 0.12, tx + Math.cos(a) * s * 0.34, ty + Math.abs(Math.sin(a)) * s * 0.02 + s * 0.06);
      c.stroke();
    }
    c.fillStyle = '#6d4c41';
    c.beginPath();
    c.arc(tx, ty + s * 0.03, s * 0.035, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }
  function lighthouse(c, x, y, s) {
    c.save();
    c.translate(x, y);
    c.fillStyle = '#6f7b84';
    c.beginPath();
    c.ellipse(0, 0, s * 0.36, s * 0.12, 0, Math.PI, 0);
    c.fill();
    var w0 = s * 0.18, w1 = s * 0.12, h = s * 0.7;
    for (var k = 0; k < 4; k++) {
      var y0 = -s * 0.04 - (k * h) / 4, y1 = y0 - h / 4;
      var a0 = w0 + ((w1 - w0) * k) / 4, a1 = w0 + ((w1 - w0) * (k + 1)) / 4;
      c.fillStyle = k % 2 ? '#ffffff' : '#e53935';
      c.beginPath();
      c.moveTo(-a0, y0);
      c.lineTo(a0, y0);
      c.lineTo(a1, y1);
      c.lineTo(-a1, y1);
      c.closePath();
      c.fill();
    }
    c.fillStyle = '#ffe082';
    c.fillRect(-w1 * 0.8, -s * 0.04 - h - s * 0.1, w1 * 1.6, s * 0.1);
    c.fillStyle = '#37474f';
    c.beginPath();
    c.moveTo(-w1, -s * 0.04 - h - s * 0.1);
    c.lineTo(w1, -s * 0.04 - h - s * 0.1);
    c.lineTo(0, -s * 0.04 - h - s * 0.22);
    c.closePath();
    c.fill();
    c.fillStyle = 'rgba(255, 236, 130, 0.35)';
    c.beginPath();
    c.moveTo(0, -s * 0.04 - h - s * 0.05);
    c.lineTo(s * 0.7, -s * 0.04 - h - s * 0.2);
    c.lineTo(s * 0.7, -s * 0.04 - h + s * 0.08);
    c.closePath();
    c.fill();
    c.restore();
  }
  function boat(c, x, y, s, rnd) {
    c.save();
    c.translate(x, y);
    var hulls = ['#8d5a3b', '#c0392b', '#1565c0', '#455a64'];
    c.fillStyle = 'rgba(255,255,255,0.5)';
    c.beginPath();
    c.ellipse(0, 0, s * 0.42, s * 0.07, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = hulls[Math.floor(rnd() * hulls.length)];
    c.beginPath();
    c.moveTo(-s * 0.38, -s * 0.12);
    c.lineTo(s * 0.38, -s * 0.12);
    c.lineTo(s * 0.26, 0);
    c.lineTo(-s * 0.26, 0);
    c.closePath();
    c.fill();
    c.strokeStyle = '#4e342e';
    c.lineWidth = Math.max(1.5, s * 0.025);
    c.beginPath();
    c.moveTo(0, -s * 0.12);
    c.lineTo(0, -s * 0.72);
    c.stroke();
    c.fillStyle = '#fffdf5';
    c.beginPath();
    c.moveTo(s * 0.02, -s * 0.7);
    c.lineTo(s * 0.3, -s * 0.16);
    c.lineTo(s * 0.02, -s * 0.16);
    c.closePath();
    c.fill();
    c.fillStyle = '#f5f0e1';
    c.beginPath();
    c.moveTo(-s * 0.02, -s * 0.6);
    c.lineTo(-s * 0.22, -s * 0.16);
    c.lineTo(-s * 0.02, -s * 0.16);
    c.closePath();
    c.fill();
    c.restore();
  }
  function seaRock(c, x, y, s) {
    c.save();
    c.translate(x, y);
    c.fillStyle = 'rgba(255,255,255,0.4)';
    c.beginPath();
    c.ellipse(0, 0, s * 0.3, s * 0.07, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#5d6d76';
    c.beginPath();
    c.moveTo(-s * 0.26, 0);
    c.lineTo(-s * 0.14, -s * 0.22);
    c.lineTo(s * 0.02, -s * 0.3);
    c.lineTo(s * 0.2, -s * 0.16);
    c.lineTo(s * 0.27, 0);
    c.closePath();
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.25)';
    c.beginPath();
    c.moveTo(-s * 0.14, -s * 0.22);
    c.lineTo(s * 0.02, -s * 0.3);
    c.lineTo(-s * 0.02, -s * 0.12);
    c.closePath();
    c.fill();
    c.restore();
  }
  function buoy(c, x, y, s) {
    c.save();
    c.translate(x, y);
    c.fillStyle = '#e53935';
    c.beginPath();
    c.moveTo(-s * 0.1, 0);
    c.lineTo(s * 0.1, 0);
    c.lineTo(s * 0.05, -s * 0.3);
    c.lineTo(-s * 0.05, -s * 0.3);
    c.closePath();
    c.fill();
    c.fillStyle = '#ffffff';
    c.fillRect(-s * 0.075, -s * 0.18, s * 0.15, s * 0.06);
    c.fillStyle = '#ffd54f';
    c.beginPath();
    c.arc(0, -s * 0.34, s * 0.04, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  // ---------- 숲 둘레 풍경 ----------
  function leafTree(c, x, y, s, rnd) {
    c.save();
    c.translate(x, y);
    shadow(c, s * 0.38, s * 0.09);
    c.fillStyle = '#6b4a2b';
    c.fillRect(-s * 0.05, -s * 0.36, s * 0.1, s * 0.37);
    var greens = ['#2e7d32', '#388e3c', '#43a047', '#1b5e20'];
    var blobs = [[0, -0.62, 0.28], [-0.2, -0.5, 0.2], [0.2, -0.5, 0.2], [0, -0.82, 0.2]];
    blobs.forEach(function (b, i) {
      c.fillStyle = greens[(i + Math.floor(rnd() * 4)) % greens.length];
      c.beginPath();
      c.arc(s * b[0], s * b[1], s * b[2], 0, Math.PI * 2);
      c.fill();
    });
    c.fillStyle = 'rgba(255,255,255,0.12)';
    c.beginPath();
    c.arc(-s * 0.08, -s * 0.72, s * 0.1, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }
  function pine(c, x, y, s) {
    c.save();
    c.translate(x, y);
    shadow(c, s * 0.34, s * 0.08);
    c.fillStyle = '#5d4037';
    c.fillRect(-s * 0.05, -s * 0.16, s * 0.1, s * 0.17);
    [[0.36, -0.12, -0.5, '#1b5e20'], [0.29, -0.36, -0.74, '#256d2b'], [0.21, -0.58, -0.98, '#2e7d32']].forEach(function (L) {
      c.fillStyle = L[3];
      c.beginPath();
      c.moveTo(-s * L[0], s * L[1]);
      c.lineTo(s * L[0], s * L[1]);
      c.lineTo(0, s * L[2]);
      c.closePath();
      c.fill();
    });
    c.restore();
  }
  function bush(c, x, y, s, rnd) {
    c.save();
    c.translate(x, y);
    shadow(c, s * 0.32, s * 0.07);
    c.fillStyle = '#33691e';
    [[-0.15, -0.12, 0.16], [0.12, -0.13, 0.17], [0, -0.22, 0.17]].forEach(function (b) {
      c.beginPath();
      c.arc(s * b[0], s * b[1], s * b[2], 0, Math.PI * 2);
      c.fill();
    });
    var berry = rnd() < 0.5 ? '#e53935' : '#7e57c2';
    c.fillStyle = berry;
    for (var i = 0; i < 5; i++) {
      c.beginPath();
      c.arc((rnd() - 0.5) * s * 0.4, -s * (0.08 + rnd() * 0.2), Math.max(1.4, s * 0.025), 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }
  function stump(c, x, y, s) {
    c.save();
    c.translate(x, y);
    shadow(c, s * 0.26, s * 0.07);
    c.fillStyle = '#795548';
    c.fillRect(-s * 0.16, -s * 0.18, s * 0.32, s * 0.18);
    c.fillStyle = '#d7b98e';
    c.beginPath();
    c.ellipse(0, -s * 0.18, s * 0.16, s * 0.06, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#a1887f';
    c.lineWidth = Math.max(1, s * 0.012);
    c.beginPath();
    c.ellipse(0, -s * 0.18, s * 0.09, s * 0.03, 0, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }
  function mushroomSide(c, x, y, s) {
    c.save();
    c.translate(x, y);
    c.fillStyle = '#f5ecd7';
    c.fillRect(-s * 0.04, -s * 0.16, s * 0.08, s * 0.16);
    c.fillStyle = '#d32f2f';
    c.beginPath();
    c.ellipse(0, -s * 0.16, s * 0.14, s * 0.1, 0, Math.PI, 0);
    c.fill();
    c.fillStyle = '#ffffff';
    [[-0.06, -0.2], [0.05, -0.22], [0, -0.17]].forEach(function (d) {
      c.beginPath();
      c.arc(s * d[0], s * d[1], Math.max(1, s * 0.02), 0, Math.PI * 2);
      c.fill();
    });
    c.restore();
  }

  function buildScenery(map, w, h, dpr, board) {
    var cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(w * dpr));
    cv.height = Math.max(1, Math.round(h * dpr));
    var c = cv.getContext('2d');
    c.scale(dpr, dpr);
    var rnd = rng(map === 'sea' ? 20261209 : 1209);
    var gr = c.createLinearGradient(0, 0, 0, h);
    if (map === 'sea') { gr.addColorStop(0, '#0f5b8c'); gr.addColorStop(1, '#0a3e66'); }
    else { gr.addColorStop(0, '#4a7a35'); gr.addColorStop(1, '#3b672a'); }
    c.fillStyle = gr;
    c.fillRect(0, 0, w, h);
    // 바닥 결: 바다는 물결, 숲은 풀잎과 낙엽
    for (var i = 0; i < (w * h) / 1100; i++) {
      var px = rnd() * w, py = rnd() * h;
      if (map === 'sea') {
        c.strokeStyle = 'rgba(180, 225, 255,' + (0.12 + rnd() * 0.18) + ')';
        c.lineWidth = 1.2;
        c.beginPath();
        c.moveTo(px - 6, py);
        c.quadraticCurveTo(px, py - 3, px + 6, py);
        c.stroke();
      } else {
        var leaf = rnd();
        c.fillStyle = leaf < 0.6 ? 'rgba(120, 170, 80, 0.35)' : leaf < 0.8 ? 'rgba(200, 140, 50, 0.4)' : 'rgba(170, 70, 40, 0.35)';
        c.beginPath();
        c.ellipse(px, py, 2.2, 1.2, rnd() * 3, 0, Math.PI * 2);
        c.fill();
      }
    }
    // 판 둘레: 바다는 깊은 바다(짙은 남색), 숲은 개울
    var mw = board.moat;
    var ox = board.x - mw, oy = board.y - mw, ow = board.w + 2 * mw, oh = board.h + 2 * mw;
    c.save();
    c.shadowColor = 'rgba(0, 20, 30, 0.45)';
    c.shadowBlur = 10;
    roundRect(c, ox - 3, oy - 3, ow + 6, oh + 6, mw + 4);
    c.fillStyle = map === 'sea' ? '#0b4a74' : '#6d5a3c';
    c.fill();
    c.restore();
    var wg = c.createLinearGradient(ox, oy, ox, oy + oh);
    if (map === 'sea') { wg.addColorStop(0, '#062843'); wg.addColorStop(1, '#041d33'); }
    else { wg.addColorStop(0, '#2f78a0'); wg.addColorStop(1, '#245f82'); }
    roundRect(c, ox, oy, ow, oh, mw);
    c.fillStyle = wg;
    c.fill();
    c.strokeStyle = map === 'sea' ? 'rgba(120, 190, 240, 0.25)' : 'rgba(210, 240, 255, 0.4)';
    c.lineWidth = 1;
    for (var k = 0; k < 44; k++) {
      var side = k % 4, t = rnd();
      var qx = side < 2 ? ox + t * ow : side === 2 ? ox + mw * 0.5 : ox + ow - mw * 0.5;
      var qy = side >= 2 ? oy + t * oh : side === 0 ? oy + mw * 0.5 : oy + oh - mw * 0.5;
      c.beginPath();
      c.moveTo(qx - 4, qy);
      c.quadraticCurveTo(qx, qy - 2, qx + 4, qy);
      c.stroke();
    }
    if (map === 'forest') {
      // 개울 가의 돌
      c.fillStyle = '#9e9e9e';
      for (var st = 0; st < 26; st++) {
        var sd = st % 4, tt = rnd();
        var sx = sd < 2 ? ox + tt * ow : sd === 2 ? ox - 2 : ox + ow + 2;
        var sy = sd >= 2 ? oy + tt * oh : sd === 0 ? oy - 2 : oy + oh + 2;
        c.beginPath();
        c.ellipse(sx, sy, 3 + rnd() * 3, 2 + rnd() * 2, rnd() * 3, 0, Math.PI * 2);
        c.fill();
      }
    }
    // 풍경: 판과 물에서 떨어진 칸마다 하나씩
    var cell = Math.max(46, Math.min(90, Math.min(w, h) / 7));
    var items = [];
    var pad = 6;
    for (var cy = cell * 0.95; cy < h + cell * 0.5; cy += cell * 0.8) {
      for (var cx = cell * 0.5; cx < w; cx += cell) {
        var jx = cx + (rnd() - 0.5) * cell * 0.4 + ((Math.round(cy / cell) % 2) ? cell * 0.25 : 0);
        var jy = cy + (rnd() - 0.5) * cell * 0.25;
        var s = cell * (0.75 + rnd() * 0.3);
        if (jx + s * 0.5 > ox - pad && jx - s * 0.5 < ox + ow + pad && jy > oy - pad && jy - s < oy + oh + pad) continue;
        var roll = rnd();
        var kind;
        if (map === 'sea') kind = roll < 0.3 ? 'island' : roll < 0.55 ? 'boat' : roll < 0.68 ? 'lighthouse' : roll < 0.85 ? 'rock' : roll < 0.93 ? 'buoy' : 'none';
        else kind = roll < 0.34 ? 'leaf' : roll < 0.6 ? 'pine' : roll < 0.78 ? 'bush' : roll < 0.9 ? 'stump' : 'mush';
        items.push({ x: jx, y: jy, s: s, kind: kind, seed: Math.floor(rnd() * 1e9) });
      }
    }
    items.sort(function (a, b) { return a.y - b.y; });
    items.forEach(function (it) {
      var r2 = rng(it.seed);
      if (it.kind === 'island') island(c, it.x, it.y, it.s, r2);
      else if (it.kind === 'boat') boat(c, it.x, it.y, it.s * 0.9, r2);
      else if (it.kind === 'lighthouse') lighthouse(c, it.x, it.y, it.s);
      else if (it.kind === 'rock') seaRock(c, it.x, it.y, it.s * 0.8);
      else if (it.kind === 'buoy') buoy(c, it.x, it.y, it.s * 0.7);
      else if (it.kind === 'leaf') leafTree(c, it.x, it.y, it.s, r2);
      else if (it.kind === 'pine') pine(c, it.x, it.y, it.s);
      else if (it.kind === 'bush') bush(c, it.x, it.y, it.s * 0.8, r2);
      else if (it.kind === 'stump') stump(c, it.x, it.y, it.s * 0.8);
      else if (it.kind === 'mush') mushroomSide(c, it.x, it.y, it.s * 0.8);
    });
    return { canvas: cv, items: items };
  }
  var cache = { key: '', built: null };
  function drawScenery(g, map, w, h, dpr, board) {
    var key = [map, Math.round(w), Math.round(h), dpr, Math.round(board.x), Math.round(board.y), Math.round(board.w), Math.round(board.h)].join(':');
    if (cache.key !== key) {
      cache.key = key;
      cache.built = buildScenery(map, w, h, dpr, board);
    }
    g.drawImage(cache.built.canvas, 0, 0, w, h);
    return cache.built.items.length;
  }
  var BG = { sea: '#0a3e66', forest: '#3b672a' };

  // 날씨(화면 좌표): 바다는 반짝이는 물빛, 숲은 떨어지는 잎
  var motes = null;
  function drawWeather(g, map, w, h, now) {
    if (!motes) {
      var r = rng(77);
      motes = [];
      for (var i = 0; i < 30; i++) motes.push({ x: r(), y: r(), s: 1 + r() * 2, v: 10 + r() * 18, d: r() * 6, c: r() });
    }
    var t = now / 1000;
    g.save();
    motes.forEach(function (f) {
      if (map === 'sea') {
        var tw = 0.5 + 0.5 * Math.sin(t * 2 + f.d * 3);
        g.fillStyle = 'rgba(255, 255, 255,' + 0.5 * tw + ')';
        var x = f.x * w + Math.sin(t * 0.4 + f.d) * 10, y = f.y * h;
        g.beginPath();
        g.arc(x, y, f.s * 0.8, 0, Math.PI * 2);
        g.fill();
      } else {
        var yy = (f.y * h + t * f.v) % (h + 10) - 5;
        var xx = (f.x * w + Math.sin(t * 0.9 + f.d) * 14 + w) % w;
        g.fillStyle = f.c < 0.5 ? 'rgba(214, 150, 48, 0.85)' : f.c < 0.8 ? 'rgba(176, 82, 40, 0.8)' : 'rgba(140, 190, 80, 0.85)';
        g.beginPath();
        g.ellipse(xx, yy, f.s * 2.2, f.s * 1.1, t + f.d, 0, Math.PI * 2);
        g.fill();
      }
    });
    g.restore();
  }

  // ---------- 판(판 좌표) ----------
  var marks = {};
  // 판 바닥은 한 번 그려 두고 프레임마다 붙인다(휴대폰에서 풀포기 수백 개를 매번 그리지 않게). 화면 배율이 바뀌면 다시 그린다
  var boardCache = { key: '', cv: null };
  function drawBoard(g, map, W, H, u) {
    var sc = 0;
    try { var t = g.getTransform(); sc = Math.hypot(t.a, t.b); } catch (e) { sc = 0; }
    if (!(sc > 0) || typeof document === 'undefined') { paintBoard(g, map, W, H, u); return; }
    sc = Math.min(4, sc);
    var key = [map, W, H, sc.toFixed(3)].join(':');
    if (boardCache.key !== key) {
      var cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(W * sc));
      cv.height = Math.max(1, Math.round(H * sc));
      var c = cv.getContext('2d');
      c.scale(cv.width / W, cv.height / H);
      paintBoard(c, map, W, H, u);
      boardCache = { key: key, cv: cv };
    }
    g.drawImage(boardCache.cv, 0, 0, W, H);
  }
  function paintBoard(g, map, W, H, u) {
    var gr = g.createLinearGradient(0, 0, W, H);
    if (map === 'sea') { gr.addColorStop(0, '#9be3e0'); gr.addColorStop(0.5, '#7dd3d6'); gr.addColorStop(1, '#5fc0cc'); }
    else { gr.addColorStop(0, '#a9d47a'); gr.addColorStop(0.5, '#97c968'); gr.addColorStop(1, '#86bb5a'); }
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
    var key = map + W + 'x' + H;
    if (!marks[key]) {
      var r = rng(map === 'sea' ? 31 : 37);
      var list = [];
      var n = Math.round((W * H) / (map === 'sea' ? 2600 : 1400));
      for (var i = 0; i < n; i++) list.push({ x: r() * W, y: r() * H, a: r(), b: r(), c: r() });
      marks[key] = list;
    }
    g.save();
    g.beginPath();
    g.rect(0, 0, W, H);
    g.clip();
    if (map === 'sea') {
      // 물 밑 모래 무늬와 빛 그물
      marks[key].forEach(function (p) {
        if (p.c < 0.35) {
          g.fillStyle = 'rgba(240, 226, 180, 0.45)';
          g.beginPath();
          g.arc(p.x, p.y, 1.2 + p.a * 1.6, 0, Math.PI * 2);
          g.fill();
        } else {
          g.strokeStyle = 'rgba(255, 255, 255,' + (0.18 + p.b * 0.22) + ')';
          g.lineWidth = 1.6;
          g.beginPath();
          g.moveTo(p.x - 14, p.y);
          g.bezierCurveTo(p.x - 6, p.y - 6 * p.a, p.x + 6, p.y + 6 * p.b, p.x + 14, p.y);
          g.stroke();
        }
      });
    } else {
      // 풀포기와 작은 꽃
      marks[key].forEach(function (p) {
        if (p.c < 0.86) {
          g.strokeStyle = p.a < 0.5 ? 'rgba(60, 120, 40, 0.5)' : 'rgba(190, 230, 140, 0.55)';
          g.lineWidth = 1.4;
          g.beginPath();
          g.moveTo(p.x - 3, p.y + 3);
          g.lineTo(p.x - 1, p.y - 3);
          g.moveTo(p.x, p.y + 3);
          g.lineTo(p.x + 1, p.y - 4);
          g.moveTo(p.x + 3, p.y + 3);
          g.lineTo(p.x + 4, p.y - 2);
          g.stroke();
        } else {
          g.fillStyle = p.a < 0.33 ? '#fff59d' : p.a < 0.66 ? '#ffffff' : '#f8bbd0';
          for (var k = 0; k < 5; k++) {
            var ang = (k / 5) * Math.PI * 2;
            g.beginPath();
            g.arc(p.x + Math.cos(ang) * 2.4, p.y + Math.sin(ang) * 2.4, 1.6, 0, Math.PI * 2);
            g.fill();
          }
          g.fillStyle = '#f9a825';
          g.beginPath();
          g.arc(p.x, p.y, 1.4, 0, Math.PI * 2);
          g.fill();
        }
      });
    }
    g.restore();
    // 가운데 줄
    g.save();
    g.strokeStyle = map === 'sea' ? 'rgba(255, 255, 255, 0.6)' : 'rgba(250, 255, 235, 0.6)';
    g.lineWidth = 2.5 * u;
    g.setLineDash([10 * u, 8 * u]);
    g.beginPath();
    g.moveTo(0, H / 2);
    g.lineTo(W, H / 2);
    g.stroke();
    g.restore();
    // 가장자리: 바다는 흰 물거품, 숲은 흙 둔덕
    g.save();
    g.strokeStyle = map === 'sea' ? 'rgba(255, 255, 255, 0.85)' : '#7a5c3a';
    g.lineWidth = 6 * u;
    g.strokeRect(3 * u, 3 * u, W - 6 * u, H - 6 * u);
    g.strokeStyle = map === 'sea' ? 'rgba(20, 80, 120, 0.6)' : 'rgba(60, 40, 20, 0.6)';
    g.lineWidth = 1.5 * u;
    g.strokeRect(0, 0, W, H);
    g.restore();
  }

  // 긴 판 막이: 바다는 썰물(물이 빠져 모래가 드러나 점점 잘 나간다), 숲은 이슬(풀이 젖어 미끄럽다)
  function drawThin(g, map, W, H, level, u, now) {
    g.save();
    g.beginPath();
    g.rect(0, 0, W, H);
    g.clip();
    var a = Math.min(0.42, 0.08 + level * 0.045);
    var pulse = 0.5 + 0.5 * Math.sin(now / 300);
    if (map === 'sea') {
      g.fillStyle = 'rgba(238, 214, 160,' + a + ')';
      g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(190, 160, 110, 0.55)';
      g.lineWidth = 1.5 * u;
      var rows = Math.min(30, 4 + level * 3);
      for (var i = 0; i < rows; i++) {
        var y = ((i + 0.5) * H) / rows;
        g.beginPath();
        for (var x = 0; x <= W; x += 20) g.lineTo(x, y + Math.sin(x / 26 + i) * 3);
        g.stroke();
      }
      g.strokeStyle = 'rgba(255, 240, 200,' + (0.35 + 0.4 * pulse) + ')';
    } else {
      g.fillStyle = 'rgba(190, 230, 255,' + a * 0.8 + ')';
      g.fillRect(0, 0, W, H);
      var r = rng(555);
      var n = Math.min(160, 20 + level * 14);
      for (var k = 0; k < n; k++) {
        var dx = r() * W, dy = r() * H;
        var tw = 0.5 + 0.5 * Math.sin(now / 240 + k);
        g.fillStyle = 'rgba(255, 255, 255,' + (0.4 + 0.5 * tw) + ')';
        g.beginPath();
        g.arc(dx, dy, 1.6 + r() * 1.4, 0, Math.PI * 2);
        g.fill();
      }
      g.strokeStyle = 'rgba(200, 240, 255,' + (0.35 + 0.4 * pulse) + ')';
    }
    g.lineWidth = 6 * u;
    g.strokeRect(0, 0, W, H);
    g.restore();
  }

  // 선물(아이템): 바다는 보물 상자, 숲은 열매 바구니. 화면 방향으로 세운다
  function drawGift(g, map, gf, r, u, now, ang) {
    var bob = Math.sin(now / 320 + gf.id) * 2 * u;
    var s = r * 1.5;
    g.save();
    g.translate(gf.x, gf.y);
    if (ang) g.rotate(-ang);
    g.fillStyle = 'rgba(20, 40, 30, 0.25)';
    g.beginPath();
    g.ellipse(0, s * 0.55, s * 0.62, s * 0.18, 0, 0, Math.PI * 2);
    g.fill();
    g.translate(0, bob - s * 0.1);
    if (map === 'sea') {
      g.fillStyle = '#8d5a2b';
      g.fillRect(-s / 2, -s * 0.15, s, s * 0.6);
      g.fillStyle = '#a86b34';
      g.beginPath();
      g.moveTo(-s / 2, -s * 0.15);
      g.quadraticCurveTo(0, -s * 0.62, s / 2, -s * 0.15);
      g.closePath();
      g.fill();
      g.fillStyle = '#ffca28';
      g.fillRect(-s / 2, -s * 0.2, s, s * 0.09);
      g.fillRect(-s * 0.34, -s * 0.35, s * 0.08, s * 0.8);
      g.fillRect(s * 0.26, -s * 0.35, s * 0.08, s * 0.8);
      g.fillRect(-s * 0.08, -s * 0.12, s * 0.16, s * 0.16);
      g.strokeStyle = 'rgba(0,0,0,0.4)';
      g.lineWidth = 1.5 * u;
      g.strokeRect(-s / 2, -s * 0.15, s, s * 0.6);
    } else {
      // 바구니
      g.fillStyle = '#c08a4a';
      g.beginPath();
      g.moveTo(-s * 0.5, -s * 0.12);
      g.lineTo(s * 0.5, -s * 0.12);
      g.lineTo(s * 0.38, s * 0.45);
      g.lineTo(-s * 0.38, s * 0.45);
      g.closePath();
      g.fill();
      g.strokeStyle = '#8d5f2e';
      g.lineWidth = 1.5 * u;
      for (var k = 0; k < 3; k++) {
        g.beginPath();
        g.moveTo(-s * (0.47 - k * 0.03), -s * 0.12 + k * s * 0.18 + s * 0.06);
        g.lineTo(s * (0.47 - k * 0.03), -s * 0.12 + k * s * 0.18 + s * 0.06);
        g.stroke();
      }
      g.strokeStyle = '#8d5f2e';
      g.lineWidth = 2.5 * u;
      g.beginPath();
      g.arc(0, -s * 0.12, s * 0.42, Math.PI, 0);
      g.stroke();
      var cols = ['#e53935', '#8e24aa', '#e53935', '#3949ab', '#c62828'];
      for (var b = 0; b < 5; b++) {
        g.fillStyle = cols[b];
        g.beginPath();
        g.arc(-s * 0.3 + b * s * 0.15, -s * 0.16 - (b % 2) * s * 0.08, s * 0.1, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = '#43a047';
      g.beginPath();
      g.ellipse(s * 0.18, -s * 0.3, s * 0.12, s * 0.05, -0.5, 0, Math.PI * 2);
      g.fill();
    }
    var tw = 0.5 + 0.5 * Math.sin(now / 250 + gf.id * 2);
    if (root.AlkLook) root.AlkLook.star(g, s * 0.45, -s * 0.55, (3 + 4 * tw) * u, 'rgba(255, 255, 255,' + (0.5 + 0.5 * tw) + ')');
    g.restore();
  }

  // 판 중간에 솟는 벽: 크리스마스는 눈 벽, 바다는 암초, 숲은 쓰러진 통나무. w: { seg, thick, hits }
  function drawWall(g, map, w, u, now, rise) {
    var ax = w.seg.ax, ay = w.seg.ay, bx = w.seg.bx, by = w.seg.by;
    var len = Math.hypot(bx - ax, by - ay);
    var ang = Math.atan2(by - ay, bx - ax);
    var t = w.thick * 1.6; // 보이는 두께(맞는 두께보다 조금 두껍게)
    g.save();
    g.translate((ax + bx) / 2, (ay + by) / 2);
    g.rotate(ang);
    var k = rise === undefined ? 1 : rise;
    g.scale(1, k);
    var half = len / 2;
    g.fillStyle = 'rgba(0, 0, 0, 0.22)';
    roundRect(g, -half + 2, -t + 4, len, t * 2, t);
    g.fill();
    if (map === 'sea') {
      g.fillStyle = '#6d6a64';
      roundRect(g, -half, -t, len, t * 2, t);
      g.fill();
      g.fillStyle = '#8a857c';
      for (var i = 0; i < 6; i++) {
        g.beginPath();
        g.arc(-half + (len * (i + 0.5)) / 6, -t * 0.2, t * 0.7, 0, Math.PI * 2);
        g.fill();
      }
      var coral = ['#ff7f7f', '#ffb74d', '#f06292'];
      for (var c2 = 0; c2 < 4; c2++) {
        g.fillStyle = coral[c2 % 3];
        g.beginPath();
        g.arc(-half * 0.7 + (c2 * len * 0.45) / 3, t * 0.2, t * 0.32, 0, Math.PI * 2);
        g.fill();
      }
      g.strokeStyle = 'rgba(255, 255, 255, 0.7)';
      g.lineWidth = 2 * u;
      roundRect(g, -half - 3, -t - 3, len + 6, t * 2 + 6, t + 3);
      g.stroke();
    } else if (map === 'forest') {
      g.fillStyle = '#7b5232';
      roundRect(g, -half, -t, len, t * 2, t * 0.6);
      g.fill();
      g.strokeStyle = '#5a3a20';
      g.lineWidth = 1.5 * u;
      for (var j = 1; j < 7; j++) {
        g.beginPath();
        g.moveTo(-half + (len * j) / 7, -t);
        g.lineTo(-half + (len * j) / 7 + t * 0.4, t);
        g.stroke();
      }
      g.fillStyle = '#d9b382';
      g.beginPath();
      g.ellipse(half - t * 0.3, 0, t * 0.35, t, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#a07a4a';
      g.beginPath();
      g.ellipse(half - t * 0.3, 0, t * 0.18, t * 0.5, 0, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = '#6a9a3a';
      g.beginPath();
      g.arc(-half * 0.3, -t * 0.9, t * 0.35, 0, Math.PI * 2);
      g.fill();
    } else {
      // 눈 벽
      g.fillStyle = '#ffffff';
      roundRect(g, -half, -t, len, t * 2, t * 0.5);
      g.fill();
      g.strokeStyle = '#8fb6d6';
      g.lineWidth = 1.5 * u;
      for (var s2 = 1; s2 < 5; s2++) {
        g.beginPath();
        g.moveTo(-half + (len * s2) / 5, -t);
        g.lineTo(-half + (len * s2) / 5, t);
        g.stroke();
      }
      g.strokeStyle = '#5d8fb8';
      g.lineWidth = 2 * u;
      roundRect(g, -half, -t, len, t * 2, t * 0.5);
      g.stroke();
    }
    // 맞은 만큼 금
    if (w.hits) {
      g.strokeStyle = map === 'forest' ? '#2b1a0c' : 'rgba(200, 40, 40, 0.85)';
      g.lineWidth = 2 * u;
      for (var h2 = 0; h2 < w.hits; h2++) {
        var cx = -half * 0.5 + h2 * half * 0.5;
        g.beginPath();
        g.moveTo(cx - 3, -t);
        g.lineTo(cx + 3, -t * 0.2);
        g.lineTo(cx - 2, t * 0.4);
        g.lineTo(cx + 2, t);
        g.stroke();
      }
    }
    g.restore();
  }
  // 다음 차례에 솟을 자리(점선이 깜빡인다)
  function drawWallPlan(g, plan, len, thick, u, now) {
    var blink = 0.45 + 0.4 * Math.sin(now / 180);
    var ang = [0, Math.PI / 2, Math.PI / 4, (3 * Math.PI) / 4][plan.ang] || 0;
    g.save();
    g.translate(plan.x, plan.y);
    g.rotate(ang);
    g.strokeStyle = 'rgba(255, 120, 0,' + blink + ')';
    g.fillStyle = 'rgba(255, 190, 40,' + blink * 0.45 + ')';
    g.lineWidth = 2.5 * u;
    g.setLineDash([7 * u, 5 * u]);
    roundRect(g, -len / 2, -thick * 1.6, len, thick * 3.2, thick * 1.6);
    g.fill();
    g.stroke();
    g.restore();
  }

  // 숲의 나무(위에서 본 모습). 줄기 둘레가 맞는 자리, 잎은 조금 넓게 그린다
  function drawTree(g, t, u) {
    g.save();
    g.translate(t.x, t.y);
    g.fillStyle = 'rgba(20, 40, 10, 0.3)';
    g.beginPath();
    g.arc(4, 6, t.r * 1.25, 0, Math.PI * 2);
    g.fill();
    var r = rng(Math.round(t.x * 7 + t.y * 3));
    var cols = ['#1b5e20', '#2e7d32', '#388e3c'];
    for (var i = 0; i < 7; i++) {
      var a = (i / 7) * Math.PI * 2 + r();
      g.fillStyle = cols[i % 3];
      g.beginPath();
      g.arc(Math.cos(a) * t.r * 0.55, Math.sin(a) * t.r * 0.55, t.r * (0.6 + r() * 0.15), 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#43a047';
    g.beginPath();
    g.arc(-t.r * 0.15, -t.r * 0.2, t.r * 0.5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.15)';
    g.beginPath();
    g.arc(-t.r * 0.3, -t.r * 0.35, t.r * 0.25, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(20, 50, 15, 0.8)';
    g.lineWidth = 2 * u;
    g.beginPath();
    g.arc(0, 0, t.r, 0, Math.PI * 2);
    g.stroke();
    g.restore();
  }

  // 53 굴뚝: 위에서 본 벽돌 굴뚝, 눈 쌓인 테두리, 연기
  function drawChimney(g, it, u, now) {
    var s = it.r;
    g.save();
    g.translate(it.x, it.y);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(-s + 3, -s + 4, s * 2, s * 2);
    g.fillStyle = '#b23a2e';
    g.fillRect(-s, -s, s * 2, s * 2);
    g.strokeStyle = '#7f241b';
    g.lineWidth = 1.2 * u;
    for (var row = 0; row < 4; row++) {
      var y = -s + (row * s) / 2;
      g.beginPath();
      g.moveTo(-s, y);
      g.lineTo(s, y);
      g.stroke();
      for (var col = 0; col < 3; col++) {
        var x = -s + ((col + (row % 2 ? 0.5 : 0)) * s * 2) / 3;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x, y + s / 2);
        g.stroke();
      }
    }
    g.fillStyle = '#1b1b1b';
    g.fillRect(-s * 0.62, -s * 0.62, s * 1.24, s * 1.24);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 3 * u;
    g.strokeRect(-s, -s, s * 2, s * 2);
    var puff = (now / 900 + (it.pair || 0) * 0.5) % 1;
    g.fillStyle = 'rgba(230, 230, 230,' + 0.55 * (1 - puff) + ')';
    g.beginPath();
    g.arc(s * 0.2, -s * 0.2 - puff * s * 0.9, s * (0.3 + puff * 0.4), 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  // 57 뗏목: 널빤지 여섯 장
  function drawRaft(g, it, u) {
    g.save();
    g.translate(it.x, it.y);
    g.fillStyle = 'rgba(0, 40, 60, 0.25)';
    g.fillRect(-it.hw + 3, -it.hh + 5, it.hw * 2, it.hh * 2);
    var n = 6;
    for (var i = 0; i < n; i++) {
      g.fillStyle = i % 2 ? '#b08455' : '#c49865';
      g.fillRect(-it.hw + (i * it.hw * 2) / n, -it.hh, (it.hw * 2) / n - 1.5, it.hh * 2);
    }
    g.fillStyle = '#7a5530';
    g.fillRect(-it.hw, -it.hh * 0.6, it.hw * 2, it.hh * 0.16);
    g.fillRect(-it.hw, it.hh * 0.44, it.hw * 2, it.hh * 0.16);
    g.strokeStyle = 'rgba(255, 255, 255, 0.7)';
    g.lineWidth = 2 * u;
    g.strokeRect(-it.hw - 2, -it.hh - 2, it.hw * 2 + 4, it.hh * 2 + 4);
    g.restore();
  }

  // 58 소용돌이: 도는 나선
  function drawWhirl(g, it, u, now) {
    g.save();
    g.translate(it.x, it.y);
    var gr = g.createRadialGradient(0, 0, it.r * 0.1, 0, 0, it.r);
    gr.addColorStop(0, '#0a3d62');
    gr.addColorStop(1, 'rgba(30, 136, 229, 0.15)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, it.r, 0, Math.PI * 2);
    g.fill();
    g.rotate(-now / 260);
    g.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    g.lineWidth = 2 * u;
    for (var arm = 0; arm < 3; arm++) {
      g.beginPath();
      for (var k = 0; k <= 20; k++) {
        var tt = k / 20;
        var a = arm * ((Math.PI * 2) / 3) + tt * Math.PI * 1.6;
        var rr = it.r * (0.15 + tt * 0.85);
        g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      g.stroke();
    }
    g.restore();
  }

  // 61 덩굴: 꼬인 줄기와 잎. 걸린 만큼 해진다
  function drawVine(g, it, u) {
    var hits = (it.entry && it.entry.hits) || 0;
    var ax = it.seg.ax, bx = it.seg.bx, y = it.seg.ay;
    g.save();
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(0,0,0,0.2)';
    g.lineWidth = it.thick * 2;
    g.beginPath();
    g.moveTo(ax + 2, y + 4);
    g.lineTo(bx + 2, y + 4);
    g.stroke();
    for (var strand = 0; strand < 2; strand++) {
      g.strokeStyle = strand ? '#33691e' : '#558b2f';
      g.lineWidth = it.thick * 0.9;
      g.beginPath();
      for (var x = ax; x <= bx + 0.1; x += 6) {
        var yy = y + Math.sin((x - ax) / 9 + strand * Math.PI) * it.thick * 0.55;
        if (x === ax) g.moveTo(x, yy);
        else g.lineTo(x, yy);
      }
      g.stroke();
    }
    g.fillStyle = '#7cb342';
    var n = Math.max(3, Math.round((bx - ax) / 26));
    for (var i = 0; i <= n; i++) {
      var lx = ax + ((bx - ax) * i) / n;
      g.beginPath();
      g.ellipse(lx, y + (i % 2 ? -1 : 1) * it.thick * 0.9, it.thick * 0.7, it.thick * 0.38, i % 2 ? -0.6 : 0.6, 0, Math.PI * 2);
      g.fill();
    }
    // 양 끝 말뚝
    g.fillStyle = '#6d4c41';
    [ax, bx].forEach(function (px) {
      g.beginPath();
      g.arc(px, y, it.thick * 1.1, 0, Math.PI * 2);
      g.fill();
    });
    if (hits) {
      g.strokeStyle = '#3e2723';
      g.lineWidth = 2 * u;
      for (var h = 0; h < hits; h++) {
        var cx = ax + ((bx - ax) * (h + 1)) / (hits + 1);
        g.beginPath();
        g.moveTo(cx - 3, y - it.thick);
        g.lineTo(cx + 3, y + it.thick);
        g.stroke();
      }
    }
    g.restore();
  }

  // 62 벌집과 벌
  function drawBee(g, x, y, s, now, seed) {
    var flap = Math.sin(now / 30 + seed) > 0 ? 1 : 0.5;
    g.save();
    g.translate(x, y);
    g.fillStyle = 'rgba(255, 255, 255, 0.75)';
    g.beginPath();
    g.ellipse(-s * 0.3, -s * 0.6, s * 0.4, s * 0.3 * flap, -0.4, 0, Math.PI * 2);
    g.ellipse(s * 0.3, -s * 0.6, s * 0.4, s * 0.3 * flap, 0.4, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fdd835';
    g.beginPath();
    g.ellipse(0, 0, s * 0.7, s * 0.5, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#212121';
    g.fillRect(-s * 0.2, -s * 0.48, s * 0.16, s * 0.96);
    g.fillRect(s * 0.18, -s * 0.44, s * 0.14, s * 0.88);
    g.restore();
  }
  function drawHive(g, it, u, now) {
    g.save();
    g.translate(it.x, it.y);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.beginPath();
    g.arc(3, 5, it.r, 0, Math.PI * 2);
    g.fill();
    var rings = ['#e6a817', '#f2bf3a', '#e6a817', '#f7d060'];
    for (var i = 0; i < 4; i++) {
      g.fillStyle = rings[i];
      g.beginPath();
      g.arc(0, 0, it.r * (1 - i * 0.22), 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = '#a66d00';
    g.lineWidth = 1.5 * u;
    for (var k = 0; k < 4; k++) {
      g.beginPath();
      g.arc(0, 0, it.r * (1 - k * 0.22), 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = '#3e2723';
    g.beginPath();
    g.arc(0, it.r * 0.35, it.r * 0.18, 0, Math.PI * 2);
    g.fill();
    for (var b = 0; b < 3; b++) {
      var a = now / 420 + (b * Math.PI * 2) / 3;
      drawBee(g, Math.cos(a) * it.r * 1.35, Math.sin(a) * it.r * 1.1, Math.max(3.2, it.r * 0.22), now, b);
    }
    g.restore();
  }
  // 쏘인 사람의 돌 위에 맴도는 벌
  function drawBeesAround(g, x, y, r, now, seed) {
    for (var b = 0; b < 2; b++) {
      var a = now / 300 + seed + b * Math.PI;
      drawBee(g, x + Math.cos(a) * r * 1.1, y + Math.sin(a * 1.3) * r * 0.9, Math.max(3, r * 0.2), now, b + seed);
    }
  }

  // 판에 놓는 예전 카드의 맵 그림: 기뢰(바다), 튕김 버섯(숲), 진흙 늪(숲)
  function drawSeaMine(g, mn, u, now) {
    var blink = 0.5 + 0.5 * Math.sin(now / 160);
    g.save();
    g.translate(mn.x, mn.y);
    g.strokeStyle = '#263238';
    g.lineWidth = 3 * u;
    for (var i = 0; i < 8; i++) {
      var a = (i / 8) * Math.PI * 2;
      g.beginPath();
      g.moveTo(Math.cos(a) * mn.r * 0.8, Math.sin(a) * mn.r * 0.8);
      g.lineTo(Math.cos(a) * mn.r * 1.3, Math.sin(a) * mn.r * 1.3);
      g.stroke();
    }
    var gr = g.createRadialGradient(-mn.r * 0.3, -mn.r * 0.35, mn.r * 0.1, 0, 0, mn.r);
    gr.addColorStop(0, '#78909c');
    gr.addColorStop(1, '#263238');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, mn.r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255, 60, 40,' + (0.4 + 0.6 * blink) + ')';
    g.beginPath();
    g.arc(0, 0, mn.r * 0.25, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  function drawMushroom(g, pl, u) {
    g.save();
    g.translate(pl.x, pl.y);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.beginPath();
    g.arc(3, 5, pl.r, 0, Math.PI * 2);
    g.fill();
    var gr = g.createRadialGradient(-pl.r * 0.3, -pl.r * 0.3, pl.r * 0.1, 0, 0, pl.r);
    gr.addColorStop(0, '#ef5350');
    gr.addColorStop(1, '#b71c1c');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, pl.r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffffff';
    [[0, 0, 0.22], [-0.5, -0.3, 0.16], [0.45, -0.35, 0.14], [0.35, 0.45, 0.16], [-0.4, 0.45, 0.13]].forEach(function (d) {
      g.beginPath();
      g.arc(pl.r * d[0], pl.r * d[1], pl.r * d[2], 0, Math.PI * 2);
      g.fill();
    });
    g.strokeStyle = '#7f0000';
    g.lineWidth = 2 * u;
    g.beginPath();
    g.arc(0, 0, pl.r, 0, Math.PI * 2);
    g.stroke();
    g.restore();
  }
  function drawMud(g, sw, u) {
    g.save();
    var gr = g.createRadialGradient(sw.x - sw.r * 0.2, sw.y - sw.r * 0.2, sw.r * 0.1, sw.x, sw.y, sw.r);
    gr.addColorStop(0, '#6d5a3a');
    gr.addColorStop(1, '#4e3d24');
    g.fillStyle = gr;
    g.beginPath();
    var r = rng(Math.round(sw.x * 13 + sw.y * 7));
    for (var i = 0; i < 18; i++) {
      var a = (i / 18) * Math.PI * 2;
      var rr = sw.r * (0.9 + r() * 0.14);
      g.lineTo(sw.x + Math.cos(a) * rr, sw.y + Math.sin(a) * rr);
    }
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(255, 255, 255, 0.18)';
    for (var k = 0; k < 4; k++) {
      g.beginPath();
      g.arc(sw.x + (r() - 0.5) * sw.r, sw.y + (r() - 0.5) * sw.r, 2 + r() * 2, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  // ---------- 7판 프리즘 그림 ----------
  // 64 왕관: 돌 위의 금관(화면 방향으로 세운다)
  function drawCrown(g, x, y, r, ang, now) {
    var s = r * 0.9;
    g.save();
    g.translate(x, y);
    if (ang) g.rotate(ang);
    g.translate(0, -r * 0.15);
    var glow = 0.5 + 0.5 * Math.sin(now / 300);
    g.shadowColor = 'rgba(255, 200, 0,' + (0.5 + 0.4 * glow) + ')';
    g.shadowBlur = 10;
    g.fillStyle = '#ffca28';
    g.strokeStyle = '#8d6e00';
    g.lineWidth = Math.max(1.2, r * 0.06);
    g.beginPath();
    g.moveTo(-s * 0.55, s * 0.25);
    g.lineTo(-s * 0.6, -s * 0.25);
    g.lineTo(-s * 0.3, 0);
    g.lineTo(0, -s * 0.4);
    g.lineTo(s * 0.3, 0);
    g.lineTo(s * 0.6, -s * 0.25);
    g.lineTo(s * 0.55, s * 0.25);
    g.closePath();
    g.fill();
    g.shadowBlur = 0;
    g.stroke();
    var gems = ['#e53935', '#1e88e5', '#43a047'];
    for (var i = 0; i < 3; i++) {
      g.fillStyle = gems[i];
      g.beginPath();
      g.arc(-s * 0.3 + i * s * 0.3, s * 0.1, Math.max(1.5, s * 0.08), 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }
  // 65 끝장: 판 테두리가 붉게 숨 쉰다
  function drawSuddenBorder(g, W, H, u, now) {
    var pulse = 0.5 + 0.5 * Math.sin(now / 160);
    g.save();
    g.strokeStyle = 'rgba(255, 40, 40,' + (0.45 + 0.45 * pulse) + ')';
    g.lineWidth = (6 + 4 * pulse) * u;
    g.strokeRect(2 * u, 2 * u, W - 4 * u, H - 4 * u);
    g.restore();
  }
  // 66 큰 흔들림 예고: 미는 쪽 가장자리에 화살 줄
  var QUAKE_COL = { xmas: '255, 255, 255', sea: '120, 220, 255', forest: '210, 240, 160' };
  function drawQuakeWarn(g, map, W, H, dir, u, now) {
    var d = [[0, -1], [1, 0], [0, 1], [-1, 0]][dir] || [0, -1];
    var col = QUAKE_COL[map] || QUAKE_COL.xmas;
    var blink = 0.45 + 0.4 * Math.sin(now / 180);
    var flow = (now / 1000) * 40 % 60;
    g.save();
    g.strokeStyle = 'rgba(' + col + ',' + blink + ')';
    g.fillStyle = 'rgba(94, 53, 177,' + blink * 0.25 + ')';
    g.lineWidth = 4 * u;
    g.lineCap = 'round';
    // 미는 쪽 가장자리 띠
    var band = 26;
    if (d[1] < 0) g.fillRect(0, 0, W, band);
    else if (d[1] > 0) g.fillRect(0, H - band, W, band);
    else if (d[0] > 0) g.fillRect(W - band, 0, band, H);
    else g.fillRect(0, 0, band, H);
    var along = d[1] !== 0 ? W : H;
    var across = d[1] !== 0 ? H : W;
    for (var a = 40; a < along; a += 80) {
      for (var b = across - 150 + flow; b < across; b += 60) { // 미는 쪽 가장자리 가까이에만
        var px = d[1] !== 0 ? a : (d[0] > 0 ? b : across - b);
        var py = d[1] !== 0 ? (d[1] > 0 ? b : across - b) : a;
        g.beginPath();
        g.moveTo(px - d[0] * 10, py - d[1] * 10);
        g.lineTo(px + d[0] * 10, py + d[1] * 10);
        g.moveTo(px + d[0] * 10, py + d[1] * 10);
        g.lineTo(px + d[0] * 2 - d[1] * 7, py + d[1] * 2 + d[0] * 7);
        g.moveTo(px + d[0] * 10, py + d[1] * 10);
        g.lineTo(px + d[0] * 2 + d[1] * 7, py + d[1] * 2 - d[0] * 7);
        g.stroke();
      }
    }
    g.restore();
  }
  // 70 상어: 판 둘레를 도는 지느러미, 물릴 돌의 표시
  function sharkPos(W, H, now) {
    var inset = 16;
    var w = W - 2 * inset, h = H - 2 * inset, per = 2 * (w + h);
    var t = ((now / 1000) * 90) % per;
    if (t < w) return { x: inset + t, y: inset, ang: 0 };
    t -= w;
    if (t < h) return { x: W - inset, y: inset + t, ang: Math.PI / 2 };
    t -= h;
    if (t < w) return { x: W - inset - t, y: H - inset, ang: Math.PI };
    t -= w;
    return { x: inset, y: H - inset - t, ang: -Math.PI / 2 };
  }
  function drawSharkFin(g, W, H, u, now) {
    var p = sharkPos(W, H, now);
    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.ang);
    g.strokeStyle = 'rgba(255, 255, 255, 0.7)';
    g.lineWidth = 2 * u;
    g.beginPath();
    g.moveTo(-26, 4);
    g.quadraticCurveTo(-8, 10, 10, 4);
    g.stroke();
    g.fillStyle = '#455a64';
    g.beginPath();
    g.moveTo(-12, 3);
    g.quadraticCurveTo(-2, -4, 2, -18);
    g.quadraticCurveTo(6, -6, 12, 3);
    g.closePath();
    g.fill();
    g.strokeStyle = '#263238';
    g.lineWidth = 1.5 * u;
    g.stroke();
    g.restore();
  }
  function drawSharkMark(g, x, y, r, u, now) {
    var blink = 0.5 + 0.5 * Math.sin(now / 140);
    g.save();
    g.strokeStyle = 'rgba(255, 60, 60,' + (0.5 + 0.5 * blink) + ')';
    g.lineWidth = 3 * u;
    g.setLineDash([6 * u, 4 * u]);
    g.beginPath();
    g.arc(x, y, r + 8 + 3 * blink, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
    // 이빨 표시
    g.fillStyle = 'rgba(255, 255, 255, 0.9)';
    for (var i = 0; i < 6; i++) {
      var a = (i / 6) * Math.PI * 2 + now / 600;
      var cx = x + Math.cos(a) * (r + 8), cy = y + Math.sin(a) * (r + 8);
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * 6, cy + Math.sin(a) * 6);
      g.lineTo(cx - Math.sin(a) * 3, cy + Math.cos(a) * 3);
      g.lineTo(cx + Math.sin(a) * 3, cy - Math.cos(a) * 3);
      g.closePath();
      g.fill();
    }
    g.restore();
  }
  // 72 벌목: 굴러가는 나무(통나무 단면과 잎 조금)
  function drawLog(g, L, u, now) {
    g.save();
    g.translate(L.x, L.y);
    g.rotate((now / 120) % (Math.PI * 2));
    g.fillStyle = '#8d5a2b';
    g.beginPath();
    g.arc(0, 0, L.r, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#d9b382';
    g.lineWidth = 1.5 * u;
    for (var k = 1; k < 4; k++) {
      g.beginPath();
      g.arc(0, 0, (L.r * k) / 4, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = '#43a047';
    for (var i = 0; i < 4; i++) {
      var a = (i / 4) * Math.PI * 2;
      g.beginPath();
      g.arc(Math.cos(a) * L.r, Math.sin(a) * L.r, L.r * 0.28, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  root.AlkMaps = {
    BG: BG,
    drawScenery: drawScenery,
    drawWeather: drawWeather,
    drawBoard: drawBoard,
    drawThin: drawThin,
    drawGift: drawGift,
    drawWall: drawWall,
    drawWallPlan: drawWallPlan,
    drawTree: drawTree,
    drawChimney: drawChimney,
    drawRaft: drawRaft,
    drawWhirl: drawWhirl,
    drawVine: drawVine,
    drawHive: drawHive,
    drawBeesAround: drawBeesAround,
    drawSeaMine: drawSeaMine,
    drawMushroom: drawMushroom,
    drawMud: drawMud,
    drawCrown: drawCrown,
    drawSuddenBorder: drawSuddenBorder,
    drawQuakeWarn: drawQuakeWarn,
    drawSharkFin: drawSharkFin,
    drawSharkMark: drawSharkMark,
    drawLog: drawLog
  };
})(typeof window !== 'undefined' ? window : this);
