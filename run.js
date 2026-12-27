/* The same simulation as the page, without the page:   node run.js   (Node 18 or later, nothing to install)
   Options, for example:   node run.js --bits 4 --wifi 6 --hop 0 --power 8 --deadline 10 --join 6 --rounds 30 --seed 2 */
var fs = require("fs"), path = require("path"), vm = require("vm");
["data/bearings.js", "src/rng.js", "src/nn.js", "src/bearings.js", "src/learning.js", "src/plant.js", "src/radio.js", "src/network.js", "src/simulation.js"].forEach(function (f) { vm.runInThisContext(fs.readFileSync(path.join(__dirname, f), "utf8"), { filename: f }); });

var defaults = { seed: 1, bits: 8, hop: 1, wifi: 6, power: 0, join: 12, epochs: 2, rate: 0.05, deadline: 30, rounds: 30 };
if (require.main === module) {
  var o = Object.assign({}, defaults); process.argv.slice(2).forEach(function (a, i, all) { if (a.slice(0, 2) === "--") o[a.slice(2)] = +all[i + 1]; });
  var s = new Simulation(Bearings.unpack(BEARINGS), o), pad = function (v, n) { return String(v).padStart(n); };
  console.log("Path of each motor to the gateway: " + Plant.motors.map(function (m, i) { return s.network.path(i + 1).slice(0, -1).join(">"); }).join("  "));
  console.log("round   shared model   one motor alone   updates used   duration   frames sent   not received   energy per motor");
  for (var t = 1; t <= o.rounds; t++) {
    for (var e of s.round()) { /* full speed */ }
    var h = s.history[t], mj = s.last.slice(1).map(function (d) { return Object.values(d).reduce(function (a, b) { return a + b; }) * 1000; });
    console.log(pad(t, 5) + pad((100 * h.shared).toFixed(1) + " %", 15) + pad((100 * h.alone).toFixed(1) + " %", 18) + pad(h.arrived.length + " of " + h.invited.length, 15) + pad(h.seconds.toFixed(1) + " s", 11) + pad(h.sent, 14) + pad((100 * h.lost / h.sent).toFixed(1) + " %", 15) + pad(Math.min.apply(null, mj).toFixed(1) + " to " + Math.max.apply(null, mj).toFixed(1) + " mJ", 19));
  }
}
module.exports = { defaults: defaults };
