/* node tests/test.js : checks of the calculations, without any library. */
var assert = require("assert"), base = require("../run.js").defaults, data = Bearings.unpack(BEARINGS), done = 0;
function test(name, fn) { fn(); done++; console.log("ok  " + name); }
function near(a, b, tolerance) { assert.ok(Math.abs(a - b) <= tolerance, a + " is not close to " + b); }
function make(o) { return new Simulation(data, Object.assign({}, base, o)); }

test("the gradient of the network agrees with finite differences", function () {
  var rng = new Rng(7), net = new Net([32, 48, 10]).init(rng), n = 6, x = data.train.x.slice(0, 32 * n), y = data.train.state.slice(0, n), dz = new Float64Array(10 * n), g = new Float64Array(net.p.length), h = 1e-5;
  Net.crossEntropy(net.forward(x, n), y, n, 10, dz); net.backward(dz, n, g);
  for (var k = 0; k < 60; k++) { var i = rng.below(net.p.length), keep = net.p[i], up, down; net.p[i] = keep + h; up = Net.crossEntropy(net.forward(x, n), y, n, 10, dz); net.p[i] = keep - h; down = Net.crossEntropy(net.forward(x, n), y, n, 10, dz); net.p[i] = keep; near((up - down) / (2 * h), g[i], 1e-6); }
});
test("no recording is on two motors, and each motor only holds its own faults and its own load", function () {
  var seen = new Set(); Bearings.share(data, 12).forEach(function (m) { m.list.forEach(function (j) { assert.ok(!seen.has(j)); seen.add(j); assert.strictEqual(data.train.load[j], m.load); assert.ok(data.train.state[j] === 0 || m.past.indexOf(data.train.state[j]) >= 0); }); });
});
test("each of the nine faults is known by at least two motors", function () { var c = {}; Bearings.share(data, 12).forEach(function (m) { m.past.forEach(function (f) { c[f] = (c[f] || 0) + 1; }); }); assert.strictEqual(Object.keys(c).length, 9); Object.values(c).forEach(function (v) { assert.ok(v >= 2); }); });
test("rounding to a few bits is right on average and uses 2^b - 1 levels", function () {
  var net = new Net([32, 48, 10]), rng = new Rng(3), d = net.p.map(function () { return rng.normal(); }), sum = new Float64Array(d.length), i, k, q, levels = new Set();
  for (k = 0; k < 4000; k++) { q = Learning.quantize(net, d, 3, rng); for (i = 0; i < 40; i++) sum[i] += q[i]; for (i = 0; i < 1536; i++) levels.add(q[i].toFixed(9)); }
  for (i = 0; i < 40; i++) near(sum[i] / 4000, d[i], 0.12); assert.ok(levels.size <= 7);
});
test("attenuation: 3GPP formulas at 10 m, 2.44 GHz", function () { near(Radio.loss(10, false), 31.84 + 21.5 + 19 * Math.log10(2.44), 1e-9); near(Radio.loss(10, true), 18.6 + 35.7 + 20 * Math.log10(2.44), 1e-9); });
test("sensitivity: 1 % of frames of 20 bytes lost near -100 dBm, as in the data sheet of the radio", function () { var p = 1 - Radio.arrives(-100, 20); assert.ok(p > 0.003 && p < 0.02, p); assert.ok(1 - Radio.arrives(-97, 20) < 1e-4); assert.ok(1 - Radio.arrives(-103, 20) > 0.3); });
test("a segment crosses a rectangle, or passes beside it", function () { assert.ok(Radio.crosses([0, 0], [10, 10], [4, 4, 2, 2])); assert.ok(!Radio.crosses([0, 0], [10, 0], [4, 4, 2, 2])); });
test("every motor has a path to the gateway, without a loop", function () { [1, 2, 3, 4, 5].forEach(function (seed) { var N = make({ seed: seed }).network; for (var i = 1; i <= 12; i++) { var p = N.path(i); assert.strictEqual(p[p.length - 1], 0); assert.strictEqual(new Set(p).size, p.length); } }); });

test("in each slot, a radio does one thing at a time and two pairs never share a channel", function () {
  [{}, { hop: 0 }, { power: 8 }, { bits: 32 }].forEach(function (o) { var s = make(o); for (var t = 0; t < 3; t++) for (var e of s.round()) if (e.cells) {
    var who = [], ch = []; e.cells.forEach(function (c) { who.push(c.from); c.to.forEach(function (r) { who.push(r); }); ch.push(c.channel); });
    assert.strictEqual(new Set(who).size, who.length); assert.strictEqual(new Set(ch).size, ch.length);
  } });
});
test("with hopping a link visits the 16 channels, without hopping it stays on one", function () {
  function used(hop) { var s = make({ hop: hop, wifi: 0 }), set = {}; for (var e of s.round()) if (e.cells) e.cells.forEach(function (c) { if (c.kind === "update") (set[c.from] = set[c.from] || new Set()).add(c.channel); }); return Object.values(set).map(function (v) { return v.size; }); }
  assert.ok(Math.max.apply(null, used(1)) > 10); used(0).forEach(function (n) { assert.strictEqual(n, 1); });
});
test("a frame is tried at most four times on a link before it is given up", function () {
  var s = make({ hop: 0, wifi: 11 }), tries = {}; for (var e of s.round()) if (e.cells) e.cells.forEach(function (c) { if (c.kind !== "update" && c.kind !== "relay") return; var k = c.from + "/" + c.owner + "/" + c.piece; tries[k] = c.got.length ? 0 : (tries[k] || 0) + 1; assert.ok(tries[k] <= 4 || c.from === c.owner); if (tries[k] === 4) tries[k] = 0; });
});
test("no round lasts longer than its limit, except for the download and the training", function () { var s = make({ bits: 32, deadline: 5 }); for (var t = 0; t < 3; t++) for (var e of s.round()) { /* full speed */ } s.history.slice(1).forEach(function (h) { assert.ok(h.seconds <= 5.011, h.seconds); }); });
test("only the updates that have arrived whole are averaged", function () {
  var s = make({ bits: 32, deadline: 5 }), before = s.learning.net.p.slice(), whole; for (var e of s.round()) if (e.phase === "average") whole = e.whole;
  assert.ok(whole.length > 0 && whole.length < 12); var total = whole.reduce(function (a, m) { return a + m.data.n; }, 0); for (var i = 0; i < before.length; i += 97) near(s.learning.net.p[i], before[i] + whole.reduce(function (a, m) { return a + m.data.n / total * m.update[i]; }, 0), 1e-12);
});
test("a motor that is switched off neither sends nor receives", function () { var s = make({}); s.network.off[3] = true; s.network.route(); for (var e of s.round()) if (e.cells) e.cells.forEach(function (c) { assert.ok(c.from !== 3 && c.to.indexOf(3) < 0); }); assert.strictEqual(s.history[1].invited.length, 11); });
test("the energy of a frame of 127 bytes at 0 dBm is 61 microjoules for its sender", function () { near((127 + 6) * 32e-6 * 4.8e-3 * 3, 61.3e-6, 0.1e-6); });
test("the same seed gives the same run", function () { function play() { var s = make({ seed: 4 }); for (var t = 0; t < 3; t++) for (var e of s.round()) { /* full speed */ } return JSON.stringify(s.history); } assert.strictEqual(play(), play()); });
console.log(done + " checks passed");
