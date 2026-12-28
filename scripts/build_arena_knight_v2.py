import bpy
import bmesh
import math
import os
from mathutils import Vector, Matrix

BLEND_OUT = os.path.abspath(r"blender/arena_knight_v2.blend")
RENDER_DIR = os.path.abspath(r".verify/arena-knight-v2")
os.makedirs(RENDER_DIR, exist_ok=True)
os.makedirs(os.path.dirname(BLEND_OUT), exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# =========================================================================
# PROCEDURAL PBR TEXTURES (packed directly into .blend — zero plastic look!)
# =========================================================================
def _hash2(x, y, seed):
    n = math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123
    return n - math.floor(n)

def _smooth_noise(x, y, seed):
    ix, iy = math.floor(x), math.floor(y)
    fx, fy = x - ix, y - iy
    ux = fx * fx * (3.0 - 2.0 * fx)
    uy = fy * fy * (3.0 - 2.0 * fy)
    a = _hash2(ix, iy, seed)
    b = _hash2(ix + 1, iy, seed)
    c = _hash2(ix, iy + 1, seed)
    d = _hash2(ix + 1, iy + 1, seed)
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy

def _fbm(x, y, seed, octaves=4):
    val = 0.0
    amp = 0.5
    freq = 1.0
    norm = 0.0
    for _ in range(octaves):
        val += amp * _smooth_noise(x * freq, y * freq, seed)
        norm += amp
        freq *= 2.05
        amp *= 0.5
    return val / max(norm, 1e-6)

def make_pbr_image(name, size, base_rgb, var_rgb, seed, scale=10.0, hammered=False, wool=False, leather=False):
    img = bpy.data.images.new(name, width=size, height=size, alpha=False)
    pixels = [0.0] * (size * size * 4)
    for y in range(size):
        v = y / float(size)
        for x in range(size):
            u = x / float(size)
            n = _fbm(u * scale, v * scale, seed, octaves=4)
            if hammered:
                d = _fbm(u * scale * 2.1, v * scale * 2.1, seed + 7, octaves=2)
                s1 = _fbm(u * scale * 0.45, v * scale * 4.8, seed + 17, octaves=2)
                s2 = _fbm(u * scale * 4.2, v * scale * 0.50, seed + 31, octaves=2)
                wear = max(0.0, s1 - 0.62) * 1.15 + max(0.0, s2 - 0.65) * 0.90
                n = max(0.0, min(1.0, 0.55 * n + 0.30 * d + wear))
            if wool:
                # Subtle organic vertical slub + twill grain (no checkerboard!)
                slub = _fbm(u * 38.0, v * 5.0, seed + 13, octaves=2)
                broad = _fbm(u * 5.0, v * 2.4, seed + 29, octaves=3)
                n = max(0.0, min(1.0, 0.40 * n + 0.25 * slub + 0.35 * broad))
            if leather:
                grain = _fbm(u * 26.0, v * 26.0, seed + 41, octaves=3)
                n = max(0.0, min(1.0, 0.45 * n + 0.55 * grain))
            idx = (y * size + x) * 4
            pixels[idx + 0] = max(0.0, min(1.0, base_rgb[0] + (n - 0.5) * var_rgb[0]))
            pixels[idx + 1] = max(0.0, min(1.0, base_rgb[1] + (n - 0.5) * var_rgb[1]))
            pixels[idx + 2] = max(0.0, min(1.0, base_rgb[2] + (n - 0.5) * var_rgb[2]))
            pixels[idx + 3] = 1.0
    img.pixels.foreach_set(pixels)
    img.pack()
    return img

def make_mat(name, base_img, rough_img, bump_img, metallic=0.82, bump_strength=0.14, spec=0.45):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")

    tex_c = nt.nodes.new("ShaderNodeTexImage")
    tex_c.image = base_img
    nt.links.new(tex_c.outputs["Color"], bsdf.inputs["Base Color"])

    tex_r = nt.nodes.new("ShaderNodeTexImage")
    tex_r.image = rough_img
    tex_r.image.colorspace_settings.name = 'Non-Color'
    nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])

    if bump_img is not None:
        tex_b = nt.nodes.new("ShaderNodeTexImage")
        tex_b.image = bump_img
        tex_b.image.colorspace_settings.name = 'Non-Color'
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.008
        nt.links.new(tex_b.outputs["Color"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Metallic"].default_value = metallic
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = spec
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.0
    return mat

# Dark blue-black forged steel with muted satin metallic highlights (zero flat black / zero plastic!)
img_steel_c = make_pbr_image("AK2_SteelCol", 512, (0.095, 0.125, 0.175), (0.085, 0.105, 0.125), seed=3, scale=9.0, hammered=True)
img_steel_r = make_pbr_image("AK2_SteelRgh", 512, (0.42, 0.42, 0.42),    (0.24, 0.24, 0.24),    seed=7, scale=11.0, hammered=True)
img_steel_b = make_pbr_image("AK2_SteelBmp", 512, (0.50, 0.50, 0.50),    (0.65, 0.65, 0.65),    seed=11, scale=13.0, hammered=True)

img_trim_c  = make_pbr_image("AK2_TrimCol",  512, (0.210, 0.250, 0.315), (0.10, 0.11, 0.12), seed=13, scale=12.0, hammered=True)
img_trim_r  = make_pbr_image("AK2_TrimRgh",  512, (0.34, 0.34, 0.34),    (0.20, 0.20, 0.20), seed=17, scale=14.0, hammered=True)

img_cloak_c = make_pbr_image("AK2_CloakCol", 512, (0.068, 0.155, 0.265), (0.065, 0.105, 0.145), seed=19, scale=7.0, wool=True)
img_cloak_r = make_pbr_image("AK2_CloakRgh", 512, (0.90, 0.90, 0.90),    (0.10, 0.10, 0.10),    seed=23, scale=8.0, wool=True)
img_cloak_b = make_pbr_image("AK2_CloakBmp", 512, (0.50, 0.50, 0.50),    (0.55, 0.55, 0.55),    seed=29, scale=12.0, wool=True)

img_cowl_c  = make_pbr_image("AK2_CowlCol",  512, (0.075, 0.088, 0.108), (0.045, 0.050, 0.055), seed=31, scale=8.0, wool=True)
img_lthr_c  = make_pbr_image("AK2_LthrCol",  512, (0.120, 0.088, 0.066), (0.055, 0.042, 0.032), seed=37, scale=10.0, leather=True)
img_lthr_r  = make_pbr_image("AK2_LthrRgh",  512, (0.72, 0.72, 0.72),    (0.18, 0.18, 0.18),    seed=41, scale=10.0, leather=True)
img_brnz_c  = make_pbr_image("AK2_BrnzCol",  256, (0.540, 0.415, 0.235), (0.11, 0.09, 0.06),    seed=43, scale=10.0, hammered=True)
img_brnz_r  = make_pbr_image("AK2_BrnzRgh",  256, (0.38, 0.38, 0.38),    (0.20, 0.20, 0.20),    seed=47, scale=12.0, hammered=True)

MAT_STEEL   = make_mat("AK2_BlueBlackSteel", img_steel_c, img_steel_r, img_steel_b, metallic=0.86, bump_strength=0.12, spec=0.45)
MAT_TRIM    = make_mat("AK2_MutedSteelTrim", img_trim_c,  img_trim_r,  img_steel_b, metallic=0.90, bump_strength=0.10, spec=0.48)
MAT_CLOAK   = make_mat("AK2_HeavyWoolCloak", img_cloak_c, img_cloak_r, img_cloak_b, metallic=0.02, bump_strength=0.18, spec=0.20)
MAT_CLOTH   = make_mat("AK2_QuiltedGambeson",img_cowl_c,  img_cloak_r, img_cloak_b, metallic=0.03, bump_strength=0.16, spec=0.22)
MAT_LEATHER = make_mat("AK2_WornLeather",    img_lthr_c,  img_lthr_r,  img_steel_b, metallic=0.04, bump_strength=0.14, spec=0.28)
MAT_BRONZE  = make_mat("AK2_AgedBronze",     img_brnz_c,  img_brnz_r,  img_steel_b, metallic=0.88, bump_strength=0.10, spec=0.45)

MAT_VISOR = bpy.data.materials.new("AK2_VisorShadow")
MAT_VISOR.use_nodes = True
vbsdf = MAT_VISOR.node_tree.nodes.get("Principled BSDF")
vbsdf.inputs["Base Color"].default_value = (0.012, 0.015, 0.022, 1.0)
vbsdf.inputs["Metallic"].default_value = 0.05
vbsdf.inputs["Roughness"].default_value = 0.65

created_objs = []

def box_project_uvs(obj, scale=1.5):
    mesh = obj.data
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active.data
    for poly in mesh.polygons:
        n = poly.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in poly.loop_indices:
            v = mesh.vertices[mesh.loops[li].vertex_index].co
            if az >= ax and az >= ay:
                uv_layer[li].uv = (v.x * scale + 0.5, v.y * scale + 0.5)
            elif ax >= ay:
                uv_layer[li].uv = (v.y * scale + 0.5, v.z * scale * 0.65 + 0.1)
            else:
                uv_layer[li].uv = (v.x * scale + 0.5, v.z * scale * 0.65 + 0.1)

def finalize(obj, name, mat, smooth=True, auto_uv=True, subsurf=0):
    obj.name = name
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    if subsurf > 0:
        bpy.context.view_layer.objects.active = obj
        m = obj.modifiers.new("Subsurf", 'SUBSURF')
        m.levels = subsurf
        m.render_levels = subsurf
        bpy.ops.object.modifier_apply(modifier=m.name)
    if smooth:
        for p in obj.data.polygons:
            p.use_smooth = True
    if auto_uv:
        box_project_uvs(obj)
    created_objs.append(obj)
    return obj

def loft_rings(name, rings, mat, cap_bottom=True, cap_top=True, smooth=True, bevel_width=0.0, subsurf=0):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    bm = bmesh.new()
    v_rings = [[bm.verts.new(pt) for pt in ring] for ring in rings]
    n = len(v_rings[0])
    for r in range(len(v_rings) - 1):
        for i in range(n):
            inext = (i + 1) % n
            bm.faces.new((v_rings[r][i], v_rings[r][inext], v_rings[r + 1][inext], v_rings[r + 1][i]))
    if cap_bottom:
        bm.faces.new(list(reversed(v_rings[0])))
    if cap_top:
        bm.faces.new(v_rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    if bevel_width > 0:
        bpy.context.view_layer.objects.active = obj
        m = obj.modifiers.new("Bevel", 'BEVEL')
        m.width = bevel_width
        m.segments = 2
        m.angle_limit = math.radians(30)
        bpy.ops.object.modifier_apply(modifier=m.name)
    return finalize(obj, name, mat, smooth=smooth, subsurf=subsurf)

def ellipse_ring(cx, cy, cz, rx, ry, segs=28, front_pinch=0.0, back_flat=0.0, v_dip=0.0, y_tilt=0.0, chest_sculpt=0.0):
    pts = []
    for i in range(segs):
        a = (i / float(segs)) * math.tau
        sx = math.sin(a)
        sy = -math.cos(a)  # -Y is front
        x = cx + sx * rx
        y = cy + sy * ry
        z = cz
        if sy < 0:
            fa = max(0.0, -sy) ** 2.1
            y -= front_pinch * fa
            z -= v_dip * fa
            if chest_sculpt != 0.0:
                pec = math.sin(abs(sx) * math.pi) * max(0.0, -sy)
                y -= chest_sculpt * pec
        else:
            ba = max(0.0, sy) ** 1.6
            y -= back_flat * ba
        z += sy * y_tilt
        pts.append((x, y, z))
    return pts

def loft_shell(name, grid, mat, thickness=0.014, bevel_width=0.003, smooth=True, subsurf=1):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    bm = bmesh.new()
    vgrid = [[bm.verts.new(pt) for pt in row] for row in grid]
    rows = len(vgrid)
    cols = len(vgrid[0])
    for r in range(rows - 1):
        for c in range(cols - 1):
            bm.faces.new((vgrid[r][c], vgrid[r][c + 1], vgrid[r + 1][c + 1], vgrid[r + 1][c]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    uv_layer = mesh.uv_layers.new(name="UVMap").data
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            vi = mesh.loops[li].vertex_index
            r = vi // cols
            c = vi % cols
            uv_layer[li].uv = (c / float(max(1, cols - 1)), r / float(max(1, rows - 1)))

    bpy.context.view_layer.objects.active = obj
    sol = obj.modifiers.new("Solidify", 'SOLIDIFY')
    sol.thickness = thickness
    sol.offset = 0.0
    sol.use_even_offset = True
    bpy.ops.object.modifier_apply(modifier=sol.name)

    if bevel_width > 0:
        bev = obj.modifiers.new("Bevel", 'BEVEL')
        bev.width = bevel_width
        bev.segments = 2
        bev.angle_limit = math.radians(40)
        bpy.ops.object.modifier_apply(modifier=bev.name)

    return finalize(obj, name, mat, smooth=smooth, auto_uv=False, subsurf=subsurf)

def make_segment(name, p0, p1, r0, r1, segs=20, mat=MAT_CLOTH, rx_scale=1.0, ry_scale=1.0, front_pinch=0.0, subsurf=0):
    v0 = Vector(p0)
    v1 = Vector(p1)
    axis = (v1 - v0).normalized()
    up = Vector((0, 0, 1)) if abs(axis.z) < 0.92 else Vector((1, 0, 0))
    side = axis.cross(up).normalized()
    fwd = side.cross(axis).normalized()
    if fwd.y > 0.25:
        fwd = -fwd
        side = -side
    rings = []
    steps = 6
    for s in range(steps):
        t = s / float(steps - 1)
        center = v0.lerp(v1, t)
        rad = r0 + (r1 - r0) * t
        ring = []
        for i in range(segs):
            a = (i / float(segs)) * math.tau
            px = math.sin(a) * rad * rx_scale
            py = -math.cos(a) * rad * ry_scale
            if py < 0:
                py -= front_pinch * (max(0.0, -math.cos(a)) ** 2.2)
            ring.append(center + side * px + fwd * py)
        rings.append(ring)
    return loft_rings(name, rings, mat, smooth=True, subsurf=subsurf)

def make_rivet(name, loc, radius=0.013, mat=MAT_TRIM):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=radius, location=loc)
    return finalize(bpy.context.active_object, name, mat, auto_uv=False)

# =========================================================================
# REALISTIC HEROIC KNIGHT (~1.96 m tall, balanced 8-head proportions)
# Feet flat and flush at Z = 0.0, facing -Y in Blender
# =========================================================================

# 1. CONTINUOUS DARK QUILTED UNDERSUIT (seals neck, shoulders, torso, pelvis, armpits — ZERO gaps!)
loft_rings("Undersuit_Torso", [
    ellipse_ring(0, 0.00, 0.94, 0.168, 0.122, segs=24),
    ellipse_ring(0, 0.00, 1.08, 0.158, 0.118, segs=24),
    ellipse_ring(0, 0.00, 1.24, 0.162, 0.120, segs=24),
    ellipse_ring(0, 0.00, 1.40, 0.194, 0.132, segs=24),
    ellipse_ring(0, 0.00, 1.54, 0.198, 0.128, segs=24),
    ellipse_ring(0, 0.00, 1.62, 0.128, 0.104, segs=24),
], MAT_CLOTH, subsurf=1)

loft_rings("Undersuit_Neck", [
    ellipse_ring(0, 0.00, 1.56, 0.095, 0.088, segs=20),
    ellipse_ring(0, -0.008, 1.72, 0.072, 0.074, segs=20),
], MAT_CLOTH)

# Concealed inner head shadow volume (prevents any light leak inside visor!)
bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12, radius=0.096, location=(0, -0.005, 1.78))
h_in = bpy.context.active_object
h_in.scale = (0.90, 1.06, 1.15)
bpy.ops.object.transform_apply(scale=True)
finalize(h_in, "Inner_HeadShadow", MAT_VISOR, auto_uv=False)

# 2. ENCLOSED GOTHIC CRESTED HELMET (distinctive silhouette, concealed face, thick visor brow!)
loft_rings("Armor_Helm_Shell", [
    ellipse_ring(0,  0.002, 1.64, 0.108, 0.122, segs=28, front_pinch=0.030, y_tilt=-0.012),  # base / bevor
    ellipse_ring(0, -0.010, 1.70, 0.114, 0.138, segs=28, front_pinch=0.044, y_tilt=-0.010),  # pointed chin
    ellipse_ring(0, -0.012, 1.76, 0.118, 0.144, segs=28, front_pinch=0.042),                 # cheekbones
    ellipse_ring(0, -0.006, 1.81, 0.118, 0.145, segs=28, front_pinch=0.034),                 # visor recess line
    ellipse_ring(0,  0.004, 1.86, 0.114, 0.142, segs=28, front_pinch=0.022),                 # brow ridge
    ellipse_ring(0,  0.014, 1.915, 0.096, 0.124, segs=28, front_pinch=0.012),                # upper skull
    ellipse_ring(0,  0.022, 1.958, 0.056, 0.082, segs=28, front_pinch=0.006),                # crown
], MAT_STEEL, bevel_width=0.002, subsurf=1)

# Recessed dark horizontal eye-slit visor (keeps face fully concealed!)
loft_rings("Armor_Helm_VisorSlit", [
    ellipse_ring(0, -0.048, 1.788, 0.102, 0.112, segs=24, front_pinch=0.038),
    ellipse_ring(0, -0.046, 1.808, 0.104, 0.114, segs=24, front_pinch=0.040),
], MAT_VISOR)

# Prominent beveled visor brow band
loft_rings("Armor_Helm_Brow", [
    ellipse_ring(0, -0.006, 1.810, 0.122, 0.148, segs=28, front_pinch=0.042),
    ellipse_ring(0, -0.004, 1.828, 0.122, 0.148, segs=28, front_pinch=0.040),
], MAT_TRIM, bevel_width=0.002)

# Flared protective gothic nape guard (covers rear neck seamlessly into cowl)
nape_grid = []
for r in range(4):
    v = r / 3.0
    z = 1.70 - v * 0.10
    row = []
    for c in range(9):
        u = (c / 8.0) * 2.0 - 1.0
        ang = u * 1.15
        rad = 0.118 + v * 0.036
        row.append((math.sin(ang) * rad, math.cos(ang) * rad + 0.012, z))
    nape_grid.append(row)
loft_shell("Armor_Helm_NapeGuard", nape_grid, MAT_STEEL, thickness=0.012, bevel_width=0.003, subsurf=1)

# High swept gothic dorsal crest fin (signature silhouette!)
cm = bpy.data.meshes.new("Armor_Helm_Crest_Mesh")
co = bpy.data.objects.new("Armor_Helm_Crest", cm)
scene.collection.objects.link(co)
bm = bmesh.new()
profile = [
    (-0.128, 1.828),
    (-0.095, 1.908),
    (-0.032, 1.985),
    ( 0.036, 2.035),  # crisp swept peak
    ( 0.115, 1.975),
    ( 0.158, 1.860),
    ( 0.152, 1.710),
    ( 0.068, 1.745),
    (-0.020, 1.820),
]
lv = [bm.verts.new((-0.012, py, pz)) for py, pz in profile]
rv = [bm.verts.new(( 0.012, py, pz)) for py, pz in profile]
ridge = [bm.verts.new((0.0, py, pz + 0.014)) if 1 <= i <= 5 else None for i, (py, pz) in enumerate(profile)]
for i in range(len(profile) - 1):
    if ridge[i] and ridge[i + 1]:
        bm.faces.new((lv[i], lv[i + 1], ridge[i + 1], ridge[i]))
        bm.faces.new((rv[i + 1], rv[i], ridge[i], ridge[i + 1]))
    else:
        bm.faces.new((lv[i], lv[i + 1], rv[i + 1], rv[i]))
bm.faces.new(lv)
bm.faces.new(list(reversed(rv)))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bm.to_mesh(cm)
bm.free()
finalize(co, "Armor_Helm_Crest", MAT_TRIM, smooth=False)

# 3. HEAVY DRAPED NECK COWL (soft thick wool mantle sealing helm -> pauldrons -> cloak)
for idx, (z, rx, ry, h_r) in enumerate([(1.625, 0.150, 0.145, 0.042), (1.572, 0.195, 0.168, 0.048)]):
    rlist = []
    for k in range(8):
        a = (k / 7.0) * math.tau
        dz = math.sin(a) * h_r
        rr = 0.88 + math.cos(a) * 0.12
        pts = []
        for i in range(28):
            th = (i / 28.0) * math.tau
            fold = math.sin(th * 6.0 + idx * 1.1) * 0.008
            pts.append((math.sin(th) * (rx * rr + fold), -math.cos(th) * (ry * rr + fold) + 0.006, z + dz - math.cos(th) * 0.014))
        rlist.append(pts)
    loft_rings(f"Armor_Cowl_{idx}", rlist, MAT_CLOTH, cap_bottom=False, cap_top=False, smooth=True, subsurf=1)

# Beveled gorget steel rim peeking under cowl
loft_rings("Armor_Gorget", [
    ellipse_ring(0, -0.008, 1.525, 0.175, 0.138, segs=26, front_pinch=0.032, v_dip=0.042),
    ellipse_ring(0, -0.004, 1.575, 0.146, 0.124, segs=26, front_pinch=0.020, v_dip=0.020),
], MAT_TRIM, bevel_width=0.002)

# 4. SCULPTED GOTHIC CUIRASS (pectoral contours, beveled trim, rivet bosses, thick backplate)
loft_rings("Armor_Cuirass", [
    ellipse_ring(0, -0.008, 1.24, 0.168, 0.122, segs=30, front_pinch=0.026, v_dip=0.032, back_flat=0.018),
    ellipse_ring(0, -0.016, 1.33, 0.194, 0.138, segs=30, front_pinch=0.038, v_dip=0.024, back_flat=0.020, chest_sculpt=0.010),
    ellipse_ring(0, -0.018, 1.43, 0.218, 0.150, segs=30, front_pinch=0.042, v_dip=0.012, back_flat=0.018, chest_sculpt=0.018),
    ellipse_ring(0, -0.012, 1.515, 0.212, 0.138, segs=30, front_pinch=0.026, back_flat=0.016, chest_sculpt=0.008),
    ellipse_ring(0, -0.002, 1.575, 0.178, 0.124, segs=30, front_pinch=0.012, back_flat=0.014),
], MAT_STEEL, bevel_width=0.003, subsurf=1)

# Subtle sculpted collar border trim & two signature chest rivets
loft_rings("Armor_Cuirass_Trim", [
    ellipse_ring(0, -0.016, 1.495, 0.216, 0.142, segs=28, front_pinch=0.032, v_dip=0.050),
    ellipse_ring(0, -0.014, 1.518, 0.212, 0.138, segs=28, front_pinch=0.028, v_dip=0.044),
], MAT_TRIM, bevel_width=0.002)
make_rivet("Armor_ChestRivet_L", (-0.088, -0.175, 1.435), radius=0.013, mat=MAT_TRIM)
make_rivet("Armor_ChestRivet_R", ( 0.088, -0.175, 1.435), radius=0.013, mat=MAT_TRIM)

# 5. FIVE OVERLAPPING V-CHEVRON WAIST FAULDS (beveled edges, seated seamlessly into cuirass & belt)
fauld_data = [
    (1.225, 0.176, 0.126, 0.048, 0.036, MAT_STEEL),
    (1.175, 0.174, 0.125, 0.046, 0.034, MAT_TRIM),
    (1.125, 0.176, 0.126, 0.046, 0.032, MAT_STEEL),
    (1.075, 0.180, 0.129, 0.046, 0.030, MAT_TRIM),
    (1.028, 0.184, 0.132, 0.044, 0.026, MAT_STEEL),
]
for idx, (z, rx, ry, h, dip, mat) in enumerate(fauld_data):
    loft_rings(f"Armor_Fauld_{idx}", [
        ellipse_ring(0, -0.006, z - h * 0.52, rx + 0.005, ry + 0.004, segs=28, front_pinch=0.022, v_dip=dip),
        ellipse_ring(0, -0.008, z + h * 0.52, rx - 0.003, ry - 0.003, segs=28, front_pinch=0.020, v_dip=dip * 0.85),
    ], mat, bevel_width=0.002)

# 6. WORN LEATHER BELT, AGED BRONZE MEDALLION BUCKLE, PLEATED TABARD & CURVED TASSETS
loft_rings("Armor_Belt", [
    ellipse_ring(0, -0.005, 0.992, 0.194, 0.142, segs=28, front_pinch=0.016, v_dip=0.022),
    ellipse_ring(0, -0.005, 1.036, 0.194, 0.142, segs=28, front_pinch=0.016, v_dip=0.022),
], MAT_LEATHER, bevel_width=0.003)

bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=0.038, location=(0, -0.155, 0.992))
bkl = bpy.context.active_object
bkl.scale = (1.05, 0.42, 1.05)
bpy.ops.object.transform_apply(scale=True)
finalize(bkl, "Armor_Belt_Buckle", MAT_BRONZE, auto_uv=False)

for side, sgn in (("L", -1.0), ("R", 1.0)):
    # Split front pleated wool tabard (hangs cleanly between tassets, zero leg clipping)
    t_grid = []
    for r in range(8):
        v = r / 7.0
        z = 0.975 - v * 0.435
        w_in = 0.012 + v * 0.020
        w_out = 0.095 + v * 0.038
        y_b = -0.136 - v * 0.020
        row = []
        for c in range(6):
            u = c / 5.0
            x = sgn * (w_in + u * (w_out - w_in))
            fold = math.sin(u * math.pi * 2.0) * (0.006 + v * 0.012)
            wrap = (u ** 1.7) * 0.048
            row.append((x, y_b + wrap + fold, z))
        t_grid.append(row)
    loft_shell(f"Armor_Tabard_{side}", t_grid, MAT_CLOTH, thickness=0.012, bevel_width=0.002, subsurf=1)

    # 3 curved beveled hip tasset lames hugging the upper thigh
    for li in range(3):
        zt = 0.985 - li * 0.096
        grid = []
        for r in range(3):
            v = r / 2.0
            z = zt - v * 0.092
            row = []
            for c in range(6):
                u = c / 5.0
                ang = 0.48 + u * 1.12
                rx = 0.194 + li * 0.006 + v * 0.010
                ry = 0.146 + li * 0.005 + v * 0.008
                row.append((sgn * math.sin(ang) * rx, -math.cos(ang) * ry, z))
            grid.append(row)
        loft_shell(f"Armor_Tasset_{side}_{li}", grid, MAT_STEEL if li % 2 == 0 else MAT_TRIM, thickness=0.012, bevel_width=0.003, subsurf=1)

# 7. MULTI-LAME LAYERED PAULDRONS, CONTINUOUS ARMS & CLOSED GAUNTLETS
for side, sgn in (("L", -1.0), ("R", 1.0)):
    # Seamless joint centers in realistic neutral A-pose
    p_shldr = (sgn * 0.21, 0.00, 1.48)
    p_elbow = (sgn * 0.36, 0.015, 1.17)
    p_wrist = (sgn * 0.46, -0.025, 0.89)
    p_hand  = (sgn * 0.48, -0.032, 0.80)

    # Sealed shoulder ball undersuit (eliminates armpit gap completely!)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=14, radius=0.098, location=(sgn * 0.22, 0.00, 1.47))
    finalize(bpy.context.active_object, f"Undersuit_Shoulder_{side}", MAT_CLOTH, auto_uv=False)

    # 4 sweeping overlapping curved pauldron lames with beveled thickness!
    lame_specs = [
        (0.185, 1.545, 0.156, 0.105, 0.56, MAT_STEEL),
        (0.245, 1.470, 0.142, 0.082, 0.64, MAT_TRIM),
        (0.295, 1.398, 0.130, 0.075, 0.72, MAT_STEEL),
        (0.335, 1.332, 0.118, 0.068, 0.78, MAT_TRIM),
    ]
    for idx, (ox, oz, depth, h, tilt, mat) in enumerate(lame_specs):
        grid = []
        for r in range(5):
            v = r / 4.0
            row = []
            for c in range(8):
                u = (c / 7.0) * 2.0 - 1.0
                ang = u * 1.28
                arch = math.cos(u * math.pi * 0.46)
                dome = math.sin(v * math.pi * 0.82) * 0.044 if idx == 0 else math.sin(v * math.pi) * 0.014
                x = sgn * (ox + math.sin(tilt) * v * h * 1.20 + arch * (0.042 + dome))
                y = math.sin(ang) * depth * (0.95 - v * 0.05)
                z = oz + (0.5 - v) * h - (1.0 - arch) * 0.022 + (1.0 - v) * (0.020 if idx == 0 else 0.0)
                row.append((x, y, z))
            grid.append(row)
        loft_shell(f"Armor_Pauldron_{side}_{idx}", grid, mat, thickness=0.013, bevel_width=0.003, subsurf=1)

    # Full continuous undersuit arm (shoulder -> elbow -> wrist, zero gaps!)
    make_segment(f"Undersuit_UpperArm_{side}", p_shldr, p_elbow, 0.074, 0.060, mat=MAT_CLOTH)
    make_segment(f"Undersuit_Forearm_{side}", p_elbow, p_wrist, 0.060, 0.046, mat=MAT_CLOTH)

    # Sculpted rerebrace (upper arm plate)
    make_segment(
        f"Armor_Rerebrace_{side}",
        (sgn * 0.25, 0.005, 1.39),
        (sgn * 0.34, 0.013, 1.21),
        0.076, 0.066, mat=MAT_STEEL, front_pinch=0.008, subsurf=1,
    )
    # Winged pointed couter (elbow cop)
    c_grid = []
    for r in range(4):
        v = r / 3.0
        row = []
        for c in range(6):
            u = (c / 5.0) * 2.0 - 1.0
            wing = (1.0 - abs(u)) * 0.030
            row.append((p_elbow[0] + sgn * (0.038 + wing), p_elbow[1] + u * 0.064, p_elbow[2] + (0.5 - v) * 0.088))
        c_grid.append(row)
    loft_shell(f"Armor_Couter_{side}", c_grid, MAT_TRIM, thickness=0.012, bevel_width=0.003, subsurf=1)

    # Fluted tapered vambrace & flared wrist cuff
    make_segment(f"Armor_Vambrace_{side}", (sgn * 0.375, 0.010, 1.14), (sgn * 0.45, -0.020, 0.92), 0.068, 0.050, mat=MAT_STEEL, front_pinch=0.010, subsurf=1)
    make_segment(f"Armor_WristCuff_{side}", (sgn * 0.442, -0.016, 0.945), p_wrist, 0.055, 0.062, mat=MAT_TRIM, subsurf=1)

    # Closed articulated gauntlet (palm + curled mitered finger shell + seated thumb — zero floating bits!)
    make_segment(f"Armor_GauntletPalm_{side}", p_wrist, p_hand, 0.050, 0.045, rx_scale=0.72, ry_scale=1.08, mat=MAT_STEEL, subsurf=1)
    make_segment(
        f"Armor_GauntletKnuckles_{side}",
        (p_hand[0] - sgn * 0.002, p_hand[1] - 0.004, p_hand[2] + 0.018),
        (p_hand[0] - sgn * 0.024, p_hand[1] - 0.008, p_hand[2] - 0.052),
        0.042, 0.032, rx_scale=0.68, ry_scale=1.10, mat=MAT_TRIM, subsurf=1,
    )
    make_segment(
        f"Armor_GauntletThumb_{side}",
        (p_hand[0] - sgn * 0.016, p_hand[1] - 0.032, p_hand[2] + 0.028),
        (p_hand[0] - sgn * 0.034, p_hand[1] - 0.052, p_hand[2] - 0.018),
        0.016, 0.012, segs=10, mat=MAT_TRIM,
    )

# 8. SCULPTED LEGS, WINGED POLEYNS, FLUTED GREAVES & GROUNDED GOTHIC SABATONS (flush at Z = 0.0!)
for side, sgn in (("L", -1.0), ("R", 1.0)):
    lx = sgn * 0.128
    # Continuous undersuit thigh & calf (seals hips, knees, ankles!)
    make_segment(f"Undersuit_Thigh_{side}", (lx, 0.00, 0.98), (lx, -0.01, 0.52), 0.106, 0.078, mat=MAT_CLOTH)
    make_segment(f"Undersuit_Calf_{side}",  (lx, -0.01, 0.52), (lx, 0.00, 0.09), 0.078, 0.056, mat=MAT_CLOTH)

    # Cuisse thigh plate
    make_segment(f"Armor_Cuisse_{side}", (lx, -0.010, 0.89), (lx, -0.014, 0.58), 0.098, 0.080, rx_scale=0.92, ry_scale=0.98, mat=MAT_STEEL, front_pinch=0.016, subsurf=1)

    # Winged diamond poleyn (knee cop)
    p_grid = []
    for r in range(5):
        v = r / 4.0
        row = []
        for c in range(7):
            u = (c / 6.0) * 2.0 - 1.0
            ang = u * 1.48
            keel = max(0.0, 1.0 - abs(u) * 1.4) * (1.0 - abs(v - 0.5) * 1.5) * 0.038
            wing = 0.022 if abs(u) > 0.72 and 0.22 < v < 0.78 else 0.0
            row.append((lx + math.sin(ang) * (0.082 + wing), -0.012 - math.cos(ang) * 0.078 - keel, 0.585 - v * 0.122))
        p_grid.append(row)
    loft_shell(f"Armor_Poleyn_{side}", p_grid, MAT_TRIM, thickness=0.012, bevel_width=0.003, subsurf=1)

    # Anatomical fluted greave
    loft_rings(f"Armor_Greave_{side}", [
        ellipse_ring(lx,  0.000, 0.105, 0.062, 0.066, segs=22, front_pinch=0.016),
        ellipse_ring(lx, -0.003, 0.240, 0.072, 0.078, segs=22, front_pinch=0.020),
        ellipse_ring(lx, -0.005, 0.395, 0.086, 0.090, segs=22, front_pinch=0.024),
        ellipse_ring(lx, -0.006, 0.495, 0.082, 0.086, segs=22, front_pinch=0.020),
    ], MAT_STEEL, bevel_width=0.002, subsurf=1)

    # Grounded pointed gothic sabaton (flat sole strictly flush at Z = 0.0!)
    sab_rings = [
        [(lx - 0.052,  0.080, 0.000), (lx + 0.052,  0.080, 0.000), (lx + 0.048,  0.080, 0.118), (lx,  0.082, 0.130), (lx - 0.048,  0.080, 0.118)],
        [(lx - 0.064, -0.026, 0.000), (lx + 0.064, -0.026, 0.000), (lx + 0.058, -0.026, 0.106), (lx, -0.024, 0.122), (lx - 0.058, -0.026, 0.106)],
        [(lx - 0.060, -0.126, 0.000), (lx + 0.060, -0.126, 0.000), (lx + 0.052, -0.126, 0.068), (lx, -0.128, 0.082), (lx - 0.052, -0.126, 0.068)],
        [(lx - 0.040, -0.212, 0.000), (lx + 0.040, -0.212, 0.000), (lx + 0.032, -0.212, 0.038), (lx, -0.216, 0.048), (lx - 0.032, -0.212, 0.038)],
        [(lx - 0.012, -0.258, 0.000), (lx + 0.012, -0.258, 0.000), (lx + 0.009, -0.254, 0.018), (lx, -0.260, 0.022), (lx - 0.009, -0.254, 0.018)],
    ]
    loft_rings(f"Armor_Sabaton_{side}", sab_rings, MAT_STEEL, bevel_width=0.004, subsurf=1)
    loft_rings(f"Armor_SabatonTrim_{side}", [
        [(lx - 0.054, -0.130, 0.002), (lx + 0.054, -0.130, 0.002), (lx + 0.046, -0.130, 0.066), (lx, -0.132, 0.080), (lx - 0.046, -0.130, 0.066)],
        [(lx - 0.036, -0.216, 0.002), (lx + 0.036, -0.216, 0.002), (lx + 0.028, -0.216, 0.036), (lx, -0.220, 0.046), (lx - 0.028, -0.216, 0.036)],
    ], MAT_TRIM, bevel_width=0.002)

# 9. HEAVY NATURAL PLEATED CLOAK (drapes cleanly from shoulders, stops at Z = 0.09 clear of feet!)
cloak_grid = []
cols, rows = 26, 22
for r in range(rows):
    v = r / float(rows - 1)
    z = 1.56 - v * 1.47  # hem stops cleanly at Z = 0.09 (clear of feet & ground!)
    width = 0.44 + v * 0.72
    # Generous rearward clearance behind cuirass, belt, and calves
    base_y = 0.175 + v * 0.255 + math.sin(v * math.pi) * 0.038
    row = []
    for c in range(cols):
        u = (c / float(cols - 1)) * 2.0 - 1.0
        x = u * width * 0.5
        # Heavy natural wool gravity folds (asymmetric & organic!)
        fold = (
            math.sin(u * math.pi * 3.5 + 0.35) * (0.012 + v * 0.058)
            + math.cos(u * math.pi * 5.5 - 0.20) * (0.004 + v * 0.020)
        )
        wrap = (u * u) * (0.050 * (1.0 - v) + 0.012)
        hem_wave = (math.sin(u * math.pi * 3.5 + 0.35) * 0.022 + (u * u) * 0.018) * (v ** 3)
        row.append((x, base_y - wrap + fold, z + hem_wave))
    cloak_grid.append(row)
loft_shell("Cloak_HeavyWool", cloak_grid, MAT_CLOAK, thickness=0.016, bevel_width=0.003, smooth=True, subsurf=1)

# Save clean editable .blend file (originals untouched!)
bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)
print(f"SAVED_BLEND: {BLEND_OUT} ({len(created_objs)} clean parts)")

# =========================================================================
# STUDIO RENDERING (Front, Side, Back, Three-Quarter) + ARENA LIGHTING
# =========================================================================
scene.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items.keys() else 'BLENDER_EEVEE'
scene.render.image_settings.file_format = 'PNG'
scene.render.resolution_x = 1024
scene.render.resolution_y = 1024
scene.view_settings.view_transform = 'AgX' if 'AgX' in [i.identifier for i in scene.view_settings.bl_rna.properties['view_transform'].enum_items] else 'Filmic'

# Temporary floor plane (excluded from saved .blend above!)
bpy.ops.mesh.primitive_plane_add(size=18.0, location=(0, 0, 0.0))
floor = bpy.context.active_object
floor.name = "TempRenderFloor"
fmat = bpy.data.materials.new("TempStudioFloor")
fmat.use_nodes = True
fbsdf = fmat.node_tree.nodes.get("Principled BSDF")
fbsdf.inputs["Base Color"].default_value = (0.42, 0.44, 0.47, 1.0)
fbsdf.inputs["Roughness"].default_value = 0.85
floor.data.materials.append(fmat)

world = bpy.data.worlds.new("StudioWorld")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes.get("Background")
bg.inputs["Color"].default_value = (0.50, 0.53, 0.58, 1.0)
bg.inputs["Strength"].default_value = 0.85

def add_light(name, ltype, energy, color, loc, rot, size=2.0):
    ld = bpy.data.lights.new(name=name, type=ltype)
    ld.energy = energy
    ld.color = color
    if ltype == 'AREA':
        ld.size = size
    lo = bpy.data.objects.new(name=name, object_data=ld)
    scene.collection.objects.link(lo)
    lo.location = loc
    lo.rotation_euler = rot
    return lo

l_key  = add_light("StudioKey",  'AREA', 260.0, (1.0, 0.98, 0.95), (-3.2, -3.6, 3.2), (0.85, 0.0, -0.72), size=2.4)
l_fill = add_light("StudioFill", 'AREA', 110.0, (0.88, 0.93, 1.0), (3.4, -2.6, 2.0),  (1.05, 0.0,  0.90), size=3.2)
l_rim  = add_light("StudioRim",  'AREA', 180.0, (0.94, 0.97, 1.0), (1.8,  3.8, 2.8),  (0.92, 0.0,  2.72), size=2.0)

cam_data = bpy.data.cameras.new("Cam")
cam_obj = bpy.data.objects.new("Cam", cam_data)
scene.collection.objects.link(cam_obj)
scene.camera = cam_obj
cam_data.lens = 55

def render_view(filename, loc, target=(0.0, 0.0, 1.02)):
    cam_obj.location = Vector(loc)
    direction = Vector(target) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.join(RENDER_DIR, filename)
    bpy.ops.render.render(write_still=True)
    print(f"RENDERED: {scene.render.filepath}")

render_view("front.png",         (0.0, -4.1, 1.08))
render_view("side.png",          (4.1,  0.0, 1.08))
render_view("back.png",          (0.0,  4.1, 1.08))
render_view("three_quarter.png", (-2.6, -3.1, 1.32))

# Switch to Frostspire Pass ARENA LIGHTING (cold daylight + warm amber rim + pale blue ice ground!)
scene.render.resolution_x = 1280
scene.render.resolution_y = 720
bpy.data.objects.remove(l_key, do_unlink=True)
bpy.data.objects.remove(l_fill, do_unlink=True)
bpy.data.objects.remove(l_rim, do_unlink=True)

bg.inputs["Color"].default_value = (0.64, 0.76, 0.88, 1.0)
bg.inputs["Strength"].default_value = 1.05
fbsdf.inputs["Base Color"].default_value = (0.56, 0.71, 0.83, 1.0)
fbsdf.inputs["Roughness"].default_value = 0.28
fbsdf.inputs["Metallic"].default_value = 0.06

add_light("ArenaColdSun", 'SUN', 3.6, (0.90, 0.95, 1.0), (-5, -5, 6), (0.85, 0.0, -0.60))
add_light("ArenaWarmRim", 'SUN', 1.9, (1.0, 0.82, 0.62), (4, 5, 4), (0.95, 0.0, 2.50))
add_light("ArenaIceBounce", 'AREA', 90.0, (0.68, 0.86, 1.0), (0, -2.5, 0.6), (1.85, 0.0, 0.0), size=4.0)

cam_data.lens = 50
render_view("arena_lighting.png", (-3.4, -5.6, 1.55), target=(0.0, 0.0, 1.00))

