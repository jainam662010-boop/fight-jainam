import bpy
import bmesh
import math
import os
import random
from mathutils import Vector, Euler, Matrix

BLEND_OUT = os.path.abspath(r"blender/player_1_rebuilt.blend")
GLB_OUT = os.path.abspath(r"public/assets/models/characters/player_1_rebuilt.glb")
RENDER_DIR = os.path.abspath(r".verify/player1-rebuilt")
os.makedirs(RENDER_DIR, exist_ok=True)
os.makedirs(os.path.dirname(BLEND_OUT), exist_ok=True)
os.makedirs(os.path.dirname(GLB_OUT), exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# =========================================================================
# PROCEDURAL IMAGE TEXTURES (packed into .blend & embedded in .glb)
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
        freq *= 2.03
        amp *= 0.5
    return val / max(norm, 1e-6)

def make_noise_image(name, size, base_rgb, var_rgb, seed, scale=12.0, scratch=False, vertical_weave=False):
    img = bpy.data.images.new(name, width=size, height=size, alpha=False)
    pixels = [0.0] * (size * size * 4)
    for y in range(size):
        v = y / float(size)
        for x in range(size):
            u = x / float(size)
            n = _fbm(u * scale, v * scale, seed, octaves=4)
            if scratch:
                s = _fbm(u * scale * 0.45, v * scale * 4.5, seed + 17, octaves=2)
                s2 = _fbm(u * scale * 3.8, v * scale * 0.55, seed + 31, octaves=2)
                edge_wear = max(0.0, s - 0.60) * 1.4 + max(0.0, s2 - 0.63) * 1.1
                n = min(1.0, n + edge_wear)
            if vertical_weave:
                weave = 0.5 + 0.5 * math.sin(u * math.pi * 120.0) * 0.15
                fold_shade = _fbm(u * 5.5, v * 2.2, seed + 9, octaves=4)
                n = 0.45 * n + 0.10 * weave + 0.45 * fold_shade
            idx = (y * size + x) * 4
            pixels[idx + 0] = max(0.0, min(1.0, base_rgb[0] + (n - 0.5) * var_rgb[0]))
            pixels[idx + 1] = max(0.0, min(1.0, base_rgb[1] + (n - 0.5) * var_rgb[1]))
            pixels[idx + 2] = max(0.0, min(1.0, base_rgb[2] + (n - 0.5) * var_rgb[2]))
            pixels[idx + 3] = 1.0
    img.pixels.foreach_set(pixels)
    img.pack()
    return img

def make_textured_mat(name, base_img, rough_img, metallic=0.85, base_rough=0.35, coat=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tex_base = nt.nodes.new("ShaderNodeTexImage")
    tex_base.image = base_img
    nt.links.new(tex_base.outputs["Color"], bsdf.inputs["Base Color"])

    if rough_img is not None:
        tex_r = nt.nodes.new("ShaderNodeTexImage")
        tex_r.image = rough_img
        tex_r.image.colorspace_settings.name = 'Non-Color'
        nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])
    else:
        bsdf.inputs["Roughness"].default_value = base_rough

    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
    return mat

def make_solid_mat(name, rgba, metal=0.0, rough=0.6):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Metallic"].default_value = metal
    bsdf.inputs["Roughness"].default_value = rough
    return mat

# Darkened forged gothic steel (matches dark knight reference!)
img_steel_col = make_noise_image("P1_SteelAlbedo", 256, (0.095, 0.118, 0.145), (0.09, 0.10, 0.11), seed=3, scale=10.0, scratch=True)
img_steel_rgh = make_noise_image("P1_SteelRough",  256, (0.31, 0.31, 0.31),    (0.28, 0.28, 0.28), seed=7, scale=12.0, scratch=True)
img_trim_col  = make_noise_image("P1_TrimAlbedo",  256, (0.195, 0.228, 0.270), (0.10, 0.10, 0.11), seed=11, scale=12.0, scratch=True)
img_trim_rgh  = make_noise_image("P1_TrimRough",   256, (0.24, 0.24, 0.24),    (0.20, 0.20, 0.20), seed=13, scale=14.0, scratch=True)
img_cloak_col = make_noise_image("P1_CloakAlbedo", 256, (0.070, 0.230, 0.390), (0.07, 0.15, 0.21), seed=19, scale=7.0, vertical_weave=True)
img_cloak_in  = make_noise_image("P1_CloakInner",  256, (0.115, 0.365, 0.575), (0.08, 0.14, 0.19), seed=23, scale=7.0, vertical_weave=True)
img_cloak_rgh = make_noise_image("P1_CloakRough",  256, (0.86, 0.86, 0.86),    (0.14, 0.14, 0.14), seed=29, scale=9.0, vertical_weave=True)
img_blade_col = make_noise_image("P1_BladeAlbedo", 256, (0.720, 0.775, 0.840), (0.12, 0.12, 0.12), seed=37, scale=16.0, scratch=True)
img_blade_rgh = make_noise_image("P1_BladeRough",  256, (0.19, 0.19, 0.19),    (0.16, 0.16, 0.16), seed=41, scale=18.0, scratch=True)

