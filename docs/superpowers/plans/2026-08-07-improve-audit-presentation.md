# Presentation, Audio & Motion Audit — 2026-08-07

Scope: js/effects.js, js/audio.js, js/camera.js, js/canvas.js, js/ledger.js, js/ui.js,
index.html, css/style.css, data/lore.js, js/katana-player.js, js/enemy.js, js/boss.js,
js/wave.js, js/operator-projectiles.js, js/main.js. Read-only audit; every claim cites
file:line of the SOURCE files (js/game.js is generated and was not read).

## Top findings (ranked by impact/cost)

1. **The player's effect language is cyan, not gold** — the Stark Ledger (monochrome+gold)
   accent is upheld by the HUD paper layer but flatly violated by every player attack:
   the slash arc, dash trail, pistol muzzle/beam, π wheel and all operator projectiles
   render in `#00e5ff`/`#7fdbff` (30+ sites). impact: high, cost: small, risk: low.
2. **`rng()` is consumed inside draw code** — the wave-25 boss `draw()` rolls the SEEDED
   sim stream every frame (glitch offset, lineWidth, dash pattern), so rendered frames
   re-order the sim RNG and browser vs headless runs diverge. impact: med/high, cost: small, risk: low.
3. **`playBuy()` is dead code; Exchange purchases are silent** — the buy handler in
   ui.js never calls the exported SFX. impact: med, cost: tiny, risk: none.
4. **Per-frame gradient + shadowBlur allocations** — radial gradients rebuilt every
   frame per elite (enemy.js), per boss (boss.js), per player (katana-player.js), plus
   shadowBlur on every dash ghost and blade stroke. impact: med (low-end machines),
   cost: med, risk: low (behavior-preserving).
5. **No sound identity per operator stance** — multiply/divide/root/equals fire the
   exact same `playGun` (katana-player.js:879), so the six stances read as one gun.
   impact: med, cost: small, risk: low.

## Detailed findings

### 1. Palette: cyan family breaks Stark Ledger monochrome+gold
- Slash trail default `#00e5ff` (effects.js:175, 232, 276, 426, 701, 722, 743, 748);
  sword arc (katana-player.js:1891), blade glow (1925-1927), dash ghosts
  (1706-1708), muzzle flash (875), beam tracer (908), π wheel (`#7fdbff`,
  katana-player.js:1259/1267), operator missiles/fragments/equals bolt
  (operator-projectiles.js:135,138,158,205,441), DivideGlyph (effects.js:532,535,552),
  ChainLine (enemy.js:1717), W1 BurstRing (effects.js:478,482).
- Meanwhile gold IS the accent elsewhere: finisher FX use `#ffd700` (katana-player.js:1445-
  1453, main.js:351), W6 gold `#d4a017` (effects.js:803), boss hp-fraction flash
  (boss.js:1253-1255), HP bar red `#8b263e`, shield bar blue `#4a6fa5`, value bar gold `#8c733e`,
  gold `#b8953a` (css/style.css:103/111/136, ui.js:302), lore text `#887755` (main.js:1178). Result: two accent
  languages, player attacks cyan vs ledger gold.
- Other palette stragglers: heal texts bright green `#00ff66`/`#00cc88` (main.js:1192,
  1203, 1225), root-ramp indicator purple `#8a5cf6` (katana-player.js:1779), cyan
  `#00d2ff` enemy projectile (enemy-projectile.js:453), CSS shield bar blue `#4a6fa5`
  (style.css:110).
- Suggested fix direction: define one accent token set (gold = player/positive, ink =
  neutral, red = danger) and sweep #00e5ff → gold (or a gold-tinted variant) across the
  listed sites.

### 2. Determinism: rng() in draw() (sim-stream mutation)
- Evidence: boss.js:1095-1102 — `const glitch = rng() < 0.15 ? rng()*10-5 : 0;`,
  `ctx.lineWidth = 1.5 + rng()*2;`, `rgba(0,0,0,${0.03 + rng()*0.05})`,
  `[1+floor(rng()*5), ...]` all run inside the wave-25 boss `draw()` on every frame.
  These advance the seeded rng stream mid-draw; headless tests that never draw get
  different subsequent rolls to the browser. The codebase already has the right pattern —
  the anomaly accent deliberately derives from stable enemy state, "Rather than
  consuming the gameplay RNG" (enemy.js:2225-2228).
- Fix direction: replace draw-time rng() with index math on (this.x+this.y+wave) or
  Math.random (draw-only, like camera.js:34 shakes).

### 3. Audio: dead SFX + missing feedback
- `playBuy` defined (audio.js:343-346) but never called anywhere in source; the Exchange
  purchase handler (ui.js:313-324) does the buy with no tone, no particle, no flash.
  Fix: call `playBuy()` + a ledger-stamp flash after a successful buy.
- Operator stances: all non-beam gun types play the same `playGun` (katana-player.js:875)
  because the call happens before dispatch (882-1002) — ÷/×/−/√/= lack a signature
  sound. divideShot DOES have playDivide (1397); rootReel reuses playHit (1439);
  factorial has playSpecial windup (1363).
- setMasterVolume only updates music when `!MUSIC.crossfading && activeTrack !== 0`
  (audio.js:29-32) — a volume change during the 2s crossfade (or while crossfading is
  armed) is NOT applied to the ramp and effectively lost.
- No music-only volume control anywhere in the settings (index.html:130 slider is
  master only; setMusicVolume is never called from UI — 0 call sites).
- Doubt risk: low-frequency heartbeat every 0.8s at <25% HP (main.js:908-914) — thematic
  but the only sound without a per-frame rate-limit guard on stacking with other SFX; the
  16-voice pool (audio.js:5) evicts oldest, so sustained gunfire + milestones can drop
  tones. Not a bug, worth playtesting.

