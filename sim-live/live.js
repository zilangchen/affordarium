// R6 live field sim: MuJoCo (WASM) physics of the same field, car, wheels and motors as the team's offline sim,
// driven from the keyboard or a touch joystick, drawn with three.js.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import loadMujoco from './vendor/mujoco.js';

const $ = (id) => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const THEME = Q.get('theme') === 'light' ? 'light' : 'dark';   // the host site's day/night mode
document.documentElement.dataset.theme = THEME;
const LANG = (Q.get('lang') || document.documentElement.lang || 'en').startsWith('zh') ? 'zh' : 'en';

// ------------------------------------------------------------------ words
const ZH = {
  title: '实时场地仿真', follow: '跟随', free: '自由', top: '俯视', reset: '重置', gripcam: '夹爪相机', tof: 'ToF 测距',
  map: '场地', turnL: '⟲ 左转', turnR: '右转 ⟳', look: '看块', pick: '放低', carry: '抬起', stow: '收起', open: '张爪', close: '合爪',
  speed: '速度', howto: '怎么开', k1: '前进 / 后退', k2: '横移', k3: '转向', k4: '80%', ok: '开始',
  touch: '拖动摇杆让车前进、后退和横移。“左转”和“右转”两个按钮让车转向，其余按钮控制夹爪的升降和开合。',
  about: '一切都在你的浏览器里运行：MuJoCo 物理引擎，用的是我们跑了上万局仿真的同一套场地、车、轮子和电机模型。试试把夹爪放低对准一个方块、合爪、再抬起来。',
  loadEngine: '载入物理引擎…', loadModel: '载入场地和车…', loadTex: '载入贴图…', ready: '准备好了',
  cube: '方块', held: '夹住了', empty: '爪里没有方块', jawcheck: '夹爪检查', seen: n => `看到 ${n} 个方块`, none: '视野里没有方块',
  t: '时间', v: '速度', yaw: '朝向', pos: '位置', rt: '实时', jaws: '夹爪', slow: f => `慢放 ×${f}`, noGL: '这个浏览器不支持 WebGL，打不开三维场景。',
};
const EN = {
  loadEngine: 'Loading the physics engine…', loadModel: 'Loading the field and car…', loadTex: 'Loading textures…', ready: 'Ready',
  cube: 'cube', held: 'cube held', empty: 'jaws empty', jawcheck: 'Jaw check', seen: n => `${n} cube${n === 1 ? '' : 's'} in view`, none: 'no cube in view',
  t: 'time', v: 'speed', yaw: 'heading', pos: 'position', rt: 'real time', open: 'open', close: 'shut', jaws: 'jaws', slow: f => `slow-mo ×${f}`, noGL: 'This browser has no WebGL, so the 3D field cannot be shown.',
};
const T = (k, ...a) => { const v = (LANG === 'zh' ? ZH : EN)[k]; return typeof v === 'function' ? v(...a) : v; };
if (LANG === 'zh') {
  document.documentElement.lang = 'zh';
  for (const el of document.querySelectorAll('[data-t]')) { const v = ZH[el.dataset.t]; if (typeof v === 'string') el.textContent = v; }
}
const decode = (b64, Ty) => { const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Ty(u.buffer); };
const say = (msg) => { $('loadmsg').textContent = msg; };

// ------------------------------------------------------------------ physics
say(T('loadEngine'));
const [mj, J, mjb] = await Promise.all([
  loadMujoco(),
  fetch('data/scene.json').then(r => r.json()),
  fetch('data/phys.mjb').then(r => { if (!r.ok) throw r.status; return r.arrayBuffer(); })
    .catch(() => fetch('data/phys.b64.txt').then(r => r.text()).then(t => decode(t.trim(), Uint8Array).buffer)),   // hosts that serve no binary
]);
say(T('loadModel'));
const vfs = new mj.MjVFS();
vfs.addBuffer('phys.mjb', new Uint8Array(mjb));
const m = mj.MjModel.from_binary_path('phys.mjb', vfs);
const d = new mj.MjData(m);
const NB = m.nbody;
const A = J.act, CAR = J.bodies.findIndex(b => b.name === 'car');
const JAW_L = J.bodies.findIndex(b => b.name === 'jaw_L'), JAW_R = J.bodies.findIndex(b => b.name === 'jaw_R');
const CUBES = J.cubes, CUBE_SET = new Set(CUBES);
const CAR_DOF = m.jnt_dofadr[m.body_jntadr[CAR]];                       // live view
const DEG = Math.PI / 180;

function reset() {
  mj.mj_resetData(m, d);
  d.qpos.set(J.qpos0); d.ctrl.set(J.ctrl0);
  mj.mj_forward(m, d);
  drive.reset(); cmd.vx = cmd.vy = cmd.wz = 0; pending.length = 0; trail.length = 0;
  nextCtrl = 0; trailT = 0;                            // the clock went back to 0: restart the 200 Hz drive loop with it
  if (typeof lastPose !== 'undefined') { lastPose = 'travel'; jawsShut = false; document.querySelectorAll('[data-pose],[data-jaw]').forEach(b => b.classList.remove('active')); }
  if (booted) placeView(true);
  servo = { ...J.servo_travel_deg };
}

