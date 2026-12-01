(() => {
  "use strict";
  const player = document.getElementById("pilot-player");
  const field = name => player.querySelector("[data-" + name + "]");
  const video = player.querySelector("video");
  const seek = field("seek");
  const play = field("play");
  const error = field("player-error");
  const format = (value, digits = 0) => Number.isFinite(value) ? value.toFixed(digits) : "—";
  const rangeLabel = mm => mm == null ? "No echo" : mm < 0 ? "Below zero" : mm + " mm";
  const motionNames = {pose_wait:"Waiting for pose", scan:"Scanning", drive:"Driving", settle:"Settling",
                       turn:"Turning", tool:"Operating the gripper", idle:"Idle"};

  async function attach() {
    const response = await fetch("experiments/pickup-pilot/telemetry.json");
    if (!response.ok) throw Error("Frame data missing");
    const {frames, fps, exposures, events, tofOrder} = await response.json();
    if (!Number.isFinite(fps) || fps <= 0 || !frames?.length || !exposures?.length || !events?.length) {
      throw Error("Incomplete recorded run");
    }
    if (!video.readyState) {
      if (video.error) throw Error("Film unreadable");
      await new Promise((resolve, reject) => {
        video.addEventListener("loadedmetadata", resolve, {once:true});
        video.addEventListener("error", reject, {once:true});
      });
    }
    if (video.videoWidth !== video.videoHeight * 2 || Math.abs(video.duration * fps - frames.length) > 1) {
      throw Error("Film and frame data do not match");
    }
    const at = time => Math.min(frames.length - 1, Math.max(0, Math.floor(time * fps + .0001)));
    const x = i => 1 + i * 318 / (frames.length - 1);
    const ceiling = Math.max(5, Math.ceil(Math.max(...frames.map(row => row.cubeClearanceMm)) / 5) * 5);
    const floor = Math.min(0, Math.floor(Math.min(...frames.map(row => row.cubeClearanceMm)) / 5) * 5);
    const y = mm => 45 - 43 * (mm - floor) / (ceiling - floor);
    field("line").setAttribute("d",frames.map((row,i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(row.cubeClearanceMm).toFixed(1)).join(" "));
    field("scale").textContent = floor + " to " + ceiling + " mm";
    const names = {front_L:"Front left",front_R:"Front right",left_F:"Left front",left_R:"Left rear",right_F:"Right front",right_R:"Right rear"};
    const ranges = tofOrder.map(key => {
      const group = document.createElement("div"), term = document.createElement("dt"), value = document.createElement("dd");
      term.textContent = names[key]; group.append(term,value); field("ranges").append(group);
      return value;
    });
    let shown = -1;
    function show(time) {
      const i = at(time);
      if (i === shown) return;
      shown = i;
      const row = frames[i], exp = exposures[row.exposure];
      const simTime = row.simT ?? row.t;
      seek.value = i;
      seek.setAttribute("aria-valuetext", format(simTime, 2) + " seconds in the simulation");
      field("clock").textContent = format(i / fps, 2) + " / " + format(video.duration, 2) + " s";
      field("phase").textContent = (motionNames[row.motion] || row.motion || "Settling") + (row.tool ? " · " + row.tool : "");
      field("speed").textContent = format(row.speedMps, 2) + " m/s";
      field("jaw").textContent = format(row.jawLeftDeg) + "°";
      field("pitch").textContent = format(row.pitchDeg) + "°";
      field("clearance").textContent = format(row.cubeClearanceMm, 1) + " mm";
      field("range").textContent = row.tofMm.slice(0,2).map(rangeLabel).join(" / ");
      row.tofMm.forEach((mm,k) => {
        ranges[k].textContent = mm < 0 ? mm + " mm · ignored" : rangeLabel(mm);
      });
      field("cursor").setAttribute("x1",x(i)); field("cursor").setAttribute("x2",x(i));
      field("verdict").textContent = row.held === true ? "Referee · cube held" :
        row.held === false ? "Referee · cube released" : "Awaiting the final grip check";
      field("exposure").textContent = exp ? "Exposure " + (row.exposure + 1) + " · captured at " + format(exp.captureT, 2) + " s. " +
        (Number.isFinite(exp.arrivalT) ? (exp.arrivalT > simTime ? "Scheduled for delivery at " : "Reached the controller at ") + format(exp.arrivalT, 2) + " s." :
        "The controller stopped before delivery.") : "Waiting for the first camera exposure.";
    }
    function goToFrame(i) {
      video.currentTime = (i + .5) / fps;
      show(i / fps);
    }
    seek.max = frames.length - 1;
    seek.addEventListener("input", () => goToFrame(Number(seek.value)));
    for (const event of events) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = event.label;
      button.addEventListener("click", () => {
        video.pause();
        goToFrame(Math.min(frames.length - 1, Math.ceil((event.videoTime ?? event.t) * fps - .0001)));
      });
      player.querySelector(".pilot-events").append(button);
    }
    const modes = player.querySelectorAll("button[data-view]");
    for (const button of modes) button.addEventListener("click", () => {
      player.dataset.view = button.dataset.view;
      for (const other of modes) other.setAttribute("aria-pressed", String(other === button));
    });
    play.addEventListener("click", () => {
      if (!video.paused) return video.pause();
      if (video.ended) video.currentTime = 0;
      video.play().catch(() => { error.hidden = false; error.textContent = "Playback could not start. Try Play again or download the film."; });
    });
    let callback;
    function follow() {
      if (!video.requestVideoFrameCallback || callback != null || video.paused || video.ended) return;
      callback = video.requestVideoFrameCallback((_, frame) => {
        callback = null;
        if (!video.seeking) show(frame.mediaTime);
        follow();
      });
    }
    video.addEventListener("play", () => { play.textContent = "Pause"; error.hidden = true; follow(); });
    video.addEventListener("pause", () => {
      if (callback != null) video.cancelVideoFrameCallback(callback);
      callback = null;
      play.textContent = video.ended ? "Replay" : "Play";
    });
    video.addEventListener("seeked", () => { show(video.currentTime); follow(); });
    video.addEventListener("ended", () => { show(video.duration); play.textContent = "Replay"; });
    if (!video.requestVideoFrameCallback) video.addEventListener("timeupdate", () => show(video.currentTime));
    show(video.currentTime);
    for (const element of player.querySelectorAll(".pilot-views, .pilot-board, .pilot-transport")) element.hidden = false;
    video.controls = false;
    if (!video.paused) { play.textContent = "Pause"; follow(); }
  }
  attach().catch(() => {
    error.textContent = "The synchronized readings could not be loaded. Use the video controls or open the files above.";
    error.hidden = false;
  });
})();
