import bpy
import os

BASE = os.path.abspath(r"dark-fantasy-knight-free-knight/BentoPack_Knight_Free/01_Knight")
SRC_GLB = os.path.abspath(r"public/assets/models/characters/player_1_walk_v4.glb")
OUT_GLB = os.path.abspath(r"public/assets/models/characters/player_1_walk_run_v6.glb")

def find_file(root, target_name):
    for r, d, files in os.walk(root):
        if target_name in files:
            return os.path.join(r, target_name)
    return None

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps = 30
bpy.ops.import_scene.gltf(filepath=SRC_GLB)
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.name != 'Icosphere']
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o.name == 'Icosphere':
        bpy.data.objects.remove(o, do_unlink=True)

# Clear existing NLA tracks so we rebuild them cleanly with ONLY walk & run replaced
arm.animation_data_create()
arm.animation_data.action = None
while len(arm.animation_data.nla_tracks) > 0:
    arm.animation_data.nla_tracks.remove(arm.animation_data.nla_tracks[0])

# Remove ONLY 'walk' and 'run'
for old_name in ("walk", "run"):
    act = bpy.data.actions.get(old_name)
    if act:
        bpy.data.actions.remove(act, do_unlink=True)

# Keep all other existing actions intact
kept = list(bpy.data.actions)
for a in kept:
    a.use_fake_user = True

# Import ONLY the two requested FBX clips
for clip_name, fname in (
    ("walk", "A_Knight_km_walk_forward_inplace.fbx"),
    ("run",  "A_Knight_run_inplace.fbx"),
):
    fp = find_file(BASE, fname)
    assert fp, f"Missing FBX: {fname}"
    old_o = set(bpy.data.objects)
    old_a = set(bpy.data.actions)
    bpy.ops.import_scene.fbx(filepath=fp)
    tmp_o = [o for o in bpy.data.objects if o not in old_o]
    new_a = [a for a in bpy.data.actions if a not in old_a]
    assert new_a, f"No action imported from {fname}"
    act = new_a[0]
    act.name = clip_name
    act.use_fake_user = True
    kept.append(act)
    print(f"REPLACED {clip_name} <- {fname} frames={int(act.frame_range[0])}..{int(act.frame_range[1])}")
    for o in tmp_o:
        bpy.data.objects.remove(o, do_unlink=True)

# Push ALL actions to NLA tracks with Blender 5.3 action_slot binding
arm.animation_data.action = None
for act in sorted(kept, key=lambda a: a.name):
    tr = arm.animation_data.nla_tracks.new()
    tr.name = act.name
    st = tr.strips.new(act.name, int(act.frame_range[0]), act)
    if hasattr(st, 'action_slot') and hasattr(act, 'slots') and len(act.slots) > 0:
        st.action_slot = act.slots[0]

bpy.ops.object.select_all(action='DESELECT')
arm.select_set(True)
for m in meshes:
    m.select_set(True)
bpy.context.view_layer.objects.active = arm

bpy.ops.export_scene.gltf(
    filepath=OUT_GLB,
    export_format='GLB',
    use_selection=True,
    export_yup=True,
    export_skins=True,
    export_animations=True,
    export_animation_mode='NLA_TRACKS',
    export_image_format='AUTO',
    export_bake_animation=True,
    export_frame_step=1,
    export_force_sampling=True,
)
print(f"EXPORTED_V6: {OUT_GLB} ({os.path.getsize(OUT_GLB)/(1024*1024):.2f} MB) clips={len(kept)}")

# Verify in clean Blender reimport
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=OUT_GLB)
va = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
print(f"VERIFY_BONES: {len(va.data.bones)}")
for a in sorted(bpy.data.actions, key=lambda x: x.name):
    va.animation_data.action = a
    if hasattr(va.animation_data, 'action_slot') and hasattr(a, 'slots') and len(a.slots) > 0:
        va.animation_data.action_slot = a.slots[0]
    f0, f1 = int(a.frame_range[0]), int(a.frame_range[1])
    max_m = 0.0
    for bn in ("thigh_l", "foot_l", "hand_r"):
        bpy.context.scene.frame_set(f0); bpy.context.view_layer.update()
        p0 = va.pose.bones[bn].matrix.translation.copy()
        bpy.context.scene.frame_set(f0 + max(1, (f1 - f0) // 2)); bpy.context.view_layer.update()
        pm = va.pose.bones[bn].matrix.translation.copy()
        max_m = max(max_m, (pm - p0).length)
    print(f"VERIFY_CLIP {a.name}: {f0}..{f1} move={max_m:.3f}m")
