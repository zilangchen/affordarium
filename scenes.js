/* Overview scenes: one pinned stage, and a controller that moves it to each scene's state.
 * Scene changes are states, not scrubbing: crossing into a scene starts one eased move, and every value
 * eases from wherever it is, so a fast scroll simply lands on the last state.
 */
(() => {
  "use strict";
  const body = document.body, box = document.getElementById("stage-box"), canvas = document.getElementById("stage");
  if (!box || !canvas || !globalThis.R6Stage) return;
  const query = new URLSearchParams(location.search);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)"), phone = matchMedia("(max-width: 700px)");
  const TAU = Math.PI*2, clamp = (v,a,b) => Math.max(a,Math.min(b,v));
  const $ = id => document.getElementById(id);

  // Parts a visitor can point at: which CAD nodes belong to each, and which node carries the hotspot.
  const PARTS = {
    camera:{match:/^Camera-1@/},
    range:{match:/^TOF200C-/, anchor:/^TOF200C-6@/},
    vive:{match:/^vive-/, anchor:/^vive-1@/},
    beacon:{match:/^beacon_receiver/},
    board:{match:/^(YD-ESP32-S3|ESP32_S3 GPIO)/},
    tophat:{match:/^(Tophat|tophat_)/, anchor:/^tophat_LED/},
    wheels:{match:/^motor assembly_/, anchor:/^motor assembly_left-1@.*\/75mm/},
    jaws:{match:/^(Gripper_body|Jaws-1@|MG90D|996R_Hron|Servo_rack|MG996R Servo Motor - 3D Model-3@)/, anchor:/^Jaws-1@/},
  };
  const GROUPS = {sense:["camera","range","vive","beacon"], decide:["board","tophat","camera"], act:["wheels","jaws"]};
  // Where the car waits on the field: the start of the recorded wall lap (simulation-results/course-traces.json).
  const PARK = {fx:.1315, fy:.7143, heading:-.0131};
  // Views are given relative to the car (yaw 0 looks at its back, the car faces -z) and turned into the field frame when used.
  const VIEWS = {
    hero:{yaw:3.92, pitch:.5, size:.43, at:[0,-.012,-.035]},
    delivery:{yaw:4.71, pitch:.08, size:.42, at:[0,0,-.07], shiftX:-.42},
    sense:{yaw:3.72, pitch:.46, size:.66, at:[0,.02,-.03]},
    decide:{yaw:3.95, pitch:.82, size:.66, at:[0,.02,-.03]},
    act:{yaw:4.42, pitch:.24, size:.66, at:[0,.02,-.03]},
  };
  const FIELD = {length:3.6, width:1.45};

  const stage = globalThis.R6Stage.create(canvas,{groups:PARTS, start:PARK, measure:query.has("measure")});
  function carView(view) {
    return {yaw:view.yaw+stage.values.heading-Math.PI/2, pitch:view.pitch, size:view.size,
      shiftX:(view.shiftX||0)-railRoom(), shiftY:view.shiftY||0, ...point(stage.carPoint(view.at))};
  }
  const point = p => ({tx:p[0], ty:p[1], tz:p[2]});
  // On desktop the scene rail stands at the right edge of the stage, so the car sits a little left of centre.
  const railRoom = () => phone.matches ? 0 : 84/Math.max(1,canvas.clientWidth);   // 42 px, the same shift the still has in CSS
  function fieldView() {
    const aspect = canvas.clientWidth/Math.max(1,canvas.clientHeight), margin = phone.matches ? .25 : .5;
    const size = Math.max((FIELD.length+margin)/Math.max(1,aspect), (FIELD.width+margin+.3)*Math.min(1,aspect));
    return {yaw:0, pitch:Math.PI/2, size, shiftX:0, shiftY:0, tx:FIELD.length/2, ty:0, tz:-FIELD.width/2};
  }

  // ---- the floor: an SVG laid on the ground plane, moved with the camera every frame
  const plane = $("floor-plane"), floorCar = $("floor-car");
  function syncFloor() {
    const m = stage.ground(), v = stage.values;
    plane.setAttribute("transform","matrix("+m.map(n => n.toFixed(4)).join(" ")+")");
    floorCar.setAttribute("transform",`translate(${v.fx.toFixed(4)} ${v.fy.toFixed(4)}) rotate(${(v.heading*180/Math.PI).toFixed(2)})`);
    floorCar.style.opacity = String(clamp(1.6-v.size,0,1)*clamp(1-v.explode*1.4,0,1));
  }

  // ---- scene state
  let scene = 0, group = "sense", pinned = null, live = false, turned = false;
  const openUp = $("open-up"), openUpValue = $("open-up-value");
  const explodeAmount = () => Number(openUp.value)/100;
  const spots = [...document.querySelectorAll(".hs")].map(el => ({el, part:el.dataset.part, groups:el.dataset.groups.split(" "),
    dot:el.querySelector(".hs-dot"), note:el.querySelector(".hs-note")}));
  const hotspots = $("hotspots"), sheet = $("sheet");

  const enter = {
    1() {
      stage.highlight(null).interactive(true);
      stage.to({...carView(VIEWS.hero), explode:0, jaws:0, tilt:0});
      if (!reduced.matches) stage.turn(TAU/40);
    },
    2() {
      stage.turn(0).highlight(null).interactive(false);
      stage.to({...carView(VIEWS.delivery), explode:0, jaws:0, tilt:.61});
    },
    3() {
      stage.turn(0).highlight(null).interactive(false);
      stage.to({...fieldView(), explode:0, jaws:0, tilt:0}, 1100);
    },
    4() {
      stage.turn(0).interactive(true);
      showGroup(group, true);
    },
    5() {},
  };
  function setScene(next) {
    if (next===scene) return;
    const previous = scene; scene = next;
    body.dataset.scene = String(next);
    for (const link of rail) {
      if (link.hash===sceneHash[next-1]) link.setAttribute("aria-current","true"); else link.removeAttribute("aria-current");
      link.classList.toggle("is-done", sceneHash.indexOf(link.hash)<next-1);
    }
    if (previous===4 && next!==5) release(false);
    hotspots.classList.toggle("is-on", next===4 || next===5);
    enter[next]();
  }

  // ---- scene 4: groups, hotspots, the opening slider
  function showGroup(name, force) {
    if (name===group && !force) return;
    group = name; release(false);
    for (const p of document.querySelectorAll(".ov-groups [data-group]")) p.hidden = p.dataset.group!==name;
    for (const spot of spots) spot.el.hidden = !spot.groups.includes(name);
    if (scene!==4) return;
    stage.highlight(GROUPS[name]);
    stage.to({...carView(VIEWS[name]), explode:explodeAmount(), jaws:name==="act" ? .32 : 0, tilt:0});
  }
  for (const radio of document.querySelectorAll('.ov-seg input')) radio.addEventListener("change",() => { if (radio.checked) showGroup(radio.value); });
  openUp.addEventListener("input",() => {
    const text = openUp.value+"%"; openUpValue.textContent = text; openUp.setAttribute("aria-valuetext",text);
    if (scene===4) stage.set({explode:explodeAmount()});
  });

  let coverAt = 0, settle = null;
  function placeSpots(check) {
    if (!live || (scene!==4 && scene!==5)) return;
    const width = box.clientWidth;
    for (const spot of spots) {
      if (spot.el.hidden) continue;
      const at = stage.anchor(spot.part,{occlusion:check});
      spot.el.style.transform = `translate(${at.x.toFixed(1)}px,${at.y.toFixed(1)}px)`;
      spot.el.classList.toggle("is-covered", at.covered && pinned!==spot);
      spot.el.classList.toggle("flip", at.x>width*.5);
    }
  }
  function pin(spot) {
    if (pinned===spot) { release(true); return; }
    release(false);
    pinned = spot; spot.el.classList.add("is-pinned"); spot.dot.setAttribute("aria-expanded","true");
    if (phone.matches) { sheet.innerHTML = spot.note.innerHTML; sheet.hidden = false; }
    const part = stage.group(spot.part);
    if (part) stage.to({...point(part.point), size:clamp(part.radius*12,.44,.56), shiftX:phone.matches ? 0 : .16, shiftY:phone.matches ? .18 : 0}, 600);
  }
  function release(back) {
    if (!pinned) return;
    pinned.el.classList.remove("is-pinned"); pinned.dot.setAttribute("aria-expanded","false");
    pinned = null; sheet.hidden = true;
    if (back && scene===4) stage.to(carView(VIEWS[group]), 600);
  }
  for (const spot of spots) spot.dot.addEventListener("click",() => pin(spot));
  addEventListener("keydown",e => { if (e.key==="Escape" && pinned) { const dot = pinned.dot; release(true); dot.focus({preventScroll:true}); } });
  canvas.addEventListener("stage-pick",e => {
    if (scene!==4) return;
    const hit = e.detail, spot = hit && spots.find(s => !s.el.hidden && hit.groups.includes(s.part));
    if (spot && spot!==pinned) pin(spot); else release(true);
  });
  canvas.addEventListener("stage-orbit",() => { turned = true; $("drag-hint").hidden = true; });
  canvas.addEventListener("stage-home",() => { if (scene===1) stage.to(carView(VIEWS.hero)); else if (scene===4) stage.to(carView(VIEWS[group])); });

  stage.onFrame((_, moving) => {
    syncFloor();
    const now = performance.now(), check = now-coverAt>140;
    if (check) coverAt = now;
    placeSpots(check);
    clearTimeout(settle);
    if (scene===4 || scene===5) settle = setTimeout(() => placeSpots(true),180);   // one exact check once the car is still
  });

  // ---- which scene is on stage
  const panels = [...document.querySelectorAll("[data-scene]")].filter(el => el!==body);
  const rail = [...document.querySelectorAll("#scene-rail a")], sceneHash = rail.map(a => a.hash);
  const header = document.querySelector(".project-nav");
  function measure() {
    if (header) document.documentElement.style.setProperty("--bar",header.offsetHeight+"px");
  }
  let queued = false;
  function watch() {
    queued = false;
    const bar = header ? header.offsetHeight : 0;
    const line = phone.matches ? bar+box.offsetHeight+(innerHeight-bar-box.offsetHeight)*.45 : innerHeight*.55;
    let next = 1;
    for (const panel of panels) {
      const n = Number(panel.dataset.scene);
      if (panel.getBoundingClientRect().top<=(n===5 ? innerHeight*.62 : line)) next = n;
    }
    setScene(next);
  }
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(watch); } };
  addEventListener("scroll",queue,{passive:true});
  addEventListener("resize",() => { measure(); syncFloor(); const now = scene; scene = 0; setScene(now); });
  if (header) new ResizeObserver(measure).observe(header);

  // ---- first paint: the still stands in until the mesh is drawn at the same view
  measure();
  body.classList.add("is-staged");
  stage.set({...carView(VIEWS.hero)});
  syncFloor();
  watch();
  const status = $("stage-status");
  async function start() {
    if (query.has("still-only") || navigator.connection?.saveData) return;
    const opening = scene===1 && scrollY<40;
    try {
      await stage.load(query.get("model") || canvas.dataset.model || "vehicle-v5/assembly-lite.glb");
    } catch (error) {
      status.textContent = box.dataset.unavailable || "";
      return;
    }
    live = true; hotspots.hidden = false;
    if (scene===4) stage.highlight(GROUPS[group]);
    requestAnimationFrame(() => {
      box.classList.add("is-live");
      placeSpots(true);
      if (opening && scene===1 && !reduced.matches && !query.has("calm")) {
        // The parts breathe out and settle, once per visit; then the slow turn carries on.
        stage.to({explode:.6}, 520, {delay:320, ease:"out"}).then(() => { if (scene===1) stage.to({explode:0}, 1400, {ease:"out"}); });
      }
      $("drag-hint").hidden = turned;
    });
  }
  const idle = globalThis.requestIdleCallback || (f => setTimeout(f,200));
  if (document.readyState==="complete") idle(start); else addEventListener("load",() => idle(start,{timeout:1200}));

  // ---- hooks for the review harness and the still renderer
  globalThis.__overview = {
    stage, carView, VIEWS, GROUPS,
    get live() { return live; }, get scene() { return scene; },
    showGroup,
    /* Render a named view as a square still with a clear background. */
    still(name, px=1200, pose={}) {
      Object.assign(canvas.style,{position:"fixed", inset:"auto", left:"0", top:"0", width:px+"px", height:px+"px", opacity:"1", zIndex:"99"});
      stage.turn(0).highlight(pose.highlight||null);
      stage.set({explode:0, jaws:0, tilt:0, ...carView({...VIEWS[name], shiftY:0}), shiftX:0, ...(pose.values||{})});
      return stage.snapshot("image/webp",.92);
    },
    /* Turn the car for a while and report what the browser managed. */
    bench(ms=3000) {
      return new Promise(done => {
        const begin = performance.now(), yaw = stage.values.yaw; let frames = 0, total = 0;
        const off = stage.onFrame(() => { frames++; total += stage.stats.lastDrawMs; });
        const step = now => {
          const u = (now-begin)/ms;
          if (u>=1) { off(); stage.set({yaw}); done({fps:+(frames/(ms/1000)).toFixed(1), frameMs:+(total/Math.max(1,frames)).toFixed(1), ...stage.stats}); return; }
          stage.set({yaw:yaw+u*TAU}); requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
    },
  };
})();
