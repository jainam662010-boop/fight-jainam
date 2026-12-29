# Arena Game Audit (`AUDIT.md`)

Date: 2026-12-29
Baseline commit: `0cc4e4f` (`chore: baseline before audit`)
Scope: Step 1 — Audit only. **No `src/` code was modified and no files were deleted.**

## Build & Test Baseline (Actually Run)

- **`npm run build` (`tsc --noEmit && vite build`)**: **PASSED** in `614ms`
  - `dist/index.html`: `2.19 kB` (gzip `0.95 kB`)
  - `dist/assets/index-CWuQlIhH.css`: `28.47 kB` (gzip `7.05 kB`)
  - `dist/assets/index-oS1qJT0M.js`: `1,029.20 kB` (gzip `274.06 kB`)
  - Non-blocking warnings:
    - `vite.config.ts:2:35` imports `./build/basePath` without a file extension.
    - Main JS chunk exceeds `750 kB` (`1,029.20 kB`).
- **`npx vitest run`**: **PASSED** — `7` test files, `23` tests passed in `1.30s`.
  - `quality.test.ts` (3), `arenaConfig.test.ts` (4), `cameraRig.test.ts` (3), `locomotion.test.ts` (3), `assetPaths.test.ts` (4), `inputCommand.test.ts` (3), `fixedStepClock.test.ts` (3).
- **Note**: Passing build/unit tests do **not** validate live gameplay feel, real-device FPS, or cross-network WebRTC.

## Verified Asset Sizes

| Path | Size | Status |
|---|---:|---|
| `dist/` (entire production build) | **22.88 MB** | Deployed to GitHub Pages |
| `public/assets/models/characters/p3_fate_knight_packed.glb` | **6.89 MB** | Active (P1 selectable: Silva Stone) |
| `public/assets/models/characters/p1_paladin_packed.glb` | **5.22 MB** | Active (P1 default: Paladin) |
| `public/assets/models/characters/p2_brute_packed.glb` | **5.14 MB** | Active (P2: Brute) |
| `public/assets/models/characters/fighter-1-animated.glb` | **4.62 MB** | **Unused in live gameplay** (dev comparison toggle only) |
| `public/favicon.svg` | 0.00 MB | Active |

Untracked workspace clutter (not deleted):
- `Run To Rolling.fbx.crdownload` (incomplete download)
- `Yelling While Standing.fbx.crdownload` (incomplete download)
- `scripts/__pycache__/`

---

## Findings

### Critical

#### 1. Online `p1Archetype` (Silva Stone), KO, and VFX events are not synced over WebRTC
- **Severity**: Critical
- **Files**: `src/core/SimulationState.ts` (`MatchSimSnapshot`), `src/characters/CharacterStage.ts:183-246`, `src/app/ArenaApp.ts:681-709`
- **How to reproduce**: Start an online room. Have the host pick **Silva Stone** and attack/KO the guest.
- **Cause**: `MatchSimSnapshot` only sends `tick`, `elapsed`, `mapId`, `p1`, and `p2` (position, velocity, facing, speed, hp, stamina, guarding, cooldowns, `statusText`, `activeState`). It omits `p1Archetype` (`'paladin' | 'silva'`), `koWinner`, active attack triggers/projectiles/mandalas, and countdown state. `applyRemoteSnapshot()` only lerps position and calls `updateLocomotionBlend()` — it never triggers attack animations, hit reactions, death/victory clips, KO banner, or combat VFX on the guest.
- **Fix**: Extend `MatchSimSnapshot` with `p1Archetype`, `koWinner`, `countdownTimer`, and compact action/event flags (or an event ring buffer). Update `applyRemoteSnapshot()` to swap P1 model if archetype mismatches, trigger discrete animation states, and spawn matching VFX/KO banner on the guest.

#### 2. Online rematch, pause "Main Menu", and KO "Menu" do not reset connection, timers, or notify opponent
- **Severity**: Critical
- **Files**: `src/ui/MenuOverlay.ts:189, 307`, `src/app/ArenaApp.ts:242-246, 391-402, 466-470`
- **How to reproduce**:
  1. Connect two players online. On pause or KO, click **MAIN MENU** or **REMATCH**.
  2. Or open **PLAY ONLINE → CREATE ROOM**, then click **← BACK**.
