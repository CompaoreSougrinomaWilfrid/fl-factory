/* The network: TSCH (IEEE 802.15.4), the time-slotted access used by WirelessHART and 6TiSCH.
   Time is cut into slots of 10 ms, and slots are grouped in slotframes of 101. A network manager decides,
   for each slotframe, who talks to whom in which slot. The channel changes at every slot.
   Everything here advances one slot at a time, and each slot says exactly what has happened in it. */
var Network = (function () {
  "use strict";
  var SLOT = 0.01, FRAME = 101, TRIES = 4, PIECE = 80, FULL = 127, ACK = 27, SHORT = 40, FLOOR = -85, PASSES = 8;
  var VOLT = 3, RX = 4.6e-3, TX = { 0: 4.8e-3, 4: 9.6e-3, 8: 14.8e-3 }, CPU = 52e-6 * 64;     /* nRF52840, in amperes */
  var GUARD = 1.1e-3, IDLE = 2.2e-3;                                                          /* default timeslot of the standard */

  function air(bytes) { return (bytes + 6) * 32e-6; }                                         /* 250 kbit/s, 6 bytes of heading */

  function Network(plant, o) {
    this.o = o; this.plant = plant; this.rng = new Rng(o.seed * 31 + 7); this.radio = new Radio(plant, new Rng(o.seed * 13 + 5)); this.n = plant.motors.length + 1;
    this.slot = 0; this.off = {}; this.totals = { sent: 0, lost: 0, dropped: 0 };
    this.energy = Net.range(this.n).map(function () { return { model: 0, train: 0, send: 0, relay: 0, other: 0 }; });
    this.route();
  }
  Network.prototype.time = function () { return this.slot * SLOT; };

  /* Tree towards the gateway: each motor takes the path with the fewest expected transmissions,
     and avoids links weaker than -85 dBm as long as another path exists. */
  Network.prototype.route = function () {
    var self = this, n = this.n, cost = new Array(n).fill(Infinity), done = {}, i, j, best; this.parent = new Array(n).fill(-1); this.depth = new Array(n).fill(0); cost[0] = 0;
    for (;;) {
      best = -1; for (i = 0; i < n; i++) if (!done[i] && !this.off[i] && cost[i] < Infinity && (best < 0 || cost[i] < cost[best])) best = i;
      if (best < 0) break; done[best] = true;
      for (j = 1; j < n; j++) if (!done[j] && !this.off[j]) {
        var q = this.radio.quality(j, best, this.o.power), weak = this.radio.mean[j][best] + this.o.power < FLOOR, c = q < 0.05 ? Infinity : cost[best] + 1 / q + (weak ? 3 : 0);
        if (c < cost[j]) { cost[j] = c; this.parent[j] = best; this.depth[j] = this.depth[best] + 1; }
      }
    }
    this.children = Net.range(n).map(function (p) { return Net.range(n).filter(function (c) { return self.parent[c] === p; }); });
    this.deep = Math.max.apply(null, this.depth);
  };
  Network.prototype.path = function (i) { var p = [i]; while (this.parent[i] >= 0) p.push(i = this.parent[i]); return p; };

  /* The channel of a link in the current slot. Without hopping, the link stays on one channel for ever. */
  Network.prototype.channel = function (link) { return Radio.HOPS[((this.o.hop ? this.slot : 0) + link) % 16]; };
  Network.prototype.spend = function (i, kind, seconds, ampere) { this.energy[i][kind] += seconds * ampere * VOLT; };

  /* One frame from a node to one or several others. A frame to a single node is acknowledged. */
  Network.prototype.send = function (from, to, link, bytes, kind) {
    var self = this, o = this.o, ch = this.channel(link), many = to.length > 1 || kind === "model", tx = TX[o.power], got = [], hit = false, power = 0;
    var mine = kind === "update" ? "send" : kind === "ask" ? "other" : kind;
    this.spend(from, mine, air(bytes), tx); if (!many) this.spend(from, mine, 0.4e-3 + air(ACK), RX);
    to.forEach(function (r) {
      var q = self.radio.send(from, r, ch, bytes, o.power, o.wifi, self.rng), side = kind === "model" ? "model" : kind === "ask" ? "other" : "relay"; hit = hit || q.hit; power = q.power;
      self.spend(r, side, GUARD + (q.ok || q.power > -100 ? air(bytes) : IDLE - GUARD), RX);
      if (q.ok) { got.push(r); if (!many) self.spend(r, side, air(ACK), tx); }
    });
    this.totals.sent++; if (!got.length) this.totals.lost++;
    return { from: from, to: to, channel: ch, kind: kind, got: got, hit: hit, power: power };
  };
  /* Ends a slot: the clock advances, and once per slotframe everybody listens to stay synchronised. */
  Network.prototype.tick = function (cells, phase) {
    if (this.slot % FRAME === 0) for (var i = 1; i < this.n; i++) if (!this.off[i]) this.spend(i, "other", IDLE, RX);
    var s = { slot: this.slot % FRAME, frame: Math.floor(this.slot / FRAME), cells: cells, phase: phase }; this.slot++; return s;
  };

  /* 1. The model goes down the tree, ring by ring, one piece per slot. Nobody acknowledges a broadcast:
        at the end of each pass, the children say which pieces they miss and the parent sends these again. */
  Network.prototype.download = function* (bytes) {
    var self = this, pieces = Math.ceil(bytes / PIECE), level, pass; this.pieces = pieces;
    this.has = Net.range(this.n).map(function (i) { return new Set(i ? [] : Net.range(pieces)); });
    for (level = 0; level < this.deep; level++) {
      var senders = Net.range(this.n).filter(function (i) { return self.depth[i] === level && self.children[i].length && !self.off[i]; }), todo = {}; senders.forEach(function (s) { todo[s] = Array.from(self.has[s]); });
      for (pass = 0; pass < PASSES && senders.some(function (s) { return todo[s].length; }); pass++) {
        while (senders.some(function (s) { return todo[s].length; })) {
          var cells = []; senders.forEach(function (s) {
            if (!todo[s].length) return; var k = todo[s].shift(), who = self.children[s].filter(function (c) { return !self.has[c].has(k); }); if (!who.length) return;
            var c = self.send(s, who, s, FULL, "model"); c.piece = k; c.got.forEach(function (r) { self.has[r].add(k); }); cells.push(c);
          });
          yield this.tick(cells, "download");
        }
        var asking = senders.map(function (s) { return self.children[s].filter(function (c) { return self.has[c].size < self.has[s].size; }); });
        while (asking.some(function (l) { return l.length; })) {
          var calls = []; asking.forEach(function (l, i) {
            if (!l.length) return; var c = l.shift(), s = senders[i], r = self.send(c, [s], c, SHORT, "ask"); calls.push(r);
            if (r.got.length) self.has[s].forEach(function (k) { if (!self.has[c].has(k) && todo[s].indexOf(k) < 0) todo[s].push(k); });
          });
          yield this.tick(calls, "download");
        }
        senders.forEach(function (s) { if (!todo[s].length && self.children[s].some(function (c) { return self.has[c].size < self.has[s].size; })) todo[s] = Array.from(self.has[s]).filter(function (k) { return self.children[s].some(function (c) { return !self.has[c].has(k); }); }); });
      }
    }
  };
  Network.prototype.complete = function (i) { return this.has[i].size === this.pieces; };

  /* 2. The motors that have the whole model train at the same time. The radio is silent. */
  Network.prototype.compute = function (list, seconds) { var self = this; list.forEach(function (i) { self.spend(i, "train", seconds, CPU); }); return Math.max(1, Math.ceil(seconds / SLOT)); };

  /* 3. The updates go up the tree, piece by piece, from one motor to the next. */
  Network.prototype.upload = function* (list, bytes, deadline) {
    var self = this, pieces = Math.ceil(bytes / PIECE), n = this.n, last = this.slot + Math.floor((deadline - (this.time() - this.start)) / SLOT);
    this.queue = Net.range(n).map(function () { return []; }); this.arrived = {}; this.upPieces = pieces; var gone = {};
    list.forEach(function (i) { self.arrived[i] = new Set(); gone[i] = []; for (var k = 0; k < pieces; k++) self.queue[i].push({ owner: i, piece: k, tries: 0 }); });
    function left(i) { return pieces - self.arrived[i].size; }
    while (list.some(left) && this.slot < last) {
      var plan = this.plan(list, left, gone), s;
      for (s = 0; s < FRAME && list.some(left) && this.slot < last; s++) {
        var cells = []; (plan[s] || []).forEach(function (c) {
          var q, r, item;
          if (c.ask) {                                                           /* the server asks again for the pieces that were given up */
            if (c.ask.at !== c.from) return; r = self.send(c.from, [c.to], c.to, SHORT, "ask"); cells.push(r);
            if (r.got.length) { c.ask.at = c.to; if (c.to === c.ask.owner) gone[c.to].splice(0).forEach(function (k) { self.queue[c.to].push({ owner: c.to, piece: k, tries: 0 }); }); }
            return;
          }
          q = self.queue[c.from]; if (!q.length) { if (c.to) self.spend(c.to, "other", IDLE, RX); return; }
          item = q[0]; r = self.send(c.from, [c.to], c.from, FULL, item.owner === c.from ? "update" : "relay"); r.owner = item.owner; r.piece = item.piece; cells.push(r); item.tries++;
          if (r.got.length) { q.shift(); if (c.to === 0) self.arrived[item.owner].add(item.piece); else self.queue[c.to].push({ owner: item.owner, piece: item.piece, tries: 0 }); }
          else if (item.tries >= TRIES) { q.shift(); gone[item.owner].push(item.piece); self.totals.dropped++; }
        });
        yield this.tick(cells, "upload");
      }
    }
  };

  /* The work of the network manager for one slotframe: it looks at the queues and fills the slots.
     The gateway has a single radio, so it hears one motor per slot. The update that is closest to its end goes first.
     Meanwhile, motors that are further away can pass their pieces on, on other channels.
     Some frames will be lost, so each link also gets spare slots: one more for every three it needs. */
  Network.prototype.plan = function (list, left, gone) {
    var self = this, plan = [], q = this.queue.map(function (l) { return l.map(function (p) { return p.owner; }); }), need = {}, at = 0, s, spare = new Array(this.n).fill(0), far = Net.range(this.n).filter(function (i) { return self.depth[i] > 1; }).sort(function (a, b) { return self.depth[b] - self.depth[a]; });
    list.forEach(function (i) {
      need[i] = left(i); if (!gone[i].length || q.some(function (l) { return l.indexOf(i) >= 0; })) return;
      var p = self.path(i).reverse(), ask = { owner: i, at: 0 }; for (var h = 1; h < p.length && at < FRAME; h++) plan[at++] = [{ from: p[h - 1], to: p[h], ask: ask }];
    });
    for (s = at; s < FRAME; s++) {
      var busy = {}, cells = [], first = -1;
      this.children[0].forEach(function (c) { if (q[c].length && (first < 0 || need[q[c][0]] < need[q[first][0]])) first = c; });
      if (first >= 0) { need[q[first].shift()]--; cells.push({ from: first, to: 0 }); busy[first] = busy[0] = true; spare[first] += 1 / 3; }
      var moves = []; far.filter(function (i) { return q[i].length; }).sort(function (a, b) { return self.depth[b] - self.depth[a] || q[b].length - q[a].length; }).forEach(function (i) {
        var p = self.parent[i]; if (busy[i] || busy[p]) return; busy[i] = busy[p] = true; cells.push({ from: i, to: p }); moves.push([p, q[i].shift()]); spare[i] += 1 / 3;
      });
      moves.forEach(function (m) { q[m[0]].push(m[1]); }); if (!cells.length) break; plan[s] = cells;
    }
    spare = spare.map(Math.ceil);
    for (; s < FRAME && spare.some(Boolean); s++) {
      var used = {}, extra = [], next = -1;
      far.forEach(function (i) { var p = self.parent[i]; if (!spare[i] || used[i] || used[p]) return; spare[i]--; used[i] = used[p] = true; extra.push({ from: i, to: p }); });
      this.children[0].forEach(function (c) { if (spare[c] && !used[c] && (next < 0 || spare[c] > spare[next])) next = c; });
      if (next >= 0) { spare[next]--; extra.push({ from: next, to: 0 }); }
      plan[s] = extra;
    }
    return plan;
  };
  Network.SLOT = SLOT; Network.FRAME = FRAME; Network.PIECE = PIECE;
  return Network;
})();
