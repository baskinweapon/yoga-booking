"""
Цельное тело йога (frontend/public/yogi/body.glb) — одна гладкая поверхность в T-позе.
Запуск (Blender 5.x, без окна):
  blender --background --factory-startup --python frontend/tools/yogi-body.py -- <out.glb> [preview.png]

Тело собирается из объёмных форм (эллипсоиды и «скруглённые конусы» по костям манекена),
которые сплавляются в одну поверхность (voxel remesh) и сглаживаются — суставы получаются
плавными, без швов. Скелет не экспортируется: веса костей считаются в приложении (body.ts)
по тем же координатам суставов, что в mannequin.ts.

Координаты ниже — как в three.js: Y вверх, лицо смотрит на +Z, левая сторона персонажа — +X.
"""
import math
import sys

import bmesh
import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else "body.glb"
PREVIEW = argv[1] if len(argv) > 1 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def B(x, y, z):
    """three.js → Blender (Z вверх, лицо в −Y)"""
    return Vector((x, -z, y))


shapes = []


def ellipsoid(c, r, seg=24, rings=14):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
    bmesh.ops.scale(bm, vec=Vector((r[0], r[2], r[1])), verts=bm.verts)
    bmesh.ops.translate(bm, vec=B(*c), verts=bm.verts)
    me = bpy.data.meshes.new("s")
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new("s", me)
    scene.collection.objects.link(o)
    shapes.append(o)
    return o


def sphere(c, r):
    return ellipsoid(c, (r, r, r), 20, 12)


def cone(a, b, ra, rb):
    """Скруглённый конус: усечённый конус от a к b + сферы на концах"""
    A, Bv = B(*a), B(*b)
    d = Bv - A
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=ra, radius2=rb, depth=d.length)
    me = bpy.data.meshes.new("c")
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new("c", me)
    scene.collection.objects.link(o)
    o.location = (A + Bv) / 2
    o.rotation_mode = "QUATERNION"
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    shapes.append(o)
    sphere(a, ra)
    sphere(b, rb)


# ---------- корпус: одна поверхность по сечениям (y, полуширина, полуглубина, сдвиг вперёд) ----------
TORSO = [
    (0.80, 0.07, 0.05, -0.01),
    (0.83, 0.118, 0.082, -0.012),
    (0.87, 0.134, 0.094, -0.016),
    (0.93, 0.136, 0.094, -0.01),
    (1.00, 0.122, 0.084, -0.002),
    (1.06, 0.111, 0.079, 0.004),
    (1.12, 0.116, 0.083, 0.004),
    (1.19, 0.126, 0.09, 0.002),
    (1.26, 0.133, 0.093, 0.004),
    (1.315, 0.14, 0.084, -0.004),
    (1.36, 0.115, 0.07, -0.012),
    (1.395, 0.07, 0.054, -0.012),
    (1.41, 0.03, 0.03, -0.012),
]


def loft(sections, n=40, exp=2.25):
    """Замкнутая поверхность по эллиптическим (слегка «квадратным») сечениям"""
    bm = bmesh.new()
    rings = []
    for (y, w, d, z) in sections:
        ring = []
        for i in range(n):
            t = 2 * math.pi * i / n
            c, sn = math.cos(t), math.sin(t)
            x = w * math.copysign(abs(c) ** (2 / exp), c)
            zz = d * math.copysign(abs(sn) ** (2 / exp), sn)
            ring.append(bm.verts.new(B(x, y, z + zz)))
        rings.append(ring)
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("loft")
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new("loft", me)
    scene.collection.objects.link(o)
    shapes.append(o)


loft(TORSO)
for s in (1, -1):
    ellipsoid((0.06 * s, 0.875, -0.045), (0.07, 0.072, 0.062))  # ягодицы
    cone((0.02 * s, 1.39, -0.02), (0.14 * s, 1.352, -0.012), 0.04, 0.042)  # трапеция
    sphere((0.158 * s, 1.343, 0), 0.05)  # дельта
cone((0, 1.33, -0.008), (0, 1.5, 0.0), 0.052, 0.047)  # шея
ellipsoid((0, 1.56, 0.005), (0.1064, 0.1176, 0.112), 32, 20)  # голова (как у манекена — причёски садятся так же)

