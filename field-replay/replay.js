(() => {
  "use strict";
  const el = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  if (params.get("view") === "poster") document.body.classList.add("poster");
  const svgNS = "http://www.w3.org/2000/svg";
  function svg(parent, tag, props = {}, label = "") {
    const node = document.createElementNS(svgNS, tag);
    for (const [key, value] of Object.entries(props)) node.setAttribute(key, value);
    if (label) node.textContent = label;
    parent.append(node);
    return node;
  }
  function lastAt(rows, t) {
    let lo = 0, hi = rows.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (rows[mid][0] <= t) lo = mid + 1;
      else hi = mid;
    }
    return lo - 1;
  }
  const signed = (v, digits) => (v < 0 ? "−" : v > 0 ? "+" : "") + Math.abs(v).toFixed(digits);
  function motion([forward, left, turn]) {
    if (turn) return turn < 0 ? "Turn clockwise" : "Turn counterclockwise";
    if (left) return left < 0 ? "Strafe right" : "Strafe left";
    if (forward) return forward > 0 ? "Drive forward" : "Reverse";
    return "Neutral command";
  }
  const chapters = [[7, "Drive forward"], [26, "Turn clockwise"], [31, "Turn counterclockwise"],
                    [37, "Strafe right"], [41, "Strafe left"]];

  function createMap(data) {
    const root = el("map"), ground = el("ground"), labels = el("field-labels");
    const fullPath = el("route-path"), marker = el("position");
    let full = false, lines = [], transform, latest = 0;
    const tick = data.ticks, f = data.field;
    function drawBase() {
      const {width:w, height:h} = root.getBoundingClientRect();
      if (!w || !h) return;
      root.setAttribute("viewBox", `0 0 ${w} ${h}`);
      ground.replaceChildren(); labels.replaceChildren(); fullPath.replaceChildren(); marker.replaceChildren();
      const withLocator = !full && w >= 475;
      const left = withLocator ? Math.min(w*.23,151) : 27;
      const bounds = full ? [0,0,f.lengthM,f.widthM] : [2.26,.21,3.60,1.45];
      const sx = (w-left-12) / (bounds[2]-bounds[0]), sy = (h-33) / (bounds[3]-bounds[1]);
      const scale = Math.min(sx, sy);
      const width = scale*(bounds[2]-bounds[0]), height = scale*(bounds[3]-bounds[1]);
      const x0 = left+(w-left-12-width)/2, y0 = 9+(h-33-height)/2;
      const X = x => x0+(x-bounds[0])*scale;
      const Y = y => y0+height-(y-bounds[1])*scale;
      transform = {X,Y,scale};
      const clip = el("clip-rect");
      for (const [k,v] of Object.entries({x:x0,y:y0,width,height})) clip.setAttribute(k,v);
      const g = svg(ground,"g",{"clip-path":"url(#court-clip)"});
      const box = (parent,x1,y1,x2,y2,props) => svg(parent,"rect",{x:X(x1),y:Y(y2),width:(x2-x1)*scale,height:(y2-y1)*scale,...props});
      const line = (parent,x1,y1,x2,y2,props) => svg(parent,"line",{x1:X(x1),y1:Y(y1),x2:X(x2),y2:Y(y2),...props});
      const txt = (p,x,y,s,props={}) => svg(p,"text",{x,y,fill:"#c1c7d6","font-size":w<420?8:10,...props},s);
      box(g,0,0,f.lengthM,f.widthM,{fill:"#1b2c52"});
      const r = f.ramp;
      box(g,r.x0,r.innerY,r.x3,f.widthM,{fill:"#2d3c5d"});
      box(g,r.x0,r.innerY,r.x3,f.widthM,{fill:"url(#floor-hatch)"});
      box(g,r.x1,r.innerY,r.x2,f.widthM,{fill:"#354465"});
      for (const x of [r.x0,r.x1,r.x2,r.x3]) line(g,x,r.innerY,x,f.widthM,{stroke:"#6a7387","stroke-width":.8});
      line(g,r.x0,r.innerY,r.x3,r.innerY,{stroke:"#6a7387","stroke-width":.8});
      for (const [i,b] of f.baskets.entries()) box(g,...b,{fill:i?"#506799":"#9f5e5e",stroke:"#b0b5bf","stroke-width":.65});
      for (let i=0;i<=14;i++) line(g,i*.25,0,i*.25,f.widthM,{stroke:"#939eb6","stroke-opacity":i%2?.12:.23,"stroke-width":.8});
      for (let i=0;i<=5;i++) line(g,0,i*.25,f.lengthM,i*.25,{stroke:"#939eb6","stroke-opacity":i%2?.12:.23,"stroke-width":.8});
      box(g,0,0,f.lengthM,f.widthM,{fill:"none",stroke:"#a9b2c5","stroke-width":1.7});
      line(g,f.lengthM,0,f.lengthM,f.widthM,{stroke:"#8aafcc","stroke-width":4});
      if (full) line(g,0,0,0,f.widthM,{stroke:"#cd7c7c","stroke-width":4});
      const labelRampX = full ? 1.84 : 2.66;
      txt(g,X(labelRampX),Y(1.23),full?"RAISED DECK":"BLUE-END RAMP",{"text-anchor":"middle","font-size":w<420?7:9,fill:"#cbd0dc"});
      for (let x=Math.ceil(bounds[0]*2)/2;x<=bounds[2];x+=.5)
        txt(labels,X(x),y0+height+14,x.toFixed(1),{"text-anchor":"middle"});
      for (let y=Math.ceil(bounds[1]*2)/2;y<bounds[3];y+=.5)
        txt(labels,x0-5,Y(y)+3,y.toFixed(1),{"text-anchor":"end"});
      txt(labels,x0+width,y0+height+24,"x (m)",{"text-anchor":"end","font-size":w<420?7:9});
      txt(labels,x0-5,y0+5,"y (m)",{"text-anchor":"end","font-size":w<420?7:9});
      if (withLocator) {
        const iw = Math.min(left-27,117), ix=7, iy=h*.36, ih=iw*f.widthM/f.lengthM;
        txt(labels,ix,iy-13,"FULL FIELD",{"font-size":9,fill:"#c8cedd","letter-spacing":".8"});
        svg(labels,"rect",{x:ix,y:iy,width:iw,height:ih,fill:"#233457",stroke:"#687185"});
        const lx = v => ix+v/f.lengthM*iw, ly = v => iy+ih-v/f.widthM*ih;
        svg(labels,"rect",{x:lx(r.x0),y:iy,width:(r.x3-r.x0)/f.lengthM*iw,height:(f.widthM-r.innerY)/f.widthM*ih,fill:"#505c78"});
        const iw2 = (bounds[2]-bounds[0])/f.lengthM*iw, ih2 = (bounds[3]-bounds[1])/f.widthM*ih;
        svg(labels,"rect",{x:lx(bounds[0]),y:ly(bounds[3]),width:iw2,height:ih2,fill:"#94b1ef","fill-opacity":.1,stroke:"#a4b4d6","stroke-width":1.1,"stroke-dasharray":"3 2"});
        txt(labels,ix,iy+ih+16,"3.60 × 1.45 m",{"font-size":9});
        const by=iy+ih+45;
        svg(labels,"line",{x1:ix,y1:by,x2:ix+scale*.25,y2:by,stroke:"#bac2d4","stroke-width":2});
        txt(labels,ix,by+15,"0.25 m",{"font-size":9});
      }
      lines = [];
      let segment = null;
      for (let i=0;i<tick.length;i++) {
        const p=tick[i][3];
        if (!p) { segment=null; continue; }
        const x=X(p[0]/1000), y=Y(p[1]/1000);
        if (!segment) {
          segment={first:i, last:i, coords:[], cumulative:[], length:0, x,y};
          lines.push(segment);
        }
        segment.length+=Math.hypot(x-segment.x,y-segment.y);
        segment.cumulative.push(segment.length);
        segment.coords.push((segment.coords.length?"L":"M")+x.toFixed(2)+" "+y.toFixed(2));
        Object.assign(segment,{x,y,last:i});
      }
      for (const s of lines) {
        const d=s.coords.join(" ");
        svg(fullPath,"path",{d,fill:"none",stroke:"#73809b","stroke-opacity":.75,"stroke-width":2.2,"stroke-linecap":"round","stroke-linejoin":"round"});
        s.active=svg(fullPath,"path",{d,fill:"none",stroke:"#93b1f3","stroke-width":2.8,"stroke-linecap":"round","stroke-linejoin":"round"});
      }
      const glyph = svg(marker,"g",{id:"robot-symbol"});
      svg(glyph,"rect",{x:-.0908,y:-.124,width:.1908,height:.248,rx:.023,fill:"#121b2e",stroke:"#ccd4e5","stroke-width":1.2,"vector-effect":"non-scaling-stroke"});
      for (const x of [-.062,.062]) for (const y of [-.112,.112])
        svg(glyph,"rect",{x:x-.021,y:y-.013,width:.042,height:.026,rx:.006,fill:"#a6aebe"});
      svg(glyph,"path",{d:"M-.041 -.056 L.076 0 L-.041 .056 L-.017 0 Z",fill:"#ffc27f"});
      svg(glyph,"circle",{cx:0,cy:0,r:.008,fill:"#152340"});
      el("scale-text").textContent=full?"Whole field":"Blue-end detail";
      render(latest);
    }
    function render(index) {
      latest=index;
      if(!transform) return;
      for(const s of lines) {
        const show=index>=s.first;
        s.active.style.visibility=show?"visible":"hidden";
        if(show) {
          if(index>=s.last) s.active.removeAttribute("stroke-dasharray");
          else s.active.setAttribute("stroke-dasharray",`${s.cumulative[index-s.first]} ${s.length+2}`);
        }
      }
      const p=tick[index][3], robot=el("robot-symbol");
      robot.style.display=p?"":"none";
      if(p) robot.setAttribute("transform",`translate(${transform.X(p[0]/1000)} ${transform.Y(p[1]/1000)}) rotate(${-p[2]}) scale(${transform.scale})`);
      el("pose-coordinates").textContent=p
        ? `x ${(p[0]/1000).toFixed(3)} m  ·  y ${(p[1]/1000).toFixed(3)} m  ·  heading ${signed(p[2],1)}°`
        : "Offline pose unavailable at this tick";
      el("map-desc").textContent=p ? "Flat-floor Vive reconstruction. "+el("pose-coordinates").textContent : "No fresh pair of calibrated Vive readings at this time.";
    }
    el("extent").addEventListener("click",() => {
      full=!full; el("extent").setAttribute("aria-pressed",String(full));
      el("extent").textContent=full?"Show blue end":"Show full field"; drawBase();
    });
    new ResizeObserver(drawBase).observe(root);
    drawBase();
    return render;
  }

  function initialize(data) {
    if(data.schema!=="affordarium-field-replay-v1" || data.ticks.length!==data.capture.ticks
       || data.tofEvents.length!==6 || !Array.isArray(data.wheelTargetsRps)
       || data.capture.recordedWheelTargetTicks!==data.ticks.length) throw Error("Unexpected telemetry format.");
    const duration=data.capture.durationMs, ticks=data.ticks;
    const queryTime=params.has("t")?Number(params.get("t")):37;
    let time=Number.isFinite(queryTime)?Math.min(duration,Math.max(0,queryTime*1000)):37000;
    let playing=false, frame=0, previous=null, lastDraw=-Infinity;
    const wheels=data.columns.wheels.map((name,i)=>{
      const row=document.createElement("div");
      row.className="wheel-row";
      const slot=["FL","FR","RL","RR"][i];
      const fullName=name.replace("_"," ");
      row.innerHTML=`<abbr class="wheel-name" title="${fullName}">${slot}</abbr><div class="wheel-track" aria-hidden="true"><i class="wheel-bar"></i><i class="wheel-target"></i></div><output class="wheel-value" aria-label="${fullName} encoder speed in revolutions per second"></output>`;
      el("wheels").append(row);
      const comparison=el("wheel-readings").insertRow();
      const heading=document.createElement("th");
      heading.scope="row"; heading.textContent=fullName[0].toUpperCase()+fullName.slice(1); comparison.append(heading);
      return {bar:row.querySelector(".wheel-bar"), measured:row.querySelector("output"),
              marker:row.querySelector(".wheel-target"), targetCell:comparison.insertCell(), encoderCell:comparison.insertCell()};
    });
    const cards=data.columns.tofRoles.map(name=>{
      const card=document.createElement("article"), heading=document.createElement("h3");
      heading.textContent=name[0].toUpperCase()+name.slice(1).replace("_"," ");
      card.className="range-card"; const distance=document.createElement("output"),age=document.createElement("span");
      distance.className="distance"; age.className="range-age"; card.append(heading,distance,age); el("ranges").append(card);
      return [distance,age];
    });
    const jumps=chapters.map(([t,label])=>{
      const button=document.createElement("button");button.type="button";button.append(document.createTextNode(label));
      const stamp=document.createElement("span");stamp.textContent=t+" s";button.append(stamp);
      if(motion(data.commands[ticks[lastAt(ticks,t*1000)][1]])!==label) throw Error("Maneuver cue disagrees with the recording.");
      button.addEventListener("click",()=>seek(t*1000));
      el("jump-buttons").append(button);return button;
    });
    el("notice").hidden=true; el("instrument").hidden=false; el("chapters").hidden=false;
    el("wheel-comparison").hidden=false;
    const map=createMap(data), slider=el("timeline");
    function paint() {
      const now=Math.round(time), index=lastAt(ticks,now), row=ticks[index];
      map(index);
      const cmd=data.commands[row[1]], title=motion(cmd);
      el("motion").textContent=title; el("clock").textContent=(now/1000).toFixed(2);
      slider.value=String(now/1000);slider.setAttribute("aria-valuetext",`${(now/1000).toFixed(3)} seconds, ${title}`);
      const targets=data.wheelTargetsRps[row[5]];
      for(const [i,v] of row[2].entries()) {
        const {bar,measured,marker,targetCell,encoderCell}=wheels[i];
        const length=Math.min(50,Math.abs(v)/1.4*50);
        measured.textContent=signed(v,2);bar.style.left=(v<0?50-length:50)+"%";bar.style.width=length+"%";bar.classList.toggle("negative",v<0);
        marker.style.left=(50+targets[i]/1.4*50)+"%";
        targetCell.textContent=signed(targets[i],3);
        encoderCell.textContent=signed(v,3);
      }
      const encoderTime=row[6]===0?"encoders sampled at this tick":`encoder sample ${row[6]} ms before this tick`;
      el("wheel-time").textContent=`Control tick ${(row[0]/1000).toFixed(3)} s · ${encoderTime}`;
      for(const [i,name] of ["forward","left","turn"].entries()) el(name).textContent=signed(cmd[i],2);
      el("onboard").textContent=row[4]?"Available":"Unavailable"; el("onboard").classList.toggle("gap",!row[4]);
      for(const [i,items] of data.tofEvents.entries()){
        const event=items[lastAt(items,now)], [value,age]=cards[i];
        value.classList.toggle("unavailable",!event || event[2]!==3);
        if(!event){value.textContent="No reading";age.textContent="";continue;}
        if(event[2]===3) {
          const unit=document.createElement("small");unit.textContent=" mm";
          value.replaceChildren(document.createTextNode(String(event[3])),unit);
        } else value.textContent=data.columns.tofStatus[event[2]];
        age.textContent=(now-event[1])+" ms since reading";
      }
      jumps.forEach((b,i)=>b.setAttribute("aria-pressed",String(title===chapters[i][1])));
    }
    function setPlaying(next) {
      playing=next; cancelAnimationFrame(frame);
      el("play-label").textContent=next?"Pause":time>=duration?"Replay":"Play";
      el("play-icon").textContent=next?"Ⅱ":"▶";
      el("play").setAttribute("aria-pressed",String(next));
      if(next) {previous=null; lastDraw=-Infinity; frame=requestAnimationFrame(advance);}
    }
    function seek(ms) {
      time=Math.max(0,Math.min(duration,ms));setPlaying(false);paint();
    }
    function advance(stamp) {
      if(!playing)return;
      if(previous!==null) time=Math.min(duration,time+(stamp-previous)*Number(el("speed").value));
      previous=stamp;
      if(stamp-lastDraw>=1000/30||time>=duration){paint();lastDraw=stamp;}
      if(time>=duration){setPlaying(false);return;}
      frame=requestAnimationFrame(advance);
    }
    el("play").addEventListener("click",()=>{
      if(!playing && time>=duration) seek(0);
      setPlaying(!playing);
    });
    el("restart").addEventListener("click",()=>seek(0));
    el("turn-onset").addEventListener("click",()=>seek(24889));
    slider.addEventListener("input",()=>seek(Number(slider.value)*1000));
    slider.addEventListener("keydown",event=>{
      if(["ArrowLeft","ArrowRight","ArrowDown","ArrowUp"].includes(event.key)) {
        event.preventDefault(); const direction=["ArrowLeft","ArrowDown"].includes(event.key)?-1:1;
        seek(time+direction*(event.shiftKey?1000:250));
      }
    });
    document.addEventListener("visibilitychange",()=>{if(document.hidden&&playing)setPlaying(false);});
    paint();
  }
  el("notice").hidden=false;
  fetch("telemetry.json").then(response=>{
    if(!response.ok)throw Error("Telemetry could not be loaded.");
    return response.json();
  }).then(initialize).catch(()=>{
    el("instrument").hidden=true;el("chapters").hidden=true;el("wheel-comparison").hidden=true;el("notice").hidden=false;
    el("notice").textContent="The replay could not load its telemetry. Reload the page, or use the snapshot and data below.";
    const link=document.createElement("a");link.href="preview.png";link.textContent="View the recorded snapshot";
    el("notice").append(" ",link);
  });
})();