// ---- wheel drive: port of tools/sim/mujoco3d/r6sim/drive.py (mecanum inverse, per-wheel PI, DC motor)
const DR = J.drive, TWO_PI = 2 * Math.PI;
const K = (DR.track + DR.wheelbase) / 2, R = DR.radius;
const MAX_MPS = DR.max_rps * TWO_PI * R;                  // 0.589 m/s at 100 %
function inverse(vx, vy, wz) {
  const lin = [vx - vy - K * wz, vx + vy + K * wz, vx + vy - K * wz, vx - vy + K * wz];
  return lin.map(v => v / (TWO_PI * R));
}
class WheelPI {
  constructor() { this.reset(); }
  reset() { this.i = 0; this.lastSign = 0; this.waitUntil = -1; this.released = false; }
  step(target, measured, t, dt) {
    target = Math.max(-DR.max_rps, Math.min(DR.max_rps, target));
    const sign = Math.sign(target);
    if (sign === 0) { this.i = 0; return 0; }
    if (this.lastSign && sign !== this.lastSign && !(measured * sign > .1)) {
      if (this.waitUntil < 0) this.waitUntil = t + .25 + .10;
      if (t < this.waitUntil) return 0;
    }
    this.waitUntil = -1; this.lastSign = sign;
    const over = (measured - target) * sign;
    if (this.released) { if (over < .1) this.released = false; } else if (over > .2) this.released = true;
    if (this.released) return 0;
    const err = target - measured;
    this.i = Math.max(-1, Math.min(1, this.i + DR.ki * err * dt));
    return Math.max(-1, Math.min(1, target / DR.free_rps_per_duty + DR.kp * err + this.i));
  }
}
const motor = (() => {
  const j = (DR.mass_chassis + .35) / 4 * R * R + 4e-5;
  const w0 = DR.free_rps_per_duty * TWO_PI, stall = DR.stall_nm * DR.free_rps_per_duty / DR.datasheet_free_rps;
  return (duty, omega) => duty === 0 ? 0 : stall * (duty - omega / w0);
})();
const drive = {
  pis: [0, 1, 2, 3].map(() => new WheelPI()), target: [0, 0, 0, 0], duty: [0, 0, 0, 0], torque: [0, 0, 0, 0],
  reset() { this.pis.forEach(p => p.reset()); this.target = [0, 0, 0, 0]; this.duty = [0, 0, 0, 0]; this.torque = [0, 0, 0, 0]; },
  command(vx, vy, wz) {
    let w = inverse(vx, vy, wz); const top = Math.max(...w.map(Math.abs));
    if (top > DR.max_rps) w = w.map(v => v * DR.max_rps / top);      // keep the direction when a wheel would saturate
    this.target = w;
  },
  update(t, dt) {
    const qv = d.qvel;
    for (let k = 0; k < 4; k++) {
      const om = qv[J.wheel_dof[k]];
      this.duty[k] = this.pis[k].step(this.target[k], om / TWO_PI, t, dt);
      this.torque[k] = motor(this.duty[k], om);
    }
  },
};
const MOTORS = [A.m_FL, A.m_FR, A.m_RL, A.m_RR];
const CTRL_DT = .005, STEP = m.opt.timestep;
let nextCtrl = 0, booted = false;
function physicsStep() {
  if (d.time >= nextCtrl - 1e-9) {
    drive.command(cmd.vx, cmd.vy, cmd.wz);
    drive.update(d.time, CTRL_DT); nextCtrl = d.time + CTRL_DT;
  }
  const c = d.ctrl;
  for (let k = 0; k < 4; k++) c[MOTORS[k]] = drive.torque[k];
  c[A.pitch] = servo.pitch * DEG; c[A.jaw_L] = servo.jaw_L * DEG; c[A.jaw_R] = servo.jaw_R * DEG;
  mj.mj_step(m, d);
}

// ---- servos: poses from the car's own pulses (exported with the model)
let servo = { ...J.servo_travel_deg };
const pending = [];                                       // [time, field, deg]: stow closes the jaws before lifting
function setPose(name) {
  const p = J.poses[name], now = d.time;
  pending.length = 0;
  if (name === 'stow') {
    servo.jaw_L = p.jaw_L; servo.jaw_R = p.jaw_R; pending.push([now + .5, 'pitch', p.pitch]);
  } else if (lastPose === 'stow' && p.jaw_L !== undefined) {
    servo.pitch = p.pitch; pending.push([now + .5, 'jaw_L', p.jaw_L], [now + .5, 'jaw_R', p.jaw_R]);
  } else Object.assign(servo, p);
  lastPose = name;
  document.querySelectorAll('[data-pose]').forEach(b => b.classList.toggle('active', b.dataset.pose === name));
}
let lastPose = 'travel';
function setJaws(name) {
  if (lastPose === 'stow') return;                      // jaws stay shut while the gripper is tucked in (as on the car)
  Object.assign(servo, J.poses[name]); jawsShut = name === 'close';
  document.querySelectorAll('[data-jaw]').forEach(b => b.classList.toggle('active', b.dataset.jaw === name));
}
let jawsShut = false;

