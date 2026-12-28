import bpy
import os
import sys

def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def pack_character(base_fbx, clip_specs, out_glb):
    clear_scene()
    print(f"[PACK] Base: {base_fbx}")
    bpy.ops.import_scene.fbx(filepath=base_fbx, use_anim=True)

    base_arm = next((obj for obj in bpy.data.objects if obj.type == 'ARMATURE'), None)
    if not base_arm:
        raise RuntimeError(f"No armature found in {base_fbx}")

    # Collect existing objects so imported clip FBXs can be cleanly removed afterwards
    base_objs = set(bpy.data.objects)
    base_action = base_arm.animation_data.action if base_arm.animation_data else None

    if not base_arm.animation_data:
        base_arm.animation_data_create()

    # Clear default action slot / NLA tracks before pushing clean named tracks
    for tr in list(base_arm.animation_data.nla_tracks):
        base_arm.animation_data.nla_tracks.remove(tr)

    def push_action_track(name, action):
        if action is None:
            print(f"[WARN] Missing action for {name}")
            return
        act = action.copy()
        act.name = name
        act.use_fake_user = True
        track = base_arm.animation_data.nla_tracks.new()
        track.name = name
        start = int(act.frame_range[0])
        strip = track.strips.new(name, start, act)
        strip.action_frame_start = act.frame_range[0]
        strip.action_frame_end = act.frame_range[1]
        print(f"[CLIP] {name}: frames {act.frame_range[0]:.1f} -> {act.frame_range[1]:.1f}")

    # Cache imported FBX actions by file path so shared files import once
    action_cache = {}
    action_cache[os.path.normcase(os.path.abspath(base_fbx))] = base_action

    for clip_name, fbx_path in clip_specs:
        key = os.path.normcase(os.path.abspath(fbx_path))
        if key not in action_cache:
            before_objs = set(bpy.data.objects)
            before_acts = set(bpy.data.actions)
            bpy.ops.import_scene.fbx(filepath=fbx_path, use_anim=True)
            new_objs = [o for o in bpy.data.objects if o not in before_objs]
            new_acts = [a for a in bpy.data.actions if a not in before_acts]
            clip_arm = next((o for o in new_objs if o.type == 'ARMATURE'), None)
            found_act = None
            if clip_arm and clip_arm.animation_data and clip_arm.animation_data.action:
                found_act = clip_arm.animation_data.action.copy()
            elif new_acts:
                found_act = new_acts[0].copy()
            action_cache[key] = found_act
            # Remove all duplicate meshes/armatures from the clip FBX
            for o in new_objs:
                bpy.data.objects.remove(o, do_unlink=True)
            for a in new_acts:
                if a != found_act:
                    bpy.data.actions.remove(a, do_unlink=True)

        push_action_track(clip_name, action_cache[key])

    # Clear active action so glTF exporter reads exclusively from NLA_TRACKS
    base_arm.animation_data.action = None

    # Downscale huge textures to max 1024px for fast mobile loading
    for img in bpy.data.images:
        if img.size[0] > 1024 or img.size[1] > 1024:
            print(f"[TEX] Resizing {img.name}: {img.size[0]}x{img.size[1]} -> 1024")
            try:
                img.scale(1024, 1024)
            except Exception as e:
                print(f"[TEX WARN] Could not resize {img.name}: {e}")

    os.makedirs(os.path.dirname(out_glb), exist_ok=True)
    export_kwargs = dict(
        filepath=out_glb,
        export_format='GLB',
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials='EXPORT',
        export_animations=True,
        export_animation_mode='NLA_TRACKS',
        export_force_sampling=True,
        export_optimize_animation_size=True,
        export_draco_mesh_compression_enable=False,
    )
    bpy.ops.export_scene.gltf(**export_kwargs)
    size_mb = os.path.getsize(out_glb) / (1024 * 1024)
    print(f"[DONE] Wrote {out_glb} ({size_mb:.2f} MB)")

if __name__ == "__main__":
    mixamo_dir = os.path.abspath("public/assets/mixamo")
    out_dir = os.path.abspath("public/assets/models/characters")

    pack_character(
        os.path.join(mixamo_dir, "p1_run.fbx"),
        [
            ("idle", os.path.join(mixamo_dir, "p1_block.fbx")),
            ("walk", os.path.join(mixamo_dir, "p1_walk.fbx")),
            ("run", os.path.join(mixamo_dir, "p1_run.fbx")),
            ("slash", os.path.join(mixamo_dir, "p1_slash.fbx")),
            ("parry", os.path.join(mixamo_dir, "p1_block.fbx")),
            ("hit", os.path.join(mixamo_dir, "p1_impact.fbx")),
            ("death", os.path.join(mixamo_dir, "p1_death.fbx")),
        ],
        os.path.join(out_dir, "p1_paladin_packed.glb"),
    )

    pack_character(
        os.path.join(mixamo_dir, "p2_idle.fbx"),
        [
            ("idle", os.path.join(mixamo_dir, "p2_idle.fbx")),
            ("walk", os.path.join(mixamo_dir, "p2_walk.fbx")),
            ("run", os.path.join(mixamo_dir, "p2_walk.fbx")),
            ("cast_bolt", os.path.join(mixamo_dir, "p2_punch.fbx")),
            ("pulse", os.path.join(mixamo_dir, "p2_slam.fbx")),
            ("roar", os.path.join(mixamo_dir, "p2_roar.fbx")),
        ],
        os.path.join(out_dir, "p2_brute_packed.glb"),
    )
