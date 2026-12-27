/* One round of federated learning on top of the network. round() is a generator that stops at every slot. */
var Simulation = (function () {
  "use strict";
  var CYCLES = 10, CLOCK = 64e6;                       /* processor cycles per multiply-and-add, and per second (assumption: 10) */

  function Simulation(data, o) {
    this.o = o; this.learning = new Learning(data, Plant.motors.length, o); this.network = new Network(Plant, o); this.rng = new Rng(o.seed * 101 + 3); this.t = 0; this.history = [];
    this.learning.motors.forEach(function (m) { m.model = m.net.p.slice(); m.age = 0; });
    this.note({ seconds: 0, sent: 0, lost: 0, arrived: [], invited: [] });
  }
  Simulation.prototype.note = function (r) {
    var L = this.learning, a = L.accuracy(L.net); r.t = this.t; r.shared = a.all; r.by = a.by; r.time = this.network.time();
    r.alone = L.motors.reduce(function (s, m) { return s + L.accuracy(m.alone).all; }, 0) / L.motors.length; this.history.push(r); return r;
  };
  /* What a motor thinks of one window of vibrations, with a given set of weights: a probability for each state. */
  Simulation.prototype.diagnose = function (weights, window) {
    var L = this.learning, net = this.reader = this.reader || L.net.copy(), size = L.data.bands; net.p.set(weights);
    return Array.from(Net.softmax(net.forward(L.data.test.x.subarray(window * size, (window + 1) * size), 1), 1, Learning.K));
  };
  /* Training: three multiply-and-adds per weight and per window (one forward, two backward). */
  Simulation.prototype.trainingTime = function (m) { return 3 * this.learning.net.p.length * m.data.n * this.o.epochs * CYCLES / CLOCK; };

  Simulation.prototype.round = function* () {
    var self = this, L = this.learning, N = this.network, o = this.o, on = L.motors.filter(function (m) { return !N.off[m.id + 1]; }), was = { sent: N.totals.sent, lost: N.totals.lost };
    var before = N.energy.map(function (e) { return Object.assign({}, e); });
    N.start = N.time(); N.radio.newFades(N.rng);
    if (!on.length) { yield { phase: "wait" }; return; }

    var model = L.broadcast(); for (var s of N.download(L.bytes(8))) yield s;

    /* Everybody uses the new model; the chosen motors train it. */
    var invited = this.rng.pick(on.length, Math.min(o.join, on.length)).map(function (i) { return on[i]; }), chosen = invited.filter(function (m) { return N.complete(m.id + 1); });
    on.forEach(function (m) { if (N.complete(m.id + 1)) { m.model = model; m.age = self.t; } });       /* a motor out of reach keeps its old model */
    if (chosen.length) {
      var longest = Math.max.apply(null, chosen.map(function (m) { return self.trainingTime(m); })), slots = N.compute(chosen.map(function (m) { return m.id + 1; }), longest);
      chosen.forEach(function (m) { m.update = null; m.loss = []; });
      for (var i = 0; i < Math.max(slots, chosen.length); i++) { if (i < chosen.length) L.train(chosen[i], model); if (i < slots) yield Object.assign(N.tick([], "train"), { chosen: chosen, done: (i + 1) / slots }); }
      for (var u of N.upload(chosen.map(function (m) { return m.id + 1; }), L.bytes(o.bits), o.deadline)) yield u;
    }
    /* 4. The server only uses the updates that have arrived whole. */
    var whole = chosen.filter(function (m) { return N.arrived[m.id + 1].size === N.upPieces; });
    L.motors.forEach(function (m) { L.trainAlone(m); });
    if (whole.length) L.average(whole); else L.t++;
    this.t++;
    this.last = N.energy.map(function (e, i) { var d = {}; Object.keys(e).forEach(function (k) { d[k] = e[k] - before[i][k]; }); return d; });
    yield { phase: "average", whole: whole, invited: invited };

    /* 5. Test on recordings that no motor has trained on. */
    yield { phase: "test", result: this.note({ seconds: N.time() - N.start, sent: N.totals.sent - was.sent, lost: N.totals.lost - was.lost, arrived: whole.map(function (m) { return m.id; }), invited: invited.map(function (m) { return m.id; }) }) };
  };
  return Simulation;
})();
