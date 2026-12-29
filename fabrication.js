/* The native occurrence tree and the color GLB use the same stable node order. */
(() => {
  "use strict";
  const byId = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  // Links saved before v5 used unversioned part identifiers from the v4 index.
  const historical = params.get("cad")==="v4" || (!params.has("cad") &&
    (params.has("part") || location.hash==="#v4-workbench"));
  const revision = historical ? "v4" : "v5";
  const meshURL = historical ? "media/r6-v4-color.glb" : "vehicle-v5/assembly.glb?v=961d45336836";
  const archiveURL = historical ? "fabrication/robot-model-v4.zip" : "vehicle-v5/assembly.zip";
  const index = JSON.parse(byId(historical ? "fab-record" : "fab-record-v5").textContent);
  document.body.dataset.cadRevision=revision;
  byId("orbit-shell").dataset.vehicleUrl=meshURL;
  if (historical) {
    const template=byId("v4-catalogue").content;
    byId("catalog-rows").replaceChildren(...template.querySelectorAll("tr"));
    byId("fab-exclusions").replaceChildren(...template.querySelectorAll("li"));
    byId("fab-caption").replaceChildren(...template.querySelector("p").childNodes);
    byId("catalog-count").textContent="58 original v4 files";
    byId("catalog-description").textContent="The earlier assembly saves its gripper suppressed. Its 58 source files include original parts, assemblies and STEP references.";
    byId("catalog-links").replaceChildren(fileLink("fabrication/v4-inventory.json","V4 file checksums"),
      fileLink("fabrication/assembly-index.json","V4 occurrence and source index"));
    byId("fab-intro-copy").textContent="This earlier vehicle revision saves its gripper suppressed. Rotate or explode its remaining components, or switch to v5 to see the installed front module.";
    byId("fab-package").href=archiveURL;
    byId("fab-package").textContent="Download v4 CAD ↓";
    byId("v5-workbench").removeAttribute("aria-current");
    byId("v4-workbench").setAttribute("aria-current","page");
    byId("installed-spots").hidden=true;
    const poster=document.querySelector(".orbit-poster");
    poster.src="media/r6-v4-color.jpg";poster.alt="Earlier v4 chassis assembly with its gripper suppressed.";
  }
  const groups = new Map(index.groups.map(part => [part.id, part]));
  const nodeParts = new Map();
  for (const part of index.groups.filter(item => item.kind === "part")) {
    part.occurrences.forEach((occurrence, number) => {
      if (occurrence.nodes.length !== 1 || nodeParts.has(occurrence.nodes[0])) throw Error("Ambiguous visible CAD part.");
      nodeParts.set(occurrence.nodes[0], {part,number});
    });
  }
  if (nodeParts.size !== index.nodeNames.length) throw Error("The parts index does not cover the vehicle.");
  const picker = byId("fab-type"), finder = byId("fab-find"), copies = byId("fab-instance");
  const slide = byId("fab-explode"), output = byId("fab-explode-value");
  let lightNote = null;   // the sentence under the sliders, kept while the light mesh shows a truer one
  const whole = byId("fab-whole"), isolate = byId("fab-isolate"), locate = byId("fab-locate");
  let chosen = groups.get(params.get("part")) || null;
  let copy = params.get("instance") === "all" ? "all" : Number(params.get("instance") || 1) - 1;
  if (copy !== "all" && (!Number.isInteger(copy) || copy < 0 || copy >= (chosen?.occurrences.length || 1))) copy=0;
  let mode = params.get("view") === "locate" ? "locate" : "isolate";
  let model = "vehicle", source = null, sourceFile = null, preview = null, viewer, percent = 35;
  const grippers = {Jaws:"Jaws",Gripper_body:"Gripper body",Servo_rack:"Servo rack"};

  function fileLink(path,label) {
    const link=document.createElement("a");
    link.href=path;link.download="";link.textContent=label;return link;
  }
  /* Find a part (round 04): the typed words open a list of the parts that answer them, directly under the field. */
  const found=byId("fab-found"), foundBox=byId("fab-found-box");
  const inPage=text=>(globalThis.AFF_T && globalThis.AFF_T(text)) || "";   // the Chinese page's word for a run-time name, where it has one
  /* A part's name on the Chinese page. Some names have their Chinese only together with the count, as the list below prints them. */
  const pageName=entry=>inPage(entry.label) || inPage(entry.label+" ("+entry.occurrences.length+")").replace(/\s*[（(]\s*\d+\s*[）)]\s*$/,"");
  /* Everyday words a Chinese reader may type (i18n/part-words-zh.tsv): they find a part or a group and are never shown. */
  const alsoCalled=(kind,label)=>{const words=globalThis.AFF_WORDS, key=globalThis.AFF_KEY;return (words && key && words[kind][key(label)]) || "";};
  const chipWords=new Map();   // part name → [the words on its chip, the heading of its row of chips], in the page's language
  if(!historical) for(const button of byId("installed-spots").querySelectorAll("[data-spot]")) {
    const heading=button.parentElement.previousElementSibling;
    chipWords.set(button.dataset.spot,[button.textContent,heading?heading.textContent:""]);
  }
  let hits=[], active=-1;
  /* Every typed word must be found. Parts answer by their own names; only when none does, the parts of a group answer by the group's name. */
  function search(value) {
    const words=value.split(/\s+/), own=[], grouped=[];
    const has=text=>{const low=text.toLocaleLowerCase();return words.every(word=>low.includes(word));};
    index.systems.forEach((system,number) => {
      for (const entry of index.groups.filter(g=>g.system===number)) {
        const chip=chipWords.get(entry.name) || ["",""];
        const names=[entry.name,entry.label,pageName(entry),chip[0],alsoCalled("part",entry.label),...entry.originals].join(" ");
        if (has(names)) own.push(entry);
        else if (has([names,system,inPage(system),chip[1],alsoCalled("group",system)].join(" "))) grouped.push(entry);
      }
    });
    return own.length ? own : grouped;
  }
  function mark(row) {
    active=row;
    Array.from(found.children).forEach((item,n)=>item.setAttribute("aria-selected",String(n===row)));
    if (row<0) finder.removeAttribute("aria-activedescendant");
    else {
      finder.setAttribute("aria-activedescendant","fab-found-"+row);
      const item=found.children[row];   // keep the marked row inside the list's own window; the page stays where it is
      if (item.offsetTop<found.scrollTop) found.scrollTop=item.offsetTop;
      else if (item.offsetTop+item.offsetHeight>found.scrollTop+found.clientHeight) found.scrollTop=item.offsetTop+item.offsetHeight-found.clientHeight;
    }
  }
  function listFound(open) {
    const show=open && finder.value.trim()!=="";
    foundBox.hidden=!show;finder.setAttribute("aria-expanded",String(show));
    if (!show) {found.replaceChildren();mark(-1);return;}
    found.replaceChildren(...hits.map((entry,n) => {
      const row=document.createElement("li"), name=document.createElement("span"), group=document.createElement("span");
      row.id="fab-found-"+n;row.setAttribute("role","option");row.dataset.part=entry.id;
      name.className="ff-name";name.textContent=pageName(entry) || entry.label;
      if (entry.occurrences.length>1) {
        const count=document.createElement("span");count.className="ff-count";count.textContent="×"+entry.occurrences.length;
        name.append("\u00a0",count);   // the count stays with the last word of the name
      }
      group.className="ff-group";group.textContent=index.systems[entry.system];
      row.append(name,group);return row;
    }));
    found.hidden=!hits.length;found.scrollTop=0;
    mark(chosen ? hits.indexOf(chosen) : -1);
  }
  /* The list below the field always holds every part, so it reads the same whatever is typed above it. */
  function fillPicker() {
    const value=finder.value.trim().toLocaleLowerCase();
    hits=value ? search(value) : [];
    picker.replaceChildren(new Option("Complete "+revision+" vehicle",""));
    index.systems.forEach((system,number) => {
      const options=document.createElement("optgroup");options.label=inPage(system) || system;
      for (const entry of index.groups.filter(g=>g.system===number)) {
        const count=entry.occurrences.length;
        options.append(new Option(entry.label+(count>1?" ("+count+")":""),entry.id));
      }
      if (options.children.length) picker.append(options);
    });
    picker.value=chosen?.id || "";
    byId("fab-filter-note").textContent=value ? (hits.length===0?"No part matches":hits.length===1?"1 part matches":hits.length+" parts match") : "";
  }
  function selectionNodes() {
    if (!chosen) return null;
    const occ=copy==="all" ? chosen.occurrences : [chosen.occurrences[copy]];
    return new Set(occ.flatMap(item=>item.nodes));
  }
  function updateAddress() {
    const url=new URL(location.href);
    for (const key of ["model","part","instance","view"]) url.searchParams.delete(key);
    url.searchParams.set("cad",revision);
    if (model!=="vehicle") url.searchParams.set("model",model);
    if (chosen) {
      url.searchParams.set("part",chosen.id);
      if (copy!==0) url.searchParams.set("instance",copy==="all"?"all":String(copy+1));
      if (mode==="locate") url.searchParams.set("view","locate");
    }
    url.hash="assembly";history.replaceState(null,"",url);
  }
  function showInspector() {
    const external=model!=="vehicle";
    for (const button of byId("installed-spots").querySelectorAll("[data-spot]"))
      button.setAttribute("aria-pressed",String(!external && chosen?.name===button.dataset.spot));
    whole.hidden=!chosen && !external;
    picker.value=chosen?.id || "";
    byId("fab-instance-row").hidden=!chosen || chosen.occurrences.length===1;
    byId("fab-inspection-mode").hidden=!chosen;
    isolate.setAttribute("aria-pressed",String(mode==="isolate"));
    locate.setAttribute("aria-pressed",String(mode==="locate"));
    const native=byId("fab-instance-path"), links=byId("fab-downloads"), summary=byId("fab-summary");
    const coordinates=byId("fab-coordinate");
    native.hidden=true;
    coordinates.hidden=true;
    links.replaceChildren();
    if (external) {
      byId("fab-name").textContent=grippers[model];
      summary.textContent="Team-confirmed final gripper part in its original STEP coordinates.";
      links.append(fileLink("fabrication/gripper-latest/"+model+".step","Original STEP ↓"),fileLink("media/gripper/"+model+".glb","Browser mesh ↓"));
    } else if (!chosen) {
      byId("fab-name").textContent="Vehicle assembly "+revision+".0";
      summary.textContent=historical ? "The visible finishes follow the field photographs. The saved v4 configuration suppresses the gripper." :
        "267 visible CAD instances include the installed gripper and camera, plus the gray CAD ground reference beneath the wheels.";
      links.append(fileLink(archiveURL,"Original assembly ZIP ↓"),fileLink(meshURL,"Color GLB ↓"));
    } else {
      byId("fab-name").textContent=chosen.label;
      copies.replaceChildren();
      chosen.occurrences.forEach((occ,n)=>copies.append(new Option(occ.label || "Instance "+(n+1)+" of "+chosen.occurrences.length,n)));
      if(chosen.occurrences.length>1) copies.append(new Option("All "+chosen.occurrences.length+" instances","all"));
      copies.value=String(copy);
      const count=chosen.occurrences.length;
      let text=count+" saved "+(count===1?"instance":"instances")+". ";
      if(chosen.system===6) text+="This is the CAD ground reference.";
      else if(!chosen.native) text+="This embedded "+(chosen.kind==="assembly"?"subassembly":"body")+" is supplied in the original controller-board STEP.";
      else if (!historical && chosen.name==="TOF200C") text+="The CAD places two forward-facing units at the same height and two along each side. Instance names describe their CAD locations.";
      else if (!historical && ["Jaws","Gripper_body.step","Servo_rack"].includes(chosen.name)) text+="Team-confirmed installed gripper component. The separate STEP matches the v5 package.";
      else text+="Native "+(chosen.kind==="assembly"?"subassembly":"part")+" in the saved "+revision+" configuration.";
      if(mode==="locate") text+=" The selection is drawn through the pale surrounding parts.";
      summary.textContent=text;
      native.hidden=false;
      native.querySelector("code").textContent=copy==="all" ? chosen.occurrences.map(o=>o.path).join("\n") : chosen.occurrences[copy].path;
      if(copy!=="all" && chosen.occurrences[copy].originMm) {
        const [x,y,z]=chosen.occurrences[copy].originMm;
        coordinates.textContent="CAD origin (mm) · X "+x+" / Y "+y+" / Z "+z+". +X is right, +Y is up, −Z faces front.";
        coordinates.hidden=false;
      }
      for(const file of chosen.originals) {
        const ext=file.split(".").pop().toUpperCase();
        const label=file===chosen.native?"Original "+ext+" ↓":chosen.native?"Source "+ext+" ↓":"Parent "+ext+" ↓";
        const link=fileLink(historical ? "fabrication/cad/"+encodeURIComponent(file) : index.files[file].href,label);
        link.title=file;links.append(link);
      }
      const exported=document.createElement("button");
      exported.type="button";exported.className="mesh-export";exported.disabled=!sourceFile;
      exported.textContent="Selected geometry · GLB ↓";
      exported.title="Original selected meshes, materials and saved placements in metres.";
      exported.addEventListener("click",()=> {
        try {
          const blob=globalThis.R6FabricationGLB(sourceFile,selectionNodes(),index.modelSha256,meshURL,revision);
          const href=URL.createObjectURL(blob), link=document.createElement("a");
          link.href=href;link.download="r6-"+revision+"-"+chosen.id+"-"+(copy==="all"?"all":"instance-"+(copy+1))+".glb";
          document.body.append(link);link.click();link.remove();
          setTimeout(()=>URL.revokeObjectURL(href),30000);
        } catch(error) {
          byId("orbit-status").textContent="The selected geometry could not be exported. "+error.message;
        }
      });
      links.append(exported);
    }
  }

  function createBounds() { return {low:[Infinity,Infinity,Infinity],high:[-Infinity,-Infinity,-Infinity]}; }
  function extend(box,node,delta=[0,0,0]) {
    for(let a=0;a<3;a++) {
      box.low[a]=Math.min(box.low[a],node.low[a]+delta[a]);box.high[a]=Math.max(box.high[a],node.high[a]+delta[a]);
    }
  }
  function center(box) {return box.low.map((v,a)=>(v+box.high[a])/2);}
  function redraw() {
    if(!source||model!=="vehicle") { preview=null;slide.disabled=true;output.value="0%";viewer?.redraw();return; }
    const selected=selectionNodes(),isIsolated=selected && mode==="isolate";
    const nodes=isIsolated?source.nodes.filter(node=>selected.has(node.id)):source.nodes;
    slide.disabled=nodes.length<2;
    const amount=slide.disabled?0:percent/100;
    slide.value=String(amount*100);output.value=Math.round(amount*100)+"%";
    if(!selected && amount===0) {preview=source;viewer?.redraw();return;}
    const drawing=createBounds(), wholeBounds=createBounds(), clusters=new Map();
    // Keep the board's tiny terminals together in the overview. Isolating a subassembly exposes its own next level.
    const commonPrefix=(isIsolated && chosen.kind==="assembly" && copy!=="all") ? chosen.occurrences[copy].path+"/" : "";
    const paths=new Map();
    for(const node of nodes) {
      const path=commonPrefix && node.name.startsWith(commonPrefix)?node.name.slice(commonPrefix.length):node.name;
      const key=path.split("/")[0];
      paths.set(node.id,key);
      if(!clusters.has(key)) clusters.set(key,createBounds());
      extend(clusters.get(key),node);extend(wholeBounds,node);
    }
    const origin=center(wholeBounds);
    const visible=nodes.map(node=>{
      const root=center(clusters.get(paths.get(node.id))), local=center(node);
      const board=node.name.startsWith("YD-ESP32-S3-") && !commonPrefix;
      const delta=root.map((c,a)=>amount*((c-origin[a])*(a===1?1.45:.98)+(board?0:(local[a]-c)*.56)));
      const matrix=node.matrix.slice();
      for(let a=0;a<3;a++) matrix[12+a]+=delta[a];
      extend(drawing,node,delta);
      return {...node,matrix,muted:!!(selected && mode==="locate" && !selected.has(node.id))};
    });
    // The renderer draws a located component through its surroundings without changing its native transform.
    if(selected && mode==="locate") visible.sort((a,b)=>Number(b.muted)-Number(a.muted));
    preview={nodes:visible,center:center(drawing),span:Math.hypot(...drawing.high.map((v,a)=>v-drawing.low[a]))};
    viewer?.redraw();
  }
  function selectPart(part, instance=0, display="isolate", fromLink=false) {
    chosen=part;copy=instance;mode=display;
    if(!part) {percent=35;finder.value="";}
    if(fromLink || (part && finder.value.trim() && !search(finder.value.trim().toLocaleLowerCase()).includes(part))) finder.value="";   // typed words that do not name the chosen part would mislead
    if(model!=="vehicle") viewer.select("vehicle");
    else if(!source && part && byId("orbit-shell").getAttribute("aria-busy")!=="true") viewer?.load();
    fillPicker();showInspector();redraw();updateAddress();
    if(display==="isolate") viewer?.reset();
  }
  globalThis.R6FabricationExplorer={
    connect(controls){viewer=controls;byId("fab-selection").hidden=false;fillPicker();},
    selectModel(name) {
      model=name;
      if(name!=="vehicle") {chosen=null;copy=0;mode="isolate";percent=0;finder.value="";fillPicker();}
      showInspector();
    },
    loading(){source=null;sourceFile=null;preview=null;slide.disabled=true;showInspector();},
    /* The light mesh on a phone is one welded shape: it cannot be pulled apart, so the slider reads closed. */
    light(){
      slide.disabled=true;slide.value="0";output.value="full model only";output.classList.add("is-reason");
      const note=document.querySelector(".explosion-note");
      if(note && !lightNote) {lightNote=note.innerHTML;note.textContent="This is a lightweight copy of the model. Drag to rotate. To pull the layers apart, load the full CAD model.";}
    },
    ready(name,scene,raw) {
      if(name==="vehicle" && (scene.nodes.length!==index.nodeNames.length ||
         scene.nodes.some((n,i)=>n.name!==index.nodeNames[i] || n.id!==i))) {
        throw Error("The source index and vehicle geometry reference different CAD instances.");
      }
      if(lightNote) {document.querySelector(".explosion-note").innerHTML=lightNote;lightNote=null;}   // the full model is up: its own sentence is true again
      output.classList.remove("is-reason");
      source=scene;sourceFile=name==="vehicle"?raw:null;showInspector();redraw();
    },
    view(){return preview;},
    wanted(){return !!chosen;},   // a part is chosen, so the viewer needs the full model
    pick(id) {
      const hit=nodeParts.get(id);
      if(hit) selectPart(hit.part,hit.number,"locate");
    }
  };
  if(document.documentElement.lang.startsWith("zh") && !globalThis.AFF_T) addEventListener("load",()=>{if(globalThis.AFF_T) fillPicker();});   // the group names of the list below, once the page's words are loaded
  const choose=part=>{selectPart(part);listFound(false);};
  finder.addEventListener("input",()=>{
    if(finder.value.trim()==="" && chosen) {choose(null);return;}   // an emptied field: the complete vehicle again
    fillPicker();listFound(true);
  });
  finder.addEventListener("focus",()=>{if(finder.value.trim()) {fillPicker();listFound(true);}});
  finder.addEventListener("blur",()=>listFound(false));
  finder.addEventListener("keydown",e=>{
    const open=!foundBox.hidden;
    if(e.key==="ArrowDown" || e.key==="ArrowUp") {
      if(!finder.value.trim()) return;
      e.preventDefault();
      if(!open) {fillPicker();listFound(true);if(active>=0) return;}   // opened again on the chosen part: the first press only shows where it is
      if(hits.length) mark(e.key==="ArrowDown" ? (active+1)%hits.length : (active<=0?hits.length:active)-1);
    } else if(e.key==="Enter") {
      const part=open && active>=0 ? hits[active] : hits.length===1 ? hits[0] : null;
      if(part) {e.preventDefault();choose(part);}
    } else if(e.key==="Escape" && open) {e.preventDefault();listFound(false);}
  });
  foundBox.addEventListener("mousedown",e=>e.preventDefault());   // the field keeps the focus while a row is pressed
  found.addEventListener("click",e=>{
    const row=e.target.closest("[data-part]");
    if(row) choose(groups.get(row.dataset.part));
  });
  picker.addEventListener("change",()=>selectPart(groups.get(picker.value)||null));
  copies.addEventListener("change",()=>selectPart(chosen,copies.value==="all"?"all":Number(copies.value),mode));
  whole.addEventListener("click",()=>selectPart(null));
  isolate.addEventListener("click",()=>selectPart(chosen,copy,"isolate"));
  locate.addEventListener("click",()=>selectPart(chosen,copy,"locate"));
  slide.addEventListener("input",()=>{percent=Number(slide.value);redraw();});
  if(!historical) {
    const byName=new Map(index.groups.map(group=>[group.name,group]));
    for(const button of byId("installed-spots").querySelectorAll("[data-spot]")) {
      const group=byName.get(button.dataset.spot);
      if(!group) throw Error("The v5 catalogue is missing "+button.dataset.spot);
      button.addEventListener("click",()=>selectPart(group,button.hasAttribute("data-all")?"all":0,"locate",true));
    }
  }
  for(const link of document.querySelectorAll("[data-fab-part]")) link.addEventListener("click",event=>{
    if(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)return;
    event.preventDefault();selectPart(groups.get(link.dataset.fabPart)||null,0,link.hasAttribute("data-locate")?"locate":"isolate",true);
    byId("assembly").scrollIntoView({block:"start"});
  });
  const rows=Array.from(document.querySelectorAll(".source-table tbody tr")),fileFilter=byId("fab-file-search");
  fileFilter.addEventListener("input",()=>{
    const term=fileFilter.value.trim().toLocaleLowerCase();
    let count=0;
    for(const row of rows){row.hidden=!row.textContent.toLocaleLowerCase().includes(term);if(!row.hidden) count++;}
    byId("fab-file-count").textContent=term?count+" of "+rows.length+" source files.":"";
  });
  function reveal() {
    const id=location.hash.slice(1);
    if(!id) return;
    if(id==="v4-workbench" && !historical) {
      location.assign("?cad=v4#assembly");
      return;
    }
    const target=document.getElementById(id);
    if(!target) return;
    for(let element=target;element;element=element.parentElement) if(element.tagName==="DETAILS") element.open=true;
  }
  addEventListener("hashchange",reveal);reveal();
})();

