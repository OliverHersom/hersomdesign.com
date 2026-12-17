"""
Bake the portal section's rigged hand for the web: public/models/hand.glb.

The hand is "Female Right Hand Rigged Low-poly" (sarojit, CGTrader,
royalty-free): a right hand and forearm, ~1.8k quads, with a control rig.
Run Blender on its .blend (the file itself is not changed):

  blender -b blend_4.2_right_hand_rigged.blend --python scripts/bake-hand.py -- [subdiv] [out.glb]

What it does:
  - drops the preview wireframe and applies the subdivision (default
    level 2, ~58k triangles) before the armature, so the weights carry over;
  - drops the file's own animations and its control rig: the site poses
    the fingers itself (POSES in src/scripts/portal-world.ts), from the
    model's straight rest pose;
  - removes the constraints (three.js has none) and renames the bones to
    the names the site looks for: hand.R, f_index / f_middle / f_ring /
    f_pinky.0N.R, thumb.0N.R;
  - exports only the deforming bones and the skinned mesh: skin, normals,
    no materials or textures, Draco-compressed.
"""
import os
import sys

import bpy
from mathutils import Matrix

MESH = "hand"
RIG = "Armature"
argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
subdiv = int(argv[0]) if argv else 2
out = os.path.abspath(argv[1] if len(argv) > 1 else os.path.join(os.path.dirname(__file__), "..", "public", "models", "hand.glb"))

scene = bpy.context.scene
mesh = bpy.data.objects[MESH]
rig = bpy.data.objects[RIG]
# ---- the rig as three.js will see it ----
for pb in rig.pose.bones:
    for c in list(pb.constraints):
        pb.constraints.remove(c)
    pb.rotation_mode = "QUATERNION"
    pb.matrix_basis = Matrix.Identity(4)


def site_name(name):
    for f in ("index", "middle", "ring", "pinky"):
        for i in (1, 2, 3):
            if name == f"{f}_{i}.R":
                return f"f_{f}.0{i}.R"
    for i in (1, 2, 3):
        if name == f"thumb_{i}.R":
            return f"thumb.0{i}.R"
    return name


renamed = {}
for b in rig.data.bones:
    new = site_name(b.name)
    if new != b.name:
        renamed[b.name] = new
        b.name = new  # vertex groups follow
# ---- the mesh: no wireframe, subdivision applied before the armature ----
for o in bpy.context.view_layer.objects:
    o.select_set(False)
bpy.context.view_layer.objects.active = mesh
mesh.select_set(True)
for m in list(mesh.modifiers):
    if m.type == "WIREFRAME":
        mesh.modifiers.remove(m)
for m in list(mesh.modifiers):
    if m.type == "SUBSURF":
        m.levels = subdiv
        bpy.ops.object.modifier_move_to_index(modifier=m.name, index=0)
        bpy.ops.object.modifier_apply(modifier=m.name)

# no animations go along
if rig.animation_data:
    rig.animation_data.action = None
for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)

rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.export_scene.gltf(
    filepath=out,
    export_format="GLB",
    use_selection=True,
    export_yup=True,
    export_apply=False,
    export_skins=True,
    export_def_bones=True,
    export_animations=False,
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
print(f"[bake-hand] {tris} triangles, subdiv {subdiv}, renamed {len(renamed)} bones → {out} ({os.path.getsize(out) // 1024} KB)")