MAT_STEEL   = make_textured_mat("P1_BlackenedSteel", img_steel_col, img_steel_rgh, metallic=0.90, coat=0.08)
MAT_TRIM    = make_textured_mat("P1_SteelTrim",      img_trim_col,  img_trim_rgh,  metallic=0.94, coat=0.10)
MAT_CLOAK   = make_textured_mat("P1_FrostBlueCloak", img_cloak_col, img_cloak_rgh, metallic=0.04)
MAT_CLOAK_I = make_textured_mat("P1_FrostBlueInner", img_cloak_in,  img_cloak_rgh, metallic=0.04)
MAT_BLADE   = make_textured_mat("P1_ForgedBlade",    img_blade_col, img_blade_rgh, metallic=0.96, coat=0.12)
MAT_BRONZE  = make_solid_mat("P1_AntiqueBronze", (0.580, 0.430, 0.210, 1.0), metal=0.90, rough=0.30)
MAT_CLOTH   = make_solid_mat("P1_Undersuit",     (0.040, 0.046, 0.056, 1.0), metal=0.06, rough=0.86)
MAT_LEATHER = make_solid_mat("P1_DarkLeather",   (0.085, 0.060, 0.046, 1.0), metal=0.06, rough=0.72)
MAT_VISOR   = make_solid_mat("P1_VisorVoid",     (0.008, 0.010, 0.014, 1.0), metal=0.05, rough=0.45)

created_objs = []

def box_project_uvs(obj):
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
                uv_layer[li].uv = (v.x * 1.4 + 0.5, v.y * 1.4 + 0.5)
            elif ax >= ay:
                uv_layer[li].uv = (v.y * 1.4 + 0.5, v.z * 0.9 + 0.1)
            else:
                uv_layer[li].uv = (v.x * 1.4 + 0.5, v.z * 0.9 + 0.1)

def finalize(obj, name, mat, smooth=True, auto_uv=True):
    obj.name = name
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    if smooth:
        for p in obj.data.polygons:
            p.use_smooth = True
    if auto_uv:
        box_project_uvs(obj)
    created_objs.append(obj)
    return obj

def loft_rings(name, rings, mat, cap_bottom=True, cap_top=True, smooth=True, bevel_width=0.0):
    """Create a sculpted watertight mesh by lofting a list of vertex rings (each ring = list of (x,y,z))."""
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
        m.angle_limit = math.radians(32)
        bpy.ops.object.modifier_apply(modifier=m.name)
    return finalize(obj, name, mat, smooth=smooth)

def ellipse_ring(cx, cy, cz, rx, ry, segs=20, front_pinch=0.0, back_flat=0.0, v_dip=0.0, y_tilt=0.0):
    """Generate an elliptical cross-section with optional gothic front keel pinch and V-dip."""
    pts = []
    for i in range(segs):
        a = (i / float(segs)) * math.tau
        sx = math.sin(a)
        sy = -math.cos(a)  # -Y is front!
        x = cx + sx * rx
        y = cy + sy * ry
        z = cz
        if sy < 0:
            front_amt = max(0.0, -sy) ** 2.2
            y -= front_pinch * front_amt
            z -= v_dip * front_amt
        else:
            back_amt = max(0.0, sy) ** 1.6
            y -= back_flat * back_amt
        z += sy * y_tilt
        pts.append((x, y, z))
    return pts

def loft_curved_shell(name, grid, mat, thickness=0.012, smooth=True, outer_mat=None):
    """Create a curved armor plate or cloth shell with thickness from a 2D vertex grid (rows x cols)."""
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

    # Planar UV from grid indices before solidify
    uv_layer = mesh.uv_layers.new(name="UVMap").data
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            vi = mesh.loops[li].vertex_index
            r = vi // cols
            c = vi % cols
            uv_layer[li].uv = (c / float(max(1, cols - 1)), r / float(max(1, rows - 1)))

    bpy.context.view_layer.objects.active = obj
    if outer_mat is not None:
        obj.data.materials.append(mat)
        obj.data.materials.append(outer_mat)
        m = obj.modifiers.new("Solidify", 'SOLIDIFY')
        m.thickness = thickness
        m.offset = 0.0
        m.material_offset = 1
        bpy.ops.object.modifier_apply(modifier=m.name)
        obj.name = name
        for p in obj.data.polygons:
            p.use_smooth = smooth
        created_objs.append(obj)
        return obj
    else:
        m = obj.modifiers.new("Solidify", 'SOLIDIFY')
        m.thickness = thickness
        m.offset = 0.0
        bpy.ops.object.modifier_apply(modifier=m.name)
        return finalize(obj, name, mat, smooth=smooth, auto_uv=False)

def make_rivet(name, loc, radius=0.014, mat=MAT_TRIM):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=radius, location=loc)
    return finalize(bpy.context.active_object, name, mat, auto_uv=False)

