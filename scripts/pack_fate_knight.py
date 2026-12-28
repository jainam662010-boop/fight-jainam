import os
import sys

# Reuse the proven pack_character helper from scripts/pack_mixamo_to_glb.py
sys.path.insert(0, os.path.abspath("scripts"))
from pack_mixamo_to_glb import pack_character

if __name__ == "__main__":
    root = os.path.abspath(".")
    out_dir = os.path.abspath("public/assets/models/characters")
    pack_character(
        os.path.join(root, "Sword And Shield Walk.fbx"),
        [
            ("idle", os.path.join(root, "Sword And Shield Block (1).fbx")),
            ("walk", os.path.join(root, "Walking.fbx")),
            ("walk_armed", os.path.join(root, "Sword And Shield Walk.fbx")),
            ("run", os.path.join(root, "Running.fbx")),
            ("slash", os.path.join(root, "Sword And Shield Slash.fbx")),
            ("cast_magic", os.path.join(root, "Standing 2H Magic Attack 01.fbx")),
            ("parry", os.path.join(root, "Sword And Shield Block (1).fbx")),
            ("death", os.path.join(root, "Flying Back Death.fbx")),
        ],
        os.path.join(out_dir, "p3_fate_knight_packed.glb"),
    )
