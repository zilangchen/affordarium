/* R6 stage: a scriptable WebGL 2 view of the project's flat-node CAD export.
 *
 * It draws the same GLB files as orbit.js with the same lighting, and adds what a guided page needs:
 * a camera that can be read, set and tweened, named part groups with anchors that follow the model,
 * ghosting of everything but one group, picking, and a transparent canvas so the page shows through.
 *
 *   const stage = R6Stage.create(canvas, {groups: {wheels: {match: /^motor assembly_/}}});
 *   await stage.load("vehicle-v5/assembly.glb");
 *   stage.set({yaw: 2.36, explode: .4});          // at once
 *   stage.to({zoom: 2, target: "camera"}, 600);   // eased
 *   stage.anchor("camera");                       // {x, y, hidden} in CSS pixels of the canvas
 *
 * Coordinates are the CAD frame in metres: y is up and the car faces -z.
 */
(() => {
  "use strict";
  const IDENTITY = [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
  const HOME = {yaw:2.36, pitch:.44, zoom:1.22, shiftX:0, shiftY:0};
  // The two jaws share one CAD node. Each half turns about its MG90D shaft; the gripper tips about the MG996R shaft.
  const JAW_PIVOTS = {left:[-0.034,-0.099], right:[0.049,-0.099]}, JAW_SPLIT_X = 0.0075;
  const TILT_PIVOT = [-0.0165,-0.083], TILT_PARTS = /^(Gripper_body|Jaws-1@|MG90D-|MG90D_horn|Camera-1@|996R_Hron)/;

  const VERTEX = `#version 300 es
  precision highp float;
  layout(location=0) in vec3 position;
  layout(location=1) in vec3 normal;
  uniform mat4 model;
  uniform vec3 center, rightAxis, upAxis, eyeAxis;
  uniform vec2 halfSize, shift;
  uniform float depth;
  out vec3 n;
  void main() {
    vec3 point = (model * vec4(position,1.)).xyz - center;
    gl_Position = vec4(dot(point,rightAxis)/halfSize.x + shift.x, dot(point,upAxis)/halfSize.y + shift.y, -dot(point,eyeAxis)/depth, 1.);
    n = mat3(model)*normal;
  }`;
  const FRAGMENT = `#version 300 es
  precision highp float;
  in vec3 n;
  uniform vec3 eyeAxis, baseColor, ghostColor;
  uniform float metallic, roughness, ghost;
  uniform int mode;
  uniform vec2 pickId;
  out vec4 color;
  vec3 toSRGB(vec3 c) { return mix(12.92*c, 1.055*pow(c,vec3(1./2.4))-.055, step(vec3(.0031308),c)); }
  void main() {
    if (mode == 2) {
      // Part id in red and green, depth in blue and alpha: one pass serves picking and anchor occlusion.
      float z = gl_FragCoord.z * 65535.;
      color = vec4(pickId, floor(z/256.)/255., mod(z,256.)/255.);
      return;
    }
    vec3 normal = normalize(n);
    if (dot(normal,eyeAxis) < 0.) normal = -normal;
    vec3 light = normalize(vec3(-.33,.92,-.56));
    float diffuse = max(0.,dot(normal,light));
    float fill = max(0.,dot(normal,normalize(vec3(.71,.21,.67))));
    float sky = normal.y*.5+.5;
    float shine = pow(max(0.,dot(normal,normalize(light+eyeAxis))),mix(100.,9.,roughness));
    float rim = pow(1.-max(0.,dot(normal,eyeAxis)),3.);
    vec3 body = baseColor*(.21+.24*sky+.53*diffuse+.14*fill)*(1.-.54*metallic);
    vec3 reflectance = mix(vec3(.04),baseColor,metallic);
    vec3 lit = toSRGB(body + reflectance*(shine*mix(.90,.24,roughness)+metallic*(.08+.22*sky+.18*rim)));
    if (mode == 1) {
      // Ghosted parts keep their shading as a pale tone and let the page show through.
      float tone = dot(lit, vec3(.3,.59,.11));
      vec3 pale = mix(ghostColor, vec3(tone), .22);
      float alpha = mix(1., .34, ghost);
      color = vec4(mix(lit, pale, ghost)*alpha, alpha);
      return;
    }
    color = vec4(lit,1.);
  }`;

  const ease = u => u*u*(3-2*u);
  const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  function multiply(r, base) {
    const out = new Array(16);
    for (let col=0;col<4;col++) for (let row=0;row<4;row++) {
      let v=0; for (let k=0;k<4;k++) v += r[k*4+row]*base[col*4+k]; out[col*4+row]=v;
    }
    return out;
  }
  const apply = (m,p) => [0,1,2].map(i => m[i]*p[0]+m[4+i]*p[1]+m[8+i]*p[2]+m[12+i]);

  function create(canvas, options={}) {
    const groupSpecs = options.groups || {};
    let gl, program, scene = null, pickTarget = null, pending = null, disposed = false;
    const uniforms = {};
    const view = {...HOME, target:null};          // target: world point [x,y,z]; null follows the model centre
    const pose = {explode:0, jaws:0, tilt:0};
    let focusGroup = null, ghostAmount = 0, ghostGoal = 0;
    let tween = null, posed = null, occlusionAt = 0, lastAnchors = new Map();
    const stats = {frames:0, drawMs:0, lastDrawMs:0, fetchMs:0, parseMs:0, bytes:0, triangles:0, nodes:0, drawCalls:0};
    const listeners = new Set();

    function shader(type, source) {
      const object = gl.createShader(type);
      gl.shaderSource(object,source); gl.compileShader(object);
      if (!gl.getShaderParameter(object,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(object));
      return object;
    }
    function initialize() {
      gl = canvas.getContext("webgl2",{alpha:true, premultipliedAlpha:true, antialias:true, powerPreference:"high-performance"});
      if (!gl) throw Error("WebGL 2 is unavailable.");
      program = gl.createProgram();
      const shaders = [shader(gl.VERTEX_SHADER,VERTEX), shader(gl.FRAGMENT_SHADER,FRAGMENT)];
      for (const s of shaders) gl.attachShader(program,s);
      gl.linkProgram(program);
      for (const s of shaders) gl.deleteShader(s);
      if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
      for (const name of ["model","center","eyeAxis","rightAxis","upAxis","halfSize","shift","depth","baseColor","ghostColor",
          "metallic","roughness","ghost","mode","pickId"]) uniforms[name] = gl.getUniformLocation(program,name);
      gl.enable(gl.DEPTH_TEST);
    }
    function readGlb(bytes) {
      const header = new DataView(bytes);
      if (header.getUint32(0,true)!==0x46546c67 || header.getUint32(4,true)!==2 || header.getUint32(16,true)!==0x4e4f534a)
        throw Error("Invalid GLB header.");
      const jsonLength = header.getUint32(12,true);
      const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,jsonLength)));
      const start = 20+jsonLength;
      return {doc, bin:new Uint8Array(bytes,start+8,header.getUint32(start,true))};
    }
    const KINDS = {5120:Int8Array, 5121:Uint8Array, 5122:Int16Array, 5123:Uint16Array, 5125:Uint32Array, 5126:Float32Array};
    function upload({doc,bin}) {
      const buffers=[], vaos=[], geometries=[];
      const indexViews = new Set(doc.meshes.flatMap(mesh => mesh.primitives.map(p => doc.accessors[p.indices].bufferView)));
      gl.bindVertexArray(null);
      for (const [i,v] of doc.bufferViews.entries()) {
        const target = indexViews.has(i) ? gl.ELEMENT_ARRAY_BUFFER : gl.ARRAY_BUFFER, buffer = gl.createBuffer();
        buffers.push(buffer); gl.bindBuffer(target,buffer);
        gl.bufferData(target, bin.subarray(v.byteOffset||0,(v.byteOffset||0)+v.byteLength), gl.STATIC_DRAW);
      }
      const materials = (doc.materials||[]).map(m => m.pbrMetallicRoughness||{}), plain = {};
      // Attributes may be floats or the normalised integers of a quantised (lite) export.
      function bindAttributes(prim) {
        for (const [slot,name] of ["POSITION","NORMAL"].entries()) {
          const acc = doc.accessors[prim.attributes[name]], v = doc.bufferViews[acc.bufferView];
          gl.bindBuffer(gl.ARRAY_BUFFER,buffers[acc.bufferView]); gl.enableVertexAttribArray(slot);
          gl.vertexAttribPointer(slot,3,acc.componentType,!!acc.normalized,v.byteStride||0,acc.byteOffset||0);
        }
      }
      for (const mesh of doc.meshes) geometries.push(mesh.primitives.map(prim => {
        const vao = gl.createVertexArray(); vaos.push(vao); gl.bindVertexArray(vao);
        bindAttributes(prim);
        const index = doc.accessors[prim.indices];
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,buffers[index.bufferView]);
        return {vao, material: prim.material===undefined ? plain : materials[prim.material], count:index.count,
          type:index.componentType, offset:index.byteOffset||0, bounds:doc.accessors[prim.attributes.POSITION]};
      }));
      function readAccessor(id) {
        const acc = doc.accessors[id], v = doc.bufferViews[acc.bufferView], Kind = KINDS[acc.componentType];
        const width = acc.type==="VEC3" ? 3 : 1, stride = v.byteStride || width*Kind.BYTES_PER_ELEMENT;
        const start = bin.byteOffset+(v.byteOffset||0)+(acc.byteOffset||0), data = new DataView(bin.buffer,start);
        const out = new (acc.componentType===5126 ? Float32Array : acc.type==="VEC3" ? Float32Array : Uint32Array)(acc.count*width);
        const get = {5120:"getInt8",5121:"getUint8",5122:"getInt16",5123:"getUint16",5125:"getUint32",5126:"getFloat32"}[acc.componentType];
        for (let i=0;i<acc.count;i++) for (let k=0;k<width;k++) out[i*width+k] = data[get](i*stride+k*Kind.BYTES_PER_ELEMENT,true);
        return out;
      }
      function splitJaws(node,matrix) {
        const halves = {left:[],right:[]};
        for (const prim of doc.meshes[node.mesh].primitives) {
          const pos = readAccessor(prim.attributes.POSITION), idx = readAccessor(prim.indices), lists = {left:[],right:[]};
          for (let t=0;t<idx.length;t+=3) {
            let x=0;
            for (let k=0;k<3;k++) { const v=idx[t+k]*3; x += matrix[0]*pos[v]+matrix[4]*pos[v+1]+matrix[8]*pos[v+2]+matrix[12]; }
            lists[x/3<JAW_SPLIT_X?"left":"right"].push(idx[t],idx[t+1],idx[t+2]);
          }
          for (const side of ["left","right"]) {
            if (!lists[side].length) continue;
            const vao = gl.createVertexArray(); vaos.push(vao); gl.bindVertexArray(vao);
            bindAttributes(prim);
            const element = gl.createBuffer(); buffers.push(element);
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,element);
            gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint32Array(lists[side]),gl.STATIC_DRAW);
            halves[side].push({vao, material: prim.material===undefined ? plain : materials[prim.material],
              count:lists[side].length, type:gl.UNSIGNED_INT, offset:0});
          }
        }
        gl.bindVertexArray(null);
        return halves;
      }
      const min=[Infinity,Infinity,Infinity], max=[-Infinity,-Infinity,-Infinity];
      let triangles = 0, drawCalls = 0;
      const nodes = doc.scenes[doc.scene||0].nodes.map(i => {
        const node = doc.nodes[i], matrix = node.matrix||IDENTITY, primitives = geometries[node.mesh];
        if (node.children || node.translation || node.rotation || node.scale) throw Error("Expected resolved assembly transforms.");
        const low=[Infinity,Infinity,Infinity], high=[-Infinity,-Infinity,-Infinity];
        for (const {bounds,count} of primitives) {
          triangles += count/3; drawCalls++;
          for (const x of [bounds.min[0],bounds.max[0]]) for (const y of [bounds.min[1],bounds.max[1]]) for (const z of [bounds.min[2],bounds.max[2]])
            apply(matrix,[x,y,z]).forEach((v,k) => { low[k]=Math.min(low[k],v); high[k]=Math.max(high[k],v); });
        }
        low.forEach((v,k) => { min[k]=Math.min(min[k],v); max[k]=Math.max(max[k],high[k]); });
        const result = {id:i, name:node.name, matrix, primitives, low, high, mid:low.map((v,k)=>(v+high[k])/2), groups:[]};
        if (/^Jaws-1@/.test(node.name)) result.jaw = splitJaws(node,matrix);
        result.tilts = TILT_PARTS.test(node.name);
        return result;
      });
      gl.bindVertexArray(null);
      // Explode clusters: each top-level subassembly moves away from the middle, its parts a little apart.
      const clusters = new Map();
      for (const node of nodes) {
        const key = node.name.split("/")[0];
        if (!clusters.has(key)) clusters.set(key,{low:[Infinity,Infinity,Infinity],high:[-Infinity,-Infinity,-Infinity]});
        const c = clusters.get(key);
        for (let a=0;a<3;a++) { c.low[a]=Math.min(c.low[a],node.low[a]); c.high[a]=Math.max(c.high[a],node.high[a]); }
      }
      const center = min.map((v,k)=>(v+max[k])/2), span = Math.hypot(...max.map((v,k)=>v-min[k]));
      for (const node of nodes) {
        const c = clusters.get(node.name.split("/")[0]), root = c.low.map((v,a)=>(v+c.high[a])/2);
        const board = node.name.startsWith("YD-ESP32-S3-");
        node.burst = root.map((v,a) => (v-center[a])*(a===1?1.45:.98) + (board ? 0 : (node.mid[a]-v)*.56));
      }
      // Named groups: every node a pattern matches, and the nodes its anchor sits on.
      const groups = new Map();
      for (const [name,spec] of Object.entries(groupSpecs)) {
        const members = nodes.filter(n => spec.match.test(n.name));
        const anchors = spec.anchor ? members.filter(n => spec.anchor.test(n.name)) : members;
        members.forEach(n => n.groups.push(name));
        const low=[Infinity,Infinity,Infinity], high=[-Infinity,-Infinity,-Infinity];
        for (const n of anchors) for (let a=0;a<3;a++) { low[a]=Math.min(low[a],n.low[a]); high[a]=Math.max(high[a],n.high[a]); }
        groups.set(name,{name, members, anchors, ids:new Set(members.map(n=>n.id)),
          rest:low.map((v,a)=>(v+high[a])/2 + (spec.offset?.[a]||0)), radius:Math.hypot(...high.map((v,a)=>v-low[a]))/2, spec});
      }
      stats.triangles = Math.round(triangles); stats.nodes = nodes.length; stats.drawCalls = drawCalls;
      return {buffers, vaos, nodes, center, span, groups};
    }
    function release(model) {
      if (!model || !gl) return;
      for (const vao of model.vaos) gl.deleteVertexArray(vao);
      for (const buffer of model.buffers) gl.deleteBuffer(buffer);
    }

    // Where every node is for the current explode, tilt and jaw pose. Rebuilt only when the pose changes.
    function tiltMatrix(base, shift, angle) {
      const c=Math.cos(angle), s=Math.sin(angle), py=TILT_PIVOT[0]+shift[1], pz=TILT_PIVOT[1]+shift[2];
      return multiply([1,0,0,0, 0,c,s,0, 0,-s,c,0, 0,py-c*py+s*pz,pz-s*py-c*pz,1], base);
    }
    function jawMatrix(base, pivot, angle) {
      const c=Math.cos(angle), s=Math.sin(angle), px=pivot[0], pz=pivot[1];
      return multiply([c,0,-s,0, 0,1,0,0, s,0,c,0, px-c*px-s*pz,0,pz+s*px-c*pz,1], base);
    }
    function posedScene() {
      const key = pose.explode+"|"+pose.jaws+"|"+pose.tilt;
      if (posed && posed.key===key && posed.source===scene) return posed;
      const low=[Infinity,Infinity,Infinity], high=[-Infinity,-Infinity,-Infinity];
      const items = scene.nodes.map(node => {
        const shift = node.burst.map(v => v*pose.explode);
        let matrix = node.matrix;
        if (pose.explode) { matrix = matrix.slice(); for (let a=0;a<3;a++) matrix[12+a] += shift[a]; }
        for (let a=0;a<3;a++) { low[a]=Math.min(low[a],node.low[a]+shift[a]); high[a]=Math.max(high[a],node.high[a]+shift[a]); }
        let passes;
        if (node.jaw && pose.jaws) passes = [["left",pose.jaws],["right",-pose.jaws]].map(([side,angle]) =>
          ({matrix:jawMatrix(matrix,[JAW_PIVOTS[side][0]+shift[0],JAW_PIVOTS[side][1]+shift[2]],angle), parts:node.jaw[side]}));
        else passes = [{matrix, parts:node.primitives}];
        let whole = matrix;
        if (node.tilts && pose.tilt) {
          for (const pass of passes) pass.matrix = tiltMatrix(pass.matrix,shift,pose.tilt);
          whole = tiltMatrix(matrix,shift,pose.tilt);
        }
        // The node's rest centre carried to where the pose puts it, for anchors.
        const back = apply(whole, invertRigid(node.matrix, node.mid));
        return {node, passes, mid:back};
      });
      posed = {key, source:scene, items, center:low.map((v,a)=>(v+high[a])/2)};
      return posed;
    }
    // CAD node matrices here are rotation plus translation (a uniform dequantising scale at most), so undo them directly.
    function invertRigid(m, p) {
      const d = [p[0]-m[12], p[1]-m[13], p[2]-m[14]];
      const s = m[0]*m[0]+m[1]*m[1]+m[2]*m[2] || 1;
      return [0,1,2].map(i => (m[i*4]*d[0]+m[i*4+1]*d[1]+m[i*4+2]*d[2])/s);
    }
    function groupPoint(group) {
      const current = posedScene(), sum=[0,0,0];
      for (const n of group.anchors) { const item = current.items[scene.nodes.indexOf(n)]; for (let a=0;a<3;a++) sum[a] += item.mid[a]; }
      const offset = group.spec.offset || [0,0,0];
      return sum.map((v,a) => v/group.anchors.length + offset[a]);
    }

    function axes() {
      const sin=Math.sin(view.yaw), cos=Math.cos(view.yaw), up=Math.sin(view.pitch), flat=Math.cos(view.pitch);
      return {eye:[sin*flat,up,cos*flat], right:[cos,0,-sin], up:[-sin*up,flat,-cos*up]};
    }
    function frame() {
      const width = canvas.clientWidth||1, height = canvas.clientHeight||1, aspect = width/height;
      const extent = scene.span*.49/view.zoom;
      const centre = Array.isArray(view.target) ? view.target : posedScene().center;
      return {width, height, centre, half:[extent*Math.max(1,aspect), extent/Math.min(1,aspect)], depth:scene.span*2.5, ...axes()};
    }
    const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
    function project(point, f=frame()) {
      const d = point.map((v,a) => v-f.centre[a]);
      const x = dot(d,f.right)/f.half[0]+view.shiftX, y = dot(d,f.up)/f.half[1]+view.shiftY;
      return {x:(x*.5+.5)*f.width, y:(1-(y*.5+.5))*f.height, depth:(-dot(d,f.eye)/f.depth)*.5+.5};
    }

    function sizeCanvas() {
      const scale = Math.min(devicePixelRatio||1, options.maxPixelRatio||2);
      const width = Math.max(1,Math.round(canvas.clientWidth*scale)), height = Math.max(1,Math.round(canvas.clientHeight*scale));
      if (canvas.width!==width || canvas.height!==height) { canvas.width=width; canvas.height=height; discardPick(); }
    }
    function discardPick() {
      if (!pickTarget) return;
      gl.deleteFramebuffer(pickTarget.framebuffer); gl.deleteRenderbuffer(pickTarget.color); gl.deleteRenderbuffer(pickTarget.depth);
      pickTarget = null;
    }
    function bindPick() {
      const width = Math.max(1,canvas.width>>1), height = Math.max(1,canvas.height>>1);
      if (!pickTarget) {
        pickTarget = {framebuffer:gl.createFramebuffer(), color:gl.createRenderbuffer(), depth:gl.createRenderbuffer(), width, height, fresh:false};
        gl.bindFramebuffer(gl.FRAMEBUFFER,pickTarget.framebuffer);
        for (const [buffer,format,attachment] of [[pickTarget.color,gl.RGBA8,gl.COLOR_ATTACHMENT0],[pickTarget.depth,gl.DEPTH_COMPONENT24,gl.DEPTH_ATTACHMENT]]) {
          gl.bindRenderbuffer(gl.RENDERBUFFER,buffer); gl.renderbufferStorage(gl.RENDERBUFFER,format,width,height);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER,attachment,gl.RENDERBUFFER,buffer);
        }
      } else gl.bindFramebuffer(gl.FRAMEBUFFER,pickTarget.framebuffer);
      return pickTarget;
    }
    function render(picking) {
      const f = frame(), current = posedScene();
      gl.useProgram(program);
      gl.uniform3fv(uniforms.center,f.centre); gl.uniform3fv(uniforms.eyeAxis,f.eye);
      gl.uniform3fv(uniforms.rightAxis,f.right); gl.uniform3fv(uniforms.upAxis,f.up);
      gl.uniform2f(uniforms.halfSize,f.half[0],f.half[1]); gl.uniform2f(uniforms.shift,view.shiftX,view.shiftY);
      gl.uniform1f(uniforms.depth,f.depth);
      const dark = document.documentElement.getAttribute("data-theme")==="dark";
      gl.uniform3f(uniforms.ghostColor, ...(dark ? [.42,.46,.54] : [.80,.83,.89]));
      gl.uniform1f(uniforms.ghost,ghostAmount);
      const focus = !picking && focusGroup && ghostAmount>0 ? scene.groups.get(focusGroup) : null;
      let material = null, mode = -1;
      const drawItems = (items, drawMode) => {
        if (mode!==drawMode) { gl.uniform1i(uniforms.mode,drawMode); mode = drawMode; }
        for (const {node,passes} of items) {
          if (picking) gl.uniform2f(uniforms.pickId, ((node.id+1)&255)/255, ((node.id+1)>>8)/255);
          for (const pass of passes) {
            gl.uniformMatrix4fv(uniforms.model,false,pass.matrix);
            for (const part of pass.parts) {
              if (!picking && part.material!==material) {
                material = part.material;
                const [r,g,b] = material.baseColorFactor||[1,1,1];
                gl.uniform3f(uniforms.baseColor,r,g,b);
                gl.uniform1f(uniforms.metallic,material.metallicFactor??1); gl.uniform1f(uniforms.roughness,material.roughnessFactor??1);
              }
              gl.bindVertexArray(part.vao); gl.drawElements(gl.TRIANGLES,part.count,part.type,part.offset);
            }
          }
        }
      };
      if (picking) drawItems(current.items,2);
      else if (focus) {
        // Ghosts first, then the chosen group over a cleared depth so it reads through whatever stood in front.
        drawItems(current.items.filter(i => !focus.ids.has(i.node.id)),1);
        if (ghostAmount>.5) gl.clear(gl.DEPTH_BUFFER_BIT);
        drawItems(current.items.filter(i => focus.ids.has(i.node.id)),0);
      } else drawItems(current.items,0);
      gl.bindVertexArray(null);
    }
    function draw() {
      pending = null;
      if (!scene || disposed || gl.isContextLost()) return;
      const started = performance.now();
      stepTween(started);
      if (ghostAmount!==ghostGoal) {
        ghostAmount = reduced.matches ? ghostGoal : clamp(ghostAmount+Math.sign(ghostGoal-ghostAmount)*.09,0,1);
        if (Math.abs(ghostAmount-ghostGoal)<.01) ghostAmount = ghostGoal;
        schedule();
      }
      sizeCanvas();
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.viewport(0,0,canvas.width,canvas.height);
      gl.disable(gl.BLEND); gl.clearColor(0,0,0,0); gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      render(false);
      if (pickTarget) pickTarget.fresh = false;
      if (options.measure) gl.finish();
      stats.lastDrawMs = performance.now()-started; stats.drawMs += stats.lastDrawMs; stats.frames++;
      for (const listener of listeners) listener(stage);
    }
    function schedule() { if (!pending && !disposed) pending = requestAnimationFrame(draw); }

    // One half-size pass gives part ids and depths: used for clicks and to tell which anchors are covered.
    function pickPass() {
      const target = bindPick();
      if (!target.fresh) {
        gl.viewport(0,0,target.width,target.height);
        gl.disable(gl.DITHER); gl.clearColor(0,0,1,1); gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        render(true); gl.enable(gl.DITHER); target.fresh = true;
      }
      return target;
    }
    function sample(x, y) {
      const target = pickPass(), pixel = new Uint8Array(4);
      const px = Math.floor(x/canvas.clientWidth*target.width), py = target.height-1-Math.floor(y/canvas.clientHeight*target.height);
      if (px<0||py<0||px>=target.width||py>=target.height) { gl.bindFramebuffer(gl.FRAMEBUFFER,null); return null; }
      gl.readPixels(px,py,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      const id = pixel[0]+256*pixel[1];
      return {node:id ? scene.nodes.find(n => n.id===id-1) : null, depth:(pixel[2]*256+pixel[3])/65535};
    }

    function stepTween(now) {
      if (!tween) return;
      const u = reduced.matches ? 1 : clamp((now-tween.start)/tween.ms,0,1), k = ease(u);
      for (const [key,[from,to]] of Object.entries(tween.values)) {
        if (key==="target") view.target = from.map((v,a) => v+(to[a]-v)*k);
        else (key in pose ? pose : view)[key] = from+(to-from)*k;
      }
      if (u>=1) { const done = tween.done; if (tween.release) view.target = null; tween = null; done(); }
      else schedule();
    }
    function resolveTarget(target) {
      if (target==null) return null;
      if (typeof target==="string") { const g = scene.groups.get(target); if (!g) throw Error("Unknown part group "+target); return groupPoint(g); }
      return target;
    }
    function currentCentre() { return frame().centre.slice(); }

    const stage = {
      canvas, view, pose, stats,
      get ready() { return !!scene; },
      get groups() { return scene ? [...scene.groups.keys()] : []; },
      async load(url, onProgress) {
        if (!gl) initialize();
        const started = performance.now(), response = await fetch(url);
        if (!response.ok) throw Error("The 3D model could not be loaded.");
        const total = Number(response.headers.get("content-length"))||0;
        let bytes;
        if (response.body && onProgress && total) {
          const reader = response.body.getReader(), chunks = []; let got = 0;
          for (;;) { const {done,value} = await reader.read(); if (done) break; chunks.push(value); got += value.length; onProgress(got/total); }
          const all = new Uint8Array(got); let at = 0; for (const c of chunks) { all.set(c,at); at += c.length; }
          bytes = all.buffer;
        } else bytes = await response.arrayBuffer();
        stats.fetchMs = performance.now()-started; stats.bytes = bytes.byteLength;
        const parsing = performance.now(), next = upload(readGlb(bytes));
        release(scene); scene = next; posed = null;
        sizeCanvas(); draw(); gl.finish();
        stats.parseMs = performance.now()-parsing;
        return stage;
      },
      /* Set any of yaw, pitch, zoom, shiftX, shiftY, target, explode, jaws, tilt at once. */
      set(values) {
        tween = null;
        for (const [key,value] of Object.entries(values)) {
          if (key==="target") view.target = scene ? resolveTarget(value) : null;
          else if (key in pose) pose[key] = value; else if (key in view) view[key] = value;
        }
        schedule(); return stage;
      },
      /* Ease to the given values. The yaw takes the short way round unless spin is true. */
      to(values, ms=600, {spin=false}={}) {
        return new Promise(done => {
          const entries = {};
          for (const [key,value] of Object.entries(values)) {
            if (key==="target") {
              const to = resolveTarget(value) || posedScene().center.slice();
              entries.target = [currentCentre(), to];
            } else if (key==="yaw" && !spin) {
              let delta = (value-view.yaw)%(2*Math.PI);
              if (delta>Math.PI) delta -= 2*Math.PI; else if (delta<-Math.PI) delta += 2*Math.PI;
              entries.yaw = [view.yaw, view.yaw+delta];
            } else entries[key] = [(key in pose ? pose : view)[key], value];
          }
          if (tween) tween.done();
          tween = {start:performance.now(), ms, values:entries, done, release:"target" in values && values.target==null};
          schedule();
        });
      },
      /* Ghost everything but one named group; null restores the whole car. */
      highlight(name) {
        if (name) { focusGroup = name; ghostGoal = 1; } else ghostGoal = 0;
        schedule(); return stage;
      },
      /* Frame one group: centre it, zoom so it fills about a third of the short side, and ghost the rest. */
      focus(name, {ms=650, fill=.36, ...rest}={}) {
        const group = scene.groups.get(name);
        const zoom = clamp(scene.span*.49/(group.radius/fill), .9, 6);
        stage.highlight(name);
        return stage.to({target:name, zoom, ...rest}, ms);
      },
      home(ms=650, values={}) { stage.highlight(null); return stage.to({...HOME, target:null, ...values}, ms); },
      /* Screen position of a group's anchor, in CSS pixels of the canvas, and whether other parts cover it. */
      anchor(name, {occlusion=false}={}) {
        const group = scene.groups.get(name), point = groupPoint(group), p = project(point);
        let covered = lastAnchors.get(name)?.covered || false;
        if (occlusion) {
          const hit = sample(p.x,p.y);
          covered = !!hit && !!hit.node && !group.ids.has(hit.node.id) && hit.depth < p.depth-.004;
        }
        const result = {x:p.x, y:p.y, covered, off:p.x<0||p.y<0||p.x>canvas.clientWidth||p.y>canvas.clientHeight};
        lastAnchors.set(name,result);
        return result;
      },
      /* The named group under a point of the canvas (CSS pixels), or null. */
      pick(x, y) {
        const hit = sample(x,y);
        return hit?.node ? {node:hit.node.name, group:hit.node.groups[0]||null} : null;
      },
      onFrame(listener) { listeners.add(listener); return () => listeners.delete(listener); },
      redraw: schedule,
      /* A still of the current view as a data URL, for posters. */
      snapshot(type="image/webp", quality=.9) { draw(); return canvas.toDataURL(type,quality); },
      dispose() { disposed = true; release(scene); discardPick(); scene = null; },
    };

    // Direct manipulation: drag to turn, pinch or Ctrl-wheel to zoom, arrow keys. A vertical swipe still scrolls the page.
    if (options.interactive!==false) {
      const pointers = new Map();
      canvas.style.touchAction = "pan-y";
      canvas.addEventListener("pointerdown", e => {
        if (!scene) return;
        canvas.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,moved:false});
      });
      canvas.addEventListener("pointermove", e => {
        const last = pointers.get(e.pointerId); if (!last) return;
        const dx = e.clientX-last.x, dy = e.clientY-last.y;
        if (Math.hypot(e.clientX-last.startX,e.clientY-last.startY)>5) last.moved = true;
        if (pointers.size===2) {
          const [a,b] = [...pointers.values()], before = Math.hypot(a.x-b.x,a.y-b.y);
          last.x = e.clientX; last.y = e.clientY;
          const after = Math.hypot(a.x-b.x,a.y-b.y);
          if (before>0 && after>0) view.zoom = clamp(view.zoom*after/before,.6,6);
        } else {
          last.x = e.clientX; last.y = e.clientY;
          if (last.moved) { tween = null; view.yaw -= dx*.009; view.pitch = clamp(view.pitch+dy*.008,-1.2,1.48); }
        }
        if (last.moved) { schedule(); canvas.dispatchEvent(new CustomEvent("stage-orbit")); }
      });
      const lift = e => {
        const pointer = pointers.get(e.pointerId); pointers.delete(e.pointerId);
        if (pointer && !pointer.moved && e.type==="pointerup" && scene) {
          const rect = canvas.getBoundingClientRect(), hit = stage.pick(e.clientX-rect.left,e.clientY-rect.top);
          canvas.dispatchEvent(new CustomEvent("stage-pick",{detail:hit}));
        }
      };
      canvas.addEventListener("pointerup",lift); canvas.addEventListener("pointercancel",lift);
      canvas.addEventListener("wheel", e => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        view.zoom = clamp(view.zoom*Math.exp(-(e.deltaMode===1?e.deltaY*16:e.deltaY)*.014),.6,6); schedule();
      },{passive:false});
      canvas.addEventListener("keydown", e => {
        const actions = {ArrowLeft:()=>{view.yaw-=.15;}, ArrowRight:()=>{view.yaw+=.15;}, ArrowUp:()=>{view.pitch=clamp(view.pitch+.12,-1.2,1.48);},
          ArrowDown:()=>{view.pitch=clamp(view.pitch-.12,-1.2,1.48);}, "+":()=>{view.zoom=clamp(view.zoom*1.15,.6,6);},
          "=":()=>{view.zoom=clamp(view.zoom*1.15,.6,6);}, "-":()=>{view.zoom=clamp(view.zoom/1.15,.6,6);}};
        if (!Object.hasOwn(actions,e.key)) return;
        e.preventDefault(); tween = null; actions[e.key](); schedule(); canvas.dispatchEvent(new CustomEvent("stage-orbit"));
      });
    }
    canvas.addEventListener("webglcontextlost", e => { e.preventDefault(); scene = null; pickTarget = null; gl = null; canvas.dispatchEvent(new CustomEvent("stage-lost")); });
    new ResizeObserver(schedule).observe(canvas);
    document.addEventListener("affordarium-theme", schedule);
    return stage;
  }

  globalThis.R6Stage = {create, HOME};
})();