def make_segment_between(name, p0, p1, r0, r1, segs=16, mat=MAT_CLOTH, rx_scale=1.0, ry_scale=1.0, front_pinch=0.0):
    v0 = Vector(p0)
    v1 = Vector(p1)
    axis = (v1 - v0).normalized()
    up = Vector((0, 0, 1)) if abs(axis.z) < 0.92 else Vector((1, 0, 0))
    side = axis.cross(up).normalized()
    fwd = side.cross(axis).normalized()
    # Keep fwd pointing roughly toward -Y
    if fwd.y > 0.25:
        fwd = -fwd
        side = -side
    rings = []
    steps = 5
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
    return loft_rings(name, rings, mat, smooth=True)

# =========================================================================
# PROPORTIONS: Heroic gothic knight ~2.38 m tall (feet flush at Z = 0.0)
# Facing -Y in Blender (+Z forward in Three.js glTF Y-up)
# =========================================================================

# 1. UNDERSUIT CORE (matte dark quilted base beneath armor plates)
torso_rings = [
    ellipse_ring(0, 0.00, 1.18, 0.165, 0.125, segs=20),
    ellipse_ring(0, 0.00, 1.32, 0.152, 0.118, segs=20),
    ellipse_ring(0, 0.00, 1.50, 0.175, 0.130, segs=20),
    ellipse_ring(0, 0.00, 1.70, 0.200, 0.138, segs=20),
    ellipse_ring(0, 0.00, 1.84, 0.160, 0.120, segs=20),
]
loft_rings("Body_Torso_Base", torso_rings, MAT_CLOTH)

neck_rings = [
    ellipse_ring(0, 0.00, 1.82, 0.082, 0.080, segs=16),
    ellipse_ring(0, -0.01, 1.98, 0.072, 0.074, segs=16),
]
loft_rings("Body_Neck_Base", neck_rings, MAT_CLOTH)

pelvis_rings = [
    ellipse_ring(0, 0.00, 1.00, 0.178, 0.128, segs=20),
    ellipse_ring(0, 0.00, 1.12, 0.188, 0.136, segs=20),
    ellipse_ring(0, 0.00, 1.24, 0.176, 0.130, segs=20),
]
loft_rings("Body_Pelvis_Base", pelvis_rings, MAT_CLOTH)

# 2. GOTHIC ARMET HELMET (tapered crown + sharp dorsal crest + pointed visor)
helm_rings = [
    ellipse_ring(0, -0.015, 1.96, 0.105, 0.128, segs=22, front_pinch=0.042, y_tilt=-0.015),  # chin/jaw
    ellipse_ring(0, -0.012, 2.04, 0.122, 0.148, segs=22, front_pinch=0.048, y_tilt=-0.010),  # bevor
    ellipse_ring(0, -0.005, 2.12, 0.128, 0.155, segs=22, front_pinch=0.042),                 # visor line
    ellipse_ring(0,  0.005, 2.19, 0.126, 0.156, segs=22, front_pinch=0.028),                 # brow
    ellipse_ring(0,  0.016, 2.26, 0.104, 0.138, segs=22, front_pinch=0.014),                 # temple
    ellipse_ring(0,  0.026, 2.31, 0.056, 0.088, segs=22, front_pinch=0.006),                 # crown
]
loft_rings("Armor_Helm_Dome", helm_rings, MAT_STEEL, bevel_width=0.002)

# Recessed dark visor slit (sharp gothic wedge)
visor_rings = [
    ellipse_ring(0, -0.052, 2.095, 0.112, 0.122, segs=18, front_pinch=0.040),
    ellipse_ring(0, -0.050, 2.122, 0.114, 0.123, segs=18, front_pinch=0.042),
]
loft_rings("Armor_Helm_VisorSlit", visor_rings, MAT_VISOR)

# Prominent raised gothic brow band + steel cheek rim
brow_rings = [
    ellipse_ring(0, -0.005, 2.128, 0.133, 0.160, segs=22, front_pinch=0.048),
    ellipse_ring(0, -0.003, 2.148, 0.132, 0.160, segs=22, front_pinch=0.046),
]
loft_rings("Armor_Helm_Brow", brow_rings, MAT_TRIM)

# Swept-back shark-fin dorsal crest (signature silhouette from reference!)
crest_mesh = bpy.data.meshes.new("Armor_Helm_Crest_Mesh")
crest_obj = bpy.data.objects.new("Armor_Helm_Crest", crest_mesh)
scene.collection.objects.link(crest_obj)
bm = bmesh.new()
profile = [
    (-0.140, 2.14),  # front root above brow
    (-0.105, 2.24),
    (-0.040, 2.33),
    ( 0.028, 2.39),  # sharp tall peak matching reference!
    ( 0.115, 2.32),
    ( 0.165, 2.20),
    ( 0.162, 2.04),
    ( 0.080, 2.06),
    (-0.020, 2.14),
]
left_v = [bm.verts.new((-0.011, py, pz)) for py, pz in profile]
right_v = [bm.verts.new((0.011, py, pz)) for py, pz in profile]
# Thin sharp dorsal ridge line
top_v = []
for i, (py, pz) in enumerate(profile):
    if 1 <= i <= 5:
        top_v.append(bm.verts.new((0.0, py, pz + 0.018)))
    else:
        top_v.append(None)
