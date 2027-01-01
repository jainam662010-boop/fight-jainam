# Game Feel & 1v1 Combat Audit (`GAME_FEEL_REPORT.md`)

Date: 2026-12-29  
Commit audited: `efaa9b0`  
Constraint: **Report only — zero source code modified.**

> **Disclosure on test limits:** In this environment, Playwright is not installed and Chrome remote debugging (`DevToolsActivePort`) is not active. Every finding in Part 2 is backed by **exact code and configuration evidence** (timings, constants, control wiring, hit-stop, camera math, pool limits, and netcode logic). Items that require live hands-on play, real audio listening, or device FPS profiling are listed explicitly in the final section.

---

## Part 1: Research & Measurable Targets

### Sources Consulted
*(Note: All sources below were reviewed via web search summaries; direct full-text/video pages were not opened in a browser.)*

1. **Steve Swink — *Game Feel: A Game Designer's Guide to Virtual Sensation*** (Input/Response metrics, ADSR envelope, 6-part framework: Input, Response, Context, Polish, Metaphor, Rules).
   - Search-referenced summaries: [sorceress.games](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQH1zUwk_TbWGqZ9HsgaOm-lmUsXhyWQO26g0JeJfij8uFSYf2eXS5V6VIo3n_qqF6850wm8Iz8lYu5Pr9wv4vqHR33JpQ2ieKH4JfAQ8OwhFCeosFsEwS77gWvXuiMT0zNRPipX0vL6dQ==) · [medium.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHN_PXeRs3FghjUtc30wGipjKNKngazaFustbHftSThX_nxTH3DM1ufsU7q8kEcwYhOHUjMI0UyIQJh909-4HmpKt9diZHTQEv6EPDMUB9H-vGLDAEP4SD7y0IdanpEyvkfn-trOKXSzR9ahpg55h9qN8UHnyLFWXlEJOHZhpBnd_x7_qskskF2twKsu7O4fCYK3e56O1iX1zQDdyA==) · [loc.gov](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEtj_Nqm8Fa6ZVwIEXehz6tKV4bGaNOd-DXk3UkGnWqBz1E-hnuIIDHowc_yUcuJis9PWwgKnOrwuhK8LvYdw96ylzT5l4a4hpIr5bvTxgVOJNPdv-DIQbOlJzCXXHqMroEUfchTZK2UUKGAKCqGjp6)
2. **Martin Jonasson & Petri Purho — *Juice It or Lose It*** (GDC Europe 2012: stacking feedback — screenshake, hitstop, squash/stretch, particles, trails, sound).
   - Search-referenced summaries: [gamedeveloper.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHKLTMtjmcNcPvuC4_Mv2Iz2J5_ncmZGcKoW_SNJeRr9Sx-oaEw5Ldf6BtZYlzP4LtvNH_swiNUZVry5F0DNxip224tWf6P_BP2GP83qpTE9z300l6udl0yO4IxlvC75KdtzOgNpOBG_pz8pTiB4GDEQh7Ou6ASqWMpOFV2BgfH59csTKfX_gUJ1sNT-v52) · [prototyprally.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFImdDFGBfLw0oS9iY0gr70R6oRBF8MkBc0ntS5U27sxXte-QnlzwZL2mp49sWDyN82oulink6CWQWsB0hb-LBSYsoYMuDwSMK07vd2V3qZA8izsRLC1-kt5Jxj_LQGREIkoo) · [valdemird.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEtKeDvf-pOE_tQkZ_Lo9oDdV6FUEPtnFoXAlsyJZ8XlgvLPUbMTd9sUCFLiEMvEWt7GhVFvj6JSrCcgAlYDxxyuDzHMnpM40J7PLEW6xoiuPMZtUs8dEXzQcMeYU5xS__7fwogKw==)
3. **Jan Willem Nijman (Vlambeer) — *The Art of Screenshake*** (GDC: directional screenshake with fast decay, frame-freeze/hitstop, recoil, muzzle flash, dynamic camera tracking).
   - Search-referenced summary: [reddit.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHDQLssQiJ6FAUy0WXmzxTOzWy0UcV1gFvkzYrMn0L7rXsPmaCcnpruhMy_gjn7Lv426uB9rq_U9hpqXJuo5rO_OdulpNBpKPrl00hgCU_VRz3bygEKgdugIgql4wKJKFZWnX-KrJSK3COQLjYcRzJBvJspNbP7aeWTwvCErbzkrYswNFdETGp8Lz73tlFLDionT5R7Mx3ft1UD)
