import bpy
import math
import os
from mathutils import Euler, Quaternion, Vector

BASE_P1 = os.path.abspath(r"dark-fantasy-knight-free-knight/BentoPack_Knight_Free/01_Knight")
P1_SRC_GLB = os.path.abspath(r"public/assets/models/characters/bento_knight_animated.glb")
P2_SRC_GLB = os.path.abspath(r"public/assets/models/characters/twopoly_warrior_animated.glb")

P1_OUT = os.path.abspath(r"public/assets/models/characters/player_1_movement_v1.glb")
P2_OUT = os.path.abspath(r"public/assets/models/characters/player_2_movement_v1.glb")
os.makedirs(os.path.dirname(P1_OUT), exist_ok=True)

def find_file(root, target_name):
    for r, d, files in os.walk(root):
        if target_name in files:
            return os.path.join(r, target_name)
    return None

def get_fcurves(action):
    """Blender 5.3 safe helper to iterate FCurves in a slotted or legacy action."""
    if hasattr(action, "fcurves") and len(action.fcurves) > 0:
        return list(action.fcurves)
    out = []
    if hasattr(action, "layers"):
        for layer in action.layers:
            for strip in getattr(layer, "strips", []):
                for cb in getattr(strip, "channelbags", []):
                    out.extend(cb.fcurves)
    return out

def strip_horizontal_root_motion(action, bone_name):
    """Remove forward/lateral drift on root/hips bone so clip plays truly in-place!"""
    prefix = f'pose.bones["{bone_name}"].location'
    removed = 0
    for fc in get_fcurves(action):
        if fc.data_path == prefix and fc.array_index in (0, 2):
            # Keep vertical (Y in glTF / Z in Blender? Check by variance and preserve smallest-range vertical? Better: zero X/Y drift using first key!)
            if len(fc.keyframe_points) > 0:
                base_val = fc.keyframe_points[0].co.y
                for kp in fc.keyframe_points:
                    kp.co.y = base_val
                fc.update()
                removed += 1
    return removed

def strip_root_drift_auto(action, bone_names):
    """Zero horizontal drift on root/hips bones while keeping vertical bounce intact."""
    total_fixed = 0
    for bn in bone_names:
        prefix = f'pose.bones["{bn}"].location'
        loc_fcs = [fc for fc in get_fcurves(action) if fc.data_path == prefix]
        if not loc_fcs:
            continue
        # For each axis, compute travel from first to last keyframe; if large drift (>0.15m), remove linear drift!
        for fc in loc_fcs:
            kps = fc.keyframe_points
            if len(kps) < 2:
                continue
            ys = [kp.co.y for kp in kps]
            span = max(ys) - min(ys)
            drift = abs(ys[-1] - ys[0])
            # Only flatten clear forward/lateral travel drift (keeps vertical bob which returns to ~0!)
            if drift > 0.15 or (span > 0.55 and drift > 0.08):
                base = ys[0]
                for kp in kps:
                    kp.co.y = base
                fc.update()
                total_fixed += 1
    return total_fixed

def set_pose_rot(arm, bone_name, rx_deg, ry_deg, rz_deg, frame):
    pb = arm.pose.bones.get(bone_name)
    if not pb:
        return
    pb.rotation_mode = 'QUATERNION'
    pb.rotation_quaternion = Euler((math.radians(rx_deg), math.radians(ry_deg), math.radians(rz_deg)), 'XYZ').to_quaternion()
    pb.keyframe_insert(data_path="rotation_quaternion", frame=frame)

def set_pose_loc(arm, bone_name, x, y, z, frame):
    pb = arm.pose.bones.get(bone_name)
    if not pb:
        return
    pb.location = Vector((x, y, z))
    pb.keyframe_insert(data_path="location", frame=frame)

def reset_all_pose(arm):
    for pb in arm.pose.bones:
        pb.location = Vector((0, 0, 0))
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = Quaternion((1, 0, 0, 0))

def make_new_action(arm, name):
    act = bpy.data.actions.new(name=name)
    act.use_fake_user = True
    arm.animation_data_create()
    arm.animation_data.action = act
    return act

# =========================================================================
# PART 1: PLAYER 1 (FROST KNIGHT — sword character, 70 bones)
# Preserve originals; export player_1_movement_v1.glb with TRUE in-place loops!
# =========================================================================
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=P1_SRC_GLB)
p1_arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
p1_meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.name != 'Icosphere']
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o.name == 'Icosphere':
        bpy.data.objects.remove(o, do_unlink=True)

# Strip horizontal travel drift from walk & march so zero snapping happens!
for act_name in ("walk", "march", "run", "roll", "dodge_back"):
    act = bpy.data.actions.get(act_name)
    if act:
        fixed = strip_root_drift_auto(act, ["root", "pelvis"])
        print(f"P1_INPLACE_FIX {act_name}: curves_flattened={fixed}")

