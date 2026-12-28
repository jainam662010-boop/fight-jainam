import bpy
import math
import os
from mathutils import Euler, Matrix, Quaternion, Vector

P1_SRC = os.path.abspath(r"public/assets/models/characters/player_1_movement_v2.glb")
P2_SRC = os.path.abspath(r"public/assets/models/characters/player_2_movement_v2.glb")
P1_OUT = os.path.abspath(r"public/assets/models/characters/player_1_walk_v3.glb")
P2_OUT = os.path.abspath(r"public/assets/models/characters/player_2_walk_v3.glb")
RENDER_DIR = os.path.abspath(r".verify/walk-40f")
os.makedirs(RENDER_DIR, exist_ok=True)

def world_rot_to_bone_local(pb, rx_deg, ry_deg, rz_deg):
    """
    Convert desired WORLD-space Euler delta (X=pitch forward/back, Y=side tilt, Z=yaw twist)
    into the bone's EXACT local rotation_quaternion regardless of Blender/Mixamo/Unreal bone roll!
    In our Blender imports, characters face -Y:
      +rx_deg = tilt top toward +Y / lift front (Wait: right-hand rule around +X tilts -Y UP -> +Z!)
      So for a leg hanging DOWN (-Z): +rx_deg swings the foot FORWARD (-Y)!
      And for a knee/shin hanging DOWN (-Z): -rx_deg bends the knee BACKWARD (+Y)!
    """
    r_world = Euler((math.radians(rx_deg), math.radians(ry_deg), math.radians(rz_deg)), 'XYZ').to_matrix()
    b_rest = pb.bone.matrix_local.to_3x3()
    r_local = b_rest.inverted() @ r_world @ b_rest
    return r_local.to_quaternion()

def world_loc_to_bone_local(pb, wx, wy, wz):
    """Convert desired WORLD-space translation offset into the bone's local pose location."""
    b_rest = pb.bone.matrix_local.to_3x3()
    return b_rest.inverted() @ Vector((wx, wy, wz))

def key_bone_world(arm, bn, rx, ry, rz, frame):
    pb = arm.pose.bones.get(bn)
    if not pb:
        return
    pb.rotation_mode = 'QUATERNION'
    pb.rotation_quaternion = world_rot_to_bone_local(pb, rx, ry, rz)
    pb.keyframe_insert(data_path="rotation_quaternion", frame=frame)

def key_loc_world(arm, bn, wx, wy, wz, frame):
    pb = arm.pose.bones.get(bn)
    if not pb:
        return
    pb.location = world_loc_to_bone_local(pb, wx, wy, wz)
    pb.keyframe_insert(data_path="location", frame=frame)

def set_bezier_smooth(action):
    def get_fcs(act):
        if hasattr(act, "fcurves") and len(act.fcurves) > 0:
            return list(act.fcurves)
        out = []
        if hasattr(act, "layers"):
            for layer in act.layers:
                for strip in getattr(layer, "strips", []):
                    for cb in getattr(strip, "channelbags", []):
                        out.extend(cb.fcurves)
        return out
    for fc in get_fcs(action):
        for kp in fc.keyframe_points:
            kp.interpolation = 'BEZIER'
            kp.handle_left_type = 'AUTO_CLAMPED'
            kp.handle_right_type = 'AUTO_CLAMPED'
        fc.update()

