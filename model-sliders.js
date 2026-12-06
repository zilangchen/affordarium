/* Overview 3D sliders: exploded view, jaws and gripper tilt. orbit.js listens for the three events. */
(() => {
  "use strict";
  const send = (name, value) => document.dispatchEvent(new CustomEvent(name, {detail:value}));
  const ease = u => u*u*(3-2*u);
  // Each slider: event, value from slider, label text, and a looping animation (keyframes of [time, value]).
  const setups = [
    {id:"explode", event:"r6-explode", map:v=>v/100, text:v=>v+"%", period:5000,
      keys:[[0,0],[.4,100],[.6,100],[1,0]]},
    {id:"jaws", event:"r6-jaws", map:v=>.5*v/100, text:v=>v+"%", period:2600,
      keys:[[0,0],[.5,100],[1,0]]},
    // The MG996R tips the gripper, jaws and camera together: -30° reaches the floor, 90° folds it up for driving.
    {id:"tilt", event:"r6-tilt", map:v=>v*Math.PI/180, text:v=>(v>0?"+":"")+v+"°", period:6000,
      keys:[[0,0],[.15,-25],[.35,-25],[.55,30],[.7,90],[.85,90],[1,0]]}
  ];
  for (const s of setups) {
    const slider = document.getElementById("model-"+s.id), play = document.getElementById("model-"+s.id+"-play"),
      out = document.getElementById("model-"+s.id+"-value");
    if (!slider) continue;
    let timer = null;
    const show = v => {
      slider.value = String(v); const t = s.text(v);
      if (out) out.textContent = t; slider.setAttribute("aria-valuetext", t);
      send(s.event, s.map(v));
    };
    const stop = () => { if (timer) { cancelAnimationFrame(timer); timer = null; } play.setAttribute("aria-pressed","false"); };
    slider.addEventListener("input", () => { stop(); show(Number(slider.value)); });
    play.addEventListener("click", () => {
      if (timer) { stop(); return; }
      play.setAttribute("aria-pressed","true");
      const start = performance.now();
      const step = now => {
        const t = ((now-start)/s.period)%1; let v = 0;
        for (let i=1;i<s.keys.length;i++) if (t<=s.keys[i][0]) {
          const [t0,a]=s.keys[i-1], [t1,b]=s.keys[i]; v = Math.round(a+(b-a)*ease((t-t0)/(t1-t0))); break;
        }
        show(v); timer = requestAnimationFrame(step);
      };
      timer = requestAnimationFrame(step);
    });
  }
})();
