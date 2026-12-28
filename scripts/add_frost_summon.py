import bpy
import math
import os
from mathutils import Vector, Euler

SRC = os.path.abspath(r"public/assets/models/characters/player_1_frost_knight.glb")
DST = os.path.abspath(r"public/assets/models/characters/player_1_frost_knight_summon.glb")


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / max(e1 - e0, 1e-6)))
    return t * t * (3.0 - 2.0 * t)


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)

arm = next((o for o in bpy.context.scene.objects if o.type == 'ARMATURE'), None)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name != 'Icosphere']
if not arm:
    raise RuntimeError("BLOCKER: No armature found in player_1_frost_knight.glb")

print(f"RIG_FOUND: bones={len(arm.data.bones)} meshes={[m.name for m in meshes]}")
for m in meshes:
    vgs = len(m.vertex_groups)
    print(f"  MESH_WEIGHTS: {m.name} verts={len(m.data.vertices)} vertex_groups={vgs}")

# 1. Test bending a knee (Shin_L) and elbow (Forearm_R) to confirm mesh deforms cleanly
deps = bpy.context.evaluated_depsgraph_get()
body = next(m for m in meshes if 'Body' in m.name)
eval_rest = body.evaluated_get(deps)
rest_coords = [v.co.copy() for v in eval_rest.data.vertices]

bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='POSE')
pb = arm.pose.bones
pb['Shin_L'].rotation_mode = 'QUATERNION'
pb['Forearm_R'].rotation_mode = 'QUATERNION'
pb['Shin_L'].rotation_quaternion = Euler((math.radians(45), 0, 0), 'XYZ').to_quaternion()
pb['Forearm_R'].rotation_quaternion = Euler((math.radians(-60), 0, 0), 'XYZ').to_quaternion()
bpy.context.view_layer.update()

eval_bent = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
max_disp = max((eval_bent.data.vertices[i].co - rest_coords[i]).length for i in range(len(rest_coords)))
print(f"DEFORM_TEST: Shin_L(45deg) + Forearm_R(-60deg) -> max_vertex_displacement={max_disp:.4f}m")
if max_disp < 0.05:
    raise RuntimeError("BLOCKER: Bending knee/elbow did not deform the mesh!")

# Reset pose cleanly
for b in pb:
    b.rotation_mode = 'QUATERNION'
    b.rotation_quaternion = (1, 0, 0, 0)
    b.location = (0, 0, 0)
bpy.context.view_layer.update()

# 2. Author the 3-second (72 frames @ 24 fps) `frost_summon` animation
bpy.context.scene.render.fps = 24
act = bpy.data.actions.new(name="frost_summon")
act.use_fake_user = True
if not arm.animation_data:
    arm.animation_data_create()
arm.animation_data.action = act

FRAMES = 72
for f in range(1, FRAMES + 1):
    t = (f - 1) / float(FRAMES - 1)  # 0..1 across 3.0s

    if t < 0.20:
        # Weight shift onto right leg, soft knee brace, feet planted
        w = smoothstep(0.0, 0.20, t)
        shift_x = 0.055 * w
        hip_z = -0.04 * w
        raise_k = 0.0
        hold_breath = 0.0
    elif t < 0.44:
        # Raise open right hand upward/forward with torso counter-turn and head look-up
        w = smoothstep(0.20, 0.44, t)
        shift_x = 0.055
        hip_z = -0.04 - 0.02 * w
        raise_k = w
        hold_breath = 0.0
    elif t < 0.74:
        # Hold summoned pose with subtle breathing tension
        sub = (t - 0.44) / 0.30
        shift_x = 0.055
        hip_z = -0.06 + 0.015 * math.sin(sub * math.pi * 2.0)
        raise_k = 1.0
        hold_breath = math.sin(sub * math.pi * 2.0)
    else:
        # Smooth settle back into neutral idle
        w = 1.0 - smoothstep(0.74, 1.0, t)
        shift_x = 0.055 * w
        hip_z = -0.04 * w
        raise_k = w
        hold_breath = 0.0

    rot = {
        "Hips": (0.04 * raise_k, 0.0, -0.08 * raise_k),
        "Spine": (-0.08 * raise_k + 0.02 * hold_breath, 0.0, 0.10 * raise_k),
        "Chest": (-0.10 * raise_k + 0.03 * hold_breath, 0.0, 0.14 * raise_k),
        "Neck": (-0.12 * raise_k, 0.0, -0.10 * raise_k),
        "Head": (-0.18 * raise_k, 0.0, -0.14 * raise_k),
        # Open right hand raises deliberately forward & upward
        "Shoulder_R": (0.0, 0.0, 0.18 * raise_k),
        "UpperArm_R": (-1.75 * raise_k + 0.05 * hold_breath, 0.0, 0.28 * raise_k),
        "Forearm_R": (-0.42 * raise_k - 0.15, 0.0, 0.0),
        "Hand_R": (-0.28 * raise_k, 0.0, 0.0),
        # Left arm stays balanced, sword lowered safely away from cloak/body
        "UpperArm_L": (-0.16 * (1.0 - raise_k) + 0.12 * raise_k, 0.0, -0.12),
        "Forearm_L": (-0.34, 0.0, 0.0),
        # Feet stay planted; gentle knee flex absorbs weight shift
        "Thigh_L": (-0.08 * (shift_x / 0.055 if shift_x else 0), 0.0, 0.0),
        "Shin_L": (0.14 * (shift_x / 0.055 if shift_x else 0), 0.0, 0.0),
        "Thigh_R": (-0.14 * (shift_x / 0.055 if shift_x else 0), 0.0, 0.0),
        "Shin_R": (0.24 * (shift_x / 0.055 if shift_x else 0), 0.0, 0.0),
    }

    for b in pb:
        b.rotation_mode = 'QUATERNION'
        b.rotation_quaternion = Euler(rot.get(b.name, (0.0, 0.0, 0.0)), 'XYZ').to_quaternion()
        b.keyframe_insert(data_path="rotation_quaternion", frame=f)
    pb["Hips"].location = Vector((shift_x, 0.0, hip_z))
    pb["Hips"].keyframe_insert(data_path="location", frame=f)

bpy.ops.object.mode_set(mode='OBJECT')

# 3. Export new GLB beside the original using ACTIONS mode
bpy.ops.object.select_all(action='DESELECT')
arm.select_set(True)
for m in meshes:
    m.select_set(True)
bpy.context.view_layer.objects.active = arm

bpy.ops.export_scene.gltf(
    filepath=DST,
    export_format='GLB',
    use_selection=True,
    export_apply=False,
    export_yup=True,
    export_skins=True,
    export_all_influences=False,
    export_animations=True,
    export_animation_mode='ACTIONS',
)

# 4. Reimport and verify `frost_summon` survived with real arm motion!
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=DST)
re_arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
fs_act = bpy.data.actions.get('frost_summon')
if not fs_act:
    raise RuntimeError("BLOCKER: frost_summon clip missing after reimport!")
re_arm.animation_data.action = fs_act
samples = []
for f in [1, 18, 40, 72]:
    bpy.context.scene.frame_set(f)
    deg = round(math.degrees(re_arm.pose.bones['UpperArm_R'].matrix_basis.to_euler().x), 1)
    samples.append((f, deg))
print(f"REIMPORT_VERIFY: clips={sorted([a.name for a in bpy.data.actions])} UpperArm_R_frost_summon={samples} size={os.path.getsize(DST)/1048576:.2f}MB")

