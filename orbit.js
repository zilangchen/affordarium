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
  const urls = {vehicle: "media/r6-v4-color.glb", Jaws: "media/gripper/Jaws.glb",
    Gripper_body: "media/gripper/Gripper_body.glb", Servo_rack: "media/gripper/Servo_rack.glb"};
  const identity = [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
  let gl, program, scene, pending, sequence = 0;
  let chosen = "vehicle", mounted = null, request;
  let yaw, pitch, zoom, panX = 0, panY = 0, panMode = false;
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
  out vec4 color;
  vec3 toSRGB(vec3 linearColor) {
    return mix(12.92*linearColor, 1.055*pow(linearColor,vec3(1./2.4))-.055,
               step(vec3(.0031308),linearColor));
  }
  void main() {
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
    for(const name of ["model","center","eyeAxis","rightAxis","upAxis","halfSize","pan","depth","baseColor","metallic","roughness"])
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
            if(acc.type!=="VEC3"||acc.componentType!==gl.FLOAT) throw Error("Unsupported CAD vertex attributes.");
            gl.bindBuffer(gl.ARRAY_BUFFER,buffers[acc.bufferView]);gl.enableVertexAttribArray(slot);
            gl.vertexAttribPointer(slot,3,gl.FLOAT,false,view.byteStride||0,acc.byteOffset||0);
          }
          const index=doc.accessors[prim.indices];
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,buffers[index.bufferView]);
          const material=prim.material===undefined?defaultMaterial:materials[prim.material];
          if(!material) throw Error("The CAD mesh references a missing surface material.");
          return {vao,material,count:index.count,type:index.componentType,offset:index.byteOffset||0,
            bounds:doc.accessors[prim.attributes.POSITION]};
        }));
      }
      const nodes=doc.scenes[doc.scene||0].nodes.map(i=>{
        const node=doc.nodes[i];
        if(node.children || node.translation || node.rotation || node.scale)
          throw Error("Expected the CAD exporter's resolved assembly transforms.");
        const matrix=node.matrix||identity;
        const primitives=geometries[node.mesh];
        for(const {bounds} of primitives) {
          for(const x of [bounds.min[0],bounds.max[0]]) for(const y of [bounds.min[1],bounds.max[1]])
            for(const z of [bounds.min[2],bounds.max[2]]) {
              const p=projectPoint(matrix,[x,y,z]);
              p.forEach((v,k)=>{min[k]=Math.min(min[k],v);max[k]=Math.max(max[k],v);});
            }
        }
        return {matrix,primitives};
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
  function draw() {
    if(!scene || canvas.hidden || gl.isContextLost()) return;
    const scale=Math.min(window.devicePixelRatio||1,1.6);
    const width=Math.max(1,Math.round(canvas.clientWidth*scale)),height=Math.max(1,Math.round(canvas.clientHeight*scale));
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
    gl.viewport(0,0,width,height);gl.clearColor(.875,.907,.882,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    const sin=Math.sin(yaw),cos=Math.cos(yaw),up=Math.sin(pitch),flat=Math.cos(pitch);
    const aspect=width/height, extent=scene.span*.49/zoom;
    gl.useProgram(program);gl.uniform3fv(uniforms.center,scene.center);
    gl.uniform3f(uniforms.eyeAxis,sin*flat,up,cos*flat);gl.uniform3f(uniforms.rightAxis,cos,0,-sin);
    gl.uniform3f(uniforms.upAxis,-sin*up,flat,-cos*up);
    gl.uniform2f(uniforms.halfSize,extent*Math.max(1,aspect),extent/Math.min(1,aspect));
    gl.uniform1f(uniforms.depth,scene.span);
    gl.uniform2f(uniforms.pan,panX,panY);
    let activeMaterial=null;
    for(const node of scene.nodes) {
      gl.uniformMatrix4fv(uniforms.model,false,node.matrix);
      for(const part of node.primitives) {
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
    gl.bindVertexArray(null);
  }
  function schedule() {if(!pending) pending=requestAnimationFrame(()=>{pending=null;draw();});}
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
    document.getElementById("finish-photos").hidden=!vehicle;
    document.getElementById("model-download").href=urls[name];
    const source=document.getElementById("model-original");
    source.href=vehicle?"fabrication/robot-model-v4.zip":"fabrication/gripper-latest/"+name+".step";
    source.textContent=vehicle?"Native SolidWorks assembly ↓":"Original STEP ↓";
    document.getElementById("model-record").href=vehicle?"evidence/photo-finish.json":"evidence/gripper.json";
    document.getElementById("model-description").textContent=vehicle?
      "V4 assembly · visible finishes matched to field photographs":
      options.find(button=>button.dataset.model===name).textContent+" · final gripper · original STEP coordinates";
  }
  async function openModel() {
    const name=chosen;
    if (mounted===name && scene && !request && !canvas.hidden) return;
    const id=++sequence;
    if (request) request.abort();
    request=new AbortController();
    const signal=request.signal;
    shell.setAttribute("aria-busy","true");
    delete canvas.dataset.model;
    controls.hidden=true; canvas.hidden=true; poster.hidden=name!=="vehicle"; retry.hidden=true;
    status.textContent="Loading "+(name==="vehicle"?"the saved assembly":name.replaceAll("_"," "))+"…";
    try {
      if (!gl) initialize();
      const response=await fetch(urls[name],{signal});
      if (!response.ok) throw Error("The browser mesh could not be loaded.");
      const bytes=await response.arrayBuffer();
      if (id!==sequence) return;
      const next=upload(readGlb(bytes));
      release(scene); scene=next; mounted=name; canvas.dataset.model=name;
      poster.hidden=true; canvas.hidden=false; controls.hidden=false;
      reset(); status.textContent="";
    } catch (error) {
      if (id!==sequence) return;
      release(scene); scene=null; mounted=null; retry.hidden=false;
      status.textContent=location.protocol==="file:"?"Serve this preview over local HTTP to explore in 3D.":error.message;
    } finally {
      if (id===sequence) { request=null; shell.setAttribute("aria-busy","false"); }
    }
  }
  function select(name,updateUrl) {
    chosen=name;
    describe(name);
    if (updateUrl) {
      const url=new URL(location.href);
      url.searchParams.set("model",name); url.hash="gripper";
      history.replaceState(null,"",url);
    }
    openModel();
  }
  options.forEach(button=>button.addEventListener("click",()=>select(button.dataset.model,true)));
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
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,pan:e.button===2||e.shiftKey});
  };
  canvas.onpointermove=e=>{
    const last=pointers.get(e.pointerId);
    if (!last) return;
    const multi=pointers.size===2;
    const before=multi?pair():null;
    const dx=e.clientX-last.x,dy=e.clientY-last.y;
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
  canvas.onlostpointercapture=e=>pointers.delete(e.pointerId);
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
    request=null; mounted=null; scene=null; gl=null; pointers.clear();
    delete canvas.dataset.model; shell.setAttribute("aria-busy","false");
    poster.hidden=chosen!=="vehicle"; canvas.hidden=true; controls.hidden=true;
    retry.hidden=false; status.textContent="Graphics were interrupted. Retry or download the source model.";
  });
  canvas.addEventListener("webglcontextrestored",openModel);
  const initial=new URLSearchParams(location.search).get("model");
  if (initial && Object.hasOwn(urls,initial)) chosen=initial;
  describe(chosen);
  const visible=new IntersectionObserver(entries=>{
    if (entries.some(entry=>entry.isIntersecting)) {visible.disconnect();if (!request) openModel();}
  },{rootMargin:"320px"});
  visible.observe(canvas.parentElement);
  new ResizeObserver(schedule).observe(canvas.parentElement);
})();
