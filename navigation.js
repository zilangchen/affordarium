"use strict";

for (const menu of document.querySelectorAll(".project-nav details")) {
  document.addEventListener("click", event => {
    if (menu.open && !menu.contains(event.target)) menu.open = false;
  });
  menu.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      menu.open = false;
      menu.querySelector("summary").focus();
    }
  });
}

// On a phone the header has no room for the search box and the night switch: both are buttons at the Menu's foot.
function menuTool(name) {
  const nav = document.querySelector(".project-nav .mobile-links nav");
  if (!nav) return null;
  let tools = nav.querySelector(".menu-tools");
  if (!tools) { tools = document.createElement("div"); tools.className = "menu-tools"; nav.appendChild(tools); }
  const button = document.createElement("button");
  button.type = "button"; button.className = name;
  tools.appendChild(button);
  return button;
}
const closeMenu = () => { for (const menu of document.querySelectorAll(".project-nav details")) menu.open = false; };

// The second bar scrolls sideways on a phone: start with the current page's label in view.
{
  const here = document.querySelector('.robot-tabs a[aria-current="page"]'), strip = here && here.parentElement;
  if (strip && strip.scrollWidth > strip.clientWidth) strip.scrollLeft = here.offsetLeft - (strip.clientWidth - here.offsetWidth) / 2;
}

// Keep the reader's place when switching language: same page, same query and anchor.
for (const link of document.querySelectorAll(".lang-switch a[data-lang]")) {
  link.addEventListener("click", event => {
    if (link.getAttribute("aria-current") === "true") { event.preventDefault(); return; }
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const url = new URL(link.getAttribute("href"), location.href);
    url.search = location.search;
    url.hash = location.hash;
    location.href = url.href;
  });
}

// Open any folded section that holds the linked spot, so a link (or a search result) never lands inside a closed fold.
function revealTarget() {
  const id = decodeURIComponent(location.hash.slice(1));
  const target = id && document.getElementById(id);
  if (!target) return;
  let opened = false;
  for (let el = target; el; el = el.parentElement) {
    if (el.tagName === "DETAILS" && !el.open) { el.open = true; opened = true; }
  }
  if (opened) requestAnimationFrame(() => target.scrollIntoView());
}
window.addEventListener("hashchange", revealTarget);
revealTarget();

