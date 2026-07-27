---
name: null-katana-gameplay-restructure
description: Restructures NULL - The Number Zero's combat and movement into a Katana-Zero-style hack-and-slash system (agile high-jump/fast-fall movement, dual pistol+sword attacks, dash, perfect dodge with counter-kills) while preserving the existing art style, sound effects, sprites, and UI. Use this skill for any large-scale gameplay refactor of this project. It also defines the mandatory multi-agent explore-plan-execute-review-fix pipeline that must be used to carry out the refactor safely. Requires explicit user sign-off on the plan before any code is written.
---

# NULL: The Number Zero — Gameplay Restructure (Katana Zero-style Combat)

## 1. Objective
Fully restructure the **gameplay layer** of NULL: The Number Zero (the hack-and-slash / bullet-combat wave-survival roguelite) around a new movement and combat identity inspired by *Katana Zero*. The presentation layer is frozen for this pass — this is a gameplay-only refactor.

## 2. Hard Constraints — Do Not Touch
These must survive the refactor completely unchanged:
- Art style / visual identity (the existing "Stark Ledger" aesthetic)
- Sound effects
- Sprites and shapes (character and enemy visuals)
- UI layout and visual assets

If implementing a gameplay change seems to require touching any of the above, **stop and ask the user** rather than assuming it's acceptable.

## 3. Movement Feel
- Katana Zero-style jump arc: the character jumps a notably high distance, then falls back down a bit faster than it rose — a snappy, ninja-like arc rather than a floaty one.
- Overall movement should read as fast and agile, while still feeling light — never heavy or sluggish.

## 4. Combat System

| Input | Action |
|---|---|
| Left click | Pistol attack (ranged) |
| Right click | Sword attack (melee) |
| Spacebar | Dash |

- **Perfect Dodge** is an existing mechanic — keep it as-is.
- Landing a perfect dodge unlocks a counter-attack: either a heavy/empowered sword strike or a powerful pistol shot.
- A kill animation/finisher should play when the player kills an enemy. *(Open question — see Section 11: is this tied specifically to perfect-dodge kills, to all kills, or both?)*

## 5. Enemies
- At least two enemy archetypes for this pass: melee enemies armed with swords, and ranged enemies armed with pistols/guns.

## 6. UI / HUD — Minimalism
- During gameplay, keep on-screen text/UI to an absolute minimum: **player health is required**; enemy health is optional/nice-to-have.
- Do **not** show a controls/legend overlay during gameplay.
- Controls are shown once, on a pre-game screen before the run starts — never during play — so the play surface stays uncluttered and the player isn't distracted.

## 7. Skills System — Deferred, Out of Scope for This Pass
- The player skills system is being redesigned from scratch, but the new design isn't decided yet.
- Action for this pass: **comment out the existing skills code** (mark it inactive, don't delete it) and leave it alone. Do not design or implement any new skills yet — that will come as separate, later instructions.

## 8. Legacy Code Handling Strategy
- Do **not** attempt to directly edit/patch the old gameplay code in place — piecemeal edits to it are likely to be fragile and error-prone.
- Instead: **comment out the old gameplay code wholesale** (mark it inactive; keep it in the file as a reference / rollback point, don't delete it), and write the new gameplay system as clean new code alongside it.
- Throughout, avoid breaking UI, art style, or assets (Section 2).

## 9. Critical Gate — Confirm Before Any Execution
**Do not write or change any code until the user has explicitly reviewed and approved the plan produced in Phase 2 below.** If anything in this spec is ambiguous or underspecified, ask the user for clarification before proceeding — never guess at intent.

## 10. Execution Workflow — Mandatory Multi-Agent Pipeline
This restructure must be carried out through the pipeline below, not by a single agent working alone end-to-end.

### Phase 1 — Exploration
Dispatch **4 sub-agents** in parallel to explore the existing codebase (gameplay logic, UI code, asset/sprite handling, current skills system, etc.). Each sub-agent reports its findings back to a single **orchestrator**.

### Phase 2 — Planning
The orchestrator synthesizes all 4 exploration reports into a full understanding of the current codebase, then writes the execution plan for the restructure described in Sections 1–8. The plan must be structured so it can be split into **4 parallel workstreams** for Phase 3 — design it for 4-way execution from the start.

**→ Stop here. Present the plan to the user for approval before continuing to Phase 3.**

### Phase 3 — Execution
Once the user approves the plan, dispatch **4 sub-agents** to execute its 4 workstreams.

### Phase 4 — Review
Once all 4 execution sub-agents finish, the orchestrator reviews the resulting code and identifies any bugs/issues. **The orchestrator does not fix anything itself** — it only diagnoses and hands off.

### Phase 5 — Fix/Review Loop (repeat until clean)
1. Orchestrator dispatches **2 sub-agents** to fix the specific issues it identified.
2. Once those 2 finish, they report back to the orchestrator.
3. Orchestrator dispatches **2 different sub-agents** (not the fixers) to:
   - Verify the reported fixes were actually applied correctly.
   - Independently review the whole affected file(s) for any other errors not caught earlier.
4. The 2 reviewers report their findings back to the orchestrator.
5. If any errors remain, return to step 1.
6. The loop ends only when **no errors are found by the orchestrator, the fix/review sub-agents, or the original Phase 1 exploration agents** — i.e., convergence to zero known issues across the whole pipeline.

## 11. Open Questions to Confirm With the User
- Is the kill animation tied to perfect-dodge kills specifically, to all kills, or both?
- Exact enemy variety beyond "at least one melee-sword type and one ranged-gun type" — how many total?
- No numeric values were specified (jump height, fall speed, dash distance/cooldown, perfect-dodge timing window). The implementing agent should pick reasonable placeholder values, clearly flag them as placeholders, and let the user tune the feel — not guess silently and present it as final.