// ------------------------------------------------------------------ drawing
const view = $('view');
let renderer;
try { renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); }
catch (e) { say(T('noGL')); throw e; }
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.domElement.className = 'gl';
view.prepend(renderer.domElement);

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);
const scene = new THREE.Scene();
const SKY = THEME === 'light' ? 0xdfe5ef : 0x0b1426;
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 7, 16);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.add(new THREE.HemisphereLight(0xf2efe8, 0x4a4038, 0.55));
const sun = new THREE.DirectionalLight(0xfff6ea, 2.2);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.004;
sun.position.set(3.0, 0.0, 3.2); sun.target.position.set(1.8, 0.72, 0);
Object.assign(sun.shadow.camera, { left: -2.4, right: 2.4, top: 2.4, bottom: -2.4, near: 0.5, far: 8 });
scene.add(sun, sun.target);

const camera = new THREE.PerspectiveCamera(42, 1, 0.01, 60);
camera.up.set(0, 0, 1);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.12;
controls.maxPolarAngle = Math.PI * 0.495; controls.minDistance = 0.15; controls.maxDistance = 9;

say(T('loadTex'));
const loader = new THREE.TextureLoader(), texCache = {};
function planarUV(geo, scale) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (az >= ax && az >= ay) { u = p.getX(i); v = p.getY(i); } else if (ax >= ay) { u = p.getY(i); v = p.getZ(i); } else { u = p.getX(i); v = p.getZ(i); }
    uv[2 * i] = u * scale; uv[2 * i + 1] = v * scale;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
const METAL = { standoff: 0.9, motor_can: 0.85, alu: 0.8 };
function material(g) {
  const [r, gg, b, a] = g.rgba;
  const opt = { color: new THREE.Color().setRGB(r, gg, b, THREE.SRGBColorSpace), roughness: 0.9 - 0.6 * Math.min(1, g.spec),
                metalness: METAL[g.mat] || 0, transparent: a < 1, opacity: a, side: a < 1 ? THREE.DoubleSide : THREE.FrontSide, envMapIntensity: 0.7 };
  if (g.mat === 'basket' || a < 1) { opt.roughness = 0.08; opt.envMapIntensity = 1.2; }
  if (g.emis > 0.05) { opt.emissive = opt.color.clone(); opt.emissiveIntensity = g.emis; }
  if (g.tex) {
    const key = g.tex.file + g.tex.repeat;
    if (!texCache[key]) {
      const t = loader.load('tex/' + g.tex.file); t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = renderer.capabilities.getMaxAnisotropy();
      if (g.type === 'plane') t.repeat.set(g.tex.repeat[0], g.tex.repeat[1]);
      texCache[key] = t;
    }
    opt.map = texCache[key]; opt.roughness = 0.92;
    opt.color.multiplyScalar(g.tex.file === 'lab_floor.png' ? 0.35 : g.tex.file === 'field_floor.png' ? 0.74 : 0.85);
  }
  return new THREE.MeshStandardMaterial(opt);
}
const meshGeo = {};
function geometry(g) {
  const s = g.size;
  switch (g.type) {
    case 'plane': return new THREE.PlaneGeometry(2 * (s[0] || 20), 2 * (s[1] || 20));
    case 'box': { const geo = new THREE.BoxGeometry(2 * s[0], 2 * s[1], 2 * s[2]); if (g.tex) planarUV(geo, 2.5); return geo; }
    case 'sphere': return new THREE.SphereGeometry(s[0], 24, 16);
    case 'ellipsoid': { const geo = new THREE.SphereGeometry(1, 24, 16); geo.scale(s[0], s[1], s[2]); return geo; }
    case 'cylinder': { const geo = new THREE.CylinderGeometry(s[0], s[0], 2 * s[1], 48); geo.rotateX(Math.PI / 2); return geo; }
    case 'capsule': { const geo = new THREE.CapsuleGeometry(s[0], 2 * s[1], 8, 16); geo.rotateX(Math.PI / 2); return geo; }
    case 'mesh': {
      const key = g.mesh + (g.tex ? 't' : '');
      if (!meshGeo[key]) {
        const mm = J.meshes[g.mesh], geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(decode(mm.vert, Float32Array), 3));
        geo.setIndex(new THREE.BufferAttribute(decode(mm.face, Uint32Array), 1));
        const flat = geo.toNonIndexed(); flat.computeVertexNormals();
        if (g.tex) planarUV(flat, 2.5);
        meshGeo[key] = flat;
      }
      return meshGeo[key];
    }
  }
}
const carBodies = new Set(J.car_bodies);
const bodies = J.bodies.map(() => { const o = new THREE.Group(); scene.add(o); return o; });
for (const g of J.geoms) {
  const mesh = new THREE.Mesh(geometry(g), material(g));
  mesh.position.fromArray(g.pos);
  mesh.quaternion.set(g.quat[1], g.quat[2], g.quat[3], g.quat[0]);
  mesh.castShadow = g.shadow && g.rgba[3] > 0.9; mesh.receiveShadow = true;
  if (carBodies.has(g.body)) mesh.layers.set(1);         // the car's own parts: hidden from its gripper camera
  bodies[g.body].add(mesh);
}
camera.layers.enable(1);

