import bpy
import math
import os
from mathutils import Vector, Euler

CONFIGS = [
    {
        "in": r"public/assets/models/characters/fighter-1.glb",
        "out": r"public/assets/models/characters/fighter-1-animated.glb",
        "name": "ElvenLord",
        "target_height": 2.35,
        "target_tris": 34000,
        "heavy": False,
        "paint_elven_colors": True,
    },
    {
        "in": r"public/assets/models/characters/fighter-2.glb",
        "out": r"public/assets/models/characters/fighter-2-animated.glb",
        "name": "DarkKnight",
        "target_height": 2.35,
        "target_tris": 38000,
        "heavy": True,
        "paint_elven_colors": False,
    },
]


def normalize_mesh(mesh_obj, target_height):
    bpy.ops.object.select_all(action='DESELECT')
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    verts = [v.co for v in mesh_obj.data.vertices]
    min_z = min(v.z for v in verts)
    max_z = max(v.z for v in verts)
    height = max(max_z - min_z, 1e-4)

    torso_pts = [v for v in verts if min_z + 0.45 * height <= v.z <= min_z + 0.75 * height]
    if not torso_pts:
        torso_pts = verts
    cx = sum(v.x for v in torso_pts) / len(torso_pts)
    cy = sum(v.y for v in torso_pts) / len(torso_pts)

    scale = target_height / height
    for v in mesh_obj.data.vertices:
        v.co.x = (v.co.x - cx) * scale
        v.co.y = (v.co.y - cy) * scale
        v.co.z = (v.co.z - min_z) * scale
    mesh_obj.data.update()


def decimate_mesh(mesh_obj, target_tris):
    current = len(mesh_obj.data.polygons)
    if current <= target_tris:
        return
    ratio = max(0.05, min(1.0, target_tris / float(current)))
    bpy.ops.object.select_all(action='DESELECT')
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    mod = mesh_obj.modifiers.new(name="DecimateWeb", type='DECIMATE')
    mod.decimate_type = 'COLLAPSE'
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=mod.name)


def paint_elven_lord_materials(mesh_obj, h):
    """
    Assign rich multi-zone PBR color materials to the untextured Elven Lord
    mesh matching the user's reference palette:
      0: Emerald velvet cloak
      1: Burnished gold pauldron & crown circlet
      2: Deep crimson sash & trim
      3: Silver-lavender embroidered tunic
      4: Warm brown leather boots & bracers
      5: Warm skin (face/hands)
      6: Dark chestnut hair
    """
    mesh_obj.data.materials.clear()

    def make_mat(name, rgba, metal=0.05, rough=0.72):
        mat = bpy.data.materials.new(name=name)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Base Color"].default_value = rgba
            bsdf.inputs["Metallic"].default_value = metal
            bsdf.inputs["Roughness"].default_value = rough
        mesh_obj.data.materials.append(mat)

    make_mat("Elven_EmeraldCloak", (0.055, 0.21, 0.125, 1.0), metal=0.02, rough=0.84)   # 0
    make_mat("Elven_GoldArmor",    (0.76,  0.58, 0.20,  1.0), metal=0.88, rough=0.28)   # 1
    make_mat("Elven_CrimsonSash",  (0.36,  0.055, 0.085, 1.0), metal=0.04, rough=0.78)  # 2
    make_mat("Elven_SilverTunic",  (0.56,  0.50, 0.56,  1.0), metal=0.14, rough=0.68)   # 3
    make_mat("Elven_BrownLeather", (0.24,  0.13, 0.07,  1.0), metal=0.06, rough=0.74)   # 4
    make_mat("Elven_Skin",         (0.68,  0.49, 0.37,  1.0), metal=0.0,  rough=0.62)   # 5
    make_mat("Elven_Hair",         (0.11,  0.075, 0.055, 1.0), metal=0.02, rough=0.72)  # 6

    verts = mesh_obj.data.vertices
    for poly in mesh_obj.data.polygons:
        c = Vector((0.0, 0.0, 0.0))
        for vi in poly.vertices:
            c += verts[vi].co
        c /= len(poly.vertices)
        x, y, z = c.x, c.y, c.z
        zf = z / h
        ax = abs(x)

        # Head region: crown circlet, face skin, chestnut hair
        if zf >= 0.85:
            if zf >= 0.925 and y < 0.06:
                poly.material_index = 1  # gold circlet
            elif y > 0.02 or zf >= 0.955:
                poly.material_index = 6  # hair
            else:
                poly.material_index = 5  # warm face skin
            continue

        # Gold left/right shoulder pauldron accent (higher on +X shoulder)
        if zf >= 0.72 and zf < 0.84 and x > 0.14:
            poly.material_index = 1
            continue

        # Cloak (back side + outer shoulders/edges)
        if y > 0.07 or (zf >= 0.25 and ax > h * 0.16):
            poly.material_index = 0  # emerald cloak
            continue

        # Leather boots (lower legs)
        if zf < 0.20:
            poly.material_index = 4  # brown leather boots
            continue

        # Hands (skin)
        if 0.42 <= zf <= 0.56 and ax < 0.18 and y < -0.06:
            poly.material_index = 5
            continue

        # Leather bracers / outer robe edges
        if 0.52 <= zf <= 0.63 and ax > 0.11:
            poly.material_index = 4
            continue

        # Crimson belt & vertical center sash tabard
        if (0.50 <= zf <= 0.58 and y < -0.02) or (0.24 <= zf <= 0.54 and ax < 0.075 and y < -0.04):
            poly.material_index = 2
            continue

        # Default torso/lower tunic
        poly.material_index = 3


