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
| `data/enemies.js` | `ENEMY_TYPES` (37 types, single source of truth for stats), unlock waves, anomaly modifiers, fonts/symbols |
| `data/characters.js` | `CHARACTERS` roster |
| `data/keys.js` | Key bindings |
| `js/effects.js` | Particles, floating text, projectiles, zones |
| `js/hazards.js` | Environment hazards (spikes, grids, gravity, arena) |
| `js/powerups.js` | Pickups, powerups, ledger fragment pickups |
| `js/enemy-utils.js` | K-tier scaling (`getHpMult`/`getDamageMult`), `pickEnemyType` (weights + unlock waves from data) |
| `js/enemy.js` | `Enemy` (data-driven stats), AI, skills, death/absorb |
| `js/enemy-projectile.js` | Enemy projectiles |
| `js/boss.js` | `Boss` (13 identities, phase shifts, wave 5-65 plus endless rotation) |
| `js/katana-player.js` | `KatanaPlayer` — Katana-Zero combat: pistol, sword combo, counter strike, dodge, jump |
| `js/player.js` | Thin `Player extends KatanaPlayer` |
| `js/wave.js` | Wave lifecycle (idle/active/rest), spawning, boss waves |
| `js/ui.js` | HUD, menus, codex, achievements, boss nameplate |
| `js/main.js` | Game loop, input, update/draw order |

## Gameplay

- **Combat:** Katana-Zero-style — pistol (LMB), 3-step sword combo
  (mouse3, mouse2 fallback: 180°/180°/360° arcs, finisher knockback),
  dash with perfect-dodge counter window (SHIFT), jump (SPACE), buffs.
- **Progression:** absorb enemies to grow value; wave-based scaling
  (`min(1 + 0.12·wave², 100)` HP through wave 29, then `×1.03^(wave−29)`
  growth into endless — 2026-08-11 audit: the old flat cap made endless get
  EASIER; enemy damage × `…^0.4`, capped per hit at 60% of player max HP so
  no single hit one-shots) — flat 2-5 hit time-to-kill at every wave, no
  kills feedback loop. Elite spawns on tier % 3 (kills/10) with 50% chance
  from wave 5. Rest between waves (2s), flavor text by value.
- **Waves:** enemies per wave scale up; the original five bosses cover waves 5–25, endless bosses rotate through eight identities at waves 30–65, and the cycle repeats. W8 adds seven event compositions: LIMIT WAVE, ZERO HOUR, GOLDEN RATIO, MIRROR DIMENSION, TRANSCENDENTAL DRIFT, INVERSE SUMMER, and THE LEDGER. Modes: normal (ends at the wave-25 epilogue), endless (Continue Endless past wave 25), daily (seeded RNG), gauntlet, and weekly. Death and the wave-25 win both show the epilogue with restart.
- **Meta:** 20 ledger fragments, achievements, a 37-entry bestiary, the Exchange, Theorems, local leaderboards, and a 13-character roster unlocked by wave/fragments.

## Current Direction

The Katana-Zero restructure (July 2026) purged the dead operator/relic/
choice-screen systems (~1,700 lines). Waves 0–8 of the active expansion and
stabilization plans are implemented, with 1,118 tests, zero skipped tests,
seeded playthrough coverage, and generated-bundle validation. Remaining
roadmap candidates are optional Phase C operator-style mastery, further
character balance, and build-tree work; none is scheduled.
