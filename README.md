# Close the Elevator 🚪🧟

A 1-minute-5-second, first-person PS1-style horror game for the
[Minit Games](https://minit.studio) platform, built with the
[PlayCanvas](https://playcanvas.com) engine and the official
[`@minit-games/sdk`](https://www.npmjs.com/package/@minit-games/sdk).

You are trapped inside a descending elevator, staring at the door. Every floor
a foggy corridor appears: **1–3 normal people** walk out of the fog toward you,
then **zombies** follow. Let the people in and tap the big red **Close** button
before a monster reaches the doorway. A monster that gets inside takes one of
your saved survivors with it and slams the door automatically. The lift drops
to the floor below, and you go again. Save **10 people** before the **1 minute
5 seconds** run out — your score is simply how many people you saved (0–10).

```bash
npm install
npm run dev        # local dev server (http://localhost:5173)
npm run package    # build, verify, and write dist/close-the-elevator.zip
```

Upload `dist/close-the-elevator.zip` at [minit.studio](https://minit.studio).

## What is in the game

- **Elevator cabin** — first-person view at a wide (1.4 m × 2.3 m) sliding
  steel door with **a tall glass window in each door leaf** (the only glass in
  the cabin). Through the closed doors the player sees the corridor outside,
  the monsters hammering on the glass after being shut out, and — as the lift
  descends — the floor they are leaving sliding up past the windows while the
  next corridor (with its hanging floor sign) slides in from below. The solid
  metal walls carry grab rails, a live LED floor indicator sits above the door
  and buttons/plates sit on the piers beside it.
- **Five hand-built corridors**, picked at random (never the same twice in a
  row): *St. Jude's Ward* (hospital), *Maple Apartments*, *Parking P3*,
  *Blackwood Elementary* (school) and *Metro Line 9*. Each has its own
  textures, props, lighting colour, flickering lights, fog and a hanging
  entrance sign showing the floor number on both halves.
- **Seven Blender-built low-poly characters** — four survivors (office worker,
  nurse, grandma, kid) and three zombie-like monsters (walker, ghoul, brute).
- **PS1 presentation** — rendered at 384 px tall with nearest-neighbour
  upscaling, pixelated low-res textures, vertex-coloured faceted models,
  ~14 fps quantised character animation, scanline/vignette overlay, fog and
  eerie coloured lighting.
- **Original soundtrack** synthesised in code (`tools/gen-music.mjs`): a
  21-second D-minor loop with pulsing bass, minor pad, music-box melody,
  heartbeat and distant clanks, inlined as G.711 mu-law. All sound effects are
  synthesised live in `src/audio.js`.
- **Tutorial for first-time players** built around the first floor itself (no
  dialog): two people walk in, the Close button is locked until both are
  inside, then time freezes with a zombie standing in the corridor and the SDK
  tutorial finger + highlight point at the Close button. Closing the door locks
  the zombie out — it runs up and hammers on the door windows while the lift
  starts down — then the timed run starts on the floor below with a fresh 0/10
  counter and a full 1:05 clock.

## Config values

Declared in `public/meta.json`, read with `getConfigValue`. **Always strings**,
including `"false"` — coerce every one.

| Key | Type | Default | Effect |
| --- | --- | --- | --- |
| `seed` | number, 0–999999999 | `1337` | Random seed for corridor order, survivor counts (1–3), monster counts/speeds and which models appear |
| `sound` | boolean | `true` | Sound effects and ambience |
| `music` | boolean | `true` | Background music loop |

```
http://localhost:5173/?seed=42&music=false&tutorial=1
```

All gameplay randomness comes from a seeded `mulberry32` generator
(`src/rng.js`): the same seed always produces the same floors, people and
monsters on every device. The tutorial uses its own tiny RNG so its example
actors never shift what a seed produces in the timed run.

## Layout

```
index.html              page shell, HUD + Close button, CRT overlay, inline audio repair
src/main.js             SDK lifecycle, HUD, tutorial hint, scoring, input
src/scene.js            PlayCanvas world: elevator, sliding corridors, game state machine
src/characters.js       character factory + rigid-part animation
src/textures.js         procedural canvas textures + materials for every surface and corridor
src/rng.js              seeded RNG helpers
src/audio.js            one AudioContext: music loop, ambience and synthesised effects
src/assets/models.js    generated from Blender — geometry + palette for the 7 characters
src/assets/music.js     generated — the music loop as inlined mu-law bytes
public/meta.json        title, controls, logic, short description, config knobs
public/THIRD-PARTY-NOTICES.txt
blender/build_models.py Blender script that builds all characters and exports models.js
blender/close_the_elevator.blend  saved Blender source scene
tools/gen-music.mjs     synthesises the music loop and rewrites src/assets/music.js
tools/                  build, validation, offline + audio gates
```

`public/` is copied verbatim to the root of `dist/`, which puts `meta.json` and
the notices at the root of the ZIP where the console reads them.

## Rebuilding the models and music

- **Models**: open `blender/close_the_elevator.blend` in Blender, or run
  `blender/build_models.py` inside Blender (it was built with Blender 5.2 via
  the Blender MCP server). The script only touches its own
  `CloseTheElevator_Models` collection, saves the `.blend`, renders a contact
  sheet to `.cache/models_preview.png` and rewrites `src/assets/models.js`.
  Models are authored facing −Y in Blender and exported into PlayCanvas space
  `(x, z, -y)`; the game animates the six rigid parts (body, head, two arms,
  two legs) in code.
- **Music**: `npm run gen:music` runs `tools/gen-music.mjs`, which builds the
  loop from oscillators and periodic noise in plain Node (no samples, no
  network), checks the loop seam and rewrites `src/assets/music.js`.

## The three Minit SDK calls that matter

A Minit drop is one session: load → play → result. No title screen, no "tap to
begin", no replay menu — the host owns both ends.

| Call | When | Where |
| --- | --- | --- |
| `initializeSDK()` | once, at startup | `src/main.js` top |
| `loadingDone()` | the first interactive frame is on screen | in the update handler |
| `reportResult(score, { flavorText, userData: 'played' })` | once, when the run ends | `endGame()` |

The tutorial uses `shouldShowTutorial()` and `createTutorialOverlay()` (finger
+ highlight only, no modal text). `flavorText` is a short session stat rendered
by the host, and `userData: 'played'` retires the tutorial for returning
players. `onViewableChange` pauses the timer and simulation when the game is
not viewable. `sound`/`music` and `seed` are read from `getConfigValue`.

## Audio

The inline repair script at the top of `index.html` is the template's Minit app
audio repair and is load-bearing — keep it before the bundle. `npm run package`
will not produce a ZIP for a silent build:

```
host never states a volume : 0.22650  (must be audible)
host explicitly mutes      : 0.00000  (must be silent)
```

## Tools and configuration

Everything in `tools/` needs **Node 22 or newer** and a Chromium-based browser.
There is nothing else to install — the scripts use only Node built-ins.

**The browser.** The audio gate drives a real browser over the DevTools
protocol, so it needs one present. It takes the first that exists on disk
(Google Chrome, Microsoft Edge, Chromium — Edge ships with Windows), or set
`CHROME` to any Chromium build.

**On Windows**, PowerShell often blocks `npm.ps1`; use `cmd` or call Node
directly (`node tools/package.mjs`).

## PlayCanvas gotchas worth knowing

- **The light type is a string.** `addComponent('light', { type: ... })` wants
  `'omni'` / `'directional'` / `'spot'`, not the numeric enum.
- **`Geometry` holds plain data.** In PlayCanvas 2.x set `geo.positions`,
  `geo.normals`, `geo.uvs`, `geo.colors` (RGBA8 bytes for `Mesh.fromGeometry`)
  and `geo.indices`, then `Mesh.fromGeometry(device, geo)`.
- **Shared meshes need a reference.** `Mesh` is refcounted; meshes kept in a
  cache must call `mesh.incRefCount()` or they are destroyed as soon as the
  last entity using them is removed.
- **Set child transforms with `setLocalPosition`** when the parent moves (whole
  corridor groups slide past the doors during a descent), and remember canvas
  textures upload bottom-up unless created with `flipY: true`.
- **Cut-out decals need an opacity map.** A transparent canvas texture used
  with `alphaTest` on `StandardMaterial` also needs `opacityMap` pointing at the
  same texture (channel `'a'`), or alpha is ignored and the background renders
  opaque.
- **Modular startup.** `createScene()` uses `AppBase` + `AppOptions` with only
  the render, camera and light component systems, and no resource handlers.

## Platform rules this game is built around

- **Relative asset paths** (`base: './'`), no `crossorigin` on the entry script.
- **No network.** Nothing is fetched at runtime: models, textures and music are
  generated or inlined into the bundle. `tools/verify-offline.mjs` loads the
  built game and fails on any off-origin request.
- **Touch only.** Pointer events throughout, Close button ≥112 px, no hover and
  no keyboard requirement (Space/Enter also works on desktop as a bonus).
- **Portrait, any aspect ratio.** The HUD is anchored to the viewport with
  `clamp()` and safe-area insets; the camera's vertical FOV adapts so the
  doorway, corridor and both door windows stay framed.
- **Bundle size** ≈ 2.0 MB unzipped (≈ 750 KB zipped): PlayCanvas engine, SDK
  and feedback font, 7 models, procedural textures and the inlined music loop.