n = len(profile)
for i in range(n - 1):
    if top_v[i] is not None and top_v[i + 1] is not None:
        bm.faces.new((left_v[i], left_v[i + 1], top_v[i + 1], top_v[i]))
        bm.faces.new((right_v[i + 1], right_v[i], top_v[i], top_v[i + 1]))
    else:
        bm.faces.new((left_v[i], left_v[i + 1], right_v[i + 1], right_v[i]))
bm.faces.new(left_v)
bm.faces.new(list(reversed(right_v)))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bm.to_mesh(crest_mesh)
bm.free()
finalize(crest_obj, "Armor_Helm_Crest", MAT_STEEL, smooth=False)

# 3. HEAVY DRAPED NECK SCARF / COWL (soft rounded wool wrap sealing neck + cloak edge)
for idx, (z, rx, ry, dz_scale) in enumerate([(1.915, 0.155, 0.148, 0.048), (1.855, 0.195, 0.165, 0.052)]):
    ring_list = []
    for k in range(6):
        a = (k / 5.0) * math.tau
        dz = math.sin(a) * dz_scale
        rr = 0.86 + math.cos(a) * 0.14
        pts = []
        for i in range(24):
            th = (i / 24.0) * math.tau
            fold = math.sin(th * 5.0 + idx * 1.4) * 0.008
            pts.append((math.sin(th) * (rx * rr + fold), -math.cos(th) * (ry * rr + fold) + 0.005, z + dz - math.cos(th) * 0.015))
        ring_list.append(pts)
    loft_rings(f"Armor_Scarf_{idx}", ring_list, MAT_CLOTH, cap_bottom=False, cap_top=False, smooth=True)

# Steel gorget plate peeking under scarf
gorget_rings = [
    ellipse_ring(0, -0.01, 1.80, 0.185, 0.145, segs=22, front_pinch=0.035, v_dip=0.045),
    ellipse_ring(0, -0.005, 1.855, 0.148, 0.130, segs=22, front_pinch=0.022, v_dip=0.025),
]
loft_rings("Armor_Gorget_Plate", gorget_rings, MAT_TRIM)

# 4. SCULPTED GOTHIC CUIRASS (globose breastplate + medial keel + two rivet bosses + backplate)
cuirass_rings = [
    ellipse_ring(0, -0.010, 1.44, 0.182, 0.132, segs=26, front_pinch=0.028, v_dip=0.035, back_flat=0.020),
    ellipse_ring(0, -0.018, 1.54, 0.214, 0.152, segs=26, front_pinch=0.044, v_dip=0.030, back_flat=0.022),
    ellipse_ring(0, -0.022, 1.65, 0.242, 0.166, segs=26, front_pinch=0.048, v_dip=0.016, back_flat=0.020),
    ellipse_ring(0, -0.014, 1.75, 0.236, 0.152, segs=26, front_pinch=0.032, back_flat=0.018),
    ellipse_ring(0, -0.002, 1.825, 0.195, 0.136, segs=26, front_pinch=0.015, back_flat=0.015),
]
loft_rings("Armor_Cuirass_Chest", cuirass_rings, MAT_STEEL, bevel_width=0.002)

# Subtle sculpted pectoral collar edge trim
collar_rings = [
    ellipse_ring(0, -0.018, 1.745, 0.240, 0.156, segs=24, front_pinch=0.036, v_dip=0.055),
    ellipse_ring(0, -0.016, 1.770, 0.235, 0.152, segs=24, front_pinch=0.032, v_dip=0.048),
]
loft_rings("Armor_Cuirass_Trim", collar_rings, MAT_TRIM)

# Two signature chest rivet bosses matching the reference!
make_rivet("Armor_ChestRivet_L", (-0.095, -0.194, 1.675), radius=0.016, mat=MAT_TRIM)
make_rivet("Armor_ChestRivet_R", ( 0.095, -0.194, 1.675), radius=0.016, mat=MAT_TRIM)

# 5. FIVE CURVED V-CHEVRON WAIST FAULDS (clean overlapping articulated lames!)
fauld_specs = [
    (1.42, 0.192, 0.138, 0.055, 0.042, MAT_STEEL),
    (1.36, 0.190, 0.137, 0.052, 0.040, MAT_TRIM),
    (1.30, 0.192, 0.138, 0.052, 0.038, MAT_STEEL),
    (1.24, 0.196, 0.141, 0.052, 0.036, MAT_TRIM),
    (1.18, 0.200, 0.144, 0.048, 0.032, MAT_STEEL),
]
for idx, (z, rx, ry, h, dip, mat) in enumerate(fauld_specs):
    fr = [
        ellipse_ring(0, -0.006, z - h * 0.5, rx + 0.006, ry + 0.005, segs=24, front_pinch=0.024, v_dip=dip),
        ellipse_ring(0, -0.008, z + h * 0.5, rx - 0.004, ry - 0.004, segs=24, front_pinch=0.022, v_dip=dip * 0.85),
    ]
    loft_rings(f"Armor_Fauld_{idx}", fr, mat)

