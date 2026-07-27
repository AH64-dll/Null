# NULL — Katana Zero-style Gameplay Restructure: Execution Plan

**Date:** 2026-07-27
**Skill:** `null-katana-gameplay-restructure`
**Status:** Plan approved by execution order (user waived the interactive Section 9 gate via explicit "execute everything, do not stop" instruction). All Section 2 hard constraints and Section 8 comment-out strategy are honored.

## 0. Architecture notes (from exploration)

- `js/game.js` is a **generated bundle**. The real source lives in `js/*.js` + `data/*.js`. `build.js` concatenates source files (fixed ORDER) into `js/game.js`, stripping `import`/`export`. The browser loads ONLY `js/game.js` (`index.html` line 278). **Every edit to source MUST be followed by `node build.js` to regenerate `js/game.js`.**
- Tests (`js/__tests__/*.test.js`, run via `vitest`) import source modules directly. Green tests = source correctness.
- State is a single global `state` object (`state.js`). Enemies reference `state.player` and call `player.takeDamage(dmg)`, `player.hasRelic(id)`, read `player.value/hp/maxHp/charCfg/lifestealPct/killCounter`, etc. **The new player must keep this interface** so unchanged `enemy.js` keeps working.
- Old gameplay is monolithic inside `Player` (`js/player.js`) and wired through `main.js`/`wave.js`/`ui.js`. Operator-stance (Q), Infinity burst (E), Overflow (Shift), specializations, relics are **SKILLS** → commented out (Section 7).

## 1. Movement feel (Section 3) — decisions (FLAGGED placeholders)

The game is **top-down** (WASD on a 2D plane, enemies from all sides; no pre-existing gravity/jump). Katana-Zero's "jump arc" is implemented as a **Z-axis hop**:

- **Jump** → bound to **Shift** (the key previously held by the now-removed Overflow skill). Snappy high rise, faster fall. Grants brief i-frames. `placeholder`: apex ~70px, rise ~0.22s, fall ~0.15s, i-frames ~0.12s.
- **Dash** → **Space** (unchanged). `placeholder`: ~150px over ~0.12s, cooldown ~0.9s, i-frames ~0.18s.
- **Move** → **WASD**, faster/lighter than before. `placeholder` speed ~3.4 with snappy accel/decel.
- **Pistol** → **LMB**, **Sword** → **RMB** (unchanged bindings).
- These bindings are shown ONCE on the pre-game (start) screen and never during play.
- _Open question resolved by default (FLAGGED):_ jump key choice + all numeric values are placeholders for user tuning.

## 2. Combat (Section 4)

- LMB = pistol shot (ranged hitscan beam, reuses existing `LaserTracer`/particle visuals + `playGun`). `placeholder` cd ~0.18s.
- RMB = sword slash (melee arc, reuses `SlashTrail` + hit particles). `placeholder` cd ~0.32s.
- **Perfect Dodge kept as-is** (existing dash-near-enemy → `perfectDodgeWindow` + time dilation). During the window, the next LMB = empowered pistol shot, next RMB = heavy sword strike (counter-attack, Section 4).
- **Kill finisher**: triggered on **all** kills (FLAGGED open-question resolution) via a new `spawnKillFinisher(x,y)` effect built from EXISTING primitives (`ExpandingRing` + `SlashTrail` + particles) — no new art. Fired from the new weapon code when a hit kills.

## 3. Enemies (Section 5)

Add two clearly-themed Katana-Zero archetypes as NEW branches (old enemy logic untouched):
- `kMelee` — sword-wielding melee (approaches, slashes on contact).
- `kRanged` — pistol-wielding ranged (keeps distance, fires `EnemyProjectile`).
Both spawn from wave 1 alongside existing types. Data in `data/enemies.js`; behavior branches in `enemy.js`; selection in `enemy-utils.js`.

## 4. UI / HUD minimalism (Section 6)

- During play: show ONLY player health (HP bar). Hide enemy count, score, value bar, combo widget, relic tray, buff indicators, operator indicator, perfect-dodge banner text, skill cards for removed skills.
- NO controls overlay during play.
- Controls shown ONCE on the pre-game start screen (updated to jump/dash/pistol/sword).
- UI layout & assets unchanged (Section 2).

## 5. Skills (Section 7)

