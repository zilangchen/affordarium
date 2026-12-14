# Affordarium

*R6, a small robot car that finds cubes, picks them up and scores them on its own*

Affordarium documents a Penn Engineering team's R6 mecanum robot. The project site pairs its field simulator and embedded camera with robot photographs, mechanical drawings and measurements taken on the competition field.

- [Watch the 24-second climb](real-car.html#high-run) and [see the team’s checkoff and competition results](real-car.html#checkoff)
- [Try the last-delivery decision](index.html#decision) with five positions and four time limits
- [Check the field footage and test sources](evidence/competition.md) · [Browse the V12.4 code map](library.html#competition-sources)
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

Open [the local site](http://127.0.0.1:8000/) in a WebGL 2 browser. Open [the Chinese edition](http://127.0.0.1:8000/index.zh.html) from the same server. The videos, browser models, final assembly downloads and data exhibits are bundled with the site. Pinned links into the team's development repository require team access.

## License

- **Code** (the site's HTML, CSS and JavaScript, and the Python and other scripts) is under the [MIT License](LICENSE).
- **Content** (photos, videos, text, drawings, CAD files and data) is under [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/). Credit "Zilang Chen, Xi Chen and Hengrun Zhao, Affordarium" and link to this site.

Not covered by either license:

- The Penn Engineering and GRASP Laboratory logos in `brand/` are trademarks of the University of Pennsylvania.
- The Instrument Sans font in `fonts/` is under the SIL Open Font License (`fonts/InstrumentSans-OFL.txt`).
- The cube detector files in `vision/evidence/` (weights, ONNX and ESP32-S3 model) were fine-tuned from Espressif's [ESPDet](https://github.com/espressif/esp-detection), which is published under the GNU AGPL-3.0 and built on Ultralytics YOLO. They are not under MIT or CC BY; treat them under AGPL-3.0.
- Course materials and other third-party documents shown or linked here stay with their owners.

## Contact

Zilang Chen · Xi Chen · Hengrun Zhao — [zilang@engineering.upenn.edu](mailto:zilang@engineering.upenn.edu)