// ToF beams
const beamGeo = new THREE.BufferGeometry();
beamGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6 * 2 * 3), 3));
beamGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(6 * 2 * 3), 3));
const beams = new THREE.LineSegments(beamGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9 }));
beams.layers.set(1); scene.add(beams);

// trail on the floor
const trail = [];
const trailGeo = new THREE.BufferGeometry(); trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 2000), 3));
const trailLine = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: 0xff6b5a, transparent: true, opacity: 0.8 }));
trailLine.layers.set(1); scene.add(trailLine);

// gripper camera: its own renderer and canvas, the model's fitted camera pose
const CAM = J.cameras.grip_cam_fit || J.cameras.grip_cam;
const camR = new THREE.WebGLRenderer({ canvas: $('gripcam'), antialias: true });
camR.outputColorSpace = THREE.SRGBColorSpace; camR.toneMapping = THREE.ACESFilmicToneMapping; camR.toneMappingExposure = 1.15;
camR.setPixelRatio(1); camR.setSize(480, 480, false);
const gcam = new THREE.PerspectiveCamera(CAM.fovy, 1, 0.01, 20);
gcam.layers.set(0);
const camLocal = new THREE.Matrix4().compose(new THREE.Vector3().fromArray(CAM.pos),
  new THREE.Quaternion(CAM.quat[1], CAM.quat[2], CAM.quat[3], CAM.quat[0]), new THREE.Vector3(1, 1, 1));

// ------------------------------------------------------------------ sensors
const gid = new Int32Array(1);
const GROUP0 = [1, 0, 0, 0, 0, 0];                       // the field, its fixtures and the cubes (not the car)
const TOF_MAX = J.tof.max_range, HALF = J.tofHalfFov;
const tof = new Array(6).fill(null);
function readTof() {
  const sp = d.site_xpos, sm = d.site_xmat, pos = beamGeo.attributes.position, col = beamGeo.attributes.color, c = new THREE.Color();
  for (let s = 0; s < 6; s++) {
    const p = [sp[3 * s], sp[3 * s + 1], sp[3 * s + 2]];
    const ax = [sm[9 * s], sm[9 * s + 3], sm[9 * s + 6]], az = [sm[9 * s + 2], sm[9 * s + 5], sm[9 * s + 8]];
    let best = Infinity;
    for (const a of [-HALF * .8, -HALF * .4, 0, HALF * .4, HALF * .8]) {   // a few rays across the cone, nearest wins
      const ca = Math.cos(a), sa = Math.sin(a);
      // rotate the beam axis about the sensor's z axis
      const cr = [az[1] * ax[2] - az[2] * ax[1], az[2] * ax[0] - az[0] * ax[2], az[0] * ax[1] - az[1] * ax[0]];
      const dir = [ax[0] * ca + cr[0] * sa, ax[1] * ca + cr[1] * sa, ax[2] * ca + cr[2] * sa];
      const r = mj.mj_ray(m, d, p, dir, GROUP0, true, -1, gid, null);
      if (r >= 0 && r < best) best = r;
    }
    const v = best <= TOF_MAX ? best : null;
    tof[s] = v;
    const L = v ?? TOF_MAX;
    pos.setXYZ(2 * s, p[0], p[1], p[2]); pos.setXYZ(2 * s + 1, p[0] + ax[0] * L, p[1] + ax[1] * L, p[2] + ax[2] * L);
    c.set(tofColor(v)); col.setXYZ(2 * s, c.r, c.g, c.b); col.setXYZ(2 * s + 1, c.r, c.g, c.b);
  }
  pos.needsUpdate = col.needsUpdate = true;
}
const tofColor = (v) => v == null ? '#5b6a86' : v < .15 ? '#ff5a4a' : v < .30 ? '#ffb547' : '#4fd18b';

// cubes between the jaws: contacts with both jaws
function heldCubes() {
  const touch = new Map();
  for (let i = 0; i < d.ncon; i++) {
    const c = d.contact.get(i);
    const gb = m.geom_bodyid, b1 = gb[c.geom1], b2 = gb[c.geom2]; c.delete();
    for (const [a, b] of [[b1, b2], [b2, b1]]) {
      if (CUBE_SET.has(a) && (b === JAW_L || b === JAW_R)) {
        const s = touch.get(a) || new Set(); s.add(b); touch.set(a, s);
      }
    }
  }
  return [...touch].filter(([, s]) => s.size === 2).map(([a]) => a);
}

