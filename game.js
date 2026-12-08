/*
 * 증강 알까기 규칙과 물리. 화면 그리기는 ui.js 에 있고 이 파일은 DOM 을 쓰지 않는다.
 * 브라우저에서는 window.Alkkagi, node 에서는 require('./game.js') 로 쓴다.
 *
 * 좌표: 판은 가로 420, 세로 450 (바둑판 42:45). 0번 사람(흑)이 아래, 1번 사람(백)이 위.
 *
 * 사람이 하는 일은 모두 자료 한 덩어리(action)로 act(m, action) 에 넣는다.
 *   { type: 'flick',  player, stone, dx, dy, strength }  stone=자리 번호, (dx,dy)=나가는 방향, strength=0~1
 *   { type: 'pick',   player, id, stone }                 stone 은 돌에 붙는 증강일 때만
 *   { type: 'reroll', player }
 *   { type: 'toggle', player, id, on }
 *   { type: 'nextRound' }
 * 나중에 각자 기기에서 붙을 때 같은 자료를 다른 기기에서 받아 act 에 넣으면 된다.
 * 무작위는 모두 경기 안의 씨앗 난수(m.rngState)를 거친다. exportState/importState 로 경기 전부를 JSON 으로 주고받는다.
 *
 * 경기 흐름(phase): pick(증강 고르기) → aim(차례인 사람이 당긴다) → moving(돌이 움직인다) → aim ... → roundOver → pick ... → matchOver
 *
 * 한 번 친 뒤의 순서(plan.md):
 *   1. 모든 돌이 멈출 때까지 계산한다. 폭탄돌은 첫 충돌 순간에 터진다.
 *   2. 판 밖으로 나간 돌을 탈락 처리한다. 낙하산이 남아 있으면 그 돌을 떨어진 쪽 가장자리에 되돌린다.
 *   3. 승패를 본다. 한쪽이 0개면 판이 끝나고, 둘 다 0개면 그 판을 다시 한다.
 *   4. 판이 안 끝났으면 afterShot(연타)을 본다.
 *   5. 아니면 차례를 넘긴다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./augments.js'));
  else root.Alkkagi = factory(root.ALKKAGI_AUGMENTS);
})(this, function (AUGMENTS) {
  'use strict';

  var W = 420;
  var H = 450;
  var DT = 1 / 240; // 물리 한 걸음(초)
  var C = {
    MAX_PULL: 125, // 돌 가운데에서 이만큼 당기면 힘이 꽉 찬다(판 단위, 폭 390 화면에서 약 110px). 화면 쪽이 쓴다
    V_MAX: 650, // 힘 1일 때 꽉 당긴 발사 속도(판 단위/초)
    DECEL: 300, // 미끄러짐 1일 때 마찰로 줄어드는 속도(판 단위/초²)
    DAMP: 0.2, // 속도에 비례해 줄어드는 몫(1/초)
    STOP_SPEED: 3, // 이보다 느리면 멈춘 것으로 본다
    MAX_SHOT_TIME: 12, // 한 번 친 뒤 이 시간이 지나면 모든 돌을 세운다(초)
    SPEED_CAP: 2600,
    BLAST_R: 4.5, // 폭탄 반경(돌 반지름의 몇 배)
    BLAST_SPEED: 480, // 폭탄 한가운데 무게 1인 돌이 받는 속도. 거리의 제곱으로 줄어든다
    WINS_NEEDED: 2
  };

  var DEFAULT_SETTINGS = {
    stoneCount: 5,
    stoneRadius: 23, // 지름이 판 폭의 1/9쯤
    pickMode: 'both', // 'both' 둘 다 고른다 / 'loser' 진 사람만 고른다
    power: 1, // 힘
    slide: 1, // 미끄러짐
    bounce: 0.85 // 튕김(부딪힐 때 남는 속도 비율)
  };
  var LIMITS = {
    stoneCount: { min: 3, max: 7, step: 1 },
    stoneRadius: { min: 16, max: 30, step: 1 },
    power: { min: 0.5, max: 2, step: 0.05 },
    slide: { min: 0.5, max: 2, step: 0.05 },
    bounce: { min: 0.3, max: 1, step: 0.05 }
  };
  var FEEL_KEYS = ['power', 'slide', 'bounce'];

  // 증강 시험판에서 돌에 붙는 증강을 붙일 흑 돌 자리(돌 수에 맞춰 줄인다)
  var SANDBOX_STONE = { heavy: 1, feather: 3, rubber: 4, king: 0 };

  var BY_ID = {};
  AUGMENTS.forEach(function (a) { BY_ID[a.id] = a; });

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  function sanitizeSettings(input) {
    var s = {};
    var src = input || {};
    Object.keys(DEFAULT_SETTINGS).forEach(function (k) {
      var v = src[k];
      if (k === 'pickMode') {
        s[k] = v === 'loser' ? 'loser' : 'both';
        return;
      }
      v = Number(v);
      if (v === null || src[k] === null || src[k] === undefined || src[k] === '' || !isFinite(v)) v = DEFAULT_SETTINGS[k];
      var L = LIMITS[k];
      v = clamp(v, L.min, L.max);
      if (k === 'stoneCount' || k === 'stoneRadius') v = Math.round(v);
      s[k] = v;
    });
    // 증강 고르는 때: 각자 3번 칠 때마다(기본) / 2번 칠 때마다 / 돌을 잃을 때마다 / 판 시작할 때만
    s.pickWhen = PICK_WHEN.indexOf(src.pickWhen) >= 0 ? src.pickWhen : 'every3';
    // 증강 묶음: 전부(기본, 열다섯) / 견본 다섯. 예전 설정의 trial 칸은 이제 쓰지 않는다
    s.pool = src.pool === 'sample' ? 'sample' : 'all';
    return s;
  }
  var PICK_WHEN = ['every3', 'every2', 'loss', 'start'];

  // 예전 판(a16f314까지)이 저장한 경기에는 pickWhen, pool 칸이 없다. 그 경기는 예전 규칙대로 잇는다
  function pickWhenOf(m) { return m.settings.pickWhen || 'start'; }
  function poolKindOf(m) { return m.settings.pool || (m.settings.trial ? 'all' : 'sample'); }

  // 씨앗 난수(mulberry32). 상태가 숫자 하나라 JSON 으로 그대로 넘어간다.
  function rand(m) {
    m.rngState = (m.rngState + 0x6d2b79f5) >>> 0;
    var t = m.rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function makeRng(seed) {
    var holder = { rngState: seed >>> 0 };
    return function () { return rand(holder); };
  }

  function shuffle(arr, m) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rand(m) * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  // ---------- 경기 만들기 ----------

  function baseMatch(settings, seed, mode) {
    if (seed === undefined || seed === null) seed = Math.floor(Math.random() * 4294967296);
    return {
      v: 1,
      mode: mode, // 'match' 경기 / 'sandbox' 증강 시험판
      W: W,
      H: H,
      settings: sanitizeSettings(settings),
      seed: seed >>> 0,
      rngState: seed >>> 0,
      round: 1,
      wins: [0, 0],
      owned: [[], []], // { id, stone: 자리 번호 또는 null }
      toggles: [{}, {}],
      roundMem: [{}, {}],
      turnMem: [{}, {}],
      starter: 0,
      turn: 0,
      phase: 'aim',
      pick: null,
      stones: [],
      shot: null,
      lastShot: null,
      shotCount: 0,
      acc: 0,
      time: 0,
      events: [],
      lastRound: null,
      winner: null,
      sandboxOn: null,
      version: 0, // 사람이 한 일이나 샷 끝이 있을 때마다 1씩 오른다. 두 기기 중 어느 쪽 상태가 앞섰는지 본다
      gen: 1 // 같은 방에서 새 경기를 할 때마다 1씩 오른다(online.js 가 쓴다)
    };
  }

  function createMatch(settings, seed) {
    var m = baseMatch(settings, seed, 'match');
    m.starter = rand(m) < 0.5 ? 0 : 1;
    beginRound(m, m.settings.pickMode === 'both');
    return m;
  }

  function layoutStones(m) {
    var n = m.settings.stoneCount;
    var r = m.settings.stoneRadius;
    var back = Math.ceil(n / 2);
    var front = n - back;
    var backY = 0.12 * H + r * 0.5;
    var frontY = backY + Math.max(2.6 * r, 60);
    var stones = [];
    for (var p = 0; p < 2; p++) {
      var idx = 0;
      var rows = [[back, backY], [front, frontY]];
      for (var ri = 0; ri < rows.length; ri++) {
        var k = rows[ri][0];
        var off = rows[ri][1];
        for (var i = 0; i < k; i++) {
          stones.push({
            id: stones.length,
            owner: p,
            idx: idx++,
            x: (W * (i + 1)) / (k + 1),
            y: p === 0 ? H - off : off,
            vx: 0, vy: 0,
            r: r, mass: 1, flick: 1,
            aug: null,
            alive: true,
            pendingFall: false,
            fallTime: null,
            fallX: null,
            fallY: null
          });
        }
      }
    }
    m.stones = stones;
    applyStoneAugments(m);
  }

  function applyStoneAugments(m) {
    m.stones.forEach(function (s) {
      s.mass = 1; s.flick = 1; s.aug = null;
      s.r = m.settings.stoneRadius;
      if (s.bounceAdd !== undefined) delete s.bounceAdd;
    });
    for (var p = 0; p < 2; p++) {
      m.owned[p].forEach(function (o) {
        var a = BY_ID[o.id];
        if (!a || a.target !== 'stone' || o.stone === null) return;
        var s = stoneOf(m, p, o.stone);
        if (!s) return;
        s.mass = a.stone.mass;
        s.flick = a.stone.flick;
        s.aug = a.id;
        if (a.stone.radius) s.r = m.settings.stoneRadius * a.stone.radius;
        if (a.stone.bounceAdd) s.bounceAdd = a.stone.bounceAdd;
      });
    }
  }

  function stoneOf(m, owner, idx) {
    for (var i = 0; i < m.stones.length; i++) {
      var s = m.stones[i];
      if (s.owner === owner && s.idx === idx) return s;
    }
    return null;
  }

  // withPick: true(둘 다 고른다) / 사람 번호(그 사람만) / false(아무도 안 고른다)
  function beginRound(m, withPick) {
    m.roundMem = [{}, {}];
    m.turnMem = [{}, {}];
    m.roundTurns = [0, 0]; // 이번 판에 각자 끝낸 차례 수
    m.midPicks = 0; // 이번 판에 연 판 중간 고르기 수
    m.turnLoss = [false, false]; // 이번 차례에 돌을 잃었나
    m.turn = m.starter;
    m.shot = null;
    m.acc = 0;
    m.lastRound = null;
    layoutStones(m);
    var pickers = [];
    if (withPick === true) pickers = [m.starter, 1 - m.starter];
    else if (typeof withPick === 'number') pickers = [withPick];
    if (!openPick(m, pickers, false)) {
      m.pick = null;
      m.phase = 'aim';
      emit(m, { type: 'turn', player: m.turn, roundStart: true });
    }
  }

  // ---------- 증강 고르기 ----------

  // 고를 수 있는 증강: 아직 안 가진 것, 묶음에 든 것. 돌 증강은 붙일 수 있는 살아 있는 돌이 있을 때만
  function poolFor(m, p) {
    var have = {};
    m.owned[p].forEach(function (o) { have[o.id] = true; });
    var all = poolKindOf(m) === 'all';
    var stoneOk = null;
    return AUGMENTS.filter(function (a) {
      if (have[a.id] || (a.trial && !all)) return false;
      if (a.target === 'stone') {
        if (stoneOk === null) stoneOk = stoneSlotsNow(m, p).length > 0;
        return stoneOk;
      }
      return true;
    }).map(function (a) { return a.id; });
  }

  // 고르기를 연다. 고를 것이 없는 사람은 건너뛴다. 아무도 없으면 false
  function openPick(m, pickers, mid) {
    pickers = pickers.filter(function (p) { return poolFor(m, p).length > 0; });
    if (!pickers.length) return false;
    m.pick = { player: pickers[0], queue: pickers.slice(1), offer: [], rerolled: [], discarded: [], mid: !!mid };
    m.pick.offer = drawOffer(m, pickers[0], []);
    m.pick.rerolled = m.pick.offer.map(function () { return false; });
    m.phase = 'pick';
    emit(m, { type: 'pickStart', player: pickers[0], mid: !!mid });
    return true;
  }

  // 판 중간 고르기를 열 사람들(차례가 끝났을 때 부른다). 다음에 칠 사람이 먼저 고른다
  function midPickers(m) {
    var when = pickWhenOf(m);
    var order = [m.turn, 1 - m.turn];
    if (when === 'every3' || when === 'every2') {
      var n = when === 'every3' ? 3 : 2;
      if (!m.roundTurns) return [];
      if (Math.min(m.roundTurns[0], m.roundTurns[1]) >= ((m.midPicks || 0) + 1) * n) {
        m.midPicks = (m.midPicks || 0) + 1;
        return order;
      }
      return [];
    }
    if (when === 'loss') {
      if (!m.turnLoss) return [];
      var out = order.filter(function (p) { return m.turnLoss[p]; });
      m.turnLoss = [false, false];
      return out;
    }
    return [];
  }

  function drawOffer(m, p, avoid) {
    var pool = poolFor(m, p);
    var fresh = shuffle(pool.filter(function (id) { return avoid.indexOf(id) < 0; }), m);
    var old = shuffle(pool.filter(function (id) { return avoid.indexOf(id) >= 0; }), m);
    return fresh.concat(old).slice(0, 3);
  }

  // 카드마다 다시 뽑기. 고를 때마다 카드 한 장에 한 번. 새 카드는 다른 두 장, 가진 것, 이번에 버린 카드와 겹치지 않는다
  function rerolledAt(m, i) {
    var r = m.pick.rerolled;
    return Array.isArray(r) ? !!r[i] : !!r; // 예전 판의 상태는 true/false 하나
  }
  function rerollCandidates(m, i) {
    var offer = m.pick.offer;
    var disc = m.pick.discarded || [];
    return poolFor(m, m.pick.player).filter(function (id) { return offer.indexOf(id) < 0 && disc.indexOf(id) < 0; });
  }
  function canReroll(m, i) {
    if (!m.pick || m.phase !== 'pick') return false;
    if (i === undefined) {
      for (var j = 0; j < m.pick.offer.length; j++) if (canReroll(m, j)) return true;
      return false;
    }
    if (!(i >= 0 && i < m.pick.offer.length) || Math.floor(i) !== i) return false;
    if (rerolledAt(m, i)) return false;
    return rerollCandidates(m, i).length > 0;
  }

  function grantAugment(m, p, id, stoneIdx, spot) {
    var a = BY_ID[id];
    if (!a) throw new Error('없는 증강: ' + id);
    var entry = { id: id, stone: a.target === 'stone' ? (stoneIdx === undefined ? null : stoneIdx) : null };
    if (a.target === 'spot') entry.spot = { x: spot.x, y: spot.y }; // 구멍처럼 판의 자리에 거는 증강
    m.owned[p].push(entry);
    if (a.toggle) m.toggles[p][id] = !!a.toggle.default;
    applyStoneAugments(m);
  }

  // 지금 돌 증강을 붙일 수 있는 자리: 비어 있고 그 돌이 판 위에 살아 있는 자리
  function stoneSlotsNow(m, p) {
    return freeStoneSlots(m, p).filter(function (i) {
      var st = stoneOf(m, p, i);
      return !!(st && st.alive);
    });
  }

  // 돌에 붙는 증강을 붙일 수 있는 자리 번호들
  function freeStoneSlots(m, p) {
    var used = {};
    m.owned[p].forEach(function (o) { if (o.stone !== null) used[o.stone] = true; });
    var out = [];
    for (var i = 0; i < m.settings.stoneCount; i++) if (!used[i]) out.push(i);
    return out;
  }

  // 판의 자리에 거는 증강(구멍)의 반지름
  function holeRadius(m, a) {
    return m.settings.stoneRadius * ((a && a.value && a.value.r) || 1.1);
  }

  // 구멍을 뚫어도 되는 자리인가: 판 안, 지금 놓인 돌과 다른 구멍에서 떨어져 있어야 한다
  function spotOk(m, x, y, id) {
    var a = BY_ID[id || 'hole'];
    var hr = holeRadius(m, a);
    if (!isFinite(x) || !isFinite(y)) return false;
    if (x < hr || x > W - hr || y < hr || y > H - hr) return false;
    for (var i = 0; i < m.stones.length; i++) {
      var st = m.stones[i];
      if (!st.alive) continue;
      if (Math.hypot(st.x - x, st.y - y) < hr + st.r + 4) return false;
    }
    var hs = holesOf(m) || [];
    for (var j = 0; j < hs.length; j++) if (Math.hypot(hs[j].x - x, hs[j].y - y) < hs[j].r + hr) return false;
    return true;
  }

  // 판에 뚫린 구멍들. 없으면 null
  function holesOf(m) {
    var out = null;
    for (var p = 0; p < 2; p++) {
      m.owned[p].forEach(function (o) {
        if (!o.spot) return;
        if (!out) out = [];
        out.push({ x: o.spot.x, y: o.spot.y, r: holeRadius(m, BY_ID[o.id]), owner: p });
      });
    }
    return out;
  }

  function advancePick(m) {
    var mid = !!m.pick.mid;
    while (m.pick.queue.length) {
      var next = m.pick.queue.shift();
      var offer = drawOffer(m, next, []);
      if (!offer.length) continue;
      m.pick.player = next;
      m.pick.offer = offer;
      m.pick.rerolled = offer.map(function () { return false; });
      m.pick.discarded = [];
      m.phase = 'pick';
      emit(m, { type: 'pickStart', player: next, mid: mid });
      return;
    }
    m.pick = null;
    m.phase = 'aim';
    emit(m, { type: 'turn', player: m.turn, roundStart: !mid });
  }

  // ---------- 사람이 하는 일 ----------

  function fail(msg) { return { ok: false, error: msg }; }

  function act(m, a) {
    var r = actInner(m, a);
    if (r.ok) m.version++;
    return r;
  }

  function actInner(m, a) {
    if (!a || typeof a !== 'object') return fail('자료가 없다');
    var p = a.player;
    switch (a.type) {
      case 'flick': {
        if (m.phase !== 'aim') return fail('지금은 칠 수 없다');
        if (p !== m.turn) return fail('차례가 아니다');
        var s = stoneOf(m, p, a.stone);
        if (!s || !s.alive || s.clone) return fail('칠 수 있는 돌이 아니다');
        var dx = Number(a.dx), dy = Number(a.dy), k = Number(a.strength);
        if (!isFinite(dx) || !isFinite(dy) || !isFinite(k)) return fail('숫자가 아니다');
        var L = Math.sqrt(dx * dx + dy * dy);
        if (L < 1e-9 || k <= 0) return fail('방향이나 세기가 없다');
        k = Math.min(k, 1);
        var speed = k * C.V_MAX * m.settings.power * s.flick;
        s.vx = (dx / L) * speed;
        s.vy = (dy / L) * speed;
        m.shot = { player: p, stoneId: s.id, strength: k, t: 0, contacted: false, oppFell: 0, ownFell: 0, forced: false };
        m.shotCount++;
        m.acc = 0;
        m.phase = 'moving';
        if (anyHook(m, 'beforeShot')) {
          runHook(m, 0, 'beforeShot', null, false);
          runHook(m, 1, 'beforeShot', null, false);
        }
        emit(m, { type: 'shoot', player: p, stoneId: s.id, strength: k });
        return { ok: true };
      }
      case 'pick': {
        if (m.phase !== 'pick' || !m.pick) return fail('지금은 고를 수 없다');
        if (p !== m.pick.player) return fail('고를 차례가 아니다');
        if (m.pick.offer.indexOf(a.id) < 0) return fail('선택지에 없는 증강이다');
        var aug = BY_ID[a.id];
        var slot = null;
        var spot = null;
        if (aug.target === 'stone') {
          if (stoneSlotsNow(m, p).indexOf(a.stone) < 0) return fail('붙일 수 없는 돌이다');
          slot = a.stone;
        } else if (aug.target === 'spot') {
          if (!a.spot || !spotOk(m, Number(a.spot.x), Number(a.spot.y), a.id)) return fail('그 자리에는 뚫을 수 없다');
          spot = { x: Number(a.spot.x), y: Number(a.spot.y) };
        }
        grantAugment(m, p, a.id, slot, spot);
        emit(m, { type: 'picked', player: p, id: a.id, stone: slot });
        advancePick(m);
        return { ok: true };
      }
      case 'reroll': {
        if (!m.pick || p !== m.pick.player) return fail('고를 차례가 아니다');
        var slotI = Number(a.slot);
        if (!canReroll(m, slotI)) return fail('다시 뽑을 수 없다');
        var cand = rerollCandidates(m, slotI);
        var nextId = cand[Math.floor(rand(m) * cand.length)];
        if (!Array.isArray(m.pick.rerolled)) m.pick.rerolled = m.pick.offer.map(function () { return !!m.pick.rerolled; });
        if (!m.pick.discarded) m.pick.discarded = [];
        m.pick.discarded.push(m.pick.offer[slotI]);
        m.pick.offer[slotI] = nextId;
        m.pick.rerolled[slotI] = true;
        emit(m, { type: 'reroll', player: p, slot: slotI, id: nextId });
        return { ok: true };
      }
      case 'toggle': {
        if (p !== 0 && p !== 1) return fail('사람이 없다');
        if (m.phase === 'moving') return fail('돌이 움직이는 중이다');
        var t = BY_ID[a.id];
        if (!t || !t.toggle) return fail('켜고 끌 수 없는 증강이다');
        var has = m.owned[p].some(function (o) { return o.id === a.id; });
        if (!has) return fail('가진 증강이 아니다');
        m.toggles[p][a.id] = !!a.on;
        return { ok: true };
      }
      case 'nextRound': {
        if (m.phase !== 'roundOver' || !m.lastRound) return fail('판이 끝나지 않았다');
        if (m.lastRound.redo) {
          beginRound(m, false); // 점수·증강 그대로, 새로 고르지 않고, 선공도 같은 사람
          return { ok: true };
        }
        var loser = 1 - m.lastRound.winner;
        m.round++;
        m.starter = loser;
        beginRound(m, m.settings.pickMode === 'both' ? true : loser);
        return { ok: true };
      }
      default:
        return fail('모르는 자료: ' + a.type);
    }
  }

  // ---------- 증강이 걸리는 지점 ----------

  function memOf(store, p, id) {
    if (!store[p][id]) store[p][id] = {};
    return store[p][id];
  }

  // readOnly 면 기록을 새로 만들지 않는다(상태 글을 읽기만 해도 경기 상태가 바뀌면 두 기기가 어긋난다)
  function hookCtx(m, p, id, readOnly) {
    return {
      match: m,
      player: p,
      aug: BY_ID[id],
      roundMem: readOnly ? m.roundMem[p][id] || {} : memOf(m.roundMem, p, id),
      turnMem: readOnly ? m.turnMem[p][id] || {} : memOf(m.turnMem, p, id),
      toggleOn: m.toggles[p][id] !== false,
      shot: m.shot,
      has: function (other) { return m.owned[p].some(function (o) { return o.id === other; }); },
      alive: function (who) { return aliveCount(m, who === undefined ? p : who); },
      // 이번 샷 동안만 쓰는 기록. 부를 때 만든다(안 쓰는 경기의 상태를 바꾸지 않게)
      shotMem: function () {
        if (!m.shot) return {};
        if (!m.shot.mem) m.shot.mem = [{}, {}];
        return memOf(m.shot.mem, p, id);
      },
      api: {
        explode: function (x, y) { explode(m, x, y); },
        placeAtEdge: function (s) { placeAtEdge(m, s); },
        spawnClone: function (s) { return spawnClone(m, s); }
      },
      emit: function (e) { e.player = p; emit(m, e); }
    };
  }

  // 누구든 hook 이 있는 증강을 가졌나
  function anyHook(m, hook) {
    for (var p = 0; p < 2; p++) {
      var list = m.owned[p];
      for (var i = 0; i < list.length; i++) {
        var a = BY_ID[list[i].id];
        if (a && a.hooks && typeof a.hooks[hook] === 'function') return true;
      }
    }
    return false;
  }

  // 얼음판: 가진 사람의 상대 쪽 절반에서 마찰이 줄어든다. 없으면 null
  function iceOf(m) {
    var out = null;
    for (var p = 0; p < 2; p++) {
      m.owned[p].forEach(function (o) {
        var a = BY_ID[o.id];
        if (!a || !a.board || !a.board.ice) return;
        if (!out) out = { top: false, bottom: false, factor: a.board.ice };
        if (p === 0) out.top = true; // 흑의 상대 쪽은 위
        else out.bottom = true;
      });
    }
    return out;
  }

  // 부딪힐 때의 튕김. 고무돌(돌 값)과 bounce 걸림 지점 중 큰 것
  function hitBounce(m, a, b, e, first) {
    var out = e;
    var add = Math.max(a.bounceAdd || 0, b.bounceAdd || 0);
    if (add) out = e + add;
    var c = { a: a, b: b, first: first, e: out };
    for (var p = 0; p < 2; p++) {
      runHook(m, p, 'bounce', c, false).forEach(function (r) {
        if (typeof r === 'number' && r > out) out = r;
      });
    }
    return out;
  }

  // 부딪힌 뒤 속도를 바꾸는 증강(찰떡, 꿰뚫기, 도미노). 흑 것 먼저, 그다음 백 것
  function collideHooks(m, a, b, pre, nx, ny, first) {
    var c = { a: a, b: b, pre: pre, nx: nx, ny: ny, first: first };
    runHook(m, 0, 'collide', c, false);
    runHook(m, 1, 'collide', c, false);
    capSpeed(a);
    capSpeed(b);
  }

  // 사람 p 가 가진 증강 중 hook 이 있는 것을 차례로 부른다. stopOn 이면 처음 참인 결과에서 멈춘다.
  function runHook(m, p, hook, arg, stopOn) {
    var results = [];
    var list = m.owned[p];
    for (var i = 0; i < list.length; i++) {
      var a = BY_ID[list[i].id];
      if (!a || !a.hooks || typeof a.hooks[hook] !== 'function') continue;
      var r = a.hooks[hook](hookCtx(m, p, a.id), arg);
      results.push(r);
      if (stopOn && r) break;
    }
    return results;
  }

  function explode(m, cx, cy) {
    var R = C.BLAST_R * m.settings.stoneRadius;
    m.stones.forEach(function (s) {
      if (!s.alive) return;
      var dx = s.x - cx;
      var dy = s.y - cy;
      var d = Math.sqrt(dx * dx + dy * dy);
      if (d >= R) return;
      var nx, ny;
      if (d < 1e-6) {
        var sp = Math.sqrt(s.vx * s.vx + s.vy * s.vy);
        nx = sp > 0 ? s.vx / sp : 0;
        ny = sp > 0 ? s.vy / sp : -1;
      } else {
        nx = dx / d; ny = dy / d;
      }
      var q = d / R;
      var dv = (C.BLAST_SPEED * (1 - q * q)) / s.mass;
      s.vx += nx * dv;
      s.vy += ny * dv;
      capSpeed(s);
    });
    emit(m, { type: 'blast', x: cx, y: cy, r: R });
  }

  function overlapsAny(m, s, x, y) {
    for (var i = 0; i < m.stones.length; i++) {
      var o = m.stones[i];
      if (o === s || !o.alive) continue;
      var dx = o.x - x, dy = o.y - y, rr = o.r + s.r;
      if (dx * dx + dy * dy < rr * rr) return true;
    }
    return false;
  }

  // 분신(시험 증강): 튕긴 돌 옆에 같은 돌을 하나 더 놓아 나란히 보낸다. 샷이 끝나면 없어진다(resolveShot)
  function spawnClone(m, s) {
    var sp = Math.sqrt(s.vx * s.vx + s.vy * s.vy);
    if (!(sp > 0)) return null;
    var px = -s.vy / sp, py = s.vx / sp;
    var off = 2 * s.r + 2;
    var probe = { r: s.r };
    for (var k = 0; k < 2; k++) {
      var side = k === 0 ? 1 : -1;
      var x = s.x + px * off * side;
      var y = s.y + py * off * side;
      if (x < s.r || x > W - s.r || y < s.r || y > H - s.r) continue;
      if (overlapsAny(m, probe, x, y)) continue;
      var c = {
        id: m.stones.length, owner: s.owner, idx: -1, clone: true,
        x: x, y: y, vx: s.vx, vy: s.vy,
        r: s.r, mass: s.mass, flick: s.flick, aug: s.aug,
        alive: true, pendingFall: false, fallTime: null, fallX: null, fallY: null
      };
      if (s.bounceAdd !== undefined) c.bounceAdd = s.bounceAdd;
      m.stones.push(c);
      return c;
    }
    return null;
  }

  // 판 밖으로 나간 돌을 나간 쪽 가장자리 안쪽에 세운다. 자리가 차 있으면 가장자리를 따라 비켜 놓는다.
  function placeAtEdge(m, s) {
    var r = s.r;
    var fx = s.fallX === null ? s.x : s.fallX;
    var fy = s.fallY === null ? s.y : s.fallY;
    var outL = -fx, outR = fx - W, outT = -fy, outB = fy - H;
    var worst = Math.max(outL, outR, outT, outB);
    var side = worst === outL ? 'L' : worst === outR ? 'R' : worst === outT ? 'T' : 'B';
    var bx = clamp(fx, r, W - r);
    var by = clamp(fy, r, H - r);
    if (side === 'L') bx = r;
    if (side === 'R') bx = W - r;
    if (side === 'T') by = r;
    if (side === 'B') by = H - r;
    var alongY = side === 'L' || side === 'R';
    var best = { x: bx, y: by };
    for (var k = 0; k < 60; k++) {
      var step = Math.ceil(k / 2) * 0.7 * r * (k % 2 ? 1 : -1);
      var px = alongY ? bx : bx + step;
      var py = alongY ? by + step : by;
      if (px < r || px > W - r || py < r || py > H - r) continue;
      if (!overlapsAny(m, s, px, py)) { best = { x: px, y: py }; break; }
    }
    s.x = best.x; s.y = best.y; s.vx = 0; s.vy = 0;
    s.alive = true;
    s.pendingFall = false;
    s.fallTime = null;
  }

  // ---------- 물리 ----------

  function capSpeed(s) {
    var sp = Math.sqrt(s.vx * s.vx + s.vy * s.vy);
    if (sp > C.SPEED_CAP) {
      s.vx = (s.vx / sp) * C.SPEED_CAP;
      s.vy = (s.vy / sp) * C.SPEED_CAP;
    }
  }

  function physicsStep(m) {
    var stones = m.stones;
    var decel = C.DECEL / m.settings.slide;
    var e = m.settings.bounce;
    var i, j, s;
    var ice = iceOf(m); // 시험 증강. 없으면 null 이라 아래 계산이 0fc7e97 판과 같다
    var trialHit = anyHook(m, 'bounce') || anyHook(m, 'collide') || stones.some(function (st) { return st.bounceAdd !== undefined; });

    for (i = 0; i < stones.length; i++) {
      s = stones[i];
      if (!s.alive) continue;
      var sp = Math.sqrt(s.vx * s.vx + s.vy * s.vy);
      if (sp > 0) {
        var dec = decel;
        if (ice && ((ice.top && s.y < H / 2) || (ice.bottom && s.y >= H / 2))) dec = decel * ice.factor;
        var ns = sp - dec * DT - C.DAMP * sp * DT;
        if (ns <= 0) { s.vx = 0; s.vy = 0; }
        else { s.vx *= ns / sp; s.vy *= ns / sp; }
      }
      s.x += s.vx * DT;
      s.y += s.vy * DT;
    }

    for (i = 0; i < stones.length; i++) {
      var a = stones[i];
      if (!a.alive) continue;
      for (j = i + 1; j < stones.length; j++) {
        var b = stones[j];
        if (!b.alive) continue;
        var dx = b.x - a.x;
        var dy = b.y - a.y;
        var minD = a.r + b.r;
        var d2 = dx * dx + dy * dy;
        if (d2 >= minD * minD) continue;
        var d = Math.sqrt(d2);
        var nx = 1, ny = 0;
        if (d > 1e-9) { nx = dx / d; ny = dy / d; }
        var overlap = minD - d;
        var tm = a.mass + b.mass;
        a.x -= nx * overlap * (b.mass / tm);
        a.y -= ny * overlap * (b.mass / tm);
        b.x += nx * overlap * (a.mass / tm);
        b.y += ny * overlap * (a.mass / tm);
        var vrel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        var shot = m.shot;
        var first = !!(shot && !shot.contacted && (a.id === shot.stoneId || b.id === shot.stoneId));
        var eHit = e;
        var pre = null;
        if (trialHit && vrel < 0) {
          eHit = hitBounce(m, a, b, e, first);
          pre = { avx: a.vx, avy: a.vy, bvx: b.vx, bvy: b.vy };
        }
        if (vrel < 0) {
          var jimp = (-(1 + eHit) * vrel) / (1 / a.mass + 1 / b.mass);
          a.vx -= (jimp / a.mass) * nx;
          a.vy -= (jimp / a.mass) * ny;
          b.vx += (jimp / b.mass) * nx;
          b.vy += (jimp / b.mass) * ny;
          if (-vrel > 60) emit(m, { type: 'hit', x: a.x + nx * a.r, y: a.y + ny * a.r, power: Math.min(1, -vrel / C.V_MAX) });
        }
        if (pre) collideHooks(m, a, b, pre, nx, ny, first);
        if (first) {
          shot.contacted = true;
          var me = a.id === shot.stoneId ? a : b;
          var sign = me === a ? 1 : -1;
          var point = { x: me.x + sign * nx * me.r, y: me.y + sign * ny * me.r };
          runHook(m, shot.player, 'contact', point, false);
        }
      }
    }

    var holes = holesOf(m); // 시험 증강 구멍. 없으면 null
    for (i = 0; i < stones.length; i++) {
      s = stones[i];
      if (!s.alive) continue;
      if (!isFinite(s.x) || !isFinite(s.y) || !isFinite(s.vx) || !isFinite(s.vy)) {
        throw new Error('돌 위치가 숫자가 아니다: ' + s.id);
      }
      var gone = s.x < 0 || s.x > W || s.y < 0 || s.y > H;
      if (!gone && holes) {
        for (var hi = 0; hi < holes.length; hi++) {
          var hx = s.x - holes[hi].x, hy = s.y - holes[hi].y;
          if (hx * hx + hy * hy < holes[hi].r * holes[hi].r) { gone = true; break; }
        }
      }
      if (gone) {
        // 판 밖으로 나갔다. 탈락 처리는 모든 돌이 멈춘 뒤에 한다(낙하산이 거기서 걸린다).
        s.alive = false;
        s.pendingFall = true;
        s.fallTime = m.time;
        s.fallX = s.x;
        s.fallY = s.y;
        s.fallVx = s.vx;
        s.fallVy = s.vy;
        s.vx = 0;
        s.vy = 0;
        emit(m, { type: 'out', player: s.owner, stoneId: s.id, x: s.x, y: s.y, vx: s.fallVx, vy: s.fallVy, r: s.r, aug: s.aug });
      }
    }
  }

  function allStopped(m) {
    for (var i = 0; i < m.stones.length; i++) {
      var s = m.stones[i];
      if (!s.alive) continue;
      if (s.vx * s.vx + s.vy * s.vy > C.STOP_SPEED * C.STOP_SPEED) return false;
    }
    return true;
  }

  // 화면 쪽에서 프레임마다 부른다. 물리는 DT 걸음으로만 나아가서 프레임 빠르기와 상관없이 결과가 같다.
  function tick(m, dt) {
    if (m.phase !== 'moving') return;
    m.acc += Math.min(Math.max(dt, 0), 0.1);
    while (m.acc >= DT && m.phase === 'moving') {
      m.acc -= DT;
      stepOnce(m);
    }
  }

  function stepOnce(m) {
    physicsStep(m);
    m.time += DT;
    m.shot.t += DT;
    var stopped = allStopped(m);
    if (!stopped && m.shot.t >= C.MAX_SHOT_TIME) {
      m.shot.forced = true;
      stopped = true;
    }
    if (stopped) {
      m.stones.forEach(function (s) { s.vx = 0; s.vy = 0; });
      resolveShot(m);
    }
  }

  // 시험과 자동 대전용: 돌이 다 멈출 때까지 한 번에 돌린다
  function runUntilStop(m) {
    var limit = Math.ceil(C.MAX_SHOT_TIME / DT) + 10;
    var n = 0;
    while (m.phase === 'moving' && n++ < limit) stepOnce(m);
    if (m.phase === 'moving') throw new Error('돌이 멈추지 않는다');
    return m.lastShot;
  }

  function aliveCount(m, p) {
    var n = 0;
    m.stones.forEach(function (s) { if (s.alive && s.owner === p && !s.clone) n++; });
    return n;
  }

  function resolveShot(m) {
    var shot = m.shot;
    m.version++;
    m.acc = 0; // 프레임 빠르기에 따라 남는 몫을 비워, 멈춘 뒤의 상태가 기기마다 같게 한다

    // 분신(시험 증강): 떨어진 것은 바로 없앤다(탈락으로 세지 않고 낙하산도 안 쓴다). 서 있는 것은 차례가 끝날 때 없앤다
    var hasClone = m.stones.some(function (st) { return st.clone; });
    if (hasClone) m.stones = m.stones.filter(function (st) { return !(st.clone && (st.pendingFall || !st.alive)); });
    function dropClones() {
      if (hasClone) m.stones = m.stones.filter(function (st) { return !st.clone; });
    }

    // 2. 판 밖으로 나간 돌을 나간 순서대로 탈락 처리한다. 낙하산이 남아 있으면 되돌린다.
    var out = m.stones.filter(function (s) { return s.pendingFall; });
    out.sort(function (a, b) { return a.fallTime - b.fallTime || a.id - b.id; });
    out.forEach(function (s) {
      var saved = runHook(m, s.owner, 'fall', s, true).some(Boolean);
      if (saved && s.alive) {
        emit(m, { type: 'saved', player: s.owner, stoneId: s.id, x: s.x, y: s.y });
        return;
      }
      s.pendingFall = false;
      s.alive = false;
      if (m.turnLoss) m.turnLoss[s.owner] = true;
      if (s.owner === shot.player) shot.ownFell++;
      else shot.oppFell++;
      emit(m, { type: 'fall', player: s.owner, stoneId: s.id, x: s.fallX, y: s.fallY });
    });

    m.lastShot = shot;

    // 증강 시험판: 차례와 승패가 없다. 연타는 알림만 보인다.
    if (m.mode === 'sandbox') {
      dropClones();
      runHook(m, shot.player, 'afterShot', null, true);
      m.turnMem[shot.player] = {};
      m.shot = null;
      m.phase = 'aim';
      emit(m, { type: 'turn', player: m.turn });
      return;
    }

    // 3. 승패
    var a0 = aliveCount(m, 0);
    var a1 = aliveCount(m, 1);
    if (a0 === 0 || a1 === 0) {
      m.shot = null;
      dropClones();
      if (a0 === 0 && a1 === 0) {
        m.lastRound = { winner: null, redo: true };
        m.phase = 'roundOver';
        emit(m, { type: 'roundOver', winner: null, redo: true });
        return;
      }
      var w = a0 > 0 ? 0 : 1;
      m.wins[w]++;
      m.lastRound = { winner: w, redo: false };
      if (m.wins[w] >= C.WINS_NEEDED) {
        m.winner = w;
        m.phase = 'matchOver';
        emit(m, { type: 'matchOver', winner: w });
      } else {
        m.phase = 'roundOver';
        emit(m, { type: 'roundOver', winner: w, redo: false });
      }
      return;
    }

    // 4. 연타 같은 afterShot
    var extra = runHook(m, shot.player, 'afterShot', null, true).some(function (r) { return r && r.extraShot; });
    m.shot = null;

    // 5. 차례 넘기기. 차례가 끝났으면 판 중간 고르기를 볼 때다
    if (!extra) {
      dropClones();
      if (m.roundTurns) m.roundTurns[m.turn]++;
      m.turn = 1 - m.turn;
      m.turnMem[m.turn] = {};
    }
    m.phase = 'aim';
    if (!extra && openPick(m, midPickers(m), true)) return;
    emit(m, { type: 'turn', player: m.turn, extra: extra });
  }

  // ---------- 증강 시험판 ----------

  function createSandbox(settings, seed) {
    var m = baseMatch(settings, seed, 'sandbox');
    m.sandboxOn = {};
    AUGMENTS.forEach(function (a) { m.sandboxOn[a.id] = false; });
    sandboxReset(m);
    return m;
  }

  function sandboxSlot(m, id, used) {
    var n = m.settings.stoneCount;
    var want = SANDBOX_STONE[id] !== undefined ? SANDBOX_STONE[id] : 0;
    if (want < n && !used[want]) return want;
    for (var i = 0; i < n; i++) if (!used[i]) return i;
    return null; // 돌보다 돌 증강이 많으면 붙일 자리가 없다
  }

  function sandboxSet(m, id, on) {
    if (m.mode !== 'sandbox' || !BY_ID[id]) return false;
    if (m.phase === 'moving') return false;
    m.sandboxOn[id] = !!on;
    m.owned[0] = [];
    m.toggles[0] = {};
    var used = {};
    AUGMENTS.forEach(function (a) {
      if (!m.sandboxOn[a.id]) return;
      var slot;
      var spot;
      if (a.target === 'stone') {
        slot = sandboxSlot(m, a.id, used);
        if (slot !== null) used[slot] = true;
      }
      if (a.target === 'spot') {
        spot = sandboxSpot(m, a.id);
        if (!spot) return; // 뚫을 자리가 없으면 켜지 않는다
      }
      grantAugment(m, 0, a.id, slot, spot);
    });
    applyStoneAugments(m);
    return true;
  }

  // 증강 시험판의 구멍 자리: 백 돌 앞(판 세로 42%). 막혀 있으면 가까운 빈 자리
  function sandboxSpot(m, id) {
    var want = { x: W / 2, y: H * 0.42 };
    if (spotOk(m, want.x, want.y, id)) return want;
    for (var ring = 1; ring < 12; ring++) {
      for (var k = 0; k < 16; k++) {
        var ang = (k / 16) * Math.PI * 2;
        var x = want.x + Math.cos(ang) * ring * 15;
        var y = want.y + Math.sin(ang) * ring * 15;
        if (spotOk(m, x, y, id)) return { x: x, y: y };
      }
    }
    return null;
  }

  // 다시 놓기: 처음 자리로, 판마다 한 번 효과도 회복
  function sandboxReset(m) {
    m.roundMem = [{}, {}];
    m.turnMem = [{}, {}];
    m.turn = 0;
    m.starter = 0;
    m.shot = null;
    m.acc = 0;
    m.pick = null;
    m.phase = 'aim';
    layoutStones(m);
    emit(m, { type: 'turn', player: 0, roundStart: true });
  }

  // ---------- 내보내기와 되읽기 ----------

  function exportState(m) {
    var copy = {};
    Object.keys(m).forEach(function (k) {
      if (k === 'events') return;
      copy[k] = m[k];
    });
    return JSON.stringify(copy);
  }

  function importState(json) {
    var o = typeof json === 'string' ? JSON.parse(json) : JSON.parse(JSON.stringify(json));
    if (!o || o.v !== 1 || !Array.isArray(o.stones)) throw new Error('되읽을 수 없는 자료다');
    o.events = [];
    return o;
  }

  // ---------- 그 밖에 ----------

  function setFeel(m, values) {
    FEEL_KEYS.forEach(function (k) {
      if (values && values[k] !== undefined) {
        var tmp = {};
        tmp[k] = values[k];
        m.settings[k] = sanitizeSettings(Object.assign({}, m.settings, tmp))[k];
      }
    });
  }

  function emit(m, e) {
    e.t = m.time;
    m.events.push(e);
    if (m.events.length > 300) m.events.splice(0, m.events.length - 300);
  }

  function drainEvents(m) {
    var out = m.events;
    m.events = [];
    return out;
  }

  function augmentStatus(m, p) {
    return m.owned[p].map(function (o) {
      var a = BY_ID[o.id];
      var status = '';
      if (a.hooks && a.hooks.status) status = a.hooks.status(hookCtx(m, p, a.id, true)) || '';
      return {
        id: a.id,
        name: a.name,
        color: a.color,
        mark: a.mark || null,
        stone: o.stone,
        status: status,
        toggle: a.toggle ? { label: a.toggle.label, on: m.toggles[p][a.id] !== false } : null
      };
    });
  }

  return {
    // 게임 판 이름. 공개 주소에 새로 올릴 때마다 바꾼다. 두 기기의 판이 다르면 online.js 가 "새로 고침해 주세요"를 띄운다
    BUILD: '2026-12-08b',
    W: W,
    H: H,
    DT: DT,
    CONST: C,
    AUGMENTS: AUGMENTS,
    BY_ID: BY_ID,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    LIMITS: LIMITS,
    FEEL_KEYS: FEEL_KEYS,
    sanitizeSettings: sanitizeSettings,
    makeRng: makeRng,
    createMatch: createMatch,
    createSandbox: createSandbox,
    sandboxSet: sandboxSet,
    sandboxReset: sandboxReset,
    act: act,
    canReroll: canReroll,
    freeStoneSlots: freeStoneSlots,
    stoneSlotsNow: stoneSlotsNow,
    rerollCandidates: rerollCandidates,
    PICK_WHEN: PICK_WHEN,
    grantAugment: grantAugment,
    spotOk: spotOk,
    holesOf: holesOf,
    tick: tick,
    runUntilStop: runUntilStop,
    aliveCount: aliveCount,
    augmentStatus: augmentStatus,
    setFeel: setFeel,
    drainEvents: drainEvents,
    stoneOf: stoneOf,
    exportState: exportState,
    importState: importState
  };
});