- **Cause**:
  - `MenuOverlay` **← BACK** (`line 189`) calls `this.show('title')` without calling `network.dispose()`, leaving the PeerJS room open and listening.
  - `MenuOverlay` pause **MAIN MENU** (`line 307`) only calls `this.show('title')` — it does **not** reset the match, stop `countdownTimer` / `impactSlowTimer` / `koElapsed`, stop `windNode` ambience, clear `bursts`, or disconnect `network`.
  - KO **REMATCH** (`line 466`) and pause **REMATCH** (`line 286`) call `resetMatch()` locally only — they do not send a rematch request or require both players to accept online.
- **Fix**: Add a single `returnToMainMenu()` method in `ArenaApp` that calls `resetMatch()`, clears all timers/countdown DOM/input buffers, pauses or silences combat audio, calls `network.dispose()`, and sets `paused = false`. Add explicit `rematch_request` / `rematch_accept` / `leave` messages in `PeerJsAdapter` so online rematch requires both players to agree.

#### 3. Online cross-network cellular/symmetric NAT connections have no working TURN relay
- **Severity**: Critical (for real internet play across different networks)
- **Files**: `src/core/PeerJsAdapter.ts`
- **How to reproduce**: Host on one network (e.g. Wi-Fi) and join from a phone on 4G/5G carrier NAT.
- **Cause**: Only public Google STUN servers (`stun.l.google.com:19302`, `stun1.l.google.com:19302`) are configured. The previously configured public `openrelay.metered.ca` TURN server stalled ICE negotiation even on localhost and was removed in `cc49c4b`.
- **Fix**: Configure a reliable, authenticated TURN relay (e.g. Metered/Cloudflare/coturn with short-lived credentials) with graceful fallback and clear timeout error UI if direct ICE fails.

---

### High

#### 4. Guest online input has no client-side prediction or reconciliation
- **Severity**: High
- **Files**: `src/app/ArenaApp.ts:681-701`, `src/characters/CharacterStage.ts:217-246`
- **How to reproduce**: Join a host room over a real network (50–150 ms RTT) and move or dodge as P2.
- **Cause**: Guest sends input at ~30 Hz and waits for the host's `30 Hz` snapshot before moving its own character (`applyRemoteSnapshot`). All motion feels delayed by full RTT + snapshot interval.
- **Fix**: Predict local P2 movement immediately on the guest using the same `LocomotionController.step()` at 60 Hz, tag inputs with sequence numbers, and smoothly reconcile against authoritative host snapshots.

#### 5. No dedicated disconnect modal / recovery back to Main Menu during an active match
- **Severity**: High
- **Files**: `src/app/ArenaApp.ts:264-267`
- **How to reproduce**: While in an online match, close the other player's tab or turn off their network.
- **Cause**: `onStatus('disconnected')` abruptly switches to `this.menu.show('room')` with a status string instead of showing a clean disconnect notice with a **Main Menu** button that disposes the session and resets match state.
- **Fix**: Add a dedicated disconnect state/dialog that stops simulation, shows why the connection ended, and offers **Return to Main Menu** (full cleanup) or **Host New Room**.

#### 6. GPU memory leak when switching between Paladin and Silva Stone (`swapModel`)
- **Severity**: High (mobile crash / WebGL OOM after repeated switches)
- **Files**: `src/characters/CharacterRig.ts:357-385`
- **How to reproduce**: Repeatedly switch P1 between Paladin and Silva Stone in Character Select.
- **Cause**: `swapModel()` removes `this.glbGroup` from `this.bodyPivot` (`this.bodyPivot.remove(this.glbGroup)`), calls `this.player.dispose()`, and drops the reference — **without disposing** the old model's `BufferGeometry`, `Material`, or `Texture` objects on the GPU.
- **Fix**: Recursively traverse the outgoing `this.glbGroup` and dispose geometries, materials, and texture maps (`map`, `normalMap`, `roughnessMap`, `metalnessMap`, `emissiveMap`) before loading the replacement.