// ------------------------------------------------------------------ panels
const tofNames = LANG === 'zh' ? ['前左', '前右', '左前', '左后', '右前', '右后'] : ['front L', 'front R', 'left F', 'left R', 'right F', 'right R'];
$('tofbars').innerHTML = tofNames.map((n, i) => `<span>${n}</span><span class="bar"><i id="tb${i}"></i></span><span class="v" id="tv${i}">—</span>`).join('');
function drawTofBars() {
  for (let i = 0; i < 6; i++) {
    const v = tof[i], el = $('tb' + i);
    el.style.width = v == null ? '0' : `${Math.max(3, 100 * (1 - v / TOF_MAX))}%`;
    el.style.background = tofColor(v);
    $('tv' + i).textContent = v == null ? '—' : `${Math.round(v * 1000)} mm`;
  }
}

// static footprints for the map, from the model itself (walls, ramp, baskets, pails, beacon)
const F = J.field;
const statics = [];
d.qpos.set(J.qpos0); mj.mj_forward(m, d);
{
  const gb = m.geom_bodyid, gt = m.geom_type, gs = m.geom_size, gx = d.geom_xpos, gm = d.geom_xmat, gg = m.geom_group, mat = m.geom_matid, mr = m.mat_rgba, gr = m.geom_rgba;
  for (let g = 0; g < m.ngeom; g++) {
    if (gb[g] !== 0 || gg[g] !== 0) continue;
    const type = gt[g]; if (type !== 6 && type !== 5) continue;   // boxes and cylinders
    const top = gx[3 * g + 2] + (type === 6 ? Math.abs(gm[9 * g + 8]) * gs[3 * g + 2] + Math.abs(gm[9 * g + 6]) * gs[3 * g] + Math.abs(gm[9 * g + 7]) * gs[3 * g + 1] : gs[3 * g + 1]);
    if (top < .01) continue;
    const mi = mat[g], rgba = mi >= 0 ? [mr[4 * mi], mr[4 * mi + 1], mr[4 * mi + 2], mr[4 * mi + 3]] : [gr[4 * g], gr[4 * g + 1], gr[4 * g + 2], gr[4 * g + 3]];
    if (rgba[3] < .05) continue;
    statics.push(type === 5 ? { c: [gx[3 * g], gx[3 * g + 1]], r: gs[3 * g], rgba, top }
      : { c: [gx[3 * g], gx[3 * g + 1]], ax: [gm[9 * g], gm[9 * g + 3]], ay: [gm[9 * g + 1], gm[9 * g + 4]], h: [gs[3 * g], gs[3 * g + 1]], rgba, top });
  }
  statics.sort((a, b) => a.top - b.top);
}
const CUBE_HALF = (J.geoms.find(g => CUBE_SET.has(g.body)) || { size: [.025] }).size[0];
function drawMap() {
  const c = $('minimap'), g = c.getContext('2d'), W = c.width, H = c.height, pad = 10;
  const k = Math.min((W - 2 * pad) / F.length, (H - 2 * pad) / F.width), ox = (W - F.length * k) / 2, oy = (H + F.width * k) / 2;
  const P = (x, y) => [ox + x * k, oy - y * k];
  g.clearRect(0, 0, W, H);
  g.fillStyle = '#0e1b33'; g.fillRect(...P(0, F.width), F.length * k, F.width * k);
  const rp = F.ramp;
  g.fillStyle = '#1d2c4c'; g.fillRect(...P(rp.x0, F.width), (rp.x3 - rp.x0) * k, (F.width - rp.inner_y) * k);
  g.fillStyle = '#26385f'; g.fillRect(...P(rp.x1, F.width), (rp.x2 - rp.x1) * k, (F.width - rp.inner_y) * k);
  for (const s of statics) {
    const [r, gg, b] = s.rgba.map(v => Math.round(Math.pow(v, 1 / 2.2) * 255));
    g.fillStyle = r > 225 && gg > 225 && b > 225 && s.top > .1 ? '#33476f' : `rgb(${r},${gg},${b})`;   // the plywood deck: keep it quiet
    if (s.r !== undefined) { const [x, y] = P(...s.c); g.beginPath(); g.arc(x, y, s.r * k, 0, TWO_PI); g.fill(); continue; }
    const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([u, v]) => P(s.c[0] + s.ax[0] * s.h[0] * u + s.ay[0] * s.h[1] * v, s.c[1] + s.ax[1] * s.h[0] * u + s.ay[1] * s.h[1] * v));
    g.beginPath(); corners.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fill();
  }
  // trail
  if (trail.length > 1) {
    g.strokeStyle = '#ff6b5acc'; g.lineWidth = 2; g.beginPath();
    trail.forEach(([x, y], i) => { const [px, py] = P(x, y); i ? g.lineTo(px, py) : g.moveTo(px, py); }); g.stroke();
  }
  // cubes
  const xp = d.xpos, xq = d.xquat;
  for (const b of CUBES) {
    const [x, y] = P(xp[3 * b], xp[3 * b + 1]); const yaw = quatYaw(xq, b);
    g.save(); g.translate(x, y); g.rotate(-yaw); g.fillStyle = held.includes(b) ? '#ffb547' : '#e9eef7';
    g.fillRect(-CUBE_HALF * k, -CUBE_HALF * k, 2 * CUBE_HALF * k, 2 * CUBE_HALF * k); g.restore();
  }
  // car
  const [cx, cy] = P(xp[3 * CAR], xp[3 * CAR + 1]), yaw = quatYaw(xq, CAR), h = J.hull;
  g.save(); g.translate(cx, cy); g.rotate(-yaw);
  g.fillStyle = '#990000'; g.strokeStyle = '#fff'; g.lineWidth = 1.5;
  g.beginPath(); g.roundRect(h.rear * k, -h.half * k, (h.front - h.rear) * k, 2 * h.half * k, 3); g.fill(); g.stroke();
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo((h.front + .04) * k, 0); g.lineTo((h.front - .01) * k, -.035 * k); g.lineTo((h.front - .01) * k, .035 * k); g.fill();
  g.restore();
}
const quatYaw = (q, b) => { const w = q[4 * b], x = q[4 * b + 1], y = q[4 * b + 2], z = q[4 * b + 3]; return Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)); };

