import bpy
import math
import os
from mathutils import Euler, Quaternion, Vector

P2_SRC = os.path.abspath(r"public/assets/models/characters/player_2_movement_v1.glb")
P2_OUT = os.path.abspath(r"public/assets/models/characters/player_2_movement_v2.glb")

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=P2_SRC)
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.name != 'Icosphere']
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o.name == 'Icosphere':
        bpy.data.objects.remove(o, do_unlink=True)

# Remove older hand-keyed clips to replace with refined versions
for name in ("run", "slide", "roll", "cast_bolt", "pulse"):
    act = bpy.data.actions.get(name)
    if act:
        bpy.data.actions.remove(act, do_unlink=True)

def reset_pose():
    for pb in arm.pose.bones:
        pb.location = Vector((0, 0, 0))
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = Quaternion((1, 0, 0, 0))

def make_act(name):
    act = bpy.data.actions.new(name=name)
    act.use_fake_user = True
    arm.animation_data_create()
    arm.animation_data.action = act
    return act

def rot(bn, rx, ry, rz, f):
    pb = arm.pose.bones.get(bn)
    if not pb:
        return
    pb.rotation_mode = 'QUATERNION'
    pb.rotation_quaternion = Euler((math.radians(rx), math.radians(ry), math.radians(rz)), 'XYZ').to_quaternion()
    pb.keyframe_insert(data_path="rotation_quaternion", frame=f)

def loc(bn, x, y, z, f):
    pb = arm.pose.bones.get(bn)
    if not pb:
        return
    pb.location = Vector((x, y, z))
    pb.keyframe_insert(data_path="location", frame=f)

# 1. Refined agile RUN (smooth natural hip twist, forward lean, lighter steps, 24f loop @ 30fps)
reset_pose()
make_act("run")
for f, hy, h_rz, s_rx, s_ry, lh, lk, lf, rh, rk, rf, la, ra in [
    (0,   0.01,  4, 15,  -8, -42, 34,   8,  34, 68, 22,  36, -40),
    (6,  -0.04,  0, 17,   0,   2, 16,  -6,  -6, 78, 26,   2,  -2),
    (12,  0.01, -4, 15,   8,  34, 68,  22, -42, 34,  8, -40,  36),
    (18, -0.04,  0, 17,   0,  -6, 78,  26,   2, 16, -6,  -2,   2),
    (24,  0.01,  4, 15,  -8, -42, 34,   8,  34, 68, 22,  36, -40),
]:
    loc("mixamorig:Hips", 0.0, hy, 0.0, f)
    rot("mixamorig:Hips", 0, 0, h_rz, f)
    rot("mixamorig:Spine", s_rx * 0.45, s_ry * 0.5, 0, f)
    rot("mixamorig:Spine1", s_rx * 0.55, s_ry, 0, f)
    rot("mixamorig:Head", -s_rx * 0.65, -s_ry * 0.4, 0, f)
    rot("mixamorig:LeftUpLeg", lh, 0, 0, f)
    rot("mixamorig:LeftLeg", lk, 0, 0, f)
    rot("mixamorig:LeftFoot", lf, 0, 0, f)
    rot("mixamorig:RightUpLeg", rh, 0, 0, f)
    rot("mixamorig:RightLeg", rk, 0, 0, f)
    rot("mixamorig:RightFoot", rf, 0, 0, f)
    rot("mixamorig:LeftArm", la, 0, -16, f)
    rot("mixamorig:LeftForeArm", -58, 0, 0, f)
    rot("mixamorig:RightArm", ra, 0, 16, f)
    rot("mixamorig:RightForeArm", -58, 0, 0, f)

# 2. Refined SLIDE (raised hip clearance so trailing knee NEVER sinks into the ice!)
reset_pose()
make_act("slide")
for f, hy, srx, lh, lk, rh, rk, la, ra in [
    (0,   0.00,   6,   0,  0,   0,  0,   0,   0),
    (6,  -0.24, -14, -56, 12,  24, 78, -34, -22),
    (11, -0.34, -22, -68,  8,  32, 92, -48, -16),
    (20, -0.32, -20, -66, 10,  30, 88, -44, -14),
    (26, -0.16,  10, -28, 34,  10, 42, -18, -10),
    (32,  0.00,   6,   0,  0,   0,  0,   0,   0),
]:
    loc("mixamorig:Hips", 0.0, hy, 0.0, f)
    rot("mixamorig:Spine", srx * 0.5, 0, 0, f)
    rot("mixamorig:Spine1", srx * 0.5, 0, 0, f)
    rot("mixamorig:Head", -srx * 0.65, 0, 0, f)
    rot("mixamorig:LeftUpLeg", lh, 0, -4, f)
    rot("mixamorig:LeftLeg", lk, 0, 0, f)
    rot("mixamorig:RightUpLeg", rh, 0, 8, f)
    rot("mixamorig:RightLeg", rk, 0, 0, f)
    rot("mixamorig:LeftArm", la, 0, -34, f)
    rot("mixamorig:LeftForeArm", -20, 0, 0, f)
    rot("mixamorig:RightArm", ra, 0, 34, f)
    rot("mixamorig:RightForeArm", -20, 0, 0, f)