// Jaws: a slider and a short open-and-close loop. The viewer turns each jaw about its servo shaft.
(() => {
  const slider=document.getElementById("fab-jaws"), play=document.getElementById("fab-jaws-play");
  if(!slider) return;
  const MAX=0.5;
  let timer=null;
  const send=value=>document.dispatchEvent(new CustomEvent("r6-jaws",{detail:MAX*value/100}));
  slider.addEventListener("input",()=>{ if(timer){cancelAnimationFrame(timer);timer=null;play.setAttribute("aria-pressed","false");} send(Number(slider.value)); });
  play.addEventListener("click",()=>{
    if(timer){cancelAnimationFrame(timer);timer=null;play.setAttribute("aria-pressed","false");return;}
    play.setAttribute("aria-pressed","true");
    const start=performance.now();
    const step=now=>{
      const t=((now-start)/2600)%1, value=Math.round(50-50*Math.cos(t*2*Math.PI));
      slider.value=String(value);send(value);
      timer=requestAnimationFrame(step);
    };
    timer=requestAnimationFrame(step);
  });
})();

// Gripper tilt: the MG996R tips the gripper, jaws and camera together. -30° reaches the floor, 90° folds it up for driving.
(() => {
  const slider=document.getElementById("fab-tilt"), play=document.getElementById("fab-tilt-play"), out=document.getElementById("fab-tilt-value");
  if(!slider) return;
  let timer=null;
  const send=deg=>{
    document.dispatchEvent(new CustomEvent("r6-tilt",{detail:deg*Math.PI/180}));
    const text=(deg>0?"+":"")+deg+"°"; if(out) out.textContent=text; slider.setAttribute("aria-valuetext",text);
  };
  const stop=()=>{ if(timer){cancelAnimationFrame(timer);timer=null;} play.setAttribute("aria-pressed","false"); };
  slider.addEventListener("input",()=>{ stop(); send(Number(slider.value)); });
  play.addEventListener("click",()=>{
    if(timer){stop();return;}
    play.setAttribute("aria-pressed","true");
    // Look ahead, lower to the floor, lift to carry, fold up, back to level: 6 s per loop.
    const keys=[[0,0],[.15,-25],[.35,-25],[.55,30],[.7,90],[.85,90],[1,0]];
    const start=performance.now();
    const step=now=>{
      const t=((now-start)/6000)%1; let deg=0;
      for(let i=1;i<keys.length;i++) if(t<=keys[i][0]){const [t0,a]=keys[i-1],[t1,b]=keys[i],u=(t-t0)/(t1-t0),e=u*u*(3-2*u);deg=Math.round(a+(b-a)*e);break;}
      slider.value=String(deg);send(deg);
      timer=requestAnimationFrame(step);
    };
    timer=requestAnimationFrame(step);
  });
})();
