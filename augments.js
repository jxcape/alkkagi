/*
 * 증강 자료. 증강 하나가 한 덩어리다.
 *
 * 덩어리에 쓰는 칸
 *   id, no(augments.md 번호), name, desc(긴 효과 글), short(고르는 카드에 쓰는 두세 줄 글),
 *   grade    'silver' 은 / 'gold' 금 / 'prism' 무지개(augments.md 등급, 임시). 색으로만 보인다. 나오는 비율에는 안 쓴다
 *   target   'stone' 이면 고른 사람이 자기 돌 하나에 붙인다. 'player' 면 사람에게 붙는다.
 *            'spot' 이면 판의 자리 하나에 건다(고르는 자료에 spot: { x, y }, 경기 끝까지 남는다)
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
      name: '차돌',
      desc: '내 돌 하나가 두 배 무거워진다. 맞아도 덜 밀리고, 치면 더 멀리 보낸다.',
      short: '돌 하나가 두 배 무겁다. 덜 밀리고 세게 친다.', // 고르는 카드에 쓰는 짧은 글
      grade: 'silver',
      target: 'stone',
      color: '#b5651d',
      mark: '차',
      stone: { mass: 2, flick: 1 }
    },
    {
      id: 'feather',
      no: 2,
      name: '깃털돌',
      desc: '내 돌 하나가 절반으로 가벼워지고, 더 빠르게 쏠 수 있다(발사 속도 한도 1.6배). 맞으면 잘 날아간다.',
      short: '돌 하나가 절반 무게. 1.6배 빠르게 쏜다.', // 고르는 카드에 쓰는 짧은 글
      grade: 'silver',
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
      grade: 'prism',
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

    // ---------- 시험 증강(augments.md 후보. 오너가 쳐 보고 고르게 기본으로 꺼 둔다) ----------
    {
      id: 'sticky',
      no: 10,
      name: '찰떡',
      desc: '내 돌이 상대 돌을 치면 그 자리에 멈추고 힘을 전부 넘긴다.',
      short: '상대 돌을 치면 내 돌은 서고 힘을 다 넘긴다.', // 고르는 카드에 쓰는 짧은 글
      grade: 'silver',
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
      trial: true,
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
      trial: true,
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
      desc: '내 돌이 둘 이하로 남으면 남은 돌이 모두 차돌이 된다.',
      short: '내 돌이 둘 이하면 모두 차돌이 된다.', // 고르는 카드에 쓰는 짧은 글
      grade: 'gold',
      trial: true,
      target: 'player',
      color: '#6d4c41',
      value: { at: 2, mass: 2 },
      hooks: {
        // 누가 치든 돌이 나가기 직전에 본다. 내 돌이 2개 이하면 무게 2배(차돌과 같은 무게). 이미 차돌이면 그대로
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
      grade: 'prism',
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
      name: '얼음판',
      desc: '상대 쪽 절반이 미끄러워진다.',
      short: '상대 쪽 절반이 미끄러워진다.', // 고르는 카드에 쓰는 짧은 글
      grade: 'silver',
      trial: true,
      target: 'player',
      color: '#4fc3f7',
      board: { ice: 0.35 } // 상대 쪽 절반에서 마찰이 0.35배. 누구 돌이든, 누구 차례든
    },
    {
      id: 'hole',
      no: 17,
      name: '구멍',
      desc: '내가 고른 자리에 구멍 하나를 뚫는다. 누구 돌이든 빠지면 떨어진 것이다.',
      short: '고른 자리에 구멍. 누구 돌이든 빠지면 탈락.', // 고르는 카드에 쓰는 짧은 글
      grade: 'prism',
      trial: true,
      target: 'spot', // 고른 뒤 판에서 자리를 누른다. 경기 끝까지 남는다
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
      grade: 'prism',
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
    }
  ];

  if (typeof module === 'object' && module.exports) module.exports = AUGMENTS;
  else root.ALKKAGI_AUGMENTS = AUGMENTS;
})(this);
