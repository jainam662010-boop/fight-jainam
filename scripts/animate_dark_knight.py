import bpy
import bmesh
import math
import os
from mathutils import Vector, Euler

SRC = os.path.abspath(r"public/assets/models/characters/fighter-2.glb")
DST = os.path.abspath(r"public/assets/models/characters/dark-knight-cinematic.glb")
TARGET_HEIGHT = 2.40
TARGET_TRIS = 40000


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
    # Preserve UV map & embedded texture cleanly while reducing 500k -> 40k tris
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


def assign_weights(mesh_obj, arm_obj, h):
    groups = {b.name: mesh_obj.vertex_groups.new(name=b.name) for b in arm_obj.data.bones}

    def add_w(vidx, wd):
        items = sorted(((k, v) for k, v in wd.items() if v > 1e-4), key=lambda kv: kv[1], reverse=True)[:4]
        tot = sum(v for _, v in items)
        if tot <= 1e-6:
            groups["Hips"].add([vidx], 1.0, 'REPLACE')
            return
        for k, v in items:
            groups[k].add([vidx], v / tot, 'REPLACE')

    for v in mesh_obj.data.vertices:
        x, y, z = v.co.x, v.co.y, v.co.z
        zf = z / h
        ax = abs(x)
        side = "L" if x < 0 else "R"

        # Flowing knight cape on back side drapes smoothly with Chest/Spine/Hips
        if y > h * 0.09 and zf < 0.76:
            cw = smoothstep(0.18, 0.76, zf)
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
                add_w(v.index, {f"Hand_{side}": ab * 0.85, f"Forearm_{side}": ab * 0.15, "Hips": 1.0 - ab})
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


