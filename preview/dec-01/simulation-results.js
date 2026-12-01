(() => {
  "use strict";
  const tasks = {
    points: ["Three waypoints", "Three out of three commanded points must be reached."],
    lap: ["Course lap", "The controller must complete the ordered lap and return."],
    low_goal: ["Low goal", "The carried cube must settle through the low-goal opening."],
    high_goal: ["High basket", "The carried cube must settle inside a high basket."],
    beacon_read: ["Read beacon", "The controller must complete the beacon identification task."],
    beacon_goal: ["Beacon to basket", "The cube must settle in the goal designated by the beacon."],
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
    if (run.stop === "finished" && "basket" in run) return run.basket ? "Cube in the other goal" : "Cube outside the goal";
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
    if (active.task === "pickup" && active.level === 1 && run.seed === 1) addLink("Watch this seed ↑", "#pickup", false);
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

  function plotCourse(figure, geometry, run) {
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
    rect(0,geometry.length,0,geometry.width,"#e3ebe1").setAttribute("stroke","#799182");
    const r = geometry.ramp;
    rect(r.x0,r.x3,r.inner_y,geometry.width,"#c4d2c4");
    rect(r.x1,r.x2,r.inner_y,geometry.width,"#a7bcac");
    for (const item of geometry.baskets) rect(item.x1,item.x2,item.y1,item.y2,item.name === "red" ? "#af6055" : "#3f6591");
    const line = run.track.map(p => X(p[1]).toFixed(2) + "," + Y(p[2]).toFixed(2)).join(" ");
    draw("polyline", {points:line,fill:"none",stroke:"#285d4e","stroke-width":2.2,"stroke-linejoin":"round"});
    const first = run.track[0];
    draw("circle", {cx:X(first[1]), cy:Y(first[2]), r:4.4, fill:"#fff",stroke:"#285d4e","stroke-width":1.8});
    if (run.goal) {
      const [x,y] = run.goal.cube;
      draw("rect",{x:X(x)-3,y:Y(y)-3,width:6,height:6,fill:"#fff",stroke:"#20332a","stroke-width":1.5});
    }
    const car = draw("path", {d:"M7 0L2 -4H-6V4H2Z",fill:"#274639",stroke:"#fff","stroke-width":1.4});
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
    slider.addEventListener("input", showPose);
    showPose();
    controls.append(slider,time);
    figure.append(svg,controls,caption);
  }

  async function courses() {
    const response = await fetch(dataRoot + "course-traces.json");
    if (!response.ok) throw Error("Missing trajectory data");
    const {geometry, runs} = await response.json();
    for (const figure of document.querySelectorAll("[data-course]")) plotCourse(figure,geometry,runs[figure.dataset.course]);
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
  setup().catch(() => {
    $("matrix-message").textContent = "The interactive table could not be loaded. ";
    const link = document.createElement("a");
    link.href = dataRoot + "matrix.json";
    link.textContent = "Open the seed outcomes";
    $("matrix-message").append(link);
    document.querySelector(".matrix-layout").hidden = true;
  });
  courses().catch(() => {
    for (const figure of document.querySelectorAll("[data-course]")) {
      figure.textContent = "The trajectory could not be loaded. The run data are available below.";
    }
  });
})();