#### 7. `SoundManager.play()` still references unused `SOUND_FILES` / `resolveAssetUrl` / `pools` / `missing` and creates new Web Audio nodes per sound
- **Severity**: Medium-High (minor GC/CPU spikes on rapid button mashing)
- **Files**: `src/audio/SoundManager.ts:127-134, 249-270`
- **How to reproduce**: Mash attack/dodge/step triggers repeatedly on a low-end phone.
- **Cause**: `playNoiseBurst()` allocates a brand-new `AudioBuffer`, fills it on the main thread with `Math.random()`, and creates a new `AudioBufferSourceNode`, `BiquadFilterNode`, and `GainNode` every single time a footstep, swing, hit, or earthshatter plays.
- **Fix**: Pre-generate one shared white-noise `AudioBuffer` once in `unlock()` and reuse it across all noise bursts. Remove dead `SOUND_FILES`, `pools`, and `missing` fields (or wire real audio files cleanly if added later).

#### 8. Per-press `MeshBasicMaterial` allocations in `CombatSystem` (no pooling)
- **Severity**: Medium-High (GC pauses during heavy combat on phones)
- **Files**: `src/combat/CombatSystem.ts:116-127, 200-220, 232-270, 310-360, 383-420`
- **How to reproduce**: Rapidly trigger slashes, Earthshatter, Crimson Bolt, Pulse, and Silva Mandala in a 60-second fight.
- **Cause**: Every `spawnSlashArc`, `spawnFateMandala`, `triggerEarthshatter`, `triggerCrimsonBolt`, `triggerPulse`, `spawnShockwave`, and `spawnBranchingCrack` calls `new MeshBasicMaterial(...)` and `new Mesh(...)` (and disposes on expire). While disposal prevents unbounded leaks, repeated material allocations trigger JS GC and shader state churn.
- **Fix**: Maintain small fixed pools for shockwaves, slash arcs, mandalas, cracks, and projectiles (pre-allocate meshes & materials on init and toggle `.visible` + update opacity/scale).

#### 9. Duplicate / conflicting mouse click & touch control wiring notes
- **Severity**: Medium
- **Files**: `src/app/ArenaApp.ts:500-515`, `src/ui/TouchControls.ts`, `src/app/ArenaApp.ts:281-285`
- **How to reproduce**: Click anywhere on the canvas during local play with a menu closed or when clicking UI edges.
- **Cause**: `onPointerUp` on `elements.stage` queues `'light'` on any left click with `< 6px` drag movement. On phones/desktop, clicking the stage while trying to focus the canvas or tap-skipping fires an attack on release if not suppressed.
- **Fix**: Guard `onPointerUp` attack trigger behind `!this.paused && !this.koWinner && !this.introActive && !this.menu.isOpen` (expose menu visibility state).

---

### Medium

#### 10. Console errors on every boot from missing `waystone.glb` and `gate-finial.glb`
- **Severity**: Medium
- **Files**: `src/assets/catalog.ts:1-25`
- **How to reproduce**: Open browser DevTools Network/Console on first load.
- **Cause**: `GLB_SLOTS` requests `assets/models/ruins/waystone.glb` and `assets/models/ruins/gate-finial.glb`, neither of which exists in `public/assets/`. Each boot logs 2 HTTP 404 requests before falling back to procedural geometry.
- **Fix**: Either add the authored GLBs or remove/gate the missing slots in `catalog.ts` so boot completes with zero 404 console errors.

#### 11. `resetMatch()` does not clear timers, countdown element, input buffers, or ambience
- **Severity**: Medium
- **Files**: `src/app/ArenaApp.ts:427-438`
- **How to reproduce**: Trigger Rematch during `3-2-1-FIGHT!` countdown or during an Earthshatter hit-stop slow-mo pulse.
- **Cause**: `resetMatch()` clears `koWinner`, `koElapsed`, `koBanner`, `cineTop`/`cineBot`, combat FX, positions, and camera — but leaves `countdownTimer`, `countdownEl`, `impactSlowTimer`, and `hitStop` active.
- **Fix**: Clear `countdownTimer`, remove `countdownEl`, reset `impactSlowTimer = 0`, and reset `hitStop` inside `resetMatch()`.

#### 12. Missing UI screens and flows requested for Step 4
- **Severity**: Medium (planned for Step 4)
- **Files**: `src/ui/MenuOverlay.ts`, `src/app/ArenaApp.ts:440-472`
- **Missing items**:
  - Dedicated **Controls** screen and **Settings** screen (currently only minimal inline pause controls).
  - Loading screen with progress bar during hero model swaps (`swapModel()`).
  - Result screen match stats (damage dealt, hits landed, parries, match duration) and **Change Character** button.
  - Consistent online rematch accept flow (both players must confirm).
  - `src/app/ArenaApp.ts:723-736`: `TouchControls.setCooldowns()` passes `0` for P1's `SP` button cooldown and never updates `SILVA` vs `PALADIN` labels cleanly.

