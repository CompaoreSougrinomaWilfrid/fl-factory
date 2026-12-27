/* What is learned: local training on each motor, updates in few bits, and their average. */
var Learning = (function () {
  "use strict";
  var K = 10, HIDDEN = 48, BATCH = 10;

  function Learning(data, motors, o) {
    var self = this; this.o = o; this.data = data; this.t = 0;
    this.net = new Net([data.bands, HIDDEN, K]).init(new Rng(o.seed));
    this.motors = Bearings.share(data, motors).map(function (m, i) {
      m.id = i; m.net = self.net.copy(); m.alone = self.net.copy(); m.rng = new Rng(o.seed * 1000 + i); m.solo = new Rng(o.seed * 1000 + 500 + i); m.loss = []; m.update = null; return m;
    });
  }
  Learning.K = K;

  /* The learning rate falls slowly along a cosine, down to a fifth of its first value. */
  Learning.prototype.rate = function () { return this.o.rate * Math.max(0.2, 0.5 * (1 + Math.cos(Math.PI * Math.min(1, this.t / this.o.rounds)))); };

  function passes(net, d, epochs, rate, rng, loss) {
    var sgd = new Net.Sgd(net, { rate: rate, momentum: 0.9 }), size = net.sizes[0], e, i, order, n, x, y, dz, g;
    for (e = 0; e < epochs; e++) {
      order = rng.shuffle(Net.range(d.n));
      for (i = 0; i < d.n; i += BATCH) {
        var part = order.slice(i, i + BATCH); n = part.length; x = new Float64Array(n * size); y = part.map(function (j, k) { x.set(d.x.subarray(j * size, (j + 1) * size), k * size); return d.y[j]; });
        dz = new Float64Array(n * K); g = new Float64Array(net.p.length); loss.push(Net.crossEntropy(net.forward(x, n), y, n, K, dz)); sgd.step(net.backward(dz, n, g));
      }
    }
  }

  /* One motor trains from the model it has received, and keeps the difference: that is what it will send. */
  Learning.prototype.train = function (m, received) {
    var before = received || this.net.p; m.net.p.set(before); m.loss = [];
    passes(m.net, m.data, this.o.epochs, this.rate(), m.rng, m.loss);
    m.update = quantize(m.net, m.net.p.map(function (v, i) { return v - before[i]; }), this.o.bits, m.rng);
  };

  /* The same motor if it had stayed alone: same recordings, same number of passes, no exchange. */
  Learning.prototype.trainAlone = function (m) { passes(m.alone, m.data, this.o.epochs, this.rate(), m.solo, []); };

  /* Each block of weights gets its own scale. Rounding is random, so that it is right on average.
     With b bits, a weight becomes a whole number between -(2^(b-1) - 1) and 2^(b-1) - 1. */
  function quantize(net, d, bits, rng) {
    if (bits >= 32) return d;
    var out = new Float64Array(d.length), top = Math.pow(2, bits - 1) - 1;
    net.layers.forEach(function (L) {
      [[L.w, L.c], [L.c, L.c + L.b]].forEach(function (r) {
        var scale = 0, i, v, f; for (i = r[0]; i < r[1]; i++) scale = Math.max(scale, Math.abs(d[i])); if (!scale) return;
        for (i = r[0]; i < r[1]; i++) { v = d[i] / scale * top; f = Math.floor(v); out[i] = (f + (rng.next() < v - f ? 1 : 0)) * scale / top; }
      });
    });
    return out;
  }
  Learning.quantize = quantize;

  /* For comparison only: one model trained on the recordings of all the motors gathered in one place. */
  Learning.prototype.pooled = function () {
    var self = this, all = { n: 0, x: [], y: [] }, net = this.net.copy(), rng = new Rng(this.o.seed * 7 + 1), t = this.t;
    this.motors.forEach(function (m) { all.n += m.data.n; all.x = all.x.concat(Array.from(m.data.x)); all.y = all.y.concat(m.data.y); }); all.x = new Float64Array(all.x);
    for (this.t = 0; this.t < this.o.rounds; this.t++) passes(net, all, self.o.epochs, self.rate(), rng, []);
    this.t = t; return net;
  };

  /* The model as it is sent to the motors, in 8 bits. */
  Learning.prototype.broadcast = function () { return quantize(this.net, this.net.p, 8, new Rng(this.o.seed * 77 + this.t)); };

  /* The server adds the mean of the updates that have arrived complete. */
  Learning.prototype.average = function (list) {
    var total = list.reduce(function (a, m) { return a + m.data.n; }, 0), p = this.net.p;
    list.forEach(function (m) { for (var i = 0; i < p.length; i++) p[i] += m.data.n / total * m.update[i]; });
    this.t++;
  };

  /* Size in bytes of an update: the weights, one scale per block, and a short heading. */
  Learning.prototype.bytes = function (bits) { return Math.ceil(this.net.p.length * bits / 8) + (bits < 32 ? 16 : 0) + 8; };

  Learning.prototype.guess = function (net, part) { var z = net.forward(part.x, part.n), out = []; for (var i = 0; i < part.n; i++) out.push(Net.best(z, i, K)); return out; };
  Learning.prototype.accuracy = function (net) {
    var g = this.guess(net, this.data.test), y = this.data.test.state, right = 0, by = new Array(K).fill(0), i;
    for (i = 0; i < g.length; i++) if (g[i] === y[i]) { right++; by[y[i]]++; }
    return { all: right / g.length, by: by.map(function (v) { return v * K / g.length; }) };
  };
  return Learning;
})();
