import bpy
import bmesh
import math
import os
from mathutils import Vector, Euler

SRC = os.path.abspath(r"public/assets/models/characters/fighter-2.glb")
OUT_FROST = os.path.abspath(r"public/assets/models/characters/dark-knight-frost.glb")
OUT_EMBER = os.path.abspath(r"public/assets/models/characters/dark-knight-ember.glb")
TARGET_HEIGHT = 2.40
TARGET_TRIS = 38000


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / max(e1 - e0, 1e-6)))
    return t * t * (3.0 - 2.0 * t)


def normalize_mesh(mesh_obj, target_height):
    bpy.ops.object.select_all(action='DESELECT')
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    verts = [v.co for v in mesh_obj.data.vertices]
    min_z = min(v.z for v in verts)
    max_z = max(v.z for v in verts)
    height = max(max_z - min_z, 1e-4)

    torso = [v for v in verts if min_z + 0.45 * height <= v.z <= min_z + 0.75 * height] or verts
    cx = sum(v.x for v in torso) / len(torso)
    cy = sum(v.y for v in torso) / len(torso)

    scale = target_height / height
    for v in mesh_obj.data.vertices:
        v.co.x = (v.co.x - cx) * scale
        v.co.y = (v.co.y - cy) * scale
        v.co.z = (v.co.z - min_z) * scale
    mesh_obj.data.update()


def decimate_and_clean(mesh_obj, target_tris):
    current = len(mesh_obj.data.polygons)
    if current > target_tris:
        ratio = max(0.05, min(1.0, target_tris / float(current)))
        bpy.ops.object.select_all(action='DESELECT')
        mesh_obj.select_set(True)
        bpy.context.view_layer.objects.active = mesh_obj
        mod = mesh_obj.modifiers.new(name="DecimateWeb", type='DECIMATE')
        mod.decimate_type = 'COLLAPSE'
        mod.ratio = ratio
        mod.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=mod.name)

    bm = bmesh.new()
    bm.from_mesh(mesh_obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.00025)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh_obj.data)
    bm.free()
    for p in mesh_obj.data.polygons:
        p.use_smooth = True
    mesh_obj.data.update()


def build_armature(h):
    arm_data = bpy.data.armatures.new(name="DarkKnight_Armature")
    arm_obj = bpy.data.objects.new(name="DarkKnight_Rig", object_data=arm_data)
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

    hip_z, spine_z, chest_z, neck_z, head_z, top_z = h * 0.50, h * 0.60, h * 0.72, h * 0.83, h * 0.90, h * 0.99
    add_bone("Hips", (0, 0, hip_z), (0, 0, spine_z))
    add_bone("Spine", (0, 0, spine_z), (0, 0, chest_z), "Hips")
    add_bone("Chest", (0, 0, chest_z), (0, 0, neck_z), "Spine")
    add_bone("Neck", (0, 0, neck_z), (0, 0, head_z), "Chest")
    add_bone("Head", (0, 0, head_z), (0, 0, top_z), "Neck")

    sh_x, ua_x, fa_x, hd_x = h * 0.095, h * 0.165, h * 0.215, h * 0.245
    sh_z, el_z, wr_z, hd_z = h * 0.78, h * 0.63, h * 0.49, h * 0.42
    for side, sgn in (("L", -1.0), ("R", 1.0)):
        add_bone(f"Shoulder_{side}", (sgn * 0.04, 0, sh_z), (sgn * sh_x, 0, sh_z), "Chest")
        add_bone(f"UpperArm_{side}", (sgn * ua_x, 0, sh_z - 0.02), (sgn * fa_x, 0, el_z), f"Shoulder_{side}")
        add_bone(f"Forearm_{side}", (sgn * fa_x, 0, el_z), (sgn * hd_x, 0, wr_z), f"UpperArm_{side}")
        add_bone(f"Hand_{side}", (sgn * hd_x, 0, wr_z), (sgn * hd_x, 0, hd_z), f"Forearm_{side}")

    leg_x, knee_z, ankle_z = h * 0.068, h * 0.27, h * 0.06
    for side, sgn in (("L", -1.0), ("R", 1.0)):
        add_bone(f"Thigh_{side}", (sgn * leg_x, 0, hip_z - 0.02), (sgn * leg_x, 0, knee_z), "Hips")
        add_bone(f"Shin_{side}", (sgn * leg_x, 0, knee_z), (sgn * leg_x, 0, ankle_z), f"Thigh_{side}")
        add_bone(f"Foot_{side}", (sgn * leg_x, 0, ankle_z), (sgn * leg_x, -h * 0.07, 0.02), f"Shin_{side}")

    bpy.ops.object.mode_set(mode='OBJECT')
    return arm_obj