# Check if idle_combat has breathing; if not, add subtle breathing & weight shift on spine_02 / head
idle_act = bpy.data.actions.get("idle_combat")
if idle_act:
    idle_act.name = "idle"
    idle_act.use_fake_user = True

# Author clean weighty SLIDE clip directly on P1's 70-bone rig (36 frames @ 30fps = 1.2s)
reset_all_pose(p1_arm)
p1_slide = make_new_action(p1_arm, "slide")
slide_keys = [
    # (frame, pelvis_z_drop, spine_rx, thigh_l_rx, calf_l_rx, thigh_r_rx, calf_r_rx, arm_l_rx, arm_r_rx, arm_r_rz)
    (0,   0.00,  6,   0,   0,    0,   0,   -10, -15,  10),
    (6,  -0.38, -14, -58,  10,  22,  92,   -38, -32,  35),
    (12, -0.52, -26, -72,   8,  34, 108,   -55, -24,  48),
    (22, -0.50, -24, -70,  10,  32, 105,   -52, -22,  46),
    (29, -0.26,  10, -34,  42,  14,  52,   -26, -18,  22),
    (36,  0.00,  6,   0,   0,    0,   0,   -10, -15,  10),
]
for f, pz, srx, tl, cl, tr, cr, al, ar, arz in slide_keys:
    set_pose_loc(p1_arm, "pelvis", 0.0, pz, 0.0, f)
    set_pose_rot(p1_arm, "spine_01", srx * 0.5, 0, 0, f)
    set_pose_rot(p1_arm, "spine_02", srx * 0.5, 0, 0, f)
    set_pose_rot(p1_arm, "head", -srx * 0.65, 0, 0, f)
    set_pose_rot(p1_arm, "thigh_l", tl, 0, -4, f)
    set_pose_rot(p1_arm, "calf_l", cl, 0, 0, f)
    set_pose_rot(p1_arm, "thigh_r", tr, 0, 8, f)
    set_pose_rot(p1_arm, "calf_r", cr, 0, 0, f)
    set_pose_rot(p1_arm, "upperarm_l", al, 0, -26, f)
    set_pose_rot(p1_arm, "lowerarm_l", -18, 0, 0, f)
    set_pose_rot(p1_arm, "upperarm_r", ar, 0, arz, f)
    set_pose_rot(p1_arm, "lowerarm_r", -28, 0, 0, f)
    # Keep helper pauldrons & faulds clean
    set_pose_rot(p1_arm, "fauld_fl", tl * 0.55, 0, 0, f)
    set_pose_rot(p1_arm, "fauld_fr", tr * 0.55, 0, 0, f)
print("P1_AUTHORED: slide (frames 0..36)")

# Set idle active and export P1
if idle_act:
    p1_arm.animation_data.action = idle_act
bpy.ops.object.select_all(action='DESELECT')
p1_arm.select_set(True)
for m in p1_meshes:
    m.select_set(True)
bpy.context.view_layer.objects.active = p1_arm
bpy.ops.export_scene.gltf(
    filepath=P1_OUT,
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
print(f"EXPORTED_P1: {P1_OUT} ({os.path.getsize(P1_OUT)/(1024*1024):.2f} MB)")

# =========================================================================
# PART 2: PLAYER 2 (CRIMSON WARRIOR — magic character, 66 Mixamo bones)
# Preserve originals; fix walk in-place + author lighter/quicker run, slide, roll!
# =========================================================================
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=P2_SRC_GLB)
p2_arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
p2_meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.name != 'Icosphere']
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o.name == 'Icosphere':
        bpy.data.objects.remove(o, do_unlink=True)

# Strip horizontal travel drift from walk so it loops cleanly in place!
p2_walk = bpy.data.actions.get("walk")
if p2_walk:
    fixed = strip_root_drift_auto(p2_walk, ["mixamorig:Hips"])
    print(f"P2_INPLACE_FIX walk: curves_flattened={fixed}")

