# Frostspire Pass — Milestone I (Arena Only)

An original frozen mountain pass arena built with **Three.js**, **TypeScript**, and **Vite**. Designed for both phones and PCs, with a static production build ready for **GitHub Pages**.

> Milestone I contains **only the arena** — no characters, combat, weapons, menus, or movement systems.

## Features

- **Fixed elevated arena camera** with responsive aspect-ratio framing (`src/camera/cameraRig.ts`) so landscape PCs and portrait phones keep the full fighting ellipse legible.
- **Readable pale-blue ice center** with procedural surface cracks, frost variation, low ice shelf, clearcoat sheen, and subtle soft light glints (no expensive full-screen planar reflections or post-processing).
- **Weathered perimeter ruins** built from a modular kit (`src/world/RuinKit.ts`): *The Sundered Gate*, flanking broken arches, colonnade remnants, broken walls, and foreground framing piers.
- **Layered depth & atmosphere**: snow terrain, instanced faceted rock banks, five distant mountain silhouette layers, cold daylight lighting rig, drifting mist, and wind-blown snowfall.
- **Quality presets (`Low` / `Medium` / `High`)** accessible from the bottom-right selector or keys `1` / `2` / `3`, persisted in `localStorage`. Composition, camera, lighting direction, and palette stay consistent across all three tiers; only pixel ratio, shadow maps, detail tier, mist/snow density, rock count, anisotropy, and ice glints scale.
- **GitHub Pages subpath safety** via `build/basePath.ts` and `src/assets/assetPaths.ts`.
- **Optional Blender GLB slot loader** (`src/assets/GlbAssetLoader.ts`) with automatic procedural fallbacks.

## Architecture

| Module | Responsibility |
| --- | --- |
| `src/arena/config.ts` | Single source of truth for arena dimensions, playable bounds, `centerClearRadius`, and the two reserved spawn points (`p1`, `p2`). |
| `src/world/` | Ice field, snow terrain, rock banks, ruin kit/layout, distant mountains, shared materials, procedural textures, palette. |
| `src/lighting/LightingRig.ts` | Cold daylight hemisphere fill, shadow-casting winter sun, shadowless glacier rim light. |
| `src/atmosphere/` | Sky dome, distance fog, drifting mist/cloud sprites, snowfall particles. |
| `src/camera/` | Pure framing math (`cameraRig.ts`) and Three.js `ArenaCamera` wrapper. |
| `src/assets/` | Subpath-safe URL resolver, GLB slot catalog, `GlbAssetLoader`. |
| `src/quality/` | `Low` / `Medium` / `High` preset definitions and device-hint / persistence controller. |
| `src/rendering/` | `RendererHost`, one-time environment map generator, clamped-delta `FrameLoop`. |
| `src/ui/Hud.ts` | Minimal title badge, read-only telemetry (`fps`, `draws`, `tris`), and quality selector. |

## Local Development

Requirements: Node.js 20+ (tested on Node `v26.7.0`, npm `12.0.2`).

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:5173`.

## Build & Verify

```bash
# Type-check + production build (outputs to dist/)
npm run build

# Preview production build locally
npm run preview

# Unit tests (Vitest)
npm run test

# Headless browser smoke test & screenshots (requires Chrome or Edge)
npm run test:browser
```

To verify a GitHub Pages repository subpath build locally:

```bash
# PowerShell
$env:VITE_BASE_PATH="/frostspire-pass/"; npm run build