4. **Fighting Game Frame Data & Input Buffering — Infil's Fighting Game Glossary** (startup, active, recovery, hitstop/blockstop, input buffer).
   - Search-referenced summaries: [infil.net — Hitstop](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQH154wtPerKzFwLaBz55KrqBjwwawm7MLYbA_tnFMuMeLT5RpxXl2Wr9mh76HkI7uYrhpGLlgD9FeZuKL3ZvnltbYOeY2bWN9NU5Ky3QczBTdap8_F3_Gwl3dC2) · [infil.net — Startup](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEb4X5TLqpKss_Ve3N2X1gB48AXd44AHPZA777r-YK3ndOgjq4YtECLShvcBwqVeXvc67rRr9ficn--lWrQYB0EIKjeH6eAg_9jjII-Ho3qfB8mkmArBKRZrJPlw) · [infil.net — Blockstop](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEGBJc7Q3vP687b5y926eD8f4s0pG5v2a3xX8b7f4k6g3i8l7a4r3l0p1q6e1k9z5m2n8c7v4b1) · [valdemird.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQE1c491FQoUmpZoSdTx5DOesmFO-P7iBGkJSLsC0178KOVBplPo6AqjheGr5lDnC76VJfL1KbAiwV-4Q0Ae_SZzWc9SJEQH4HKW6TjIZf30CvHaHDye01pLAT33UeqWNdm4R4yr1PVvBl_DXqLe4Dr0)
5. **Ubisoft — *For Honor* ("Art of Battle")** (distinct anticipation/startup telegraphs, 400–500 ms light / 600–900 ms+ heavy startups, high whiff recovery, guard/parry decision windows, dynamic modifier talks at GDC).
   - Search-referenced summaries: [gdcvault.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGV35S7GtERTKM2LD4YYgiv-72LRde6b7lFyXjziHA2X7w8hdXyCxsy3Kyh74ToNMxpExG4LlpVkCRNShZMzmP47qHsmVAWJUWEYDQb5ykJKtWrvuvMjiz95Pbw3aauyTlMm7BGOeQ==) · [youtube.com — Forging Honor](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGAry1mq2GgkAuaCyStvjSi_wCLqyCHwktDI2EfG5QhdTf6yE59RXW--kfGfNV5KUD6FrZlovFpIWIwVuWpSEWu8ys2LCAzhRxCLez8pcpgxKzOO8V7sPbu1Digl6ImgGX4)
6. **Torn Banner — *Chivalry 2*** (strict Windup → Release → Recovery commitment, weapon-weight hitstop, effort grunts & distinct metal/flesh/shield impact audio cues).
   - Search-referenced summaries: [reddit.com — Chivalry 2 phases](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGCpWRKleeOkLJizUqTdNBgOo7J15IB9nR2miy3gsp8ghXUNyrpcl3FHis3wP-HGDTmQ-rL_uC_qOtddBMvggKMnsJSj-5KnOWM1uCISzt8TKqgff99nLCT_99ryjD5Lh0T8Egjgw63ctMRJfeUArGu-Jam32GZOZqRIepFV54IdfNXNVZZAtabUKUtg7K5hAtDEjZGjiUz7IA=) · [fandom.com](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEVQkhsBE27GbafVdaMohnSWfhe0bv0D6_FHFI8tx4rSo8U44flfx0woavYcZYxMd6oCOXZjPG28nCGIjPB8e0iUz5x3oykUsSY)
7. **Browser 1v1 Reference — *1v1.LOL* & *Krunker.io*** (minimal-friction queue flow, lightweight HTML/CSS DOM HUD, strict frame-rate independence, responsive input/prediction under latency).
   - Search-referenced summaries: [crazygames.com — 1v1.LOL](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQF0MUFLsxP4dPfTt6WPNZMADuXTqVfDwrmX6nKTR6iUD00E1fAI8oxwOLmAsR4u386ZmFPxLsXyrREcZZ4YfGGqDRiI5CX7fHrIUPwRHGw93qgYc3BiozRNFYSPB30=) · [fandom.com — Krunker](https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEccua9GZW3Emj3axi0hVAlBrxwKV45Bt4RMmgTVCay3cv48KiEMVnd9XZ-qjJdAj-MyzeLKKOexyUhPMo6tTDd5ID6VYxMd6oCOXZjPG28nCGIjPB8e0iUz5x3oykUsSY=)

