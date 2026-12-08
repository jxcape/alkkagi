/*
 * 증강 알까기: 보이는 것과 소리(12/8 4판, 크리스마스 판)
 * 그림은 모두 canvas 도형과 글자로 직접 그린다. 그림·소리 파일을 밖에서 받아 오지 않는다.
 * 규칙 계산과 두 기기 맞춤에는 끼어들지 않는다(이 파일은 그리기와 소리만 한다).
 */
(function (root) {
  'use strict';

  // 고정 씨앗 난수(풍경 배치용. 경기 씨앗과 따로)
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

  // ---------- 둘레 풍경(화면 좌표) ----------
  var cache = { key: '', canvas: null };

  function tree(c, x, y, s, rnd) {
    // 눈 쌓인 전나무: 세 층, 꼭대기 별, 장식 구슬
    c.save();
    c.translate(x, y);
    c.fillStyle = 'rgba(40, 60, 80, 0.18)';
    c.beginPath();
    c.ellipse(0, 2, s * 0.42, s * 0.1, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#6b4a2b';
    c.fillRect(-s * 0.06, -s * 0.14, s * 0.12, s * 0.16);
    var layers = [[0.42, -0.12, -0.5], [0.34, -0.36, -0.72], [0.25, -0.58, -0.95]];
    layers.forEach(function (L) {
      c.fillStyle = '#1f6b3a';
      c.beginPath();
      c.moveTo(-s * L[0], s * L[1]);
      c.lineTo(s * L[0], s * L[1]);
      c.lineTo(0, s * L[2]);
      c.closePath();
      c.fill();
      c.fillStyle = '#f4f9ff';
      c.beginPath();
      c.moveTo(-s * L[0] * 0.55, s * (L[1] + (L[2] - L[1]) * 0.45));
      c.lineTo(s * L[0] * 0.55, s * (L[1] + (L[2] - L[1]) * 0.45));
      c.lineTo(0, s * L[2]);
      c.closePath();
      c.fill();
    });
    var cols = ['#e53935', '#ffca28', '#42a5f5', '#ab47bc'];
    for (var i = 0; i < 5; i++) {
      c.fillStyle = cols[Math.floor(rnd() * cols.length)];
      c.beginPath();
      c.arc((rnd() - 0.5) * s * 0.5, -s * (0.2 + rnd() * 0.45), Math.max(1.5, s * 0.035), 0, Math.PI * 2);
      c.fill();
    }
    star(c, 0, -s * 0.97, s * 0.08, '#ffd54f');
    c.restore();
  }

  function star(c, x, y, r, color) {
    c.save();
    c.fillStyle = color;
    c.beginPath();
    for (var i = 0; i < 10; i++) {
      var a = -Math.PI / 2 + (i * Math.PI) / 5;
      var rr = i % 2 ? r * 0.45 : r;
      c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    c.closePath();
    c.fill();
    c.restore();
  }

  function house(c, x, y, s, rnd) {
    // 집: 벽, 눈 덮인 지붕, 굴뚝, 불 켜진 창
    var w = s * 0.9, h = s * 0.5;
    var walls = ['#b5533c', '#8d6e63', '#c97b3d', '#6d8b9c'];
    c.save();
    c.translate(x, y);
    c.fillStyle = 'rgba(40, 60, 80, 0.2)';
    c.beginPath();
    c.ellipse(0, 2, w * 0.6, s * 0.08, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = walls[Math.floor(rnd() * walls.length)];
    c.fillRect(-w / 2, -h, w, h);
    // 굴뚝
    c.fillStyle = '#7b3f2a';
    c.fillRect(w * 0.18, -h - s * 0.36, s * 0.13, s * 0.24);
    c.fillStyle = '#f4f9ff';
    c.fillRect(w * 0.16, -h - s * 0.38, s * 0.17, s * 0.05);
    // 지붕
    c.fillStyle = '#4e342e';
    c.beginPath();
    c.moveTo(-w * 0.62, -h);
    c.lineTo(w * 0.62, -h);
    c.lineTo(0, -h - s * 0.38);
    c.closePath();
    c.fill();
    c.fillStyle = '#f4f9ff';
    c.beginPath();
    c.moveTo(-w * 0.64, -h + 1);
    c.lineTo(w * 0.64, -h + 1);
    c.lineTo(w * 0.5, -h - s * 0.06);
    c.lineTo(0, -h - s * 0.4);
    c.lineTo(-w * 0.5, -h - s * 0.06);
    c.closePath();
    c.fill();
    // 창과 문
    c.fillStyle = '#ffd54f';
    c.fillRect(-w * 0.36, -h * 0.72, w * 0.2, h * 0.3);
    c.fillRect(w * 0.14, -h * 0.72, w * 0.2, h * 0.3);
    c.strokeStyle = 'rgba(80, 50, 20, 0.6)';
    c.lineWidth = Math.max(1, s * 0.012);
    c.strokeRect(-w * 0.36, -h * 0.72, w * 0.2, h * 0.3);
    c.strokeRect(w * 0.14, -h * 0.72, w * 0.2, h * 0.3);
    c.fillStyle = '#3e2723';
    c.fillRect(-w * 0.08, -h * 0.5, w * 0.16, h * 0.5);
    // 처마 끝 장식 전구
    var cols = ['#e53935', '#ffca28', '#66bb6a', '#42a5f5'];
    for (var i = 0; i < 6; i++) {
      c.fillStyle = cols[i % cols.length];
      c.beginPath();
      c.arc(-w * 0.5 + (i * w) / 5, -h + s * 0.02, Math.max(1.2, s * 0.022), 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }

  function snowman(c, x, y, s) {
    c.save();
    c.translate(x, y);
    c.fillStyle = 'rgba(40, 60, 80, 0.18)';
    c.beginPath();
    c.ellipse(0, 2, s * 0.3, s * 0.07, 0, 0, Math.PI * 2);
    c.fill();
    [[0, -s * 0.18, s * 0.2], [0, -s * 0.48, s * 0.15], [0, -s * 0.72, s * 0.11]].forEach(function (b) {
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.arc(b[0], b[1], b[2], 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = 'rgba(90, 120, 150, 0.45)';
      c.lineWidth = Math.max(1, s * 0.015);
      c.stroke();
    });
    // 모자, 목도리, 코, 눈
    c.fillStyle = '#263238';
    c.fillRect(-s * 0.1, -s * 0.95, s * 0.2, s * 0.13);
    c.fillRect(-s * 0.15, -s * 0.83, s * 0.3, s * 0.03);
    c.fillStyle = '#e53935';
    c.fillRect(-s * 0.15, -s * 0.62, s * 0.3, s * 0.05);
    c.fillStyle = '#fb8c00';
    c.beginPath();
    c.moveTo(0, -s * 0.72);
    c.lineTo(s * 0.12, -s * 0.7);
    c.lineTo(0, -s * 0.68);
    c.fill();
    c.fillStyle = '#263238';
    c.beginPath();
    c.arc(-s * 0.04, -s * 0.76, Math.max(1, s * 0.015), 0, Math.PI * 2);
    c.arc(s * 0.04, -s * 0.76, Math.max(1, s * 0.015), 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  function fence(c, x, y, s) {
    c.save();
    c.translate(x, y);
    c.fillStyle = '#8d6e63';
    var w = s * 0.9;
    for (var i = 0; i < 4; i++) c.fillRect(-w / 2 + (i * w) / 3 - s * 0.03, -s * 0.32, s * 0.06, s * 0.32);
    c.fillRect(-w / 2, -s * 0.25, w, s * 0.05);
    c.fillRect(-w / 2, -s * 0.12, w, s * 0.05);
    c.fillStyle = '#f4f9ff';
    for (var j = 0; j < 4; j++) c.fillRect(-w / 2 + (j * w) / 3 - s * 0.04, -s * 0.35, s * 0.08, s * 0.04);
    c.restore();
  }

  function presentPile(c, x, y, s, rnd) {
    var cols = [['#e53935', '#ffd54f'], ['#2e7d32', '#ffffff'], ['#1e88e5', '#ffd54f'], ['#8e24aa', '#ffffff']];
    c.save();
    c.translate(x, y);
    for (var i = 0; i < 3; i++) {
      var cc = cols[Math.floor(rnd() * cols.length)];
      var bw = s * (0.22 + rnd() * 0.12);
      var bx = (i - 1) * s * 0.24;
      var by = -bw;
      c.fillStyle = cc[0];
      c.fillRect(bx - bw / 2, by, bw, bw);
      c.fillStyle = cc[1];
      c.fillRect(bx - bw * 0.08, by, bw * 0.16, bw);
      c.fillRect(bx - bw / 2, by + bw * 0.42, bw, bw * 0.16);
    }
    c.restore();
  }

  function buildScenery(w, h, dpr, board) {
    var cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(w * dpr));
    cv.height = Math.max(1, Math.round(h * dpr));
    var c = cv.getContext('2d');
    c.scale(dpr, dpr);
    // 눈밭
    var gr = c.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#d9e7f2');
    gr.addColorStop(1, '#c3d6e6');
    c.fillStyle = gr;
    c.fillRect(0, 0, w, h);
    var rnd = rng(20261224);
    c.fillStyle = 'rgba(255,255,255,0.7)';
    for (var i = 0; i < (w * h) / 900; i++) {
      c.beginPath();
      c.arc(rnd() * w, rnd() * h, 0.6 + rnd() * 1.4, 0, Math.PI * 2);
      c.fill();
    }
    // 판 둘레의 차가운 물(가장자리 밖으로 나가면 빠진다)
    var mw = board.moat;
    var ox = board.x - mw, oy = board.y - mw, ow = board.w + 2 * mw, oh = board.h + 2 * mw;
    c.save();
    c.shadowColor = 'rgba(20, 40, 60, 0.35)';
    c.shadowBlur = 10;
    roundRect(c, ox - 3, oy - 3, ow + 6, oh + 6, mw + 4);
    c.fillStyle = '#f7fbff';
    c.fill();
    c.restore();
    var wg = c.createLinearGradient(ox, oy, ox, oy + oh);
    wg.addColorStop(0, '#0e3150');
    wg.addColorStop(1, '#08213a');
    roundRect(c, ox, oy, ow, oh, mw);
    c.fillStyle = wg;
    c.fill();
    // 물결
    c.strokeStyle = 'rgba(140, 200, 240, 0.25)';
    c.lineWidth = 1;
    for (var k = 0; k < 40; k++) {
      var side = k % 4;
      var t = rnd();
      var px = side < 2 ? ox + t * ow : side === 2 ? ox + mw * 0.5 : ox + ow - mw * 0.5;
      var py = side >= 2 ? oy + t * oh : side === 0 ? oy + mw * 0.5 : oy + oh - mw * 0.5;
      c.beginPath();
      c.moveTo(px - 4, py);
      c.quadraticCurveTo(px, py - 2, px + 4, py);
      c.stroke();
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
        // 물체가 차지하는 칸(바닥 가운데 jx, jy, 위로 s)
        if (jx + s * 0.5 > ox - pad && jx - s * 0.5 < ox + ow + pad && jy > oy - pad && jy - s < oy + oh + pad) continue;
        var roll = rnd();
        items.push({ x: jx, y: jy, s: s, kind: roll < 0.38 ? 'tree' : roll < 0.62 ? 'house' : roll < 0.78 ? 'snowman' : roll < 0.9 ? 'present' : 'fence', seed: Math.floor(rnd() * 1e9) });
      }
    }
    items.sort(function (a, b) { return a.y - b.y; });
    items.forEach(function (it) {
      var r2 = rng(it.seed);
      if (it.kind === 'tree') tree(c, it.x, it.y, it.s, r2);
      else if (it.kind === 'house') house(c, it.x, it.y, it.s, r2);
      else if (it.kind === 'snowman') snowman(c, it.x, it.y, it.s * 0.9);
      else if (it.kind === 'present') presentPile(c, it.x, it.y, it.s * 0.8, r2);
      else fence(c, it.x, it.y, it.s);
    });
    // 판 네 귀퉁이의 작은 트리(물 바깥)
    var cr = rng(7);
    [[ox - mw * 0.2, oy + 2], [ox + ow + mw * 0.2, oy + 2], [ox - mw * 0.2, oy + oh + mw * 0.9], [ox + ow + mw * 0.2, oy + oh + mw * 0.9]].forEach(function (p) {
      tree(c, p[0], p[1], Math.max(26, mw * 3), cr);
    });
    return { canvas: cv, items: items };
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

  // 화면 전체 풍경을 그린다(크기가 바뀔 때만 다시 만든다). board: 화면 좌표의 판 { x, y, w, h, moat }
  function drawScenery(g, w, h, dpr, board) {
    var key = [Math.round(w), Math.round(h), dpr, Math.round(board.x), Math.round(board.y), Math.round(board.w), Math.round(board.h)].join(':');
    if (cache.key !== key) {
      cache.key = key;
      cache.built = buildScenery(w, h, dpr, board);
    }
    g.drawImage(cache.built.canvas, 0, 0, w, h);
    return cache.built.items.length;
  }

  // 내리는 눈(화면 좌표, 가볍게)
  var flakes = null;
  function drawSnowfall(g, w, h, now) {
    if (!flakes) {
      var r = rng(99);
      flakes = [];
      for (var i = 0; i < 46; i++) flakes.push({ x: r(), y: r(), s: 0.8 + r() * 1.8, v: 12 + r() * 22, d: r() * 6 });
    }
    g.save();
    g.fillStyle = 'rgba(255,255,255,0.8)';
    var t = now / 1000;
    flakes.forEach(function (f) {
      var y = (f.y * h + t * f.v) % (h + 10) - 5;
      var x = (f.x * w + Math.sin(t * 0.8 + f.d) * 8 + w) % w;
      g.beginPath();
      g.arc(x, y, f.s, 0, Math.PI * 2);
      g.fill();
    });
    g.restore();
  }

  // ---------- 판(판 좌표) ----------
  var boardCracks = null;
  function drawIceBoard(g, W, H, u) {
    var gr = g.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, '#eef8fe');
    gr.addColorStop(0.5, '#d9eef9');
    gr.addColorStop(1, '#c6e2f2');
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
    // 반짝이는 결(판 안에서만)
    g.save();
    g.beginPath();
    g.rect(0, 0, W, H);
    g.clip();
    g.globalAlpha = 0.35;
    g.strokeStyle = '#ffffff';
    g.lineWidth = 10;
    for (var i = -2; i < 8; i++) {
      g.beginPath();
      g.moveTo(i * 90, 0);
      g.lineTo(i * 90 + H * 0.45, H);
      g.stroke();
    }
    g.restore();
    // 얼음 금
    g.save();
    g.beginPath();
    g.rect(0, 0, W, H);
    g.clip();
    if (!boardCracks) {
      var r = rng(1225);
      boardCracks = [];
      for (var k = 0; k < 9; k++) {
        var x = r() * W, y = r() * H, pts = [[x, y]];
        for (var j = 0; j < 4; j++) { x += (r() - 0.5) * 60; y += (r() - 0.5) * 60; pts.push([x, y]); }
        boardCracks.push(pts);
      }
    }
    g.save();
    g.strokeStyle = 'rgba(120, 170, 205, 0.45)';
    g.lineWidth = 1.2 * u;
    boardCracks.forEach(function (pts) {
      g.beginPath();
      pts.forEach(function (p, idx) { if (idx) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); });
      g.stroke();
    });
    g.restore();
    g.restore();
    // 가운데 줄(두 편의 경계)
    g.save();
    g.strokeStyle = 'rgba(90, 140, 185, 0.55)';
    g.lineWidth = 2.5 * u;
    g.setLineDash([10 * u, 8 * u]);
    g.beginPath();
    g.moveTo(0, H / 2);
    g.lineTo(W, H / 2);
    g.stroke();
    g.restore();
    // 가장자리의 눈 둔덕(그 밖은 물)
    g.save();
    g.strokeStyle = '#ffffff';
    g.lineWidth = 6 * u;
    g.strokeRect(3 * u, 3 * u, W - 6 * u, H - 6 * u);
    g.strokeStyle = 'rgba(70, 120, 160, 0.55)';
    g.lineWidth = 1.5 * u;
    g.strokeRect(0, 0, W, H);
    g.restore();
  }

  // 살얼음(긴 판 막이): 단계마다 판이 짙은 물빛으로 비치고 금이 는다
  var thinCracks = null;
  function drawThinIce(g, W, H, level, u, now) {
    g.save();
    g.beginPath();
    g.rect(0, 0, W, H);
    g.clip();
    var a = Math.min(0.38, 0.1 + level * 0.045);
    g.fillStyle = 'rgba(20, 90, 150,' + a + ')';
    g.fillRect(0, 0, W, H);
    if (!thinCracks) {
      var r = rng(4096);
      thinCracks = [];
      for (var k = 0; k < 40; k++) {
        var x = r() * W, y = r() * H, pts = [[x, y]];
        for (var j = 0; j < 6; j++) { x += (r() - 0.5) * 70; y += (r() - 0.5) * 70; pts.push([x, y]); }
        thinCracks.push(pts);
      }
    }
    var n = Math.min(thinCracks.length, 4 + level * 4);
    g.strokeStyle = 'rgba(235, 248, 255, 0.85)';
    g.lineWidth = 1.6 * u;
    for (var i = 0; i < n; i++) {
      g.beginPath();
      thinCracks[i].forEach(function (p, idx) { if (idx) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); });
      g.stroke();
    }
    // 가장자리가 숨 쉬듯 빛난다(지금 미끄럽다)
    var pulse = 0.5 + 0.5 * Math.sin(now / 300);
    g.strokeStyle = 'rgba(150, 220, 255,' + (0.35 + 0.4 * pulse) + ')';
    g.lineWidth = 6 * u;
    g.strokeRect(0, 0, W, H);
    g.restore();
  }

  // 얼음판 증강: 그 절반이 더 미끄럽다(파란 윤기와 줄무늬)
  function drawSlick(g, W, y0, h, u) {
    g.save();
    g.fillStyle = 'rgba(80, 170, 240, 0.22)';
    g.fillRect(0, y0, W, h);
    g.beginPath();
    g.rect(0, y0, W, h);
    g.clip();
    g.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    g.lineWidth = 3 * u;
    for (var x = -h; x < W + h; x += 34) {
      g.beginPath();
      g.moveTo(x, y0);
      g.lineTo(x + h * 0.6, y0 + h);
      g.stroke();
    }
    g.restore();
  }

  // 얼음 구멍(구멍 증강)
  function drawIceHole(g, h, u, ownerColor) {
    g.save();
    var r = rng(Math.round(h.x * 31 + h.y * 17));
    g.fillStyle = '#ffffff';
    g.beginPath();
    for (var i = 0; i < 14; i++) {
      var a = (i / 14) * Math.PI * 2;
      var rr = h.r * (1.08 + r() * 0.16);
      g.lineTo(h.x + Math.cos(a) * rr, h.y + Math.sin(a) * rr);
    }
    g.closePath();
    g.fill();
    var gr = g.createRadialGradient(h.x, h.y, h.r * 0.1, h.x, h.y, h.r);
    gr.addColorStop(0, '#03101c');
    gr.addColorStop(1, '#16466a');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(h.x, h.y, h.r, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = ownerColor;
    g.lineWidth = 2 * u;
    g.stroke();
    g.restore();
  }

  // 늪 증강: 눈더미(들어온 돌이 선다)
  function drawSnowDrift(g, sw, u) {
    g.save();
    var gr = g.createRadialGradient(sw.x - sw.r * 0.25, sw.y - sw.r * 0.3, sw.r * 0.1, sw.x, sw.y, sw.r);
    gr.addColorStop(0, '#ffffff');
    gr.addColorStop(0.7, '#e6f0f8');
    gr.addColorStop(1, '#b4cde0');
    g.fillStyle = gr;
    g.beginPath();
    var r = rng(Math.round(sw.x * 13 + sw.y * 7));
    for (var i = 0; i < 18; i++) {
      var a = (i / 18) * Math.PI * 2;
      var rr = sw.r * (0.92 + r() * 0.12);
      g.lineTo(sw.x + Math.cos(a) * rr, sw.y + Math.sin(a) * rr);
    }
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(70, 110, 150, 0.8)';
    g.lineWidth = 2 * u;
    g.setLineDash([5 * u, 4 * u]);
    g.stroke();
    g.restore();
  }

  // 튕김 기둥 증강: 위에서 본 트리
  function drawTreeTop(g, pl, u) {
    g.save();
    g.translate(pl.x, pl.y);
    var layers = [[1, '#174f2b'], [0.74, '#1f6b3a'], [0.48, '#2e8b4c']];
    layers.forEach(function (L) {
      g.fillStyle = L[1];
      g.beginPath();
      for (var i = 0; i < 16; i++) {
        var a = (i / 16) * Math.PI * 2;
        var rr = pl.r * L[0] * (i % 2 ? 0.78 : 1);
        g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      g.closePath();
      g.fill();
    });
    g.strokeStyle = '#0d3a1e';
    g.lineWidth = 2.5 * u;
    g.beginPath();
    g.arc(0, 0, pl.r, 0, Math.PI * 2);
    g.stroke();
    var cols = ['#e53935', '#ffca28', '#42a5f5', '#ffffff'];
    for (var k = 0; k < 6; k++) {
      var b = (k / 6) * Math.PI * 2 + 0.4;
      g.fillStyle = cols[k % cols.length];
      g.beginPath();
      g.arc(Math.cos(b) * pl.r * 0.62, Math.sin(b) * pl.r * 0.62, Math.max(2, pl.r * 0.1), 0, Math.PI * 2);
      g.fill();
    }
    star(g, 0, 0, pl.r * 0.32, '#ffd54f');
    g.restore();
  }

  // 지뢰 증강: 불붙은 심지가 달린 빨간 장식공(닿으면 터진다)
  function drawFireBauble(g, mn, u, now) {
    var blink = 0.5 + 0.5 * Math.sin(now / 160);
    g.save();
    g.translate(mn.x, mn.y);
    g.strokeStyle = 'rgba(255, 90, 40,' + (0.35 + 0.5 * blink) + ')';
    g.lineWidth = 3 * u;
    g.beginPath();
    g.arc(0, 0, mn.r + 5 * u, 0, Math.PI * 2);
    g.stroke();
    var gr = g.createRadialGradient(-mn.r * 0.3, -mn.r * 0.35, mn.r * 0.1, 0, 0, mn.r);
    gr.addColorStop(0, '#ff8a80');
    gr.addColorStop(1, '#b71c1c');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, mn.r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffca28';
    g.fillRect(-mn.r * 0.3, -mn.r * 1.12, mn.r * 0.6, mn.r * 0.3);
    g.strokeStyle = '#4e342e';
    g.lineWidth = 2 * u;
    g.beginPath();
    g.moveTo(0, -mn.r * 1.1);
    g.quadraticCurveTo(mn.r * 0.4, -mn.r * 1.5, mn.r * 0.2, -mn.r * 1.8);
    g.stroke();
    star(g, mn.r * 0.2, -mn.r * 1.85, (3 + 3 * blink) * u, '#ffeb3b');
    g.restore();
  }

  // 주사위(화면 좌표). roll 이 0 보다 크면 구르는 중이라 기울여 그린다
  function drawDie(g, x, y, size, face, roll) {
    g.save();
    g.translate(x, y);
    g.rotate(roll * 2.4);
    var h = size / 2;
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(-h + 4, -h + 6, size, size);
    g.fillStyle = '#fffaf0';
    g.strokeStyle = '#4a148c';
    g.lineWidth = 3;
    g.beginPath();
    var r = size * 0.18;
    g.moveTo(-h + r, -h);
    g.arcTo(h, -h, h, h, r);
    g.arcTo(h, h, -h, h, r);
    g.arcTo(-h, h, -h, -h, r);
    g.arcTo(-h, -h, h, -h, r);
    g.closePath();
    g.fill();
    g.stroke();
    var q = size * 0.27;
    var spots = { 1: [[0, 0]], 2: [[-q, -q], [q, q]], 3: [[-q, -q], [0, 0], [q, q]], 4: [[-q, -q], [q, -q], [-q, q], [q, q]], 5: [[-q, -q], [q, -q], [0, 0], [-q, q], [q, q]], 6: [[-q, -q], [q, -q], [-q, 0], [q, 0], [-q, q], [q, q]] }[face] || [];
    g.fillStyle = face === 1 ? '#c62828' : '#4a148c';
    spots.forEach(function (sp) {
      g.beginPath();
      g.arc(sp[0], sp[1], size * (face === 1 ? 0.13 : 0.085), 0, Math.PI * 2);
      g.fill();
    });
    g.restore();
  }

  // 울타리(판 좌표): 내 쪽 가장자리를 따라 말뚝과 가로대. hits 가 1이면 금이 가고 한쪽이 기운다
  function drawFence(g, W, edgeY, bottom, hits, u) {
    var dir = bottom ? -1 : 1; // 판 안쪽
    var y0 = edgeY + dir * 4;
    g.save();
    g.strokeStyle = hits ? '#a1887f' : '#6d4c41';
    g.lineWidth = 5;
    g.lineCap = 'round';
    for (var k = 0; k < 2; k++) {
      g.beginPath();
      g.moveTo(6, y0 + dir * (6 + k * 9));
      g.lineTo(W - 6, y0 + dir * (6 + k * 9));
      g.stroke();
    }
    g.fillStyle = hits ? '#bcaaa4' : '#8d6e63';
    g.strokeStyle = '#3e2723';
    g.lineWidth = 1.5 * u;
    for (var x = 12; x < W - 6; x += 28) {
      var tilt = hits && (x / 28) % 3 < 1 ? 3 : 0;
      g.beginPath();
      g.rect(x - 4, Math.min(y0, y0 + dir * 22) - tilt, 8, 22);
      g.fill();
      g.stroke();
    }
    if (hits) {
      g.strokeStyle = 'rgba(255, 82, 82, 0.9)';
      g.lineWidth = 2.5 * u;
      for (var cx = 40; cx < W; cx += 110) {
        g.beginPath();
        g.moveTo(cx, y0 + dir * 4);
        g.lineTo(cx + 8, y0 + dir * 12);
        g.lineTo(cx - 4, y0 + dir * 20);
        g.stroke();
      }
    }
    g.restore();
  }

  // 판 덤으로 깎인 가장자리(판 좌표): 어두운 물 띠와 깨진 금
  function drawCutEdge(g, W, y, h, bottom, u, now) {
    g.save();
    var gr = g.createLinearGradient(0, bottom ? y : y + h, 0, bottom ? y + h : y);
    gr.addColorStop(0, 'rgba(14, 49, 80, 0.55)');
    gr.addColorStop(1, 'rgba(8, 33, 58, 0.92)');
    g.fillStyle = gr;
    g.fillRect(0, y, W, h);
    var edge = bottom ? y : y + h;
    g.strokeStyle = 'rgba(235, 248, 255, ' + (0.6 + 0.3 * Math.sin(now / 250)) + ')';
    g.lineWidth = 2.5 * u;
    g.beginPath();
    for (var x = 0; x <= W; x += 14) g.lineTo(x, edge + ((x / 14) % 2 ? 3 : -3));
    g.stroke();
    g.restore();
  }

  // 선물 상자(판 좌표, 화면 방향으로 세운다)
  var GIFT_COLORS = [['#e53935', '#ffd54f'], ['#2e7d32', '#ffffff'], ['#1e88e5', '#ffd54f'], ['#8e24aa', '#ffffff']];
  function drawGift(g, gf, r, u, now, ang) {
    var bob = Math.sin(now / 320 + gf.id) * 2 * u;
    var cc = GIFT_COLORS[gf.id % GIFT_COLORS.length];
    var s = r * 1.5;
    g.save();
    g.translate(gf.x, gf.y);
    if (ang) g.rotate(-ang); // 판을 돌려 그려도 상자는 화면 방향으로 선다
    g.fillStyle = 'rgba(30, 60, 90, 0.25)';
    g.beginPath();
    g.ellipse(0, s * 0.55, s * 0.6, s * 0.18, 0, 0, Math.PI * 2);
    g.fill();
    g.translate(0, bob - s * 0.1);
    g.fillStyle = cc[0];
    g.fillRect(-s / 2, -s / 2, s, s);
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.fillRect(-s / 2, s * 0.2, s, s * 0.3);
    g.fillStyle = cc[1];
    g.fillRect(-s * 0.09, -s / 2, s * 0.18, s);
    g.fillRect(-s / 2, -s * 0.09, s, s * 0.18);
    // 리본 매듭
    g.beginPath();
    g.ellipse(-s * 0.18, -s * 0.58, s * 0.18, s * 0.11, -0.5, 0, Math.PI * 2);
    g.ellipse(s * 0.18, -s * 0.58, s * 0.18, s * 0.11, 0.5, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    g.lineWidth = 1.5 * u;
    g.strokeRect(-s / 2, -s / 2, s, s);
    var tw = 0.5 + 0.5 * Math.sin(now / 250 + gf.id * 2);
    star(g, s * 0.45, -s * 0.55, (3 + 4 * tw) * u, 'rgba(255, 255, 255,' + (0.5 + 0.5 * tw) + ')');
    g.restore();
  }

  // ---------- 소리(브라우저에서 바로 만든다) ----------
  var sound = (function () {
    var ctx = null;
    var master = null;
    var muted = false;
    try { muted = window.localStorage.getItem('alkkagi.mute') === '1'; } catch (e) { /* 없어도 된다 */ }
    var noiseBuf = null;
    function unlock() {
      var AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return;
      try {
        if (!ctx) {
          ctx = new AC();
          master = ctx.createGain();
          master.gain.value = 0.55;
          master.connect(ctx.destination);
        }
        if (ctx.state === 'suspended') ctx.resume();
      } catch (e) {
        ctx = null;
      }
    }
    function noise() {
      if (noiseBuf) return noiseBuf;
      noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.6), ctx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      return noiseBuf;
    }
    function env(node, t0, a, peak, dur) {
      node.gain.setValueAtTime(0.0001, t0);
      node.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + a);
      node.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    }
    function tone(type, f0, f1, dur, vol, delay) {
      var t0 = ctx.currentTime + (delay || 0);
      var o = ctx.createOscillator();
      var gn = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t0);
      if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
      env(gn, t0, 0.005, vol, dur);
      o.connect(gn);
      gn.connect(master);
      o.start(t0);
      o.stop(t0 + dur + 0.02);
    }
    function burst(dur, vol, freq, q, delay, type) {
      var t0 = ctx.currentTime + (delay || 0);
      var src = ctx.createBufferSource();
      src.buffer = noise();
      var f = ctx.createBiquadFilter();
      f.type = type || 'bandpass';
      f.frequency.value = freq;
      f.Q.value = q;
      var gn = ctx.createGain();
      env(gn, t0, 0.003, vol, dur);
      src.connect(f);
      f.connect(gn);
      gn.connect(master);
      src.start(t0);
      src.stop(t0 + dur + 0.02);
    }
    function play(kind, p) {
      if (muted || !ctx || ctx.state !== 'running') return;
      var k = Math.max(0.15, Math.min(1, p === undefined ? 1 : p));
      try {
        if (kind === 'hit') {
          burst(0.06 + 0.06 * k, 0.5 * k, 2400, 1.2);
          tone('triangle', 520 + 300 * k, 180, 0.08 + 0.05 * k, 0.35 * k);
        } else if (kind === 'fall') {
          tone('sine', 700, 140, 0.35, 0.4);
          burst(0.35, 0.35, 900, 0.7, 0.18, 'lowpass');
        } else if (kind === 'gift') {
          [784, 988, 1175, 1568].forEach(function (f, i) { tone('triangle', f, f, 0.18, 0.28, i * 0.07); });
          burst(0.25, 0.12, 6000, 2, 0.05, 'highpass');
        } else if (kind === 'mine') {
          burst(0.5, 0.8, 300, 0.6, 0, 'lowpass');
          tone('sine', 120, 40, 0.4, 0.6);
        } else if (kind === 'dice') {
          // 주사위 구르는 소리: 짧은 딱딱이 여럿
          for (var di = 0; di < 6; di++) burst(0.03, 0.35, 2600 + di * 300, 4, di * 0.05, 'bandpass');
          tone('triangle', 700, 900, 0.08, 0.15, 0.32);
        } else if (kind === 'synergy') {
          // 덤이 켜지는 소리: 밝은 화음이 올라간다
          [523, 659, 784, 1047].forEach(function (f, i) { tone('sine', f, f, 0.35, 0.22, i * 0.06); });
          tone('triangle', 1568, 2093, 0.3, 0.12, 0.24);
        } else if (kind === 'thud') {
          // 무거운 돌을 맞힌 소리: 낮고 둔한 쿵
          tone('sine', 110, 42, 0.32, 0.7 * k);
          tone('triangle', 220, 70, 0.12, 0.25 * k);
          burst(0.18, 0.45 * k, 260, 0.8, 0, 'lowpass');
        } else if (kind === 'crack') {
          // 얼음 금 가는 소리
          [0, 0.05, 0.11].forEach(function (d) { burst(0.05, 0.4 * k, 3200 + d * 9000, 3, d, 'bandpass'); });
          tone('sine', 1800, 600, 0.25, 0.12 * k, 0.02);
        } else if (kind === 'pick') {
          tone('square', 880, 1320, 0.09, 0.14);
        } else if (kind === 'flick') {
          tone('triangle', 300 + 200 * k, 900, 0.07, 0.12);
        }
      } catch (e) {
        /* 소리가 안 나도 게임은 된다 */
      }
    }
    return {
      unlock: unlock,
      play: play,
      isMuted: function () { return muted; },
      ready: function () { return !!ctx && ctx.state === 'running'; },
      setMuted: function (v) {
        muted = !!v;
        try { window.localStorage.setItem('alkkagi.mute', muted ? '1' : '0'); } catch (e) { /* 없어도 된다 */ }
      }
    };
  })();

  root.AlkLook = {
    drawScenery: drawScenery,
    drawSnowfall: drawSnowfall,
    drawIceBoard: drawIceBoard,
    drawSlick: drawSlick,
    drawThinIce: drawThinIce,
    drawIceHole: drawIceHole,
    drawSnowDrift: drawSnowDrift,
    drawTreeTop: drawTreeTop,
    drawFireBauble: drawFireBauble,
    drawGift: drawGift,
    drawDie: drawDie,
    drawFence: drawFence,
    drawCutEdge: drawCutEdge,
    star: star,
    sound: sound
  };
})(typeof window !== 'undefined' ? window : this);
