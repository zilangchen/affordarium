# Showcase films, on-car build 7e4e12b2 (2026-12-05)

All runs: firmware 7e4e12b2 (p7ar2h), simulator 63k0yi 3805ec01, layout random-wall (three pails against random walls), real-like ToF model (--tof real), Vive on, 25 fps, rendered by tools/sim/mujoco3d/render_review.py. Picked as the fastest run with zero counted contacts from a sweep of 8 runs per task (12 for beacon-to-goal, 6 for the match).

| File | Task | Home / seed | Time | Result | Contacts |
|---|---|---|---|---|---|
| points-blue-s0.mp4 | Three Vive points | blue / 0 | 18.2 s | 3/3 points | none |
| lap-red-s0.mp4 | Wall lap | red / 0 | 53.2 s | full lap, 4/4 gates | none |
| lowgoal-blue-s3.mp4 | Low goal | blue / 3 | 15.4 s | scored, red low goal | front at the notch (allowed) |
| highgoal-blue-s0.mp4 | High goal | blue / 0 | 21.1 s | scored, red basket | one rail touch while pushing the cube (allowed) |
| beaconread-blue-s3.mp4 | Read beacon | blue / 3 | 8.8 s | read 662 Hz | none |
| beacongoal25-blue-s2.mp4 | Beacon to valid goal, 25 Hz | blue / 2 | 20.9 s | scored, low goal | front at the notch (allowed) |
| beacongoal662-blue-s3.mp4 | Beacon to valid goal, 662 Hz | blue / 3 | 39.3 s | scored, high basket | one rail touch while pushing (allowed) |
| cubes-blue-s1.mp4 | Three cubes to the low goal | blue / 1 | 90.0 s | 3/3 | at the notch only (allowed) |
| match-blue-s0.mp4 | Full match, 662 Hz beacon (video at 2x) | blue / 0 | 180 s | 1 low + 2 high | notch and rail-push only (allowed) |

Sweep pass rates on this layout with Vive: lap 8/8, points 8/8, low goal 8/8, high goal 8/8, beacon read 8/8, beacon to goal 12/12, three cubes 2/8 all three in (the rest 1–2 of 3 by the 95 s limit), full match 6/6 scored (0–1 low, 1–2 high).

## Re-rendered with the website car (7 December 2026)

Seven films above were re-rendered with the same firmware, simulator, layout and seeds; only the car's look changed (the website GLB with the Penn shield and red lens recess, simulator 63k0yi cde3ab63 `assets/car_v6`, physics unchanged). Results now: points 18.2 s (same), lap 52.4 s (was 53.2), low goal 15.4 s (same), high goal 21.1 s (same), beacon read 8.8 s (same), beacon to goal 25 Hz 21.0 s (was 20.9), 662 Hz 41.6 s with one allowed rail push and one light scrape (was 39.3 s). Runs with the camera in the loop are not bit-for-bit repeatable, so small timing differences appear.

The full match was re-run with the website car on blue seeds 0, 2 and 3 (seed 1 came out 1 low + 1 high this time). Seed 0 scored 1 low + 2 high and is now the film, `match-blue-s0.mp4`: 6 counted contacts (notch once, rail three times while pushing, two light scrapes). Seeds 2 and 3 scored 0 low + 2 high.

Three cubes was re-rendered with the website car on blue seed 1 (the film): 3/3 in 92.0 s, touching only the basket notch (was 90.0 s). Seeds 0 and 2–7 were also run; none got all three in within 90 s (seed 7 did at 94.6 s, the rest scored two), so this build sits right at the 90 s edge on this layout.
