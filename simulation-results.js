(() => {
  "use strict";
  const tasks = {
    points: ["Three waypoints", "Three out of three commanded points must be reached."],
    lap: ["Course lap", "The controller must complete the ordered lap and return."],
    low_goal: ["Low basket", "The carried cube must settle through the low-basket opening."],
    high_goal: ["High basket", "The carried cube must settle inside a high basket."],
    beacon_read: ["Read beacon", "The controller must complete the beacon identification task."],
    beacon_goal: ["Beacon to basket", "The cube must settle in the basket designated by the beacon."],
    pickup: ["Visual pickup", "The designated cube must remain off the floor and between the jaws after settling."]
  };
  const levels = ["Open floor", "Beacon", "Loose cubes", "Two posts", "Two moving cars"];
  const $ = id => document.getElementById(id);
  const dataRoot = "simulation-results/";
  const buttons = new Map();
  const cells = new Map();
  let active;

  function outcome(run) {
    if (run.passed) return "Completed";
    if (run.stop === "finished" && run.held === false) return "Controller finished with an empty grip";
    if (run.stop === "finished" && "basket" in run) return run.basket ? "Cube in the other basket" : "Cube outside the basket";
    if (run.stop === "finished") return "Incomplete task endpoint";
    return "Stopped · " + run.stop.replaceAll("_", " ").replace("drive fault:", "wheel fault · ");
  }

  function addLink(title, url, download) {
    const a = document.createElement("a");
    a.href = url;
    a.textContent = title;
    if (download) a.download = "";
    $("cell-links").append(a);
  }

  function selectSeed() {
    const run = active.runs.find(r => r.seed === Number($("result-seed").value));
    $("seed-outcome").textContent = outcome(run) + " at " + run.time.toFixed(2) + " s.";
    $("seed-contact").textContent = "Recorded contact " + run.contact.toFixed(2) + " s. Baseline " + (run.baseline ? "completed." : "incomplete.");
    $("cell-links").replaceChildren();
    if (run.trace) addLink("This seed’s CSV trace ↓", dataRoot + run.trace, true);
    const films = {pickup:"#pickup",lap:"#lap-film",beacon_goal:"#beacon-film"};
    if (films[active.task] && active.level === 1 && run.seed === 1) addLink("Watch this seed ↑", films[active.task], false);
    addLink("All 24 source records ↓", dataRoot + active.raw, true);
  }

  function selectCell(key) {
    active = cells.get(key);
    for (const [id, button] of buttons) button.setAttribute("aria-pressed", String(id === key));
    $("cell-title").textContent = tasks[active.task][0];
    $("cell-level").textContent = "L" + active.level + " · " + levels[active.level - 1];
    $("cell-score").textContent = active.completed + " / 24 completed";
    $("cell-rule").textContent = tasks[active.task][1];
    $("result-seed").replaceChildren(...active.runs.map(run => new Option("Seed " + run.seed + (run.passed ? " · completed" : " · incomplete"), run.seed)));
    selectSeed();
  }

  function plotCourse(figure, geometry, run, film) {
    const article = figure.closest("[data-film]");
    const video = article.querySelector("video");
    const svgNs = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNs, "svg");
    const left = 9, top = 10, scale = 110;
    const X = metres => left + metres * scale;
    const Y = metres => top + (geometry.width - metres) * scale;
    svg.setAttribute("viewBox", "0 0 414 181");
    svg.setAttribute("class", "course-chart");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Overhead course, simulated robot path, starting mark and selected pose");
    function draw(shape, attributes) {
      const node = document.createElementNS(svgNs, shape);
      for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
      svg.append(node);
      return node;
    }
    const rect = (x0,x1,y0,y1,fill) => draw("rect", {x:X(x0),y:Y(y1),width:(x1-x0)*scale,height:(y1-y0)*scale,fill});
    rect(0,geometry.length,0,geometry.width,"#e0e4ec").setAttribute("stroke","#778093");
    const r = geometry.ramp;
    rect(r.x0,r.x3,r.inner_y,geometry.width,"#c3c8d3");
    rect(r.x1,r.x2,r.inner_y,geometry.width,"#a5adbe");
    for (const item of geometry.baskets) rect(item.x1,item.x2,item.y1,item.y2,item.name === "red" ? "#b35050" : "#3f6591");
    const line = run.track.map(p => X(p[1]).toFixed(2) + "," + Y(p[2]).toFixed(2)).join(" ");
    draw("polyline", {points:line,fill:"none",stroke:"#18336d","stroke-width":2.2,"stroke-linejoin":"round"});
    const first = run.track[0];
    draw("circle", {cx:X(first[1]), cy:Y(first[2]), r:4.4, fill:"#fff",stroke:"#18336d","stroke-width":1.8});
    if (run.goal) {
      const [x,y] = run.goal.cube;
      draw("rect",{x:X(x)-3,y:Y(y)-3,width:6,height:6,fill:"#fff",stroke:"#1a2439","stroke-width":1.5});
    }
    const car = draw("path", {d:"M7 0L2 -4H-6V4H2Z",fill:"#1e2d4f",stroke:"#fff","stroke-width":1.4});
    const caption = document.createElement("figcaption");
    caption.className = "course-caption";
    caption.textContent = "Overhead, 20 Hz · open circle marks start" + (run.goal ? " · white square marks the cube’s resting place." : ".");
    const controls = document.createElement("div"), slider = document.createElement("input"), time = document.createElement("output");
    controls.className = "course-scrub";
    slider.type = "range";
    slider.min = 0;
    slider.max = run.track.length - 1;
    slider.step = 1;
    slider.value = 0;
    slider.setAttribute("aria-label", (run.goal ? "Beacon scoring" : "Lap") + " trajectory sample");
    function showPose() {
      const [t,x,y,yaw] = run.track[Number(slider.value)];
      car.setAttribute("transform", "translate(" + X(x) + " " + Y(y) + ") rotate(" + (-yaw * 180/Math.PI) + ")");
      time.textContent = t.toFixed(2) + " s";
      slider.setAttribute("aria-valuetext",time.textContent);
    }
    const buttons = article.querySelector(".film-chapters");
    const timeReading = article.querySelector("[data-sim-time]");
    const readingA = article.querySelector("[data-film-a]");
    const readingB = article.querySelector("[data-film-b]");
    const fields = Object.fromEntries(film.fields.map((key,index) => [key,index]));
    const mediaAt = t => Math.ceil(t * film.fps - 1e-7) / film.fps;
    const seekVideo = t => {
      const seek = () => { video.currentTime = Math.max(0,Math.min(t,video.duration)); };
      if (video.readyState >= 1) seek();
      else {video.addEventListener("loadedmetadata",seek,{once:true}); video.load();}
    };
    for (const cue of film.chapters) {
      const button = document.createElement("button");
      button.type = "button";
      const timecode = document.createElement("time");
      timecode.textContent = Math.floor(cue.t/60) + ":" + String(Math.floor(cue.t%60)).padStart(2,"0");
      button.append(timecode,document.createTextNode(cue.label));
      button.addEventListener("click", () => seekVideo(mediaAt(cue.t)));
      buttons.append(button);
    }
    let visibleChapter = -1;
    function syncVideo(t = video.currentTime) {
      // The scorer sampled the first pose at 0.05 s and stopped sampling at pilot termination.
      const frame = film.frames[Math.max(0,Math.min(film.frames.length-1,Math.floor(t*film.fps+1e-6)))];
      timeReading.textContent = frame[fields.simS].toFixed(2) + " s";
      if (run.goal) {
        readingA.textContent = frame[fields.irHz] + " Hz";
        readingB.textContent = Math.round(frame[fields.cubeZMm]) + " mm";
      } else {
        readingA.textContent = Math.round(frame[fields.zM]*1000) + " mm";
        readingB.textContent = frame[fields.speedMps].toFixed(2) + " m/s";
      }
      slider.value = Math.min(run.track.length-1, Math.max(0,Math.floor(t/.05 + 1e-7)-1));
      showPose();
      const cue = film.chapters.findLastIndex(c => mediaAt(c.t) <= t + .0001);
      if (cue === visibleChapter) return;
      visibleChapter = cue;
      [...buttons.children].forEach((b,i) => {
        if(i === cue) b.setAttribute("aria-current","step");
        else b.removeAttribute("aria-current");
      });
      if (cue >= 0 && buttons.scrollWidth > buttons.clientWidth) {
        const active = buttons.children[cue];
        const left = active.offsetLeft, right = left + active.offsetWidth;
        if (left < buttons.scrollLeft || right > buttons.scrollLeft+buttons.clientWidth) {
          buttons.scrollLeft = left - (buttons.clientWidth-active.offsetWidth)/2;
        }
      }
    }
    slider.addEventListener("input", () => {showPose(); seekVideo(run.track[Number(slider.value)][0]);});
    video.addEventListener("seeked",() => syncVideo());
    video.addEventListener("timeupdate",() => syncVideo());
    if (typeof video.requestVideoFrameCallback === "function") {
      let pending = null;
      const next = (_, frame) => {
        syncVideo(frame.mediaTime);
        pending = video.paused || video.ended ? null : video.requestVideoFrameCallback(next);
      };
      video.addEventListener("play", () => {if (pending === null) pending = video.requestVideoFrameCallback(next);});
      video.addEventListener("pause", () => {
        if (pending !== null) video.cancelVideoFrameCallback(pending);
        pending = null;
      });
    }
    syncVideo();
    article.querySelector(".film-readings").hidden = false;
    showPose();
    controls.append(slider,time);
    figure.append(svg,controls,caption);
  }

  async function courses() {
    const response = await fetch(dataRoot + "course-traces.json");
    if (!response.ok) throw Error("Missing trajectory data");
    const {geometry, runs} = await response.json();
    await Promise.all([...document.querySelectorAll("[data-course]")].map(async figure => {
      const slug=figure.closest("[data-film]").dataset.film;
      try {
        const response=await fetch(dataRoot+"films/"+slug+".json");
        if (!response.ok) throw Error("Missing course film timing");
        plotCourse(figure,geometry,runs[figure.dataset.course],await response.json());
      } catch {
        figure.textContent="The interactive path could not be loaded. The film and its frame data are available here.";
      }
    }));
  }

  async function rampPaths() {
    const response = await fetch(dataRoot+"field-comparisons.json");
    if (!response.ok) throw Error("Missing ramp coordinates");
    const {ramp} = await response.json();
    const svg = document.querySelector(".ramp-plot svg");
    const ns = "http://www.w3.org/2000/svg";
    function mark(tag, attrs, label) {
      const el = document.createElementNS(ns,tag);
      for (const [k,v] of Object.entries(attrs)) el.setAttribute(k,v);
      if(label !== undefined) el.textContent=label;
      svg.append(el);
    }
    const x0=.15, x1=1.47, left=49,right=521,top=33,bottom=210;
    const paths=ramp.example.traces;
    const limit=Math.ceil(Math.max(...Object.values(paths).flat().map(p=>Math.abs(p[2])))/20)*20;
    const X = x => left + (x-x0)/(x1-x0)*(right-left);
    const Y = mm => bottom-(mm+limit)/(2*limit)*(bottom-top);
    const colors = {stock:"#a03232",align:"#002c8a",feedback:"#365a94"};
    mark("rect",{x:X(.39),y:top,width:X(1.33)-X(.39),height:bottom-top,fill:"#d6dbe7"});
    for(const error of [-limit,0,limit]){
      mark("line",{x1:left,x2:right,y1:Y(error),y2:Y(error),stroke:error===0?"#7e879a":"#c8ccd6",
                   "stroke-dasharray":error===0?"4 4":"none"});
      mark("text",{x:left-6,y:Y(error)+4,"text-anchor":"end"},String(error));
    }
    for(const x of [.2,.4,.8,1.2,1.4]){
      mark("line",{x1:X(x),x2:X(x),y1:bottom,y2:bottom+4,stroke:"#81899b"});
      mark("text",{x:X(x),y:bottom+18,"text-anchor":"middle"},x.toFixed(1));
    }
    mark("text",{x:left,y:17},"Sideways error (mm)");
    mark("text",{x:right,y:251,"text-anchor":"end"},"Longitudinal position (m)");
    for(const [key,points] of Object.entries(paths)) {
      const coords=points.map(p=>X(p[1]).toFixed(2)+","+Y(p[2]).toFixed(2)).join(" ");
      mark("polyline",{points:coords,fill:"none",stroke:colors[key],"stroke-width":key==="stock"?2.7:2.2,
                       "stroke-dasharray":key==="feedback"?"5 3":"none","data-path":key});
    }
  }

  async function setup() {
    const response = await fetch(dataRoot + "matrix.json");
    if (!response.ok) throw Error("Missing matrix");
    const data = await response.json();
    for (const cell of data.cells) {
      const key = cell.task + ":" + cell.level;
      if (!tasks[cell.task] || !levels[cell.level - 1] || cells.has(key) || cell.runs.length !== 24) throw Error("Incomplete matrix");
      cells.set(key, cell);
    }
    if (cells.size !== 35) throw Error("Incomplete matrix");
    const table = document.createElement("table");
    const caption = table.createCaption();
    caption.textContent = "Task completions by field condition";
    const headings = table.createTHead().insertRow();
    for (const label of ["Task", "L1", "L2", "L3", "L4", "L5"]) {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = label;
      if (label !== "Task") th.title = levels[Number(label.slice(1)) - 1];
      headings.append(th);
    }
    const body = table.createTBody();
    for (const [task, [name]] of Object.entries(tasks)) {
      const row = body.insertRow();
      const title = document.createElement("th");
      title.scope = "row";
      title.textContent = name;
      row.append(title);
      for (let level = 1; level <= 5; level++) {
        const key = task + ":" + level;
        const cell = cells.get(key);
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = cell.completed;
        button.dataset.cell = key;
        button.dataset.tone = Math.min(4, Math.floor(cell.completed / 6));
        button.setAttribute("aria-label", name + ", L" + level + ", " + cell.completed + " of 24 completed");
        button.setAttribute("aria-controls", "cell-title cell-score result-seed seed-outcome");
        button.addEventListener("click", () => selectCell(key));
        buttons.set(key, button);
        row.insertCell().append(button);
      }
    }
    $("matrix-table").append(table);
    $("result-seed").addEventListener("change", selectSeed);
    for (const link of document.querySelectorAll("a[data-cell]")) {
      link.addEventListener("click", () => { selectCell(link.dataset.cell); buttons.get(link.dataset.cell).focus({preventScroll:true}); });
    }
    selectCell("pickup:1");
  }
  // The studies live on simulation-studies.html; each part runs only on the page that holds its blocks.
  if ($("matrix-table")) setup().catch(() => {
    $("matrix-message").textContent = "The interactive table could not be loaded. ";
    const link = document.createElement("a");
    link.href = dataRoot + "matrix.json";
    link.textContent = "Open the seed outcomes";
    $("matrix-message").append(link);
    document.querySelector(".matrix-layout").hidden = true;
  });
  if (document.querySelector("[data-course]")) courses().catch(() => {
    for (const figure of document.querySelectorAll("[data-course]")) {
      figure.textContent = "The trajectory could not be loaded. The run data are available below.";
    }
  });
  if (document.querySelector(".ramp-plot svg")) rampPaths().catch(() => {
    document.querySelector(".ramp-plot figcaption").textContent="The trajectory figure could not be loaded. The plotted coordinates are available in the matched run data below.";
  });
})();