def assign_rigid_sword_weights(mesh_obj, arm_obj, h):
    """
    FIX FOR RUBBER SWORD:
    The Dark Knight's sculpted sword protrudes sharply forward/outward from the
    left hand region (y < -h*0.18, x < -h*0.10 or extending forward diagonally).
    Assigning those vertices 100% RIGIDLY to Hand_L keeps the steel straight
    during every walk, run, roll, slash, spin, and power move!
    """
    groups = {b.name: mesh_obj.vertex_groups.new(name=b.name) for b in arm_obj.data.bones}

    def add_w(vidx, wd):
        items = sorted(((k, v) for k, v in wd.items() if v > 1e-4), key=lambda kv: kv[1], reverse=True)[:4]
        tot = sum(v for _, v in items)
        if tot <= 1e-6:
            groups["Hips"].add([vidx], 1.0, 'REPLACE')
            return
        for k, v in items:
            groups[k].add([vidx], v / tot, 'REPLACE')

    rigid_count = 0
    for v in mesh_obj.data.vertices:
        x, y, z = v.co.x, v.co.y, v.co.z
        zf = z / h
        ax = abs(x)
        side = "L" if x < 0 else "R"

        # Detect fused sculpted sword extending forward in -Y (beyond body/boot envelope)
        is_sword = (y < -h * 0.175 and zf > 0.03 and zf < 0.62)
        if is_sword:
            groups["Hand_L"].add([v.index], 1.0, 'REPLACE')
            rigid_count += 1
            continue

        # Flowing cape on back side (+Y) drapes smoothly from Chest/Spine/Hips
        if y > h * 0.095 and zf < 0.76:
            cw = smoothstep(0.16, 0.76, zf)
            add_w(v.index, {"Chest": cw * 0.68, "Spine": (1 - cw) * 0.52 + 0.16, "Hips": (1 - cw) * 0.42})
            continue

        if zf >= 0.81:
            hw = smoothstep(0.81, 0.88, zf)
            add_w(v.index, {"Head": hw, "Neck": 1.0 - hw})
            continue

        if 0.40 <= zf < 0.81 and ax > h * 0.115:
            ab = smoothstep(h * 0.115, h * 0.165, ax)
            if zf >= 0.66:
                add_w(v.index, {f"UpperArm_{side}": ab * 0.85, f"Shoulder_{side}": ab * 0.15, "Chest": 1.0 - ab})
            elif zf >= 0.51:
                add_w(v.index, {f"Forearm_{side}": ab, "Spine": 1.0 - ab})
            else:
                add_w(v.index, {f"Hand_{side}": ab * 0.88, f"Forearm_{side}": ab * 0.12, "Hips": 1.0 - ab})
            continue

        if zf >= 0.50:
            ct = smoothstep(0.55, 0.74, zf)
            st = max(0.05, 1.0 - abs(zf - 0.62) * 5.0)
            add_w(v.index, {"Chest": ct, "Spine": st, "Hips": 1.0 - ct})
            continue

        lr = smoothstep(-0.018, 0.018, ax)
        if zf >= 0.27:
            tk = smoothstep(0.32, 0.26, zf)
            th = smoothstep(0.45, 0.52, zf)
            wt = max(0.05, 1.0 - tk - th * 0.5)
            add_w(v.index, {f"Thigh_{side}": wt * lr, f"Shin_{side}": tk * lr, "Hips": th * 0.5 + (1.0 - lr)})
        elif zf >= 0.07:
            tf = smoothstep(0.11, 0.06, zf)
            add_w(v.index, {f"Shin_{side}": (1.0 - tf) * lr, f"Foot_{side}": tf * lr, "Hips": (1.0 - lr) * 0.22})
        else:
            add_w(v.index, {f"Foot_{side}": 1.0})

    print(f"RIGID_SWORD_VERTS: {rigid_count} bound 100% to Hand_L")
    mod = mesh_obj.modifiers.new(name="Armature", type='ARMATURE')
    mod.object = arm_obj
    mesh_obj.parent = arm_obj


def key_pose(arm_obj, frame, rot_map, hip_off=(0, 0, 0)):
    pb = arm_obj.pose.bones
    for b in pb:
        b.rotation_mode = 'XYZ'
        b.rotation_euler = Euler(rot_map.get(b.name, (0.0, 0.0, 0.0)), 'XYZ')
        b.keyframe_insert(data_path="rotation_euler", frame=frame)
    pb["Hips"].location = Vector(hip_off)
    pb["Hips"].keyframe_insert(data_path="location", frame=frame)


