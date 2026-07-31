# NULL — The Number Zero: Game Roadmap

> Handoff document for AI models. How the game works and where to take it.

## Project Overview

Minimal monochrome action-roguelite. Top-down 2D, math/ledger aesthetic
(black on white, Times New Roman). Canvas 1000×700, single `<canvas>`.
Runs on `file://` — no server needed. The player is the numeral **0**;
enemies are numbers with math symbols. Every 5th wave is a boss with a
math-operator theme (+, −, ×, ÷, ?).

## Build Pipeline

Zero dependencies, no bundler. `build.js` concatenates source modules in
ORDER, strips `import`/`export` lines, and writes the shipped bundle
`js/game.js` (the only file `index.html` loads). The build fails loudly if
an input file is missing or any `import`/`export` survives stripping.
`npm run build` = `node build.js`; tests run with `npx vitest run`
(vitest + happy-dom, setup in `js/__tests__/setup.js`).
**Never hand-edit `js/game.js`.**

## Module Map

| Module | Responsibility |
|--------|----------------|
| `js/canvas.js` | Canvas setup, exports `ctx`/`W`/`H` |
| `js/camera.js` | Camera shake/zoom |
| `js/utils.js` | RNG, math helpers |
| `js/state.js` | Singleton `state` — the ONLY cross-module contract; every `state.*` prop is declared here |
| `js/audio.js` | Web Audio sound effects |
| `data/lore.js` | Barks, ledger fragments, rest flavor, boss dialogue |
| `data/enemies.js` | `ENEMY_TYPES` (19 types, single source of truth for stats), unlock waves, anomaly modifiers, fonts/symbols |
| `data/characters.js` | `CHARACTERS` roster |
| `data/keys.js` | Key bindings |
| `js/effects.js` | Particles, floating text, projectiles, zones |
| `js/hazards.js` | Environment hazards (spikes, grids, gravity, arena) |
| `js/powerups.js` | Pickups, powerups, ledger fragment pickups |
| `js/enemy-utils.js` | K-tier scaling (`getHpMult`/`getDamageMult`), `pickEnemyType` (weights + unlock waves from data) |
| `js/enemy.js` | `Enemy` (data-driven stats), AI, skills, death/absorb |
| `js/enemy-projectile.js` | Enemy projectiles |
| `js/boss.js` | `Boss` (5 identities, phase shifts, wave 5/10/15/20/25) |
| `js/katana-player.js` | `KatanaPlayer` — Katana-Zero combat: pistol, sword combo, counter strike, dodge, jump |
| `js/player.js` | Thin `Player extends KatanaPlayer` |
| `js/wave.js` | Wave lifecycle (idle/active/rest), spawning, boss waves |
| `js/ui.js` | HUD, menus, codex, achievements, boss nameplate |
| `js/main.js` | Game loop, input, update/draw order |

## Gameplay

- **Combat:** Katana-Zero-style — pistol (LMB), 3-step sword combo (RMB),
  dash with perfect-dodge counter window (SPACE), jump, buffs.
- **Progression:** absorb enemies to grow value; K-tier scaling
  (`1.15^(kills/10)` HP × `…^0.4` damage on non-fodder). Elite spawns on
  tier % 3 with 50% chance. Rest between waves (2s), flavor text by value.
- **Waves:** enemies per wave scale up; boss every 5th wave (The Adder,
  The Subtractor, Multiplier Court, The Divider, UNDEFINED). Modes:
  normal (boss gates), endless, daily (seeded RNG).
- **Meta:** 20 ledger fragments (Codex), achievements, characters
  (0, 1, −1, ½, i) unlocked by wave/fragments.

## Current Direction

The Katana-Zero restructure (July 2026) purged the dead operator/relic/
choice-screen systems (~1,700 lines). Test suite locks live behavior with
zero skipped tests. Remaining roadmap candidates: Phase C operator-style
mastery, character balance, build trees — all PENDING, none scheduled.
