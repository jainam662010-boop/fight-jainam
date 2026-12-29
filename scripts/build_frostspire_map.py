import bpy
import bmesh
import math
import os
import random
from mathutils import Vector, Matrix

# ---------------------------------------------------------------------------
# Frostspire Pass — Headless Blender Map Generator (v2)
# - Leaves the fighting floor (r <= 10.2m, Blender Z = 0.04m) completely clear.
# - Builds beveled/chipped stone blocks with snow caps, natural cliff skirts,
#   multi-layer mountains, uneven perimeter snow drifts, and the Sundered Gate.
# - Computes lightweight baked AO into vertex colors for Three.js parity.
# - Exports Y-up GLB: public/assets/models/ruins/frostspire_map_v2.glb
# ---------------------------------------------------------------------------

OUT_PATH = os.path.abspath("public/assets/models/ruins/frostspire_map_v2.glb")
os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
rng = random.Random(20261229)

# Clear scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def make_mat(name, base_color, roughness=0.85, metallic=0.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    if bsdf:
        # Multiply baked vertex-color AO into Base Color so glTF exports COLOR_0 cleanly!
        vc = nodes.new(type="ShaderNodeVertexColor")
        vc.layer_name = "Color"
        mix = nodes.new(type="ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs["A"].default_value = (*base_color, 1.0)
        links.new(vc.outputs["Color"], mix.inputs["B"])
        links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


mat_stone = make_mat("FrostStone", (0.44, 0.49, 0.56), roughness=0.88, metallic=0.05)
mat_snow = make_mat("FrostSnow", (0.86, 0.92, 0.98), roughness=0.90, metallic=0.0)
mat_cliff = make_mat("FrostCliff", (0.24, 0.29, 0.36), roughness=0.93, metallic=0.04)
mat_iron = make_mat("FrostIron", (0.14, 0.17, 0.22), roughness=0.45, metallic=0.85)
mat_rune = make_mat("FrostRune", (0.35, 0.85, 1.0), roughness=0.25, emission=(0.35, 0.85, 1.0), emission_strength=2.2)
mat_banner = make_mat("FrostBanner", (0.11, 0.22, 0.36), roughness=0.85, metallic=0.05)


def finalize_mesh(bm, name, mat, ao_bias=0.0):
    """Apply subtle height/normal AO bake into vertex color attribute and link to scene."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    # Fast approximate baked AO into Color attribute (darkens ground creases & undersides)
    col_attr = mesh.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
    for poly in mesh.polygons:
        n_up = max(0.0, poly.normal.z)  # Blender Z is up
        for loop_idx in poly.loop_indices:
            v = mesh.vertices[mesh.loops[loop_idx].vertex_index].co
            h_ao = max(0.45, min(1.0, 0.62 + (v.z + 1.2) * 0.12))
            ao = max(0.38, min(1.0, (0.58 + 0.42 * n_up) * h_ao + ao_bias))
            col_attr.data[loop_idx].color = (ao, ao, ao, 1.0)

    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    scene.collection.objects.link(obj)
    return obj


def add_chipped_block(bm, center, size, rot_z=0.0, bevel=0.08, chip=0.055):
    sub = bmesh.new()
    bmesh.ops.create_cube(sub, size=1.0)
    bmesh.ops.scale(sub, vec=size, verts=sub.verts)
    bmesh.ops.bevel(
        sub,
        geom=list(sub.edges),
        offset=bevel,
        segments=1,
        affect="EDGES",
        clamp_overlap=True,
    )
    for v in sub.verts:
        v.co.x += (rng.random() - 0.5) * chip
        v.co.y += (rng.random() - 0.5) * chip
        v.co.z += (rng.random() - 0.5) * chip * 0.7
    mat = Matrix.Translation(center) @ Matrix.Rotation(rot_z, 4, "Z")
    bmesh.ops.transform(sub, matrix=mat, verts=sub.verts)
    tmp = bpy.data.meshes.new("_tmp")
    sub.to_mesh(tmp)
    sub.free()
    bm.from_mesh(tmp)
    bpy.data.meshes.remove(tmp)


def add_snow_cap(bm, center, size, rot_z=0.0):
    sub = bmesh.new()
    bmesh.ops.create_cube(sub, size=1.0)
    bmesh.ops.scale(sub, vec=(size[0] * 1.04, size[1] * 1.04, size[2]), verts=sub.verts)
    bmesh.ops.bevel(sub, geom=list(sub.edges), offset=min(size[2] * 0.45, 0.08), segments=1, affect="EDGES", clamp_overlap=True)
    for v in sub.verts:
        if v.co.z > 0:
            v.co.z += (rng.random() - 0.35) * 0.09
    mat = Matrix.Translation(center) @ Matrix.Rotation(rot_z, 4, "Z")
    bmesh.ops.transform(sub, matrix=mat, verts=sub.verts)
    tmp = bpy.data.meshes.new("_tmp")
    sub.to_mesh(tmp)
    sub.free()
    bm.from_mesh(tmp)
    bpy.data.meshes.remove(tmp)


# ---------------------------------------------------------------------------
# 1. Ground rim: uneven snow drifts hugging outside the flat fighting circle
# ---------------------------------------------------------------------------
bm_snow = bmesh.new()
segs = 48
rings = [
    (10.8, 0.02),
    (12.6, 0.42),
    (15.4, 1.05),
    (19.5, 1.75),
    (25.0, 2.35),
]
ring_verts = []
for r_idx, (rad, base_h) in enumerate(rings):
    row = []
    for i in range(segs):
        ang = (i / segs) * math.tau
        wobble = math.sin(ang * 5.0 + r_idx) * 0.45 + math.cos(ang * 3.0 - r_idx * 0.7) * 0.35
        rr = rad + wobble * (0.35 if r_idx == 0 else 0.9)
        zz = base_h + (math.sin(ang * 7.0 + r_idx * 1.3) * 0.28 if r_idx > 0 else 0.0)
        if r_idx == 0:
            zz = 0.04  # Flush with flat arena ice edge!
        row.append(bm_snow.verts.new((math.cos(ang) * rr, math.sin(ang) * rr, zz)))
    ring_verts.append(row)

for r_idx in range(len(rings) - 1):
    a = ring_verts[r_idx]
    b = ring_verts[r_idx + 1]
    for i in range(segs):
        j = (i + 1) % segs
        bm_snow.faces.new((a[i], a[j], b[j], b[i]))

# ---------------------------------------------------------------------------
# 2. Natural cliff skirt dropping down around the arena (no floating disc!)
# ---------------------------------------------------------------------------
bm_cliff = bmesh.new()
cliff_rings = [
    (11.6, -0.05),
    (14.8, -1.6),
    (19.5, -4.8),
    (26.5, -9.5),
]
c_verts = []
for r_idx, (rad, z_base) in enumerate(cliff_rings):
    row = []
    for i in range(segs):
        ang = (i / segs) * math.tau
        crag = (rng.random() - 0.5) * 1.4
        rr = rad + crag * (0.4 if r_idx == 0 else 1.2)
        zz = z_base + (rng.random() - 0.5) * 0.85 * (r_idx > 0)
        row.append(bm_cliff.verts.new((math.cos(ang) * rr, math.sin(ang) * rr, zz)))
    c_verts.append(row)

for r_idx in range(len(cliff_rings) - 1):
    a = c_verts[r_idx]
    b = c_verts[r_idx + 1]
    for i in range(segs):
        j = (i + 1) % segs
        bm_cliff.faces.new((a[i], b[i], b[j], a[j]))

# Perimeter rock clusters around the edge
for i in range(22):
    ang = (i / 22) * math.tau + (rng.random() - 0.5) * 0.14
    # Leave north gate sightline slightly cleaner
    if math.sin(ang) > 0.82:
        continue
    dist = 11.9 + rng.random() * 4.4
    sx = 1.1 + rng.random() * 1.7
    sy = 0.9 + rng.random() * 1.5
    sz = 0.8 + rng.random() * 1.9
    px = math.cos(ang) * dist
    py = math.sin(ang) * dist
    pz = 0.25 + sz * 0.25
    add_chipped_block(bm_cliff, (px, py, pz), (sx, sy, sz), rot_z=rng.random() * math.tau, bevel=0.14, chip=0.18)
    add_snow_cap(bm_snow, (px, py, pz + sz * 0.48), (sx * 0.82, sy * 0.82, 0.24), rot_z=rng.random() * math.tau)

# ---------------------------------------------------------------------------
# 3. Pillars, broken stone blocks & snow caps + 4. Sundered Gate landmark
# ---------------------------------------------------------------------------
bm_stone = bmesh.new()
bm_rune = bmesh.new()

pillar_spots = [
    (-11.4, 7.6, 5.2),
    (11.4, 7.6, 4.6),
    (-12.6, 1.4, 3.8),
    (12.6, 1.4, 5.0),
    (-11.8, -5.8, 3.2),
    (11.8, -5.8, 2.9),
]
for px, py, total_h in pillar_spots:
    blocks = max(3, int(total_h / 1.15))
    cur_z = 0.04
    for b_i in range(blocks):
        bh = 0.95 + rng.random() * 0.35
        taper = 1.0 - b_i * 0.06
        ox = (rng.random() - 0.5) * 0.08
        oy = (rng.random() - 0.5) * 0.08
        w = 1.38 * taper
        add_chipped_block(bm_stone, (px + ox, py + oy, cur_z + bh * 0.5), (w, w, bh), rot_z=(rng.random() - 0.5) * 0.14, bevel=0.07, chip=0.06)
        cur_z += bh - 0.02
    add_snow_cap(bm_snow, (px, py, cur_z + 0.11), (1.15, 1.15, 0.24), rot_z=rng.random() * 0.4)

# Monumental Sundered Gate framing the north ridge (Blender +Y = Three.js -Z)
gate_y = 14.2
for side in (-1, 1):
    gx = side * 4.4
    cur_z = 0.04
    for b_i in range(6):
        bh = 1.25
        w = 2.05 - b_i * 0.09
        add_chipped_block(bm_stone, (gx, gate_y, cur_z + bh * 0.5), (w, 1.75, bh), rot_z=side * (rng.random() - 0.5) * 0.05, bevel=0.09, chip=0.08)
        cur_z += bh - 0.02
    # Broken cantilevered arch shoulder leaning inward
    add_chipped_block(bm_stone, (gx - side * 1.1, gate_y, cur_z + 0.55), (2.4, 1.55, 1.05), rot_z=side * 0.08, bevel=0.08, chip=0.08)
    add_snow_cap(bm_snow, (gx - side * 0.55, gate_y, cur_z + 1.15), (3.1, 1.58, 0.3), rot_z=0.0)
    # Glowing carved rune strip on inner gate face
    add_chipped_block(bm_rune, (gx - side * 0.96, gate_y - 0.45, 3.6), (0.14, 0.18, 4.4), rot_z=0.0, bevel=0.01, chip=0.0)

# ---------------------------------------------------------------------------
# 5. Background 2-layer mountain ring for atmospheric depth
# ---------------------------------------------------------------------------
for layer_idx, (r_min, r_max, h_min, h_max, count) in enumerate([(34, 46, 12, 22, 14), (54, 72, 24, 42, 16)]):
    for i in range(count):
        ang = (i / count) * math.tau + layer_idx * 0.25 + (rng.random() - 0.5) * 0.18
        dist = r_min + rng.random() * (r_max - r_min)
        h = h_min + rng.random() * (h_max - h_min)
        base_r = 7.5 + rng.random() * 6.5
        px = math.cos(ang) * dist
        py = math.sin(ang) * dist
        sub = bmesh.new()
        bmesh.ops.create_cone(sub, cap_ends=True, cap_tris=True, segments=6, radius1=base_r, radius2=0.4, depth=h)
        for v in sub.verts:
            if v.co.z < h * 0.35:
                v.co.x += (rng.random() - 0.5) * 1.8
                v.co.y += (rng.random() - 0.5) * 1.8
        bmesh.ops.transform(sub, matrix=Matrix.Translation((px, py, h * 0.35 - 4.0)) @ Matrix.Rotation(rng.random() * math.tau, 4, "Z"), verts=sub.verts)
        tmp = bpy.data.meshes.new("_tmp")
        sub.to_mesh(tmp)
        sub.free()
        bm_cliff.from_mesh(tmp)
        bpy.data.meshes.remove(tmp)
        # Snow peak cap
        cap = bmesh.new()
        bmesh.ops.create_cone(cap, cap_ends=True, cap_tris=True, segments=6, radius1=base_r * 0.42, radius2=0.25, depth=h * 0.36)
        bmesh.ops.transform(cap, matrix=Matrix.Translation((px, py, h * 0.68 - 4.0)) @ Matrix.Rotation(rng.random() * math.tau, 4, "Z"), verts=cap.verts)
        tmp = bpy.data.meshes.new("_tmp")
        cap.to_mesh(tmp)
        cap.free()
        bm_snow.from_mesh(tmp)
        bpy.data.meshes.remove(tmp)

finalize_mesh(bm_snow, "Frostspire_SnowDriftsAndCaps", mat_snow, ao_bias=0.1)
finalize_mesh(bm_cliff, "Frostspire_CliffsAndMountains", mat_cliff, ao_bias=-0.05)
finalize_mesh(bm_stone, "Frostspire_RuinsAndGate", mat_stone, ao_bias=0.0)
finalize_mesh(bm_rune, "Frostspire_GateRunes", mat_rune, ao_bias=0.25)

# Count total triangles
total_tris = 0
for obj in scene.objects:
    if obj.type == "MESH":
        obj.data.calc_loop_triangles()
        total_tris += len(obj.data.loop_triangles)

# Export compressed Y-up GLB (zero external deps, preserves vertex color AO)
bpy.ops.export_scene.gltf(
    filepath=OUT_PATH,
    export_format="GLB",
    export_yup=True,
    export_apply=True,
    export_materials="EXPORT",
    export_draco_mesh_compression_enable=False,
)

size_kb = os.path.getsize(OUT_PATH) / 1024
print(f"EXPORTED: {OUT_PATH}")
print(f"TRIANGLES: {total_tris}")
print(f"SIZE_KB: {size_kb:.1f}")
