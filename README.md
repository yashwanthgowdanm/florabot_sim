# FloraBot

A plant pot on wheels that drives itself to sunlight, water and its charger, and shows how it feels on a small face.

![FloraBot in the simulator](docs/preview.jpg)

**Watch:** [demo video](video/florabot-demo.mp4) · **Try:** open `index.html`, or [online](https://yashwanthgowdanm.github.io/florabot_sim/) once GitHub Pages is on (below)

## Put it online

1. In this repository, open **Settings → Pages**.
2. Under *Build and deployment* pick **Deploy from a branch**, then `main` and `/ (root)`. Save.
3. After a minute or two the simulator is at <https://yashwanthgowdanm.github.io/florabot_sim/>.

There is no build step and no server. `index.html` also works by double-clicking it on your own computer.

## What visitors can do

- Pick a plant (five species, or their own), a room, a person's routine, the weather and the battery size
- Turn up the sensor noise and watch the robot lose its place and recover
- Switch between the original paper's rules and version 2
- Water it, pat it, pick it up, or click the floor to send the person somewhere
- Run ready-made scenarios, including the paper's A, B and C
- Copy a link to their exact setup, and download the data as CSV

## What is in here

| Path | What it is |
|---|---|
| `index.html`, `style.css` | The simulator page |
| `js/core.js` | The robot's brain: plant model, decisions, emotion, position filter, route planner |
| `js/world.js` | The simulated home, person, sensors and robot body |
| `js/view3d.js`, `js/ui.js` | 3D view, controls and charts |
| `firmware/` | ESP32-S3 program (PlatformIO). `florabot_core.hpp` is the same brain in C++ |
| `hardware/` | Parts list and pin map |
| `docs/BUILD.md` | Assembly, wiring, calibration, first drive |
| `docs/PAPER_REVIEW.md` | What was checked in the paper, what to correct, what changed |
| `tests/` | `npm test`, and `npm run experiments` for the comparison table |
| `original/` | Where it started: the thesis paper (`Florabot.pdf`) and the MATLAB simulation. Run `plant_bot_with_emotions.m` in MATLAB and pick a plant |
| `tools/` | `make_map.js` copies a simulated room into the firmware; `film.py` makes the video |

## Tests

`npm test` needs Node, and `g++` for part 2. It has no packages to install.

1. Rebuilds the paper's three 24-hour scenarios and checks the published figures.
2. Feeds about 31,000 random cases to the JavaScript and C++ brains and compares the answers.
3. Runs 135 homes for three simulated days each (405 days) and checks that no battery dies, no plant is abandoned and no robot stays stuck.

## Status

The simulator and tests run. The firmware compiles and links for the ESP32-S3, but **has not yet run on a physical robot**. Expect to calibrate the soil probe, camera and motors.

Numbers marked as design defaults (light needs, power use, the extra species) are starting points, not measurements.

## Credits

FloraBot concept, original paper and MATLAB simulation: Yashwanth Gowda, Master of Applied Engineering thesis project. The [original version](https://github.com/yashwanthgowdanm/florabot_sim/tree/d9f92def0d71121616ed8e0c67c873664008463d) with its charts and videos is in this repository's history. 3D drawing uses [three.js](https://threejs.org) (MIT, see `vendor/three.LICENSE`).
No licence is set for the project itself yet. Add a `LICENSE` file if you want others to reuse it.
