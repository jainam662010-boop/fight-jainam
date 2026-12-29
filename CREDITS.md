# Audio & Asset Credits (`CREDITS.md`)

> **Status**: Recorded third-party audio samples could **not** be automatically downloaded in this sandbox environment. The game ships with a sample-ready `SoundManager` that preloads real `.mp3`/`.wav` files from `public/assets/audio/` whenever present, avoids repeating the same variation twice in a row, adds slight random pitch variance, and ducks music/ambience on heavy impacts. Until real samples are placed in `public/assets/audio/`, it uses a layered procedural Web Audio fallback.

## Recommended Free Game-Safe Packs (Drop into `public/assets/audio/`)

| Role | Drop-in Filename(s) | Recommended Source | Licence |
|---|---|---|---|
| **Earthshatter charge (rising)** | `earthshatter_charge.mp3` | Sonniss GameAudioGDC (Ice/Magic riser) or Freesound ("ice charge riser") | Royalty-free / CC0 |
| **Earthshatter impact (crack + thud + debris)** | `earthshatter_1.mp3`, `earthshatter_2.mp3`, `earthshatter_3.mp3` | Kenney *Impact Sounds* (CC0) layered with Freesound ("ice crack shatter") | CC0 |
| **Sword hit (3 variations)** | `sword_hit_1.mp3`, `sword_hit_2.mp3`, `sword_hit_3.mp3` | Kenney *RPG Audio* / *Impact Sounds* | CC0 |
| **Sword swing (3 variations)** | `swing_1.mp3`, `swing_2.mp3`, `swing_3.mp3` | Kenney *RPG Audio* / Freesound ("sword whoosh") | CC0 |
| **Bolt hit (3 variations)** | `bolt_hit_1.mp3`, `bolt_hit_2.mp3`, `bolt_hit_3.mp3` | Sonniss GameAudioGDC / Freesound ("magic impact") | Royalty-free / CC0 |
| **Footsteps on ice (3 variations)** | `step_ice_1.mp3`, `step_ice_2.mp3`, `step_ice_3.mp3` | Freesound ("footstep snow ice crunch" — filter by CC0) | CC0 |
| **Footsteps on stone (3 variations)** | `step_stone_1.mp3`, `step_stone_2.mp3`, `step_stone_3.mp3` | Kenney *Impact Sounds* / Freesound (filter by CC0) | CC0 |
| **Block (dull thud)** | `block.mp3` | Kenney *Impact Sounds* (shield/wood-metal thud) | CC0 |
| **Parry / deflect (bright clang)** | `parry.mp3` | Freesound ("sword clang metal ring" — filter by CC0) | CC0 |
| **War Roar / Aegis Burst** | `roar.mp3`, `aegis.mp3` | Sonniss GameAudioGDC / Freesound (filter by CC0) | Royalty-free / CC0 |
| **Crimson bolt / pulse** | `bolt_cast.mp3`, `pulse.mp3` | Sonniss GameAudioGDC (Sci-Fi / Magic Whoosh) | Royalty-free |
| **UI click** | `click.mp3` | Kenney *UI Audio* | CC0 |

### Where to download
- **Kenney (100% CC0)**: https://kenney.nl/assets?q=audio
- **Sonniss GameAudioGDC (Royalty-free, commercial OK)**: https://sonniss.com/gameaudiogdc
- **Freesound (Filter by License → Creative Commons 0)**: https://freesound.org

When you drop any of the files above into `public/assets/audio/`, run `localStorage.setItem('frostspire.useAudioFiles', '1')` once in DevTools and reload — `SoundManager` automatically decodes and plays them (picking a random variation without repeating the previous one, with slight pitch variance and ambience ducking).

## Frostspire Pass — Recommended CC0 PBR Textures (Poly Haven / ambientCG)

> **Status**: External binary PBR textures and KTX2 transcoding tools are **not** bundled or downloaded automatically in this environment. The arena currently uses procedural multi-layer canvas textures, instanced perimeter rubble, wind-swept banners, warm ember braziers, cold key light, and warm silhouette rim light.

| Surface | Recommended Pack | Source | Licence |
|---|---|---|---|
| **Snow ground** | `snow_02` (Color, Normal, Roughness) | Poly Haven (`https://polyhaven.com/a/snow_02`) | CC0 |
| **Glacial ice & cracks** | `Ice003` (Color, Normal, Roughness) | ambientCG (`https://ambientcg.com/view?id=Ice003`) | CC0 |
| **Ruins & pillars stone** | `medieval_blocks_03` / `Rock030` | Poly Haven / ambientCG | CC0 |
| **KTX2 compression** | `toktx --t2 --genmipmap --encode uastc` | KTX-Software | Apache-2.0 |

## HUD Icons (Credit Reference)
- Current fight HUD uses minimal custom inline SVG geometric crests (shield, arcane hex, gauntlet) styled in flat bronze/steel.
- For drop-in raster/SVG replacements, **game-icons.net** (CC BY 3.0 — https://game-icons.net) provides matching medieval sword, shield, and fist icons (record individual author credits when downloaded).
