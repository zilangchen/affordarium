"""Check and film one archived software-in-the-loop pickup. See source.json for the command.

Requires the score repository, Python with mujoco/numpy/Pillow/onnxruntime, a C++
compiler, patch, ffmpeg and ffprobe. The recorder writes only into --build and
--output. Camera, detector and physics observers leave the upstream inputs intact.
"""
import argparse
import hashlib
import io
import json
import math
import os
import platform
import subprocess
import sys
import tarfile
import tempfile
import zipfile
from pathlib import Path
from unittest.mock import patch

import mujoco
import numpy as np
import PIL
from PIL import Image, ImageDraw


SIM = "81897697a5ac8652c666323cbacbaf89d826b891"
FIXED_SIM = "21aa7ca3f7c4210ed151af735b3f437c187294eb"
FIRMWARE = "828e8057ae45b053cfad5112878eb9518c12114b"
SCORE = "e522c1729a169a69c4f5292fb0cde14ad9ed0619"
MODEL_BUNDLE = "94e42fd2da317f2524bc1014b251eb7fde423306"
MODEL_SHA = "dc16fa37b2c066629ae1d8e1347fe2e4467e25abd55093d0e1e5558b15b08cf6"
POLICY_SHA = "a435fafceecd7bb4811abe56326c997b336d77e9774f8efc84955b21d0842c65"
PATCH_PATH = "results/sim-loop/sim-patches/0001-camera-noise-per-run-and-whole-build-files.patch"
SCORE_PATH = "results/sim-loop/2026-12-01-828e805/json/pickup_L1.json"
PATCH_SHA = "f92c55ee55b103239f9d6cf09300c40a4dd027e048d7f4d5a0f0b894535e9ae9"
SCORE_SHA = "eed32839d46c2cf3cf54f84537c034784be1f847f7b76e8060e4d82438c7f272"
SIM_DIR = "tools/sim/mujoco3d"
FPS = 25
SIDE = 720
BASE = "https://github.com/zilangchen/MEAM5100-final"
WORK_FILES = ("pickup.mp4", "poster.jpg", "telemetry.json", "source.json")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def json_file(path, obj, *, compact=False):
    options = {"separators": (",", ":")} if compact else {"indent": 2}
    with path.open("w", encoding="utf-8") as f:
        json.dump(obj, f, allow_nan=False, **options)
        f.write("\n")


def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args])


def get_evidence(repo, path, cache, expected):
    data = cache.read_bytes() if cache.is_file() else git(repo, "show", f"{SCORE}:{path}")
    if digest(data) != expected:
        raise ValueError(f"Wrong source file: {path}")
    cache.write_bytes(data)
    return data


def copy_tree(repo, ref, paths, dest):
    archive_bytes = git(repo, "archive", ref, *paths)
    dest.mkdir(parents=True)
    with tarfile.open(fileobj=io.BytesIO(archive_bytes)) as archive:
        archive.extractall(dest, filter="data")


def prepare(repo, build):
    build.mkdir(parents=True, exist_ok=True)
    get_evidence(repo, PATCH_PATH, build / "repro.patch", PATCH_SHA)
    raw = get_evidence(repo, SCORE_PATH, build / "pickup_L1.json", SCORE_SHA)
    # Each invocation extracts pristine source into a new directory, including fresh build caches.
    return json.loads(raw)["rows"][0]


def sources(repo, build, staging):
    simroot = staging / "sim"
    fwroot = staging / "firmware-source"
    copy_tree(repo, SIM, [SIM_DIR], simroot)
    copy_tree(repo, FIRMWARE, ["firmware/controller", "firmware/shared"], fwroot)
    subprocess.run(["patch", "--batch", "-p1", "-i", str(build / "repro.patch")], cwd=simroot, check=True)
    model = simroot / SIM_DIR / "build/models/pico_nov28"
    model.mkdir(parents=True)
    with zipfile.ZipFile(io.BytesIO(git(repo, "cat-file", "blob", MODEL_BUNDLE))) as z:
        for name, sha in (("model.onnx", MODEL_SHA), ("policy.json", POLICY_SHA)):
            content = z.read(name)
            if digest(content) != sha:
                raise ValueError(f"Wrong {name} in model bundle.")
            (model / name).write_bytes(content)
    overrides = [v for v in os.environ if v.startswith("R6_")]
    if overrides:
        raise ValueError(f"Unset simulator environment overrides before running: {overrides!r}")
    os.environ["R6_FIRMWARE_REPO"] = str(fwroot)
    sys.path.insert(0, str(simroot / SIM_DIR))


