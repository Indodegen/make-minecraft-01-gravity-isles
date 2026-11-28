# GRAVITY ISLES

[![make.fun · Make Minecraft (with a twist!)](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01)
[![rank](https://make.fun/badge/make-minecraft-01/Indodegen/make-minecraft-01-gravity-isles/rank.svg)](https://make.fun/bounty/make-minecraft-01)
[![reward](https://make.fun/badge/make-minecraft-01/Indodegen/make-minecraft-01-gravity-isles/reward.svg)](https://make.fun/bounty/make-minecraft-01)

Entry for the make.fun bounty **[Make Minecraft (with a twist!)](https://make.fun/bounty/make-minecraft-01)**,
built in one Freebuff session.

A first-person voxel sandbox in the browser. Two islands float in a starry void:
a green ground isle below, and a second isle hanging upside down above it. Walk
into a gravity well — or take a crystal — and you fall the other way, onto the
ceiling isle, where you stand upside down and build on its underside.

The twist is gravity. A good build is not a tower on one island: it is a route
between the two, and the score pays for blocks set on the sky isle.

**Goal:** gather 8 gravity crystals — 4 on the ground isle, 4 under the sky isle.
Score = crystals + blocks placed, plus a sky bonus for every block set high.
The HUD always names the island that still holds crystals, and a shard compass
turns towards the nearest one and gives its distance, so the goal keeps pulling
you across the gravity line.

A well fires once as you step into it and then cools down, visibly, until you
leave its ring — a flip can never ping-pong while you stand on one. Taking a
shard is the other way to travel: every crystal you pull free flips gravity and
turns the HUD's anchor pill over, which is why the last four are always a trip.

Fall off either island's edge into the void and the run ends. The fall and win
cards both restart a fresh world in one press, straight into play.

## Play

`node serve.ts`, then open <http://localhost:8080> in desktop Chrome. The game is
plain static files under `game/`; it loads Three.js from its own vendored copy and
makes no network requests, so it also plays offline.

**Controls**

| Input | Action |
| --- | --- |
| WASD / arrows | walk |
| Mouse (click to capture) | look |
| Space | jump; in water, hold to swim up |
| Shift | sprint |
| Left click / hold | mine the highlighted block |
| Right click / hold | place the selected block |
| 1–7 | pick mossweed, loam, slate, barkwood, fanleaf, glowshard, nightsoil |
| Enter | start from the title screen |
| R | restart from the fall or win screen (new seed, straight into play) |

Holding a mouse button repeats at a comfortable cadence, so a jetty or a mined
trench is one gesture rather than a stream of clicks. The crosshair turns gold
when a block is in reach, and the outline fades at the edge of the arm. Footsteps,
landings and lake splashes are synthesised too, so the isles answer underfoot.

## The blocks

All faces and every icon are painted pixel by pixel at load time.

| Block | Where it comes from | Sounds like |
| --- | --- | --- |
| Mossweed | the green skin of the ground isle | soft loam |
| Loam | the soil under the moss | soft loam |
| Slate | the rock keel of both isles | a stone crack |
| Barkwood | tree trunks and the jetty planks | a wooden knock |
| Fanleaf | the tree canopies | a leaf rustle |
| Glowshard | embedded outcrops; lights a build | a stone crack |
| Nightsoil | the sky isle's purple underside | a stone crack |
| Aquareed | the lake, not placeable | a wet splash |

## How it is made

All code and art here were written for this entry. Block textures are painted
pixel by pixel onto an offscreen atlas at load time; every sound is synthesised
with WebAudio; the terrain is built from seeded value and ridge noise, so the
same seed always rebuilds the same isles. No Minecraft names, textures, sounds or
levels are used anywhere.

```
game/index.html      page, HUD and screens (title, paused, fell, won)
game/src/main.js     bootstrap, game loop, input, scoring, gravity flips
game/src/world.js    chunked voxel grid, terrain, lake, sky isle, mesher
game/src/player.js   box physics, walking, jumping, swimming, flipping
game/src/raycast.js  voxel ray cast for the mining/building target
game/src/blocks.js   the block registry and the hotbar
game/src/textures.js procedural texture atlas, cube icons, glow sprites
game/src/noise.js    seeded random, smooth/ridge noise, angle helpers
game/src/scenery.js  sky, far isles, crystals, wells, debris
game/src/audio.js    procedural WebAudio voices
game/src/hud.js      DOM HUD, shard compass and screens
game/src/shots.js    deterministic staging for the screenshots
game/vendor/         Three.js r149 (vendored, minified build)
```

The world is chunked into 16×16 columns. A chunk is re-meshed only when a block
inside it changes, and only faces that touch air or water are emitted; neighbour
lookups inside a chunk read its byte array directly. Player physics is a solid
axis-aligned box stepped in small sub-steps, with coyote time, a jump buffer and
gravity that can point either way. The shard compass compares the target heading
with the camera yaw, and the mouse is inverted while upside down, so "up" keeps
meaning up to the player on both isles.

## Screenshots

Real renders of the game's own code, staged with `?shot=title|mine|flip|ceiling`
(see `shots.json` and `node tools/capture.mjs`, which re-encodes each capture
until it fits the gate's 256 KiB cap):

1. `1-title.jpg` — title screen and how-to-play (the cover)
2. `2-mine.jpg` — a jetty on the lake, its middle span mined out
3. `3-flip.jpg` — caught mid-flip over the void: anchor UP, the fall card, and
   both isles behind it
4. `4-ceiling.jpg` — standing upside down on the sky isle, ground isle overhead

## Hand-in

`main.ts` copies `game/` and `screenshots/` to the output directory and writes
`dossier.json` with the kit's unchanged library. Run it locally with:

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Dev tools

The `tools/` scripts are development aids, not part of the game. They all use
the direct Chromium binary at `/opt/meta-chromium/chrome` and expect
`node serve.ts` to be running on port 8080 (override with `GI_URL`).

| Tool | What it does |
| --- | --- |
| `capture.mjs` | re-shoots every scene in `shots.json` into `screenshots/` |
| `chrome.mjs` | shared Chromium launch/open/wait helpers the other tools import |
| `smoke.mjs` | loads one staged scene, reports errors and writes a PNG |
| `play.mjs` | end-to-end run: start, pick, jump, mine, place, flip, fall, restart, win |
| `phys.mjs` | headless physics assertions for floor, jump, ceiling, swimming |
| `map.mjs` | ASCII plan of both isles' solid columns |
| `probe2.mjs` | lake rim and sky-underside numbers for a capture pose |
| `probe-tmp.mjs` | surface heights around the lake for a capture pose |
| `lake.mjs` | ASCII water map and the staged jetty site |
| `shore.mjs` | height profile from the lake centre to the island centre |
| `pose.mjs` | applies candidate poses to a staged scene and writes PNGs |
| `tune.mjs` | like `pose.mjs`, but also moves a free camera and can hide the UI |
| `_dbg.mjs` | low-level chunk write probe |
| `_jumpcheck5.mjs` | deterministic jump-buffer and coyote-time check |

## Licence

MIT. See [LICENSE](LICENSE).
