/*
 * 증강 자료. 증강 하나가 한 덩어리다.
 *
 * 덩어리에 쓰는 칸
 *   id, no(augments.md 번호), name, desc(긴 효과 글), short(고르는 카드에 쓰는 두세 줄 글),
 *   grade    'silver' 은 / 'gold' 금(12/8 오후부터 무지개 없음). 고르기가 열릴 때 등급을 굴려 세 장이 같은 등급으로 나온다
 *   axis     축: 'survive' 생존 / 'attack' 공격 / 'board' 판 / 'gamble' 도박
 *   excluded true 면 묶음에서 뺀 것(선택지와 시험판에 안 나온다. 코드는 남긴다)
 *   spotKind 판의 자리에 거는 것의 종류: hole 구멍 / mine 지뢰 / pillar 튕김 기둥 / swamp 늪 / reinforce 지원군
 *            6판: chimney 굴뚝 / raft 뗏목 / whirl 소용돌이 / vine 덩굴 / hive 벌집
 *   map      6판: 맵 요소를 넣은 경기에서 이 맵에서만 뜬다('xmas' 크리스마스 / 'sea' 바다 / 'forest' 숲). mapName·mapDesc·mapShort 는 그 맵에서 쓰는 이름과 글
 *   mapSet   6판에 새로 만든 맵 증강. 설정 "맵 요소: 빼기"면 안 나온다
 *   prismSet 7판 프리즘(grade 'prism'). 설정 "프리즘: 빼기"면 안 나온다. roundOnly 면 판이 바뀌면 사라진다
 *   aim      화면의 겨냥에 거는 값. wobble(흔들림 폭 배수)
 *   target   'stone' 이면 고른 사람이 자기 돌 하나에 붙인다. 'player' 면 사람에게 붙는다.
 *            'spot' 이면 판의 자리 하나에 건다(고르는 자료에 spot: { x, y }, 경기 끝까지 남는다)
 *            'dir' 이면 고른 뒤 방향 하나를 고른다(고르는 자료에 dir: 0 위 / 1 오른쪽 / 2 아래 / 3 왼쪽, 판 좌표)
 *   color    화면에서 이 증강을 나타내는 색
 *   mark     돌에 붙는 증강이면 돌 위에 쓸 글자
 *   trial    true 면 시험 증강. 설정의 "시험 증강 섞기"를 켰을 때만 선택지에 나온다(증강 시험판에서는 늘)
 *   value    그 증강의 숫자 값(plan.md "시험 증강 값"에 같은 값을 적어 둔다)
 *   stone    돌에 붙는 증강의 값. mass(무게 배수), flick(같은 힘에 나가는 속도 배수),
 *            radius(크기 배수), bounceAdd(부딪힐 때 튕김에 더하는 값)
 *   board    판에 거는 값. ice(가진 사람의 상대 쪽 절반 마찰 배수)
 *   toggle   켜고 끄는 단추가 필요하면 { label, default }
 *   hooks    걸리는 지점. 엔진(game.js)이 아래 이름으로 부른다.
 *     contact(ctx, point)  내가 튕긴 돌이 이번 샷에서 처음 다른 돌에 닿았을 때 (내 차례에만)
 *     fall(ctx, stone)     모든 돌이 멈춘 뒤, 이번 샷에 판 밖으로 나간 내 돌마다(나간 순서대로).
 *                          true 를 돌려주면 탈락을 취소한다
 *     afterShot(ctx)       탈락 처리와 승패 확인 뒤, 판이 안 끝났을 때. { extraShot: true } 면 한 번 더 친다
 *                          ctx.shot.oppFell 은 낙하산으로 돌아온 돌을 뺀, 실제로 탈락한 상대 돌 수다
 *     status(ctx)          화면에 붙일 짧은 상태 글
 *     beforeShot(ctx)      누가 치든 돌이 나가기 직전, 두 사람의 증강 모두
 *     bounce(ctx, c)       두 돌이 부딪히기 직전. 숫자를 돌려주면 그 튕김을 쓴다(여럿이면 큰 것)
 *                          c: { a, b, first(친 돌이 이번 샷에 처음 닿음), e }
 *     collide(ctx, c)      두 돌이 부딪힌 직후. 돌의 속도를 바꿀 수 있다. 흑 것 먼저, 그다음 백 것
 *                          c: { a, b, pre: { avx, avy, bvx, bvy }(부딪히기 전 속도), nx, ny(a에서 b 쪽), first }
 *   ctx 에 있는 것: match, player, roundMem(판마다 새로), turnMem(차례마다 새로),
 *     toggleOn, shot(이번 샷 기록), api(엔진이 빌려주는 동작), emit(화면에 알릴 일),
 *     has(id)(이 사람이 그 증강을 가졌나), alive()(이 사람의 남은 돌 수), shotMem()(이번 샷 동안만 쓰는 기록)
 *
 * 증강을 더하거나 뺄 때는 이 파일의 목록만 고친다.
 */
