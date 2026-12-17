"""
Части внешности йога: причёски и аксессуары для манекена (frontend/src/features/yogi/mannequin.ts).
Запуск (Blender 5.x, без окна):
  blender --background --factory-startup --python frontend/tools/yogi-parts.py -- <out.glb> [preview.png]

Координаты — локальные для кости головы манекена (метры). В Blender: Z вверх, лицо смотрит в −Y
(в glTF/three.js это Y вверх и +Z). Центр головы (0, −0.005, 0.10), полуоси ≈ 0.106 / 0.112 / 0.118.
Каждая часть — отдельный объект: hair_* (материал «tint» — цвет волос задаётся в приложении), acc_*.
"""
import math
import sys

import bmesh
import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else "parts.glb"
PREVIEW = argv[1] if len(argv) > 1 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

HEAD_C = Vector((0.0, -0.005, 0.10))
HEAD_R = Vector((0.106, 0.112, 0.118))


def material(name, color, rough=0.6, metal=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    return m


def srgb(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)


TINT = material("tint", srgb("#ffffff"), 0.72)  # перекрашивается в приложении
GOLD = material("gold", srgb("#d9b36a"), 0.3, 1.0)
INK = material("frame", srgb("#2b2a27"), 0.35, 0.2)
CLAY = material("band", srgb("#c47d5b"), 0.85)
PETAL = material("petal", srgb("#f4c3cf"), 0.55)
PISTIL = material("pistil", srgb("#f2cf6b"), 0.6)


def finish(obj, mat, smooth=True):
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    if smooth:
        for p in obj.data.polygons:
            p.use_smooth = True
    return obj


def apply_mods(obj):
    bpy.context.view_layer.objects.active = obj
    for m in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        apply_mods(o)
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    o.data.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return o


def ellipsoid(center, radii, segs=24, rings=16, mat=TINT):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=1, location=center)
    o = bpy.context.active_object
    o.scale = radii
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(o, mat)


SWEEP = 0.022  # чёлка набок: с одной стороны линия волос ниже
PART = 0.032   # пробор чуть сбоку от центра (+X — левая сторона персонажа)


def hairline(rel, front, back, sweep=SWEEP):
    """Высота линии роста волос (относительно центра головы) в точке rel."""
    t = max(-1.0, min(1.0, rel.y / HEAD_R.y))  # −1 лицо … +1 затылок
    side = abs(rel.x) / HEAD_R.x
    face = (1 - t) / 2
    # чёлка уходит наискосок: от пробора вниз к противоположному виску
    slant = sweep * max(-1.0, min(1.0, rel.x / HEAD_R.x)) * face
    return front + (back - front) * (t + 1) / 2 + 0.03 * max(0.0, side - 0.55) * (1 - abs(t)) + slant


def strands(v, R, part=PART, n=26, amp=0.03):
    """Рельеф прядей: гребни расходятся от макушки/пробора, к макушке сходят на нет."""
    rel = v.co - HEAD_C
    h = rel.z / R.z
    w = max(0.0, min(1.0, (0.92 - h) / 0.5))
    w = w * w * (3 - 2 * w)
    az = math.atan2(rel.y - 0.02, rel.x - part)
    ridge = math.sin(n * az) * 0.6 + math.sin(n * 0.5 * az + 1.3) * 0.4
    k = 1 + amp * w * ridge
    # пробор — неглубокая бороздка от лба к макушке
    if rel.y < 0.02 and h > 0.35:
        g = max(0.0, 1 - abs(rel.x - part) / 0.008)
        k -= 0.03 * g * g
    v.co = HEAD_C + rel * k