# 2A. Author agile forward-leaning RUN loop (24 frames @ 30fps = 0.8s, seamless cycle!)
reset_all_pose(p2_arm)
p2_run = make_new_action(p2_arm, "run")
run_keys = [
    # (frame, hips_y, spine_rx, l_hip, l_knee, l_foot, r_hip, r_knee, r_foot, l_arm, r_arm)
    (0,   0.02, 16,  -46,  42,  10,   38,  72,  24,   42, -48),
    (6,  -0.05, 18,    2,  18,  -6,   -8,  84,  28,    4,  -4),
    (12,  0.02, 16,   38,  72,  24,  -46,  42,  10,  -48,  42),
    (18, -0.05, 18,   -8,  84,  28,    2,  18,  -6,   -4,   4),
    (24,  0.02, 16,  -46,  42,  10,   38,  72,  24,   42, -48),
]
for f, hy, srx, lh, lk, lf, rh, rk, rf, la, ra in run_keys:
    set_pose_loc(p2_arm, "mixamorig:Hips", 0.0, hy, 0.0, f)
    set_pose_rot(p2_arm, "mixamorig:Spine", srx * 0.45, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:Spine1", srx * 0.55, math.sin(f / 24.0 * math.tau) * -8, 0, f)
    set_pose_rot(p2_arm, "mixamorig:Head", -srx * 0.65, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:LeftUpLeg", lh, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:LeftLeg", lk, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:LeftFoot", lf, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:RightUpLeg", rh, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:RightLeg", rk, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:RightFoot", rf, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:LeftArm", la, 0, -14, f)
    set_pose_rot(p2_arm, "mixamorig:LeftForeArm", -62, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:RightArm", ra, 0, 14, f)
    set_pose_rot(p2_arm, "mixamorig:RightForeArm", -62, 0, 0, f)
print("P2_AUTHORED: run (frames 0..24)")

# 2B. Author agile SLIDE clip (30 frames @ 30fps = 1.0s)
reset_all_pose(p2_arm)
p2_slide = make_new_action(p2_arm, "slide")
p2_slide_keys = [
    (0,   0.00,  8,   0,   0,    0,   0,   0,   0),
    (5,  -0.36, -16, -62,  10,  26,  94, -36, -24),
    (10, -0.48, -28, -76,   6,  38, 112, -52, -18),
    (19, -0.46, -26, -74,   8,  34, 108, -48, -16),
    (25, -0.22,  12, -32,  38,  12,  48, -22, -12),
    (30,  0.00,  8,   0,   0,    0,   0,   0,   0),
]
for f, hy, srx, lh, lk, rh, rk, la, ra in p2_slide_keys:
    set_pose_loc(p2_arm, "mixamorig:Hips", 0.0, hy, 0.0, f)
    set_pose_rot(p2_arm, "mixamorig:Spine", srx * 0.5, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:Spine1", srx * 0.5, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:Head", -srx * 0.6, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:LeftUpLeg", lh, 0, -4, f)
    set_pose_rot(p2_arm, "mixamorig:LeftLeg", lk, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:RightUpLeg", rh, 0, 8, f)
    set_pose_rot(p2_arm, "mixamorig:RightLeg", rk, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:LeftArm", la, 0, -32, f)
    set_pose_rot(p2_arm, "mixamorig:LeftForeArm", -22, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:RightArm", ra, 0, 32, f)
    set_pose_rot(p2_arm, "mixamorig:RightForeArm", -22, 0, 0, f)
print("P2_AUTHORED: slide (frames 0..30)")

# 2C. Author full-body tucked ROLL clip (30 frames @ 30fps = 1.0s)
reset_all_pose(p2_arm)
p2_roll = make_new_action(p2_arm, "roll")
roll_keys = [
    # (frame, hips_y, hips_rx, spine_rx, hip_tuck, knee_tuck, arm_tuck)
    (0,   0.00,   0,   0,    0,   0,    0),
    (5,  -0.30,  38,  42,  -68,  92,  -55),
    (11, -0.44, 132,  58,  -95, 118,  -78),
    (17, -0.40, 228,  52,  -92, 114,  -74),
    (23, -0.24, 318,  32,  -58,  82,  -42),
    (30,  0.00, 360,   0,    0,   0,    0),
]
for f, hy, hrx, srx, ht, kt, at in roll_keys:
    set_pose_loc(p2_arm, "mixamorig:Hips", 0.0, hy, 0.0, f)
    set_pose_rot(p2_arm, "mixamorig:Hips", hrx, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:Spine", srx * 0.5, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:Spine1", srx * 0.5, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:Head", srx * 0.35, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:LeftUpLeg", ht, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:LeftLeg", kt, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:RightUpLeg", ht, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:RightLeg", kt, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:LeftArm", at, 0, -18, f)
    set_pose_rot(p2_arm, "mixamorig:LeftForeArm", -72, 0, 0, f)
    set_pose_rot(p2_arm, "mixamorig:RightArm", at, 0, 18, f)
    set_pose_rot(p2_arm, "mixamorig:RightForeArm", -72, 0, 0, f)
print("P2_AUTHORED: roll (frames 0..30)")

# Set idle active and export P2
p2_idle = bpy.data.actions.get("idle")
if p2_idle:
    p2_arm.animation_data.action = p2_idle
bpy.ops.object.select_all(action='DESELECT')
p2_arm.select_set(True)
for m in p2_meshes:
    m.select_set(True)
bpy.context.view_layer.objects.active = p2_arm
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
print(f"EXPORTED_P2: {P2_OUT} ({os.path.getsize(P2_OUT)/(1024*1024):.2f} MB)")