def build_actions(arm_obj):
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

    # 1. Brooding sheathed watch stance
    def idle_sheathed(t):
        a = t * math.pi * 2.0
        b = math.sin(a)
        return ({
            "Spine": (0.015 + 0.02 * b, 0, 0),
            "Chest": (0.02 * b, 0, 0.02 * math.sin(a * 0.5)),
            "Head": (0.03 * math.cos(a * 0.5), 0.14 * math.sin(a * 0.5), 0),
            "UpperArm_L": (0.05, 0, -0.08),
            "UpperArm_R": (0.05, 0, 0.08),
            "Forearm_L": (-0.25, 0, 0),
            "Forearm_R": (-0.22, 0, 0),
            "Thigh_L": (-0.03, 0, 0),
            "Thigh_R": (0.03, 0, 0),
            "Shin_L": (0.06, 0, 0),
            "Shin_R": (0.06, 0, 0),
        }, (0, 0, 0.018 * b))

    # 2. ICONIC GAME-OF-THRONES SWORD DRAW FROM BACK SCABBARD!
    def draw_sword(t):
        if t < 0.30:
            # Reach right hand over left shoulder to grip pommel; brace left hand at chest
            k = smoothstep(0.0, 0.30, t)
            return ({
                "Hips": (0, 0, -0.14 * k),
                "Spine": (-0.06 * k, 0, -0.18 * k),
                "Chest": (-0.05 * k, 0, -0.22 * k),
                "Head": (0.08 * k, -0.25 * k, 0),
                "UpperArm_R": (-2.45 * k, 0, 0.52 * k),
                "Forearm_R": (-1.15 * k, 0, 0),
                "UpperArm_L": (-0.65 * k, 0, -0.25 * k),
                "Forearm_L": (-0.95 * k, 0, 0),
                "Thigh_L": (-0.12 * k, 0, 0),
                "Shin_L": (0.18 * k, 0, 0),
            }, (0, 0, -0.03 * k))
        elif t < 0.68:
            # Deliberate slow steel pull upward & across the chest!
            k = smoothstep(0.30, 0.68, t)
            return ({
                "Hips": (0, 0, -0.14 + 0.32 * k),
                "Spine": (-0.06 + 0.14 * k, 0, -0.18 + 0.42 * k),
                "Chest": (-0.05 + 0.10 * k, 0, -0.22 + 0.48 * k),
                "Head": (0.08 - 0.12 * k, -0.25 + 0.35 * k, 0),
                "UpperArm_R": (-2.45 + 1.15 * k, 0, 0.52 - 0.95 * k),
                "Forearm_R": (-1.15 + 0.72 * k, 0, 0),
                "UpperArm_L": (-0.65 + 0.40 * k, 0, -0.25),
                "Forearm_L": (-0.95 + 0.55 * k, 0, 0),
                "Thigh_L": (-0.12 - 0.14 * k, 0, 0),
                "Shin_L": (0.18 + 0.16 * k, 0, 0),
            }, (0, 0, -0.03 - 0.03 * k))
        else:
            # Settle into menacing combat guard flourish!
            k = smoothstep(0.68, 1.0, t)
            return ({
                "Hips": (0, 0, 0.18 * (1 - k)),
                "Spine": (0.08 * (1 - k) + 0.04 * k, 0, 0.24 * (1 - k)),
                "Chest": (0.05 * (1 - k) + 0.03 * k, 0, 0.26 * (1 - k)),
                "Head": (-0.04 * (1 - k), 0.10 * (1 - k), 0),
                "UpperArm_R": (-1.30 + 0.72 * k, 0, -0.43 + 0.55 * k),
                "Forearm_R": (-0.43 - 0.25 * k, 0, 0),
                "UpperArm_L": (-0.25, 0, -0.18),
                "Forearm_L": (-0.40, 0, 0),
                "Thigh_L": (-0.26 + 0.14 * k, 0, 0),
                "Shin_L": (0.34 - 0.16 * k, 0, 0),
            }, (0, 0, -0.06 + 0.03 * k))

    # 3. Deliberate reverse sheathe
    def sheathe_sword(t):
        return draw_sword(1.0 - t)

    # 4. Armed combat guard idle
    def idle(t):
        a = t * math.pi * 2.0
        b = math.sin(a)
        return ({
            "Spine": (0.04 + 0.025 * b, 0, 0),
            "Chest": (0.03 * b, 0, 0.025 * math.sin(a * 0.5)),
            "Head": (0.02 * math.cos(a), 0.09 * math.sin(a * 0.5), 0),
            "UpperArm_R": (-0.56 + 0.07 * b, 0, 0.12),
            "Forearm_R": (-0.68, 0, 0),
            "UpperArm_L": (-0.22 - 0.05 * b, 0, -0.18),
            "Forearm_L": (-0.42, 0, 0),
            "Thigh_L": (-0.12, 0, 0),
            "Shin_L": (0.18, 0, 0),
            "Thigh_R": (0.08, 0, 0),
            "Shin_R": (0.12, 0, 0),
        }, (0, 0, -0.03 + 0.02 * b))

    # 5. Heavy armored stalk walk
    def walk(t):
        a = t * math.pi * 2.0
        s, c = math.sin(a), math.cos(a)
        return ({
            "Hips": (0, 0, 0.09 * s),
            "Spine": (0.07, 0, -0.07 * s),
            "Chest": (0.05, 0, -0.11 * s),
            "Head": (-0.04, 0.04 * s, 0),
            "Thigh_L": (0.42 * s, 0, 0),
            "Shin_L": (max(0.0, -c) * 0.68 + 0.08, 0, 0),
            "Foot_L": (-0.2 * s, 0, 0),
            "Thigh_R": (-0.42 * s, 0, 0),
            "Shin_R": (max(0.0, c) * 0.68 + 0.08, 0, 0),
            "Foot_R": (0.2 * s, 0, 0),
            "UpperArm_L": (-0.34 * s, 0, -0.10),
            "Forearm_L": (-0.35 - max(0.0, s) * 0.2, 0, 0),
            "UpperArm_R": (-0.48 + 0.22 * s, 0, 0.14),
            "Forearm_R": (-0.62, 0, 0),
        }, (0, 0, abs(c) * 0.04))

    # 6. Charging armored run
    def run(t):
        a = t * math.pi * 2.0
        s, c = math.sin(a), math.cos(a)
        return ({
            "Hips": (0.12, 0, 0.14 * s),
            "Spine": (0.20, 0, -0.10 * s),
            "Chest": (0.14, 0, -0.14 * s),
            "Head": (-0.22, 0.05 * s, 0),
            "Thigh_L": (0.72 * s, 0, 0),
            "Shin_L": (max(0.0, -c) * 1.05 + 0.14, 0, 0),
            "Foot_L": (-0.3 * s, 0, 0),
            "Thigh_R": (-0.72 * s, 0, 0),
            "Shin_R": (max(0.0, c) * 1.05 + 0.14, 0, 0),
            "Foot_R": (0.3 * s, 0, 0),
            "UpperArm_L": (-0.62 * s, 0, -0.14),
            "Forearm_L": (-0.9, 0, 0),
            "UpperArm_R": (-0.35 + 0.45 * s, 0, 0.18),
            "Forearm_R": (-0.82, 0, 0),
        }, (0, 0, abs(c) * 0.09))

    def turn(t):
        s = math.sin(t * math.pi)
        return ({
            "Hips": (0, 0, 0.24 * s),
            "Chest": (0.05, 0, 0.30 * s),
            "Head": (0, 0, 0.38 * s),
            "Thigh_L": (0.28 * s, 0, 0),
            "Shin_L": (0.45 * s, 0, 0),
            "Thigh_R": (-0.22 * s, 0, 0),
            "Shin_R": (0.35 * s, 0, 0),
        }, (0, 0, 0.04 * s))

    def stop(t):
        s = math.sin(t * math.pi)
        return ({
            "Spine": (-0.12 * s, 0, 0),
            "Thigh_L": (-0.26 * s, 0, 0),
            "Shin_L": (0.40 * s, 0, 0),
            "Thigh_R": (0.18 * s, 0, 0),
            "Shin_R": (0.24 * s, 0, 0),
        }, (0, 0, -0.06 * s))

    def roll(t):
        ang = t * math.pi * 2.0
        tk = math.sin(t * math.pi)
        return ({
            "Hips": (-ang, 0, 0),
            "Spine": (0.45 * tk, 0, 0),
            "Chest": (0.35 * tk, 0, 0),
            "Head": (0.30 * tk, 0, 0),
            "Thigh_L": (-1.15 * tk, 0, 0),
            "Shin_L": (1.40 * tk, 0, 0),
            "Thigh_R": (-1.15 * tk, 0, 0),
            "Shin_R": (1.40 * tk, 0, 0),
            "UpperArm_L": (-0.9 * tk, 0, -0.2),
            "UpperArm_R": (-0.9 * tk, 0, 0.2),
        }, (0, 0, -0.35 * tk))

    def attack_light(t):
        s = math.sin(t * math.pi)
        return ({
            "Hips": (0, 0, (t - 0.5) * 0.85),
            "Chest": (0.16 * s, 0, (t - 0.5) * 1.25),
            "UpperArm_R": (-1.35 * s, 0, -0.8 + t * 2.0),
            "Forearm_R": (-0.32, 0, 0),
            "UpperArm_L": (-0.32 * s, 0, -0.28),
            "Thigh_L": (-0.34 * s, 0, 0),
            "Shin_L": (0.42 * s, 0, 0),
        }, (0, -0.20 * s, -0.06 * s))

    def attack_heavy(t):
        if t < 0.42:
            w = t / 0.42
            return ({
                "Spine": (-0.25 * w, 0, 0),
                "UpperArm_R": (-2.45 * w, 0, 0.14),
                "UpperArm_L": (-1.9 * w, 0, -0.14),
                "Forearm_R": (-0.35 * w, 0, 0),
            }, (0, 0.08 * w, 0.06 * w))
        k = (t - 0.42) / 0.58
        s = math.sin(k * math.pi)
        return ({
            "Spine": (0.46 * s, 0, 0),
            "UpperArm_R": (-2.45 + k * 3.1, 0, 0.14),
            "UpperArm_L": (-1.9 + k * 2.35, 0, -0.14),
            "Thigh_L": (-0.42 * s, 0, 0),
            "Shin_L": (0.54 * s, 0, 0),
        }, (0, -0.26 * s, -0.10 * s))

    def power(t):
        s = math.sin(t * math.pi)
        return ({
            "Spine": (-0.22 * s, 0, 0),
            "Chest": (-0.18 * s, 0, 0),
            "Head": (-0.30 * s, 0, 0),
            "UpperArm_R": (-1.75 * s, 0, 0.65 * s),
            "UpperArm_L": (-1.75 * s, 0, -0.65 * s),
            "Thigh_L": (-0.24 * s, 0, 0),
            "Shin_L": (0.38 * s, 0, 0),
            "Thigh_R": (-0.24 * s, 0, 0),
            "Shin_R": (0.38 * s, 0, 0),
        }, (0, 0, -0.08 * s))

    def block(t):
        return ({
            "Spine": (0.08, 0, 0),
            "UpperArm_R": (-1.15, 0, -0.35),
            "Forearm_R": (-1.22, 0, 0),
            "UpperArm_L": (-0.98, 0, 0.35),
            "Forearm_L": (-1.08, 0, 0),
            "Thigh_L": (-0.26, 0, 0),
            "Shin_L": (0.40, 0, 0),
            "Thigh_R": (0.18, 0, 0),
            "Shin_R": (0.24, 0, 0),
        }, (0, 0, -0.06))

    make("idle_sheathed", 48, idle_sheathed)
    make("draw_sword", 42, draw_sword)
    make("sheathe_sword", 42, sheathe_sword)
    make("idle", 48, idle)
    make("walk", 34, walk)
    make("run", 22, run)
    make("turn", 20, turn)
    make("stop", 18, stop)
    make("roll", 24, roll)
    make("attack_light", 18, attack_light)
    make("attack_heavy", 26, attack_heavy)
    make("power", 30, power)
    make("block", 16, block)
    bpy.ops.object.mode_set(mode='OBJECT')


print("=== BUILDING CINEMATIC DARK KNIGHT (13 CLIPS) ===")
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
mesh = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
normalize_mesh(mesh, TARGET_HEIGHT)
decimate_and_clean(mesh, TARGET_TRIS)
arm = build_armature(TARGET_HEIGHT)
assign_weights(mesh, arm, TARGET_HEIGHT)
build_actions(arm)

bpy.ops.object.select_all(action='DESELECT')
arm.select_set(True)
mesh.select_set(True)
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
    export_nla_strips=True,
    export_animation_mode='NLA_TRACKS',
)
print(f"EXPORTED: {DST} ({os.path.getsize(DST) / 1048576:.2f} MB)")