# 6. BELT, ANTIQUE BRONZE MEDALLION BUCKLE, PLEATED TABARD, & ANGLED TASSETS
belt_rings = [
    ellipse_ring(0, -0.005, 1.155, 0.212, 0.156, segs=24, front_pinch=0.018, v_dip=0.028),
    ellipse_ring(0, -0.005, 1.205, 0.212, 0.156, segs=24, front_pinch=0.018, v_dip=0.028),
]
loft_rings("Armor_Belt", belt_rings, MAT_LEATHER)

bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=0.044, location=(0, -0.172, 1.152))
bkl = bpy.context.active_object
bkl.scale = (1.0, 0.42, 1.0)
bpy.ops.object.transform_apply(scale=True)
finalize(bkl, "Armor_Belt_Buckle", MAT_BRONZE, auto_uv=False)

# Front split pleated tabard/skirt (curved manifold fabric hanging smoothly)
for side, sgn in (("L", -1.0), ("R", 1.0)):
    grid = []
    for r in range(7):
        v = r / 6.0
        z = 1.12 - v * 0.50
        w_in = 0.014 + v * 0.028
        w_out = 0.105 + v * 0.045
        y_base = -0.146 - v * 0.026
        row = []
        for c in range(5):
            u = c / 4.0
            x = sgn * (w_in + u * (w_out - w_in))
            fold = math.sin(u * math.pi * 2.0) * (0.006 + v * 0.014)
            wrap = (u ** 1.7) * 0.055
            row.append((x, y_base + wrap + fold, z))
        grid.append(row)
    loft_curved_shell(f"Armor_Tabard_{side}", grid, MAT_CLOTH, thickness=0.012)

    # Curved multi-lame hip tassets hugging the thigh!
    for li in range(3):
        zt = 1.14 - li * 0.115
        grid = []
        for r in range(3):
            v = r / 2.0
            z = zt - v * 0.110
            row = []
            for c in range(5):
                u = c / 4.0  # 0 = front, 1 = outer side
                ang = 0.45 + u * 1.15
                rad_x = 0.215 + li * 0.008 + v * 0.014
                rad_y = 0.162 + li * 0.006 + v * 0.010
                x = sgn * math.sin(ang) * rad_x
                y = -math.cos(ang) * rad_y
                row.append((x, y, z))
            grid.append(row)
        loft_curved_shell(f"Armor_Tasset_{side}_{li}", grid, MAT_STEEL if li % 2 == 0 else MAT_TRIM, thickness=0.012)

