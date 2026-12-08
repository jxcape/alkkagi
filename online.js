/*
 * 각자 기기에서 붙는 경기. 화면(DOM)을 쓰지 않아 node 에서도 시험한다.
 * 브라우저에서는 window.AlkkagiOnline, node 에서는 require('./online.js').
 *
 * 자리: 방을 만든 사람 host = 흑(0), 들어온 사람 guest = 백(1), 그 뒤로 들어온 사람 watcher = 구경.
 *
 * 주고받는 것
 *   번호 붙은 것(seq): act(사람이 한 일, Alkkagi.act 에 넣는 그 자료) / settle(친 쪽이 돌이 다 멈춘 뒤 보내는 상태) / new(새 경기)
 *   번호 없는 것: hello(들어왔다) / ping(2초마다, 내가 보낸 마지막 번호) / need(최신 상태를 달라) / state(최신 상태)
 *
 * 맞추는 법
 *   - 어느 때든 할 수 있는 사람은 한 명이다(actorOf). 그래서 두 기기의 일이 엇갈리지 않는다.
 *   - 받은 act 는 내 경기에 그대로 넣는다. 받은 샷이 다 멈추면 친 쪽의 settle 과 내 상태를 견주고, 다르면 받은 상태로 맞춘다(어긋남 수를 센다).
 *   - 받은 번호가 건너뛰거나 ping 의 번호가 내가 받은 것보다 크면 need 를 보내 최신 상태를 받아 맞춘다.
 *   - 새로 고친 쪽은 저장해 둔 상태로 열고 hello 를 보낸다. 서로 state 를 주고받아 (gen, version)이 앞선 쪽으로 맞춘다.
 *     같으면서 다르면 방을 만든 쪽을 따른다.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.AlkkagiOnline = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var PING_MS = 2000;
  var HELLO_MS = 1500;
  var NEED_RETRY_MS = 2500;
  var WATCH_FEED_MS = 1500; // 구경꾼이 있으면 상태가 바뀔 때마다 이 간격 안쪽으로 한 번씩 최신 상태를 뿌린다

  function randomId() {
    var abc = 'abcdefghijkmnpqrstuvwxyz23456789';
    var out = '';
    for (var i = 0; i < 12; i++) out += abc[Math.floor(Math.random() * abc.length)];
    return out;
  }
  function otherRole(r) { return r === 'host' ? 'guest' : 'host'; }
  function playerOf(role) { return role === 'host' ? 0 : role === 'guest' ? 1 : null; }

  // 지금 무언가 할 수 있는 사람(0 흑, 1 백). 돌이 움직이는 중이면 null
  function actorOf(m) {
    if (!m) return null;
    switch (m.phase) {
      case 'pick': return m.pick ? m.pick.player : null;
      case 'aim': return m.turn;
      case 'roundOver': return m.lastRound.redo ? m.starter : 1 - m.lastRound.winner; // 다음 판 선공이 "다음 판"을 누른다
      case 'matchOver': return 0; // 방을 만든 사람이 "다시 하기"를 누른다
      default: return null;
    }
  }

  // (gen, version) 비교. a 가 앞서면 양수. 경기 상태는 version, 메시지는 v 에 적혀 있다
  // (경기 상태의 v 는 저장 형식 번호라 쓰지 않는다)
  function verOf(x) { return x.version !== undefined ? x.version : x.v; }
  function cmp(a, b) {
    var ga = a.gen || 1, gb = b.gen || 1;
    if (ga !== gb) return ga - gb;
    return verOf(a) - verOf(b);
  }

  function Session(o) {
    var self = this;
    this.A = o.A;
    this.t = o.transport;
    this.role = o.role;
    this.code = o.code || null;
    this.me = playerOf(o.role);
    this.ep = o.ep || randomId();
    this.store = o.store || null;
    this.now = o.now || function () { return Date.now(); };
    this.seedFn = o.seedFn || function () { return Math.floor(Math.random() * 4294967296); };
    this.autoRun = !!o.autoRun; // 시험용: 샷을 바로 끝까지 계산한다
    this.build = o.build || (o.A && o.A.BUILD) || '';
    this.peerBuild = null; // 상대가 알려 준 게임 판 이름. 다르면 경기를 멈추고 새로 고침을 청한다
    this.buildMismatch = false;
    this.m = null;
    this.outSeq = 0;
    this.sentLog = [];
    this.known = {}; // 'host'|'guest' -> { ep, seq(받은 마지막), applied(넣은 마지막) }
    this.retired = {};
    this.queue = [];
    this.awaitSettle = false;
    this.awaitState = null;
    this.stateTo = [];
    this.pendingSettle = false;
    this.laterState = null; // 쌓인 것을 다 넣은 뒤에 견줄 상대 상태
    this.peers = { host: false, guest: false, watchers: 0 };
    this.gotState = false;
    this.lastHello = -Infinity;
    this.lastPing = -Infinity;
    this.lastWatchSend = -Infinity;
    this.lastWatchKey = null;
    this.stats = { mismatch: 0, gaps: 0, dup: 0, adopted: 0, refused: 0, needSent: 0, stateSent: 0, received: 0 };
    this.listeners = [];
    this.t.onMessage(function (msg) { self._receive(msg); });
    this.t.onPeers(function (p) {
      var before = self.peers.watchers || 0;
      self.peers = p;
      if ((p.watchers || 0) > before) self.lastWatchKey = null; // 새 구경꾼에게 바로 보낸다
      self._changed();
    });
  }

  Session.prototype.start = function (init) {
    var A = this.A;
    var saved = null;
    try { saved = this.store && this.store.load(); } catch (e) { saved = null; }
    if (saved && saved.state) {
      try { this.m = A.importState(saved.state); } catch (e) { this.m = null; }
    }
    if (!this.m && this.role === 'host') {
      this.m = A.createMatch(init.settings, init.seed);
      this.m.gen = 1;
      this._save();
    }
    this._hello();
    this._changed();
  };

  Session.prototype.onChange = function (fn) { this.listeners.push(fn); };
  Session.prototype._changed = function () { for (var i = 0; i < this.listeners.length; i++) this.listeners[i](this); };

  Session.prototype._save = function () {
    if (!this.store || !this.m) return;
    try { this.store.save({ state: this.A.exportState(this.m) }); } catch (e) { /* 저장이 막혀도 경기는 된다 */ }
  };

  Session.prototype._send = function (obj, sequenced) {
    obj.from = this.role;
    obj.ep = this.ep;
    if (this.me !== null) {
      var k = this.known[otherRole(this.role)];
      obj.ack = k ? [k.ep, k.applied] : null;
    }
    if (sequenced) obj.seq = ++this.outSeq;
    this.t.send(obj);
  };

  Session.prototype._hello = function () {
    this.lastHello = this.now();
    var m = this.m;
    this._send({ t: 'hello', b: this.build, last: this.outSeq, gen: m ? m.gen : 0, v: m ? m.version : -1 }, false);
  };

  // ---------- 내가 하는 일 ----------

  Session.prototype.peerHere = function () {
    if (this.me === null) return false;
    return this.role === 'host' ? !!this.peers.guest : !!this.peers.host;
  };

  Session.prototype.canAct = function () {
    var m = this.m;
    if (this.me === null || !m || !this.gotState || !this.peerHere() || this.buildMismatch) return false;
    if (this.awaitSettle || this.awaitState || this.pendingSettle || this.queue.length) return false;
    if (m.phase === 'moving') return false;
    return actorOf(m) === this.me;
  };

  Session.prototype.act = function (a) {
    if (!this.canAct()) return { ok: false, error: '지금은 할 수 없다' };
    if (!a || (a.type !== 'nextRound' && a.player !== this.me)) return { ok: false, error: '내 것이 아니다' };
    var r = this.A.act(this.m, a);
    if (!r.ok) return r;
    this._send({ t: 'act', a: a }, true);
    this.sentLog.push({ seq: this.outSeq, a: a });
    if (a.type === 'flick') this.pendingSettle = true;
    this._save();
    this._changed();
    if (this.autoRun) this.runToRest();
    return r;
  };

  // 경기가 끝난 뒤 방을 만든 사람이 새 경기를 연다. 설정은 그대로, 씨앗은 새로
  Session.prototype.restart = function () {
    if (this.role !== 'host' || !this.canAct() || this.m.phase !== 'matchOver') return { ok: false, error: '지금은 새로 할 수 없다' };
    var nm = this.A.createMatch(this.m.settings, this.seedFn());
    nm.gen = (this.m.gen || 1) + 1;
    this.m = nm;
    this.sentLog = [];
    this._send({ t: 'new', state: this.A.exportState(nm) }, true);
    this._save();
    this._changed();
    return { ok: true };
  };

  // 화면이 프레임마다 부른다
  Session.prototype.step = function (dt) {
    if (this.m && this.m.phase === 'moving') this.A.tick(this.m, dt);
    this.pump();
    this.timers();
  };

  // 시험용: 움직이는 돌을 끝까지 계산하고 쌓인 것을 다 넣는다
  Session.prototype.runToRest = function () {
    for (var i = 0; i < 1000; i++) {
      if (this.m && this.m.phase === 'moving') this.A.runUntilStop(this.m);
      this.pump();
      if (!this.m || this.m.phase !== 'moving') break;
    }
  };

  Session.prototype.pump = function () {
    var m = this.m;
    if (!m || m.phase === 'moving') return;
    if (this.pendingSettle) {
      this.pendingSettle = false;
      this._send({ t: 'settle', state: this.A.exportState(m) }, true);
      this._save();
    }
    while (this.queue.length && this.m.phase !== 'moving') {
      this._apply(this.queue.shift());
      if (this.autoRun && this.m.phase === 'moving') this.A.runUntilStop(this.m);
    }
    if (this.laterState && this.m.phase !== 'moving' && !this.queue.length) {
      var ls = this.laterState;
      this.laterState = null;
      this._onState(ls);
    }
    if (this.m.phase !== 'moving' && !this.queue.length && this.stateTo.length && this.me !== null) {
      var tos = this.stateTo;
      this.stateTo = [];
      for (var i = 0; i < tos.length; i++) this._sendState(tos[i].ep, tos[i].reply);
    }
  };

  Session.prototype.timers = function () {
    var now = this.now();
    if (this.me !== null && this.m && now - this.lastPing >= PING_MS) {
      this.lastPing = now;
      this._send({ t: 'ping', b: this.build, last: this.outSeq, gen: this.m.gen, v: this.m.version }, false);
    }
    if (!this.gotState && now - this.lastHello >= HELLO_MS) this._hello();
    // 구경꾼은 진짜 중계에서 보낼 수 없어서(hello, need 가 안 간다) 선수 쪽이 먼저 뿌려 준다.
    // 흑이 맡고, 흑이 없으면 백이 맡는다.
    if (this.me !== null && this.m && (this.peers.watchers || 0) > 0 && (this.role === 'host' || !this.peers.host)) {
      var key = this.m.gen + ':' + this.m.version;
      if (key !== this.lastWatchKey && now - this.lastWatchSend >= WATCH_FEED_MS) {
        this.lastWatchKey = key;
        this.lastWatchSend = now;
        this._queueState(null, false);
      }
    }
    if (this.awaitState && now - this.awaitState.at >= NEED_RETRY_MS) {
      var target = this.awaitState.target;
      this.awaitState = null;
      this._requestState(target);
    }
  };

  // ---------- 받기 ----------

  Session.prototype._receive = function (msg) {
    if (!msg || msg.ep === this.ep) return;
    if (msg.to && msg.to !== this.ep) return;
    var R = msg.from;
    if (R !== 'host' && R !== 'guest' && R !== 'watcher') return;
    if (this.retired[msg.ep]) return;
    this.stats.received++;
    if (this.me !== null && R === otherRole(this.role) && msg.ack) this._prune(msg.ack);
    if ((R === 'host' || R === 'guest') && R !== this.role && (msg.t === 'hello' || msg.t === 'ping' || msg.t === 'state')) {
      this.peerBuild = msg.b || '(예전 판)'; // 0fc7e97 판은 판 이름을 보내지 않는다
      this.buildMismatch = this.peerBuild !== this.build;
    }
    switch (msg.t) {
      case 'hello': this._onHello(msg); break;
      case 'ping': this._onPing(msg); break;
      case 'need':
        if (this.me !== null && msg.target === this.role) this._queueState(msg.ep, true);
        break;
      case 'state': this._onState(msg); break;
      case 'act':
      case 'settle':
      case 'new':
        if (R !== 'watcher' && R !== this.role) this._onSeq(msg);
        break;
      default: break;
    }
    this._changed();
  };

  Session.prototype._prune = function (ack) {
    if (ack[0] !== this.ep) return;
    this.sentLog = this.sentLog.filter(function (e) { return e.seq > ack[1]; });
  };

  Session.prototype._setKnown = function (R, ep, seq) {
    var k = this.known[R];
    if (k && k.ep !== ep) this.retired[k.ep] = true;
    this.known[R] = { ep: ep, seq: seq, applied: seq };
  };

  Session.prototype._onSeq = function (msg) {
    var R = msg.from;
    var k = this.known[R];
    if (!k || k.ep !== msg.ep) {
      if (msg.seq === 1) {
        this._setKnown(R, msg.ep, 0);
        k = this.known[R];
      } else {
        this.stats.gaps++;
        this._requestState(R);
        return;
      }
    }
    if (msg.seq <= k.seq) { this.stats.dup++; return; }
    if (msg.seq > k.seq + 1) {
      this.stats.gaps++;
      this._requestState(R);
      return;
    }
    k.seq = msg.seq;
    this.queue.push(msg);
  };

  Session.prototype._apply = function (msg) {
    var A = this.A;
    var k = this.known[msg.from];
    if (k && k.ep === msg.ep) k.applied = msg.seq;
    if (msg.t === 'act') {
      var r = A.act(this.m, msg.a);
      if (!r.ok) {
        this.stats.refused++;
        this._requestState(msg.from);
        return;
      }
      if (msg.a.type === 'flick') this.awaitSettle = true;
    } else if (msg.t === 'settle') {
      if (A.exportState(this.m) !== msg.state) {
        this.stats.mismatch++;
        this.m = A.importState(msg.state);
      }
      this.awaitSettle = false;
    } else if (msg.t === 'new') {
      this.m = A.importState(msg.state);
      this.awaitSettle = false;
      this.pendingSettle = false;
      this.sentLog = [];
    }
    this._save();
  };

  Session.prototype._onHello = function (msg) {
    var R = msg.from;
    if (R === 'host' || R === 'guest') {
      if (R === this.role) return;
      var k = this.known[R];
      if (!k || k.ep !== msg.ep) this._setKnown(R, msg.ep, msg.last || 0);
      if (this.m) this.gotState = true; // 내 상태를 보내 주면 맞춰진다. 저쪽이 앞서 있으면 저쪽이 다시 보낸다
    }
    if (this.me !== null && this.m) this._queueState(msg.ep, false);
  };

  Session.prototype._onPing = function (msg) {
    var R = msg.from;
    if ((R !== 'host' && R !== 'guest') || R === this.role) return;
    var k = this.known[R];
    if (!k || k.ep !== msg.ep) {
      if (msg.last > 0 || !this.m) this._requestState(R);
      else this._setKnown(R, msg.ep, 0);
      return;
    }
    if (msg.last > k.seq) {
      this.stats.gaps++;
      this._requestState(R);
      return;
    }
    var m = this.m;
    if (m && m.phase !== 'moving' && !this.queue.length && !this.awaitSettle && cmp({ gen: msg.gen, v: msg.v }, m) > 0) this._requestState(R);
  };

  Session.prototype._queueState = function (ep, reply) {
    for (var i = 0; i < this.stateTo.length; i++) {
      if (this.stateTo[i].ep === ep) { this.stateTo[i].reply = this.stateTo[i].reply || reply; return; }
    }
    this.stateTo.push({ ep: ep, reply: reply });
  };

  Session.prototype._sendState = function (toEp, reply) {
    var seen = {};
    seen[this.role] = [this.ep, this.outSeq];
    var o = otherRole(this.role);
    var k = this.known[o];
    if (k) seen[o] = [k.ep, k.applied];
    this.stats.stateSent++;
    this._send({ t: 'state', b: this.build, to: toEp, reply: !!reply, state: this.A.exportState(this.m), gen: this.m.gen, v: this.m.version, seen: seen }, false);
  };

  Session.prototype._requestState = function (R) {
    var target = R;
    if (this.me === null) target = this.peers.host || !this.peers.guest ? 'host' : 'guest';
    var now = this.now();
    if (this.awaitState && now - this.awaitState.at < NEED_RETRY_MS) return;
    this.awaitState = { at: now, target: target };
    this.stats.needSent++;
    this._send({ t: 'need', target: target }, false);
  };

  Session.prototype._onState = function (msg) {
    if (msg.from === 'watcher' || (this.me !== null && msg.from === this.role)) return;
    var A = this.A;
    var reply = !!(msg.reply && this.awaitState);
    if (!reply && this.m && (this.queue.length || this.m.phase === 'moving')) {
      // 상대가 먼저 보낸 것이 아직 쌓여 있으면 그것을 다 넣은 뒤에 견준다
      this.laterState = msg;
      return;
    }
    var adopt = false;
    var pushBack = false;
    if (!this.m) adopt = true;
    else if (reply) adopt = true;
    else {
      var c = cmp(msg, this.m);
      if (c > 0) adopt = true;
      else if (c < 0) pushBack = true;
      else if (msg.state !== A.exportState(this.m)) {
        if (msg.from === 'host' && this.role !== 'host') adopt = true;
        else if (this.role === 'host') pushBack = true;
      }
    }
    this.gotState = true;
    if (adopt) this._adopt(msg);
    else if (pushBack && this.me !== null) this._queueState(msg.ep, false);
  };

  Session.prototype._adopt = function (msg) {
    var A = this.A;
    var self = this;
    this.m = A.importState(msg.state);
    ['host', 'guest'].forEach(function (R) {
      if (R === self.role) return;
      var s = msg.seen && msg.seen[R];
      if (!s) return;
      var maxQueued = s[1];
      self.queue.forEach(function (q) { if (q.from === R && q.ep === s[0] && q.seq > maxQueued) maxQueued = q.seq; });
      self._setKnown(R, s[0], s[1]);
      self.known[R].seq = maxQueued;
    });
    this.queue = this.queue.filter(function (q) {
      var k = self.known[q.from];
      return k && q.ep === k.ep && q.seq > k.applied;
    });
    if (this.me !== null) {
      var mine = msg.seen && msg.seen[this.role];
      var base = mine && mine[0] === this.ep ? mine[1] : 0;
      var redo = this.sentLog.filter(function (e) { return e.seq > base; });
      this.sentLog = redo;
      redo.forEach(function (e) {
        var r = A.act(self.m, e.a);
        if (r.ok && e.a.type === 'flick') A.runUntilStop(self.m);
      });
    }
    this.awaitSettle = false;
    this.awaitState = null;
    this.stats.adopted++;
    this._save();
  };

  // 화면에 보일 지금 형편
  Session.prototype.status = function () {
    var m = this.m;
    if (!m) return 'connecting';
    if (this.buildMismatch) return 'oldBuild';
    if (this.me === null) return 'watching';
    if (!this.peerHere()) return 'waitingPeer';
    if (this.awaitState || !this.gotState) return 'syncing';
    if (m.phase === 'moving') return 'moving';
    var who = actorOf(m);
    if (who === this.me) return this.canAct() ? 'mine' : 'syncing';
    if (m.phase === 'pick') return 'peerPicking';
    if (m.phase === 'roundOver') return 'peerNext';
    if (m.phase === 'matchOver') return 'peerRestart';
    return 'peerTurn';
  };

  Session.prototype.leave = function () {
    try { this.t.leave(); } catch (e) { /* 이미 나감 */ }
    try { if (this.store && this.store.clear) this.store.clear(); } catch (e) { /* 없어도 된다 */ }
  };

  return { Session: Session, actorOf: actorOf, cmp: cmp, PING_MS: PING_MS };
});
