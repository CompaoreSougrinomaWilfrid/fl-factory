/* The table of the README and of the page:   node results.js      (about two minutes)
   With --write, the table is copied into README.md and index.html, between the two marks "results".  */
var fs = require("fs"), path = require("path"), base = require("./run.js").defaults, data = Bearings.unpack(BEARINGS), seeds = [1, 2, 3, 4, 5];
var cases = [
  ["Default: 8 bits, hopping, Wi-Fi on channel 6", {}],
  ["32 bits per weight", { bits: 32 }], ["16 bits", { bits: 16 }], ["4 bits", { bits: 4 }], ["2 bits", { bits: 2 }],
  ["No Wi-Fi network nearby", { wifi: 0 }], ["Hopping off", { hop: 0 }], ["Hopping off, Wi-Fi on channel 11", { hop: 0, wifi: 11 }],
  ["Radios at 8 dBm", { power: 8 }], ["6 motors per round", { join: 6 }], ["32 bits, rounds of 10 s at most", { bits: 32, deadline: 10 }]
];
function run(change) {
  var r = { right: [], seconds: [], used: [], lost: [], mean: [], top: [] };
  seeds.forEach(function (seed) {
    var s = new Simulation(data, Object.assign({}, base, change, { seed: seed })), sent = 0, lost = 0, used = 0, asked = 0, seconds = 0, mj = new Array(12).fill(0);
    while (s.t < base.rounds) {
      for (var e of s.round()) { /* full speed */ }
      var h = s.history[s.t]; sent += h.sent; lost += h.lost; used += h.arrived.length; asked += h.invited.length; seconds += h.seconds;
      s.last.slice(1).forEach(function (d, i) { mj[i] += 1000 * Object.values(d).reduce(function (a, b) { return a + b; }) / base.rounds; });
    }
    r.right.push(100 * s.history[s.t].shared); r.seconds.push(seconds / base.rounds); r.used.push(100 * used / asked); r.lost.push(100 * lost / sent);
    r.mean.push(mj.reduce(function (a, b) { return a + b; }) / 12); r.top.push(Math.max.apply(null, mj));
  });
  var mean = function (l, d) { return (l.reduce(function (a, b) { return a + b; }) / l.length).toFixed(d); };
  return [mean(r.right, 1) + " %", Math.min.apply(null, r.right).toFixed(1) + " to " + Math.max.apply(null, r.right).toFixed(1), mean(r.seconds, 1) + " s", mean(r.used, 0) + " %", mean(r.lost, 0) + " %", mean(r.mean, 0) + " mJ", mean(r.top, 0) + " mJ"];
}
function pooled() {                                          /* no federated learning: all the recordings in one place, on the same number of passes */
  var a = seeds.map(function (seed) { var L = new Learning(data, 12, Object.assign({}, base, { seed: seed })); return 100 * L.accuracy(L.pooled()).all; });
  return ["For reference: all the recordings in one place", (a.reduce(function (x, y) { return x + y; }) / a.length).toFixed(1) + " %", Math.min.apply(null, a).toFixed(1) + " to " + Math.max.apply(null, a).toFixed(1), "", "", "", "", ""];
}
var head = ["Setting", "Correct after 30 rounds", "Lowest to highest", "Duration of a round", "Updates used", "Frames not received", "Energy per motor and round", "Busiest motor"];
var rows = cases.map(function (c) { var r = [c[0]].concat(run(c[1])); console.log(r.join(" | ")); return r; }).concat([pooled()]); console.log(rows[rows.length - 1].join(" | "));

if (process.argv.indexOf("--write") > 0) {
  var line = function (r) { return "| " + r.join(" | ") + " |"; }, cell = function (tag) { return function (v) { return "<" + tag + ">" + v.replace(" %", "&nbsp;%").replace(" mJ", "&nbsp;mJ").replace(/ s$/, "&nbsp;s") + "</" + tag + ">"; }; };
  put("README.md", [line(head), line(head.map(function () { return "---"; }))].concat(rows.map(line)).join("\n"));
  put("index.html", "<table>\n<thead><tr>" + head.map(cell("th")).join("") + "</tr></thead>\n<tbody>\n" + rows.map(function (r) { return "<tr>" + r.map(cell("td")).join("") + "</tr>"; }).join("\n") + "\n</tbody>\n</table>");
}
function put(name, text) {
  var file = path.join(__dirname, name), s = fs.readFileSync(file, "utf8"), a = "<!-- results -->", b = "<!-- /results -->";
  fs.writeFileSync(file, s.slice(0, s.indexOf(a) + a.length) + "\n" + text + "\n" + s.slice(s.indexOf(b))); console.log("written in " + name);
}
