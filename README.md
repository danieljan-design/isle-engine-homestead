# Isle Engine: Homestead

**[Play it in your browser](https://homestead.noxestudio.com/)**. Best in Chrome or Edge on a computer.

A pixel-art 3D world that runs in the browser. The Homestead is a cozy farm on a floating island: a cottage with a
porch, a garden, a coop and its hens, sheep, a windmill, a pond fed by falls off the mountain, and woods all around.
You play the farmer or the cat, or fly a free camera, and the island runs through its days, weather and seasons with
sound made entirely in code. Twelve Easter eggs are hidden around it.

It is built on the Isle Engine, a small renderer on top of [three.js](https://threejs.org) that draws real 3D at a low
resolution with banded light, dithering and a fixed palette, so every frame reads as pixel art.

![The whole island by day](screenshots/island-day.png)
![The farm at dusk](screenshots/farm-dusk.png)
![The farm in winter](screenshots/farm-winter.png)

## Run it

There is no build step and nothing to install. You need Python 3 and a recent Chrome, Edge or Safari. three.js and the
fonts load from public CDNs, so you need to be online the first time.

```bash
python3 tools/serve.py
```

Then open http://localhost:5200 and click or press a key to start the sound. To use another port, pass it in:

```bash
python3 tools/serve.py 8080
```

Any static file server works. `tools/serve.py` is there because it turns off browser caching, so edits to the code
show up on reload.

## Controls

Press **H** in the game for the full list.

| Keys | What they do |
| --- | --- |
| W A S D or arrows | Move, or pan in free camera |
| Shift | Run |
| E | Use what is next to you |
| Space | Jump, as the cat |
| 1 2 3 | Farmer, cat, free camera |
| Tab | Next mode |
| [ and ] | Turn the view |
| + and - or the mouse wheel | Zoom |
| Drag or click | Pan the free camera, use things |
| T | Next time of day |
| F | Next weather |
| Y | Next season |
| Shift with T, F or Y | Step back |
| , and . | An hour back or forward |
| L | Let the day run |
| M | Sound on or off |
| P | Save a PNG |
| U | Hide the interface |
| H | Help |
| Esc | Close a panel |

Easter eggs you find are saved in the browser's local storage.

## URL options

Add these after the address, for example `http://localhost:5200/?hour=21&season=3&weather=snow`.

| Option | What it does |
| --- | --- |
| `hour=21` | Start at that hour (0 to 24) |
| `season=2` | Start in that season (0 spring, 1 summer, 2 autumn, 3 winter) |
| `weather=rain` | Start in that weather: `clear`, `cloudy`, `rain`, `storm`, `fog` or `snow` |
| `x=-14&z=1` | Point the camera at that spot on the ground |
| `ppu=16` | Camera zoom (pixels per metre) |
| `az=135` | Camera angle in degrees |
| `px=3` | Size of one art pixel on screen |
| `only=terrain,flora` | Build only those parts of the island |
| `skip=life,sound` | Build everything except those parts |
| `shot=1` | Hide the interface |

The parts are `terrain`, `water`, `flora`, `buildings`, `props`, `life`, `sky`, `characters`, `eggs` and `sound`.

## What is in here

| Path | What it is |
| --- | --- |
| `index.html`, `app.js` | The page and the frame loop |
| `engine/` | The renderer: core, materials, shaders, palette, light, time and weather, ground, particles, camera |
| `scenes/homestead/` | The world: layout, terrain, water, flora, buildings, props, life, sky, the farmer and the cat, Easter eggs, sound |
| `ui/` | The on-screen interface |
| `tools/` | The dev server and optional tools, see below |
| `screenshots/` | The images in this README |

Code comments sometimes point to design notes under `docs/`. Those notes are not part of this repo.

## Tools

All optional. They need Node 22 or newer and Google Chrome, and the server above running in another terminal. Set
`CHROME` if Chrome is not in the usual place, and `ISLE_PORT` if the server is not on 5200.

- `node tools/shot.mjs --out exports/review/shot.png` saves a still of the island from headless Chrome. Add
  `--q "hour=21&season=3"` for URL options.
- `node tools/capture.mjs level-farm-day-to-night` renders the example clip in `tools/capture/shots/`, a day to night
  time-lapse over the farm, to `exports/x/videos/`. Copy that file to script your own shots, and run
  `node tools/capture.mjs --list` for the sizes.

Everything the tools write goes to `exports/`, which is git-ignored.

## Credits

Made by Daniel Jankulovski, [Noxe Studio](https://noxestudio.com).

Built with [three.js](https://threejs.org) (MIT). The interface uses Nunito, Outfit and IBM Plex Mono from Google Fonts.

## Licence

MIT. See `LICENSE`.
