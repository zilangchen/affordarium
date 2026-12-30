(() => {
  "use strict";
  const lab = document.querySelector(".choice-lab");
  if (lab) {
    const zh = document.documentElement.lang.startsWith("zh");
    const clocks = [...lab.querySelectorAll("[data-left]")];
    const poses = [...lab.querySelectorAll("[data-choices]")];
    const selected = b => b.getAttribute("aria-pressed") === "true";
    const seconds = ms => (ms / 1000).toFixed(3);

    function update() {
      const start = poses.find(selected);
      const index = clocks.findIndex(selected);
      // The calculation is shared with the Overview's Decide view (budget.js).
      const call = globalThis.R6Budget.decide(Number(clocks[index].dataset.left), Number(start.dataset.budget), start.dataset.choices, index);
      const left = call.left, budget = call.budget, high = call.high;
      const difference = seconds(call.difference);
      const pose = start.textContent + " · (" + start.dataset.pos + ") m · 662 Hz";
      lab.querySelector("#start-pose").textContent = pose;
      lab.querySelector("#call").textContent = zh
        ? (high ? "爬坡，投高篮" : "留在平地，投低篮")
        : (high ? "Climb to the high basket" : "Stay on the floor and aim low");
      const delta = high ? "余量 " : "还差 ";
      lab.querySelector("#margin").textContent = zh
        ? `投高篮预计需要 ${seconds(budget)} 秒。做决定时还剩 ${seconds(left)} 秒，${delta}${difference} 秒。`
        : `R6 budgets ${seconds(budget)} s for the high basket. It has ${seconds(left)} s left at the decision, ` +
          (high ? `with ${difference} s to spare.` : `${difference} s short.`);
      lab.style.setProperty("--available", left / 550 + "%");
      lab.style.setProperty("--needed", budget / 550 + "%");
      lab.classList.toggle("go-low", !high);
    }
    for (const group of [clocks, poses]) {
      for (const btn of group) btn.addEventListener("click", () => {
        for (const other of group) other.setAttribute("aria-pressed", String(btn === other));
        update();
      });
    }
    update();
  }

  const film = document.getElementById("climb");
  if (!film) return;
  const seeks = [...document.querySelectorAll("[data-seek]")];
  for (const link of seeks) link.addEventListener("click", () => {
    const go = () => { film.currentTime = Number(link.dataset.seek); film.play().catch(() => film.focus()); };
    // the film loads nothing before it is asked for, so the first seek waits for its length
    if (film.readyState >= 1) go();
    else { film.addEventListener("loadedmetadata",go,{once:true}); film.load(); }
    if (matchMedia("(max-width: 720px)").matches) film.scrollIntoView({block:"center"});
  });
  film.addEventListener("timeupdate", () => {
    const active = seeks.filter(b => Number(b.dataset.seek) <= film.currentTime).pop();
    for (const btn of seeks) {
      if (btn === active) btn.setAttribute("aria-current","true");
      else btn.removeAttribute("aria-current");
    }
  });
  document.addEventListener("play", event => {
    if (event.target instanceof HTMLVideoElement) {
      for (const v of document.querySelectorAll("video")) if (v !== event.target && !v.paused) v.pause();
    }
  }, true);
})();
