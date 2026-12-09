/*
 * 화면 그리기와 손가락 입력. 규칙과 물리는 game.js(window.Alkkagi)에 있다.
 * 화면은 사람이 한 일을 자료 한 덩어리로 만들어 넘기기만 한다(submit).
 *   한 기기: Alkkagi.act 에 바로 넣는다
 *   각자 기기: online.js 의 Session.act 에 넣고, Session 이 상대에게 보낸다
 */
(function () {
  'use strict';
  var A = window.Alkkagi;
  var NET = window.AlkkagiTransport;
  var O = window.AlkkagiOnline;
  var NAMES = ['흑', '백'];
  var STORE_KEY = 'alkkagi.settings.v1';
  var MIN_HIT_PX = 22; // 누르는 범위 반지름. 지름 44px 아래로 내려가지 않는다
  var ARM_MOVE_PX = 8; // 이만큼 움직여야 당기기로 본다
  var BAR_SPACE = 92; // 판 위아래에 사람 띠와 당길 여백으로 비워 두는 최소 높이(px)
  var MOAT = 10; // 판 둘레의 물(px). 가장자리 밖으로 나가면 빠진다는 것이 보이게
  var LOOK = window.AlkLook; // 크리스마스 판 그림과 소리(look.js)
  var MAPG = window.AlkMaps; // 6판 바다·숲 판 그림, 솟는 벽과 맵 증강 그림(maps.js)
  var SOUND = LOOK.sound;
  var MAP_NAMES = { xmas: '크리스마스', sea: '바다', forest: '숲' };
  // 긴 판 막이의 이름(규칙은 같고 맵마다 이름과 색만 다르다)
  var THIN_NAMES = { xmas: ['살얼음', '판이 점점 미끄러워진다', '#a8e4ff'], sea: ['썰물', '물이 빠져 점점 잘 나간다', '#ffe0a3'], forest: ['이슬', '풀이 젖어 점점 미끄러워진다', '#c8f0ff'] };
  function mapNow(m) { return m ? A.mapOf(m) : 'xmas'; }
  function augName(id) { return A.augName(ui.m || { settings: {} }, id); }
  var GIFT_WORD = { xmas: '선물', sea: '보물', forest: '열매' };
  // 7판: 판이 끝난 까닭
  var REASON_TEXT = { crown: '왕관 돌이 빠져 그 판을 졌다.', sudden: '끝장: 먼저 돌을 잃은 쪽이 졌다.', shark: '상어가 마지막 돌을 물어 갔다.', quake: '큰 흔들림에 마지막 돌이 밀려 나갔다.' };
  var DIR_NAMES = ['위쪽', '오른쪽', '아래쪽', '왼쪽'];
  var WALL_WORD = { xmas: '눈 벽', sea: '암초', forest: '통나무' };
  var WALL_DUST = { xmas: ['#ffffff', '#d6ecff', '#9fd3f5'], sea: ['#cfd8dc', '#ff8a80', '#ffffff'], forest: ['#8d6e63', '#a1887f', '#c5e1a5'] };

  function $(id) { return document.getElementById(id); }
  var canvas = $('board');
  var g = canvas.getContext('2d');
  var stage = $('stage');

  // ---------- 설정 저장(없어도 게임은 된다) ----------
  var storageOk = true;
  function loadSettings() {
    try {
      var raw = window.localStorage.getItem(STORE_KEY);
      if (raw) {
        var saved = JSON.parse(raw);
        // 12/8 5판 전에 저장한 설정(판 크기 칸 없음)은 돌 수를 판 크기의 기본(넓게 7개)으로 새로 잡는다
        if (saved && !saved.boardSize) delete saved.stoneCount;
        return A.sanitizeSettings(saved);
      }
    } catch (e) {
      storageOk = false;
    }
    return A.sanitizeSettings(A.DEFAULT_SETTINGS);
  }
  function saveSettings() {
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify(settings));
      storageOk = true;
    } catch (e) {
      storageOk = false;
    }
  }
  var settings = loadSettings();

  // ---------- 화면 상태 ----------
  var ui = {
    screen: 'title', // 'title' | 'match' | 'sandbox' | 'online'
    m: null,
    session: null, // 각자 기기 경기
    net: null, // { code, role, link, connecting }
    flip: false, // 백 쪽 화면은 판을 반 바퀴 돌려 그린다
    drag: null,
    aim: null, // 타이밍 막대: 당겨 놓아 잡힌 조준 { stoneId, idx, owner, dx, dy, k, spec }
    hold: null, // 치기를 누르고 있는 중 { src: 'pointer'|'key', pointerId, t0, from }
    strike: null, // 막 친 결과 글 { text, color, until, pos, spec }
    lastStrike: null, // 자동 조작 확인용(마지막 판정)
    placing: null,
    effects: [],
    bigs: [], // 화면 가운데 큰 글자 { text, sub, color, start, dur }
    shake: null, // 화면 흔들림 { start, dur, amp }
    wallRise: {}, // 솟는 벽이 솟기 시작한 때(벽 번호마다, 그리기만 쓴다)
    freezeUntil: 0, // 짧게 멈췄다 가는 때(보이는 쪽만. 규칙 계산은 그대로)
    resultShown: false,
    resultTimer: null,
    sig: ''
  };
  var L = { w: 390, h: 600, dpr: 1, scale: 1, ox: 0, oy: 0 };

  function randomSeed() { return Math.floor(Math.random() * 4294967296); }

  function josa(word, withFinal, withoutFinal) {
    var ch = word.charCodeAt(word.length - 1);
    if (ch < 0xac00 || ch > 0xd7a3) return word + withoutFinal;
    return word + ((ch - 0xac00) % 28 ? withFinal : withoutFinal);
  }

  function online() { return ui.screen === 'online'; }
  function myPlayer() { return online() && ui.session ? ui.session.me : null; }

  // 사람이 한 일 하나를 넘긴다
  function submit(action) {
    if (online()) return ui.session ? ui.session.act(action) : { ok: false };
    if (!ui.m) return { ok: false };
    return A.act(ui.m, action);
  }

  // 이 화면에서 p 쪽을 만질 수 있나
  function canControl(p) {
    if (!online()) return true;
    var s = ui.session;
    return !!(s && s.me === p && s.canAct());
  }

  // ---------- 판 크기 ----------
  var stageRect = { width: 390, height: 600 };
  function resize() {
    var rect = stage.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    stageRect = { width: rect.width, height: rect.height, dpr: dpr };
    relayout();
  }

  // 판을 화면에 놓는다(프레임마다 부른다. 판 크기는 경기마다, 방향은 화면 모양과 설정 "판 방향"으로 정한다)
  // 12/8 5판: 가로가 긴 화면에서는 판을 눕혀 긴 쪽이 화면 가로를 따라가게 그린다. 내 편이 왼쪽, 상대가 오른쪽.
  // 규칙 계산의 판은 하나이고 보이는 쪽에서만 돌린다(ang: 판 좌표를 화면으로 돌리는 각, 시계 방향)
  var SIDE = 124; // 눕힌 화면의 양옆 띠(사람 띠, 타이밍 막대) 너비
  function relayout() {
    var w = stageRect.width, h = stageRect.height;
    var D = ui.m ? A.dims(ui.m) : { w: A.W, h: A.H };
    var land = !!ui.m && settings.orient !== 'portrait' && w > h * 1.1;
    var ang = (land ? Math.PI / 2 : 0) + (ui.flip ? Math.PI : 0);
    var scale = land
      ? Math.min((w - 2 * SIDE) / D.h, (h - 2 * (MOAT + 8)) / D.w)
      : Math.min((w - 2 * (MOAT + 3)) / D.w, (h - 2 * BAR_SPACE) / D.h);
    scale = Math.max(scale, 0.25);
    var sw = (land ? D.h : D.w) * scale, sh = (land ? D.w : D.h) * scale;
    L = {
      w: w, h: h, dpr: stageRect.dpr || 1, scale: scale, ang: ang, land: land,
      bw: D.w, bh: D.h, // 판 좌표의 크기
      cx: w / 2, cy: h / 2, // 화면에서 판 가운데
      sw: sw, sh: sh, bx: (w - sw) / 2, by: (h - sh) / 2 // 화면에서 판이 차지하는 직사각형
    };
    if (stage.classList.contains('land') !== land) stage.classList.toggle('land', land);
  }
  // 화면 위쪽이 판 좌표에서 가리키는 방향(글자를 판 위에 띄울 때 쓴다)
  function upW() { return { x: -Math.sin(L.ang), y: -Math.cos(L.ang) }; }

  // 화면 좌표 <-> 판 좌표(판 가운데를 기준으로 L.ang 만큼 돌린다)
  function toWorld(cx, cy) {
    relayout(); // 방금 바뀐 화면 방향(손님의 반 바퀴, 눕힌 판)을 바로 쓴다
    var r = canvas.getBoundingClientRect();
    var px = (cx - r.left - L.cx) / L.scale;
    var py = (cy - r.top - L.cy) / L.scale;
    var c = Math.cos(L.ang), sn = Math.sin(L.ang);
    return { x: px * c + py * sn + L.bw / 2, y: -px * sn + py * c + L.bh / 2 };
  }
  function toClient(x, y) {
    relayout();
    var r = canvas.getBoundingClientRect();
    var dx = x - L.bw / 2, dy = y - L.bh / 2;
    var c = Math.cos(L.ang), sn = Math.sin(L.ang);
    return { x: r.left + L.cx + (dx * c - dy * sn) * L.scale, y: r.top + L.cy + (dx * sn + dy * c) * L.scale };
  }
  function hitRadiusWorld(s) {
    return Math.max(s.r * L.scale + 6, MIN_HIT_PX) / L.scale;
  }
  function nearestStone(w, filter) {
    var best = null;
    var bestD = Infinity;
    ui.m.stones.forEach(function (s) {
      if (!s.alive || !filter(s)) return;
      var d = Math.hypot(s.x - w.x, s.y - w.y);
      if (d <= hitRadiusWorld(s) && d < bestD) { best = s; bestD = d; }
    });
    return best;
  }

  // ---------- 손가락 ----------
  function onDown(e) {
    var m = ui.m;
    if (!m || ui.drag) return;
    var w = toWorld(e.clientX, e.clientY);
    if (ui.placing && m.phase === 'pick') {
      var p = m.pick.player;
      if (!canControl(p)) return;
      if (A.BY_ID[ui.placing].target === 'dir') {
        // 큰 흔들림: 판 가운데에서 누른 쪽(위, 오른쪽, 아래, 왼쪽 가운데 가까운 쪽)으로 민다
        var D = A.dims(m);
        var ddx = w.x - D.w / 2, ddy = w.y - D.h / 2;
        var dir = Math.abs(ddx) > Math.abs(ddy) ? (ddx > 0 ? 1 : 3) : (ddy > 0 ? 2 : 0);
        var rd = submit({ type: 'pick', player: p, id: ui.placing, dir: dir });
        if (rd && rd.ok) ui.placing = null;
        else if (online() && ui.session && !ui.session.canAct()) toast('상대와 맞추는 중이다. 다시 누르세요', '#e0422f');
        return;
      }
      if (A.BY_ID[ui.placing].target === 'spot') {
        // 구멍(시험 증강): 누른 자리에 뚫는다. 돌과 너무 가까우면 다시 누르게 한다
        var r = submit({ type: 'pick', player: p, id: ui.placing, spot: { x: w.x, y: w.y } });
        if (r && r.ok) ui.placing = null;
        else if (online() && ui.session && !ui.session.canAct()) toast('상대와 맞추는 중이다. 다시 누르세요', '#e0422f');
        else toast('돌이나 가장자리와 너무 가깝다. 다른 자리를 누르세요', '#e0422f');
        return;
      }
      var free = A.freeStoneSlots(m, p);
      var target = nearestStone(w, function (s) { return s.owner === p && free.indexOf(s.idx) >= 0; });
      if (target) {
        var id = ui.placing;
        ui.placing = null;
        submit({ type: 'pick', player: p, id: id, stone: target.idx });
      }
      return;
    }
    if (m.phase !== 'aim' || !canControl(m.turn)) return;
    if (ui.hold) return; // 치기를 누르고 있는 중에는 판을 안 받는다
    var s = nearestStone(w, function (st) { return st.owner === m.turn && !st.clone; });
    if (!s) {
      if (ui.aim) clearAim(); // 빈 곳을 누르면 잡힌 조준이 풀린다
      return;
    }
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 없어도 된다 */ }
    ui.drag = { pointerId: e.pointerId, stoneId: s.id, sx: e.clientX, sy: e.clientY, fx: w.x, fy: w.y, armed: false, t0: performance.now() };
    stage.classList.add('dragging'); // 당기는 손가락이 띠 위로 가도 보이게 띠를 흐리게
  }

  function onMove(e) {
    var d = ui.drag;
    if (!d || e.pointerId !== d.pointerId) return;
    e.preventDefault();
    var w = toWorld(e.clientX, e.clientY);
    d.fx = w.x;
    d.fy = w.y;
    if (!d.armed && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > ARM_MOVE_PX) d.armed = true;
  }

  function aimOf(d) {
    var s = ui.m.stones[d.stoneId];
    var px = d.fx - s.x;
    var py = d.fy - s.y;
    var len = Math.hypot(px, py);
    var cancel = !d.armed || len <= s.r; // 돌 위로 되돌려 놓으면 취소
    var k = cancel ? 0 : Math.min(1, Math.max(0.02, (len - s.r) / (A.CONST.MAX_PULL - s.r)));
    // 흔들리는 화살표: 당긴 반대 방향을 흔들림 각도만큼 돌린 쪽으로 나간다. 놓는 순간의 각도가 그대로 치는 자료에 담긴다
    var ang = cancel ? 0 : A.wobbleAngle(ui.m, s.owner, k, (performance.now() - (d.t0 || 0)) / 1000);
    var bx = len > 0 ? -px / len : 0, by = len > 0 ? -py / len : -1;
    var ca = Math.cos(ang), sa = Math.sin(ang);
    return { s: s, px: px, py: py, len: len, cancel: cancel, k: k, ang: ang, dx: bx * ca - by * sa, dy: bx * sa + by * ca };
  }

  function endDrag() {
    ui.drag = null;
    stage.classList.remove('dragging');
  }

  function onUp(e) {
    var d = ui.drag;
    if (!d || e.pointerId !== d.pointerId) return;
    e.preventDefault();
    var m = ui.m;
    var w = toWorld(e.clientX, e.clientY);
    d.fx = w.x;
    d.fy = w.y;
    if (!d.armed && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > ARM_MOVE_PX) d.armed = true;
    var aim = aimOf(d);
    endDrag();
    if (aim.cancel || !m || m.phase !== 'aim') return; // 취소면 전에 잡은 조준(있으면)이 그대로 남는다
    var spec = A.barSpec(m, aim.s.owner, aim.k);
    if (spec) {
      // 타이밍 막대: 아직 안 나간다. 방향과 세기를 잡아 두고 치기 단추(또는 스페이스)를 기다린다
      ui.aim = { stoneId: aim.s.id, idx: aim.s.idx, owner: aim.s.owner, dx: aim.dx, dy: aim.dy, k: aim.k, spec: spec };
      ui.hold = null;
      return;
    }
    var r = submit({ type: 'flick', player: m.turn, stone: aim.s.idx, dx: aim.dx, dy: aim.dy, strength: aim.k });
    if (online() && (!r || !r.ok)) toast('상대와 맞추는 중이라 못 쳤다. 다시 당기세요', '#e0422f');
  }

  // ---------- 타이밍 막대 ----------
  function clearAim() {
    ui.aim = null;
    ui.hold = null;
    ui.pendingShot = null;
  }
  // 치기 단추나 스페이스를 누르기 시작했다. 표시는 막대의 한쪽 끝(매번 무작위)에서 출발한다
  function startHold(src, pointerId) {
    // 통신이 잠깐 상태를 맞추는 동안(칠 수 없는 한두 프레임)에도 내 차례면 누르기를 받는다. 떼는 순간 못 치면 알리고 조준은 남긴다
    var mine = !online() || (ui.session && ui.session.me === ui.m.turn);
    if (!ui.aim || ui.hold || ui.pendingShot || !ui.m || ui.m.phase !== 'aim' || !mine) return false;
    ui.hold = { src: src, pointerId: pointerId, t0: performance.now(), from: Math.random() < 0.5 ? 0 : 1 };
    return true;
  }
  // 누르는 중에 취소되면 판정 없이 조준 상태로 돌아간다
  function cancelHold() { ui.hold = null; }
  // 떼는 순간의 자리로 판정하고 바로 친다. 틀어짐 굴림은 이 기기의 Math.random(경기 씨앗 난수를 안 쓴다)
  function releaseHold() {
    var h = ui.hold;
    var a = ui.aim;
    ui.hold = null;
    var m = ui.m;
    if (!h || !a || !m || m.phase !== 'aim') return;
    var now = performance.now();
    var pos = A.barPos((now - h.t0) / 1000, a.spec.period, h.from);
    var j = A.judgeBar(pos, a.spec, Math.random);
    // 화면에서 표시가 벗어난 쪽(왼쪽/오른쪽)으로 휜다. 화면 아래로 가는 샷(한 기기에서 백)은 시계·반시계가 거꾸로다
    var screenDy = a.dx * Math.sin(L.ang) + a.dy * Math.cos(L.ang);
    var dir = A.turnDir(a.dx, a.dy, screenDy > 0 ? -j.deg : j.deg);
    var action = { type: 'flick', player: m.turn, stone: a.idx, dx: dir.dx, dy: dir.dy, strength: a.k };
    if (online() && ui.session && !ui.session.canAct()) {
      // 통신이 잠깐 상태를 맞추는 중: 판정한 샷을 들고 있다가 맞춰지면 바로 보낸다(2.5초 안). 판정과 방향은 그대로
      ui.pendingShot = { action: action, j: j, dir: dir, a: a, pos: pos, until: now + 2500 };
      toast('맞추는 중… 맞춰지면 바로 나간다', '#ffcc33');
      return;
    }
    fireStrike(action, j, dir, a, pos, now);
  }
  // 판정한 샷을 보낸다. 받아들여지면 결과 글과 휜 방향을 보인다
  function fireStrike(action, j, dir, a, pos, now) {
    var m = ui.m;
    var st = m.stones[a.stoneId];
    var r = submit(action);
    if (!r || !r.ok) {
      if (online()) toast('상대와 맞추는 중이라 못 쳤다. 다시 눌러 주세요', '#e0422f');
      return; // 조준은 그대로 둔다
    }
    ui.aim = null;
    var text, color;
    if (j.off === 0) { text = '정확'; color = '#4cd964'; }
    else if (j.missed && j.deg !== 0) { text = '삐끗 · ' + (j.deg < 0 ? '왼쪽' : '오른쪽') + ' ' + Math.round(Math.abs(j.deg)) + '°'; color = '#ff4d3a'; }
    else { text = '아슬아슬 · 그대로'; color = '#ffcc33'; }
    ui.strike = { text: text, color: color, until: now + 700, pos: pos, spec: a.spec };
    ui.lastStrike = { pos: pos, off: j.off, missed: j.missed, deg: j.deg, intended: { dx: a.dx, dy: a.dy }, actual: dir, text: text };
    if (st) effect('strikeDir', { x: st.x, y: st.y, r: st.r, ix: a.dx, iy: a.dy, ax: dir.dx, ay: dir.dy, turned: j.deg !== 0, dur: 1200 });
  }

  // 막대와 치기 단추를 화면에 맞춘다(프레임마다)
  var strikeShown = { show: null, zone: null, pos: null, text: null, holding: null };
  function syncStrike(now) {
    if (ui.strike && now >= ui.strike.until) ui.strike = null;
    var show = !!ui.aim || !!ui.strike;
    if (strikeShown.show !== show) { $('strike-panel').classList.toggle('show', show); strikeShown.show = show; }
    if (!show) return;
    if (ui.aim && ui.m) ui.aim.spec = A.barSpec(ui.m, ui.aim.owner, ui.aim.k) || ui.aim.spec; // 걸기를 켜고 끄면 바로 막대가 바뀐다
    var spec = ui.aim ? ui.aim.spec : ui.strike.spec;
    var betNow = !!(ui.aim && (spec.bet || spec.stung));
    if (strikeShown.bet !== betNow) { $('strike-panel').classList.toggle('bet', betNow); strikeShown.bet = betNow; }
    var zoneKey = spec.zone.toFixed(4);
    if (strikeShown.zone !== zoneKey) {
      var zl = $('strike-zone');
      zl.style.width = spec.zone * 100 + '%';
      zl.style.left = (0.5 - spec.zone / 2) * 100 + '%';
      strikeShown.zone = zoneKey;
    }
    var pos = null;
    if (ui.hold && ui.aim) pos = A.barPos((now - ui.hold.t0) / 1000, spec.period, ui.hold.from);
    else if (ui.strike) pos = ui.strike.pos;
    var mk = $('strike-marker');
    if (pos === null) { if (strikeShown.pos !== 'none') { mk.style.display = 'none'; strikeShown.pos = 'none'; } }
    else { mk.style.display = ''; mk.style.left = pos * 100 + '%'; strikeShown.pos = pos; }
    var text = ui.strike ? ui.strike.text : betNow ? (spec.stung ? '벌에 쏘였다! 막대가 빠르고 가운데 칸이 좁다' : '판돈! 킬하면 증강 둘, 못 하면 하나 잃는다') : ui.hold ? '가운데 칸에서 떼기' : '치기를 누르고 있다가 가운데 칸에서 떼기';
    if (strikeShown.text !== text) {
      var hint = $('strike-hint');
      hint.textContent = text;
      hint.classList.toggle('result', !!ui.strike);
      hint.style.setProperty('--c', ui.strike ? ui.strike.color : '');
      strikeShown.text = text;
    }
    var holding = !!ui.hold;
    if (strikeShown.holding !== holding) { $('strike-btn').classList.toggle('holding', holding); strikeShown.holding = holding; }
    $('strike-btn').disabled = !ui.aim;
  }

  function onCancel(e) {
    if (ui.drag && e.pointerId === ui.drag.pointerId) endDrag();
  }

  // 소리: 휴대폰은 처음 한 번 누른 뒤에야 난다. 그때 켠다
  function unlockSound() { SOUND.unlock(); }
  document.addEventListener('pointerdown', unlockSound, true);
  document.addEventListener('keydown', unlockSound, true);
  function syncSoundBtn() {
    var b = $('btn-sound');
    b.textContent = SOUND.isMuted() ? '🔇' : '🔊';
    b.setAttribute('aria-label', SOUND.isMuted() ? '소리 켜기' : '소리 끄기');
    b.classList.toggle('off', SOUND.isMuted());
  }
  $('btn-sound').addEventListener('click', function () {
    SOUND.setMuted(!SOUND.isMuted());
    syncSoundBtn();
    if (!SOUND.isMuted()) SOUND.play('pick');
  });
  syncSoundBtn();

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onCancel);

  // 치기 단추: 누르고 있는 동안 표시가 오가고, 떼는 순간 친다. 누른 채 손가락이 밖으로 나가도 떼는 순간을 잡는다
  var strikeBtn = $('strike-btn');
  strikeBtn.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    if (!startHold('pointer', e.pointerId)) return;
    try { strikeBtn.setPointerCapture(e.pointerId); } catch (err) { /* 없어도 된다 */ }
  });
  function heldBy(e) { return ui.hold && ui.hold.src === 'pointer' && ui.hold.pointerId === e.pointerId; }
  strikeBtn.addEventListener('pointerup', function (e) { if (heldBy(e)) { e.preventDefault(); releaseHold(); } });
  strikeBtn.addEventListener('pointercancel', function (e) { if (heldBy(e)) cancelHold(); });
  strikeBtn.addEventListener('lostpointercapture', function (e) { if (heldBy(e)) cancelHold(); });
  strikeBtn.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  // 스페이스: 누르고 있는 동안 표시가 오가고, 떼면 친다. 반복 입력은 무시한다. Esc 는 잡힌 조준을 푼다.
  // 글자 넣는 칸에 초점이 있으면 가로채지 않는다. 게임 화면에서는 스페이스로 페이지가 내려가지 않게 한다
  function typingIn(el) {
    if (!el || !el.tagName) return false;
    var tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!el.isContentEditable;
  }
  function isSpace(e) { return e.code === 'Space' || e.key === ' ' || e.key === 'Spacebar'; }
  document.addEventListener('keydown', function (e) {
    if (typingIn(e.target)) return;
    if (e.key === 'Escape' || e.key === 'Esc') {
      if (ui.aim) { clearAim(); e.preventDefault(); }
      return;
    }
    if (!isSpace(e)) return;
    if (!ui.aim && !ui.hold) {
      if (ui.screen !== 'title' && (e.target === document.body || e.target === canvas || e.target === document.documentElement)) e.preventDefault();
      return;
    }
    e.preventDefault();
    if (e.repeat || ui.hold) return;
    startHold('key');
  });
  document.addEventListener('keyup', function (e) {
    if (!isSpace(e) || typingIn(e.target)) return;
    if (ui.hold && ui.hold.src === 'key') { e.preventDefault(); releaseHold(); }
  });
  window.addEventListener('blur', function () { if (ui.hold && ui.hold.src === 'key') cancelHold(); });

  // ---------- 알림과 효과 ----------
  function toast(text, color) {
    var box = $('toasts');
    var el = document.createElement('div');
    el.className = 'toast';
    el.textContent = text;
    if (color) el.style.setProperty('--c', color);
    box.appendChild(el);
    while (box.children.length > 3) box.removeChild(box.firstChild);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 1800);
  }
  function clearToasts() { $('toasts').innerHTML = ''; }

  function effect(kind, props) {
    props.kind = kind;
    props.start = performance.now();
    ui.effects.push(props);
  }

  // 차례 알림 글. 각자 기기에서는 "내 차례", "상대 차례"
  function turnText(p) {
    var me = myPlayer();
    if (me === null) return NAMES[p] + ' 차례';
    return p === me ? '내 차례' : '상대 차례';
  }
  function firstText(p) {
    var me = myPlayer();
    if (me === null) return NAMES[p] + ' 먼저';
    return p === me ? '내가 먼저' : '상대가 먼저';
  }

  function handleEvents(evts) {
    var m = ui.m;
    var falls = [0, 0];
    var later = [];
    evts.forEach(function (e) {
      switch (e.type) {
        case 'out':
          effect('fall', { x: e.x, y: e.y, vx: e.vx || 0, vy: e.vy || 0, r: e.r, owner: e.player, aug: e.aug, dur: 650 });
          // 물에 빠지는 순간: 물보라, 물결, 큰 글자, 짧게 멈췄다 간다
          burstParticles('splash', e.x, e.y, 18, 160, ['#e3f4ff', '#9fd3f5', '#ffffff'], 700);
          effect('ripple', { x: e.x, y: e.y, r: (e.r || 23) * 1.2, dur: 800 });
          bigText('퐁당!', e.player === 0 ? '#9fb3c8' : '#ffffff', NAMES[e.player] + ' 돌이 ' + (mapNow(m) === 'sea' ? '깊은 바다에 빠졌다' : mapNow(m) === 'forest' ? '개울에 빠졌다' : '빠졌다'), 1000);
          ui.freezeUntil = Math.max(ui.freezeUntil, performance.now() + 110);
          ui.pickHoldUntil = performance.now() + 800;
          SOUND.play('fall');
          break;
        case 'fall':
          falls[e.player]++;
          effect('cross', { x: e.x, y: e.y, dur: 1100 });
          break;
        case 'saved':
          effect('saved', { x: e.x, y: e.y, dur: 1000 });
          break;
        case 'hit':
          effect('hit', { x: e.x, y: e.y, p: e.power, dur: 260 });
          // 부딪히는 순간: 번쩍임과 얼음 조각. 세게 맞을수록 크게, 아주 세게면 화면이 흔들린다
          effect('flashHit', { x: e.x, y: e.y, r: 12 + 44 * e.power, dur: 220 + 320 * e.power });
          if (e.power > 0.3) effect('ripple', { x: e.x, y: e.y, r: 10 + 30 * e.power, dur: 300 + 300 * e.power });
          burstParticles('sparks', e.x, e.y, Math.round(6 + 22 * e.power), 140 + 420 * e.power, ['#ffffff', '#7cc8ff', '#ffd54f'], 380 + 420 * e.power);
          if (e.power > 0.55) {
            ui.shake = { start: performance.now(), dur: 260, amp: 2 + 8 * (e.power - 0.55) / 0.45 };
            ui.lastBigHit = { power: e.power, at: performance.now() };
          }
          if (e.heavy) {
            // 무거운 돌(만근추, 배수진)을 맞혔다: 묵직한 소리, 흙먼지, "쿵!", 더 큰 흔들림
            effect('thud', { x: e.hx, y: e.hy, r: 34, dur: 520 });
            burstParticles('splash', e.hx, e.hy, 14, 90 + 120 * e.power, ['#8d6e63', '#a1887f', '#d7ccc8'], 620);
            effect('name', { x: e.hx, y: e.hy, text: '쿵!', color: '#ffcc80', dur: 700 });
            ui.shake = { start: performance.now(), dur: 320, amp: 4 + 8 * e.power };
            ui.lastHeavyHit = { power: e.power, at: performance.now() };
            SOUND.play('thud', e.power);
          } else {
            SOUND.play('hit', e.power);
          }
          break;
        case 'blast':
          effect('blast', { x: e.x, y: e.y, r: e.r, dur: 520 });
          break;
        case 'mine':
          effect('flash', { x: e.x, y: e.y, r: e.r, dur: 420 });
          burstParticles('confetti', e.x, e.y, 26, 260, ['#ff5252', '#ffd54f', '#ffffff', '#ff9100'], 800);
          ui.shake = { start: performance.now(), dur: 320, amp: 7 };
          toast(augName('mine') + '가 터졌다!', '#d84315');
          SOUND.play('mine');
          break;
        case 'gift': {
          // 선물을 열었다: 색종이, 큰 글자, 소리
          burstParticles('confetti', e.x, e.y, 30, 220, ['#e53935', '#ffd54f', '#43a047', '#1e88e5', '#ffffff'], 900);
          var ga = e.id && A.BY_ID[e.id];
          var who = NAMES[e.player];
          if (ga) {
            bigText(GIFT_WORD[mapNow(m)] + '!', '#ffd54f', who + ' · ' + augName(ga.id) + (ga.target === 'stone' ? ' (닿은 돌)' : ''), 1500);
            if (isFinite(e.x)) effect('name', { x: e.x, y: e.y, text: augName(ga.id), color: ga.color, dur: 1200 });
          } else if (e.mode === 'pick') {
            bigText(GIFT_WORD[mapNow(m)] + '!', '#ffd54f', who + ' · 차례가 끝나면 세 장에서 고른다', 1500);
          } else {
            bigText(GIFT_WORD[mapNow(m)] + '!', '#ffd54f', who + ' · 더 받을 것이 없다', 1200);
          }
          ui.lastGift = { player: e.player, id: e.id || null, at: performance.now() };
          SOUND.play('gift');
          break;
        }
        case 'dice':
          bigText('힘 ×' + e.mul, '#e1bee7', NAMES[e.player] + ' 주사위 ' + e.face, 1300, e.face);
          SOUND.play('dice');
          break;
        case 'revenge':
          later.push([NAMES[e.player] + ' 앙갚음 · 다음 한 방 ×' + Math.round(Math.pow(1.5, e.stack) * 100) / 100, '#ef5350']);
          break;
        case 'betWon':
          bigText('판돈 땄다!', '#ffd54f', NAMES[e.player] + ' · 증강 둘을 고른다', 1500);
          SOUND.play('gift');
          break;
        case 'betLost':
          bigText('판돈 잃었다', '#ff8a80', NAMES[e.player] + ' · ' + (A.BY_ID[e.id] ? augName(e.id) : '') + ' 잃음', 1500);
          SOUND.play('fall');
          break;
        case 'reinforce':
          effect('ripple', { x: e.x, y: e.y, r: 30, dur: 700 });
          burstParticles('sparks', e.x, e.y, 14, 160, ['#a5d6a7', '#ffffff'], 600);
          later.push([NAMES[e.player] + ' 지원군이 왔다', '#43a047']);
          SOUND.play('pick');
          break;
        case 'fenceHit':
          effect('thud', { x: e.x, y: e.y, r: 26, dur: 420 });
          SOUND.play('thud', 0.6);
          if (e.broken) later.push([NAMES[e.player] + ' 울타리가 부서졌다', '#8d6e63']);
          break;
        case 'synergy': {
          var ax = AXIS[e.axis] || [e.axis, '#ffffff'];
          if (e.on) {
            bigText(ax[0] + ' 덤!', ax[1], NAMES[e.player] + ' · ' + SYN_DESC[e.axis], 1600);
            SOUND.play('synergy');
          } else {
            later.push([NAMES[e.player] + ' ' + ax[0] + ' 덤 꺼짐', ax[1]]);
          }
          break;
        }
        case 'thinIce': {
          // 살얼음(바다는 썰물, 숲은 이슬): 긴 판이 끝나게 판 전체가 점점 잘 나간다
          var tn = THIN_NAMES[mapNow(m)];
          if (e.level === 1) {
            bigText(tn[0] + '!', tn[2], tn[1], 1700);
            later.push([e.limit + '샷이면 남은 돌이 많은 쪽이 이 판을 가져간다', tn[2]]);
            ui.shake = { start: performance.now(), dur: 300, amp: 4 };
          } else {
            later.push([tn[0] + ' ' + e.level + '단계 · 더 잘 나간다', tn[2]]);
          }
          SOUND.play('crack', e.level === 1 ? 1 : 0.6);
          break;
        }
        // ---------- 6판: 맵 요소 ----------
        case 'wallUp':
          burstParticles('splash', e.x, e.y, 14, 140, WALL_DUST[mapNow(m)], 600);
          later.push([josa(WALL_WORD[mapNow(m)], '이', '가') + ' 솟았다', '#ffcc33']);
          ui.wallRise[e.wallId] = performance.now();
          SOUND.play('thud', 0.5);
          break;
        case 'wallHit':
          effect('thud', { x: e.x, y: e.y, r: 22, dur: 360 });
          burstParticles('splash', e.x, e.y, e.broken ? 22 : 8, e.broken ? 200 : 110, WALL_DUST[mapNow(m)], 520);
          if (e.broken) later.push([josa(WALL_WORD[mapNow(m)], '이', '가') + ' 부서졌다', '#ffcc33']);
          SOUND.play(e.broken ? 'crack' : 'hit', 0.6);
          break;
        case 'tree':
          burstParticles('splash', e.x, e.y, 8, 90, ['#66bb6a', '#a5d6a7', '#8d6e63'], 500);
          SOUND.play('thud', 0.35 + 0.4 * e.power);
          break;
        case 'chimney':
          burstParticles('splash', e.x, e.y, 10, 90, ['#e0e0e0', '#bdbdbd', '#ffffff'], 600);
          burstParticles('splash', e.tx, e.ty, 14, 130, ['#e0e0e0', '#bdbdbd', '#ffffff'], 700);
          effect('name', { x: e.tx, y: e.ty, text: '굴뚝!', color: '#ff8a65', dur: 800 });
          SOUND.play('flick', 0.8);
          break;
        case 'whirl':
          effect('ripple', { x: e.x, y: e.y, r: 40, dur: 600 });
          burstParticles('splash', e.tx, e.ty, 14, 150, ['#b3e5fc', '#ffffff', '#4fc3f7'], 600);
          effect('name', { x: e.tx, y: e.ty, text: '빙글!', color: '#4fc3f7', dur: 800 });
          SOUND.play('flick', 1);
          break;
        case 'vine':
          burstParticles('splash', e.x, e.y, 10, 100, ['#7cb342', '#33691e', '#c5e1a5'], 600);
          effect('name', { x: e.x, y: e.y, text: e.broken ? '덩굴이 끊어졌다' : '감겼다!', color: '#9ccc65', dur: 900 });
          SOUND.play(e.broken ? 'crack' : 'thud', 0.5);
          break;
        // ---------- 7판 프리즘 ----------
        case 'sudden':
          bigText('끝장!', '#ff5252', '이 판은 다음에 돌을 잃는 사람이 진다', 1900);
          ui.shake = { start: performance.now(), dur: 320, amp: 5 };
          SOUND.play('synergy');
          break;
        case 'crownKill':
          later.push([NAMES[e.player] + ' 왕관 킬! 고르기 둘', '#ffca28']);
          burstParticles('confetti', e.x, e.y, 18, 180, ['#ffca28', '#ffffff', '#e53935'], 700);
          break;
        case 'sharkCome':
          bigText('상어!', '#b0bec5', '세 차례마다 가장자리에 가장 가까운 돌을 문다', 1700);
          SOUND.play('fall');
          break;
        case 'sharkMark':
          later.push([NAMES[e.player] + ' 돌이 다음 차례에 상어에게 물린다', '#ff8a80']);
          break;
        case 'shark':
          burstParticles('splash', e.x, e.y, 26, 220, ['#ff5252', '#ffffff', '#4fc3f7'], 800);
          effect('ripple', { x: e.x, y: e.y, r: 40, dur: 800 });
          bigText('덥석!', '#ff5252', NAMES[e.player] + ' 돌을 상어가 물어 갔다', 1300);
          ui.shake = { start: performance.now(), dur: 300, amp: 6 };
          SOUND.play('fall');
          break;
        case 'quakeWarn':
          bigText(augName('quake') + ' 예고', '#d1c4e9', '상대 차례가 끝나면 모든 돌이 ' + DIR_NAMES[e.dir] + '으로 밀린다', 1800);
          SOUND.play('crack', 0.6);
          break;
        case 'quake':
          bigText(augName('quake') + '!', '#d1c4e9', '모든 돌이 ' + DIR_NAMES[e.dir] + '으로 밀렸다', 1500);
          ui.shake = { start: performance.now(), dur: 520, amp: 10 };
          SOUND.play('thud', 1);
          break;
        case 'sack':
          bigText('산타 자루!', '#ff5252', '금 선물 다섯이 떨어졌다. 하나는 석탄', 1800);
          (e.spots || []).forEach(function (sp) { burstParticles('sparks', sp.x, sp.y, 10, 120, ['#ffd54f', '#ffffff'], 600); });
          SOUND.play('gift');
          break;
        case 'coal':
          burstParticles('splash', e.x, e.y, 20, 160, ['#212121', '#616161', '#9e9e9e'], 700);
          bigText('석탄!', '#bdbdbd', NAMES[e.player] + ' · ' + (e.id ? augName(e.id) + ' 잃음' : '잃을 것이 없다'), 1500);
          SOUND.play('fall');
          break;
        case 'uproot':
          burstParticles('splash', e.x, e.y, 18, 160, ['#8d6e63', '#66bb6a', '#a1887f'], 700);
          bigText('벌목!', '#a1887f', '나무가 뽑혀 굴러간다', 1100);
          SOUND.play('thud', 0.9);
          break;
        case 'replant':
          burstParticles('splash', e.x, e.y, 8, 80, ['#66bb6a', '#a5d6a7'], 500);
          break;
        case 'sting':
          bigText('벌에 쏘였다!', '#fdd835', NAMES[e.player] + ' · 다음 차례 막대가 빠르고 가운데 칸이 좁다', 1500);
          SOUND.play('dice');
          break;
        case 'giftSpawn':
          burstParticles('sparks', e.x, e.y, 10, 120, ['#ffd54f', '#ffffff'], 500);
          break;
        case 'pillar':
          effect('pillarHit', { x: e.x, y: e.y, dur: 360 });
          break;
        case 'augment':
          toast(NAMES[e.player] + ' · ' + e.text, A.BY_ID[e.id] ? A.BY_ID[e.id].color : null);
          // 걸린 돌 위에 증강 이름이 잠깐 뜬다
          if (A.BY_ID[e.id] && isFinite(e.x) && isFinite(e.y)) effect('name', { x: e.x, y: e.y, text: augName(e.id), color: A.BY_ID[e.id].color, dur: 1000 });
          break;
        case 'pickStart':
          if (e.mid) later.push(['판 중간 고르기', '#ffcc33']);
          break;
        case 'picked':
          SOUND.play('pick');
          later.push([josa(NAMES[e.player], '이', '가') + ' ' + josa(augName(e.id), '을', '를') + ' 골랐다', A.BY_ID[e.id].color]);
          break;
        case 'turn':
          if (ui.screen !== 'match' && !online()) break;
          if (e.roundStart) later.push([m.round + '판 시작 · ' + firstText(e.player), '#ffcc33']);
          else if (!e.extra) later.push([turnText(e.player), '#ffcc33']);
          break;
        default:
          break;
      }
    });
    for (var p = 0; p < 2; p++) {
      if (falls[p]) toast(NAMES[p] + ' 돌 ' + falls[p] + '개 탈락', p === 0 ? '#9aa0aa' : '#ffffff');
    }
    later.forEach(function (t) { toast(t[0], t[1]); });
  }

  // 판이 끝나면 조금 뒤에 결과 창을 띄운다(마지막 돌이 떨어지는 것을 보이게)
  function watchResult() {
    var m = ui.m;
    var over = m && (m.phase === 'roundOver' || m.phase === 'matchOver');
    if (!over) {
      if (ui.resultShown) { ui.resultShown = false; ui.sig = ''; }
      if (ui.resultTimer) { clearTimeout(ui.resultTimer); ui.resultTimer = null; }
      return;
    }
    if (ui.resultShown || ui.resultTimer) return;
    ui.resultTimer = setTimeout(function () {
      ui.resultTimer = null;
      if (ui.m && (ui.m.phase === 'roundOver' || ui.m.phase === 'matchOver')) {
        ui.resultShown = true;
        ui.sig = '';
      }
    }, 900);
  }

  // ---------- 그리기 ----------
  // 판 바탕과 둘레 풍경은 look.js 가 그린다

  // 얼음판 증강: 가진 사람의 상대 쪽 절반이 더 미끄럽다(파란 윤기와 줄무늬)
  function drawIce(m) {
    for (var p = 0; p < 2; p++) {
      var icy = m.owned[p].some(function (o) { var a = A.BY_ID[o.id]; return a && a.board && a.board.ice; });
      if (!icy) continue;
      LOOK.drawSlick(g, L.bw, p === 0 ? 0 : L.bh / 2, L.bh / 2, 1 / L.scale);
    }
  }

  // 구멍(시험 증강)
  // 판을 바꾸는 증강: 늪, 튕김 기둥, 지뢰, 뒷바람
  function drawBoardItems(m, now) {
    var u = 1 / L.scale;
    // 12/8 4판: 늪은 눈더미, 튕김 기둥은 트리, 지뢰는 불붙은 장식공. 누가 놓았든 둘 다에게 보인다
    var mp = mapNow(m);
    (A.spotItems(m, 'swamp') || []).forEach(function (sw) {
      if (mp === 'forest') { MAPG.drawMud(g, sw, u); label('늪', sw.x, sw.y, '#d7ccc8'); return; }
      LOOK.drawSnowDrift(g, sw, u);
      label('늪', sw.x, sw.y, '#4f7fa3');
    });
    (A.spotItems(m, 'pillar') || []).forEach(function (pl) { if (mp === 'forest') MAPG.drawMushroom(g, pl, u); else LOOK.drawTreeTop(g, pl, u); });
    if (A.newOn(m)) {
      // 판 덤으로 깎인 가장자리(그 띠에 들어온 움직이는 돌은 빠진다)
      for (var side = 0; side < 2; side++) {
        var cut = A.edgeCut(m, side);
        if (cut > 0) LOOK.drawCutEdge(g, L.bw, side === 0 ? L.bh - cut : 0, cut, side === 0, u, now);
      }
      // 울타리(내 쪽 가장자리의 벽). 한 번 맞으면 금이 간다
      for (var fp = 0; fp < 2; fp++) {
        if (!A.fenceUp(m, fp)) continue;
        var fmem = m.roundMem[fp] && m.roundMem[fp].fence;
        LOOK.drawFence(g, L.bw, fp === 0 ? L.bh : 0, fp === 0, (fmem && fmem.hits) || 0, u);
      }
    }
    (A.spotItems(m, 'mine') || []).forEach(function (mn) { if (mp === 'sea') MAPG.drawSeaMine(g, mn, u, now); else LOOK.drawFireBauble(g, mn, u, now); });
    var wind = A.windOf(m);
    if (wind) {
      // 바람이 부는 쪽으로 흐르는 줄
      g.save();
      g.strokeStyle = mp === 'sea' ? 'rgba(255, 255, 255, 0.5)' : 'rgba(60, 120, 170, 0.4)';
      g.lineWidth = 2 * u;
      var phase = (now / 1000) * 60 * wind.dir;
      for (var col = 0; col < 7; col++) {
        var x = (L.bw * (col + 0.5)) / 7;
        for (var row = -1; row < 6; row++) {
          var y0 = ((row * 80 + phase + col * 37) % (L.bh + 80) + L.bh + 80) % (L.bh + 80) - 40;
          g.beginPath();
          g.moveTo(x, y0);
          g.lineTo(x, y0 + wind.dir * 22);
          g.lineTo(x - 5, y0 + wind.dir * 14);
          g.moveTo(x, y0 + wind.dir * 22);
          g.lineTo(x + 5, y0 + wind.dir * 14);
          g.stroke();
        }
      }
      g.restore();
    }
  }

  // 6판: 물 위에 뜨는 것(뗏목, 소용돌이)은 다른 것 아래에
  function drawMapUnder(m, now) {
    if (!A.mapOn(m)) return;
    var u = 1 / L.scale;
    (A.spotItems(m, 'raft') || []).forEach(function (it) { MAPG.drawRaft(g, it, u); });
    (A.spotItems(m, 'whirl') || []).forEach(function (it) { MAPG.drawWhirl(g, it, u, now); });
    (A.spotItems(m, 'chimney') || []).forEach(function (it) { MAPG.drawChimney(g, it, u, now); });
    (A.spotItems(m, 'vine') || []).forEach(function (it) { MAPG.drawVine(g, it, u); });
    // 썰매로 친 돌: 썰매 날 자국 두 줄
    if (m.phase === 'moving' && m.shot && m.shot.sled) {
      var st = stoneById(m, m.shot.stoneId);
      if (st && st.alive) {
        var sp = Math.hypot(st.vx, st.vy) || 1;
        var px = -st.vy / sp, py = st.vx / sp;
        g.save();
        g.strokeStyle = 'rgba(229, 57, 53, 0.55)';
        g.lineWidth = 3 * u;
        [-0.6, 0.6].forEach(function (k) {
          g.beginPath();
          g.moveTo(st.x + px * st.r * k, st.y + py * st.r * k);
          g.lineTo(st.x + px * st.r * k - st.vx * 0.25, st.y + py * st.r * k - st.vy * 0.25);
          g.stroke();
        });
        g.restore();
      }
    }
    // 물수제비로 친 돌: 튀는 물보라
    if (m.phase === 'moving' && m.shot && m.shot.skip && now - (ui.lastSkip || 0) > 110) {
      var ss = stoneById(m, m.shot.stoneId);
      if (ss && ss.alive && Math.hypot(ss.vx, ss.vy) > 40) {
        ui.lastSkip = now;
        effect('ripple', { x: ss.x, y: ss.y, r: ss.r * 0.9, dur: 520 });
        burstParticles('splash', ss.x, ss.y, 5, 70, ['#ffffff', '#b3e5fc'], 360);
      }
    }
  }
  // 나무, 벌집, 솟는 벽과 그 예고(돌보다 아래, 선물보다 위)
  function drawMapOver(m, now) {
    if (!A.mapOn(m)) return;
    var u = 1 / L.scale;
    var mp = mapNow(m);
    (A.spotItems(m, 'hive') || []).forEach(function (it) { MAPG.drawHive(g, it, u, now); });
    (m.trees || []).forEach(function (t) { MAPG.drawTree(g, t, u); });
    if (m.wallPlan && m.phase !== 'roundOver' && m.phase !== 'matchOver') {
      var R = m.settings.stoneRadius;
      MAPG.drawWallPlan(g, m.wallPlan, A.WALL.len * R, A.WALL.thick * R, u, now);
    }
    (m.walls || []).forEach(function (w) {
      var t0 = ui.wallRise[w.id];
      var rise = t0 ? Math.min(1, (now - t0) / 380) : 1;
      MAPG.drawWall(g, mp, w, u, now, 0.2 + 0.8 * rise);
    });
  }
  // 벌집에 쏘인 사람의 돌 위에 벌이 맴돈다
  function drawBees(m, now) {
    if (!A.mapOn(m)) return;
    for (var p = 0; p < 2; p++) {
      if (!A.stungNow(m, p)) continue;
      m.stones.forEach(function (s) { if (s.alive && s.owner === p) MAPG.drawBeesAround(g, s.x, s.y, s.r, now, s.id); });
    }
  }
  // 7판 프리즘: 왕관, 끝장 테두리, 큰 흔들림 예고, 상어 지느러미와 물릴 돌 표시
  function drawPrism(m, now) {
    if (!A.prismOn(m)) return;
    var u = 1 / L.scale;
    m.stones.forEach(function (s) { if (s.alive && s.aug === 'crown') MAPG.drawCrown(g, s.x, s.y, s.r, -L.ang, now); });
    if (m.sudden) MAPG.drawSuddenBorder(g, L.bw, L.bh, u, now);
    if (m.quake) {
      MAPG.drawQuakeWarn(g, mapNow(m), L.bw, L.bh, m.quake.dir, u, now);
      var D = A.DIRS[m.quake.dir];
      label(augName('quake') + ' 예고 · ' + DIR_NAMES[m.quake.dir], L.bw / 2 + D[0] * (L.bw / 2 - 70), L.bh / 2 + D[1] * (L.bh / 2 - 40), '#d1c4e9');
    }
    if (m.shark) {
      MAPG.drawSharkFin(g, L.bw, L.bh, u, now);
      var mk = m.shark.mark !== null && m.shark.mark !== undefined ? stoneById(m, m.shark.mark) : null;
      if (mk && mk.alive) MAPG.drawSharkMark(g, mk.x, mk.y, mk.r, u, now);
    }
  }
  function stoneById(m, id) {
    for (var i = 0; i < m.stones.length; i++) if (m.stones[i].id === id) return m.stones[i];
    return null;
  }

  function drawHoles(m) {
    var hs = A.holesOf ? A.holesOf(m) : null;
    if (!hs) return;
    hs.forEach(function (h) { LOOK.drawIceHole(g, h, 1 / L.scale, h.owner === 0 ? '#111' : '#eee'); }); // 얼음 구멍
  }

  function drawStone(st, alpha, mul) {
    var r = st.r * (mul === undefined ? 1 : mul);
    if (r <= 0.5) return;
    g.save();
    g.globalAlpha = (alpha === undefined ? 1 : alpha) * (st.clone ? 0.6 : 1); // 분신은 옅게
    g.translate(st.x, st.y);
    if (L.ang) g.rotate(-L.ang); // 돌의 그림자, 빛, 글자는 화면 방향 그대로
    g.fillStyle = 'rgba(20, 50, 80, 0.38)';
    g.beginPath();
    g.arc(2, 3.5, r, 0, Math.PI * 2);
    g.fill();
    var gr = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r);
    if (st.owner === 0) {
      gr.addColorStop(0, '#6d717b');
      gr.addColorStop(1, '#111216');
    } else {
      gr.addColorStop(0, '#ffffff');
      gr.addColorStop(1, '#d3d2ca');
    }
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.fill();
    if (st.owner === 1) {
      g.strokeStyle = '#56616d'; // 밝은 얼음 위에서도 흰 돌이 보이게 진한 테
      g.lineWidth = 2.2;
      g.stroke();
    } else {
      g.strokeStyle = '#000000';
      g.lineWidth = 1.5;
      g.stroke();
    }
    if (st.clone && r > 6) {
      g.setLineDash([4, 3]);
      g.strokeStyle = '#7cb342';
      g.lineWidth = 2.5;
      g.beginPath();
      g.arc(0, 0, r + 2, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
    }
    if (st.mass >= 3 && r > 6) {
      // 무거운 돌(만근추 12배, 배수진 4배): 두꺼운 쇠띠와 못 네 개로 그림만 봐도 무거워 보이게
      g.strokeStyle = '#3e2723';
      g.lineWidth = Math.max(4, r * 0.26);
      g.beginPath();
      g.arc(0, 0, Math.max(0.5, r - g.lineWidth / 2), 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = 'rgba(255, 224, 178, 0.55)';
      g.lineWidth = Math.max(1, r * 0.05);
      g.beginPath();
      g.arc(0, 0, Math.max(0.5, r - Math.max(4, r * 0.26)), 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = '#ffcc80';
      for (var bolt = 0; bolt < 4; bolt++) {
        var ba = Math.PI / 4 + (bolt * Math.PI) / 2;
        g.beginPath();
        g.arc(Math.cos(ba) * r * 0.87, Math.sin(ba) * r * 0.87, Math.max(1.2, r * 0.07), 0, Math.PI * 2);
        g.fill();
      }
    } else if (!st.aug && st.mass >= 2 && r > 6) {
      g.strokeStyle = '#b5651d';
      g.lineWidth = Math.max(2.5, r * 0.12);
      g.beginPath();
      g.arc(0, 0, Math.max(0.5, r - g.lineWidth / 2 + 0.5), 0, Math.PI * 2);
      g.stroke();
    }
    if (st.aug && A.BY_ID[st.aug] && r > 6 && st.mass < 3) {
      var a = A.BY_ID[st.aug];
      g.strokeStyle = a.color;
      g.lineWidth = Math.max(3.5, r * 0.18);
      g.beginPath();
      g.arc(0, 0, Math.max(0.5, r - g.lineWidth / 2 + 0.5), 0, Math.PI * 2);
      g.stroke();
      if (a.mark) {
        g.fillStyle = a.color;
        g.font = '800 ' + Math.round(r * 0.95) + 'px -apple-system, "Apple SD Gothic Neo", sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(a.mark, 0, r * 0.06);
      }
    }
    g.restore();
  }

  function ring(x, y, r, color, width, dash) {
    if (!(r > 0)) return;
    g.save();
    g.strokeStyle = color;
    g.lineWidth = width;
    if (dash) g.setLineDash(dash);
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.stroke();
    g.restore();
  }

  function bombArmed(m, p) {
    return A.augmentStatus(m, p).some(function (a) { return a.id === 'bomb' && a.toggle && a.toggle.on && a.status !== '이번 판 씀'; });
  }

  function drawAim(now) {
    var d = ui.drag;
    var aim = aimOf(d);
    d.ang = aim.ang; // 자동 조작 확인용(지금 흔들린 각도)
    var s = aim.s;
    var u = 1 / L.scale;
    var U = upW(); // 화면 위쪽
    g.save();
    g.setLineDash([6 * u, 5 * u]);
    g.strokeStyle = aim.cancel ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.85)';
    g.lineWidth = 2 * u;
    g.beginPath();
    g.moveTo(s.x, s.y);
    g.lineTo(d.fx, d.fy);
    g.stroke();
    g.setLineDash([]);
    ring(d.fx, d.fy, 9 * u, aim.cancel ? 'rgba(255,255,255,0.4)' : '#fff', 2 * u);
    if (aim.cancel) {
      ring(s.x, s.y, s.r + 4, 'rgba(255,255,255,0.6)', 2 * u, [4 * u, 4 * u]);
      label(d.armed ? '놓으면 취소' : '뒤로 당기세요', s.x + U.x * (s.r + 16 * u), s.y + U.y * (s.r + 16 * u), '#fff');
      g.restore();
      return;
    }
    var color = drawArrow(s, aim.dx, aim.dy, aim.k, now);
    label(Math.round(aim.k * 100) + '%' + powerText(s.owner), d.fx + U.x * 24 * u, d.fy + U.y * 24 * u, color);
    g.restore();
  }

  // 돌 s 에서 (dx, dy) 쪽으로 세기 k 의 화살표. 화살표 색을 돌려준다
  function drawArrow(s, dx, dy, k, now) {
    var u = 1 / L.scale;
    var len = 30 + k * 190 * Math.min(s.flick, 1.6);
    var color = 'hsl(' + Math.round(120 - 120 * k) + ', 85%, 55%)';
    var x0 = s.x + dx * (s.r + 4);
    var y0 = s.y + dy * (s.r + 4);
    var x1 = x0 + dx * len;
    var y1 = y0 + dy * len;
    g.strokeStyle = color;
    g.lineWidth = 6 * u;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
    var ah = 14 * u;
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x1 + dx * ah, y1 + dy * ah);
    g.lineTo(x1 - dy * ah * 0.7, y1 + dx * ah * 0.7);
    g.lineTo(x1 + dy * ah * 0.7, y1 - dx * ah * 0.7);
    g.closePath();
    g.fill();
    ring(s.x, s.y, s.r + 5, color, 3 * u);
    if (bombArmed(ui.m, s.owner)) {
      var pulse = 0.5 + 0.5 * Math.sin(now / 120);
      ring(s.x, s.y, s.r + 10, 'rgba(224,66,47,' + (0.5 + 0.5 * pulse) + ')', 3 * u, [5 * u, 4 * u]);
    }
    return color;
  }

  // 타이밍 막대: 잡힌 조준. 놓은 뒤에도 방향 선이 판에 그대로 남는다
  function drawLocked(now) {
    var a = ui.aim;
    var s = ui.m.stones[a.stoneId];
    if (!s || !s.alive) return;
    var u = 1 / L.scale;
    g.save();
    var color = drawArrow(s, a.dx, a.dy, a.k, now);
    var pulse = 0.5 + 0.5 * Math.sin(now / 180);
    ring(s.x, s.y, s.r + 11, 'rgba(255,255,255,' + (0.35 + 0.45 * pulse) + ')', 2 * u, [5 * u, 4 * u]);
    label(Math.round(a.k * 100) + '%' + powerText(s.owner) + ' · 조준', s.x - a.dx * (s.r + 24 * u), s.y - a.dy * (s.r + 24 * u), color);
    g.restore();
  }

  function label(text, x, y, color) {
    var u = 1 / L.scale;
    g.save();
    g.translate(x, y);
    if (L.ang) g.rotate(-L.ang);
    g.font = '800 ' + 15 * u + 'px -apple-system, "Apple SD Gothic Neo", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 4 * u;
    g.strokeStyle = 'rgba(0,0,0,0.75)';
    g.strokeText(text, 0, 0);
    g.fillStyle = color;
    g.fillText(text, 0, 0);
    g.restore();
  }

  function drawEffects(now) {
    var u = 1 / L.scale;
    ui.effects = ui.effects.filter(function (f) { return now - f.start < f.dur; });
    ui.effects.forEach(function (f) {
      // 효과는 프레임 도중에 생겨서 시작 시각이 프레임 시각보다 늦을 수 있다
      var t = Math.max(0, (now - f.start) / f.dur);
      if (f.kind === 'fall') {
        var sec = Math.max(0, now - f.start) / 1000;
        drawStone({ x: f.x + f.vx * sec * 0.25, y: f.y + f.vy * sec * 0.25, r: f.r, owner: f.owner, aug: f.aug }, 1 - t, 1 - 0.7 * t);
      } else if (f.kind === 'cross') {
        g.save();
        g.globalAlpha = 1 - t;
        g.strokeStyle = '#ff4d3a';
        g.lineWidth = 4 * u;
        var k = 9 * u;
        var cx = Math.min(Math.max(f.x, 4 * u), L.bw - 4 * u);
        var cy = Math.min(Math.max(f.y, 4 * u), L.bh - 4 * u);
        g.beginPath();
        g.moveTo(cx - k, cy - k);
        g.lineTo(cx + k, cy + k);
        g.moveTo(cx + k, cy - k);
        g.lineTo(cx - k, cy + k);
        g.stroke();
        g.restore();
      } else if (f.kind === 'hit') {
        ring(f.x, f.y, (4 + 16 * t) * u * (0.6 + f.p), 'rgba(255,255,255,' + (0.8 * (1 - t)) + ')', 2.5 * u);
      } else if (f.kind === 'blast') {
        g.save();
        g.fillStyle = 'rgba(255, 120, 40,' + 0.45 * (1 - t) + ')';
        g.beginPath();
        g.arc(f.x, f.y, f.r * Math.min(1, t * 1.6), 0, Math.PI * 2);
        g.fill();
        g.restore();
        ring(f.x, f.y, f.r * Math.min(1, t * 1.6), 'rgba(224,66,47,' + (1 - t) + ')', 5 * u);
      } else if (f.kind === 'flash') {
        g.save();
        g.fillStyle = 'rgba(255, 240, 180,' + (0.9 * (1 - t)) + ')';
        g.beginPath();
        g.arc(f.x, f.y, f.r * (0.4 + 0.6 * t), 0, Math.PI * 2);
        g.fill();
        g.restore();
      } else if (f.kind === 'sparks' || f.kind === 'confetti' || f.kind === 'splash') {
        var sec2 = Math.max(0, now - f.start) / 1000;
        g.save();
        g.globalAlpha = 1 - t;
        f.parts.forEach(function (pt) {
          var grav = f.kind === 'sparks' ? 0 : 160;
          var px = f.x + pt.vx * sec2;
          var GU = upW(); // 떨어지는 쪽은 화면 아래
          px -= GU.x * 0.5 * grav * sec2 * sec2;
          var py = f.y + pt.vy * sec2 - GU.y * 0.5 * grav * sec2 * sec2;
          g.fillStyle = pt.c;
          if (f.kind === 'confetti') {
            g.save();
            g.translate(px, py);
            g.rotate(pt.rot + sec2 * 8);
            g.fillRect(-pt.s, -pt.s * 0.5, pt.s * 2, pt.s);
            g.restore();
          } else if (f.kind === 'sparks') {
            g.strokeStyle = pt.c;
            g.lineWidth = pt.s * 1.1 * u;
            g.beginPath();
            g.moveTo(px, py);
            g.lineTo(px - pt.vx * 0.03, py - pt.vy * 0.03);
            g.stroke();
          } else {
            g.beginPath();
            g.arc(px, py, pt.s, 0, Math.PI * 2);
            g.fill();
          }
        });
        g.restore();
      } else if (f.kind === 'thud') {
        ring(f.x, f.y, f.r * (0.8 + 1.4 * t), 'rgba(93, 64, 55,' + (0.9 * (1 - t)) + ')', 6 * u * (1 - t) + 1 * u);
        ring(f.x, f.y, f.r * (0.6 + 0.9 * t), 'rgba(255, 204, 128,' + (0.7 * (1 - t)) + ')', 3 * u);
      } else if (f.kind === 'ripple') {
        ring(f.x, f.y, f.r * (0.6 + 1.6 * t), 'rgba(200, 235, 255,' + (0.9 * (1 - t)) + ')', 3 * u);
        ring(f.x, f.y, f.r * (0.3 + 1.1 * t), 'rgba(200, 235, 255,' + (0.6 * (1 - t)) + ')', 2 * u);
      } else if (f.kind === 'flashHit') {
        g.save();
        g.fillStyle = 'rgba(255, 250, 220,' + (0.9 * (1 - t)) + ')';
        g.beginPath();
        g.arc(f.x, f.y, f.r * (0.5 + 0.8 * t), 0, Math.PI * 2);
        g.fill();
        g.restore();
      } else if (f.kind === 'strikeDir') {
        g.save();
        g.globalAlpha = t < 0.6 ? 1 : (1 - t) / 0.4;
        g.lineCap = 'round';
        var len2 = 240;
        if (f.turned) {
          g.setLineDash([7 * u, 6 * u]);
          g.strokeStyle = 'rgba(255,255,255,0.85)';
          g.lineWidth = 2.5 * u;
          g.beginPath();
          g.moveTo(f.x + f.ix * f.r, f.y + f.iy * f.r);
          g.lineTo(f.x + f.ix * len2, f.y + f.iy * len2);
          g.stroke();
          g.setLineDash([]);
        }
        g.strokeStyle = f.turned ? '#ff4d3a' : '#4cd964';
        g.lineWidth = 4 * u;
        g.beginPath();
        g.moveTo(f.x + f.ax * f.r, f.y + f.ay * f.r);
        g.lineTo(f.x + f.ax * len2, f.y + f.ay * len2);
        g.stroke();
        g.restore();
      } else if (f.kind === 'pillarHit') {
        ring(f.x, f.y, (6 + 26 * t) * u, 'rgba(120, 220, 255,' + (1 - t) + ')', 4 * u);
      } else if (f.kind === 'name') {
        g.save();
        g.globalAlpha = t < 0.7 ? 1 : (1 - t) / 0.3;
        var NU = upW();
        label(f.text, f.x + NU.x * (30 + 18 * t) * u, f.y + NU.y * (30 + 18 * t) * u, f.color);
        g.restore();
      } else if (f.kind === 'saved') {
        ring(f.x, f.y, 22 + 18 * t, 'rgba(46,158,91,' + (1 - t) + ')', 5 * u);
      }
    });
  }

  function draw(now) {
    g.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
    var m = ui.m;
    if (!m) {
      g.fillStyle = '#14171c';
      g.fillRect(0, 0, L.w, L.h);
      return;
    }
    // 아주 세게 맞으면 화면이 살짝 흔들린다
    var sx = 0, sy = 0;
    if (ui.shake) {
      var st = (now - ui.shake.start) / ui.shake.dur;
      if (st >= 1) ui.shake = null;
      else {
        var amp = ui.shake.amp * (1 - st);
        sx = Math.sin(now / 17) * amp;
        sy = Math.cos(now / 23) * amp;
      }
    }
    g.save();
    g.translate(sx, sy);
    var mp = mapNow(m);
    g.fillStyle = mp === 'xmas' ? '#c3d6e6' : MAPG.BG[mp];
    g.fillRect(-20, -20, L.w + 40, L.h + 40);
    if (mp === 'xmas') LOOK.drawScenery(g, L.w, L.h, L.dpr, { x: L.bx, y: L.by, w: L.sw, h: L.sh, moat: MOAT });
    else MAPG.drawScenery(g, mp, L.w, L.h, L.dpr, { x: L.bx, y: L.by, w: L.sw, h: L.sh, moat: MOAT });
    g.save();
    g.translate(L.cx, L.cy);
    g.rotate(L.ang);
    g.scale(L.scale, L.scale);
    g.translate(-L.bw / 2, -L.bh / 2);
    var u = 1 / L.scale;
    if (mp === 'xmas') LOOK.drawIceBoard(g, L.bw, L.bh, u);
    else MAPG.drawBoard(g, mp, L.bw, L.bh, u);
    if (m.thinLevel) {
      if (mp === 'xmas') LOOK.drawThinIce(g, L.bw, L.bh, m.thinLevel, u, now);
      else MAPG.drawThin(g, mp, L.bw, L.bh, m.thinLevel, u, now);
    }
    drawIce(m);
    drawHoles(m);
    drawMapUnder(m, now);
    drawBoardItems(m, now);
    (m.gifts || []).forEach(function (gf) {
      if (mp === 'xmas') LOOK.drawGift(g, gf, A.giftRadius(m), u, now, L.ang);
      else MAPG.drawGift(g, mp, gf, A.giftRadius(m), u, now, L.ang);
    });
    drawMapOver(m, now);
    var pulse = 0.5 + 0.5 * Math.sin(now / 260);
    // 차례인 사람 돌에 금색 테
    if (m.phase === 'aim' && !ui.drag) {
      m.stones.forEach(function (s) {
        if (s.alive && s.owner === m.turn) ring(s.x, s.y, s.r + 4 + 2 * pulse, 'rgba(255,204,51,' + (0.45 + 0.45 * pulse) + ')', 3 * u);
      });
    }
    // 지원군을 놓는 중이면 내 쪽 절반을 밝힌다
    if (ui.placing === 'reinforce' && m.phase === 'pick') {
      g.save();
      g.fillStyle = 'rgba(67, 160, 71, 0.16)';
      g.strokeStyle = 'rgba(67, 160, 71, 0.85)';
      g.lineWidth = 3 * u;
      g.setLineDash([8 * u, 6 * u]);
      var ry = m.pick.player === 0 ? L.bh / 2 : 0;
      g.fillRect(0, ry, L.bw, L.bh / 2);
      g.strokeRect(2 * u, ry + 2 * u, L.bw - 4 * u, L.bh / 2 - 4 * u);
      g.restore();
    }
    // 돌에 붙일 증강을 고르는 중이면 붙일 수 있는 돌에 점선 테
    if (ui.placing && m.phase === 'pick') {
      var free = A.freeStoneSlots(m, m.pick.player);
      var col = A.BY_ID[ui.placing].color;
      m.stones.forEach(function (s) {
        if (s.alive && s.owner === m.pick.player && free.indexOf(s.idx) >= 0) ring(s.x, s.y, s.r + 6, col, 3.5 * u, [6 * u, 4 * u]);
      });
    }
    // 빠르게 움직이는 돌 뒤에 잔상(튕겨 나오는 것이 보이게)
    m.stones.forEach(function (s) {
      if (!s.alive) return;
      var sp = Math.hypot(s.vx, s.vy);
      if (sp < 120) return;
      g.save();
      g.strokeStyle = s.owner === 0 ? 'rgba(30, 30, 40, 0.28)' : 'rgba(255, 255, 255, 0.55)';
      g.lineCap = 'round';
      g.lineWidth = s.r * 1.6;
      g.beginPath();
      g.moveTo(s.x, s.y);
      g.lineTo(s.x - s.vx * 0.07, s.y - s.vy * 0.07);
      g.stroke();
      g.restore();
    });
    (m.logs || []).forEach(function (Lg) { MAPG.drawLog(g, Lg, u, now); }); // 벌목: 굴러가는 나무
    m.stones.forEach(function (s) { if (s.alive) drawStone(s); });
    drawBees(m, now);
    drawPrism(m, now);
    // 무거운 돌의 증강 글자(만)는 쇠띠 안쪽에
    m.stones.forEach(function (s) {
      if (!s.alive || s.mass < 3 || !s.aug || !A.BY_ID[s.aug] || !A.BY_ID[s.aug].mark) return;
      label(A.BY_ID[s.aug].mark, s.x, s.y, '#ffcc80');
    });
    drawEffects(now);
    if (ui.drag && m.phase === 'aim') drawAim(now);
    else if (ui.aim && m.phase === 'aim') drawLocked(now);
    g.restore();
    if (mp === 'xmas') LOOK.drawSnowfall(g, L.w, L.h, now);
    else MAPG.drawWeather(g, mp, L.w, L.h, now);
    drawThinBadge(m);
    drawBigs(now);
    g.restore();
  }

  // 살얼음 단계와 이 판에 친 횟수(판 왼쪽 위 귀퉁이, 화면 좌표)
  function drawThinBadge(m) {
    if (!m.thinLevel) return;
    var text = THIN_NAMES[mapNow(m)][0] + ' ' + m.thinLevel + '단계 · ' + m.roundShots + '/' + A.thinLimitOf(m);
    g.save();
    g.font = '800 13px -apple-system, "Apple SD Gothic Neo", sans-serif';
    var w = g.measureText(text).width + 18;
    var x = L.bx + 8, y = L.by + 8;
    g.fillStyle = 'rgba(10, 40, 70, 0.82)';
    g.beginPath();
    g.moveTo(x + 11, y);
    g.lineTo(x + w - 11, y);
    g.arc(x + w - 11, y + 11, 11, -Math.PI / 2, Math.PI / 2);
    g.lineTo(x + 11, y + 22);
    g.arc(x + 11, y + 11, 11, Math.PI / 2, Math.PI * 1.5);
    g.fill();
    g.fillStyle = '#bfeaff';
    g.textBaseline = 'middle';
    g.fillText(text, x + 9, y + 11.5);
    g.restore();
  }

  // 화면 가운데 큰 글자(떨어질 때, 선물을 열 때)
  // 이번 차례의 힘 배수(주사위 × 앙갚음)를 조준 글에
  function powerText(p) {
    if (!ui.m || !A.newOn(ui.m)) return '';
    var pm = A.powerMul(ui.m, p);
    return pm === 1 ? '' : ' · 힘 ×' + Math.round(pm * 100) / 100;
  }
  function bigText(text, color, sub, dur, die) {
    ui.bigs.push({ text: text, color: color || '#ffffff', sub: sub || '', start: performance.now(), dur: dur || 1100, die: die || 0 });
    while (ui.bigs.length > 2) ui.bigs.shift();
  }
  function drawBigs(now) {
    ui.bigs = ui.bigs.filter(function (b) { return now - b.start < b.dur; });
    if (!ui.bigs.length) return;
    var cx = L.bx + L.sw / 2;
    var cy = L.by + L.sh * 0.3;
    ui.bigs.forEach(function (b, i) {
      var t = (now - b.start) / b.dur;
      var pop = t < 0.15 ? 0.6 + (t / 0.15) * 0.55 : t < 0.25 ? 1.15 - ((t - 0.15) / 0.1) * 0.15 : 1;
      var alpha = t < 0.75 ? 1 : (1 - t) / 0.25;
      g.save();
      g.translate(cx, cy + i * 64);
      g.scale(pop, pop);
      g.globalAlpha = Math.max(0, alpha);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = '900 44px -apple-system, "Apple SD Gothic Neo", sans-serif';
      g.lineWidth = 8;
      g.strokeStyle = 'rgba(10, 20, 35, 0.85)';
      g.strokeText(b.text, 0, 0);
      g.fillStyle = b.color;
      g.fillText(b.text, 0, 0);
      if (b.sub) {
        g.font = '800 19px -apple-system, "Apple SD Gothic Neo", sans-serif';
        g.lineWidth = 5;
        g.strokeText(b.sub, 0, 36);
        g.fillStyle = '#ffffff';
        g.fillText(b.sub, 0, 36);
      }
      if (b.die) LOOK.drawDie(g, 0, -78, 64, b.die, Math.max(0, 1 - (now - b.start) / 260)); // 주사위 눈(처음 0.26초는 구르는 중)
      g.restore();
    });
  }

  // 튀는 조각(판 좌표). n 개, 세기 p
  function burstParticles(kind, x, y, n, speed, colors, dur) {
    var parts = [];
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2;
      var v = speed * (0.35 + Math.random() * 0.65);
      parts.push({ vx: Math.cos(a) * v, vy: Math.sin(a) * v, c: colors[i % colors.length], s: 1.5 + Math.random() * 3, rot: Math.random() * 6 });
    }
    effect(kind, { x: x, y: y, parts: parts, dur: dur });
  }

  // ---------- 글자 영역 ----------
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }

  function chipHtml(a, p, interactive) {
    var where = a.stone !== null && a.stone !== undefined ? ' ' + (a.stone + 1) + '번 돌' : '';
    var html = '<span class="chip" style="--c:' + a.color + '">' + axisTag(A.BY_ID[a.id]) + '<b>' + esc(a.name) + '</b>' + esc(where) + (a.status ? ' <span class="st">' + esc(a.status) + '</span>' : '') + '</span>';
    if (a.toggle && interactive) {
      html += '<button class="chip-btn' + (a.toggle.on ? ' on' : '') + '" style="--c:' + a.color + '" data-toggle="' + a.id + '" data-player="' + p + '">' + esc(a.toggle.label) + (a.toggle.on ? ' 켜짐' : ' 꺼짐') + '</button>';
    } else if (a.toggle && online()) {
      html += '<span class="chip" style="--c:' + a.color + '">' + esc(a.toggle.label) + (a.toggle.on ? ' 켜짐' : ' 꺼짐') + '</span>';
    }
    return html;
  }

  function pipsHtml(n) {
    var h = '<span class="pips">';
    for (var i = 0; i < 2; i++) h += '<span class="pip' + (i < n ? ' on' : '') + '"></span>';
    return h + '</span>';
  }

  // 띠의 오른쪽 알약에 쓸 글. 각자 기기에서는 나와 상대를 나눠 쓴다
  function pillText(m, p) {
    var me = myPlayer();
    var actor = O ? O.actorOf(m) : null;
    if (m.phase === 'moving') return m.turn === p ? '치는 중' : '';
    if (actor !== p) return '';
    if (!online() || me === null) {
      if (m.phase === 'pick') return '고르는 중';
      if (m.phase === 'aim') return '차례';
      return '';
    }
    if (ui.session && !ui.session.peerHere()) return ''; // 상대가 없을 때는 가운데 "상대를 기다리는 중"이 말한다
    if (p === me) {
      if (ui.session && !ui.session.canAct()) return '맞추는 중';
      if (m.phase === 'pick') return '내가 고를 차례';
      if (m.phase === 'aim') return '내 차례';
      if (m.phase === 'roundOver') return '다음 판을 누를 차례';
      return '';
    }
    if (m.phase === 'pick') return '상대가 증강을 고르는 중';
    if (m.phase === 'aim') return '상대 차례';
    if (m.phase === 'roundOver') return '상대가 다음 판을 누르는 중';
    return '';
  }

  function renderBars() {
    var m = ui.m;
    var bottomEl = $('bar0');
    var topEl = $('bar1');
    if (!m) { bottomEl.style.display = 'none'; topEl.style.display = 'none'; return; }
    bottomEl.style.display = '';
    topEl.style.display = '';
    if (ui.screen === 'sandbox') {
      topEl.className = 'bar top';
      topEl.innerHTML = '<div class="row"><span class="who"><span class="dot p1"></span>백 돌은 과녁</span></div>' +
        '<div class="row"><span class="empty-note">흑 돌을 당겨 쳐 본다. 차례와 승패가 없다. 아래 줄을 옆으로 밀면 증강이 더 있다.</span></div>';
      var row = A.AUGMENTS.filter(function (a) { return m.sandboxOn[a.id] !== undefined; }).map(function (a) {
        var on = m.sandboxOn[a.id];
        var st = '';
        if (on) {
          var info = A.augmentStatus(m, 0).filter(function (x) { return x.id === a.id; })[0];
          if (info && info.status) st = ' · ' + info.status;
          if (info && info.stone !== null) st = ' · ' + (info.stone + 1) + '번 돌';
        }
        return '<button class="chip-btn' + (on ? ' on' : '') + '" style="--c:' + a.color + '" data-sandbox="' + a.id + '">' + esc(augName(a.id)) + esc(st) + '</button>';
      }).join('');
      var oldRow = bottomEl.querySelector('.row.scroll');
      var keepScroll = oldRow ? oldRow.scrollLeft : 0; // 다시 그려도 밀어 둔 자리를 지킨다
      bottomEl.className = 'bar bottom active';
      bottomEl.innerHTML = '<div class="row"><span class="who"><span class="dot p0"></span>흑 · 켤 증강</span><span class="count">남은 돌 ' + A.aliveCount(m, 0) + '</span><button class="chip-btn" style="margin-left:auto;--c:#ffcc33" data-act="sandbox-reset">다시 놓기</button></div><div class="row scroll">' + row + '</div>';
      var newRow = bottomEl.querySelector('.row.scroll');
      if (newRow) newRow.scrollLeft = keepScroll;
      return;
    }
    var me = myPlayer();
    var bottomPlayer = me === 1 ? 1 : 0; // 자기 띠가 아래
    for (var p = 0; p < 2; p++) {
      var el = p === bottomPlayer ? bottomEl : topEl;
      var pill = pillText(m, p);
      var interactive = online() ? p === me && m.phase === 'aim' && canControl(p) : true;
      var chips = A.augmentStatus(m, p).map(function (a) { return chipHtml(a, p, interactive); }).join('');
      el.className = 'bar ' + (p === bottomPlayer ? 'bottom' : 'top') + (pill ? ' active' : '');
      el.innerHTML =
        '<div class="row"><span class="who"><span class="dot p' + p + '"></span>' + NAMES[p] + (me === p ? ' <span class="me-tag">나</span>' : '') + '</span>' + pipsHtml(m.wins[p]) +
        '<span class="count">남은 돌 ' + A.aliveCount(m, p) + '</span><span class="turn-pill">' + esc(pill) + '</span></div>' +
        '<div class="row scroll">' + (chips || '<span class="empty-note">증강 없음</span>') + synPills(m, p) + (A.stungNow(m, p) ? '<span class="syn-pill on" style="--c:#f9a825">벌에 쏘임</span>' : '') + '</div>';
      var row = el.querySelector('.row.scroll');
      if (row) row.scrollLeft = row.scrollWidth; // 가장 최근에 고른 것이 보이게
    }
  }

  function ownedText(m, p) {
    var list = A.augmentStatus(m, p);
    if (!list.length) return '없음';
    return list.map(function (a) { return a.name + (a.stone !== null ? '(' + (a.stone + 1) + '번 돌)' : ''); }).join(', ');
  }

  var REDUCED = false;
  try { REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { REDUCED = false; }
  var GRADE_CLASS = { silver: 'g-silver', gold: 'g-gold', prism: 'g-prism' };

  function whereText(a) {
    if (a.target === 'dir') return '고른 뒤 밀 쪽을 누른다';
    if (a.roundOnly) return a.target === 'stone' ? '돌 하나에 붙는다 · 이 판만' : '이 판 끝까지';
    return a.target === 'stone' ? '돌 하나에 붙는다' : a.target === 'spot' ? (a.spotKind === 'hole' ? '판의 한 자리에 뚫는다' : '판의 한 자리를 골라 놓는다') : '나에게 붙는다';
  }
  var AXIS = { survive: ['생존', '#2e9e5b'], attack: ['공격', '#e0422f'], board: ['판', '#2a7fd4'], gamble: ['도박', '#9b59b6'] };
  // 같은 축 덤(같은 축 두 장이면 켜진다)
  var SYN_DESC = { attack: '막대 가운데 칸이 넓어진다', survive: '판마다 첫 탈락 한 번 무효', board: '상대 쪽 가장자리가 깎인다', gamble: '카드마다 다시 뽑기 두 번' };
  function synPills(m, p) {
    if (!A.newOn(m)) return '';
    var c = A.axisCounts(m, p);
    return ['attack', 'survive', 'board', 'gamble'].filter(function (ax) { return c[ax] > 0; }).map(function (ax) {
      var on = c[ax] >= 2;
      return '<span class="syn-pill' + (on ? ' on' : '') + '" style="--c:' + AXIS[ax][1] + '">' + AXIS[ax][0] + ' ' + c[ax] + (on ? ' 덤' : '') + '</span>';
    }).join('');
  }
  function axisTag(a) {
    var ax = AXIS[a.axis];
    return ax ? '<span class="axis-tag" style="--ac:' + ax[1] + '">' + ax[0] + '</span>' : '';
  }
  // 맵 전용 카드에 붙이는 작은 맵 표시
  function mapTag(a) {
    if (!a.map || !ui.m || !A.mapOn(ui.m)) return '';
    return '<span class="map-tag map-' + a.map + '">' + MAP_NAMES[a.map] + '</span>';
  }
  function cardFront(id) {
    var a = A.BY_ID[id];
    var nm = augName(id);
    return '<div class="face front" style="--c:' + a.color + '">' + axisTag(a) + mapTag(a) + '<span class="pmark">' + esc(a.mark || nm.charAt(0)) + '</span>' +
      '<div class="pname">' + esc(nm) + '</div><div class="pshort">' + esc(A.augText(ui.m || { settings: {} }, id, 'short') || a.desc) + '</div><div class="pwhere">' + esc(whereText(a)) + '</div></div>';
  }
  function setCard(btn, id) {
    var a = A.BY_ID[id];
    btn.dataset.pick = id;
    btn.className = 'pcard ' + (GRADE_CLASS[a.grade] || 'g-silver') + (btn.classList.contains('back') ? ' back' : '') + (btn.classList.contains('busy') ? ' busy' : '');
    btn.querySelector('.pcard-inner').innerHTML = cardFront(id) + '<div class="face back"></div>';
  }
  function busy(btn, ms) {
    btn.classList.add('busy');
    clearTimeout(btn._busyT);
    btn._busyT = setTimeout(function () { btn.classList.remove('busy', 'enter'); }, ms);
  }

  // 고르는 화면. 고르기 한 번(같은 사람의 같은 고르기) 동안은 카드 자리를 그대로 두고, 바뀐 카드만 뒤집는다
  function renderPick() {
    var m = ui.m;
    var inGame = (ui.screen === 'match' || online()) && m && m.phase === 'pick';
    var mine = inGame && canControl(m.pick.player);
    // 돌이 빠지는 순간(물보라, 퐁당!, 멈춤)을 가리지 않게 고르는 화면은 그 뒤 0.8초에 띄운다(보이는 쪽만)
    var show = mine && !ui.placing && !pickHeld();
    $('ov-pick').classList.toggle('show', !!show);
    var panel = $('place-panel');
    var placing = mine && ui.placing;
    panel.classList.toggle('show', !!placing);
    if (placing) {
      var pa = A.BY_ID[ui.placing];
      panel.style.setProperty('--c', pa.color);
      $('place-msg').textContent = pa.target === 'dir' ? augName(pa.id) + ': 밀 쪽의 판 가장자리를 누르세요(판 가운데에서 누른 쪽으로 민다)' : pa.target === 'spot' ? josa(augName(pa.id), '을', '를') + ' ' + (pa.placeVerb || '놓을') + ' 자리를 판에서 누르세요' + (pa.spotKind === 'reinforce' ? '(내 쪽 절반)' : pa.spotKind === 'chimney' ? '(맞은편에 짝이 생긴다)' : '') : josa(augName(pa.id), '을', '를') + ' 붙일 ' + NAMES[m.pick.player] + ' 돌을 판에서 누르세요';
    }
    if (!show) return;
    var p = m.pick.player;
    var key = [m.gen, m.round, p, m.owned[p].length, m.pick.mid ? 1 : 0, m.pick.offer.length].join(':');
    var who = online() ? '내가 고를 차례(' + NAMES[p] + ')' : josa(NAMES[p], '이', '가') + ' 고를 차례';
    var keep = (m.settings.carry || 'match') === 'round' ? '이 판 끝까지' : '경기 끝까지';
    var gradeName = m.pick.grade === 'prism' ? '프리즘' : m.pick.grade === 'gold' ? '금' : m.pick.grade === 'silver' ? '은' : '';
    var sub = (m.pick.mid ? ((m.settings.pickWhen || 'start') === 'kill' ? '킬! 하나를 더 쌓는다. ' : '판 중간 고르기. 하나를 더 쌓는다. ') : '고른 증강은 ' + keep + ' 쌓인다. ') + (gradeName ? '이번 카드는 ' + gradeName + '.' : '');
    var view = ui.pickView;
    if (!view || view.key !== key || !$('pcards')) {
      // 새 고르기: 세 장이 뒷면에서 차례로 뒤집혀 나온다
      $('pick-inner').innerHTML =
        '<h2><span class="dot p' + p + '" style="vertical-align:-2px"></span> ' + m.round + '판 · ' + who + '</h2>' +
        '<p class="sub" id="pick-sub"></p>' +
        '<div class="pcards" id="pcards">' + m.pick.offer.map(function (id, i) {
          return '<div class="pslot"><button class="pcard" data-slot="' + i + '"><div class="pcard-inner"></div></button>' +
            '<button class="preroll" data-reroll="' + i + '">다시 뽑기</button></div>';
        }).join('') + '</div>' +
        '<p class="pick-hint">카드를 누르면 고른다. 아래 단추는 그 카드만 다시 뽑는다(카드마다 한 번).</p>' +
        '<div class="owned-list" id="pick-owned"></div>';
      view = ui.pickView = { key: key, ids: m.pick.offer.slice() };
      document.querySelectorAll('#pcards .pcard').forEach(function (btn, i) {
        setCard(btn, view.ids[i]);
        if (REDUCED) return;
        btn.classList.add('back', 'enter');
        busy(btn, 160 + i * 140 + 420);
        setTimeout(function () { btn.classList.remove('back'); }, 160 + i * 140);
      });
    } else {
      // 다시 뽑은 카드만 뒷면으로 돌았다가 새 앞면으로
      m.pick.offer.forEach(function (id, i) {
        if (view.ids[i] === id) return;
        view.ids[i] = id;
        var btn = document.querySelector('#pcards .pcard[data-slot="' + i + '"]');
        if (!btn) return;
        if (REDUCED) { setCard(btn, id); return; }
        busy(btn, 440);
        btn.classList.remove('enter');
        btn.classList.add('back');
        setTimeout(function () {
          setCard(btn, id);
          btn.classList.remove('back');
        }, 210);
      });
    }
    $('pick-sub').textContent = sub;
    document.querySelectorAll('#pcards .preroll').forEach(function (b, i) {
      var ok = A.canReroll(m, i);
      b.disabled = !ok;
      b.textContent = Array.isArray(m.pick.rerolled) && m.pick.rerolled[i] ? '다시 뽑음' : '다시 뽑기';
    });
    $('pick-owned').innerHTML = '흑: ' + esc(ownedText(m, 0)) + '<br>백: ' + esc(ownedText(m, 1));
  }

  function renderResult() {
    var m = ui.m;
    var show = (ui.screen === 'match' || online()) && m && ui.resultShown && (m.phase === 'roundOver' || m.phase === 'matchOver');
    $('ov-result').classList.toggle('show', !!show);
    if (!show) return;
    var score = '<div class="score">흑 ' + m.wins[0] + ' : ' + m.wins[1] + ' 백</div>';
    var me = myPlayer();
    var actor = O.actorOf(m);
    var mayPress = !online() || canControl(actor);
    var waitLine = function (text) { return '<p class="wait-note">' + esc(text) + '</p>'; };
    var html;
    if (m.phase === 'matchOver') {
      var winLine = online() && me !== null ? (m.winner === me ? '내가 이겼다!' : '상대가 이겼다') : NAMES[m.winner] + ' 승리!';
      html = '<h2><span class="dot p' + m.winner + '" style="vertical-align:-2px"></span> ' + esc(winLine) + '</h2>' + score +
        '<div class="owned-list">흑: ' + esc(ownedText(m, 0)) + '<br>백: ' + esc(ownedText(m, 1)) + '</div>';
      if (!online()) {
        html += '<div class="btns"><button class="primary" data-act="new-match">다시 하기</button><button data-act="home">처음 화면</button></div>';
      } else if (mayPress) {
        html += '<div class="btns"><button class="primary" data-act="online-restart">다시 하기</button><button data-act="leave">나가기</button></div>';
      } else {
        html += waitLine(me === null ? '구경 중이다. 방을 만든 흑이 다시 하기를 누르면 새 경기를 본다.' : '방을 만든 흑이 다시 하기를 누르면 새 경기가 시작된다.') +
          '<div class="btns"><button data-act="leave">나가기</button></div>';
      }
    } else if (m.lastRound.redo) {
      html = '<h2>' + (m.lastRound.limit ? A.thinLimitOf(m) + '샷 한도 · 남은 돌이 같다' : '둘 다 떨어졌다') + '</h2>' + score + '<p class="sub">이 판은 다시 한다. 점수와 증강은 그대로, 선공도 같다(' + NAMES[m.starter] + ').</p>' +
        (mayPress ? '<div class="btns"><button class="primary" data-act="next-round">이 판 다시</button></div>' : waitLine(NAMES[actor] + ' 쪽이 누르면 시작한다.'));
    } else {
      var w = m.lastRound.winner;
      var loser = 1 - w;
      var next = m.settings.pickMode === 'both' ? '둘 다 증강을 하나씩 더 고른다.' : '진 ' + josa(NAMES[loser], '이', '가') + ' 증강을 하나 고른다.';
      html = '<h2><span class="dot p' + w + '" style="vertical-align:-2px"></span> ' + josa(NAMES[w], '이', '가') + ' 이 판을 이겼다</h2>' + score +
        (m.lastRound.limit ? '<p class="sub">' + A.thinLimitOf(m) + '샷 한도에 닿아 남은 돌이 많은 쪽이 가져갔다.</p>' : '') +
        (m.lastRound.reason && REASON_TEXT[m.lastRound.reason] ? '<p class="sub">' + REASON_TEXT[m.lastRound.reason] + '</p>' : '') +
        '<p class="sub">다음 판은 진 ' + josa(NAMES[loser], '이', '가') + ' 먼저 친다. ' + next + '</p>' +
        (mayPress ? '<div class="btns"><button class="primary" data-act="next-round">다음 판</button></div>' : waitLine(NAMES[actor] + ' 쪽이 다음 판을 누르면 시작한다.'));
    }
    $('result-inner').innerHTML = html;
  }

  function renderNet() {
    var s = ui.session;
    var show = false;
    var msg = '';
    var sub = '';
    var link = false;
    if (online()) {
      if (!s || (ui.net && ui.net.connecting)) {
        show = true;
        msg = '방에 들어가는 중';
      } else {
        var st = s.status();
        if (st === 'connecting') { show = true; msg = '방에 들어가는 중'; }
        else if (st === 'oldBuild') {
          show = true;
          msg = '새로 고침해 주세요';
          sub = '두 화면의 게임 판이 서로 다르다. 둘 다 새로 고침하면 같은 방으로 돌아와 이어 간다.';
        }
        else if (st === 'waitingPeer') {
          show = true;
          msg = '상대를 기다리는 중';
          var seenPeer = !!s.known[s.role === 'host' ? 'guest' : 'host'];
          sub = '방 ' + ui.net.code + (seenPeer ? ' · 상대가 다시 들어오면 이어 간다' : ' · 링크를 친구에게 보내세요');
          link = true;
        }
      }
    }
    $('wait-panel').classList.toggle('show', show);
    $('wait-msg').textContent = msg;
    $('wait-sub').textContent = sub;
    $('wait-link').style.display = link ? '' : 'none';
  }

  function renderHeader() {
    var m = ui.m;
    var on = online();
    $('screen-title').classList.toggle('show', ui.screen === 'title');
    $('btn-home').style.visibility = ui.screen === 'title' ? 'hidden' : 'visible';
    $('btn-home').textContent = on ? '나가기' : '처음';
    $('btn-restart').style.display = ui.screen === 'title' || on ? 'none' : '';
    $('btn-restart').textContent = ui.screen === 'sandbox' ? '다시 놓기' : '다시 하기';
    $('btn-settings').style.display = on ? 'none' : ''; // 각자 기기 경기 중에는 설정을 바꿀 수 없다
    $('btn-room').style.display = on && ui.net && ui.net.code ? '' : 'none';
    var title = '증강 알까기';
    if (ui.screen === 'match' && m) title = '증강 알까기 · ' + m.round + '판';
    else if (ui.screen === 'sandbox') title = '증강 시험';
    else if (on) {
      var code = ui.net && ui.net.code ? '방 ' + ui.net.code : '방';
      var watching = ui.session && ui.session.role === 'watcher';
      title = (watching ? '구경 중 · ' : '') + code + (m ? ' · ' + m.round + '판' : '');
    }
    $('title').textContent = title;
    var s = settings;
    document.querySelectorAll('#seg-map button').forEach(function (b) {
      b.classList.toggle('on', s.mapEls === 'on' && b.dataset.map === s.map);
      b.disabled = s.mapEls !== 'on';
    });
    $('map-note').textContent = s.mapEls === 'on' ? '' : '설정에서 맵 요소를 뺐다(크리스마스 판, h와 같은 규칙)';
    $('title-settings').textContent = '지금 설정: ' + (s.mapEls === 'on' ? MAP_NAMES[s.map] + ' 맵 · ' : '맵 요소 빼기 · ') + '돌 ' + s.stoneCount + '개 · ' + (s.pickMode === 'both' ? '둘 다 고른다' : '진 사람만 고른다') + ' · 힘 ' + s.power.toFixed(2) + ' · 미끄러짐 ' + s.slide.toFixed(2) + ' · 튕김 ' + s.bounce.toFixed(2) + ' · ' + WHEN_NAMES[s.pickWhen] + (s.pool === 'sample' ? ' · 견본 다섯' : '');
  }

  var WHEN_NAMES = { kill: '킬하면 고르기', every3: '각자 3번마다 고르기', every2: '각자 2번마다 고르기', loss: '돌 잃을 때 고르기', start: '판 시작에만 고르기' };

  function pickHeld() { return performance.now() < (ui.pickHoldUntil || 0); }
  function signature() {
    var m = ui.m;
    var core = null;
    if (m) {
      core = [m.phase, m.turn, m.round, m.wins, m.gen, m.pick && [m.pick.player, m.pick.offer, m.pick.rerolled], A.aliveCount(m, 0), A.aliveCount(m, 1),
        A.augmentStatus(m, 0), A.augmentStatus(m, 1), m.sandboxOn];
    }
    var s = ui.session;
    var net = online() ? [ui.net, s && s.status(), s && s.canAct(), s && s.peers] : null;
    return JSON.stringify([ui.screen, core, ui.placing, ui.resultShown, settings, net, pickHeld(), m && m.thinLevel]);
  }

  function syncDom() {
    var sig = signature();
    if (sig === ui.sig) return;
    ui.sig = sig;
    renderHeader();
    renderBars();
    renderPick();
    renderResult();
    renderNet();
  }

  // ---------- 단추 ----------
  document.addEventListener('click', function (e) {
    var t = e.target.closest('button');
    if (!t) return;
    var m = ui.m;
    if (t.dataset.reroll !== undefined && m && m.phase === 'pick') {
      if (!canControl(m.pick.player)) return;
      submit({ type: 'reroll', player: m.pick.player, slot: Number(t.dataset.reroll) });
    } else if (t.dataset.pick && m && m.phase === 'pick') {
      if (!canControl(m.pick.player) || t.classList.contains('busy')) return;
      var id = t.dataset.pick;
      if (A.BY_ID[id].target === 'stone' || A.BY_ID[id].target === 'spot' || A.BY_ID[id].target === 'dir') {
        ui.placing = id; // 판에서 돌이나 자리(큰 흔들림은 밀 쪽)를 누르게 한다
      } else {
        submit({ type: 'pick', player: m.pick.player, id: id });
      }
    } else if (t.dataset.toggle) {
      var p = Number(t.dataset.player);
      if (!m || !canControl(p)) return;
      var cur = m.toggles[p][t.dataset.toggle] !== false;
      submit({ type: 'toggle', player: p, id: t.dataset.toggle, on: !cur });
    } else if (t.dataset.sandbox && m && ui.screen === 'sandbox') {
      A.sandboxSet(m, t.dataset.sandbox, !m.sandboxOn[t.dataset.sandbox]);
    } else if (t.dataset.act) {
      var act = t.dataset.act;
      if (act === 'next-round') { submit({ type: 'nextRound' }); }
      if (act === 'new-match') newMatch();
      if (act === 'home') goHome();
      if (act === 'sandbox-reset' && m && m.phase !== 'moving') { A.sandboxReset(m); ui.effects = []; }
      if (act === 'online-restart' && ui.session) { ui.session.restart(); ui.effects = []; }
      if (act === 'leave') leaveRoom();
    }
    ui.sig = '';
  });

  $('place-cancel').addEventListener('click', function () { ui.placing = null; ui.sig = ''; });

  function resetView() {
    endDrag();
    clearAim();
    ui.strike = null;
    ui.placing = null;
    ui.effects = [];
    ui.resultShown = false;
    clearTimeout(ui.resultTimer);
    ui.resultTimer = null;
    clearToasts();
    ui.sig = '';
  }

  function newMatch() {
    resetView();
    ui.flip = false;
    ui.m = A.createMatch(settings, randomSeed());
    ui.screen = 'match';
    A.drainEvents(ui.m);
    if (ui.m.phase === 'aim') toast(ui.m.round + '판 시작 · ' + NAMES[ui.m.turn] + ' 먼저', '#ffcc33');
  }

  function newSandbox() {
    var keep = ui.m && ui.m.mode === 'sandbox' ? ui.m.sandboxOn : null;
    resetView();
    ui.flip = false;
    ui.m = A.createSandbox(settings, randomSeed());
    if (keep) Object.keys(keep).forEach(function (id) { if (keep[id]) A.sandboxSet(ui.m, id, true); });
    ui.screen = 'sandbox';
    A.drainEvents(ui.m);
  }

  function goHome() {
    resetView();
    if (ui.session) { ui.session.leave(); ui.session = null; }
    ui.net = null;
    ui.flip = false;
    ui.m = null;
    ui.screen = 'title';
    clearHash();
  }

  function confirmBox(msg, yesLabel, onYes) {
    $('confirm-msg').textContent = msg;
    $('confirm-yes').textContent = yesLabel;
    $('ov-confirm').classList.add('show');
    $('confirm-yes').onclick = function () { $('ov-confirm').classList.remove('show'); onYes(); };
    $('confirm-no').onclick = function () { $('ov-confirm').classList.remove('show'); };
  }

  // ---------- 각자 기기 ----------
  // 각자 기기 경기 상태를 이 탭(sessionStorage)과 이 브라우저(localStorage, 24시간)에 자리별로 둔다.
  // 탭이 지워져도 net.js 가 같은 자리로 돌려보내면 경기도 이어진다. 같은 브라우저의 두 창은 자리가 달라 섞이지 않는다
  var NET_TTL_MS = 24 * 60 * 60 * 1000;
  function netStore(code, role) {
    var key = 'alkkagi.net.' + code + '.' + role;
    function read(store) {
      try {
        var raw = store && store.getItem(key);
        var o = raw ? JSON.parse(raw) : null;
        if (!o || o.role !== role || !o.state) return null;
        if (o.at && Date.now() - o.at > NET_TTL_MS) return null;
        return o;
      } catch (e) {
        return null;
      }
    }
    function stores() {
      var out = [];
      try { out.push(window.sessionStorage); } catch (e) { /* 막힘 */ }
      try { out.push(window.localStorage); } catch (e) { /* 막힘 */ }
      return out;
    }
    return {
      load: function () {
        var list = stores();
        for (var i = 0; i < list.length; i++) {
          var o = read(list[i]);
          if (o) return o;
        }
        return null;
      },
      save: function (o) {
        o.role = role;
        o.at = Date.now();
        var text = JSON.stringify(o);
        stores().forEach(function (st) {
          try { st.setItem(key, text); } catch (e) { /* 저장이 막혀도 경기는 된다 */ }
        });
      },
      clear: function () {
        stores().forEach(function (st) {
          try { st.removeItem(key); } catch (e) { /* 없어도 된다 */ }
        });
      }
    };
  }

  function baseUrl() { return String(window.location.href).split('#')[0]; }
  function linkFor(code) { return baseUrl() + '#' + code; }
  function setHash(code) {
    try { window.history.replaceState(null, '', '#' + code); } catch (e) { window.location.hash = code; }
  }
  function clearHash() {
    if (!window.location.hash) return;
    try { window.history.replaceState(null, '', baseUrl()); } catch (e) { /* 그대로 둔다 */ }
  }

  function startOnline(kind, code) {
    resetView();
    if (ui.session) { ui.session.leave(); ui.session = null; }
    ui.screen = 'online';
    ui.m = null;
    ui.flip = false;
    ui.net = { code: code || null, role: null, link: null, connecting: true };
    var t;
    try {
      t = NET.pick();
    } catch (e) {
      netFail(e);
      return;
    }
    var p = kind === 'create' ? t.create() : t.join(code);
    p.then(function (r) {
      var role = kind === 'create' ? 'host' : r.role;
      var c = kind === 'create' ? r.code : code;
      ui.net = { code: c, role: role, link: linkFor(c), connecting: false };
      setHash(c);
      var s = new O.Session({ A: A, transport: t, role: role, code: c, store: role === 'watcher' ? null : netStore(c, role), seedFn: randomSeed });
      ui.session = s;
      ui.flip = role === 'guest';
      s.start(role === 'host' ? { settings: A.sanitizeSettings(settings), seed: randomSeed() } : null);
      ui.m = s.m;
      if (ui.m) A.drainEvents(ui.m);
      if (kind === 'create') openRoom();
      if (role === 'watcher') toast('자리가 다 차서 구경만 한다', '#ffcc33');
      ui.sig = '';
    }).catch(netFail);
  }

  function netFail(e) {
    goHome();
    toast((e && e.message) || '연결하지 못했다', '#e0422f');
  }

  function leaveRoom() {
    confirmBox('방에서 나갈까요? 다시 들어오려면 링크를 다시 연다.', '나가기', goHome);
  }

  function openRoom() {
    if (!ui.net || !ui.net.code) return;
    $('room-code').textContent = ui.net.code;
    $('room-link').value = ui.net.link;
    $('copy-note').textContent = '';
    $('ov-room').classList.add('show');
  }

  function copyLink() {
    var input = $('room-link');
    var link = ui.net && ui.net.link;
    if (!link) return;
    var fallback = function () {
      input.focus();
      input.select();
      try { input.setSelectionRange(0, link.length); } catch (e) { /* 없어도 된다 */ }
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      $('copy-note').textContent = ok ? '복사했다.' : '복사가 막혀 있다. 위 링크 글자를 길게 눌러 복사하세요.';
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(link).then(function () { $('copy-note').textContent = '복사했다.'; }, fallback);
        return;
      }
    } catch (e) { /* 아래로 */ }
    fallback();
  }

  $('go-create').addEventListener('click', function () { startOnline('create'); });
  $('go-join').addEventListener('click', function () {
    $('join-row').classList.toggle('show');
    if ($('join-row').classList.contains('show')) $('join-code').focus();
  });
  $('join-go').addEventListener('click', function () {
    var code = String($('join-code').value || '').replace(/\D/g, '');
    if (code.length !== 6) { toast('방 코드는 숫자 6자리다', '#e0422f'); return; }
    startOnline('join', code);
  });
  $('join-code').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('join-go').click(); });
  $('btn-room').addEventListener('click', openRoom);
  $('wait-link').addEventListener('click', openRoom);
  $('room-close').addEventListener('click', function () { $('ov-room').classList.remove('show'); });
  $('copy-link').addEventListener('click', copyLink);
  $('room-link').addEventListener('focus', function () { this.select(); });

  $('go-match').addEventListener('click', newMatch);
  $('go-sandbox').addEventListener('click', newSandbox);
  $('go-settings').addEventListener('click', openSettings);
  $('btn-settings').addEventListener('click', openSettings);
  $('btn-home').addEventListener('click', function () {
    if (online()) { leaveRoom(); return; }
    if (ui.screen === 'match' && ui.m && ui.m.phase !== 'matchOver') confirmBox('처음 화면으로 갈까요? 이 경기는 사라진다.', '처음 화면으로', goHome);
    else goHome();
  });
  $('btn-restart').addEventListener('click', function () {
    if (ui.screen === 'sandbox') {
      if (ui.m && ui.m.phase !== 'moving') { A.sandboxReset(ui.m); ui.effects = []; ui.sig = ''; }
      return;
    }
    if (ui.m && ui.m.phase === 'matchOver') { newMatch(); return; }
    confirmBox('경기를 처음부터 다시 할까요? 점수와 증강이 비워진다.', '다시 하기', newMatch);
  });

  // ---------- 설정 화면 ----------
  var RANGE_KEYS = ['stoneRadius', 'power', 'slide', 'bounce'];
  RANGE_KEYS.forEach(function (k) {
    var el = $('s-' + k);
    var lim = A.LIMITS[k];
    el.min = lim.min;
    el.max = lim.max;
    el.step = lim.step;
    el.addEventListener('input', function () {
      settings[k] = Number(el.value);
      settings = A.sanitizeSettings(settings);
      changed(k);
    });
  });
  document.querySelectorAll('.stepper button').forEach(function (b) {
    b.addEventListener('click', function () {
      settings.stoneCount += Number(b.dataset.step);
      settings = A.sanitizeSettings(settings);
      changed('stoneCount');
    });
  });
  document.querySelectorAll('#seg-pick button').forEach(function (b) {
    b.addEventListener('click', function () {
      settings.pickMode = b.dataset.mode;
      changed('pickMode');
    });
  });
  document.querySelectorAll('#seg-when button').forEach(function (b) {
    b.addEventListener('click', function () {
      settings.pickWhen = b.dataset.when;
      settings = A.sanitizeSettings(settings);
      changed('pickWhen');
    });
  });
  document.querySelectorAll('#seg-carry button').forEach(function (b) {
    b.addEventListener('click', function () {
      settings.carry = b.dataset.carry;
      settings = A.sanitizeSettings(settings);
      changed('carry');
    });
  });
  document.querySelectorAll('#seg-wobble button').forEach(function (b) {
    b.addEventListener('click', function () {
      settings.wobble = b.dataset.wobble;
      settings = A.sanitizeSettings(settings);
      changed('wobble');
    });
  });
  document.querySelectorAll('#seg-newaug button').forEach(function (b) {
    b.addEventListener('click', function () {
      settings.newAugs = b.dataset.newaug;
      settings = A.sanitizeSettings(settings);
      changed('newAugs');
    });
  });
  document.querySelectorAll('#seg-prism button').forEach(function (b) {
    b.addEventListener('click', function () {
      settings.prism = b.dataset.prism;
      settings = A.sanitizeSettings(settings);
      changed('prism');
    });
  });
  document.querySelectorAll('#seg-mapels button').forEach(function (b) {
    b.addEventListener('click', function () {
      settings.mapEls = b.dataset.mapels;
      settings = A.sanitizeSettings(settings);
      changed('mapEls');
    });
  });
  // 시작하는 곳의 맵 단추(한 기기로 하기, 방 만들기, 증강 시험이 이 맵으로 시작한다)
  document.querySelectorAll('#seg-map button').forEach(function (b) {
    b.addEventListener('click', function () {
      settings.map = b.dataset.map;
      settings = A.sanitizeSettings(settings);
      saveSettings();
      ui.sig = '';
      renderHeader();
    });
  });
  document.querySelectorAll('#seg-size button').forEach(function (b) {
    b.addEventListener('click', function () {
      settings.boardSize = b.dataset.size;
      settings.stoneCount = A.SIZES[b.dataset.size].stones; // 그 크기의 기본 돌 수(바꿔 볼 수 있다)
      settings = A.sanitizeSettings(settings);
      changed('boardSize');
    });
  });
  document.querySelectorAll('#seg-orient button').forEach(function (b) {
    b.addEventListener('click', function () {
      settings.orient = b.dataset.orient;
      settings = A.sanitizeSettings(settings);
      changed('orient');
    });
  });
  document.querySelectorAll('#seg-long button').forEach(function (b) {
    b.addEventListener('click', function () {
      settings.longRound = b.dataset.long;
      settings = A.sanitizeSettings(settings);
      changed('longRound');
    });
  });
  document.querySelectorAll('#seg-gift button').forEach(function (b) {
    b.addEventListener('click', function () {
      settings.gift = b.dataset.gift;
      settings = A.sanitizeSettings(settings);
      changed('gift');
    });
  });
  document.querySelectorAll('#seg-aim button').forEach(function (b) {
    b.addEventListener('click', function () {
      settings.aimMode = b.dataset.aim;
      settings = A.sanitizeSettings(settings);
      changed('aimMode');
    });
  });
  document.querySelectorAll('#seg-miss button').forEach(function (b) {
    b.addEventListener('click', function () {
      settings.miss = b.dataset.miss;
      settings = A.sanitizeSettings(settings);
      changed('miss');
    });
  });
  document.querySelectorAll('#seg-pool button').forEach(function (b) {
    b.addEventListener('click', function () {
      settings.pool = b.dataset.pool;
      settings = A.sanitizeSettings(settings);
      changed('pool');
    });
  });
  $('set-default').addEventListener('click', function () {
    settings = A.sanitizeSettings(A.DEFAULT_SETTINGS);
    changed('all');
  });
  $('set-close').addEventListener('click', function () { $('ov-settings').classList.remove('show'); });
  $('set-apply').addEventListener('click', function () {
    $('ov-settings').classList.remove('show');
    if (ui.screen === 'sandbox') newSandbox();
    else if (ui.screen === 'match') {
      if (ui.m && ui.m.phase !== 'matchOver') confirmBox('바뀐 설정으로 경기를 새로 할까요? 점수와 증강이 비워진다.', '새로 시작', newMatch);
      else newMatch();
    }
  });

  function changed() {
    saveSettings();
    if (ui.m && !online()) {
      A.setFeel(ui.m, settings); // 치는 법·빗나감·흔들림도 한 기기 경기에서는 바로 바뀐다
      clearAim();
    }
    fillSettings();
    ui.sig = '';
  }

  function structuralDiff() {
    if (!ui.m || online()) return false;
    var s = ui.m.settings;
    return s.stoneCount !== settings.stoneCount || s.stoneRadius !== settings.stoneRadius || (ui.screen === 'match' && (s.pickMode !== settings.pickMode || s.pickWhen !== settings.pickWhen || s.pool !== settings.pool || s.carry !== settings.carry || (s.gift || 'off') !== settings.gift || (s.longRound || 'off') !== settings.longRound || (s.newAugs || 'off') !== settings.newAugs)) || (s.boardSize || 'normal') !== settings.boardSize || (s.mapEls || 'off') !== settings.mapEls || (s.prism || 'off') !== settings.prism || (s.mapEls === 'on' && s.map !== settings.map);
  }

  function fillSettings() {
    $('v-stoneCount').textContent = settings.stoneCount + '개';
    RANGE_KEYS.forEach(function (k) { $('s-' + k).value = settings[k]; });
    $('v-stoneRadius').textContent = '1/' + (A.SIZES[settings.boardSize || 'wide'].w / (2 * settings.stoneRadius)).toFixed(1);
    $('v-power').textContent = settings.power.toFixed(2);
    $('v-slide').textContent = settings.slide.toFixed(2);
    $('v-bounce').textContent = settings.bounce.toFixed(2);
    document.querySelectorAll('#seg-pick button').forEach(function (b) { b.classList.toggle('on', b.dataset.mode === settings.pickMode); });
    document.querySelectorAll('#seg-when button').forEach(function (b) { b.classList.toggle('on', b.dataset.when === settings.pickWhen); });
    document.querySelectorAll('#seg-pool button').forEach(function (b) { b.classList.toggle('on', b.dataset.pool === settings.pool); });
    document.querySelectorAll('#seg-carry button').forEach(function (b) { b.classList.toggle('on', b.dataset.carry === settings.carry); });
    document.querySelectorAll('#seg-wobble button').forEach(function (b) { b.classList.toggle('on', b.dataset.wobble === settings.wobble); });
    document.querySelectorAll('#seg-aim button').forEach(function (b) { b.classList.toggle('on', b.dataset.aim === settings.aimMode); });
    document.querySelectorAll('#seg-gift button').forEach(function (b) { b.classList.toggle('on', b.dataset.gift === settings.gift); });
    document.querySelectorAll('#seg-long button').forEach(function (b) { b.classList.toggle('on', b.dataset.long === settings.longRound); });
    document.querySelectorAll('#seg-size button').forEach(function (b) { b.classList.toggle('on', b.dataset.size === settings.boardSize); });
    document.querySelectorAll('#seg-newaug button').forEach(function (b) { b.classList.toggle('on', b.dataset.newaug === settings.newAugs); });
    document.querySelectorAll('#seg-mapels button').forEach(function (b) { b.classList.toggle('on', b.dataset.mapels === settings.mapEls); });
    document.querySelectorAll('#seg-prism button').forEach(function (b) { b.classList.toggle('on', b.dataset.prism === settings.prism); });
    document.querySelectorAll('#seg-orient button').forEach(function (b) { b.classList.toggle('on', b.dataset.orient === settings.orient); });
    document.querySelectorAll('#seg-miss button').forEach(function (b) { b.classList.toggle('on', b.dataset.miss === settings.miss); });
    $('row-miss').style.display = settings.aimMode === 'bar' ? '' : 'none';
    $('set-apply').style.display = structuralDiff() ? '' : 'none';
    $('save-note').textContent = storageOk ? '돌 크기는 판 폭에 대한 돌 지름이다. 바꾼 값은 이 기기에 남는다.' : '이 브라우저는 값을 저장하지 못한다. 이번에만 쓴다.';
  }

  function openSettings() {
    if (online()) return;
    fillSettings();
    $('ov-settings').classList.add('show');
  }

  // ---------- 돌리기 ----------
  var last = performance.now();
  function frame(now) {
    window.requestAnimationFrame(frame); // 그리다가 문제가 나도 다음 프레임은 돈다
    var dt = Math.min((now - last) / 1000, 0.05);
    relayout();
    if (now < ui.freezeUntil) dt = 0; // 돌이 빠지는 순간 짧게 멈췄다 간다(보이는 쪽만. 끝난 상태는 그대로)
    last = now;
    if (online() && ui.session) {
      ui.session.step(dt);
      if (ui.m !== ui.session.m) { ui.m = ui.session.m; ui.sig = ''; }
    } else if (ui.m) {
      A.tick(ui.m, dt);
    }
    if (ui.m) handleEvents(A.drainEvents(ui.m));
    if (ui.placing && (!ui.m || ui.m.phase !== 'pick' || !canControl(ui.m.pick.player))) ui.placing = null;
    // 당기는 중에는 차례가 정말 바뀌었을 때만 놓친다. 통신이 잠깐 상태를 맞추는 동안(칠 수 없는 한두 프레임)에는 그대로 둔다
    if (ui.drag && (!ui.m || ui.m.phase !== 'aim' || (online() && !(ui.session && ui.session.me === ui.m.turn)))) endDrag();
    if (ui.pendingShot) {
      var ps = ui.pendingShot;
      if (!ui.m || ui.m.phase !== 'aim' || ui.m.turn !== ps.action.player || now > ps.until) {
        ui.pendingShot = null;
        if (now > ps.until) toast('맞추는 중이라 못 쳤다. 다시 눌러 주세요', '#e0422f');
      } else if (!online() || (ui.session && ui.session.canAct())) {
        ui.pendingShot = null;
        fireStrike(ps.action, ps.j, ps.dir, ps.a, ps.pos, now);
      }
    }
    if (ui.aim) {
      var ast = ui.m && ui.m.stones[ui.aim.stoneId];
      if (!ui.m || ui.m.phase !== 'aim' || ui.m.turn !== ui.aim.owner || !ast || !ast.alive || ast.owner !== ui.aim.owner || (online() && !(ui.session && ui.session.me === ui.m.turn))) clearAim();
    }
    syncStrike(now);
    watchResult();
    syncDom();
    draw(now);
  }

  window.addEventListener('resize', resize);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', resize);
  resize();
  window.requestAnimationFrame(frame);

  // 주소 끝에 #방코드가 있으면 그 방으로 바로 들어간다(새로 고쳐도 같은 방)
  var hashCode = /^#(\d{6})$/.exec(window.location.hash || '');
  if (hashCode) startOnline('join', hashCode[1]);

  // 자동 조작 확인용 창구(게임에는 쓰지 않는다)
  window.__alk = {
    ui: ui,
    A: A,
    toClient: toClient,
    toWorld: toWorld,
    layout: function () { return L; },
    exportState: function () { return ui.m ? A.exportState(ui.m) : null; },
    sound: SOUND
  };
})();
