"use strict";
(() => {
  const frames = window.R6_FIELD_FRAMES;
  const byId = id => document.getElementById(id);
  const session = byId("session");
  const observation = byId("observation");
  const exposure = byId("exposure");
  const overlay = byId("overlay");
  const filmstrip = byId("filmstrip");
  const overlayNames = {phone: "Phone label", gripper: "Gripper rule", full: "Full-frame rule",
                        old: "Nov 26 Pico INT8", new: "Nov 28 Pico INT8"};
  const cohorts = {fitted: "Training and INT8 calibration", train: "Training and INT8 calibration",
                   cropped: "Excluded from training · cropped", unreviewed: "Excluded from training · initially unlabeled",
                   holdout: "Historical held-out placement", validation: "Checkpoint selection"};
  let matching = [];
  let selected = frames[frames.length - 1].id;

  function matchesObservation(frame, key) {
    switch (key) {
      case "single": return frame.scene === "single";
      case "empty": return frame.scene === "empty";
      case "clipped": return frame.clipped;
      case "changed": return frame.changed;
      case "holdout": return frame.cohort === "holdout";
      case "sign": return frame.signConflict;
      case "miss": return frame.scene === "single" && (frame.predictions.full.iou ?? 0) < 0.70;
      default: return true;
    }
  }

  function addBox(box, kind) {
    const [x0, y0, x1, y1] = box;
    const element = document.createElement("span");
    element.className = "box " + kind;
    element.style.left = (x0 / 240 * 100) + "%";
    element.style.top = (y0 / 240 * 100) + "%";
    element.style.width = ((x1 - x0) / 240 * 100) + "%";
    element.style.height = ((y1 - y0) / 240 * 100) + "%";
    byId("overlays").append(element);
  }

  function paintOverlay(frame) {
    const mode = overlay.value;
    byId("overlays").replaceChildren();
    const legends = document.querySelectorAll(".camera-view .legend");
    byId("original-key").hidden = mode !== "original";
    legends[0].hidden = mode === "original";
    legends[1].hidden = !overlayNames[mode];
    if (overlayNames[mode]) byId("prediction-key").textContent = overlayNames[mode];
    if (mode !== "original") frame.truth.forEach(box => addBox(box, "truth"));
    let reading;
    if (mode === "original") {
      reading = "Original camera JPEG · 240 × 240 px";
    } else if (mode === "reviewed") {
      reading = frame.truth.length ? "The reviewed outline covers the visible cube." : "Review confirmed an empty scene.";
    } else if (mode === "phone") {
      frame.phone.forEach(box => addBox(box, "prediction"));
      if (!frame.phone.length) {
        reading = frame.truth.length ? "The phone saved no box on this exposure." : "Both labels record an empty scene.";
      } else {
        reading = frame.changed ? "The field review revised the phone annotation." : "The field review retained the phone annotation.";
      }
    } else {
      const output = frame.predictions[mode];
      if (!output) {
        reading = "This model has no published result for this exposure.";
      } else {
        if (output.box.length) addBox(output.box, "prediction");
        if (output.iou !== undefined) {
          const state = output.iou >= 0.70 ? "Match" : "Below the match threshold";
          reading = state + " · IoU " + output.iou.toFixed(3);
        } else {
          reading = frame.truth.length ? "No predicted box on the cube" : "No predicted box on the empty scene";
        }
        if (output.candidates !== undefined) {
          reading += " · " + output.candidates + (output.candidates === 1 ? " candidate" : " candidates");
        }
        if (output.score !== undefined) reading += " · confidence " + output.score.toFixed(3);
        if (output.gate !== undefined) reading += output.gate ? " · host boundary check passed" : " · host boundary check rejected";
      }
    }
    byId("overlap-reading").textContent = reading;
  }

  function positionText(frame) {
    if (!frame.forward) return "Empty placement";
    let left = "centered";
    if (Number(frame.left) > 0) left = frame.left + " mm left";
    else if (Number(frame.left) < 0) left = Math.abs(Number(frame.left)) + " mm right";
    if (frame.signConflict) left += " (recorded sign disputed)";
    return frame.forward + " mm forward · " + left;
  }

  function showFrame(id, scrollStrip = false) {
    const index = matching.findIndex(f => f.id === id);
    const frame = matching[index];
    if (!frame) return;
    selected = id;
    const day = frame.day === "2026-11-26" ? "November 26" : "November 28";
    exposure.value = frame.id;
    byId("frame-date").textContent = day + ", 2026";
    byId("frame-heading").textContent = "Exposure #" + frame.seq;
    const image = byId("frame-image");
    image.src = frame.jpeg;
    image.alt = "R6 camera exposure " + frame.seq + " at placement " + frame.placement + " with " +
                (frame.scene === "empty" ? "an empty course floor." : "one white cube.");
    byId("placement").textContent = frame.placement + (frame.scene === "empty" ? " · empty floor" : " · one cube");
    byId("position").textContent = positionText(frame);
    byId("training-use").textContent = cohorts[frame.cohort];
    const notes = [];
    if (frame.note) notes.push(frame.note);
    if (frame.clipped) notes.push("The lower image edge clips the cube. Its full height is unavailable for ranging.");
    if (frame.signConflict) notes.push("The field review excluded this lateral offset from fitting because its sign conflicts with the paired placements.");
    byId("frame-note").textContent = notes.join(" ");
    byId("frame-note").hidden = !notes.length;
    const jpegDownload = byId("jpeg-download");
    jpegDownload.href = location.protocol === "file:" ? "data:image/jpeg;base64," + frame.jpegData : frame.jpeg;
    jpegDownload.download = frame.id + ".jpg";
    byId("raw-download").href = frame.rgb565;
    byId("previous").disabled = index === 0;
    byId("next").disabled = index === matching.length - 1;
    byId("sample-count").textContent = (index + 1) + " of " + matching.length + " matching frames";
    for (const button of filmstrip.children) {
      const active = button.dataset.frame === frame.id;
      button.setAttribute("aria-pressed", String(active));
      if (active && scrollStrip) {
        const offset = button.getBoundingClientRect().left - filmstrip.getBoundingClientRect().left;
        if (offset < 0 || offset + button.offsetWidth > filmstrip.clientWidth) {
          filmstrip.scrollLeft += offset - (filmstrip.clientWidth - button.offsetWidth) / 2;
        }
      }
    }
    byId("frame-status").textContent = day + ", exposure " + frame.seq + ". " + byId("sample-count").textContent + ".";
    paintOverlay(frame);
  }

  function filterFrames() {
    matching = frames.filter(frame => (session.value === "all" || frame.day === session.value) &&
                                      matchesObservation(frame, observation.value));
    exposure.replaceChildren();
    filmstrip.replaceChildren();
    for (const frame of matching) {
      const label = "Nov " + frame.day.slice(-2) + " · " + frame.placement + " · #" + frame.seq;
      exposure.add(new Option(label, frame.id));
      const thumb = document.createElement("button");
      thumb.type = "button";
      thumb.dataset.frame = frame.id;
      thumb.setAttribute("aria-label", "Show " + label);
      const picture = document.createElement("img");
      picture.src = frame.jpeg;
      picture.loading = "lazy";
      picture.width = 60;
      picture.height = 60;
      picture.alt = "";
      thumb.append(picture, "#" + frame.seq);
      filmstrip.append(thumb);
    }
    const none = !matching.length;
    byId("frame-detail").hidden = none;
    byId("no-frames").hidden = !none;
    exposure.disabled = none;
    if (none) {
      byId("frame-status").textContent = "No matching frames.";
      return;
    }
    const current = matching.some(frame => frame.id === selected) ? selected : matching[0].id;
    showFrame(current, true);
  }

  session.addEventListener("change", filterFrames);
  observation.addEventListener("change", filterFrames);
  exposure.addEventListener("change", () => showFrame(exposure.value, true));
  overlay.addEventListener("change", () => paintOverlay(matching.find(f => f.id === selected)));
  byId("frame-analysis").addEventListener("toggle", event => {
    if (!event.currentTarget.open && matching.length) {
      overlay.value = "original";
      paintOverlay(matching.find(frame => frame.id === selected));
    }
  });
  filmstrip.addEventListener("click", event => {
    const button = event.target.closest("button[data-frame]");
    if (button) showFrame(button.dataset.frame, true);
  });
  byId("reset-filters").addEventListener("click", () => {
    session.value = "all";
    observation.value = "all";
    filterFrames();
    session.focus();
  });
  for (const [id, offset] of [["previous", -1], ["next", 1]]) {
    byId(id).addEventListener("click", () => {
      const index = matching.findIndex(frame => frame.id === selected);
      const next = matching[index + offset];
      if (next) showFrame(next.id, true);
    });
  }
  filterFrames();
})();