// Site search: a box at the top right that searches every page in the current language.
(() => {
  const bar = document.querySelector(".project-nav .bar-inner");
  if (!bar || bar.querySelector(".site-search")) return;
  const zh = (document.documentElement.lang || "").startsWith("zh");
  const T = zh
    ? {label: "搜索", place: "搜索整个网站", none: "没有找到", hint: "输入关键词，例如 Sophie V3、坡道、低篮", fail: "搜索索引没有加载出来"}
    : {label: "Search", place: "Search the whole site", none: "No matches", hint: "Try a word such as Sophie V3, ramp or low basket", fail: "The search index did not load"};
  const indexUrl = new URL("search/index." + (zh ? "zh" : "en") + ".json", document.querySelector('script[src*="navigation.js"]').src).href;

  const wrap = document.createElement("div");
  wrap.className = "site-search";
  wrap.innerHTML =
    '<button type="button" class="search-open" aria-haspopup="dialog" aria-expanded="false">' +
    '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5"/><path d="M13 13l4.5 4.5"/></svg>' +
    '<span class="search-label">' + T.label + '</span><kbd>/</kbd></button>' +
    '<div class="search-panel" role="dialog" aria-label="' + T.label + '" hidden>' +
    '<input type="search" autocomplete="off" spellcheck="false" placeholder="' + T.place + '" aria-label="' + T.place + '" aria-controls="search-results">' +
    '<ul id="search-results" role="listbox"></ul><p class="search-hint">' + T.hint + '</p></div>';
  const lang = bar.querySelector(".lang-switch");
  bar.insertBefore(wrap, lang || null);
  const button = wrap.querySelector(".search-open"), panel = wrap.querySelector(".search-panel");
  const input = wrap.querySelector("input"), list = wrap.querySelector("ul"), hint = wrap.querySelector(".search-hint");
  let entries = null, loading = null, active = -1;

  const load = () => loading || (loading = fetch(indexUrl).then(r => r.json()).then(d => { entries = d; return d; })
    .catch(() => { hint.textContent = T.fail; return []; }));
  const esc = s => s.replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"})[c]);
  const fold = s => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
  const terms = q => { const f = fold(q).trim(); return f ? (/\s/.test(f) ? f.split(/\s+/) : [f]) : []; };

  function snippet(text, ts) {
    const low = fold(text);
    let at = -1;
    for (const t of ts) { at = low.indexOf(t); if (at >= 0) break; }
    const start = Math.max(0, at - 40);
    let s = (start ? "…" : "") + text.slice(start, start + 140) + (text.length > start + 140 ? "…" : "");
    s = esc(s);
    for (const t of ts) {
      if (t.length < 2 && !zh) continue;
      s = s.replace(new RegExp("(" + t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "ig"), "<mark>$1</mark>");
    }
    return s;
  }

  function run() {
    const ts = terms(input.value);
    list.innerHTML = ""; active = -1;
    if (!ts.length) { hint.textContent = T.hint; hint.hidden = false; return; }
    if (!entries) { load().then(run); return; }
    const scored = [];
    for (const e of entries) {
      const h = fold(e.h), p = fold(e.p), t = fold(e.t);
      let score = 0, ok = true;
      for (const term of ts) {
        const inH = h.includes(term), inP = p.includes(term), inT = t.includes(term);
        if (!inH && !inP && !inT) { ok = false; break; }
        score += (inH ? 10 : 0) + (inP ? 3 : 0) + (inT ? 1 : 0) + (h.startsWith(term) ? 4 : 0);
      }
      if (ok) scored.push([score, e]);
    }
    scored.sort((a, b) => b[0] - a[0]);
    const seen = new Set(), top = [];
    for (const [, e] of scored) { if (seen.has(e.u)) continue; seen.add(e.u); top.push(e); if (top.length === 8) break; }
    hint.hidden = top.length > 0;
    hint.textContent = T.none;
    list.innerHTML = top.map((e, i) =>
      '<li role="option" id="search-opt-' + i + '"><a href="' + esc(new URL(e.u, indexUrl.replace(/search\/[^/]*$/, "")).href) + '">' +
      '<span class="search-page">' + esc(e.p) + '</span><strong>' + snippet(e.h, ts) + '</strong>' +
      (e.t ? '<span class="search-text">' + snippet(e.t, ts) + '</span>' : "") + '</a></li>').join("");
  }

  function move(step) {
    const items = list.querySelectorAll("li");
    if (!items.length) return;
    active = (active + step + items.length) % items.length;
    items.forEach((li, i) => li.setAttribute("aria-selected", i === active ? "true" : "false"));
    input.setAttribute("aria-activedescendant", items[active].id);
    items[active].scrollIntoView({block: "nearest"});
  }

  function open() {
    panel.hidden = false; button.setAttribute("aria-expanded", "true"); wrap.classList.add("is-open");
    load(); input.focus(); input.select();
  }
  function close(refocus) {
    panel.hidden = true; button.setAttribute("aria-expanded", "false"); wrap.classList.remove("is-open");
    if (refocus) button.focus();
  }
  button.addEventListener("click", () => panel.hidden ? open() : close(false));
  const inMenu = menuTool("mt-search");
  if (inMenu) {
    inMenu.textContent = T.label;
    // opened in the same press, so a phone raises its keyboard; the press must not reach the "outside" handler below
    inMenu.addEventListener("click", e => { e.stopPropagation(); closeMenu(); open(); });
  }
  input.addEventListener("input", run);
  input.addEventListener("keydown", e => {
    if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
    else if (e.key === "Enter") {
      const a = list.querySelectorAll("li a")[Math.max(active, 0)];
      if (a) { e.preventDefault(); close(false); location.href = a.href; }
    } else if (e.key === "Escape") { close(true); }
  });
  list.addEventListener("click", e => { if (e.target.closest("a")) close(false); });
  document.addEventListener("click", e => { if (!panel.hidden && !wrap.contains(e.target)) close(false); });
  document.addEventListener("keydown", e => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) || document.activeElement.isContentEditable;
    if (e.key === "/" && !typing && panel.hidden) { e.preventDefault(); open(); }
  });
})();

// Day / night switch at the top right. Pages open in day mode; a night choice is remembered.
(() => {
  const bar = document.querySelector(".project-nav .bar-inner");
  if (!bar || bar.querySelector(".theme-toggle")) return;
  const root = document.documentElement;
  const zh = (root.lang || "").startsWith("zh");
  const KEY = "affordarium-theme";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "theme-toggle";
  const inMenu = menuTool("mt-theme");
  button.innerHTML =
    '<svg class="icon-moon" viewBox="0 0 20 20" aria-hidden="true"><path d="M15.5 12.6A6.5 6.5 0 0 1 7.4 4.5a6.5 6.5 0 1 0 8.1 8.1z"/></svg>' +
    '<svg class="icon-sun" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="3.6"/><path d="M10 1.8v2.1M10 16.1v2.1M1.8 10h2.1M16.1 10h2.1M4.2 4.2l1.5 1.5M14.3 14.3l1.5 1.5M4.2 15.8l1.5-1.5M14.3 5.7l1.5-1.5"/></svg>';
  const sync = () => {
    const dark = root.getAttribute("data-theme") === "dark";
    button.setAttribute("aria-pressed", String(dark));
    const label = dark ? (zh ? "切换到白天模式" : "Switch to light mode") : (zh ? "切换到夜间模式" : "Switch to dark mode");
    button.setAttribute("aria-label", label);
    button.title = label;
    if (inMenu) inMenu.textContent = dark ? (zh ? "白天模式" : "Light mode") : (zh ? "夜间模式" : "Dark mode");   // the mode it switches to, as the header's toggle says
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) { if (!meta.dataset.light) meta.dataset.light = meta.content; meta.content = dark ? "#16181d" : meta.dataset.light; }
    for (const img of document.querySelectorAll('img[src*="brand/penn-engineering"]'))
      img.src = img.getAttribute("src").replace(/penn-engineering(-dark)?\.png/, dark ? "penn-engineering-dark.png" : "penn-engineering.png");
    document.dispatchEvent(new CustomEvent("affordarium-theme", {detail: {dark}}));
  };
  const apply = t => { root.setAttribute("data-theme", t); sync(); };
  const flip = () => {
    const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    try { localStorage.setItem(KEY, next); } catch (e) { /* private window: still switch for this page */ }
    apply(next);
  };
  button.addEventListener("click", flip);
  if (inMenu) inMenu.addEventListener("click", flip);
  const lang = bar.querySelector(".lang-switch");
  bar.insertBefore(button, lang || null);
  sync();
})();