# 3. Refined ROLL (tight agile 360 tuck, clean planted start & recovery)
reset_pose()
make_act("roll")
for f, hy, hrx, srx, ht, kt, at in [
    (0,   0.00,   0,  0,   0,   0,   0),
    (5,  -0.22,  42, 38, -66,  88, -52),
    (11, -0.32, 136, 54, -92, 112, -74),
    (17, -0.28, 232, 48, -88, 108, -70),
    (23, -0.16, 322, 28, -54,  76, -38),
    (29,  0.00, 360,  0,   0,   0,   0),
]:
    loc("mixamorig:Hips", 0.0, hy, 0.0, f)
    rot("mixamorig:Hips", hrx, 0, 0, f)
    rot("mixamorig:Spine", srx * 0.5, 0, 0, f)
    rot("mixamorig:Spine1", srx * 0.5, 0, 0, f)
    rot("mixamorig:Head", srx * 0.35, 0, 0, f)
    rot("mixamorig:LeftUpLeg", ht, 0, 0, f)
    rot("mixamorig:LeftLeg", kt, 0, 0, f)
    rot("mixamorig:RightUpLeg", ht, 0, 0, f)
    rot("mixamorig:RightLeg", kt, 0, 0, f)
    rot("mixamorig:LeftArm", at, 0, -18, f)
    rot("mixamorig:LeftForeArm", -70, 0, 0, f)
    rot("mixamorig:RightArm", at, 0, 18, f)
    rot("mixamorig:RightForeArm", -70, 0, 0, f)

# 4. CRIMSON BOLT cast pose (0.55s wind-up -> release push -> 0.30s recovery = 26f @ 30fps)
reset_pose()
make_act("cast_bolt")
for f, s_ry, s_rx, ra_x, ra_z, rf_x, la_x, la_z in [
    (0,    0,  0,   0,  10, -10,   0, -10),
    (10, -18, -6, -55,  28, -68, -22, -26),  # gather crimson energy in right hand
    (16, -22, -4, -62,  32, -74, -26, -28),  # brief poised pause
    (19,  16, 12, -88,   8, -12,  14, -32),  # snap right hand forward releasing bolt!
    (26,   0,  0,   0,  10, -10,   0, -10),  # crisp recovery
]:
    rot("mixamorig:Spine", s_rx * 0.5, s_ry * 0.5, 0, f)
    rot("mixamorig:Spine1", s_rx * 0.5, s_ry, 0, f)
    rot("mixamorig:Head", -s_rx * 0.4, -s_ry * 0.5, 0, f)
    rot("mixamorig:RightArm", ra_x, 0, ra_z, f)
    rot("mixamorig:RightForeArm", rf_x, 0, 0, f)
    rot("mixamorig:LeftArm", la_x, 0, la_z, f)
    rot("mixamorig:LeftForeArm", -28, 0, 0, f)

# 5. TELEKINETIC PULSE (lift both hands inward -> push outward -> recovery = 36f @ 30fps)
reset_pose()
make_act("pulse")
for f, hy, s_rx, arm_x, arm_z, fore_x in [
    (0,   0.00,   0,   0, 12, -12),
    (12, -0.06, -10, -68, 42, -82),  # draw energy inward with lifted hands
    (22, -0.10, -14, -76, 48, -94),  # full charge hold
    (25, -0.04,  14, -96, 18,  -8),  # explosive outward push!
    (36,  0.00,   0,   0, 12, -12),  # recovery
]:
    loc("mixamorig:Hips", 0.0, hy, 0.0, f)
    rot("mixamorig:Spine", s_rx * 0.5, 0, 0, f)
    rot("mixamorig:Spine1", s_rx * 0.5, 0, 0, f)
    rot("mixamorig:Head", -s_rx * 0.5, 0, 0, f)
    rot("mixamorig:LeftArm", arm_x, 0, -arm_z, f)
    rot("mixamorig:LeftForeArm", fore_x, 0, 0, f)
    rot("mixamorig:RightArm", arm_x, 0, arm_z, f)
    rot("mixamorig:RightForeArm", fore_x, 0, 0, f)

# Set idle active & export
idle_act = bpy.data.actions.get("idle")
if idle_act:
    arm.animation_data.action = idle_act

bpy.ops.object.select_all(action='DESELECT')
arm.select_set(True)
for m in meshes:
    m.select_set(True)
bpy.context.view_layer.objects.active = arm

bpy.ops.export_scene.gltf(
    filepath=P2_OUT,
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
print(f"EXPORTED_P2_V2: {P2_OUT} ({os.path.getsize(P2_OUT)/(1024*1024):.2f} MB) clips={sorted(a.name for a in bpy.data.actions)}")
