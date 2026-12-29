/* Section pages: old addresses that moved to another page, links into closed rows and hidden panels, the switcher. */
(function () {
  "use strict";
  var file = location.pathname.split("/").pop() || "index.html", zh = /\.zh\.html$/.test(file), page = file.replace(/\.zh\.html$/, ".html");
  var other = function (name) { return zh ? name.replace(/\.html/, ".zh.html") : name; };

  /* 1. Anchors that left this page. Nothing anyone can have linked dies: the page sends the visitor on. */
  var MOVED = {
    "simulation.html": [
      ["simulation-studies.html", "pickup field-tasks scores ramp-study grip-check pickup-heading course-heading scores-heading ramp-heading grip-heading " +
        "pilot-player pilot-video lap-film beacon-film matrix-table cell-level cell-title cell-score cell-rule result-seed seed-outcome seed-contact cell-links " +
        "matrix-message ramp-chart-title ramp-chart-desc grip-geometry close-plot-title close-plot-desc " +
        "points-2026-12-04-level4 lap-2026-12-04-diagonal lap-2026-12-04-sidestep low-2026-12-05-corner high-2026-12-05-corner beacon-2026-12-04-read " +
        "beacon-2026-12-04-high beacon-2026-12-04-low cubes-2026-12-05-corner match-2026-12-05-corner"],
      ["real-car.html", "on-car on-car-heading", ""]
    ],
    "docs.html": [["docs-archive.html", "firmware bringup calibration troubleshooting simulation"]]
  };
  /* Anchors that stay on the page under a new name. */
  var RENAMED = {
    "electronics.html": {"range-title": "range", "localization-title": "localization", "beacon-title": "beacon", "drive-title": "drive", "hat-title": "tophat", "software-title": "software"},
    "simulation.html": {"live-heading": "live", "earlier-heading": "earlier", "task-points-heading": "task-points", "task-lap-heading": "task-lap", "task-low-heading": "task-low",
      "task-high-heading": "task-high", "task-beacon-read-heading": "task-beacon-read", "task-beacon-goal-heading": "task-beacon-goal", "task-cubes-heading": "task-cubes", "match-heading": "match"},
    "real-car.html": {"films-heading": "films", "photos-heading": "photos", "first-runs-heading": "first-runs"},
    "robot.html": {"parts-title": "parts", "qa-title": "qa"},
    "vision.html": {"records": "files", "records-title": "files"},
    "fabrication.html": {"catalog-title": "catalog"},
    "development.html": {"latest-title": "latest"},
    "field.html": {"field-title": "survey", "crossing-title": "ramp-crossings", "range-title": "tof", "field-history-title": "history"}
  };
  function forward() {
    var id = decodeURIComponent(location.hash.slice(1));
    if (!id || document.getElementById(id)) return false;
    var rows = MOVED[page] || [];
    for (var i = 0; i < rows.length; i++) {
      if ((" " + rows[i][1] + " ").indexOf(" " + id + " ") < 0) continue;
      location.replace(other(rows[i][0]) + (rows[i][2] === "" ? "" : "#" + id));
      return true;
    }
    var now = (RENAMED[page] || {})[id];
    if (now) { location.replace("#" + now); return true; }                 // the hashchange that follows reveals it
    return false;
  }
  if (forward() && !document.getElementById(decodeURIComponent(location.hash.slice(1)))) return;   // leaving for another page

  /* 2. The switcher: one panel shown at a time (task films, camera views, earlier studies). Each panel keeps its id. */
  var lists = [].slice.call(document.querySelectorAll(".task-tabs[role=tablist]"));
  function pick(list, id, show) {
    var tabs = [].slice.call(list.querySelectorAll("[role=tab]")), hit = false;
    tabs.forEach(function (tab) {
      var on = tab.dataset.task === id, panel = document.getElementById(tab.dataset.task);
      hit = hit || on;
      tab.setAttribute("aria-selected", on ? "true" : "false"); tab.tabIndex = on ? 0 : -1;
      if (!panel) return;
      if (!on) [].forEach.call(panel.querySelectorAll("video"), function (video) { video.pause(); });
      panel.hidden = !on;
      if (on && show) {
        var box = list.getBoundingClientRect(), own = tab.getBoundingClientRect();
        if (list.scrollWidth > list.clientWidth) list.scrollLeft += own.left - box.left - (box.width - own.width) / 2;   // sideways only, never the page
      }
    });
    return hit;
  }
  lists.forEach(function (list) {
    var tabs = [].slice.call(list.querySelectorAll("[role=tab]"));
    tabs.forEach(function (tab, i) {
      var panel = document.getElementById(tab.dataset.task);
      tab.id = tab.id || "tab-" + tab.dataset.task; tab.setAttribute("aria-controls", tab.dataset.task);
      tab.tabIndex = tab.getAttribute("aria-selected") === "true" ? 0 : -1;
      if (panel) panel.setAttribute("aria-labelledby", tab.id);
      tab.addEventListener("click", function () { pick(list, tab.dataset.task); history.replaceState(null, "", "#" + tab.dataset.task); });
      tab.addEventListener("keydown", function (e) {
        var to = {ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: tabs.length - 1}[e.key];
        if (to === undefined) return;
        e.preventDefault();
        var next = tabs[(to + tabs.length) % tabs.length];
        pick(list, next.dataset.task, true); next.focus(); history.replaceState(null, "", "#" + next.dataset.task);
      });
    });
  });

  /* 3. A link to a block inside a closed row opens the row; inside a hidden panel, it shows the panel. */
  function reveal() {
    var id = decodeURIComponent(location.hash.slice(1)), el = id && document.getElementById(id);
    if (!el) return;
    var changed = false;
    for (var node = el; node && node !== document.body; node = node.parentElement) {
      if (node.matches(".task-panel") && node.hidden) {
        var list = lists.filter(function (l) { return l.querySelector('[data-task="' + node.id + '"]'); })[0];
        if (list) { pick(list, node.id, true); changed = true; }
      }
      if (node.matches("details") && !node.open) { node.open = true; changed = true; }
    }
    var inner = el.querySelector(":scope > .band-fold, :scope > .group-fold");
    if (inner && !inner.open && el.matches(".band-files, .old-group")) { inner.open = true; changed = true; }
    if (!changed) return;
    // the block has a place on the page only now
    var target = el.matches(".task-panel") ? el.closest("section") || el : el;
    requestAnimationFrame(function () { target.scrollIntoView(); });
  }
  addEventListener("hashchange", function () { if (!forward()) reveal(); });
  reveal();

  /* 4. Simulation: pressing Start gives the simulator the full width of the lead. */
  var start = document.querySelector(".lead-visual .sim-live-start");
  if (start) start.addEventListener("click", function () {
    if (matchMedia("(max-width:700px), (max-height:500px)").matches) return;   // the simulator opens as its own page there (sim-live-embed.js)
    var lead = document.querySelector(".lead-band"); if (lead) lead.classList.add("is-live");
  });

  /* 5. Phones (Design, phone.md sections 4 and 5). The Files band and the older-film groups are folds:
        open and inert on desktop, closed on a phone (the first film group stays open). */
  var phone = matchMedia("(max-width:600px), (max-height:500px) and (orientation:landscape)");
  var folds = [].slice.call(document.querySelectorAll(".band-files > .band-fold, .old-group > .group-fold"));
  folds.forEach(function (fold) {
    var count = fold.querySelector(".group-count"), intro = fold.querySelector(".band-intro"), n;
    if (count) {
      n = fold.querySelectorAll(".iteration-list > li").length;
      count.textContent = n + (n === 1 ? " film" : " films");
    } else if (intro && (n = fold.querySelectorAll(".file-list > li").length)) {
      var files = document.createElement("span");
      files.className = "band-count"; files.textContent = n + (n === 1 ? " file." : " files.");
      intro.insertBefore(files, intro.firstChild);
    }
    fold.querySelector("summary").addEventListener("click", function (e) { if (!phone.matches) e.preventDefault(); });
  });
  function setFolds() {
    var id = decodeURIComponent(location.hash.slice(1)), target = id && document.getElementById(id), first = true;
    folds.forEach(function (fold) {
      var group = fold.classList.contains("group-fold"), aimed = target && (target === fold.parentElement || fold.contains(target));
      fold.open = !phone.matches || aimed || (group && first);
      if (group) first = false;
      fold.querySelector("summary").tabIndex = phone.matches ? 0 : -1;
    });
  }
  if (folds.length) { setFolds(); phone.addEventListener("change", setFolds); }

  /* Tables on a phone. A record table (class "stack") is one card a row and prints each cell's column name;
     in the others a column of short values never wraps, and a table that still does not fit scrolls in its own frame. */
  [].forEach.call(document.querySelectorAll("main table"), function (table) {
    var heads = table.tHead && table.tHead.rows[0] ? [].map.call(table.tHead.rows[0].cells, function (c) { return c.textContent.trim(); }) : [];
    var rows = [].concat.apply([], [].map.call(table.tBodies, function (b) { return [].slice.call(b.rows); }));
    if (heads.length < 2 || !rows.length) return;
    if (table.classList.contains("stack")) {
      rows.forEach(function (row) {
        [].forEach.call(row.cells, function (cell, i) {
          if (!i) return;
          var value = document.createElement("span");   // one box beside the name, so text and code stay on one line
          while (cell.firstChild) value.appendChild(cell.firstChild);
          cell.appendChild(value); cell.dataset.label = heads[i] || "";
        });
      });
      return;
    }
    if (getComputedStyle(rows[0]).display !== "table-row") return;   // a list the site already arranges its own way
    heads.forEach(function (head, i) {
      var longest = Math.max.apply(null, rows.map(function (row) { return row.cells[i] ? row.cells[i].textContent.trim().length : 0; }));
      if (longest <= 10) rows.forEach(function (row) { if (row.cells[i]) row.cells[i].dataset.nowrap = ""; });
    });
    if (!phone.matches || table.closest(".doc-table, .table-wide")) return;
    var shut = [];
    for (var d = table.closest("details"); d; d = d.parentElement.closest("details")) if (!d.open) { d.open = true; shut.push(d); }
    if (table.scrollWidth > table.parentElement.clientWidth + 2) {
      var frame = document.createElement("div");
      frame.className = "table-wide"; table.parentNode.insertBefore(frame, table); frame.appendChild(table);
    }
    shut.forEach(function (d) { d.open = false; });
  });

  /* A link that is the only thing on its line is a 44 px target on a phone (the sheet sizes "a.alone" under 900 px).
     Links inside a sentence are left alone; links side by side in a row of their own all count. */
  [].forEach.call(document.querySelectorAll("main a[href]"), function (a) {
    if (a.className || a.closest(".lead-facts, .pager, nav")) return;          // links with a class or a layout of their own have their own rule
    if ([].some.call(a.children, function (c) { return !c.matches("[aria-hidden], code"); })) return;   // only plain text links
    var nodes = a.parentElement.childNodes, i, node;
    for (i = 0; i < nodes.length; i++) {
      node = nodes[i];
      if (node === a) continue;
      if (node.nodeType === 3) { if (/[^\s.,;:。，；：、]/.test(node.nodeValue)) return; continue; }   // a full stop after the link is not a sentence
      if (node.nodeType !== 1 || node.tagName === "A" || node.tagName === "BR") continue;
      if (/^inline/.test(getComputedStyle(node).display)) return;
    }
    a.classList.add("alone");
  });

  /* A film's still is an 800 px copy in the markup, which is what a phone needs; a wide screen takes the full one. */
  if (matchMedia("(min-width:901px)").matches) [].forEach.call(document.querySelectorAll("video[data-poster]"), function (film) {
    film.poster = film.getAttribute("data-poster");
  });

  /* 6. Source library: library.html?group=vision opens the search on that collection. */
  var group = new URLSearchParams(location.search).get("group"), scope = document.getElementById("scope");
  if (group && scope && [].some.call(scope.options, function (option) { return option.value === group; })) {
    scope.value = group; scope.dispatchEvent(new Event("change", {bubbles: true}));
  }
})();

