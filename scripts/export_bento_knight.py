import bpy
import os
from mathutils import Vector

BASE = os.path.abspath(r"dark-fantasy-knight-free-knight/BentoPack_Knight_Free/01_Knight")
CHAR_FBX = os.path.join(BASE, r"Character/Knight/FBX/SK_Knight.fbx")
CHAR_TEX_COMMON = os.path.join(BASE, r"Character/Knight/Textures/Common")
CHAR_TEX_UNREAL = os.path.join(BASE, r"Character/Knight/Textures/Unreal")
CHAR_TEX_UNITY  = os.path.join(BASE, r"Character/Knight/Textures/Unity")

SWORD_FBX = os.path.join(BASE, r"Weapons/Longsword/Knight/FBX/Props/SK_Knight_Longsword.fbx")
SWORD_TEX_DIR = os.path.join(BASE, r"Weapons/Longsword")

OUT_GLB = os.path.abspath(r"public/assets/models/characters/bento_knight_animated.glb")
OUT_BLEND = os.path.abspath(r"blender/bento_knight_optimized.blend")
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
os.makedirs(os.path.dirname(OUT_BLEND), exist_ok=True)

# Find sword texture folder cleanly
def find_file(root, target_name):
    for r, d, files in os.walk(root):
        if target_name in files:
            return os.path.join(r, target_name)
    return None

# Curated best armed & inplace animation clips (clip_name -> exact filename)
ANIM_CLIP_FILES = [
    ("idle",         "A_Knight_idle_sword.fbx"),
    ("idle_combat",  "A_Knight_km_warrior_idle_b_sword.fbx"),
    ("walk",         "A_Knight_km_walk_forward_sword.fbx"),
    ("march",        "A_Knight_km_march_forward_sword.fbx"),
    ("run",          "A_Knight_km_run_forward_inplace.fbx"),
    ("slash",        "A_Knight_km_attack_slash_sword.fbx"),
    ("parry",        "A_Knight_km_parry_riposte_sword.fbx"),
    ("roll",         "A_Knight_km_roll_forward_inplace.fbx"),
    ("dodge_back",   "A_Knight_km_dodge_back_inplace.fbx"),
]
ANIM_CLIPS = [(name, find_file(BASE, fname)) for name, fname in ANIM_CLIP_FILES]

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# 1. Import SK_Knight.fbx
bpy.ops.import_scene.fbx(filepath=CHAR_FBX)
main_arm = None
char_meshes = []
for obj in list(bpy.data.objects):
    if obj.type == 'ARMATURE':
        main_arm = obj
    elif obj.type == 'MESH':
        char_meshes.append(obj)

assert main_arm is not None, "No armature found in SK_Knight.fbx"
print(f"MAIN_ARM: {main_arm.name}, bones={len(main_arm.data.bones)}, meshes={len(char_meshes)}")

# 2. Import SK_Knight_Longsword.fbx and bind cleanly to main_arm's weapon_r bone
before_objs = set(bpy.data.objects)
bpy.ops.import_scene.fbx(filepath=SWORD_FBX)
new_objs = [o for o in bpy.data.objects if o not in before_objs]
sword_meshes = [o for o in new_objs if o.type == 'MESH']
sword_arms = [o for o in new_objs if o.type == 'ARMATURE']
for sm in sword_meshes:
    # Retarget armature modifier to main_arm (vertex group 'weapon_r' matches exactly!)
    sm.parent = main_arm
    sm.matrix_parent_inverse = main_arm.matrix_world.inverted()
    arm_mod = None
    for mod in sm.modifiers:
        if mod.type == 'ARMATURE':
            arm_mod = mod
            break
    if arm_mod is None:
        arm_mod = sm.modifiers.new("Armature", 'ARMATURE')
    arm_mod.object = main_arm
    char_meshes.append(sm)
for sa in sword_arms:
    bpy.data.objects.remove(sa, do_unlink=True)
print(f"SWORD_ATTACHED: {[m.name for m in sword_meshes]}")

# 3. Clean Decimate on body meshes (517k -> ~50k tris, preserving UVs & skin weights!)
total_before = 0
total_after = 0
for m in char_meshes:
    tris = sum(max(0, len(p.vertices) - 2) for p in m.data.polygons)
    total_before += tris
    if tris > 4000 and "Longsword" not in m.name:
        target_ratio = max(0.08, min(0.20, 12000.0 / float(tris))) if tris > 80000 else 0.14
        bpy.ops.object.select_all(action='DESELECT')
        m.select_set(True)
        bpy.context.view_layer.objects.active = m
        dec = m.modifiers.new("DecimateWeb", 'DECIMATE')
        dec.ratio = target_ratio
        dec.use_collapse_triangulate = True
        # Move decimate BEFORE armature modifier so skinning stays crisp
        if len(m.modifiers) > 1:
            bpy.ops.object.modifier_move_to_index(modifier=dec.name, index=0)
        bpy.ops.object.modifier_apply(modifier=dec.name)
    total_after += sum(max(0, len(p.vertices) - 2) for p in m.data.polygons)