def author_40f_walk(arm, bone_map, style):
    """
    Textbook 40-frame @ 30fps (1.333s) human walk cycle:
      Frame  1: Left contact (left heel lands ahead, right heel lifts; right arm forward)
      Frame  6: Down         (left knee bends taking weight; hips lower)
      Frame 11: Passing      (right foot passes planted left; hips shift over left leg)
      Frame 16: Up           (left heel lifts, right knee drives forward; hips rise)
      Frame 21: Right contact (mirror frame 1)
      Frame 26: Down          (mirror frame 6)
      Frame 31: Passing       (mirror frame 11)
      Frame 36: Up            (mirror frame 16)
      Frame 41: Loop seam     (exact duplicate of frame 1)
    """
    old = bpy.data.actions.get("walk")
    if old:
        bpy.data.actions.remove(old, do_unlink=True)
    act = bpy.data.actions.new(name="walk")
    act.use_fake_user = True
    arm.animation_data_create()
    arm.animation_data.action = act

    for pb in arm.pose.bones:
        pb.location = Vector((0, 0, 0))
        pb.rotation_mode = 'QUATERNION'
        pb.rotation_quaternion = Quaternion((1, 0, 0, 0))

    s = style  # dict of amplitudes tuned per character!
    # 9 textbook keyframes: (frame, hip_x, hip_z, hip_yaw, hip_tilt, l_hip, l_knee, l_foot, r_hip, r_knee, r_foot, l_arm, l_fore, r_arm, r_fore)
    # Note: on these imported rigs, +thigh swings foot FORWARD, -knee bends shin BACKWARD wait -> visually verified: -knee bent FORWARD, so +knee bends BACKWARD!
    base_keys = [
        (1,   0.00, -0.025,  s['hip_yaw'],  -s['hip_tilt'],  s['stride_f'],   4,  -14,  -s['stride_b'],  18,  20, -s['arm_swing'], 16,  s['r_arm_f'], 24),
        (6,   s['hip_sway']*0.6, -s['bob_down'],  s['hip_yaw']*0.5, -s['hip_tilt']*0.6,  s['stride_f']*0.52,  14,    2,  -s['stride_b']*0.82,  28,  26, -s['arm_swing']*0.5, 14,  s['r_arm_f']*0.5, 22),
        (11,  s['hip_sway'],      0.00,   0.0,            0.0,            -2,   6,    0,    10,              38,  10,   0, 12,   0, 20),
        (16,  s['hip_sway']*0.4,  s['bob_up'],  -s['hip_yaw']*0.5,  s['hip_tilt']*0.6, -s['stride_b']*0.70,   8,   14,   s['stride_f']*0.75,  16,  -8,  s['arm_swing']*0.55, 20, -s['r_arm_b']*0.55, 18),
    ]

    full_keys = []
    # Half 1 (frames 1, 6, 11, 16)
    full_keys.extend(base_keys)
    # Half 2 mirrored (frames 21, 26, 31, 36)
    for f, hx, hz, hyaw, htilt, lh, lk, lf, rh, rk, rf, la, lf_e, ra, rf_e in base_keys:
        full_keys.append((
            f + 20, -hx, hz, -hyaw, -htilt,
            rh, rk, rf, lh, lk, lf,
            # Restrained right sword arm on warrior stays balanced!
            s['arm_swing'] * (0.95 if f == 1 else 0.55 if f in (6, 16) else 0.0) if f != 16 else -s['arm_swing'] * 0.55,
            20,
            -s['r_arm_b'] * (0.95 if f == 1 else 0.55 if f in (6, 16) else 0.0) if f != 16 else s['r_arm_f'] * 0.55,
            22,
        ))
    # Frame 41 = exact duplicate of Frame 1 for seamless loop seam!
    k1 = list(base_keys[0])
    k1[0] = 41
    full_keys.append(tuple(k1))

    for f, hx, hz, hyaw, htilt, lh, lk, lf, rh, rk, rf, la, lfe, ra, rfe in full_keys:
        key_loc_world(arm, bone_map['hips'], hx, 0.0, hz, f)
        key_bone_world(arm, bone_map['hips'], 2.0, htilt, hyaw, f)
        # Counter-rotate shoulders cleanly against hips & keep head steady!
        key_bone_world(arm, bone_map['spine'], s['lean']*0.4, -htilt*0.4, -hyaw*0.55, f)
        key_bone_world(arm, bone_map['chest'], s['lean']*0.6, -htilt*0.5, -hyaw*0.85, f)
        key_bone_world(arm, bone_map['head'], -s['lean']*0.7, 0.0, hyaw*0.7, f)
        # Legs (sagittal pitch around world +X: + = forward, - = back/knee bend!)
        key_bone_world(arm, bone_map['thigh_l'], lh, 0.0, 0.0, f)
        key_bone_world(arm, bone_map['calf_l'],  lk, 0.0, 0.0, f)
        key_bone_world(arm, bone_map['foot_l'],  lf, 0.0, 0.0, f)
        key_bone_world(arm, bone_map['thigh_r'], rh, 0.0, 0.0, f)
        key_bone_world(arm, bone_map['calf_r'],  rk, 0.0, 0.0, f)
        key_bone_world(arm, bone_map['foot_r'],  rf, 0.0, 0.0, f)
        # Arms (opposite counter-swing)
        key_bone_world(arm, bone_map['arm_l'], la, 0.0, 0.0, f)
        key_bone_world(arm, bone_map['fore_l'], lfe, 0.0, 0.0, f)
        key_bone_world(arm, bone_map['arm_r'], ra, 0.0, 0.0, f)
        key_bone_world(arm, bone_map['fore_r'], rfe, 0.0, 0.0, f)
        # Optional armor skirt / fauld helper tracking on P1 so zero thigh clipping!
        if bone_map.get('fauld_fl'):
            key_bone_world(arm, bone_map['fauld_fl'], max(0.0, lh * 0.65), 0.0, 0.0, f)
            key_bone_world(arm, bone_map['fauld_fr'], max(0.0, rh * 0.65), 0.0, 0.0, f)

    set_bezier_smooth(act)
    return act

