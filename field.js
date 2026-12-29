"use strict";

(() => {
  const el = id => document.getElementById(id);
  // Words drawn on a canvas are no part of the page's text, so the Chinese page asks its run-time table for them here.
  const said = words => (globalThis.AFF_T && globalThis.AFF_T(words)) || words;
  const atlas = globalThis.R6FieldAtlas;
  if (!atlas) {
    const error = el("atlas-error");
    error.textContent = "The field data file is missing. Open the assembled project preview to explore these records.";
    error.hidden = false;
    return;
  }

  const layout = atlas.layout, vive = atlas.vive;
  const route = atlas.navigationReplay;
  const names = {A: "Corner A", B: "Corner B", C: "Corner C", D: "Corner D", V: "Center", H1: "Measured H1", H2: "Measured H2"};
  const channels = {front_left: "Front left", front_right: "Front right", left_front: "Left front", left_rear: "Left rear", right_front: "Right front", right_rear: "Right rear"};
  const ramp = layout.ramp;
  const features = [
    {name:"Field floor", x1:0, x2:layout.length, y1:0, y2:layout.width},
    {name:"Red-end slope", x1:ramp.x0, x2:ramp.x1, y1:ramp.innerY, y2:layout.width, elevation:[0,ramp.rise]},
    {name:"Level deck", x1:ramp.x1, x2:ramp.x2, y1:ramp.innerY, y2:layout.width, elevation:[ramp.rise,ramp.rise]},
    {name:"Blue-end slope", x1:ramp.x2, x2:ramp.x3, y1:ramp.innerY, y2:layout.width, elevation:[ramp.rise,0]},
    ...layout.baskets.map(b => ({...b, name: {"红框":"Red basket","蓝框":"Blue basket"}[b.name]})),
    ...layout.starts.map((box, i) => ({...box, name: i ? "Blue starting box" : "Red starting box", note: "Measured to the inside edge of 26 mm tape."})),
    {name:"Rail", x1:ramp.x0, x2:ramp.x3, y1:layout.rail.y1, y2:layout.rail.y2, note:"The bar stands about 90 mm high with 75 mm clear beneath it. Four posts beside the baskets were measured."},
    ...[0,layout.length].map((x, i) => ({name:i ? "Blue low basket" : "Red low basket", x1:x, x2:x, ...layout.lowGoal, note:"128 mm opening in the end wall. Its center is known to within 5 mm."}))
  ];
  let selected = vive.poses.find(pose => pose.point === "V" && pose.yawDeg === 270) || vive.poses[0];
  let mapHits = [], featureHits = [], trace = null, rows = [], cursor = 0, plot = null, animation = null;

  function options(select, choices) {
    select.replaceChildren(...choices.map(([value, label]) => new Option(label, value)));
  }

  function enableRouteReplay() {
    const slider = el("route-cursor"), play = el("route-play"), marker = el("route-body");
    const last = route.length - 1;
    const interval = route[1][0] - route[0][0];
    let animationId = null;

    function show(index) {
      const [ms, x, y] = route[index];
      slider.value = index;
      marker.setAttribute("cx", x);
      marker.setAttribute("cy", y);
      const time = (ms / 1000).toFixed(2) + " s";
      el("route-time").textContent = time;
      slider.setAttribute("aria-valuetext", time);
    }
    function pause() {
      cancelAnimationFrame(animationId);
      animationId = null;
      play.textContent = "Play route";
    }
    play.addEventListener("click", () => {
      if (animationId !== null) { pause(); return; }
      if (Number(slider.value) === last) show(0);
      const start = performance.now() - route[Number(slider.value)][0];
      play.textContent = "Pause route";
      function tick(now) {
        const index = Math.min(last, Math.max(0, Math.floor((now - start) / interval)));
        show(index);
        if (index === last) pause();
        else animationId = requestAnimationFrame(tick);
      }
      animationId = requestAnimationFrame(tick);
    });
    slider.addEventListener("input", () => { pause(); show(Number(slider.value)); });
    slider.max = last;
    show(0);
    el("route-controls").hidden = false;
  }

  function readings(list, pairs) {
    const entries = pairs.map(([name, value]) => {
      const line = document.createElement("div"), key = document.createElement("dt"), val = document.createElement("dd");
      key.textContent = name;
      val.textContent = value;
      line.append(key, val);
      return line;
    });
    list.replaceChildren(...entries);
  }

  function surface(canvas) {
    const {width, height} = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.font = '12px "Instrument Sans", Arial, sans-serif';
    return {ctx, width, height};
  }

  function line(ctx, x1, y1, x2, y2, color, thickness = 1) {
    ctx.strokeStyle = color;
    ctx.lineWidth = thickness;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  function marker(ctx, x, y, color, size, diamond = false) {
    ctx.fillStyle = color;
    ctx.beginPath();
    if (diamond) {
      ctx.moveTo(x, y - size);
      ctx.lineTo(x + size, y);
      ctx.lineTo(x, y + size);
      ctx.lineTo(x - size, y);
      ctx.closePath();
    } else {
      ctx.arc(x, y, size, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  function mapCenter(position, fullLength, span) {
    if (span >= fullLength) return fullLength / 2;
    return Math.max(span / 2, Math.min(fullLength - span / 2, position));
  }

  function drawMap() {
    const {ctx, width, height} = surface(el("floor-map"));
    const zoom = Number(el("map-zoom").value);
    const padding = width < 420 ? 20 : 33;
    const scale = Math.min((width - 2 * padding) / layout.length, (height - 2 * padding) / layout.width) * zoom;
    const cx = mapCenter(selected.x, layout.length, (width - 2 * padding) / scale);
    const cy = mapCenter(selected.y, layout.width, (height - 2 * padding) / scale);
    const X = x => width / 2 + (x - cx) * scale;
    const Y = y => height / 2 - (y - cy) * scale;
    function box(x1, y1, x2, y2, color) {
      ctx.fillStyle = color;
      ctx.fillRect(X(x1), Y(y2), (x2 - x1) * scale, (y2 - y1) * scale);
    }
    box(0, 0, layout.length, layout.width, "#f4f5f7");
    ctx.save();
    ctx.beginPath();
    ctx.rect(X(0), Y(layout.width), layout.length * scale, layout.width * scale);
    ctx.clip();
    for (let x = .5; x < layout.length; x += .5) line(ctx, X(x), Y(0), X(x), Y(layout.width), "#d8dce4");
    for (let y = .5; y < layout.width; y += .5) line(ctx, X(0), Y(y), X(layout.length), Y(y), "#d8dce4");
    box(ramp.x0, ramp.innerY, ramp.x3, layout.width, "#cdd5e6");
    box(ramp.x1, ramp.innerY, ramp.x2, layout.width, "#a6b3ce");
    for (const basket of layout.baskets) box(basket.x1, basket.y1, basket.x2, basket.y2, basket.color);
    ctx.fillStyle = "#2d3c5c";
    ctx.textAlign = "center";
    ctx.fillText(said("Deck"), X((ramp.x1 + ramp.x2) / 2), Y((ramp.innerY + layout.width) / 2) + 3);
    featureHits = features.map(f => ({left:X(f.x1), top:Y(f.y2), right:X(f.x2), bottom:Y(f.y1)}));
    const featureIndex = Number(el("field-feature").value);
    if (featureIndex > 0) {
      const ext = featureHits[featureIndex];
      ctx.strokeStyle = "#2a3856";
      ctx.lineWidth = 2;
      ctx.setLineDash([4,3]);
      ctx.strokeRect(ext.left,ext.top,Math.max(3,ext.right-ext.left),ext.bottom-ext.top);
      ctx.setLineDash([]);
    }
    ctx.restore();
    ctx.strokeStyle = "#697387";
    ctx.strokeRect(X(0), Y(layout.width), layout.length * scale, layout.width * scale);
    if (el("photo-layout").checked) {
      ctx.save();
      ctx.setLineDash([6,4]);
      ctx.strokeStyle = "#8b2323";
      ctx.lineWidth = 1.6;
      for (const zone of layout.starts) {
        ctx.strokeRect(X(zone.x1), Y(zone.y2), (zone.x2-zone.x1)*scale, (zone.y2-zone.y1)*scale);
      }
      for (const x of [0,layout.length]) line(ctx,X(x),Y(layout.lowGoal.y1),X(x),Y(layout.lowGoal.y2),"#b41717",5);
      line(ctx,X(ramp.x0),Y(layout.rail.y2),X(ramp.x3),Y(layout.rail.y2),"#663d3d",2);
      for (const post of layout.rail.posts) box(post.x1,layout.rail.y1,post.x2,layout.rail.y2,"#433728");
      ctx.restore();
    }
    mapHits = vive.poses.map(pose => ({pose, x: X(pose.x), y: Y(pose.y)}));
    const labeled = new Set();
    for (const {pose, x, y} of mapHits) {
      marker(ctx, x, y, pose.validation ? "#b51212" : "#214b72", pose.validation ? 4.5 : 3.4, pose.validation);
      if (!labeled.has(pose.point)) {
        labeled.add(pose.point);
        ctx.textAlign = pose.x > layout.length / 2 ? "right" : "left";
        ctx.fillStyle = "#1d2c4e";
        ctx.fillText(pose.point, x + (ctx.textAlign === "right" ? -7 : 7), y + (pose.y > layout.width / 2 ? 13 : -8));
      }
    }
    const x = X(selected.x), y = Y(selected.y), heading = selected.yawDeg * Math.PI / 180;
    const body = vive.body;
    ctx.save();
    ctx.translate(x,y);
    ctx.rotate(-heading);
    ctx.strokeStyle = "#5f6c87"; ctx.lineWidth = 1;
    ctx.strokeRect(-body.rearM*scale,-body.leftM*scale,(body.frontM+body.rearM)*scale,(body.leftM+body.rightM)*scale);
    ctx.restore();
    line(ctx, x, y, x + 16 * Math.cos(heading), y - 16 * Math.sin(heading), "#1b2c4f", 2);
    ctx.strokeStyle = "#1c2d54";
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.stroke();
    for (const estimate of selected.estimates) marker(ctx, X(estimate.x), Y(estimate.y), "#002982", 3);
    if (zoom === 1) {
      ctx.fillStyle = "#36476a";
      ctx.textAlign = "left"; ctx.fillText(said("0 m · red end"), X(0), Y(0) + 16);
      ctx.textAlign = "right"; ctx.fillText(said(layout.length.toFixed(2) + " m · blue end"), X(layout.length), Y(0) + 16);
    }
  }

  function drawProfile() {
    const {ctx, width, height} = surface(el("ramp-profile"));
    const r = layout.ramp, left = 36, right = width - 15, base = height - 29, top = 34;
    const X = x => left + x / layout.length * (right - left);
    const points = [[0,base],[r.x0,base],[r.x1,top],[r.x2,top],[r.x3,base],[layout.length,base]];
    ctx.beginPath();
    for (const [i,[x,y]] of points.entries()) {
      if (i === 0) ctx.moveTo(X(x), y); else ctx.lineTo(X(x), y);
    }
    ctx.closePath();
    ctx.fillStyle = "#bfc9df"; ctx.fill();
    ctx.strokeStyle = "#344a7a"; ctx.lineWidth = 2; ctx.stroke();
    line(ctx, left, base, right, base, "#7c828f");
    ctx.fillStyle = "#404e6c"; ctx.textAlign = "center";
    for (const x of [r.x0,r.x1,r.x2,r.x3]) ctx.fillText(x.toFixed(3).replace(/0+$/, "").replace(/\.$/, "") + " m", X(x), base + 18);
    ctx.fillText(said("Deck +" + r.rise.toFixed(2) + " m"), X((r.x1+r.x2)/2), top - 8);
  }

  function selectPose(pose) {
    selected = pose;
    el("station").value = pose.point;
    options(el("heading"), vive.poses.filter(p => p.point === pose.point).map(p => [p.yawDeg, p.yawDeg + "°"]));
    el("heading").value = pose.yawDeg;
    el("pose-name").textContent = names[pose.point] + ", " + pose.yawDeg + "°";
    el("pose-kind").textContent = (pose.validation ? "Independent held-out pose" : "Fit pose") + " · " + pose.samples + " frames";
    const cm = value => (value * 100).toFixed(2) + " cm";
    readings(el("pose-readings"), [
      ["Reference x, y", pose.x.toFixed(3) + ", " + pose.y.toFixed(3) + " m"],
      ["Maximum body-center error", cm(pose.bodyPositionMaxM)], ["Maximum receiver error", cm(pose.receiverMaxM)],
      ["Maximum heading error", pose.yawMaxDeg.toFixed(2) + "°"]
    ]);
    const body = el("exposure-readings");
    body.replaceChildren();
    for (const [i, est] of pose.estimates.entries()) {
      const row = body.insertRow();
      for (const value of [i+1, est.x.toFixed(4), est.y.toFixed(4), est.yaw.toFixed(2) + "°"]) {
        row.insertCell().textContent = value;
      }
    }
    drawMap();
  }

  function showFeature() {
    const f = features[Number(el("field-feature").value)];
    let description = f.name + " spans " + (f.x2-f.x1).toFixed(3) + " × " + (f.y2-f.y1).toFixed(3) +
      " m. Coordinates run from x = " + f.x1.toFixed(3) + " to " + f.x2.toFixed(3) +
      " m and y = " + f.y1.toFixed(3) + " to " + f.y2.toFixed(3) + " m.";
    if (f.elevation) description += " Elevation along +x runs from " + f.elevation[0].toFixed(2) + " to " + f.elevation[1].toFixed(2) + " m.";
    if (f.note) description += " " + f.note;
    el("feature-detail").textContent = description;
    drawMap();
  }

  function condition(label) {
    if (label === "farther") return "Board farther away";
    if (label === "removed") return "Board removed";
    return label + " mm board";
  }

  function setRole() {
    const role = el("range-role").value;
    trace = atlas.range[role];
    options(el("range-window"), [["all", "Full recording"], ...trace.windows.map((w, i) => [i,condition(w[2])])]);
    el("range-name").textContent = channels[role] + " observation";
    el("capture-summary").textContent = trace.rows.length + " distinct sensor sequences appear in this channel’s " + trace.snapshots + " controller snapshots.";
    const link = el("capture-download");
    if (link.href.startsWith("blob:")) URL.revokeObjectURL(link.href);
    link.href = URL.createObjectURL(new Blob([JSON.stringify({role, ...trace})], {type:"application/json"}));
    link.download = "tof-" + role + ".json";
    resetWindow();
  }

  function stop() {
    if (animation !== null) cancelAnimationFrame(animation);
    animation = null;
    el("range-play").textContent = "Play trace";
  }

  function resetWindow() {
    stop();
    const choice = el("range-window").value;
    const window = choice === "all" ? null : trace.windows[Number(choice)];
    rows = window ? trace.rows.filter(r => r.t >= window[0] * 1000 && r.t < window[1] * 1000) : trace.rows;
    cursor = 0;
    el("range-cursor").max = Math.max(0, rows.length - 1);
    el("range-play").disabled = rows.length < 2;
    updateTrace();
  }

  function drawPlot() {
    const {ctx, width, height} = surface(el("range-plot"));
    if (!rows.length) { ctx.fillText(said("No recorded sensor samples in this interval."), 15, 35); return; }
    const distance = el("range-metric").value === "distance";
    const keys = distance ? ["mm","raw"] : ["signal","ambient"];
    const start = rows[0].t, end = rows[rows.length-1].t;
    const limit = Math.max(1, ...rows.filter(r => r.valid).flatMap(r => keys.map(k => r[k] || 0)));
    const unit = distance ? 100 : (limit > 4000 ? 1000 : 250);
    const topValue = Math.ceil(limit / unit) * unit;
    const left = 45, right = width - 11, top = 27, bottom = height - 34;
    const X = t => left + (t - start) / Math.max(1, end - start) * (right - left);
    const Y = v => bottom - v / topValue * (bottom - top);
    plot = {left, right, start, end};
    for (const [a,b] of trace.windows) {
      const low = Math.max(a*1000,start), high = Math.min(b*1000,end);
      if (high <= low) continue;
      ctx.fillStyle = "#edeef2"; ctx.fillRect(X(low), top, X(high)-X(low), bottom-top);
    }
    ctx.fillStyle = "#38496e";
    ctx.textAlign = "right";
    for (let i=0; i<=4; i++) {
      const v = topValue * i / 4;
      line(ctx,left,Y(v),right,Y(v),"#d7dce6");
      ctx.fillText(String(Math.round(v)), left-5, Y(v)+4);
    }
    ctx.textAlign = "left"; ctx.fillText(said(distance ? "Distance (mm)" : "Rate (kcps)"), left, top-9);
    const ticks = width < 420 ? 3 : 5;
    for (let i=0; i<=ticks; i++) {
      const t = start + (end-start)*i/ticks;
      ctx.textAlign = i===0 ? "left" : i===ticks ? "right" : "center";
      const seconds = t / 1000;
      ctx.fillText(seconds.toFixed(seconds < 0 && seconds > -0.1 ? 2 : 1) + " s", X(t), bottom+20);
    }
    for (const [index,key] of keys.entries()) {
      const color = index === 0 ? "#002c8a" : "#b31616";
      let previous = null;
      for (const r of rows) {
        if (!r.valid || r.status !== "Valid" || !Number.isFinite(r[key])) {
          previous = null;
          if (index===0) {
            line(ctx,X(r.t)-2,bottom-4,X(r.t)+2,bottom,"#6b3b51");
            line(ctx,X(r.t)-2,bottom,X(r.t)+2,bottom-4,"#6b3b51");
          }
          continue;
        }
        if (previous && r.seq === previous.seq+1) line(ctx, X(previous.t),Y(previous[key]),X(r.t),Y(r[key]),color,1.15);
        marker(ctx,X(r.t),Y(r[key]),color,1.15);
        previous = r;
      }
    }
    const r = rows[cursor];
    ctx.setLineDash([4,3]); line(ctx,X(r.t),top,X(r.t),bottom,"#1d2c4d",1.5); ctx.setLineDash([]);
    if (r.valid) marker(ctx,X(r.t),Y(r[keys[0]]),"#001d5c",3.5);
  }

  function updateTrace() {
    el("range-cursor").value = cursor;
    const distance = el("range-metric").value === "distance";
    el("first-series").textContent = distance ? "Corrected distance" : "Return signal";
    el("second-series").textContent = distance ? "Raw range" : "Ambient light";
    if (rows.length) {
      const r = rows[cursor];
      el("sample-time").textContent = (r.t/1000).toFixed(2) + " s";
      const window = trace.windows.find(w => r.t >= 1000*w[0] && r.t < 1000*w[1]);
      const unit = (v, suffix) => Number.isFinite(v) ? v + " " + suffix : "Unavailable";
      readings(el("range-readings"), [
        ["Sensor sequence", r.seq], ["Original sensor status", r.status + " · device " + r.deviceStatus],
        ["Raw / corrected distance", r.valid ? r.raw + " / " + r.mm + " mm" : "Invalid range"],
        ["Return / ambient", unit(r.signal,"kcps") + " / " + unit(r.ambient,"kcps")],
        ["Age at first snapshot", unit(r.age,"ms")], ["Annotated interval", window ? condition(window[2]) : "Between annotations"]
      ]);
    } else {
      readings(el("range-readings"), []); el("sample-time").textContent = "No sample";
    }
    drawPlot();
  }

  function togglePlay() {
    if (animation !== null) { stop(); return; }
    if (cursor === rows.length-1) cursor = 0;
    const start = performance.now(), recordStart = rows[cursor].t;
    el("range-play").textContent = "Pause trace";
    function frame(now) {
      const elapsed = recordStart + (now - start);
      const before = cursor;
      while (cursor+1 < rows.length && rows[cursor+1].t <= elapsed) cursor++;
      if (cursor !== before) updateTrace();
      if (cursor === rows.length-1) { stop(); return; }
      animation = requestAnimationFrame(frame);
    }
    updateTrace();
    animation = requestAnimationFrame(frame);
  }

  const points = [...new Set(vive.poses.map(p=>p.point))];
  options(el("station"), points.map(point => [point,names[point]]));
  options(el("field-feature"), features.map((f,i) => [i,f.name]));
  el("field-feature").addEventListener("change", showFeature);
  el("station").addEventListener("change", () => selectPose(vive.poses.find(p=>p.point===el("station").value)));
  el("heading").addEventListener("change", () => selectPose(vive.poses.find(p=>p.point===el("station").value && p.yawDeg===Number(el("heading").value))));
  el("map-zoom").addEventListener("change", drawMap);
  el("photo-layout").addEventListener("change", event => {
    el("photo-layout-note").hidden = !event.target.checked;
    drawMap();
  });
  el("floor-map").addEventListener("click", event => {
    const rect=event.currentTarget.getBoundingClientRect(), x=event.clientX-rect.left, y=event.clientY-rect.top;
    let nearest = null, distance = 24;
    for (const hit of mapHits) {
      const d=Math.hypot(x-hit.x,y-hit.y);
      if (d<distance) { nearest=hit.pose; distance=d; }
    }
    if (nearest) { selectPose(nearest); return; }
    for (let i=featureHits.length-1; i>=0; i--) {
      const f = featureHits[i];
      if (x>=f.left && x<=f.right && y>=f.top && y<=f.bottom) {
        el("field-feature").value = i;
        showFeature();
        return;
      }
    }
  });
  el("profile-note").textContent = layout.length.toFixed(2) + " × " + layout.width.toFixed(2) + " m measured floor. This section follows the ramp strip from y = " + layout.ramp.innerY.toFixed(2) + " m to the side wall. The vertical scale is enlarged.";
  const metrics = vive.metrics;
  el("survey-total").textContent = metrics.fitSamples + " fitting frames and " + metrics.validationSamples + " held-out frames. The largest held-out position error was " + (metrics.validationPositionMaxM*100).toFixed(2) + " cm. The largest held-out heading error was " + metrics.validationYawMaxDeg.toFixed(2) + "°.";
  selectPose(selected);
  showFeature();
  options(el("range-role"), Object.entries(channels));
  el("range-role").addEventListener("change", setRole);
  el("range-window").addEventListener("change", resetWindow);
  el("range-metric").addEventListener("change", updateTrace);
  el("range-cursor").addEventListener("input", () => { stop(); cursor=Number(el("range-cursor").value); updateTrace(); });
  el("range-play").addEventListener("click", togglePlay);
  el("range-plot").addEventListener("click", event => {
    if (!plot || !rows.length) return;
    stop();
    const x = event.clientX-event.currentTarget.getBoundingClientRect().left;
    const t = plot.start+(x-plot.left)/(plot.right-plot.left)*(plot.end-plot.start);
    cursor = rows.reduce((best,r,i) => Math.abs(r.t-t)<Math.abs(rows[best].t-t) ? i : best,0);
    updateTrace();
  });
  setRole();
  drawProfile();
  enableRouteReplay();
  function redrawCharts() {
    drawMap();
    drawProfile();
    drawPlot();
  }
  const observer = new ResizeObserver(redrawCharts);
  for (const id of ["floor-map","ramp-profile","range-plot"]) observer.observe(el(id));
  // Canvas text keeps the font used at draw time, including the browser's initial fallback.
  document.fonts.ready.then(redrawCharts);
  // The Chinese table loads after this script; draw once more when it is there.
  if (document.documentElement.lang.startsWith("zh")) addEventListener("load", redrawCharts, {once:true});
})();
