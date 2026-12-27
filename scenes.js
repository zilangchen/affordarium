/* Overview scenes: one pinned stage, and a controller that moves it to each scene's state.
 * Scene changes are states, not scrubbing: crossing into a scene starts one eased move, and every value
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
  const reduced = matchMedia("(prefers-reduced-motion: reduce)"), phone = matchMedia("(max-width: 700px), (max-width: 1000px) and (orientation: portrait)");   // the phone frame; the same condition is in scenes.css
  const TAU = Math.PI*2, clamp = (v,a,b) => Math.max(a,Math.min(b,v));
  const $ = id => document.getElementById(id);

  // Parts a visitor can point at: which CAD nodes belong to each, and which node carries the hotspot.
  const PARTS = {
    camera:{match:/^Camera-1@/},
    range:{match:/^TOF200C-/, anchor:/^TOF200C-5@/},
    vive:{match:/^vive-/, anchor:/^vive-1@/},
    beacon:{match:/^beacon_receiver/},
    board:{match:/^(YD-ESP32-S3|ESP32_S3 GPIO)/, anchor:/^ESP32_S3 GPIO/, offset:[-.025,0,-.025]},   // the corner of the board the Top Hat does not cover
    tophat:{match:/^(Tophat|tophat_)/, anchor:/^tophat_LED/},
    wheels:{match:/^motor assembly_/, anchor:/^motor assembly_right-1@.*\/75mm/},
    jaws:{match:/^(Gripper_body|Jaws-1@|MG90D|996R_Hron|Servo_rack|MG996R Servo Motor - 3D Model-3@)/, anchor:/^Jaws-1@/},
  };
  const GROUPS = {sense:["camera","range","vive","beacon"], decide:["board","tophat","camera"], act:["wheels","jaws"]};
  // Where the car waits on the field: the start of the recorded wall lap (simulation-results/course-traces.json).
  const PARK = {fx:.1315, fy:.7143, heading:-.0131};
  // Views are given relative to the car (yaw 0 looks at its back, the car faces -z) and turned into the field frame when used.
  const VIEWS = {
    // size is the base; the stage widens the view by 1 + .74 x explode, so an opening car keeps its outline.
    hero:{yaw:2.36, pitch:.40, size:.41, at:[.017,-.004,-.018]},
    // Scene 2 is placed by deliveryView(): span is how many metres the reference picture of the spec is tall.
    delivery:{yaw:4.46, pitch:.16, at:[0,.0199,-.0393], span:.2988},
    sense:{yaw:2.2, pitch:.42, size:.42, at:[.018,.012,-.005], band:true},
    decide:{yaw:2.52, pitch:.62, size:.42, at:[.024,.012,-.0125], band:true},
    act:{yaw:1.9, pitch:.26, size:.42, at:[.003,.012,-.021], band:true},
  };
  const FIELD = {length:3.6, width:1.45};

  // Test switches: ?meter prints the frame cost on the stage, ?aa=0 draws without smoothing, ?ratio=1.5 caps the pixel ratio.
  const meter = query.has("meter");
  const stage = globalThis.R6Stage.create(canvas,{groups:PARTS, start:{...PARK, grow:.74}, measure:meter || query.has("measure"),
    antialias:query.get("aa")!=="0", maxPixelRatio:Number(query.get("ratio"))||2});
  function carView(view) {
    // Scene 4 keeps a band at the top of the stage for the call-out: the car sits in what is left, smaller on short windows.
    const H = Math.max(1,canvas.clientHeight), band = view.band && !phone.matches;
    const fit = band ? Math.max(1, .66*H/Math.max(120,H-206)) : 1;
    return {yaw:view.yaw+stage.values.heading-Math.PI/2, pitch:view.pitch, size:view.size*fit,
      shiftX:(view.shiftX||0)-railRoom(), shiftY:view.shiftY||0, ...point(stage.carPoint(view.at))};
  }
  const point = p => ({tx:p[0], ty:p[1], tz:p[2]});
  /* The stage's safe rectangle: every part of the car stays inside it (the thin antenna on the Top Hat may cross the top).
     Zoom out if the outline is too big for it, then slide the view until nothing crosses an edge. */
  const ANTENNA = /^Tophat-1@/;
  function keepInside(view, pose={}, room={}) {
    const W = canvas.clientWidth, H = canvas.clientHeight;
    const safe = phone.matches ? {left:18, right:18, top:8, bottom:34, ...room} : {left:44, right:96, top:24, bottom:56, ...room};
    const out = {...view};
    for (let pass = 0; pass<3; pass++) {
      const e = stage.extent({...out, ...pose}, ANTENNA);
      if (!e) break;
      const over = Math.max(e.width/(W-safe.left-safe.right), e.height/(H-safe.top-safe.bottom));
      if (over>1) { out.size *= over*1.01; continue; }
      const dx = e.left<safe.left ? safe.left-e.left : e.right<safe.right ? e.right-safe.right : 0;
      const dy = e.top<safe.top ? safe.top-e.top : e.bottom<safe.bottom ? e.bottom-safe.bottom : 0;
      out.shiftX += dx/(W/2); out.shiftY -= dy/(H/2);
      break;
    }
    return out;
  }
  // On desktop the scene rail stands at the right edge of the stage, so the car sits a little left of centre.
  const railRoom = () => phone.matches ? 0 : 84/Math.max(1,canvas.clientWidth);   // 42 px, the same shift the still has in CSS
  /* Where the field plan lies on the stage, in CSS pixels of the canvas. */
  function fieldBox() {
    const W = canvas.clientWidth, H = canvas.clientHeight;
    const left = phone.matches ? gutter() : 30, right = phone.matches ? gutter() : 112;   // the rail and the right-hand label live in those 112 px
    let width = Math.max(120,W-left-right), height = width*FIELD.width/FIELD.length, x = left;
    const tallest = H*(phone.matches ? .5 : .72);
    if (height>tallest) { x += (width-tallest*FIELD.length/FIELD.width)/2; height = tallest; width = height*FIELD.length/FIELD.width; }
    const top = phone.matches ? H*.43-height/2 : H*.45-height/2;
    return {left:x, top, width, height, scale:width/FIELD.length};
  }
  const gutter = () => parseFloat(getComputedStyle($("ov")).paddingLeft) || 18;
  /* The camera that lays the field into that box: straight down, north up. */
  function fieldView() {
    const b = fieldBox(), W = canvas.clientWidth, H = canvas.clientHeight;
    return {yaw:0, pitch:Math.PI/2, size:Math.min(W,H)/b.scale, tx:FIELD.length/2, ty:0, tz:-FIELD.width/2,
      shiftX:(b.left+b.width/2-W/2)/(W/2), shiftY:-(b.top+b.height/2-H/2)/(H/2)};
  }

  // ---- the floor: an SVG laid on the ground plane, moved with the camera every frame
  const plane = $("floor-plane"), floorCar = $("floor-car"), floorRim = $("floor-rim");
  function syncFloor() {
    const m = stage.ground(), v = stage.values;
    plane.setAttribute("transform","matrix("+m.map(n => n.toFixed(4)).join(" ")+")");
    const stand = `translate(${v.fx.toFixed(4)} ${v.fy.toFixed(4)}) rotate(${(v.heading*180/Math.PI).toFixed(2)})`;
    floorCar.setAttribute("transform",stand); floorRim.setAttribute("transform",stand);
    floorCar.style.opacity = scene===2 ? "0" : String(clamp(1.6-v.size,0,1)*(1-.6*clamp(v.explode*1.8,0,1)));   // an opened car still stands on something
  }

  // ---- scene state
  let scene = 0, group = "sense", pinned = null, live = false, turned = false;
  const openUp = $("open-up"), openUpValue = $("open-up-value");
  const explodeAmount = () => Number(openUp.value)/100;
  const spots = [...document.querySelectorAll(".hs")].map(el => ({el, part:el.dataset.part, groups:el.dataset.groups.split(" "),
    dot:el.querySelector(".hs-dot"), note:el.querySelector(".hs-note")}));
  const hotspots = $("hotspots"), sheet = $("sheet");

  /* Leaving the plan for a car view (section 3a): the car grows first, then the camera tilts, then the pose settles. */
  function fromField(view, pose) {
    stage.to({size:view.size, tx:view.tx, ty:view.ty, tz:view.tz, shiftX:view.shiftX, shiftY:view.shiftY}, 700);
    stage.to({yaw:view.yaw, pitch:view.pitch}, 600, {delay:300});
    stage.to(pose, 500, {delay:600});
  }
  /* Without the 3D model the stage is flat: a rendered still for each car view, the film alone in scene 2,
     and a drawn car on the plan. Everything else on the page works the same. */
  const stillImage = $("still"), flatNotes = $("flat-notes");
  let flat = false;
  function flatten() { flat = true; body.classList.add("is-flat"); flatStage(); syncFloor(); }
  function flatStage() {
    if (!flat) return;
    const name = scene===4 ? "inside-"+group : "hero", src = stillImage.getAttribute("src").replace(/[^/]+\.webp$/, name+".webp");
    if (stillImage.getAttribute("src")!==src) stillImage.setAttribute("src",src);
    flatNotes.hidden = scene!==4;
    if (scene===4) flatNotes.innerHTML = spots.filter(spot => spot.groups.includes(group)).map(spot => {
      const link = spot.note.querySelector("a");
      return `<li><a href="${link.getAttribute("href")}">${spot.note.querySelector("h3").innerHTML}</a></li>`;
    }).join("");
  }
  /* The slow turn of scene 1 shows the side with the jaws first, and only starts once the hero pose has been held. */
  let turnTimer = 0;
  function turnLater(ms) {
    clearTimeout(turnTimer);
    if (!reduced.matches && live) turnTimer = setTimeout(() => { if (scene===1) stage.turn(-TAU/40); }, ms);
  }
  const enter = {
    1(previous) {
      stage.highlight(null).interactive(true);
      const pose = {explode:0, jaws:0, tilt:0}, view = keepInside(carView(VIEWS.hero), pose);
      if (previous===3) fromField(view,pose); else stage.to({...view, ...pose});
      turnLater((previous===3 ? 1300 : 700)+1200);
    },
    2(previous) {
      stage.turn(0).highlight(["jaws","camera"]).interactive(false);
      enterDelivery(previous);
    },
    3() {
      stage.turn(0).highlight(null).interactive(false);
      enterField();
    },
    4(previous) {
      stage.turn(0).interactive(true);
      showGroup(group, true, previous===3);
    },
    5() {},
  };
  // The rings wait until the car has arrived: they would only ride across the stage with it.
  let ringTimer = 0;
  function ringsAfter(ms) {
    clearTimeout(ringTimer); hotspots.classList.remove("is-ready");
    ringTimer = setTimeout(() => { placeSpots(true); hotspots.classList.add("is-ready"); }, reduced.matches ? 0 : ms);
  }
  function setScene(next) {
    if (next===scene) return;
    const previous = scene; scene = next;
    body.dataset.scene = String(next);
    for (const link of rail) {
      if (link.hash===sceneHash[next-1]) link.setAttribute("aria-current","true"); else link.removeAttribute("aria-current");
      link.classList.toggle("is-done", sceneHash.indexOf(link.hash)<next-1);
    }
    if (previous===4) { release(false); note(null); }
    if (previous===3) leaveField();
    if (previous===2) leaveDelivery();
    hotspots.classList.toggle("is-on", next===4);
    // Reduced motion: the stage changes at once, under a short fade, with no travel.
    if (reduced.matches && previous && live) canvas.animate([{opacity:0},{opacity:1}],{duration:150});
    if (next===4) ringsAfter(1100); else { clearTimeout(ringTimer); hotspots.classList.remove("is-ready"); }
    enter[next](previous);
    flatStage();
  }

  // ---- scene 4: groups, hotspots, the opening slider
  const bandRoom = () => phone.matches ? {} : {top:150, right:170};   // clear of the call-out band and of the rail's label
  /* On desktop the car of scene 4 stands in the middle of the stage's height, and never above the call-out band. */
  function centred(view, pose, room) {
    const out = keepInside(view, pose, room), e = phone.matches ? null : stage.extent({...out, ...pose}, ANTENNA);
    if (e) { const H = canvas.clientHeight; out.shiftY -= (Math.max(room.top||150, (H-e.height)/2)-e.top)/(H/2); }
    return out;
  }
  const groupView = name => centred(carView(VIEWS[name]), {explode:explodeAmount()}, bandRoom());
  function showGroup(name, force, staged) {
    if (name===group && !force) return;
    group = name; release(false); hovered = null; note(null);
    for (const p of document.querySelectorAll(".ov-groups [data-group]")) p.hidden = p.dataset.group!==name;
    for (const spot of spots) spot.el.hidden = !spot.groups.includes(name);
    flatStage();
    if (scene!==4) return;
    stage.highlight(GROUPS[name]);
    const pose = {explode:explodeAmount(), jaws:name==="act" ? .32 : 0, tilt:0}, view = groupView(name);
    if (staged) fromField(view,pose); else { stage.to({...view, ...pose}); if (!force) ringsAfter(650); }
  }
  for (const radio of document.querySelectorAll('.ov-seg input[name="group"]')) radio.addEventListener("change",() => { if (radio.checked) showGroup(radio.value); });
  openUp.addEventListener("input",() => {
    const text = openUp.value+"%"; openUpValue.textContent = text; openUp.setAttribute("aria-valuetext",text);
    if (scene===4) stage.set({explode:explodeAmount()});
  });

  let coverAt = 0, settle = null;
  function placeSpots(check) {
    if (!live || (scene!==4 && scene!==5)) return;
    for (const spot of spots) {
      if (spot.el.hidden) continue;
      const at = stage.anchor(spot.part,{occlusion:check});
      spot.el.style.transform = `translate(${at.x.toFixed(1)}px,${at.y.toFixed(1)}px)`;
      spot.el.classList.toggle("is-covered", at.covered && pinned!==spot);
    }
    placeLeader();
  }
  // The call-out has one place on the stage; it shows the pinned part, or the one under the pointer or the focus.
  const leader = $("leader"), leaderLine = $("leader-line"), leaderReach = $("leader-reach");
  let noted = null, hovered = null;
  function note(spot) {
    if (spot===noted) return;
    if (noted) { noted.el.classList.remove("is-open"); noted.dot.setAttribute("aria-expanded","false"); }
    noted = spot;
    sheet.hidden = !spot; leader.classList.toggle("is-on", !!spot);
    if (!spot) return;
    sheet.innerHTML = spot.note.innerHTML;
    spot.el.classList.add("is-open"); spot.dot.setAttribute("aria-expanded","true");
    placeSpots(false);
  }
  /* The leader leaves the hairline straight above the ring where it can, and ends at the ring's edge. */
  function placeLeader() {
    if (!noted || phone.matches) return;
    // One horizontal stroke and one vertical: where the ring is not under the hairline, the hairline reaches out to it.
    const at = stage.anchor(noted.part), y0 = sheet.offsetTop+sheet.offsetHeight-.5, x = Math.round(at.x)+.5;
    const from = sheet.offsetLeft, to = from+sheet.offsetWidth, edge = x>to ? to : x<from ? from : x;
    for (const [key,value] of Object.entries({x1:edge, y1:y0, x2:x, y2:y0})) leaderReach.setAttribute(key,value.toFixed(1));
    for (const [key,value] of Object.entries({x1:x, y1:y0, x2:x, y2:Math.max(y0, at.y-9)})) leaderLine.setAttribute(key,value.toFixed(1));
  }
  const SMALL = new Set(["camera","range","beacon","vive","board","tophat"]);
  function pin(spot) {
    if (pinned===spot) { release(true); return; }
    release(false);
    pinned = spot; spot.el.classList.add("is-pinned"); note(spot);
    // The part comes forward a little and the car stays whole: a slight zoom, and the centre moves 30% toward the part, sideways only.
    const part = stage.group(spot.part), view = carView(VIEWS[group]);
    if (!part) return;
    const right = [Math.cos(view.yaw),0,-Math.sin(view.yaw)], reach = (part.point[0]-view.tx)*right[0]+(part.point[2]-view.tz)*right[2];
    const closer = {...view, size:view.size*(SMALL.has(spot.part) ? .88 : .94), tx:view.tx+right[0]*reach*.3, tz:view.tz+right[2]*reach*.3};
    const room = phone.matches ? {bottom:sheet.offsetHeight+8} : {top:Math.max(150, sheet.offsetTop+sheet.offsetHeight+14), right:170};
    stage.to(centred(closer, {explode:explodeAmount()}, room), 600);
  }
  function release(back) {
    if (!pinned) return;
    pinned.el.classList.remove("is-pinned");
    pinned = null; note(hovered);
    if (back && scene===4) stage.to(groupView(group), 600);
  }
  for (const spot of spots) {
    spot.dot.setAttribute("aria-controls","sheet");
    const over = () => { hovered = spot; if (!pinned && !phone.matches) note(spot); };
    const out = () => { if (hovered===spot) hovered = null; if (!pinned) note(null); };
    spot.dot.addEventListener("pointerenter",e => { if (e.pointerType==="mouse") over(); });
    spot.dot.addEventListener("pointerleave",out);
    spot.dot.addEventListener("focus",() => { if (spot.dot.matches(":focus-visible")) over(); });
    spot.dot.addEventListener("blur",out);
  }
  for (const spot of spots) spot.dot.addEventListener("click",() => pin(spot));
  addEventListener("keydown",e => { if (e.key==="Escape" && pinned) { const dot = pinned.dot; release(true); dot.focus({preventScroll:true}); } });
  canvas.addEventListener("stage-pick",e => {
    if (scene!==4) return;
    const hit = e.detail, spot = hit && spots.find(s => !s.el.hidden && hit.groups.includes(s.part));
    if (spot && spot!==pinned) pin(spot); else release(true);
  });
  canvas.addEventListener("stage-orbit",() => { turned = true; clearTimeout(turnTimer); $("drag-hint").hidden = true; });
  canvas.addEventListener("stage-home",() => { if (scene===1) stage.to(carView(VIEWS.hero)); else if (scene===4) stage.to(groupView(group)); });

  stage.onFrame((_, moving) => {
    syncFloor();
    // Asking which rings are covered costs a second pass and a read-back: three times a second while frames come, and once when they stop.
    const now = performance.now(), check = now-coverAt>320;
    if (check) coverAt = now;
    placeSpots(check);
    clearTimeout(settle);
    if (scene===4 || scene===5) settle = setTimeout(() => placeSpots(true),180);   // one exact check once the car is still
  });


  // ---- scene 2: the real film, with the model's lift and jaws keyed to it
  const reel = $("delivery-video"), seek = $("delivery-time"), bar = seek.parentElement, clockText = $("delivery-clock"), reelPlay = $("delivery-play");
  const chapterButtons = [...document.querySelectorAll(".ov-chapters button")], inset = document.querySelector(".ov-d-inset");
  const REEL = 24.3, GRIP = {raised:.61, down:-.35, stowed:1.57, held:.1, open:.5};
  const part = (t,a,b) => clamp((t-a)/(b-a),0,1), glide = (a,b,k) => a+(b-a)*k*k*(3-2*k);
  /* The delivery key table (spec section 3): what the real gripper is doing at each second of the film, matched by eye. */
  function gripAt(t) {
    return {
      tilt:t<19 ? glide(GRIP.raised,GRIP.down,part(t,10,11.5)) : glide(GRIP.down,GRIP.stowed,part(t,19,21)),
      jaws:t<15 ? glide(GRIP.held,GRIP.open,part(t,12,13.5)) : glide(GRIP.open,0,part(t,15,16)),
      lift:t<10 ? "raised" : t<11.5 ? "lowering" : t<19 ? "down" : t<21 ? "stowing" : "stowed",
      grip:t>12.4 && t<15.6 ? "open" : "closed",
    };
  }
  /* Where the car stands in scene 2. Desktop: the spec's 5:4 picture, .98 of the film block tall, its left edge 14 px
     outside the stage, the car's centre 10% of the half-width left of the picture's centre. Phone: the same picture at
     the height of the small inset, of which the inset shows the left part. */
  let narrow = false;
  const small = () => phone.matches || narrow;
  function deliveryView() {
    const W = canvas.clientWidth, H = canvas.clientHeight, view = VIEWS.delivery;
    let tall, left, top;
    if (small()) { const r = inset.getBoundingClientRect(), b = box.getBoundingClientRect(); tall = r.height||100; left = r.left-b.left; top = r.top-b.top; }
    else { const block = Math.min(H-122,640); tall = .98*block; left = -14; top = H/2-.393*block-70; }
    const x = left+.45*1.25*tall, y = top+tall/2;
    return {yaw:view.yaw+stage.values.heading-Math.PI/2, pitch:view.pitch, size:Math.min(W,H)*view.span/tall,
      shiftX:(x-W/2)/(W/2), shiftY:-(y-H/2)/(H/2), ...point(stage.carPoint(view.at))};
  }
  /* On phone the model shows through a small window over the film: tell the canvas where that window is. */
  function placeDelivery() {
    const b = box.getBoundingClientRect();
    if (narrow) {   // the small window sits on the picture's lower left corner: say where that is
      const p = document.querySelector(".ov-d-picture").getBoundingClientRect();
      box.style.setProperty("--film-l",(p.left-b.left).toFixed(1)+"px"); box.style.setProperty("--film-b",(b.bottom-p.bottom).toFixed(1)+"px");
    }
    const r = inset.getBoundingClientRect(), on = small() && r.width>0;
    const sides = on ? {"--it":r.top-b.top, "--il":r.left-b.left, "--ir":b.right-r.right, "--ib":b.bottom-r.bottom} : {"--it":0, "--il":0, "--ir":0, "--ib":0};
    for (const [key,value] of Object.entries(sides)) box.style.setProperty(key,value.toFixed(1)+"px");
  }
  let moment = 0, poseFrom = 0, autoPlayed = false, reelRun = 0, wanted = null;
  const say = (holder,word) => { for (const el of holder.children) el.hidden = el.dataset.word!==word; };
  const stamp = t => "0:"+String(Math.floor(t)).padStart(2,"0");
  /* Show one moment of the delivery everywhere: the scrubber, the clock, the chapter, the read-outs and the model. */
  function showMoment(t) {
    moment = t = clamp(t,0,REEL);
    const g = gripAt(t);
    if (scene===2 && performance.now()>=poseFrom) stage.set({tilt:g.tilt, jaws:g.jaws});
    say($("read-lift"),g.lift); say($("read-jaws"),g.grip);
    bar.style.setProperty("--at",(t/REEL*100).toFixed(2)+"%");
    seek.value = t.toFixed(1); seek.setAttribute("aria-valuetext",stamp(t));
    const text = stamp(t)+" / "+stamp(REEL); if (clockText.textContent!==text) clockText.textContent = text;
    let current = null; for (const button of chapterButtons) if (Number(button.dataset.time)<=t) current = button;
    for (const button of chapterButtons) { if (button===current) button.setAttribute("aria-current","true"); else button.removeAttribute("aria-current"); }
  }
  function armReel() { if (reel.preload==="none") { reel.preload = "auto"; reel.load(); } }
  function seekTo(t) {
    armReel(); t = clamp(t,0,REEL);
    if (reel.readyState>0) reel.currentTime = t; else wanted = t;
    showMoment(t); reelState();
  }
  function playReel() {
    armReel();
    if (reel.ended || moment>=REEL-.05) seekTo(0);
    reel.play().catch(() => {});
  }
  const toggleReel = () => { if (reel.paused) playReel(); else reel.pause(); };
  function reelState() {
    const playing = !reel.paused && !reel.ended, over = !playing && (reel.ended || moment>=REEL-.05);
    reelPlay.setAttribute("aria-pressed",String(playing)); reelPlay.classList.toggle("is-over",over);
    for (const el of reelPlay.querySelectorAll("[data-say]")) el.hidden = el.dataset.say!==(playing ? "pause" : over ? "replay" : "play");
  }
  function follow() { if (reel.paused || reel.ended) return; showMoment(reel.currentTime); requestAnimationFrame(follow); }
  reel.addEventListener("loadedmetadata",() => { if (wanted!==null) { reel.currentTime = wanted; wanted = null; } });
  reel.addEventListener("play",() => { reelState(); requestAnimationFrame(follow); });
  reel.addEventListener("pause",reelState);
  reel.addEventListener("ended",() => { showMoment(REEL); reelState(); });
  reel.addEventListener("seeked",() => { if (reel.paused && wanted===null) showMoment(reel.currentTime); });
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
  $("scrub").addEventListener("focusin",() => { if (scene!==2) $("delivery").scrollIntoView(); });
  function enterDelivery(previous) {
    placeDelivery();
    const g = gripAt(moment), view = deliveryView(), pose = {explode:0, jaws:g.jaws, tilt:g.tilt};
    poseFrom = performance.now()+(previous===3 ? 1150 : 720);
    if (previous===3) fromField(view,pose); else stage.to({...view, ...pose});
    armReel();
    // The film plays once by itself, the first time the scene is on stage; after that only when asked.
    const my = ++reelRun;
    if (!autoPlayed && !reduced.matches && !navigator.connection?.saveData && !query.has("calm"))
      setTimeout(() => { if (scene===2 && my===reelRun && reel.paused && !autoPlayed) { autoPlayed = true; playReel(); } }, 400);
  }
  function leaveDelivery() { reelRun++; reel.pause(); }
  showMoment(0);

  // ---- scene 3: the field from above and the seven tasks
  const field = $("field"), plan = $("floor-plan"), reads = $("reads"), viewSwitch = $("view-switch");
  const film = $("task-film"), video = $("task-video"), playButton = $("task-play");
  const SHOWCASE = "simulation-results/iterations/2026-12-05-showcase-7e4e12b2/", REAL = "media/real-car/2026-12/";
  // What the repo holds for each task. Only the lap and the beacon run have a clean recorded path.
  const TASKS = {
    1:{film:SHOWCASE+"points-blue-s0", kind:"sim"},
    2:{path:"lap", film:REAL+"wall-lap", kind:"real"},
    3:{film:SHOWCASE+"lowgoal-blue-s3", kind:"sim", marks:'<rect class="pl-mark" x="3600" y="661" width="70" height="128"/>'},
    4:{film:REAL+"high-basket", kind:"real", marks:'<rect class="pl-mark" x="1395" y="505" width="235" height="160"/><rect class="pl-mark" x="1995" y="505" width="235" height="160"/>'},
    5:{film:SHOWCASE+"beaconread-blue-s3", kind:"sim"},
    6:{path:"beacon_goal", film:SHOWCASE+"beacongoal662-blue-s3", kind:"sim"},
    7:{film:SHOWCASE+"cubes-blue-s1", kind:"sim"},
  };
  let task = 2, view = "path", run = 0, played = false, settleAt = 0, traces = null, loading = null, drawn = false, pathDone = false;

  /* The plan, in millimetres with north up, from the surveyed layout (ramp 390 to 3235 along the north wall,
     deck 1330 to 2295, baskets under the rail, low-basket notches in the end walls, the two start boxes). */
  function drawPlan() {
    if (drawn) return; drawn = true;
    const Y = y => 1450-y, L = [];
    L.push('<clipPath id="plan-reveal"><rect id="plan-reveal-rect" x="-300" y="-300" width="0" height="2050"/></clipPath>');
    L.push('<g class="pl-detail">');
    for (let x = 390; x<=1330; x += 47) L.push(`<line class="pl-hatch" x1="${x}" y1="0" x2="${x}" y2="${Y(930)}"/>`);
    for (let x = 2295; x<=3235; x += 47) L.push(`<line class="pl-hatch" x1="${x}" y1="0" x2="${x}" y2="${Y(930)}"/>`);
    L.push(`<path class="pl-thin" d="M390 0V${Y(930)}H3235V0M1330 0V${Y(930)}M2295 0V${Y(930)}"/>`);
    L.push(`<path class="pl-thin" d="M560 ${Y(1190)}h560m-70 -45 70 45-70 45M3065 ${Y(1190)}h-560m70 -45-70 45 70 45"/>`);
    L.push(`<rect class="pl-thin" x="1330" y="${Y(930)}" width="965" height="20"/>`);
    for (const [a,b] of [[1357,1393],[1643,1679],[1947,1983],[2232,2268]]) L.push(`<rect class="pl-post" x="${a}" y="${Y(930)}" width="${b-a}" height="20"/>`);
    L.push(`<rect class="pl-basket is-red" x="1410" y="${Y(930)}" width="205" height="130"/><rect class="pl-basket is-blue" x="2010" y="${Y(930)}" width="205" height="130"/>`);
    L.push(`<rect class="pl-dash" x="0" y="${Y(910)}" width="259" height="586"/><rect class="pl-dash" x="3341" y="${Y(973)}" width="259" height="617"/>`);
    L.push('<g class="pl-labels" id="plan-labels">');
    L.push('<text x="860" y="315" text-anchor="middle">Ramp</text><text x="1812" y="315" text-anchor="middle">Deck</text><text x="2765" y="315" text-anchor="middle">Ramp</text>');
    L.push(`<text x="1812" y="${Y(930)+190}" text-anchor="middle">High baskets</text>`);
    L.push(`<text x="-96" y="${Y(725)}" text-anchor="middle" transform="rotate(-90 -96 ${Y(725)})">Low basket</text><text x="3696" y="${Y(725)}" text-anchor="middle" transform="rotate(90 3696 ${Y(725)})">Low basket</text>`);
    L.push(`<text x="130" y="${Y(324)+60}" text-anchor="middle">Start</text>`);
    L.push('</g></g>');
    L.push('<g clip-path="url(#plan-reveal)">');
    L.push(`<path class="pl-wall" d="M0 ${Y(789)}V0H3600V${Y(789)}M3600 ${Y(661)}V1450H0V${Y(661)}"/>`);
    L.push(`<path class="pl-wall" d="M0 ${Y(789)}h-70v128h70M3600 ${Y(789)}h70v128h-70"/>`);
    L.push('</g><g id="plan-marks"></g><polyline class="pl-path" id="plan-trace" points=""/><g id="plan-dots"></g>');
    plan.innerHTML = L.join("");
    // The plan's words come from the page (a hidden list), so the Chinese page names them through the usual build.
    const names = [...document.querySelectorAll("#plan-names span")].map(el => el.textContent);
    plan.querySelectorAll("#plan-labels text").forEach((text,i) => { if (names[i]) text.textContent = names[i]; });
  }
  const tween = (ms, delay, each) => {
    const begin = performance.now()+delay;
    const step = now => { const u = clamp((now-begin)/ms,0,1); each(u<.5 ? 2*u*u : 1-Math.pow(-2*u+2,2)/2); if (u<1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  };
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
    const labels = $("plan-labels"); if (labels) { labels.setAttribute("font-size",(clamp(8.6/b.scale,.03,.11)*1000).toFixed(0)); labels.classList.toggle("is-tight",b.width<480); }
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
    const at = poseAt(trace,k), mm = p => `${(p.x*1000).toFixed(0)},${(1450-p.y*1000).toFixed(0)}`;
    $("plan-trace").setAttribute("points", trace.points.slice(0,at.i+1).map(mm).join(" ")+" "+mm(at));
    let dots = "";
    for (let j = 12; j<=at.i; j += 12) dots += `<circle class="pl-dot" cx="${(trace.points[j].x*1000).toFixed(0)}" cy="${(1450-trace.points[j].y*1000).toFixed(0)}"/>`;
    const holder = $("plan-dots"); if (holder.dataset.count!==String(dots.length)) { holder.innerHTML = dots; holder.dataset.count = String(dots.length); }
    stage.set({fx:at.x, fy:at.y, heading:at.yaw});
    $("read-time").textContent = at.t.toFixed(1);
    $("read-distance").textContent = at.distance.toFixed(2);
    $("read-heading").textContent = String(Math.round((((at.yaw*180/Math.PI)%360)+360)%360)%360).padStart(3,"0");
  }
  function clearPath() { const trace = $("plan-trace"); if (trace) { trace.setAttribute("points",""); $("plan-dots").innerHTML = ""; $("plan-dots").dataset.count = ""; } }
  const filmOn = () => view==="film" || !TASKS[task].path;
  /* Set the stage furniture for the selected task; the path or the film follows in showTask. */
  function armTask() {
    const t = TASKS[task], on = filmOn();
    viewSwitch.hidden = !t.path;
    for (const radio of viewSwitch.querySelectorAll("input")) radio.checked = radio.value===(on ? "film" : "path");
    box.classList.toggle("is-film", on && scene===3);
    film.hidden = !on; reads.hidden = on;
    for (const caption of field.querySelectorAll(".ov-caption-task")) caption.hidden = caption.dataset.kind!==(on ? t.kind : "path");
    for (const tag of film.querySelectorAll(".ov-tag")) tag.hidden = tag.dataset.kind!==t.kind;
    const marks = $("plan-marks"); if (marks) marks.innerHTML = t.marks||"";
    if (on) {
      if (video.dataset.film!==t.film) {
        video.pause(); video.removeAttribute("controls"); video.dataset.film = t.film;
        video.poster = t.film+".jpg"; video.preload = "metadata"; video.src = t.film+".mp4";
        video.setAttribute("aria-labelledby","task-name-"+task); playButton.hidden = false;
      }
    } else video.pause();
  }
  function showTask(play) {
    const my = ++run, t = TASKS[task]; pathDone = false;
    armTask(); clearPath();
    if (filmOn() || scene!==3) return;
    if (!traces) { loadTraces().then(() => { if (my===run) showTask(play); }); return; }
    const trace = traces[t.path]; if (!trace) return;
    $("path-seconds").textContent = trace.seconds.toFixed(1);
    const last = trace.points.length-1;
    if (!play || reduced.matches) { drawPath(trace,last); pathDone = true; return; }
    // A choice made mid-move plays once the car has settled; the car drives to the start of the path, it never jumps.
    const first = trace.points[0], v = stage.values, away = Math.hypot(v.fx-first.x, v.fy-first.y)>.01;
    const wait = Math.max(away ? 420 : 0, settleAt-performance.now());
    if (away && performance.now()>=settleAt) stage.to({fx:first.x, fy:first.y, heading:first.yaw}, 380);
    $("read-time").textContent = "0.0"; $("read-distance").textContent = "0.00";
    setTimeout(() => {
      if (my!==run || scene!==3) return;
      const begin = performance.now(), long = 3500;
      const step = now => {
        if (my!==run || scene!==3) return;
        const u = clamp((now-begin)/long,0,1);
        drawPath(trace,u*last);
        if (u<1) requestAnimationFrame(step); else pathDone = true;
      };
      requestAnimationFrame(step);
    }, wait);
  }
  function enterField() {
    field.hidden = false; drawPlan(); loadTraces();
    const fv = placeField(), my = ++run, t = TASKS[task];
    armTask(); clearPath();
    const from = traces?.[t.path]?.points[played ? traces[t.path].points.length-1 : 0];
    const pose = filmOn() || !from ? {fx:PARK.fx, fy:PARK.fy, heading:PARK.heading} : {fx:from.x, fy:from.y, heading:from.yaw};
    if (reduced.matches) { stage.set({...fv, ...pose, explode:0, jaws:0, tilt:0}); $("plan-reveal-rect").setAttribute("width","4200"); settleAt = 0; }
    else {
      // Section 3a: the camera rises, the walls draw from the start box outward, the car shrinks into its box.
      stage.to({yaw:fv.yaw, pitch:fv.pitch}, 600);
      stage.to({explode:0, jaws:0, tilt:0}, 200);
      stage.to({size:fv.size, tx:fv.tx, ty:fv.ty, tz:fv.tz, shiftX:fv.shiftX, shiftY:fv.shiftY, ...pose}, 700, {delay:400});
      const rect = $("plan-reveal-rect"); rect.setAttribute("width","0");
      tween(600, 300, u => rect.setAttribute("width",(u*4200).toFixed(0)));
      settleAt = performance.now()+1300;
    }
    setTimeout(() => { if (my===run && scene===3) { showTask(!played); played = true; } }, reduced.matches ? 0 : 1300);
  }
  function leaveField() { run++; video.pause(); box.classList.remove("is-film"); }
  // The plan and its furniture are in the page from the start (invisible), so their first appearance can fade like every later one.
  field.hidden = false; drawPlan();
  for (const radio of document.querySelectorAll('#task-list input')) radio.addEventListener("change",() => {
    if (!radio.checked) return;
    task = Number(radio.value); view = TASKS[task].path ? "path" : "film"; played = true;
    if (scene===3) showTask(true); else armTask();
  });
  for (const radio of viewSwitch.querySelectorAll("input")) radio.addEventListener("change",() => { if (radio.checked) { view = radio.value; showTask(true); } });
  playButton.addEventListener("click",() => { video.controls = true; playButton.hidden = true; video.play().catch(() => { playButton.hidden = false; }); });
  video.addEventListener("ended",() => { playButton.hidden = false; });

  // ---- the project film: a player over the page, opened from scene 1, scene 5 and the old #summary address
  const player = $("summary"), playerVideo = $("player-video"), playerButtons = [...player.querySelectorAll("[data-time]")];
  let playerFrom = null;
  function openPlayer(from) {
    if (player.open || !player.showModal) return false;
    playerFrom = from || null;
    // Captions follow the page's language; the visitor can still switch them in the video's own menu.
    const lang = document.documentElement.lang.startsWith("zh") ? "zh" : "en";
    for (const track of playerVideo.textTracks) if (track.kind==="captions") track.mode = track.language===lang && lang==="zh" ? "showing" : "disabled";
    if (playerVideo.preload==="none") playerVideo.preload = "metadata";
    reel.pause(); video.pause(); endTour("stopped");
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
  /* Old addresses of this page: #summary was the film, #drive the simulator card. */
  function land() {
    if (location.hash==="#summary") openPlayer($("watch-film"));
    else if (location.hash==="#drive") { $("sections").scrollIntoView(); $("drive").focus({preventScroll:true}); }
  }
  addEventListener("hashchange",land);

  // ---- which scene is on stage
  const panels = [...document.querySelectorAll("[data-scene]")].filter(el => el!==body);
  const rail = [...document.querySelectorAll("#scene-rail a")], sceneHash = rail.map(a => a.hash);
  const header = document.querySelector(".project-nav");
  function measure() {
    const root = document.documentElement;
    if (header) root.style.setProperty("--bar",header.offsetHeight+"px");
    // The scene 2 scrubber is laid along the foot of the stage from its text panel, so it needs the stage's sides.
    const b = box.getBoundingClientRect();
    root.style.setProperty("--stage-l",b.left.toFixed(1)+"px"); root.style.setProperty("--stage-r",(root.clientWidth-b.right).toFixed(1)+"px");
    narrow = !phone.matches && b.width<680; body.classList.toggle("is-narrow2",narrow);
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
  // A resize keeps the scene and refits it; only a change between the phone and desktop layouts plays the entry again.
  addEventListener("resize",() => { measure(); if (scene===3) stage.set(placeField()); else if (scene===2) { placeDelivery(); stage.set(deliveryView()); } else if (scene && scene<5 && !pinned) stage.to({shiftX:-railRoom()},200); syncFloor(); });
  phone.addEventListener("change",() => { const now = scene; scene = 0; setScene(now); offerTour(); });
  reduced.addEventListener("change",() => offerTour());
  if (header) new ResizeObserver(measure).observe(header);

  /* ---- the tour (amendment A6): the visitor's own actions, pressed by a clock. It moves to a scene, plays the delivery
     film, picks the wall lap and picks Sense, Decide, Act; nothing else. Each step waits for the page to finish the one
     before (with a limit, so it cannot hang). Any input stops it, and the input still does what it would have done.
     Offered on the desktop frame with a live stage and motion allowed; ?tour=0 ships the plain Start link. */
  const tourButton = $("tour"), tourStop = $("tour-stop");
  let touring = 0, tourRuns = 0, tourTop = 0, tourGlide = null;
  const tourFits = () => live && !phone.matches && !reduced.matches && !navigator.connection?.saveData && query.get("tour")!=="0";
  function offerTour() {
    const on = tourFits();
    if (!on && touring) { endTour("stopped"); return; }
    if (on) { tourButton.setAttribute("role","button"); tourButton.setAttribute("aria-pressed",String(!!touring)); }
    else { tourButton.removeAttribute("role"); tourButton.removeAttribute("aria-pressed"); }
    const word = !on ? "start" : touring ? "stop" : "tour";
    for (const el of tourButton.querySelectorAll("[data-word]")) {
      const show = el.dataset.word===word;
      if (show && el.hidden) el.animate([{opacity:0},{opacity:1}],{duration:150});
      el.hidden = !show;
    }
  }
  const tourSay = word => { $("tour-status").textContent = $("tour-words").querySelector(`[data-word="${word}"]`).textContent; };
  function endTour(how, by) {
    if (!touring) return;
    touring = 0;
    tourStop.animate([{opacity:1},{opacity:0}],{duration:200}).finished.then(() => { if (!touring) tourStop.hidden = true; });
    offerTour(); tourSay(how);
    // Stopped on the way to scene 5 by something that does not scroll: the page goes on to the nearer of the two scenes.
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
    const hold = async ms => { await pause(ms); return on(); };
    const jump = el => { el.scrollIntoView({behavior:"instant", block:"start"}); tourTop = scrollY; };
    offerTour(); tourSay("started");
    tourStop.hidden = false; tourStop.animate([{opacity:0},{opacity:1}],{duration:200});
    tourTop = scrollY; armReel();
    if (!await hold(1200)) return;
    // 1 and 2: the delivery, its film from 0:00 to the end
    autoPlayed = true; reel.pause(); seekTo(0);
    jump($("delivery"));
    const asked = performance.now();
    await until(() => !on() || (scene===2 && !stage.moving), 2500);
    await until(() => !on() || !!reel.error || reel.readyState>=3, Math.max(0,2500-(performance.now()-asked)));
    if (!on()) return;
    let playing = false;
    if (reel.readyState>=3 && !reel.error) { seekTo(0); playReel(); playing = await until(() => !on() || !reel.paused, 1500); }
    if (!on()) return;
    if (playing) {
      await until(() => !on() || reel.ended || !!reel.error, 30000);
      if (!on()) return;
      if (!reel.ended) reel.pause();
      if (!await hold(900)) return;
    } else if (!await hold(4000)) return;                       // no film: the scene holds on its poster
    // 3: the field, the lap along the wall replayed
    task = 2; view = "path"; played = false; pathDone = false;
    for (const radio of document.querySelectorAll("#task-list input")) radio.checked = radio.value==="2";
    jump($("tasks"));
    await until(() => !on() || (scene===3 && pathDone), 8000);
    if (!on() || !await hold(3100)) return;
    // 4 to 6: inside, one view after the other
    const pick = name => { for (const radio of document.querySelectorAll('.ov-seg input[name="group"]')) radio.checked = radio.value===name; showGroup(name); };
    openUp.value = "55"; openUp.dispatchEvent(new Event("input"));
    pick("sense"); jump($("inside"));
    await until(() => !on() || (scene===4 && !stage.moving), 2500);
    if (!on() || !await hold(5700)) return;
    for (const name of ["decide","act"]) {
      const since = performance.now(); pick(name);
      await pause(60); await until(() => !on() || !stage.moving, 2500);
      if (!on() || !await hold(Math.max(0,6000-(performance.now()-since)))) return;
    }
    // 7 and 8: the stage is seen leaving, then the doors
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
  stage.set({...carView(VIEWS.hero)});
  syncFloor();
  watch();
  land();
  const status = $("stage-status");
  const modelUrl = query.get("model") || canvas.dataset.model || "vehicle-v5/assembly-lite.glb";
  async function start() {
    if (query.has("still-only") || navigator.connection?.saveData) { flatten(); return; }
    const opening = scene===1 && scrollY<40;
    try {
      if (query.has("no-webgl")) throw Error("3D switched off for a test");
      await stage.load(modelUrl);
    } catch (error) {
      flatten(); status.hidden = false;      // only a visitor who should have had 3D is told
      return;
    }
    live = true; hotspots.hidden = false; offerTour();
    if (scene===4) stage.highlight(GROUPS[group]);
    requestAnimationFrame(() => {
      box.classList.add("is-live");
      placeSpots(true);
      const breathe = opening && scene===1 && !reduced.matches && !query.has("calm");
      // The parts breathe out and settle, once per visit; the slow turn starts after that.
      if (breathe) stage.to({explode:.6}, 520, {delay:320, ease:"out"}).then(() => { if (scene===1) stage.to({explode:0}, 1400, {ease:"out"}); });
      if (scene===1) turnLater((breathe ? 2240 : 0)+1200);
      $("drag-hint").hidden = turned;
    });
  }
  /* A phone can take the 3D context away (another app in front, memory running short). The car would
     vanish for good, so the stage goes flat, exactly as when 3D never started. */
  canvas.addEventListener("stage-lost",() => {
    if (!live) return;
    live = false; lost = true; clearTimeout(turnTimer); hotspots.hidden = true; box.classList.remove("is-live");
    flatten(); offerTour();
  });
  /* When the context comes back it is empty. The model is read again (from the browser's cache) and the
     stage leaves the stills; its values followed every scene change meanwhile, so the car is where it should be. */
  let lost = false;
  canvas.addEventListener("stage-restored",async () => {
    if (!lost) return;
    try { await stage.load(modelUrl); } catch (error) { return; }      // the stills stay
    if (!lost) return;
    lost = false; flat = false; live = true;
    body.classList.remove("is-flat"); flatNotes.hidden = true; hotspots.hidden = false; box.classList.add("is-live");
    if (scene===4) stage.highlight(GROUPS[group]);
    syncFloor(); placeSpots(true); offerTour();
  });
  const idle = globalThis.requestIdleCallback || (f => setTimeout(f,200));
  if (document.readyState==="complete") idle(start); else addEventListener("load",() => idle(start,{timeout:1200}));

  /* ?meter: what a frame costs on this machine, on the stage. The time is the whole frame, GPU included
     (the stage waits for it when measuring), over the frames of the last second or so. */
  if (meter) {
    const box2 = document.createElement("pre"), times = [];
    box2.style.cssText = "position:fixed;left:8px;bottom:8px;z-index:99;margin:0;padding:8px 10px;background:rgba(1,31,91,.92);color:#fff;font:500 11px/1.45 ui-monospace,Menlo,monospace;border-radius:4px;pointer-events:none;white-space:pre";
    document.body.append(box2);
    let frames = 0, picks = 0, since = performance.now(), worst = 0;
    stage.onFrame(() => { times.push(stage.stats.lastDrawMs); if (times.length>240) times.shift(); frames++; worst = Math.max(worst,stage.stats.lastDrawMs); });
    setInterval(() => {
      const now = performance.now(), sorted = [...times].sort((a,b) => a-b), at = q => sorted.length ? sorted[Math.min(sorted.length-1,Math.floor(q*sorted.length))].toFixed(1) : "-";
      const s = stage.stats, fps = frames/((now-since)/1000), pick = (s.pickPasses-picks)/((now-since)/1000);
      box2.textContent = `scene ${scene}  ${frames ? fps.toFixed(0)+" frames/s drawn" : "at rest, nothing drawn"}\n${frames ? "frame ms" : "last move"}  median ${at(.5)}  95% ${at(.95)}${frames ? "  worst "+worst.toFixed(1) : ""}\ndraw calls ${s.calls}  triangles ${s.triangles}\ncover passes ${pick.toFixed(1)}/s\ncanvas ${canvas.width} x ${canvas.height}  ratio ${s.pixelRatio}  smoothing ${query.get("aa")==="0" ? "off" : "on"}`;
      frames = 0; picks = s.pickPasses; since = now; worst = 0;
    }, 1000);
  }

  // ---- hooks for the review harness and the still renderer
  globalThis.__overview = {
    stage, carView, VIEWS, GROUPS,
    get live() { return live; }, get scene() { return scene; },
    showGroup,
    /* Render a named view as a square still with a clear background. */
    still(name, px=1200, pose={}) {
      Object.assign(canvas.style,{position:"fixed", inset:"auto", left:"0", top:"0", width:px+"px", height:px+"px", opacity:"1", zIndex:"99"});
      stage.turn(0).highlight(pose.highlight||null);
      const view = name==="delivery" ? {...VIEWS.delivery, size:VIEWS.delivery.span*1.25} : VIEWS[name];
      stage.set({explode:0, jaws:0, tilt:0, ...carView({...view, shiftY:0}), shiftX:name==="delivery" ? -.1 : 0, ...(pose.values||{})});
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
