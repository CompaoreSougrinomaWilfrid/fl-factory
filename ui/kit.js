/* Small drawing tools shared by the three demonstrations. */
var Kit = (function () {
  "use strict";
  var root = document.documentElement, still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return [].slice.call((el || document).querySelectorAll(s)); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function color(name) { return getComputedStyle(root).getPropertyValue("--" + name).trim(); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* A canvas of w x h css pixels, sharp on every screen. Returns its pen. */
  function sheet(canvas, w, h) {
    var k = Math.min(3, window.devicePixelRatio || 1), g = canvas.getContext("2d");
    if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(h * k)) { canvas.width = Math.round(w * k); canvas.height = Math.round(h * k); canvas.style.width = w + "px"; canvas.style.height = h + "px"; }
    g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h); g.globalAlpha = 1; g.textAlign = "left"; g.setLineDash([]); return g;
  }

  /* A picture as cells: the stronger the value, the larger the square. Values from -1 to 1. */
  function cells(g, v, cols, rows, x, y, side, on, minus, at, stride) {
    var i, j, a, s, p; at = at || 0; stride = stride || 1;
    for (var pass = 0; pass < 2; pass++) {
      g.fillStyle = pass ? minus : on; if (pass && !minus) return; g.beginPath();
      for (j = 0; j < rows; j++) for (i = 0; i < cols; i++) {
        a = v[at + (j * cols + i) * stride]; if (pass ? a >= 0 : a <= 0) continue;
        s = side * Math.sqrt(clamp(Math.abs(a), 0, 1)); if (s < 0.35) continue;
        p = (side - s) / 2; g.rect(x + i * side + p, y + j * side + p, s, s);
      }
      g.fill();
    }
  }
  function percent(v, digits) { return (100 * v).toFixed(digits || 0) + "\u00a0%"; }
  function bytes(b) { return b < 1000 ? Math.round(b) + "\u00a0B" : b < 1e6 ? (b / 1e3).toFixed(b < 1e4 ? 1 : 0) + "\u00a0KB" : (b / 1e6).toFixed(1) + "\u00a0MB"; }

  /* A row of keys: choose(value) is called with the value of the key that was pressed. */
  function keys(host, legend, name, options, value, choose) {
    var f = el("fieldset", "keys"), row = el("div", "keys__row"); f.append(el("legend", "", legend));
    options.forEach(function (o) {
      var l = el("label"), i = el("input"), s = el("span", "", o[1]); i.type = "radio"; i.name = name; i.value = o[0]; i.checked = o[0] === value; if (o[2]) i.setAttribute("aria-label", o[2]);
      i.addEventListener("change", function () { choose(o[0]); }); l.append(i, s); row.append(l);
    });
    f.append(row); host.append(f); return { set: function (v) { $$("input", f).forEach(function (i) { i.checked = i.value === String(v); }); }, box: f };
  }

  /* Calls draw(seconds since the last call) on every frame while the page is visible. */
  function loop(draw) {
    var last = 0;
    function frame(now) { var dt = last ? Math.min(0.1, (now - last) / 1000) : 0; last = now; draw(dt, now / 1000); requestAnimationFrame(frame); }
    requestAnimationFrame(frame);
  }
  /* Tells whether an element is on the screen, and calls back when the size of the page changes. */
  function onScreen(e) { var s = { yes: true }; if (window.IntersectionObserver) new IntersectionObserver(function (l) { s.yes = l[l.length - 1].isIntersecting; }, { rootMargin: "80px" }).observe(e); return s; }
  function onResize(fn) {
    var w = document.body.clientWidth; window.addEventListener("resize", function () { if (document.body.clientWidth !== w) { w = document.body.clientWidth; fn(); } });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fn);
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", fn);
  }
  /* On small screens the panel is below: brings its top into view when something has been chosen. */
  function reveal(e) { var top = e.getBoundingClientRect().top; if (top > innerHeight * 0.75) window.scrollTo({ top: scrollY + top - innerHeight * 0.45, behavior: still ? "auto" : "smooth" }); }
  /* Movement in steps, as everywhere on these pages. */
  function snap(p, n) { return p >= 1 ? 1 : Math.floor(p * n) / n; }
  /* The point at a share p of the way along a line made of straight segments. */
  function along(path, p) {
    var i, total = 0, d, n = path.length;
    for (i = 1; i < n; i++) total += Math.abs(path[i][0] - path[i - 1][0]) + Math.abs(path[i][1] - path[i - 1][1]);
    for (p *= total, i = 1; i < n; i++) {
      d = Math.abs(path[i][0] - path[i - 1][0]) + Math.abs(path[i][1] - path[i - 1][1]);
      if (p <= d || i === n - 1) { d = d ? clamp(p / d, 0, 1) : 1; return [path[i - 1][0] + d * (path[i][0] - path[i - 1][0]), path[i - 1][1] + d * (path[i][1] - path[i - 1][1])]; }
      p -= d;
    }
    return path[0];
  }
  return { $: $, $$: $$, el: el, color: color, clamp: clamp, sheet: sheet, cells: cells, percent: percent, bytes: bytes, keys: keys, loop: loop, onScreen: onScreen, onResize: onResize, snap: snap, reveal: reveal, along: along, still: still };
})();