def build_14_clips(arm_obj):
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode='POSE')
    if not arm_obj.animation_data:
        arm_obj.animation_data_create()

    def make(name, frames, fn):
        act = bpy.data.actions.new(name=name)
        act.use_fake_user = True
        arm_obj.animation_data.action = act
        for f in range(1, frames + 1):
            t = (f - 1) / float(max(frames - 1, 1))
            rot, hip = fn(t)
            key_pose(arm_obj, f, rot, hip)
        tr = arm_obj.animation_data.nla_tracks.new()
        tr.name = name
        st = tr.strips.new(name, 1, act)
        st.action_frame_start = 1
        st.action_frame_end = frames
        tr.mute = True
        arm_obj.animation_data.action = None

    make("idle", 48, lambda t: (
        {
            "Spine": (0.03 + 0.025 * math.sin(t * math.tau), 0, 0),
            "Chest": (0.03 * math.sin(t * math.tau), 0, 0.025 * math.sin(t * math.pi)),
            "Head": (0.025 * math.cos(t * math.tau), 0.12 * math.sin(t * math.pi), 0),
            "UpperArm_L": (-0.18 + 0.04 * math.sin(t * math.tau), 0, -0.10),
            "Forearm_L": (-0.36, 0, 0),
            "UpperArm_R": (0.04 * math.sin(t * math.tau), 0, 0.09),
            "Forearm_R": (-0.28, 0, 0),
            "Thigh_L": (-0.08, 0, 0),
            "Shin_L": (0.14, 0, 0),
            "Thigh_R": (0.06, 0, 0),
            "Shin_R": (0.10, 0, 0),
        },
        (0, 0, -0.02 + 0.022 * math.sin(t * math.tau)),
    ))

    make("walk", 32, lambda t: (
        {
            "Hips": (0, 0, 0.08 * math.sin(t * math.tau)),
            "Spine": (0.07, 0, -0.06 * math.sin(t * math.tau)),
            "Chest": (0.05, 0, -0.10 * math.sin(t * math.tau)),
            "Head": (-0.05, 0.04 * math.sin(t * math.tau), 0),
            "Thigh_L": (0.44 * math.sin(t * math.tau), 0, 0),
            "Shin_L": (max(0.0, -math.cos(t * math.tau)) * 0.68 + 0.08, 0, 0),
            "Foot_L": (-0.2 * math.sin(t * math.tau), 0, 0),
            "Thigh_R": (-0.44 * math.sin(t * math.tau), 0, 0),
            "Shin_R": (max(0.0, math.cos(t * math.tau)) * 0.68 + 0.08, 0, 0),
            "Foot_R": (0.2 * math.sin(t * math.tau), 0, 0),
            "UpperArm_L": (-0.28 + 0.22 * math.sin(t * math.tau), 0, -0.12),
            "Forearm_L": (-0.45, 0, 0),
            "UpperArm_R": (0.34 * math.sin(t * math.tau), 0, 0.10),
            "Forearm_R": (-0.34 - max(0.0, -math.sin(t * math.tau)) * 0.22, 0, 0),
        },
        (0, 0, abs(math.cos(t * math.tau)) * 0.042),
    ))

    make("run", 22, lambda t: (
        {
            "Hips": (0.12, 0, 0.14 * math.sin(t * math.tau)),
            "Spine": (0.20, 0, -0.10 * math.sin(t * math.tau)),
            "Chest": (0.14, 0, -0.14 * math.sin(t * math.tau)),
            "Head": (-0.22, 0.05 * math.sin(t * math.tau), 0),
            "Thigh_L": (0.76 * math.sin(t * math.tau), 0, 0),
            "Shin_L": (max(0.0, -math.cos(t * math.tau)) * 1.1 + 0.14, 0, 0),
            "Foot_L": (-0.32 * math.sin(t * math.tau), 0, 0),
            "Thigh_R": (-0.76 * math.sin(t * math.tau), 0, 0),
            "Shin_R": (max(0.0, math.cos(t * math.tau)) * 1.1 + 0.14, 0, 0),
            "Foot_R": (0.32 * math.sin(t * math.tau), 0, 0),
            "UpperArm_L": (-0.36 + 0.42 * math.sin(t * math.tau), 0, -0.15),
            "Forearm_L": (-0.78, 0, 0),
            "UpperArm_R": (0.62 * math.sin(t * math.tau), 0, 0.14),
            "Forearm_R": (-0.88, 0, 0),
        },
        (0, 0, abs(math.cos(t * math.tau)) * 0.095),
    ))

    make("turn", 20, lambda t: (
        {
            "Hips": (0, 0, 0.26 * math.sin(t * math.pi)),
            "Chest": (0.05, 0, 0.32 * math.sin(t * math.pi)),
            "Head": (0, 0, 0.40 * math.sin(t * math.pi)),
            "Thigh_L": (0.30 * math.sin(t * math.pi), 0, 0),
            "Shin_L": (0.46 * math.sin(t * math.pi), 0, 0),
            "Thigh_R": (-0.22 * math.sin(t * math.pi), 0, 0),
            "Shin_R": (0.34 * math.sin(t * math.pi), 0, 0),
        },
        (0, 0, 0.04 * math.sin(t * math.pi)),
    ))

    make("stop", 18, lambda t: (
        {
            "Spine": (-0.14 * math.sin(t * math.pi), 0, 0),
            "Thigh_L": (-0.26 * math.sin(t * math.pi), 0, 0),
            "Shin_L": (0.42 * math.sin(t * math.pi), 0, 0),
            "Thigh_R": (0.18 * math.sin(t * math.pi), 0, 0),
            "Shin_R": (0.26 * math.sin(t * math.pi), 0, 0),
        },
        (0, 0, -0.06 * math.sin(t * math.pi)),
    ))

    make("roll", 24, lambda t: (
        {
            "Hips": (-t * math.tau, 0, 0),
            "Spine": (0.45 * math.sin(t * math.pi), 0, 0),
            "Chest": (0.35 * math.sin(t * math.pi), 0, 0),
            "Head": (0.30 * math.sin(t * math.pi), 0, 0),
            "Thigh_L": (-1.15 * math.sin(t * math.pi), 0, 0),
            "Shin_L": (1.40 * math.sin(t * math.pi), 0, 0),
            "Thigh_R": (-1.15 * math.sin(t * math.pi), 0, 0),
            "Shin_R": (1.40 * math.sin(t * math.pi), 0, 0),
            "UpperArm_L": (-0.85 * math.sin(t * math.pi), 0, -0.18),
            "UpperArm_R": (-0.85 * math.sin(t * math.pi), 0, 0.18),
        },
        (0, 0, -0.35 * math.sin(t * math.pi)),
    ))

    make("attack_light", 18, lambda t: (
        {
            "Hips": (0, 0, (0.5 - t) * 0.85),
            "Chest": (0.14 * math.sin(t * math.pi), 0, (0.5 - t) * 1.25),
            "UpperArm_L": (-1.35 * math.sin(t * math.pi), 0, 0.7 - t * 1.9),
            "Forearm_L": (-0.30, 0, 0),
            "UpperArm_R": (-0.32 * math.sin(t * math.pi), 0, 0.25),
            "Thigh_L": (-0.32 * math.sin(t * math.pi), 0, 0),
            "Shin_L": (0.40 * math.sin(t * math.pi), 0, 0),
        },
        (0, -0.18 * math.sin(t * math.pi), -0.06 * math.sin(t * math.pi)),
    ))

    make("attack_heavy", 26, lambda t: (
        (
            {
                "Spine": (-0.26 * (t / 0.42), 0, 0),
                "UpperArm_L": (-2.4 * (t / 0.42), 0, -0.14),
                "UpperArm_R": (-1.8 * (t / 0.42), 0, 0.14),
            },
            (0, 0.08 * (t / 0.42), 0.06 * (t / 0.42)),
        )
        if t < 0.42
        else (
            {
                "Spine": (0.46 * math.sin(((t - 0.42) / 0.58) * math.pi), 0, 0),
                "UpperArm_L": (-2.4 + ((t - 0.42) / 0.58) * 3.1, 0, -0.14),
                "UpperArm_R": (-1.8 + ((t - 0.42) / 0.58) * 2.3, 0, 0.14),
                "Thigh_L": (-0.42 * math.sin(((t - 0.42) / 0.58) * math.pi), 0, 0),
                "Shin_L": (0.54 * math.sin(((t - 0.42) / 0.58) * math.pi), 0, 0),
            },
            (0, -0.26 * math.sin(((t - 0.42) / 0.58) * math.pi), -0.10 * math.sin(((t - 0.42) / 0.58) * math.pi)),
        )
    ))

    make("combo_spin", 28, lambda t: (
        {
            "Hips": (0, 0, t * math.tau),
            "Chest": (0.15 * math.sin(t * math.pi), 0, 0.35 * math.sin(t * math.pi)),
            "UpperArm_L": (-1.45 * math.sin(t * math.pi), 0, -0.75),
            "Forearm_L": (-0.18, 0, 0),
            "UpperArm_R": (-0.55 * math.sin(t * math.pi), 0, 0.55),
            "Thigh_L": (-0.28 * math.sin(t * math.pi), 0, 0),
            "Shin_L": (0.42 * math.sin(t * math.pi), 0, 0),
        },
        (0, -0.12 * math.sin(t * math.pi), -0.06 * math.sin(t * math.pi)),
    ))

    make("power", 30, lambda t: (
        {
            "Spine": (-0.22 * math.sin(t * math.pi), 0, 0),
            "Chest": (-0.18 * math.sin(t * math.pi), 0, 0),
            "Head": (-0.30 * math.sin(t * math.pi), 0, 0),
            "UpperArm_L": (-1.8 * math.sin(t * math.pi), 0, -0.65 * math.sin(t * math.pi)),
            "UpperArm_R": (-1.8 * math.sin(t * math.pi), 0, 0.65 * math.sin(t * math.pi)),
            "Thigh_L": (-0.24 * math.sin(t * math.pi), 0, 0),
            "Shin_L": (0.38 * math.sin(t * math.pi), 0, 0),
            "Thigh_R": (-0.24 * math.sin(t * math.pi), 0, 0),
            "Shin_R": (0.38 * math.sin(t * math.pi), 0, 0),
        },
        (0, 0, -0.10 * math.sin(t * math.pi)),
    ))

    make("block", 16, lambda t: (
        {
            "Spine": (0.08, 0, 0),
            "UpperArm_L": (-1.15, 0, 0.35),
            "Forearm_L": (-1.22, 0, 0),
            "UpperArm_R": (-0.98, 0, -0.35),
            "Forearm_R": (-1.08, 0, 0),
            "Thigh_L": (-0.26, 0, 0),
            "Shin_L": (0.40, 0, 0),
            "Thigh_R": (0.18, 0, 0),
            "Shin_R": (0.24, 0, 0),
        },
        (0, 0, -0.06),
    ))

    make("hit", 16, lambda t: (
        {
            "Spine": (-0.28 * math.sin(t * math.pi), 0, 0.14 * math.sin(t * math.pi)),
            "Head": (-0.25 * math.sin(t * math.pi), 0, 0),
            "UpperArm_L": (0.25 * math.sin(t * math.pi), 0, -0.25),
            "UpperArm_R": (0.25 * math.sin(t * math.pi), 0, 0.25),
        },
        (0, 0.18 * math.sin(t * math.pi), -0.04 * math.sin(t * math.pi)),
    ))

    make("victory", 36, lambda t: (
        {
            "Spine": (-0.12 * math.sin(t * math.pi), 0, 0),
            "UpperArm_L": (-2.45 * smoothstep(0.0, 0.5, t), 0, -0.15),
            "Forearm_L": (-0.2, 0, 0),
            "Head": (-0.18 * smoothstep(0.0, 0.5, t), 0, 0),
        },
        (0, 0, 0.04 * smoothstep(0.0, 0.5, t)),
    ))

    make("ko", 30, lambda t: (
        {
            "Hips": (-1.45 * smoothstep(0.0, 0.85, t), 0, 0),
            "Spine": (0.2 * smoothstep(0.0, 0.6, t), 0, 0),
            "UpperArm_L": (-0.4 * smoothstep(0.0, 0.8, t), 0, -0.6 * smoothstep(0.0, 0.8, t)),
            "UpperArm_R": (-0.4 * smoothstep(0.0, 0.8, t), 0, 0.6 * smoothstep(0.0, 0.8, t)),
        },
        (0, 0, -0.75 * smoothstep(0.0, 0.85, t)),
    ))

    bpy.ops.object.mode_set(mode='OBJECT')


def export_variant(out_path, name):
    bpy.ops.export_scene.gltf(
        filepath=out_path,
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
    print(f"EXPORTED {name}: {out_path} ({os.path.getsize(out_path) / 1048576:.2f} MB)")


print("=== BUILDING 2-PLAYER 14-CLIP RIGID-SWORD DARK KNIGHTS ===")
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
mesh = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
normalize_mesh(mesh, TARGET_HEIGHT)
decimate_and_clean(mesh, TARGET_TRIS)
arm = build_armature(TARGET_HEIGHT)
assign_rigid_sword_weights(mesh, arm, TARGET_HEIGHT)
build_14_clips(arm)

bpy.ops.object.select_all(action='DESELECT')
arm.select_set(True)
mesh.select_set(True)
bpy.context.view_layer.objects.active = arm

# Export Frost Knight (P1) and Ember Knight (P2)
export_variant(OUT_FROST, "FrostKnight_P1")
export_variant(OUT_EMBER, "EmberKnight_P2")

