"use strict";

(() => {
  const byId = id => document.getElementById(id);
  const map = byId("crossing-map");
  const slider = byId("crossing-seek");
  const play = byId("crossing-play");
  const choices = [...document.querySelectorAll("[data-crossing]")];
  const status = byId("crossing-state");
  const details = byId("crossing-instruments");
  const cache = new Map();
  let run, marker, paintInstruments, generation = 0, animation, startedAt, elapsedAtStart;
  const X = mm => 20 + mm / 10;
  const Y = mm => 154 - mm / 10;
  function shape(tag, attrs, label) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    if (label) node.textContent = label;
    map.append(node);
    return node;
  }
  function drawCourse() {
    map.replaceChildren();
    const r = run.field.ramp;
    shape("rect", {x:20,y:9,width:360,height:145,fill:"#285448",stroke:"#bbd1bf"});
    shape("rect", {x:X(1000*r.x0),y:9,width:100*(r.x3-r.x0),height:100*(run.field.widthM-r.innerY),fill:"#43695a"});
    shape("rect", {x:X(1000*r.x1),y:9,width:100*(r.x2-r.x1),height:100*(run.field.widthM-r.innerY),fill:"#60806c"});
    const text = (x,y,value) => shape("text",{x,y,fill:"#e6eee6","font-size":7,"font-family":"sans-serif"},value);
    text(22,167,"Red end"); text(348,167,"Blue end"); text(160,101,"FIELD FLOOR");
    text(172,55,"RAISED DECK");
    let path = "", move = true;
    for (const tick of run.ticks) {
      const p = tick[3];
      if (!p) { move = true; continue; }
      path += (move ? "M" : "L") + X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1);
      move = false;
    }
    shape("path", {d:path,stroke:"#9be2ce","stroke-width":1.5,fill:"none","stroke-linejoin":"round"});
    marker = shape("path", {d:"M7 0 L-4 -3.5 L-2 0 L-4 3.5 Z",fill:"#ffe3a3",stroke:"#173d35","stroke-width":.8});
  }
  function latestLogged(events, timeMs) {
    let first = 0, end = events.length;
    while (first < end) {
      const middle = (first + end) >>> 1;
      if (events[middle][0] <= timeMs) first = middle + 1;
      else end = middle;
    }
    return events[first - 1];
  }
  function element(tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const nameOf = role => role.charAt(0).toUpperCase() + role.slice(1).replaceAll("_"," ");
  const signed = (v, digits) => (v < 0 ? "−" : v > 0 ? "+" : "") + Math.abs(v).toFixed(digits);
  const poseText = p => p
    ? "Available · x " + (p[0]/1000).toFixed(3) + " m · y " + (p[1]/1000).toFixed(3) + " m · yaw " + signed(p[2],1) + "°"
    : "Unavailable at this tick";

  function prepareInstruments(data) {
    const body = byId("crossing-wheels").tBodies[0], grid = byId("crossing-ranges");
    body.replaceChildren(); grid.replaceChildren();
    const wheels = data.columns.wheels.map(role => {
      const row = body.insertRow(), header = element("th",nameOf(role));
      header.scope = "row"; row.dataset.wheel = role; row.append(header);
      return {target:row.insertCell(), encoder:row.insertCell()};
    });
    const ranges = data.columns.tofRoles.map(role => {
      const card = element("div"), label = element("h4",nameOf(role));
      const result = element("strong"), state = element("span"), timestamp = element("small");
      card.dataset.tof = role;
      result.dataset.range = ""; state.dataset.status = ""; timestamp.dataset.timing = "";
      card.append(label,result,state,timestamp); grid.append(card);
      return {result,state,timestamp};
    });
    const wheelTime = byId("crossing-wheel-time"), onboard = byId("crossing-onboard-pose"), offline = byId("crossing-offline-pose");
    return row => {
      const time = row[0], targets = data.wheelTargetsRps[row[5]];
      wheels.forEach(({target,encoder},i) => {
        target.textContent = signed(targets[i],3);
        encoder.textContent = signed(row[2][i],3);
      });
      wheelTime.textContent = "Control tick " + (time/1000).toFixed(3) + " s · Encoder sample age " + row[6] + " ms";
      onboard.textContent = poseText(row[4]);
      offline.textContent = poseText(row[3]);
      for (const [i,{result,state,timestamp}] of ranges.entries()) {
        const e = latestLogged(data.tofEvents[i],time);
        if (!e) {
          result.textContent = "—"; state.textContent = "No reading yet"; timestamp.textContent = "No event logged";
          continue;
        }
        const [logged, measured, code, mm] = e;
        result.textContent = code === 3 ? mm + " mm" : "—";
        state.textContent = data.columns.tofStatus[code];
        timestamp.textContent = "Age " + (time-measured) + " ms · Logged at " + (logged/1000).toFixed(3) + " s";
      }
    };
  }
  function display(index) {
    const row = run.ticks[index], p = row[3], cmd = run.commands[row[1]];
    marker.setAttribute("visibility", p ? "visible" : "hidden");
    if (p) marker.setAttribute("transform", "translate("+X(p[0])+" "+Y(p[1])+") rotate("+(-p[2])+")");
    slider.value = String(index);
    const time = (row[0]/1000).toFixed(2)+" s";
    byId("crossing-clock").textContent = time;
    slider.setAttribute("aria-valuetext",time);
    status.textContent = "Onboard pose "+(row[4] ? "available" : "unavailable")+" · "+
      (p ? "Offline x "+(p[0]/1000).toFixed(2)+" m" : "Gap in the offline track")+
      " · Forward command "+cmd[0].toFixed(2)+" m/s · Four encoders "+row[2].map(n=>n.toFixed(2)).join(" / ")+" rev/s";
    if (details.open) paintInstruments(row);
  }
  function pause() {
    cancelAnimationFrame(animation); animation = null;
    play.textContent = "Play"; play.setAttribute("aria-pressed","false");
  }
  function step(now) {
    if (startedAt === null) startedAt = now;
    const ms = elapsedAtStart + now - startedAt;
    let i = Number(slider.value);
    while (i+1 < run.ticks.length && run.ticks[i+1][0] <= ms) i++;
    if (String(i) !== slider.value) display(i);
    if (i === run.ticks.length-1) pause(); else animation = requestAnimationFrame(step);
  }
  async function select(key) {
    const token = ++generation;
    pause(); play.disabled = slider.disabled = true; details.hidden = true;
    const url = "field-replay/"+key+".json";
    byId("crossing-file").href = url;
    status.textContent = "Loading the ramp recording…";
    choices.forEach(b=>b.setAttribute("aria-pressed", String(b.dataset.crossing === key)));
    try {
      if (!cache.has(key)) {
        const response = await fetch(url);
        if (!response.ok) throw Error("Missing run");
        const data = await response.json();
        if (data.ticks.length !== data.capture.ticks || data.capture.mode !== "manual") throw Error("Incomplete run");
        cache.set(key, data);
      }
      if (token !== generation) return;
      run = cache.get(key); slider.max = String(run.ticks.length-1);
      paintInstruments = prepareInstruments(run);
      drawCourse(); display(0);
      if (!details.open) paintInstruments(run.ticks[0]);
      play.disabled = slider.disabled = false; details.hidden = false;
    } catch {
      if (token !== generation) return;
      map.replaceChildren();
      status.textContent = "This recording could not load. The full run is available from the download link below.";
    }
  }
  choices.forEach(button=>button.addEventListener("click",()=>select(button.dataset.crossing)));
  details.addEventListener("toggle",()=>{
    if (details.open && !details.hidden) paintInstruments(run.ticks[Number(slider.value)]);
  });
  slider.addEventListener("input",()=>{pause();display(Number(slider.value));});
  play.addEventListener("click",()=>{
    if (animation != null) { pause(); return; }
    if (slider.value === slider.max) display(0);
    elapsedAtStart = run.ticks[Number(slider.value)][0]; startedAt = null;
    play.textContent = "Pause"; play.setAttribute("aria-pressed","true");
    animation = requestAnimationFrame(step);
  });
  document.addEventListener("visibilitychange",()=>{if(document.hidden) pause();});
  select(choices[0].dataset.crossing);
})();
