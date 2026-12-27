/* The real vibration recordings, unpacked, and the past of each motor. */
var Bearings = (function () {
  "use strict";
  var NAMES = ["healthy", "inner ring, small", "inner ring, medium", "inner ring, large", "ball, small", "ball, medium", "ball, large", "outer ring, small", "outer ring, medium", "outer ring, large"];
  /* The two faults that each motor has already had, and that a technician has named. */
  var PAST = [[1, 5], [7, 4], [9, 2], [8, 3], [6, 2], [5, 9], [3, 7], [6, 1], [3, 4], [8, 6], [1, 8], [4, 9]];
  var HEALTHY = 27, FAULTY = 30, CENTRE = 0, SPREAD = 1.5;

  function bin(s) { return typeof atob === "function" ? atob(s) : Buffer.from(s, "base64").toString("latin1"); }
  function unpack(P) {
    function part(q) {
      var raw = bin(q.x), n = q.state.length, x = new Float64Array(raw.length), i;
      for (i = 0; i < raw.length; i++) x[i] = (P.low + raw.charCodeAt(i) / 255 * (P.high - P.low) - CENTRE) / SPREAD;
      return { n: n, x: x, state: q.state.split("").map(Number), load: q.load.split("").map(Number) };
    }
    var raw = bin(P.waves), test = part(P.test), per = test.n / 40;
    return {
      bands: P.bands, speeds: P.speeds, train: part(P.train), test: test,
      /* The k-th test window of a state at a load, and the piece of signal that goes with it. */
      window: function (load, state, k) { return (load * 10 + state) * per + k % per; },
      wave: function (load, state, k) {
        var at = (load * 10 + state) * P.shown + k % P.shown, out = [], i, v;
        for (i = 0; i < P.samples; i++) { v = raw.charCodeAt(at * P.samples + i); out.push((v > 127 ? v - 256 : v) / 127 * P.tops[at]); }
        return out;
      },
      shown: P.shown
    };
  }

  /* Shares the training windows out: no window is on two motors. */
  function share(data, motors) {
    var used = {}, T = data.train;
    return Net.range(motors).map(function (m) {
      var load = m % 4, list = [];
      [0].concat(PAST[m % 12]).forEach(function (state) {
        var key = load + "/" + state, from = used[key] || 0, need = state ? FAULTY : HEALTHY, seen = 0;
        for (var i = 0; i < T.n; i++) if (T.load[i] === load && T.state[i] === state) { if (seen >= from && seen < from + need) list.push(i); seen++; }
        if (from + need > seen) throw new Error("not enough recordings for " + key);
        used[key] = from + need;
      });
      return { load: load, past: PAST[m % 12], list: list, data: take(T, list, data.bands) };
    });
  }
  function take(part, list, size) {
    var x = new Float64Array(list.length * size), y = [];
    list.forEach(function (j, i) { x.set(part.x.subarray(j * size, (j + 1) * size), i * size); y.push(part.state[j]); });
    return { n: list.length, x: x, y: y };
  }
  return { NAMES: NAMES, unpack: unpack, share: share };
})();
