(() => {
  "use strict";
  // Preserve links shared before the final delivery exhibit moved to the field guide.
  if (location.hash === "#decision") {
    const page = document.documentElement.lang.startsWith("zh") ? "field.zh.html" : "field.html";
    location.replace(page + location.search + "#decision");
    return;
  }
  const rail = document.querySelector("#chapter-rail");
  const links = [...rail.querySelectorAll("a")];
  const sections = links.map(link => document.querySelector(link.hash));
  const mobile = document.querySelector(".mobile-progress");
  const mobileLink = document.querySelector("#mobile-chapter");
  const mobileMenu = document.getElementById("mobile-toc");
  const mobileNav = mobileMenu.querySelector("nav");
  const mobileChapters = links.map(link => mobileNav.appendChild(link.cloneNode(true)));
  mobileNav.addEventListener("click",() => { mobileMenu.open = false; });
  document.addEventListener("click",event => {
    if (mobileMenu.open && !mobileMenu.contains(event.target)) mobileMenu.open = false;
  });
  mobileMenu.addEventListener("keydown",event => {
    if (event.key === "Escape") { mobileMenu.open = false; mobileLink.focus(); }
  });
  let queued = false;
  function markPosition() {
    queued = false;
    const anchor = Math.min(innerHeight * .24, 175);
    let current = 0;
    sections.forEach((section, i) => { if (section.getBoundingClientRect().top <= anchor) current = i; });
    const maxScroll = document.documentElement.scrollHeight - innerHeight;
    if (maxScroll > 0 && scrollY >= maxScroll - 3) current = sections.length - 1;
    links.forEach((link, index) => {
      for (const item of [link,mobileChapters[index]]) {
        if (index === current) item.setAttribute("aria-current","location");
        else item.removeAttribute("aria-current");
      }
    });
    rail.style.setProperty("--rail-fraction",current / (links.length - 1));
    mobile.style.setProperty("--progress",Math.max(0,Math.min(100,scrollY / Math.max(1,maxScroll) * 100))+"%");
    mobileLink.textContent = links[current].textContent;
  }
  function schedule() { if (!queued) { queued = true; requestAnimationFrame(markPosition); } }
  addEventListener("scroll",schedule,{passive:true});
  addEventListener("resize",schedule);
  new ResizeObserver(schedule).observe(document.querySelector("main"));
  markPosition();

  const film = document.getElementById("summary-video");
  const chapters = [...document.querySelectorAll(".film-chapters [data-film-time]")];
  const reduced = matchMedia("(prefers-reduced-motion:reduce)");
  const notice = document.getElementById("summary-status");
  const playButton = document.querySelector(".film-play");
  playButton.hidden = false;
  function play() {
    film.play().catch(() => { notice.textContent = "Use the video controls to play this chapter."; });
  }
  playButton.addEventListener("click",play);
  document.getElementById("watch-film").addEventListener("click",play);
  film.addEventListener("play",() => { playButton.hidden = true; notice.textContent = ""; });
  film.addEventListener("ended",() => { playButton.hidden = false; });
  document.querySelectorAll("[data-film-time]").forEach(link => link.addEventListener("click", event => {
    event.preventDefault();
    const time = Number(link.dataset.filmTime);
    const start = () => {
      film.currentTime = time;
      film.play().catch(() => { notice.textContent = "Press Play to watch from the selected chapter."; });
    };
    notice.textContent = "";
    if (film.readyState >= 1) start();
    else { film.addEventListener("loadedmetadata",start,{once:true}); film.load(); }
    if (!link.closest(".film-chapters")) {
      document.getElementById("summary").scrollIntoView({behavior:reduced.matches?"instant":"smooth"});
      film.focus({preventScroll:true});
    }
  }));
  film.addEventListener("timeupdate",() => {
    const active = chapters.findLast(link => Number(link.dataset.filmTime) <= film.currentTime);
    chapters.forEach(link => {
      if (link === active) link.setAttribute("aria-current","time");
      else link.removeAttribute("aria-current");
    });
  });
})();
