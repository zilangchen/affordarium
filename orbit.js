/* Viewer for the indexed, flat-node GLB files exported by this project's CAD tools. */
(() => {
  "use strict";
  const canvas = document.getElementById("orbit");
  const options = [...document.querySelectorAll("[data-model]")];
  const retry = document.getElementById("orbit-retry");
  const panButton = document.getElementById("pan-mode");
  const status = document.getElementById("orbit-status");
  const shell = document.getElementById("orbit-shell");
  const poster = document.querySelector(".orbit-poster");
  const controls = document.querySelector(".orbit-tools");
  const explorer = globalThis.R6FabricationExplorer;
  const urls = {vehicle: shell.dataset.vehicleUrl || "media/r6-v4-color.glb", Jaws: "media/gripper/Jaws.glb",
    Gripper_body: "media/gripper/Gripper_body.glb", Servo_rack: "media/gripper/Servo_rack.glb"};
  const identity = [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
  const vehicleLinks = explorer ? null : {
    source: document.getElementById("model-original").getAttribute("href"),
    record: document.getElementById("model-record").getAttribute("href"),
    description: document.getElementById("model-description").textContent
  };
  let gl, program, scene, pending, pickTarget, sequence = 0;
  let chosen = "vehicle", mounted = null, request, fetching = null;
  // On a phone, or where the visitor asked to save data, the vehicle opens from the Overview's light mesh
  // (3.8 MB, every outer part) and the full CAD model (18 MB, every part for the inspector) waits to be asked for.
  const fullButton = document.getElementById("orbit-full");
  const asked = new URLSearchParams(location.search);
  const liteUrl = explorer && fullButton && /vehicle-v5\/assembly\.glb/.test(urls.vehicle) ? shell.dataset.liteUrl : null;   // the light mesh is the v5 car
  const small = matchMedia("(max-width:900px), (max-height:500px) and (orientation:landscape), (pointer:coarse)");
  let full = !liteUrl || !(small.matches || (navigator.connection && navigator.connection.saveData)) || asked.has("part") || asked.has("full");
  let yaw, pitch, zoom, panX = 0, panY = 0, panMode = false;
  let jawAngle = 0;
  // The two jaws share one CAD node. Each half turns about its MG90D shaft (metres, vehicle frame).
  const jawPivots = {left:[-0.034,-0.099], right:[0.049,-0.099]}, jawSplitX = 0.0075;
  function jawMatrix(base, pivot, angle) {
    const c=Math.cos(angle), s=Math.sin(angle), px=pivot[0], pz=pivot[1];
    // Rotation about the vertical axis through (px, pz), applied after the node's own transform.
    const r=[c,0,-s,0, 0,1,0,0, s,0,c,0, px-c*px-s*pz,0,pz+s*px-c*pz,1];
    const out=new Array(16);
    for(let col=0;col<4;col++) for(let row=0;row<4;row++) {
      let v=0; for(let k=0;k<4;k++) v+=r[k*4+row]*base[col*4+k]; out[col*4+row]=v;
    }
    return out;
  }
  document.addEventListener("r6-jaws", event => { jawAngle = Number(event.detail) || 0; schedule(); });
  // The gripper body, jaws, jaw servos and camera tip together about the MG996R shaft: a sideways axis
  // 83 mm ahead of the wheel centre and 58.5 mm above the floor (CAD frame: y up, forward is -z).
  let tiltAngle = 0;
  const tiltPivot = [-0.0165, -0.083], tiltParts = /^(Gripper_body|Jaws-1@|MG90D-|MG90D_horn|Camera-1@|996R_Hron)/;
  function tiltMatrix(base, shift, angle) {
    const c=Math.cos(angle), s=Math.sin(angle), py=tiltPivot[0]+shift[1], pz=tiltPivot[1]+shift[2];
    // Rotation about the sideways axis through (py, pz); a positive angle lifts the jaws.
    const r=[1,0,0,0, 0,c,s,0, 0,-s,c,0, 0,py-c*py+s*pz,pz-s*py-c*pz,1];
    const out=new Array(16);
    for(let col=0;col<4;col++) for(let row=0;row<4;row++) {
      let v=0; for(let k=0;k<4;k++) v+=r[k*4+row]*base[col*4+k]; out[col*4+row]=v;
    }
    return out;
  }
  document.addEventListener("r6-tilt", event => { tiltAngle = Number(event.detail) || 0; schedule(); });
  // Overview explode: pull each top-level subassembly away from the middle, and its parts a little apart.
  // The fabrication page has its own explorer that does this together with part selection.
  let explodeAmount = 0, exploded = null;
  document.addEventListener("r6-explode", event => {
    explodeAmount = Math.max(0, Math.min(1, Number(event.detail) || 0)); exploded = null; schedule();
  });
  function explodedView() {
    if (explorer || !scene || !explodeAmount || mounted !== "vehicle") return null;
    if (exploded && exploded.source === scene) return exploded;
    const box = () => ({low:[Infinity,Infinity,Infinity], high:[-Infinity,-Infinity,-Infinity]});
    const extend = (b, node, d=[0,0,0]) => { for (let a=0;a<3;a++) { b.low[a]=Math.min(b.low[a],node.low[a]+d[a]); b.high[a]=Math.max(b.high[a],node.high[a]+d[a]); } };
    const mid = b => b.low.map((v,a)=>(v+b.high[a])/2);
    const clusters = new Map(), whole = box(), drawing = box();
    for (const node of scene.nodes) {
      const key = node.name.split("/")[0];
      if (!clusters.has(key)) clusters.set(key, box());
      extend(clusters.get(key), node); extend(whole, node);
    }
    const origin = mid(whole), amount = explodeAmount;
    const nodes = scene.nodes.map(node => {
      const root = mid(clusters.get(node.name.split("/")[0])), local = mid(node);
      const board = node.name.startsWith("YD-ESP32-S3-");
      const delta = root.map((c,a)=>amount*((c-origin[a])*(a===1?1.45:.98)+(board?0:(local[a]-c)*.56)));
      const matrix = node.matrix.slice();
      for (let a=0;a<3;a++) matrix[12+a] += delta[a];
      extend(drawing, node, delta);
      return {...node, matrix};
    });
    exploded = {source:scene, nodes, center:mid(drawing), span:Math.hypot(...drawing.high.map((v,a)=>v-drawing.low[a]))};
    return exploded;
  }
  const uniforms = {};
  const vertex = `#version 300 es
  precision highp float;
  layout(location=0) in vec3 position;
  layout(location=1) in vec3 normal;
  uniform mat4 model;
  uniform vec3 center, rightAxis, upAxis, eyeAxis;
  uniform vec2 halfSize, pan;
  uniform float depth;
  out vec3 n;
  void main() {
    vec3 point = (model * vec4(position,1.)).xyz - center;
    gl_Position = vec4(dot(point,rightAxis)/halfSize.x, dot(point,upAxis)/halfSize.y, -dot(point,eyeAxis)/depth, 1.);
    gl_Position.xy += pan;
    n = mat3(model)*normal;
  }`;
  const fragment = `#version 300 es
  precision highp float;
  in vec3 n;
  uniform vec3 eyeAxis;
  uniform vec3 baseColor;
  uniform float metallic, roughness;
  uniform int displayMode;
  uniform vec3 pickColor;
  out vec4 color;
  vec3 toSRGB(vec3 linearColor) {
    return mix(12.92*linearColor, 1.055*pow(linearColor,vec3(1./2.4))-.055,
               step(vec3(.0031308),linearColor));
  }
  void main() {
    if(displayMode==2) { color=vec4(pickColor,1.); return; }
    vec3 normal = normalize(n);
    if(dot(normal,eyeAxis)<0.) normal=-normal;
    vec3 light=normalize(vec3(-.33,.92,-.56));
    float diffuse=max(0.,dot(normal,light));
    float fill=max(0.,dot(normal,normalize(vec3(.71,.21,.67))));
    float sky=normal.y*.5+.5;
    float shine=pow(max(0.,dot(normal,normalize(light+eyeAxis))),mix(100.,9.,roughness));
    float rim=pow(1.-max(0.,dot(normal,eyeAxis)),3.);
    vec3 body=baseColor*(.21+.24*sky+.53*diffuse+.14*fill)*(1.-.54*metallic);
    vec3 reflectance=mix(vec3(.04),baseColor,metallic);
    vec3 reflected=reflectance*(shine*mix(.90,.24,roughness)+metallic*(.08+.22*sky+.18*rim));
    color=vec4(toSRGB(body+reflected),1.);
    if(displayMode==1) color.rgb=mix(vec3(.875,.907,.882),color.rgb,.24);
  }`;
  function shader(type, source) {
    const object=gl.createShader(type);
    gl.shaderSource(object,source);gl.compileShader(object);
    if(!gl.getShaderParameter(object,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(object));
    return object;
  }
  function initialize() {
    gl=canvas.getContext("webgl2",{alpha:false, antialias:true, powerPreference:"low-power"});
    if(!gl) throw Error("WebGL 2 is unavailable. Download the selected model below.");
    program=gl.createProgram();
    const shaders=[shader(gl.VERTEX_SHADER,vertex),shader(gl.FRAGMENT_SHADER,fragment)];
    for(const s of shaders) gl.attachShader(program,s);
    gl.linkProgram(program);
    for(const s of shaders) gl.deleteShader(s);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    for(const name of ["model","center","eyeAxis","rightAxis","upAxis","halfSize","pan","depth","baseColor","metallic","roughness","displayMode","pickColor"])
      uniforms[name]=gl.getUniformLocation(program,name);
    gl.enable(gl.DEPTH_TEST);
  }
  function readGlb(bytes) {
    const header=new DataView(bytes);
    if(header.getUint32(0,true)!==0x46546c67 || header.getUint32(4,true)!==2 ||
       header.getUint32(8,true)!==bytes.byteLength || header.getUint32(16,true)!==0x4e4f534a)
      throw Error("Invalid GLB header.");
    const jsonLength=header.getUint32(12,true);
    const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,jsonLength)));
    const start=20+jsonLength;
    if(header.getUint32(start+4,true)!==0x004e4942) throw Error("GLB has no binary geometry.");
    return {doc,bin:new Uint8Array(bytes,start+8,header.getUint32(start,true))};
  }
  function projectPoint(matrix,p) {
    return [0,1,2].map(i=>matrix[i]*p[0]+matrix[4+i]*p[1]+matrix[8+i]*p[2]+matrix[12+i]);
  }
  function upload({doc,bin}) {
    const buffers=[], geometries=[], vaos=[];
    const kinds={5120:Int8Array,5121:Uint8Array,5122:Int16Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array};
    const min=[Infinity,Infinity,Infinity], max=[-Infinity,-Infinity,-Infinity];
    try {
      const indices = new Set(doc.meshes.flatMap(mesh =>
        mesh.primitives.map(primitive => doc.accessors[primitive.indices].bufferView)));
      gl.bindVertexArray(null);
      for(const [i,view] of doc.bufferViews.entries()) {
        // WebGL binds an element buffer to that class on its first use.
        const target = indices.has(i) ? gl.ELEMENT_ARRAY_BUFFER : gl.ARRAY_BUFFER;
        const buffer = gl.createBuffer();
        buffers.push(buffer);
        gl.bindBuffer(target, buffer);
        gl.bufferData(target, bin.subarray(view.byteOffset || 0, (view.byteOffset || 0) + view.byteLength), gl.STATIC_DRAW);
      }
      const materials=(doc.materials||[]).map(material=>material.pbrMetallicRoughness||{});
      const defaultMaterial={};
      for(const mesh of doc.meshes) {
        geometries.push(mesh.primitives.map(prim=>{
          const vao=gl.createVertexArray();vaos.push(vao);gl.bindVertexArray(vao);
          for(const [slot,name] of ["POSITION","NORMAL"].entries()) {
            const acc=doc.accessors[prim.attributes[name]],view=doc.bufferViews[acc.bufferView];
            // The light mesh stores positions as 16-bit and normals as 8-bit integers (KHR_mesh_quantization).
            if(acc.type!=="VEC3"||!kinds[acc.componentType]) throw Error("Unsupported CAD vertex attributes.");
            gl.bindBuffer(gl.ARRAY_BUFFER,buffers[acc.bufferView]);gl.enableVertexAttribArray(slot);
            gl.vertexAttribPointer(slot,3,acc.componentType,!!acc.normalized,view.byteStride||0,acc.byteOffset||0);
          }
          const index=doc.accessors[prim.indices];
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,buffers[index.bufferView]);
          const material=prim.material===undefined?defaultMaterial:materials[prim.material];
          if(!material) throw Error("The CAD mesh references a missing surface material.");
          return {vao,material,count:index.count,type:index.componentType,offset:index.byteOffset||0,
            bounds:doc.accessors[prim.attributes.POSITION]};
        }));
      }
      function readAccessor(id) {
        const acc=doc.accessors[id], view=doc.bufferViews[acc.bufferView];
        const start=bin.byteOffset+(view.byteOffset||0)+(acc.byteOffset||0), width=acc.type==="VEC3"?3:1;
        const Kind=kinds[acc.componentType];
        if(!Kind) throw Error("Unsupported CAD data.");
        const size=width*Kind.BYTES_PER_ELEMENT, stride=view.byteStride||size;
        if(stride===size) return new Kind(bin.buffer.slice(start,start+acc.count*size));
        const out=new Kind(acc.count*width), data=new DataView(bin.buffer,start);   // interleaved: one element a stride
        const get={Float32Array:"getFloat32",Uint32Array:"getUint32",Uint16Array:"getUint16",Int16Array:"getInt16",Int8Array:"getInt8",Uint8Array:"getUint8"}[Kind.name];
        for(let i=0;i<acc.count;i++) for(let k=0;k<width;k++) out[i*width+k]=data[get](i*stride+k*Kind.BYTES_PER_ELEMENT,true);
        return out;
      }
      function splitJaws(node,matrix) {
        const halves={left:[],right:[]};
        for(const prim of doc.meshes[node.mesh].primitives) {
          const pos=readAccessor(prim.attributes.POSITION), idx=readAccessor(prim.indices);
          const lists={left:[],right:[]};
          for(let t=0;t<idx.length;t+=3) {
            let x=0;
            for(let k=0;k<3;k++) { const v=idx[t+k]*3; x+=matrix[0]*pos[v]+matrix[4]*pos[v+1]+matrix[8]*pos[v+2]+matrix[12]; }
            lists[x/3<jawSplitX?"left":"right"].push(idx[t],idx[t+1],idx[t+2]);
          }
          const material=prim.material===undefined?defaultMaterial:materials[prim.material];
          for(const side of ["left","right"]) {
            if(!lists[side].length) continue;
            const vao=gl.createVertexArray();vaos.push(vao);gl.bindVertexArray(vao);
            for(const [slot,name] of ["POSITION","NORMAL"].entries()) {
              const acc=doc.accessors[prim.attributes[name]],view=doc.bufferViews[acc.bufferView];
              gl.bindBuffer(gl.ARRAY_BUFFER,buffers[acc.bufferView]);gl.enableVertexAttribArray(slot);
              gl.vertexAttribPointer(slot,3,acc.componentType,!!acc.normalized,view.byteStride||0,acc.byteOffset||0);
            }
            const element=gl.createBuffer();buffers.push(element);
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,element);
            gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint32Array(lists[side]),gl.STATIC_DRAW);
            halves[side].push({vao,material,count:lists[side].length,type:gl.UNSIGNED_INT,offset:0});
          }
        }
        gl.bindVertexArray(null);
        return {left:halves.left,right:halves.right,base:[matrix[12],matrix[13],matrix[14]]};
      }
      const nodes=doc.scenes[doc.scene||0].nodes.map(i=>{
        const node=doc.nodes[i];
        if(node.children || node.translation || node.rotation || node.scale)
          throw Error("Expected the CAD exporter's resolved assembly transforms.");
        const matrix=node.matrix||identity;
        const primitives=geometries[node.mesh];
        const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];
        for(const {bounds} of primitives) {
          for(const x of [bounds.min[0],bounds.max[0]]) for(const y of [bounds.min[1],bounds.max[1]])
            for(const z of [bounds.min[2],bounds.max[2]]) {
              const p=projectPoint(matrix,[x,y,z]);
              p.forEach((v,k)=>{
                min[k]=Math.min(min[k],v);max[k]=Math.max(max[k],v);
                low[k]=Math.min(low[k],v);high[k]=Math.max(high[k],v);
              });
            }
        }
        const result={id:i,name:node.name,matrix,primitives,low,high};
        if(/^Jaws-1@/.test(node.name)) result.jaw=splitJaws(node,matrix);
        if(tiltParts.test(node.name)) result.tiltBase=[matrix[12],matrix[13],matrix[14]];
        return result;
      });
      const center=min.map((v,k)=>(v+max[k])/2), span=Math.hypot(...max.map((v,k)=>v-min[k]));
      if(!Number.isFinite(span)||span<=0) throw Error("Empty model bounds.");
      gl.bindVertexArray(null);
      return {buffers,vaos,nodes,center,span};
    } catch(error) {
      release({buffers,vaos});throw error;
    }
  }
  function release(model) {
    if(!model) return;
    for(const vao of model.vaos) gl.deleteVertexArray(vao);
    for(const buffer of model.buffers) gl.deleteBuffer(buffer);
  }
  function discardPickTarget() {
    if(!pickTarget) return;
    gl.deleteFramebuffer(pickTarget.framebuffer);
    gl.deleteRenderbuffer(pickTarget.color);gl.deleteRenderbuffer(pickTarget.depth);
    pickTarget=null;
  }
  function bindPickTarget() {
    if(!pickTarget) {
      pickTarget={framebuffer:gl.createFramebuffer(),color:gl.createRenderbuffer(),depth:gl.createRenderbuffer()};
      gl.bindFramebuffer(gl.FRAMEBUFFER,pickTarget.framebuffer);
      for(const [buffer,format,attachment] of [[pickTarget.color,gl.RGBA8,gl.COLOR_ATTACHMENT0],
          [pickTarget.depth,gl.DEPTH_COMPONENT16,gl.DEPTH_ATTACHMENT]]) {
        gl.bindRenderbuffer(gl.RENDERBUFFER,buffer);
        // One coverage sample per pixel keeps a silhouette from mixing two valid component IDs.
        gl.renderbufferStorage(gl.RENDERBUFFER,format,canvas.width,canvas.height);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER,attachment,gl.RENDERBUFFER,buffer);
      }
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) {
        discardPickTarget();throw Error("The part-selection buffer is unavailable.");
      }
    } else gl.bindFramebuffer(gl.FRAMEBUFFER,pickTarget.framebuffer);
  }
  function draw(picking=false) {
    if(!scene || canvas.hidden || gl.isContextLost()) return;
    const scale=Math.min(window.devicePixelRatio||1,1.6);
    const width=picking?canvas.width:Math.max(1,Math.round(canvas.clientWidth*scale));
    const height=picking?canvas.height:Math.max(1,Math.round(canvas.clientHeight*scale));
    if(canvas.width!==width||canvas.height!==height){
      discardPickTarget();canvas.width=width;canvas.height=height;
    }
    gl.viewport(0,0,width,height);
    if(picking) {gl.disable(gl.DITHER);gl.clearColor(0,0,0,1);}
    else {gl.enable(gl.DITHER);if(document.documentElement.getAttribute('data-theme')==='dark') gl.clearColor(.235,.255,.29,1); else gl.clearColor(.875,.882,.91,1);}
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    const view=explorer?.view()||explodedView()||scene;
    const sin=Math.sin(yaw),cos=Math.cos(yaw),up=Math.sin(pitch),flat=Math.cos(pitch);
    const aspect=width/height, extent=view.span*.49/zoom;
    gl.useProgram(program);gl.uniform3fv(uniforms.center,view.center);
    gl.uniform3f(uniforms.eyeAxis,sin*flat,up,cos*flat);gl.uniform3f(uniforms.rightAxis,cos,0,-sin);
    gl.uniform3f(uniforms.upAxis,-sin*up,flat,-cos*up);
    gl.uniform2f(uniforms.halfSize,extent*Math.max(1,aspect),extent/Math.min(1,aspect));
    gl.uniform1f(uniforms.depth,view.span);
    gl.uniform2f(uniforms.pan,panX,panY);
    let activeMaterial=null;
    let previousMode=-1,previousMuted=false;
    for(const node of view.nodes) {
      const mode=picking?2:node.muted?1:0;
      if(previousMuted && !node.muted) gl.clear(gl.DEPTH_BUFFER_BIT);
      previousMuted=!!node.muted;
      if(mode!==previousMode) {
        gl.uniform1i(uniforms.displayMode,mode);previousMode=mode;
      }
      if(picking) {
        const id=node.id+1, low=id & 255, high=id >> 8;
        gl.uniform3f(uniforms.pickColor,low/255,high/255,(low ^ high ^ 97)/255);
      }
      const jawParts=node.jaw && jawAngle ? [["left",jawAngle],["right",-jawAngle]] : null;
      const passes=jawParts ? jawParts.map(([side,angle])=>{
        const shift=[0,1,2].map(k=>node.matrix[12+k]-node.jaw.base[k]);
        const pivot=[jawPivots[side][0]+shift[0],jawPivots[side][1]+shift[2]];
        return {matrix:jawMatrix(node.matrix,pivot,angle),parts:node.jaw[side]};
      }) : [{matrix:node.matrix,parts:node.primitives}];
      if(node.tiltBase && tiltAngle) {
        const shift=[0,1,2].map(k=>node.matrix[12+k]-node.tiltBase[k]);
        for(const pass of passes) pass.matrix=tiltMatrix(pass.matrix,shift,tiltAngle);
      }
      for(const pass of passes) {
      gl.uniformMatrix4fv(uniforms.model,false,pass.matrix);
      for(const part of pass.parts) {
        if (part.material!==activeMaterial) {
          activeMaterial=part.material;
          const [r,g,b]=activeMaterial.baseColorFactor||[1,1,1];
          gl.uniform3f(uniforms.baseColor,r,g,b);
          gl.uniform1f(uniforms.metallic,activeMaterial.metallicFactor??1);
          gl.uniform1f(uniforms.roughness,activeMaterial.roughnessFactor??1);
        }
        gl.bindVertexArray(part.vao);
        gl.drawElements(gl.TRIANGLES,part.count,part.type,part.offset);
      }
      }
    }
    gl.bindVertexArray(null);
  }
  function schedule() {if(!pending) pending=requestAnimationFrame(()=>{pending=null;draw();});}
  document.addEventListener('affordarium-theme',()=>schedule());
  function reset() { yaw=2.36; pitch=.44; zoom=1.22; panX=0; panY=0; schedule(); }
  function orbit(dx,dy) {
    yaw+=dx;
    pitch=Math.max(-1.48,Math.min(1.48,pitch+dy));
    schedule();
  }
  function scaleBy(factor) { zoom=Math.max(.48,Math.min(5,zoom*factor)); schedule(); }
  function pan(dx,dy) {
    panX+=2*dx/canvas.clientWidth;
    panY-=2*dy/canvas.clientHeight;
    schedule();
  }
  function describe(name) {
    const vehicle=name==="vehicle";
    options.forEach(button=>button.setAttribute("aria-pressed",String(button.dataset.model===name)));
    if(explorer) { explorer.selectModel(name); return; }
    document.getElementById("finish-photos").hidden=!vehicle;
    document.getElementById("model-download").href=urls[name];
    const source=document.getElementById("model-original");
    source.href=vehicle?vehicleLinks.source:"fabrication/gripper-latest/"+name+".step";
    source.textContent=vehicle?"Native SolidWorks assembly ↓":"Original STEP ↓";
    document.getElementById("model-record").href=vehicle?vehicleLinks.record:"evidence/gripper.json";
    document.getElementById("model-description").textContent=vehicle?
      vehicleLinks.description:
      options.find(button=>button.dataset.model===name).textContent+" · final gripper · original STEP coordinates";
  }
  async function openModel() {
    const name=chosen, lite=name==="vehicle" && !full, want=lite?"lite":name;
    if (mounted===want && scene && !request && !canvas.hidden) return;
    if (request && fetching===want) return;
    const keep=mounted==="lite" && want==="vehicle" && scene && !canvas.hidden;   // the light model stays up while the full one comes
    const id=++sequence;
    if (request) request.abort();
    request=new AbortController(); fetching=want;
    const signal=request.signal;
    shell.setAttribute("aria-busy","true");
    explorer?.loading();
    if (fullButton) fullButton.hidden=true;
    if (!keep) { delete canvas.dataset.model; controls.hidden=true; canvas.hidden=true; poster.hidden=name!=="vehicle"; }
    retry.hidden=true;
    status.textContent=keep?"Loading the full model…":"Loading "+(name==="vehicle"?"the saved assembly":name.replaceAll("_"," "))+"…";
    try {
      if (!gl) initialize();
      const response=await fetch(lite?liteUrl:urls[name],{signal});
      if (!response.ok) throw Error("The browser mesh could not be loaded.");
      const bytes=await response.arrayBuffer();
      if (id!==sequence) return;
      const raw=readGlb(bytes),next=upload(raw);
      if (!lite) try { explorer?.ready(name,next,raw); } catch(error) { release(next); throw error; }
      release(scene); scene=next; mounted=want; canvas.dataset.model=name;
      poster.hidden=true; canvas.hidden=false; controls.hidden=false;
      if (!keep) reset(); else schedule();
      status.textContent="";
      if (fullButton) fullButton.hidden=!lite;
      if (lite) explorer.light?.();
      if (lite && explorer.wanted?.()) queueMicrotask(loadFull);   // a part was chosen while the light model was on its way
    } catch (error) {
      if (id!==sequence) return;
      release(scene); scene=null; mounted=null; retry.hidden=false; canvas.hidden=true; controls.hidden=true;
      status.textContent=location.protocol==="file:"?"Serve this preview over local HTTP to explore in 3D.":error.message;
    } finally {
      if (id===sequence) { request=null; fetching=null; shell.setAttribute("aria-busy","false"); }
    }
  }
  function select(name,updateUrl) {
    chosen=name;
    describe(name);
    if (updateUrl) {
      const url=new URL(location.href);
      url.searchParams.set("model",name); url.hash=explorer?"assembly":"gripper";
      if(explorer) for(const key of ["part","instance","view"]) url.searchParams.delete(key);
      history.replaceState(null,"",url);
    }
    openModel();
  }
  function loadFull() { full=true; return openModel(); }
  explorer?.connect({select:name=>select(name,false),load:loadFull,redraw:schedule,reset});
  fullButton?.addEventListener("click",loadFull);
  options.forEach(button=>button.addEventListener("click",e=>{
    if(button.tagName==="A" && (e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)) return;
    e.preventDefault();select(button.dataset.model,true);
    if(explorer) shell.scrollIntoView({block:"start"});
  }));
  retry.addEventListener("click",openModel);
  document.getElementById("orbit-reset").onclick=reset;
  document.getElementById("orbit-left").onclick=()=>orbit(-.25,0);
  document.getElementById("orbit-right").onclick=()=>orbit(.25,0);
  document.getElementById("zoom-in").onclick=()=>scaleBy(1.2);
  document.getElementById("zoom-out").onclick=()=>scaleBy(1/1.2);
  panButton.onclick=()=>{
    panMode=!panMode;
    panButton.setAttribute("aria-pressed",String(panMode));
    canvas.dataset.pan=String(panMode);
  };

  const pointers=new Map();
  function pair() {
    const [a,b]=pointers.values();
    return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,distance:Math.hypot(a.x-b.x,a.y-b.y)};
  }
  canvas.oncontextmenu=e=>e.preventDefault();
  canvas.addEventListener("wheel",e=>{
    // A trackpad pinch is delivered as a Ctrl-wheel gesture on desktop browsers.
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const pixels=e.deltaMode===1 ? e.deltaY*16 : e.deltaY;
    scaleBy(Math.exp(-pixels*.014));
  },{passive:false});
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId);
    const tap=!!explorer && mounted==="vehicle" && !panMode && e.button===0 && !e.shiftKey && !pointers.size;
    for(const pointer of pointers.values()) pointer.tap=false;
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,tap,pan:e.button===2||e.shiftKey});
  };
  canvas.onpointermove=e=>{
    const last=pointers.get(e.pointerId);
    if (!last) return;
    const multi=pointers.size===2;
    const before=multi?pair():null;
    const dx=e.clientX-last.x,dy=e.clientY-last.y;
    if(Math.hypot(e.clientX-last.startX,e.clientY-last.startY)>5) last.tap=false;
    last.x=e.clientX;last.y=e.clientY;
    if (multi) {
      const after=pair();
      pan(after.x-before.x,after.y-before.y);
      if (before.distance>0 && after.distance>0) scaleBy(after.distance/before.distance);
    } else if (pointers.size===1) {
      if (panMode||last.pan||e.shiftKey) pan(dx,dy);
      else orbit(-dx*.009,dy*.008);
    }
  };
  canvas.onpointerup=e=>{
    const pointer=pointers.get(e.pointerId);
    if(!pointer?.tap||!scene||canvas.hidden) return;
    draw(); // Resize the normal drawing surface before binding the single-sample pick target.
    const rect=canvas.getBoundingClientRect(),pixel=new Uint8Array(4);
    const x=Math.floor((e.clientX-rect.left)*canvas.width/rect.width);
    const y=canvas.height-1-Math.floor((e.clientY-rect.top)*canvas.height/rect.height);
    if(x<0||y<0||x>=canvas.width||y>=canvas.height) return;
    const previous={draw:gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING),read:gl.getParameter(gl.READ_FRAMEBUFFER_BINDING),
      render:gl.getParameter(gl.RENDERBUFFER_BINDING),viewport:gl.getParameter(gl.VIEWPORT),dither:gl.isEnabled(gl.DITHER)};
    try {
      bindPickTarget();draw(true);gl.readPixels(x,y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
    } catch(error) {
      status.textContent=error.message+" Choose a part by name in the inspector.";
      return;
    } finally {
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,previous.draw);gl.bindFramebuffer(gl.READ_FRAMEBUFFER,previous.read);
      gl.bindRenderbuffer(gl.RENDERBUFFER,previous.render);gl.viewport(...previous.viewport);
      if(previous.dither) gl.enable(gl.DITHER); else gl.disable(gl.DITHER);
    }
    const id=pixel[0]+256*pixel[1];
    if(id>0 && id<=scene.nodes.length && pixel[2]===(pixel[0]^pixel[1]^97)) explorer.pick(id-1);
  };
  canvas.onlostpointercapture=e=>pointers.delete(e.pointerId);
  canvas.onpointercancel=e=>pointers.delete(e.pointerId);   // the browser took the drag to scroll the page
  canvas.onkeydown=e=>{
    const actions={ArrowLeft:()=>e.shiftKey?pan(-20,0):orbit(-.15,0),
      ArrowRight:()=>e.shiftKey?pan(20,0):orbit(.15,0),ArrowUp:()=>e.shiftKey?pan(0,-20):orbit(0,.12),
      ArrowDown:()=>e.shiftKey?pan(0,20):orbit(0,-.12),"+":()=>scaleBy(1.15),"=":()=>scaleBy(1.15),
      "-":()=>scaleBy(1/1.15),Home:reset};
    if (Object.hasOwn(actions,e.key)) { e.preventDefault(); actions[e.key](); }
  };
  canvas.addEventListener("webglcontextlost",e=>{
    e.preventDefault(); ++sequence;
    if (request) request.abort();
    request=null; fetching=null; mounted=null; scene=null; pickTarget=null;gl=null; pointers.clear();
    if (fullButton) fullButton.hidden=true;
    explorer?.loading();
    delete canvas.dataset.model; shell.setAttribute("aria-busy","false");
    poster.hidden=chosen!=="vehicle"; canvas.hidden=true; controls.hidden=true;
    retry.hidden=false; status.textContent="Graphics were interrupted. Retry or download the source model.";
  });
  canvas.addEventListener("webglcontextrestored",openModel);
  const initial=new URLSearchParams(location.search).get("model");
  if (initial && Object.hasOwn(urls,initial) && (explorer || options.length > 1)) chosen=initial;
  describe(chosen);
  if(explorer && (!location.hash || location.hash==="#assembly" || initial || new URLSearchParams(location.search).has("part"))) {
    openModel();
  } else {
    const visible=new IntersectionObserver(entries=>{
      if (entries.some(entry=>entry.isIntersecting)) {visible.disconnect();if (!request) openModel();}
    },{rootMargin:"320px"});
    visible.observe(canvas.parentElement);
  }
  new ResizeObserver(schedule).observe(canvas.parentElement);
})();