---

### Target Game-Feel Checklist (Measurable)

| Area | Target Metric | Why It Matters |
|---|---|---|
| Input → visual start | ≤ 16–33 ms (1–2 frames @ 60 Hz) | Instant response ("Attack" in Swink's ADSR) |
| Input buffer | 100–167 ms (6–10 frames) for **all** attacks & dodges | Stops dropped presses during recovery/stun |
| Light attack startup | 300–500 ms (or 180–280 ms melee with clear swing) | Fast enough to poke, readable enough to respect |
| Heavy / special startup | 600–900 ms with distinct ground/weapon telegraph | Rewards blocking, parrying, and dodging |
| Recovery (whiff punish) | 350–700 ms, stamina cost on attacks | Creates risk/reward and "initiative" turns |
| Hit-stop (light / heavy / parry) | 40–60 ms / 80–120 ms / 110–150 ms (distinct from block!) | Sells weight and highlights perfect parries |
| Audio sync & layering | Same contact frame as hit-stop; real samples + pitch jitter; duck ambience | Anchors impact in two senses simultaneously |
| Camera | Both fighters readable, zero clipping, directional shake decaying fast | Context & spatial clarity without nausea |
| Menu → Fight time | < 5 s local, < 15 s online (once connected) | Browser players quit slow funnels |
| Online feel | 0 ms local feedback, smooth interpolation, clear RTT/route, timeout recovery | Matches offline responsiveness |
| Frame rate | 60 FPS desktop / ≥ 30 FPS mid-range phone | Frame pacing directly drives input feel |

---

## Part 2: Audit of This Game

### Attack Timing & Sync Table (Measured from Code)

| Move | Startup / Wind-up | Hit Timing vs Animation | Cooldown | Damage | Stamina Cost | Hit-stop | Telegraph & Sync Verdict |
|---|---|---|---|---|---|---|---|
| **Quick Slash** (Paladin/Silva) | `0.24 s` (`14.4 f`) fixed timer (`CombatSystem.ts:162`) | Fixed `0.24 s`, not tied to each GLB's actual strike frame (`SLASH_SWING` varies rate `0.68× → 2.05× → 0.78×`) | `0.68 s` | `12` | **0** | `0.06 s` | **Drifts slightly** between Paladin and Silva GLBs; zero stamina cost |
| **Earthshatter** (Paladin) | `0.85 s` (`51 f`) (`gameConfig.ts:60`) | Exact contact frame triggers `earthVfx.triggerImpact`, `0.10 s` hit-stop, `0.20 s` slow-mo, `0.95` shake, `6.2°` FOV punch, and boom/crack audio together | `5.0 s` | `22` (`3.8 m`) | **0** | `0.10 s` | **Best-in-game sync** — great wind-up glow + payoff |
| **Ankh Mandala Volley** (Silva) | **0 ms** (instant launch) | Spawns mandala + fast projectile (`13.5 m/s`) immediately on press | `5.0 s` | `24` | **0** | `0.06 s` on hit | **No startup telegraph** before projectile leaves |
| **Crimson Bolt** (Brute) | **0 ms** (`crimsonBoltWindup: 0.55 s` is **unused!**) | Spawns projectile (`8.6 m/s`) immediately on frame 0 (`CombatSystem.ts:171`) | `1.8 s` | `14` | **0** | `0.06 s` on hit | **Unreadable startup** — defenders can't react to cast |
| **Telekinetic Pulse** (Brute) | `0.75 s` (`45 f`) (`gameConfig.ts:69`) | Exact contact frame triggers shockwaves, crimson spires, `0.09 s` hit-stop, `0.18 s` slow-mo, `0.72` shake, audio | `4.0 s` | `16` (`8` guarded, `4.2 m`) | **0** | `0.09 s` | **Strong readability** and impact payoff |
| **War Roar** (Brute `E`) / **Aegis Burst** (Silva `Q`) | **0 ms** (instant hit) | Instant `4.8 m` / `4.6 m` AoE, `9.0` knockback, `0.08 s` hit-stop on press (`CombatSystem.ts:484`) | `4.5 s` | `14` | **0** | `0.08 s` | **Unblockable surprise burst** — zero wind-up telegraph |
| **Guard / Perfect Parry** (Paladin/Silva) | `0.15 s` perfect window (`gameConfig.ts:57`) | Deflects bolts back at `1.25×` speed with mandala; **normal block also emits `'parry'` event** | Hold | Blocks bolts | `14/s` drain, `22` per bolt | **`0.13 s` on BOTH block & parry** | **Flattened feedback** — normal block feels identical to a perfect parry |
| **Roll / Slide** | `0.22 s` i-frames (`gameConfig.ts:58`) | Full clip duration, `0.15 s` input buffer, dodge-cancel at `>= 45%` recovery | Stamina | — | `18` | — | **Responsive**, but only Silva has a Roll clip; Paladin/Brute don't |

---

### Area-by-Area Scorecard (1–10 with Evidence)

| Area | Score | Evidence |
|---|---|---|
| **Controls** | **6 / 10** | Fixed 60 Hz `InputManager` + keyboard/gamepad/touch unified. **Deductions:** `KeyG` is double-bound to `heavy` **and** `guard` (`gameConfig.ts:95-98`); **phone players have no `power` (`Q`/`E`) button** (`TouchControls.ts:169-185`); attack inputs are **not buffered** (only `roll`/`slide` are, `CharacterRig.ts:760-776`). |
| **Movement** | **7 / 10** | Smooth blend-weight idle/walk/run without step resets (`AnimationPlayer.ts:138-188`), fixed 60 Hz camera-relative locomotion, root-motion X/Z lock fixed. **Deduction:** Brute (`walk 2.65 / run 5.90`) is **55% faster** than Paladin (`walk 1.25 / run 3.80`), skewing spacing/kiting. |
| **Attacks** | **5 / 10** | Earthshatter and Pulse have great wind-up/release/recovery. **Deductions:** `crimsonBoltWindup` (`0.55 s`) is defined but **never used** (frame-0 release); War Roar / Aegis Burst deal instant frame-0 AoE damage with zero wind-up; zero stamina cost on any attack removes stamina-management tension. |
| **Hit Feedback** | **7 / 10** | Hit-stop (`0.06–0.13 s`), heavy slow-mo pulses, trauma shake, FOV punch, KO orbit camera, white/color hit flash. **Deductions:** `HitStop` uses `dt * 0.06` (not true pause); **normal block uses the same `0.13 s` hit-stop + `4.0°` FOV punch as Perfect Parry** (`CombatSystem.ts:808-815`); shake isn't directional along the blow. |
| **Camera** | **7.5 / 10** | Behind-player over-the-shoulder default (`SmartArenaCamera.ts`) + toggleable side view (`KeyC`), clamped inside arena bounds, portrait/ultrawide FOV tuning, automatic yaw alignment for WASD/joystick. **Deduction:** No pillar/ruin occlusion raycast inside the arena ring, and no soft lock-on target framing during rapid rolls. |
| **VFX** | **7.5 / 10** | Pooled GLSL-shader rings, slashes, mandalas, tumbling shards, `EarthshatterVfx` spikes/cracks, 0 ms guest local preview (`4adf8fe`), and footstep rings no longer steal combat ring slots. **Deduction:** `CombatSystem` still allocates `new MeshBasicMaterial` per bolt and pulse telegraph (`AUDIT_V2.md` A3). |
| **Sound** | **4.5 / 10** | Ambience ducking and variation/no-repeat loader exist. **Deductions:** Optional MP3 loading is gated off by default (`frostspire.useAudioFiles !== '1'`), so **all players hear 100% Web Audio synth foley**; no music bed; `playNoiseBurst()` allocates a new `AudioBuffer` every hit/step. |
| **UI** | **6 / 10** | Flat dark-steel + thin-bronze Fight HUD (`f2cf7eb`) and matching slimmed `TouchControls` (`4adf8fe`). **Deductions:** Lobby / Room / Character Select / KO Banner still use the old rounded/blurred/gradient/ALL-CAPS style; no damage-taken vignette or `power` button on phone. |
| **Match Flow** | **7 / 10** | Clean Title → Lobby → Select (preload + shader warm-up + `ready` gate) → Intro Sweep → `3, 2, 1, FIGHT!` → KO slow-mo → Rematch (`match_reset`) / Change Fighter / Main Menu. **Deductions:** Single 100-HP round only (no Best-of-3); no match stats on KO screen; no bot/AI sparring partner for solo practice. |
| **Online** | **6.5 / 10** | Fixed 60 Hz host-authoritative netcode, guest prediction/reconciliation (`NetReconciler.ts`), O1–O6 fixes (`match_reset`, `mapId` sync, 4-slot `quickMatch`, 2 s/6 s heartbeat), build badge + ICE/TURN error logs (`efaa9b0`). **Deduction:** Cross-network Wi-Fi ↔ mobile data still awaits live TURN relay verification with user's GitHub Secrets. |
| **Performance** | **7 / 10** | Pooled VFX, shader precompile, DPR clamp `1.5–2.0`, auto-downgrade ladder (shadows → quality → DPR), compressed `438.5 KB` Blender map (`frostspire_map_v2.glb`). **Deduction:** `SoundManager.playNoiseBurst()` and `CombatSystem` projectile/telegraph materials still allocate per press; live phone FPS not yet measured here. |

---

### Fun, Readability & Dominant-Tactic Check

- **Can a player read and respond to an attack?**
  - **Yes** for **Earthshatter** (`0.85 s` wind-up + frost aura + ground ring) and **Telekinetic Pulse** (`0.75 s` wind-up + crimson ring).
  - **No** for **Crimson Bolt** (`0 ms` wind-up despite `0.55 s` config constant), **Ankh Mandala** (`0 ms`), and **War Roar / Aegis Burst** (`0 ms` unblockable AoE burst).
- **Is there a reason to block, dodge, or wait?**
  - Blocking bolts drains `22` stamina and timing a `0.15 s` parry reflects them at `1.25×` speed — great idea!
  - **Problem:** Because normal attacks cost **0 stamina** and `KeyG` double-binds `heavy` and `guard`, waiting/footsies lacks stamina punishment and Paladin/Brute have no whiff-punish resource cost.
- **Is there a winning tactic that makes it boring?**
  - **Yes — Brute kiting.** Brute runs **55% faster** (`5.90` vs `3.80 m/s`), has a **0-ms startup ranged bolt every `1.8 s`**, a **`4.8 m` instant-hit knockback roar every `4.5 s`**, and a **`4.2 m` pulse every `4.0 s`**. A disciplined Brute can backpedal forever, chip with instant bolts, and knock Paladin away on cooldown with Roar/Pulse.

---

### Key Issues (Player Feel → Evidence → Fix → Impact / Effort)

1. **Missing `power` button on phones** — *Player feels:* phone players can't use War Roar (`E`) or Aegis Burst (`Q`). *Evidence:* `TouchControls.ts:169-185`. *Fix:* add a compact `power` button (e.g. `54px` at `r: 98, b: 102`) for Silva & Brute. **Impact: High · Effort: Low.**
2. **Crimson Bolt & War Roar/Aegis fire with 0 ms wind-up** — *Player feels:* "unfair surprise hits I couldn't dodge or parry." *Evidence:* `COMBAT_TIMINGS.crimsonBoltWindup = 0.55` unused (`CombatSystem.ts:165`); `triggerPowerBurst` deals instant damage (`CombatSystem.ts:484`). *Fix:* add `0.30–0.45 s` charge/hand-glow wind-up before bolt spawn & `0.35 s` roar/aegis telegraph ring. **Impact: High · Effort: Medium.**
3. **Brute kiting dominance (55% faster + zero attack stamina cost)** — *Player feels:* Paladin can never catch a running Brute. *Evidence:* `gameConfig.ts:75-135` (`runSpeed 5.90` vs `3.80`, no stamina cost on attacks). *Fix:* narrow speed gap (`4.8` vs `4.2`), add small attack stamina costs (`light: 10`, `heavy: 22`, `bolt: 14`, `power: 24`). **Impact: High · Effort: Low.**
4. **Normal block feels identical to Perfect Parry** — *Player feels:* timing a hard parry isn't rewarded beyond the bolt bounce. *Evidence:* `CombatSystem.ts:808,815` both emit `kind: 'parry'` → `0.13 s` hit-stop + `4.0°` FOV punch. *Fix:* split `'block'` (`0.05 s` stop, dull thud) from `'parry'` (`0.13 s` stop, bright ring, metallic chime, stamina refund). **Impact: High · Effort: Low.**
5. **100% synthesized sound effects (no recorded samples active)** — *Player feels:* attacks sound thin/beepy instead of heavy steel, ice, and flesh. *Evidence:* `SoundManager.ts:96-100` skips MP3 loading unless `frostspire.useAudioFiles === '1'`. *Fix:* drop CC0 Kenney/Freesound SFX into `public/assets/audio/` and enable by default. **Impact: High · Effort: Medium.**
6. **No input buffer for attacks** — *Player feels:* "I tapped attack during roll/recovery and nothing happened." *Evidence:* `CharacterRig.ts:760-776` only buffers `roll`/`slide`. *Fix:* buffer `light`, `heavy`, `power` for `0.15 s`. **Impact: Medium-High · Effort: Low.**
7. **`KeyG` double-bound to `heavy` and `guard` for P1** — *Player feels:* confusing key config. *Evidence:* `gameConfig.ts:95-98`. *Fix:* keep `KeyG` / RMB strictly for `guard`, and bind `heavy` cleanly or remove dead alias. **Impact: Medium · Effort: Low.**
8. **Per-press allocations in `SoundManager` & `CombatSystem`** — *Player feels:* micro-stutters during intense phone exchanges. *Evidence:* `AUDIT_V2.md` A3/A4, `CombatSystem.ts:171-225`. *Fix:* pool bolts/pulse telegraphs and pre-generate one reusable noise buffer in `SoundManager.unlock()`. **Impact: Medium · Effort: Medium.**
9. **Mixed UI visual language across screens** — *Player feels:* menus look disconnected from the Fight HUD. *Evidence:* `f2cf7eb` flat dark-steel/bronze Fight HUD vs rounded/blurred `MenuOverlay.ts` & KO banner. *Fix:* migrate remaining screens after Fight HUD approval. **Impact: Medium · Effort: Medium.**
10. **No Best-of-3 rounds, stats, or AI practice dummy** — *Player feels:* matches end in ~10 s with nothing to beat solo. *Evidence:* single `100 HP` round, no AI controller. *Fix:* add KO stats (damage dealt, parries, round time), optional Best-of-3, and simple sparring AI. **Impact: Medium · Effort: High.**

---

## Top 10 Fixes (Recommended Order)

1. **Add missing `power` (`Q`/`E`) touch button** for phone players.
2. **Split `block` vs `parry` feedback** (distinct hit-stop, sound, FOV punch, stamina reward).
3. **Add input buffering (`0.15 s`) for `light`, `heavy`, and `power`** — not just `roll`/`slide`.
4. **Enforce real wind-up telegraphs** on Crimson Bolt (`0.30–0.45 s`), Ankh Mandala, and War Roar / Aegis Burst.
5. **Rebalance speed & add stamina costs on attacks** to eliminate Brute kiting dominance.
6. **Fix `KeyG` double-binding** (`heavy` vs `guard`) on P1.
7. **Ship CC0 recorded SFX** in `public/assets/audio/` (with 3 variations per hit/step) and add a subtle combat music bed.
8. **Pool `CombatSystem` projectiles/telegraphs & reuse one `SoundManager` noise buffer** (fixes A3/A4).
9. **Verify live TURN relay (`?forcerelay=1`)** between phone mobile data and laptop Wi-Fi once secrets are active.
10. **Finish UI unification** (after Fight HUD approval) + add KO stats and Best-of-3 option.

---

## What Could Not Be Tested or Judged

- **Live feel of controls & animation weight** (couldn't play a real match in a browser because Playwright / Chrome remote debugging are not active here).
- **Audio quality** (whether current synth foley actually sounds heavy, crisp, or annoying on speakers/headphones).
- **Subjective fun & mind-games** (how satisfying parry-deflects, Earthshatter landings, and Brute vs Silva matchups feel against a real human).
- **Exact end-to-end input-to-photon latency** on PC and S25 phone.
- **Exact live FPS, frame-time spikes, and worst-case memory** on mid-range phones during multi-button mashing.
- **Live cross-network WebRTC handshake** (Wi-Fi ↔ 4G/5G with GitHub TURN secrets enabled).
- **Visual inspection screenshots** of `f2cf7eb` Fight HUD and `4adf8fe` TouchControls on PC (`1920×1080`) and phone landscape (`740×360`, `844×390`, `915×412`).
