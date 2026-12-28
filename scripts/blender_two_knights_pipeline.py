import bpy
import bmesh
import math
import os
from mathutils import Vector, Euler

PLAYERS = [
    {
        "id": "player_1",
        "in_glb": os.path.abspath(r"public/assets/models/characters/dark-knight-frost.glb"),
        "blend_out": os.path.abspath(r"blender/player_1_frost_knight.blend"),
        "glb_out": os.path.abspath(r"public/assets/models/characters/player_1_frost_knight.glb"),
        "cloak_mat_name": "Mat_Cloak_Frost_player_1",
        "cloak_rgba": (0.06, 0.24, 0.42, 1.0),   # Deep glacial frost-blue
        "cloak_emissive": (0.01, 0.05, 0.09, 1.0),
    },
    {
        "id": "player_2",
        "in_glb": os.path.abspath(r"public/assets/models/characters/dark-knight-ember.glb"),
        "blend_out": os.path.abspath(r"blender/player_2_ember_knight.blend"),
        "glb_out": os.path.abspath(r"public/assets/models/characters/player_2_ember_knight.glb"),
        "cloak_mat_name": "Mat_Cloak_Ember_player_2",
        "cloak_rgba": (0.42, 0.075, 0.055, 1.0),  # Deep royal crimson-ember
        "cloak_emissive": (0.08, 0.015, 0.008, 1.0),
    },
]


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / max(e1 - e0, 1e-6)))
    return t * t * (3.0 - 2.0 * t)


def audit_mesh(tag, obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    dup = len(bm.verts) - len(set((round(v.co.x, 5), round(v.co.y, 5), round(v.co.z, 5)) for v in bm.verts))
    non_man = sum(1 for e in bm.edges if not e.is_manifold)
    print(f"INVENTORY[{tag}]: {obj.name} verts={len(bm.verts)} faces={len(bm.faces)} dup={dup} non_manifold={non_man} mats={[m.name for m in obj.data.materials]}")
    bm.free()


def make_cloak_material(name, rgba, emissive):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Roughness"].default_value = 0.84
        bsdf.inputs["Metallic"].default_value = 0.06
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = emissive
            bsdf.inputs["Emission Strength"].default_value = 0.45
    return mat


def separate_by_face_predicate(src_obj, pred, new_name):
    """Select faces via bmesh matching pred(center, zf, h) and separate into a named child mesh."""
    bpy.ops.object.select_all(action='DESELECT')
    src_obj.select_set(True)
    bpy.context.view_layer.objects.active = src_obj
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='DESELECT')
    bpy.ops.mesh.select_mode(type='FACE')

    bm = bmesh.from_edit_mesh(src_obj.data)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    zs = [v.co.z for v in bm.verts]
    if not zs:
        bpy.ops.object.mode_set(mode='OBJECT')
        return None
    min_z, max_z = min(zs), max(zs)
    h = max(max_z - min_z, 1e-4)

    count = 0
    for f in bm.faces:
        c = f.calc_center_median()
        zf = (c.z - min_z) / h
        if pred(c, zf, h):
            f.select_set(True)
            count += 1
    bmesh.update_edit_mesh(src_obj.data)

    if count == 0 or count == len(bm.faces):
        print(f"SEPARATE[{new_name}]: skipped (count={count}/{len(bm.faces)})")
        bpy.ops.mesh.select_all(action='DESELECT')
        bpy.ops.object.mode_set(mode='OBJECT')
        return None

    bpy.ops.mesh.separate(type='SELECTED')
    bpy.ops.object.mode_set(mode='OBJECT')

    new_obj = next((o for o in bpy.context.selected_objects if o != src_obj and o.type == 'MESH'), None)
    if new_obj:
        new_obj.name = new_name
        print(f"SEPARATE[{new_name}]: {len(new_obj.data.polygons)} faces separated cleanly (remaining body={len(src_obj.data.polygons)})")
    return new_obj


