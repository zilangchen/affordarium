/* R6 stage: a scriptable WebGL 2 view of the project's flat-node CAD export.
 *
 * It draws the same GLB files as orbit.js with the same lighting, on a transparent canvas, and adds what a
 * guided page needs: values that ease to a target from wherever they are, the car placed on a ground plane
 * measured in field metres, named part groups with anchors that follow the model, ghosting and picking.
 *
 *   const stage = R6Stage.create(canvas, {groups: {wheels: {match: /^motor assembly_/}}});
 *   await stage.load("vehicle-v5/assembly-lite.glb");
 *   stage.set({yaw: 3.9, size: .55});                 // at once
 *   stage.to({pitch: Math.PI/2, size: 4}, 700);       // eased; a later call retargets, nothing queues
 *   stage.anchor("camera");                           // {x, y, covered} in CSS pixels of the canvas
 *   stage.ground();                                   // CSS matrix that lays an SVG on the floor under the car
 *
 * Values: yaw, pitch (radians), size (metres across the short side of the canvas), tx ty tz (the world point at
 * the centre), shiftX shiftY (fractions of the half canvas), explode (0..1), grow (the view widens by 1 + grow x
 * explode, so an opening car keeps its outline), jaws, tilt (radians), and the car's
 * place on the field: fx fy (metres, field frame) and heading (radians, anticlockwise from field +x).
 * World frame: X is field x, Z is minus field y, Y is up; the floor is where the wheels touch.
 */
