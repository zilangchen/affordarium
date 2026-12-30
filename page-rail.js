(() => {
  "use strict";
  const rail = document.getElementById("chapter-rail");
  if (!rail) return;
  const links = [...rail.querySelectorAll("a[href^='#']")];
  const sections = links.map(link => document.getElementById(decodeURIComponent(link.hash.slice(1))));
  const mobile = document.querySelector(".rail-mobile");
  const mobileMenu = mobile && mobile.querySelector("details");
  const mobileSummary = mobile && mobile.querySelector("summary");
  let mobileLinks = [];
  if (mobileMenu) {
    const nav = mobileMenu.querySelector("nav");
    for (const node of rail.children) nav.appendChild(node.cloneNode(true));
    mobileLinks = [...nav.querySelectorAll("a[href^='#']")];
    nav.addEventListener("click", event => { if (event.target.closest("a")) mobileMenu.open = false; });
    document.addEventListener("click", event => { if (mobileMenu.open && !mobileMenu.contains(event.target)) mobileMenu.open = false; });
    mobileMenu.addEventListener("keydown", event => { if (event.key === "Escape") { mobileMenu.open = false; mobileSummary.focus(); } });
  }
  // Opening a chapter that sits inside a closed <details> unfolds it first.
  function reveal(target) {
    for (let node = target; node; node = node.parentElement) if (node.tagName === "DETAILS" && !node.open) node.open = true;
    // the Files band is one closed row on a phone: its chapter link opens it
    const fold = target.matches(".band-files") && target.querySelector(":scope > .band-fold");
    if (fold && !fold.open) fold.open = true;
  }
  for (const link of [...links, ...mobileLinks]) link.addEventListener("click", () => {
    const target = document.getElementById(decodeURIComponent(link.hash.slice(1)));
    if (target) reveal(target);
  });
  if (location.hash) { const t = document.getElementById(decodeURIComponent(location.hash.slice(1))); if (t) { reveal(t); requestAnimationFrame(() => t.scrollIntoView()); } }
  let queued = false;
  function mark() {
    queued = false;
    const anchor = Math.min(innerHeight * .24, 175);
    let current = 0;
    sections.forEach((section, i) => {
      if (!section || !section.getClientRects().length) return;
      if (section.getBoundingClientRect().top <= anchor) current = i;
    });
    const maxScroll = document.documentElement.scrollHeight - innerHeight;
    if (maxScroll > 0 && scrollY >= maxScroll - 3) current = sections.length - 1;
    links.forEach((link, i) => {
      for (const item of [link, mobileLinks[i]]) {
        if (!item) continue;
        if (i === current) item.setAttribute("aria-current", "location"); else item.removeAttribute("aria-current");
      }
    });
    rail.style.setProperty("--rail-fraction", links.length > 1 ? current / (links.length - 1) : 0);
    if (mobile) mobile.style.setProperty("--progress", Math.max(0, Math.min(100, scrollY / Math.max(1, maxScroll) * 100)) + "%");
    if (mobileSummary) mobileSummary.textContent = links[current].textContent;
  }
  function schedule() { if (!queued) { queued = true; requestAnimationFrame(mark); } }
  addEventListener("scroll", schedule, {passive: true});
  addEventListener("resize", schedule);
  if ("ResizeObserver" in window) new ResizeObserver(schedule).observe(document.body);
  mark();
})();