def build_armature(name, h):
    arm_data = bpy.data.armatures.new(name=f"{name}_Armature")
    arm_obj = bpy.data.objects.new(name=f"{name}_Rig", object_data=arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm_data.edit_bones

    def add_bone(bname, head, tail, parent=None):
        b = eb.new(bname)
        b.head = Vector(head)
        b.tail = Vector(tail)
        if parent:
            b.parent = eb[parent]
        return b

    hip_z = h * 0.50
    spine_z = h * 0.60
    chest_z = h * 0.72
    neck_z = h * 0.83
    head_z = h * 0.90
    top_z = h * 0.99

    add_bone("Hips", (0, 0, hip_z), (0, 0, spine_z))
    add_bone("Spine", (0, 0, spine_z), (0, 0, chest_z), "Hips")
    add_bone("Chest", (0, 0, chest_z), (0, 0, neck_z), "Spine")
    add_bone("Neck", (0, 0, neck_z), (0, 0, head_z), "Chest")
    add_bone("Head", (0, 0, head_z), (0, 0, top_z), "Neck")

    sh_x = h * 0.095
    ua_x = h * 0.165
    fa_x = h * 0.215
    hd_x = h * 0.245
    sh_z = h * 0.78
    el_z = h * 0.63
    wr_z = h * 0.49
    hd_z = h * 0.42

    for side, sgn in (("L", -1.0), ("R", 1.0)):
        add_bone(f"Shoulder_{side}", (sgn * 0.04, 0, sh_z), (sgn * sh_x, 0, sh_z), "Chest")
        add_bone(f"UpperArm_{side}", (sgn * ua_x, 0, sh_z - 0.02), (sgn * fa_x, 0, el_z), f"Shoulder_{side}")
        add_bone(f"Forearm_{side}", (sgn * fa_x, 0, el_z), (sgn * hd_x, 0, wr_z), f"UpperArm_{side}")
        add_bone(f"Hand_{side}", (sgn * hd_x, 0, wr_z), (sgn * hd_x, 0, hd_z), f"Forearm_{side}")

    leg_x = h * 0.068
    knee_z = h * 0.27
    ankle_z = h * 0.06
    for side, sgn in (("L", -1.0), ("R", 1.0)):
        add_bone(f"Thigh_{side}", (sgn * leg_x, 0, hip_z - 0.02), (sgn * leg_x, 0, knee_z), "Hips")
        add_bone(f"Shin_{side}", (sgn * leg_x, 0, knee_z), (sgn * leg_x, 0, ankle_z), f"Thigh_{side}")
        add_bone(f"Foot_{side}", (sgn * leg_x, 0, ankle_z), (sgn * leg_x, -h * 0.07, 0.02), f"Shin_{side}")

    bpy.ops.object.mode_set(mode='OBJECT')
    return arm_obj


def assign_anatomical_weights(mesh_obj, arm_obj, h, is_robed=False):
    bone_names = [b.name for b in arm_obj.data.bones]
    groups = {bn: mesh_obj.vertex_groups.new(name=bn) for bn in bone_names}

    def smooth(e0, e1, x):
        t = max(0.0, min(1.0, (x - e0) / max(e1 - e0, 1e-6)))
        return t * t * (3.0 - 2.0 * t)

    def add_w(vidx, wdict):
        items = [(k, v) for k, v in wdict.items() if v > 1e-4]
        items.sort(key=lambda kv: kv[1], reverse=True)
        items = items[:4]
        total = sum(v for _, v in items)
        if total <= 1e-6:
            groups["Hips"].add([vidx], 1.0, 'REPLACE')
            return
        for k, v in items:
            groups[k].add([vidx], v / total, 'REPLACE')

    for v in mesh_obj.data.vertices:
        x, y, z = v.co.x, v.co.y, v.co.z
        zf = z / h
        ax = abs(x)
        side = "L" if x < 0 else "R"

        # Rear cape/cloak smoothly attached to Chest/Spine/Hips to prevent harsh tearing
        if y > h * 0.09 and zf < 0.74:
            cw = smooth(0.22, 0.74, zf)
            add_w(v.index, {"Chest": cw * 0.65, "Spine": (1.0 - cw) * 0.55 + 0.15, "Hips": (1.0 - cw) * 0.45})
            continue

        if zf >= 0.81:
            hw = smooth(0.81, 0.88, zf)
            add_w(v.index, {"Head": hw, "Neck": 1.0 - hw})
            continue

        if zf >= 0.40 and zf < 0.81 and ax > h * 0.115:
            ab = smooth(h * 0.115, h * 0.165, ax)
            if zf >= 0.66:
                add_w(v.index, {f"UpperArm_{side}": ab * 0.85, f"Shoulder_{side}": ab * 0.15, "Chest": 1.0 - ab})
            elif zf >= 0.51:
                add_w(v.index, {f"Forearm_{side}": ab, "Spine": 1.0 - ab})
            else:
                add_w(v.index, {f"Hand_{side}": ab * 0.85, f"Forearm_{side}": ab * 0.15, "Hips": 1.0 - ab})
            continue

        if zf >= 0.50:
            ct = smooth(0.55, 0.74, zf)
            st = max(0.05, 1.0 - abs(zf - 0.62) * 5.0)
            add_w(v.index, {"Chest": ct, "Spine": st, "Hips": 1.0 - ct})
            continue

        # Robed character gets wider center-seam smoothing so fabric drapes instead of ripping
        seam_w = 0.048 if is_robed else 0.016
        lr_soft = smooth(-seam_w, seam_w, ax)
        if zf >= 0.27:
            t_knee = smooth(0.32, 0.26, zf)
            t_hip = smooth(0.45, 0.52, zf)
            w_thigh = max(0.05, 1.0 - t_knee - t_hip * 0.5)
            add_w(v.index, {f"Thigh_{side}": w_thigh * lr_soft, f"Shin_{side}": t_knee * lr_soft, "Hips": t_hip * 0.5 + (1.0 - lr_soft)})
        elif zf >= 0.07:
            t_foot = smooth(0.11, 0.06, zf)
            add_w(v.index, {f"Shin_{side}": (1.0 - t_foot) * lr_soft, f"Foot_{side}": t_foot * lr_soft, "Hips": (1.0 - lr_soft) * 0.35})
        else:
            add_w(v.index, {f"Foot_{side}": 0.85, "Hips": 0.15})

    mod = mesh_obj.modifiers.new(name="Armature", type='ARMATURE')
    mod.object = arm_obj
    mesh_obj.parent = arm_obj


def set_pose_key(arm_obj, frame, rot_map, hip_offset=(0, 0, 0)):
    pb = arm_obj.pose.bones
    for b in pb:
        b.rotation_mode = 'XYZ'
        b.rotation_euler = Euler(rot_map.get(b.name, (0.0, 0.0, 0.0)), 'XYZ')
        b.keyframe_insert(data_path="rotation_euler", frame=frame)
    pb["Hips"].location = Vector(hip_offset)
    pb["Hips"].keyframe_insert(data_path="location", frame=frame)


def build_actions(arm_obj, heavy=True):
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode='POSE')
    if not arm_obj.animation_data:
        arm_obj.animation_data_create()

    def make_action(name, frames, pose_fn):
        act = bpy.data.actions.new(name=name)
        act.use_fake_user = True
        arm_obj.animation_data.action = act
        for f in range(1, frames + 1):
            t = (f - 1) / float(max(frames - 1, 1))
            rot, hip_off = pose_fn(t)
            set_pose_key(arm_obj, f, rot, hip_off)
        track = arm_obj.animation_data.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 1, act)
        strip.action_frame_start = 1
        strip.action_frame_end = frames
        track.mute = True
        arm_obj.animation_data.action = None

    c_scale = 0.82 if heavy else 1.05
    walk_f = 34 if heavy else 26
    run_f = 22 if heavy else 18

    def idle_pose(t):
        a = t * math.pi * 2.0
        b = math.sin(a)
        return ({
            "Spine": (0.02 + 0.025 * b, 0, 0),
            "Chest": (0.03 * b, 0, 0.025 * math.sin(a * 0.5)),
            "Head": (0.03 * math.cos(a), 0.11 * math.sin(a * 0.5), 0),
            "UpperArm_L": (0.06 * b, 0, -0.06),
            "UpperArm_R": (-0.09 * b, 0, 0.06),
            "Forearm_L": (-0.22, 0, 0),
            "Forearm_R": (-0.34, 0, 0),
            "Thigh_L": (-0.04, 0, 0),
            "Thigh_R": (0.04, 0, 0),
            "Shin_L": (0.08, 0, 0),
            "Shin_R": (0.08, 0, 0),
        }, (0.0, 0.0, 0.025 * b))

    def walk_pose(t):
        a = t * math.pi * 2.0
        s, c = math.sin(a), math.cos(a)
        la, aa = 0.44 * c_scale, 0.36 * c_scale
        return ({
            "Hips": (0, 0, 0.09 * s),
            "Spine": (0.07, 0, -0.07 * s),
            "Chest": (0.05, 0, -0.11 * s),
            "Head": (-0.05, 0.05 * s, 0),
            "Thigh_L": (la * s, 0, 0),
            "Shin_L": (max(0.0, -c) * 0.68 + 0.08, 0, 0),
            "Foot_L": (-0.2 * s, 0, 0),
            "Thigh_R": (-la * s, 0, 0),
            "Shin_R": (max(0.0, c) * 0.68 + 0.08, 0, 0),
            "Foot_R": (0.2 * s, 0, 0),
            "UpperArm_L": (-aa * s, 0, -0.08),
            "Forearm_L": (-0.3 - max(0.0, s) * 0.25, 0, 0),
            "UpperArm_R": (aa * s, 0, 0.08),
            "Forearm_R": (-0.3 - max(0.0, -s) * 0.25, 0, 0),
        }, (0.0, 0.0, abs(c) * (0.04 if heavy else 0.055)))

    def run_pose(t):
        a = t * math.pi * 2.0
        s, c = math.sin(a), math.cos(a)
        la, aa = 0.72 * c_scale, 0.62 * c_scale
        return ({
            "Hips": (0.10, 0, 0.14 * s),
            "Spine": (0.18, 0, -0.10 * s),
            "Chest": (0.12, 0, -0.14 * s),
            "Head": (-0.20, 0.06 * s, 0),
            "Thigh_L": (la * s, 0, 0),
            "Shin_L": (max(0.0, -c) * 1.05 + 0.14, 0, 0),
            "Foot_L": (-0.3 * s, 0, 0),
            "Thigh_R": (-la * s, 0, 0),
            "Shin_R": (max(0.0, c) * 1.05 + 0.14, 0, 0),
            "Foot_R": (0.3 * s, 0, 0),
            "UpperArm_L": (-aa * s, 0, -0.12),
            "Forearm_L": (-0.88, 0, 0),
            "UpperArm_R": (aa * s, 0, 0.12),
            "Forearm_R": (-0.88, 0, 0),
        }, (0.0, 0.0, abs(c) * 0.095))

    def turn_pose(t):
        s = math.sin(t * math.pi)
        return ({
            "Hips": (0, 0, 0.24 * s),
            "Chest": (0.04, 0, 0.30 * s),
            "Head": (0, 0, 0.38 * s),
            "Thigh_L": (0.28 * s, 0, 0),
            "Shin_L": (0.45 * s, 0, 0),
            "Thigh_R": (-0.22 * s, 0, 0),
            "Shin_R": (0.35 * s, 0, 0),
        }, (0.0, 0.0, 0.04 * s))

    def stop_pose(t):
        s = math.sin(t * math.pi)
        return ({
            "Spine": (-0.12 * s, 0, 0),
            "Thigh_L": (-0.26 * s, 0, 0),
            "Shin_L": (0.40 * s, 0, 0),
            "Thigh_R": (0.18 * s, 0, 0),
            "Shin_R": (0.24 * s, 0, 0),
        }, (0.0, 0.0, -0.06 * s))

    def roll_pose(t):
        # Full athletic forward tuck-and-roll rotation!
        angle = t * math.pi * 2.0
        tuck = math.sin(t * math.pi)
        return ({
            "Hips": (-angle, 0, 0),
            "Spine": (0.45 * tuck, 0, 0),
            "Chest": (0.35 * tuck, 0, 0),
            "Head": (0.3 * tuck, 0, 0),
            "Thigh_L": (-1.15 * tuck, 0, 0),
            "Shin_L": (1.4 * tuck, 0, 0),
            "Thigh_R": (-1.15 * tuck, 0, 0),
            "Shin_R": (1.4 * tuck, 0, 0),
            "UpperArm_L": (-0.9 * tuck, 0, -0.2),
            "UpperArm_R": (-0.9 * tuck, 0, 0.2),
        }, (0.0, 0.0, -0.35 * tuck))

    def attack_light_pose(t):
        s = math.sin(t * math.pi)
        return ({
            "Hips": (0, 0, (t - 0.5) * 0.75),
            "Chest": (0.14 * s, 0, (t - 0.5) * 1.15),
            "UpperArm_R": (-1.25 * s, 0, -0.7 + t * 1.8),
            "Forearm_R": (-0.35, 0, 0),
            "UpperArm_L": (-0.3 * s, 0, -0.25),
            "Thigh_L": (-0.32 * s, 0, 0),
            "Shin_L": (0.38 * s, 0, 0),
        }, (0.0, -0.18 * s, -0.06 * s))

    def attack_heavy_pose(t):
        if t < 0.42:
            w = t / 0.42
            return ({
                "Spine": (-0.22 * w, 0, 0),
                "UpperArm_R": (-2.2 * w, 0, 0.15),
                "UpperArm_L": (-1.7 * w, 0, -0.15),
                "Forearm_R": (-0.4 * w, 0, 0),
            }, (0.0, 0.08 * w, 0.05 * w))
        k = (t - 0.42) / 0.58
        s = math.sin(k * math.pi)
        return ({
            "Spine": (0.42 * s, 0, 0),
            "UpperArm_R": (-2.2 + k * 2.85, 0, 0.15),
            "UpperArm_L": (-1.7 + k * 2.1, 0, -0.15),
            "Thigh_L": (-0.4 * s, 0, 0),
            "Shin_L": (0.5 * s, 0, 0),
        }, (0.0, -0.24 * s, -0.10 * s))

    def power_pose(t):
        s = math.sin(t * math.pi)
        return ({
            "Spine": (-0.20 * s, 0, 0),
            "Chest": (-0.18 * s, 0, 0),
            "Head": (-0.28 * s, 0, 0),
            "UpperArm_R": (-1.65 * s, 0, 0.65 * s),
            "UpperArm_L": (-1.65 * s, 0, -0.65 * s),
            "Forearm_R": (-0.4 * s, 0, 0),
            "Forearm_L": (-0.4 * s, 0, 0),
            "Thigh_L": (-0.22 * s, 0, 0),
            "Thigh_R": (-0.22 * s, 0, 0),
            "Shin_L": (0.35 * s, 0, 0),
            "Shin_R": (0.35 * s, 0, 0),
        }, (0.0, 0.0, -0.08 * s))

    def block_pose(t):
        return ({
            "Spine": (0.08, 0, 0),
            "UpperArm_R": (-1.1, 0, -0.35),
            "Forearm_R": (-1.2, 0, 0),
            "UpperArm_L": (-0.95, 0, 0.35),
            "Forearm_L": (-1.05, 0, 0),
            "Thigh_L": (-0.25, 0, 0),
            "Shin_L": (0.38, 0, 0),
            "Thigh_R": (0.18, 0, 0),
            "Shin_R": (0.24, 0, 0),
        }, (0.0, 0.0, -0.06))

    make_action("idle", 48, idle_pose)
    make_action("walk", walk_f, walk_pose)
    make_action("run", run_f, run_pose)
    make_action("turn", 20, turn_pose)
    make_action("stop", 18, stop_pose)
    make_action("roll", 24, roll_pose)
    make_action("attack_light", 18, attack_light_pose)
    make_action("attack_heavy", 26, attack_heavy_pose)
    make_action("power", 30, power_pose)
    make_action("block", 16, block_pose)
    bpy.ops.object.mode_set(mode='OBJECT')


for cfg in CONFIGS:
    print(f"=== UPGRADING {cfg['name']} ===")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(cfg["in"]))
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    mesh = meshes[0]
    normalize_mesh(mesh, cfg["target_height"])
    decimate_mesh(mesh, cfg["target_tris"])
    if cfg["paint_elven_colors"]:
        paint_elven_lord_materials(mesh, cfg["target_height"])

    arm = build_armature(cfg["name"], cfg["target_height"])
    assign_anatomical_weights(mesh, arm, cfg["target_height"], is_robed=cfg["paint_elven_colors"])
    build_actions(arm, heavy=cfg["heavy"])

    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True)
    mesh.select_set(True)
    bpy.context.view_layer.objects.active = arm

    bpy.ops.export_scene.gltf(
        filepath=os.path.abspath(cfg["out"]),
        export_format='GLB',
        use_selection=True,
        export_apply=False,
        export_yup=True,
        export_skins=True,
        export_all_influences=False,
        export_animations=True,
        export_nla_strips=True,
        export_animation_mode='NLA_TRACKS',
    )
    print(f"EXPORTED: {cfg['out']} ({os.path.getsize(cfg['out']) / 1048576:.2f} MB)")
