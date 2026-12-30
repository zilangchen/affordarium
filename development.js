"use strict";

(() => {
  const byId = id => document.getElementById(id);
  const container = document.querySelector(".entries");
  const entries = Array.from(container.querySelectorAll(".entry"));
  const stageLinks = Array.from(document.querySelectorAll(".timeline a"));
  const keys = entries.map(entry => entry.id);
  let current = "december";

  function startJournal() {
    const links = Array.from(document.querySelectorAll(".journal-side a"));
    if (!links.length) return;
    const sections = links.map(link => byId(link.hash.slice(1)));
    let pending = false;
    function mark(id) {
      for (const link of links) {
        if (link.hash === "#" + id) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      }
    }
    function reveal(id) {
      const section = sections.find(item => item.id === id);
      if (!section) return;
      if (section instanceof HTMLDetailsElement) section.open = true;
      mark(id);
    }
    function trackPosition() {
      pending = false;
      const readingLine = Math.min(150, window.innerHeight * .24);
      let reached = sections[0];
      for (const section of sections) {
        if (section.getBoundingClientRect().top > readingLine) break;
        reached = section;
      }
      mark(reached.id);
    }
    for (const link of links) {
      link.addEventListener("click", event => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        const id = link.hash.slice(1);
        if (location.hash !== link.hash) history.pushState(null, "", link.hash);
        reveal(id);
        byId(id).scrollIntoView({block: "start"});
      });
    }
    window.addEventListener("scroll", () => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(trackPosition);
    }, {passive: true});
    window.addEventListener("hashchange", () => reveal(location.hash.slice(1)));
    reveal(location.hash.slice(1));
  }
  startJournal();

  function showStage(key) {
    current = keys.includes(key) ? key : "december";
    const index = keys.indexOf(current);
    for (const entry of entries) {
      const selected = entry.id === current;
      entry.open = selected;
      entry.hidden = !selected;
    }
    for (const link of stageLinks) {
      if (link.hash === "#" + current) link.setAttribute("aria-current", "step");
      else link.removeAttribute("aria-current");
    }
    byId("earlier").disabled = index === 0;
    byId("later").disabled = index === keys.length - 1;
    byId("chapter-position").textContent = (index + 1) + " of " + keys.length;
  }

  function navigate(key, returnToTimeline) {
    if (!keys.includes(key)) return;
    if (location.hash !== "#" + key) history.pushState(null, "", "#" + key);
    showStage(key);
    if (returnToTimeline) {
      const link = stageLinks.find(item => item.hash === "#" + key);
      link.focus({preventScroll: true});
    }
    if (returnToTimeline || window.matchMedia("(max-width: 700px)").matches) {
      byId("timeline").scrollIntoView({block: "start"});
    }
  }

  container.classList.add("enhanced");
  byId("entry-pager").hidden = false;
  showStage(location.hash.slice(1));
  for (const link of stageLinks) {
    link.addEventListener("click", event => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey
          || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      navigate(link.hash.slice(1), false);
    });
  }
  byId("earlier").addEventListener("click", () => navigate(keys[keys.indexOf(current) - 1], true));
  byId("later").addEventListener("click", () => navigate(keys[keys.indexOf(current) + 1], true));
  window.addEventListener("popstate", () => showStage(location.hash.slice(1)));
  window.addEventListener("hashchange", () => {
    const key = location.hash.slice(1);
    if (keys.includes(key)) showStage(key);
  });

  function drawBox(element, xyxy) {
    element.hidden = !xyxy;
    if (!xyxy) return;
    const [left, top, right, bottom] = xyxy;
    // Both the annotation and the predictions refer to the original 240 px square.
    element.style.left = left / 240 * 100 + "%";
    element.style.top = top / 240 * 100 + "%";
    element.style.width = (right - left) / 240 * 100 + "%";
    element.style.height = (bottom - top) / 240 * 100 + "%";
  }

  function startCamera(frames) {
    const frame = frames && frames.find(f => f.id === "2026-11-26-35646");
    const caption = byId("box-caption");
    if (!frame) {
      caption.textContent = "The local frame comparison is unavailable. The original JPEG and raw download remain below.";
      return;
    }
    const control = byId("box-view");
    control.disabled = false;
    control.addEventListener("change", () => {
      const mode = control.value;
      const prediction = frame.predictions[mode];
      drawBox(byId("review-box"), mode === "original" ? null : frame.truth[0]);
      drawBox(byId("model-box"), prediction ? prediction.box : null);
      if (prediction) {
        const day = mode === "old" ? "26 November" : "28 November";
        const edge = prediction.gate ? "The box cleared the image-edge check." : "The right edge reached pixel 240. Distance was withheld.";
        caption.textContent = day + " INT8 · " + prediction.iou.toFixed(3) + " IoU. " + edge;
      } else if (mode === "truth") {
        caption.textContent = "The reviewed right edge is at pixel 237 of 240. The cube lies close to the image boundary.";
      } else {
        caption.textContent = "P16 · 285 mm forward and 50 mm to the car’s left. The cube appears at image right.";
      }
    });
  }

  function startSurvey(vive) {
    const caption = byId("pose-caption");
    if (!vive) {
      caption.textContent = "The local survey file is unavailable. The saved fit and original survey are linked here.";
      return;
    }
    const poses = vive.poses.filter(pose => pose.validation);
    const list = byId("pose-bars");
    const limitCm = vive.tolerances.positionM * 100;
    const worst = poses.reduce((a, b) => a.positionMaxM > b.positionMaxM ? a : b);

    function select(pose, button) {
      for (const other of list.children) other.setAttribute("aria-pressed", String(other === button));
      const station = pose.point === "V" ? "Center" : pose.point;
      caption.textContent = station + " at " + pose.yawDeg + "° · " + pose.samples + " frames. Maximum position error "
        + (pose.positionMaxM * 100).toFixed(2) + " cm. Maximum heading error " + pose.yawMaxDeg.toFixed(2) + "°.";
    }

    for (const pose of poses) {
      const button = document.createElement("button");
      button.type = "button";
      const station = pose.point === "V" ? "Center" : pose.point;
      const errorCm = pose.positionMaxM * 100;
      const label = document.createElement("span");
      label.textContent = station + " " + pose.yawDeg + "°";
      const track = document.createElement("span");
      track.className = "bar-track";
      track.setAttribute("aria-hidden", "true");
      const bar = document.createElement("span");
      bar.className = "bar-fill";
      bar.style.width = Math.min(100, errorCm / limitCm * 100) + "%";
      track.append(bar);
      const number = document.createElement("span");
      number.textContent = errorCm.toFixed(1);
      button.setAttribute("aria-label", station + ", " + pose.yawDeg + " degrees. Maximum position error " + errorCm.toFixed(2) + " centimeters.");
      button.setAttribute("aria-pressed", "false");
      button.append(label, track, number);
      button.addEventListener("click", () => select(pose, button));
      list.append(button);
      if (pose === worst) select(pose, button);
    }
  }

  // The thresholds are the published per-role limits in the 29 November replay.
  // check-field was independent of the three fitted recordings in the field atlas.
  const rangeCases = {
    removed: {
      role: "front_left", seq: 1614, label: "Front left", ceiling: 521, minimum: 437,
      caption: "The front-left sensor still reported a near object after board removal. Its return strength falls below that channel’s minimum."
    },
    rejected: {
      role: "left_front", seq: 958, label: "Left front", ceiling: 492, minimum: 436,
      caption: "The board was present in the 300 mm window. This weak reading is one of the three real near-board observations that the new rule also rejects."
    },
    far: {
      role: "front_left", seq: 1441, label: "Front left", ceiling: 521, minimum: 437,
      caption: "The board was at 600 mm. Its raw range lies beyond the near ceiling, so the revised rule reports the distant surface even with weak return light."
    },
    background: {
      role: "right_rear", seq: 1191, label: "Right rear", ceiling: 458, minimum: 480,
      reading: {raw: 385, mm: 379, signal: 4703},
      caption: "Independent field check, 47.729 s. This return survives the rule. Fourteen such readings remain unresolved because the team did not measure the background distance."
    }
  };

  function startRange(traces) {
    const control = byId("return-case");
    const caption = byId("return-caption");
    if (!traces) {
      caption.textContent = "The local sweep file is unavailable. The recorded front-left example is shown. The source capture and replay report are linked here.";
      return;
    }
    const samples = new Map();
    for (const [key, example] of Object.entries(rangeCases)) {
      const row = example.reading || traces[example.role].rows.find(item => item.seq === example.seq);
      if (!row || row.valid === false || (row.status && row.status !== "Valid")) {
        caption.textContent = "A referenced sequence is missing or invalid. Inspect the original capture linked here.";
        return;
      }
      samples.set(key, row);
    }
    function display() {
      const item = rangeCases[control.value];
      const row = samples.get(control.value);
      const counts = Math.ceil(row.signal * 128 / 1000);
      const far = row.raw > item.ceiling;
      const keep = far || counts >= item.minimum;
      byId("return-id").textContent = item.label + " · sequence " + item.seq;
      byId("return-raw").textContent = row.raw + " mm";
      byId("return-signal").textContent = counts + " counts";
      byId("return-ceiling").textContent = item.ceiling + " mm";
      byId("return-minimum").textContent = item.minimum + " counts";
      byId("return-old").textContent = "Valid · " + row.mm + " mm";
      byId("return-new").textContent = keep ? (far ? "Valid (far) · " : "Valid · ") + row.mm + " mm" : "NoTarget";
      caption.textContent = item.caption;
    }
    control.disabled = false;
    control.addEventListener("change", display);
    display();
  }

  const responses = {
    wall: ["Both outer-flank ranges are fresh.",
      "Follow the wall at the configured slope speed.",
      "Both ranges must be within 10 cm of their predicted distances. Wheel slip can still accumulate along the wall."],
    edge: ["The deck’s open edge is outside the range beams.",
      "Hold position and wait for a Vive fix.",
      "The high-basket turn and approach need absolute position. If the wait expires the run ends with a pose fault."],
    bus: ["The range-sensor bus interrupted the task.",
      "Stop, rebuild the bus, then let the task page retry.",
      "The autonomous tab must stay open. It may try up to three times within 20 s of a recoverable stop. STOP cancels retry, and a latched hardware fault needs a controller restart."],
    encoder: ["One wheel no longer reports encoder feedback.",
      "The recorded car configuration stops with wheel_feedback.",
      "The pilot accepted three measured wheels in the host fixture. This car’s configuration requires all four encoders."]
  };
  const faultControl = byId("fault-case");
  faultControl.disabled = false;
  faultControl.addEventListener("change", () => {
    const [input, action, caption] = responses[faultControl.value];
    byId("fault-input").textContent = input;
    byId("fault-action").textContent = action;
    byId("fault-caption").textContent = caption;
  });

  startCamera(window.R6_FIELD_FRAMES);
  const atlas = globalThis.R6FieldAtlas;
  startSurvey(atlas && atlas.vive);
  startRange(atlas && atlas.range);
})();
