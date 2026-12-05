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
