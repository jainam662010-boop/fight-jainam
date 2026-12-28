import bpy
import bmesh
import os
from mathutils import Vector

SRC = os.path.abspath(r"public/assets/models/characters/fighter-1-animated.glb")
DST = os.path.abspath(r"public/assets/models/characters/fighter-1-repaired.glb")


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / max(e1 - e0, 1e-6)))
    return t * t * (3.0 - 2.0 * t)


def lerp_rgb(a, b, t):
    return (
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    )


def print_diag(tag, mesh_obj):
    bm = bmesh.new()
    bm.from_mesh(mesh_obj.data)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    dup = len(bm.verts) - len(set((round(v.co.x, 5), round(v.co.y, 5), round(v.co.z, 5)) for v in bm.verts))
    non_man = sum(1 for e in bm.edges if not e.is_manifold)
    bound = sum(1 for e in bm.edges if e.is_boundary)
    print(f"DIAG[{tag}]: verts={len(bm.verts)} faces={len(bm.faces)} dup_verts={dup} non_manifold={non_man} boundary={bound} mats={len(mesh_obj.data.materials)}")
    bm.free()


def compute_soft_vertex_colors(mesh_obj):
    # Exact same outfit palette as the original painted model, now softly blended per vertex
    C_CLOAK   = (0.055, 0.210, 0.125)  # emerald velvet cloak
    C_GOLD    = (0.760, 0.580, 0.200)  # gold pauldron & crown circlet
    C_CRIMSON = (0.360, 0.055, 0.085)  # deep crimson sash & trim
    C_TUNIC   = (0.560, 0.500, 0.560)  # silver-lavender tunic
    C_LEATHER = (0.240, 0.130, 0.070)  # brown leather boots & bracers
    C_SKIN    = (0.680, 0.490, 0.370)  # warm skin
    C_HAIR    = (0.110, 0.075, 0.055)  # dark chestnut hair

    verts = mesh_obj.data.vertices
    zs = [v.co.z for v in verts]
    min_z, max_z = min(zs), max(zs)
    h = max(max_z - min_z, 1e-4)

    # First pass: soft smoothstep anatomical color field per vertex
    colors = []
    for v in verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        zf = (z - min_z) / h
        ax = abs(x)

        col = C_TUNIC

        # Brown leather boots (soft blend around zf = 0.19..0.22)
        boot_w = 1.0 - smoothstep(0.18, 0.22, zf)
        col = lerp_rgb(col, C_LEATHER, boot_w)

        # Crimson belt & vertical center sash
        belt_w = smoothstep(0.49, 0.515, zf) * (1.0 - smoothstep(0.565, 0.59, zf)) * (1.0 - smoothstep(0.0, 0.06, y + 0.03))
        sash_w = smoothstep(0.22, 0.26, zf) * (1.0 - smoothstep(0.52, 0.56, zf)) * (1.0 - smoothstep(0.055, 0.088, ax)) * (1.0 - smoothstep(-0.02, 0.03, y))
        col = lerp_rgb(col, C_CRIMSON, max(belt_w, sash_w))

        # Leather bracers / outer sleeves
        sleeve_w = smoothstep(0.50, 0.535, zf) * (1.0 - smoothstep(0.615, 0.65, zf)) * smoothstep(0.095, 0.135, ax)
        col = lerp_rgb(col, C_LEATHER, sleeve_w)

        # Hands (skin)
        hand_w = smoothstep(0.43, 0.455, zf) * (1.0 - smoothstep(0.535, 0.56, zf)) * (1.0 - smoothstep(0.14, 0.18, ax)) * (1.0 - smoothstep(-0.05, -0.02, y))
        col = lerp_rgb(col, C_SKIN, hand_w)

        # Emerald velvet cloak (back + outer drapes)
        cloak_back = smoothstep(0.045, 0.095, y)
        cloak_edge = smoothstep(0.23, 0.28, zf) * smoothstep(h * 0.145, h * 0.18, ax)
        col = lerp_rgb(col, C_CLOAK, max(cloak_back, cloak_edge))

        # Gold shoulder pauldron
        pauldron_w = smoothstep(0.71, 0.745, zf) * (1.0 - smoothstep(0.825, 0.855, zf)) * smoothstep(0.125, 0.165, x)
        col = lerp_rgb(col, C_GOLD, pauldron_w)

        # Head region: warm skin, chestnut hair, gold crown circlet
        head_w = smoothstep(0.84, 0.865, zf)
        if head_w > 0.001:
            hc = C_SKIN
            hair_w = max(smoothstep(0.005, 0.04, y), smoothstep(0.94, 0.965, zf))
            hc = lerp_rgb(hc, C_HAIR, hair_w)
            crown_w = smoothstep(0.915, 0.928, zf) * (1.0 - smoothstep(0.945, 0.958, zf)) * (1.0 - smoothstep(0.04, 0.075, y))
            hc = lerp_rgb(hc, C_GOLD, crown_w)
            col = lerp_rgb(col, hc, head_w)

        colors.append(list(col))

    # Build adjacency list from welded manifold mesh & apply 2 passes of Laplacian color smoothing
    adj = [[] for _ in range(len(verts))]
    for e in mesh_obj.data.edges:
        a, b = e.vertices[0], e.vertices[1]
        adj[a].append(b)
        adj[b].append(a)

    for _ in range(2):
        nxt = [None] * len(verts)
        for i in range(len(verts)):
            nbrs = adj[i]
            if not nbrs:
                nxt[i] = colors[i]
                continue
            r = colors[i][0] * 0.5
            g = colors[i][1] * 0.5
            b = colors[i][2] * 0.5
            w = 0.5 / len(nbrs)
            for ni in nbrs:
                r += colors[ni][0] * w
                g += colors[ni][1] * w
                b += colors[ni][2] * w
            nxt[i] = [r, g, b]
        colors = nxt

    # Write into a single unified COLOR_0 byte color attribute
    if mesh_obj.data.color_attributes:
        for ca in list(mesh_obj.data.color_attributes):
            mesh_obj.data.color_attributes.remove(ca)
    ca = mesh_obj.data.color_attributes.new(name="Color", type='BYTE_COLOR', domain='CORNER')
    for poly in mesh_obj.data.polygons:
        for li in poly.loop_indices:
            vi = mesh_obj.data.loops[li].vertex_index
            c = colors[vi]
            ca.data[li].color = (c[0], c[1], c[2], 1.0)

    # Replace 7 jagged primitives with 1 unified PBR material reading COLOR_0
    mesh_obj.data.materials.clear()
    mat = bpy.data.materials.new(name="ElvenLord_UnifiedPBR")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    vcol = nt.nodes.new(type='ShaderNodeVertexColor')
    vcol.layer_name = "Color"
    if bsdf:
        nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.72
        bsdf.inputs["Metallic"].default_value = 0.08
    mesh_obj.data.materials.append(mat)
    for p in mesh_obj.data.polygons:
        p.material_index = 0
        p.use_smooth = True


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)

arm = next((o for o in bpy.context.scene.objects if o.type == 'ARMATURE'), None)
mesh = next((o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name == 'geometry_0'), None)
if not arm or not mesh:
    raise RuntimeError("Expected armature and geometry_0 mesh in fighter-1-animated.glb")

print_diag("BEFORE", mesh)

# 1. Weld 84,998 duplicate un-welded triangle vertices + recalc consistent outward normals
bm = bmesh.new()
bm.from_mesh(mesh.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0003)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bm.to_mesh(mesh.data)
bm.free()
mesh.data.update()

# 2. Replace 7 jagged hard polygon-index material seams with smooth anti-aliased COLOR_0
compute_soft_vertex_colors(mesh)

print_diag("AFTER", mesh)

# 3. Export repaired GLB alongside the untouched original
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

