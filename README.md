# Affordarium

*Simulation and Embedded Vision for Low-Cost Mobile Manipulation*

Affordarium documents a Penn Engineering team's R6 mecanum robot. The project site pairs its field simulator and embedded camera with robot photographs, mechanical drawings and measurements taken on the competition field.

- [Watch the project film](https://zilangchen.github.io/affordarium/#summary)
- [Explore, explode and download the v5 assembly and its individual parts](https://zilangchen.github.io/affordarium/fabrication.html#assembly)
- [Identify the installed electronics and trace the two I²C buses](https://zilangchen.github.io/affordarium/electronics.html#i2c)
- [Play the MuJoCo pickup, full lap and beacon-selected basket delivery alongside the 840-trial results](https://zilangchen.github.io/affordarium/simulation.html)
- [Follow the lap rewrite through its dated milestone films](https://zilangchen.github.io/affordarium/simulation.html#lap-iterations)
- [Compare two manual ramp crossings against wheel, range and Vive readings](https://zilangchen.github.io/affordarium/field.html#ramp-crossings)
- [Replay the flat-ground mecanum strafe at full recording resolution](https://zilangchen.github.io/affordarium/field-replay/)
- [Read the team's build journal](https://zilangchen.github.io/affordarium/development.html#build-journal)
- [Compare raw pixels, human labels and host model output on the gripper camera's field images](https://zilangchen.github.io/affordarium/vision.html#explorer)
- [Read the deployment guide](https://zilangchen.github.io/affordarium/docs.html)

## Run the published site locally

From the root of this website repository, start a static server.

```sh
python3 serve_preview.py . --port 8000
```

Open [the local site](http://127.0.0.1:8000/) in a WebGL 2 browser. The videos, browser models, final assembly downloads and data exhibits are bundled with the site. Pinned links into the team's development repository require team access.

Zilang Chen · Xi Chen · Hengrun Zhao
