import bpy
import os

BASE = os.path.abspath(r"dark-fantasy-knight-free-knight/BentoPack_Knight_Free/01_Knight")
SRC_GLB = os.path.abspath(r"public/assets/models/characters/bento_knight_animated.glb")
OUT_GLB = os.path.abspath(r"public/assets/models/characters/player_1_mocap_v5.glb")
GAME_SCALE = 2.35 / 1.860  # targetHeight / raw SK_Knight height

def find_file(root, target_name):
    for r, d, files in os.walk(root):
        if target_name in files:
            return os.path.join(r, target_name)
    return None

def measure_planted_foot_speed(arm, foot_name, f0, f1, fps):
    """Measure true backward speed of planted foot (lowest contact frames) in m/s."""
    samples = []
    for f in range(f0, f1 + 1):
        bpy.context.scene.frame_set(f)
        bpy.context.view_layer.update()
        p = arm.pose.bones[foot_name].matrix.translation.copy()
        samples.append((f, p.y, p.z))
    min_z = min(s[2] for s in samples)
    contact_thresh = min_z + 0.055
    # Measure median |dy/dt| while foot is planted on the floor
    vels = []
    for i in range(1, len(samples)):
        f_prev, y_prev, z_prev = samples[i - 1]
        f_cur, y_cur, z_cur = samples[i]
        if z_prev <= contact_thresh and z_cur <= contact_thresh:
            dy = abs(y_cur - y_prev)
            dt = (f_cur - f_prev) / float(fps)
            if dt > 0 and dy > 0.004:
                vels.append(dy / dt)
    if not vels:
        ys = [s[1] for s in samples]
        dur = max(0.1, (f1 - f0) / float(fps))
        return (max(ys) - min(ys)) / max(0.1, dur * 0.5), min_z
    vels.sort()
    return vels[len(vels) // 2], min_z

MOCAP_CLIPS = [
    ("idle",       "A_Knight_idle_sword.fbx"),
    ("walk",       "A_Knight_km_walk_forward_inplace.fbx"),
    ("run",        "A_Knight_run_inplace.fbx"),
    ("turn",       "A_Knight_turn_inplace.fbx"),
    ("roll",       "A_Knight_km_roll_forward_inplace.fbx"),
    ("dodge_back", "A_Knight_km_dodge_back_inplace.fbx"),
    ("slash",      "A_Knight_km_attack_slash_sword.fbx"),
    ("parry",      "A_Knight_km_parry_riposte_sword.fbx"),
]

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps = 30
bpy.ops.import_scene.gltf(filepath=SRC_GLB)
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.name != 'Icosphere']
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o.name == 'Icosphere':
        bpy.data.objects.remove(o, do_unlink=True)

# Clear ALL old actions AND old NLA tracks so ONLY pure mocap clips are exported!
arm.animation_data_create()
arm.animation_data.action = None
while len(arm.animation_data.nla_tracks) > 0:
    arm.animation_data.nla_tracks.remove(arm.animation_data.nla_tracks[0])
for act in list(bpy.data.actions):
    bpy.data.actions.remove(act, do_unlink=True)

imported = []
for clip_name, fname in MOCAP_CLIPS:
    fp = find_file(BASE, fname)
    if not fp:
        print(f"MISSING_MOCAP: {clip_name} -> {fname}")
        continue
    old_o = set(bpy.data.objects)
    old_a = set(bpy.data.actions)
    bpy.ops.import_scene.fbx(filepath=fp)
    tmp_o = [o for o in bpy.data.objects if o not in old_o]
    new_a = [a for a in bpy.data.actions if a not in old_a]
    if new_a:
        act = new_a[0]
        act.name = clip_name
        act.use_fake_user = True
        imported.append(act)
        f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
        dur = (f1 - f0) / 30.0
        if clip_name in ("walk", "run"):
            arm.animation_data.action = act
            v_l, z_l = measure_planted_foot_speed(arm, "foot_l", f0, f1, 30.0)
            v_r, z_r = measure_planted_foot_speed(arm, "foot_r", f0, f1, 30.0)
            v_raw = (v_l + v_r) * 0.5
            print(f"SPEED_{clip_name.upper()}: raw={v_raw:.3f}m/s scaled_2.35m={v_raw*GAME_SCALE:.3f}m/s dur={dur:.2f}s min_z=({z_l:.3f},{z_r:.3f})")
        else:
            print(f"LOADED_{clip_name.upper()}: frames={f0}..{f1} dur={dur:.2f}s")
    for o in tmp_o:
        bpy.data.objects.remove(o, do_unlink=True)

# Assign each action to matching slot on Blender 5.3 armature before pushing NLA strip!
arm.animation_data.action = None
for act in sorted(imported, key=lambda a: a.name):
    tr = arm.animation_data.nla_tracks.new()
    tr.name = act.name
    st = tr.strips.new(act.name, int(act.frame_range[0]), act)
    if hasattr(st, 'action_slot') and hasattr(act, 'slots') and len(act.slots) > 0:
        st.action_slot = act.slots[0]

bpy.ops.object.select_all(action='DESELECT')
arm.select_set(True)
for m in meshes:
    m.select_set(True)
bpy.context.view_layer.objects.active = arm

bpy.ops.export_scene.gltf(
    filepath=OUT_GLB,
    export_format='GLB',
    use_selection=True,
    export_yup=True,
    export_skins=True,
    export_animations=True,
    export_animation_mode='NLA_TRACKS',
    export_image_format='AUTO',
    export_bake_animation=True,
    export_frame_step=1,
    export_force_sampling=True,
)
print(f"EXPORTED_V5: {OUT_GLB} ({os.path.getsize(OUT_GLB)/(1024*1024):.2f} MB) count={len(imported)}")

# Clean reimport verification!
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=OUT_GLB)
v_arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
print(f"VERIFY_BONES: {len(v_arm.data.bones)}")
for a in sorted(bpy.data.actions, key=lambda x: x.name):
    v_arm.animation_data.action = a
    f0, f1 = int(a.frame_range[0]), int(a.frame_range[1])
    fps = bpy.context.scene.render.fps
    max_move = 0.0
    for bn in ("thigh_l", "foot_l", "hand_r", "spine_02"):
        bpy.context.scene.frame_set(f0)
        bpy.context.view_layer.update()
        p0 = v_arm.pose.bones[bn].matrix.translation.copy()
        bpy.context.scene.frame_set(f0 + max(1, (f1 - f0) // 2))
        bpy.context.view_layer.update()
        pm = v_arm.pose.bones[bn].matrix.translation.copy()
        max_move = max(max_move, (pm - p0).length)
    print(f"VERIFY_CLIP {a.name}: frames={f0}..{f1} ({(f1-f0)/fps:.2f}s) max_bone_move={max_move:.3f}m")
