/* node tests/learning.js seed bits rounds : the learning part alone, for the comparison with Python. Prints JSON. */
var base = require("../run.js").defaults, a = process.argv.slice(2).map(Number), L = new Learning(Bearings.unpack(BEARINGS), 12, Object.assign({}, base, { seed: a[0], bits: a[1], rounds: a[2] })), history = [];
for (var t = 0; t < a[2]; t++) { var model = L.broadcast(); L.motors.forEach(function (m) { L.train(m, model); }); L.average(L.motors); history.push(L.accuracy(L.net).all); }
console.log(JSON.stringify({ weights: Array.from(L.net.p), accuracy: history }));
