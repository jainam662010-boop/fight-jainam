# Credits & Asset Licenses

## Sound Effects & Ambience
All active built-in sound effects and ambient wind in `src/audio/SoundManager.ts` are **original procedural Web Audio API synthesis** written directly for this project (CC0 / Public Domain, free for commercial and non-commercial game use, zero external copyrighted audio).

Optional real audio overrides can be dropped into `public/assets/audio/` using the filenames below (`SoundManager` automatically prefers real MP3 files over synthesized foley):
- `earthshatter.mp3`, `parry.mp3`, `pulse.mp3`, `bolt_cast.mp3`, `bolt_hit.mp3`, `sword_hit.mp3`, `swing.mp3`, `hurt.mp3`, `death.mp3`, `ko.mp3`, `step_ice.mp3`, `step_stone.mp3`, `click.mp3`

Recommended CC0 / game-licensed free audio libraries:
- **Kenney Audio Packs** (CC0) — https://kenney.nl/assets?q=audio
- **Freesound.org** (filter by **Creative Commons 0**) — https://freesound.org
- **OpenGameArt.org** (filter by **CC0 / CC-BY**) — https://opengameart.org

## 3D Characters & Animations
- Character models & mocap animations packed from Mixamo FBXs (`p1_paladin_packed.glb`, `p2_brute_packed.glb`) via `scripts/pack_mixamo_to_glb.py`.
- Arena geometry, ruins, sky dome, ice shaders, and textures: original procedural Three.js code written for this project.