/* Photo viewer (round 04, design/round-04/photo-viewer.md). A link to a picture file opens the picture in a layer over
   the page: a native dialog, the sibling of the Overview's film player. It closes by Close, Escape, a press outside and
   the browser's Back. A press on the picture shows it at full size, where it is dragged about; another press fits it
   again. Pictures of one chapter are stepped through. Links with the download attribute are left alone, and without
   this script every link opens its file as before. The words are English here; the Chinese page gets them from
   i18n/live-zh.tsv. Each target's pixel size is written into the page by stamp_site.py (script#picture-sizes). */
(() => {
  const PICTURE = /\.(jpe?g|png|webp|gif|svg)$/i, PAPER = /\.(png|gif|svg)$/i, VECTOR = /\.svg$/i;
  const links = [...document.querySelectorAll("main a[href], header a[href]")].filter(a => PICTURE.test(a.pathname) && !a.hasAttribute("download"));
  if (!links.length || !window.HTMLDialogElement) return;
  let sizes = {};
  try { sizes = JSON.parse(document.getElementById("picture-sizes").textContent); } catch (error) {}
  const fileOf = address => (address || "").split(/[?#]/)[0];
  const sizeOf = a => sizes[fileOf(a.getAttribute("href"))] || null;
  const reduced = matchMedia("(prefers-reduced-motion:reduce)"), small = matchMedia("(max-width:600px), (max-height:500px)");

  /* The mark in a photo's corner, and the class the click handler looks for. */
  function mark() {
    for (const a of links) {
      const picture = a.querySelector("img");
      a.classList.add("pv-link"); a.classList.toggle("pv-photo", !!picture);
      a.classList.toggle("pv-small", !!picture && picture.offsetWidth>0 && picture.offsetWidth<160);
    }
  }
  mark(); addEventListener("resize",mark); addEventListener("load",mark);

  /* The caption: the figure's own, without the pressed link's words when the link stands in it. A figure with more than
     one picture speaks of "left" and "right", so there the pressed picture's description is the caption. */
  function captionOf(a) {
    const figure = a.closest("figure"), own = a.querySelector("img");
    const shared = figure && figure.querySelectorAll("img").length>1;
    const caption = figure && !shared && figure.querySelector("figcaption");
    if (caption) {
      const copy = caption.cloneNode(true);
      for (const link of copy.querySelectorAll("a")) link.remove();             // a link's words ("Photograph record") are not part of the description
      const words = copy.textContent.replace(/\s+/g," ").replace(/[\s·.,。，]+$/,"").trim();
      if (words) return words;
    }
    const picture = own || (figure && !shared && figure.querySelector("img"));
    const words = (picture && picture.alt) || a.textContent.replace(/\s+/g," ").trim();
    return words.charAt(0).toLocaleUpperCase()+words.slice(1);                    // a link out of a sentence starts in lower case
  }
  /* The set to step through: the pictures of the same chapter or folded row, in page order, each file once. */
  const groupOf = a => a.closest("details, section, .band, header");

  const arrow = d => `<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  const steps = `<span class="pv-set"><button type="button" class="pv-step" data-step="-1" aria-label="Previous picture">${arrow("M9 2 4 7l5 5")}</button><span class="pv-count"></span><button type="button" class="pv-step" data-step="1" aria-label="Next picture">${arrow("m5 2 5 5-5 5")}</button></span><button type="button" class="pv-zoom" aria-pressed="false">Full size</button>`;
  const layer = document.createElement("dialog");
  layer.className = "pv"; layer.setAttribute("aria-labelledby","pv-cap");
  layer.innerHTML = `<div class="pv-head"><p class="pv-cap" id="pv-cap"></p><div class="pv-tools">${steps}<button type="button" class="pv-close">Close</button></div></div>`
    + `<div class="pv-stage" tabindex="0"><img alt=""></div>`
    + `<div class="pv-foot"><span class="pv-size"></span><a class="pv-file" target="_blank" rel="noopener">Open the file ↗</a><div class="pv-tools">${steps}</div></div>`;
  document.body.append(layer);
  const one = s => layer.querySelector(s), all = s => [...layer.querySelectorAll(s)];
  const stage = one(".pv-stage"), shown = one(".pv-stage img"), head = one(".pv-head"), foot = one(".pv-foot");
  let opener = null, set = [], at = 0, natural = {w:4, h:3, most:1}, fit = {w:0, h:0}, full = false, leaving = 0;

  /* The room the picture may take: the window less the dimmed margin (24 px above and below, 16 to 40 px at the sides),
     the panel's padding, its head and its foot. On phones the layer is the whole window. */
  function room() {
    if (small.matches) return {w:stage.clientWidth || innerWidth, h:stage.clientHeight || innerHeight-112};
    const side = Math.max(16, Math.min(40, innerWidth*.03));
    return {w:innerWidth-2*side-30, h:innerHeight-2*24-head.offsetHeight-14-foot.offsetHeight-10-2};
  }
  function layout(again) {
    const tall = head.offsetHeight, r = room(), k = Math.min(r.w/natural.w, r.h/natural.h, natural.most);          // never beyond its own pixels (a drawing: three times its drawn size)
    fit = {w:Math.max(1,Math.round(natural.w*k)), h:Math.max(1,Math.round(natural.h*k))};
    const can = natural.most===1 && natural.w>fit.w*1.1;
    if (!can) full = false;
    stage.classList.toggle("can-zoom", can && !full); stage.classList.toggle("is-full", full);
    shown.style.width = (full ? natural.w : fit.w)+"px"; shown.style.height = (full ? natural.h : fit.h)+"px";
    if (small.matches) stage.style.width = stage.style.height = "";
    else { stage.style.width = (full ? Math.min(natural.w,r.w) : fit.w)+"px"; stage.style.height = (full ? Math.min(natural.h,r.h) : fit.h)+"px"; }
    for (const button of all(".pv-zoom")) { button.hidden = !can; button.textContent = full ? "Fit to window" : "Full size"; button.setAttribute("aria-pressed",String(full)); }
    if (!again && head.offsetHeight!==tall) layout(true);                       // the caption wraps inside the picture's width: a taller head leaves less room
  }
  function show(i) {
    at = (i+set.length)%set.length;
    const a = set[at], file = fileOf(a.getAttribute("href")), known = sizeOf(a);
    const thumb = a.querySelector("img") || [...document.querySelectorAll("main img, header img")].find(img => fileOf(img.getAttribute("src"))===file);
    const same = thumb && fileOf(thumb.getAttribute("src"))===file;             // three thumbnails are details of their photograph: no stand-in then
    full = false;
    natural = VECTOR.test(file) ? {w:known ? known[0] : 300, h:known ? known[1] : 300, most:3}
      : {w:known ? known[0] : same ? +thumb.getAttribute("width") || 4 : 4, h:known ? known[1] : same ? +thumb.getAttribute("height") || 3 : 3, most:1};
    shown.alt = (a.querySelector("img") || (same ? thumb : null) || {alt:""}).alt || captionOf(a);
    stage.classList.toggle("on-paper", PAPER.test(file));
    shown.src = same && thumb.currentSrc ? thumb.currentSrc : a.href;
    if (same) { const whole = new Image(); whole.onload = () => { if (layer.open && set[at]===a) shown.src = a.href; }; whole.src = a.href; }
    shown.onload = () => { if (!known && !VECTOR.test(file) && shown.naturalWidth) { natural = {w:shown.naturalWidth, h:shown.naturalHeight, most:1}; layout(); } };
    one(".pv-cap").textContent = captionOf(a); one(".pv-file").href = a.href;
    one(".pv-size").textContent = known && !VECTOR.test(file) ? known[0]+" × "+known[1]+" px" : "";
    for (const count of all(".pv-count")) count.textContent = (at+1)+" / "+set.length;
    for (const group of all(".pv-set")) group.hidden = set.length<2;
    layout();
  }
  function open(a) {
    opener = a;
    const group = groupOf(a), seen = new Set(), file = l => fileOf(l.getAttribute("href"));
    set = links.filter(l => groupOf(l)===group && !seen.has(file(l)) && seen.add(file(l)));
    // the pressed link stands for its file, so focus returns to it and its caption is the one shown
    set = set.map(l => file(l)===file(a) ? a : l);
    if (!set.includes(a)) set = [a];
    const bar = innerWidth-document.documentElement.clientWidth;                 // the scrollbar's width is given back, so the page does not shift
    document.documentElement.classList.add("pv-open"); document.documentElement.style.paddingRight = bar ? bar+"px" : "";
    clearTimeout(leaving); leaving = 0; layer.classList.remove("is-leaving");
    layer.showModal(); show(set.indexOf(a)); one(".pv-close").focus();
    history.pushState({pictureLayer:true},"");                                   // Back closes the layer and leaves the page
  }
  function close(byBack) {
    if (!layer.open || leaving) return;
    if (!byBack && history.state && history.state.pictureLayer) history.back();
    const done = () => {
      leaving = 0; layer.close(); layer.classList.remove("is-leaving"); shown.removeAttribute("src");
      document.documentElement.classList.remove("pv-open"); document.documentElement.style.paddingRight = "";
      if (opener) opener.focus({preventScroll:true});
    };
    if (reduced.matches) done(); else { layer.classList.add("is-leaving"); leaving = setTimeout(done,120); }
  }
  /* Full size keeps the pressed point under the pointer. */
  function zoom(to, x, y) {
    const was = shown.getBoundingClientRect(), fx = x==null ? .5 : (x-was.left)/was.width, fy = y==null ? .5 : (y-was.top)/was.height;
    full = to; layout();
    if (!full) return;
    const box = stage.getBoundingClientRect();                                    // the panel has grown: where the pointer now is in the stage
    stage.scrollLeft = fx*shown.offsetWidth-(x==null ? stage.clientWidth/2 : x-box.left);
    stage.scrollTop = fy*shown.offsetHeight-(y==null ? stage.clientHeight/2 : y-box.top);
  }

  document.addEventListener("click", e => {
    const a = e.target.closest && e.target.closest("a.pv-link");
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;   // with a modifier the browser opens its new tab
    e.preventDefault(); open(a);
  });
  layer.addEventListener("click", e => {
    if (e.target===layer) { close(); return; }                                   // the dimmed page
    const button = e.target.closest("button");
    if (!button) return;
    if (button.classList.contains("pv-close")) close();
    else if (button.classList.contains("pv-zoom")) zoom(!full);
    else if (button.dataset.step) show(at+Number(button.dataset.step));
  });
  layer.addEventListener("cancel", e => { e.preventDefault(); close(); });         // Escape
  layer.addEventListener("keydown", e => {
    if (full || set.length<2 || e.altKey || e.ctrlKey || e.metaKey) return;        // at full size the arrows move the picture
    if (e.key==="ArrowLeft") { e.preventDefault(); show(at-1); }
    if (e.key==="ArrowRight") { e.preventDefault(); show(at+1); }
  });
  addEventListener("popstate",() => close(true));
  addEventListener("resize",() => { if (layer.open) layout(); });

  /* A press on the picture: full size at that point, and back. Held and moved, it is dragged. Two fingers scale it
     between fitted and full size inside the layer (the page itself never zooms); a double tap switches. */
  let held = null, moved = 0, pinch = null, lastTap = 0;
  const touches = new Map();
  const label = () => { for (const button of all(".pv-zoom")) { button.textContent = full ? "Fit to window" : "Full size"; button.setAttribute("aria-pressed",String(full)); } };
  stage.addEventListener("pointerdown", e => {
    if (e.pointerType==="touch") {
      touches.set(e.pointerId,e);
      if (touches.size===2) { const [a,b] = [...touches.values()]; pinch = {d:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY), w:shown.offsetWidth}; }
      return;
    }
    if (e.button) return;
    held = {x:e.clientX, y:e.clientY, l:stage.scrollLeft, t:stage.scrollTop}; moved = 0;
    stage.setPointerCapture(e.pointerId); if (full) stage.classList.add("is-held");
  });
  stage.addEventListener("pointermove", e => {
    if (e.pointerType==="touch") {
      if (!touches.has(e.pointerId)) return;
      touches.set(e.pointerId,e);
      if (!pinch || touches.size!==2 || natural.most!==1) return;
      const [a,b] = [...touches.values()], d = Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY), w = Math.max(fit.w, Math.min(natural.w, pinch.w*d/pinch.d));
      const mx = (a.clientX+b.clientX)/2, my = (a.clientY+b.clientY)/2, r = shown.getBoundingClientRect(), fx = (mx-r.left)/r.width, fy = (my-r.top)/r.height, s = stage.getBoundingClientRect();
      full = w>fit.w+1; stage.classList.toggle("is-full",full); stage.classList.toggle("can-zoom", !full && natural.w>fit.w*1.1);
      shown.style.width = w+"px"; shown.style.height = w*natural.h/natural.w+"px";
      stage.scrollLeft = fx*w-(mx-s.left); stage.scrollTop = fy*shown.offsetHeight-(my-s.top);
      label();
      return;
    }
    if (!held) return;
    const dx = e.clientX-held.x, dy = e.clientY-held.y;
    moved = Math.max(moved, Math.hypot(dx,dy));
    if (full) { stage.scrollLeft = held.l-dx; stage.scrollTop = held.t-dy; }
  });
  const release = e => {
    if (e.pointerType==="touch") {
      const before = touches.size; touches.delete(e.pointerId); if (touches.size<2) pinch = null;
      if (before===1 && e.type==="pointerup") {
        const now = performance.now();
        if (now-lastTap<320 && (full || stage.classList.contains("can-zoom"))) zoom(!full, e.clientX, e.clientY);
        lastTap = now;
      }
      return;
    }
    if (!held) return;
    stage.classList.remove("is-held");
    const pressed = moved<4; held = null;
    if (pressed && (full || stage.classList.contains("can-zoom"))) zoom(!full, e.clientX, e.clientY);
  };
  stage.addEventListener("pointerup",release); stage.addEventListener("pointercancel",release);
})();