(() => {
  "use strict";
  const IDENTITY = [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
  const FLOOR = -0.0745;                           // wheel contact height in the CAD frame, metres
  // The two jaws share one CAD node. Each half turns about its MG90D shaft; the gripper tips about the MG996R shaft.
  const JAW_PIVOTS = {left:[-0.034,-0.099], right:[0.049,-0.099]}, JAW_SPLIT_X = 0.0075;
  const TILT_PIVOT = [-0.0165,-0.083], TILT_PARTS = /^(Gripper_body|Jaws-1@|MG90D-|MG90D_horn|Camera-1@|996R_Hron)/;
  // The four mecanum wheels, each with its shaft coupler, turn about their axle (the car's x axis). 75 mm wheels.
  const WHEEL_PARTS = /75mm麦轮|联轴器/, WHEEL_RADIUS = .0375;
  const METRES = new Set(["tx","ty","tz","fx","fy"]);
  const DEFAULTS = {yaw:2.36, pitch:.44, size:.6, tx:0, ty:.1, tz:0, shiftX:0, shiftY:0, explode:0, grow:0, jaws:0, tilt:0, fx:0, fy:0, heading:Math.PI/2};

  const VERTEX = `#version 300 es
  precision highp float;
  layout(location=0) in vec3 position;
  layout(location=1) in vec3 normal;
  uniform mat4 model, world;
  uniform vec3 center, rightAxis, upAxis, eyeAxis;
  uniform vec2 halfSize, shift;
  uniform float depth;
  out vec3 n;
  void main() {
    vec3 point = (world * model * vec4(position,1.)).xyz - center;
    gl_Position = vec4(dot(point,rightAxis)/halfSize.x + shift.x, dot(point,upAxis)/halfSize.y + shift.y, -dot(point,eyeAxis)/depth, 1.);
    n = mat3(model)*normal;                       // lighting stays in the car's own frame, as in orbit.js
  }`;
  const FRAGMENT = `#version 300 es
  precision highp float;
  in vec3 n;
  uniform vec3 eyeLocal, baseColor, ghostColor;
  uniform float metallic, roughness, ghost, night;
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
    if (dot(normal,eyeLocal) < 0.) normal = -normal;
    vec3 light = normalize(vec3(-.33,.92,-.56));
    float diffuse = max(0.,dot(normal,light));
    float fill = max(0.,dot(normal,normalize(vec3(.71,.21,.67))));
    float sky = normal.y*.5+.5;
    float shine = pow(max(0.,dot(normal,normalize(light+eyeLocal))),mix(100.,9.,roughness));
    float rim = pow(1.-max(0.,dot(normal,eyeLocal)),3.);
    vec3 body = baseColor*(.21+.24*sky+.53*diffuse+.14*fill)*(1.-.54*metallic);
    vec3 reflectance = mix(vec3(.04),baseColor,metallic);
    vec3 lit = toSRGB(body + reflectance*(shine*mix(.90,.24,roughness)+metallic*(.08+.22*sky+.18*rim)));
    if (mode == 1) {
      // Ghosted parts keep a trace of their shading as a pale tone and let the page show through.
      float tone = dot(lit, vec3(.3,.59,.11));
      vec3 pale = mix(ghostColor, vec3(tone), .28) * (1. - .16 * rim);
      float alpha = mix(1., .88, ghost);
      color = vec4(mix(lit, pale, ghost)*alpha, alpha);
      return;
    }
    color = vec4(lit + night*rim*.22*vec3(.85,.90,1.), 1.);      // at night a cool rim keeps black parts off the dark page
  }`;

  const EASE = {
    standard: u => u<.5 ? 4*u*u*u : 1-Math.pow(-2*u+2,3)/2,      // cubic-bezier(.65,0,.35,1)
    out: u => 1-Math.pow(1-u,3),
    linear: u => u,
  };
  const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];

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
    const v = {...DEFAULTS, ...(options.start||{})};          // every animatable value
    const tracks = new Map();                                 // key -> {from, to, start, ms, ease}
    let turnRate = 0, lastFrame = 0;
    let focusIds = null, ghostAmount = 0, ghostGoal = 0, posed = null, rollHome = null;
    let strongIds = null, dimAmount = 0, dimGoal = 0;         // among the solid parts, the ones that stay solid while the others dim to half
    const covered = new Map();
    const stats = {frames:0, lastDrawMs:0, fetchMs:0, buildMs:0, bytes:0, triangles:0, nodes:0, drawCalls:0, calls:0, pickPasses:0, pixelRatio:1, pixels:0};
    const listeners = new Set();

    function shader(type, source) {
      const object = gl.createShader(type);
      gl.shaderSource(object,source); gl.compileShader(object);
      if (!gl.getShaderParameter(object,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(object));
      return object;
    }
    function initialize() {
      gl = canvas.getContext("webgl2",{alpha:true, premultipliedAlpha:true, antialias:options.antialias!==false, powerPreference:"high-performance"});
      if (!gl) throw Error("WebGL 2 is unavailable.");
      program = gl.createProgram();
      const shaders = [shader(gl.VERTEX_SHADER,VERTEX), shader(gl.FRAGMENT_SHADER,FRAGMENT)];
      for (const s of shaders) gl.attachShader(program,s);
      gl.linkProgram(program);
      for (const s of shaders) gl.deleteShader(s);
      if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
      for (const name of ["model","world","center","eyeAxis","eyeLocal","rightAxis","upAxis","halfSize","shift","depth","baseColor",
          "ghostColor","metallic","roughness","ghost","night","mode","pickId"]) uniforms[name] = gl.getUniformLocation(program,name);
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
    /* Add the nodes of a second, small GLB to a model that has been read: its meshes, materials and data move in behind the model's own. */
    function addGlb(model, extra) {
      const {doc} = model, more = extra.doc, at = (model.bin.length+3)&~3;
      const bin = new Uint8Array(at+extra.bin.length); bin.set(model.bin); bin.set(extra.bin,at);
      const views = doc.bufferViews.length, accessors = doc.accessors.length, meshes = doc.meshes.length, materials = (doc.materials ||= []).length;
      for (const view of more.bufferViews) doc.bufferViews.push({...view, byteOffset:(view.byteOffset||0)+at});
      for (const acc of more.accessors) doc.accessors.push({...acc, bufferView:acc.bufferView+views});
      doc.materials.push(...(more.materials||[]));
      for (const mesh of more.meshes) doc.meshes.push({primitives:mesh.primitives.map(p => ({...p, indices:p.indices+accessors,
        attributes:Object.fromEntries(Object.entries(p.attributes).map(([name,id]) => [name,id+accessors])),
        ...(p.material===undefined ? {} : {material:p.material+materials})}))});
      const scene = doc.scenes[doc.scene||0];
      for (const id of more.scenes[more.scene||0].nodes) { scene.nodes.push(doc.nodes.length); doc.nodes.push({...more.nodes[id], mesh:more.nodes[id].mesh+meshes}); }
      return {doc, bin};
    }
    const WIDTH = {5120:1, 5121:1, 5122:2, 5123:2, 5125:4, 5126:4};
    const GETTER = {5120:"getInt8", 5121:"getUint8", 5122:"getInt16", 5123:"getUint16", 5125:"getUint32", 5126:"getFloat32"};
    function upload({doc,bin}) {
      const buffers=[], vaos=[], geometries=[];
      const indexViews = new Set(doc.meshes.flatMap(mesh => mesh.primitives.map(p => doc.accessors[p.indices].bufferView)));
      gl.bindVertexArray(null);
      for (const [i,view] of doc.bufferViews.entries()) {
        const target = indexViews.has(i) ? gl.ELEMENT_ARRAY_BUFFER : gl.ARRAY_BUFFER, buffer = gl.createBuffer();
        buffers.push(buffer); gl.bindBuffer(target,buffer);
        gl.bufferData(target, bin.subarray(view.byteOffset||0,(view.byteOffset||0)+view.byteLength), gl.STATIC_DRAW);
      }
      const materials = (doc.materials||[]).map(m => m.pbrMetallicRoughness||{}), plain = {};
      // Attributes may be floats or the integers of a quantised (lite) export.
      function bindAttributes(prim) {
        for (const [slot,name] of ["POSITION","NORMAL"].entries()) {
          const acc = doc.accessors[prim.attributes[name]], view = doc.bufferViews[acc.bufferView];
          gl.bindBuffer(gl.ARRAY_BUFFER,buffers[acc.bufferView]); gl.enableVertexAttribArray(slot);
          gl.vertexAttribPointer(slot,3,acc.componentType,!!acc.normalized,view.byteStride||0,acc.byteOffset||0);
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
        const acc = doc.accessors[id], view = doc.bufferViews[acc.bufferView], bytes = WIDTH[acc.componentType];
        const width = acc.type==="VEC3" ? 3 : 1, stride = view.byteStride || width*bytes;
        const data = new DataView(bin.buffer, bin.byteOffset+(view.byteOffset||0)+(acc.byteOffset||0));
        const out = new (acc.type==="VEC3" ? Float32Array : Uint32Array)(acc.count*width), get = GETTER[acc.componentType];
        for (let i=0;i<acc.count;i++) for (let k=0;k<width;k++) out[i*width+k] = data[get](i*stride+k*bytes,true);
        return out;
      }
      function splitJaws(node,matrix) {
        const halves = {left:[],right:[]};
        for (const prim of doc.meshes[node.mesh].primitives) {
          const pos = readAccessor(prim.attributes.POSITION), idx = readAccessor(prim.indices), lists = {left:[],right:[]};
          for (let t=0;t<idx.length;t+=3) {
            let x=0;
            for (let k=0;k<3;k++) { const p=idx[t+k]*3; x += matrix[0]*pos[p]+matrix[4]*pos[p+1]+matrix[8]*pos[p+2]+matrix[12]; }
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
            apply(matrix,[x,y,z]).forEach((p,k) => { low[k]=Math.min(low[k],p); high[k]=Math.max(high[k],p); });
        }
        low.forEach((p,k) => { min[k]=Math.min(min[k],p); max[k]=Math.max(max[k],high[k]); });
        const result = {id:i, name:node.name, matrix, primitives, low, high, mid:low.map((p,k)=>(p+high[k])/2), groups:[]};
        if (/^Jaws-1@/.test(node.name)) result.jaw = splitJaws(node,matrix);
        result.tilts = TILT_PARTS.test(node.name);
        if (WHEEL_PARTS.test(node.name)) result.wheel = (result.mid[2]<0 ? 0 : 2)+(result.mid[0]<0 ? 0 : 1);   // front left, front right, rear left, rear right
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
      const center = min.map((p,k)=>(p+max[k])/2);
      for (const node of nodes) {
        const c = clusters.get(node.name.split("/")[0]), root = c.low.map((p,a)=>(p+c.high[a])/2);
        const board = node.name.startsWith("YD-ESP32-S3-");
        node.burst = root.map((p,a) => (p-center[a])*(a===1?1.45:.98) + (board ? 0 : (node.mid[a]-p)*.56));
      }
      // Named groups: every node a pattern matches, and the nodes its anchor sits on.
      const groups = new Map();
      for (const [name,spec] of Object.entries(groupSpecs)) {
        const members = nodes.filter(n => spec.match.test(n.name));
        if (!members.length) continue;
        const anchors = spec.anchor ? members.filter(n => spec.anchor.test(n.name)) : members;
        members.forEach(n => n.groups.push(name));
        const low=[Infinity,Infinity,Infinity], high=[-Infinity,-Infinity,-Infinity];
        for (const n of anchors) for (let a=0;a<3;a++) { low[a]=Math.min(low[a],n.low[a]); high[a]=Math.max(high[a],n.high[a]); }
        groups.set(name,{name, members, anchors:anchors.map(n => nodes.indexOf(n)), ids:new Set(members.map(n=>n.id)),
          radius:Math.hypot(...high.map((p,a)=>p-low[a]))/2, offset:spec.offset||[0,0,0]});
      }
      stats.triangles = Math.round(triangles); stats.nodes = nodes.length; stats.drawCalls = drawCalls;
      // A turn on the spot moves each wheel along the floor by the body's angle times this length: half the track plus half the wheelbase.
      const wheels = nodes.filter(n => n.wheel!==undefined && /麦轮/.test(n.name));
      const lever = wheels.length ? wheels.reduce((sum,n) => sum+Math.abs(n.mid[0])+Math.abs(n.mid[2]),0)/wheels.length : 0;
      return {buffers, vaos, nodes, center, groups, lever};
    }
    function release(model) {
      if (!model || !gl) return;
      for (const vao of model.vaos) gl.deleteVertexArray(vao);
      for (const buffer of model.buffers) gl.deleteBuffer(buffer);
    }

    // Where every node is for the current explode, tilt and jaw pose, in the car's frame. Rebuilt only when the pose changes.
    function tiltMatrix(base, shift, angle) {
      const c=Math.cos(angle), s=Math.sin(angle), py=TILT_PIVOT[0]+shift[1], pz=TILT_PIVOT[1]+shift[2];
      return multiply([1,0,0,0, 0,c,s,0, 0,-s,c,0, 0,py-c*py+s*pz,pz-s*py-c*pz,1], base);
    }
    function jawMatrix(base, pivot, angle) {
      const c=Math.cos(angle), s=Math.sin(angle), px=pivot[0], pz=pivot[1];
      return multiply([c,0,-s,0, 0,1,0,0, s,0,c,0, px-c*px-s*pz,0,pz+s*px-c*pz,1], base);
    }
    // CAD node matrices are a rotation, a translation and at most one uniform scale, so they can be undone directly.
    function unplace(m, p) {
      const d = [p[0]-m[12], p[1]-m[13], p[2]-m[14]], s = m[0]*m[0]+m[1]*m[1]+m[2]*m[2] || 1;
      return [0,1,2].map(i => (m[i*4]*d[0]+m[i*4+1]*d[1]+m[i*4+2]*d[2])/s);
    }
    function spinMatrix(base, mid, shift, angle) {
      const c=Math.cos(angle), s=Math.sin(angle), py=mid[1]+shift[1], pz=mid[2]+shift[2];
      return multiply([1,0,0,0, 0,c,s,0, 0,-s,c,0, 0,py-c*py+s*pz,pz-s*py-c*pz,1], base);
    }
    /* How far each wheel has turned since the car stood at the rolling home, in radians, forward positive: front left,
       front right, rear left, rear right. It follows from where the car is, not from a clock, so the wheels cannot run
       ahead of the car or lag behind it. The signs are those of the car's firmware (MEAM5100-final, firmware/controller/
       src/control_core.cpp, inverse(): vx-vy-k*wz, vx+vy+k*wz, vx+vy-k*wz, vx-vy+k*wz; vy to the left, wz counterclockwise). */
    function wheelTurns() {
      if (!rollHome || !scene) return null;
      const dx = v.fx-rollHome.fx, dy = v.fy-rollHome.fy, c = Math.cos(rollHome.heading), s = Math.sin(rollHome.heading);
      const ahead = dx*c+dy*s, left = dy*c-dx*s, swing = (v.heading-rollHome.heading)*scene.lever;
      if (!ahead && !left && !swing) return null;
      return [ahead-left-swing, ahead+left+swing, ahead+left-swing, ahead-left+swing].map(run => run/WHEEL_RADIUS);
    }
    function posedScene() {
      const turns = wheelTurns();
      const key = v.explode+"|"+v.jaws+"|"+v.tilt+"|"+(turns ? turns.map(a => a.toFixed(4)).join() : "");
      if (posed && posed.key===key && posed.source===scene) return posed;
      const items = scene.nodes.map(node => {
        const shift = node.burst.map(b => b*v.explode);
        let matrix = node.matrix;
        if (v.explode) { matrix = matrix.slice(); for (let a=0;a<3;a++) matrix[12+a] += shift[a]; }
        let passes;
        if (node.jaw && v.jaws) passes = [["left",v.jaws],["right",-v.jaws]].map(([side,angle]) =>
          ({matrix:jawMatrix(matrix,[JAW_PIVOTS[side][0]+shift[0],JAW_PIVOTS[side][1]+shift[2]],angle), parts:node.jaw[side]}));
        else passes = [{matrix, parts:node.primitives}];
        let whole = matrix;
        if (node.tilts && v.tilt) {
          for (const pass of passes) pass.matrix = tiltMatrix(pass.matrix,shift,v.tilt);
          whole = tiltMatrix(matrix,shift,v.tilt);
        }
        // A wheel rolling forward turns its top towards the nose, which is a negative turn about x in the car's frame.
        if (turns && node.wheel!==undefined) for (const pass of passes) pass.matrix = spinMatrix(pass.matrix,node.mid,shift,-turns[node.wheel]);
        return {node, passes, mid:apply(whole, unplace(node.matrix, node.mid))};   // the node's centre, carried by the pose
      });
      posed = {key, source:scene, items};
      return posed;
    }

    // The car on the field: CAD frame (forward is -z) to world (X = field x, Z = -field y), wheels on the floor.
    function worldMatrix() {
      const a = v.heading-Math.PI/2, c = Math.cos(a), s = Math.sin(a);
      return [c,0,-s,0, 0,1,0,0, s,0,c,0, v.fx,-FLOOR,-v.fy,1];
    }
    function axes() {
      const sin=Math.sin(v.yaw), cos=Math.cos(v.yaw), up=Math.sin(v.pitch), flat=Math.cos(v.pitch);
      return {eye:[sin*flat,up,cos*flat], right:[cos,0,-sin], up:[-sin*up,flat,-cos*up]};
    }
    function frame() {
      const width = canvas.clientWidth||1, height = canvas.clientHeight||1, aspect = width/height, extent = v.size*(1+v.grow*v.explode)/2;
      return {width, height, centre:[v.tx,v.ty,v.tz], half:[extent*Math.max(1,aspect), extent/Math.min(1,aspect)],
        depth:Math.max(1,v.size*2.2), ...axes()};
    }
    function project(point, f=frame()) {
      const d = point.map((p,a) => p-f.centre[a]);
      const x = dot(d,f.right)/f.half[0]+v.shiftX, y = dot(d,f.up)/f.half[1]+v.shiftY;
      return {x:(x*.5+.5)*f.width, y:(1-(y*.5+.5))*f.height, depth:(-dot(d,f.eye)/f.depth)*.5+.5};
    }
    function groupPoint(group) {
      const items = posedScene().items, sum=[0,0,0];
      for (const index of group.anchors) for (let a=0;a<3;a++) sum[a] += items[index].mid[a];
      return apply(worldMatrix(), sum.map((p,a) => p/group.anchors.length+group.offset[a]));
    }

    function sizeCanvas() {
      // Two device pixels per CSS pixel at most, and never more than about four million pixels in all (a very large window).
      let scale = Math.min(devicePixelRatio||1, options.maxPixelRatio||2);
      const most = options.maxPixels||4.2e6, area = canvas.clientWidth*canvas.clientHeight*scale*scale;
      if (area>most) scale *= Math.sqrt(most/area);
      const width = Math.max(1,Math.round(canvas.clientWidth*scale)), height = Math.max(1,Math.round(canvas.clientHeight*scale));
      stats.pixelRatio = +scale.toFixed(2); stats.pixels = width*height;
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
      const f = frame(), current = posedScene(), world = worldMatrix();
      gl.useProgram(program);
      gl.uniformMatrix4fv(uniforms.world,false,world);
      gl.uniform3fv(uniforms.center,f.centre); gl.uniform3fv(uniforms.eyeAxis,f.eye);
      // The eye direction in the car's frame, for shading that travels with the car.
      gl.uniform3f(uniforms.eyeLocal, world[0]*f.eye[0]+world[2]*f.eye[2], f.eye[1], world[8]*f.eye[0]+world[10]*f.eye[2]);
      gl.uniform3fv(uniforms.rightAxis,f.right); gl.uniform3fv(uniforms.upAxis,f.up);
      gl.uniform2f(uniforms.halfSize,f.half[0],f.half[1]); gl.uniform2f(uniforms.shift,v.shiftX,v.shiftY);
      gl.uniform1f(uniforms.depth,f.depth);
      const dark = document.documentElement.getAttribute("data-theme")==="dark";
      gl.uniform3f(uniforms.ghostColor, ...(dark ? [.30,.33,.39] : [.78,.81,.86])); gl.uniform1f(uniforms.night, dark ? 1 : 0);
      gl.uniform1f(uniforms.ghost,ghostAmount);
      const focus = !picking && focusIds && ghostAmount>0 ? focusIds : null;
      let material = null, mode = -1, calls = 0;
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
              gl.bindVertexArray(part.vao); gl.drawElements(gl.TRIANGLES,part.count,part.type,part.offset); calls++;
            }
          }
        }
      };
      if (picking) {
        // Picking follows what is seen: while parts are highlighted they are drawn over the pale ones, so they are also hit through them.
        const seen = focusIds && ghostAmount>.5 ? focusIds : null;
        if (seen) {
          drawItems(current.items.filter(i => !seen.has(i.node.id)),2);
          gl.clear(gl.DEPTH_BUFFER_BIT);
          drawItems(current.items.filter(i => seen.has(i.node.id)),2);
        } else drawItems(current.items,2);
      }
      else if (focus) {
        // Ghosts first, then the chosen parts over a cleared depth so they read through whatever stood in front.
        drawItems(current.items.filter(i => !focus.has(i.node.id)),1);
        if (ghostAmount>.5) gl.clear(gl.DEPTH_BUFFER_BIT);
        const strong = strongIds && dimAmount>0 ? strongIds : null;
        if (strong) {
          // One part is being read: the other solid parts step back to half strength.
          gl.uniform1f(uniforms.ghost,.5*dimAmount);
          drawItems(current.items.filter(i => focus.has(i.node.id) && !strong.has(i.node.id)),1);
          gl.uniform1f(uniforms.ghost,ghostAmount);
        }
        drawItems(current.items.filter(i => focus.has(i.node.id) && (!strong || strong.has(i.node.id))),0);
      } else drawItems(current.items,0);
      if (picking) stats.pickPasses++; else stats.calls = calls;
      gl.bindVertexArray(null);
    }
    // Move every eased value to where it should be now. Returns true while anything is still moving.
    function advance(now) {
      let moving = false;
      const progress = track => track.ms<=0 || (reduced.matches && !track.asked) ? (now>=track.start ? 1 : 0) : clamp((now-track.start)/track.ms,0,1);
      // During a big zoom, places given in metres follow the zoom itself and not the clock. Otherwise the view centre
      // runs ahead of the scale and the car swings off the stage on its way between car scale and field scale.
      const zoom = tracks.get("size"); let along = null;
      if (zoom && now>=zoom.start && zoom.from>0 && zoom.to>0 && Math.abs(Math.log(zoom.to/zoom.from))>.2)
        along = (zoom.from*Math.pow(zoom.to/zoom.from,zoom.ease(progress(zoom)))-zoom.from)/(zoom.to-zoom.from);
      for (const [key,track] of tracks) {
        const u = progress(track);
        if (now>=track.start) {
          const e = along!==null && METRES.has(key) && track.start===zoom.start && track.ms===zoom.ms ? along : track.ease(u);
          // Zoom is eased as a ratio, so a move from car scale to field scale shrinks evenly.
          v[key] = key==="size" && track.from>0 && track.to>0 ? track.from*Math.pow(track.to/track.from,e) : track.from+(track.to-track.from)*e;
        }
        else track.from = v[key];                 // still waiting: start from wherever the value is by then
        if (u>=1) tracks.delete(key); else moving = true;
      }
      if (turnRate && !tracks.has("yaw")) { v.yaw += turnRate*Math.min(.1,(now-lastFrame)/1000); moving = true; }
      if (ghostAmount!==ghostGoal) {
        ghostAmount = reduced.matches ? ghostGoal : clamp(ghostAmount+Math.sign(ghostGoal-ghostAmount)*.08,0,1);
        if (Math.abs(ghostAmount-ghostGoal)<.01) ghostAmount = ghostGoal;
        if (ghostAmount===0) focusIds = null;
        moving = moving || ghostAmount!==ghostGoal;
      }
      if (dimAmount!==dimGoal) {
        dimAmount = reduced.matches ? dimGoal : clamp(dimAmount+Math.sign(dimGoal-dimAmount)*.12,0,1);
        if (Math.abs(dimAmount-dimGoal)<.01) dimAmount = dimGoal;
        if (dimAmount===0) strongIds = null;
        moving = moving || dimAmount!==dimGoal;
      }
      lastFrame = now;
      return moving;
    }
    function draw() {
      pending = null;
      if (disposed) return;
      if (!scene || gl.isContextLost()) {
        // No model on the stage (not loaded yet, or never): the values still move, for whoever lays things out by them.
        const moving = advance(performance.now()) && !turnRate;
        for (const listener of listeners) listener(stage, moving);
        if (moving) schedule();
        return;
      }
      const started = performance.now();
      // The slow turn alone does not need more than about sixty frames a second, whatever the display offers.
      const idle = !urgent; urgent = false;
      if (idle && started-painted<15) { schedule(true); return; }
      const moving = advance(started); painted = started;
      sizeCanvas();
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.viewport(0,0,canvas.width,canvas.height);
      gl.disable(gl.BLEND); gl.clearColor(0,0,0,0); gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      render(false);
      if (pickTarget) pickTarget.fresh = false;
      if (options.measure) { gl.finish(); gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,onePixel); }   // waits for the GPU, so the time is the whole frame
      stats.lastDrawMs = performance.now()-started; stats.frames++;
      for (const listener of listeners) listener(stage, moving);
      if (moving) schedule(tracks.size===0 && ghostAmount===ghostGoal && dimAmount===dimGoal);
    }
    // A soft request is the turn asking for its next frame; anything else must be drawn on the next frame.
    let urgent = false, painted = 0;
    const onePixel = new Uint8Array(4);
    function schedule(soft) { if (soft!==true) urgent = true; if (!pending && !disposed) pending = requestAnimationFrame(draw); }

    // One half-size pass gives part ids and depths: used for clicks and to tell which anchors are covered.
    function sample(x, y) {
      const target = bindPick(), pixel = new Uint8Array(4);
      if (!target.fresh) {
        gl.viewport(0,0,target.width,target.height);
        gl.disable(gl.DITHER); gl.clearColor(0,0,1,1); gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        render(true); gl.enable(gl.DITHER); target.fresh = true;
      }
      const px = Math.floor(x/canvas.clientWidth*target.width), py = target.height-1-Math.floor(y/canvas.clientHeight*target.height);
      let hit = null;
      if (px>=0 && py>=0 && px<target.width && py<target.height) {
        gl.readPixels(px,py,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
        const id = pixel[0]+256*pixel[1];
        hit = {node:id ? scene.nodes.find(n => n.id===id-1) : null, depth:(pixel[2]*256+pixel[3])/65535};
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      return hit;
    }

    const stage = {
      canvas, values:v, stats,
      get ready() { return !!scene; },
      get moving() { return tracks.size>0; },
      async load(url, onProgress, extras=[]) {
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
        let model = readGlb(bytes);
        // Small files drawn with the model, such as an example of a part that is not in the CAD yet.
        for (const extra of extras) {
          const more = await fetch(extra);
          if (more.ok) model = addGlb(model, readGlb(await more.arrayBuffer()));
        }
        const building = performance.now(), next = upload(model);
        release(scene); scene = next; posed = null;
        sizeCanvas(); draw(); gl.finish();
        stats.buildMs = performance.now()-building;
        return stage;
      },
      /* Put values where they should be, at once. */
      set(values) {
        let changed = false;
        for (const [key,value] of Object.entries(values)) if (key in v) { if (v[key]!==value || tracks.has(key)) changed = true; v[key] = value; tracks.delete(key); }
        if (changed) schedule();                 // a value set to what it already is costs no frame
        return stage;
      },
      /* Ease values to a target from wherever they are now. A later call for the same value replaces this one.
         The yaw goes the short way round unless spin is true. */
      to(values, ms=700, {delay=0, ease="standard", spin=false, asked=false}={}) {
        const now = performance.now();
        for (let [key,value] of Object.entries(values)) {
          if (!(key in v)) continue;
          if ((key==="yaw" && !spin) || key==="heading") {
            let delta = (value-v[key])%(2*Math.PI);
            if (delta>Math.PI) delta -= 2*Math.PI; else if (delta<-Math.PI) delta += 2*Math.PI;
            value = v[key]+delta;
          }
          tracks.set(key,{from:v[key], to:value, start:now+delay, ms, ease:EASE[ease]||EASE.standard, asked});
        }
        schedule();
        return new Promise(done => setTimeout(done, reduced.matches && !asked ? 0 : ms+delay));
      },
      /* Turn steadily about the vertical axis, in radians per second; 0 stops. */
      turn(rate) { turnRate = rate; lastFrame = performance.now(); schedule(); return stage; },
      /* Draw only these named groups solid and the rest pale; null restores the whole car. */
      highlight(names) {
        const list = names==null ? [] : [].concat(names);
        if (list.length && scene) {
          focusIds = new Set();
          for (const name of list) for (const id of scene.groups.get(name)?.ids||[]) focusIds.add(id);
          ghostGoal = 1;
        } else ghostGoal = 0;
        schedule(); return stage;
      },
      /* The wheels turn as the car leaves this place on the floor ({fx, fy, heading}); null stops that and stands them as modelled. */
      roll(home) { rollHome = home ? {fx:+home.fx, fy:+home.fy, heading:+home.heading} : null; schedule(); return stage; },
      get wheelTurns() { return wheelTurns() || [0,0,0,0]; },
      /* Among the highlighted groups, keep these at full strength and draw the others at half; null gives all of them full strength again. */
      emphasize(names) {
        const list = names==null ? [] : [].concat(names);
        if (list.length && scene) {
          strongIds = new Set();
          for (const name of list) for (const id of scene.groups.get(name)?.ids||[]) strongIds.add(id);
          dimGoal = 1;
        } else dimGoal = 0;
        schedule(); return stage;
      },
      /* A point of the car, given in the CAD frame, as a world point for tx, ty, tz. */
      carPoint(local=[0,.02,-.04]) { return apply(worldMatrix(), local); },
      /* World position of a group's anchor, and how big the group is. */
      group(name) { const g = scene?.groups.get(name); return g ? {point:groupPoint(g), radius:g.radius} : null; },
      /* Screen position of a group's anchor in CSS pixels of the canvas. With occlusion, also whether other parts cover it. */
      anchor(name, {occlusion=false}={}) {
        const group = scene.groups.get(name), p = project(groupPoint(group));
        if (occlusion) {
          const hit = sample(p.x,p.y), margin = .006/(2*frame().depth);
          covered.set(name, !!hit && !!hit.node && !group.ids.has(hit.node.id) && hit.depth < p.depth-margin);
        }
        return {x:p.x, y:p.y, covered:covered.get(name)||false};
      },
      /* Screen position of any world point. */
      project(point) { const p = project(point); return {x:p.x, y:p.y}; },
      /* CSS matrix(a,b,c,d,e,f) that maps field metres (x, y) on the floor to CSS pixels of the canvas. */
      ground() {
        const f = frame(), o = project([0,0,0],f), x = project([1,0,0],f), y = project([0,0,-1],f);
        return [x.x-o.x, x.y-o.y, y.x-o.x, y.y-o.y, o.x, o.y];
      },
      /* How far the car's outline stands from the four canvas edges, in CSS pixels, for the current values or for
         values given (a target not reached yet). Nodes whose name matches skip are left out. */
      extent(values, skip) {
        if (!scene) return null;
        const keep = {...v}; Object.assign(v, values||{});
        const f = frame(), world = worldMatrix();
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (const node of scene.nodes) {
          if (skip && skip.test(node.name)) continue;
          for (let corner = 0; corner<8; corner++) {
            const p = project(apply(world, [0,1,2].map(a => ((corner>>a)&1 ? node.high[a] : node.low[a])+node.burst[a]*v.explode)), f);
            x0 = Math.min(x0,p.x); x1 = Math.max(x1,p.x); y0 = Math.min(y0,p.y); y1 = Math.max(y1,p.y);
          }
        }
        Object.assign(v, keep);
        return {left:x0, top:y0, right:f.width-x1, bottom:f.height-y1, width:x1-x0, height:y1-y0};
      },
      /* The named group under a point of the canvas (CSS pixels), or null. */
      pick(x, y) {
        const hit = scene ? sample(x,y) : null;
        return hit?.node ? {node:hit.node.name, group:hit.node.groups[0]||null, groups:hit.node.groups} : null;
      },
      onFrame(listener) { listeners.add(listener); return () => listeners.delete(listener); },
      redraw: schedule,
      /* A still of the current view as a data URL. */
      /* Finish every move at once: each value stands where it was going, the highlight fully on or off. */
      settle() {
        for (const [key,track] of tracks) v[key] = track.to;
        tracks.clear(); ghostAmount = ghostGoal; if (!ghostGoal) focusIds = null;
        dimAmount = dimGoal; if (!dimGoal) strongIds = null;
        schedule(); return stage;
      },
      snapshot(type="image/webp", quality=.92) {
        // a still shows the settled state: no move half done, the highlight fully on or off
        tracks.clear(); ghostAmount = ghostGoal; if (!ghostGoal) focusIds = null;
        dimAmount = dimGoal; if (!dimGoal) strongIds = null;
        draw(); return canvas.toDataURL(type,quality);
      },
      dispose() { disposed = true; release(scene); discardPick(); scene = null; },
    };

    // Direct manipulation: drag to turn, pinch or Ctrl-wheel to zoom, arrow keys. A vertical swipe still scrolls the page.
    let draggable = options.interactive!==false;
    stage.interactive = on => { draggable = on; canvas.style.cursor = on ? "grab" : ""; return stage; };
    {
      const pointers = new Map(), limits = options.sizeLimits || [.25,1.4];
      const announce = () => canvas.dispatchEvent(new CustomEvent("stage-orbit"));
      canvas.style.touchAction = "pan-y";
      canvas.addEventListener("pointerdown", e => {
        if (!scene) return;
        if (e.pointerType==="mouse") canvas.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,moved:false});
      });
      canvas.addEventListener("pointermove", e => {
        const last = pointers.get(e.pointerId); if (!last) return;
        const dx = e.clientX-last.x, dy = e.clientY-last.y;
        if (Math.hypot(e.clientX-last.startX,e.clientY-last.startY)>5) last.moved = true;
        if (!draggable) { last.x = e.clientX; last.y = e.clientY; return; }
        if (pointers.size===2) {
          const [a,b] = [...pointers.values()], before = Math.hypot(a.x-b.x,a.y-b.y);
          last.x = e.clientX; last.y = e.clientY;
          const after = Math.hypot(a.x-b.x,a.y-b.y);
          if (before>0 && after>0) { tracks.delete("size"); v.size = clamp(v.size*before/after,...limits); }
        } else {
          last.x = e.clientX; last.y = e.clientY;
          if (last.moved) {
            tracks.delete("yaw"); tracks.delete("pitch"); turnRate = 0;
            v.yaw -= dx*.009;
            if (e.pointerType==="mouse") v.pitch = clamp(v.pitch+dy*.008,-.2,1.48);
          }
        }
        if (last.moved) { schedule(); announce(); }
      });
      const lift = e => {
        const pointer = pointers.get(e.pointerId); pointers.delete(e.pointerId);
        if (pointer && !pointer.moved && e.type==="pointerup" && scene) {
          const rect = canvas.getBoundingClientRect();
          canvas.dispatchEvent(new CustomEvent("stage-pick",{detail:stage.pick(e.clientX-rect.left,e.clientY-rect.top)}));
        }
      };
      canvas.addEventListener("pointerup",lift); canvas.addEventListener("pointercancel",lift);
      canvas.addEventListener("wheel", e => {
        if (!draggable || (!e.ctrlKey && !e.metaKey)) return;
        e.preventDefault();
        tracks.delete("size"); v.size = clamp(v.size*Math.exp((e.deltaMode===1?e.deltaY*16:e.deltaY)*.014),...limits); schedule();
      },{passive:false});
      canvas.addEventListener("keydown", e => {
        if (!draggable) return;
        const actions = {ArrowLeft:()=>{v.yaw-=.15;}, ArrowRight:()=>{v.yaw+=.15;}, ArrowUp:()=>{v.pitch=clamp(v.pitch+.12,-.2,1.48);},
          ArrowDown:()=>{v.pitch=clamp(v.pitch-.12,-.2,1.48);}, "+":()=>{v.size=clamp(v.size/1.15,...limits);},
          "=":()=>{v.size=clamp(v.size/1.15,...limits);}, "-":()=>{v.size=clamp(v.size*1.15,...limits);}};
        if (e.key==="Home") { e.preventDefault(); canvas.dispatchEvent(new CustomEvent("stage-home")); return; }
        if (!Object.hasOwn(actions,e.key)) return;
        e.preventDefault(); for (const key of ["yaw","pitch","size"]) tracks.delete(key);
        turnRate = 0; actions[e.key](); schedule(); announce();
      });
    }
    canvas.addEventListener("webglcontextlost", e => { e.preventDefault(); scene = null; pickTarget = null; gl = null; canvas.dispatchEvent(new CustomEvent("stage-lost")); });
    // The browser hands the context back empty (the phone returns to the tab): the page loads the model again.
    canvas.addEventListener("webglcontextrestored", () => canvas.dispatchEvent(new CustomEvent("stage-restored")));
    new ResizeObserver(schedule).observe(canvas);
    document.addEventListener("affordarium-theme", schedule);
    return stage;
  }

  globalThis.R6Stage = {create, EASE, FLOOR};
})();