// gripper camera frame and its boxes
const v3 = new THREE.Vector3(), bodyM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion();
function placeGripCam() {
  const b = CAM.body, xp = d.xpos, xq = d.xquat;
  bodyM.compose(v3.set(xp[3 * b], xp[3 * b + 1], xp[3 * b + 2]), tmpQ.set(xq[4 * b + 1], xq[4 * b + 2], xq[4 * b + 3], xq[4 * b]), new THREE.Vector3(1, 1, 1));
  bodyM.multiply(camLocal);
  bodyM.decompose(gcam.position, gcam.quaternion, v3.clone());
  gcam.updateMatrixWorld(true);
}
function drawCamOverlay() {
  const c = $('gripov'), g = c.getContext('2d'), W = c.width;
  g.clearRect(0, 0, W, W);
  const seen = [];
  const camPos = gcam.position;
  for (const b of CUBES) {
    const xp = d.xpos, ctr = new THREE.Vector3(xp[3 * b], xp[3 * b + 1], xp[3 * b + 2]);
    const dist = ctr.distanceTo(camPos);
    if (dist > 1.6) continue;
    const ndc = ctr.clone().project(gcam);
    if (ndc.z > 1 || Math.abs(ndc.x) > 1.2 || Math.abs(ndc.y) > 1.2) continue;
    const isHeld = held.includes(b);
    if (!isHeld) {                                      // hidden behind something? (cast from the lens to the cube)
      const dir = ctr.clone().sub(camPos).normalize();
      const r = mj.mj_ray(m, d, [camPos.x, camPos.y, camPos.z], [dir.x, dir.y, dir.z], GROUP0, true, -1, gid, null);
      if (r >= 0 && r < dist - CUBE_HALF * 1.8) continue;
    }
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    const q = d.xquat, qq = new THREE.Quaternion(q[4 * b + 1], q[4 * b + 2], q[4 * b + 3], q[4 * b]);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const p = new THREE.Vector3(sx, sy, sz).multiplyScalar(CUBE_HALF).applyQuaternion(qq).add(ctr).project(gcam);
      const px = (p.x + 1) / 2 * W, py = (1 - p.y) / 2 * W;
      x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py);
    }
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W, x1); y1 = Math.min(W, y1);
    if (x1 - x0 < 4 || y1 - y0 < 4) continue;
    seen.push(b);
    const col = isHeld ? '#ffb547' : '#4fd18b';
    g.strokeStyle = col; g.lineWidth = 4; g.strokeRect(x0, y0, x1 - x0, y1 - y0);
    const text = isHeld ? T('held') : `${T('cube')} ${dist.toFixed(2)} m`;
    g.font = '600 22px ui-monospace, Menlo, monospace';
    const tw = g.measureText(text).width + 12, ty = y0 > 34 ? y0 - 30 : y1 + 4;
    g.fillStyle = col; g.fillRect(x0 - 2, ty, tw, 28); g.fillStyle = '#08101f'; g.fillText(text, x0 + 4, ty + 21);
  }
  // jaw check, as the car does once the jaws are shut
  let cap = seen.length ? T('seen', seen.length) : T('none');
  if (jawsShut && lastPose !== 'stow') {
    const ok = held.length > 0;
    cap = `${T('jawcheck')}: ${ok ? T('held') : T('empty')}`;
    g.fillStyle = ok ? '#ffb547' : '#ff5a4a'; g.font = '600 22px system-ui, sans-serif';
    const tw = g.measureText(cap).width + 20;
    g.beginPath(); g.roundRect(W / 2 - tw / 2, W - 44, tw, 32, 16); g.fill();
    g.fillStyle = '#08101f'; g.textAlign = 'center'; g.fillText(cap, W / 2, W - 21); g.textAlign = 'left';
  }
  $('camcap').textContent = cap;
}