(function (root) {
  // 부딪힌 두 돌 중 이 사람의 돌과 상대 돌. 둘 다 이 사람 것이거나 둘 다 아니면 null
  function mineAndOther(ctx, c) {
    var p = ctx.player;
    if (c.a.owner === p && c.b.owner !== p) return { mine: c.a, other: c.b, sign: 1, pm: { vx: c.pre.avx, vy: c.pre.avy }, po: { vx: c.pre.bvx, vy: c.pre.bvy } };
    if (c.b.owner === p && c.a.owner !== p) return { mine: c.b, other: c.a, sign: -1, pm: { vx: c.pre.bvx, vy: c.pre.bvy }, po: { vx: c.pre.avx, vy: c.pre.avy } };
    return null;
  }
  function myShot(ctx) { return !!(ctx.shot && ctx.shot.player === ctx.player); }

  var AUGMENTS = [
    {
      id: 'heavy',
      no: 1,
      name: '만근추',
      desc: '내 돌 하나가 열두 배 무거워진다. 맞아도 거의 안 밀리고 친 돌이 튕겨 나오지만, 같은 힘에 아주 느리게 나간다.',
      short: '돌 하나가 열두 배 무겁다. 맞아도 거의 안 밀리고, 아주 느리게 나간다.', // 고르는 카드에 쓰는 짧은 글
      grade: 'silver',
      axis: 'survive',
      target: 'stone',
      color: '#b5651d',
      mark: '만',
      stone: { mass: 12, flick: 1 } // 5판: 6 → 12(임시 값, plan.md 5판). 나가는 빠르기는 기본 ÷ √12(약 0.29배)
    },
    {
      id: 'feather',
      no: 2,
      name: '깃털돌',
      desc: '내 돌 하나가 절반으로 가벼워지고, 더 빠르게 쏠 수 있다(발사 속도 한도 1.6배). 맞으면 잘 날아간다.',
      short: '돌 하나가 절반 무게. 1.6배 빠르게 쏜다.', // 고르는 카드에 쓰는 짧은 글
      grade: 'silver',
      axis: 'attack',
      excluded: true, // 묶음에서 뺐다(plan.md 4판). 선택지와 시험판에 안 나온다
      target: 'stone',
      color: '#2aa7c9',
      mark: '깃',
      stone: { mass: 0.5, flick: 1.6 }
    },
    {
      id: 'combo',
      no: 5,
      name: '연타',
      desc: '상대 돌을 떨어뜨리면 한 번 더 친다. 한 차례에 한 번까지.',
      short: '상대 돌을 떨어뜨리면 한 번 더 친다.', // 고르는 카드에 쓰는 짧은 글
      grade: 'gold',
      axis: 'attack',
      target: 'player',
      color: '#7b4fd6',
      hooks: {
        afterShot: function (ctx) {
          if (ctx.shot.oppFell > 0 && !ctx.turnMem.used) {
            ctx.turnMem.used = true;
            var cs = ctx.match.stones[ctx.shot.stoneId];
            ctx.emit({ type: 'augment', id: 'combo', text: '연타! 한 번 더', x: cs && cs.x, y: cs && cs.y });
            return { extraShot: true };
          }
          return null;
        },
        status: function (ctx) {
          return ctx.turnMem.used ? '이번 차례 씀' : '';
        }
      }
    },
    {
      id: 'bomb',
      no: 9,
      name: '폭탄돌',
      desc: '판마다 한 번, 내가 튕긴 돌이 처음 부딪힌 자리에서 터져 둘레의 돌을 모두 밀어낸다. 내 돌도 밀린다.',
      short: '판마다 한 번, 처음 부딪힌 자리에서 터진다.', // 고르는 카드에 쓰는 짧은 글
      grade: 'gold',
      axis: 'attack',
      excluded: true, // 묶음에서 뺐다(plan.md 3판: 한 번에 여럿·크기·무지개). 선택지와 시험판에 안 나온다
      target: 'player',
      color: '#e0422f',
      toggle: { label: '폭탄', default: true },
      hooks: {
        contact: function (ctx, point) {
          if (ctx.roundMem.used || !ctx.toggleOn) return;
          ctx.roundMem.used = true;
          ctx.api.explode(point.x, point.y);
          ctx.emit({ type: 'augment', id: 'bomb', text: '폭탄!', x: point.x, y: point.y });
        },
        status: function (ctx) {
          return ctx.roundMem.used ? '이번 판 씀' : '이번 판 1번';
        }
      }
    },
    {
      id: 'chute',
      no: 14,
      name: '낙하산',
      desc: '판마다 한 번, 내 돌이 처음 떨어질 때 떨어진 쪽 가장자리에 다시 놓인다.',
      short: '판마다 한 번, 떨어진 내 돌이 가장자리로 돌아온다.', // 고르는 카드에 쓰는 짧은 글
      grade: 'gold',
      axis: 'survive',
      target: 'player',
      color: '#2e9e5b',
      hooks: {
        fall: function (ctx, stone) {
          if (ctx.roundMem.used) return false;
          ctx.roundMem.used = true;
          ctx.api.placeAtEdge(stone);
          ctx.emit({ type: 'augment', id: 'chute', text: '낙하산! 돌이 돌아왔다', x: stone.x, y: stone.y });
          return true;
        },
        status: function (ctx) {
          return ctx.roundMem.used ? '이번 판 씀' : '이번 판 1번';
        }
      }
    },

    // ---------- 시험 증강(augments.md 후보. 쳐 보고 고르게 기본으로 꺼 둔다) ----------
    {
      id: 'sticky',
      no: 10,
      name: '찰떡',
      desc: '내 돌이 상대 돌을 치면 그 자리에 멈추고 힘을 전부 넘긴다.',
      short: '상대 돌을 치면 내 돌은 서고 힘을 다 넘긴다.', // 고르는 카드에 쓰는 짧은 글
      grade: 'gold',
      axis: 'attack',
      trial: true,
      target: 'player',
      color: '#c2185b',
      hooks: {
        // 내 차례에 내 돌이 상대 돌을 치는 쪽이면, 내 돌은 서고 상대 돌이 내 돌의 운동량을 다 받는다
        collide: function (ctx, c) {
          if (!myShot(ctx)) return;
          var h = mineAndOther(ctx, c);
          if (!h) return;
          if (c.first && ctx.has('pierce')) return; // 처음 맞힌 돌에는 꿰뚫기가 먼저
          var dx = c.nx * h.sign, dy = c.ny * h.sign; // 내 돌에서 상대 돌 쪽
          var um = h.pm.vx * dx + h.pm.vy * dy; // 내 돌이 다가가는 빠르기
          var uo = -(h.po.vx * dx + h.po.vy * dy); // 상대 돌이 다가오는 빠르기
          if (um <= uo) return; // 치인 쪽이면 그대로
          var k = h.mine.mass / h.other.mass;
          h.other.vx = h.po.vx + h.pm.vx * k;
          h.other.vy = h.po.vy + h.pm.vy * k;
          h.mine.vx = 0;
          h.mine.vy = 0;
          var mem = ctx.shotMem();
          if (!mem.told) {
            mem.told = true;
            ctx.emit({ type: 'augment', id: 'sticky', text: '찰떡! 힘을 다 넘겼다', x: h.mine.x, y: h.mine.y });
          }
        }
      }
    },
    {
      id: 'pierce',
      no: 11,
      name: '꿰뚫기',
      desc: '처음 맞힌 돌을 밀고도 속도가 거의 줄지 않는다.',
      short: '처음 맞힌 돌을 밀고도 거의 그대로 간다.', // 고르는 카드에 쓰는 짧은 글
      grade: 'gold',
      axis: 'attack',
      trial: true,
      excluded: true, // 묶음에서 뺐다(plan.md 4판)
      target: 'player',
      color: '#00897b',
      value: { keep: 0.9 },
      hooks: {
        // 내가 튕긴 돌이 이번 샷에서 처음 부딪히면, 맞은 돌은 보통처럼 밀리고 내 돌은 부딪히기 전 속도의 90%로 계속 간다
        collide: function (ctx, c) {
          if (!c.first || !myShot(ctx)) return;
          var keep = ctx.aug.value.keep;
          if (c.a.id === ctx.shot.stoneId) { c.a.vx = c.pre.avx * keep; c.a.vy = c.pre.avy * keep; }
          else if (c.b.id === ctx.shot.stoneId) { c.b.vx = c.pre.bvx * keep; c.b.vy = c.pre.bvy * keep; }
          else return;
          var ps = c.a.id === ctx.shot.stoneId ? c.a : c.b;
          ctx.emit({ type: 'augment', id: 'pierce', text: '꿰뚫기!', x: ps.x, y: ps.y });
        }
      }
    },
    {
      id: 'rubber',
      no: 4,
      name: '고무돌',
      desc: '내 돌 하나가 부딪히면 세게 튕겨 나온다.',
      short: '돌 하나가 부딪히면 세게 튕겨 나온다.', // 고르는 카드에 쓰는 짧은 글
      grade: 'silver',
      axis: 'gamble',
      trial: true,
      excluded: true, // 묶음에서 뺐다(plan.md 4판)
      target: 'stone',
      color: '#f57c00',
      mark: '고',
      stone: { mass: 1, flick: 1, bounceAdd: 0.95 } // 튕김 0.85 + 0.95 = 1.8. 치면 뒤로 튀어나오고, 맞으면 크게 날아간다
    },
    {
      id: 'king',
      no: 3,
      name: '왕돌',
      desc: '내 돌 하나가 1.5배 커진다. 표적도 커진다.',
      short: '돌 하나가 1.5배 커진다. 표적도 커진다.', // 고르는 카드에 쓰는 짧은 글
      grade: 'gold',
      axis: 'attack',
      excluded: true, // 묶음에서 뺐다(plan.md 3판: 한 번에 여럿·크기·무지개). 선택지와 시험판에 안 나온다
      trial: true,
      target: 'stone',
      color: '#8e24aa',
      mark: '왕',
      stone: { mass: 1, flick: 1, radius: 1.5 } // 크기만 커지고 무게는 그대로
    },
    {
      id: 'lastStand',
      no: 20,
      name: '배수진',
      desc: '내 돌이 둘 이하로 남으면 남은 돌이 모두 네 배 무거워진다.',
      short: '내 돌이 둘 이하면 모두 네 배 무겁다.', // 고르는 카드에 쓰는 짧은 글
      grade: 'silver',
      axis: 'survive',
      trial: true,
      target: 'player',
      color: '#6d4c41',
      value: { at: 2, mass: 4 }, // 5판: 2 → 4(임시 값). 만근추(12배)와 겹치면 더 큰 쪽 하나만
      hooks: {
        // 누가 치든 돌이 나가기 직전에 본다. 내 돌이 2개 이하면 무게 2배. 이미 더 무거운 돌(만근추 6배)은 그대로
        beforeShot: function (ctx) {
          var v = ctx.aug.value;
          if (ctx.alive() > v.at) return;
          ctx.match.stones.forEach(function (st) {
            if (st.owner === ctx.player && st.alive && st.mass < v.mass) st.mass = v.mass;
          });
        },
        status: function (ctx) {
          return ctx.alive() <= ctx.aug.value.at ? '켜짐' : '돌 2개 이하에서';
        }
      }
    },
    {
      id: 'lastOne',
      no: 21,
      name: '마지막 한 알',
      desc: '내 돌이 하나 남으면 한 차례에 두 번 친다.',
      short: '내 돌이 하나 남으면 한 차례에 두 번 친다.', // 고르는 카드에 쓰는 짧은 글
      grade: 'gold',
      axis: 'attack',
      excluded: true, // 묶음에서 뺐다(plan.md 3판: 한 번에 여럿·크기·무지개). 선택지와 시험판에 안 나온다
      trial: true,
      target: 'player',
      color: '#d4a017',
      hooks: {
        afterShot: function (ctx) {
          if (ctx.alive() === 1 && !ctx.turnMem.used) {
            ctx.turnMem.used = true;
            var ls = ctx.match.stones[ctx.shot.stoneId];
            ctx.emit({ type: 'augment', id: 'lastOne', text: '마지막 한 알! 한 번 더', x: ls && ls.x, y: ls && ls.y });
            return { extraShot: true };
          }
          return null;
        },
        status: function (ctx) {
          return ctx.turnMem.used ? '이번 차례 씀' : '';
        }
      }
    },
    {
      id: 'domino',
      no: 13,
      name: '도미노',
      desc: '내 돌에 맞은 상대 돌이 다른 돌을 칠 때 힘이 줄지 않는다.',
      short: '맞은 상대 돌이 다른 돌을 칠 때 힘이 안 준다.', // 고르는 카드에 쓰는 짧은 글
      grade: 'gold',
      axis: 'attack',
      trial: true,
      target: 'player',
      color: '#3949ab',
      value: { bounce: 1 },
      hooks: {
        // 내 차례에 내 돌에 맞은 상대 돌을 기억했다가, 그 돌이 내 것이 아닌 돌을 칠 때 튕김을 1로(힘이 안 줄게)
        bounce: function (ctx, c) {
          if (!myShot(ctx)) return null;
          var hit = ctx.shotMem().hit;
          if (!hit) return null;
          var p = ctx.player;
          if ((hit[c.a.id] && c.b.owner !== p) || (hit[c.b.id] && c.a.owner !== p)) return ctx.aug.value.bounce;
          return null;
        },
        collide: function (ctx, c) {
          if (!myShot(ctx)) return;
          var h = mineAndOther(ctx, c);
          if (!h) return;
          var mem = ctx.shotMem();
          if (!mem.hit) mem.hit = {};
          mem.hit[h.other.id] = true;
        }
      }
    },
    {
      id: 'ice',
      no: 16,
      map: 'xmas', // 6판: 맵 요소를 넣으면 크리스마스 맵에서만 뜬다
      name: '얼음판',
      desc: '상대 쪽 절반이 미끄러워진다.',
      short: '상대 쪽 절반이 미끄러워진다.', // 고르는 카드에 쓰는 짧은 글
      grade: 'silver',
      axis: 'board',
      trial: true,
      target: 'player',
      color: '#4fc3f7',
      board: { ice: 0.35 } // 상대 쪽 절반에서 마찰이 0.35배. 누구 돌이든, 누구 차례든
    },
    {
      id: 'hole',
      no: 17,
      map: 'xmas',
      name: '구멍',
      desc: '내가 고른 자리에 구멍 하나를 뚫는다. 누구 돌이든 빠지면 떨어진 것이다.',
      short: '고른 자리에 구멍. 누구 돌이든 빠지면 탈락.', // 고르는 카드에 쓰는 짧은 글
      grade: 'gold',
      axis: 'board',
      trial: true,
      target: 'spot', // 고른 뒤 판에서 자리를 누른다
      spotKind: 'hole',
      placeVerb: '뚫을',
      color: '#5d4037',
      mark: '구',
      value: { r: 1.1 } // 구멍 반지름은 돌 반지름의 1.1배. 돌 가운데가 구멍 안에 들어가면 떨어진다
    },
    {
      id: 'clone',
      no: 12,
      name: '분신',
      desc: '판마다 한 번, 튕긴 돌이 둘로 갈라져 나란히 나간다. 갈라진 하나는 차례가 끝나면 사라진다.',
      short: '판마다 한 번, 튕긴 돌이 둘로 갈라져 나간다.', // 고르는 카드에 쓰는 짧은 글
      grade: 'gold',
      axis: 'attack',
      excluded: true, // 묶음에서 뺐다(plan.md 3판: 한 번에 여럿·크기·무지개). 선택지와 시험판에 안 나온다
      trial: true,
      target: 'player',
      color: '#7cb342',
      toggle: { label: '분신', default: true },
      hooks: {
        // 내가 칠 때 판마다 한 번, 튕긴 돌 옆에 같은 돌을 하나 더 놓아 같이 보낸다(옆자리가 막혀 있으면 이번에는 안 쓴다).
        // 분신은 칠 수 없고, 떨어지면 바로, 서 있으면 차례가 끝날 때 없어진다(game.js resolveShot)
        beforeShot: function (ctx) {
          if (!myShot(ctx) || ctx.roundMem.used || !ctx.toggleOn) return;
          var s = ctx.match.stones[ctx.shot.stoneId];
          if (ctx.api.spawnClone(s)) {
            ctx.roundMem.used = true;
            ctx.emit({ type: 'augment', id: 'clone', text: '분신!', x: s.x, y: s.y });
          }
        },
        status: function (ctx) {
          return ctx.roundMem.used ? '이번 판 씀' : '이번 판 1번';
        }
      }
    },
    // ---------- 12/8 실험판: 판을 바꾸는 증강과 침착 ----------
    {
      id: 'wind',
      no: 30,
      map: 'sea',
      mapName: '물살', // 6판 바다 맵에서 쓰는 이름과 글
      mapDesc: '판 전체에 내 쪽에서 상대 쪽으로 물살이 흐른다. 구르는 돌은 누구 것이든 상대 쪽 가장자리로 계속 조금 밀린다. 둘 다 가지면 서로 지워진다.',
      mapShort: '구르는 돌이 모두 상대 쪽으로 조금씩 떠밀린다.',
      name: '뒷바람',
      desc: '판 전체에 내 쪽에서 상대 쪽으로 바람이 분다. 구르는 돌은 누구 것이든 상대 쪽 가장자리로 계속 조금 밀린다. 둘 다 가지면 서로 지워진다.',
      short: '구르는 돌이 모두 상대 쪽으로 조금씩 밀린다.',
      grade: 'silver',
      axis: 'board',
      trial: true,
      target: 'player',
      color: '#26a69a',
      board: { wind: 60 } // 구르는 돌에 더하는 가속(판 단위/초²). 그 자리 마찰의 80%를 넘지 않는다
    },
    {
      id: 'mine',
      no: 52,
      map: 'sea',
      mapName: '기뢰',
      mapDesc: '고른 자리에 기뢰를 띄운다. 둘 다에게 보인다. 누구 돌이든 닿으면 터져 둘레의 돌을 밀어내고 사라진다.',
      mapShort: '고른 자리에 기뢰. 닿으면 터져 둘레를 밀어낸다.',
      name: '지뢰',
      desc: '고른 자리에 지뢰를 놓는다. 둘 다에게 보인다. 누구 돌이든 닿으면 터져 둘레의 돌을 밀어내고 사라진다.',
      short: '고른 자리에 지뢰. 닿으면 터져 둘레를 밀어낸다.',
      grade: 'gold',
      axis: 'board',
      trial: true,
      target: 'spot',
      spotKind: 'mine',
      color: '#d84315',
      mark: '뢰',
      value: { r: 0.7, blastR: 3.0, blastSpeed: 400 } // 지뢰 반지름(돌 반지름 배), 터지는 범위(돌 반지름 배, 폭탄돌 4.5보다 작게), 한가운데 세기
    },
    {
      id: 'pillar',
      no: 29,
      map: 'forest',
      mapName: '튕김 버섯',
      mapDesc: '고른 자리에 안 움직이는 버섯이 돋는다. 닿은 돌은 들어온 것보다 세게 튕겨 나간다.',
      mapShort: '고른 자리에 버섯. 닿으면 더 세게 튕겨 나간다.',
      name: '튕김 기둥',
      desc: '고른 자리에 안 움직이는 기둥을 박는다. 닿은 돌은 들어온 것보다 세게 튕겨 나간다.',
      short: '고른 자리에 기둥. 닿으면 더 세게 튕겨 나간다.',
      grade: 'gold',
      axis: 'board',
      trial: true,
      target: 'spot',
      spotKind: 'pillar',
      color: '#78909c',
      mark: '기',
      value: { r: 0.9, bounce: 1.3 } // 기둥 반지름(돌 반지름 배), 튕겨 나가는 빠르기(들어온 것의 1.3배)
    },
    {
      id: 'swamp',
      no: 51,
      map: 'forest',
      name: '늪',
      desc: '고른 자리에 웅덩이를 놓는다. 그 위에서는 돌이 거의 미끄러지지 않아, 들어온 돌이 선다.',
      short: '고른 자리에 늪. 들어온 돌이 선다.',
      grade: 'gold',
      axis: 'board',
      trial: true,
      target: 'spot',
      spotKind: 'swamp',
      color: '#6d8b3a',
      mark: '늪',
      value: { r: 1.7, friction: 8 } // 늪 반지름(돌 반지름 배), 그 위 마찰(보통의 8배)
    },
    {
      id: 'calm',
      no: 42,
      name: '침착',
      desc: '방향이 덜 빗나간다. 흔들리는 화살표는 절반만 흔들리고, 타이밍 막대는 가운데 칸이 1.6배 넓다.',
      short: '화살표가 절반만 흔들리고, 막대 가운데 칸이 넓다.',
      grade: 'silver',
      axis: 'attack',
      trial: true,
      target: 'player',
      color: '#5c6bc0',
      aim: { wobble: 0.5, zone: 1.6 } // 흔들림 폭 배수, 타이밍 막대 가운데 칸 배수(화면이 쓴다)
    },

    // ---------- 5판 뒷부분: 새 증강 다섯(임시 묶음, plan.md 5판 뒷부분). 설정 "새 증강: 빼기"면 묶음에서 빠진다 ----------
    {
      id: 'dice',
      no: 38,
      name: '주사위',
      desc: '내 차례가 시작될 때 주사위가 구른다. 그 차례의 힘이 눈에 따라 바뀐다: 1 ×0.5, 2 ×0.75, 3 ×1, 4 ×1.5, 5 ×2, 6 ×3. 눈을 보고 겨냥한다.',
      short: '내 차례마다 주사위. 힘이 0.5배~3배.',
      grade: 'silver',
      axis: 'gamble',
      newSet: true,
      target: 'player',
      color: '#8e24aa',
      value: { mul: [0.5, 0.75, 1, 1.5, 2, 3] }, // 눈 1~6의 힘 배수
      hooks: {
        status: function (ctx) {
          var d = ctx.match.dice;
          return d && d.player === ctx.player ? '눈 ' + d.face + ' · 힘 ×' + d.mul : '';
        }
      }
    },
    {
      id: 'revenge',
      no: 36,
      name: '앙갚음',
      desc: '내 돌이 떨어질 때마다 다음 한 방이 1.5배씩 세진다(네 번까지 쌓인다). 한 번 치면 사라진다.',
      short: '내 돌이 떨어질 때마다 다음 한 방이 1.5배씩.',
      grade: 'silver',
      axis: 'gamble',
      newSet: true,
      target: 'player',
      color: '#c62828',
      value: { mul: 1.5, max: 4 },
      hooks: {
        status: function (ctx) {
          var n = (ctx.match.revenge || [0, 0])[ctx.player] || 0;
          return n ? '다음 한 방 ×' + Math.round(Math.pow(1.5, n) * 100) / 100 : '쌓인 것 없음';
        }
      }
    },
    {
      id: 'bet',
      no: 49,
      name: '판돈',
      desc: '치기 전에 "걸기"를 켤 수 있다. 걸면 타이밍 막대가 훨씬 어렵다(가운데 칸이 좁고 빠르다). 그 한 방으로 상대 돌을 떨어뜨리면 증강을 둘 고르고, 못 하면 가진 증강 하나를 잃는다(판돈 말고 다른 것부터).',
      short: '걸고 치면: 킬하면 증강 둘, 못 하면 하나 잃는다.',
      grade: 'gold',
      axis: 'gamble',
      newSet: true,
      target: 'player',
      color: '#f9a825',
      toggle: { label: '걸기', default: false },
      value: { zone: 0.45, period: 0.6, wobble: 2 }, // 걸었을 때 가운데 칸 배수, 한 번 왔다 갔다 하는 시간 배수, 흔들리는 화살표 폭 배수
      hooks: {
        status: function (ctx) { return ctx.toggleOn ? '걸었다' : ''; }
      }
    },
    {
      id: 'reinforce',
      no: 19,
      name: '지원군',
      desc: '고르면 내 쪽 절반의 원하는 자리에 내 돌 하나를 더 놓는다.',
      short: '내 쪽 절반에 돌 하나를 더 놓는다.',
      grade: 'gold',
      axis: 'survive',
      newSet: true,
      target: 'spot',
      spotKind: 'reinforce',
      placeVerb: '놓을',
      color: '#43a047',
      value: { r: 1 } // 놓는 돌의 반지름(돌 반지름 배)
    },
    {
      id: 'fence',
      no: 15,
      name: '울타리',
      desc: '판마다 내 쪽 가장자리에 벽이 선다. 닿은 돌은 빠지지 않고 튕겨 나온다. 두 번 맞으면 부서진다.',
      short: '내 쪽 가장자리에 벽. 두 번 막는다.',
      grade: 'gold',
      axis: 'survive',
      newSet: true,
      target: 'player',
      color: '#8d6e63',
      value: { hits: 2, bounce: 0.85 },
      hooks: {
        status: function (ctx) {
          var h = ctx.roundMem.hits || 0;
          return h >= 2 ? '이번 판 부서짐' : '남은 막이 ' + (2 - h);
        }
      }
    },
    // ---------- 12/9 6판: 맵별 증강(임시로 고른 묶음, 쳐 보고 바꾼다). 설정 "맵 요소: 빼기"면 묶음과 시험판에서 빠진다 ----------
    {
      id: 'chimney',
      no: 53,
      name: '굴뚝',
      desc: '고른 자리와, 판 가운데를 사이에 둔 맞은편 자리에 굴뚝 한 쌍이 생긴다. 움직이는 돌이 한쪽에 들어가면 다른 쪽에서 같은 방향, 같은 빠르기로 나온다. 누구 돌이든 통한다.',
      short: '굴뚝 한 쌍. 한쪽에 들어간 돌이 맞은편에서 나온다.',
      grade: 'gold',
      axis: 'board',
      map: 'xmas',
      mapSet: true,
      target: 'spot',
      spotKind: 'chimney',
      placeVerb: '세울',
      color: '#b23a2e',
      mark: '굴',
      value: { r: 0.95 } // 굴뚝 반지름(돌 반지름 배). 돌 가운데가 들어가면 맞은편으로
    },
    {
      id: 'sled',
      no: 55,
      name: '썰매',
      desc: '띠의 "썰매"를 켜고 치면 그 돌은 돌이나 벽에 닿을 때까지 느려지지 않는다. 아무것도 못 맞히면 그대로 미끄러져 빠진다. 닿은 뒤에는 보통처럼 선다. 한 번 치면 꺼진다.',
      short: '켜고 치면 닿을 때까지 안 느려진다. 못 맞히면 빠진다.',
      grade: 'silver',
      axis: 'attack',
      map: 'xmas',
      mapSet: true,
      target: 'player',
      color: '#e53935',
      toggle: { label: '썰매', default: false },
      hooks: {
        status: function (ctx) { return ctx.toggleOn ? '켰다' : ''; }
      }
    },
    {
      id: 'raft',
      no: 57,
      name: '뗏목',
      desc: '고른 자리에 뗏목이 뜬다. 그 위에서는 물 저항이 없어 크리스마스 판처럼 잘 나간다. 누구 돌이든 통한다.',
      short: '고른 자리에 뗏목. 그 위에서는 물 저항이 없다.',
      grade: 'gold',
      axis: 'board',
      map: 'sea',
      mapSet: true,
      target: 'spot',
      spotKind: 'raft',
      placeVerb: '띄울',
      color: '#a1887f',
      mark: '뗏',
      value: { w: 8, h: 3.4 } // 뗏목 가로·세로(돌 반지름 배. 가로는 돌 지름 넷)
    },
    {
      id: 'whirl',
      no: 58,
      name: '소용돌이',
      desc: '고른 자리에 소용돌이가 돈다. 움직이는 돌이 들어오면 빨려 들어가 한 바퀴 돌고, 아무 방향으로 들어온 빠르기 그대로 튀어나온다. 누구 돌이든 빨린다.',
      short: '고른 자리에 소용돌이. 들어온 돌이 아무 방향으로 튀어나온다.',
      grade: 'gold',
      axis: 'board',
      map: 'sea',
      mapSet: true,
      target: 'spot',
      spotKind: 'whirl',
      placeVerb: '만들',
      color: '#1e88e5',
      mark: '소',
      value: { r: 1.3 } // 소용돌이 반지름(돌 반지름 배)
    },
    {
      id: 'skip',
      no: 60,
      name: '물수제비',
      desc: '내가 친 돌은 물 위를 튀어 가서 물 저항을 안 받는다(크리스마스 판처럼 나간다). 맞은 돌은 물 저항을 받는다.',
      short: '내가 친 돌은 물 저항 없이 튀어 간다.',
      grade: 'gold',
      axis: 'attack',
      map: 'sea',
      mapSet: true,
      target: 'player',
      color: '#0097a7',
      board: { noDrag: true } // 내가 친 돌의 물 저항 배수 1(game.js waterDrag)
    },
    {
      id: 'vine',
      no: 61,
      name: '덩굴',
      desc: '고른 자리에 가로로 덩굴이 쳐진다. 닿은 돌은 튕기지 않고 감겨 그 자리에 선다. 세 번 걸면 끊어진다. 누구 돌이든 걸린다.',
      short: '고른 자리에 덩굴. 닿은 돌이 감겨 선다. 세 번이면 끊어진다.',
      grade: 'gold',
      axis: 'board',
      map: 'forest',
      mapSet: true,
      target: 'spot',
      spotKind: 'vine',
      placeVerb: '칠',
      color: '#2e7d32',
      mark: '덩',
      value: { len: 0.35, thick: 0.3, hits: 3 } // 길이(판 폭의 몫), 반 두께(돌 반지름 배), 끊어질 때까지 거는 수
    },
    {
      id: 'hive',
      no: 62,
      name: '벌집',
      desc: '고른 자리에 벌집이 달린다. 안 움직이고 닿으면 튕긴다. 벌집을 건드린 돌의 주인은 자기 다음 차례에 타이밍 막대가 두 배 빨라지고 가운데 칸이 절반이 된다.',
      short: '고른 자리에 벌집. 건드린 사람은 다음 차례 막대가 어렵다.',
      grade: 'gold',
      axis: 'board',
      map: 'forest',
      mapSet: true,
      target: 'spot',
      spotKind: 'hive',
      placeVerb: '달',
      color: '#f9a825',
      mark: '벌',
      value: { r: 0.9, zone: 0.5, period: 0.5, wobble: 2 } // 반지름(돌 반지름 배), 쏘인 차례의 가운데 칸 배수, 왔다 갔다 시간 배수, 흔들리는 화살표 폭 배수
    },

    // ---------- 12/9 7판: 프리즘(임시 묶음, plan.md 7판). 판 전체에 큰 일이 벌어지고 고른 사람도 같이 걸린다. 설정 "프리즘: 빼기"면 안 나온다 ----------
    // roundOnly: 판이 바뀌면 사라진다(경기 끝까지 넘기기여도)
    {
      id: 'crown',
      no: 64,
      name: '왕관',
      desc: '내 돌 하나에 왕관을 씌운다. 왕관 돌을 쳐서 상대 돌을 떨어뜨리면 그 킬의 고르기가 둘이 된다. 왕관 돌이 떨어지면 그 판을 바로 진다. 판이 바뀌면 사라진다.',
      short: '왕관 돌로 킬하면 고르기 둘. 왕관 돌이 빠지면 그 판을 진다.',
      grade: 'prism',
      axis: 'gamble',
      prismSet: true,
      roundOnly: true,
      target: 'stone',
      color: '#ffb300',
      mark: '왕',
      stone: { mass: 1, flick: 1 }
    },
    {
      id: 'sudden',
      no: 65,
      name: '끝장',
      desc: '고르는 순간부터 이 판은 다음에 돌을 잃는 사람이 진다(누가 쳤든). 한 샷에 둘 다 잃으면 더 많이 잃은 쪽이, 같으면 친 사람이 진다. 낙하산 등으로 돌아온 돌은 안 센다.',
      short: '이 판은 다음에 돌을 잃는 사람이 진다.',
      grade: 'prism',
      axis: 'gamble',
      prismSet: true,
      roundOnly: true,
      target: 'player',
      color: '#d50000',
      hooks: {
        status: function (ctx) { return ctx.match.sudden ? '다음에 잃으면 진다' : ''; }
      }
    },
    {
      id: 'shark',
      no: 70,
      name: '상어',
      desc: '이 판 끝까지 상어 지느러미가 판 둘레를 돈다. 차례가 세 번 넘어갈 때마다 가장자리에 가장 가까운 돌 하나를 물어 간다(누구 돌이든). 물기 한 차례 전에 그 돌에 표시가 뜬다. 이 탈락으로는 고르기가 안 열린다.',
      short: '세 차례마다 가장자리에 가장 가까운 돌을 상어가 물어 간다.',
      grade: 'prism',
      axis: 'board',
      map: 'sea',
      mapSet: true,
      prismSet: true,
      roundOnly: true,
      target: 'player',
      color: '#546e7a',
      value: { every: 3 }, // 차례가 몇 번 넘어갈 때마다 무나
      hooks: {
        status: function (ctx) { var sh = ctx.match.shark; return sh ? '다음 물기까지 ' + (3 - (sh.turns % 3)) + '차례' : ''; }
      }
    },
    {
      id: 'quake',
      no: 66,
      name: '큰 흔들림',
      mapNames: { xmas: '눈사태', sea: '해일', forest: '돌풍' }, // 맵마다 이름과 그림이 다르다
      desc: '밀 방향 하나를 고른다. 판 가장자리에 예고가 뜨고, 상대 차례가 한 번 지난 뒤 판 위의 모든 돌(내 돌도)이 그 방향으로 돌 지름 둘만큼 밀린다. 가장자리를 넘으면 빠진다. 벽과 나무에 막히면 거기서 선다.',
      short: '상대 차례 뒤 모든 돌이 고른 방향으로 크게 밀린다.',
      grade: 'prism',
      axis: 'board',
      prismSet: true,
      roundOnly: true,
      target: 'dir', // 고른 뒤 판에서 밀 방향을 누른다(판 가운데에서 누른 쪽)
      placeVerb: '밀',
      color: '#5e35b1',
      value: { dist: 4, back: 0.9 } // 미는 거리: 돌 반지름의 4배(지름 둘). 뒷줄 돌이 안 빠지게 뒷줄 거리의 0.9배를 넘지 않는다
    },
    {
      id: 'sack',
      no: 68,
      name: '산타 자루',
      desc: '판의 빈 자리에 선물 다섯이 더 떨어진다. 이 다섯은 금 증강을 준다. 다섯 가운데 하나는 석탄이라 연 사람이 가진 증강 하나를 잃는다. 겉으로는 구별되지 않는다. 누구 돌이든 연다.',
      short: '금 선물 다섯이 떨어진다. 하나는 석탄(증강 하나를 잃는다).',
      grade: 'prism',
      axis: 'gamble',
      map: 'xmas',
      mapSet: true,
      prismSet: true,
      roundOnly: true,
      target: 'player',
      color: '#c62828',
      value: { count: 5, band: [0.2, 0.8] }
    },
    {
      id: 'lumber',
      no: 72,
      name: '벌목',
      desc: '이 판 끝까지, 내가 친 돌이 나무를 맞히면 나무가 뽑혀 그 방향으로 굴러간다. 굴러가는 나무는 닿는 돌을 누구 것이든 민다. 멈추면 그 자리에 다시 나무로 서고, 판 밖으로 나가면 사라진다.',
      short: '내가 친 돌이 나무를 맞히면 나무가 뽑혀 굴러간다.',
      grade: 'prism',
      axis: 'attack',
      map: 'forest',
      mapSet: true,
      prismSet: true,
      roundOnly: true,
      target: 'player',
      color: '#6d4c41',
      board: { lumber: true },
      value: { mass: 3 } // 굴러가는 나무의 무게(돌의 배)
    }
  ];

  if (typeof module === 'object' && module.exports) module.exports = AUGMENTS;
  else root.ALKKAGI_AUGMENTS = AUGMENTS;
})(this);
