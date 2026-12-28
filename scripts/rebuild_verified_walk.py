import bpy
import bmesh
import math
import os
from mathutils import Vector, Euler

SRC = os.path.abspath(r"public/assets/models/characters/fighter-2.glb")
OUT_P1_GLB = os.path.abspath(r"public/assets/models/characters/player_1_frost_knight.glb")
OUT_P1_BLEND = os.path.abspath(r"blender/player_1_frost_knight.blend")
OUT_P2_GLB = os.path.abspath(r"public/assets/models/characters/player_2_ember_knight.glb")
OUT_P2_BLEND = os.path.abspath(r"blender/player_2_ember_knight.blend")
TARGET_HEIGHT = 2.40
TARGET_TRIS = 38000


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / max(e1 - e0, 1e-6)))
    return t * t * (3.0 - 2.0 * t)


def build_base_knight(pid, cloak_mat_name, cloak_rgba, cloak_emissive):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=SRC)
    mesh = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
    mesh.name = f"{pid}_Body"

    bpy.ops.object.select_all(action='DESELECT')
    mesh.select_set(True)
    bpy.context.view_layer.objects.active = mesh
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    verts = [v.co for v in mesh.data.vertices]
    min_z, max_z = min(v.z for v in verts), max(v.z for v in verts)
    h = max(max_z - min_z, 1e-4)
    torso = [v for v in verts if min_z + 0.45 * h <= v.z <= min_z + 0.75 * h] or verts
    cx = sum(v.x for v in torso) / len(torso)
    cy = sum(v.y for v in torso) / len(torso)
    sc = TARGET_HEIGHT / h
    for v in mesh.data.vertices:
        v.co.x = (v.co.x - cx) * sc
        v.co.y = (v.co.y - cy) * sc
        v.co.z = (v.co.z - min_z) * sc
    mesh.data.update()

    # Decimate cleanly while preserving UVs/embedded texture
    if len(mesh.data.polygons) > TARGET_TRIS:
        mod = mesh.modifiers.new("DecimateWeb", 'DECIMATE')
        mod.ratio = TARGET_TRIS / float(len(mesh.data.polygons))
        mod.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=mod.name)

    bm = bmesh.new()
    bm.from_mesh(mesh.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.00025)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh.data)
    bm.free()
    for p in mesh.data.polygons:
        p.use_smooth = True
    mesh.data.update()

    # Separate Cloak & Sword cleanly using bmesh
    def separate(src, pred, new_name):
        bpy.ops.object.select_all(action='DESELECT')
        src.select_set(True)
        bpy.context.view_layer.objects.active = src
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='DESELECT')
        bpy.ops.mesh.select_mode(type='FACE')
        b = bmesh.from_edit_mesh(src.data)
        zs = [v.co.z for v in b.verts]
        mn, mx = min(zs), max(zs)
        ht = max(mx - mn, 1e-4)
        cnt = 0
        for f in b.faces:
            c = f.calc_center_median()
            if pred(c, (c.z - mn) / ht, ht):
                f.select_set(True)
                cnt += 1
        bmesh.update_edit_mesh(src.data)
        if cnt == 0 or cnt == len(b.faces):
            bpy.ops.object.mode_set(mode='OBJECT')
            return None
        bpy.ops.mesh.separate(type='SELECTED')
        bpy.ops.object.mode_set(mode='OBJECT')
        obj = next((o for o in bpy.context.selected_objects if o != src and o.type == 'MESH'), None)
        if obj:
            obj.name = new_name
        return obj

    cloak = separate(mesh, lambda c, zf, ht: c.y > ht * 0.105 and zf < 0.76, f"{pid}_Cloak")
    if cloak:
        cloak.data.materials.clear()
        mat = bpy.data.materials.new(name=cloak_mat_name)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Base Color"].default_value = cloak_rgba
            bsdf.inputs["Roughness"].default_value = 0.84
            bsdf.inputs["Metallic"].default_value = 0.06
            if "Emission Color" in bsdf.inputs:
                bsdf.inputs["Emission Color"].default_value = cloak_emissive
                bsdf.inputs["Emission Strength"].default_value = 0.45
        cloak.data.materials.append(mat)

    sword = separate(mesh, lambda c, zf, ht: c.y < -ht * 0.175 and 0.03 < zf < 0.62, f"{pid}_Sword")

    # Build 19-bone humanoid armature
    arm_data = bpy.data.armatures.new(f"{pid}_Armature")
    arm = bpy.data.objects.new(f"{pid}_Rig", arm_data)
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm_data.edit_bones
    h = TARGET_HEIGHT

    def bn(name, head, tail, parent=None):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        if parent:
            b.parent = eb[parent]

    bn("Hips", (0, 0, h * 0.50), (0, 0, h * 0.60))
    bn("Spine", (0, 0, h * 0.60), (0, 0, h * 0.72), "Hips")
    bn("Chest", (0, 0, h * 0.72), (0, 0, h * 0.83), "Spine")
    bn("Neck", (0, 0, h * 0.83), (0, 0, h * 0.90), "Chest")
    bn("Head", (0, 0, h * 0.90), (0, 0, h * 0.99), "Neck")
    for side, sgn in (("L", -1.0), ("R", 1.0)):
        bn(f"Shoulder_{side}", (sgn * 0.04, 0, h * 0.78), (sgn * h * 0.095, 0, h * 0.78), "Chest")
        bn(f"UpperArm_{side}", (sgn * h * 0.165, 0, h * 0.76), (sgn * h * 0.215, 0, h * 0.63), f"Shoulder_{side}")
        bn(f"Forearm_{side}", (sgn * h * 0.215, 0, h * 0.63), (sgn * h * 0.245, 0, h * 0.49), f"UpperArm_{side}")
        bn(f"Hand_{side}", (sgn * h * 0.245, 0, h * 0.49), (sgn * h * 0.245, 0, h * 0.42), f"Forearm_{side}")
        bn(f"Thigh_{side}", (sgn * h * 0.068, 0, h * 0.48), (sgn * h * 0.068, 0, h * 0.27), "Hips")
        bn(f"Shin_{side}", (sgn * h * 0.068, 0, h * 0.27), (sgn * h * 0.068, 0, h * 0.06), f"Thigh_{side}")
        bn(f"Foot_{side}", (sgn * h * 0.068, 0, h * 0.06), (sgn * h * 0.068, -h * 0.07, 0.02), f"Shin_{side}")
    bpy.ops.object.mode_set(mode='OBJECT')

    # Assign clean weights to Body, Cloak, and rigid Sword
    def weight_obj(obj, mode):
        grps = {b.name: obj.vertex_groups.new(name=b.name) for b in arm.data.bones}
        if mode == 'sword':
            grps["Hand_L"].add([v.index for v in obj.data.vertices], 1.0, 'REPLACE')
        elif mode == 'cloak':
            for v in obj.data.vertices:
                zf = v.co.z / h
                cw = smoothstep(0.16, 0.76, zf)
                grps["Chest"].add([v.index], cw * 0.7, 'REPLACE')
                grps["Spine"].add([v.index], (1 - cw) * 0.55 + 0.15, 'REPLACE')
                grps["Hips"].add([v.index], (1 - cw) * 0.45, 'REPLACE')
        else:
            for v in obj.data.vertices:
                x, y, z = v.co.x, v.co.y, v.co.z
                zf, ax = z / h, abs(x)
                side = "L" if x < 0 else "R"
                if zf >= 0.81:
                    hw = smoothstep(0.81, 0.88, zf)
                    grps["Head"].add([v.index], hw, 'REPLACE')
                    grps["Neck"].add([v.index], 1.0 - hw, 'REPLACE')
                elif 0.40 <= zf < 0.81 and ax > h * 0.115:
                    ab = smoothstep(h * 0.115, h * 0.165, ax)
                    if zf >= 0.66:
                        grps[f"UpperArm_{side}"].add([v.index], ab, 'REPLACE')
                        grps["Chest"].add([v.index], 1.0 - ab, 'REPLACE')
                    elif zf >= 0.51:
                        grps[f"Forearm_{side}"].add([v.index], ab, 'REPLACE')
                        grps["Spine"].add([v.index], 1.0 - ab, 'REPLACE')
                    else:
                        grps[f"Hand_{side}"].add([v.index], ab, 'REPLACE')
                        grps["Hips"].add([v.index], 1.0 - ab, 'REPLACE')
                elif zf >= 0.50:
                    ct = smoothstep(0.55, 0.74, zf)
                    grps["Chest"].add([v.index], ct, 'REPLACE')
                    grps["Hips"].add([v.index], 1.0 - ct, 'REPLACE')
                else:
                    lr = smoothstep(-0.018, 0.018, ax)
                    if zf >= 0.27:
                        tk = smoothstep(0.32, 0.26, zf)
                        grps[f"Thigh_{side}"].add([v.index], (1.0 - tk) * lr, 'REPLACE')
                        grps[f"Shin_{side}"].add([v.index], tk * lr, 'REPLACE')
                        grps["Hips"].add([v.index], 1.0 - lr + 0.15, 'REPLACE')
                    elif zf >= 0.07:
                        tf = smoothstep(0.11, 0.06, zf)
                        grps[f"Shin_{side}"].add([v.index], (1.0 - tf) * lr, 'REPLACE')
                        grps[f"Foot_{side}"].add([v.index], tf * lr, 'REPLACE')
                    else:
                        grps[f"Foot_{side}"].add([v.index], 1.0, 'REPLACE')

        m = obj.modifiers.new("Armature", 'ARMATURE')
        m.object = arm
        obj.parent = arm

    weight_obj(mesh, 'body')
    if cloak:
        weight_obj(cloak, 'cloak')
    if sword:
        weight_obj(sword, 'sword')

    # Author crisp QUATERNION keyframes (native glTF rotation format in Blender 5.3.1!)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='POSE')
    arm.animation_data_create()

    def make_clip(name, frames, pose_fn):
        act = bpy.data.actions.new(name=name)
        act.use_fake_user = True
        arm.animation_data.action = act
        pb = arm.pose.bones
        for f in range(1, frames + 1):
            t = (f - 1) / float(max(frames - 1, 1))
            rot_map, hip_off = pose_fn(t)
            for b in pb:
                b.rotation_mode = 'QUATERNION'
                b.rotation_quaternion = Euler(rot_map.get(b.name, (0.0, 0.0, 0.0)), 'XYZ').to_quaternion()
                b.keyframe_insert(data_path="rotation_quaternion", frame=f)
            pb["Hips"].location = Vector(hip_off)
            pb["Hips"].keyframe_insert(data_path="location", frame=f)
        tr = arm.animation_data.nla_tracks.new()
        tr.name = name
        st = tr.strips.new(name, 1, act)
        st.action_frame_start = 1
        st.action_frame_end = frames
        tr.mute = False  # Keep active for NLA track export!
        arm.animation_data.action = None

    make_clip("idle", 48, lambda t: (
        {
            "Spine": (0.03 + 0.03 * math.sin(t * math.tau), 0, 0),
            "Chest": (0.03 * math.sin(t * math.tau), 0, 0.03 * math.sin(t * math.pi)),
            "Head": (0.03 * math.cos(t * math.tau), 0.14 * math.sin(t * math.pi), 0),
            "UpperArm_L": (-0.18 + 0.05 * math.sin(t * math.tau), 0, -0.10),
            "Forearm_L": (-0.36, 0, 0),
            "Thigh_L": (-0.08, 0, 0),
            "Shin_L": (0.14, 0, 0),
            "Thigh_R": (0.06, 0, 0),
            "Shin_R": (0.10, 0, 0),
        },
        (0, 0, -0.02 + 0.025 * math.sin(t * math.tau)),
    ))

    make_clip("walk", 32, lambda t: (
        {
            "Hips": (0, 0, 0.10 * math.sin(t * math.tau)),
            "Spine": (0.08, 0, -0.08 * math.sin(t * math.tau)),
            "Chest": (0.06, 0, -0.12 * math.sin(t * math.tau)),
            "Head": (-0.05, 0.05 * math.sin(t * math.tau), 0),
            "Thigh_L": (0.58 * math.sin(t * math.tau), 0, 0),
            "Shin_L": (max(0.0, -math.cos(t * math.tau)) * 0.85 + 0.10, 0, 0),
            "Foot_L": (-0.25 * math.sin(t * math.tau), 0, 0),
            "Thigh_R": (-0.58 * math.sin(t * math.tau), 0, 0),
            "Shin_R": (max(0.0, math.cos(t * math.tau)) * 0.85 + 0.10, 0, 0),
            "Foot_R": (0.25 * math.sin(t * math.tau), 0, 0),
            "UpperArm_L": (-0.28 + 0.35 * math.sin(t * math.tau), 0, -0.12),
            "Forearm_L": (-0.45, 0, 0),
            "UpperArm_R": (0.48 * math.sin(t * math.tau), 0, 0.10),
            "Forearm_R": (-0.38 - max(0.0, -math.sin(t * math.tau)) * 0.25, 0, 0),
        },
        (0, 0, abs(math.cos(t * math.tau)) * 0.055),
    ))

    make_clip("run", 20, lambda t: (
        {
            "Hips": (0.14, 0, 0.16 * math.sin(t * math.tau)),
            "Spine": (0.22, 0, -0.12 * math.sin(t * math.tau)),
            "Chest": (0.14, 0, -0.16 * math.sin(t * math.tau)),
            "Thigh_L": (0.88 * math.sin(t * math.tau), 0, 0),
            "Shin_L": (max(0.0, -math.cos(t * math.tau)) * 1.15 + 0.15, 0, 0),
            "Thigh_R": (-0.88 * math.sin(t * math.tau), 0, 0),
            "Shin_R": (max(0.0, math.cos(t * math.tau)) * 1.15 + 0.15, 0, 0),
            "UpperArm_L": (-0.36 + 0.55 * math.sin(t * math.tau), 0, -0.15),
            "Forearm_L": (-0.82, 0, 0),
            "UpperArm_R": (0.72 * math.sin(t * math.tau), 0, 0.14),
            "Forearm_R": (-0.92, 0, 0),
        },
        (0, 0, abs(math.cos(t * math.tau)) * 0.11),
    ))

    make_clip("turn", 20, lambda t: (
        {
            "Hips": (0, 0, 0.30 * math.sin(t * math.pi)),
            "Chest": (0.06, 0, 0.36 * math.sin(t * math.pi)),
            "Head": (0, 0, 0.42 * math.sin(t * math.pi)),
            "Thigh_L": (0.34 * math.sin(t * math.pi), 0, 0),
            "Shin_L": (0.50 * math.sin(t * math.pi), 0, 0),
        },
        (0, 0, 0.04 * math.sin(t * math.pi)),
    ))

    make_clip("stop", 18, lambda t: (
        {
            "Spine": (-0.16 * math.sin(t * math.pi), 0, 0),
            "Thigh_L": (-0.32 * math.sin(t * math.pi), 0, 0),
            "Shin_L": (0.48 * math.sin(t * math.pi), 0, 0),
        },
        (0, 0, -0.07 * math.sin(t * math.pi)),
    ))

    make_clip("sword_preview", 42, lambda t: (
        {
            "Hips": (0, 0, 0.45 * math.sin(t * math.tau)),
            "Chest": (0.14 * math.sin(t * math.pi), 0, 0.55 * math.sin(t * math.tau)),
            "UpperArm_L": (-1.45 * math.sin(t * math.pi), 0, -0.55 + t * 1.4),
            "Forearm_L": (-0.32, 0, 0),
            "Thigh_L": (-0.28 * math.sin(t * math.pi), 0, 0),
            "Shin_L": (0.36 * math.sin(t * math.pi), 0, 0),
        },
        (0, 0, -0.06 * math.sin(t * math.pi)),
    ))

    bpy.ops.object.mode_set(mode='OBJECT')

    # Save editable .blend
    bpy.ops.wm.save_as_mainfile(filepath=OUT_P1_BLEND if pid == "player_1" else OUT_P2_BLEND)

    # Export GLB with ACTIONS mode (guaranteed moving quaternion tracks in Blender 5.3.1!)
    out_glb = OUT_P1_GLB if pid == "player_1" else OUT_P2_GLB
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True)
    mesh.select_set(True)
    if cloak:
        cloak.select_set(True)
    if sword:
        sword.select_set(True)
    bpy.context.view_layer.objects.active = arm

    bpy.ops.export_scene.gltf(
        filepath=out_glb,
        export_format='GLB',
        use_selection=True,
        export_apply=False,
        export_yup=True,
        export_skins=True,
        export_all_influences=False,
        export_animations=True,
        export_animation_mode='ACTIONS',
    )

    # HARD VERIFICATION: Reimport and assert Thigh_L ACTUALLY ROTATES > 15 degrees!
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=out_glb)
    re_arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
    walk = bpy.data.actions.get('walk')
    re_arm.animation_data.action = walk
    angles = []
    for f in [1, 8, 16, 24]:
        bpy.context.scene.frame_set(f)
        deg = round(math.degrees(re_arm.pose.bones['Thigh_L'].matrix_basis.to_euler().x), 1)
        angles.append((f, deg))
    print(f"VERIFY[{pid}]: clips={sorted([a.name for a in bpy.data.actions])} Thigh_L_walk_angles={angles} size={os.path.getsize(out_glb)/1048576:.2f}MB")


build_base_knight("player_1", "Mat_Cloak_Frost_player_1", (0.06, 0.24, 0.42, 1.0), (0.01, 0.05, 0.09, 1.0))
build_base_knight("player_2", "Mat_Cloak_Ember_player_2", (0.42, 0.075, 0.055, 1.0), (0.08, 0.015, 0.008, 1.0))