def normalized(x):
    # The raw JSON uses IEEE NaN for truth before the very first pilot tick.
    if isinstance(x, dict):
        return {k: normalized(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [normalized(v) for v in x]
    if isinstance(x, float) and not math.isfinite(x):
        return None
    return x


def compare_score(actual, expected):
    a = normalized(actual)
    b = normalized(expected)
    del a["wall_s"], b["wall_s"]
    if a != b:
        different = [key for key in b if a.get(key) != b[key]]
        different_pick = [key for key in b["pickup"] if a["pickup"].get(key) != b["pickup"][key]]
        raise ValueError(
            f"Seed replay differs from archived results: {different}, pickup: {different_pick}; "
            f"local result={a['result']}, t={a['time_s']}, camera={a['pickup']['camera']}, "
            f"closes={a['pickup']['closes']}, cube={a['pickup']['cube_end']}"
        )


def int_box(raw):
    if raw is None:
        return None
    x0, y0, x1, y1 = (float(np.clip(v, 0, 239)) for v in raw[:4])
    return [round((x0 + x1) / 2), round((y0 + y1) / 2), max(1, round(x1 - x0)), max(1, round(y1 - y0))]


def annotated_eye(rgb, box):
    eye = Image.fromarray(rgb).resize((SIDE, SIDE), Image.Resampling.BILINEAR)
    if box is None:
        return eye
    # Use the same best detection passed into the simulated wire protocol.
    x0, y0, x1, y1 = [int(round(3 * np.clip(v, 0, 239))) for v in box[:4]]
    arm = min(25, max(4, (x1 - x0) // 4), max(4, (y1 - y0) // 4))
    draw = ImageDraw.Draw(eye)
    for x, y, sx, sy in ((x0, y0, 1, 1), (x1, y0, -1, 1), (x0, y1, 1, -1), (x1, y1, -1, -1)):
        points = [(x + sx * arm, y), (x, y), (x, y + sy * arm)]
        draw.line(points, fill=(16, 48, 50), width=6)
        draw.line(points, fill=(113, 253, 209), width=3)
    return eye


def observer_camera(sim):
    x, y, _, heading = sim.pose()
    cube = sim.d.body("cube0").xpos
    t = float(sim.d.time)
    blend = min(1.0, max(0.0, (t - 7.0) / 5.0))
    blend = blend * blend * (3.0 - 2.0 * blend)
    dx, dy = cube[0] - x, cube[1] - y
    camera = mujoco.MjvCamera()
    camera.lookat[:] = (x + 0.44 * dx, y + 0.44 * dy, 0.065)
    camera.azimuth = 142 - 7 * blend + math.degrees(heading)
    camera.elevation = -24 + 9 * blend
    camera.distance = 0.54 + 0.78 * max(0.0, math.hypot(dx, dy) - 0.14)
    return camera


def observer_image(rgb):
    # Lift the shadows of the black acrylic while rolling off bright floor pixels.
    linear = rgb.astype(np.float32) / 255
    luma = linear @ np.array((0.2126, 0.7152, 0.0722), dtype=np.float32)
    gain = 0.96 * np.power(np.maximum(luma, 1 / 1024), -0.22)
    return Image.fromarray(np.rint(255 * np.clip(linear * gain[:, :, None], 0, 1)).astype(np.uint8))


def clearance_label(field, renderer, model, center, clearance):
    # Project a vertical gauge through the two real heights beside the cube.
    from PIL import ImageFont

    left, right = renderer.scene.camera[0], renderer.scene.camera[1]
    origin = 0.5 * (left.pos + right.pos)
    forward, up = np.asarray(left.forward), np.asarray(left.up)
    screen_right = np.cross(forward, up)
    offset = screen_right[:2] / np.linalg.norm(screen_right[:2]) * 0.049
    xy = center[:2] + offset
    focal = SIDE / (2 * math.tan(math.radians(float(model.vis.global_.fovy)) / 2))

    def project(z):
        v = np.array([*xy, z]) - origin
        depth = float(v @ forward)
        return (
            round(SIDE / 2 + focal * (v @ screen_right) / depth),
            round(SIDE / 2 - focal * (v @ up) / depth),
        )

    top, ground = project(clearance / 1000), project(0.0)
    draw = ImageDraw.Draw(field, "RGBA")
    for color, width in (((13, 35, 39, 235), 5), ((130, 255, 221, 255), 2)):
        draw.line([top, ground], fill=color, width=width)
        for px, py in (top, ground):
            draw.line([(px - 5, py), (px + 5, py)], fill=color, width=width)
    label = f"{round(clearance):d} mm"
    font = ImageFont.load_default(size=20)
    tx, ty = top[0] + 11, round((top[1] + ground[1]) / 2)
    bb = draw.textbbox((tx, ty), label, font=font, anchor="lm")
    draw.rounded_rectangle((bb[0] - 6, bb[1] - 5, bb[2] + 6, bb[3] + 5), 6, fill=(14, 35, 37, 216))
    draw.text((tx, ty), label, font=font, anchor="lm", fill=(193, 255, 235, 255))


class Capture:
    def __init__(self, target, encoder):
        self.target, self.encoder = target, encoder
        self.frames, self.exposures = [], []
        self.camera_sha = hashlib.sha256()
        self.physical_sha = hashlib.sha256()
        self.run = self.external = self.last_pixels = None
        self.delivered = 0
        # The initial exposure shows the approach target and the scoring baskets in the distance.
        self.poster_index = 4

    def detect(self, original, board, image):
        found = original(image)
        shot_ms = board.next_capture - board.period
        box = found[0] if found else None
        b = int_box(box)
        self.eye = annotated_eye(image, box)
        self.camera_sha.update(image.tobytes())
        self.exposures.append(
            {
                "i": len(self.exposures),
                "captureT": round((shot_ms - 1000) / 1000, 3),
                "arrivalT": None,
                "bbox": [round(float(v), 3) for v in box[:4]] if box else None,
                "confidence": round(float(box[4]), 5) if box else None,
                "wireBox": b,
                "rgbSha256": digest(image.tobytes()),
            }
        )
        return found

    def start(self, run):
        self.run = run
        self.external = mujoco.Renderer(run.sim.m, SIDE, SIDE)
        self.option = mujoco.MjvOption()
        self.option.geomgroup[:] = (1, 1, 1, 0, 0, 0)
        self.option.sitegroup[:] = 0
        m = run.sim.m
        self.cube_geom = int(m.body("cube0").geomadr[0])
        mesh = int(m.geom_dataid[self.cube_geom])
        start, length = int(m.mesh_vertadr[mesh]), int(m.mesh_vertnum[mesh])
        self.vertices = np.array(m.mesh_vert[start : start + length], dtype=float)
        self.sample(0, True)

    def sample(self, ms, pilot_active):
        run = self.run
        if run is None:
            return
        # Arrival uses the genuine wire log, even when the last exposure was never delivered.
        while self.delivered < len(run.camera.log):
            shot, due, present, cx, cy, w, h = run.camera.log[self.delivered]
            obs = self.exposures[self.delivered]
            if round((shot - 1000) / 1000, 3) != obs["captureT"] or obs["wireBox"] != (
                [cx, cy, w, h] if present else None
            ):
                raise ValueError("The recorded camera packet differs from this exposure.")
            obs["arrivalT"] = round((due - 1000) / 1000, 3)
            self.delivered += 1
        if ms != len(self.frames) * (1000 // FPS):
            return
        sim = run.sim
        if abs(float(sim.d.time) - ms / 1000) > 1e-6:
            raise ValueError("Physics and media sample clocks diverged.")
        center = sim.d.body("cube0").xpos
        g = self.cube_geom
        z_axis = sim.d.geom_xmat[g].reshape(3, 3)[2]
        clearance = 1000 * (np.min(self.vertices @ z_axis) + sim.d.geom_xpos[g, 2])
        velocity = sim.body_velocity()
        joints = sim.joints_deg()
        pose = sim.pose()
        out = run.out or {}
        state = {
            "i": len(self.frames),
            "t": ms / 1000,
            "simT": ms / 1000,
            "motion": out.get("motion", "initializing"),
            "tool": out.get("tool", "Open"),
            "pilotActive": pilot_active,
            "held": None,
            "tofMm": list(run.ranges),
            "jawLeftDeg": round(joints["jaw_L"], 3),
            "jawRightDeg": round(joints["jaw_R"], 3),
            "pitchDeg": round(joints["pitch"], 3),
            "speedMps": round(math.hypot(*velocity[:2]), 5),
            "cubeCenterMm": round(float(center[2]) * 1000, 2),
            "cubeClearanceMm": round(float(clearance), 2),
            "fieldPose": [round(pose[0], 5), round(pose[1], 5), round(math.degrees(pose[3]), 3)],
            "cubeFieldM": [round(float(c), 6) for c in center],
            "exposure": len(self.exposures) - 1,
            "deliveredExposure": self.delivered - 1 if self.delivered else None,
        }
        before = sim.d.qpos.tobytes()
        self.external.update_scene(sim.d, camera=observer_camera(sim), scene_option=self.option)
        field = observer_image(self.external.render())
        if ms >= 10260 and clearance >= 5:
            clearance_label(field, self.external, sim.m, center, clearance)
        pixels = Image.new("RGB", (SIDE * 2, SIDE))
        pixels.paste(self.eye, (0, 0))
        pixels.paste(field, (SIDE, 0))
        if before != sim.d.qpos.tobytes():
            raise RuntimeError("Observation changed the simulator state.")
        self.physical_sha.update(before)
        if state["i"] == self.poster_index:
            pixels.save(
                self.target / "poster.jpg", "JPEG", quality=93, subsampling=0, progressive=True, optimize=True
            )
        self.last_pixels = pixels.tobytes()
        self.encoder.stdin.write(self.last_pixels)
        self.frames.append(state)
        if len(self.frames) % (3 * FPS) == 0:
            print(f"Recorded {ms/1000:.2f} s", flush=True)

    def hold(self, held, duration):
        self.frames[-1]["held"] = held
        for i in range(len(self.frames), round(duration * FPS)):
            self.frames.append(dict(self.frames[-1], i=i, t=i / FPS))
            self.encoder.stdin.write(self.last_pixels)

    def close(self):
        if self.external is not None:
            self.external.close()
        if self.run is not None and self.run.camera is not None:
            self.run.camera.renderer.close()


def capture_scored_run(batch, c):
    from r6sim import pilot

    driver_cls, board_cls = pilot.PilotRun, pilot.CameraBoard
    upstream_score = batch.pickup_result

    class ObservedBoard(board_cls):
        def __init__(self, *a, **kw):
            super().__init__(*a, **kw)
            detector = self.det
            self.det = lambda rgb: c.detect(detector, self, rgb)

    class ObservedRun(driver_cls):
        def __init__(self, *a, **kw):
            super().__init__(*a, **kw)
            c.start(self)

        def _sense(self, force=False):
            super()._sense(force)
            if not force:
                c.sample(self.ms - 1000, True)

    def observed_score(sim, run, cube_id, closes):
        # batch.pickup_result() performs one last second of physics with no new pilot ticks.
        c.sample(run.ms - 1000, False)
        step = sim.step

        def observe_step(dt):
            step(dt)
            c.sample(round(sim.d.time * 1000), False)

        with patch.object(sim, "step", observe_step):
            return upstream_score(sim, run, cube_id, closes)

    with patch.object(pilot, "CameraBoard", ObservedBoard), patch.object(
        pilot, "PilotRun", ObservedRun
    ), patch.object(batch, "pickup_result", observed_score):
        return batch.run_one(batch.scenario(1, level=1), drive="recover", limit_s=120, task="pickup")


def event(t, label):
    return {"t": t, "videoTime": t, "label": label}


def verify_video(video, frames):
    probe = json.loads(
        subprocess.check_output(
            ["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(video)]
        )
    )
    (stream,) = probe["streams"]
    props = (
        stream["width"],
        stream["height"],
        stream["avg_frame_rate"],
        stream["codec_name"],
        stream["pix_fmt"],
        int(stream["nb_frames"]),
    )
    if props != (2 * SIDE, SIDE, f"{FPS}/1", "h264", "yuv420p", len(frames)):
        raise ValueError(f"Invalid stream: {props}")
    if abs(float(probe["format"]["duration"]) - len(frames) / FPS) > 0.0001:
        raise ValueError("Encoded video duration differs from the telemetry.")
    subprocess.run(
        ["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", str(video), "-f", "null", "-"], check=True
    )


def record(batch, expected, build, stage, output):
    import onnxruntime as ort
    from r6sim.params import TOF_NAMES

    output.mkdir(parents=True, exist_ok=True)
    if any((output / n).exists() for n in WORK_FILES):
        raise FileExistsError("Use an empty output directory to protect the previous capture.")
    target = stage / "film"
    target.mkdir()
    cmd = [
        "ffmpeg",
        "-nostdin",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-video_size",
        f"{2*SIDE}x{SIDE}",
        "-framerate",
        str(FPS),
        "-i",
        "pipe:0",
        "-an",
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "18",
        "-pix_fmt",
        "yuv420p",
        "-threads",
        "3",
        "-g",
        str(FPS),
        "-keyint_min",
        str(FPS),
        "-sc_threshold",
        "0",
        "-movflags",
        "+faststart",
        str(target / "pickup.mp4"),
    ]
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as enc:
        cap = Capture(target, enc)
        try:
            actual = capture_scored_run(batch, cap)
            compare_score(actual, expected)
            json_file(build / "recording-result.json", normalized(actual))
            pick = actual["pickup"]
            terminal_t = actual["time_s"]
            decision_t = cap.frames[-1]["simT"]
            if decision_t != round(terminal_t + 1.0, 2) or cap.delivered != pick["camera"]["frames"]:
                raise ValueError("The score time or delivered exposure count differs.")
            cap.hold(pick["held"], 16.0)
        finally:
            cap.close()
            enc.stdin.close()
        if enc.wait():
            raise RuntimeError("ffmpeg failed.")
    frames, exposures = cap.frames, cap.exposures
    verify_video(target / "pickup.mp4", frames)
    lift = next(f["simT"] for f in frames if f["t"] > pick["closes"][0]["t"] and f["cubeClearanceMm"] >= 5)
    close_t = pick["closes"][0]["t"]
    approach_t = max(m[1] for m in pick["motions"] if m[0] == "drive" and m[1] < close_t)
    reverse_t = next(m[1] for m in pick["motions"] if m[0] == "drive" and m[1] > close_t)
    events = sorted(
        [
            event(0, "First camera exposure"),
            event(approach_t, "Final approach begins"),
            event(close_t, "Jaws start closing"),
            event(reverse_t, "Robot backs away"),
            event(lift, "First frame over 5 mm clearance"),
            event(terminal_t, "Pilot finishes"),
            event(decision_t, "Held after one-second settle"),
        ],
        key=lambda item: item["t"],
    )
    delivered_boxes = [exp["bbox"] for exp in exposures if exp["bbox"] and exp["arrivalT"] is not None]
    edge_boxes = sum(any((b[0] <= 0, b[1] <= 0, b[2] >= 239, b[3] >= 239)) for b in delivered_boxes)
    summary = {
        "task": "pickup",
        "level": 1,
        "seed": 1,
        "terminalT": terminal_t,
        "adjudicationT": decision_t,
        "held": pick["held"],
        "lifted": pick["lifted"],
        "cubeEnd": pick["cube_end"],
        "hits": actual["hits"],
        "startDistanceM": pick["start_dist_m"],
        "startBearingDeg": pick["start_bearing_deg"],
        "cameraFramesDelivered": cap.delivered,
        "boxesDelivered": pick["camera"]["boxes"],
        "boxesTouchingImageEdge": edge_boxes,
        "exposuresCaptured": len(exposures),
    }
    telemetry = {
        "schemaVersion": 1,
        "fps": FPS,
        "width": 2 * SIDE,
        "height": SIDE,
        "splitX": SIDE,
        "duration": len(frames) / FPS,
        "tofOrder": TOF_NAMES,
        "events": events,
        "score": summary,
        "exposures": exposures,
        "frames": frames,
    }
    json_file(target / "telemetry.json", telemetry, compact=True)
    receipt = {
        "experiment": "Autonomous Pico pickup, empty-field level 1, seed 1",
        "scope": "Software in the loop",
        "repository": "zilangchen/MEAM5100-final",
        "firmware": FIRMWARE,
        "simulatorBase": SIM,
        "simulatorPatched": FIXED_SIM,
        "evidenceCommit": SCORE,
        "evidencePath": SCORE_PATH,
        "scoreUrl": f"{BASE}/blob/{SCORE}/{SCORE_PATH}",
        "simulatorUrl": f"{BASE}/tree/{SIM}/{SIM_DIR}",
        "patchUrl": f"{BASE}/blob/{SCORE}/{PATCH_PATH}",
        "scoredInputs": {
            "scoreCellSha256": SCORE_SHA,
            "patchSha256": PATCH_SHA,
            "drive": "recover",
            "seed": 1,
            "level": 1,
            "limitSeconds": 120,
            "firmwareCubeFit": "compiled default",
        },
        "geometry": "Rev3 chassis/wheels and v5 gripper placement. Simulation CAD, inertial and contact parameters are those used by this scored firmware build.",
        "detector": {
            "id": "pico_nov28",
            "modelGitBlobOfZip": MODEL_BUNDLE,
            "onnxSha256": MODEL_SHA,
            "policySha256": POLICY_SHA,
            "input": "Simulated mirrored 240 × 240 grip_cam exposure including upstream sensor noise, before the detector's RGB565 round trip and 224 px input resize.",
            "periodMs": 250,
            "latencyMs": 250,
            "clockScope": "Simulation parameters. The classifier runs on the host CPU.",
            "edgePolicy": "For this build all 16 delivered detections touch an image border. Frames without a detection remain unmarked.",
        },
        "video": {
            "width": 2 * SIDE,
            "height": SIDE,
            "leftWidth": SIDE,
            "fps": FPS,
            "duration": len(frames) / FPS,
            "posterTime": cap.poster_index / FPS,
            "finishT": terminal_t,
            "lastPhysicsT": decision_t,
            "audio": False,
            "left": "Uninterpolated exposures held until the next shutter. Mint corners mark the top actual detection in that exposure. Its board packet reaches the controller later.",
            "right": "Continuous observer view of the same model and physics state. Camera tracks car and cube, moving from a 24° to 15° downward view. Only observer luminance is adjusted. The gauge projects the distance between the lowest vertex of the actual cube mesh and the floor.",
            "tail": "After the last physics step, both pictures and all sensor values hold to the end. Media time advances; simulation time stays fixed.",
        },
        "fieldDefinitions": {
            "t": "Seconds on the MP4 timeline; one sample per video frame.",
            "simT": "Seconds since the start of the simulated trial. Paused in the final presentation hold.",
            "tofMm": (
                "Latest signed millimetres per sensor in tofOrder. A null value means NoReturn. "
                "On a ray hit, the simulator adds Gaussian noise with a 3 mm standard deviation and "
                "rounds to the nearest millimetre. Short returns can yield zero or a negative sample. "
                "Both reach the controller as Hit. Its driving and pickup distance checks skip negative "
                "samples and accept zero at the range validity check. Sampling stops at pilot termination."
            ),
            "cubeCenterMm": "Height of cube centre above the floor (MuJoCo ground truth).",
            "cubeClearanceMm": "Signed height of lowest vertex of the oriented rounded cube mesh relative to the floor plane; contact solver penetration can be slightly negative.",
            "motion_tool": "Latest firmware motion and tool command. Before the first tick these show initialization and the mechanical open posture.",
            "speedMps": "Planar magnitude of actual simulated chassis velocity; joint angles are actual MuJoCo positions in degrees.",
            "exposure_features": "Zero-based index of the camera exposure visible in the left view, and separately the latest packet received by the pilot. bbox is detector xyxy in 240 x 240; wireBox is [cx,cy,width,height] after integer clipping, from the actual protocol. arrivalT is null for an exposure pending at termination.",
            "held": "null until the scored post-terminal settling step. The boolean then follows the upstream off-floor and between-jaws criterion.",
        },
        "score": summary,
        "verification": {
            "matched": "Complete canonical batch row excluding machine wall time; compared after observing and recording the run.",
            "recorderSha256": digest(Path(__file__).read_bytes()),
            "cameraOriginalRgbSha256InExposureOrder": cap.camera_sha.hexdigest(),
            "qposSha256InPhysicsSampleOrder": cap.physical_sha.hexdigest(),
            "videoSha256": digest((target / "pickup.mp4").read_bytes()),
            "posterSha256": digest((target / "poster.jpg").read_bytes()),
            "telemetrySha256": digest((target / "telemetry.json").read_bytes()),
            "decoded": "All 400 H.264 frames decoded with ffmpeg; ffprobe verified 1440x720, 25 fps, 16.0 s.",
        },
        "runtime": {
            "python": platform.python_version(),
            "mujoco": mujoco.__version__,
            "numpy": np.__version__,
            "pillow": PIL.__version__,
            "onnxruntime": ort.__version__,
            "system": platform.system(),
            "cpu": platform.machine(),
            "ffmpeg": subprocess.check_output(["ffmpeg", "-version"], text=True).splitlines()[0],
        },
        "reproduce": "From a developer clone containing the pinned objects and detector bundle, run python site/experiments/pickup-pilot/record_pickup.py --repository . --build build/pickup-pilot --output build/new-pickup. A build directory may supply the exact pinned score cell as pickup_L1.json and simulation patch as repro.patch. Both files are verified by SHA-256. Use --check-only for the independent score comparison.",
    }
    json_file(target / "source.json", receipt)
    for name in WORK_FILES:
        (target / name).replace(output / name)
    print(
        f"Recorded {len(frames)} frames, {len(exposures)} exposures, {cap.delivered} delivered; score match.",
        flush=True,
    )


def main():
    ap = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    ap.add_argument("--repository", type=Path, required=True)
    ap.add_argument("--build", type=Path, required=True)
    ap.add_argument("--output", type=Path)
    ap.add_argument("--check-only", action="store_true")
    args = ap.parse_args()
    repo, build = args.repository.resolve(strict=True), args.build.resolve()
    if not args.check_only and args.output is None:
        ap.error("--output is required to record")
    expected = prepare(repo, build)
    with tempfile.TemporaryDirectory(prefix="take-", dir=build) as tmp:
        staging = Path(tmp)
        sources(repo, build, staging)
        import batch

        if args.check_only:
            actual = batch.run_one(batch.scenario(1, level=1), drive="recover", limit_s=120, task="pickup")
            json_file(build / "smoke-result.json", normalized(actual))
            compare_score(actual, expected)
            print("All archived seed-1 fields match, excluding wall time.", flush=True)
        else:
            record(batch, expected, build, staging, args.output.resolve())


if __name__ == "__main__":
    main()
