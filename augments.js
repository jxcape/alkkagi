/*
 * 증강 자료. 증강 하나가 한 덩어리다.
 *
 * 덩어리에 쓰는 칸
 *   id, no(augments.md 번호), name, desc, grade(견본에는 없음)
 *   target   'stone' 이면 고른 사람이 자기 돌 하나에 붙인다. 'player' 면 사람에게 붙는다.
 *   color    화면에서 이 증강을 나타내는 색
 *   mark     돌에 붙는 증강이면 돌 위에 쓸 글자
 *   stone    돌에 붙는 증강의 값. mass(무게 배수), flick(같은 힘에 나가는 속도 배수)
 *   toggle   켜고 끄는 단추가 필요하면 { label, default }
 *   hooks    걸리는 지점. 엔진(game.js)이 아래 이름으로 부른다.
 *     contact(ctx, point)  내가 튕긴 돌이 이번 샷에서 처음 다른 돌에 닿았을 때 (내 차례에만)
 *     fall(ctx, stone)     모든 돌이 멈춘 뒤, 이번 샷에 판 밖으로 나간 내 돌마다(나간 순서대로).
 *                          true 를 돌려주면 탈락을 취소한다
 *     afterShot(ctx)       탈락 처리와 승패 확인 뒤, 판이 안 끝났을 때. { extraShot: true } 면 한 번 더 친다
 *                          ctx.shot.oppFell 은 낙하산으로 돌아온 돌을 뺀, 실제로 탈락한 상대 돌 수다
 *     status(ctx)          화면에 붙일 짧은 상태 글
 *   ctx 에 있는 것: match, player, roundMem(판마다 새로), turnMem(차례마다 새로),
 *     toggleOn, shot(이번 샷 기록), api(엔진이 빌려주는 동작), emit(화면에 알릴 일)
 *
 * 증강을 더하거나 뺄 때는 이 파일의 목록만 고친다.
 */
(function (root) {
  var AUGMENTS = [
    {
      id: 'heavy',
      no: 1,
      name: '차돌',
      desc: '내 돌 하나가 두 배 무거워진다. 맞아도 덜 밀리고, 치면 더 멀리 보낸다.',
      grade: null,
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
      grade: null,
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
      grade: null,
      target: 'player',
      color: '#7b4fd6',
      hooks: {
        afterShot: function (ctx) {
          if (ctx.shot.oppFell > 0 && !ctx.turnMem.used) {
            ctx.turnMem.used = true;
            ctx.emit({ type: 'augment', id: 'combo', text: '연타! 한 번 더' });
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
      grade: null,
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
      grade: null,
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
    }
  ];

  if (typeof module === 'object' && module.exports) module.exports = AUGMENTS;
  else root.ALKKAGI_AUGMENTS = AUGMENTS;
})(this);