# 7. MULTI-LAME ANGULAR GOTHIC PAULDRONS, ARMS, & GAUNTLETS (neutral A-pose)
for side, sgn in (("L", -1.0), ("R", 1.0)):
    # 4 overlapping curved pauldron lames sweeping naturally over the shoulder curve!
    lame_defs = [
        (0.20, 1.835, 0.165, 0.168, 0.115, 0.42, MAT_STEEL),
        (0.28, 1.755, 0.155, 0.150, 0.088, 0.56, MAT_TRIM),
        (0.34, 1.675, 0.145, 0.138, 0.080, 0.66, MAT_STEEL),
        (0.39, 1.600, 0.132, 0.126, 0.072, 0.72, MAT_TRIM),
    ]
    for idx, (ox, oz, w, depth, h, tilt, mat) in enumerate(lame_defs):
        grid = []
        for r in range(4):
            v = r / 3.0
            row = []
            for c in range(7):
                u = (c / 6.0) * 2.0 - 1.0  # -1 = front, +1 = back
                ang = u * 1.25
                arch = math.cos(u * math.pi * 0.48)
                dome = math.sin(v * math.pi * 0.75) * 0.052 if idx == 0 else math.sin(v * math.pi) * 0.018
                x = sgn * (ox + math.sin(tilt) * v * h * 1.25 + arch * (0.045 + dome))
                y = math.sin(ang) * depth * (0.94 - v * 0.05)
                z = oz + (0.5 - v) * h - (1.0 - arch) * 0.025 + (1.0 - v) * (0.020 if idx == 0 else 0.0)
                row.append((x, y, z))
            grid.append(row)
        loft_curved_shell(f"Armor_Pauldron_{side}_{idx}", grid, mat, thickness=0.013)

    # Neutral A-pose joint centers (cleanly proportioned for rigging!)
    p_shldr = (sgn * 0.29, 0.00, 1.68)
    p_elbow = (sgn * 0.47, 0.01, 1.32)
    p_wrist = (sgn * 0.59, -0.04, 0.99)
    p_hand  = (sgn * 0.62, -0.05, 0.89)

    # Undersuit upper arm
    make_segment_between(f"Body_UpperArm_{side}", p_shldr, p_elbow, 0.072, 0.060, mat=MAT_CLOTH)
    # Rerebrace upper armor plate
    make_segment_between(
        f"Armor_Rerebrace_{side}",
        (sgn * 0.34, 0.00, 1.56),
        (sgn * 0.44, 0.01, 1.36),
        0.078, 0.068, mat=MAT_STEEL, front_pinch=0.008,
    )
    # Sculpted winged couter (pointed elbow cop!)
    c_grid = []
    for r in range(4):
        v = r / 3.0
        row = []
        for c in range(5):
            u = (c / 4.0) * 2.0 - 1.0
            wing = (1.0 - abs(u)) * 0.032
            x = p_elbow[0] + sgn * (0.040 + wing)
            y = p_elbow[1] + u * 0.068
            z = p_elbow[2] + (0.5 - v) * 0.092
            row.append((x, y, z))
        c_grid.append(row)
    loft_curved_shell(f"Armor_Couter_{side}", c_grid, MAT_TRIM, thickness=0.012)

    # Tapered gothic vambrace (forearm armor)
    make_segment_between(f"Armor_Vambrace_{side}", p_elbow, p_wrist, 0.070, 0.050, mat=MAT_STEEL, front_pinch=0.010)
    # Flared cuff trim ring near wrist
    make_segment_between(
        f"Armor_WristCuff_{side}",
        (sgn * 0.565, -0.030, 1.05),
        p_wrist,
        0.057, 0.062, mat=MAT_TRIM,
    )
    # Articulated gauntlet palm + curved finger cluster + thumb
    make_segment_between(f"Armor_GauntletPalm_{side}", p_wrist, p_hand, 0.052, 0.046, rx_scale=0.72, ry_scale=1.08, mat=MAT_STEEL)
    for fi in range(4):
        fy = -0.082 + fi * 0.022
        fx = p_hand[0] - sgn * 0.004
        fz = p_hand[2] + 0.008
        make_segment_between(
            f"Armor_GauntletFinger_{side}_{fi}",
            (fx, fy, fz),
            (fx - sgn * 0.022, fy, fz - 0.054),
            0.013, 0.010, segs=8, mat=MAT_TRIM,
        )
    make_segment_between(
        f"Armor_GauntletThumb_{side}",
        (p_hand[0] - sgn * 0.018, p_hand[1] - 0.038, p_hand[2] + 0.025),
        (p_hand[0] - sgn * 0.035, p_hand[1] - 0.058, p_hand[2] - 0.024),
        0.016, 0.012, segs=8, mat=MAT_TRIM,
    )

# 8. LEGS, WINGED POLEYNS, FLUTED GREAVES & POINTED GOTHIC SABATONS (flush at Z = 0.0!)
for side, sgn in (("L", -1.0), ("R", 1.0)):
    lx = sgn * 0.145
    # Thigh undersuit & cuisse front armor
    make_segment_between(f"Body_Thigh_{side}", (lx, 0.00, 1.08), (lx, -0.01, 0.62), 0.114, 0.084, mat=MAT_CLOTH)
    make_segment_between(f"Armor_Cuisse_{side}", (lx, -0.012, 1.02), (lx, -0.016, 0.68), 0.106, 0.086, rx_scale=0.92, ry_scale=0.98, mat=MAT_STEEL, front_pinch=0.018)

    # Sharp winged diamond poleyn (knee cop)
    p_grid = []
    for r in range(5):
        v = r / 4.0
        row = []
        for c in range(7):
            u = (c / 6.0) * 2.0 - 1.0
            ang = u * 1.45
            keel = max(0.0, 1.0 - abs(u) * 1.4) * (1.0 - abs(v - 0.5) * 1.5) * 0.042
            wing = 0.022 if abs(u) > 0.72 and 0.25 < v < 0.75 else 0.0
            x = lx + math.sin(ang) * (0.088 + wing)
            y = -0.015 - math.cos(ang) * 0.084 - keel
            z = 0.68 - v * 0.135
            row.append((x, y, z))
        p_grid.append(row)
    loft_curved_shell(f"Armor_Poleyn_{side}", p_grid, MAT_TRIM, thickness=0.012)

    # Tapered anatomical fluted greave
    greave_rings = [
        ellipse_ring(lx,  0.000, 0.125, 0.068, 0.072, segs=18, front_pinch=0.018),
        ellipse_ring(lx, -0.004, 0.280, 0.078, 0.084, segs=18, front_pinch=0.022),
        ellipse_ring(lx, -0.006, 0.460, 0.092, 0.096, segs=18, front_pinch=0.026),
        ellipse_ring(lx, -0.008, 0.575, 0.088, 0.092, segs=18, front_pinch=0.022),
    ]
    loft_rings(f"Armor_Greave_{side}", greave_rings, MAT_STEEL)

    # Sleek pointed medieval sabaton boot (flat sole flush at Z = 0.0!)
    sab_rings = [
        # y = +0.075 (heel) -> y = -0.275 (sharp almond toe)
        [(lx - 0.056,  0.085, 0.000), (lx + 0.056,  0.085, 0.000), (lx + 0.052,  0.085, 0.135), (lx,  0.088, 0.148), (lx - 0.052,  0.085, 0.135)],
        [(lx - 0.068, -0.030, 0.000), (lx + 0.068, -0.030, 0.000), (lx + 0.062, -0.030, 0.120), (lx, -0.028, 0.138), (lx - 0.062, -0.030, 0.120)],
        [(lx - 0.066, -0.140, 0.000), (lx + 0.066, -0.140, 0.000), (lx + 0.056, -0.140, 0.076), (lx, -0.142, 0.092), (lx - 0.056, -0.140, 0.076)],
        [(lx - 0.044, -0.235, 0.000), (lx + 0.044, -0.235, 0.000), (lx + 0.036, -0.235, 0.044), (lx, -0.240, 0.054), (lx - 0.036, -0.235, 0.044)],
        [(lx - 0.014, -0.290, 0.000), (lx + 0.014, -0.290, 0.000), (lx + 0.010, -0.285, 0.020), (lx, -0.292, 0.024), (lx - 0.010, -0.285, 0.020)],
    ]
    loft_rings(f"Armor_Sabaton_{side}", sab_rings, MAT_STEEL, bevel_width=0.004)
    # Articulated toe cap trim
    toe_rings = [
        [(lx - 0.060, -0.145, 0.002), (lx + 0.060, -0.145, 0.002), (lx + 0.050, -0.145, 0.074), (lx, -0.147, 0.090), (lx - 0.050, -0.145, 0.074)],
        [(lx - 0.040, -0.240, 0.002), (lx + 0.040, -0.240, 0.002), (lx + 0.032, -0.240, 0.042), (lx, -0.244, 0.052), (lx - 0.032, -0.240, 0.042)],
    ]
    loft_rings(f"Armor_SabatonTrim_{side}", toe_rings, MAT_TRIM, bevel_width=0.002)

