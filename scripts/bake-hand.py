"""
Bake the portal section's rigged hand for the web: public/models/hand.glb.

Run it with Blender on the hand's .blend (the file itself is not changed):

  blender -b path/to/Hand.blend --python scripts/bake-hand.py -- [ratio] [out.glb]

It thins the mesh (ratio of triangles kept, default 0.38: ~106k → ~40k),
before the armature in the stack so the bone weights carry over, and
exports only the hand mesh and its rig: skin, normals, no materials or
textures, Draco-compressed.

The poses: two actions on the rig, named `start` (the hand on its way up)
and `end` (holding the mark), each with one keyed pose. The site moves
from one to the other as the hand turns (src/scripts/portal-world.ts).
Give both actions a fake user (the shield icon) so Blender keeps them when
they aren't assigned. Without them the site bends the fingers from numbers,
so the bone names matter: hand.R, f_index / f_middle / f_ring /
f_pinky.0N.R, thumb.0N.R.
"""
import os
import sys

import bpy

MESH = "Group40266"
RIG = "Hand_Rig"

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
ratio = float(argv[0]) if argv else 0.38
out = os.path.abspath(argv[1] if len(argv) > 1 else os.path.join(os.path.dirname(__file__), "..", "public", "models", "hand.glb"))
POSES = ("start", "end")

mesh = bpy.data.objects[MESH]
rig = bpy.data.objects[RIG]

for o in bpy.context.view_layer.objects:
    o.select_set(False)
bpy.context.view_layer.objects.active = mesh
mesh.select_set(True)

dec = mesh.modifiers.new("bake_decimate", "DECIMATE")
dec.ratio = ratio
dec.use_collapse_triangulate = True
bpy.ops.object.modifier_move_to_index(modifier=dec.name, index=0)
bpy.ops.object.modifier_apply(modifier=dec.name)

# only the two pose actions go along, as one keyframe each
poses = [a for a in bpy.data.actions if a.name in POSES]
for a in list(bpy.data.actions):
    if a.name not in POSES:
        bpy.data.actions.remove(a)
if rig.animation_data:
    rig.animation_data.action = None
for a in poses:
    a.use_fake_user = True
    a.use_frame_range = True
    first = min((k.co.x for fc in getattr(a, "fcurves", []) for k in fc.keyframe_points), default=1.0)
    a.frame_start = a.frame_end = first

rig.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=out,
    export_format="GLB",
    use_selection=True,
    export_yup=True,
    export_apply=False,
    export_skins=True,
    export_animations=bool(poses),
    export_animation_mode="ACTIONS",
    export_frame_range=False,
    export_force_sampling=True,
    export_optimize_animation_size=False,
    export_reset_pose_bones=True,
    export_morph=False,
    export_materials="NONE",
    export_texcoords=False,
    export_normals=True,
    export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=7,
    export_draco_position_quantization=14,
    export_draco_normal_quantization=10,
    export_draco_generic_quantization=12,
)

tris = sum(len(p.vertices) - 2 for p in mesh.data.polygons)
found = ", ".join(a.name for a in poses) or "none (the site bends the fingers from numbers)"
print(f"[bake-hand] {tris} triangles, poses: {found} → {out} ({os.path.getsize(out) // 1024} KB)")
