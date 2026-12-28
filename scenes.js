/* Overview scenes: one pinned stage, and a controller that moves it to each scene's state.
 * Seven scenes (R6, Task, Mechanical, Electrical, Algorithms, Ability, Sections); four of them hold views of their
 * own, chosen with a switch. What stands on the stage is a "mode": hero, task, gripper, wheels, decks, electrical, see,
 * locate, decide or ability. Changes are states, not scrubbing: a change starts one eased move, and every value
 * eases from wherever it is, so a fast scroll simply lands on the last state.
 */
(() => {
  "use strict";
  // Blocks that left this page keep their old addresses: the link is sent on to where the block lives now.
  const moved = {"#decision":"field", "#latest":"development", "#qa":"robot"}[location.hash];
  if (moved) { location.replace(moved+(/\.zh\.html$/.test(location.pathname) ? ".zh.html" : ".html")+location.search+location.hash); return; }
  const body = document.body, box = document.getElementById("stage-box"), canvas = document.getElementById("stage");
  if (!box || !canvas || !globalThis.R6Stage) return;
  const query = new URLSearchParams(location.search);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  /* The phone frame: a narrow or upright screen (stage on top), or a short screen on its side (stage on the right).
     Both use the small stage layouts. The same conditions are in scenes.css. */
  const phone = matchMedia("(max-width: 700px), (max-width: 1000px) and (orientation: portrait), (max-height: 500px) and (orientation: landscape)");
  const TAU = Math.PI*2, clamp = (v,a,b) => Math.max(a,Math.min(b,v));
  const $ = id => document.getElementById(id);
  const saver = () => !!navigator.connection?.saveData;

  // Parts a visitor can point at: which CAD nodes belong to each, and which node carries the hotspot.
  const PARTS = {
    camera:{match:/^Camera-1@/},
    range:{match:/^TOF200C-/, anchor:/^TOF200C-5@/},
    vive:{match:/^vive-/, anchor:/^vive-1@/, offset:[-.012,.003,0]},                                   // on the receiver's face, clear of the post beside it
    beacon:{match:/^beacon_receiver/, anchor:/\/phototransistor$/, offset:[-.0096,.0066,.005]},            // on the legs of the phototransistor at the board's front corner, so its black body shows ahead of the ring (drawn large: vehicle-v5/beacon_part.py)
    board:{match:/^(YD-ESP32-S3|ESP32_S3 GPIO)/, anchor:/^YD-ESP32-S3/, offset:[0,.006,.0155]},        // on top of the ESP32 module itself, which the scene's view shows in the clear
    wheels:{match:/^motor assembly_/, anchor:/^motor assembly_right-1@.*\/75mm/},
    jaws:{match:/^(Gripper_body|Jaws-1@|MG90D|996R_Hron|Servo_rack|MG996R Servo Motor - 3D Model-3@)/, anchor:/^Jaws-1@/},
    deckTop:{match:/^base3-/}, deckMiddle:{match:/^base2-/}, deckBottom:{match:/^base1-/},
  };
  const ELECTRONICS = ["camera","range","vive","beacon","board"];
  // Where the car waits on the field: the start of the recorded wall lap (simulation-results/course-traces.json).
  const PARK = {fx:.1315, fy:.7143, heading:-.0131};
  // Views are given relative to the car (yaw 0 looks at its back, the car faces -z) and turned into the field frame when used.
  const VIEWS = {
    // size is the base; the stage widens the view by 1 + .74 x explode, so an opening car keeps its outline.
    hero:{yaw:2.36, pitch:.40, size:.41, at:[.017,-.004,-.018]},
    // The gripper view is sized and placed by deliveryView(), from the model's window beside the film.
    delivery:{yaw:4.15, pitch:.30, at:[0,.0199,-.0393]},
    wheels:{yaw:1.9, pitch:.26, size:.46, at:[.003,.012,-.021]},
    decks:{yaw:2.2, pitch:.42, size:.42, at:[.018,.012,-.005]},
    electrical:{yaw:2.40, pitch:.68, size:.42, at:[.018,.012,-.005]},      // from above, the main board in clear view (Henry's angle)
    see:{yaw:2.2, pitch:.42, size:.42, at:[.018,.012,-.005]},
  };
  const FIELD = {length:3.6, width:1.45};

  // Test switches: ?meter prints the frame cost on the stage, ?aa=0 draws without smoothing, ?ratio=1.5 caps the pixel ratio.
  const meter = query.has("meter");
  const stage = globalThis.R6Stage.create(canvas,{groups:PARTS, start:{...PARK, grow:.74}, measure:meter || query.has("measure"),
    antialias:query.get("aa")!=="0", maxPixelRatio:Number(query.get("ratio"))||2});
  const point = p => ({tx:p[0], ty:p[1], tz:p[2]});
  /* A named view of the car as stage values. The car is taken to stand at its parking place, where every car view shows it. */
  function carView(view) {
    return {yaw:view.yaw+PARK.heading-Math.PI/2, pitch:view.pitch, size:view.size,
      shiftX:(view.shiftX||0)-railRoom(), shiftY:view.shiftY||0, ...point(parkPoint(view.at))};
  }
  // A point of the parked car in the world. The stage's own carPoint() follows the car, which may be elsewhere on the field.
  function parkPoint(local) {
    const keep = {fx:stage.values.fx, fy:stage.values.fy, heading:stage.values.heading};
    Object.assign(stage.values,PARK); const p = stage.carPoint(local); Object.assign(stage.values,keep);
    return p;
  }
  /* The stage's safe rectangle: every part of the car stays inside it (the thin antenna on the Top Hat may cross the top).
     Zoom out if the outline is too big for it, then slide the view until nothing crosses an edge. Where the car moves
     about in a view, places lists where it stands, and the outline is that of all of them together. */
  const ANTENNA = /^Tophat-1@/;
  function keepInside(view, pose={}, room={}, places=[PARK]) {
    const W = canvas.clientWidth, H = canvas.clientHeight;
    const safe = phone.matches ? {left:18, right:18, top:8, bottom:34, ...room} : {left:44, right:104, top:24, bottom:56, ...room};
    const out = {...view};
    for (let pass = 0; pass<3; pass++) {
      const all = places.map(place => stage.extent({...out, ...pose, ...place}, ANTENNA));
      if (!all[0]) break;
      const e = {}; for (const side of ["left","right","top","bottom"]) e[side] = Math.min(...all.map(one => one[side]));
      e.width = W-e.left-e.right; e.height = H-e.top-e.bottom;
      const over = Math.max(e.width/(W-safe.left-safe.right), e.height/(H-safe.top-safe.bottom));
      if (over>1) { out.size *= over*1.01; continue; }
      const dx = e.left<safe.left ? safe.left-e.left : e.right<safe.right ? e.right-safe.right : 0;
      const dy = e.top<safe.top ? safe.top-e.top : e.bottom<safe.bottom ? e.bottom-safe.bottom : 0;
      out.shiftX += dx/(W/2); out.shiftY -= dy/(H/2);
      break;
    }
    return out;
  }
  // On desktop the scene rail has the right 104 px of the stage to itself, so the car sits a little left of centre.
  const railRoom = () => phone.matches ? 0 : 84/Math.max(1,canvas.clientWidth);   // 42 px, the same shift the still has in CSS
  const gutter = () => parseFloat(getComputedStyle($("ov")).paddingLeft) || 18;
  /* Where the field plan lies on the stage, in CSS pixels of the canvas. In Ability the page's own layout says where
     (the lower picture of the pair); in Locate and Decide the plan has the stage to itself; in scene 2 it stands
     between its caption and its panel (taskBox). */
  const lower = $("pair-lower");
  function fieldBox() {
    const W = canvas.clientWidth, H = canvas.clientHeight, ratio = FIELD.length/FIELD.width;
    if (mode==="task") return taskBox();
    if (mode==="ability") {
      const r = lower.getBoundingClientRect(), b = box.getBoundingClientRect();
      if (r.width>0 && r.height>0) {
        // Simulation only, desktop: the plan fills the stage's width, so it keeps 28 px each side for its outer labels, clear of the rail.
        const inset = !phone.matches && body.dataset.side==="sim" ? 28 : 0;
        const width = Math.min(r.width-2*inset, r.height*ratio), height = width/ratio;
        return {left:r.left-b.left+(r.width-width)/2, top:r.top-b.top+(r.height-height)/2, width, height, scale:width/FIELD.length};
      }
    }
    const left = phone.matches ? gutter()+3 : 30, right = phone.matches ? gutter()+3 : 112;   // the rail and the right-hand label live in those 112 px; on phones the side labels need 21
    let width = Math.max(120,W-left-right), height = width/ratio, x = left;
    const tallest = H*(phone.matches ? .5 : .72);
    if (height>tallest) { x += (width-tallest*ratio)/2; height = tallest; width = height*ratio; }
    // Phones: the plan stands right under the top caption (36 px) or the planned-route label (40 px), never at a share of the height.
    const top = phone.matches ? (mode==="decide" ? 40 : 36) : Math.max(56, H*(mode==="decide" ? .40 : .45)-height/2);
    return {left:x, top, width, height, scale:width/FIELD.length};
  }
  /* The camera that lays the field into that box: straight down, north up. */
  function fieldView() {
    const b = fieldBox(), W = canvas.clientWidth, H = canvas.clientHeight;
    return {yaw:0, pitch:Math.PI/2, size:Math.min(W,H)/b.scale, tx:FIELD.length/2, ty:0, tz:-FIELD.width/2,
      shiftX:(b.left+b.width/2-W/2)/(W/2), shiftY:-(b.top+b.height/2-H/2)/(H/2)};
  }

  // ---- the floor: an SVG laid on the ground plane, moved with the camera every frame
  const plane = $("floor-plane"), floorCar = $("floor-car"), floorRim = $("floor-rim"), floorGhost = $("floor-ghost");
  const stand = (x,y,heading) => `translate(${x.toFixed(4)} ${y.toFixed(4)}) rotate(${(heading*180/Math.PI).toFixed(2)})`;
  function syncFloor() {
    const m = stage.ground(), v = stage.values;
    plane.setAttribute("transform","matrix("+m.map(n => n.toFixed(4)).join(" ")+")");
    const at = stand(v.fx,v.fy,v.heading);
    floorCar.setAttribute("transform",at); floorRim.setAttribute("transform",at);
    // Marks drawn on the plan keep their size on screen: --mm is how many of the plan's millimetres one pixel takes now.
    if (mode==="task") { const mm = (1000/Math.max(1,Math.hypot(m[0],m[1]))).toFixed(2); if (mm!==planMm) { planMm = mm; plan.style.setProperty("--mm",mm); } }
    floorCar.style.opacity = mode==="gripper" || mode==="see" ? "0" : String(clamp(1.6-v.size,0,1)*(1-.6*clamp(v.explode*1.8,0,1)));   // an opened car still stands on something
  }

  // ---- state: the scene, the view inside each scene that has views, and what stands on the stage
  let scene = 0, mode = "", brief = "field", mech = "gripper", algo = "see", live = false, turned = false, flat = false, planMm = "";
  const PLAN = new Set(["task","locate","decide"]);
  const onPlan = name => PLAN.has(name) || (name==="ability" && planShown());
  const modeOf = () => scene===1 ? "hero" : scene===2 ? "task" : scene===3 ? mech : scene===4 ? "electrical" : scene===5 ? algo : scene===6 ? "ability" : mode || "hero";

  /* Leaving the plan for a car view: the car grows first, then the camera tilts, then the pose settles. */
  function fromField(view, pose) {
    stage.to({size:view.size, tx:view.tx, ty:view.ty, tz:view.tz, shiftX:view.shiftX, shiftY:view.shiftY, ...PARK}, 700);
    stage.to({yaw:view.yaw, pitch:view.pitch}, 600, {delay:300});
    stage.to(pose, 500, {delay:600});
  }
  /* Bring the car to a view: from the plan in three beats, from another car view in one move. */
  function toCar(view, pose, previous, ms=700) {
    if (onPlanWas(previous)) fromField(view,pose); else stage.to({...PARK, ...view, ...pose}, ms);
  }
  let planWas = false;
  const onPlanWas = previous => planWas && !!previous;
  /* Without the 3D model the stage is flat: a rendered still for each car view, the film alone in the gripper view,
     and a drawn car on the plan. Everything else on the page works the same. */
  const stillImage = $("still"), flatNotes = $("flat-notes");
  const STILL = {hero:"hero", wheels:"wheels", decks:"decks", electrical:"electrical"};
  function flatten() { flat = true; body.classList.add("is-flat"); flatStage(); syncFloor(); if (mode==="gripper") layDelivery(); }
  function flatStage() {
    if (!flat) return;
    const name = STILL[mode], src = stillImage.getAttribute("src").replace(/[^/]+\.webp$/, (name||"hero")+".webp");
    if (stillImage.getAttribute("src")!==src) stillImage.setAttribute("src",src);
    body.classList.toggle("has-still", !!name);
    flatNotes.hidden = mode!=="electrical";
    if (mode==="electrical" && !flatNotes.childElementCount) flatNotes.innerHTML = spots.map(spot => {
      const link = spot.note.querySelector("a");
      return `<li><a href="${link.getAttribute("href")}">${spot.note.querySelector("h3").innerHTML}</a></li>`;
    }).join("");
  }
  /* The slow turn of scene 1 shows the side with the jaws first, and only starts once the hero pose has been held. */
  let turnTimer = 0;
  function turnLater(ms) {
    clearTimeout(turnTimer);
    if (!reduced.matches && live) turnTimer = setTimeout(() => { if (mode==="hero") stage.turn(-TAU/40); }, ms);
  }
  const tween = (ms, delay, each) => {
    const begin = performance.now()+delay;
    const step = now => { const u = clamp((now-begin)/ms,0,1); each(u<.5 ? 2*u*u : 1-Math.pow(-2*u+2,2)/2); if (u<1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  };
  const say = (holder,word) => { for (const el of holder.children) if (el.dataset.word) el.hidden = el.dataset.word!==word; };

  /* A group of buttons of which one is pressed (aria-pressed). Left and right arrow keys move between them and choose. */
  function choice(holder, key, onPick) {
    const buttons = [...holder.querySelectorAll("button")];
    const show = name => { for (const b of buttons) b.setAttribute("aria-pressed",String(b.dataset[key]===String(name))); };
    const pick = (name, by) => { show(name); onPick(String(name), by); };
    holder.addEventListener("click",e => { const b = e.target.closest("button"); if (b && holder.contains(b)) pick(b.dataset[key],"hand"); });
    holder.addEventListener("keydown",e => {
      const step = {ArrowLeft:-1, ArrowRight:1}[e.key], open = buttons.filter(b => !b.hidden && !b.disabled), i = open.indexOf(document.activeElement);
      if (!step || i<0) return;
      e.preventDefault();
      const next = open[(i+step+open.length)%open.length]; next.focus({preventScroll:true}); pick(next.dataset[key],"hand");
    });
    return {show, pick, buttons};
  }
  /* The paragraph of the chosen view takes the place of the last one under a 150 ms fade. */
  function showView(panel, name) {
    for (const el of $(panel).querySelectorAll(".ov-views > [data-view]")) {
      const on = el.dataset.view===name;
      if (on && el.hidden && !reduced.matches) el.animate([{opacity:0},{opacity:1}],{duration:150});
      el.hidden = !on;
    }
  }
  // A view chosen by hand gets its address, so the link can be copied; the first view has the scene's own.
  const ADDRESS = {field:"#task", scoring:"#task-scoring", checkoff:"#task-checkoff", wheels:"#mechanical-wheels", decks:"#mechanical-decks", locate:"#algorithms-locate", decide:"#algorithms-decide", gripper:"#mechanical", see:"#algorithms"};
  const address = name => { try { history.replaceState(null,"",location.pathname+location.search+ADDRESS[name]); } catch (error) {} };

  // ---- entering and leaving a mode
  const enter = {
    hero(previous) {
      stage.highlight(null).interactive(true);
      const pose = {explode:0, jaws:0, tilt:0}, view = keepInside(carView(VIEWS.hero), pose);
      toCar(view,pose,previous);
      turnLater((onPlanWas(previous) ? 1300 : 700)+1200);
    },
    task(previous) { stage.turn(0).highlight(null).interactive(false); showBrief(); enterPlan(previous, () => {}); },
    gripper(previous) { stage.turn(0).highlight(["jaws","camera"]).interactive(false); enterDelivery(previous); },
    wheels(previous) {
      stage.turn(0).highlight(["wheels","jaws"]).interactive(false);
      const pose = {explode:0, jaws:0, tilt:0};
      toCar(wheelsView(),pose,previous,600);
      const my = ++moveRun; moveDone = false;
      setTimeout(() => { if (my===moveRun && mode==="wheels") playMove(move); }, reduced.matches ? 0 : onPlanWas(previous) ? 1250 : 750);
    },
    decks(previous) {
      stage.turn(0).highlight(null).interactive(true);
      toCar(decksView(), {explode:explodeAmount(), jaws:0, tilt:0}, previous, 600);
    },
    electrical(previous) {
      stage.turn(0).highlight(ELECTRONICS).interactive(true);
      toCar(electricalView(false), {explode:0, jaws:0, tilt:0}, previous);      // entering the scene is the one place its view starts over
      ringsAfter(onPlanWas(previous) ? 1300 : 900);
      drawBeams(onPlanWas(previous) ? 1200 : 700);
    },
    see(previous) {
      stage.turn(0).highlight(["camera"]).interactive(false);
      toCar(seeView(), {explode:0, jaws:0, tilt:0}, previous, 600);
      loadFrames(); drawBeams(onPlanWas(previous) ? 1200 : 600);
    },
    locate(previous) { stage.turn(0).highlight(null).interactive(false); enterPlan(previous, () => showLap(true)); },
    decide(previous) { stage.turn(0).highlight(null).interactive(false); enterPlan(previous, showCall, DECIDE_FROM); },
    ability(previous) { stage.turn(0).highlight(null).interactive(false); enterAbility(previous); },
  };
  const leave = {
    task() { run++; },
    gripper() { leaveDelivery(); },
    wheels() { moveRun++; floorGhost.classList.remove("is-on"); setTimeout(() => { if (mode!=="wheels") stage.roll(null); },1500); },   // the wheels roll the car home first
    electrical() { release(); clearTimeout(ringTimer); hotspots.classList.remove("is-ready"); },
    locate() { run++; },
    decide() { run++; },
    ability() { run++; pausePair(); },
  };
  /* Put on the stage what the scene and its chosen view ask for. */
  let cutRun = 0, cutFade = null;
  function setMode(force) {
    const next = modeOf();
    if (next===mode && !force) return;
    const previous = mode;
    if (previous && leave[previous]) leave[previous](next);
    mode = next; body.dataset.stage = next;
    hotspots.classList.toggle("is-on", next==="electrical");
    /* In and out of the Gripper view the car cannot travel, because it would pass outside its window. The canvas fades
       out, the view and the window change at once, and the canvas fades in. With reduced motion there is no fade. */
    const windowed = next==="gripper", cut = !!previous && live && (windowed || previous==="gripper");
    const my = ++cutRun; if (cutFade) { cutFade.cancel(); cutFade = null; }
    if (cut && !reduced.matches) {
      cutFade = canvas.animate([{opacity:1},{opacity:0}],{duration:150, fill:"forwards"});
      setTimeout(() => {
        if (my!==cutRun) return;
        body.classList.toggle("is-windowed",windowed); stage.settle();
        cutFade.cancel(); cutFade = canvas.animate([{opacity:0},{opacity:1}],{duration:200});
      },150);
    } else {
      body.classList.toggle("is-windowed",windowed);
      // Reduced motion: the stage changes at once, under a short fade, with no travel.
      if (reduced.matches && previous && live && !cut) canvas.animate([{opacity:0},{opacity:1}],{duration:150});
    }
    enter[next](previous);
    planWas = onPlan(next); body.dataset.plan = planWas ? "on" : "off";
    flatStage();
  }
  function setScene(next) {
    if (next===scene) return;
    scene = next;
    body.dataset.scene = String(next);
    for (const link of rail) {
      if (link.hash===sceneHash[next-1]) link.setAttribute("aria-current","true"); else link.removeAttribute("aria-current");
      link.classList.toggle("is-done", sceneHash.indexOf(link.hash)<next-1);
    }
    if (next===7) { pausePair(); reel.pause(); }
    else setMode();
    nearby();
  }

  // ---- Mechanical, Wheels: a sketch from above, and the motion played out and back on the stage, over and over
  const MOVES = {forward:{ahead:.12, right:0, turn:0}, sideways:{ahead:0, right:.12, turn:0}, turn:{ahead:0, right:0, turn:-Math.PI/4}};
  const LEG = 1600, REST = 500;                       // each way, and the stand at either end, in milliseconds
  const sketch = $("wheel-sketch");
  let move = "sideways", moveRun = 0, moveDone = false, moveLeg = "";
  const moveEnd = name => { const m = MOVES[name], h = PARK.heading; return {fx:PARK.fx+Math.cos(h)*m.ahead+Math.sin(h)*m.right, fy:PARK.fy+Math.sin(h)*m.ahead-Math.cos(h)*m.right, heading:h+m.turn}; };
  // One view for all three: the car stays whole on the stage at home and at the far end of each move.
  // On desktop the travel keeps 24 px clear of the rail's numbers; the room comes from the left, so the car need not shrink.
  const railEdge = () => { const n = document.querySelector("#scene-rail .ov-rail-n"), b = box.getBoundingClientRect(); return n ? Math.max(104, b.right-n.getBoundingClientRect().left+24) : 104; };
  const wheelsView = () => keepInside(carView(VIEWS.wheels), {}, phone.matches ? {top:8, bottom:40} : {top:40, bottom:70, right:railEdge()}, [PARK, ...Object.keys(MOVES).map(moveEnd)]);
  /* Which way each wheel spins on the way out (1 forward, -1 back): front left, front right, rear left, rear right.
     As the firmware mixes them (control_core.cpp, inverse()): a slide to the right turns the front left and rear right
     wheels forward; a turn to the right turns the two left wheels forward. On the way back all four reverse. */
  const SPIN = {forward:[1,1,1,1], sideways:[1,-1,-1,1], turn:[1,-1,1,-1]};
  function drawSketch(name, back=false) {
    const spin = SPIN[name].map(s => back ? -s : s), L = [];
    const arrow = (x,y,up) => `<path class="sk-line sk-arrow" d="M${x} ${y+11*up}V${y-11*up}m-4 ${5*up} 4 ${-5*up} 4 ${5*up}"/>`;
    L.push('<rect class="sk-line" x="65" y="32" width="40" height="66" rx="3"/><path class="sk-line" d="M73 32v-8M97 32v-8"/>');
    [[48,34],[109,34],[48,66],[109,66]].forEach(([x,y],i) => {
      const slant = i===0 || i===3 ? 1 : -1;
      let hatch = ""; for (let k = -1; k<=4; k++) { const a = y+k*7; hatch += `M${x} ${a+(slant>0 ? 7 : 0)}L${x+13} ${a+(slant>0 ? 0 : 7)}`; }
      L.push(`<clipPath id="sk-w${i}"><rect x="${x}" y="${y}" width="13" height="30" rx="2"/></clipPath><rect class="sk-wheel${spin[i]>0 ? " is-on" : ""}" x="${x}" y="${y}" width="13" height="30" rx="2"/><path class="sk-hatch" clip-path="url(#sk-w${i})" d="${hatch}"/>`);
      L.push(arrow(i%2 ? 132 : 38, y+15, spin[i]));
    });
    if (name==="forward") L.push(back ? '<path class="sk-line sk-go" d="M85 2V18m-5 -6 5 6 5-6"/>' : '<path class="sk-line sk-go" d="M85 18V2m-5 6 5-6 5 6"/>');
    else if (name==="sideways") L.push(back ? '<path class="sk-line sk-go" d="M166 65h-22m6 -5 -6 5 6 5"/>' : '<path class="sk-line sk-go" d="M144 65h22m-6 -5 6 5-6 5"/>');
    else L.push(back ? '<path class="sk-line sk-go" d="M118 20A40 40 0 0 0 52 20m9 -2 -9 2 -1-9"/>' : '<path class="sk-line sk-go" d="M52 20A40 40 0 0 1 118 20m-9 -2 9 2 1-9"/>');
    sketch.innerHTML = L.join(""); sketch.classList.remove("is-resting");
    moveLeg = back ? "back" : "out";
  }
  const resting = () => { sketch.classList.add("is-resting"); moveLeg = "rest"; };
  /* The car leaves its dashed footprint, stands, comes back into it, stands, and goes again for as long as this view is
     on the stage and the page is in front. With reduced motion nothing moves until a button is pressed, and then once. */
  function playMove(name, by) {
    move = name; moves.show(name); drawSketch(name);
    for (const caption of box.querySelectorAll('.ov-caption[data-for="wheels"]')) caption.hidden = caption.dataset.move!==name;
    if (mode!=="wheels") return;
    const my = ++moveRun, there = moveEnd(name); moveDone = false;
    floorGhost.setAttribute("transform",stand(PARK.fx,PARK.fy,PARK.heading)); floorGhost.classList.add("is-on");     // the footprint marks home and lies still
    const asked = reduced.matches && by==="hand";
    if (!live || (reduced.matches && !asked) || document.hidden) { moveDone = true; return; }
    stage.roll(PARK).set(PARK);
    const on = () => my===moveRun && mode==="wheels", stand2 = () => new Promise(done => setTimeout(done,REST));
    (async () => {
      for (;;) {
        drawSketch(name);
        await stage.to(there,LEG,{asked}); if (!on()) return;
        resting(); await stand2(); if (!on()) return;
        drawSketch(name,true);
        await stage.to(PARK,LEG,{asked}); if (!on()) return;
        moveDone = true;
        resting(); await stand2(); if (!on()) return;
        if (asked) { drawSketch(name); return; }
      }
    })();
  }
  const moves = choice($("wheel-picks"),"move",(name, by) => playMove(name, by));
  drawSketch(move);
  document.addEventListener("visibilitychange",() => {
    if (mode!=="wheels") return;
    if (document.hidden) { moveRun++; stage.set(PARK); drawSketch(move); }      // a page in the background stands at home
    else playMove(move);
  });

  // ---- Mechanical, Decks: the exploded view, three decks named beside it
  const openUp = $("open-up"), openUpValue = $("open-up-value");
  const explodeAmount = () => Number(openUp.value)/100;
  const deckLabels = [...document.querySelectorAll("#deck-labels .ov-deck")], deckLines = [...document.querySelectorAll("#deck-lines line")];
  const DECK = {top:"deckTop", middle:"deckMiddle", bottom:"deckBottom"};
  function decksView() {
    // Desktop: 5 % left of centre at .88 scale, so the labels have a clear column between the car and the rail.
    // The view is fitted to the car fully opened, so it is the same view wherever the slider stands and never moves under it.
    const view = carView(VIEWS.decks);
    if (phone.matches) return keepInside({...view, shiftX:view.shiftX-.2}, {explode:1}, {right:118, bottom:30});
    return keepInside({...view, size:view.size/.88, shiftX:view.shiftX-.1}, {explode:1}, {right:290, bottom:60});
  }
  function setExplode(percent, by) {
    const text = Math.round(percent)+"%"; openUp.value = String(Math.round(percent));
    openUpValue.textContent = text; openUp.setAttribute("aria-valuetext",text);
    box.classList.toggle("is-named", percent>=50);
    if (mode==="decks") { stage.set({explode:percent/100}); if (by==="hand") placeDecks(); }
  }
  openUp.addEventListener("input",() => setExplode(Number(openUp.value),"hand"));
  setExplode(Number(openUp.value));
  /* Each label stands to the right of its deck, on the level of the deck's edge, with a hairline between them. */
  function placeDecks() {
    if (mode!=="decks" || !live) return;
    const W = canvas.clientWidth, origin = stage.carPoint([0,0,0]), rows = [];
    for (const label of deckLabels) {
      const part = stage.group(DECK[label.dataset.deck]); if (!part) return;
      let edge = null;
      for (const corner of [[.1,0,.09],[.1,0,-.09],[-.1,0,.09],[-.1,0,-.09]]) {
        const c = stage.carPoint(corner), p = stage.project([part.point[0]+c[0]-origin[0], part.point[1], part.point[2]+c[2]-origin[2]]);
        if (!edge || p.x>edge.x) edge = p;
      }
      rows.push({label, edge});
    }
    // The names stand in one column to the right of everything the opened car reaches, each on the level of its deck.
    const gap = phone.matches ? 40 : 62, e = stage.extent(null, ANTENNA), clear = e ? W-e.right+14 : 0;
    rows.forEach((row,i) => { row.y = i ? Math.max(row.edge.y, rows[i-1].y+gap) : row.edge.y; });
    rows.forEach((row,i) => {
      const wide = row.label.offsetWidth;
      const x = Math.min(Math.max(row.edge.x+30, clear), W-(phone.matches ? 8 : 112)-wide);   // desktop: left of the scene rail and the tour's stop control
      row.label.style.transform = `translate(${Math.round(x)}px,${Math.round(row.y-9)}px)`;   // whole pixels: the type stays sharp
      const line = deckLines[i];
      for (const [key,value] of Object.entries({x1:Math.min(row.edge.x+6,x-12), y1:row.y, x2:x-8, y2:row.y})) line.setAttribute(key,value.toFixed(1));
    });
  }

  // ---- Electrical: what the sensors look at, five hotspots, one card
  const spots = [...document.querySelectorAll(".hs")].map(el => ({el, part:el.dataset.part, dot:el.querySelector(".hs-dot"), note:el.querySelector(".hs-note")}));
  const hotspots = $("hotspots"), sheet = $("sheet"), senseBox = $("sense"), senseToggle = $("sense-toggle");
  /* The car of the Electrical scene. `keep` holds the angle the visitor turned it to (a resize refits size and place, never the angle).
     Nothing a hotspot does moves the car: its card opens in the text column, or on a phone at the foot of the screen. */
  function electricalView(keep) {
    const view = carView(VIEWS.electrical);
    if (keep) { view.yaw = stage.values.yaw; view.pitch = stage.values.pitch; }
    if (phone.matches) return fitSense(view, {left:16, right:16, top:14, bottom:34});
    return fitSense(view, {left:40, right:176, top:30, bottom:60});      // clear of the rail's label (right)
  }
  /* Fit the car together with the sketch of what it senses into a rectangle of the stage: smaller if it must be, then centred. */
  function fitSense(view, safe) {
    const W = canvas.clientWidth, H = canvas.clientHeight, out = {...view};
    for (let pass = 0; pass<4; pass++) {
      const e = stage.extent({...PARK, ...out, explode:0}, ANTENNA);
      if (!e) break;
      const keep = {...stage.values}; Object.assign(stage.values, PARK, out, {explode:0});
      let x0 = e.left, x1 = W-e.right, y0 = e.top, y1 = H-e.bottom;
      for (const local of sensePoints()) { const p = seen(local); x0 = Math.min(x0,p.x); x1 = Math.max(x1,p.x); y0 = Math.min(y0,p.y); y1 = Math.max(y1,p.y); }
      Object.assign(stage.values, keep);
      const over = Math.max((x1-x0)/(W-safe.left-safe.right), (y1-y0)/(H-safe.top-safe.bottom));
      if (over>1.002 && pass<3) { out.size *= over*1.01; continue; }
      out.shiftX += ((safe.left+W-safe.right)/2-(x0+x1)/2)/(W/2); out.shiftY -= ((safe.top+H-safe.bottom)/2-(y0+y1)/2)/(H/2);
      break;
    }
    return out;
  }
  // the far ends of the six beams and the two corners of the camera's fan
  const sensePoints = () => [...RANGE.map(([from,way]) => [from[0]+way[0]*REACH, from[1], from[2]+way[2]*REACH]),
    ...[-1,1].map(k => [CAMERA[0]+Math.sin(k*FAN.half)*FAN.reach, CAMERA[1], CAMERA[2]-Math.cos(k*FAN.half)*FAN.reach])];
  /* The car of See: small, at the lower right, under the thumbnails. On a phone it stands between the thumbnails and the
     caption, and only where that band holds it whole (96 px); on a short stage See is the frames and the caption alone. */
  function seeView() {
    const view = carView(VIEWS.see), W = canvas.clientWidth, H = canvas.clientHeight;
    let x = (W-104)*.66, y = H*.75, show = true;
    if (phone.matches) {
      const b = box.getBoundingClientRect(), above = $("see-thumbs").getBoundingClientRect().bottom-b.top, below = document.querySelector(".ov-see-cap").getBoundingClientRect().top-b.top;
      const room = below-above-16;
      show = room>=96; x = W*.62; y = above+8+room/2;
    }
    box.classList.toggle("is-nocar", !show);
    return {...view, size:view.size/(phone.matches ? .5 : .56), shiftX:(x-W/2)/(W/2), shiftY:-(y-H/2)/(H/2)};
  }
  // The six range sensors and the camera, in the car's CAD frame (metres; the car faces -z, x is its right side).
  const RANGE = [[[.038,-.046,-.107],[0,0,-1]], [[-.038,-.046,-.107],[0,0,-1]], [[.088,-.015,-.086],[1,0,0]], [[.088,-.015,.086],[1,0,0]],
    [[-.088,-.015,-.086],[-1,0,0]], [[-.088,-.015,.086],[-1,0,0]]];
  const CAMERA = [.008,.004,-.120], REACH = .11, FAN = {reach:.15, half:.5};
  let senseOn = true, drawn = 1, senseRun = 0;
  senseBox.innerHTML = '<path class="sn-fan" d=""/>'+RANGE.map(() => '<g class="sn-beam"><path d=""/><circle r="1.6"/><circle r="1.6"/></g>').join("");
  const fanPath = senseBox.querySelector(".sn-fan"), beamParts = [...senseBox.querySelectorAll(".sn-beam")].map(g => ({line:g.querySelector("path"), dots:[...g.querySelectorAll("circle")]}));
  const seen = local => stage.project(stage.carPoint(local));
  const fix = p => p.x.toFixed(1)+" "+p.y.toFixed(1);
  /* Draw the beams and the camera's field of view where the car now stands. `drawn` runs 0 to 1 on entry: beams first, then the fan. */
  function placeSense() {
    if ((mode!=="electrical" && mode!=="see") || !live) return;
    const beams = clamp(drawn/.6,0,1), fan = clamp((drawn-.55)/.45,0,1);
    RANGE.forEach(([from,way],i) => {
      const along = k => [from[0]+way[0]*REACH*beams*k, from[1], from[2]+way[2]*REACH*beams*k];
      const end = along(1), a = seen(from), b = seen(end), side = [way[2]*.022, 0, -way[0]*.022];
      const t1 = seen([end[0]+side[0],end[1],end[2]+side[2]]), t2 = seen([end[0]-side[0],end[1],end[2]-side[2]]);
      beamParts[i].line.setAttribute("d",`M${fix(a)}L${fix(b)}M${fix(t1)}L${fix(t2)}`);
      beamParts[i].dots.forEach((dot,k) => { const p = seen(along((k+1)/3)); dot.setAttribute("cx",p.x.toFixed(1)); dot.setAttribute("cy",p.y.toFixed(1)); });
    });
    let d = "M"+fix(seen(CAMERA));
    for (let k = -6; k<=6; k++) { const angle = k/6*FAN.half*fan; d += "L"+fix(seen([CAMERA[0]+Math.sin(angle)*FAN.reach, CAMERA[1], CAMERA[2]-Math.cos(angle)*FAN.reach])); }
    fanPath.setAttribute("d",d+"Z"); fanPath.style.opacity = String(fan);
  }
  /* The sketch draws itself when the scene arrives, in 1.2 s, once the car has landed. */
  function drawBeams(after) {
    const my = ++senseRun;
    if (reduced.matches || !live) { drawn = 1; placeSense(); return; }
    drawn = 0; placeSense();
    setTimeout(() => { if (my===senseRun) tween(1200,0,u => { if (my===senseRun) { drawn = u; placeSense(); } }); }, after);
  }
  function showSense(on) {
    senseOn = on; senseToggle.setAttribute("aria-pressed",String(on)); say(senseToggle, on ? "hide" : "show");
    box.classList.toggle("is-blind",!on);
    if (on && (mode==="electrical" || mode==="see")) drawBeams(0);
  }
  senseToggle.addEventListener("click",() => showSense(!senseOn));

  // The rings wait until the car has arrived: they would only ride across the stage with it.
  let ringTimer = 0;
  function ringsAfter(ms) {
    clearTimeout(ringTimer); hotspots.classList.remove("is-ready");
    ringTimer = setTimeout(() => { placeSpots(true); hotspots.classList.add("is-ready"); }, reduced.matches ? 0 : ms);
  }
  let coverAt = 0, settle = null, pinned = null;
  function placeSpots(check) {
    if (!live || mode!=="electrical") return;
    for (const spot of spots) {
      const at = stage.anchor(spot.part,{occlusion:check});
      spot.el.style.transform = `translate(${at.x.toFixed(1)}px,${at.y.toFixed(1)}px)`;
      spot.el.classList.toggle("is-covered", at.covered && pinned!==spot);      // a ring behind the car stays where it is, hollow, and can still be pressed
    }
  }
  /* A pressed part opens its card: in the text column, or on a phone as a sheet at the foot of the screen. The car does not move for it.
     The pressed part keeps its colour and the other electronics dim to half. */
  const sheetBody = $("sheet-body"), sheetClose = $("sheet-close");
  function pin(spot) {
    if (pinned===spot) { release(); return; }
    release();
    pinned = spot; spot.el.classList.add("is-pinned"); spot.dot.setAttribute("aria-expanded","true");
    sheetBody.innerHTML = spot.note.innerHTML; sheet.hidden = false;
    senseBox.dataset.pin = spot.part;                          // the pinned sensor's own beam, or the fan, thickens
    hotspots.classList.add("has-pin"); stage.emphasize([spot.part]);
    placeSpots(false);
  }
  function release() {
    if (!pinned) return;
    pinned.el.classList.remove("is-pinned"); pinned.dot.setAttribute("aria-expanded","false");
    pinned = null; delete senseBox.dataset.pin; sheet.hidden = true;
    hotspots.classList.remove("has-pin"); stage.emphasize(null);
  }
  const closeCard = () => { if (!pinned) return; const dot = pinned.dot; release(); dot.focus({preventScroll:true}); };
  for (const spot of spots) {
    spot.dot.setAttribute("aria-controls","sheet");
    // Pointing at a ring or reaching it with Tab shows the part's name beside it, and no more.
    const name = document.createElement("span");
    name.className = "hs-name"; name.setAttribute("aria-hidden","true"); name.textContent = spot.dot.getAttribute("aria-label");
    spot.el.append(name);
    // Near the rail the name stands left of its ring, so that it never runs under the rail's words.
    const nameSide = () => {
      name.classList.remove("is-left");
      const railBox = phone.matches ? null : $("scene-rail").getBoundingClientRect();
      if (railBox && name.getBoundingClientRect().right>railBox.left-12) name.classList.add("is-left");
    };
    spot.dot.addEventListener("pointerenter",nameSide); spot.dot.addEventListener("focus",nameSide);
    spot.dot.addEventListener("click",() => pin(spot));
  }
  sheetClose.addEventListener("click",closeCard);
  addEventListener("keydown",e => { if (e.key==="Escape" && pinned) closeCard(); });
  canvas.addEventListener("stage-pick",e => {
    if (mode!=="electrical") return;
    const hit = e.detail, spot = hit && spots.find(s => hit.groups.includes(s.part));
    if (spot && spot!==pinned) pin(spot); else release();
  });
  canvas.addEventListener("stage-orbit",() => { turned = true; clearTimeout(turnTimer); $("drag-hint").hidden = true; });
  canvas.addEventListener("stage-home",() => {
    if (mode==="hero") stage.to(keepInside(carView(VIEWS.hero))); else if (mode==="electrical") stage.to(electricalView(false)); else if (mode==="decks") stage.to(decksView());
  });

  stage.onFrame(() => {
    syncFloor();
    if (mode==="decks") placeDecks();
    else if (mode==="electrical" || mode==="see") placeSense();
    if (mode!=="electrical") return;
    // Asking which rings are covered costs a second pass and a read-back: three times a second while frames come, and once when they stop.
    const now = performance.now(), check = now-coverAt>320;
    if (check) coverAt = now;
    placeSpots(check);
    clearTimeout(settle);
    settle = setTimeout(() => placeSpots(true),180);   // one exact check once the car is still
  });

  // ---- Mechanical, Gripper: the real film, with the model's lift and jaws keyed to it
  const reel = $("delivery-video"), seek = $("delivery-time"), bar = seek.parentElement, clockText = $("delivery-clock"), reelPlay = $("delivery-play");
  const chapterButtons = [...document.querySelectorAll(".ov-chapters button")], deliveryStage = $("delivery-stage");
  const handJaws = $("hand-jaws"), handLift = $("hand-lift"), hand = $("hand");
  const REEL = 24.3, GRIP = {raised:.61, down:-.35, stowed:1.57, held:.1, open:.5};
  const part = (t,a,b) => clamp((t-a)/(b-a),0,1), glide = (a,b,k) => a+(b-a)*k*k*(3-2*k);
  /* The delivery key table: what the real gripper is doing at each second of the film, matched by eye. */
  function gripAt(t) {
    return {
      tilt:t<19 ? glide(GRIP.raised,GRIP.down,part(t,10,11.5)) : glide(GRIP.down,GRIP.stowed,part(t,19,21)),
      jaws:t<15 ? glide(GRIP.held,GRIP.open,part(t,12,13.5)) : glide(GRIP.open,0,part(t,15,16)),
      lift:t<10 ? "raised" : t<11.5 ? "lowering" : t<19 ? "down" : t<21 ? "stowing" : "stowed",
      grip:t>12.4 && t<15.6 ? "open" : "closed",
    };
  }
  /* The gripper view is two windows of one height, side by side: the 3D model on the left, the film on the right, their
     words under them and one time bar under both. Nothing is drawn on the film, and nothing of the model shows outside its
     window. On phones the film lies across the top and the model's window stands under it beside the read-outs.
     layDelivery() works the sizes out from the stage and hands them to the style sheet; it returns the model's window. */
  const filmWords = document.querySelector(".ov-d-film figcaption"), reads = document.querySelector(".ov-d-reads"), side = document.querySelector(".ov-d-side");
  {   // "3D model · pose keyed to the film" is one line of copy: the first half is the window's tag, the second its caption
    const cap = document.querySelector(".ov-d-cap"), halves = cap.textContent.split("·").map(s => s.trim());
    if (halves.length===2) { $("model-tag").textContent = halves[0]; cap.textContent = halves[1]; } else $("model-tag").hidden = true;
  }
  const D = {left:28, right:112, gap:28, bar:52, least:220};      // desktop: the rail has the right 112 px; the model's window is never narrower than `least`
  let modelWindow = {x:0, y:0, w:0, h:0};
  function layDelivery() {
    const b = box.getBoundingClientRect(), set = values => { for (const [key,value] of Object.entries(values)) box.style.setProperty(key,Math.round(value)+"px"); };
    if (phone.matches) {
      const g = parseFloat(getComputedStyle(deliveryStage).getPropertyValue("--d-g")) || 18, winW = 168, winH = 108;
      set({"--d-reads":reads.offsetHeight});
      const row = flat ? filmWords.offsetHeight : Math.max(winH, 2+reads.offsetHeight+6+filmWords.offsetHeight), fh = Math.max(120, b.height-10-8-row-8);
      set({"--d-fh":fh});
      modelWindow = {x:g, y:10+fh+8, w:winW, h:winH};
    } else {
      // the rail's current entry stands further left than the others; the film keeps 24 px clear of its number and gives up the width
      const right = Math.max(D.right, Math.round(b.right-railNumberLeft()+24)), free = b.width-D.left-right;
      document.documentElement.style.setProperty("--d-r",right+"px");
      let fw = 0, fh = 0, words = 100;
      for (let pass = 0; pass<3; pass++) {              // the caption's height depends on the film's width, and the film's height on the caption
        fh = Math.min(b.height-D.bar-words-28, 640, free*.46*16/9); fw = fh*9/16;
        if (free-fw-D.gap<D.least) { fw = Math.max(120, free-D.gap-D.least); fh = fw*16/9; }
        fw = Math.round(fw); fh = Math.round(fh);
        set({"--d-fw":fw, "--d-fh":fh});
        words = Math.max(100, Math.ceil(filmWords.getBoundingClientRect().height)+9);
      }
      const top = Math.round(Math.max(14,(b.height-D.bar-fh-words)/2)), gw = Math.round(free-fw-D.gap);
      set({"--d-top":top, "--d-gw":gw, "--d-fl":D.left+gw+D.gap, "--d-words":words});
      side.classList.toggle("is-slim", gw<280);
      // the time bar belongs to the text panel and is fixed to the window: 16 px under the words, from the window's left edge to the film's right
      document.documentElement.style.setProperty("--scrub-b",Math.round(innerHeight-(b.top+top+fh+words+16+36))+"px");
      modelWindow = {x:D.left, y:top, w:gw, h:fh};
    }
    const m = modelWindow;
    set({"--it":m.y, "--il":m.x, "--ir":b.width-m.x-m.w, "--ib":b.height-m.y-m.h, "--win-t":m.y, "--win-l":m.x, "--win-w":m.w, "--win-h":m.h});
    return m;
  }
  /* The view in the window: a three-quarter view from the front left. The gripper (jaws, body, servos, camera) takes a set
     share of the window's width and stands at a set place in it, where it stays inside the window in every pose. */
  const NOT_GRIPPER = {test:name => !/^(Gripper_body|Jaws-1@|MG90D-|MG90D_horn|Camera-1@|996R_Hron)/.test(name)};
  function deliveryView() {
    const W = canvas.clientWidth, H = canvas.clientHeight, view = VIEWS.delivery, m = modelWindow;
    // where the read-outs take two lines (a slim window) they reach up into the gripper's place, so it stands at the middle
    const [share, across, down] = phone.matches ? [.46,.36,.58] : [.60,.40, side.classList.contains("is-slim") ? .50 : .62];
    const out = {yaw:view.yaw+PARK.heading-Math.PI/2, pitch:view.pitch, size:.3, shiftX:0, shiftY:0, ...point(parkPoint(view.at))};
    if (!m.w) return out;
    for (let pass = 0; pass<8; pass++) {
      let g = stage.extent({...PARK, ...out, explode:0}, NOT_GRIPPER);
      if (!g || !(g.width>0)) break;
      out.size *= g.width/(m.w*share);
      g = stage.extent({...PARK, ...out, explode:0}, NOT_GRIPPER);
      out.shiftX += (m.x+m.w*across-(g.left+g.width/2))/(W/2); out.shiftY -= (m.y+m.h*down-(g.top+g.height/2))/(H/2);
    }
    return out;
  }
  function placeDelivery() { layDelivery(); }
  document.fonts?.ready.then(() => { if (mode==="gripper") { layDelivery(); if (live) stage.set(deliveryView()); } });   // the words' height sets the sizes
  let moment = 0, poseFrom = 0, autoPlayed = false, reelRun = 0, wanted = null, byHand = false;
  const stamp = t => Math.floor(t/60)+":"+String(Math.floor(t%60)).padStart(2,"0");
  /* The words of the two read-outs, from a pose: by the film's clock, or from the sliders when the gripper is moved by hand. */
  function readGrip(lift, grip) { say($("read-lift"),lift); say($("read-jaws"),grip); }
  /* Show one moment of the delivery everywhere: the scrubber, the clock, the chapter, the read-outs and the model. */
  function showMoment(t) {
    moment = t = clamp(t,0,REEL);
    const g = gripAt(t);
    if (!byHand) {
      if (mode==="gripper" && performance.now()>=poseFrom) stage.set({tilt:g.tilt, jaws:g.jaws});
      readGrip(g.lift,g.grip);
      handJaws.value = String(Math.round(g.jaws/GRIP.open*100)); handLift.value = String(Math.round((g.tilt-GRIP.down)/(GRIP.stowed-GRIP.down)*100));
    }
    bar.style.setProperty("--at",(t/REEL*100).toFixed(2)+"%");
    seek.value = t.toFixed(1); seek.setAttribute("aria-valuetext",stamp(t));
    const text = stamp(t)+" / "+stamp(REEL); if (clockText.textContent!==text) clockText.textContent = text;
    let current = null; for (const button of chapterButtons) if (Number(button.dataset.time)<=t) current = button;
    for (const button of chapterButtons) { if (button===current) button.setAttribute("aria-current","true"); else button.removeAttribute("aria-current"); }
  }
  /* While the film is paused the two sliders move the gripper by hand; Play hands it back to the film. */
  function moveByHand() {
    if (!reel.paused) return;
    byHand = true;
    const jaws = Number(handJaws.value)/100*GRIP.open, tilt = GRIP.down+Number(handLift.value)/100*(GRIP.stowed-GRIP.down);
    if (mode==="gripper") stage.set({jaws, tilt});
    readGrip(tilt>1.25 ? "stowed" : tilt>.2 ? "raised" : "down", jaws>.22 ? "open" : "closed");
  }
  handJaws.addEventListener("input",moveByHand); handLift.addEventListener("input",moveByHand);
  function armReel() { if (reel.preload==="none") { reel.preload = "auto"; reel.load(); } }
  function seekTo(t) {
    armReel(); t = clamp(t,0,REEL); byHand = false;
    if (reel.readyState>0) reel.currentTime = t; else wanted = t;
    showMoment(t); reelState();
  }
  function playReel() {
    armReel(); byHand = false;
    if (reel.ended || moment>=REEL-.05) seekTo(0);
    reel.play().catch(() => {});
  }
  const toggleReel = () => { if (reel.paused) playReel(); else reel.pause(); };
  function reelState() {
    const playing = !reel.paused && !reel.ended, over = !playing && (reel.ended || moment>=REEL-.05);
    reelPlay.setAttribute("aria-pressed",String(playing)); reelPlay.classList.toggle("is-over",over);
    for (const el of reelPlay.querySelectorAll("[data-say]")) el.hidden = el.dataset.say!==(playing ? "pause" : over ? "replay" : "play");
    hand.classList.toggle("is-held",playing); handJaws.disabled = handLift.disabled = playing;
  }
  function follow() { if (reel.paused || reel.ended) return; showMoment(reel.currentTime); requestAnimationFrame(follow); }
  reel.addEventListener("loadedmetadata",() => { if (wanted!==null) { reel.currentTime = wanted; wanted = null; } });
  reel.addEventListener("play",() => { byHand = false; reelState(); requestAnimationFrame(follow); });
  reel.addEventListener("pause",reelState);
  reel.addEventListener("ended",() => { showMoment(REEL); reelState(); });
  reel.addEventListener("seeked",() => { if (reel.paused && wanted===null && !byHand) showMoment(reel.currentTime); });
  reel.parentElement.addEventListener("click",toggleReel);
  reelPlay.addEventListener("click",toggleReel);
  seek.addEventListener("input",() => seekTo(Number(seek.value)));
  seek.addEventListener("keydown",e => {
    const step = {ArrowLeft:-.5, ArrowDown:-.5, ArrowRight:.5, ArrowUp:.5}[e.key];
    if (step) { e.preventDefault(); seekTo(moment+step); }
    else if (e.key===" ") { e.preventDefault(); toggleReel(); }
  });
  for (const button of chapterButtons) button.addEventListener("click",() => { seekTo(Number(button.dataset.time)); playReel(); });
  // The scrubber stands at the foot of the stage on desktop while its panel is elsewhere: bring the panel along on focus.
  $("scrub").addEventListener("focusin",() => { if (scene!==3) $("mechanical").scrollIntoView(); });
  function enterDelivery(previous) {
    placeDelivery();
    byHand = false;
    const g = gripAt(moment), view = deliveryView(), pose = {explode:0, jaws:g.jaws, tilt:g.tilt};
    poseFrom = performance.now()+(onPlanWas(previous) ? 1150 : 720);
    toCar(view,pose,previous);
    armReel();
    // The film plays once by itself, the first time the view is on stage; after that only when asked.
    const my = ++reelRun;
    if (!autoPlayed && !reduced.matches && !saver() && !query.has("calm") && !phone.matches)
      setTimeout(() => { if (mode==="gripper" && scene===3 && my===reelRun && reel.paused && !autoPlayed) { autoPlayed = true; playReel(); } }, 400);
  }
  function leaveDelivery() { reelRun++; reel.pause(); }
  showMoment(0); reelState();

  // ---- Algorithms, See: real camera frames with the box the record holds for each
  // Frames and boxes are those of vision/field-data.js (the Vision page's camera view), layer "integer": x0, y0, x1, y1 in the 240 px frame.
  const FRAMES = [[[96,88,160,152]], [[104,48,152,96]], [[84,108,172,196]], [[32,56,80,104],[152,56,208,112]]];
  const seeImage = $("see-img"), seeBoxes = $("see-box"), thumbs = [...document.querySelectorAll("#see-thumbs button")];
  let frame = 0, framesAsked = false;
  function loadFrames() {
    if (framesAsked) return; framesAsked = true;
    for (const button of thumbs) { const img = button.querySelector("img"); img.src = img.dataset.src; }
    showFrame(frame);
  }
  function showFrame(i) {
    frame = i;
    thumbs.forEach((button,k) => button.setAttribute("aria-pressed",String(k===i)));
    const img = thumbs[i].querySelector("img");
    if (framesAsked) seeImage.src = img.dataset.src;
    seeImage.alt = thumbs[i].querySelector("span").textContent;
    seeBoxes.innerHTML = FRAMES[i].map(([x0,y0,x1,y1]) => `<rect x="${x0}" y="${y0}" width="${x1-x0}" height="${y1-y0}"/>`).join("");
  }
  const frames = choice($("see-thumbs"),"frame",name => showFrame(Number(name)));
  showFrame(0);

  // ---- the field from above: the plan, the recorded paths, the car as a glyph on it (Task, Locate, Decide and Ability)
  const field = $("field"), plan = $("floor-plan");
  let run = 0, settleAt = 0, traces = null, loading = null, planDrawn = false, lapDone = false;
  /* The plan, in millimetres with north up, from the surveyed layout (ramp 390 to 3235 along the north wall,
     deck 1330 to 2295, baskets under the rail, low-basket notches in the end walls, the two start boxes). */
  const BEACON = {x:1812.5, y:1450-854, r:76}, CUBES = [[1190,1235],[1420,1350],[1610,1205],[2050,1215],[2245,1355],[2430,1225]];     // clear of the three point pills in Scoring at every size, phones included
  function drawPlan() {
    if (planDrawn) return; planDrawn = true;
    const Y = y => 1450-y, L = [];
    L.push('<clipPath id="plan-reveal"><rect id="plan-reveal-rect" x="-300" y="-300" width="0" height="2050"/></clipPath>');
    L.push('<g class="pl-detail">');
    for (let x = 390; x<=1330; x += 47) L.push(`<line class="pl-hatch" x1="${x}" y1="0" x2="${x}" y2="${Y(930)}"/>`);
    for (let x = 2295; x<=3235; x += 47) L.push(`<line class="pl-hatch" x1="${x}" y1="0" x2="${x}" y2="${Y(930)}"/>`);
    L.push(`<path class="pl-thin" d="M390 0V${Y(930)}H3235V0M1330 0V${Y(930)}M2295 0V${Y(930)}"/>`);
    L.push(`<path class="pl-thin" d="M560 ${Y(1190)}h560m-70 -45 70 45-70 45M3065 ${Y(1190)}h-560m70 -45-70 45 70 45"/>`);
    L.push(`<rect class="pl-thin" x="1330" y="${Y(930)}" width="965" height="20"/>`);
    for (const [a,b] of [[1357,1393],[1643,1679],[1947,1983],[2232,2268]]) L.push(`<rect class="pl-post" x="${a}" y="${Y(930)}" width="${b-a}" height="20"/>`);
    // Scene 2 names six places. Each part of a place carries data-place, so it can be lit; the raised strip and the two notches are drawn only when lit.
    L.push(`<rect class="tk-area" data-place="ramp" x="390" y="0" width="2845" height="${Y(930)}"/>`);
    L.push(`<rect class="tk-area" data-place="low" x="-70" y="${Y(789)}" width="70" height="128"/><rect class="tk-area" data-place="low" x="3600" y="${Y(789)}" width="70" height="128"/>`);
    L.push(`<rect class="pl-basket is-red" data-place="high" x="1410" y="${Y(930)}" width="205" height="130"/><rect class="pl-basket is-blue" data-place="high" x="2010" y="${Y(930)}" width="205" height="130"/>`);
    L.push(`<rect class="pl-dash" data-place="start" x="0" y="${Y(910)}" width="259" height="586"/><rect class="pl-dash" data-place="start" x="3341" y="${Y(973)}" width="259" height="617"/>`);
    // Loose cubes (a sketch: the rules place them at random and give no count) and the beacon where the simulator has it (sim-live/data/scene.json, field.beacon).
    L.push('<g class="tk-only">');
    for (const [x,y] of CUBES) L.push(`<rect class="tk-cube" data-place="cubes" x="${x-32}" y="${y-32}" width="64" height="64" rx="10" transform="rotate(${(x*7)%40-20} ${x} ${y})"/>`);
    L.push(`<g class="tk-rings"><circle class="tk-ring" cx="${BEACON.x}" cy="${BEACON.y}" r="150"/><circle class="tk-ring" cx="${BEACON.x}" cy="${BEACON.y}" r="112"/></g>`);
    L.push(`<circle class="tk-beacon" data-place="beacon" cx="${BEACON.x}" cy="${BEACON.y}" r="${BEACON.r}"/></g>`);
    L.push('<g class="pl-labels" id="plan-labels">');
    L.push('<text x="860" y="440" text-anchor="middle">Ramp</text><text x="1812" y="440" text-anchor="middle">Deck</text><text x="2765" y="440" text-anchor="middle">Ramp</text>');
    L.push(`<text class="pl-name-high" x="1812" y="${Y(930)+190}" text-anchor="middle">High baskets</text>`);
    L.push(`<text class="pl-name-low" x="-96" y="${Y(725)}" text-anchor="middle" transform="rotate(-90 -96 ${Y(725)})">Low basket</text><text class="pl-name-low" x="3696" y="${Y(725)}" text-anchor="middle" transform="rotate(90 3696 ${Y(725)})">Low basket</text>`);
    // Outside the wall, up from the field's lower corner: inside the field the lap's path ran through the word.
    L.push('<text x="-96" y="1450" text-anchor="start" transform="rotate(-90 -96 1450)">Start box</text>');
    L.push('</g></g>');
    L.push('<g clip-path="url(#plan-reveal)">');
    L.push(`<path class="pl-wall" d="M0 ${Y(789)}V0H3600V${Y(789)}M3600 ${Y(661)}V1450H0V${Y(661)}"/>`);
    L.push(`<path class="pl-wall" d="M0 ${Y(789)}h-70v128h70M3600 ${Y(789)}h70v128h-70"/>`);
    L.push('</g><g id="plan-route"></g><polyline class="pl-path" id="plan-trace" points=""/><g id="plan-dots"></g><g class="tk-only" id="plan-marks"></g>');
    plan.innerHTML = L.join("");
    // The plan's words come from the page (a hidden list), so the Chinese page names them through the usual build.
    const names = [...document.querySelectorAll("#plan-names span")].map(el => el.textContent);
    plan.querySelectorAll("#plan-labels text").forEach((text,i) => { if (names[i]) text.textContent = names[i]; });
  }
  function loadTraces() {
    return loading ||= fetch("simulation-results/course-traces.json").then(response => response.json()).then(data => {
      const all = {};
      for (const [name,record] of Object.entries(data.runs)) {
        // Distance and turning are summed over every sample; every fourth one is kept for drawing.
        const rows = record.track, points = [];
        let distance = 0, yaw = rows[0][3];
        rows.forEach((row,i) => {
          if (i) { distance += Math.hypot(row[1]-rows[i-1][1], row[2]-rows[i-1][2]); let d = (row[3]-yaw)%TAU; if (d>Math.PI) d -= TAU; else if (d<-Math.PI) d += TAU; yaw += d; }
          if (i%4===0 || i===rows.length-1) points.push({t:row[0], x:row[1], y:row[2], yaw, distance});
        });
        all[name] = {seconds:record.terminal, points};
      }
      traces = all;
    }).catch(() => { traces = {}; });
  }
  /* Size the plan to the stage and tell the HTML furniture where it lies. */
  function placeField() {
    const b = fieldBox();
    for (const [key,value] of Object.entries({"--fl":b.left, "--ft":b.top, "--fw":b.width, "--fh":b.height})) field.style.setProperty(key,value.toFixed(1)+"px");
    const labels = $("plan-labels");
    if (labels) {
      const tight = b.width<480;
      labels.setAttribute("font-size",(clamp(8.6/b.scale,.03,.11)*1000).toFixed(0)); labels.classList.toggle("is-tight",tight);
      // On a small plan the words are long beside the wall: "Low basket" then stands above its notch, clear of "Start box" below it.
      labels.querySelectorAll(".pl-name-low").forEach((text,i) => {
        const y = tight ? 631 : 725, x = i ? 3696 : -96;
        text.setAttribute("y",y); text.setAttribute("text-anchor",!tight ? "middle" : i ? "end" : "start"); text.setAttribute("transform",`rotate(${i ? 90 : -90} ${x} ${y})`);
      });
    }
    plan.style.setProperty("--dot",(2.2/b.scale*1000).toFixed(1));
    return fieldView();
  }
  function poseAt(trace, k) {
    const i = Math.min(trace.points.length-2,Math.floor(k)), u = k-i, a = trace.points[i], b = trace.points[i+1];
    const mix = (p,q) => p+(q-p)*u;
    return {t:mix(a.t,b.t), x:mix(a.x,b.x), y:mix(a.y,b.y), yaw:mix(a.yaw,b.yaw), distance:mix(a.distance,b.distance), i};
  }
  /* Draw the recorded path up to sample k (a fraction is allowed) and stand the car at its end. */
  function drawPath(trace, k) {
    const at = poseAt(trace,clamp(k,0,trace.points.length-1)), mm = p => `${(p.x*1000).toFixed(0)},${(1450-p.y*1000).toFixed(0)}`;
    $("plan-trace").setAttribute("points", trace.points.slice(0,at.i+1).map(mm).join(" ")+" "+mm(at));
    let dots = "";
    for (let j = 12; j<=at.i; j += 12) dots += `<circle class="pl-dot" cx="${(trace.points[j].x*1000).toFixed(0)}" cy="${(1450-trace.points[j].y*1000).toFixed(0)}"/>`;
    const holder = $("plan-dots"); if (holder.dataset.count!==String(dots.length)) { holder.innerHTML = dots; holder.dataset.count = String(dots.length); }
    stage.set({fx:at.x, fy:at.y, heading:at.yaw});
    return at;
  }
  function clearPath() { const trace = $("plan-trace"); if (trace) { trace.setAttribute("points",""); $("plan-dots").innerHTML = ""; $("plan-dots").dataset.count = ""; } }
  function showReads(at) {
    $("read-time").textContent = at.t.toFixed(1);
    $("read-distance").textContent = at.distance.toFixed(2);
    $("read-heading").textContent = String(Math.round((((at.yaw*180/Math.PI)%360)+360)%360)%360).padStart(3,"0");
  }
  /* Lay the plan on the stage and stand the car at `pose`; `then` runs once it has settled. From a car view the camera
     rises, the walls draw from the start box outward and the car shrinks into its box; from another plan it only slides. */
  function enterPlan(previous, then, pose) {
    field.hidden = false; drawPlan(); loadTraces();
    const fv = placeField(), my = ++run, to = pose || {...PARK}, rect = $("plan-reveal-rect");
    clearPath(); drawRoute(null);
    let wait = 0;
    if (reduced.matches || !previous) { stage.set({...fv, ...to, explode:0, jaws:0, tilt:0}); rect.setAttribute("width","4200"); settleAt = 0; }
    else if (onPlanWas(previous)) { stage.to({...fv, ...to, explode:0, jaws:0, tilt:0}, 500); rect.setAttribute("width","4200"); wait = 550; }
    else {
      stage.to({yaw:fv.yaw, pitch:fv.pitch}, 600);
      stage.to({explode:0, jaws:0, tilt:0}, 200);
      stage.to({size:fv.size, tx:fv.tx, ty:fv.ty, tz:fv.tz, shiftX:fv.shiftX, shiftY:fv.shiftY, ...to}, 700, {delay:400});
      rect.setAttribute("width","0");
      tween(600, 300, u => rect.setAttribute("width",(u*4200).toFixed(0)));
      wait = 1300;
    }
    settleAt = performance.now()+wait;
    setTimeout(() => { if (my===run) then(); }, wait);
  }
  // The plan and its furniture are in the page from the start (invisible), so their first appearance can fade like every later one.
  field.hidden = false; drawPlan();

  // ---- Algorithms, Locate: the recorded lap, replayed with its read-out
  function showLap(play) {
    const my = ++run; lapDone = false;
    clearPath();
    if (!traces) { loadTraces().then(() => { if (my===run && mode==="locate") showLap(play); }); return; }
    const trace = traces.lap; if (!trace) { lapDone = true; return; }
    const last = trace.points.length-1;
    if (!play || reduced.matches) { showReads(drawPath(trace,last)); lapDone = true; return; }
    $("read-time").textContent = "0.0"; $("read-distance").textContent = "0.00";
    const begin = performance.now(), long = 3500;
    const step = now => {
      if (my!==run || mode!=="locate") return;
      const u = clamp((now-begin)/long,0,1);
      showReads(drawPath(trace,u*last));
      if (u<1) requestAnimationFrame(step); else lapDone = true;
    };
    requestAnimationFrame(step);
  }

  // ---- Algorithms, Decide: Navigation's time budget from starting position 1, and the route the choice plans
  const BUDGET = globalThis.R6Budget, FIRST = BUDGET.first;
  const DECIDE_FROM = {fx:FIRST.position[0], fy:FIRST.position[1], heading:0};
  // Planned routes in millimetres: up the near ramp and along the deck to the far high basket (the basket the recorded
  // simulation run of this start scores in), or across the floor to the far low basket.
  const ROUTES = {high:[[115,750],[190,1170],[2110,1170],[2110,1010]], low:[[115,750],[400,725],[3440,725]]};
  let timeLeft = 40, routeDone = false;
  function drawRoute(name) {
    const holder = $("plan-route"); if (!holder) return;
    if (!name) { holder.innerHTML = ""; return; }
    const pts = ROUTES[name].map(([x,y]) => [x,1450-y]), [a,b] = pts.slice(-2), angle = Math.atan2(b[1]-a[1],b[0]-a[0]);
    const head = [2.6,-2.6].map(turn => `${(b[0]+70*Math.cos(angle+turn)).toFixed(0)} ${(b[1]+70*Math.sin(angle+turn)).toFixed(0)}`);
    holder.innerHTML = `<polyline class="pl-route" points="${pts.map(p => p.join(",")).join(" ")}"/><path class="pl-route-head" d="M${head[0]}L${b[0]} ${b[1]}L${head[1]}"/>`;
    if (!reduced.matches) holder.animate([{opacity:0},{opacity:1}],{duration:300});
  }
  function showCall() {
    const index = FIRST.clocks.indexOf(timeLeft), call = BUDGET.decide(timeLeft, FIRST.budget, FIRST.choices, index), way = call.high ? "high" : "low";
    body.dataset.call = way;
    // the unit is the page's own word for it (the buttons carry it), so the Chinese page needs no second table
    const chosen = $("time-picks").querySelector(`[data-left="${timeLeft}"]`).textContent, unit = chosen.replace(/^[\d.\s]+/,"");
    $("decide-left").textContent = chosen;
    say($("decide-call"),way); say($("fig-word"),call.high ? "spare" : "short");
    for (const [id,ms] of [["fig-needs",call.budget],["fig-has",call.left],["fig-margin",call.difference]]) $(id).textContent = BUDGET.seconds(ms)+" "+unit;
    // The bar's scale is Navigation's: 55 s across.
    const meter = $("decide-bar"); meter.style.setProperty("--needed",(call.budget/550).toFixed(2)+"%"); meter.style.setProperty("--available",(call.left/550).toFixed(2)+"%");
    if (mode==="decide") { drawRoute(way); routeDone = true; }
  }
  const times = choice($("time-picks"),"left",name => { timeLeft = Number(name); routeDone = false; showCall(); });
  showCall();

  // ---- scene 2, Task: the plan with six named places (Field), the beacon's switch (Scoring) and the checkoff table
  const tk = $("task-stage"), tkCap = $("task-cap"), tkDef = $("task-def"), tkChips = [...document.querySelectorAll("#task-chips .tk-chip")];
  /* Where each place's numbered mark stands on the plan, in its millimetres. The low baskets' marks stand outside the end
     walls, 11 px beyond the notch (a third number is an offset in pixels of the screen, so the mark clears the notch at every size). */
  const NOTCH = 70, DISC = 11;                                   // the notch's depth in millimetres; a disc's radius with its ring, in pixels
  const PLACES = {start:{n:1, at:[[130,1050],[3470,1020]]}, cubes:{n:2, at:[[1830,1300]]}, low:{n:3, at:[[-NOTCH,725,-DISC],[3600+NOTCH,725,DISC]]},
    ramp:{n:4, at:[[1812,250]]}, high:{n:5, at:[[1512,770],[2112,770]]}, beacon:{n:6, at:[[1812.5,770]]}};
  let shownPlace = "", pinnedPlace = "", liveKind = "high";
  const SVG = "http://www.w3.org/2000/svg";
  // The rail's current entry stands further left than the others. Its number's place is worked out from the entry's right
  // edge, which stands still (the entry's 30 px rule grows over .2 s on a scene change).
  function railNumberLeft() {
    const now = document.querySelector("#scene-rail a .ov-rail-n"), entry = now && now.offsetWidth ? now.parentElement : null;
    return entry ? entry.getBoundingClientRect().right-30-(parseFloat(getComputedStyle(entry).columnGap) || 9)-now.offsetWidth : Infinity;
  }
  /* The group on the stage: the caption, the plan, and a panel as wide as the plan, centred in the stage's height.
     The marks at the low baskets reach past the end walls by the notch and two discs' radii: they keep 3 px from the
     stage's left edge and 12 px from the rail's numbers, and the plan gives up the width. The panel takes the height it
     needs and the plan what is left, so in Checkoff the plan is small above the table (never under 55 % of its full width). */
  function taskBox() {
    const W = canvas.clientWidth, H = canvas.clientHeight, ratio = FIELD.length/FIELD.width, small = phone.matches, b = box.getBoundingClientRect();
    const edge = small ? 3 : Math.max(102, b.right-railNumberLeft()+12);                        // what the right-hand mark keeps clear
    const full = Math.max(160, Math.floor((W-3-edge-4*DISC)/(1+2*NOTCH/(FIELD.length*1000)))), left = Math.round(3+2*DISC+full*NOTCH/(FIELD.length*1000));
    tk.style.setProperty("--tk-l",left+"px"); tk.style.setProperty("--tk-w",full.toFixed(1)+"px");
    tk.classList.toggle("is-tight", !small && full<480);                   // a narrow desktop stage: the chips' names go down one step
    tk.style.setProperty("--tk-cw",(W-left-edge).toFixed(1)+"px");       // the caption may run on past the plan's corner, as far as the right-hand mark does
    const panel = tk.querySelector(`.tk-panel[data-view="${brief}"]`);
    // Field: the line under the chips keeps the height of the longest definition at this width, so choosing a place moves nothing.
    if (brief==="field") {
      const lines = [...tkDef.children], was = lines.map(line => line.hidden);
      tkDef.style.minHeight = "0"; for (const line of lines) line.hidden = false;
      const tallest = Math.max(...lines.map(line => line.offsetHeight));
      lines.forEach((line,i) => { line.hidden = was[i]; }); tkDef.style.minHeight = tallest+"px";
    }
    // On phones the plan in Checkoff keeps the place it has in Scoring (it does not move between the two), and the total stands 16 px under it.
    const stands = small && brief==="checkoff" ? tk.querySelector('.tk-panel[data-view="scoring"]') : panel, heightOf = el => { const was = el.hidden; el.hidden = false; const h = el.offsetHeight; el.hidden = was; return h; };
    const capH = small ? 0 : tkCap.offsetHeight+12, panelH = stands ? heightOf(stands) : 0, gap = !panelH ? 0 : small ? 12 : brief==="checkoff" ? 18 : 26;
    const room = H-capH-gap-panelH-(small ? 16 : 36);
    const width = Math.max(Math.min(full, room*ratio), full*.55), height = width/ratio;
    const top = Math.max(small ? 8 : 16, (H-capH-height-gap-panelH)/2)+capH;
    tk.style.setProperty("--tk-c",(top-capH).toFixed(1)+"px"); tk.style.setProperty("--tk-t",(top+height+(stands===panel ? gap : 16)).toFixed(1)+"px");
    return {left:left+(full-width)/2, top, width, height, scale:width/FIELD.length};
  }
  /* The marks of the chosen view, drawn on the plan in pixels of the screen (each stands at --x, --y and is scaled by --mm):
     numbered discs in Field, point pills in Scoring, none in Checkoff. */
  const taskWord = key => document.querySelector(`#task-words [data-k="${key}"]`)?.textContent || "";
  function drawMarks() {
    const holder = $("plan-marks"); if (!holder) return;
    holder.textContent = "";
    const mark = (cls, x, y) => { const g = document.createElementNS(SVG,"g"); g.setAttribute("class","tk-mark "+cls); g.style.setProperty("--x",x+"px"); g.style.setProperty("--y",y+"px"); holder.append(g); return g; };
    if (brief==="field") for (const [name,spec] of Object.entries(PLACES)) for (const [x,y,dx=0] of spec.at) {
      const g = mark("tk-disc",x,y); g.dataset.mark = name;
      g.innerHTML = `<circle r="10" cx="${dx}"/><text x="${dx}" y="4.2">${spec.n}</text>`;
    }
    if (brief==="scoring") {
      const high = liveKind==="high";
      for (const [x,y,live,align] of [[BEACON.x,790,high,"middle"],[40,890,!high,"start"],[3560,890,!high,"end"]]) {
        const g = mark("tk-pill"+(live ? " is-live" : ""),x,y); g.dataset.align = align;
        g.innerHTML = '<rect height="22" rx="11"/><text y="15.2"></text>'; g.lastChild.textContent = taskWord(live ? "five" : "one");
      }
      sizePills();
      if (!reduced.matches && mode==="task") holder.animate([{opacity:0},{opacity:1}],{duration:200});
    }
    for (const el of plan.querySelectorAll("[data-place]")) {
      el.classList.toggle("is-live", brief==="scoring" && el.dataset.place===liveKind);
      el.classList.toggle("is-lit", brief==="field" && !!shownPlace && el.dataset.place===shownPlace);
    }
    for (const disc of holder.querySelectorAll(".tk-disc")) disc.classList.toggle("is-dim", !!shownPlace && disc.dataset.mark!==shownPlace);
    body.dataset.beacon = brief==="scoring" ? liveKind : brief==="field" && shownPlace==="beacon" ? "lit" : "off";
  }
  // A pill is as wide as its words, which differ between the two languages and arrive with the fonts.
  function sizePills() {
    for (const g of document.querySelectorAll("#plan-marks .tk-pill")) {
      const text = g.lastChild, rect = g.firstChild, w = Math.ceil(text.getComputedTextLength())+16, x = {middle:-w/2, start:0, end:-w}[g.dataset.align];
      rect.setAttribute("width",w); rect.setAttribute("x",x); text.setAttribute("x",x+w/2);
    }
  }
  document.fonts?.ready.then(sizePills);
  /* Field: a place is shown while the pointer or the focus is on its chip or its mark, and stays when it is pinned
     (click, tap, Enter or Space). The same chip again, or Escape, lets go. */
  function lightPlace(name) {
    shownPlace = name || "";
    for (const chip of tkChips) chip.classList.toggle("is-on", chip.dataset.place===shownPlace);
    for (const line of tkDef.children) line.hidden = line.dataset.place!==shownPlace;
    for (const el of plan.querySelectorAll("[data-place]")) el.classList.toggle("is-lit", brief==="field" && !!shownPlace && el.dataset.place===shownPlace);
    for (const disc of document.querySelectorAll("#plan-marks .tk-disc")) disc.classList.toggle("is-dim", !!shownPlace && disc.dataset.mark!==shownPlace);
    body.dataset.beacon = brief==="scoring" ? liveKind : brief==="field" && shownPlace==="beacon" ? "lit" : "off";
  }
  function pinPlace(name) {
    pinnedPlace = name || "";
    for (const chip of tkChips) chip.setAttribute("aria-pressed",String(chip.dataset.place===pinnedPlace));
    lightPlace(pinnedPlace);
  }
  for (const chip of tkChips) {
    const name = chip.dataset.place;
    chip.addEventListener("pointerenter",e => { if (e.pointerType==="mouse") lightPlace(name); });
    chip.addEventListener("pointerleave",e => { if (e.pointerType==="mouse") lightPlace(pinnedPlace); });
    chip.addEventListener("focus",() => { if (chip.matches(":focus-visible")) lightPlace(name); });
    chip.addEventListener("blur",() => lightPlace(pinnedPlace));
    chip.addEventListener("click",() => pinPlace(pinnedPlace===name ? "" : name));
  }
  plan.addEventListener("pointerover",e => { const disc = e.target.closest?.(".tk-disc"); if (disc && e.pointerType==="mouse") lightPlace(disc.dataset.mark); });
  plan.addEventListener("pointerout",e => { if (e.target.closest?.(".tk-disc") && e.pointerType==="mouse") lightPlace(pinnedPlace); });
  plan.addEventListener("click",e => { const disc = e.target.closest?.(".tk-disc"); if (disc) pinPlace(pinnedPlace===disc.dataset.mark ? "" : disc.dataset.mark); });
  addEventListener("keydown",e => { if (e.key==="Escape" && mode==="task" && (pinnedPlace || shownPlace)) pinPlace(""); });
  /* Scoring: the visitor says what the beacon says. The live kind of basket fills at both ends and takes the five. */
  const beaconSwitch = choice($("beacon-switch"),"kind",name => { liveKind = name; drawMarks(); });
  /* Checkoff: each bar is filled by its own fraction, read from the row. */
  for (const cell of document.querySelectorAll("#task-check .tk-r")) {
    const [got,of] = cell.textContent.split("/").map(Number), bar = cell.querySelector(".tk-bar b");
    if (bar && of) bar.style.width = (got/of*100).toFixed(0)+"%";
  }
  /* The table and the competition line stand in the stage's panel on desktop and in the text on phones, where the stage is small. */
  function homeBrief() {
    const small = phone.matches;
    $(small ? "task-check-home" : "task-check-slot").append($("task-check"));
    $(small ? "task-match-home" : "task-match-slot").append($("task-match"));
    // on phones the Checkoff view's stage carries the total under the plan; it is on the page once
    const total = document.querySelector("#task .tk-total, #task-stage .tk-total"), note = $("task-check").querySelector(".tk-total-note");
    if (total) { if (small) $("task-check-slot").append(total); else note.before(total); }
  }
  homeBrief();
  /* Show the chosen view: its panel, its marks, and the plan at the size that view leaves it. */
  function showBrief(moved) {
    body.dataset.brief = brief;
    for (const panel of tk.querySelectorAll(".tk-panel")) panel.hidden = panel.dataset.view!==brief;
    drawMarks();
    if (moved && mode==="task") {
      const view = placeField();
      if (reduced.matches) { stage.set(view); return; }
      stage.to(view,400);
      // the plan changes size under the new panel: the panel waits for it
      tk.querySelector(`.tk-panel[data-view="${brief}"]`)?.animate([{opacity:0},{opacity:0, offset:.6},{opacity:1}],{duration:500});
    }
  }
  const taskSwitch = choice($("task-switch"),"view",(name,by) => { brief = name; showView("task",name); if (by==="hand") address(name); showBrief(true); });

  // ---- Ability: the real film and the simulated run of the same task, side by side
  const REAL = "media/real-car/2026-12/", SHOW = "simulation-results/iterations/2026-12-05-showcase-7e4e12b2/";
  /* What the repo holds for each task. `open` is the window a film opens on (seconds), `marks` its seek marks; both were
     read from the films to the second. A simulated side is a recorded path (drawn on the plan) or a film. */
  const TASKS = {
    1:{real:{film:REAL+"wall-lap", length:60, open:[26,44], marks:[0,28,44]}, sim:{path:"lap", open:"ramp", marks:["start","ramp",null]}},
    2:{real:{film:REAL+"high-basket", length:83.2, open:[63,81], marks:[20,63,74]}, sim:{film:SHOW+"highgoal-blue-s0", length:23.1}},
    3:{real:{film:REAL+"cube-hunt", length:116.2, open:[87,105], marks:[0,88,96]}, sim:{film:SHOW+"cubes-blue-s1", length:94, open:[10,28]}},
    4:{sim:{path:"beacon_goal"}},
  };
  const pair = $("pair"), pairPlay = $("pair-play"), pairLength = $("pair-length"), markButtons = [...document.querySelectorAll("#pair-marks button")];
  const sides = {
    real:{video:$("real-video"), clock:$("real-clock"), spec:null, bound:null, begun:false, held:false},
    sim:{video:$("sim-video"), clock:$("sim-clock"), spec:null, bound:null, begun:false, held:false, at:0, running:false},
  };
  let task = 1, sideWish = "both", speed = 1, ticking = false, lastTick = 0;
  const SECONDS = document.querySelector("#reads small")?.textContent || "s";       // the page's own word for the unit (秒 on the Chinese page)
  /* Where a recorded path opens and where a seek mark puts it, in the run's own seconds. The film of the lap opens two
     seconds before the car drives onto the ramp, so the path opens two seconds before its run does the same; the two
     sides then show the same place when Play starts them. "start" is the start box. A mark the run has no place for is null. */
  function pathTime(trace, place) {
    if (place==="start" || !trace) return 0;
    if (place==="ramp") { const on = trace.points.find(p => p.y>.93 && p.x>.39 && p.x<3.235); return on ? Math.max(0,on.t-2) : 0; }
    return null;
  }
  const simTrace = () => { const sim = sides.sim; return sim.spec?.path ? traces?.[sim.spec.path] : null; };
  /* Put the simulated path at a time of its run: the path is drawn up to there and the car stands on its end. */
  function standSim(seconds) {
    const sim = sides.sim, trace = simTrace(); if (!trace) return;
    sim.at = clamp(seconds,0,trace.seconds);
    if (mode==="ability" && planShown() && planWas) { if (sim.at>0) drawPath(trace, sim.at/trace.seconds*(trace.points.length-1)); else { clearPath(); stage.set({fx:trace.points[0].x, fy:trace.points[0].y, heading:trace.points[0].yaw}); } }
    clocks();
  }
  const sideNow = () => TASKS[task].real ? sideWish : "sim";
  function planShown() { return !!TASKS[task].sim.path && sideNow()!=="real"; }
  const word = (n,key) => document.querySelector(`#pair-words [data-task="${n}"] [data-k="${key}"]`)?.textContent || "";
  const shows = name => name==="real" ? sideNow()!=="sim" : sideNow()!=="real";
  /* Give a side its film. Nothing is fetched here: the film has preload none, and its poster waits until the scene is near. */
  function setFilm(side, spec) {
    const v = side.video;
    v.pause(); side.spec = spec || null; side.bound = null; side.begun = false; side.held = false;
    if (!spec || !spec.film) { if (v.dataset.film) { delete v.dataset.film; v.removeAttribute("src"); v.removeAttribute("poster"); v.load(); } return; }
    if (v.dataset.film!==spec.film) { v.dataset.film = spec.film; v.preload = "none"; v.removeAttribute("poster"); v.src = spec.film+".mp4"; }
    posters();
  }
  function posters() {
    if (scene<5) return;
    for (const side of Object.values(sides)) if (side.video.dataset.film && !side.video.poster) side.video.poster = side.video.dataset.film+".jpg";
  }
  /* Play a film from a time, to a bound or to its end. The browser fetches from that time on, not the whole file. */
  function startFilm(side, from, bound) {
    const v = side.video; side.begun = true; side.held = false; side.bound = bound;
    const go = () => { if (side.spec && v.dataset.film===side.spec.film) { v.currentTime = from; v.playbackRate = speed; v.play().catch(() => {}); } };
    if (v.readyState>=1) go(); else { v.addEventListener("loadedmetadata",go,{once:true}); v.preload = "metadata"; v.load(); }
    tick();
  }
  const filmPlaying = side => !!side.spec?.film && !side.video.paused && !side.video.ended;
  const anyPlaying = () => (shows("real") && filmPlaying(sides.real)) || (shows("sim") && (filmPlaying(sides.sim) || sides.sim.running));
  // The side whose opening window has run out, if one has: the Play button then offers the whole film.
  const heldSide = () => shows("real") && sides.real.held ? sides.real : shows("sim") && sides.sim.held ? sides.sim : null;
  function pairState() {
    const playing = anyPlaying(), held = !playing && heldSide();
    say(pairPlay, playing ? "pause" : held ? "full" : sideNow()==="both" ? "both" : "one");
    pairLength.hidden = !held; if (held) pairLength.textContent = " · "+stamp(held.spec.length);
    pairPlay.setAttribute("aria-pressed",String(playing));
    const real = sides.real;
    let current = -1; if (real.spec && real.begun) real.spec.marks.forEach((time,i) => { if (time<=real.video.currentTime+.05) current = i; });
    markButtons.forEach((button,i) => { if (i===current) button.setAttribute("aria-current","true"); else button.removeAttribute("aria-current"); });
  }
  function clocks() {
    const real = sides.real, sim = sides.sim;
    if (real.spec) real.clock.textContent = stamp(real.begun ? real.video.currentTime : real.spec.open[0]);
    if (sim.spec?.film) sim.clock.textContent = stamp(sim.begun ? sim.video.currentTime : (sim.spec.open||[0])[0]);
    else if (sim.spec?.path) { const trace = traces?.[sim.spec.path]; sim.clock.innerHTML = sim.at.toFixed(1)+(trace ? `<span> / ${trace.seconds.toFixed(1)}</span> ` : " ")+SECONDS; }
  }
  /* One clock drives what plays: films are checked against their bounds, the path is drawn at true speed times the chosen rate. */
  function tick() {
    if (ticking) return; ticking = true; lastTick = performance.now();
    const step = now => {
      const dt = Math.min(.1,(now-lastTick)/1000); lastTick = now;
      for (const side of Object.values(sides)) if (side.spec?.film && side.bound!==null && side.video.currentTime>=side.bound && !side.video.paused) { side.video.pause(); side.held = true; }
      const sim = sides.sim;
      if (sim.running) {
        const trace = traces?.[sim.spec.path];
        if (trace) {
          sim.at = Math.min(trace.seconds, sim.at+dt*speed);
          if (mode==="ability" && planShown()) drawPath(trace, sim.at/trace.seconds*(trace.points.length-1));
          if (sim.at>=trace.seconds) sim.running = false;
        }
      }
      clocks(); pairState();
      if (anyPlaying() || Object.values(sides).some(side => side.begun && side.video.seeking)) requestAnimationFrame(step); else ticking = false;
    };
    requestAnimationFrame(step);
  }
  function pausePair() {
    for (const side of Object.values(sides)) if (side.spec?.film) side.video.pause();
    sides.sim.running = false; clocks(); pairState();
  }
  /* Play: both sides start together, each from where it stands, and that is all it promises. A film that has not begun
     opens on its window; after the window has run out, one press plays everything from the start to the end. */
  function pressPlay() {
    if (anyPlaying()) { pausePair(); return; }
    const full = !!heldSide();
    for (const name of ["real","sim"]) {
      const side = sides[name]; if (!shows(name) || !side.spec) continue;
      if (side.spec.film) {
        const v = side.video, open = side.spec.open;
        if (full || (side.begun && v.ended)) startFilm(side,0,null);
        else if (!side.begun) startFilm(side, open ? open[0] : 0, open ? open[1] : null);
        else { v.playbackRate = speed; v.play().catch(() => {}); }
      } else {
        const trace = traces?.[side.spec.path]; if (!trace) { loadTraces(); continue; }
        if (full || side.at>=trace.seconds-.01) standSim(0);
        side.begun = true; side.running = true;
      }
    }
    tick();
  }
  pairPlay.addEventListener("click",pressPlay);
  // A seek mark belongs to the real film: it plays on from its time with no end bound.
  // Where the recorded run passes the same place (the start box, the ramp foot), the simulated side goes there too.
  markButtons.forEach((button,i) => button.addEventListener("click",() => {
    const real = sides.real, sim = sides.sim; if (!real.spec) return;
    startFilm(real, real.spec.marks[i], null);
    const there = shows("sim") && sim.spec?.path && sim.spec.marks ? pathTime(simTrace(), sim.spec.marks[i]) : null;
    if (there!==null && simTrace()) { standSim(there); sim.begun = true; sim.running = true; tick(); }
  }));
  for (const side of Object.values(sides)) {
    side.video.addEventListener("ended",() => { side.held = false; pairState(); });
    side.video.addEventListener("pause",pairState); side.video.addEventListener("play",() => { pairState(); tick(); });
    side.video.addEventListener("seeked",() => { clocks(); pairState(); });
    side.video.parentElement.addEventListener("click",() => { if (filmPlaying(side)) side.video.pause(); else pressPlay(); });
  }
  const speeds = choice($("pair-speed"),"speed",name => { speed = Number(name); for (const side of Object.values(sides)) side.video.playbackRate = speed; });
  /* Fit the pair to the stage: both pictures grow in the same ratio with the stage's height, the controls keep their size. */
  function layPair() {
    const W = canvas.clientWidth, H = canvas.clientHeight;
    if (phone.matches) { pair.style.removeProperty("--k"); return; }
    let k = clamp(Math.min((H-196)/449,(W-134)/500),.55,1.9);
    pair.style.setProperty("--k",k.toFixed(3));
    // Where the mark names take two lines or the caption its own line, the pictures give up the height.
    for (let i = 0; i<3 && mode==="ability"; i++) {
      const over = Math.max(...[...pair.children].map(el => el.getBoundingClientRect().bottom))-pair.getBoundingClientRect().bottom;
      if (over<=.5 || k<=.55) break;
      k = Math.max(.55, k-(over+2)/449); pair.style.setProperty("--k",k.toFixed(3));
    }
  }
  /* Set the pair for the chosen task and side: pictures, captions, marks, clocks. Nothing plays. */
  function armPair() {
    const t = TASKS[task], side = sideNow();
    pausePair();
    body.dataset.side = side; body.dataset.task = String(task); body.dataset.lower = t.sim.path ? "plan" : "film";
    for (const button of sideSwitch.buttons) button.hidden = !t.real && button.dataset.view!=="sim";
    sideSwitch.show(side);
    setFilm(sides.real, side!=="sim" ? t.real : null);
    setFilm(sides.sim, side!=="real" && t.sim.film ? t.sim : null);
    sides.sim.spec = side!=="real" ? t.sim : null; sides.sim.running = false;
    if (!t.sim.film) sides.sim.begun = false;
    sides.sim.at = pathTime(simTrace(), sides.sim.spec?.open) || 0;
    $("sim-box").hidden = !t.sim.film;
    $("real-cap").textContent = word(task,"real");
    // A recorded path's caption ends with the run's length; the clock beside it already reads "0.0 / 47.3 s", so the caption leaves it out.
    const simWords = word(task,"sim"), cut = t.sim.path ? simWords.lastIndexOf(" · ") : -1;
    $("sim-cap").textContent = cut>0 ? simWords.slice(0,cut) : simWords;
    sides.real.video.setAttribute("aria-labelledby","task-name-"+task); sides.sim.video.setAttribute("aria-labelledby","task-name-"+task);
    markButtons.forEach((button,i) => {
      button.hidden = !t.real; if (!t.real) return;
      button.firstElementChild.textContent = stamp(t.real.marks[i]); button.lastElementChild.textContent = word(task,"m"+(i+1));
    });
    $("task-step").textContent = stepText.replace("1",String(task));
    for (const label of document.querySelectorAll("#task-list .ov-task")) label.classList.toggle("is-on", label.querySelector("input").value===String(task));
    layPair(); clocks(); pairState();
    body.dataset.plan = onPlan(mode) ? "on" : "off";
  }
  const stepText = $("task-step").textContent;
  /* The stage under the pair: the plan with the car at the start of the recorded path, or nothing (two films). */
  function stageForTask(previous, wasPlan) {
    if (!planShown()) { run++; planWas = false; return; }
    const trace = traces?.[TASKS[task].sim.path], from = trace ? poseAt(trace, sides.sim.at/trace.seconds*(trace.points.length-1)) : null;
    const pose = from ? {fx:from.x, fy:from.y, heading:from.yaw} : {...PARK};
    if (wasPlan===false) { planWas = false; previous = ""; }              // the plan was not showing: it is laid at once, under the fade
    // The recorded paths may still be on their way: the side takes its opening time once they are in.
    enterPlan(previous, () => { planWas = true; loadTraces().then(() => { if (mode==="ability" && planShown() && !sides.sim.begun && !sides.sim.running) standSim(pathTime(simTrace(), sides.sim.spec?.open) || 0); }); clocks(); }, pose);
  }
  function enterAbility(previous) { armPair(); stageForTask(previous); }
  function pickTask(n) {
    if (n===task) return;
    const wasPlan = planShown();
    task = n;
    for (const radio of document.querySelectorAll('#task-list input')) radio.checked = radio.value===String(n);
    armPair();
    if (mode==="ability") stageForTask("ability", wasPlan);
  }
  for (const radio of document.querySelectorAll('#task-list input')) radio.addEventListener("change",() => { if (radio.checked) pickTask(Number(radio.value)); });
  $("task-prev").addEventListener("click",() => pickTask((task+2)%4+1));
  $("task-next").addEventListener("click",() => pickTask(task%4+1));
  const sideSwitch = choice($("side-switch"),"view",name => {
    if (!TASKS[task].real) return;
    const wasPlan = planShown(); sideWish = name; armPair();
    if (mode==="ability") stageForTask("ability", wasPlan);
  });

  // ---- the scene switches (scene 2 has its own above)
  const mechSwitch = choice($("mech-switch"),"view",(name,by) => { mech = name; showView("mechanical",name); if (by==="hand") address(name); if (scene===3) setMode(); });
  const algoSwitch = choice($("algo-switch"),"view",(name,by) => { algo = name; showView("algorithms",name); if (by==="hand") address(name); if (scene===5) setMode(); });

  // ---- the project film: a player over the page, opened from scene 1, the last scene and the old #summary address
  const player = $("summary"), playerVideo = $("player-video"), playerButtons = [...player.querySelectorAll("[data-time]")];
  let playerFrom = null;
  function openPlayer(from) {
    if (player.open || !player.showModal) return false;
    playerFrom = from || null;
    // Captions follow the page's language; the visitor can still switch them in the video's own menu.
    const lang = document.documentElement.lang.startsWith("zh") ? "zh" : "en";
    for (const track of playerVideo.textTracks) if (track.kind==="captions") track.mode = track.language===lang && lang==="zh" ? "showing" : "disabled";
    if (playerVideo.preload==="none") playerVideo.preload = "metadata";
    reel.pause(); pausePair(); endTour("stopped");
    player.showModal(); $("player-close").focus();
    return true;
  }
  for (const id of ["watch-film","watch-film-2"]) $(id).addEventListener("click",e => { if (openPlayer(e.currentTarget)) e.preventDefault(); });
  $("player-close").addEventListener("click",() => player.close());
  player.addEventListener("click",e => { if (e.target===player) player.close(); });   // a click on the backdrop
  player.addEventListener("close",() => {
    playerVideo.pause();
    if (location.hash==="#summary") history.replaceState(null,"",location.pathname+location.search);
    if (playerFrom) playerFrom.focus({preventScroll:true});
  });
  for (const button of playerButtons) button.addEventListener("click",() => { playerVideo.currentTime = Number(button.dataset.time); playerVideo.play().catch(() => {}); });
  playerVideo.addEventListener("timeupdate",() => {
    let current = null; for (const button of playerButtons) if (Number(button.dataset.time)<=playerVideo.currentTime+.05) current = button;
    for (const button of playerButtons) { if (button===current) button.setAttribute("aria-current","true"); else button.removeAttribute("aria-current"); }
  });
  /* Addresses. The scenes were renamed in the rework and the old names still arrive; a view inside a scene has an
     address of its own; #summary was the film and #drive the simulator card. */
  const FORWARD = {"#delivery":"#mechanical", "#inside":"#electrical", "#robot":"#electrical", "#tasks":"#ability", "#abilities":"#ability"};
  const VIEW_AT = {"#task-scoring":[() => taskSwitch,"scoring","task"], "#task-checkoff":[() => taskSwitch,"checkoff","task"],
    "#mechanical-wheels":[() => mechSwitch,"wheels","mechanical"], "#mechanical-decks":[() => mechSwitch,"decks","mechanical"],
    "#algorithms-locate":[() => algoSwitch,"locate","algorithms"], "#algorithms-decide":[() => algoSwitch,"decide","algorithms"]};
  function land() {
    const hash = location.hash;
    if (hash==="#summary") openPlayer($("watch-film"));
    else if (hash==="#drive") { $("sections").scrollIntoView(); $("drive").focus({preventScroll:true}); }
    else if (FORWARD[hash]) { history.replaceState(null,"",location.pathname+location.search+FORWARD[hash]); $(FORWARD[hash].slice(1)).scrollIntoView(); queue(); }
    else if (VIEW_AT[hash]) { const [which,name,panel] = VIEW_AT[hash]; which().pick(name,"address"); $(panel).scrollIntoView(); queue(); }
  }
  addEventListener("hashchange",land);

  // ---- which scene is on stage
  const panels = [...document.querySelectorAll("[data-scene]")].filter(el => el!==body);
  const rail = [...document.querySelectorAll("#scene-rail a")], sceneHash = rail.map(a => a.hash);
  const header = document.querySelector(".project-nav");
  function measure() {
    const root = document.documentElement;
    if (header) root.style.setProperty("--bar",header.offsetHeight+"px");
    // The gripper scrubber is laid along the foot of the stage from its text panel, so it needs the stage's sides.
    const b = box.getBoundingClientRect();
    root.style.setProperty("--stage-l",b.left.toFixed(1)+"px"); root.style.setProperty("--stage-r",(root.clientWidth-b.right).toFixed(1)+"px");
    // "Drag to turn" stands above the hero caption however many lines the caption takes.
    const heroCap = box.querySelector('.ov-caption[data-for="hero"]'); if (heroCap && heroCap.offsetHeight) box.style.setProperty("--hero-cap",heroCap.offsetHeight+"px");
  }
  let queued = false;
  /* The scene is read from where the panels stand, every time: on scroll, on load, when fonts arrive and when the stage
     or the column changes size. Nothing depends on one early reading of a layout that is not final yet. */
  function watch() {
    queued = false;
    const b = box.getBoundingClientRect();
    // Desktop: a panel is on stage once its top has passed 55 % of the window. Phone: once it has passed the middle of
    // what shows under the pinned stage. The last scene waits on phones until the stage starts to leave, so the stage
    // never stands empty above the doors.
    const under = Math.min(innerHeight, Math.max(0,b.bottom));
    const stacked = phone.matches && b.width>=innerWidth*.9;
    const line = stacked ? under+(innerHeight-under)*.45 : innerHeight*.55;
    let next = 1;
    for (const panel of panels) {
      const n = Number(panel.dataset.scene), top = panel.getBoundingClientRect().top;
      if (top<=(n===7 ? (stacked ? b.top+b.height : innerHeight*.62) : line)) next = n;
    }
    if (scrollY<=2) next = 1;
    setScene(next);
  }
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(watch); } };
  addEventListener("scroll",queue,{passive:true});
  /* A resize keeps the scene and refits it; only a change between the phone and desktop layouts plays the entry again. */
  function refit() {
    measure(); layPair();
    if (onPlan(mode)) stage.set(placeField());
    else if (mode==="gripper") { placeDelivery(); stage.set(deliveryView()); }
    else if (mode==="wheels") stage.set(wheelsView()); else if (mode==="decks") stage.set(decksView());
    else if (mode==="electrical") stage.set(electricalView(true)); else if (mode==="see") stage.set(seeView());
    else if (mode==="hero") stage.to({shiftX:-railRoom()},200);
    syncFloor(); placeSense(); placeDecks(); queue();
  }
  addEventListener("resize",refit);
  phone.addEventListener("change",() => { homeBrief(); setMode(true); offerTour(); queue(); });
  reduced.addEventListener("change",() => offerTour());
  if (header) new ResizeObserver(measure).observe(header);
  let boxSize = "";
  new ResizeObserver(() => { const size = box.clientWidth+"x"+box.clientHeight; if (size!==boxSize) { boxSize = size; if (scene) refit(); } }).observe(box);
  new ResizeObserver(queue).observe($("ov"));
  /* Ability asks for nothing until Algorithms is on stage; the camera frames and the recorded paths wait for Electrical. */
  function nearby() {
    if (scene>=4 && scene<7) { loadFrames(); loadTraces(); }
    if (scene>=5) posters();
  }

  /* ---- the tour: the visitor's own actions, pressed by a clock (round 03, task-scene.md section 7; 57.2 s). It shows the
     field and flips the beacon, plays nine and a half seconds of the gripper film, chooses Wheels and Decks, lets the sensor
     sketch draw, chooses a camera frame, Locate and Decide, and plays Ability at true speed; nothing else. Each step waits for the page to finish the one before (with a limit, so
     it cannot hang). Any input stops it, and the input still does what it would have done.
     Offered on the desktop frame with a live stage and motion allowed; ?tour=0 ships the plain Start link. */
  const tourButton = $("tour"), tourStop = $("tour-stop");
  let touring = 0, tourRuns = 0, tourTop = 0, tourGlide = null;
  const tourFits = () => live && !phone.matches && !reduced.matches && !saver() && query.get("tour")!=="0";
  function offerTour() {
    const on = tourFits();
    if (!on && touring) { endTour("stopped"); return; }
    if (on) { tourButton.setAttribute("role","button"); tourButton.setAttribute("aria-pressed",String(!!touring)); }
    else { tourButton.removeAttribute("role"); tourButton.removeAttribute("aria-pressed"); }
    const wordNow = !on ? "start" : touring ? "stop" : "tour";
    for (const el of tourButton.querySelectorAll("[data-word]")) {
      const show = el.dataset.word===wordNow;
      if (show && el.hidden) el.animate([{opacity:0},{opacity:1}],{duration:150});
      el.hidden = !show;
    }
  }
  const tourSay = name => { $("tour-status").textContent = $("tour-words").querySelector(`[data-word="${name}"]`).textContent; };
  function endTour(how, by) {
    if (!touring) return;
    touring = 0;
    tourStop.animate([{opacity:1},{opacity:0}],{duration:200}).finished.then(() => { if (!touring) tourStop.hidden = true; });
    offerTour(); tourSay(how);
    // Stopped on the way to the last scene by something that does not scroll: the page goes on to the nearer of the two scenes.
    if (tourGlide && how==="stopped" && by!=="wheel" && by!=="touchstart" && by!=="scroll")
      scrollTo({top:Math.abs(scrollY-tourGlide.from)<Math.abs(scrollY-tourGlide.to) ? tourGlide.from : tourGlide.to, behavior:"smooth"});
    tourGlide = null;
    if (how==="finished") $("sections-title").focus({preventScroll:true});
  }
  const pause = ms => new Promise(done => setTimeout(done,ms));
  /* Wait until the page says so, or until the limit. */
  async function until(test, limit) {
    const end = performance.now()+limit;
    while (performance.now()<end) { if (test()) return true; await pause(40); }
    return test();
  }
  async function runTour() {
    const my = touring = ++tourRuns, on = () => touring===my;
    const hold = async ms => { await pause(Math.max(0,ms)); return on(); };
    const jump = el => { el.scrollIntoView({behavior:"instant", block:"start"}); tourTop = scrollY; };
    const since = () => performance.now()-stepAt; let stepAt = performance.now();
    const settled = n => until(() => !on() || (scene===n && !stage.moving), 2500);
    offerTour(); tourSay("started");
    tourStop.hidden = false; tourStop.animate([{opacity:0},{opacity:1}],{duration:200});
    tourTop = scrollY; armReel();
    if (!await hold(1200)) return;
    // 1: Task, the field: the plan and its six marks appear
    stepAt = performance.now();
    pinPlace(""); beaconSwitch.pick("high","tour"); taskSwitch.pick("field","tour");
    jump($("task"));
    await settled(2);
    if (!on() || !await hold(2000-since())) return;
    // 2: Scoring, and after 1.2 s the beacon says Low
    stepAt = performance.now();
    taskSwitch.pick("scoring","tour");
    if (!await hold(1200)) return;
    beaconSwitch.pick("low","tour");
    if (!await hold(3000-since())) return;
    // 3: Gripper, the film from 0:11.5 to 0:21
    stepAt = performance.now();
    autoPlayed = true; reel.pause(); mechSwitch.pick("gripper","tour"); seekTo(11.5);
    jump($("mechanical"));
    await settled(3);
    await until(() => !on() || !!reel.error || reel.readyState>=3, Math.max(0,2500-since()));
    if (!on()) return;
    let playing = false;
    if (reel.readyState>=3 && !reel.error) { seekTo(11.5); playReel(); playing = await until(() => !on() || !reel.paused, 1500); }
    if (!on()) return;
    if (playing) {
      await until(() => !on() || reel.currentTime>=21 || reel.ended || !!reel.error, 16000);
      if (!on()) return;
      reel.pause();
    } else if (!await hold(4000)) return;                       // no film: the view holds on its poster
    // 4: Wheels, the sideways slide out and back once (0.75 s to arrive, 3.7 s of motion)
    stepAt = performance.now();
    move = "sideways"; mechSwitch.pick("wheels","tour");
    await pause(60); await until(() => !on() || moveDone, 5500);
    if (!on() || !await hold(4450-since())) return;
    const late = Math.max(0,since()-4450);                                // a slow machine's share; Electrical gives it back too
    // 5: Decks, the slider runs from 0 to 85 %
    stepAt = performance.now();
    setExplode(0); mechSwitch.pick("decks","tour");
    await pause(700); if (!on()) return;
    await new Promise(done => {
      const begin = performance.now();
      const step = now => { if (!on()) { done(); return; } const u = clamp((now-begin)/2000,0,1); setExplode(85*u,"hand"); if (u<1) requestAnimationFrame(step); else done(); };
      requestAnimationFrame(step);
    });
    if (!on() || !await hold(4000-since())) return;
    // 6: Electrical, the beams and the fan draw
    stepAt = performance.now();
    if (!senseOn) showSense(true);
    jump($("electrical"));
    await settled(4); await until(() => !on() || drawn>=1, 2500);
    if (!on() || !await hold(5050-late-since())) return;                   // gives back the 0.45 s the wheels took
    // 7: See, then the fourth frame
    stepAt = performance.now();
    algoSwitch.pick("see","tour"); frames.pick("0","tour"); jump($("algorithms"));
    await settled(5);
    if (!on() || !await hold(2500-since())) return;
    frames.pick("3","tour");
    if (!await hold(5000-since())) return;
    // 8: Locate, the lap draws once
    stepAt = performance.now();
    algoSwitch.pick("locate","tour");
    await pause(60); await until(() => !on() || lapDone, 8000);
    if (!on() || !await hold(Math.max(700,6000-since()))) return;
    // 9: Decide at 40 s, then 35 s
    stepAt = performance.now();
    times.pick("40","tour"); algoSwitch.pick("decide","tour");
    await pause(60); await until(() => !on() || (!stage.moving && routeDone), 2500);
    if (!on() || !await hold(2500-since())) return;
    times.pick("35","tour"); await until(() => !on() || routeDone, 2500);
    if (!on() || !await hold(5500-since())) return;
    // 10: Ability, task 1, both sides at true speed
    stepAt = performance.now();
    pickTask(1); sideSwitch.pick("both","tour");
    jump($("ability"));
    await settled(6);
    if (!on()) return;
    speeds.pick("1","tour"); pressPlay();
    const real = sides.real.video, asked = performance.now();
    const ready = await until(() => !on() || real.readyState>=3 || !!real.error, 2500);
    if (!on()) return;
    // The real film did not come in time: the simulated side plays alone for six seconds.
    if (!await hold(ready && real.readyState>=3 ? 8000 : 6000-(performance.now()-asked))) return;
    // 11 and 12: both pause, the speed goes back to 1x, the stage is seen leaving, then the doors
    pausePair();
    const from = scrollY, to = Math.min(document.documentElement.scrollHeight-innerHeight, Math.round($("sections").getBoundingClientRect().top+scrollY-(header ? header.offsetHeight : 0)));
    tourGlide = {from, to};
    await new Promise(done => {
      const begin = performance.now();
      const step = now => {
        if (!on()) { done(); return; }
        const u = clamp((now-begin)/800,0,1);
        scrollTo({top:from+(to-from)*globalThis.R6Stage.EASE.standard(u), behavior:"instant"}); tourTop = scrollY;
        if (u<1) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
    });
    if (!on()) return;
    tourGlide = null;
    if (Math.abs(scrollY-to)>2) jump($("sections"));
    endTour("finished");
  }
  tourButton.addEventListener("click", e => {
    if (touring) { e.preventDefault(); endTour("stopped"); return; }
    if (!tourFits()) return;                                     // the plain Start link
    e.preventDefault(); runTour();
  });
  tourButton.addEventListener("keydown", e => { if (e.key===" " && tourButton.getAttribute("role")==="button") { e.preventDefault(); tourButton.click(); } });
  tourStop.addEventListener("click",() => endTour("stopped"));
  const stopTour = e => {
    if (!touring) return;
    if (e.type==="keydown") {
      if (["Shift","Control","Alt","Meta","AltGraph","CapsLock"].includes(e.key)) return;
      // Enter or Space on the tour's own two buttons: their click stops it, once
      if ((e.key==="Enter" || e.key===" ") && (e.target===tourButton || e.target===tourStop)) return;
    }
    if (e.type==="pointerdown" && (tourButton.contains(e.target) || tourStop.contains(e.target))) return;
    if (e.type==="scroll" && Math.abs(scrollY-tourTop)<=4) return;   // the tour's own scrolling
    endTour("stopped", e.type);
  };
  for (const type of ["wheel","touchstart","pointerdown","keydown"]) addEventListener(type,stopTour,{capture:true, passive:true});
  addEventListener("scroll",stopTour,{passive:true});
  addEventListener("resize",stopTour);
  addEventListener("blur",stopTour);
  document.addEventListener("visibilitychange",() => { if (document.hidden) endTour("stopped"); });

  // ---- first paint: the still stands in until the mesh is drawn at the same view
  measure();
  body.classList.add("is-staged");
  stage.set({...PARK, ...carView(VIEWS.hero)});
  armPair();
  syncFloor();
  watch();
  land();
  /* The first reading can meet a layout that is not final (seen in Safari on a phone: scene 4 at the top of the page).
     Read again on the next frame, when the page has loaded, when the fonts are in, and twice more as late pictures settle. */
  requestAnimationFrame(queue);
  addEventListener("load",() => { queue(); setTimeout(queue,400); setTimeout(queue,1500); });
  addEventListener("pageshow",queue);
  document.fonts?.ready.then(queue);
  const status = $("stage-status");
  const modelUrl = query.get("model") || canvas.dataset.model || "vehicle-v5/assembly-lite.glb";
  const LIT = {gripper:["jaws","camera"], wheels:["wheels","jaws"], electrical:ELECTRONICS, see:["camera"]};
  async function start() {
    if (query.has("still-only") || saver()) { flatten(); return; }
    const opening = scene===1 && scrollY<40;
    try {
      if (query.has("no-webgl")) throw Error("3D switched off for a test");
      await stage.load(modelUrl);
    } catch (error) {
      flatten(); status.hidden = false;      // only a visitor who should have had 3D is told
      return;
    }
    live = true; hotspots.hidden = false; offerTour();
    // A page opened on a later scene set its view before the car's size was known: set it again, now fitted.
    if (mode!=="hero") { const keep = planWas; setMode(true); planWas = keep; }
    requestAnimationFrame(() => {
      box.classList.add("is-live");
      placeSpots(true);
      const breathe = opening && mode==="hero" && !reduced.matches && !query.has("calm");
      // The parts breathe out and settle, once per visit; the slow turn starts after that.
      if (breathe) stage.to({explode:.6}, 520, {delay:320, ease:"out"}).then(() => { if (mode==="hero") stage.to({explode:0}, 1400, {ease:"out"}); });
      if (mode==="hero") { stage.set(keepInside(carView(VIEWS.hero))); turnLater((breathe ? 2240 : 0)+1200); }
      $("drag-hint").hidden = turned;
    });
  }
  /* A phone can take the 3D context away (another app in front, memory running short). The car would
     vanish for good, so the stage goes flat, exactly as when 3D never started. */
  let lost = false;
  canvas.addEventListener("stage-lost",() => {
    if (!live) return;
    live = false; lost = true; clearTimeout(turnTimer); hotspots.hidden = true; box.classList.remove("is-live");
    flatten(); offerTour();
  });
  /* When the context comes back it is empty. The model is read again (from the browser's cache) and the
     stage leaves the stills; its values followed every scene change meanwhile, so the car is where it should be. */
  canvas.addEventListener("stage-restored",async () => {
    if (!lost) return;
    try { await stage.load(modelUrl); } catch (error) { return; }      // the stills stay
    if (!lost) return;
    lost = false; flat = false; live = true;
    body.classList.remove("is-flat","has-still"); flatNotes.hidden = true; hotspots.hidden = false; box.classList.add("is-live");
    stage.highlight(LIT[mode]||null);
    syncFloor(); placeSpots(true); placeSense(); placeDecks(); offerTour();
  });
  const idle = globalThis.requestIdleCallback || (f => setTimeout(f,200));
  if (document.readyState==="complete") idle(start); else addEventListener("load",() => idle(start,{timeout:1200}));

  /* ?meter: what a frame costs on this machine, on the stage. The time is the whole frame, GPU included
     (the stage waits for it when measuring), over the frames of the last second or so. */
  if (meter) {
    const box2 = document.createElement("pre"), times2 = [];
    box2.style.cssText = "position:fixed;left:8px;bottom:8px;z-index:99;margin:0;padding:8px 10px;background:rgba(1,31,91,.92);color:#fff;font:500 11px/1.45 ui-monospace,Menlo,monospace;border-radius:4px;pointer-events:none;white-space:pre";
    document.body.append(box2);
    let count = 0, picks = 0, since = performance.now(), worst = 0;
    stage.onFrame(() => { times2.push(stage.stats.lastDrawMs); if (times2.length>240) times2.shift(); count++; worst = Math.max(worst,stage.stats.lastDrawMs); });
    setInterval(() => {
      const now = performance.now(), sorted = [...times2].sort((a,b) => a-b), at = q => sorted.length ? sorted[Math.min(sorted.length-1,Math.floor(q*sorted.length))].toFixed(1) : "-";
      const s = stage.stats, fps = count/((now-since)/1000), pickRate = (s.pickPasses-picks)/((now-since)/1000);
      box2.textContent = `scene ${scene} ${mode}  ${count ? fps.toFixed(0)+" frames/s drawn" : "at rest, nothing drawn"}\n${count ? "frame ms" : "last move"}  median ${at(.5)}  95% ${at(.95)}${count ? "  worst "+worst.toFixed(1) : ""}\ndraw calls ${s.calls}  triangles ${s.triangles}\ncover passes ${pickRate.toFixed(1)}/s\ncanvas ${canvas.width} x ${canvas.height}  ratio ${s.pixelRatio}  smoothing ${query.get("aa")==="0" ? "off" : "on"}`;
      count = 0; picks = s.pickPasses; since = now; worst = 0;
    }, 1000);
  }

  // ---- hooks for the review harness and the still renderer
  globalThis.__overview = {
    stage, carView, VIEWS, TASKS, sides,
    get live() { return live; }, get scene() { return scene; }, get mode() { return mode; },
    /* For a test: put a scene on stage without scrolling, as a wrong first reading of the layout would. */
    force(n) { setScene(n); },
    get state() { return {scene, mode, brief, place:shownPlace, pinned:pinnedPlace, liveKind, mech, algo, task, side:sideNow(), speed, move, moveDone, moveLeg, lapDone, routeDone, drawn, senseOn, timeLeft, frame, touring:!!touring,
      playing:anyPlaying(), held:!!heldSide(), simAt:sides.sim.at}; },
    /* Render a named view as a square still with a clear background. */
    still(name, px=1200, pose={}) {
      Object.assign(canvas.style,{position:"fixed", inset:"auto", left:"0", top:"0", width:px+"px", height:px+"px", opacity:"1", zIndex:"99"});
      stage.turn(0).highlight(pose.highlight||null);
      const view = name==="delivery" ? {...VIEWS.delivery, size:VIEWS.delivery.span*1.25} : VIEWS[name];
      stage.set({...PARK, explode:0, jaws:0, tilt:0, ...carView({...view, shiftY:0}), shiftX:name==="delivery" ? -.1 : 0, ...(pose.values||{})});
      return stage.snapshot("image/webp",.92);
    },
    /* Turn the car for a while and report what the browser managed. */
    bench(ms=3000) {
      return new Promise(done => {
        const begin = performance.now(), yaw = stage.values.yaw; let count = 0, total = 0;
        const off = stage.onFrame(() => { count++; total += stage.stats.lastDrawMs; });
        const step = now => {
          const u = (now-begin)/ms;
          if (u>=1) { off(); stage.set({yaw}); done({fps:+(count/(ms/1000)).toFixed(1), frameMs:+(total/Math.max(1,count)).toFixed(1), ...stage.stats}); return; }
          stage.set({yaw:yaw+u*TAU}); requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
    },
  };
})();