def measure_stride(arm, foot_l_name, hips_name):
    fl_ys, h_zs = [], []
    for f in range(1, 41):
        bpy.context.scene.frame_set(f)
        fl_ys.append(arm.pose.bones[foot_l_name].matrix.translation.y)
        h_zs.append(arm.pose.bones[hips_name].matrix.translation.z)
    half_stride = max(fl_ys) - min(fl_ys)
    full_stride = half_stride * 2.0
    hip_bob = max(h_zs) - min(h_zs)
    return half_stride, full_stride, hip_bob

def render_contact_sheet(arm, meshes, prefix, mid_z, dist):
    s = bpy.context.scene
    s.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items.keys() else 'BLENDER_EEVEE'
    s.render.resolution_x = 640
    s.render.resolution_y = 640
    s.render.image_settings.file_format = 'PNG'
    w = bpy.data.worlds.new(f"W_{prefix}")
    s.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.50, 0.56, 0.64, 1.0)
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.0
    ld = bpy.data.lights.new(f"Sun_{prefix}", 'SUN')
    ld.energy = 3.0
    lo = bpy.data.objects.new(f"Sun_{prefix}", ld)
    s.collection.objects.link(lo)
    lo.rotation_euler = (0.8, 0.0, -0.6)
    cd = bpy.data.cameras.new(f"Cam_{prefix}")
    co = bpy.data.objects.new(f"Cam_{prefix}", cd)
    s.collection.objects.link(co)
    s.camera = co
    cd.lens = 50

    for label, f in [("f01_contact", 1), ("f11_passing", 11), ("f21_rcontact", 21)]:
        s.frame_set(f)
        co.location = Vector((dist, 0.0, mid_z + 0.08))
        co.rotation_euler = (Vector((0.0, 0.0, mid_z)) - co.location).to_track_quat('-Z', 'Y').to_euler()
        s.render.filepath = os.path.join(RENDER_DIR, f"{prefix}_{label}_side.png")
        bpy.ops.render.render(write_still=True)

# =========================================================================
# 1. BUILD PLAYER 1 (FROST KNIGHT — weighty measured sword walk!)
# =========================================================================
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps = 30
bpy.ops.import_scene.gltf(filepath=P1_SRC)
p1_arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
p1_meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.name != 'Icosphere']
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o.name == 'Icosphere':
        bpy.data.objects.remove(o, do_unlink=True)

p1_map = {
    'hips': 'pelvis', 'spine': 'spine_01', 'chest': 'spine_03', 'head': 'head',
    'thigh_l': 'thigh_l', 'calf_l': 'calf_l', 'foot_l': 'foot_l',
    'thigh_r': 'thigh_r', 'calf_r': 'calf_r', 'foot_r': 'foot_r',
    'arm_l': 'upperarm_l', 'fore_l': 'lowerarm_l',
    'arm_r': 'upperarm_r', 'fore_r': 'lowerarm_r',
    'fauld_fl': 'fauld_fl', 'fauld_fr': 'fauld_fr',
}
# Weighty sword stride (shorter stride, restrained right sword-arm swing, ~5.5cm hip bob!)
p1_style = {
    'stride_f': 24, 'stride_b': 22,
    'bob_down': 0.042, 'bob_up': 0.018,
    'hip_sway': 0.022, 'hip_yaw': 5.0, 'hip_tilt': 2.5,
    'lean': 3.5, 'arm_swing': 18, 'r_arm_f': 10, 'r_arm_b': 8,
}
author_40f_walk(p1_arm, p1_map, p1_style)
p1_half, p1_full, p1_bob = measure_stride(p1_arm, 'foot_l', 'pelvis')
print(f"P1_WALK_40F: half_stride={p1_half:.3f}m full_stride={p1_full:.3f}m hip_bob={p1_bob:.3f}m game_speed_at_2.35m={p1_full*1.263/1.333:.3f}m/s")
render_contact_sheet(p1_arm, p1_meshes, "p1", 0.96, 3.6)