#### 13. Unused production asset (`fighter-1-animated.glb`, 4.62 MB) inflates deployment size
- **Severity**: Medium
- **Files**: `public/assets/models/characters/fighter-1-animated.glb`
- **How to reproduce**: Inspect `dist/` size (`22.88 MB` total).
- **Cause**: `fighter-1-animated.glb` (`4.62 MB`, ~20% of `dist/`) is only referenced by the developer dashboard comparison toggle and is never used in normal gameplay.
- **Fix**: Confirm with the user before moving/removing it from `public/` (or excluding it from production builds).

---

### Low

#### 14. Dead DOM element `.controls-hint` still constructed in `Hud.ts`
- **Severity**: Low
- **Files**: `src/ui/Hud.ts:87-94`
- **Cause**: `.controls-hint` and `.touch-controls--move-only` remain in the HUD DOM template even though newer `TouchControls` and cleaner UI CSS hide/replace them.
- **Fix**: Clean up unused template markup and dead CSS in Step 4.

#### 15. `vite.config.ts` native config warning & oversized JS bundle chunk
- **Severity**: Low
- **Files**: `vite.config.ts:2`
- **Cause**: Imports `./build/basePath` without extension (`configLoader: 'native'` warning); single JS chunk is `1,029.20 kB` (> `750 kB` Vite threshold).
- **Fix**: Add `.ts`/`.js` extension to `./build/basePath` import and optionally split `three` into a vendor chunk via `build.rolldownOptions.output.codeSplitting`.

#### 16. `THREE.WebGLShadowMap: PCFSoftShadowMap has been removed` console warning
- **Severity**: Low
- **Cause**: Current Three.js version logs deprecation/removal notice every boot and falls back to `PCFShadowMap`.
- **Fix**: Switch shadow map type to `PCFShadowMap` in `RendererHost.ts`.

---

## Recommended Fix Order (For Step 2+)

1. **Step 2 — Bugs (sync, crashes, cleanup, leaks)**
   - Sync `p1Archetype`, `koWinner`, countdown, and combat events in `MatchSimSnapshot` / `applyRemoteSnapshot`.
   - Add `returnToMainMenu()` with full state/timer/audio/network teardown; fix `← BACK` room leak and pause/KO Menu flow.
   - Add online rematch accept protocol (`rematch_request` / `rematch_accept`).
   - Add guest disconnect modal with clean return to Main Menu.
   - Fix `CharacterRig.swapModel()` GPU geometry/material/texture disposal leak.
   - Clear `countdownTimer`, `countdownEl`, `impactSlowTimer` in `resetMatch()`.
   - Guard `onPointerUp` stage click attack when menu/paused/intro/KO is active.
   - Fix `waystone.glb` / `gate-finial.glb` 404s and `PCFShadowMap` warning.
2. **Step 3 — Optimisation**
   - Pool `CombatSystem` materials/meshes (slash arcs, shockwaves, mandalas, cracks, projectiles).
   - Pre-generate shared noise buffer in `SoundManager`.
   - Split vendor chunk in Vite config and decide on `fighter-1-animated.glb` (`4.62 MB`).
   - Measure before/after frame times and memory across 10 consecutive matches.
3. **Step 4 — UI & Game Flow**
   - Title → Play Online / Local / Controls / Settings → Room → Character Select → Loading → Intro → Fight → Result (stats, Rematch, Change Character, Main Menu).
   - Consistent dark steel / bronze / ice-blue theme across desktop and landscape phone.

## What Could Not Be Tested

- **Physical phone hardware** (real GPU FPS, thermal throttling, touch latency, iOS Safari WebGL context recovery, safe-area cutouts).
- **Cross-network 4G/5G cellular WebRTC** (two real devices on different networks behind symmetric NAT; only 2-tab same-PC connection was verified in earlier commit `cc49c4b`).
- **Sustained 60 FPS GPU profiling** in a hardware-accelerated browser session during this audit turn (Step 1 was strictly code inspection + build/Vitest run).