def hair_shell(puff=1.08, front=0.035, back=-0.085, long=0.0, flat_top=1.0, sweep=SWEEP, ridges=26):
    """Волосы — оболочка вокруг головы, обрезанная по линии роста. Край ставится точно на кривую
    (гладкая линия без зубцов) и подворачивается внутрь головы. long > 0 — волосы стекают по спине."""
    R = HEAD_R * puff
    o = ellipsoid(HEAD_C, R, segs=96, rings=44)
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)  # вершины — в координатах головы
    keep_long = lambda rel: long and rel.y > -0.01
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not keep_long(v.co - HEAD_C) and (v.co - HEAD_C).z < hairline(v.co - HEAD_C, front, back, sweep)], context="VERTS")
    border = [e for e in bm.edges if e.is_boundary]
    bverts = {v for e in border for v in e.verts}
    # край — ровно на линию роста, по той же «долготе»
    for v in bverts:
        rel = v.co - HEAD_C
        az = math.atan2(rel.y / R.y, rel.x / R.x)
        for _ in range(3):
            zc = max(-R.z * 0.98, min(R.z * 0.98, hairline(rel, front, back, sweep)))
            r = math.sqrt(max(0.0, 1 - (zc / R.z) ** 2))
            rel = Vector((math.cos(az) * r * R.x, math.sin(az) * r * R.y, zc))
        v.co = HEAD_C + rel
    for v in bm.verts:
        if v not in bverts:
            strands(v, R, n=ridges)
    # подворот: край уходит внутрь головы — видна толщина волос, изнанки не видно
    ext = bmesh.ops.extrude_edge_only(bm, edges=border)
    for v in [g for g in ext["geom"] if isinstance(g, bmesh.types.BMVert)]:
        v.co = HEAD_C + (v.co - HEAD_C) * 0.86
    if long:
        for v in bm.verts:
            rel = v.co - HEAD_C
            if rel.y > -0.01 and rel.z < 0.02:
                k = min(1.0, (rel.y + 0.01) / 0.1)
                k = k * k * (3 - 2 * k)
                depth = (0.02 - rel.z) / (R.z + 0.02)
                v.co = HEAD_C + Vector((rel.x * (1 + 0.08 * k * depth), rel.y + 0.035 * k * depth, rel.z - long * k * depth))
    if flat_top != 1.0:
        for v in bm.verts:
            if v.co.z - HEAD_C.z > 0.06:
                v.co.z = HEAD_C.z + (v.co.z - HEAD_C.z) * flat_top
    bm.normal_update()
    bm.to_mesh(o.data)
    bm.free()
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def hair_cap(thick=0.0, front=0.035, back=-0.085, puff=1.08, sweep=SWEEP):
    return hair_shell(puff=puff, front=front, back=back, sweep=sweep)


def tube(points, radii, name_mat=TINT, res=10):
    """Сужающаяся трубка по точкам (хвост, пряди)."""
    cu = bpy.data.curves.new("tube", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = 1.0
    cu.bevel_resolution = 3
    cu.resolution_u = res
    sp = cu.splines.new("NURBS")
    sp.points.add(len(points) - 1)
    for p, co, r in zip(sp.points, points, radii):
        p.co = (*co, 1.0)
        p.radius = r
    sp.use_endpoint_u = True
    sp.order_u = 3
    o = bpy.data.objects.new("tube", cu)
    scene.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.convert(target="MESH")
    o = bpy.context.active_object
    return finish(o, name_mat)


def torus(center, major, minor, rot=(0, 0, 0), mat=TINT, segs=40, ring=10):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=segs, minor_segments=ring, location=center, rotation=rot)
    return finish(bpy.context.active_object, mat)


def remesh_blob(o, voxel=0.007, ratio=0.35):
    r = o.modifiers.new("remesh", "REMESH")
    r.mode = "VOXEL"
    r.voxel_size = voxel
    o.modifiers.new("smooth", "SMOOTH").iterations = 3
    d = o.modifiers.new("dec", "DECIMATE")
    d.ratio = ratio
    apply_mods(o)
    return finish(o, TINT)