print(f"DECIMATED_TRIS: {total_before} -> {total_after}")

# 4. Load & downscale PBR textures to 1024px (crisp on desktop, fast on phones & GitHub Pages!)
def load_resized_image(path, max_size=1024, colorspace='sRGB'):
    if not path or not os.path.exists(path):
        return None
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = colorspace
    if img.size[0] > max_size or img.size[1] > max_size:
        img.scale(max_size, max_size)
    img.pack()
    return img

def wire_pbr(mat_name, bc_path, orm_path, nm_path, tex_size=1024):
    mat = bpy.data.materials.get(mat_name)
    if not mat:
        return
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    bc = load_resized_image(bc_path, tex_size, 'sRGB')
    if bc:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = bc
        nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])

    orm = load_resized_image(orm_path, tex_size, 'Non-Color')
    if orm:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = orm
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(t.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

    nm = load_resized_image(nm_path, tex_size, 'Non-Color')
    if nm:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = nm
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(t.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

wire_pbr(
    "M_Knight_Body",
    os.path.join(CHAR_TEX_COMMON, "T_Knight_Body_BaseColor.png"),
    os.path.join(CHAR_TEX_UNREAL, "T_Knight_Body_ORM.png"),
    os.path.join(CHAR_TEX_UNITY,  "T_Knight_Body_Normal_OpenGL.png"),
    tex_size=1024,
)
wire_pbr(
    "M_Knight_Gauntlet",
    os.path.join(CHAR_TEX_COMMON, "T_Knight_Gauntlet_BaseColor.png"),
    os.path.join(CHAR_TEX_UNREAL, "T_Knight_Gauntlet_ORM.png"),
    os.path.join(CHAR_TEX_UNITY,  "T_Knight_Gauntlet_Normal_OpenGL.png"),
    tex_size=1024,
)
wire_pbr(
    "M_Knight_Helmet",
    os.path.join(CHAR_TEX_COMMON, "T_Knight_Helmet_BaseColor.png"),
    os.path.join(CHAR_TEX_UNREAL, "T_Knight_Helmet_ORM.png"),
    os.path.join(CHAR_TEX_UNITY,  "T_Knight_Helmet_Normal_OpenGL.png"),
    tex_size=1024,
)
# Wire Longsword material
sw_bc  = find_file(SWORD_TEX_DIR, "T_Knight_Longsword_BaseColor.png")
sw_orm = find_file(SWORD_TEX_DIR, "T_Knight_Longsword_ORM.png")
sw_nm  = find_file(SWORD_TEX_DIR, "T_Knight_Longsword_Normal_OpenGL.png")
for sm in sword_meshes:
    for slot in sm.material_slots:
        if slot.material:
            wire_pbr(slot.material.name, sw_bc, sw_orm, sw_nm, tex_size=1024)
            print(f"WIRED_SWORD_MAT: {slot.material.name}")

# 5. Import animation clips cleanly and name their Actions
main_arm.animation_data_create()
imported_actions = []
for clip_name, fbx_path in ANIM_CLIPS:
    if not fbx_path or not os.path.exists(fbx_path):
        print(f"SKIP_MISSING_CLIP: {clip_name} -> {fbx_path}")
        continue
    old_objs = set(bpy.data.objects)
    old_actions = set(bpy.data.actions)
    bpy.ops.import_scene.fbx(filepath=fbx_path)
    tmp_objs = [o for o in bpy.data.objects if o not in old_objs]
    new_actions = [a for a in bpy.data.actions if a not in old_actions]
    if new_actions:
        act = new_actions[0]
        act.name = clip_name
        act.use_fake_user = True
        imported_actions.append(act)
        print(f"IMPORTED_CLIP: {clip_name} frames={int(act.frame_range[0])}..{int(act.frame_range[1])}")
    for o in tmp_objs:
        bpy.data.objects.remove(o, do_unlink=True)

# Assign idle as the active preview action
if imported_actions:
    main_arm.animation_data.action = imported_actions[0]

# Save optimized editable .blend
bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
print(f"SAVED_BLEND: {OUT_BLEND}")

# 6. Export animated GLB with ALL actions (Blender 5.3.1 safe: export_animation_mode='ACTIONS')
bpy.ops.object.select_all(action='DESELECT')
main_arm.select_set(True)
for m in char_meshes:
    m.select_set(True)
bpy.context.view_layer.objects.active = main_arm

bpy.ops.export_scene.gltf(
    filepath=OUT_GLB,
    export_format='GLB',
    use_selection=True,
    export_yup=True,
    export_apply=False,
    export_skins=True,
    export_animations=True,
    export_animation_mode='ACTIONS',
    export_image_format='JPEG',
    export_image_quality=86,
    export_bake_animation=True,
    export_frame_step=1,
    export_force_sampling=True,
)
print(f"EXPORTED_GLB: {OUT_GLB} ({os.path.getsize(OUT_GLB) / (1024*1024):.2f} MB) clips={len(imported_actions)}")