# Bash / macOS / Linux
VITE_BASE_PATH=/frostspire-pass/ npm run build
```

## Deploying to GitHub Pages

A ready-to-use workflow is included at `.github/workflows/deploy.yml`:

1. Push this repository to GitHub (default branch `main`).
2. In your repository, go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. On each push to `main` (or manual dispatch), the workflow runs `npm ci`, `npm run test`, and `npm run build`, automatically resolving the base path from `GITHUB_REPOSITORY`:
   - `<owner>.github.io` → `/`
   - `<owner>/<repo>` → `/<repo>/`
4. Override manually anytime with `VITE_BASE_PATH`.

## Placeholder Assets & Replacement Guide

All surface textures and geometry fallbacks are currently procedural so the build stays fast, lightweight, and subpath-safe. Replace them progressively with original, licensed assets:

| Placeholder | Location | Replace With |
| --- | --- | --- |
| `waystone` GLB slot | `public/assets/models/ruins/waystone.glb` (currently missing → procedural monolith fallback) | Original Blender waystone export (Y-up, metres, origin at base, front `+Z`, `< 3k` tris, embedded compressed textures). |
| `gateFinial` GLB slot | `public/assets/models/ruins/gate-finial.glb` (currently missing → procedural crystal cluster fallback) | Original Blender crown/finial export (Y-up, metres, origin at base, `< 2k` tris). |
| Procedural ice maps | `src/world/textures.ts` (`createIceTextures`) | Tileable/mapped PBR ice albedo, roughness, and normal maps (512–1024px WebP/KTX2). |
| Procedural stone maps | `src/world/textures.ts` (`createStoneTexture`) | Weathered slate PBR albedo/roughness/normal set shared across ruins. |
| Procedural sky equirect | `src/world/textures.ts` (`createSkyTexture`) | Original cold-daylight HDR/EXR environment baked to a lightweight equirectangular texture. |
| Procedural mist / snowflake / glint sprites | `src/world/textures.ts` | Soft alpha-channel painted cloud/mist wisps and crisp frost glint mask. |
| Procedural ruin/rock/mountain geometry | `src/world/RuinKit.ts`, `RockGarden.ts`, `Mountains.ts` | Optional modular Blender GLB kits (keep near ruins detailed and distant peaks low-poly silhouettes). |

> **Note:** Until `waystone.glb` and `gate-finial.glb` are placed in `public/assets/models/ruins/`, the browser logs two 404 requests on startup and immediately renders their procedural fallbacks without error.

## Character Assets Found in Workspace (Not Yet Mounted)

Three character files are sitting in the project root and are **intentionally not loaded in Milestone I** so this milestone remains arena-only:

- `3f3c53f9b684170953cca2f6115da94d.glb` (~5.7 MB, matching `fc13dcae6a9fb64e92d894fd9ec3c6d1.jpg`) — **316,900 triangles**, untextured (no materials/images), unrigged (`skins: 0`), static (`animations: 0`). Must be decimated (target ~10–25k tris for phones), textured, and rigged before integrating.
- `a900646c-6129-4846-833a-3344e3719c49.usdz` (~24.7 MB, matching `40d1f9bd37dcb59aaada201ac7829f4d.jpg`) — **Apple USDZ** archive containing `scene.usdc` and 4 large JPEG PBR maps (~6.8 MB total). Convert to an optimized, decimated `.glb` before web deployment. Also note that its reference image closely resembles a copyrighted film character rather than an original design.
- `46056214-6501-4b86-b77d-247dba8cc248_2.glb` (~27.2 MB) — **499,914 triangles** (310,921 vertices), 1 material (`Material.001`) with 1 embedded PNG texture (`texture_20250901`), unrigged (`skins: 0`), static (`animations: 0`). Must be heavily decimated, texture-compressed, checked for up-axis/origin, and rigged before web/mobile deployment.

## Performance Notes

- Target budgets: **30 FPS on midrange phones**, **60 FPS on desktop**.
- Avoids planar reflection passes, screen-space effects, and heavy post-processing; uses instanced rocks, merged ruin geometry, a single directional shadow map (disabled on `Low`), and shared materials.
- Headless verification in this environment uses Chromium **SwiftShader** software WebGL, so measured FPS there does **not** reflect real phone or desktop GPU performance. Test on physical devices before locking budgets.

