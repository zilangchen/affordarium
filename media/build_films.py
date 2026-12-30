#!/usr/bin/env python3
"""Films for the Overview's Ability scene: two files a film, made from the recorded original, which stays as it is
(the other pages play it and offer it as a download).

  <film>-overview.mp4      true speed, a key frame every second, so a seek mark lands on its time at once
  <film>-overview-4x.mp4   four times the speed: every fourth frame, a key frame every half second of its own time

Why a second file: at playback rate 4 a browser may show nothing but key frames (Safari's engine did: the originals
have one every 8 to 10 s, so the picture stood still for seconds while the clock ran on). The 4× choice on the page
therefore plays the second file at rate 1; scenes.js counts its time times four.

  python3 media/build_films.py            make the files that are missing or older than their original
  python3 media/build_films.py --all      make them all again
Needs ffmpeg with libx264."""
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REAL, SHOW = "media/real-car/2026-12/", "simulation-results/iterations/2026-12-05-showcase-7e4e12b2/"
FILMS = [REAL + "wall-lap", REAL + "high-basket", REAL + "cube-hunt", SHOW + "highgoal-blue-s0", SHOW + "cubes-blue-s1"]
COMMON = ["-an", "-c:v", "libx264", "-profile:v", "high", "-pix_fmt", "yuv420p", "-preset", "slow", "-sc_threshold", "0", "-movflags", "+faststart"]


def rate(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate", "-of", "csv=p=0", path],
                         capture_output=True, text=True, check=True).stdout.strip()
    a, b = out.split("/")
    return round(int(a) / int(b))


def make(film, again):
    source = os.path.join(ROOT, film + ".mp4")
    fps = rate(source)
    jobs = [
        # true speed, shown at up to 600 px on a screen of twice the density: 1280 x 720
        (film + "-overview.mp4", ["-vf", "scale=1280:720:flags=lanczos", "-r", str(fps), "-g", str(fps), "-keyint_min", str(fps), "-crf", "27"]),   # crf 27 as the originals; a key frame every second makes the real films about half as heavy again
        # four times the speed: every fourth frame at the film's own frame rate, no B frames, 960 x 540
        (film + "-overview-4x.mp4", ["-vf", "select='not(mod(n\\,4))',setpts=N/(%d*TB),scale=960:540:flags=lanczos" % fps, "-r", str(fps),
                                     "-g", str(fps // 2), "-keyint_min", str(fps // 2), "-bf", "0", "-crf", "28"]),
    ]
    for name, how in jobs:
        target = os.path.join(ROOT, name)
        if not again and os.path.isfile(target) and os.path.getmtime(target) >= os.path.getmtime(source):
            continue
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", source] + how + COMMON + [target], check=True)
        print("%-90s %6.2f MB" % (name, os.path.getsize(target) / 1e6))


if __name__ == "__main__":
    for film in FILMS:
        make(film, "--all" in sys.argv[1:])