# 9. FLOWING DUAL-TONE FROST-BLUE CLOAK (clears backplate completely, zero poke-through!)
cloak_grid = []
cols, rows = 20, 18
for r in range(rows):
    v = r / float(rows - 1)
    z = 1.835 - v * 1.775  # drapes gracefully down to Z = 0.06
    width = 0.50 + v * 0.88
    # Always comfortably behind cuirass back (cuirass back sits around y=+0.13..+0.15)
    base_y = 0.205 + v * 0.34 + math.sin(v * math.pi) * 0.045
    row = []
    for c in range(cols):
        u = (c / float(cols - 1)) * 2.0 - 1.0
        x = u * width * 0.5
        # Deep sculpted gothic cloth pleats (growing smoothly toward hem)
        fold = (
            math.sin(u * math.pi * 3.0) * (0.014 + v * 0.068)
            + math.cos(u * math.pi * 5.0) * (0.005 + v * 0.022)
        )
        # Subtle forward wrap at the outer edges near shoulders only
        wrap = (u * u) * (0.055 * (1.0 - v) + 0.015)
        # Slight uneven weathered hem drape
        hem_wave = (math.sin(u * math.pi * 3.0) * 0.035 + (u * u) * 0.025) * (v ** 3)
        row.append((x, base_y - wrap + fold, z + hem_wave))
    cloak_grid.append(row)
# Inner side faces forward (-Y) = bright frost-blue lining; outer side = rich slate frost-blue
loft_curved_shell("Cloak_FrostBlue", cloak_grid, MAT_CLOAK_I, thickness=0.016, smooth=True, outer_mat=MAT_CLOAK)

# 10. SEPARATE FORGED GOTHIC LONGSWORD (upright beside right hand, crisp diamond profile!)
sx, sy, sz = 0.90, -0.04, 0.96
make_segment_between("Sword_Grip", (sx, sy, sz - 0.14), (sx, sy, sz + 0.14), 0.020, 0.024, segs=12, rx_scale=0.82, ry_scale=1.15, mat=MAT_LEATHER)

# Faceted antique bronze wheel pommel
bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.038, location=(sx, sy, sz - 0.165))
pom = bpy.context.active_object
pom.scale = (1.05, 0.62, 1.05)
bpy.ops.object.transform_apply(scale=True)
finalize(pom, "Sword_Pommel", MAT_BRONZE, auto_uv=False)

# Flared downward-swept gothic crossguard
guard_rings = [
    [(sx - 0.155, sy - 0.015, sz + 0.128), (sx - 0.155, sy + 0.015, sz + 0.128), (sx - 0.155, sy + 0.015, sz + 0.156), (sx - 0.155, sy - 0.015, sz + 0.156)],
    [(sx - 0.040, sy - 0.024, sz + 0.132), (sx - 0.040, sy + 0.024, sz + 0.132), (sx - 0.040, sy + 0.024, sz + 0.172), (sx - 0.040, sy - 0.024, sz + 0.172)],
    [(sx,         sy - 0.028, sz + 0.125), (sx,         sy + 0.028, sz + 0.125), (sx,         sy + 0.028, sz + 0.178), (sx,         sy - 0.028, sz + 0.178)],
    [(sx + 0.040, sy - 0.024, sz + 0.132), (sx + 0.040, sy + 0.024, sz + 0.132), (sx + 0.040, sy + 0.024, sz + 0.172), (sx + 0.040, sy - 0.024, sz + 0.172)],
    [(sx + 0.155, sy - 0.015, sz + 0.128), (sx + 0.155, sy + 0.015, sz + 0.128), (sx + 0.155, sy + 0.015, sz + 0.156), (sx + 0.155, sy - 0.015, sz + 0.156)],
]
loft_rings("Sword_Crossguard", guard_rings, MAT_BRONZE, bevel_width=0.004)

