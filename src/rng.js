/* A small random generator with a seed, so that every run can be repeated exactly.
   mulberry32 for the uniform numbers; the same few lines exist in Python in python/. */
var Rng = (function () {
  "use strict";
  function Rng(seed) { this.state = seed >>> 0; this.spare = null; }

  Rng.prototype.next = function () {
    var t = (this.state = (this.state + 0x6D2B79F5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  Rng.prototype.below = function (n) { return Math.floor(this.next() * n); };

  /* Box-Muller */
  Rng.prototype.normal = function () {
    var v, r;
    if (this.spare !== null) { v = this.spare; this.spare = null; return v; }
    r = Math.sqrt(-2 * Math.log(1 - this.next())); v = 2 * Math.PI * this.next();
    this.spare = r * Math.sin(v); return r * Math.cos(v);
  };

  Rng.prototype.shuffle = function (list) {
    for (var i = list.length - 1, j, t; i > 0; i--) { j = this.below(i + 1); t = list[i]; list[i] = list[j]; list[j] = t; }
    return list;
  };
  Rng.prototype.pick = function (n, k) {
    var all = []; for (var i = 0; i < n; i++) all.push(i);
    return this.shuffle(all).slice(0, k).sort(function (a, b) { return a - b; });
  };
  return Rng;
})();