Comment out (do not delete) and disable all call-sites:
- Operator stance (Q swap) + wave operator-unlock texts.
- Infinity burst (E), Overflow (Shift) wiring.
- Specialization tree choice at milestones.
- Relic tray + relic grants (relics from pickups disabled).
`Player`/`KatanaPlayer` keeps `hasRelic()` as a no-op-ish compat shim so `enemy.js` doesn't break.

## 6. Legacy handling (Section 8)

Old `Player` class commented out wholesale in `js/player.js` (kept as reference). New gameplay in `js/katana-player.js`. Old movement/attack/dash/skills code not edited in place — disabled. New enemy branches ADDED (not replacing old). New effect code in `js/katana-player.js` (`spawnKillFinisher`).

---

## 7. Phase 3 — Four parallel workstreams

### WS1 — New Katana Player (movement + combat + dash + perfect-dodge counter + finisher)
**Files:** NEW `js/katana-player.js`; touch `js/player.js` only to (a) comment out old `Player` class, (b) add `KatanaPlayer` export bridge if needed.
- Implement `KatanaPlayer` with interface compat: `x,y,z,vz,value,hp,maxHp,charCfg,size,baseSize,speed,invincible,hasRelic(),takeDamage(dmg),update(dt),draw()`, plus `shootPistol(angle)`, `swingSword(angle)`, `dash(angle)`, `jump()`, cooldown fields, `perfectDodgeWindow`.
- Z-hop movement, dash (reuse perfectDodge logic), pistol/sword attacks, counter during perfectDodgeWindow, `spawnKillFinisher` on kill.
- Reuse existing audio (`playGun`,`playDash`,`playPerfectDodge`,`playCounterStinger`,`playHit`,`playKill`) + effects classes.

### WS2 — New enemy archetypes (kMelee + kRanged)
**Files:** `data/enemies.js` (add `ENEMY_TYPES` entries), `js/enemy.js` (add constructor/update/draw branches), `js/enemy-utils.js` (add to `pickEnemyType`), `js/enemy-projectile.js` (reuse).
- `kMelee`: closes distance, contact slash damage to player; sword visual flavor via existing draw primitives.
- `kRanged`: maintains preferred distance, fires `EnemyProjectile` (pistol).
- Spawn from wave 1.

### WS3 — UI/HUD minimalism + pre-game controls
**Files:** `js/ui.js` (`updateHUD` shows only HP during play; hide other widgets), `index.html` (start-screen controls updated to new scheme; ensure no in-game controls overlay).
- Keep HTML structure/layout/classes (Section 2). Only toggle visibility & update control text.

### WS4 — Disable old skills + integrate new player + rebuild + tests
**Files:** `js/player.js` (comment out old `Player`), `js/main.js` (`new Player` → `new KatanaPlayer`; strip milestone/specialization/relic wiring), `js/wave.js` (remove operator-unlock call-sites), `js/ui.js` (remove operator/relic/infinity/overflow indicators during play; WS3 + WS4 coordinate on ui.js via clearly separated functions), `build.js` run, test fixes.
- Ensure `state.player` is a `KatanaPlayer`. Run `node build.js`. Run `npx vitest run`.

**Coordination contract (interface `KatanaPlayer` must satisfy, used by WS1 + WS4):**
`constructor(charId)`, `x,y,z,vz,value,hp,maxHp,charCfg,size,baseSize,speed,invincible,perfectDodgeWindow,dashCooldown,pistolCooldown,swordCooldown`, `hasRelic(id)->false`, `takeDamage(dmg)`, `update(dt)`, `draw()`, `shootPistol(angle)`, `swingSword(angle)`, `dash(angle)`, `jump()`.

## 8. Phase 4 / 5 — Review & fix loop

Orchestrator reviews assembled bundle + source; dispatches 2 fixers, then 2 independent reviewers (who also verify against the 4 Phase-1 exploration agents' knowledge). Loop until zero known issues. Converges on `npx vitest run` green + `node build.js` clean + manual code review.

## 9. Flagged placeholders (user to tune)
- Jump key = Shift (reused from removed Overflow). 
- All motion/combat numbers (jump apex/rise/fall, move speed, dash dist/cd, pistol/sword cd/dmg, perfect-dodge window).
- Kill finisher tied to ALL kills (not only perfect-dodge kills).
- Two enemy archetypes added (kMelee, kRanged) in addition to existing types.
