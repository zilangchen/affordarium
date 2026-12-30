// Translates text that page scripts write at run time on the Chinese pages.
// The table (AFF_ZH) comes from i18n/live-zh.tsv via i18n/build_live.py; numbers are matched as "#".
(() => {
  "use strict";
  const DICT = window.AFF_ZH || {};
  const NUM = /(?<![\w.])[-+−]?\d[\d.,]*(?![A-Za-z])/g;
  const MONTH = {January: 1, February: 2, March: 3, April: 4, May: 5, June: 6, July: 7, August: 8, September: 9, October: 10, November: 11, December: 12};
  const HAS_ZH = /[一-鿿]/;
  const cache = new Map();

  function fill(zh, nums) {
    if (zh.includes("{")) return zh.replace(/\{(\d+)\}/g, (m, i) => nums[+i - 1] ?? m);
    let k = 0;
    return zh.replace(/#/g, () => (k < nums.length ? nums[k++] : "#"));
  }
  function one(s) {
    const t = s.trim();
    if (!t || HAS_ZH.test(t) || !/[A-Za-z]{2}/.test(t)) return null;
    const nums = t.match(NUM) || [];
    const key = t.replace(NUM, "#");
    if (key in DICT) return fill(DICT[key], nums);
    let m;
    if ((m = t.match(/^(January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2})$/))) return MONTH[m[1]] + " 月 " + m[2] + " 日";
    if ((m = t.match(/^Show (.+)$/))) { const r = whole(m[1]); return r ? "查看 " + r : null; }
    if ((m = t.match(/^(.+), (L\d), (\d+) of (\d+) completed$/))) { const h = whole(m[1]) || m[1]; return h + "，" + m[2] + "，完成 " + m[3] + " / " + m[4]; }
    return null;
  }
  function sentences(s) {
    const parts = s.split(/(?<=[.!?])\s+(?=[A-Z])/);
    if (parts.length < 2) return one(s);
    let hit = false;
    const out = parts.map(p => { const r = one(p); if (r) hit = true; return r || p; });
    return hit ? out.join("") : null;
  }
  function whole(s) {
    if (cache.has(s)) return cache.get(s);
    let r = one(s);
    if (!r && s.includes(" · ")) {
      let hit = false;
      const out = s.split(" · ").map(p => { const x = sentences(p) || one(p); if (x) hit = true; return x || p; });
      if (hit) r = out.join(" · ");
    }
    if (!r) r = sentences(s);
    cache.set(s, r);
    return r;
  }
  function textNode(n) {
    const v = n.nodeValue;
    if (!v || v.length > 600 || HAS_ZH.test(v)) return;
    const p = n.parentElement;
    if (!p || p.closest("script,style,code,pre,kbd,[translate=no]")) return;
    const r = whole(v.replace(/\s+/g, " ").trim());
    if (r) n.nodeValue = v.match(/^\s*/)[0] + r + v.match(/\s*$/)[0];
  }
  const ATTRS = ["aria-label", "title", "alt", "placeholder"];
  function attrs(el) {
    for (const a of ATTRS) {
      const v = el.getAttribute && el.getAttribute(a);
      if (v && !HAS_ZH.test(v)) { const r = whole(v); if (r) el.setAttribute(a, r); }
    }
  }
  function walk(root) {
    if (root.nodeType === 3) return textNode(root);
    if (root.nodeType !== 1) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) textNode(n);
    attrs(root);
    for (const el of root.querySelectorAll("[aria-label],[title],[alt],[placeholder]")) attrs(el);
  }
  window.AFF_KEY = s => s.trim().replace(NUM, "#");   // a name as the tables key it
  window.AFF_T = whole;   // for scripts that search by the page's own words (Mechanical, Find a part)
  walk(document.body);
  new MutationObserver(list => {
    for (const m of list) {
      if (m.type === "characterData") textNode(m.target);
      else if (m.type === "attributes") attrs(m.target);
      else m.addedNodes.forEach(walk);
    }
  }).observe(document.body, {subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS});
})();
