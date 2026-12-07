/*
 * 증강 알까기 통신 모듈 (net.js)
 *
 * 서로 다른 기기 둘이 계정 없이 차례를 주고받는다. 서버를 두지 않고, 계정이 필요 없는
 * 공개 MQTT 중계 서버 여러 곳에 웹소켓으로 동시에 붙는다. 보낼 때는 붙어 있는 모든
 * 중계로 보내고, 받는 쪽은 번호로 겹친 것을 버리고 순서를 맞춘다. 한 곳이 죽어 있어도
 * 나머지로 오간다.
 *
 * 쓰는 법 (브라우저에서는 <script src="net.js"> 뒤에 window.AlkkagiNet, Node에서는 require):
 *   const net = AlkkagiNet.create({ getState: () => 게임상태 });
 *   const code = await net.createRoom();     // 방 만들기. 만든 사람은 'host'
 *   const role = await net.joinRoom(code);   // 방 들어가기. 'host' | 'guest' | 'watcher'(구경)
 *   net.send({ ... });                       // 보내기. JSON 한 덩어리. 구경꾼은 못 보낸다
 *   net.onMessage((data, info) => {});       // 받을 때. 보낸 사람별로 보낸 순서대로 온다
 *   net.onPeer((e) => {});                   // e.type 'join' | 'leave', e.role. 새로 고쳐 돌아와도 'join'
 *   net.onState((state, info) => {});        // 새로 들어왔거나 놓친 것이 있을 때 상대의 최신 상태
 *
 * 새로 고침이나 화면을 껐다 켠 뒤에는 같은 방 코드로 joinRoom을 다시 부르면 같은 자리로
 * 돌아온다. 내 자리 표는 이 탭의 sessionStorage와, 방 코드별로 이 브라우저의 localStorage에
 * 둔다(24시간). 탭이 지워져 sessionStorage를 잃어도 같은 링크를 다시 열면 localStorage의 자리
 * 표로 돌아온다. 같은 브라우저의 다른 창이 그 자리를 쓰는 중이면 가져가지 않는다(Web Locks로
 * 가린다. 이것이 없는 브라우저에서는 localStorage의 자리 표를 쓰지 않는다). 그동안 못 받은 것은 상대의
 * getState()가 돌려준 최신 상태 하나로 받는다. getState는 내가 지금까지 보낸 것이 다
 * 반영된 상태를 돌려주어야 한다.
 *
 * 게임 쪽은 이 아래의 얇은 겉 AlkkagiNet.transport()를 쓴다(빈 번호는 건너뛰고 순서만 지킨다).
 * 쓰는 법은 transport 함수 위에 있다.
 *
 * 메시지에는 게임 자료와 무작위 번호만 싣는다. 이름이나 기기 정보는 싣지 않는다.
 * 공개 중계라서 같은 주제를 아는 사람은 누구나 읽을 수 있다.
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.AlkkagiNet = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  // 셋 모두에 동시에 붙고, 되는 곳으로 오간다. 운영하는 곳이 서로 다르다.
  // shiftr.io의 public/public은 그곳이 공개해 둔 누구나 쓰는 접속 이름이다(비밀 값이 아니다).
  // 고른 이유와 버린 후보는 state.md에 있다.
  var RELAYS = [
    { url: 'wss://broker.emqx.io:8084/mqtt' },
    { url: 'wss://public.cloud.shiftr.io', username: 'public', password: 'public' },
    { url: 'wss://test.mosquitto.org:8081/mqtt' },
  ];
  // 다른 사람이 같은 중계에서 우연히 같은 주제를 쓰지 않도록 앞에 긴 무작위 글자를 붙인다.
  var TOPIC_PREFIX = 'alkkagi-7c2f9e41b6d3a805e1f4/v1/r/';
  var ROOM_TTL_MS = 24 * 60 * 60 * 1000; // 이보다 오래된 방 코드는 새 방에 다시 써도 된다
  var CODE_DIGITS = 6;

  var enc = new TextEncoder();
  var dec = new TextDecoder();

  // ---------------------------------------------------------------- 작은 도구

  function rid(n) {
    var abc = 'abcdefghijkmnpqrstuvwxyz23456789';
    var out = '';
    var bytes = new Uint8Array(n);
    var c = root && root.crypto;
    if (c && c.getRandomValues) c.getRandomValues(bytes);
    else for (var i = 0; i < n; i++) bytes[i] = Math.floor(Math.random() * 256);
    for (var j = 0; j < n; j++) out += abc[bytes[j] % abc.length];
    return out;
  }

  function makeCode() {
    var bytes = new Uint8Array(CODE_DIGITS);
    var c = root && root.crypto;
    if (c && c.getRandomValues) c.getRandomValues(bytes);
    else for (var i = 0; i < CODE_DIGITS; i++) bytes[i] = Math.floor(Math.random() * 256);
    var s = '';
    for (var j = 0; j < CODE_DIGITS; j++) s += String(bytes[j] % 10);
    if (s[0] === '0') s = String(1 + (bytes[0] % 9)) + s.slice(1); // 앞자리 0은 불러 줄 때 빠지기 쉽다
    return s;
  }

  function normalizeCode(code) {
    return String(code == null ? '' : code).replace(/\D/g, '');
  }

  function parse(text) {
    try {
      return JSON.parse(text);
    } catch (e) {
      return null;
    }
  }

  function netError(code, message) {
    var e = new Error(message);
    e.code = code;
    return e;
  }

  function sessionStore() {
    try {
      var s = root && root.sessionStorage;
      if (!s) return null;
      var k = '__alkkagi_net_probe';
      s.setItem(k, '1');
      s.removeItem(k);
      return s;
    } catch (e) {
      return null;
    }
  }

  function localStore() {
    try {
      var s = root && root.localStorage;
      if (!s) return null;
      var k = '__alkkagi_net_probe';
      s.setItem(k, '1');
      s.removeItem(k);
      return s;
    } catch (e) {
      return null;
    }
  }

  function lockManager() {
    try {
      var l = root && root.navigator && root.navigator.locks;
      return l && typeof l.request === 'function' ? l : null;
    } catch (e) {
      return null;
    }
  }

  // 이름 붙은 잠금을 잡는다. 잡으면 푸는 함수를, 못 잡으면 null을 돌려준다.
  // waitMs가 0이면 비어 있을 때만 잡고, 아니면 그만큼 기다려 본다. 창이 닫히면 브라우저가 푼다.
  function holdLock(locks, name, waitMs) {
    return new Promise(function (resolve) {
      var opts = {};
      var timer = null;
      if (waitMs > 0 && typeof AbortController !== 'undefined') {
        var ctrl = new AbortController();
        opts.signal = ctrl.signal;
        timer = setTimeout(function () {
          ctrl.abort();
        }, waitMs);
      } else {
        opts.ifAvailable = true;
      }
      try {
        Promise.resolve(
          locks.request(name, opts, function (lock) {
            clearTimeout(timer);
            if (!lock) {
              resolve(null);
              return null;
            }
            return new Promise(function (release) {
              resolve(function () {
                release();
              });
            });
          })
        ).catch(function () {
          clearTimeout(timer);
          resolve(null);
        });
      } catch (e) {
        clearTimeout(timer);
        resolve(null);
      }
    });
  }

  // ---------------------------------------------------------------- MQTT 3.1.1 (웹소켓)

  function strBytes(s) {
    var b = enc.encode(s);
    var out = new Uint8Array(2 + b.length);
    out[0] = (b.length >> 8) & 255;
    out[1] = b.length & 255;
    out.set(b, 2);
    return out;
  }

  function concat(parts) {
    var n = 0;
    for (var i = 0; i < parts.length; i++) n += parts[i].length;
    var out = new Uint8Array(n);
    var o = 0;
    for (var j = 0; j < parts.length; j++) {
      out.set(parts[j], o);
      o += parts[j].length;
    }
    return out;
  }

  function packet(type, flags, body) {
    var len = body.length;
    var head = [(type << 4) | flags];
    do {
      var b = len % 128;
      len = Math.floor(len / 128);
      if (len > 0) b |= 128;
      head.push(b);
    } while (len > 0);
    return concat([new Uint8Array(head), body]);
  }

  var PINGREQ = new Uint8Array([0xc0, 0]);
  var DISCONNECT = new Uint8Array([0xe0, 0]);

  // 중계 한 곳과의 연결 하나. 끊기면 onclose가 한 번 불리고 끝난다. 다시 붙는 것은 위에서 한다.
  function MqttLink(url, opts) {
    this.url = url;
    this.opts = opts;
    this.ws = null;
    this.connected = false;
    this.done = false;
    this.buf = new Uint8Array(0);
    this.pid = 0;
    this.pending = new Map();
    this.lastIn = 0;
    this.lastOut = 0;
    this.onmessage = null;
    this.onclose = null;
    this._timer = null;
  }

  MqttLink.prototype.connect = function () {
    var self = this;
    return new Promise(function (resolve, reject) {
      var WS = self.opts.WebSocket || (root && root.WebSocket);
      var settled = false;
      var timer = setTimeout(function () {
        fail(new Error('시간 초과'));
      }, self.opts.timeout || 7000);
      function fail(err) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
        self.close(false);
      }
      self._connack = function (rc) {
        if (settled) return;
        if (rc !== 0) return fail(new Error('접속 거절 ' + rc));
        settled = true;
        clearTimeout(timer);
        self.connected = true;
        self._startTimer();
        resolve();
      };
      self._fail = fail;
      var ws;
      try {
        ws = new WS(self.url, ['mqtt']);
      } catch (e) {
        fail(e);
        return;
      }
      self.ws = ws;
      ws.binaryType = 'arraybuffer';
      ws.onopen = function () {
        self._send(self._connectPacket());
      };
      ws.onmessage = function (ev) {
        if (self.done) return;
        var d = ev.data;
        if (typeof d === 'string') d = enc.encode(d);
        else d = new Uint8Array(d);
        self._data(d);
      };
      ws.onerror = function () {};
      ws.onclose = function () {
        fail(new Error('연결 닫힘'));
        self._finish();
      };
    });
  };

  MqttLink.prototype._connectPacket = function () {
    var o = this.opts;
    var ka = o.keepalive || 20;
    var flags = 0x02; // clean session
    var head = new Uint8Array([4, 0, (ka >> 8) & 255, ka & 255]);
    var parts = [strBytes('MQTT'), head, strBytes(o.clientId)];
    if (o.will) {
      flags |= 0x04 | ((o.will.qos || 0) << 3) | (o.will.retain ? 0x20 : 0);
      parts.push(strBytes(o.will.topic), strBytes(o.will.payload));
    }
    if (o.username != null) {
      flags |= 0x80;
      parts.push(strBytes(o.username));
      if (o.password != null) {
        flags |= 0x40;
        parts.push(strBytes(o.password));
      }
    }
    head[1] = flags;
    return packet(1, 0, concat(parts));
  };

  MqttLink.prototype._send = function (bytes) {
    if (!this.ws || this.done) return false;
    try {
      this.ws.send(bytes);
      this.lastOut = Date.now();
      return true;
    } catch (e) {
      return false;
    }
  };

  MqttLink.prototype._nextId = function () {
    this.pid = (this.pid % 65535) + 1;
    return this.pid;
  };

  MqttLink.prototype._data = function (chunk) {
    this.lastIn = Date.now();
    var b = this.buf.length ? concat([this.buf, chunk]) : chunk;
    var off = 0;
    for (;;) {
      if (b.length - off < 2) break;
      var mult = 1;
      var len = 0;
      var i = off + 1;
      var complete = false;
      while (i < b.length) {
        var byte = b[i++];
        len += (byte & 127) * mult;
        mult *= 128;
        if (!(byte & 128)) {
          complete = true;
          break;
        }
      }
      if (!complete || b.length < i + len) break;
      this._packet(b[off] >> 4, b[off] & 15, b.subarray(i, i + len));
      if (this.done) return;
      off = i + len;
    }
    this.buf = off < b.length ? b.slice(off) : new Uint8Array(0);
  };

  MqttLink.prototype._packet = function (type, flags, body) {
    if (type === 2) {
      // CONNACK
      if (this._connack) this._connack(body[1]);
    } else if (type === 3) {
      // PUBLISH
      var qos = (flags >> 1) & 3;
      var tl = (body[0] << 8) | body[1];
      var topic = dec.decode(body.subarray(2, 2 + tl));
      var p = 2 + tl;
      if (qos > 0) {
        var id = (body[p] << 8) | body[p + 1];
        p += 2;
        this._send(packet(qos === 1 ? 4 : 5, 0, new Uint8Array([id >> 8, id & 255])));
      }
      var payload = dec.decode(body.subarray(p));
      if (this.onmessage) this.onmessage(topic, payload, !!(flags & 1));
    } else if (type === 4 || type === 9) {
      // PUBACK, SUBACK
      var pid = (body[0] << 8) | body[1];
      var cb = this.pending.get(pid);
      if (cb) {
        this.pending.delete(pid);
        cb(type === 9 ? body[2] : 0);
      }
    } else if (type === 5) {
      // PUBREC (QoS 2는 쓰지 않지만 막히지 않게 답한다)
      this._send(packet(6, 2, body.subarray(0, 2)));
    }
  };

  MqttLink.prototype.subscribe = function (topic, qos) {
    var self = this;
    return new Promise(function (resolve, reject) {
      if (!self.connected) return reject(new Error('연결 안 됨'));
      var id = self._nextId();
      var t = setTimeout(function () {
        self.pending.delete(id);
        reject(new Error('구독 시간 초과'));
      }, 7000);
      self.pending.set(id, function (rc) {
        clearTimeout(t);
        if (rc === 0x80) reject(new Error('구독 거절'));
        else resolve(rc);
      });
      self._send(packet(8, 2, concat([new Uint8Array([id >> 8, id & 255]), strBytes(topic), new Uint8Array([qos || 0])])));
    });
  };

  MqttLink.prototype.publish = function (topic, payload, qos, retain) {
    if (!this.connected) return false;
    qos = qos || 0;
    var parts = [strBytes(topic)];
    if (qos > 0) {
      var id = this._nextId();
      parts.push(new Uint8Array([id >> 8, id & 255]));
    }
    parts.push(enc.encode(payload));
    return this._send(packet(3, (qos << 1) | (retain ? 1 : 0), concat(parts)));
  };

  // 화면을 다시 켰을 때처럼 연결이 살아 있는지 의심스러울 때 부른다.
  MqttLink.prototype.probe = function (ms) {
    var self = this;
    if (!this.connected) return;
    var asked = Date.now();
    this._send(PINGREQ);
    setTimeout(function () {
      if (!self.done && self.lastIn < asked) self.close(false);
    }, ms || 3000);
  };

  MqttLink.prototype._startTimer = function () {
    var self = this;
    var ka = (this.opts.keepalive || 20) * 1000;
    this.lastIn = Date.now();
    this._timer = setInterval(function () {
      var now = Date.now();
      if (now - self.lastOut > ka / 2) self._send(PINGREQ);
      if (now - self.lastIn > ka * 1.5) self.close(false); // 아무것도 안 오면 죽은 연결로 본다
    }, 2000);
  };

  MqttLink.prototype.close = function (graceful) {
    if (this.done) return;
    if (graceful && this.connected) this._send(DISCONNECT);
    var ws = this.ws;
    this._finish();
    if (ws) {
      try {
        ws.close();
      } catch (e) {}
    }
  };

  MqttLink.prototype._finish = function () {
    if (this.done) return;
    this.done = true;
    this.connected = false;
    clearInterval(this._timer);
    if (this.ws) {
      this.ws.onopen = this.ws.onmessage = this.ws.onclose = null;
    }
    this.pending.forEach(function (cb) {
      cb(0x80);
    });
    this.pending.clear();
    if (this._fail) this._fail(new Error('연결 닫힘'));
    if (this.onclose) this.onclose();
  };

  // ---------------------------------------------------------------- 방

  function Room(opts) {
    opts = opts || {};
    this.relays = (opts.relays || RELAYS).map(function (r) {
      return typeof r === 'string' ? { url: r } : r;
    });
    this.makeCode = opts.makeCode || makeCode;
    this.prefix = opts.prefix || TOPIC_PREFIX;
    this.WebSocket = opts.WebSocket || null;
    this.storage = opts.storage !== undefined ? opts.storage : sessionStore(); // 이 탭
    this.local = opts.local !== undefined ? opts.local : localStore(); // 이 브라우저
    this.locks = opts.locks !== undefined ? opts.locks : lockManager();
    this.seatTtlMs = opts.seatTtlMs || ROOM_TTL_MS;
    this._release = null;
    this.hbMs = opts.heartbeatMs || 8000;
    this.awayMs = opts.awayMs || 20000;
    this.gapMs = opts.gapMs || 1500;
    this.joinWaitMs = opts.joinWaitMs || 6000;
    this.getState = opts.getState || null;
    // 빈 번호를 메우는 방식. 'state': 상대의 최신 상태를 받아 맞춘다(onState). 'skip': 건너뛰고
    // 순서대로 넘긴다(번호를 보고 상태를 청하는 일은 게임이 한다).
    this.catchUp = opts.catchUp === 'skip' ? 'skip' : 'state';

    this.code = null;
    this.base = null;
    this.role = null;
    this.me = null;
    this.conn = rid(8); // 이 페이지가 살아 있는 동안의 번호. 새로 고치면 바뀐다
    this.seq = 0; // 내가 보낸 마지막 번호
    this.next = {}; // 보낸 사람별로 다음에 받을 번호
    this.held = {}; // 보낸 사람별로 순서를 기다리는 것
    this.roster = null;
    this.links = [];
    this.outbox = [];
    this.peers = {};
    this.closed = true;
    this.handlers = { message: [], peer: [], state: [], status: [] };
    this._syncAt = {};
    this._gapTimers = {};
    this._gapUpTo = {};
    this._answered = {};
    this._hb = null;
    this._onVisible = null;
  }

  Room.prototype.onMessage = function (fn) {
    this.handlers.message.push(fn);
    return this;
  };
  Room.prototype.onPeer = function (fn) {
    this.handlers.peer.push(fn);
    return this;
  };
  Room.prototype.onState = function (fn) {
    this.handlers.state.push(fn);
    return this;
  };
  Room.prototype.onStatus = function (fn) {
    this.handlers.status.push(fn);
    return this;
  };

  Room.prototype._emit = function (name, a, b) {
    var hs = this.handlers[name];
    for (var i = 0; i < hs.length; i++) {
      try {
        hs[i](a, b);
      } catch (e) {
        if (root && root.console) root.console.error(e);
      }
    }
  };

  // 방 만들기: 아직 안 쓰는 코드를 골라 방을 연다. 만든 사람은 방장(host)이다.
  Room.prototype.createRoom = function () {
    var self = this;
    var tries = 0;
    function attempt() {
      tries++;
      var code = self.makeCode();
      return self._open(code, true).then(function () {
        return self._settle(900);
      }).then(function () {
        var r = self.roster;
        if (r && Date.now() - (r.created || 0) < ROOM_TTL_MS && r.host !== self.me) {
          self._shutdown(false);
          if (tries >= 5) throw netError('NO_CODE', '빈 방 코드를 찾지 못했다');
          return attempt();
        }
        self.roster = { v: 1, host: self.me, guest: null, created: Date.now(), n: 1 };
        self._publishRoster();
        self._setRole('host');
        return code;
      });
    }
    return attempt();
  };

  // 방 들어가기: 내 자리 표가 있으면 그 자리로, 손님 자리가 비었으면 손님으로, 아니면 구경꾼으로.
  Room.prototype.joinRoom = function (code) {
    var self = this;
    code = normalizeCode(code);
    if (code.length !== CODE_DIGITS) return Promise.reject(netError('BAD_CODE', '방 코드는 숫자 ' + CODE_DIGITS + '자리다'));
    return this._open(code, false).then(function () {
      return self._waitFor(function () {
        return self.roster;
      }, self.joinWaitMs);
    }).then(function (roster) {
      if (!roster) {
        if (self.savedRole === 'host') {
          // 중계가 방 표를 잃었으면 방장이 다시 적는다
          self.roster = { v: 1, host: self.me, guest: self.savedGuest || null, created: Date.now(), n: 1 };
          self._publishRoster();
        } else {
          self._shutdown(false);
          throw netError('NO_ROOM', '그 코드의 방이 없다');
        }
      }
      return self._resolveRole();
    });
  };

  Room.prototype._resolveRole = function () {
    var self = this;
    return new Promise(function (resolve) {
      var timer = null;
      function check() {
        if (self.closed) {
          clearInterval(timer);
          return true;
        }
        var r = self.roster;
        var role = r.host === self.me ? 'host' : r.guest === self.me ? 'guest' : r.guest ? 'watcher' : null;
        if (role) {
          clearInterval(timer);
          self._offRoster = null;
          self._setRole(role);
          resolve(role);
          return true;
        }
        self._waitingHost = true;
        self._status();
        self._pub({ k: 'join', f: self.me }, 1);
        return false;
      }
      if (check()) return;
      self._offRoster = check;
      timer = setInterval(check, 2000);
    });
  };

  Room.prototype._setRole = function (role) {
    this.role = role;
    this._waitingHost = false;
    this._save();
    this._pub({ k: 'hi', f: this.me, c: this.conn, s: this.seq }, 0);
    this._status();
    this._startHeartbeat();
  };

  // 보내기: JSON 한 덩어리. 방장과 손님만 보낸다.
  Room.prototype.send = function (data) {
    if (this.role !== 'host' && this.role !== 'guest') return false;
    this.seq++;
    this._save();
    var m = { k: 'd', f: this.me, s: this.seq, p: data };
    var text = JSON.stringify(m);
    if (!this._pubText(text, 1)) this.outbox.push(text);
    return true;
  };

  // 나가기. endRoom이면 중계에 남은 방 표도 지운다(경기를 다 끝냈을 때).
  Room.prototype.leave = function (opts) {
    if (this.closed) return;
    if (opts && opts.endRoom && this.role === 'host') this._pubRetained(this.base + '/roster', '');
    this._pub({ k: 'bye', f: this.me, c: this.conn }, 0);
    this._shutdown(true);
  };

  Room.prototype.peerList = function () {
    var out = [];
    for (var id in this.peers) if (this.peers[id].online) out.push({ role: this._roleOf(id) });
    return out;
  };

  Room.prototype.relayStatus = function () {
    return this.links.map(function (L) {
      return { url: L.url, up: L.up, error: L.error || null };
    });
  };

  Object.defineProperty(Room.prototype, 'sent', {
    get: function () {
      return this.seq;
    },
  });

  // ------------------------------------------------ 안쪽: 연결

  Room.prototype._open = function (code, fresh) {
    var self = this;
    if (!this.closed) this._shutdown(false);
    this.closed = false;
    this.code = code;
    this.base = this.prefix + code;
    this.role = null;
    this.roster = null;
    this.next = {};
    this.held = {};
    this.peers = {};
    this.outbox = [];
    this._answered = {};
    this._gapUpTo = {};
    this._syncAt = {};
    this.links = [];
    var token = (this._openToken = {});
    return this._claim(fresh).then(function () {
      if (self.closed || self._openToken !== token) {
        if (self._release) self._release();
        self._release = null;
        throw netError('CLOSED', '들어가는 중에 나갔다');
      }
      self.links = self.relays.map(function (r) {
        return { url: r.url, relay: r, link: null, up: false, tries: 0, timer: null, error: null };
      });
      var firstUp = new Promise(function (resolve, reject) {
        self._firstUp = resolve;
        self._allFailed = reject;
      });
      self.links.forEach(function (L, i) {
        self._connect(i);
      });
      self._watchVisibility();
      return firstUp;
    });
  };

  Room.prototype._connect = function (i) {
    var self = this;
    var L = this.links[i];
    if (this.closed || !L || L.link) return;
    clearTimeout(L.timer);
    L.timer = null;
    var will = JSON.stringify({ k: 'bye', f: this.me, c: this.conn, w: 1 });
    var link = new MqttLink(L.url, {
      clientId: 'ak' + rid(16),
      keepalive: 20,
      WebSocket: this.WebSocket,
      username: L.relay.username,
      password: L.relay.password,
      will: { topic: this.base + '/m', payload: will, qos: 0, retain: false },
    });
    L.link = link;
    link.onmessage = function (topic, payload) {
      self._in(i, topic, payload);
    };
    link.onclose = function () {
      var wasUp = L.up;
      L.up = false;
      L.link = null;
      if (wasUp) self._status();
      if (!self.closed) self._retry(i);
      self._checkAllFailed();
    };
    link
      .connect()
      .then(function () {
        return link.subscribe(self.base + '/+', 1);
      })
      .then(function () {
        if (link.done || self.closed) return;
        L.up = true;
        L.tries = 0;
        L.error = null;
        self._linkUp(i);
      })
      .catch(function (e) {
        L.error = String((e && e.message) || e);
        link.close(false);
      });
  };

  Room.prototype._retry = function (i) {
    var self = this;
    var L = this.links[i];
    if (L.timer) return;
    L.tries++;
    var wait = Math.min(15000, 1000 * Math.pow(2, Math.min(L.tries - 1, 4))) * (0.75 + Math.random() * 0.5);
    L.timer = setTimeout(function () {
      L.timer = null;
      self._connect(i);
    }, wait);
  };

  Room.prototype._checkAllFailed = function () {
    if (!this._allFailed) return;
    var allTried = this.links.every(function (L) {
      return !L.up && L.tries > 0;
    });
    if (allTried) {
      var why = this.links
        .map(function (L) {
          return L.url + ': ' + L.error;
        })
        .join(' / ');
      var reject = this._allFailed;
      this._allFailed = this._firstUp = null;
      this._shutdown(false);
      reject(netError('NO_RELAY', '중계 서버에 하나도 붙지 못했다 (' + why + ')'));
    }
  };

  Room.prototype._linkUp = function (i) {
    var L = this.links[i];
    if (this._firstUp) {
      var r = this._firstUp;
      this._firstUp = this._allFailed = null;
      r();
    }
    if (this.role === 'host' && this.roster) this._pubRetainedVia(L, this.base + '/roster', JSON.stringify(this.roster));
    if (this.role) this._pubVia(L, { k: 'hi', f: this.me, c: this.conn, s: this.seq }, 0);
    if (this.outbox.length) {
      var box = this.outbox;
      this.outbox = [];
      for (var k = 0; k < box.length; k++) this._pubText(box[k], 1);
    }
    this._status();
  };

  Room.prototype._shutdown = function (graceful) {
    this.closed = true;
    clearInterval(this._hb);
    this._hb = null;
    for (var id in this._gapTimers) clearTimeout(this._gapTimers[id]);
    this._gapTimers = {};
    this.links.forEach(function (L) {
      clearTimeout(L.timer);
      L.timer = null;
      if (L.link) L.link.close(graceful);
    });
    this.links = [];
    if (this._release) this._release(); // 이 자리를 같은 브라우저의 다른 창이 쓸 수 있게 한다
    this._release = null;
    if (this._onVisible && root && root.document) {
      root.document.removeEventListener('visibilitychange', this._onVisible);
      if (root.removeEventListener) root.removeEventListener('online', this._onVisible);
    }
    this._onVisible = null;
    this._status();
  };

  Room.prototype._watchVisibility = function () {
    var self = this;
    if (!root || !root.document || this._onVisible) return;
    this._onVisible = function () {
      if (self.closed || root.document.visibilityState === 'hidden') return;
      self.links.forEach(function (L, i) {
        if (L.up && L.link) L.link.probe(3000);
        else if (!L.link) self._connect(i);
      });
    };
    root.document.addEventListener('visibilitychange', this._onVisible);
    if (root.addEventListener) root.addEventListener('online', this._onVisible);
  };

  Room.prototype._startHeartbeat = function () {
    var self = this;
    if (this._hb) return;
    this._hb = setInterval(function () {
      self._pub({ k: 'hb', f: self.me, s: self.seq }, 0);
      self._sweep();
    }, this.hbMs);
  };

  // ------------------------------------------------ 안쪽: 보내기

  Room.prototype._pub = function (m, qos) {
    return this._pubText(JSON.stringify(m), qos);
  };

  Room.prototype._pubText = function (text, qos) {
    var any = false;
    for (var i = 0; i < this.links.length; i++) {
      var L = this.links[i];
      if (L.up && L.link && L.link.publish(this.base + '/m', text, qos, false)) any = true;
    }
    return any;
  };

  Room.prototype._pubVia = function (L, m, qos) {
    if (L.up && L.link) L.link.publish(this.base + '/m', JSON.stringify(m), qos, false);
  };

  Room.prototype._pubRetained = function (topic, text) {
    for (var i = 0; i < this.links.length; i++) this._pubRetainedVia(this.links[i], topic, text);
  };

  Room.prototype._pubRetainedVia = function (L, topic, text) {
    if (L.up && L.link) L.link.publish(topic, text, 1, true);
  };

  Room.prototype._publishRoster = function () {
    this._pubRetained(this.base + '/roster', JSON.stringify(this.roster));
    this._save();
  };

  // ------------------------------------------------ 안쪽: 받기

  Room.prototype._in = function (i, topic, payload) {
    if (this.closed) return;
    if (topic === this.base + '/roster') {
      if (payload) this._adoptRoster(parse(payload));
      return;
    }
    if (topic !== this.base + '/m') return;
    var m = parse(payload);
    if (!m || typeof m.f !== 'string' || m.f === this.me) return;
    if (m.k === 'join') {
      if (this.role === 'host') this._handleJoin(m.f);
      return;
    }
    if (m.k === 'bye') {
      this._bye(m, i);
      return;
    }
    this._seen(m.f, i, m.c);
    switch (m.k) {
      case 'hi':
        // g: 내가 그 사람에게서 받은 마지막 번호. 그 사람의 보낸 수가 뒤로 가지 않게 한다
        this._pubVia(
          this.links[i],
          { k: 'yo', f: this.me, c: this.conn, s: this.seq, to: m.f, g: this.next[m.f] === undefined ? undefined : this.next[m.f] - 1 },
          0
        );
        this._behind(m.f, m.s);
        break;
      case 'yo':
        if (m.to === this.me) this._catchUpSeq(m.g);
        this._behind(m.f, m.s);
        break;
      case 'hb':
        this._behind(m.f, m.s);
        break;
      case 'd':
        this._data(m);
        break;
      case 'sync?':
        this._answerSync(m);
        break;
      case 'st':
        if (m.to === this.me) this._applyState(m);
        break;
    }
  };

  Room.prototype._adoptRoster = function (r) {
    if (!r || typeof r.host !== 'string') return;
    var cur = this.roster;
    var same = cur && cur.host === r.host && cur.created === r.created;
    if (cur && same && (r.n || 0) <= (cur.n || 0)) return;
    if (cur && !same && (r.created || 0) <= (cur.created || 0)) return;
    var before = cur ? cur.guest : null;
    this.roster = r;
    this._save();
    if (r.guest && r.guest !== before && r.guest !== this.me && this.peers[r.guest] && this.peers[r.guest].online) {
      this._emit('peer', { type: 'join', role: 'guest' });
    }
    if (this._offRoster) this._offRoster();
  };

  Room.prototype._handleJoin = function (id) {
    var r = this.roster;
    if (!r || r.host !== this.me) return;
    if (r.guest && r.guest !== id) return; // 손님 자리가 찼으면 그 사람은 구경꾼이 된다
    if (r.guest !== id) this.roster = { v: 1, host: r.host, guest: id, created: r.created, n: (r.n || 1) + 1 };
    this._publishRoster();
  };

  Room.prototype._roleOf = function (id) {
    var r = this.roster;
    if (r && r.host === id) return 'host';
    if (r && r.guest === id) return 'guest';
    return 'watcher';
  };

  Room.prototype._isPlayer = function (id) {
    var role = this._roleOf(id);
    return role === 'host' || role === 'guest';
  };

  Room.prototype._seen = function (id, i, conn) {
    var p = this.peers[id] || (this.peers[id] = { seen: {}, conn: null, online: false });
    var rejoined = !!(conn && p.conn && conn !== p.conn); // 새로 고친 뒤 새 연결로 돌아왔다
    if (rejoined) p.seen = {};
    p.seen[i] = Date.now();
    if (conn) p.conn = conn;
    if (!p.online || rejoined) {
      p.online = true;
      this._emit('peer', { type: 'join', role: this._roleOf(id) });
    }
  };

  Room.prototype._bye = function (m, i) {
    var p = this.peers[m.f];
    if (!p || !p.online) return;
    if (m.c && p.conn && m.c !== p.conn) return; // 새로 고치기 전 연결이 남긴 작별은 버린다
    if (m.w) delete p.seen[i];
    else p.seen = {};
    var now = Date.now();
    var alive = false;
    for (var k in p.seen) if (now - p.seen[k] < this.awayMs) alive = true;
    if (!alive) {
      p.online = false;
      this._emit('peer', { type: 'leave', role: this._roleOf(m.f) });
    }
  };

  Room.prototype._sweep = function () {
    var now = Date.now();
    for (var id in this.peers) {
      var p = this.peers[id];
      if (!p.online) continue;
      var alive = false;
      for (var k in p.seen) if (now - p.seen[k] < this.awayMs) alive = true;
      if (!alive) {
        p.online = false;
        this._emit('peer', { type: 'leave', role: this._roleOf(id) });
      }
    }
  };

  Room.prototype._data = function (m) {
    var id = m.f;
    var s = m.s;
    if (!this._isPlayer(id) || typeof s !== 'number') return;
    var next = this.next[id];
    if (next === undefined) {
      // 처음 보는 상대: 그 사람이 보낸 마지막 번호(hi, yo, hb)를 알 때까지 잡아 둔다
      this._hold(id, s, m.p);
      this._gapCheck(id);
      return;
    }
    if (s < next) return; // 이미 받은 것
    if (s > next) {
      this._hold(id, s, m.p);
      this._gapCheck(id);
      return;
    }
    this._deliver(id, s, m.p);
    this._drain(id);
  };

  Room.prototype._hold = function (id, s, p) {
    var h = this.held[id] || (this.held[id] = new Map());
    h.set(s, p);
  };

  Room.prototype._deliver = function (id, s, p) {
    this.next[id] = s + 1;
    this._emit('message', p, { from: this._roleOf(id), seq: s });
  };

  Room.prototype._drain = function (id) {
    var h = this.held[id];
    if (!h) return;
    var self = this;
    h.forEach(function (_, s) {
      if (s < self.next[id]) h.delete(s);
    });
    while (h.has(this.next[id])) {
      var s = this.next[id];
      var p = h.get(s);
      h.delete(s);
      this._deliver(id, s, p);
    }
    if (h.size && !this._gapTimers[id]) this._gapCheck(id);
  };

  // hi, yo, hb에 실린 '상대가 보낸 마지막 번호'(s)를 보고 덜 받은 것이 있는지 본다.
  Room.prototype._behind = function (id, s) {
    if (!this._isPlayer(id) || typeof s !== 'number') return;
    if (this.next[id] === undefined) {
      if (this.catchUp === 'skip') {
        // 잡아 둔 것이 있으면 그것부터, 없으면 지금부터 받는다
        this.next[id] = Math.min(s + 1, this._lowestHeld(id));
        this._drain(id);
      } else if (s === 0) {
        this.next[id] = 1; // 상대가 아직 아무것도 안 보냈다
        this._drain(id);
      } else {
        this._requestSync(id); // 들어오기 전 것은 상태로 받는다. 받을 때까지 잡아 둔다
      }
      return;
    }
    if (s >= this.next[id]) this._gapCheck(id, s);
  };

  Room.prototype._lowestHeld = function (id) {
    var h = this.held[id];
    var lo = Infinity;
    if (h) h.forEach(function (_, k) {
      if (k < lo) lo = k;
    });
    return lo;
  };

  // 빈 번호가 생기면 잠깐(gapMs) 다른 중계로 오기를 기다린다. 그래도 비어 있으면
  // 'state' 방식은 상대에게 최신 상태를 청하고, 'skip' 방식은 빈 번호를 건너뛰고 순서대로 넘긴다.
  Room.prototype._gapCheck = function (id, upTo) {
    var self = this;
    if (typeof upTo === 'number') this._gapUpTo[id] = Math.max(this._gapUpTo[id] || 0, upTo);
    if (this._gapTimers[id]) return;
    var mark = this.next[id];
    this._gapTimers[id] = setTimeout(function () {
      delete self._gapTimers[id];
      if (self.closed) return;
      var next = self.next[id];
      var lo = self._lowestHeld(id);
      var top = self._gapUpTo[id] || 0;
      var missing = next === undefined || lo < Infinity || top >= next;
      if (!missing) {
        delete self._gapUpTo[id];
        return;
      }
      if (next !== mark) {
        self._gapCheck(id); // 그사이 받은 것이 있으니 한 번 더 기다린다
        return;
      }
      if (self.catchUp === 'skip') {
        self.next[id] = lo < Infinity ? lo : Math.max(next || 1, top + 1);
        delete self._gapUpTo[id];
        self._drain(id);
      } else {
        self._requestSync(id);
      }
    }, this.gapMs);
  };

  Room.prototype._requestSync = function (id) {
    var now = Date.now();
    if (this._syncAt[id] && now - this._syncAt[id] < this.gapMs) return;
    this._syncAt[id] = now;
    this._pub({ k: 'sync?', f: this.me, to: id, q: rid(6) }, 1);
  };

  Room.prototype._answerSync = function (m) {
    if (m.to !== this.me || (this.role !== 'host' && this.role !== 'guest')) return;
    if (m.q) {
      if (this._answered[m.q]) return; // 여러 중계로 같은 청이 겹쳐 온 것
      this._answered[m.q] = 1;
    }
    var state = null;
    if (this.getState) {
      try {
        state = this.getState();
      } catch (e) {
        state = null;
      }
    }
    var got = this.next[m.f] === undefined ? 0 : this.next[m.f] - 1;
    this._pub({ k: 'st', f: this.me, to: m.f, s: this.seq, g: got, p: state === undefined ? null : state }, 1);
  };

  Room.prototype._applyState = function (m) {
    var id = m.f;
    if (!this._isPlayer(id) || typeof m.s !== 'number') return;
    var known = this.next[id];
    if (known !== undefined && m.s < known) {
      this._drain(id);
      return; // 이미 다 받은 상태다
    }
    this._catchUpSeq(m.g);
    this.next[id] = m.s + 1;
    clearTimeout(this._gapTimers[id]);
    delete this._gapTimers[id];
    delete this._gapUpTo[id];
    this._emit('state', m.p, { from: this._roleOf(id), seq: m.s, gotFromMe: m.g });
    this._drain(id);
  };

  // ------------------------------------------------ 안쪽: 자리 표
  // 이 탭(sessionStorage)에는 { id, seq, role, guest, t } 하나, 이 브라우저(localStorage)에는
  // 방 코드별로 { seats: [...] }를 둔다. t가 24시간 지난 것은 버린다.

  var KEY_PREFIX = 'alkkagi-net:';

  Room.prototype._key = function () {
    return KEY_PREFIX + this.code;
  };

  Room.prototype._lockName = function (id) {
    return KEY_PREFIX + this.code + ':' + id;
  };

  function readJSON(store, key) {
    if (!store) return null;
    try {
      return parse(store.getItem(key));
    } catch (e) {
      return null;
    }
  }

  Room.prototype._fresh = function (seat, now) {
    return !!seat && typeof seat.id === 'string' && typeof seat.t === 'number' && now - seat.t < this.seatTtlMs;
  };

  Room.prototype._localSeats = function (now) {
    var self = this;
    var box = readJSON(this.local, this._key());
    var seats = box && Array.isArray(box.seats) ? box.seats : [];
    var rank = { host: 0, guest: 1 };
    return seats
      .filter(function (x) {
        return self._fresh(x, now);
      })
      .sort(function (a, b) {
        var ra = a.role in rank ? rank[a.role] : 2;
        var rb = b.role in rank ? rank[b.role] : 2;
        return ra - rb || b.t - a.t;
      });
  };

  // 이 브라우저에 남은 다른 방의 자리 표 중 24시간 지난 것을 지운다.
  Room.prototype._sweepLocal = function (now) {
    var store = this.local;
    if (!store) return;
    try {
      var keys = [];
      for (var i = 0; i < store.length; i++) {
        var k = store.key(i);
        if (k && k.indexOf(KEY_PREFIX) === 0) keys.push(k);
      }
      for (var j = 0; j < keys.length; j++) {
        var box = readJSON(store, keys[j]);
        var self = this;
        var live = box && Array.isArray(box.seats)
          ? box.seats.filter(function (x) {
              return self._fresh(x, now);
            })
          : [];
        if (!live.length) store.removeItem(keys[j]);
        else if (live.length !== box.seats.length) store.setItem(keys[j], JSON.stringify({ v: 1, seats: live }));
      }
    } catch (e) {}
  };

  // 내 자리를 정한다. 이 탭의 자리 표가 먼저이고(새로 고침), 없으면 이 브라우저의 자리 표 중
  // 다른 창이 쓰지 않는 것(탭이 지워진 뒤), 그것도 없으면 새 번호다.
  Room.prototype._claim = function (fresh) {
    var self = this;
    var now = Date.now();
    this._sweepLocal(now);
    var cands = [];
    if (!fresh) {
      var mine = readJSON(this.storage, this._key());
      if (this._fresh(mine, now)) cands.push({ seat: mine, wait: 3000 }); // 새로 고침: 앞 페이지가 잠금을 풀 때까지 조금 기다린다
      if (this.locks) {
        this._localSeats(now).forEach(function (x) {
          if (!cands.some(function (c) {
            return c.seat.id === x.id;
          })) cands.push({ seat: x, wait: 500 }); // 방금 닫힌 창이 잠금을 풀 시간을 조금 준다
        });
      }
    }
    function adopt(seat) {
      self.me = seat.id;
      self.seq = seat.seq || 0;
      self.savedRole = seat.role || null;
      self.savedGuest = seat.guest || null;
    }
    function brandNew() {
      adopt({ id: rid(12), seq: 0 });
    }
    if (!this.locks) {
      // 잠금이 없는 브라우저: 다른 창이 쓰는지 알 수 없으니 이 탭의 자리 표만 쓴다
      if (cands.length) adopt(cands[0].seat);
      else brandNew();
      return Promise.resolve();
    }
    var i = 0;
    function tryNext() {
      if (i >= cands.length) {
        brandNew();
        return holdLock(self.locks, self._lockName(self.me), 0).then(function (release) {
          self._release = release;
        });
      }
      var c = cands[i++];
      return holdLock(self.locks, self._lockName(c.seat.id), c.wait).then(function (release) {
        if (!release) return tryNext(); // 같은 브라우저의 다른 창이 쓰는 중
        self._release = release;
        adopt(c.seat);
      });
    }
    return tryNext();
  };

  // 상대가 나에게서 받은 번호가 내 보낸 수보다 크면 따라간다(저장이 덜 된 채로 탭이 지워졌을 때).
  Room.prototype._catchUpSeq = function (got) {
    if (typeof got === 'number' && got > this.seq) {
      this.seq = got;
      this._save();
    }
  };

  Room.prototype._save = function () {
    if (!this.code || !this.me) return;
    var now = Date.now();
    var seat = { id: this.me, seq: this.seq, role: this.role, guest: this.roster ? this.roster.guest : null, t: now };
    if (this.storage) {
      try {
        this.storage.setItem(this._key(), JSON.stringify(seat));
      } catch (e) {}
    }
    if (this.local) {
      var self = this;
      var others = this._localSeats(now)
        .filter(function (x) {
          return x.id !== self.me;
        })
        .sort(function (a, b) {
          return a.t - b.t;
        });
      var seats = others.concat([seat]).slice(-8); // 가장 최근 8개만 남긴다
      try {
        this.local.setItem(this._key(), JSON.stringify({ v: 1, seats: seats }));
      } catch (e) {}
    }
  };

  // ------------------------------------------------ 안쪽: 기다리기와 알림

  Room.prototype._waitFor = function (fn, ms) {
    var self = this;
    return new Promise(function (resolve) {
      var t0 = Date.now();
      (function tick() {
        var v = fn();
        if (v || self.closed || Date.now() - t0 >= ms) resolve(v || null);
        else setTimeout(tick, 100);
      })();
    });
  };

  // 붙은 중계에서 남아 있던 방 표가 올 시간을 준다.
  Room.prototype._settle = function (ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  };

  Room.prototype._status = function () {
    var up = this.links.filter(function (L) {
      return L.up;
    }).length;
    this._emit('status', {
      relaysUp: up,
      relays: this.links.length,
      role: this.role,
      waitingHost: !!this._waitingHost,
      closed: this.closed,
    });
  };

  // 게임 쪽이 쓰는 얇은 겉. 빈 번호는 건너뛰고('skip') 순서만 지킨다. 번호를 보고 상태를
  // 다시 청하는 일은 게임이 한다.
  //   const t = AlkkagiNet.transport();
  //   t.create() -> Promise<{ code }>            방장
  //   t.join(code) -> Promise<{ role }>          'guest' | 'watcher' (방장이 새로 고친 뒤면 'host')
  //   t.send(obj)                                구경꾼이면 false
  //   t.onMessage(fn)                            fn(obj, { from, seq }). 보낸 사람별로 보낸 순서대로
  //   t.onPeers(fn)                              fn({ host, guest, watchers }). 나를 포함해 지금 방에 있는 자리
  //   t.leave()
  function transport(opts) {
    var o = {};
    for (var k in opts || {}) o[k] = opts[k];
    if (!o.catchUp) o.catchUp = 'skip';
    var room = new Room(o);
    var peerFns = [];
    function snapshot() {
      var out = { host: false, guest: false, watchers: 0 };
      function add(role) {
        if (role === 'host') out.host = true;
        else if (role === 'guest') out.guest = true;
        else if (role === 'watcher') out.watchers++;
      }
      if (!room.closed) add(room.role);
      for (var id in room.peers) if (room.peers[id].online) add(room._roleOf(id));
      return out;
    }
    var last = '';
    function firePeers() {
      var snap = snapshot();
      var key = JSON.stringify(snap);
      if (key === last) return;
      last = key;
      for (var i = 0; i < peerFns.length; i++) {
        try {
          peerFns[i](snap);
        } catch (e) {
          if (root && root.console) root.console.error(e);
        }
      }
    }
    room.onPeer(firePeers);
    return {
      create: function () {
        return room.createRoom().then(function (code) {
          firePeers();
          return { code: code };
        });
      },
      join: function (code) {
        return room.joinRoom(code).then(function (role) {
          firePeers();
          return { role: role };
        });
      },
      send: function (obj) {
        return room.send(obj);
      },
      onMessage: function (fn) {
        room.onMessage(fn);
      },
      onPeers: function (fn) {
        peerFns.push(fn);
      },
      leave: function () {
        room.leave();
      },
      get code() {
        return room.code;
      },
      get role() {
        return room.role;
      },
      room: room,
    };
  }

  return {
    create: function (opts) {
      return new Room(opts);
    },
    transport: transport,
    RELAYS: RELAYS.map(function (r) {
      return r.url;
    }),
    normalizeCode: normalizeCode,
    _MqttLink: MqttLink,
  };
});
