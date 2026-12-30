"use strict";

(() => {
  const atlas = window.R6_CAMERA_ATLAS;
  const get = id => document.getElementById(id);
  const frames = atlas.frames;
  const byId = new Map(frames.map(f => [f.id, f]));
  const photos = frames.filter(f => f.image);
  const caseLayer = {"2026-12-01-30320": "baseline", "2026-12-01-29338": "dec-int8",
                     "2026-12-01-19552": "dec-int8", "2026-12-01-16532": "nov28-int8-sim"};
  const stories = {
    "2026-12-01-30320": "One cube shares the frame with a white beacon. Only the cube is a pickup target. Switch to the shape template to see what the recorded rule missed.",
    "2026-12-01-29338": "The cube was 250 mm ahead and 25 mm to the right. Compare the shape template’s box with the frozen December Pico output.",
    "2026-12-01-19552": "Two cubes sit on opposite sides of the frame. The December detector returned both outlines on this held-out development placement.",
    "2026-12-01-16532": "A green obstacle occupies the course. The 28 November model predicted a cube here. Both later INT8 models left the image clear.",
    "2026-11-30-25156": "Both detectors found two cubes. Compare the outlines on the right-hand cube using the two November model versions.",
    "2026-11-26-35646": "The cube was physically on the car’s left. The older installation put it near the right edge of the stored image."
  };
  const names = {
    original: "Original pixels", reviewed: "Human annotation", baseline: "General rule replay", gripper:"On-car gripper rule",
    shape: "Shape template", integer: "Integer tree", recorded: "Recorded rule",
    fullframe: "Full-frame rule", "nov28-pytorch":"28 Nov PyTorch FP32", "nov28-onnx":"28 Nov ONNX FP32",
    "nov28-int8-sim":"28 Nov host INT8", "nov30-pytorch":"30 Nov PyTorch FP32", "nov30-onnx":"30 Nov ONNX FP32",
    "nov30-int8-sim":"30 Nov host INT8", "dec-pytorch":"1 Dec PyTorch FP32", "dec-onnx":"1 Dec ONNX FP32", "dec-int8":"1 Dec host INT8"
  };
  const scenes = {single:"one cube", multiple:"multiple cubes", empty:"no cube", tape:"tape, no cube", beacon:"beacon, no cube"};
  const details = {"纯空地":"empty floor", "两个白块":"two cubes", "三个白块":"three cubes", "白胶带":"white tape",
    "灰胶带":"grey tape", "灰白胶带同框":"white and grey tape", "绿色立体物":"green obstacle", "蓝色立体物":"blue obstacle",
    "白色圆柱 Beacon":"white cylindrical beacon", white_cube_with_beacon:"white cube with a beacon"};
  const verdict = {single_fail:"Single-cube criterion missed.",single_hit:"Single-cube criterion met.",
    negative_fp:"False cube detection.",negative_clear:"Correctly left clear.", multiple_primary_hit:"The primary box matched a cube.",
    multiple_primary_fail:"The primary box missed the overlap threshold."};
  const dateLabel = d => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", {month:"long",day:"numeric",timeZone:"UTC"});
  const sceneText = f => details[f.detail] || scenes[f.kind] || "field placement";
  const timeLabel = f => dateLabel(f.day) + (f.session === "dec-evening" ? " · evening session" : "");
  const session = get("session"), observation = get("observation"), exposure = get("exposure");
  const thumbs = get("filmstrip");
  let selected = byId.get("2026-12-01-30320");
  let layer = "baseline";
  let matching = photos;

  function svg(tag, attrs) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);
    return node;
  }
  function draw(target, truth, output) {
    const boxes = [];
    for (const [rows, kind] of [[truth, "review-box"], [output, "detector-box"]]) {
      for (const [x,y,x1,y1] of rows)
        boxes.push(svg("rect", {x, y, width:x1-x, height:y1-y, class:kind}));
    }
    target.replaceChildren(...boxes);
  }
  function measure(f) {
    if (f.disputed) return "The signed side label is disputed at this 285 mm placement.";
    if (!f.measured) return f.truth.length ? "No ruler measurement recorded for this exposure." : "No measured cube position.";
    const {forwardMm: fwd, leftMm: left} = f.measured;
    const object = f.truth.length ? "Cube" : "Scene object";
    if (!Number.isFinite(fwd) || !Number.isFinite(left)) return "No complete two-axis ruler measurement.";
    return object + " · " + fwd + " mm forward, " + (left === 0 ? "centered" : Math.abs(left) + " mm " + (left > 0 ? "left" : "right")) + ".";
  }
  function readOutput(f, key) {
    if (key === "original") return "The image is shown in its as-captured orientation.";
    if (key === "reviewed") return f.truth.length ? f.truth.length + (f.truth.length === 1 ? " cube outlined" : " cubes outlined") + " by the field review." : "Field review confirmed no white cube.";
    if (key === "gripper") return "0 candidates. This is the observation saved by the on-car gripper rule at capture time.";
    const m = f.outputs[key];
    const count = m.count + (m.count === 1 ? " candidate." : " candidates.");
    const judgement = typeof m.strict === "boolean" ? (m.strict ? "Correct for this exposure." : "Missed the strict match criterion.") : verdict[m.verdict] || "";
    const overlap = m.iou && m.iou.length ? " Best overlap per cube " + m.iou.map(x => x.toFixed(3)).join(" / ") + "." : "";
    return count + " " + judgement + overlap + (m.count > m.boxes.length ? " Only the primary box coordinates were recorded." : "");
  }
  function paint() {
    const m = selected.outputs[layer];
    draw(get("overlays"), layer === "original" ? [] : selected.truth, m ? m.boxes : []);
    for (const button of get("layer-buttons").querySelectorAll("button")) button.setAttribute("aria-pressed",String(button.dataset.layer === layer));
    const more = get("other-layer");
    if (more) more.value = [...more.options].some(o=>o.value === layer) ? layer : "";
    get("overlap-reading").textContent = readOutput(selected, layer);
    const lights = document.querySelectorAll(".camera-view .photo-legend");
    lights[0].hidden = layer === "original";
    lights[1].hidden = !m;
  }
  function setLayerControls(f) {
    const group = get("layer-buttons");
    group.replaceChildren();
    const primary = ["original","reviewed",...(f.outputs.gripper ? ["gripper"] : []),"baseline","shape",...(f.outputs["dec-int8"] ? ["dec-int8"] : [])];
    for (const key of primary) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.layer = key;
      button.textContent = key === "baseline" && f.session === "dec-evening" ? "Recorded rule" : names[key];
      group.append(button);
    }
    const otherKeys = Object.keys(f.outputs).filter(key => !primary.includes(key) && key !== "recorded");
    if (otherKeys.length) {
      const label = document.createElement("label");
      label.className = "additional-model";
      label.append("Other detectors");
      const more = document.createElement("select"); more.id = "other-layer";
      more.add(new Option("Choose detector", ""));
      for (const key of otherKeys) more.add(new Option(names[key],key));
      more.addEventListener("change", () => { if (more.value) layer = more.value; paint(); });
      label.append(more); group.append(label);
    }
  }
  function selectFrame(f, preferred, scroll = false) {
    selected = f;
    layer = preferred || (!f.outputs[layer] && !["original","reviewed"].includes(layer) ? "baseline" : layer);
    exposure.value = f.id;
    const img = get("frame-image");
    img.src = f.image; img.alt = "Gripper camera, exposure " + f.seq + ", " + sceneText(f) + ".";
    get("frame-heading").textContent = "Exposure #" + f.seq;
    get("frame-date").textContent = timeLabel(f) + " · " + sceneText(f);
    get("frame-story").textContent = stories[f.id] || ("The gripper camera recorded " + sceneText(f) + " at this placement. Inspect its hand annotation and the detector outputs on the same pixels.");
    get("position").textContent = measure(f);
    get("placement").textContent = f.group;
    get("training-use").textContent = (f.picoRole === "fit" ? "December Pico fitting" : "December Pico development check after freezing") +
      " · " + ({fit:"rule fitting",validation:"rule development check",regression:"historical rule regression"}[f.ruleRole] || f.ruleRole);
    const acquisition = f.session === "dec-evening" ?
      "The PNG preserves the RGB565 pixels. The general rule replay reproduces the camera's recorded primary box and count on all 54 evening images." :
      "The JPEG and RGB565 come from the same exposure. The on-car gripper layer shows its recorded observation. The general rule and template were replayed on the host.";
    get("frame-note").textContent = acquisition + (f.clipped ? " The lower image edge clips the cube." : "");
    get("jpeg-download").href = f.image;
    get("jpeg-download").textContent = f.image.endsWith(".png") ? "Lossless sensor PNG" : "Original camera JPEG";
    get("raw-download").href = f.raw;
    get("pixel-kind").textContent = f.image.endsWith(".png") ? "240 × 240 · decoded RGB565" : "240 × 240 · camera JPEG";
    const idx = matching.indexOf(f);
    get("previous").disabled = idx <= 0; get("next").disabled = idx === matching.length-1;
    get("sample-count").textContent = (idx+1) + " of " + matching.length + " matching photographs";
    for (const b of document.querySelectorAll("[data-case]")) b.setAttribute("aria-pressed",String(b.dataset.case === f.id));
    for (const b of thumbs.children) {
      const active = b.dataset.frame === f.id;
      b.setAttribute("aria-pressed",String(active));
      if (scroll && active && get("browse-tools").open) {
        const delta = b.getBoundingClientRect().left - thumbs.getBoundingClientRect().left;
        if (delta < 0 || delta + b.offsetWidth > thumbs.clientWidth) thumbs.scrollLeft += delta - thumbs.clientWidth/2 + b.offsetWidth/2;
      }
    }
    setLayerControls(f); paint();
  }
  function accepts(f, mode) {
    if (mode === "single" || mode === "multiple") return f.kind === mode;
    if (mode === "negative") return !f.truth.length;
    if (mode === "beacon") return f.kind === "beacon" || f.detail.toLowerCase().includes("beacon");
    if (mode === "geometry") return Boolean(f.measured) && !f.disputed;
    if (mode === "disputed") return f.disputed;
    if (mode === "validation") return f.picoRole === "validation";
    return true;
  }
  function filter(preferred) {
    matching = photos.filter(f => (session.value === "all" || f.session === session.value) && accepts(f, observation.value));
    get("explorer").classList.toggle("no-matches",!matching.length);
    get("no-frames").hidden = Boolean(matching.length);
    exposure.disabled = !matching.length;
    exposure.replaceChildren(); thumbs.replaceChildren();
    for (const f of matching) {
      const label = timeLabel(f) + " · #" + f.seq + " · " + sceneText(f);
      exposure.add(new Option(label,f.id));
      const button = document.createElement("button"); button.type = "button";
      button.setAttribute("aria-label","Show " + label); button.dataset.frame = f.id;
      const img = document.createElement("img"); img.loading="lazy"; img.width=56; img.height=56; img.alt=""; img.src=f.image;
      button.append(img, "#" + f.seq); thumbs.append(button);
    }
    if (matching.length) selectFrame(matching.includes(selected) ? selected : matching[0],preferred);
    else {
      get("sample-count").textContent="0 matching photographs";
      get("previous").disabled = get("next").disabled = true;
    }
  }
  function jump(id, mode) {
    const f = byId.get(id); if (!f || !f.image) return false;
    selected = f; session.value="all"; observation.value="all"; filter(mode);
    return true;
  }
  session.addEventListener("change",()=>filter());
  observation.addEventListener("change",()=>filter());
  exposure.addEventListener("change",()=>selectFrame(byId.get(exposure.value),null,true));
  get("layer-buttons").addEventListener("click",e=>{const b=e.target.closest("button[data-layer]");if(b){layer=b.dataset.layer;paint();}});
  get("reset-filters").addEventListener("click",()=>{session.value="all";observation.value="all";filter();session.focus();});
  document.querySelectorAll("[data-case]").forEach(b=>b.addEventListener("click",()=>jump(b.dataset.case,caseLayer[b.dataset.case])));
  thumbs.addEventListener("click",e=>{const b=e.target.closest("[data-frame]");if(b)selectFrame(byId.get(b.dataset.frame),null,true);});
  for(const [id,offset] of [["previous",-1],["next",1]]) get(id).addEventListener("click",()=>{
    const f=matching[matching.indexOf(selected)+offset]; if(f)selectFrame(f,null,true);
  });
  const link = new URLSearchParams(location.search).get("frame");
  if (!jump(link,caseLayer[link])) filter("baseline");

  const pairSelect=get("paired-exposure");
  const paired=photos.filter(f=>f.outputs["nov30-onnx"]);
  for(const f of paired)pairSelect.add(new Option("#"+f.seq+" · "+sceneText(f),f.id));
  pairSelect.value="2026-11-30-25156";
  function compare(){
    const f=byId.get(pairSelect.value);
    const backend=document.querySelector('[name="backend"]:checked').value;
    for(const [key,model] of [["old","nov28"],["new","nov30"]]){
      const m=f.outputs[model+"-"+backend],img=get(key+"-photo");
      img.src=f.image;img.alt="Exposure "+f.seq+" showing "+sceneText(f)+", "+(key==="old"?"28 November":"30 November")+" detector overlay.";
      draw(get(key+"-drawing"),f.truth,m.boxes);
      get(key+"-metric").textContent=m.count ? "IoU "+m.iou.map(x=>x.toFixed(3)).join(" / ") : "No boxes";
      if(!f.truth.length && m.count)get(key+"-metric").textContent=m.count+" false "+(m.count===1?"detection":"detections");
    }
    const old=f.outputs["nov28-"+backend], now=f.outputs["nov30-"+backend];
    const summary=old.strict && now.strict ? "Both models meet the whole-frame criterion." :
      old.strict ? "Only the 28 November model passes the whole-frame criterion." :
      now.strict ? "Only the 30 November model passes the whole-frame criterion." : "Both models miss the whole-frame criterion.";
    get("paired-reading").textContent="Exposure #"+f.seq+" · "+summary+
      (f.seq===25156 && backend==="int8-sim"?" The right-hand overlap falls from 0.714 to 0.673 against the 0.70 threshold.":"");
  }
  pairSelect.addEventListener("change",compare);
  document.querySelectorAll('[name="backend"]').forEach(b=>b.addEventListener("change",compare));
  get("paired-gallery-link").addEventListener("click",()=>{
    jump(pairSelect.value,"nov30-"+document.querySelector('[name="backend"]:checked').value);
  });
  compare();

  const cal=window.R6_VISION_STUDY.calibration.filter(r=>byId.has("2026-11-26-"+r.seq));
  const fitSelect=get("fit-exposure");
  for(const r of cal)fitSelect.add(new Option(r.placement+" · #"+r.seq+" · "+r.forward+" mm forward",r.seq));
  fitSelect.value="29777";
  function projectCad(f) {
    // fit_camera_cad.py projects the 50.8 mm cube in its measured chassis frame.
    // The v5 axle is at (83,58.5) mm. Lens offsets (42,32.2) rotate with the gripper.
    const pitch=7.5*Math.PI/180, total=.0396+pitch;
    const lensX=83+42*Math.cos(pitch)+32.2*Math.sin(pitch);
    const lensZ=58.5-42*Math.sin(pitch)+32.2*Math.cos(pitch);
    const points=[];
    for(const dx of [-25.4,25.4])for(const dy of [-25.4,25.4])for(const dz of [0,50.8]){
      const x=f.forward+163-lensX+dx,y=f.left+8.1+dy,z=dz-lensZ;
      const depth=x*Math.cos(total)-z*Math.sin(total);
      points.push([116+424*y/depth,120-424*(x*Math.sin(total)+z*Math.cos(total))/depth]);
    }
    return points;
  }
  function fit(){
    const r=cal.find(row=>row.seq===fitSelect.value),isCad=document.querySelector('[name="geometry"]:checked').value==="cad";
    const points=isCad?projectCad(r):r.corners;
    const us=points.map(p=>p[0]),vs=points.map(p=>p[1]);
    const box=[Math.min(...us),Math.min(...vs),Math.max(...us),Math.max(...vs)];
    const rms=Math.sqrt(box.reduce((sum,v,i)=>sum+(v-r.truth[i])**2,0)/4);
    draw(get("fit-drawing"),[r.truth],[]);
    const edges=[];
    points.forEach(([u,v],i)=>{for(const bit of [1,2,4]){const j=i^bit;if(j>i)edges.push("M"+u+","+v+"L"+points[j].join(","));}});
    get("fit-drawing").append(svg("path",{class:"wire-cube",d:edges.join(" ")}));
    get("fit-photo").src=byId.get("2026-11-26-"+r.seq).image;
    get("fit-photo").alt="Calibration exposure "+r.seq+", cube "+r.forward+" mm forward.";
    get("fit-reading").textContent="#"+r.seq+" · "+(isCad?"Published v5 geometry":"Free lens geometry")+" · four-edge RMS on this image "+rms.toFixed(2)+" px.";
  }
  fitSelect.addEventListener("change",fit);
  document.querySelectorAll('[name="geometry"]').forEach(b=>b.addEventListener("change",fit));fit();

  const records=frames.filter(f=>!f.image);
  const recordSelect=get("record-exposure");
  for(const f of records)recordSelect.add(new Option("#"+f.seq+" · "+sceneText(f),f.id));
  function showRecord(){
    const f=byId.get(recordSelect.value);
    const tuple=boxes=>boxes.length ? boxes.map(b=>"["+b.join(", ")+"]").join(" · ") : "none";
    get("record-summary").textContent=timeLabel(f)+" · "+sceneText(f)+". Corners are [left, top, right, bottom] on the original 240 px square.";
    get("record-boxes").textContent="Reviewed     "+tuple(f.truth)+"\nCamera rule  "+tuple(f.outputs.baseline.boxes)+"\nTemplate     "+tuple(f.outputs.shape.boxes);
  }
  recordSelect.addEventListener("change",showRecord);showRecord();
})();