// ------------------------------------------------------------------ input
const cmd = { vx: 0, vy: 0, wz: 0 };
const keys = new Set();
const stick = { x: 0, y: 0 }, turn = { l: 0, r: 0 };
let speedPct = 50;
$('speed').addEventListener('input', e => { speedPct = +e.target.value; $('speedv').textContent = speedPct + '%'; });
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  keys.add(k); if (e.shiftKey) keys.add('shift');
  const act = { '1': () => setPose('travel'), '2': () => setPose('pick'), '3': () => setPose('carry'), '4': () => setPose('stow'),
                j: () => setJaws('open'), k: () => setJaws('close'), r: reset }[k];
  if (act && !e.repeat) act();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
});
addEventListener('keyup', e => { keys.delete(e.key.toLowerCase()); if (!e.shiftKey) keys.delete('shift'); });
addEventListener('blur', () => keys.clear());
function updateCmd() {
  const has = (...ks) => ks.some(k => keys.has(k)) ? 1 : 0;
  let fx = has('w', 'arrowup') - has('s', 'arrowdown'), fy = has('a', 'arrowleft') - has('d', 'arrowright'), fw = has('q') - has('e');
  fx += -stick.y; fy += -stick.x; fw += turn.l - turn.r;
  const pct = keys.has('shift') ? 80 : speedPct;
  const v = MAX_MPS * pct / 100;
  const n = Math.hypot(fx, fy); if (n > 1) { fx /= n; fy /= n; }
  cmd.vx = fx * v; cmd.vy = fy * v; cmd.wz = Math.max(-1, Math.min(1, fw)) * (MAX_MPS / K) * Math.min(.6, pct / 100);
}
// touch joystick
{
  const el = $('stick'), knob = $('knob'); let id = null;
  const move = (e) => {
    const r = el.getBoundingClientRect(), R0 = r.width / 2;
    let x = (e.clientX - r.left - R0) / R0, y = (e.clientY - r.top - R0) / R0; const n = Math.hypot(x, y); if (n > 1) { x /= n; y /= n; }
    stick.x = x; stick.y = y; knob.style.transform = `translate(${x * R0 * .6}px, ${y * R0 * .6}px)`;
  };
  el.addEventListener('pointerdown', e => { id = e.pointerId; el.setPointerCapture(id); move(e); });
  el.addEventListener('pointermove', e => { if (e.pointerId === id) move(e); });
  const up = e => { if (e.pointerId !== id) return; id = null; stick.x = stick.y = 0; knob.style.transform = ''; };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
}
for (const [btn, key] of [['turnL', 'l'], ['turnR', 'r']]) {
  const el = $(btn);
  el.addEventListener('pointerdown', e => { turn[key] = 1; el.setPointerCapture(e.pointerId); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, () => { turn[key] = 0; });
}
document.querySelectorAll('[data-pose]').forEach(b => b.addEventListener('click', () => setPose(b.dataset.pose)));
document.querySelectorAll('[data-jaw]').forEach(b => b.addEventListener('click', () => setJaws(b.dataset.jaw)));
$('resetBtn').addEventListener('click', reset);
$('helpBtn').addEventListener('click', () => { $('help').hidden = false; });
$('helpClose').addEventListener('click', () => { $('help').hidden = true; });
let camMode = 'follow';
document.querySelectorAll('[data-cam]').forEach(b => b.addEventListener('click', () => {
  camMode = b.dataset.cam; document.querySelectorAll('[data-cam]').forEach(x => x.classList.toggle('on', x === b)); placeView(true);
}));

// ------------------------------------------------------------------ views
const lastCar = new THREE.Vector3();
function carPos() { return new THREE.Vector3(d.xpos[3 * CAR], d.xpos[3 * CAR + 1], d.xpos[3 * CAR + 2]); }
// the part of the window the side panel and the controls leave free, in px
function freeArea() {
  const W = view.clientWidth, H = view.clientHeight, side = $('side').getBoundingClientRect(), ctl = $('pad').getBoundingClientRect(), top = $('top').getBoundingClientRect();
  if (W > 760) return { x0: 0, x1: side.left - 8, y0: top.bottom, y1: H, W, H };
  return { x0: 0, x1: W, y0: side.bottom + 4, y1: ctl.top - 4, W, H };
}
function placeView(jump) {
  const p = carPos(), yaw = quatYaw(d.xquat, CAR);
  camera.clearViewOffset(); camera.near = .01; camera.up.set(0, 0, 1); controls.enabled = true;
  if (camMode === 'top') {
    // the whole field straight from above, fitted into the free part of the window; the long side along the longer edge
    const a = freeArea(), w = a.x1 - a.x0, h = a.y1 - a.y0, portrait = h > w * 1.1;
    const L = F.length + .25, Wd = F.width + .25, along = portrait ? h : w, across = portrait ? w : h;
    const ppm = Math.min(along / L, across / Wd), tanH = Math.tan(camera.fov * Math.PI / 360);
    const D = a.H / (2 * ppm * tanH);
    controls.enabled = false;
    camera.up.set(portrait ? -1 : 0, portrait ? 0 : 1, 0);
    camera.position.set(F.length / 2, F.width / 2, D); camera.near = Math.max(.01, D - .6);   // clip the lab's tall stands
    camera.lookAt(F.length / 2, F.width / 2, 0);
    camera.setViewOffset(a.W, a.H, (a.W - (a.x0 + a.x1)) / 2, (a.H - (a.y0 + a.y1)) / 2, a.W, a.H);
    camera.updateProjectionMatrix();
  } else if (jump) {
    camera.updateProjectionMatrix();
    controls.enableRotate = true;
    if (camMode === 'follow') {          // behind and above the car, far enough to see the field ahead
      const far = camera.aspect < 1 ? 1.5 : 1; controls.target.set(p.x + .35 * Math.cos(yaw), p.y + .35 * Math.sin(yaw), 0);
      camera.position.set(p.x - 1.0 * far * Math.cos(yaw), p.y - 1.0 * far * Math.sin(yaw), 1.05 * far);
    } else { controls.target.set(F.length / 2, F.width / 2, 0); camera.position.set(F.length / 2 - .2, -1.7, 2.1); }
  }
  lastCar.copy(p);
}
function followCar() {
  if (camMode !== 'follow') return;
  const p = carPos(), dlt = p.clone().sub(lastCar);
  camera.position.add(dlt); controls.target.add(dlt); lastCar.copy(p);
}
function resize() {
  const w = view.clientWidth, h = view.clientHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  if (booted && camMode === 'top') placeView(true);
}
addEventListener('resize', resize); resize();

// ------------------------------------------------------------------ main loop
let held = [], last = performance.now(), slow = 1, frame = 0, lastPanel = 0, trailT = 0;
reset(); placeView(true); booted = true;
const statsEl = $('stats');
function tick(now) {
  requestAnimationFrame(tick);
  const want = Math.min(.05, (now - last) / 1000); last = now;
  updateCmd();
  for (const p of pending.slice()) if (d.time >= p[0]) { servo[p[1]] = p[2]; pending.splice(pending.indexOf(p), 1); }
  const t0 = performance.now(), n = Math.round(want / STEP);
  let k = 0;
  for (; k < n; k++) { physicsStep(); if ((k & 7) === 7 && performance.now() - t0 > 14) { k++; break; } }
  slow = .9 * slow + .1 * (n ? k / n : 1);
  // bodies
  const xp = d.xpos, xq = d.xquat;
  for (let i = 0; i < NB; i++) { bodies[i].position.set(xp[3 * i], xp[3 * i + 1], xp[3 * i + 2]); bodies[i].quaternion.set(xq[4 * i + 1], xq[4 * i + 2], xq[4 * i + 3], xq[4 * i]); }
  if (d.time - trailT > .1) {
    trailT = d.time; trail.push([xp[3 * CAR], xp[3 * CAR + 1]]); if (trail.length > 2000) trail.shift();
    const tp = trailGeo.attributes.position; trail.forEach(([x, y], i) => tp.setXYZ(i, x, y, .003)); tp.needsUpdate = true; trailGeo.setDrawRange(0, trail.length);
  }
  readTof();
  followCar(); if (controls.enabled) controls.update();
  renderer.render(scene, camera);
  frame++;
  if (now - lastPanel > 66) {                           // panels at about 15 Hz
    lastPanel = now;
    held = heldCubes();
    placeGripCam(); camR.render(scene, gcam); drawCamOverlay();
    drawTofBars(); drawMap();
    const xp = d.xpos, xq = d.xquat;   // fresh views: the wasm heap may have grown since the top of the frame
    const vx = d.qvel[CAR_DOF], vy = d.qvel[CAR_DOF + 1], spd = Math.hypot(vx, vy), yaw = quatYaw(xq, CAR) / DEG;
    statsEl.innerHTML = `<div><small>${T('t')}</small>${d.time.toFixed(1)} s</div><div><small>${T('v')}</small>${spd.toFixed(2)} m/s</div>`
      + `<div><small>${T('yaw')}</small>${yaw.toFixed(0)}°</div><div><small>${T('pos')}</small>${xp[3 * CAR].toFixed(2)}, ${xp[3 * CAR + 1].toFixed(2)}</div>`
      + `<div><small>${T('rt')}</small>${slow > .97 ? '×1.0' : T('slow', slow.toFixed(2))}</div><div><small>${T('jaws')}</small>${jawsShut ? T('close') : T('open')}</div>`;
  }
}
$('loading').remove();
try {
  if (!localStorage.getItem('r6live-help')) { $('help').hidden = false; localStorage.setItem('r6live-help', '1'); }
} catch (e) { $('help').hidden = false; }                // private mode: show the help each time
window.__r6 = { m, d, mj, cmd, setPose, setJaws, keys, held: () => (held = heldCubes()), servo: () => servo,
  run(s) { for (let k = 0, n = Math.round(s / STEP); k < n; k++) { updateCmd(); for (const p of pending.slice()) if (d.time >= p[0]) { servo[p[1]] = p[2]; pending.splice(pending.indexOf(p), 1); } physicsStep(); } },
  place(x, y, yaw) { const a = 7 * J.cubes.length; d.qpos[a] = x; d.qpos[a + 1] = y; d.qpos[a + 3] = Math.cos(yaw / 2); d.qpos[a + 6] = Math.sin(yaw / 2); d.qvel.fill(0); mj.mj_forward(m, d); trail.length = 0; placeView(true); } };
requestAnimationFrame(tick);