/* A capital-letter label must not turn a unit into capitals ("25 × 21 CM", "662 HZ"): on the English pages the unit after a
   number is wrapped in span.u, which keeps its own case. Values a script writes later are followed. The Chinese pages take no
   capitals rule at all (styles.css).
   Which labels are in capitals is read from the list below, never from the computed style: Safari's engine answers that
   question before the style sheets have applied on some loads, and the units then stayed in capitals. The list holds the
   selector of every rule in the site's style sheets that sets capitals; stamp_site.py writes it and its --check keeps it
   true. A label matched here that is not in capitals on this page or at this width gets the span too, which changes nothing. */
(() => {
  if (document.documentElement.lang.startsWith("zh")) return;
/* capitals:start (written by stamp_site.py, do not edit) */
const CAPITAL_LABELS = ["#chapter-rail .rail-group",".band-kicker",".chapter-line span",".cir-key",".cir-more h3",".cir-readout .cir-kind",".cir-table thead th",".cir-tags i",".dateline",".deep-tag",".eyebrow",".fact-row dt",".file-list a span",".finder .directory-map h3",".group-fold > summary .group-count",".journal-latest h2.page-kicker",".kicker",".lead-facts span:not(.u)",".map-kicker",".model-compare thead th",".model-full thead th",".model-steps .model-when",".old-group h3",".ov-caption",".ov-d-hand label",".ov-d-reads",".ov-decide-figs",".ov-deck b",".ov-hint",".ov-kicker",".ov-mono",".ov-rail-n",".ov-reads dt",".ov-replay",".ov-status",".ov-tag",".ov-task-check",".overview .ov-rail a",".page-kicker",".pager span",".parts-table thead th",".photo-missing",".pl-labels",".pv-foot .pv-size",".rail-label",".rail-mobile nav .rail-group",".reading-label",".release-table thead th",".search-panel .search-page",".start-label",".task-kicker",".task-num",".task-table thead th",".task-tabs .tt-num",".tk-table thead th"];
/* capitals:end */
  const UNIT = /(\d\s?)(mm|cm|kHz|Hz|ms|px|kB|m|s)\b/;
  const valid = selector => { try { document.documentElement.matches(selector); return true; } catch (error) { return false; } };
  const labels = CAPITAL_LABELS.filter(valid).join(",");
  if (!labels) return;
  const SVG = "http://www.w3.org/2000/svg";
  function wrap(node) {
    const el = node.parentElement;
    if (!el || el.classList.contains("u") || !UNIT.test(node.nodeValue) || el.closest("script,style,template,textarea,[contenteditable]") || !el.closest(labels)) return;
    const stale = node.nextSibling;   // a script wrote a new value into its old text node: the unit wrapped last time goes
    if (stale && stale.nodeType===1 && stale.classList.contains("u")) stale.remove();
    let rest = node, found;
    while (rest && (found = UNIT.exec(rest.nodeValue))) {
      const unit = rest.splitText(found.index+found[1].length), after = unit.splitText(found[2].length);
      const span = el.namespaceURI===SVG ? document.createElementNS(SVG,"tspan") : document.createElement("span");   // words in a drawing take a tspan
      span.setAttribute("class","u"); unit.replaceWith(span); span.append(unit); rest = after;
    }
  }
  function walk(root) {
    if (root.nodeType===3) return wrap(root);
    if (root.nodeType!==1) return;
    const texts = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node; (node = walker.nextNode());) texts.push(node);
    texts.forEach(wrap);
  }
  walk(document.body);
  new MutationObserver(list => { for (const change of list) { if (change.type==="characterData") wrap(change.target); else change.addedNodes.forEach(walk); } })
    .observe(document.body, {subtree:true, childList:true, characterData:true});
})();
