/* A fully connected neural network in plain JavaScript: ReLU between the layers, raw scores at the end.
   All the weights live in one flat array, p. A model that travels by radio is exactly this array. */
var Net = (function () {
  "use strict";
  function Net(sizes) {
    this.sizes = sizes; this.layers = [];
    for (var l = 0, at = 0; l < sizes.length - 1; l++) {
      this.layers.push({ a: sizes[l], b: sizes[l + 1], w: at, c: at + sizes[l] * sizes[l + 1] });   /* w: weights, c: biases */
      at += (sizes[l] + 1) * sizes[l + 1];
    }
    this.p = new Float64Array(at); this.h = [];
  }
  Net.prototype.init = function (rng, last) {
    var self = this;
    this.layers.forEach(function (L, l) {
      var s = Math.sqrt(2 / L.a) * (l === self.layers.length - 1 ? (last === undefined ? 0.3 : last) : 1);
      for (var i = 0; i < L.a * L.b; i++) self.p[L.w + i] = s * rng.normal();
    });
    return this;
  };
  Net.prototype.copy = function () { var n = new Net(this.sizes); n.p.set(this.p); return n; };

  /* Scores for n examples stored one after the other in x. Keeps every layer for backward(). */
  Net.prototype.forward = function (x, n) {
    var h = [x], l, L, i, j, k, v, out, p = this.p, a, b;
    for (l = 0; l < this.layers.length; l++) {
      L = this.layers[l]; a = L.a; b = L.b; out = new Float64Array(n * b); x = h[l];
      for (i = 0; i < n; i++) {
        for (k = 0; k < b; k++) out[i * b + k] = p[L.c + k];
        for (j = 0; j < a; j++) { v = x[i * a + j]; if (v !== 0) for (k = 0; k < b; k++) out[i * b + k] += v * p[L.w + j * b + k]; }
      }
      if (l < this.layers.length - 1) for (i = 0; i < out.length; i++) if (out[i] < 0) out[i] = 0;
      h.push(out);
    }
    this.h = h; return out;
  };

  /* Adds to grad the gradient of the loss, given its gradient on the scores. */
  Net.prototype.backward = function (dz, n, grad) {
    for (var l = this.layers.length - 1; l >= 0; l--) {
      var L = this.layers[l], a = L.a, b = L.b, x = this.h[l], below = l ? new Float64Array(n * a) : null, i, j, k, v, s;
      for (i = 0; i < n; i++) {
        for (k = 0; k < b; k++) grad[L.c + k] += dz[i * b + k];
        for (j = 0; j < a; j++) {
          v = x[i * a + j];
          if (v !== 0) for (k = 0; k < b; k++) grad[L.w + j * b + k] += v * dz[i * b + k];
          if (l && v > 0) { s = 0; for (k = 0; k < b; k++) s += this.p[L.w + j * b + k] * dz[i * b + k]; below[i * a + j] = s; }
        }
      }
      dz = below;
    }
    return grad;
  };

  /* Probabilities of the K classes. */
  function softmax(z, n, K) {
    var p = new Float64Array(n * K), i, k, m, s;
    for (i = 0; i < n; i++) {
      m = -Infinity; s = 0; for (k = 0; k < K; k++) m = Math.max(m, z[i * K + k]);
      for (k = 0; k < K; k++) s += (p[i * K + k] = Math.exp(z[i * K + k] - m)); for (k = 0; k < K; k++) p[i * K + k] /= s;
    }
    return p;
  }
  function range(K) { var r = []; for (var i = 0; i < K; i++) r.push(i); return r; }

  /* Cross-entropy with the labels y. Returns the mean loss and writes its gradient in dz. */
  function crossEntropy(z, y, n, K, dz) {
    var p = softmax(z, n, K), loss = 0, i, k;
    for (i = 0; i < n; i++) { loss -= Math.log(p[i * K + y[i]] + 1e-12); for (k = 0; k < K; k++) dz[i * K + k] = (p[i * K + k] - (k === y[i] ? 1 : 0)) / n; }
    return loss / n;
  }

  /* Gradient descent. Options: rate, momentum. */
  function Sgd(net, o) { this.net = net; this.o = o; this.v = new Float64Array(net.p.length); }
  Sgd.prototype.step = function (g) { for (var i = 0, p = this.net.p, v = this.v, m = this.o.momentum || 0; i < g.length; i++) { v[i] = m * v[i] + g[i]; p[i] -= this.o.rate * v[i]; } };

  function best(z, i, K) { for (var k = 1, b = 0; k < K; k++) if (z[i * K + k] > z[i * K + b]) b = k; return b; }

  Net.softmax = softmax; Net.crossEntropy = crossEntropy; Net.Sgd = Sgd; Net.best = best; Net.range = range;
  return Net;
})();
