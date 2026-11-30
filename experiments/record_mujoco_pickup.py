#!/usr/bin/env python3
"""Record the pinned R6 scripted mechanism run as two adjacent square views.

Use a new output directory and a Python environment with MuJoCo, NumPy, Pillow,
ffmpeg and ffprobe. The simulator source is read-only.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import subprocess
import sys
import tempfile

import mujoco
import numpy as np
import PIL
from PIL import Image


REVISION = "0783d3ac1b899f58a1da6a418d54415fd2a20c55"
INPUT_DIGEST = "1bf8370534491e1dc0ef7927ab6d8b029e5f3cc5b547097fd75dc626e6437a7e"
FPS = 30
SIDE = 720
STEM = "mujoco-pickup"
PHASES = (
    ("open", "Open and lower the gripper"),
    ("approach", "Approach the cube"),
    ("brake", "Brake at the cube"),
    ("close", "Close the jaws"),
    ("lift", "Lift to carry height"),
    ("strafe", "Strafe right"),
    ("turn", "Turn in place"),
    ("drive", "Drive forward"),
    ("raise", "Raise the gripper"),
    ("paddle", "Extend the paddle"),
)


def write_json(path, value, *, compact=False):
    with path.open("w", encoding="utf-8") as target:
        options = {"separators": (",", ":")} if compact else {"indent": 2}
        json.dump(value, target, ensure_ascii=False, allow_nan=False, **options)
        target.write("\n")


def source_blobs(simulator):
    files = list((simulator / "r6sim").glob("*.py"))
    files.extend((simulator / "assets").glob("*.stl"))
    files.append(simulator / "assets/cad_meta.json")
    blobs = {}
    for file in sorted(files):
        data = file.read_bytes()
        header = f"blob {len(data)}\0".encode("ascii")
        blobs[file.relative_to(simulator).as_posix()] = hashlib.sha1(header + data).hexdigest()
    table = "".join(f"{name}\t{value}\n" for name, value in sorted(blobs.items()))
    if hashlib.sha256(table.encode()).hexdigest() != INPUT_DIGEST:
        raise ValueError(f"The simulator or its CAD assets differ from {REVISION}.")
    return blobs


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def decimal_array(values, digits):
    return [round(float(value), digits) for value in values]


def read_state(sim, frame_index, phase):
    x, y, _, yaw = sim.pose()
    vx, vy, wz = sim.body_velocity()
    joints = sim.joints_deg()
    cube = sim.d.body("cube0")
    orientation = cube.xmat.reshape(3, 3)
    geom_id = sim.m.body("cube0").geomadr[0]
    extent_z = float(np.abs(orientation[2]) @ sim.m.geom_size[geom_id])
    return {
        "i": frame_index, "t": round(frame_index / FPS, 9),
        "simT": round(float(sim.d.time), 6), "phase": PHASES[phase][0],
        "tofMm": sim.tof.read(sim.d),
        "pitchDeg": round(joints["pitch"], 3),
        "jawLeftDeg": round(joints["jaw_L"], 3),
        "jawRightDeg": round(joints["jaw_R"], 3),
        "speedMps": round(math.hypot(vx, vy), 5),
        "paddleDeg": round(joints["paddle"], 3),
        "bodyVelocityMps": decimal_array((vx, vy), 5),
        "turnRadPerSec": round(wz, 5),
        "wheelActualRps": decimal_array(np.asarray(sim.wheel_omegas()) / (2 * math.pi), 4),
        "fieldPose": {"xM": round(x, 5), "yM": round(y, 5), "headingDeg": round(math.degrees(yaw), 4)},
        "targetCube": {
            "centerM": decimal_array(cube.xpos, 6),
            "lowestPointMm": round(1000 * (float(cube.xpos[2]) - extent_z), 3),
        },
        "command": {
            "pitchDeg": round(math.degrees(sim.d.ctrl[sim.act["pitch"]]), 3),
            "jawDeg": round(math.degrees(sim.d.ctrl[sim.act["jaw_L"]]), 3),
            "wheelTargetRps": decimal_array(sim.drive.target, 4),
        },
    }


def observer_camera(sim):
    x, y, _, heading = sim.pose()
    cube = sim.d.body("cube0").xpos
    dx, dy = float(cube[0]) - x, float(cube[1]) - y
    camera = mujoco.MjvCamera()
    camera.lookat[:] = (x + 0.46 * dx, y + 0.46 * dy, 0.074)
    camera.azimuth = 224.0 + math.degrees(heading)
    camera.elevation = -23.0
    camera.distance = 0.62 + 0.75 * max(0.0, math.hypot(dx, dy) - 0.14)
    return camera


def observer_exposure(rgb):
    linear = rgb.astype(np.float32) / 255
    luminance = linear @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    gain = np.zeros_like(luminance)
    np.divide(0.955 * luminance ** 0.77, luminance, out=gain, where=luminance > 0)
    return np.rint(255 * np.clip(linear * gain[:, :, None], 0, 1)).astype(np.uint8)


def render_views(sim, external, camera, option, sensor_renderer):
    external.update_scene(sim.d, camera=observer_camera(sim), scene_option=option)
    field = observer_exposure(external.render())
    native = sensor_renderer(camera, sim.d, option, realistic=True)
    if field.shape != (SIDE, SIDE, 3) or native.shape != (240, 240, 3):
        raise ValueError("The camera returned an unexpected image size.")
    left = Image.fromarray(native).resize((SIDE, SIDE), Image.Resampling.BILINEAR)
    both = np.concatenate((np.asarray(left), field), axis=1)
    return both, native


def validate_video(path, count):
    args = ["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)]
    metadata = json.loads(subprocess.check_output(args))
    stream, = metadata["streams"]
    props = (stream["codec_name"], stream["pix_fmt"], stream["width"], stream["height"],
             stream["avg_frame_rate"], int(stream["nb_frames"]))
    if props != ("h264", "yuv420p", 2 * SIDE, SIDE, f"{FPS}/1", count):
        raise ValueError(f"Unexpected encoded stream: {props}")
    if abs(float(metadata["format"]["duration"]) - count / FPS) > 0.001:
        raise ValueError("The encoded duration differs from the telemetry clock.")


def capture(sim, runner, work, sensor_renderer, tof_names):
    frames = []
    qpos_digest = hashlib.sha256()
    native_digest = hashlib.sha256()
    video = work / (STEM + ".mp4")
    command = [
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
        "-video_size", f"{2 * SIDE}x{SIDE}", "-framerate", str(FPS), "-i", "pipe:0", "-an",
        "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-g", str(FPS),
        "-keyint_min", str(FPS), "-sc_threshold", "0", "-threads", "3",
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(video),
    ]
    option = mujoco.MjvOption()
    option.geomgroup[:] = (1, 1, 1, 0, 0, 0)
    physics_step = float(sim.m.opt.timestep)
    previous_tick = 0
    with mujoco.Renderer(sim.m, SIDE, SIDE) as exterior, mujoco.Renderer(sim.m, 240, 240) as eye:
        with subprocess.Popen(command, stdin=subprocess.PIPE) as encoder:
            for index in range(20 * FPS):
                # The physics clock has integer millisecond ticks. Target the nearest
                # tick for each absolute media timestamp to avoid accumulating drift.
                tick = round(index / FPS / physics_step)
                if index:
                    sim.step((tick - previous_tick) * physics_step)
                    mujoco.mj_forward(sim.m, sim.d)
                previous_tick = tick
                if not runner.tick():
                    break
                if abs(sim.d.time - index / FPS) > physics_step * 0.500001:
                    raise ValueError("Media and physics clocks differ by more than half a tick.")
                before = sim.d.qpos.copy()
                state = read_state(sim, index, runner.k)
                pixels, native = render_views(sim, exterior, eye, option, sensor_renderer)
                if not np.array_equal(sim.d.qpos, before):
                    raise RuntimeError("The camera or telemetry modified the sampled physical state.")
                if index == 0:
                    Image.fromarray(pixels).save(work / (STEM + ".jpg"), quality=94,
                                                optimize=True, progressive=True, subsampling=0)
                qpos_digest.update(before.astype("<f8").tobytes())
                native_digest.update(native.tobytes())
                encoder.stdin.write(pixels.tobytes())
                frames.append(state)
                if index % FPS == 0:
                    print(f"Frame {index:3d} at {state['simT']:5.2f} s: {state['phase']}", flush=True)
            else:
                raise RuntimeError("The pinned pick script exceeded its time limit.")
            encoder.stdin.close()
            if encoder.wait() != 0:
                raise RuntimeError("ffmpeg failed to encode the capture.")
    ids = [row["phase"] for row in frames]
    phases = [{"id": key, "label": label, "startFrame": ids.index(key)} for key, label in PHASES]
    validate_video(video, len(frames))
    telemetry = {
        "schemaVersion": 1, "fps": FPS, "width": 2 * SIDE, "height": SIDE, "splitX": SIDE,
        "duration": len(frames) / FPS, "tofOrder": list(tof_names),
        "wheelOrder": ["FL", "FR", "RL", "RR"], "phases": phases, "frames": frames,
    }
    write_json(work / (STEM + ".json"), telemetry, compact=True)
    return telemetry, qpos_digest.hexdigest(), native_digest.hexdigest()


def record(simulator, output):
    simulator = simulator.resolve(strict=True)
    input_files = source_blobs(simulator)
    sys.path.insert(0, str(simulator))
    from r6sim import scene
    from r6sim.camera_look import render_gripper_camera
    from r6sim.params import TOF_NAMES
    from r6sim.scripts import Runner
    from r6sim.sim import Sim

    output.mkdir(parents=True, exist_ok=True)
    names = [STEM + suffix for suffix in (".mp4", ".jpg", ".json", "-source.json")]
    if any((output / name).exists() for name in names):
        raise FileExistsError("Choose a new output directory to preserve existing captures.")
    with tempfile.TemporaryDirectory(prefix=".render-", dir=output) as temporary:
        work = Path(temporary)
        scene.GEN = work / "textures"
        sim = Sim()
        runner = Runner(sim, "pick")
        result, pose_hash, camera_hash = capture(sim, runner, work, render_gripper_camera, TOF_NAMES)
        source = {
            "sourceRepository": "zilangchen/MEAM5100-final", "sourceCommit": REVISION,
            "sourcePullRequest": 108, "sourceStatusAtCapture": "open draft",
            "sourceUrl": f"https://github.com/zilangchen/MEAM5100-final/tree/{REVISION}/tools/sim/mujoco3d",
            "scope": "Scripted MuJoCo mechanism demonstration. The script knows the cube placement. It commands the Python wheel-drive model directly. No navigation pilot or camera detector guides these actions.",
            "geometry": "Rev3 chassis, wheels and paddle. The fixed servo rack, tilting gripper body and the two jaw solids come from three rev4 STEP designs. The pitch axis and camera mounting position are estimated.",
            "scene": {"carInitialXYMYawRad": [0.30, 0.52, 0], "cubeInitialXYMYawRad": [[0.75, 0.52, 0.3], [1.10, 0.30, 1.0], [2.70, 0.45, 0.2]], "subject": "cube0", "entry": "Sim() and Runner(sim, 'pick') from r6sim/scripts.py"},
            "engine": {"mujoco": mujoco.__version__, "numpy": np.__version__, "pillow": PIL.__version__,
                       "python": sys.version.split()[0], "renderer": mujoco.GLContext.__module__,
                       "ffmpeg": subprocess.check_output(["ffmpeg", "-version"], text=True).splitlines()[0]},
            "clock": {"fps": FPS, "frameCount": len(result["frames"]), "durationSeconds": result["duration"],
                      "physicsTimestepSeconds": float(sim.m.opt.timestep),
                      "sampling": "Frame 0 is physics time 0. Each media timestamp maps to the nearest integer physics tick. The two images and sensor readings share that state. No interpolation or retiming.",
                      "posterFrame": 0},
            "layout": {"width": 2 * SIDE, "height": SIDE, "leftXRangeInclusive": [0, SIDE - 1],
                       "rightXRangeInclusive": [SIDE, 2 * SIDE - 1], "textOverlays": False, "audioStreams": 0},
            "gripperCamera": {"sensorPixels": [240, 240], "source": "r6sim.camera_look.render_gripper_camera(realistic=True)",
                              "capture": "grip_cam, stock mirrored output, upstream white balance, blur and noise (seed 11). Bilinear 3x display enlargement."},
            "externalCamera": {"type": "front three-quarter tracking camera", "sidePixels": SIDE,
                               "aim": "Car plus 0.46 times the field-XY vector to cube0, at 0.074 m above field level.",
                               "azimuthDeg": "224 plus chassis heading in degrees", "elevationDeg": -23,
                               "distanceM": "0.62 + 0.75 × max(0, planar car-to-cube distance − 0.14)",
                               "tone": "Display luminance 0.955 × Y^0.77, with a common gain across channels. Scene materials, light and physics use the pinned source."},
            "telemetry": {"t": "Media timestamp in seconds", "simT": "Physics timestamp in seconds",
                          "phase": "Mechanism script step active at the frame, including while actuators move to their targets.",
                          "tofMm": "Modeled ray-cone sensor returns in millimetres, seeded noise 0. null means no return, including during motion.",
                          "pitchDeg_jawLeftDeg_jawRightDeg_paddleDeg": "Actual simulated joint positions from qpos, in degrees.",
                          "speedMps": "Magnitude of simulated chassis forward and lateral velocity, in metres per second.",
                          "bodyVelocityMps_turnRadPerSec": "Local forward/lateral velocity and yaw angular velocity.",
                          "wheelActualRps": "Four wheel joint velocities in revolutions per second.",
                          "fieldPose_targetCube": "Simulation ground truth. lowestPointMm measures the lowest oriented cube corner relative to the zero-height field plane.",
                          "command": "Script requests and drivetrain targets separate from simulated physical states."},
            "verification": {"simulatorAndCadGitBlobDigestSha256": INPUT_DIGEST,
                             "inputGitBlobIds": input_files,
                             "sampledQposFloat64LeSha256": pose_hash,
                             "nativeCameraRgb24SequenceSha256": camera_hash,
                             "scriptSha256": sha256(Path(__file__)),
                             "sha256": {name: sha256(work / name) for name in names[:-1]}},
            "reproduce": "python -I -B record_mujoco_pickup.py --simulator /path/to/MEAM5100-final/tools/sim/mujoco3d --output /path/to/new-directory",
        }
        write_json(work / names[-1], source)
        for name in names:
            (work / name).replace(output / name)
    print(f"Wrote {len(result['frames'])} synchronized frames ({result['duration']:.3f} s).", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--simulator", required=True, type=Path, help="Pinned tools/sim/mujoco3d directory")
    parser.add_argument("--output", required=True, type=Path, help="Directory for the film, poster and data")
    options = parser.parse_args()
    record(options.simulator, options.output)
