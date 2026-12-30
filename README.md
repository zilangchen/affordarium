# Affordarium

*R6, a small robot car that finds cubes, picks them up and scores them on its own*

Affordarium documents a Penn Engineering team's R6 mecanum robot. The project site pairs its field simulator and embedded camera with robot photographs, mechanical drawings and measurements taken on the competition field.

The site opens on an [Overview](https://zilangchen.github.io/affordarium/) in seven scenes: the car, its task, the mechanical, electrical and algorithmic design, and the same tasks on the real car beside the simulation. The detail sits under five tabs: Overview, Robot, Results, Journal and Resources. Every page has a [Chinese edition](https://zilangchen.github.io/affordarium/index.zh.html).

- [Read the task, the scoring and the checkoff result in one scene](https://zilangchen.github.io/affordarium/#task)
- [Play the real car beside the simulation on the same task](https://zilangchen.github.io/affordarium/#ability)

- [Watch the 24-second climb](real-car.html#high-run) and [see the team’s checkoff and competition results](real-car.html#checkoff)
- [Check the field footage and test sources](evidence/competition.md) · [Explore V12.4 by subsystem](library.html#competition-sources)
- [Watch the project film](https://zilangchen.github.io/affordarium/#summary)
- [Drive the car in the browser](https://zilangchen.github.io/affordarium/simulation.html#live)
- [Explore, explode and download the v5 assembly, and find any part by name](https://zilangchen.github.io/affordarium/fabrication.html#assembly)
- [Identify the installed electronics and follow each part's power and signal routes in the connection diagram](https://zilangchen.github.io/affordarium/electronics.html#i2c)
- [Play the MuJoCo pickup, full lap and beacon-selected basket delivery](https://zilangchen.github.io/affordarium/simulation.html) and [read the 840 scored runs by task and level](https://zilangchen.github.io/affordarium/simulation-studies.html)
- [Watch the full lap around the course in simulation](https://zilangchen.github.io/affordarium/simulation-studies.html#lap-film)
- [Try the last-delivery decision](field.html#decision) with five positions and four time limits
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

Open [the local site](http://127.0.0.1:8000/) in a WebGL 2 browser. Open [the Chinese edition](http://127.0.0.1:8000/index.zh.html) from the same server. The videos, browser models, final assembly downloads and data exhibits are bundled with the site.

## Edit the site

The English pages are the source. After an edit, run the build steps that apply, from the root of the repository:

```sh
python3 stamp_site.py           # shared header and cache hashes in every English page
python3 theme/build_dark.py     # theme/dark.css from the light stylesheets (needs tinycss2)
python3 i18n/build_zh.py        # the Chinese pages and the search index; lists text without Chinese
python3 i18n/check_sync.py      # fails if English and Chinese pages are out of step
python3 media/build_films.py    # the Overview's films at true speed and at 4× (needs ffmpeg)
```

Chinese text lives in `i18n/zh.json` (text in the pages) and `i18n/live-zh.tsv` (text written by scripts). `python3 i18n/check_sync.py --install` sets the check up as a pre-commit hook.

## License

- **Code** (the site's HTML, CSS and JavaScript, and the Python and other scripts) is under the [MIT License](LICENSE).
- **Content** (photos, videos, text, drawings, CAD files and data) is under [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/). Credit "Zilang Chen, Xi Chen and Hengrun Zhao, Affordarium" and link to this site.

Not covered by either license:

- The Penn Engineering and GRASP Laboratory logos in `brand/` are trademarks of the University of Pennsylvania.
- The Instrument Sans font in `fonts/` is under the SIL Open Font License (`fonts/InstrumentSans-OFL.txt`).
- The cube detector files in `vision/evidence/` (weights, ONNX and ESP32-S3 model) were fine-tuned from Espressif's [ESPDet](https://github.com/espressif/esp-detection), which is published under the GNU AGPL-3.0 and built on Ultralytics YOLO. They are not under MIT or CC BY; treat them under AGPL-3.0.
- Course materials and other third-party documents shown or linked here stay with their owners.

## Public scope

This repository contains the website, interactive exhibits, selected measurements and distributable design assets. The vehicle firmware, raw team records and course submission are maintained separately. The public [field guide](field.html), [test extracts](evidence/competition.md) and [file browser](library.html#source) work without team access.

To refresh the file browser after adding or updating downloads, stage the public files and run `python3 data/build_public_index.py` in this checkout. The catalog includes selected file types from the tracked website files. Review new files and their metadata before publishing.

Please use [GitHub Issues](https://github.com/zilangchen/affordarium/issues) for questions. Do not include device identifiers, network settings or personal details in a public report.
