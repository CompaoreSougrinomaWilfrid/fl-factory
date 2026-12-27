/* The radio: IEEE 802.15.4 at 2.4 GHz, 250 kbit/s, 16 channels, inside a building full of metal. */
var Radio = (function () {
  "use strict";
  var GHZ = 2.44, HOUSING = 5, NOISE = -100.5;
  /* Default hopping sequence of IEEE 802.15.4 for 16 channels, as given in RFC 8180. */
  var HOPS = [16, 17, 23, 18, 26, 15, 25, 22, 19, 11, 12, 13, 24, 14, 20, 21];
  /* The four channels that a Wi-Fi network of 20 MHz covers. */
  var WIFI = { 0: [], 1: [11, 12, 13, 14], 6: [16, 17, 18, 19], 11: [21, 22, 23, 24] };
  var WIFI_POWER = 10, BUSY = 0.3, BURST = 0.0015;           /* dBm inside one 802.15.4 channel; share of the time; length of a burst, s */

  function log10(v) { return Math.log(v) / Math.LN10; }

  /* 3GPP TR 38.901, indoor factory: line of sight, or dense clutter with a low antenna. */
  function loss(d, blocked) {
    d = Math.max(1, d); var los = 31.84 + 21.5 * log10(d) + 19 * log10(GHZ);
    return blocked ? Math.max(los, 18.6 + 35.7 * log10(d) + 20 * log10(GHZ)) : los;
  }
  function crosses(a, b, r) {                                 /* does the segment a-b cross the rectangle r? (Liang-Barsky) */
    var t0 = 0, t1 = 1, dx = b[0] - a[0], dy = b[1] - a[1], e = 0.05, i, p, q, t;
    var P = [-dx, dx, -dy, dy], Q = [a[0] - r[0] - e, r[0] + r[2] - e - a[0], a[1] - r[1] - e, r[1] + r[3] - e - a[1]];
    for (i = 0; i < 4; i++) { p = P[i]; q = Q[i]; if (p === 0) { if (q < 0) return false; } else { t = q / p; if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; } } }
    return t0 < t1;
  }

  /* Bit error rate of the O-QPSK modulation with spreading (IEEE 802.15.4, annex on coexistence). */
  var C = [120, -560, 1820, -4368, 8008, -11440, 12870, -11440, 8008, -4368, 1820, -560, 120, -16, 1];
  function ber(sinr) { var s = 0; for (var k = 2; k <= 16; k++) s += C[k - 2] * Math.exp(20 * sinr * (1 / k - 1)); return Math.min(0.5, Math.max(0, s / 30)); }
  /* Chance that a frame of this many bytes arrives, for a received power and an interference in dBm. */
  function arrives(power, bytes, noise) { return Math.pow(1 - ber(Math.pow(10, (power - (noise === undefined ? NOISE : noise)) / 10)), 8 * bytes); }

  function Radio(plant, rng) {
    var n = plant.motors.length + 1, i, j; this.n = n; this.at = [plant.gateway].concat(plant.motors.map(function (m) { return m.at; }));
    this.mean = []; this.blocked = []; this.fade = {}; this.fromWifi = [];
    var boxes = plant.motors.map(function (m) { return m.box; }).concat(plant.others), at = this.at;
    function link(a, b) {
      var hidden = boxes.some(function (r) { return crosses(a, b, r); }), d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      return { hidden: hidden, loss: loss(d, hidden) + (hidden ? 7.2 : 4.3) * 0.6 * rng.normal() };
    }
    for (i = 0; i < n; i++) { this.mean.push([]); this.blocked.push([]); this.fromWifi.push(WIFI_POWER - link(plant.wifi, at[i]).loss - (i ? HOUSING : 0)); }
    for (i = 0; i < n; i++) for (j = 0; j < i; j++) { var l = link(at[i], at[j]), g = -l.loss - HOUSING * ((i ? 1 : 0) + (j ? 1 : 0)); this.mean[i][j] = this.mean[j][i] = g; this.blocked[i][j] = this.blocked[j][i] = l.hidden; }
  }
  /* Reflections: on each link, every channel is a little better or much worse than the mean. They change from one round to the next. */
  Radio.prototype.newFades = function (rng) {
    for (var i = 0; i < this.n; i++) for (var j = 0; j < i; j++) { var f = [], c; for (c = 11; c <= 26; c++) f[c] = fading(rng, this.blocked[i][j]); this.fade[i + "-" + j] = this.fade[j + "-" + i] = f; }
  };
  function fading(rng, hidden) {                              /* Rayleigh behind an obstacle, Rice with K = 7 dB in line of sight */
    var k = hidden ? 0 : 5, s = Math.sqrt(1 / (2 * (k + 1))), x = Math.sqrt(k / (k + 1)) + s * rng.normal(), y = s * rng.normal();
    return 10 * log10(x * x + y * y + 1e-9);
  }
  /* Tries one frame. Returns what happened, with the received power. */
  Radio.prototype.send = function (from, to, channel, bytes, power, wifi, rng) {
    var p = power + this.mean[from][to] + this.fade[from + "-" + to][channel], T = (bytes + 6) * 32e-6, hit = false, noise = NOISE;
    if (WIFI[wifi].indexOf(channel) >= 0 && rng.next() > (1 - BUSY) * Math.exp(-T / (BURST * (1 - BUSY) / BUSY))) { hit = true; noise = 10 * log10(Math.pow(10, NOISE / 10) + Math.pow(10, this.fromWifi[to] / 10)); }
    return { ok: rng.next() < arrives(p, bytes, noise), power: p, hit: hit };
  };
  /* Mean chance that a full frame arrives on a link, over the reflections and all the channels. */
  Radio.prototype.quality = function (from, to, power) {
    var rng = new Rng(9), s = 0, n = 300; for (var i = 0; i < n; i++) s += arrives(power + this.mean[from][to] + fading(rng, this.blocked[from][to]), 127); return s / n;
  };
  Radio.HOPS = HOPS; Radio.WIFI = WIFI; Radio.arrives = arrives; Radio.loss = loss; Radio.ber = ber; Radio.crosses = crosses;
  return Radio;
})();
