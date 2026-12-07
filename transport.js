/*
 * 통신 창구. 게임(online.js)은 아래 모양에만 기댄다.
 *
 *   transport.create()        -> Promise<{ code }>     방 만들기. 만든 사람은 host
 *   transport.join(code)      -> Promise<{ role }>     'host'(같은 탭이 다시 들어올 때) | 'guest' | 'watcher'
 *   transport.send(obj)                                JSON 한 덩어리. 방의 다른 모두에게
 *   transport.onMessage(fn)                            fn(obj). 보낸 사람별로 보낸 순서대로
 *   transport.onPeers(fn)                              fn({ host, guest, watchers }) 지금 방에 있는 자리(나 포함)
 *   transport.leave()
 *
 * 여기 있는 것
 *   memoryHub(opts)   한 프로세스 안에서 잇는다. 시험용. 지연과 메시지 빠뜨리기를 흉내 낸다
 *   broadcast(opts)   같은 브라우저의 창끼리 잇는다(BroadcastChannel). 자동 조작 시험과 Mac 두 창 시험용
 *   relay(opts)       진짜 중계(공개 중계 서버로 기기끼리). net 작업의 모듈을 이 모양으로 끼울 자리다
 *   pick()            화면이 쓸 창구를 고른다
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.AlkkagiTransport = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  function randomId(n) {
    var abc = 'abcdefghijkmnpqrstuvwxyz23456789';
    var out = '';
    for (var i = 0; i < (n || 10); i++) out += abc[Math.floor(Math.random() * abc.length)];
    return out;
  }

  function makeCode() {
    return String(100000 + Math.floor(Math.random() * 900000));
  }

  // ------------------------------------------------------------ 메모리 창구

  /*
   * opts.delay: [최소, 최대] 밀리초. 같은 보낸 쪽→받는 쪽 사이의 순서는 지킨다
   * opts.dropAt: 빠뜨릴 메시지의 번호들(허브 전체에서 보낸 순서, 1부터). 빠뜨린 것은 hub.dropped 에 남는다
   * opts.rng: 0~1 난수 함수(지연을 정할 때)
   * 시각은 hub.now(밀리초)이고 hub.advance(ms) 로만 흐른다.
   */
  function memoryHub(opts) {
    opts = opts || {};
    var hub = {
      now: 0,
      sent: 0,
      dropped: [],
      delivered: 0,
      rooms: {},
      queue: [],
      nextCode: 100001,
      order: 0
    };
    var rng = opts.rng || Math.random;
    var delay = opts.delay || [0, 0];
    var dropAt = (opts.dropAt || []).slice();
    var linkLast = {};

    function peersOf(room) {
      var p = { host: false, guest: false, watchers: 0 };
      room.members.forEach(function (t) {
        if (t._role === 'host') p.host = true;
        else if (t._role === 'guest') p.guest = true;
        else p.watchers++;
      });
      return p;
    }
    function announce(room) {
      var p = peersOf(room);
      room.members.forEach(function (t) { t._peerFns.forEach(function (fn) { fn({ host: p.host, guest: p.guest, watchers: p.watchers }); }); });
    }

    hub.transport = function (topts) {
      topts = topts || {};
      var t = {
        _id: topts.id || randomId(),
        _role: null,
        _room: null,
        _msgFns: [],
        _peerFns: []
      };
      t.create = function () {
        var code = String(hub.nextCode++);
        var room = { code: code, members: [], seats: {} };
        hub.rooms[code] = room;
        room.seats[t._id] = 'host';
        room.hostId = t._id;
        t._role = 'host';
        t._room = room;
        room.members.push(t);
        announce(room);
        return Promise.resolve({ code: code });
      };
      t.join = function (code) {
        var room = hub.rooms[String(code)];
        if (!room) return Promise.reject(new Error('방을 찾지 못했다'));
        var seat = room.seats[t._id];
        if (!seat) {
          var hasGuest = Object.keys(room.seats).some(function (k) { return room.seats[k] === 'guest'; });
          seat = hasGuest ? 'watcher' : 'guest';
          room.seats[t._id] = seat;
        }
        t._role = seat;
        t._room = room;
        room.members = room.members.filter(function (x) { return x._id !== t._id; });
        room.members.push(t);
        announce(room);
        return Promise.resolve({ role: seat });
      };
      t.send = function (obj) {
        var room = t._room;
        if (!room) return;
        hub.sent++;
        var n = hub.sent;
        var text = JSON.stringify(obj);
        if (dropAt.indexOf(n) >= 0) {
          hub.dropped.push({ n: n, t: obj.t, from: obj.from, seq: obj.seq });
          return;
        }
        room.members.forEach(function (to) {
          if (to === t) return;
          var key = t._id + '>' + to._id;
          var d = delay[0] + (delay[1] - delay[0]) * rng();
          var at = Math.max(hub.now + d, linkLast[key] || 0);
          linkLast[key] = at;
          hub.queue.push({ at: at, order: hub.order++, to: to, text: text });
        });
      };
      t.onMessage = function (fn) { t._msgFns.push(fn); };
      t.onPeers = function (fn) {
        t._peerFns.push(fn);
        if (t._room) {
          var p = peersOf(t._room);
          fn(p);
        }
      };
      t.leave = function () {
        var room = t._room;
        if (!room) return;
        room.members = room.members.filter(function (x) { return x !== t; });
        t._room = null;
        hub.queue = hub.queue.filter(function (q) { return q.to !== t; });
        announce(room);
      };
      return t;
    };

    // 시각을 ms 만큼 흘리며 그때까지 닿을 메시지를 차례로 건넨다
    hub.advance = function (ms) {
      var until = hub.now + ms;
      for (;;) {
        var next = null;
        for (var i = 0; i < hub.queue.length; i++) {
          var q = hub.queue[i];
          if (q.at <= until && (!next || q.at < next.at || (q.at === next.at && q.order < next.order))) next = q;
        }
        if (!next) break;
        hub.queue.splice(hub.queue.indexOf(next), 1);
        hub.now = Math.max(hub.now, next.at);
        if (next.to._room) {
          hub.delivered++;
          var obj = JSON.parse(next.text);
          next.to._msgFns.forEach(function (fn) { fn(obj); });
        }
      }
      hub.now = until;
    };
    hub.idle = function () { return hub.queue.length === 0; };
    return hub;
  }

  // ------------------------------------------------------------ 두 창 창구(BroadcastChannel)

  /*
   * 같은 브라우저(같은 출처)의 창끼리만 닿는다. 다른 기기와는 안 된다.
   * 자리(host/guest)는 방을 만든 창이 정해 알려 준다. 이 탭의 sessionStorage 에 내 자리를 적어 두어
   * 새로 고쳐도 같은 자리로 돌아온다.
   */
  function broadcast(opts) {
    opts = opts || {};
    var BC = opts.BroadcastChannel || root.BroadcastChannel;
    var ss = opts.storage || safeSession();
    var PRESENCE_MS = opts.presenceMs || 700;
    var GONE_MS = opts.goneMs || 2500;
    var JOIN_WAIT_MS = opts.joinWaitMs || 6000;
    var t = { kind: 'broadcast' };
    var ch = null;
    var me = { id: randomId(), role: null, code: null };
    var guestId = null; // 방을 만든 창만 쓴다
    var seen = {}; // id -> { role, at }
    var msgFns = [];
    var peerFns = [];
    var timer = null;
    var lastPeers = '';
    var joinWait = null;

    function key(code) { return 'alkkagi.bc.' + code; }
    function saveSeat() {
      try { ss.setItem(key(me.code), JSON.stringify({ id: me.id, role: me.role, guestId: guestId })); } catch (e) { /* 없어도 된다 */ }
    }
    function loadSeat(code) {
      try {
        var raw = ss.getItem(key(code));
        return raw ? JSON.parse(raw) : null;
      } catch (e) {
        return null;
      }
    }
    function post(o) {
      if (!ch) return;
      o.id = me.id;
      try { ch.postMessage(o); } catch (e) { /* 닫힌 뒤 */ }
    }
    function peers() {
      var p = { host: me.role === 'host', guest: me.role === 'guest', watchers: me.role === 'watcher' ? 1 : 0 };
      var now = Date.now();
      Object.keys(seen).forEach(function (id) {
        var s = seen[id];
        if (now - s.at > GONE_MS) { delete seen[id]; return; }
        if (s.role === 'host') p.host = true;
        else if (s.role === 'guest') p.guest = true;
        else if (s.role === 'watcher') p.watchers++;
      });
      return p;
    }
    function emitPeers(force) {
      var p = peers();
      var k = JSON.stringify(p);
      if (!force && k === lastPeers) return;
      lastPeers = k;
      peerFns.forEach(function (fn) { fn(p); });
    }
    function onRaw(ev) {
      var o = ev.data;
      if (!o || o.id === me.id) return;
      if (o.k === 'here' || o.k === 'msg') {
        if (o.role) seen[o.id] = { role: o.role, at: Date.now() };
      }
      if (o.k === 'here') { emitPeers(); return; }
      if (o.k === 'bye') { delete seen[o.id]; emitPeers(); return; }
      if (o.k === 'join' && me.role === 'host') {
        var role;
        if (!guestId || guestId === o.id) { guestId = o.id; role = 'guest'; saveSeat(); }
        else role = 'watcher';
        post({ k: 'seat', to: o.id, role: role });
        return;
      }
      if (o.k === 'seat' && o.to === me.id && joinWait) {
        var w = joinWait;
        joinWait = null;
        me.role = o.role;
        saveSeat();
        startPresence();
        w.resolve({ role: o.role });
        return;
      }
      if (o.k === 'msg' && me.role) {
        msgFns.forEach(function (fn) { fn(o.data); });
      }
    }
    function open(code) {
      if (!BC) throw new Error('이 브라우저는 창끼리 잇는 기능(BroadcastChannel)이 없다');
      me.code = code;
      ch = new BC('alkkagi-room-' + code);
      ch.onmessage = onRaw;
    }
    function startPresence() {
      post({ k: 'here', role: me.role });
      emitPeers(true);
      if (timer) clearInterval(timer);
      timer = setInterval(function () {
        post({ k: 'here', role: me.role });
        emitPeers();
      }, PRESENCE_MS);
    }
    function onHide() { post({ k: 'bye' }); }
    if (root.addEventListener) root.addEventListener('pagehide', onHide);

    t.create = function () {
      var code = opts.code || makeCode();
      open(code);
      me.role = 'host';
      guestId = null;
      saveSeat();
      startPresence();
      return Promise.resolve({ code: code });
    };
    t.join = function (code) {
      code = String(code).replace(/\D/g, '');
      var saved = loadSeat(code);
      open(code);
      if (saved && saved.role) {
        me.id = saved.id;
        me.role = saved.role;
        guestId = saved.guestId || null;
        startPresence();
        return Promise.resolve({ role: me.role });
      }
      return new Promise(function (resolve, reject) {
        joinWait = { resolve: resolve };
        var started = Date.now();
        (function ask() {
          if (!joinWait) return;
          if (Date.now() - started > JOIN_WAIT_MS) {
            joinWait = null;
            t.leave();
            reject(new Error('방을 찾지 못했다'));
            return;
          }
          post({ k: 'join' });
          setTimeout(ask, 800);
        })();
      });
    };
    t.send = function (obj) { post({ k: 'msg', role: me.role, data: obj }); };
    t.onMessage = function (fn) { msgFns.push(fn); };
    t.onPeers = function (fn) {
      peerFns.push(fn);
      if (me.role) fn(peers());
    };
    t.leave = function () {
      post({ k: 'bye' });
      if (timer) clearInterval(timer);
      timer = null;
      if (me.code) { try { ss.removeItem(key(me.code)); } catch (e) { /* 없어도 된다 */ } }
      if (ch) { try { ch.close(); } catch (e) { /* 이미 닫힘 */ } }
      ch = null;
      if (root.removeEventListener) root.removeEventListener('pagehide', onHide);
    };
    return t;
  }

  function safeSession() {
    try {
      var s = root.sessionStorage;
      var k = '__alk_probe';
      s.setItem(k, '1');
      s.removeItem(k);
      return s;
    } catch (e) {
      var mem = {};
      return {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
        setItem: function (k, v) { mem[k] = String(v); },
        removeItem: function (k) { delete mem[k]; }
      };
    }
  }

  // ------------------------------------------------------------ 진짜 중계

  /*
   * net.js(공개 MQTT 중계 셋에 동시에 붙는 모듈)의 AlkkagiNet.transport() 가 이미 위 모양이다.
   * onMessage 는 fn(obj, { from, seq }) 로 부르고, 빈 번호는 1.5초 기다렸다 건너뛴다(그래서 online.js 가 번호를 보고 상태를 다시 청한다).
   * net.js 를 부르지 않은 페이지면 null.
   */
  function relay(opts) {
    var N = root && root.AlkkagiNet;
    if (!N || typeof N.transport !== 'function') return null;
    var t = N.transport(opts);
    // net.js 의 onPeers 는 바뀔 때만 부른다. 들어간 뒤에 단 듣는 쪽은 처음 모습을 못 받으므로
    // 여기서 먼저 듣고 마지막 모습을 기억했다가, 나중에 다는 쪽에 바로 한 번 건넨다
    var lastPeers = null;
    var peerFns = [];
    t.onPeers(function (p) {
      lastPeers = p;
      for (var i = 0; i < peerFns.length; i++) peerFns[i](p);
    });
    return {
      kind: 'relay',
      net: t,
      create: function () { return t.create(); },
      join: function (code) { return t.join(code); },
      send: function (obj) { return t.send(obj); },
      onMessage: function (fn) { t.onMessage(fn); },
      onPeers: function (fn) {
        peerFns.push(fn);
        if (lastPeers) fn(lastPeers);
      },
      leave: function () { t.leave(); }
    };
  }

  // 화면이 쓸 창구. 공개 주소에서는 진짜 중계, 주소에 ?t=bc 가 있으면 두 창 창구(시험용)
  function pick() {
    var forceBc = false;
    try { forceBc = /[?&]t=bc\b/.test(root.location.search); } catch (e) { /* 없어도 된다 */ }
    var r = forceBc ? null : relay();
    return r || broadcast();
  }

  return {
    memoryHub: memoryHub,
    broadcast: broadcast,
    relay: relay,
    pick: pick,
    makeCode: makeCode,
    randomId: randomId
  };
});
