import os
import sys

sys.path.insert(0, os.path.abspath("scripts"))
import pack_mixamo_to_glb as packer

# Use 512px max textures for Silva Stone so his packed GLB loads blazingly fast on phones (~7 MB)
def pack_silva_stone():
    import bpy
    root = os.path.abspath(".")
    out_glb = os.path.abspath("public/assets/models/characters/p3_fate_knight_packed.glb")

    clip_specs = [
        ("idle", os.path.join(root, "Sword And Shield Block (1).fbx")),
        ("walk", os.path.join(root, "Walking.fbx")),
        ("walk_armed", os.path.join(root, "Sword And Shield Walk.fbx")),
        ("run", os.path.join(root, "Running.fbx")),
        ("roll", os.path.join(root, "Run To Rolling.fbx")),
        ("slash", os.path.join(root, "Sword And Shield Slash.fbx")),
        ("cast_magic", os.path.join(root, "Standing 2H Magic Attack 01.fbx")),
        ("parry", os.path.join(root, "Sword And Shield Block (1).fbx")),
        ("victory", os.path.join(root, "Yelling While Standing.fbx")),
        ("roar", os.path.join(root, "Yelling While Standing.fbx")),
        ("death", os.path.join(root, "Flying Back Death.fbx")),
    ]

    packer.clear_scene()
    base_fbx = os.path.join(root, "Sword And Shield Walk.fbx")
    print(f"[PACK] Silva Stone base: {base_fbx}")
    bpy.ops.import_scene.fbx(filepath=base_fbx, use_anim=True)

    base_arm = next((obj for obj in bpy.data.objects if obj.type == 'ARMATURE'), None)
    if not base_arm:
        raise RuntimeError("No armature found")
    if not base_arm.animation_data:
        base_arm.animation_data_create()
    for tr in list(base_arm.animation_data.nla_tracks):
        base_arm.animation_data.nla_tracks.remove(tr)

    action_cache = {}
    action_cache[os.path.normcase(os.path.abspath(base_fbx))] = base_arm.animation_data.action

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
            for o in new_objs:
                bpy.data.objects.remove(o, do_unlink=True)
            for a in new_acts:
                if a != found_act:
                    bpy.data.actions.remove(a, do_unlink=True)

        act = action_cache[key]
        if act:
            c = act.copy()
            c.name = clip_name
            c.use_fake_user = True
            tr = base_arm.animation_data.nla_tracks.new()
            tr.name = clip_name
            strip = tr.strips.new(clip_name, int(c.frame_range[0]), c)
            strip.action_frame_start = c.frame_range[0]
            strip.action_frame_end = c.frame_range[1]
            print(f"[CLIP] {clip_name}: {c.frame_range[0]:.1f} -> {c.frame_range[1]:.1f}")

    base_arm.animation_data.action = None

    # Decimate ultra-high-poly knight meshes (~1M tris -> ~60K tris) so phones actually render him smoothly!
    for obj in list(bpy.data.objects):
        if obj.type != 'MESH' or not obj.data.polygons:
            continue
        poly_count = len(obj.data.polygons)
        if poly_count > 6000:
            bpy.context.view_layer.objects.active = obj
            mod = obj.modifiers.new(name='MobileDecimate', type='DECIMATE')
            mod.ratio = max(0.06, 8000.0 / poly_count)
            try:
                bpy.ops.object.modifier_apply(modifier=mod.name)
                print(f"[DECIMATE] {obj.name}: {poly_count} -> {len(obj.data.polygons)} polys")
            except Exception as e:
                print(f"[DECIMATE WARN] {obj.name}: {e}")

    for img in bpy.data.images:
        if img.size[0] > 512 or img.size[1] > 512:
            try:
                img.scale(512, 512)
            except Exception:
                pass

    os.makedirs(os.path.dirname(out_glb), exist_ok=True)
    bpy.ops.export_scene.gltf(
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
    print(f"[DONE] {out_glb} ({os.path.getsize(out_glb) / (1024 * 1024):.2f} MB)")

if __name__ == "__main__":
    pack_silva_stone()
