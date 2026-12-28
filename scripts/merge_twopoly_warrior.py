import bpy
import os

IDLE_GLB = os.path.abspath(r"TwoPoly_Warrior_Idle.glb")
WALK_GLB = os.path.abspath(r"TwoPoly_Warrior_Walk.glb")
OUT_GLB  = os.path.abspath(r"public/assets/models/characters/twopoly_warrior_animated.glb")
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)

# 1. Import idle GLB (base mesh + 66-bone armature + idle action)
bpy.ops.import_scene.gltf(filepath=IDLE_GLB)
main_arm = None
meshes = []
for o in list(bpy.data.objects):
    if o.type == 'ARMATURE':
        main_arm = o
    elif o.type == 'MESH' and o.name != 'Icosphere':
        meshes.append(o)

# Remove glTF import helper Icosphere if present
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o.name == 'Icosphere':
        bpy.data.objects.remove(o, do_unlink=True)

assert main_arm is not None, "No armature in TwoPoly_Warrior_Idle.glb"
idle_actions = list(bpy.data.actions)
for a in idle_actions:
    a.name = "idle"
    a.use_fake_user = True
print(f"BASE_ARM: {main_arm.name}, bones={len(main_arm.data.bones)}, meshes={[m.name for m in meshes]}")
print(f"IDLE_ACTIONS: {[(a.name, int(a.frame_range[0]), int(a.frame_range[1])) for a in idle_actions]}")

# 2. Import walk GLB and steal its action onto the same 66-bone skeleton
old_objs = set(bpy.data.objects)
old_acts = set(bpy.data.actions)
bpy.ops.import_scene.gltf(filepath=WALK_GLB)
tmp_objs = [o for o in bpy.data.objects if o not in old_objs]
new_acts = [a for a in bpy.data.actions if a not in old_acts]
for a in new_acts:
    a.name = "walk"
    a.use_fake_user = True
print(f"WALK_ACTIONS: {[(a.name, int(a.frame_range[0]), int(a.frame_range[1])) for a in new_acts]}")

for o in tmp_objs:
    bpy.data.objects.remove(o, do_unlink=True)

# Set idle active by default
main_arm.animation_data_create()
if idle_actions:
    main_arm.animation_data.action = idle_actions[0]

# 3. Export merged GLB with both idle + walk clips
bpy.ops.object.select_all(action='DESELECT')
main_arm.select_set(True)
for m in meshes:
    m.select_set(True)
bpy.context.view_layer.objects.active = main_arm

bpy.ops.export_scene.gltf(
    filepath=OUT_GLB,
    export_format='GLB',
    use_selection=True,
    export_yup=True,
    export_skins=True,
    export_animations=True,
    export_animation_mode='ACTIONS',
    export_image_format='AUTO',
    export_bake_animation=True,
    export_frame_step=1,
    export_force_sampling=True,
)
print(f"EXPORTED_TWOPOLY: {OUT_GLB} ({os.path.getsize(OUT_GLB) / (1024*1024):.2f} MB)")