### 3. Missing/weak juice feedback
- Buff expiry: `dmgBuff` only shows a shadowBlur while active (katana-player.js:1826-1829);
  its expiry is silent and invisible. iframe end: flicker pattern
  (katana-player.js:1764) ends with no pop, blink-cast ghost woosh is audio-only.
- Event start DOES get a banner (main.js:371-374, ui.js:126-138) + stinger
  (audio.js:327-330) — good. Wave clear/boost goldenRatio floor (no visual spike on
  event clear beyond playEventEnd silhueta). Boss spawn: nameplate + zoom + shake +
  flashAlpha + encounter line (wave.js:137-149) — strong.
- Muzzle flash is only 4 × 2-5px cyan particles (katana-player.js:870-876) — a tap shot
  reads weak; the beam tracer (LaserTracer) carries the moment instead.
- NumberCascade first-glyph hold 0.06s + largest/foreground (effects.js:80-92) is good,
  but at particle cap the budget floor keeps 1 glyph (effects.js:75-76) so the pool can
  overshoot by 1 per kill until the cap trim (main.js:1158-1162) — harmless but sloppy.

### 4. Performance hotspots
- `createRadialGradient` per frame: enemy.js:1746 (every elite enemy), boss.js:1297
  (every boss), katana-player.js:1733 (player value glow) + 1745 (stage aura) +
  1843 (hurt vignette). main.js caches its gradients (1537-1543, 1599-1633) — the
  entity draws do not.
- shadowBlur per-frame: each dash ghost (katana-player.js:1707-1708, loop 1702-1715),
  slash blade + finisher (1925-1926), phi echo (1914-1915), SlashTrail (effects.js:200),
  LaserTracer (294), crit float text (384) — with 800-particle cap and heavy wave-20+,
  blur+gradient compounding is real on low-end.
- Text fills are cheap serif fills — no measureText usage anywhere; the ruled ledger lines
  (ledger.js:64-72, ~24 strokes/frame) and the 50px grid (main.js:1386-1399, ~34
  strokes/frame) are minimal. No createPattern (0 sites). No full-screen redraw issue
  beyond standard double-buffer — the gradient cache discipline already exists.

### 5. Identity moment: math-as-combat presentation
- TRUE where it matters: floating equations (RunningSum "+3 +7 +12 → 22", effects.js:
  812-832), finisher whitout + prime-factor line "12 = 2·2·3" (898-941), W1 BurstRing
  digits 1/2/6/24 (effects.js:489-497), kill NumberCascade value-drip
  (effects.js:64-129), ambient drifting MATH_SYMBOLS at 2-6% ink alpha
  (effects.js:394-422), the ledger backdrop itself with the "NON-VALUE — DO NOT TALLY"
  watermark (ledger.js:27,98), boss fraction HP readout "hp/maxHp" (boss.js:1245-1261),
  enemy value stamps "(value)" (enemy.js:2316), barks/BOSS_LINES writing the fiction
  (data/lore.js).
- FALLS FLAT: the player's most frequent damage (pistol/slash/operators) reads as
  generic cyan arcade juice, not ledger arithmetic; heal text in neon green; the "0"
  glyph body (katana-player.js:1786-1815) is fine ink but the value-lerp to gold
  (1791) is the only place the number-matter reads on the player. Also perfect-dodge
  slow-mo uses a grayscale filter (main.js:1552-1563) + CRT fallback (1586-1592) — a
  "ledger freeze" (ink lines snapping) would read more on-brand but this is a taste call.

## Quick wins (<15 min each)
- Wire `playBuy()` into the Exchange buy click (ui.js:314-321); add a coin-stamp
  FloatingText "−N DIGITS".
- Swap `#00e5ff` → `#ffd700`-family in katana-player.js:1706-1708, 1891, 1925-1927,
  875, 908, 1259+1267 (player-owned, 8 sites right ot just the defaults).
- Replace draw-time rng() in boss.js:1095-1102 with index-math (enemy.js:2228
  pattern) — restores exact seeded determinism.
- Cache elite/boss/player radial gradients (mirror main.js:1599-1609 bucketed cache).
- Give ÷ (playDivide exists), ×, −, √, = their own tone variants in the operator
  dispatch (katana-player.js:943-1002); ~5 lines each in audio.js.
- Heal text: `#00ff66` → gold `#b8953a` for palette fidelity.
- Set `MUSIC.volume` on master slider change even while crossfading
  (audio.js:29-32): apply to both ramps.

## Won't-do / preserve
- ledger.js paper layer is chef's-kiss: cached gradient, ruled cadence 28px, tint
  alpha 0.12, watermark — keep exactly.
- camera.js shake/zoom/kick with accessibilityMode zeroing (camera.js:15-31) is
  complete and correct; don't "improve" decay.
- Hit-stop (main.js:11), screen flash (gameLoop:565), kill-cam zoom-hold
  (camera.js:50-57) and death slow-mo (main.js:887-903) are well-considered — keep.
- event banner + stinger, boss nameplate + shake + flash, wave rest-flavor lines
  (main.js:1468-1480) — keep.
- Kill-cascade value drip with first-glyph hold and combo milestone "CARRY THE ONE"
  etc (main.js:954-967) — thematically strong; preserve.
- Enemy telegraph language (dashed rings, countdown arcs, red = danger) is readable
  and stays in-palette for the most part; don't neutralize red telegraphs.
- 800 particle cap discipline and the paired cap mirror (effects.js:62, main.js:153)
  work; keep, guard the floor(1) overshoot.
