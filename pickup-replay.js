(() => {
  "use strict";
  const player = document.getElementById("sim-player");
  const video = document.getElementById("pickup-video");
  const seek = document.getElementById("pickup-seek");
  const play = document.getElementById("pickup-play");
  const notice = document.getElementById("pickup-error");
  const labels = {
    front_L:"Front left", front_R:"Front right", left_F:"Left front",
    left_R:"Left rear", right_F:"Right front", right_R:"Right rear"
  };
  const get = id => document.getElementById(id);

  function report(message) {
    notice.textContent = message;
    notice.hidden = false;
  }
  function showView(view) {
    player.dataset.view = view;
    for (const button of player.querySelectorAll("[data-pickup-view]")) {
      button.setAttribute("aria-pressed", String(button.dataset.pickupView === view));
    }
  }
  for (const button of player.querySelectorAll("[data-pickup-view]")) {
    button.addEventListener("click", () => showView(button.dataset.pickupView));
  }

  async function prepare() {
    const response = await fetch("experiments/mujoco-pickup.json");
    if (!response.ok) throw Error("Missing pickup telemetry");
    const {frames, phases, tofOrder, wheelOrder, fps, duration} = await response.json();
    if (!frames.length || !phases.length || tofOrder.length !== 6 ||
        !tofOrder.every(name => labels[name]) || Math.abs(frames.length / fps - duration) > .002) {
      throw Error("Inconsistent pickup telemetry");
    }
    if (video.readyState < 1) {
      await new Promise((resolve,reject) => {
        if (video.error) { reject(Error("Unreadable pickup film")); return; }
        video.addEventListener("loadedmetadata",resolve,{once:true});
        video.addEventListener("error",reject,{once:true});
      });
    }
    if (Math.abs(video.duration - duration) > 1 / fps || video.videoWidth !== 2 * video.videoHeight) {
      throw Error("The pickup film and telemetry are from different captures");
    }
    const phaseButtons = new Map();
    for (const phase of phases) {
      const index = frames.findIndex(f => f.phase === phase.id);
      if (index < 0) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.title = phase.label;
      button.setAttribute("aria-label", "Jump to " + phase.label);
      button.addEventListener("click", () => seekFrame(index));
      get("pickup-phases").append(button);
      phaseButtons.set(phase.id, button);
    }
    const ranges = tofOrder.map(name => {
      const cell = document.createElement("div"), title = document.createElement("dt");
      const value = document.createElement("dd"), meter = document.createElement("span");
      const fill = document.createElement("i");
      title.textContent = labels[name];
      meter.className = "range-meter"; meter.setAttribute("aria-hidden","true");
      meter.append(fill); cell.append(title,value,meter); get("pickup-ranges").append(cell);
      return {value,fill};
    });
    const wheels = wheelOrder.map(wheel => {
      const row = document.createElement("tr"), name = document.createElement("th");
      const target = document.createElement("td"), actual = document.createElement("td");
      name.scope = "row"; name.textContent = {FL:"Front left",FR:"Front right",RL:"Rear left",RR:"Rear right"}[wheel];
      row.append(name,target,actual); get("pickup-wheels").append(row);
      return {target,actual};
    });
    const last = frames.length - 1;
    const speedScale = Math.max(.1, Math.ceil(Math.max(...frames.map(f => f.speedMps)) * 10) / 10);
    const x = index => 1 + 298 * index / last;
    const y = speed => 52 - 50 * speed / speedScale;
    get("pickup-speed-scale").textContent = "0–" + speedScale.toFixed(1) + " m/s";
    get("pickup-speed-line").setAttribute("d", frames.map((f,i) =>
      (i === 0 ? "M" : "L") + x(i).toFixed(2) + " " + y(f.speedMps).toFixed(2)).join(" "));
    seek.max = last;
    let shown = -1, activePhase, videoCallback;
    const phaseLabel = new Map(phases.map(p => [p.id,p.label]));
    function show(time) {
      const index = Math.max(0, Math.min(last, Math.floor(time * fps + .0001)));
      if (shown === index) return;
      const sample = frames[index];
      shown = index;
      seek.value = index;
      const displayTime = sample.t.toFixed(2);
      get("pickup-clock").textContent = displayTime + " / " + duration.toFixed(2) + " s";
      seek.setAttribute("aria-valuetext", displayTime + " seconds, " + phaseLabel.get(sample.phase));
      if (activePhase !== sample.phase) {
        phaseButtons.get(activePhase)?.removeAttribute("aria-current");
        activePhase = sample.phase;
        phaseButtons.get(activePhase).setAttribute("aria-current", "step");
        get("pickup-phase").textContent = phaseLabel.get(activePhase);
      }
      get("pickup-speed").textContent = sample.speedMps.toFixed(2);
      get("pickup-speed-cursor").setAttribute("x1", x(index));
      get("pickup-speed-cursor").setAttribute("x2", x(index));
      get("pickup-speed-dot").setAttribute("cx", x(index));
      get("pickup-speed-dot").setAttribute("cy", y(sample.speedMps));
      get("pickup-pitch").textContent = Math.round(sample.pitchDeg) + "°";
      get("pickup-jaws").textContent = Math.round(sample.jawLeftDeg) + "° / " + Math.round(sample.jawRightDeg) + "°";
      sample.tofMm.forEach((mm,k) => {
        ranges[k].value.textContent = mm === null ? "—" : String(mm);
        ranges[k].value.title = mm === null ? "No return" : mm + " mm";
        ranges[k].fill.style.transform = "scaleX(" + Math.min(1, Math.max(0,(mm ?? 0) / 1200)) + ")";
      });
      wheels.forEach(({target,actual},k) => {
        target.textContent = sample.command.wheelTargetRps[k].toFixed(2);
        actual.textContent = sample.wheelActualRps[k].toFixed(2);
      });
    }
    function followFrame() {
      if (!video.requestVideoFrameCallback || videoCallback !== undefined || video.paused || video.ended) return;
      videoCallback = video.requestVideoFrameCallback((_, frame) => {
        videoCallback = undefined;
        if (!video.seeking) show(frame.mediaTime);
        followFrame();
      });
    }
    function stopFollowing() {
      if (videoCallback !== undefined) video.cancelVideoFrameCallback(videoCallback);
      videoCallback = undefined;
    }
    function seekFrame(index) {
      // Seeking on a rounded PTS boundary can present the preceding frame.
      video.currentTime = (index + .5) / fps;
      show(index / fps);
    }
    seek.addEventListener("input", () => seekFrame(Number(seek.value)));
    play.addEventListener("click", () => {
      if (!video.paused) { video.pause(); return; }
      if (video.ended) video.currentTime = 0;
      video.play().catch(() => report("Playback could not start. Try Play again or open the video file."));
    });
    video.addEventListener("play", () => { notice.hidden = true; play.textContent = "Pause"; followFrame(); });
    video.addEventListener("pause", () => { stopFollowing(); play.textContent = video.ended ? "Replay" : "Play"; });
    video.addEventListener("ended", () => { stopFollowing(); show(duration); play.textContent = "Replay"; });
    video.addEventListener("seeked", () => { show(video.currentTime); followFrame(); });
    if (!video.requestVideoFrameCallback) video.addEventListener("timeupdate", () => show(video.currentTime));
    show(video.currentTime);
    for (const panel of player.querySelectorAll("[hidden]")) panel.hidden = false;
    video.controls = false;
    if (!video.paused) { play.textContent = "Pause"; followFrame(); }
  }
  prepare().catch(() => report("The paired video is available through its native controls. The telemetry could not be loaded."));
})();
