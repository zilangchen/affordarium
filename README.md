# Affordarium

*Simulation and Embedded Vision for Low-Cost Mobile Manipulation*

Affordarium documents a Penn Engineering team's R6 mecanum robot. The project site pairs its field simulator and embedded camera with robot photographs, mechanical drawings and measurements taken on the competition field.

- [Watch the project film](https://zilangchen.github.io/affordarium/#summary)
- [Compare the interactive assembly with the real robot](https://zilangchen.github.io/affordarium/#assembly)
- [Identify the installed electronics and trace the two I²C buses](https://zilangchen.github.io/affordarium/electronics.html#i2c)
- [Play the dual-view MuJoCo pickup with synchronized wheel, jaw and range readings](https://zilangchen.github.io/affordarium/#simulation) and [replay a five-waypoint navigation run](https://zilangchen.github.io/affordarium/field.html#drawn-route)
- [Read the team's build journal](https://zilangchen.github.io/affordarium/development.html#build-journal)
- [Explore the field data](https://zilangchen.github.io/affordarium/field.html) and [gripper-camera exposures](https://zilangchen.github.io/affordarium/vision.html)
- [Read the deployment guide](https://zilangchen.github.io/affordarium/docs.html)

## Run the published site locally

From the root of this website repository, start a static server.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [the local site](http://127.0.0.1:8000/) in a WebGL 2 browser. The videos, browser models, final assembly downloads and data exhibits are bundled with the site. Pinned links into the team's development repository require team access.

Zilang Chen · Xi Chen · Hengrun Zhao