# ---------- руки ----------
for s in (1, -1):
    cone((0.158 * s, 1.345, 0), (0.415 * s, 1.345, 0), 0.044, 0.034)  # плечо
    ellipsoid((0.285 * s, 1.345, 0.01), (0.075, 0.035, 0.036))  # бицепс/трицепс
    cone((0.415 * s, 1.345, 0), (0.645 * s, 1.345, 0), 0.036, 0.026)  # предплечье
    ellipsoid((0.48 * s, 1.345, 0), (0.07, 0.038, 0.036))
    ellipsoid((0.705 * s, 1.345, 0), (0.062, 0.031, 0.017))  # кисть
    cone((0.66 * s, 1.36, 0.008), (0.71 * s, 1.375, 0.012), 0.013, 0.01)  # большой палец

# ---------- ноги ----------
for s in (1, -1):
    cone((0.085 * s, 0.87, 0), (0.085 * s, 0.46, 0), 0.074, 0.048)  # бедро
    ellipsoid((0.088 * s, 0.68, 0.018), (0.062, 0.15, 0.055))  # квадрицепс
    sphere((0.085 * s, 0.46, 0.006), 0.049)  # колено
    cone((0.085 * s, 0.46, 0), (0.085 * s, 0.07, 0), 0.046, 0.029)  # голень
    ellipsoid((0.086 * s, 0.335, -0.014), (0.044, 0.1, 0.042))  # икра
    sphere((0.085 * s, 0.06, 0), 0.032)  # щиколотка
    ellipsoid((0.087 * s, 0.026, 0.05), (0.04, 0.036, 0.105))  # стопа
    sphere((0.085 * s, 0.03, -0.035), 0.036)  # пятка

# ---------- сплавить в одну поверхность ----------
bpy.ops.object.select_all(action="DESELECT")
for o in shapes:
    o.select_set(True)
bpy.context.view_layer.objects.active = shapes[0]
bpy.ops.object.join()
body = bpy.context.active_object
body.name = "body"
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

rm = body.modifiers.new("remesh", "REMESH")
rm.mode = "VOXEL"
rm.voxel_size = 0.0055
rm.adaptivity = 0
sm = body.modifiers.new("smooth", "LAPLACIANSMOOTH")
sm.iterations = 25
sm.lambda_factor = 0.6
sm.use_volume_preserve = True
dec = body.modifiers.new("decimate", "DECIMATE")
dec.decimate_type = "COLLAPSE"
bpy.context.view_layer.update()
deps = bpy.context.evaluated_depsgraph_get()
tris = len(body.evaluated_get(deps).data.polygons) * 2
dec.ratio = min(1.0, 15000 / max(1, tris))
for m in list(body.modifiers):
    bpy.ops.object.modifier_apply(modifier=m.name)
bpy.ops.object.shade_smooth()

mat = bpy.data.materials.new("skin")
mat.use_nodes = True
mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.82, 0.6, 0.46, 1)
mat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.6
body.data.materials.append(mat)

body.data.calc_loop_triangles()
bb = [body.matrix_world @ Vector(c) for c in body.bound_box]
print("BODY verts", len(body.data.vertices), "tris", len(body.data.loop_triangles),
      "z", round(min(v.z for v in bb), 3), round(max(v.z for v in bb), 3))

bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    use_selection=True,
    export_apply=True,
    export_yup=True,
    export_animations=False,
    export_skins=False,
    export_morph=False,
    export_cameras=False,
    export_lights=False,
    export_texcoords=False,
    export_normals=True,
    export_extras=False,
)
print("EXPORTED", OUT)

# ---------- превью: спереди и сбоку ----------
if PREVIEW:
    side = body.copy()
    scene.collection.objects.link(side)
    side.location = (1.0, 0, 0)
    side.rotation_euler = (0, 0, math.radians(90))
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    cam.location = (0.5, -4, 0.86)
    cam.rotation_euler = (math.radians(90), 0, 0)
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 2.1
    scene.camera = cam
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3.5
    sun.rotation_euler = (math.radians(55), math.radians(15), math.radians(-35))
    scene.collection.objects.link(sun)
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.9, 0.88, 0.84, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.8
    scene.world = world
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1200
    scene.render.resolution_y = 1000
    scene.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
    print("PREVIEW", PREVIEW)
