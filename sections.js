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
