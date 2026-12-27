/* The page: it plays the simulation slot by slot, at the chosen pace, and opens each motor to the visitor. */
(function () {
  "use strict";
  var $ = Kit.$, el = Kit.el, ROUNDS = 30, K = 10, NAMES = Bearings.NAMES, MOTORS = Plant.motors, data = Bearings.unpack(BEARINGS);
  var wish = { seed: 1, bits: 8, hop: 1, wifi: 6, power: 0, join: 12, epochs: 2, rate: 0.05, deadline: 30, rounds: ROUNDS }, o;
  var sim, steps, now, ghost = null, playing = !Kit.still, oneStep = null, pace = 100, owed = 0, look = 6, stale = true, tone = {}, tall = false, W = 0, H = 0;
  var ORDER = ["download", "train", "upload", "average", "test"], state = [], off = {}, flash = {}, last = null, clock = 0, busy = [];
  var LITHIUM = 19 * 3600 * 3.6;                                                    /* joules in a D-size lithium cell of 19 Ah */

  function motor(i) { return i === 0 ? "the server" : MOTORS[i - 1].name; }
  function low(s) { return s.charAt(0).toLowerCase() + s.slice(1); }
  function list(a) { return a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]; }

  /* ---- The building ---- */
  var plan = $("#plan"), floor = $("#floor"), gate = $("#gate"), boxes = [], tower, wifi;
  MOTORS.forEach(function (m, i) {
    var b = el("button", "machine"); b.type = "button"; b.append(el("b"), " ", el("i"));
    b.addEventListener("click", function () { look = i; stale = true; mark(); Kit.reveal(box); }); plan.append(b); boxes.push({ box: b, name: b.firstChild, say: b.lastChild, text: "" });
  });
  gate.addEventListener("click", function () { look = "server"; stale = true; mark(); Kit.reveal(box); });
  tower = el("span", "steel"); wifi = el("span", "wifi", "Wi-Fi"); plan.append(tower, wifi);
  function mark() { boxes.forEach(function (b, i) { b.box.setAttribute("aria-pressed", String(look === i)); }); gate.setAttribute("aria-pressed", String(look === "server")); }
  function at(p) { return tall ? [(Plant.height - p[1]) / Plant.height * W, p[0] / Plant.width * H] : [p[0] / Plant.width * W, p[1] / Plant.height * H]; }
  function place(e, r) { var a = at([r[0], tall ? r[1] + r[3] : r[1]]), b = at([r[0] + r[2], tall ? r[1] : r[1] + r[3]]); e.style.left = Math.round(a[0]) + "px"; e.style.top = Math.round(a[1]) + "px"; e.style.width = Math.round(b[0]) - Math.round(a[0]) + "px"; e.style.height = Math.round(b[1]) - Math.round(a[1]) + "px"; }

  function measure() {
    ["text", "yellow", "page", "rule", "quiet", "ink", "lcd", "probe", "wash"].forEach(function (n) { tone[n] = Kit.color(n); });
    W = plan.clientWidth; H = plan.clientHeight; tall = H > W; plan.classList.toggle("is-tall", tall); plan.classList.toggle("is-mid", !tall && W < 930);
    MOTORS.forEach(function (m, i) { place(boxes[i].box, m.box); boxes[i].name.textContent = tall ? i + 1 : m.name.replace(/ (\d)$/, "\u00a0$1"); });
    place(gate, Plant.room); place(tower, Plant.others[0]); var w = at(Plant.wifi); wifi.style.left = w[0] + "px"; wifi.style.top = w[1] + "px"; paper();
  }
  function paintFloor(t) {
    var g = Kit.sheet(floor, W, H), N = sim.network, i, a, b, f, w = at(Plant.wifi), gateway = at(Plant.gateway);
    g.strokeStyle = tone.quiet; g.lineWidth = 1.5; g.setLineDash([3, 4]);
    for (i = 1; i <= MOTORS.length; i++) if (N.parent[i] >= 0) { a = at(N.radio.at[i]); b = at(N.radio.at[N.parent[i]]); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
    g.setLineDash([]);
    for (var k in flash) {
      f = flash[k]; var age = t - f.t; if (age > f.life) { delete flash[k]; continue; }
      a = at(N.radio.at[f.from]); b = at(N.radio.at[f.to]); g.strokeStyle = f.ok ? tone.text : tone.yellow; g.lineWidth = f.ok ? 3 : 5;
      if (pace < 5) {                                                               /* slot by slot: the frame itself is visible */
        var p = Kit.snap(Math.min(1, age / f.life * 1.6), 8), x = a[0] + p * (b[0] - a[0]), y = a[1] + p * (b[1] - a[1]); if (!f.ok && p > 0.75) continue;
        g.fillStyle = tone.text; g.fillRect(Math.round(x) - 9, Math.round(y) - 9, 18, 18); g.fillStyle = f.ok ? tone.page : tone.yellow; g.fillRect(Math.round(x) - 6, Math.round(y) - 6, 12, 12);
      } else { g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
    }
    if (+o.wifi) { g.strokeStyle = tone.quiet; g.lineWidth = 2; for (i = 1; i < 4; i++) { var s = 7 + 6 * i + (playing ? Math.floor(t * 4) % 3 * 2 : 0); g.strokeRect(Math.round(w[0] - s / 2), Math.round(w[1] - s / 2), s, s); } }
    g.fillStyle = tone.quiet; g.fillRect(Math.round(w[0]) - 5, Math.round(w[1]) - 5, 10, 10);
    for (i = 0; i <= MOTORS.length; i++) {
      a = i ? at(N.radio.at[i]) : gateway; var r = i ? 8 : 10; g.fillStyle = tone.page; g.fillRect(Math.round(a[0]) - r - 2, Math.round(a[1]) - r - 2, 2 * r + 4, 2 * r + 4);
      g.fillStyle = tone.text; g.fillRect(Math.round(a[0]) - r, Math.round(a[1]) - r, 2 * r, 2 * r);
      if (i && state[i - 1].fault) { g.fillStyle = Math.floor(t * 4) % 2 ? tone.probe : tone.page; g.fillRect(Math.round(a[0]) - 4, Math.round(a[1]) - 4, 8, 8); }
      else if (i ? busy.indexOf(i - 1) >= 0 : now.phase === "average") { g.fillStyle = tone.yellow; g.fillRect(Math.round(a[0]) - r + 4, Math.round(a[1]) - r + 4, 2 * r - 8, 2 * r - 8); }
    }
  }

  /* ---- The radio slots: one column per slot, one row per channel ---- */
  var cells = $("#cells"), pen, ROW = 9, wide = 0;
  function paper() { wide = $(".grid").clientWidth; ROW = wide < 620 ? 8 : 9; pen = Kit.sheet(cells, wide, 16 * ROW); for (var s = 0; s < Network.FRAME; s++) column(s, null); }
  function column(s, used) {
    if (s >= Network.FRAME) return; var x = Math.round(s * wide / Network.FRAME), w = Math.max(1, Math.round((s + 1) * wide / Network.FRAME) - x - 1), c, u, band = Radio.WIFI[o.wifi]; pen.clearRect(x, 0, w + 1, 16 * ROW); if (used === false) return;
    for (c = 11; c <= 26; c++) { u = used && used.filter(function (q) { return q.channel === c; })[0]; pen.fillStyle = u ? u.got.length ? tone.text : tone.yellow : band.indexOf(c) >= 0 ? tone.rule : tone.wash; pen.fillRect(x, (c - 11) * ROW, w, ROW - 1); }
  }

  /* ---- The curve, and the duration of each round under it ---- */
  function curve() {
    var c = $("#curve"), w = document.body.clientWidth, small = w < 700, h = small ? 290 : 340, g = Kit.sheet(c, w, h), n = ROUNDS + 1, X = function (t) { return Math.round(t * w / n); }, Y = function (a) { return Math.round(h - 8 - a * (h - 52)); }, all = sim.history, end = all.length - 1, t, a;
    c.style.width = "100%"; g.fillStyle = tone.rule; g.fillRect(0, Y(1) - 2, w, 2); g.fillStyle = tone.yellow; g.fillRect(0, h - 9, w, 9);
    for (t = 0; t <= end; t++) g.fillRect(X(t), Y(all[t].shared), X(t + 1) - X(t), h);
    if (ghost) { g.strokeStyle = tone.quiet; g.lineWidth = 2; g.setLineDash([4, 5]); g.beginPath(); ghost.forEach(function (q, t) { g.lineTo(X(t), Y(q.shared)); g.lineTo(X(t + 1), Y(q.shared)); }); g.stroke(); g.setLineDash([]); }
    g.strokeStyle = g.fillStyle = tone.ink; g.lineWidth = 3; g.beginPath(); for (t = 0; t <= end; t++) { g.lineTo(X(t), Y(all[t].alone)); g.lineTo(X(t + 1), Y(all[t].alone)); } g.stroke();
    for (t = 1; t <= end; t++) { a = Math.max(2, Math.round(all[t].seconds * 2)); if (Y(all[t].shared) < h - 8 - a) g.fillRect(X(t) + 3, h - a, X(t + 1) - X(t) - 6, a); }
    g.font = "400 16px B612, sans-serif"; g.textBaseline = "alphabetic"; for (a = 0; a <= end; a++) if (all[a].shared > all[end].alone + 0.1) break; if (end - a > (small ? 18 : 7)) g.fillText("One motor alone names " + Kit.percent(all[end].alone), X(a) + 10, Y(all[end].alone) - 9);
    var room = small ? 190 : 400, inside = X(end + 1) + 14 + room > w, x = inside ? X(end + 1) - 14 : X(end + 1) + 14, y = Math.min(h - (inside ? 100 : 70), Y(all[end].shared) + (inside ? small ? 46 : 58 : 40));
    g.textAlign = inside ? "right" : "left"; g.fillStyle = inside ? tone.ink : tone.text; g.font = "700 " + (small ? 34 : 46) + "px B612, sans-serif"; g.fillText(Kit.percent(all[end].shared), x, y); g.font = "400 16px B612, sans-serif";
    g.fillText(small ? "after round " + end : "of the test recordings named correctly, round " + end, x, y + 26); if (end) g.fillText(all[end].seconds.toFixed(1) + " s for this round" + (small ? "" : " (dark bars)"), x, y + 48);
    g.textAlign = "left"; g.fillStyle = tone.quiet; g.fillText("100\u00a0%", 14, Y(1) - 9); if (ghost && !small) { g.textAlign = "right"; g.fillText("dashed: your previous run", w - 14, Y(1) - 9); }
    $("#curve-say").textContent = "After round " + end + ", the shared model names " + Kit.percent(all[end].shared) + " of the test recordings correctly and one motor alone " + Kit.percent(all[end].alone) + ". The round lasted " + all[end].seconds.toFixed(1) + " seconds.";
  }

  /* ---- Words ---- */
  function guess(i, weights) { var s = state[i], p = sim.diagnose(weights, data.window(i % 4, s.fault, s.k)), b = Net.best(p, 0, K); return { state: b, sure: p[b], right: b === s.fault }; }
  function caption() {
    var N = sim.network, t = sim.t + (now.phase === "test" || now.phase === "ready" ? 0 : 1), h = sim.history[sim.history.length - 1], text = "", n = N.arrived ? Object.keys(N.arrived).filter(function (i) { return N.arrived[i].size === N.upPieces; }).length : 0, of = N.arrived ? Object.keys(N.arrived).length : 0;
    if (now.phase === "ready") text = "Ready. The shared model starts from random numbers. " + MOTORS[6].name + " is running with a fault that it has never had.";
    if (now.phase === "download") text = "Round " + t + ". The server broadcasts the model in " + N.pieces + " pieces, first to the motors that hear it directly. These then repeat it to the others.";
    if (now.phase === "train") text = "Round " + t + ". " + (now.chosen.length < MOTORS.length ? now.chosen.length + " motors train" : "Every motor trains") + " on its own recordings, all at the same time. The radio is silent.";
    if (now.phase === "upload") text = "Round " + t + ". The updates go back in " + N.upPieces + " pieces each, with " + o.bits + " bits per weight. " + n + " of " + of + " have arrived whole.";
    if (now.phase === "average") text = "Round " + sim.t + ". The server averages the " + now.whole.length + " updates that have arrived whole." + (now.whole.length < now.invited.length ? " The " + (now.invited.length - now.whole.length) + " others are not used." : "");
    if (now.phase === "test") text = (sim.t >= ROUNDS && now.over ? "Finished: " + ROUNDS + " rounds in " + Math.round(h.time) + " s of radio time. " : "Round " + sim.t + " is done in " + h.seconds.toFixed(1) + " s. ") + "The shared model names " + Kit.percent(h.shared) + " of the test recordings correctly, one motor alone " + Kit.percent(h.alone) + ".";
    if (now.phase === "wait") text = "All the sensors are switched off. Click on a motor and switch its sensor on.";
    if ($("#say").textContent !== text) $("#say").textContent = text;
    Kit.$$("#steps li").forEach(function (li, i) { var k = ORDER.indexOf(now.phase); li.className = i === k ? "is-on" : i < k ? "is-done" : ""; if (i === k) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current"); });
    var done = sim.t >= ROUNDS && now.over; $("#play").textContent = done ? "Finished" : playing ? "Pause" : "Play"; $("#play").disabled = $("#next").disabled = done;
    $("#gate-say").textContent = "round " + sim.t; busy = now.phase === "train" ? now.chosen.map(function (m) { return m.id; }) : [];
  }
  function labels() {
    boxes.forEach(function (b, i) {
      var g = off[i] ? null : guess(i, sim.learning.motors[i].model), s = off[i] ? "off" : NAMES[g.state]; if (b.text !== s + tall) { b.say.textContent = s; b.text = s + tall; if (tall) b.box.setAttribute("aria-label", i + 1 + ", " + MOTORS[i].name + ", " + s); else b.box.removeAttribute("aria-label"); }
      b.box.classList.toggle("is-off", !!off[i]); b.box.classList.toggle("is-fault", !!state[i].fault && !off[i]);
    });
  }
  function trace() {
    var N = sim.network, c = last; $("#grid-frame").textContent = "Slotframe " + (Math.floor(Math.max(0, N.slot - 1) / Network.FRAME) + 1); if (!c) return;
    var what = c.kind === "ask" ? "request for missing pieces" : "piece " + (c.piece + 1) + (c.kind === "model" ? " of the model" : c.kind === "relay" ? " from " + motor(c.owner) : " of its update");
    var to = c.to.length > 1 ? c.to.length + " motors" : motor(c.to[0]), from = motor(c.from);
    $("#trace").textContent = "Channel " + c.channel + ": " + low(from) + " to " + low(to) + ", " + what + ", " + (c.to.length > 1 ? "received by " + c.got.length : c.got.length ? "received at " + Math.round(c.power) + " dBm" : c.hit ? "lost under the Wi-Fi network" : "lost, signal too weak") + ".";
  }

  /* ---- Inside a motor, inside the server ---- */
  var box = $("#inside"), live = {};
  function section(title, text) { var s = el("section"); s.append(el("h3", "", title)); if (text) s.append(el("p", "", text)); box.append(s); return s; }
  function inside() { stale = false; box.textContent = ""; live = {}; return look === "server" ? insideServer() : insideMotor(look); }
  function insideMotor(i) {
    var m = sim.learning.motors[i], s, head = el("div", "inside__top"), b = el("button", "btn btn--line", off[i] ? "Switch on" : "Switch off"), pick, label, id = i + 1;
    b.type = "button"; b.setAttribute("aria-label", (off[i] ? "Switch on" : "Switch off") + " the sensor of " + motor(id)); b.addEventListener("click", function () { off[i] = !off[i]; stale = true; labels(); }); head.append(el("h2", "", (tall ? id + ". " : "") + motor(id)), b); box.append(head);
    if (off[i] !== !!sim.network.off[id] && (off[i] || sim.network.off[id])) box.append(el("p", "", "The network takes this into account at the next round."));
    s = el("section"); label = el("label", "", "Start a fault, or stop it"); pick = el("select"); label.append(pick); s.append(label); live.wave = el("canvas"); live.bands = el("canvas"); s.append(live.wave, live.bands); box.append(s);
    var fresh = el("optgroup"), had = el("optgroup"); fresh.label = "Faults it has never had"; had.label = "Faults it has already had";
    NAMES.forEach(function (n, k) { var q = el("option", "", k ? n : "running normally"); q.value = k; (k ? m.past.indexOf(k) >= 0 ? had : fresh : pick).append(q); }); pick.append(fresh, had); pick.value = state[i].fault;
    pick.addEventListener("change", function () { state[i] = { fault: +pick.value, k: 0 }; labels(); stale = true; });
    s = section("What is it?"); live.says = el("table", "says"); live.why = el("p"); s.append(live.says, live.why);
    s = section("Its messages in this round"); live.pieces = el("div", "pieces"); live.model = el("canvas"); live.update = el("canvas"); live.pieces.append("Model", live.model, "Update", live.update); live.path = el("p"); s.append(live.pieces, live.path);
    s = section("Energy of the last round"); live.energy = el("table", "says"); live.years = el("p"); s.append(live.energy, live.years); updateMotor(i);
  }
  function row(t, a, b, right, sure) { var r = el("tr", right ? "is-right" : ""); r.append(el("td", "", a), el("td", "", b)); if (sure !== undefined) r.append(el("td", "", Kit.percent(sure))); t.append(r); }
  function updateMotor(i) {
    var m = sim.learning.motors[i], id = i + 1, N = sim.network, s = state[i], w = data.wave(i % 4, s.fault, s.k), top = 0, g, k, x, y, WW = 315;
    w.forEach(function (v) { top = Math.max(top, Math.abs(v)); }); g = Kit.sheet(live.wave, WW, 88); g.strokeStyle = off[i] ? tone.rule : tone.probe; g.lineWidth = 1.5; g.lineJoin = "round"; g.beginPath();
    for (k = 0; k < w.length; k++) g.lineTo(k * WW / (w.length - 1), 44 - (off[i] ? 0 : 40 * w[k] / Math.max(top, 0.35))); g.stroke();
    g = Kit.sheet(live.bands, WW, 60); g.fillStyle = tone.text; var at = data.window(i % 4, s.fault, s.k) * data.bands;
    for (k = 0; k < data.bands; k++) { y = off[i] ? 1 : Math.max(1, Math.round(Kit.clamp((data.test.x[at + k] + 3.2) / 5.6, 0, 1) * 14) * 3); x = Math.round(k * WW / data.bands); g.fillRect(x, 44 - y, Math.round((k + 1) * WW / data.bands) - x - 2, y); }
    g.font = "400 16px B612, sans-serif"; g.textBaseline = "alphabetic"; g.fillStyle = tone.quiet; g.fillText("0", 0, 59); g.textAlign = "right"; g.fillText("6 kHz", WW, 59);
    live.says.textContent = ""; live.why.textContent = "";
    if (off[i]) row(live.says, "The sensor is off", ""); else {
      var a = guess(i, m.model), b = guess(i, m.alone.p), known = m.past.indexOf(s.fault) >= 0 || !s.fault, who = MOTORS.filter(function (q, j) { return j !== i && sim.learning.motors[j].past.indexOf(s.fault) >= 0; }).map(function (q) { return low(q.name); });
      row(live.says, "Shared model", NAMES[a.state], a.right, a.sure); row(live.says, "Alone", NAMES[b.state], b.right, b.sure);
      live.why.textContent = !s.fault ? "It is running normally." : known ? "It has already had this fault, so it can recognise it alone." : a.right ? "It has never had this fault. The knowledge comes from the " + list(who) + "." : "It has never had this fault. The " + list(who) + (who.length > 1 ? " have. Their knowledge" : " has. That knowledge") + " has not arrived yet.";
      if (sim.t && m.age < sim.t - 1) live.why.textContent += " Its model dates from round " + m.age + ": it no longer receives new ones.";
    }
    grid(live.model, N.pieces || 27, function (k) { return N.has && N.has[id].has(k); }); var sent = N.arrived && N.arrived[id]; grid(live.update, N.upPieces || 27, function (k) { return sent && sent.has(k); });
    var way = N.path(id).slice(1, -1).map(motor), kids = N.children[id].map(motor); live.path.textContent = N.off[id] ? "" : N.parent[id] < 0 ? "It is out of reach." : (way.length ? "Its frames go through the " + low(way.join(" and the ")) + "." : "It talks to the server directly.") + (kids.length ? " It passes on those of the " + list(kids.map(low)) + "." : "");
    live.energy.textContent = ""; var e = sim.last && sim.last[id]; if (!e) { row(live.energy, "Known after the first round", ""); live.years.textContent = ""; return; }
    var sum = e.model + e.train + e.send + e.relay + e.other; [["Training", e.train], ["Receiving the model", e.model], ["Sending its update", e.send], ["Passing on for others", e.relay], ["Synchronisation, requests", e.other], ["Total", sum]].forEach(function (q) { row(live.energy, q[0], (q[1] * 1000).toFixed(1) + " mJ"); });
    live.years.textContent = "With one round per hour for five years, that is " + (100 * sum * 24 * 365 * 5 / LITHIUM).toFixed(1) + "\u00a0% of a D-size lithium cell.";
  }
  function grid(c, n, on) { var w = 222, g = Kit.sheet(c, w, 16), k, x; for (k = 0; k < n; k++) { x = Math.round(k * w / n); g.fillStyle = on(k) ? tone.text : tone.rule; g.fillRect(x, 0, Math.max(1, Math.round((k + 1) * w / n) - x - (n > 60 ? 0 : 1)), 16); } }
  function insideServer() {
    box.append(el("h2", "", "Inside the server")); var s = section("Updates of this round"); live.rows = el("div", "pieces pieces--wide"); s.append(live.rows); live.bars = MOTORS.map(function (m) { var c = el("canvas"); live.rows.append(m.name, c); return c; });
    s = section("What the shared model recognises"); live.known = el("div", "pieces pieces--wide"); s.append(live.known); var h = sim.history[sim.history.length - 1];
    NAMES.forEach(function (n, k) { var c = el("canvas"); live.known.append(n, c); var g = Kit.sheet(c, 140, 14); g.fillStyle = tone.rule; g.fillRect(0, 0, 140, 14); g.fillStyle = tone.text; g.fillRect(0, 0, Math.round(35 * h.by[k]) * 4, 14); });
    s = section("The network so far"); live.net = el("table", "says"); s.append(live.net); updateServer();
  }
  function updateServer() {
    var N = sim.network; live.bars.forEach(function (c, i) { var g = Kit.sheet(c, 140, 14), a = N.arrived && N.arrived[i + 1]; g.fillStyle = tone.rule; g.fillRect(0, 0, 140, 14); if (a) { g.fillStyle = a.size === N.upPieces ? tone.text : tone.yellow; g.fillRect(0, 0, 140 * a.size / N.upPieces, 14); } });
    live.net.textContent = ""; var T = N.totals; row(live.net, "Radio time", N.time().toFixed(1) + " s"); row(live.net, "Frames sent", T.sent.toLocaleString("en")); row(live.net, "Not received", T.sent ? Kit.percent(T.lost / T.sent, 1) : "0\u00a0%"); row(live.net, "Given up after 4 attempts", T.dropped); row(live.net, "Recordings received", "0");
  }

  /* ---- Time ---- */
  function apply() {                                                                 /* what has been asked for takes effect between two rounds */
    var N = sim.network, again = wish.power !== o.power; Object.assign(o, wish); MOTORS.forEach(function (m, i) { if (!!off[i] !== !!N.off[i + 1]) { N.off[i + 1] = !!off[i]; again = true; } }); if (again) N.route();
  }
  function advance() {
    if (!steps) { if (sim.t >= ROUNDS) return false; apply(); steps = sim.round(); }
    var e = steps.next(); if (e.done) { steps = null; return advance(); }
    var was = now.phase; now = e.value; now.over = false; now.left = now.phase === "average" ? 0.9 : now.phase === "test" ? 1.1 : now.phase === "wait" ? 0.5 : 0;
    if (now.cells) {
      column(now.slot, now.cells.length ? now.cells : null); column(now.slot + 1, false);
      now.cells.forEach(function (c) { last = c; if (pace <= 100 || Math.random() < 0.15) c.to.forEach(function (r) { flash[c.from + "-" + r] = { from: c.from, to: r, ok: c.got.indexOf(r) >= 0, t: clock, life: pace < 5 ? 0.42 : pace < 50 ? 0.13 : 0.09 }; }); });
    }
    if (now.phase !== was) { caption(); stale = stale || look === "server" && now.phase === "test"; if (now.phase === "test") { curve(); labels(); } }
    return true;
  }
  var seen = Kit.onScreen($(".stage")), slow = 0, turn = 0;
  function tick(dt) {
    if (!playing && !oneStep) return;
    if (now.left > 0) { now.left -= dt * (pace > 500 ? 5 : pace > 50 ? 1 : 0.7); if (now.left > 0) return; now.over = true; if (sim.t >= ROUNDS && now.phase === "test") { playing = false; oneStep = null; caption(); return; } if (oneStep) owed = 1; }
    owed = Math.min(owed + dt * (oneStep ? Math.max(pace, 100) : pace), 60);
    while (owed >= 1) { owed--; var was = now.phase; if (!advance()) { playing = false; oneStep = null; break; } if (oneStep && was !== "ready" && now.phase !== was) { oneStep = null; stale = true; break; } if (now.left > 0) { owed = 0; break; } }
  }
  Kit.loop(function (dt, t) {
    clock = t; tick(dt); if (!seen.yes) return; paintFloor(t);
    if (stale) inside();
    if ((slow += dt) > (pace < 50 ? 0.1 : 0.2)) {
      slow = 0; trace(); caption(); if (look === "server") updateServer();
      if ((turn += 1) % (pace < 50 ? 12 : 6) === 0 && playing) { state.forEach(function (s) { s.k = (s.k + 1) % data.shown; }); labels(); if (look !== "server") updateMotor(look); }
      else if (look !== "server" && (now.phase === "download" || now.phase === "upload")) { var N = sim.network, id = look + 1; grid(live.model, N.pieces, function (k) { return N.has[id].has(k); }); var a = N.arrived && N.arrived[id]; grid(live.update, N.upPieces || 27, function (k) { return a && a.has(k); }); }
    }
  });

  /* ---- Controls ---- */
  function build() {
    o = Object.assign({}, wish); sim = new Simulation(data, o); steps = null; now = { phase: "ready", over: true, left: 0.6 }; last = null; flash = {}; owed = 0;
    if (!state.length) state = MOTORS.map(function (m, i) { return { fault: i === 6 ? 9 : 0, k: i % 3 }; });
    MOTORS.forEach(function (m, i) { if (off[i]) sim.network.off[i + 1] = true; }); sim.network.route(); mark(); measure(); curve(); labels(); caption(); stale = true;
  }
  $("#play").addEventListener("click", function () { playing = !playing; oneStep = null; caption(); });
  $("#next").addEventListener("click", function () { playing = false; oneStep = now.phase; caption(); });
  $("#again").addEventListener("click", function () { if (sim.history.length > 3) ghost = sim.history; build(); if (!Kit.still) playing = true; caption(); });
  Kit.keys($("#speed"), "Speed", "speed", [["2.5", "one slot"], ["10", "× 0.1"], ["100", "× 1"], ["1000", "× 10"]], "100", function (v) { pace = +v; owed = 0; });
  function option(legend, name, choices, atOnce) { Kit.keys($("#settings"), legend, name, choices, String(wish[name]), function (v) { wish[name] = +v; if (atOnce) { o[name] = +v; paper(); } }); }
  option("Bits per weight", "bits", [["2", "2"], ["4", "4"], ["8", "8"], ["16", "16"], ["32", "32"]]);
  option("Channel hopping", "hop", [["1", "on"], ["0", "off"]], true);
  option("Wi-Fi network", "wifi", [["0", "off"], ["1", "ch. 1"], ["6", "ch. 6"], ["11", "ch. 11"]], true);
  option("Radio power", "power", [["0", "0 dBm"], ["4", "4"], ["8", "8"]]);
  option("Motors per round", "join", [["3", "3"], ["6", "6"], ["12", "12"]]);
  option("Longest round", "deadline", [["5", "5 s"], ["10", "10 s"], ["30", "30 s"]]);

  build(); if (Kit.still) playing = false; Kit.onResize(function () { measure(); curve(); labels(); stale = true; });
  window.demo = { state: function () { return { t: sim.t, step: now.phase, history: sim.history, playing: playing, slot: sim.network.slot }; }, look: function (i) { look = i; stale = true; mark(); } };
})();
