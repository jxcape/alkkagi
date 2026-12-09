/*
 * 증강 알까기 규칙과 물리. 화면 그리기는 ui.js 에 있고 이 파일은 DOM 을 쓰지 않는다.
 * 브라우저에서는 window.Alkkagi, node 에서는 require('./game.js') 로 쓴다.
 *
 * 좌표: 판은 가로 420, 세로 600 (12/8 4판에서 450 → 600. 휴대폰 세로 화면을 채운다). 0번 사람(흑)이 아래, 1번 사람(백)이 위.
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

  // 판 크기(12/8 5판: 경기마다 고른다). W, H, K 는 "지금 계산 중인 경기"의 판이다.
  // 밖에서 부르는 함수는 모두 첫 인자인 경기로 useDims 를 먼저 부른다(맨 아래 내보내기에서 감싼다)
  var SIZES = {
    normal: { w: 420, h: 600, stones: 5 }, // 4판 그대로
    wide: { w: 500, h: 800, stones: 7 }, // 넓게(기본, 임시 값)
    huge: { w: 600, h: 960, stones: 7 } // 아주 넓게(임시 값)
  };
  var SIZE_NAMES = ['normal', 'wide', 'huge'];
  var W = 420;
  var H = 600;
  var K = 1; // 빠르기·마찰 배수: 판 긴 쪽 / 600. 꽉 친 돌이 혼자 가는 거리가 판 긴 쪽의 0.9 로 같게
  // 예전 판이 저장한 경기(boardSize 칸이 없는 것)는 보통 크기(420×600)로 잇는다
  function sizeOf(m) { return SIZES[(m && m.settings && m.settings.boardSize) || 'normal'] || SIZES.normal; }
  function useDims(m) {
    var z = sizeOf(m);
    W = z.w;
    H = z.h;
    K = z.h / 600;
  }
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
    stoneCount: 7, // 판 크기의 기본 돌 수를 따른다(보통 5, 넓게·아주 넓게 7)
    stoneRadius: 23, // 지름이 보통 판 폭의 1/9쯤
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
  var AIM_KEYS = ['aimMode', 'miss', 'wobble']; // 치는 법: 화면만 쓰므로 한 기기 경기 중에도 바로 바뀐다

  // 증강 시험판에서 돌에 붙는 증강을 붙일 흑 돌 자리(돌 수에 맞춰 줄인다)
  var SANDBOX_STONE = { heavy: 1, feather: 3, rubber: 4, king: 0, crown: 2 };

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
    s.pickWhen = PICK_WHEN.indexOf(src.pickWhen) >= 0 ? src.pickWhen : 'kill';
    // 증강 넘기기: 판마다 새로(기본) / 경기 끝까지
    s.carry = src.carry === 'match' ? 'match' : 'round';
    // 흔들리는 화살표: 없음 / 약 / 중(기본) / 강. 화면(ui.js)이 쓰고, 치는 쪽 기기에서 방향이 정해진다
    s.wobble = WOBBLES.indexOf(src.wobble) >= 0 ? src.wobble : 'mid';
    // 치는 법: 타이밍 막대(기본) / 흔들리는 화살표. 빗나감: 확률로(기본) / 벗어난 만큼. 둘 다 화면이 쓴다
    s.aimMode = src.aimMode === 'wobble' ? 'wobble' : 'bar';
    s.miss = src.miss === 'scale' ? 'scale' : 'chance';
    // 선물: 바로 받기(기본) / 세 장에서 고르기 / 없음
    s.gift = GIFT_MODES.indexOf(src.gift) >= 0 ? src.gift : 'instant';
    // 긴 판: 살얼음(기본) / 없음. 임시 값(plan.md 4판)
    s.longRound = src.longRound === 'off' ? 'off' : 'thin';
    // 판 크기: 보통 / 넓게(기본) / 아주 넓게. 돌 수를 안 정했으면 그 크기의 기본 돌 수
    s.boardSize = SIZE_NAMES.indexOf(src.boardSize) >= 0 ? src.boardSize : 'wide';
    if (src.stoneCount === undefined || src.stoneCount === null || src.stoneCount === '') s.stoneCount = SIZES[s.boardSize].stones;
    // 판 방향(화면만 쓴다): 자동(가로가 긴 화면이면 눕힌다) / 세로
    s.orient = src.orient === 'portrait' ? 'portrait' : 'auto';
    // 새 증강(5판 뒷부분: 주사위·앙갚음·판돈·지원군·울타리)과 같은 축 덤: 넣기(기본) / 빼기
    s.newAugs = src.newAugs === 'off' ? 'off' : 'on';
    // 6판 맵 요소: 넣기(기본) / 빼기. 맵: 크리스마스(기본) / 바다 / 숲. 빼기면 맵은 크리스마스뿐
    s.mapEls = src.mapEls === 'off' ? 'off' : 'on';
    s.map = MAPS.indexOf(src.map) >= 0 && s.mapEls === 'on' ? src.map : 'xmas';
    // 7판 프리즘: 넣기(기본, 은·금·프리즘 1/3씩) / 빼기(은 60 : 금 40). 선물 흩어 놓기: 맵 요소를 넣으면 켠다(off 는 시험용)
    s.prism = src.prism === 'off' ? 'off' : 'on';
    s.scatter = src.scatter === 'off' ? 'off' : 'on';
    // 증강 묶음: 전부(기본, 열다섯) / 견본 다섯. 예전 설정의 trial 칸은 이제 쓰지 않는다
    s.pool = src.pool === 'sample' ? 'sample' : 'all';
    return s;
  }
  var PICK_WHEN = ['kill', 'every3', 'every2', 'loss', 'start'];
  var WOBBLES = ['none', 'low', 'mid', 'high'];
  var WOBBLE_DEG = { none: 0, low: 5, mid: 10, high: 16 }; // 꽉 당겼을 때 좌우로 흔들리는 각도
  var WOBBLE_PERIOD = 1.0; // 한 번 왔다 갔다 하는 데 걸리는 초
  var SILVER_RATE = 0.6; // 고르기가 열릴 때 은이 나올 비율(나머지 금). 프리즘을 넣으면 은·금·프리즘 1/3씩
  // 예전 판이 저장한 경기(prism 칸 없음)는 "빼기"로 잇는다
  function prismOn(m) { return !!m.settings && m.settings.prism === 'on'; }
  function rollGrade(m) {
    var r = rand(m);
    if (!prismOn(m)) return r < SILVER_RATE ? 'silver' : 'gold';
    return r < 1 / 3 ? 'silver' : r < 2 / 3 ? 'gold' : 'prism';
  }

  // 당기는 동안의 흔들림(라디안). 세기 k(0~1)가 클수록 크게, 침착을 가졌으면 줄어든다. t 는 당기기 시작한 뒤 초
  function wobbleAngle(m, p, k, t) {
    if (aimModeOf(m) === 'bar') return 0; // 타이밍 막대에서는 당기는 동안 흔들리지 않는다
    var deg = WOBBLE_DEG[m.settings.wobble || 'mid'] || 0;
    if (!deg) return 0;
    var mul = 1;
    m.owned[p].forEach(function (o) { var a = BY_ID[o.id]; if (a && a.aim && a.aim.wobble) mul *= a.aim.wobble; });
    if (synergy(m, p, 'attack')) mul *= SYN.attackWobble;
    if (newOn(m) && owns(m, p, 'bet') && m.toggles[p].bet === true) mul *= BY_ID.bet.value.wobble;
    if (stungNow(m, p)) mul *= BY_ID.hive.value.wobble;
    var amp = (deg * Math.PI / 180) * Math.pow(Math.max(0, Math.min(1, k)), 1.5) * mul;
    return amp * Math.sin((2 * Math.PI * t) / WOBBLE_PERIOD);
  }

  // ---------- 치는 법 "타이밍 막대" ----------
  // 당겨 놓으면 조준이 잡히고, 치기 단추(또는 스페이스)를 누르는 동안 표시가 막대 위를 오간다. 떼는 자리로 판정한다.
  // 판정은 치는 기기의 화면에서 끝내고 flick 에는 최종 방향만 담는다. 그래서 아래 함수들은 경기 상태를 바꾸지 않고,
  // 틀어짐 굴림의 난수도 밖에서 받는다(경기 씨앗 난수를 쓰면 두 기기 상태가 어긋난다)
  var AIM_MODES = ['bar', 'wobble'];
  var GIFT_MODES = ['instant', 'pick', 'off'];
  // 살얼음: 한 판에서 친 횟수가 start 에 닿으면 판 전체가 미끄러워지기 시작해 every 샷마다 한 단계씩 더 미끄러워진다.
  // 단계마다 마찰과 속도에 비례한 줄어듦을 같이 mul 로 나눠, 같은 힘에 가는 거리가 mul 배가 된다. limit 샷이면 판이 끝난다
  // 시작 값 24샷·4샷마다에서 시험으로 고쳤다: 아무렇게나 치는 판의 16%에 걸려서 36샷·3샷마다로(2.4%, 만근추끼리 가장 긴 판 49샷)
  var THIN = { every: 3, mul: 1.5, maxLevel: 12 }; // 시작 샷 수와 한도는 판 크기마다(THIN_BY)
  // ---------- 5판 뒷부분: 새 증강과 같은 축 덤 ----------
  // 예전 판이 저장한 경기(newAugs 칸 없음)는 "빼기"로 잇는다
  function newOn(m) { return !!m.settings && m.settings.newAugs === 'on'; }
  function owns(m, p, id) {
    var l = m.owned[p];
    for (var i = 0; i < l.length; i++) if (l[i].id === id) return true;
    return false;
  }
  // 같은 축 덤(임시 값, plan.md 5판 뒷부분): 가진 증강 가운데 같은 축이 두 장이면 켜진다(등급은 안 따진다)
  var SYN = { attackZone: 1.4, attackWobble: 0.7, cut: 1.5 }; // 공격: 가운데 칸 ×1.4(화살표는 흔들림 ×0.7). 판: 상대 쪽 가장자리를 돌 반지름의 1.5배만큼 깎는다
  var AXES = ['attack', 'survive', 'board', 'gamble'];
  function axisCounts(m, p) {
    var c = { attack: 0, survive: 0, board: 0, gamble: 0 };
    m.owned[p].forEach(function (o) { var a = BY_ID[o.id]; if (a && c[a.axis] !== undefined) c[a.axis]++; });
    return c;
  }
  function synergy(m, p, axis) { return newOn(m) && axisCounts(m, p)[axis] >= 2; }
  // 가진 증강이 바뀔 때마다 부른다. 새로 켜진 덤은 알린다
  var quietSyn = false; // 시험판이 증강을 모두 다시 줄 때는 중간에 알리지 않는다
  function checkSynergy(m) {
    if (!newOn(m) || quietSyn) return;
    if (!m.synergyOn) m.synergyOn = [[], []];
    for (var p = 0; p < 2; p++) {
      var c = axisCounts(m, p);
      var now = AXES.filter(function (ax) { return c[ax] >= 2; });
      var before = m.synergyOn[p];
      now.forEach(function (ax) { if (before.indexOf(ax) < 0) emit(m, { type: 'synergy', player: p, axis: ax, on: true }); });
      before.forEach(function (ax) { if (now.indexOf(ax) < 0) emit(m, { type: 'synergy', player: p, axis: ax, on: false }); });
      m.synergyOn[p] = now;
    }
  }
  // 이번 차례의 힘 배수(주사위 × 앙갚음)
  function powerMul(m, p) {
    var mul = 1;
    if (m.dice && m.dice.player === p && owns(m, p, 'dice')) mul *= m.dice.mul;
    var rv = (m.revenge && m.revenge[p]) || 0;
    if (rv && owns(m, p, 'revenge')) mul *= Math.pow(BY_ID.revenge.value.mul, rv);
    return mul;
  }
  // 차례가 시작될 때(판 시작, 차례가 넘어간 뒤, 판 중간 고르기가 끝난 뒤). 주사위를 가졌으면 굴린다
  function turnStart(m) {
    var p = m.turn;
    if (newOn(m) && owns(m, p, 'dice')) {
      var face = 1 + Math.floor(rand(m) * 6);
      m.dice = { player: p, face: face, mul: BY_ID.dice.value.mul[face - 1] };
      emit(m, { type: 'dice', player: p, face: face, mul: m.dice.mul });
    } else if (m.dice) {
      m.dice = null;
    }
  }
  // 울타리: 가졌고 이번 판에 아직 안 부서졌나
  function fenceUp(m, p) {
    if (!newOn(m) || !owns(m, p, 'fence')) return false;
    var mem = m.roundMem[p].fence;
    return !mem || (mem.hits || 0) < BY_ID.fence.value.hits;
  }
  // 판 덤으로 깎인 가장자리(돌 반지름 배수가 아닌 판 단위). 흑 쪽(아래)·백 쪽(위)
  function edgeCut(m, side) {
    // side 0: 흑 쪽 가장자리(아래)는 백이 판 덤을 가지면 깎인다. 그 쪽에 울타리가 서 있으면 깎이지 않는다
    var other = 1 - side;
    if (!synergy(m, other, 'board') || fenceUp(m, side)) return 0;
    return SYN.cut * m.settings.stoneRadius;
  }
  // 지원군: 내 쪽 절반에 돌 하나를 더 놓는다
  function addReinforce(m, p, spot) {
    var maxId = -1, maxIdx = -1;
    m.stones.forEach(function (st) {
      if (st.id > maxId) maxId = st.id;
      if (st.owner === p && st.idx > maxIdx) maxIdx = st.idx;
    });
    var r = m.settings.stoneRadius;
    var s = { id: maxId + 1, owner: p, idx: Math.max(maxIdx + 1, m.settings.stoneCount), x: spot.x, y: spot.y, vx: 0, vy: 0, r: r, mass: 1, flick: 1, aug: null, alive: true, pendingFall: false, fallTime: null, fallX: null, fallY: null, extra: true };
    m.stones.push(s);
    emit(m, { type: 'reinforce', player: p, x: spot.x, y: spot.y, stoneId: s.id });
    return s;
  }
  // 판돈: 건 샷이 끝났다. 킬하면 증강 둘, 못 하면 하나 잃는다(판돈 말고 다른 것부터)
  function settleBet(m, shot) {
    var p = shot.player;
    m.toggles[p].bet = false;
    if (shot.oppFell > 0) {
      if (!m.bonusPicks) m.bonusPicks = [0, 0];
      var n = pickWhenOf(m) === 'kill' ? 1 : 2; // 킬하면 고르기의 하나와 합쳐 둘
      m.bonusPicks[p] += n;
      emit(m, { type: 'betWon', player: p, picks: 2 });
      return;
    }
    var list = m.owned[p];
    var cand = [];
    list.forEach(function (o, i) { if (o.id !== 'bet') cand.push(i); });
    if (!cand.length) list.forEach(function (o, i) { if (o.id === 'bet') cand.push(i); });
    if (!cand.length) return;
    var idx = cand[Math.floor(rand(m) * cand.length)];
    var lost = list.splice(idx, 1)[0];
    delete m.toggles[p][lost.id];
    applyStoneAugments(m);
    emit(m, { type: 'betLost', player: p, id: lost.id });
    checkSynergy(m);
  }

  // ---------- 12/9 6판: 맵 셋(크리스마스, 바다, 숲) ----------
  // 맵마다 기본을 하나 깎고(바다는 물 저항, 숲은 나무), 맵 증강은 깎인 것을 뚫거나 이용한다(임시 원리, plan.md "6판").
  // 설정 "맵 요소: 빼기"면 맵은 크리스마스뿐이고 아래가 모두 꺼져 h 와 같은 규칙이다. 예전 판이 저장한 경기(칸 없음)도 "빼기"로 잇는다
  var MAPS = ['xmas', 'sea', 'forest'];
  function mapOn(m) { return !!m.settings && m.settings.mapEls === 'on'; }
  function mapOf(m) { return mapOn(m) ? m.settings.map || 'xmas' : 'xmas'; }
  // 그 증강이 이 경기의 묶음에 드나: 빼기면 6판 새 카드만 빠진다. 넣기면 맵이 붙은 카드는 그 맵에서만
  function mapFits(m, a) {
    if (!mapOn(m)) return !a.mapSet;
    return !a.map || a.map === mapOf(m);
  }
  function augName(m, id) {
    var a = BY_ID[id];
    if (!a) return id;
    if (mapOn(m) && a.mapNames && a.mapNames[mapOf(m)]) return a.mapNames[mapOf(m)];
    return mapOn(m) && a.mapName ? a.mapName : a.name;
  }
  function augText(m, id, key) { var a = BY_ID[id]; if (!a) return ''; var k = 'map' + key.charAt(0).toUpperCase() + key.slice(1); return mapOn(m) && a[k] ? a[k] : a[key]; }
  // 바다: 물이라 잘 안 나간다. 마찰과 속도에 비례한 줄어듦에 drag 를 곱하면 같은 힘에 가는 거리가 1/drag 배다.
  // 꽉 친 돌이 혼자 가는 거리가 판 세로의 0.9 → 0.6(1/1.5). 맞은 돌도 같다(임시 값)
  var SEA = { drag: 1.5 };
  // 숲: 판마다 나무가 가운데 띠에 두 사람에게 대칭(판 가운데를 두고 맞은편)으로 선다. 자리는 판마다 씨앗 난수. 닿으면 보통 벽처럼 튕긴다
  var TREE = { r: 1.0, count: { normal: 2, wide: 4, huge: 6 }, band: [0.3, 0.45], gap: 4.6 }; // r·gap: 돌 반지름 배(나무끼리 가운데 사이가 gap 넘게: 돌 하나가 지나간다)
  // 판 중간에 솟는 튕기는 벽: 차례가 every 번 넘어갈 때마다 가운데 띠(band)의 빈 자리에 하나. 한 차례 전에 그 자리에 예고 표시
  var WALL = { every: 4, max: { normal: 2, wide: 3, huge: 4 }, len: 6, thick: 0.3, hits: 3, band: [0.25, 0.75] }; // len: 돌 반지름 배(지름 세 배), thick: 반 두께(돌 반지름 배)
  var WALL_ANGS = [0, Math.PI / 2, Math.PI / 4, (3 * Math.PI) / 4]; // 가로, 세로, 빗금 둘
  var HIT_MIN = 40; // 이보다 세게(판 단위/초, 판 크기 배수) 맞아야 한 번 맞은 것으로 센다
  function sizeName(m) { return (m.settings && m.settings.boardSize) || 'normal'; }

  // 점 (px,py)와 선분 (ax,ay)-(bx,by) 사이의 가장 가까운 점
  function closestOnSeg(px, py, ax, ay, bx, by) {
    var vx = bx - ax, vy = by - ay;
    var l2 = vx * vx + vy * vy;
    var t = l2 > 0 ? ((px - ax) * vx + (py - ay) * vy) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return { x: ax + vx * t, y: ay + vy * t };
  }
  function segOf(x, y, ang, half) { var c = Math.cos(ang), s = Math.sin(ang); return { ax: x - c * half, ay: y - s * half, bx: x + c * half, by: y + s * half }; }
  // 판에 놓인 것(원, 선분, 네모)의 겉면까지 거리. 안이면 0 이하
  function itemDist(it, x, y) {
    if (it.seg) {
      var q = closestOnSeg(x, y, it.seg.ax, it.seg.ay, it.seg.bx, it.seg.by);
      return Math.hypot(x - q.x, y - q.y) - it.thick;
    }
    if (it.hw) {
      var dx = Math.max(Math.abs(x - it.x) - it.hw, 0), dy = Math.max(Math.abs(y - it.y) - it.hh, 0);
      return Math.hypot(dx, dy);
    }
    return Math.hypot(x - it.x, y - it.y) - it.r;
  }
  // 판 밖으로 안 나가나(가장자리에서 pad 만큼 안)
  function itemInside(it, pad) {
    var bx0, bx1, by0, by1;
    if (it.seg) {
      bx0 = Math.min(it.seg.ax, it.seg.bx) - it.thick; bx1 = Math.max(it.seg.ax, it.seg.bx) + it.thick;
      by0 = Math.min(it.seg.ay, it.seg.by) - it.thick; by1 = Math.max(it.seg.ay, it.seg.by) + it.thick;
    } else if (it.hw) {
      bx0 = it.x - it.hw; bx1 = it.x + it.hw; by0 = it.y - it.hh; by1 = it.y + it.hh;
    } else {
      bx0 = it.x - it.r; bx1 = it.x + it.r; by0 = it.y - it.r; by1 = it.y + it.r;
    }
    return bx0 >= pad && bx1 <= W - pad && by0 >= pad && by1 <= H - pad;
  }
  // 두 물건이 떨어져 있나(겉면 사이 gap 넘게). 선분과 네모는 가운데를 지나는 원으로 어림한다
  function itemsApart(a, b, gap) {
    return itemDist(a, b.x, b.y) >= b.r + gap && itemDist(b, a.x, a.y) >= a.r + gap;
  }

  // 판마다 나무를 세운다(숲). 맵 요소를 넣은 경기에서 판이 시작될 때 부른다
  function layoutMap(m) {
    if (!mapOn(m)) return;
    m.walls = [];
    m.wallPlan = null;
    m.wallTurns = 0;
    m.wallSeq = m.wallSeq || 0;
    m.stung = [false, false];
    m.trees = [];
    if (mapOf(m) !== 'forest') return;
    var R = m.settings.stoneRadius;
    var tr = TREE.r * R;
    var pairs = (TREE.count[sizeName(m)] || 4) / 2;
    for (var i = 0; i < pairs; i++) {
      for (var t = 0; t < 40; t++) {
        var x = W * (0.12 + rand(m) * 0.76);
        var y = H * (TREE.band[0] + rand(m) * (TREE.band[1] - TREE.band[0]));
        var a = { x: x, y: y, r: tr }, b = { x: W - x, y: H - y, r: tr };
        if (Math.hypot(a.x - b.x, a.y - b.y) < TREE.gap * R) continue;
        if (!treeFree(m, a) || !treeFree(m, b)) continue;
        m.trees.push(a, b);
        break;
      }
    }
  }
  function treeFree(m, t) {
    var R = m.settings.stoneRadius;
    for (var i = 0; i < m.stones.length; i++) {
      var st = m.stones[i];
      if (st.alive && Math.hypot(st.x - t.x, st.y - t.y) < st.r + t.r + 8) return false;
    }
    for (var j = 0; j < m.trees.length; j++) if (Math.hypot(m.trees[j].x - t.x, m.trees[j].y - t.y) < TREE.gap * R) return false;
    var items = spotItems(m) || [];
    for (var k = 0; k < items.length; k++) if (!itemsApart(items[k], t, 6)) return false;
    return true;
  }

  // 솟는 벽 자리가 비었나: 돌, 놓인 증강, 선물, 나무, 다른 벽과 안 겹친다
  function wallFree(m, w) {
    if (!itemInside(w, 4)) return false;
    var i;
    for (i = 0; i < m.stones.length; i++) {
      var st = m.stones[i];
      if (st.alive && itemDist(w, st.x, st.y) < st.r + 8) return false;
    }
    var items = spotItems(m) || [];
    for (i = 0; i < items.length; i++) if (!itemsApart(items[i], w, 6)) return false;
    var gr = giftRadius(m);
    for (i = 0; i < (m.gifts || []).length; i++) if (itemDist(w, m.gifts[i].x, m.gifts[i].y) < gr + 6) return false;
    for (i = 0; i < (m.trees || []).length; i++) if (itemDist(w, m.trees[i].x, m.trees[i].y) < m.trees[i].r + 2 * m.settings.stoneRadius) return false;
    for (i = 0; i < (m.walls || []).length; i++) {
      var o = m.walls[i];
      // 선분끼리: 새 벽 위 다섯 점에서 다른 벽까지
      for (var k = 0; k <= 4; k++) {
        var px = w.seg.ax + (w.seg.bx - w.seg.ax) * k / 4, py = w.seg.ay + (w.seg.by - w.seg.ay) * k / 4;
        if (itemDist(o, px, py) < w.thick + 2 * m.settings.stoneRadius) return false;
      }
    }
    return true;
  }
  function makeWall(m, x, y, angIdx) {
    var R = m.settings.stoneRadius;
    var ang = WALL_ANGS[angIdx];
    return { x: x, y: y, ang: angIdx, r: (WALL.len / 2) * R, thick: WALL.thick * R, seg: segOf(x, y, ang, (WALL.len / 2) * R), hits: 0 };
  }
  function wallSpot(m) {
    for (var t = 0; t < 30; t++) {
      var x = W * (0.15 + rand(m) * 0.7);
      var y = H * (WALL.band[0] + rand(m) * (WALL.band[1] - WALL.band[0]));
      var w = makeWall(m, x, y, Math.floor(rand(m) * 4));
      if (wallFree(m, w)) return w;
    }
    return null;
  }
  // 차례가 넘어갈 때마다 부른다(경기에서만). every 번째 한 차례 전에 자리를 정해 예고하고, every 번째에 솟는다
  function tickWalls(m) {
    if (!mapOn(m) || m.mode !== 'match' || !m.walls) return;
    m.wallTurns++;
    var max = WALL.max[sizeName(m)] || 3;
    if (m.walls.length >= max) { m.wallPlan = null; return; }
    var phase = m.wallTurns % WALL.every;
    if (phase === WALL.every - 1) {
      var plan = wallSpot(m);
      m.wallPlan = plan ? { x: plan.x, y: plan.y, ang: plan.ang } : null;
    } else if (phase === 0) {
      var w = m.wallPlan ? makeWall(m, m.wallPlan.x, m.wallPlan.y, m.wallPlan.ang) : null;
      if (!w || !wallFree(m, w)) w = wallSpot(m); // 예고한 자리가 막혔으면 다른 빈 자리
      m.wallPlan = null;
      if (!w) return;
      w.id = ++m.wallSeq;
      m.walls.push(w);
      emit(m, { type: 'wallUp', x: w.x, y: w.y, ang: w.ang, wallId: w.id });
    }
  }
  // 벌집에 쏘인 사람: 다음 차례 막대가 어렵다
  function stungNow(m, p) { return mapOn(m) && !!m.stung && !!m.stung[p]; }
  // 바다의 물 저항 배수(돌 하나). 뗏목 위나 물수제비로 친 돌은 1
  function waterDrag(m, s, rafts, skipId) {
    if (s.id === skipId) return 1;
    if (rafts) for (var i = 0; i < rafts.length; i++) if (itemDist(rafts[i], s.x, s.y) <= 0) return 1;
    return SEA.drag;
  }
  // 고정된 원(나무, 벌집)에 튕긴다. 닿았으면 들어온 빠르기(법선 쪽), 안 닿았으면 -1
  function bounceCircle(s, cx, cy, R, e) {
    var qx = s.x - cx, qy = s.y - cy;
    var qd = Math.sqrt(qx * qx + qy * qy);
    var qmin = s.r + R;
    if (qd >= qmin) return -1;
    var nx = qd > 1e-9 ? qx / qd : 0, ny = qd > 1e-9 ? qy / qd : -1;
    s.x = cx + nx * qmin;
    s.y = cy + ny * qmin;
    var vn = s.vx * nx + s.vy * ny;
    if (vn >= 0) return 0;
    s.vx -= (1 + e) * vn * nx;
    s.vy -= (1 + e) * vn * ny;
    return -vn;
  }
  // 선분(솟는 벽, 덩굴)에 닿았나. catchIt 이면 튕기지 않고 세운다
  function bounceSeg(s, it, e, catchIt) {
    var q = closestOnSeg(s.x, s.y, it.seg.ax, it.seg.ay, it.seg.bx, it.seg.by);
    var qx = s.x - q.x, qy = s.y - q.y;
    var qd = Math.sqrt(qx * qx + qy * qy);
    var qmin = s.r + it.thick;
    if (qd >= qmin) return -1;
    var nx, ny;
    if (qd > 1e-9) { nx = qx / qd; ny = qy / qd; }
    else {
      // 돌 가운데가 선 위에 있다: 선에 수직인 쪽 가운데 들어온 쪽으로 밀어낸다
      var lx = it.seg.bx - it.seg.ax, ly = it.seg.by - it.seg.ay, ll = Math.sqrt(lx * lx + ly * ly) || 1;
      nx = -ly / ll; ny = lx / ll;
      if (s.vx * nx + s.vy * ny > 0) { nx = -nx; ny = -ny; }
    }
    var vn = s.vx * nx + s.vy * ny;
    s.x = q.x + nx * qmin;
    s.y = q.y + ny * qmin;
    if (vn >= 0) return 0;
    if (catchIt) { s.vx = 0; s.vy = 0; }
    else {
      s.vx -= (1 + e) * vn * nx;
      s.vy -= (1 + e) * vn * ny;
    }
    return -vn;
  }
  function portalKey(it) { return it.kind + ':' + Math.round(it.x) + ',' + Math.round(it.y); }
  // 맵 요소의 물리(돌끼리 부딪힌 뒤, 맵 요소를 넣은 경기에서만): 나무, 벌집, 솟는 벽, 덩굴, 굴뚝, 소용돌이
  function mapPhysics(m) {
    var stones = m.stones;
    var shot = m.shot;
    var e = m.settings.bounce;
    var i, j, s, hitV;
    var sledEnd = function (st) { if (shot && shot.sled && st.id === shot.stoneId) shot.sled = false; };
    var trees = m.trees || [];
    if (!m.stung) m.stung = [false, false];
    var hives = spotItems(m, 'hive');
    var vines = spotItems(m, 'vine');
    var walls = m.walls || [];
    for (i = 0; i < stones.length; i++) {
      s = stones[i];
      if (!s.alive) continue;
      var lumberBy = lumberOwner(m);
      for (j = 0; j < trees.length; j++) {
        if (lumberBy >= 0 && shot && s.id === shot.stoneId && Math.hypot(s.x - trees[j].x, s.y - trees[j].y) < s.r + trees[j].r && uproot(m, s, j)) {
          sledEnd(s);
          j--;
          continue;
        }
        hitV = bounceCircle(s, trees[j].x, trees[j].y, trees[j].r, e);
        if (hitV >= 0) sledEnd(s);
        if (hitV > HIT_MIN * K) emit(m, { type: 'tree', x: trees[j].x, y: trees[j].y, power: Math.min(1, hitV / (C.V_MAX * K)) });
      }
      if (hives) {
        for (j = 0; j < hives.length; j++) {
          hitV = bounceCircle(s, hives[j].x, hives[j].y, hives[j].r, e);
          if (hitV >= 0) sledEnd(s);
          if (hitV > 0 && !m.stung[s.owner]) {
            m.stung[s.owner] = true;
            emit(m, { type: 'sting', player: s.owner, x: hives[j].x, y: hives[j].y, stoneId: s.id });
          }
        }
      }
      for (j = walls.length - 1; j >= 0; j--) {
        var w = walls[j];
        hitV = bounceSeg(s, w, 1, false); // 들어온 빠르기 그대로 튕겨 나온다
        if (hitV >= 0) sledEnd(s);
        if (hitV > HIT_MIN * K) {
          w.hits++;
          var broken = w.hits >= WALL.hits;
          emit(m, { type: 'wallHit', x: s.x, y: s.y, wallId: w.id, hits: w.hits, broken: broken, wx: w.x, wy: w.y, ang: w.ang });
          if (broken) walls.splice(j, 1);
        }
      }
      if (vines) {
        for (j = 0; j < vines.length; j++) {
          var vn = vines[j];
          if (vn.entry.used) continue;
          hitV = bounceSeg(s, vn, 0, true); // 감겨 선다
          if (hitV >= 0) sledEnd(s);
          if (hitV > HIT_MIN * K) {
            vn.entry.hits = (vn.entry.hits || 0) + 1;
            var cut = vn.entry.hits >= BY_ID.vine.value.hits;
            if (cut) vn.entry.used = true;
            emit(m, { type: 'vine', x: s.x, y: s.y, hits: vn.entry.hits, broken: cut, player: vn.owner });
          }
        }
      }
    }
    // 굴뚝과 소용돌이: 움직이는 돌의 가운데가 들어가면 옮긴다. 나온 돌은 그 자리를 벗어날 때까지 다시 안 들어간다
    var chims = spotItems(m, 'chimney');
    var whirls = spotItems(m, 'whirl');
    if (!chims && !whirls) return;
    var portals = (chims || []).concat(whirls || []);
    for (i = 0; i < stones.length; i++) {
      s = stones[i];
      if (!s.alive) continue;
      if (s.portal) {
        var lock = null;
        for (j = 0; j < portals.length; j++) if (portalKey(portals[j]) === s.portal) { lock = portals[j]; break; }
        if (!lock || Math.hypot(s.x - lock.x, s.y - lock.y) > lock.r + s.r) delete s.portal;
      }
      var sp = Math.sqrt(s.vx * s.vx + s.vy * s.vy);
      if (sp <= C.STOP_SPEED) continue;
      for (j = 0; j < portals.length; j++) {
        var pt = portals[j];
        if (s.portal === portalKey(pt)) continue;
        if (Math.hypot(s.x - pt.x, s.y - pt.y) >= pt.r) continue;
        var out = pt.kind === 'chimney' ? partnerOf(chims, pt) : pt;
        if (!out || blockedAt(m, s, out.x, out.y)) continue; // 나오는 자리를 돌이 막고 있으면 안 받는다(그냥 지나간다)
        var fromX = s.x, fromY = s.y;
        s.x = out.x;
        s.y = out.y;
        if (pt.kind === 'whirl') {
          var ang = rand(m) * Math.PI * 2;
          s.vx = Math.cos(ang) * sp;
          s.vy = Math.sin(ang) * sp;
        }
        s.portal = portalKey(out);
        emit(m, { type: pt.kind === 'chimney' ? 'chimney' : 'whirl', x: fromX, y: fromY, tx: out.x, ty: out.y, stoneId: s.id, owner: s.owner });
        break;
      }
    }
  }
  function partnerOf(chims, it) {
    for (var i = 0; i < chims.length; i++) if (chims[i].entry === it.entry && chims[i].pair !== it.pair) return chims[i];
    return null;
  }
  function blockedAt(m, s, x, y) {
    for (var i = 0; i < m.stones.length; i++) {
      var o = m.stones[i];
      if (o !== s && o.alive && Math.hypot(o.x - x, o.y - y) < o.r + s.r) return true;
    }
    return false;
  }

  // ---------- 12/9 7판: 프리즘 여섯(임시 묶음, plan.md 7판) ----------
  // 모두 판(round) 하나에만 걸린다. 경기 상태 칸: m.sudden(끝장), m.shark(상어), m.quake(큰 흔들림), m.logs(굴러가는 나무)
  var DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // 판 좌표: 위, 오른쪽, 아래, 왼쪽
  function roundOnlyClear(m) {
    if (!prismOn(m)) return;
    var removed = false;
    for (var q = 0; q < 2; q++) {
      var before = m.owned[q].length;
      m.owned[q] = m.owned[q].filter(function (o) { return !BY_ID[o.id] || !BY_ID[o.id].roundOnly; });
      if (m.owned[q].length !== before) removed = true;
    }
    m.sudden = null;
    m.shark = null;
    m.quake = null;
    m.logs = [];
    if (removed) checkSynergy(m);
  }
  // 고른 순간 판에 일이 생기는 것(끝장, 상어, 큰 흔들림, 산타 자루)
  function prismGrant(m, p, id, entry) {
    if (!prismOn(m)) return;
    if (id === 'sudden' && !m.sudden) {
      m.sudden = { by: p };
      emit(m, { type: 'sudden', player: p });
    } else if (id === 'shark' && !m.shark) {
      m.shark = { turns: 0, mark: null, by: p };
      emit(m, { type: 'sharkCome', player: p });
    } else if (id === 'quake') {
      m.quake = { dir: entry.dir, by: p };
      emit(m, { type: 'quakeWarn', player: p, dir: entry.dir });
    } else if (id === 'sack') {
      dropSack(m, p);
    }
  }
  // 68 산타 자루: 빈 자리에 금 선물 다섯(하나는 석탄). 씨앗 난수라 두 기기에서 같다
  function dropSack(m, p) {
    var v = BY_ID.sack.value;
    if (!m.gifts) m.gifts = [];
    if (!m.giftWait) m.giftWait = [];
    if (m.giftSeq === undefined) m.giftSeq = 0;
    var coal = Math.floor(rand(m) * v.count);
    var placed = [];
    var gr = giftRadius(m);
    for (var k = 0; k < v.count; k++) {
      for (var t = 0; t < 40; t++) {
        var x = gr + 10 + rand(m) * (W - 2 * (gr + 10));
        var y = H * (v.band[0] + rand(m) * (v.band[1] - v.band[0]));
        if (!giftFree(m, x, y)) continue;
        var g = { id: ++m.giftSeq, x: x, y: y, sack: true };
        if (k === coal) g.coal = true;
        m.gifts.push(g);
        placed.push({ x: x, y: y });
        break;
      }
    }
    emit(m, { type: 'sack', player: p, spots: placed });
  }
  // 자루 선물을 열었다: 금 증강 하나, 석탄이면 가진 증강 하나를 잃는다
  function openSack(m, g, s) {
    var p = s.owner;
    if (g.coal) {
      var list = m.owned[p];
      var lost = null;
      if (list.length) {
        var idx = Math.floor(rand(m) * list.length);
        lost = list.splice(idx, 1)[0].id;
        delete m.toggles[p][lost];
        applyStoneAugments(m);
      }
      checkSynergy(m);
      emit(m, { type: 'coal', x: g.x, y: g.y, player: p, id: lost, stoneId: s.id });
      return;
    }
    var slotFree = freeStoneSlots(m, p).indexOf(s.idx) >= 0;
    var c = poolFor(m, p).filter(function (id) {
      var a = BY_ID[id];
      return a.grade === 'gold' && a.target !== 'spot' && a.target !== 'dir' && (a.target !== 'stone' || slotFree);
    });
    var id = null;
    if (c.length) {
      id = c[Math.floor(rand(m) * c.length)];
      var a = BY_ID[id];
      m.owned[p].push({ id: id, stone: a.target === 'stone' ? s.idx : null });
      if (a.toggle) m.toggles[p][id] = !!a.toggle.default;
      applyStoneAugments(m);
    }
    checkSynergy(m);
    emit(m, { type: 'gift', x: g.x, y: g.y, player: p, id: id, stoneId: s.id, giftId: g.id, mode: 'sack' });
  }
  // 70 상어: 차례가 every 번 넘어갈 때마다 가장자리에 가장 가까운 돌 하나를 문다. 한 차례 전에 표시
  function tickShark(m) {
    if (!prismOn(m) || !m.shark) return null;
    var every = BY_ID.shark.value.every;
    m.shark.turns++;
    var ph = m.shark.turns % every;
    if (ph === every - 1) {
      var best = [], bd = Infinity;
      m.stones.forEach(function (st) {
        if (!st.alive || st.clone) return;
        var d = Math.min(st.x, W - st.x, st.y, H - st.y);
        if (d < bd - 1e-6) { bd = d; best = [st]; } else if (Math.abs(d - bd) <= 1e-6) best.push(st);
      });
      if (!best.length) { m.shark.mark = null; return null; }
      var tgt = best.length > 1 ? best[Math.floor(rand(m) * best.length)] : best[0];
      m.shark.mark = tgt.id;
      emit(m, { type: 'sharkMark', stoneId: tgt.id, player: tgt.owner, x: tgt.x, y: tgt.y });
      return null;
    }
    if (ph === 0 && m.shark.mark !== null) {
      var s = stoneById(m, m.shark.mark);
      m.shark.mark = null;
      if (!s || !s.alive) return null; // 표시한 돌이 그사이 빠졌으면 이번에는 안 문다
      dropStone(m, s);
      emit(m, { type: 'shark', player: s.owner, stoneId: s.id, x: s.x, y: s.y, r: s.r, aug: s.aug });
      return [s];
    }
    return null;
  }
  function stoneById(m, id) {
    for (var i = 0; i < m.stones.length; i++) if (m.stones[i].id === id) return m.stones[i];
    return null;
  }
  // 차례 밖에서 돌을 빼낸다(상어, 큰 흔들림). 낙하산·생존 덤은 안 걸리고 고르기도 안 열린다
  function dropStone(m, s) {
    s.alive = false;
    s.pendingFall = false;
    s.fallTime = m.time;
    s.fallX = s.x;
    s.fallY = s.y;
    s.vx = 0;
    s.vy = 0;
    emit(m, { type: 'fall', player: s.owner, stoneId: s.id, x: s.x, y: s.y, by: 'prism' });
  }
  // 66 큰 흔들림: 모든 돌을 한 방향으로 민다. 앞쪽 돌부터 옮기고, 나무·벽·벌집·기둥·덩굴이나 먼저 옮긴 돌에 닿으면 거기서 선다.
  // 울타리가 선 가장자리는 넘지 않는다. 가운데가 판 밖으로 나가거나 구멍에 들면 빠진다
  function quakeDist(m) {
    var v = BY_ID.quake.value;
    var R = m.settings.stoneRadius;
    var back = 0.12 * H + R * 0.5; // 뒷줄 돌의 가운데와 가장자리 사이
    return Math.min(v.dist * R, v.back * back);
  }
  function blockedByStatic(m, s, x, y) {
    var i;
    var trees = m.trees || [];
    for (i = 0; i < trees.length; i++) if (Math.hypot(x - trees[i].x, y - trees[i].y) < s.r + trees[i].r) return true;
    var walls = m.walls || [];
    for (i = 0; i < walls.length; i++) if (itemDist(walls[i], x, y) < s.r) return true;
    var items = spotItems(m) || [];
    for (i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.kind === 'pillar' || it.kind === 'hive' || it.kind === 'vine') if (itemDist(it, x, y) < s.r) return true;
    }
    return false;
  }
  function runQuake(m) {
    var q = m.quake;
    m.quake = null;
    var d = DIRS[q.dir] || DIRS[0];
    var dist = quakeDist(m);
    var order = m.stones.filter(function (st) { return st.alive && !st.clone; });
    order.sort(function (a, b) { return (b.x * d[0] + b.y * d[1]) - (a.x * d[0] + a.y * d[1]) || a.id - b.id; }); // 미는 쪽 앞에 있는 돌부터
    var moved = [];
    var gone = [];
    var holes = holesOf(m) || [];
    var fenceTop = newOn(m) && fenceUp(m, 1), fenceBottom = newOn(m) && fenceUp(m, 0);
    order.forEach(function (s) {
      var step = 2;
      var x = s.x, y = s.y;
      for (var t = 0; t < dist; t += step) {
        var nx = x + d[0] * Math.min(step, dist - t), ny = y + d[1] * Math.min(step, dist - t);
        if (blockedByStatic(m, s, nx, ny)) break;
        var hit = false;
        for (var k = 0; k < moved.length; k++) if (Math.hypot(nx - moved[k].x, ny - moved[k].y) < s.r + moved[k].r) { hit = true; break; }
        if (hit) break;
        if ((fenceBottom && ny + s.r > H && d[1] > 0) || (fenceTop && ny - s.r < 0 && d[1] < 0)) break; // 울타리가 막는다
        x = nx;
        y = ny;
        if (x < 0 || x > W || y < 0 || y > H) break;
      }
      s.x = x;
      s.y = y;
      var out = x < 0 || x > W || y < 0 || y > H;
      for (var h = 0; h < holes.length && !out; h++) if (Math.hypot(x - holes[h].x, y - holes[h].y) < holes[h].r) out = true;
      if (out) gone.push(s);
      else moved.push(s);
    });
    emit(m, { type: 'quake', player: q.by, dir: q.dir, dist: dist });
    gone.forEach(function (s) { dropStone(m, s); });
    return gone;
  }
  // 차례가 넘어갈 때(경기에서만): 큰 흔들림(상대 차례가 한 번 지난 뒤)과 상어. 빠진 돌 목록
  // 큰 흔들림은 고른 사람의 상대 차례가 끝나는 순간 일어난다(고른 뒤 처음으로)
  function prismTurnPassInfo(m, ended) {
    var info = { lost: [], by: null, reason: null };
    var any = false;
    if (m.quake && ended === 1 - m.quake.by) {
      info.by = m.quake.by;
      info.reason = 'quake';
      info.lost = info.lost.concat(runQuake(m));
      any = true;
    }
    var bit = tickShark(m);
    if (bit) {
      info.lost = info.lost.concat(bit);
      if (info.by === null) info.by = m.shark.by;
      if (!info.reason) info.reason = 'shark';
      any = true;
    }
    return any && info.lost.length ? info : null;
  }
  // 차례 밖에서 돌이 빠진 뒤 판이 끝나는지(왕관, 끝장, 돌 0개). 끝났으면 true
  function prismEndCheck(m, lost, by, reason) {
    var cnt = [0, 0], crown = [false, false];
    lost.forEach(function (s) { cnt[s.owner]++; if (s.aug === 'crown') crown[s.owner] = true; });
    var loser = null, why = reason;
    if (crown[0] || crown[1]) { loser = crown[0] && crown[1] ? by : crown[0] ? 0 : 1; why = 'crown'; }
    else if (m.sudden && (cnt[0] || cnt[1])) { loser = cnt[0] > cnt[1] ? 0 : cnt[1] > cnt[0] ? 1 : by; why = 'sudden'; }
    if (loser !== null) { endRound(m, 1 - loser, false, false, why); return true; }
    var a0 = aliveCount(m, 0), a1 = aliveCount(m, 1);
    if (a0 === 0 || a1 === 0) {
      if (a0 === 0 && a1 === 0) endRound(m, null, true, false, reason);
      else endRound(m, a0 > 0 ? 0 : 1, false, false, reason);
      return true;
    }
    return false;
  }
  // 판을 끝낸다. 예전 판과 같은 칸 순서를 지킨다(reason 은 있을 때만)
  function endRound(m, w, redo, limit, reason) {
    m.shot = null;
    if (redo) {
      m.lastRound = { winner: null, redo: true, limit: limit };
      if (reason) m.lastRound.reason = reason;
      m.phase = 'roundOver';
      emit(m, { type: 'roundOver', winner: null, redo: true, limit: limit, reason: reason || null });
      return;
    }
    m.wins[w]++;
    m.lastRound = { winner: w, redo: false, limit: limit };
    if (reason) m.lastRound.reason = reason;
    if (m.wins[w] >= C.WINS_NEEDED) {
      m.winner = w;
      m.phase = 'matchOver';
      emit(m, { type: 'matchOver', winner: w, reason: reason || null });
    } else {
      m.phase = 'roundOver';
      emit(m, { type: 'roundOver', winner: w, redo: false, reason: reason || null });
    }
  }
  // 72 벌목: 굴러가는 나무. 돌과 같은 마찰로 느려지고, 돌을 밀고, 벽과 다른 나무에 튕기고, 멈추면 다시 나무로 선다
  function lumberOwner(m) {
    if (!prismOn(m) || mapOf(m) !== 'forest' || !m.shot) return -1;
    return owns(m, m.shot.player, 'lumber') ? m.shot.player : -1;
  }
  function uproot(m, s, j) {
    var t = m.trees[j];
    var ml = BY_ID.lumber.value.mass;
    var dx = t.x - s.x, dy = t.y - s.y, dd = Math.sqrt(dx * dx + dy * dy) || 1;
    var nx = dx / dd, ny = dy / dd;
    var log = { x: t.x, y: t.y, r: t.r, mass: ml, vx: 0, vy: 0 };
    var vrel = (log.vx - s.vx) * nx + (log.vy - s.vy) * ny;
    if (vrel >= 0) return false;
    m.trees.splice(j, 1);
    var e = m.settings.bounce;
    var jimp = (-(1 + e) * vrel) / (1 / s.mass + 1 / ml);
    s.vx -= (jimp / s.mass) * nx;
    s.vy -= (jimp / s.mass) * ny;
    log.vx += (jimp / ml) * nx;
    log.vy += (jimp / ml) * ny;
    m.logs.push(log);
    emit(m, { type: 'uproot', x: t.x, y: t.y, player: m.shot.player });
    return true;
  }
  function logPhysics(m, decel, damp) {
    var logs = m.logs;
    if (!logs || !logs.length) return;
    var e = m.settings.bounce;
    for (var i = logs.length - 1; i >= 0; i--) {
      var L = logs[i];
      var sp = Math.sqrt(L.vx * L.vx + L.vy * L.vy);
      var ns = sp - decel * DT - damp * sp * DT;
      if (ns <= C.STOP_SPEED) { // 멈추면 그 자리에 다시 나무로 선다
        logs.splice(i, 1);
        m.trees.push({ x: L.x, y: L.y, r: L.r });
        emit(m, { type: 'replant', x: L.x, y: L.y });
        continue;
      }
      L.vx *= ns / sp;
      L.vy *= ns / sp;
      L.x += L.vx * DT;
      L.y += L.vy * DT;
      if (L.x < 0 || L.x > W || L.y < 0 || L.y > H) { // 판 밖으로 나가면 사라진다
        logs.splice(i, 1);
        emit(m, { type: 'logOut', x: L.x, y: L.y });
        continue;
      }
      // 돌을 민다(무거운 몸끼리 부딪힘)
      for (var k = 0; k < m.stones.length; k++) {
        var s = m.stones[k];
        if (!s.alive) continue;
        var dx = s.x - L.x, dy = s.y - L.y, d = Math.sqrt(dx * dx + dy * dy), mind = s.r + L.r;
        if (d >= mind) continue;
        var nx = d > 1e-9 ? dx / d : 1, ny = d > 1e-9 ? dy / d : 0;
        var ov = mind - d, tm = s.mass + L.mass;
        L.x -= nx * ov * (s.mass / tm);
        L.y -= ny * ov * (s.mass / tm);
        s.x += nx * ov * (L.mass / tm);
        s.y += ny * ov * (L.mass / tm);
        var vrel = (s.vx - L.vx) * nx + (s.vy - L.vy) * ny;
        if (vrel < 0) {
          var jimp = (-(1 + e) * vrel) / (1 / s.mass + 1 / L.mass);
          L.vx -= (jimp / L.mass) * nx;
          L.vy -= (jimp / L.mass) * ny;
          s.vx += (jimp / s.mass) * nx;
          s.vy += (jimp / s.mass) * ny;
          capSpeed(s);
          if (-vrel > 60) emit(m, { type: 'hit', x: L.x + nx * L.r, y: L.y + ny * L.r, power: Math.min(1, -vrel / (C.V_MAX * K)), heavy: true, hx: L.x, hy: L.y });
        }
      }
      // 서 있는 나무와 솟는 벽에 튕긴다
      var tr = m.trees || [];
      for (var t = 0; t < tr.length; t++) bounceCircle(L, tr[t].x, tr[t].y, tr[t].r, e);
      var ws = m.walls || [];
      for (var w = 0; w < ws.length; w++) bounceSeg(L, ws[w], 1, false);
    }
  }
  // 샷이 시간 한도로 멈출 때 굴러가던 나무는 그 자리에 선다
  function settleLogs(m) {
    if (!m.logs || !m.logs.length) return;
    m.logs.forEach(function (L) {
      if (L.x >= 0 && L.x <= W && L.y >= 0 && L.y <= H) m.trees.push({ x: L.x, y: L.y, r: L.r });
    });
    m.logs = [];
  }

  function thinOn(m) { return m.mode === 'match' && m.settings.longRound === 'thin'; } // 예전 판이 저장한 경기(칸 없음)는 살얼음 없이
  // 판 크기마다 시작 샷 수와 한 판 한도(5판: 돌이 늘고 판이 길어져 다시 맞췄다. 임시 값)
  // 아무렇게나 치는 200경기에서 살얼음이 걸린 판: 보통 4.5%, 넓게 4.4%, 아주 넓게 4.2%. 만근추끼리 60판 가장 긴 판 71·78·81샷
  var THIN_BY = { normal: { start: 52, limit: 130 }, wide: { start: 62, limit: 160 }, huge: { start: 62, limit: 170 } };
  function thinOf(m) { return THIN_BY[(m && m.settings && m.settings.boardSize) || 'normal'] || THIN_BY.normal; }
  // n 샷이 지난 뒤의 단계. m 을 안 주면 보통 크기
  function thinLevelFor(n, m) {
    var st = thinOf(m).start;
    return n >= st ? Math.min(THIN.maxLevel, 1 + Math.floor((n - st) / THIN.every)) : 0;
  }
  function thinLimitOf(m) { return thinOf(m).limit; }
  function thinFactor(m) { return m.thinLevel ? Math.pow(THIN.mul, m.thinLevel) : 1; }
  var BAR = {
    zone: { low: 0.3, mid: 0.2, high: 0.12 }, // 가운데 칸 너비(막대 전체에 대한 몫)
    maxDeg: { low: 8, mid: 14, high: 20 }, // 막대 끝에서 떼고 틀어졌을 때의 각
    minDeg: 3, // 틀어졌는데 티가 안 나는 일이 없게(확률로일 때)
    periodSoft: 1.4, // 살짝 당겼을 때 한 번 왔다 갔다 하는 초
    periodHard: 0.6 // 꽉 당겼을 때
  };
  // 예전 판이 저장한 경기에는 aimMode 칸이 없다. 그 경기는 흔들리는 화살표로 잇는다
  function aimModeOf(m) { return m.settings.aimMode || 'wobble'; }
  // p 가 세기 k 로 조준했을 때의 막대. 흔들리는 화살표이거나 흔들림 "없음"이면 null(놓는 순간 나간다)
  function barSpec(m, p, k) {
    if (aimModeOf(m) !== 'bar') return null;
    var lvl = m.settings.wobble || 'mid';
    if (!BAR.zone[lvl]) return null;
    var mul = 1;
    m.owned[p].forEach(function (o) { var a = BY_ID[o.id]; if (a && a.aim && a.aim.zone) mul *= a.aim.zone; });
    if (synergy(m, p, 'attack')) mul *= SYN.attackZone;
    var betOn = newOn(m) && owns(m, p, 'bet') && m.toggles[p].bet === true;
    if (betOn) mul *= BY_ID.bet.value.zone;
    var stung = stungNow(m, p); // 벌집에 쏘였다: 가운데 칸 절반, 두 배 빠르게
    if (stung) mul *= BY_ID.hive.value.zone;
    var kk = Math.max(0, Math.min(1, k));
    var spec = {
      zone: Math.min(0.9, BAR.zone[lvl] * mul),
      maxDeg: BAR.maxDeg[lvl],
      minDeg: BAR.minDeg,
      period: (BAR.periodSoft + (BAR.periodHard - BAR.periodSoft) * kk) * (betOn ? BY_ID.bet.value.period : 1) * (stung ? BY_ID.hive.value.period : 1),
      bet: betOn,
      miss: m.settings.miss === 'scale' ? 'scale' : 'chance'
    };
    if (stung) spec.stung = true;
    return spec;
  }
  // 누른 지 t 초 뒤 표시의 자리(0 왼쪽 끝 ~ 1 오른쪽 끝). from 0 이면 왼쪽 끝에서, 1 이면 오른쪽 끝에서 출발한다
  function barPos(t, period, from) {
    var f = t / period;
    f -= Math.floor(f);
    var tri = 1 - Math.abs(1 - 2 * f);
    return from ? 1 - tri : tri;
  }
  // 떼는 자리 pos 의 판정. rnd 는 0~1 난수를 주는 함수(화면은 Math.random 을 넘긴다).
  // off: 가운데 칸 가장자리 0 ~ 막대 끝 1. deg: 틀어지는 각(도). 음수면 화면에서 왼쪽(반시계), 양수면 오른쪽(시계)
  function judgeBar(pos, spec, rnd) {
    var d = pos - 0.5;
    var half = spec.zone / 2;
    var ad = Math.abs(d);
    if (ad <= half) return { off: 0, missed: false, deg: 0 };
    var off = Math.min(1, (ad - half) / (0.5 - half));
    var side = d < 0 ? -1 : 1;
    var deg;
    var missed;
    if (spec.miss === 'scale') {
      deg = spec.maxDeg * off; // 확률 없이 늘 벗어난 만큼
      missed = true;
    } else {
      missed = rnd() < off; // 틀어질 확률이 벗어난 정도만큼
      deg = missed ? Math.max(spec.minDeg, spec.maxDeg * off) : 0;
    }
    return { off: off, missed: missed, deg: deg ? side * deg : 0 };
  }
  // 방향 (dx, dy)를 deg 만큼 돌린다. y 가 아래로 커지는 판 좌표라 양수가 화면에서 시계 방향이다(백 화면도 같다)
  function turnDir(dx, dy, deg) {
    var a = (deg * Math.PI) / 180;
    var c = Math.cos(a), s = Math.sin(a);
    return { dx: dx * c - dy * s, dy: dx * s + dy * c };
  }

  function carryOf(m) { return m.settings.carry || 'match'; } // 예전 판의 경기는 경기 끝까지 넘겼다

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
    var st = sanitizeSettings(settings);
    useDims({ settings: st });
    return {
      v: 1,
      mode: mode, // 'match' 경기 / 'sandbox' 증강 시험판
      W: W,
      H: H,
      settings: st,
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
    // 지원군을 가진 채 판이 바뀌었으면(경기 끝까지 넘기기) 그 자리에 다시 놓는다. 겹치면 이번 판은 못 놓는다
    for (var rp = 0; rp < 2; rp++) {
      m.owned[rp].forEach(function (o) {
        if (o.id !== 'reinforce' || !o.spot) return;
        var free = m.stones.every(function (st) { return Math.hypot(st.x - o.spot.x, st.y - o.spot.y) >= st.r + r; });
        if (free) addReinforce(m, rp, o.spot);
      });
    }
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
    roundOnlyClear(m); // 7판 프리즘(왕관, 끝장, 상어 등)은 판이 바뀌면 사라진다
    m.roundMem = [{}, {}];
    m.turnMem = [{}, {}];
    m.roundTurns = [0, 0]; // 이번 판에 각자 끝낸 차례 수
    m.midPicks = 0; // 이번 판에 연 판 중간 고르기 수
    m.turnLoss = [false, false]; // 이번 차례에 돌을 잃었나
    m.killPicks = [0, 0]; // 이번 차례에 킬한 샷 수(킬하면 고른다)
    m.giftPicks = [0, 0]; // 선물 "세 장에서 고르기": 차례가 끝나면 열 고르기 수
    m.roundShots = 0; // 이번 판에 친 횟수(살얼음과 한 판 한도)
    if (newOn(m)) {
      m.revenge = [0, 0]; // 앙갚음: 쌓인 수
      m.bonusPicks = [0, 0]; // 판돈으로 딴 고르기
    }
    m.thinLevel = 0; // 살얼음 단계(0 이면 없음)
    m.turn = m.starter;
    m.shot = null;
    m.acc = 0;
    m.lastRound = null;
    layoutStones(m);
    layoutMap(m); // 숲의 나무, 솟는 벽(맵 요소를 넣은 경기만)
    layoutGifts(m);
    var pickers = [];
    if (withPick === true) pickers = [m.starter, 1 - m.starter];
    else if (typeof withPick === 'number') pickers = [withPick];
    if (!openPick(m, pickers, false)) {
      m.pick = null;
      m.phase = 'aim';
      emit(m, { type: 'turn', player: m.turn, roundStart: true });
      turnStart(m);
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
      if (have[a.id] || a.excluded || ((a.trial || a.newSet || a.mapSet || a.prismSet) && !all) || (a.newSet && !newOn(m)) || (a.prismSet && !prismOn(m)) || !mapFits(m, a)) return false;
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
    var grade = rollGrade(m); // 세 장이 같은 등급. 판 시작은 둘이 같은 등급
    m.pick = { player: pickers[0], queue: pickers.slice(1), offer: [], rerolled: [], discarded: [], mid: !!mid, grade: grade };
    m.pick.offer = drawOffer(m, pickers[0], [], grade);
    m.pick.rerolled = m.pick.offer.map(function () { return false; });
    m.phase = 'pick';
    emit(m, { type: 'pickStart', player: pickers[0], mid: !!mid });
    return true;
  }

  // 판 중간 고르기를 열 사람들(차례가 끝났을 때 부른다). 다음에 칠 사람이 먼저 고른다.
  // 선물을 "세 장에서 고르기"로 받은 것은 그 뒤에 붙인다
  function midPickers(m) {
    var out = midPickersWhen(m);
    if (m.giftPicks) {
      [m.turn, 1 - m.turn].forEach(function (p) { for (var i = 0; i < m.giftPicks[p]; i++) out.push(p); });
      m.giftPicks = [0, 0];
    }
    if (m.bonusPicks) {
      [m.turn, 1 - m.turn].forEach(function (p) { for (var i = 0; i < m.bonusPicks[p]; i++) out.push(p); });
      m.bonusPicks = [0, 0];
    }
    return out;
  }
  function midPickersWhen(m) {
    var when = pickWhenOf(m);
    var order = [m.turn, 1 - m.turn];
    if (when === 'kill') {
      // 이번 차례에 상대 돌을 떨어뜨린 샷마다 한 번씩(연타로 밀린 것도 차례가 끝난 뒤 차례로)
      var out = [];
      if (m.killPicks) order.forEach(function (p) { for (var i = 0; i < m.killPicks[p]; i++) out.push(p); });
      m.killPicks = [0, 0];
      return out;
    }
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

  function drawOffer(m, p, avoid, grade) {
    var pool = poolFor(m, p);
    if (grade) {
      // 그 등급에서 셋. 모자라면 다른 등급에서 채운다
      var same = shuffle(pool.filter(function (id) { return BY_ID[id].grade === grade; }), m);
      var other;
      if (grade === 'prism') {
        // 프리즘이 모자라면 금에서, 그래도 모자라면 은에서
        other = shuffle(pool.filter(function (id) { return BY_ID[id].grade === 'gold'; }), m).concat(shuffle(pool.filter(function (id) { return BY_ID[id].grade === 'silver'; }), m));
      } else {
        other = shuffle(pool.filter(function (id) { return BY_ID[id].grade !== grade; }), m);
      }
      return same.concat(other).slice(0, 3);
    }
    var fresh = shuffle(pool.filter(function (id) { return avoid.indexOf(id) < 0; }), m);
    var old = shuffle(pool.filter(function (id) { return avoid.indexOf(id) >= 0; }), m);
    return fresh.concat(old).slice(0, 3);
  }

  // 카드마다 다시 뽑기. 고를 때마다 카드 한 장에 한 번. 새 카드는 다른 두 장, 가진 것, 이번에 버린 카드와 겹치지 않는다
  function rerolledAt(m, i) {
    var r = m.pick.rerolled;
    var v = Array.isArray(r) ? r[i] : r; // 예전 판의 상태는 true/false 하나
    return typeof v === 'number' ? v : v ? 1 : 0;
  }
  // 카드 한 장에 다시 뽑을 수 있는 횟수. 도박 덤이면 2
  function rerollLimit(m) { return m.pick && synergy(m, m.pick.player, 'gamble') ? 2 : 1; }
  function rerollCandidates(m, i) {
    var offer = m.pick.offer;
    var disc = m.pick.discarded || [];
    var c = poolFor(m, m.pick.player).filter(function (id) { return offer.indexOf(id) < 0 && disc.indexOf(id) < 0; });
    var g = m.pick.grade;
    if (!g) return c;
    var same = c.filter(function (id) { return BY_ID[id].grade === g; });
    return same.length ? same : c; // 같은 등급에서, 없으면 다른 등급에서
  }
  function canReroll(m, i) {
    if (!m.pick || m.phase !== 'pick') return false;
    if (i === undefined) {
      for (var j = 0; j < m.pick.offer.length; j++) if (canReroll(m, j)) return true;
      return false;
    }
    if (!(i >= 0 && i < m.pick.offer.length) || Math.floor(i) !== i) return false;
    if (rerolledAt(m, i) >= rerollLimit(m)) return false;
    return rerollCandidates(m, i).length > 0;
  }

  function grantAugment(m, p, id, stoneIdx, spot, dir) {
    var a = BY_ID[id];
    if (!a) throw new Error('없는 증강: ' + id);
    var entry = { id: id, stone: a.target === 'stone' ? (stoneIdx === undefined ? null : stoneIdx) : null };
    if (a.target === 'spot') entry.spot = { x: spot.x, y: spot.y }; // 구멍처럼 판의 자리에 거는 증강
    if (a.target === 'dir') entry.dir = dir >= 0 && dir <= 3 ? dir : p === 0 ? 0 : 2; // 큰 흔들림: 밀 방향(안 주면 상대 쪽)
    m.owned[p].push(entry);
    if (a.toggle) m.toggles[p][id] = !!a.toggle.default;
    applyStoneAugments(m);
    if (a.spotKind === 'reinforce' && entry.spot) addReinforce(m, p, entry.spot);
    if (a.prismSet) prismGrant(m, p, id, entry);
    checkSynergy(m);
  }

  // ---------- 선물 ----------
  // 판 위의 상자에 돌이 닿으면(누가 쳐서 닿았든) 그 돌의 주인이 받는다. 상자는 돌을 막지 않는다.
  // 열린 상자는 사라지고, 차례가 GIFT.respawnTurns 번 넘어간 뒤 빈 자리에 새로 생긴다(씨앗 난수라 두 기기에서 같다)
  var GIFT = { count: 3, r: 0.75, respawnTurns: 3, band: [0.3, 0.7] }; // r: 돌 반지름에 대한 배수. band: 새로 생기는 높이(판 세로의 몫)
  function giftModeOf(m) { return m.settings.gift || 'off'; } // 예전 판이 저장한 경기(칸 없음)에는 선물이 없다
  function giftRadius(m) { return GIFT.r * m.settings.stoneRadius; }
  function giftFree(m, x, y) {
    var gr = giftRadius(m);
    if (x < gr + 6 || x > W - gr - 6 || y < gr + 6 || y > H - gr - 6) return false;
    for (var i = 0; i < m.stones.length; i++) {
      var st = m.stones[i];
      if (st.alive && Math.hypot(st.x - x, st.y - y) < st.r + gr + 6) return false;
    }
    var items = spotItems(m) || [];
    for (var j = 0; j < items.length; j++) if (Math.hypot(items[j].x - x, items[j].y - y) < items[j].r + gr + 4) return false;
    var gifts = m.gifts || [];
    for (var k = 0; k < gifts.length; k++) if (Math.hypot(gifts[k].x - x, gifts[k].y - y) < 2 * gr + 10) return false;
    if (mapOn(m)) {
      var tw = (m.trees || []).concat(m.walls || []);
      for (var t = 0; t < tw.length; t++) if (itemDist(tw[t], x, y) < gr + 6) return false; // 숲의 나무와 솟는 벽 위에는 안 생긴다
    }
    return true;
  }
  // 판 시작: 가운데 가로줄에 셋(두 사람에게서 같은 거리). 판에 놓인 것과 겹치면 그 상자는 옆으로 비킨다
  function layoutGifts(m) {
    m.gifts = [];
    m.giftWait = [];
    if (m.giftSeq === undefined) m.giftSeq = 0;
    if (giftModeOf(m) === 'off' || m.mode !== 'match') return;
    if (scatterOn(m)) { scatterGifts(m); return; }
    // 선물 수는 판 넓이에 맞춘다: 보통 3, 넓게 4, 아주 넓게 5(가운데 가로줄, 두 사람에게서 같은 거리)
    var size = (m.settings && m.settings.boardSize) || 'normal';
    var xs = size === 'huge' ? [0.12, 0.31, 0.5, 0.69, 0.88] : size === 'wide' ? [0.14, 0.38, 0.62, 0.86] : [0.2, 0.5, 0.8];
    xs.forEach(function (fx) {
      for (var d = 0; d <= 4; d++) {
        var y = H / 2 + (d % 2 ? 1 : -1) * Math.ceil(d / 2) * 40;
        if (giftFree(m, W * fx, y)) { m.gifts.push({ id: ++m.giftSeq, x: W * fx, y: y }); return; }
      }
      m.giftWait.push(1);
    });
  }
  // 7판 선물 흩어 놓기(맵 요소를 넣은 경기): 판 시작 선물은 세로 0.25~0.75 띠의 씨앗 난수 자리에, 판 가운데를 두고 맞은편에 짝으로.
  // 홀수면 남는 하나는 가운데 가로줄의 아무 가로 자리. 다시 생기는 띠는 0.2~0.8(임시 값)
  var SCATTER = { band: [0.25, 0.75], respawn: [0.2, 0.8] };
  function scatterOn(m) { return mapOn(m) && m.settings.scatter !== 'off'; }
  function scatterGifts(m) {
    var size = (m.settings && m.settings.boardSize) || 'normal';
    var n = size === 'huge' ? 5 : size === 'wide' ? 4 : 3; // 개수는 그대로
    var gr = giftRadius(m);
    var lo = gr + 10, span = W - 2 * (gr + 10);
    for (var k = 0; k < Math.floor(n / 2); k++) {
      var ok = false;
      for (var t = 0; t < 40 && !ok; t++) {
        var x = lo + rand(m) * span;
        var y = H * (SCATTER.band[0] + rand(m) * (0.5 - SCATTER.band[0]));
        var x2 = W - x, y2 = H - y;
        if (Math.hypot(x - x2, y - y2) < 2 * gr + 10) continue;
        if (!giftFree(m, x, y) || !giftFree(m, x2, y2)) continue;
        m.gifts.push({ id: ++m.giftSeq, x: x, y: y });
        m.gifts.push({ id: ++m.giftSeq, x: x2, y: y2 });
        ok = true;
      }
      if (!ok) { m.giftWait.push(1); m.giftWait.push(1); }
    }
    if (n % 2) {
      var done = false;
      for (var u = 0; u < 40 && !done; u++) {
        var cx = lo + rand(m) * span;
        if (giftFree(m, cx, H / 2)) { m.gifts.push({ id: ++m.giftSeq, x: cx, y: H / 2 }); done = true; }
      }
      if (!done) m.giftWait.push(1);
    }
  }
  function giftSpot(m) {
    var gr = giftRadius(m);
    var band = scatterOn(m) ? SCATTER.respawn : GIFT.band;
    for (var t = 0; t < 30; t++) {
      var x = gr + 10 + rand(m) * (W - 2 * (gr + 10));
      var y = H * (band[0] + rand(m) * (band[1] - band[0]));
      if (giftFree(m, x, y)) return { x: x, y: y };
    }
    return null;
  }
  // 차례가 넘어갈 때마다 부른다
  function tickGifts(m) {
    if (!m.giftWait || !m.giftWait.length) return;
    for (var i = m.giftWait.length - 1; i >= 0; i--) {
      m.giftWait[i]--;
      if (m.giftWait[i] > 0) continue;
      var spot = giftSpot(m);
      if (!spot) { m.giftWait[i] = 1; continue; } // 빈 자리가 없으면 다음 차례에 다시
      m.giftWait.splice(i, 1);
      var g = { id: ++m.giftSeq, x: spot.x, y: spot.y };
      m.gifts.push(g);
      emit(m, { type: 'giftSpawn', x: g.x, y: g.y, giftId: g.id });
    }
  }
  // 바로 받기로 줄 수 있는 것: 아직 안 가진 은 증강(없으면 다른 등급). 판에 놓는 것은 빼고, 돌 증강은 닿은 돌 자리가 비었을 때만
  function giftCandidates(m, p, s) {
    var slotFree = freeStoneSlots(m, p).indexOf(s.idx) >= 0;
    var pool = poolFor(m, p).filter(function (id) {
      var a = BY_ID[id];
      return a.target !== 'spot' && a.target !== 'dir' && a.grade !== 'prism' && (a.target !== 'stone' || slotFree);
    });
    var silver = pool.filter(function (id) { return BY_ID[id].grade === 'silver'; });
    return silver.length ? silver : pool;
  }
  // 돌 s 가 i 번째 상자에 닿았다(물리 계산 도중)
  function openGift(m, i, s) {
    var g = m.gifts.splice(i, 1)[0];
    if (g.sack) { // 산타 자루 선물: 다시 생기지 않는다
      if (m.shot) m.shot.gifts = (m.shot.gifts || 0) + 1;
      openSack(m, g, s);
      return;
    }
    m.giftWait.push(GIFT.respawnTurns);
    var p = s.owner;
    var id = null;
    if (giftModeOf(m) === 'pick') {
      m.giftPicks = m.giftPicks || [0, 0];
      m.giftPicks[p]++;
    } else {
      var c = giftCandidates(m, p, s);
      if (c.length) {
        id = c[Math.floor(rand(m) * c.length)];
        var a = BY_ID[id];
        m.owned[p].push({ id: id, stone: a.target === 'stone' ? s.idx : null });
        if (a.toggle) m.toggles[p][id] = !!a.toggle.default;
        if (a.target === 'stone') {
          // 닿은 그 돌에만 바로 붙인다(다른 돌의 무게는 건드리지 않는다)
          s.mass = a.stone.mass;
          s.flick = a.stone.flick;
          s.aug = a.id;
          if (a.stone.radius) s.r = m.settings.stoneRadius * a.stone.radius;
          if (a.stone.bounceAdd) s.bounceAdd = a.stone.bounceAdd;
        }
      }
    }
    if (m.shot) m.shot.gifts = (m.shot.gifts || 0) + 1;
    checkSynergy(m);
    emit(m, { type: 'gift', x: g.x, y: g.y, player: p, id: id, stoneId: s.id, giftId: g.id, mode: giftModeOf(m) });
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

  // 판의 자리에 거는 증강(구멍, 지뢰, 튕김 기둥, 늪)의 반지름
  function holeRadius(m, a) {
    return m.settings.stoneRadius * ((a && a.value && a.value.r) || 1.1);
  }

  // 판에 놓인 것들. kind 를 주면 그 종류만(hole, mine, pillar, swamp). 터진 지뢰는 뺀다. 없으면 null
  function spotItems(m, kind) {
    var out = null;
    for (var p = 0; p < 2; p++) {
      m.owned[p].forEach(function (o) {
        if (!o.spot || o.used) return;
        var a = BY_ID[o.id];
        if (a && a.spotKind === 'reinforce') return; // 지원군은 돌이 되어 판에 남는 물건이 없다
        var k = (a && a.spotKind) || 'hole';
        if (kind && k !== kind) return;
        if (!out) out = [];
        if (a && a.mapSet) { Array.prototype.push.apply(out, shapeItems(m, a, o.spot.x, o.spot.y, p, o)); return; }
        out.push({ x: o.spot.x, y: o.spot.y, r: holeRadius(m, a), owner: p, kind: k, entry: o });
      });
    }
    return out;
  }

  // 6판 맵 증강이 판에 놓는 것의 모양. 덩굴은 가로 선분, 뗏목은 네모, 굴뚝은 판 가운데를 두고 맞은편에 한 쌍
  function shapeItems(m, a, x, y, p, o) {
    var R = m.settings.stoneRadius;
    var k = a.spotKind;
    var it = { x: x, y: y, r: holeRadius(m, a), owner: p, kind: k, entry: o };
    if (k === 'vine') {
      var half = (a.value.len * W) / 2;
      it.r = half;
      it.thick = a.value.thick * R;
      it.seg = { ax: x - half, ay: y, bx: x + half, by: y };
    } else if (k === 'raft') {
      it.hw = (a.value.w * R) / 2;
      it.hh = (a.value.h * R) / 2;
      it.r = Math.hypot(it.hw, it.hh);
    } else if (k === 'chimney') {
      it.pair = 0;
      return [it, { x: W - x, y: H - y, r: it.r, owner: p, kind: k, entry: o, pair: 1 }];
    }
    return [it];
  }
  // 6판 맵 증강을 놓아도 되는 자리인가
  function mapSpotOk(m, a, x, y) {
    var R = m.settings.stoneRadius;
    var its = shapeItems(m, a, x, y, null, null);
    if (its.length === 2 && Math.hypot(its[0].x - its[1].x, its[0].y - its[1].y) < 2 * its[0].r + 2 * R) return false; // 굴뚝 둘이 붙지 않게
    var items = spotItems(m) || [];
    var tw = (m.trees || []).concat(m.walls || []);
    for (var n = 0; n < its.length; n++) {
      var it = its[n];
      if (!itemInside(it, 0)) return false;
      for (var i = 0; i < m.stones.length; i++) {
        var st = m.stones[i];
        if (st.alive && itemDist(it, st.x, st.y) < st.r + 4) return false;
      }
      for (var j = 0; j < items.length; j++) if (!itemsApart(items[j], it, 4)) return false;
      for (var k = 0; k < tw.length; k++) if (!itemsApart(tw[k], it, 4)) return false;
    }
    return true;
  }

  // 구멍을 뚫어도 되는 자리인가: 판 안, 지금 놓인 돌과 다른 구멍에서 떨어져 있어야 한다
  function spotOk(m, x, y, id) {
    var a = BY_ID[id || 'hole'];
    var hr = holeRadius(m, a);
    if (!isFinite(x) || !isFinite(y)) return false;
    if (a && a.mapSet) return mapOn(m) && mapSpotOk(m, a, x, y);
    if (mapOn(m)) {
      // 숲의 나무와 솟는 벽 위에는 못 놓는다
      var tw = (m.trees || []).concat(m.walls || []);
      for (var t = 0; t < tw.length; t++) if (itemDist(tw[t], x, y) < hr + 4) return false;
    }
    if (x < hr || x > W - hr || y < hr || y > H - hr) return false;
    if (a && a.spotKind === 'reinforce') {
      var who = m.pick ? m.pick.player : m.mode === 'sandbox' ? 0 : m.turn;
      if (who === 0 ? y < H / 2 + hr : y > H / 2 - hr) return false; // 내 쪽 절반(흑은 아래, 백은 위)
    }
    for (var i = 0; i < m.stones.length; i++) {
      var st = m.stones[i];
      if (!st.alive) continue;
      if (Math.hypot(st.x - x, st.y - y) < hr + st.r + 4) return false;
    }
    var hs = spotItems(m) || [];
    for (var j = 0; j < hs.length; j++) if (Math.hypot(hs[j].x - x, hs[j].y - y) < hs[j].r + hr + 4) return false;
    return true;
  }

  // 판에 뚫린 구멍들. 없으면 null
  function holesOf(m) {
    return spotItems(m, 'hole');
  }

  // 뒷바람: 흑이 가지면 위쪽(-y)으로, 백이 가지면 아래쪽(+y)으로. 둘 다면 0
  function windOf(m) {
    var dir = 0, acc = 0;
    for (var p = 0; p < 2; p++) {
      m.owned[p].forEach(function (o) {
        var a = BY_ID[o.id];
        if (!a || !a.board || !a.board.wind) return;
        dir += p === 0 ? -1 : 1;
        acc = a.board.wind;
      });
    }
    return dir ? { dir: dir > 0 ? 1 : -1, acc: acc } : null;
  }

  function advancePick(m) {
    var mid = !!m.pick.mid;
    while (m.pick.queue.length) {
      var next = m.pick.queue.shift();
      if (mid) m.pick.grade = rollGrade(m); // 판 중간 고르기는 사람마다 새로 굴린다
      var offer = drawOffer(m, next, [], m.pick.grade);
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
    turnStart(m);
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
        var pm = newOn(m) ? powerMul(m, p) : 1; // 주사위 × 앙갚음
        var speed = k * C.V_MAX * K * m.settings.power * s.flick * pm;
        var mass0 = s.mass;
        if (s.mass > 1) speed = speed / Math.sqrt(s.mass); // 무거운 돌은 같은 당김에 느리게 나간다(만근추 2배면 약 0.71배)
        s.vx = (dx / L) * speed;
        s.vy = (dy / L) * speed;
        m.shot = { player: p, stoneId: s.id, strength: k, t: 0, contacted: false, oppFell: 0, ownFell: 0, forced: false };
        if (newOn(m)) {
          if (pm !== 1) m.shot.mul = pm;
          if (owns(m, p, 'bet') && m.toggles[p].bet === true && m.mode === 'match') m.shot.bet = true;
          if (m.revenge && m.revenge[p]) m.revenge[p] = 0; // 앙갚음은 한 번 치면 사라진다
        }
        if (mapOn(m)) {
          // 썰매: 켜고 친 이번 한 방만(치면 꺼진다). 물수제비: 바다에서 내가 친 돌. 벌집에 쏘인 차례는 이 한 방으로 끝난다
          if (owns(m, p, 'sled') && m.toggles[p].sled === true) { m.shot.sled = true; m.toggles[p].sled = false; }
          if (owns(m, p, 'skip') && mapOf(m) === 'sea') m.shot.skip = true;
          if (m.stung && m.stung[p]) { m.shot.stung = true; m.stung[p] = false; }
        }
        m.shotCount++;
        m.acc = 0;
        m.phase = 'moving';
        if (anyHook(m, 'beforeShot')) {
          runHook(m, 0, 'beforeShot', null, false);
          runHook(m, 1, 'beforeShot', null, false);
          if (s.mass !== mass0) {
            // 배수진처럼 치기 직전에 무거워졌으면 그만큼 느리게
            var f = Math.sqrt(Math.max(1, mass0)) / Math.sqrt(Math.max(1, s.mass));
            s.vx *= f;
            s.vy *= f;
          }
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
        var dirPick;
        if (aug.target === 'dir') {
          dirPick = Number(a.dir);
          if (a.dir !== undefined && !(dirPick >= 0 && dirPick <= 3 && Math.floor(dirPick) === dirPick)) return fail('방향이 아니다');
        }
        grantAugment(m, p, a.id, slot, spot, dirPick);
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
        m.pick.rerolled[slotI] = rerolledAt(m, slotI) + 1;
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
        if (carryOf(m) === 'round') {
          // 증강은 판마다 새로 모은다: 가진 것과 판에 놓은 것을 비운다(점수는 그대로)
          m.owned = [[], []];
          m.toggles = [{}, {}];
          checkSynergy(m);
        }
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

  function explode(m, cx, cy, Rgiven, speedGiven) {
    var R = Rgiven || C.BLAST_R * m.settings.stoneRadius;
    var BS = (speedGiven || C.BLAST_SPEED) * K;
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
      var dv = (BS * (1 - q * q)) / s.mass;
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
    if (sp > C.SPEED_CAP * K) {
      s.vx = (s.vx / sp) * C.SPEED_CAP * K;
      s.vy = (s.vy / sp) * C.SPEED_CAP * K;
    }
  }

  function physicsStep(m) {
    var stones = m.stones;
    var tf = thinFactor(m); // 살얼음: 단계마다 미끄러워진다
    var decel = (C.DECEL * K) / m.settings.slide / tf;
    var damp = C.DAMP / tf;
    var e = m.settings.bounce;
    var i, j, s;
    var ice = iceOf(m); // 얼음판. 없으면 null
    var trialHit = anyHook(m, 'bounce') || anyHook(m, 'collide') || stones.some(function (st) { return st.bounceAdd !== undefined; });
    var swamps = spotItems(m, 'swamp'); // 늪
    var wind = windOf(m); // 뒷바람
    var maps = mapOn(m);
    var sea = maps && mapOf(m) === 'sea'; // 바다: 물 저항
    var rafts = sea ? spotItems(m, 'raft') : null;
    var skipId = sea && m.shot && m.shot.skip ? m.shot.stoneId : -1;
    var sledId = maps && m.shot && m.shot.sled ? m.shot.stoneId : -1;

    for (i = 0; i < stones.length; i++) {
      s = stones[i];
      if (!s.alive) continue;
      var sp = Math.sqrt(s.vx * s.vx + s.vy * s.vy);
      if (sp > 0) {
        var dec = decel;
        if (ice && ((ice.top && s.y < H / 2) || (ice.bottom && s.y >= H / 2))) dec = decel * ice.factor;
        if (swamps) {
          for (var si = 0; si < swamps.length; si++) {
            var sx = s.x - swamps[si].x, sy = s.y - swamps[si].y;
            if (sx * sx + sy * sy < swamps[si].r * swamps[si].r) { dec = decel * BY_ID.swamp.value.friction; break; } // 늪이 얼음판보다 먼저
          }
        }
        var dmp = damp;
        if (sea) {
          var wd = waterDrag(m, s, rafts, skipId); // 살얼음(썰물)과 겹치면 곱한다: 물 저항 × 썰물
          dec *= wd;
          dmp *= wd;
        }
        if (s.id === sledId) { dec = 0; dmp = 0; } // 썰매: 닿을 때까지 안 느려진다
        var ns = sp - dec * DT - dmp * sp * DT;
        if (ns <= 0) { s.vx = 0; s.vy = 0; }
        else {
          s.vx *= ns / sp;
          s.vy *= ns / sp;
          // 뒷바람은 구르는 돌만 민다. 그 자리 마찰의 80%를 넘지 않아 돌이 언젠가 선다
          if (wind) s.vy += wind.dir * Math.min(wind.acc * K, 0.8 * dec) * DT;
        }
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
        if (shot && shot.sled && (a.id === shot.stoneId || b.id === shot.stoneId)) shot.sled = false;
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
          if (-vrel > 60) emit(m, { type: 'hit', x: a.x + nx * a.r, y: a.y + ny * a.r, power: Math.min(1, -vrel / (C.V_MAX * K)), heavy: Math.max(a.mass, b.mass) >= 3, hx: (a.mass >= b.mass ? a : b).x, hy: (a.mass >= b.mass ? a : b).y });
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

    // 튕김 기둥: 안 움직이는 둥근 기둥. 닿은 돌은 들어온 것보다 세게 튕겨 나간다
    var pillars = spotItems(m, 'pillar');
    if (pillars) {
      for (i = 0; i < stones.length; i++) {
        s = stones[i];
        if (!s.alive) continue;
        for (var pi = 0; pi < pillars.length; pi++) {
          var pl = pillars[pi];
          var qx = s.x - pl.x, qy = s.y - pl.y;
          var qd = Math.sqrt(qx * qx + qy * qy);
          var qmin = s.r + pl.r;
          if (qd >= qmin) continue;
          var qnx = qd > 1e-9 ? qx / qd : 0, qny = qd > 1e-9 ? qy / qd : -1;
          s.x = pl.x + qnx * qmin;
          s.y = pl.y + qny * qmin;
          var vn = s.vx * qnx + s.vy * qny;
          if (m.shot && m.shot.sled && s.id === m.shot.stoneId) m.shot.sled = false;
          if (vn < 0) {
            var kick = 1 + BY_ID.pillar.value.bounce;
            s.vx -= kick * vn * qnx;
            s.vy -= kick * vn * qny;
            capSpeed(s);
            if (-vn > 30) emit(m, { type: 'pillar', x: pl.x + qnx * pl.r, y: pl.y + qny * pl.r, power: Math.min(1, -vn / (C.V_MAX * K)) });
          }
        }
      }
    }

    if (maps) mapPhysics(m); // 나무, 벌집, 솟는 벽, 덩굴, 굴뚝, 소용돌이
    if (maps && m.logs && m.logs.length) logPhysics(m, decel, damp); // 벌목: 굴러가는 나무

    // 지뢰: 누구 돌이든 닿으면 터져 둘레를 밀어내고 사라진다
    var mines = spotItems(m, 'mine');
    if (mines) {
      for (var mi = 0; mi < mines.length; mi++) {
        var mn = mines[mi];
        var hitMine = stones.some(function (st) {
          if (!st.alive) return false;
          var ex = st.x - mn.x, ey = st.y - mn.y, er = st.r + mn.r;
          return ex * ex + ey * ey < er * er;
        });
        if (!hitMine) continue;
        mn.entry.used = true;
        var mv = BY_ID.mine.value;
        explode(m, mn.x, mn.y, mv.blastR * m.settings.stoneRadius, mv.blastSpeed);
        emit(m, { type: 'mine', x: mn.x, y: mn.y, r: mv.blastR * m.settings.stoneRadius, player: mn.owner });
      }
    }

    // 선물: 돌이 닿으면 열린다. 막지는 않는다
    if (m.gifts && m.gifts.length) {
      var gReach = giftRadius(m) * 0.8;
      for (var gi = m.gifts.length - 1; gi >= 0; gi--) {
        var gf = m.gifts[gi];
        for (i = 0; i < stones.length; i++) {
          s = stones[i];
          if (!s.alive || s.pendingFall || s.clone) continue;
          var gdx = s.x - gf.x, gdy = s.y - gf.y, gR = s.r + gReach;
          if (gdx * gdx + gdy * gdy < gR * gR) { openGift(m, gi, s); break; }
        }
      }
    }

    var holes = holesOf(m); // 구멍. 없으면 null
    // 울타리(내 쪽 가장자리의 벽)와 판 덤(상대 쪽 가장자리가 깎임). 새 증강을 넣은 경기에서만
    var newRules = newOn(m); // 증강 시험판에서도 울타리를 쳐 볼 수 있다
    var fence0 = newRules && fenceUp(m, 0), fence1 = newRules && fenceUp(m, 1);
    var cutB = newRules ? edgeCut(m, 0) : 0, cutT = newRules ? edgeCut(m, 1) : 0;
    for (i = 0; i < stones.length; i++) {
      s = stones[i];
      if (!s.alive) continue;
      if (!isFinite(s.x) || !isFinite(s.y) || !isFinite(s.vx) || !isFinite(s.vy)) {
        throw new Error('돌 위치가 숫자가 아니다: ' + s.id);
      }
      if ((fence0 && s.y + s.r > H && s.vy > 0) || (fence1 && s.y - s.r < 0 && s.vy < 0)) {
        // 울타리: 닿은 돌은 빠지지 않고 튕겨 나온다. 세게(40 넘게) 맞을 때마다 한 번 깎이고 두 번이면 부서진다
        var fp = s.vy > 0 ? 0 : 1;
        var speedIn = Math.abs(s.vy);
        if (m.shot && m.shot.sled && s.id === m.shot.stoneId) m.shot.sled = false;
        s.y = fp === 0 ? H - s.r : s.r;
        s.vy = -s.vy * BY_ID.fence.value.bounce;
        if (speedIn > 40) {
          var fm = memOf(m.roundMem, fp, 'fence');
          fm.hits = (fm.hits || 0) + 1;
          emit(m, { type: 'fenceHit', player: fp, x: s.x, y: fp === 0 ? H : 0, hits: fm.hits, broken: fm.hits >= BY_ID.fence.value.hits });
          if (fp === 0) fence0 = fenceUp(m, 0);
          else fence1 = fenceUp(m, 1);
        }
      }
      var moving = s.vx !== 0 || s.vy !== 0;
      // 판 덤으로 깎인 띠는 움직이는 돌만 빠뜨린다(가만히 있던 돌은 밀려야 빠진다)
      var gone = s.x < 0 || s.x > W || s.y < (moving ? cutT : 0) || s.y > H - (moving ? cutB : 0);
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
    if (m.logs && m.logs.length) return false; // 굴러가는 나무가 멈출 때까지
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
      settleLogs(m);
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
    var lostNow = [0, 0], crownFell = [false, false]; // 7판: 이번 샷에 실제로 잃은 돌(끝장), 왕관 돌
    out.forEach(function (s) {
      var saved = runHook(m, s.owner, 'fall', s, true).some(Boolean);
      if (!saved && m.mode === 'match' && synergy(m, s.owner, 'survive')) {
        // 생존 덤: 판마다 내 첫 탈락이 한 번 무효(낙하산과 겹치면 두 번)
        var sm = memOf(m.roundMem, s.owner, 'synSurvive');
        if (!sm.used) {
          sm.used = true;
          placeAtEdge(m, s);
          emit(m, { type: 'augment', id: null, player: s.owner, text: '생존 덤! 돌이 돌아왔다', x: s.x, y: s.y });
          saved = true;
        }
      }
      if (saved && s.alive) {
        emit(m, { type: 'saved', player: s.owner, stoneId: s.id, x: s.x, y: s.y });
        return;
      }
      s.pendingFall = false;
      s.alive = false;
      lostNow[s.owner]++;
      if (s.aug === 'crown') crownFell[s.owner] = true;
      if (m.turnLoss) m.turnLoss[s.owner] = true;
      if (s.owner === shot.player) shot.ownFell++;
      else shot.oppFell++;
      if (newOn(m) && m.revenge && owns(m, s.owner, 'revenge')) {
        // 앙갚음: 내 돌이 떨어질 때마다 다음 한 방이 세진다
        m.revenge[s.owner] = Math.min(BY_ID.revenge.value.max, m.revenge[s.owner] + 1);
        emit(m, { type: 'revenge', player: s.owner, stack: m.revenge[s.owner] });
      }
      emit(m, { type: 'fall', player: s.owner, stoneId: s.id, x: s.fallX, y: s.fallY });
    });

    m.lastShot = shot;

    // 증강 시험판: 차례와 승패가 없다. 연타는 알림만 보인다.
    if (m.mode === 'sandbox') {
      dropClones();
      if (prismOn(m)) {
        // 시험판에는 차례가 없어 샷마다 한 차례로 센다(큰 흔들림은 고른 뒤 첫 샷이 끝나면, 상어는 세 샷마다)
        if (m.quake) runQuake(m);
        tickShark(m);
      }
      runHook(m, shot.player, 'afterShot', null, true);
      m.turnMem[shot.player] = {};
      m.shot = null;
      m.phase = 'aim';
      emit(m, { type: 'turn', player: m.turn });
      turnStart(m);
      return;
    }

    // 3. 승패. 살얼음을 켠 경기는 한 판 한도(THIN_BY 의 limit 샷)에 닿으면 남은 돌이 많은 쪽이 가져가고, 같으면 그 판을 다시 한다
    if (m.roundShots !== undefined) m.roundShots++;
    var a0 = aliveCount(m, 0);
    var a1 = aliveCount(m, 1);
    var atLimit = thinOn(m) && m.roundShots >= thinLimitOf(m) && a0 > 0 && a1 > 0;
    // 7판: 왕관 돌이 빠지면 그 주인이, 끝장이 걸린 판은 이번 샷에 돌을 더 많이 잃은 쪽(같으면 친 사람)이 진다
    if (prismOn(m)) {
      var forcedLoser = null, why = null;
      if (crownFell[0] || crownFell[1]) { forcedLoser = crownFell[0] && crownFell[1] ? shot.player : crownFell[0] ? 0 : 1; why = 'crown'; }
      else if (m.sudden && (lostNow[0] || lostNow[1])) { forcedLoser = lostNow[0] > lostNow[1] ? 0 : lostNow[1] > lostNow[0] ? 1 : shot.player; why = 'sudden'; }
      if (forcedLoser !== null) {
        dropClones();
        endRound(m, 1 - forcedLoser, false, false, why);
        return;
      }
    }
    if (a0 === 0 || a1 === 0 || atLimit) {
      m.shot = null;
      dropClones();
      if ((a0 === 0 && a1 === 0) || (atLimit && a0 === a1)) {
        endRound(m, null, true, atLimit);
        return;
      }
      endRound(m, atLimit ? (a0 > a1 ? 0 : 1) : a0 > 0 ? 0 : 1, false, atLimit);
      return;
    }

    // 살얼음: 단계가 오르면 알린다(다음 샷부터 미끄러워진다)
    if (thinOn(m)) {
      var lv = thinLevelFor(m.roundShots, m);
      if (lv > (m.thinLevel || 0)) {
        m.thinLevel = lv;
        emit(m, { type: 'thinIce', level: lv, shots: m.roundShots, limit: thinLimitOf(m) });
      }
    }

    // 킬하면 고른다: 내 차례에 상대 돌을 실제로 떨어뜨린 샷(낙하산으로 돌아온 돌은 안 센다)
    if (m.killPicks && shot.oppFell > 0) m.killPicks[shot.player]++;
    if (prismOn(m) && m.killPicks && shot.oppFell > 0) {
      // 64 왕관: 왕관 돌로 친 킬은 고르기가 둘
      var cs = stoneById(m, shot.stoneId);
      if (cs && cs.aug === 'crown' && cs.owner === shot.player) {
        m.killPicks[shot.player]++;
        emit(m, { type: 'crownKill', player: shot.player, x: cs.x, y: cs.y });
      }
    }
    if (shot.bet) settleBet(m, shot);

    // 4. 연타 같은 afterShot
    var extra = runHook(m, shot.player, 'afterShot', null, true).some(function (r) { return r && r.extraShot; });
    m.shot = null;

    // 5. 차례 넘기기. 차례가 끝났으면 판 중간 고르기를 볼 때다
    if (!extra) {
      dropClones();
      if (m.roundTurns) m.roundTurns[m.turn]++;
      var ended = m.turn;
      m.turn = 1 - m.turn;
      m.turnMem[m.turn] = {};
      tickGifts(m);
      tickWalls(m); // 솟는 벽(맵 요소를 넣은 경기만)
      // 7판: 큰 흔들림(상대 차례가 한 번 지난 뒤), 상어. 이 탈락으로는 고르기가 안 열린다
      var pt = prismOn(m) ? prismTurnPassInfo(m, ended) : null;
      if (pt && prismEndCheck(m, pt.lost, pt.by, pt.reason)) return;
    }
    m.phase = 'aim';
    if (!extra && openPick(m, midPickers(m), true)) return;
    emit(m, { type: 'turn', player: m.turn, extra: extra });
    if (!extra) turnStart(m);
  }

  // ---------- 증강 시험판 ----------

  function createSandbox(settings, seed) {
    var m = baseMatch(settings, seed, 'sandbox');
    m.sandboxOn = {};
    AUGMENTS.forEach(function (a) { if (!a.excluded && (!a.newSet || newOn(m)) && (!a.prismSet || prismOn(m)) && mapFits(m, a)) m.sandboxOn[a.id] = false; });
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
    if (m.mode !== 'sandbox' || !BY_ID[id] || BY_ID[id].excluded || (BY_ID[id].newSet && !newOn(m)) || (BY_ID[id].prismSet && !prismOn(m)) || !mapFits(m, BY_ID[id])) return false;
    if (m.phase === 'moving') return false;
    m.sandboxOn[id] = !!on;
    m.owned[0] = [];
    m.toggles[0] = {};
    m.stones = m.stones.filter(function (st) { return !st.extra; }); // 지원군 돌은 다시 놓는다
    if (prismOn(m)) {
      // 프리즘은 다시 줄 때 새로 건다(자루 선물은 다시 떨어진다). 끈 것은 판에서 없앤다
      if (m.gifts) m.gifts = m.gifts.filter(function (g) { return !g.sack; });
      if (!m.sandboxOn.sudden) m.sudden = null;
      if (!m.sandboxOn.shark) m.shark = null;
      m.quake = null;
    }
    var used = {};
    quietSyn = true;
    AUGMENTS.forEach(function (a) {
      if (!m.sandboxOn[a.id] || a.excluded || (a.newSet && !newOn(m)) || (a.prismSet && !prismOn(m)) || !mapFits(m, a)) return;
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
    quietSyn = false;
    checkSynergy(m);
    applyStoneAugments(m);
    if (id === 'dice' && on) turnStart(m); // 주사위를 켜면 바로 굴린다(다른 것을 켤 때는 안 굴린다)
    return true;
  }

  // 증강 시험판의 구멍 자리: 백 돌 앞(판 세로 42%). 막혀 있으면 가까운 빈 자리
  function sandboxSpot(m, id) {
    var want = BY_ID[id] && BY_ID[id].spotKind === 'reinforce' ? { x: W / 2, y: H * 0.62 } : { x: W / 2, y: H * 0.42 }; // 지원군은 흑 쪽 절반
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
    layoutMap(m);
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
    FEEL_KEYS.concat(AIM_KEYS).forEach(function (k) {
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
        name: augName(m, a.id),
        color: a.color,
        mark: a.mark || null,
        stone: o.stone,
        status: status,
        toggle: a.toggle ? { label: a.toggle.label, on: m.toggles[p][a.id] !== false } : null
      };
    });
  }

  var API = {
    // 게임 판 이름. 공개 주소에 새로 올릴 때마다 바꾼다. 두 기기의 판이 다르면 online.js 가 "새로 고침해 주세요"를 띄운다
    BUILD: '2026-12-09c',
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
    spotItems: spotItems,
    windOf: windOf,
    wobbleAngle: wobbleAngle,
    GIFT: GIFT,
    SYN: SYN,
    MAPS: MAPS,
    prismOn: prismOn,
    quakeDist: quakeDist,
    DIRS: DIRS,
    SCATTER: SCATTER,
    mapOn: mapOn,
    mapOf: mapOf,
    mapFits: mapFits,
    augName: augName,
    augText: augText,
    SEA: SEA,
    TREE: TREE,
    WALL: WALL,
    WALL_ANGS: WALL_ANGS,
    stungNow: stungNow,
    itemDist: itemDist,
    newOn: newOn,
    axisCounts: axisCounts,
    synergy: synergy,
    powerMul: powerMul,
    fenceUp: fenceUp,
    edgeCut: edgeCut,
    rerollLimit: rerollLimit,
    THIN: THIN,
    thinLevelFor: thinLevelFor,
    thinLimitOf: thinLimitOf,
    thinOf: thinOf,
    THIN_BY: THIN_BY,
    SIZES: SIZES,
    dims: function (m) { var z = sizeOf(m); return { w: z.w, h: z.h }; },
    thinFactor: thinFactor,
    GIFT_MODES: GIFT_MODES,
    giftRadius: giftRadius,
    giftFree: giftFree,
    aimModeOf: aimModeOf,
    barSpec: barSpec,
    barPos: barPos,
    judgeBar: judgeBar,
    turnDir: turnDir,
    AIM_MODES: AIM_MODES,
    BAR: BAR,
    WOBBLES: WOBBLES,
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
  // 경기(돌 배열이 있는 것)를 첫 인자로 받는 함수는 그 경기의 판 크기로 W, H, K 를 맞춘 뒤 부른다
  Object.keys(API).forEach(function (key) {
    var fn = API[key];
    if (typeof fn !== 'function') return;
    API[key] = function (m) {
      if (m && typeof m === 'object' && Array.isArray(m.stones)) useDims(m);
      return fn.apply(this, arguments);
    };
  });
  return API;
});