# Tapered double-edged forged steel blade with subtle fuller ridges
blade_mesh = bpy.data.meshes.new("Sword_Blade_Mesh")
blade_obj = bpy.data.objects.new("Sword_Blade", blade_mesh)
scene.collection.objects.link(blade_obj)
bm = bmesh.new()
b_specs = [
    (sz + 0.170, 0.048, 0.015),
    (sz + 0.360, 0.044, 0.014),
    (sz + 0.680, 0.036, 0.012),
    (sz + 1.020, 0.025, 0.009),
]
rv = []
for rz, rw, rt in b_specs:
    rv.append([
        bm.verts.new((sx - rw, sy, rz)),
        bm.verts.new((sx - rw * 0.28, sy - rt * 0.72, rz)),
        bm.verts.new((sx, sy - rt, rz)),
        bm.verts.new((sx + rw * 0.28, sy - rt * 0.72, rz)),
        bm.verts.new((sx + rw, sy, rz)),
        bm.verts.new((sx + rw * 0.28, sy + rt * 0.72, rz)),
        bm.verts.new((sx, sy + rt, rz)),
        bm.verts.new((sx - rw * 0.28, sy + rt * 0.72, rz)),
    ])
tip = bm.verts.new((sx, sy, sz + 1.29))
for i in range(len(rv) - 1):
    for j in range(8):
        jn = (j + 1) % 8
        bm.faces.new((rv[i][j], rv[i][jn], rv[i + 1][jn], rv[i + 1][j]))
for j in range(8):
    jn = (j + 1) % 8
    bm.faces.new((rv[-1][j], rv[-1][jn], tip))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bm.to_mesh(blade_mesh)
bm.free()
finalize(blade_obj, "Sword_Blade", MAT_BLADE, smooth=False)

# Save editable .blend source file
bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)
print(f"SAVED_BLEND: {BLEND_OUT} ({len(created_objs)} separate rig-ready parts)")

# Export static GLB under new filename (untouched originals preserved!)
bpy.ops.object.select_all(action='DESELECT')
for o in created_objs:
    o.select_set(True)
bpy.context.view_layer.objects.active = created_objs[0]
bpy.ops.export_scene.gltf(
    filepath=GLB_OUT,
    export_format='GLB',
    use_selection=True,
    export_apply=True,
    export_yup=True,
)
print(f"EXPORTED_GLB: {GLB_OUT} ({os.path.getsize(GLB_OUT) / 1024:.1f} KB)")

# Render Front, Side, Back views in Blender using cold daylight matching the arena!
scene.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items.keys() else 'BLENDER_EEVEE'
scene.render.resolution_x = 960
scene.render.resolution_y = 960
scene.render.image_settings.file_format = 'PNG'
world = bpy.data.worlds.new("ColdDaylight")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes.get("Background")
if bg:
    bg.inputs["Color"].default_value = (0.62, 0.72, 0.82, 1.0)
    bg.inputs["Strength"].default_value = 1.05

def add_light(name, ltype, energy, color, loc, rot):
    ld = bpy.data.lights.new(name=name, type=ltype)
    ld.energy = energy
    ld.color = color
    lo = bpy.data.objects.new(name=name, object_data=ld)
    scene.collection.objects.link(lo)
    lo.location = loc
    lo.rotation_euler = rot

add_light("KeySun", 'SUN', 3.4, (0.94, 0.96, 1.0), (-4, -5, 6), (0.85, 0.0, -0.60))
add_light("WarmRim", 'SUN', 1.7, (1.0, 0.84, 0.65), (4, 5, 4), (0.95, 0.0, 2.50))
add_light("FillCool", 'SUN', 0.9, (0.70, 0.84, 1.0), (4, -3, 3), (1.15, 0.0, 0.85))

cam_data = bpy.data.cameras.new("Cam")
cam_obj = bpy.data.objects.new("Cam", cam_data)
scene.collection.objects.link(cam_obj)
scene.camera = cam_obj
cam_data.lens = 50

def render_view(filename, loc, target=(0.08, 0.0, 1.18)):
    cam_obj.location = Vector(loc)
    direction = Vector(target) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.join(RENDER_DIR, filename)
    bpy.ops.render.render(write_still=True)
    print(f"RENDERED: {scene.render.filepath}")

render_view("front.png", (0.08, -4.5, 1.24))
render_view("side.png", (4.5, -0.05, 1.24))
render_view("back.png", (0.08, 4.5, 1.24))