def tail():
    """Хвост: несколько прядей, слегка закрученных, сплавлены в одну объёмную форму"""
    lock = []
    for i in range(5):
        a = i / 5 * math.tau
        ox, oy = math.cos(a) * 0.012, math.sin(a) * 0.01
        pts, rad = [], []
        for j in range(7):
            t = j / 6
            tw = a + t * 1.4
            spread = 0.012 + 0.012 * math.sin(t * math.pi)
            pts.append((math.cos(tw) * spread + ox * (1 - t), 0.11 + 0.08 * math.sin(t * 1.7) + oy * (1 - t), 0.17 - t * 0.31 + 0.03 * math.sin(t * 3.1)))
            rad.append((0.019 - 0.016 * t) * (1.0 + 0.4 * math.sin(t * math.pi)))
        lock.append(tube(pts, rad, res=8))
    t = join(lock, "tail")
    return remesh_blob(t, voxel=0.004, ratio=0.3)


parts = []

# 1. Пучок на макушке (как сейчас)
parts.append(join([
    hair_cap(),
    ellipsoid((0, 0.06, 0.22), (0.052, 0.05, 0.048)),
    torus((0, 0.045, 0.19), 0.03, 0.009, rot=(math.radians(-55), 0, 0)),
], "hair_bun"))

# 2. Высокий хвост
parts.append(join([
    hair_cap(),
    torus((0, 0.1, 0.165), 0.022, 0.009, rot=(math.radians(60), 0, 0)),
    tail(),
], "hair_ponytail"))

# 3. Короткая стрижка с чёлкой набок
parts.append(join([hair_shell(puff=1.07, front=0.03, back=-0.045, sweep=0.035, ridges=30)], "hair_short"))

# 4. Коса по спине
braid = [hair_cap(back=-0.1)]
for i in range(10):
    t = i / 9
    braid.append(ellipsoid((0.012 * (1 if i % 2 else -1), 0.12 + 0.015 * math.sin(t * 2.2), 0.03 - t * 0.3), (0.034 - 0.012 * t, 0.028 - 0.008 * t, 0.042 - 0.012 * t), segs=14, rings=10))
braid.append(torus((0, 0.125, -0.285), 0.012, 0.006, rot=(0, 0, 0)))
parts.append(join(braid, "hair_braid"))

# 5. Длинные распущенные — до лопаток
parts.append(join([hair_shell(puff=1.09, long=0.17)], "hair_long"))

# 6. Кудри (объёмная копна): много шариков → единая форма
curls = []
import random

random.seed(7)
for _ in range(70):
    th = random.uniform(0, math.tau)
    ph = random.uniform(0, math.radians(105))
    d = Vector((math.sin(ph) * math.cos(th), math.sin(ph) * math.sin(th), math.cos(ph)))
    if d.y < -0.55 and d.z < 0.55:  # лицо открыто
        continue
    c = HEAD_C + Vector((d.x * HEAD_R.x * 1.2, d.y * HEAD_R.y * 1.2, d.z * HEAD_R.z * 1.15 + 0.01))
    curls.append(ellipsoid(c, (0.04,) * 3, segs=12, rings=8))
blob = join([hair_cap(thick=0.02, puff=1.1)] + curls, "hair_curly")
parts.append(remesh_blob(blob))

# 7. Два пучка
parts.append(join([
    hair_cap(),
    ellipsoid((0.075, 0.02, 0.195), (0.042, 0.04, 0.04)),
    ellipsoid((-0.075, 0.02, 0.195), (0.042, 0.04, 0.04)),
], "hair_twinbuns"))

# 8. Короткая мужская стрижка: плотно к голове, открытый лоб, виски короче
parts.append(join([hair_shell(puff=1.058, front=0.08, back=-0.075, sweep=0.0, ridges=34)], "hair_crew"))

# 9. Кок: короткие виски, объём надо лбом, зачёс назад-вбок
quiff = hair_shell(puff=1.065, front=0.055, back=-0.07, sweep=0.012, ridges=30)
top = ellipsoid((0.012, -0.045, 0.2), (0.082, 0.085, 0.038), segs=40, rings=20)
front_lock = ellipsoid((0.02, -0.095, 0.175), (0.07, 0.04, 0.034), segs=32, rings=16)
qb = join([quiff, top, front_lock], "hair_quiff")
parts.append(qb)

