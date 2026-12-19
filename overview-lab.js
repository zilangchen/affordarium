/* Overview lab: two technical tests on one sticky stage.
 * A: hotspots that stay on named parts while the car turns; choose one and the camera goes there.
 * B: scroll position sets the camera, the exploded view, the jaws and the gripper tilt.
 */
(() => {
  "use strict";
  const query = new URLSearchParams(location.search);
  const box = document.getElementById("stage-box"), canvas = document.getElementById("stage");
  const track = document.getElementById("track"), layer = document.getElementById("hotspots");
  const card = document.getElementById("part-card"), progress = document.getElementById("stage-progress"), hud = document.getElementById("hud");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)"), narrow = matchMedia("(max-width: 820px)");
  const HOME = globalThis.R6Stage.HOME;

  // Placeholder copy from the existing pages; Design supplies the real set.
  const parts = [
    {id:"gripper", label:"Gripper", text:"Two jaws close on a cube, and a third servo lifts it off the floor.", link:["fabrication.html#gripper","Design and fabrication"],
      match:/^(Gripper_body|Jaws-1@|MG90D|Servo_rack)/, anchor:/^Jaws-1@/, view:{yaw:2.62, pitch:.5}},
    {id:"camera", label:"Gripper camera", text:"A camera between the jaws runs Sophie V3, our 502 kB cube detector, on its own board.", link:["vision.html","Machine vision"],
      match:/^Camera-1@/, view:{yaw:2.9, pitch:.36}, fill:.2},
    {id:"wheels", label:"Mecanum wheels", text:"Four mecanum wheels let R6 slide sideways without turning.", link:["electronics.html#drive","Electronics and control"],
      match:/^motor assembly_/, anchor:/^motor assembly_right-1@.*\/75mm/, view:{yaw:1.82, pitch:.2}, fill:.3},
    {id:"range", label:"Six range sensors", text:"Six laser range sensors measure clearances to walls and obstacles: two forward, four to the sides.", link:["electronics.html","Electronics and control"],
      match:/^(TOF200C|tof_base|镜向tof_base)/, anchor:/^TOF200C-5@/, view:{yaw:2.0, pitch:.22}, fill:.12},
    {id:"vive", label:"Vive receivers", text:"Two Vive receivers we soldered find the car's position on the field.", link:["field.html","Navigation system"],
      match:/^vive-/, anchor:/^vive-2@/, view:{yaw:2.36, pitch:.8}, fill:.22},
    {id:"beacon", label:"Beacon receiver", text:"Our infrared receiver distinguishes 25 Hz from 662 Hz, so R6 knows which basket is live.", link:["electronics.html#beacon","Electronics and control"],
      match:/^beacon_receiver/, view:{yaw:3.55, pitch:.8}, fill:.22},
    {id:"tophat", label:"Top Hat", text:"The course's link to the referee, with its LED ring on top.", link:["electronics.html","Electronics and control"],
      match:/^(tophat_LED|tophat_base|Tophat)/, anchor:/^tophat_LED/, view:{yaw:2.36, pitch:.85}, fill:.3},
    {id:"brain", label:"Main board", text:"An ESP32-S3 runs the car: it reads the sensors, drives the motors and decides where to go.", link:["electronics.html","Electronics and control"],
      match:/^(YD-ESP32-S3|ESP32_S3 GPIO)/, view:{yaw:2.36, pitch:.62}, fill:.3},
  ];
  const groups = Object.fromEntries(parts.map(p => [p.id,{match:p.match, anchor:p.anchor}]));
  const stage = globalThis.R6Stage.create(canvas,{groups, measure:query.has("measure"), maxPixelRatio:query.has("poster") ? 1 : 2});

  // Scenes: where the camera and the car should be when each text panel is centred.
  const layout = () => narrow.matches ? {shiftX:0, shiftY:.06, scale:.82} : {shiftX:.3, shiftY:0, scale:1};
  const scenes = [
    {yaw:HOME.yaw, pitch:HOME.pitch, zoom:HOME.zoom, explode:0, jaws:0, tilt:0},
    {yaw:1.57, pitch:.1, zoom:1.45, explode:0, jaws:0, tilt:0},
    {yaw:2.75, pitch:.3, zoom:1.55, explode:0, jaws:.5, tilt:-.44},
    {yaw:2.2, pitch:.22, zoom:1.55, explode:0, jaws:0, tilt:.62},
    {yaw:3.3, pitch:.5, zoom:.92, explode:1, jaws:0, tilt:0},
    {yaw:HOME.yaw+2*Math.PI, pitch:HOME.pitch, zoom:HOME.zoom, explode:0, jaws:0, tilt:0},
  ];
  const KEYS = ["yaw","pitch","zoom","explode","jaws","tilt","shiftX","shiftY"];
  const smooth = u => u*u*(3-2*u);
  function goalAt(p) {
    const i = Math.min(scenes.length-2,Math.floor(p)), f = Math.min(1,p-i);
    // Hold each scene for the middle of its panel, move in between. Reduced motion cuts from scene to scene.
    const u = reduced.matches ? (f<.5?0:1) : smooth(Math.max(0,Math.min(1,(f-.22)/.56)));
    const a = scenes[i], b = scenes[i+1], l = layout(), goal = {};
    for (const key of ["yaw","pitch","zoom","explode","jaws","tilt"]) goal[key] = a[key]+(b[key]-a[key])*u;
    goal.zoom *= l.scale; goal.shiftX = l.shiftX; goal.shiftY = l.shiftY;
    return goal;
  }
  function scrollProgress() {
    const rect = track.getBoundingClientRect(), panel = box.offsetHeight;
    return Math.max(0,Math.min(scenes.length-1,-rect.top/panel));
  }

  let focused = null, free = false, ticking = null, lastTick = 0, current = null;
  function drive(now) {
    ticking = null;
    if (!stage.ready || focused) return;
    const p = scrollProgress(), goal = goalAt(p);
    layer.dataset.off = String(p>.12);
    if (p<.02 && free) return;                       // the visitor is turning the car on the first screen
    if (free) {                                      // hand back: come round the short way from wherever they left it
      free = false;
      const turn = Math.round((stage.view.yaw-goal.yaw)/(2*Math.PI));
      stage.view.yaw -= turn*2*Math.PI;
    }
    if (!current) current = {...goal};
    const dt = Math.min(64,now-lastTick||16), k = reduced.matches ? 1 : 1-Math.exp(-dt/110);
    let moving = false;
    for (const key of KEYS) {
      const from = key in stage.pose ? stage.pose[key] : stage.view[key];
      const next = from+(goal[key]-from)*k;
      current[key] = Math.abs(goal[key]-next)<1e-4 ? goal[key] : next;
      if (current[key]!==goal[key]) moving = true;
    }
    stage.set(current);
    lastTick = now;
    if (moving) ticking = requestAnimationFrame(drive);
  }
  const kick = () => { if (!ticking) { lastTick = performance.now(); ticking = requestAnimationFrame(drive); } };
  addEventListener("scroll",() => { if (focused && scrollProgress()>.12) unfocus(false); kick(); },{passive:true});
  addEventListener("resize",kick);
  canvas.addEventListener("stage-orbit",() => { if (!focused && scrollProgress()<.02) free = true; });

  // Hotspots: one button per part, moved to its anchor after every frame.
  const buttons = new Map();
  for (const part of parts) {
    const button = document.createElement("button");
    button.type = "button"; button.className = "hotspot"; button.setAttribute("aria-pressed","false");
    button.innerHTML = "<i></i><span></span>"; button.lastChild.textContent = part.label; button.setAttribute("aria-label",part.label);
    button.addEventListener("click",() => focus(part.id));
    layer.appendChild(button); buttons.set(part.id,button);
  }
  let occlusionAt = 0, settle = null;
  function place(checkCover) {
    for (const part of parts) {
      const at = stage.anchor(part.id,{occlusion:checkCover}), button = buttons.get(part.id);
      button.style.transform = `translate(${at.x.toFixed(1)}px,${at.y.toFixed(1)}px)`;
      button.dataset.covered = String(at.covered); button.dataset.off = String(at.off);
    }
  }
  stage.onFrame(() => {
    const now = performance.now(), check = now-occlusionAt>120;
    if (check) occlusionAt = now;
    place(check);
    clearTimeout(settle); settle = setTimeout(() => place(true),160);   // a last exact check once the car is still
    meter(now);
  });

  function focus(id) {
    const part = parts.find(p => p.id===id); if (!part) return;
    focused = id;
    for (const [name,button] of buttons) button.setAttribute("aria-pressed",String(name===id));
    layer.dataset.labels = "false";
    document.getElementById("part-kicker").textContent = "Part "+(parts.indexOf(part)+1)+" of "+parts.length;
    document.getElementById("part-title").textContent = part.label;
    document.getElementById("part-text").textContent = part.text;
    const link = document.getElementById("part-link"); link.href = part.link[0]; link.textContent = part.link[1]+" →";
    card.hidden = false;
    stage.focus(id,{...part.view, fill:(part.fill||.36)*(narrow.matches?.8:1),
      shiftX:narrow.matches?0:-.12, shiftY:narrow.matches?.22:0}).then(() => place(true));
  }
  function unfocus(returnFocus=true) {
    if (!focused) return;
    const button = buttons.get(focused);
    focused = null; card.hidden = true;
    for (const b of buttons.values()) b.setAttribute("aria-pressed","false");
    const goal = goalAt(scrollProgress());
    stage.highlight(null);
    stage.to({...goal, target:null},650).then(() => { current = null; kick(); });
    if (returnFocus) button.focus({preventScroll:true});
  }
  document.getElementById("part-close").addEventListener("click",() => unfocus());
  addEventListener("keydown",e => {
    if (!focused) return;
    if (e.key==="Escape") unfocus();
    else if (e.key==="ArrowRight" || e.key==="ArrowLeft") {
      if (document.activeElement===canvas) return;
      const i = parts.findIndex(p => p.id===focused), next = parts[(i+(e.key==="ArrowRight"?1:-1)+parts.length)%parts.length];
      focus(next.id); buttons.get(next.id).focus({preventScroll:true});
    }
  });
  canvas.addEventListener("stage-pick",e => {
    const group = e.detail?.group;
    if (group && group!==focused) focus(group); else if (focused && !group) unfocus(false);
  });

  // Frame meter for the report: frames per second while something moves, and time per frame.
  const times = [];
  function meter(now) {
    times.push(now); while (times.length && now-times[0]>1000) times.shift();
    const s = stage.stats, moving = times.length>3;
    hud.textContent = `${moving ? times.length+" fps" : "idle"} · frame ${s.lastDrawMs.toFixed(1)} ms${query.has("measure")?" (finished)":""}\n`+
      `${(s.bytes/1e6).toFixed(1)} MB · ${(s.triangles/1000).toFixed(0)}k tris · ${s.drawCalls} draws\nfetch ${s.fetchMs.toFixed(0)} ms · build ${s.parseMs.toFixed(0)} ms`;
  }
  if (!query.has("hud") && !query.has("measure")) hud.hidden = true;

  // Poster first, mesh second: the poster is a still of this same view, so the canvas can fade in over it without a jump.
  function posterLayout() {
    const goal = goalAt(scrollProgress());
    box.style.setProperty("--shift-x",goal.shiftX); box.style.setProperty("--shift-y",goal.shiftY);
    box.style.setProperty("--poster-scale",goal.zoom/HOME.zoom);
  }
  posterLayout(); addEventListener("resize",posterLayout);
  const url = query.get("model") || "vehicle-v5/assembly-lite.glb";
  const started = performance.now();
  stage.load(url,f => { progress.textContent = "Loading 3D · "+Math.round(f*100)+"%"; }).then(() => {
    progress.textContent = "";
    current = goalAt(scrollProgress()); stage.set(current);
    requestAnimationFrame(() => { box.classList.add("is-live"); place(true); });
    globalThis.__lab.liveMs = performance.now()-started;
  }).catch(error => { progress.textContent = error.message; });

  // Hooks for the review harness.
  globalThis.__lab = {stage, parts, focus, unfocus,
    // Turn the car for a while and report what the browser managed.
    spin(ms=3000) {
      return new Promise(done => {
        const begin = performance.now(), yaw = stage.view.yaw; let frames = 0, draw = 0;
        const off = stage.onFrame(() => { frames++; draw += stage.stats.lastDrawMs; });
        const step = now => {
          const u = (now-begin)/ms;
          if (u>=1) { off(); stage.set({yaw}); done({fps:+(frames/(ms/1000)).toFixed(1), frameMs:+(draw/Math.max(1,frames)).toFixed(1), frames}); return; }
          free = true; stage.set({yaw:yaw+u*2*Math.PI}); requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
    },
    poster(size=1400) {
      document.documentElement.classList.add("poster-mode");
      Object.assign(canvas.style,{position:"fixed",inset:"auto",left:"0",top:"0",width:size+"px",height:size+"px",zIndex:"99",opacity:"1"});
      stage.highlight(null); stage.set({...HOME, explode:0, jaws:0, tilt:0, target:null});
      return stage.snapshot("image/webp",.92);
    }};
})();