# Export P1 GLB (frames 1..40 on walk; keep idle/run/slide/roll/slash/parry untouched!)
bpy.ops.object.select_all(action='DESELECT')
p1_arm.select_set(True)
for m in p1_meshes:
    m.select_set(True)
bpy.context.view_layer.objects.active = p1_arm
bpy.ops.export_scene.gltf(
    filepath=P1_OUT, export_format='GLB', use_selection=True, export_yup=True,
    export_skins=True, export_animations=True, export_animation_mode='ACTIONS',
    export_image_format='AUTO', export_bake_animation=True, export_frame_step=1, export_force_sampling=True,
)
print(f"EXPORTED_P1_V3: {P1_OUT} ({os.path.getsize(P1_OUT)/(1024*1024):.2f} MB)")

# =========================================================================
# 2. BUILD PLAYER 2 (SORCERESS — lighter, fluid walk!)
# =========================================================================
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps = 30
bpy.ops.import_scene.gltf(filepath=P2_SRC)
p2_arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
p2_meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.name != 'Icosphere']
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o.name == 'Icosphere':
        bpy.data.objects.remove(o, do_unlink=True)

p2_map = {
    'hips': 'mixamorig:Hips', 'spine': 'mixamorig:Spine', 'chest': 'mixamorig:Spine2', 'head': 'mixamorig:Head',
    'thigh_l': 'mixamorig:LeftUpLeg', 'calf_l': 'mixamorig:LeftLeg', 'foot_l': 'mixamorig:LeftFoot',
    'thigh_r': 'mixamorig:RightUpLeg', 'calf_r': 'mixamorig:RightLeg', 'foot_r': 'mixamorig:RightFoot',
    'arm_l': 'mixamorig:LeftArm', 'fore_l': 'mixamorig:LeftForeArm',
    'arm_r': 'mixamorig:RightArm', 'fore_r': 'mixamorig:RightForeArm',
}
# Lighter fluid stride (scale-adjusted for 1.0m Blender rig -> ~6.5cm bob at 2.28m game height!)
p2_style = {
    'stride_f': 27, 'stride_b': 24,
    'bob_down': 0.022, 'bob_up': 0.010,
    'hip_sway': 0.018, 'hip_yaw': 7.5, 'hip_tilt': 3.8,
    'lean': 2.5, 'arm_swing': 24, 'r_arm_f': 24, 'r_arm_b': 22,
}
author_40f_walk(p2_arm, p2_map, p2_style)
p2_half, p2_full, p2_bob = measure_stride(p2_arm, 'mixamorig:LeftFoot', 'mixamorig:Hips')
print(f"P2_WALK_40F: half_stride={p2_half:.3f}m full_stride={p2_full:.3f}m hip_bob={p2_bob:.3f}m game_speed_at_2.28m={p2_full*2.280/1.333:.3f}m/s")
render_contact_sheet(p2_arm, p2_meshes, "p2", 0.52, 2.2)

bpy.ops.object.select_all(action='DESELECT')
p2_arm.select_set(True)
for m in p2_meshes:
    m.select_set(True)
bpy.context.view_layer.objects.active = p2_arm
bpy.ops.export_scene.gltf(
    filepath=P2_OUT, export_format='GLB', use_selection=True, export_yup=True,
    export_skins=True, export_animations=True, export_animation_mode='ACTIONS',
    export_image_format='AUTO', export_bake_animation=True, export_frame_step=1, export_force_sampling=True,
)
print(f"EXPORTED_P2_V3: {P2_OUT} ({os.path.getsize(P2_OUT)/(1024*1024):.2f} MB)")