# ---------- аксессуары ----------
band = torus((0, -0.004, 0.14), 0.123, 0.01, rot=(math.radians(-20), 0, 0), mat=CLAY, segs=48)
band.scale = (0.96, 1.0, 1.0)
parts.append(join([band], "acc_headband"))

glass = []
for k in (1, -1):
    glass.append(torus((0.04 * k, -0.123, 0.105), 0.027, 0.0035, rot=(math.radians(90), 0, 0), mat=INK, segs=28, ring=6))
    glass.append(tube([(0.067 * k, -0.118, 0.108), (0.1 * k, -0.07, 0.11), (0.108 * k, 0.0, 0.1)], [0.003, 0.003, 0.003], name_mat=INK, res=4))
glass.append(tube([(-0.013, -0.125, 0.108), (0, -0.128, 0.112), (0.013, -0.125, 0.108)], [0.003] * 3, name_mat=INK, res=4))
parts.append(join(glass, "acc_glasses"))

hoops = [torus((0.108 * k, -0.005, 0.055), 0.013, 0.0022, rot=(0, math.radians(90), 0), mat=GOLD, segs=24, ring=6) for k in (1, -1)]
parts.append(join(hoops, "acc_earrings"))

flower = []
for ring, (n, r, tilt, size) in enumerate([(8, 0.024, 50, 0.022), (6, 0.013, 25, 0.017)]):
    for i in range(n):
        a = i / n * math.tau + ring * 0.4
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=1)
        p = bpy.context.active_object
        p.scale = (size * 0.55, size, size * 0.22)
        p.rotation_euler = (math.radians(tilt), 0, a - math.pi / 2)
        p.location = (math.cos(a) * r, math.sin(a) * r, 0)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        flower.append(finish(p, PETAL))
flower.append(ellipsoid((0, 0, 0.006), (0.009,) * 3, segs=10, rings=6, mat=PISTIL))
fl = join(flower, "acc_flower")
# цветок за правым ухом (−X), раскрыт наружу-вбок
fl.rotation_euler = (0, math.radians(-75), 0)
fl.location = (-0.112, 0.035, 0.135)
bpy.context.view_layer.objects.active = fl
bpy.ops.object.select_all(action="DESELECT")
fl.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
parts.append(fl)

# ---------- проверка и экспорт ----------
stats = {}
for o in parts:
    o.data.calc_loop_triangles()
    stats[o.name] = len(o.data.loop_triangles)
print("PARTS", stats)

bpy.ops.object.select_all(action="DESELECT")
for o in parts:
    o.select_set(True)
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

# ---------- превью: голова + все причёски в ряд ----------
if PREVIEW:
    skin = material("skin", srgb("#e9c3a4"), 0.55)
    TINT.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*srgb("#3a2a22"), 1)
    for i, o in enumerate(parts):
        col, row = i % 6, i // 6
        off = Vector(((col - 2.5) * 0.36, 0, -row * 0.5))
        o.location = off
        h = ellipsoid(HEAD_C + off, HEAD_R, mat=skin)
        h.name = "head_" + o.name
        bpy.ops.mesh.primitive_cylinder_add(radius=0.045, depth=0.1, location=HEAD_C + off + Vector((0, 0, -0.14)))
        finish(bpy.context.active_object, skin)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    cam.location = (1.6, -2.6, 0.2)
    cam.rotation_euler = (math.radians(86), 0, math.radians(32))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 2.3
    cam.data.shift_y = -0.02
    scene.camera = cam
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3.5
    sun.rotation_euler = (math.radians(50), math.radians(10), math.radians(-30))
    scene.collection.objects.link(sun)
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.9, 0.88, 0.84, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.8
    scene.world = world
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1400
    scene.render.resolution_y = 700
    scene.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
    print("PREVIEW", PREVIEW)
