# LIGHTTRAIL GP — drift to pave boost roads for everyone · 12 seeded tracks · 24 AI rivals · 8 comeback items · 3-lap cup

[![make.fun](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/hudobeld/lighttrail-gp/rank.svg)](https://make.fun/badge/best-kart-racer-game-20261222-1600/hudobeld/lighttrail-gp/rank.svg)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/hudobeld/lighttrail-gp/reward.svg)](https://make.fun/badge/best-kart-racer-game-20261222-1600/hudobeld/lighttrail-gp/reward.svg)

**The mechanic:** drifting lays a glowing light trail that acts as a boost strip — for you *and* for every rival who rides it. Every drift is a choice: boost myself, or pave the road for my chasers? Paint a fast line through a corner and the pack behind you gets it free for ~8 seconds, until it fades. The trail-eraser item exists precisely because of this.

## What's in the race

- **12 seeded tracks** — a procedural generator builds each circuit from its seed (same seed, same track, every time): centreline spline, racing line, kerbs, boost pads, item-box rows and one gravel **shortcut** chord per track. Pick from the track-select screen, which shows every circuit's mini-map, seed, bend count and length.
- **24 AI rivals** on a 25-kart grid — they follow the racing line with personal lanes, brake for curvature, drift corners (painting trails of their own), hunt your light trails for a free boost, dodge oil slicks, fire items with intent, and rubber-band gently so the pack stays a race.
- **8 items** from `?` boxes, weighted by position so the tail gets comebacks and leaders get defence: **Turbo, Shield, Slick, Rocket** (homing), **Magnet** (drags the kart ahead back), **Star** (invincible), **Shrink** (slows everyone ahead), **Eraser** (wipes rival trails). The HUD panel shows what your item will do — and to whom — before you fire it.
- **3-lap cup races** — lap/position tracking, countdown, finish order, cup points that carry across races, results and standings.
- **Feel:** drift with intent (hold + steer, charge, release for a mini-turbo), trail-riding boost that reads instantly, hits spin you exactly once then brief invulnerability stops chain-stuns, off-track drag, boost pads, particles, screen shake, and a WebAudio engine synth (no audio files).
- **HUD:** big position/lap, gap-to-ahead/behind + item-intent panel, minimap with all 25 karts, speedometer, drift-charge / "ON LIGHT TRAIL — BOOST!" readout.

## Controls

| Key | Action |
|---|---|
| Arrows / WASD | Drive and steer |
| Shift / Space (while steering) | Drift — lays your light trail, release for mini-turbo |
| E / Ctrl | Use item |
| R | Restart race |
| P | Pause |
| M | Mute |
| Esc | Track select |
| Enter | Race / next cup race |

## Run it

Static files, no build, no network: serve `game/` (or run `node serve.ts` in this repo and open http://localhost:8080). Screenshot staging scenes: `?shot=1` cover pack, `?shot=2` item chaos, `?shot=3` track select, `?shot=4` results.

## Source layout

One clear job per file, all under `game/`:

- `main.js` — game state, race loop, laps/positions, items in flight, cup points, screenshot staging
- `track-gen.js` — seeded procedural circuits: spline, racing line, item rows, boost pads, shortcut
- `kart-physics.js` — arcade handling: acceleration, drift + mini-turbo, boost states, one-spin hits
- `ai-racers.js` — the 24 rivals: racing line, trail hunting, slick dodging, item intent, rubber-banding
- `light-trails.js` — the signature trail field: laying, fading, ride checks, erasing, glow rendering
- `items.js` — the 8 item definitions, position-weighted comeback rolls, HUD intent lines
- `render-track.js` — world drawing: pre-rendered circuit, karts, item boxes, slicks, rockets
- `hud.js` — position/lap, gap + item panel, minimap, speedometer, track select, results
- `sound.js` — WebAudio engine hum and one-shot effects, no audio files

MIT licensed; see `LICENSE`.
