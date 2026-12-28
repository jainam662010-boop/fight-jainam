import bpy
import math
import os
from mathutils import Euler, Quaternion, Vector

BASE = os.path.abspath(r"dark-fantasy-knight-free-knight/BentoPack_Knight_Free/01_Knight")
P1_SRC_GLB = os.path.abspath(r"public/assets/models/characters/player_1_movement_v1.glb")
OUT_GLB = os.path.abspath(r"public/assets/models/characters/player_1_movement_v2.glb")

def find_file(root, target_name):
    for r, d, files in os.walk(root):
        if target_name in files:
            return os.path.join(r, target_name)
    return None

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=P1_SRC_GLB)
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.name != 'Icosphere']
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o.name == 'Icosphere':
        bpy.data.objects.remove(o, do_unlink=True)

# Remove old flattened actions we are replacing with TRUE native *_inplace FBXs
for old_name in ("walk", "march", "run", "idle"):
    act = bpy.data.actions.get(old_name)
    if act:
        bpy.data.actions.remove(act, do_unlink=True)

NATIVE_CLIPS = [
    ("idle",  "A_Knight_idle_sword.fbx"),
    ("walk",  "A_Knight_walk_inplace.fbx"),
    ("march", "A_Knight_km_walk_forward_inplace.fbx"),
    ("run",   "A_Knight_run_inplace.fbx"),
]

arm.animation_data_create()
for clip_name, fname in NATIVE_CLIPS:
    fp = find_file(BASE, fname)
    if not fp:
        print(f"MISSING: {clip_name} -> {fname}")
        continue
    old_objs = set(bpy.data.objects)
    old_acts = set(bpy.data.actions)
    bpy.ops.import_scene.fbx(filepath=fp)
    tmp_objs = [o for o in bpy.data.objects if o not in old_objs]
    new_acts = [a for a in bpy.data.actions if a not in old_acts]
    if new_acts:
        act = new_acts[0]
        act.name = clip_name
        act.use_fake_user = True
        arm.animation_data.action = act
        f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
        # Check foot contact & hip drift!
        bpy.context.scene.frame_set(f0)
        p0 = arm.pose.bones["pelvis"].matrix.translation.copy()
        bpy.context.scene.frame_set(f1)
        p1 = arm.pose.bones["pelvis"].matrix.translation.copy()
        print(f"NATIVE_INPLACE {clip_name} ({fname}): frames={f0}..{f1} drift={(p1-p0).length:.3f}m")
    for o in tmp_objs:
        bpy.data.objects.remove(o, do_unlink=True)

# Make sure idle is active for export
idle_act = bpy.data.actions.get("idle")
if idle_act:
    arm.animation_data.action = idle_act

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
    export_animation_mode='ACTIONS',
    export_image_format='AUTO',
    export_bake_animation=True,
    export_frame_step=1,
    export_force_sampling=True,
)
print(f"EXPORTED_V2: {OUT_GLB} ({os.path.getsize(OUT_GLB)/(1024*1024):.2f} MB)")