def add_sword_preview_clip(arm_obj):
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode='POSE')
    if not arm_obj.animation_data:
        arm_obj.animation_data_create()

    name = "sword_preview"
    # Replace existing if re-run
    old = bpy.data.actions.get(name)
    if old:
        bpy.data.actions.remove(old)

    act = bpy.data.actions.new(name=name)
    act.use_fake_user = True
    arm_obj.animation_data.action = act

    frames = 48
    pb = arm_obj.pose.bones
    for f in range(1, frames + 1):
        t = (f - 1) / float(frames - 1)
        if t < 0.20:
            # Clear starting guard pose
            k = smoothstep(0.0, 0.20, t)
            rot = {
                "Spine": (0.04, 0, -0.06 * k),
                "UpperArm_L": (-0.35 - 0.15 * k, 0, -0.14),
                "Forearm_L": (-0.48 - 0.12 * k, 0, 0),
                "Thigh_L": (-0.12 * k, 0, 0),
                "Shin_L": (0.18 * k, 0, 0),
            }
            hip = (0, 0, -0.03 * k)
        elif t < 0.45:
            # Deliberate anticipation coil back
            k = smoothstep(0.20, 0.45, t)
            rot = {
                "Hips": (0, 0, 0.36 * k),
                "Spine": (0.04 - 0.12 * k, 0, 0.30 * k),
                "Chest": (0.0, 0, 0.38 * k),
                "Head": (0.0, 0, -0.32 * k),
                "UpperArm_L": (-0.50 - 0.95 * k, 0, -0.14 - 0.55 * k),
                "Forearm_L": (-0.60 + 0.22 * k, 0, 0),
                "Thigh_L": (-0.12 - 0.18 * k, 0, 0),
                "Shin_L": (0.18 + 0.22 * k, 0, 0),
            }
            hip = (0, 0.08 * k, -0.05 * k)
        elif t < 0.72:
            # Crisp accelerating sweep across the front
            k = smoothstep(0.45, 0.72, t)
            rot = {
                "Hips": (0, 0, 0.36 - 0.92 * k),
                "Spine": (-0.08 + 0.22 * k, 0, 0.30 - 0.78 * k),
                "Chest": (0.0 + 0.14 * k, 0, 0.38 - 0.96 * k),
                "Head": (0.0, 0, -0.32 + 0.52 * k),
                "UpperArm_L": (-1.45 + 0.72 * k, 0, -0.69 + 1.55 * k),
                "Forearm_L": (-0.38 + 0.12 * k, 0, 0),
                "Thigh_L": (-0.30 - 0.10 * k, 0, 0),
                "Shin_L": (0.40 + 0.08 * k, 0, 0),
            }
            hip = (0, 0.08 - 0.28 * k, -0.08 * k)
        else:
            # Smooth recovery back to braced idle guard
            k = smoothstep(0.72, 1.0, t)
            rot = {
                "Hips": (0, 0, -0.56 * (1 - k)),
                "Spine": (0.14 * (1 - k) + 0.03 * k, 0, -0.48 * (1 - k)),
                "Chest": (0.14 * (1 - k), 0, -0.58 * (1 - k)),
                "Head": (0.0, 0, 0.20 * (1 - k)),
                "UpperArm_L": (-0.73 * (1 - k) - 0.18 * k, 0, 0.86 * (1 - k) - 0.10 * k),
                "Forearm_L": (-0.26 * (1 - k) - 0.36 * k, 0, 0),
                "Thigh_L": (-0.40 * (1 - k) - 0.08 * k, 0, 0),
                "Shin_L": (0.48 * (1 - k) + 0.14 * k, 0, 0),
            }
            hip = (0, -0.20 * (1 - k), -0.08 * (1 - k) - 0.02 * k)

        for b in pb:
            b.rotation_mode = 'XYZ'
            b.rotation_euler = Euler(rot.get(b.name, (0.0, 0.0, 0.0)), 'XYZ')
            b.keyframe_insert(data_path="rotation_euler", frame=f)
        pb["Hips"].location = Vector(hip)
        pb["Hips"].keyframe_insert(data_path="location", frame=f)

    tr = arm_obj.animation_data.nla_tracks.new()
    tr.name = name
    st = tr.strips.new(name, 1, act)
    st.action_frame_start = 1
    st.action_frame_end = frames
    tr.mute = True
    arm_obj.animation_data.action = None
    bpy.ops.object.mode_set(mode='OBJECT')


for p in PLAYERS:
    pid = p["id"]
    print(f"\n=== PROCESSING {pid} ===")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=p["in_glb"])

    arm = next((o for o in bpy.context.scene.objects if o.type == 'ARMATURE'), None)
    body = next((o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name != 'Icosphere'), None)
    if not arm or not body:
        raise RuntimeError(f"Missing armature or body mesh in {p['in_glb']}")

    body.name = f"{pid}_Body"
    audit_mesh(f"{pid}_IMPORTED", body)

    # 1. Separate flowing cloak into its own skinned mesh with distinct ID material!
    cloak = separate_by_face_predicate(
        body,
        lambda c, zf, h: c.y > h * 0.105 and zf < 0.76,
        f"{pid}_Cloak",
    )
    if cloak:
        cloak.data.materials.clear()
        cloak.data.materials.append(make_cloak_material(p["cloak_mat_name"], p["cloak_rgba"], p["cloak_emissive"]))
        for poly in cloak.data.polygons:
            poly.material_index = 0
            poly.use_smooth = True

    # 2. Separate the fused sword blade into its own named mesh (rigidly 100% bound to Hand_L)
    sword = separate_by_face_predicate(
        body,
        lambda c, zf, h: c.y < -h * 0.175 and 0.03 < zf < 0.62,
        f"{pid}_Sword",
    )

    # 3. Add a named Socket_Hand_L empty parented to Hand_L bone
    sock = bpy.data.objects.new(name=f"{pid}_Socket_Hand_L", object_data=None)
    sock.empty_display_type = 'ARROWS'
    sock.empty_display_size = 0.25
    bpy.context.scene.collection.objects.link(sock)
    sock.parent = arm
    sock.parent_type = 'BONE'
    sock.parent_bone = "Hand_L"

    # 4. Author the dedicated sword_preview clip (anticipation -> sweep -> recovery)
    add_sword_preview_clip(arm)

    # 5. Save editable .blend file for each player
    bpy.ops.wm.save_as_mainfile(filepath=p["blend_out"])
    print(f"SAVED_BLEND: {p['blend_out']}")

    # 6. Export new GLB alongside originals
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True)
    body.select_set(True)
    if cloak:
        cloak.select_set(True)
    if sword:
        sword.select_set(True)
    sock.select_set(True)
    bpy.context.view_layer.objects.active = arm

    bpy.ops.export_scene.gltf(
        filepath=p["glb_out"],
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
    print(f"EXPORTED_GLB: {p['glb_out']} ({os.path.getsize(p['glb_out']) / 1048576:.2f} MB)")

    # 7. Reimport into a clean Blender scene to verify!
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=p["glb_out"])
    re_meshes = [o.name for o in bpy.context.scene.objects if o.type == 'MESH' and o.name != 'Icosphere']
    re_mats = list({m.name for o in bpy.context.scene.objects if o.type == 'MESH' for m in o.data.materials})
    re_clips = [a.name for a in bpy.data.actions]
    print(f"REIMPORT_VERIFY[{pid}]: meshes={re_meshes} mats={sorted(re_mats)} clip_count={len(re_clips)} has_sword_preview={'sword_preview' in re_clips}")
