# Full Codebase & Online Reliability Audit (`AUDIT_V2.md`)

Date: 2026-12-29
Commit audited: `f2cf7eb`
Status: **Audit only — no files deleted, no `src/` modified.**

## Build & Test Baseline
- **`npm run build`**: Pass (`298ms`, main JS `1,108.49 kB` / gzip `294.26 kB`).
- **`npx vitest run`**: Pass — `9` files, `30` tests.
- **Unused `.ts` files in `src/`**: None found (every module is imported).
- **Asset filename case check**: All 4 GLBs in `public/assets/models/characters/` match exact lowercase references.

---

## 1. Critical Online Reliability Bugs

| # | Bug | File & Line | Impact | Fix |
|---|---|---|---|---|
| **O1** | Host overwrites `latestRemoteInput = cmd` | `src/app/ArenaApp.ts:321-326` | If 2 guest packets arrive in 1 frame, button edges (`light`/`heavy`/`roll`/`power`) in the first packet are **silently dropped**. | OR-merge incoming edge flags into a pending edge buffer until consumed by the 60 Hz tick. |
| **O2** | Combat VFX, projectiles, impacts, and `power` cooldowns are **never** replicated to the guest | `src/characters/CharacterStage.ts`, `src/combat/CombatSystem.ts`, `src/core/SimulationState.ts` | Guest swings/takes damage **without seeing** host projectiles, Earthshatter cracks/spikes, Pulse waves, or hearing impacts. | Trigger matching `CombatSystem` visuals on the guest when `moveSeq` advances (or send a compact `events[]` list per snapshot). |
| **O3** | `quickMatch()` holds `frostspire-quickmatch-slot-1` for the **entire match** | `src/core/PeerJsAdapter.ts` | Once 2 players match via `Play Online`, **no one else** can use `Play Online` until the host quits. | Rotate across slots `1..N` or hand off to a fresh private room ID right after `conn.open`. |
| **O4** | `mapId` is not synced during Lobby / Character Select | `src/app/ArenaApp.ts:1145` | Guest only swaps arena **after** the match starts. | Include `mapId` in lobby/pick state sync. |
| **O5** | Rematch does not emit an explicit `match_reset` packet | `src/app/ArenaApp.ts` | Guest KO banner/timer can linger or desync briefly until next snapshot. | Broadcast explicit `match_reset` when both players accept rematch. |
| **O6** | No app-level ping/heartbeat timeout | `src/core/PeerJsAdapter.ts` | Silently killed phone tabs can stay stuck in "connected" state on the host. | Send lightweight heartbeat every 2s; trigger disconnect recovery after 6s silent. |
| **O7** | No TURN credentials configured in GitHub Secrets yet | `.github/workflows/deploy.yml` | Airtel/Jio CGNAT & AP-isolated routers hang at `checking` and fail (proven by both `SZNCD` & `JLJ28` logs on `106.195.12.191`). | Add free Metered/Cloudflare `VITE_TURN_URL`, `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL` secrets. |

---

## 2. Gameplay, Allocation & Architecture Issues

| # | Issue | File & Line | Impact | Fix |
|---|---|---|---|---|
| **A1** | God-class `ArenaApp.ts` (**1,340 lines**) | `src/app/ArenaApp.ts` | Fragile coupling across input, camera, networking, VFX, audio, menus, and KO DOM. | Extract `OnlineMatchController`, `MatchFlow`, and `KoBanner`. |
| **A2** | Bloated `CharacterRig.ts` (**1,066 lines**) | `src/characters/CharacterRig.ts` | Mixes loading, caching, weapons, debug gizmos, and animation. | Remove dead legacy branches (see table below) and extract `CharacterLoader`. |
| **A3** | Per-press `new MeshBasicMaterial` / `new Mesh` in `CombatSystem.ts` | `src/combat/CombatSystem.ts:247-251, 281-282, 325-329, 364-371` | Allocates materials on every Silva bolt, Brute bolt, Pulse telegraph, and **dummy mesh on every Earthshatter**. | Pool projectiles & telegraph ring; remove `dummyMat`/`dummyMesh`. |
| **A4** | `SoundManager.playNoiseBurst()` allocates a new `AudioBuffer` every sound | `src/audio/SoundManager.ts` | Main-thread GC churn during rapid footsteps/hits/roars on phones. | Pre-generate one shared noise buffer once in `unlock()`. |
| **A5** | Conflicting UI styles (`MenuOverlay` old rounded/gradient/ALL-CAPS vs flat steel/bronze `CombatHud`) | `src/ui/MenuOverlay.ts`, `src/styles.css` | Inconsistent visual language. | Migrate remaining screens after Fight HUD approval. |
| **A6** | `Hud.ts` constructs unused elements hidden by CSS `!important` | `src/ui/Hud.ts` | Dead DOM & fragile layout overrides (`html[data-screen='menu'] ...`). | Remove dead `.controls-hint` and drive visibility cleanly in JS. |
| **A7** | Bloated `styles.css` (**2,700+ lines** with 3× `.combat-hud`, 3× `.chud-card`, 2× `.menu-card`, 2× `.fighter-card`, dead `.touch-controls` / `.mobile-controls`) | `src/styles.css` | Hard to debug overrides and wasted bytes. | Deduplicate to one rule per component. |

---

## 3. Confirmed Dead Code & Unused Assets (Needs Approval to Delete)

| Location | Dead Item | Size / Risk |
|---|---|---|
| `src/characters/CharacterRig.ts` | `fbxClips` branch, `applyObsidianPlate` (always `false`), `scabbardProp` / `draw_sword` / `sheathe_sword` / `combo_spin` (no GLB has those clips), `useRawGlb` (always `true`), `originalGlbGroup` | ~180 lines of dead code |
| `public/assets/models/characters/fighter-1-animated.glb` | Only used by dev comparison toggle | **4.62 MB** (~20% of `dist/`) |
| `src/audio/SoundManager.ts` | `SOUND_FILES`, `pools`, `missing` (silenced with `void`) | Dead fields |
| `src/world/FrostspireDetails.ts` | `snowCapMat` (created & disposed, never assigned) | Dead material |
| `src/ui/Hud.ts` | `.controls-hint`, `onMoveChange` callback | Dead DOM/prop |
| `src/styles.css` | Dead `.touch-controls`, `.mobile-controls`, `.round-banner` & duplicate blocks | ~700+ dead lines |
| Workspace root | `Run To Rolling.fbx.crdownload`, `Yelling While Standing.fbx.crdownload`, `scripts/__pycache__/` | Temp clutter |

---

## Recommended Cleanup Order
1. **Online Reliability Pack (O1–O6)**: Fix dropped guest input edges, replicate combat VFX/projectiles/impacts to guest, fix `quickMatch` slot lock, sync `mapId` in lobby, explicit `match_reset`, and heartbeat timeout.
2. **Performance & Dead Code Pack (A3–A4, dead code table)**: Pool `CombatSystem` projectiles/telegraphs, reuse one `SoundManager` noise buffer, strip dead `CharacterRig` branches & unused `styles.css` duplicates (with your approval before deleting `fighter-1-animated.glb` or `.crdownload` files).
3. **UI Consistency & Refactor (A1–A2, A5–A6)**: Once you approve the flat steel/bronze Fight HUD, apply the same flat steel/bronze style to Lobby / Room / Character Select / Pause / Result and split `ArenaApp.ts`.
