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
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else "body.glb"
PREVIEW = argv[1] if len(argv) > 1 and argv[1] != "-" else None
MALE = len(argv) > 2 and argv[2] == "male"  # мужское тело: те же суставы, другая форма

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def B(x, y, z):
    """three.js → Blender (Z вверх, лицо в −Y)"""
    return Vector((x, -z, y))


shapes = []
bucket = shapes  # куда складываются формы: тело или кисти (их сплавляем мельче)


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
    bucket.append(o)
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
    bucket.append(o)
    sphere(a, ra)
    sphere(b, rb)


# ---------- корпус: одна поверхность по сечениям ----------
# (y, полуширина, глубина вперёд, глубина назад, сдвиг вперёд) — спереди грудь/живот, сзади лопатки/поясница/ягодицы
TORSO = [
    (0.785, 0.085, 0.045, 0.05, -0.012),
    (0.82, 0.152, 0.072, 0.086, -0.014),
    (0.87, 0.157, 0.078, 0.1, -0.014),
    (0.93, 0.148, 0.08, 0.088, -0.01),
    (0.99, 0.128, 0.08, 0.07, -0.002),
    (1.045, 0.114, 0.079, 0.066, 0.002),
    (1.1, 0.118, 0.083, 0.072, 0.002),
    (1.17, 0.128, 0.093, 0.083, 0.0),
    (1.24, 0.136, 0.098, 0.086, 0.0),
    (1.295, 0.142, 0.088, 0.082, -0.004),
    (1.34, 0.128, 0.072, 0.076, -0.01),
    (1.372, 0.095, 0.058, 0.064, -0.012),
    (1.4, 0.058, 0.046, 0.05, -0.012),
    (1.415, 0.03, 0.03, 0.03, -0.012),
]
if MALE:
    # шире плечи и грудная клетка, уже таз, талия почти прямая, грудь плоская
    TORSO = [
        (0.785, 0.085, 0.045, 0.05, -0.012),
        (0.82, 0.142, 0.07, 0.08, -0.014),
        (0.87, 0.138, 0.076, 0.086, -0.014),
        (0.93, 0.132, 0.08, 0.078, -0.01),
        (0.99, 0.127, 0.079, 0.072, -0.002),
        (1.045, 0.13, 0.08, 0.074, 0.002),
        (1.1, 0.142, 0.086, 0.08, 0.002),
        (1.17, 0.158, 0.096, 0.09, 0.0),
        (1.24, 0.167, 0.104, 0.094, 0.0),
        (1.295, 0.17, 0.096, 0.09, -0.004),
        (1.34, 0.15, 0.076, 0.082, -0.01),
        (1.372, 0.104, 0.06, 0.068, -0.012),
        (1.4, 0.064, 0.05, 0.054, -0.012),
        (1.415, 0.034, 0.034, 0.034, -0.012),
    ]


def loft(sections, n=40, exp=2.25):
    """Замкнутая поверхность по эллиптическим (слегка «квадратным») сечениям"""
    bm = bmesh.new()
    rings = []
    for (y, w, df, db, z) in sections:
        ring = []
        for i in range(n):
            t = 2 * math.pi * i / n
            c, sn = math.cos(t), math.sin(t)
            x = w * math.copysign(abs(c) ** (2 / exp), c)
            zz = (df if sn > 0 else db) * math.copysign(abs(sn) ** (2 / exp), sn)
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
    bucket.append(o)


loft(TORSO)
for s in (1, -1):
    if MALE:
        ellipsoid((0.058 * s, 0.865, -0.045), (0.06, 0.068, 0.052))  # ягодицы
        cone((0.02 * s, 1.395, -0.02), (0.15 * s, 1.355, -0.012), 0.05, 0.05)  # трапеция
        ellipsoid((0.062 * s, 1.262, 0.058), (0.072, 0.05, 0.03))  # грудные мышцы — плоские и широкие
        ellipsoid((0.082 * s, 1.24, -0.052), (0.062, 0.085, 0.038))  # лопатки
        ellipsoid((0.165 * s, 1.34, 0), (0.066, 0.06, 0.06))  # дельта
    else:
        ellipsoid((0.062 * s, 0.86, -0.05), (0.066, 0.075, 0.058))  # ягодицы
        cone((0.02 * s, 1.392, -0.02), (0.14 * s, 1.352, -0.012), 0.042, 0.044)  # трапеция
        ellipsoid((0.065 * s, 1.235, 0.045), (0.06, 0.05, 0.05))  # грудь — мягко
        ellipsoid((0.075 * s, 1.24, -0.05), (0.055, 0.08, 0.035))  # лопатки
        ellipsoid((0.16 * s, 1.34, 0), (0.058, 0.052, 0.052))  # дельта
cone((0, 1.33, -0.01), (0, 1.5, 0.0), 0.064 if MALE else 0.056, 0.052 if MALE else 0.047)  # шея
# канон Дорифора: голова = 1/7 роста. Голову строим в прежних мерах и масштабируем вокруг сустава head
HEAD_K = float(os.environ.get("YOGI_HEAD_K", "1.06"))  # = HEAD_K в body.ts)
HEAD_PIVOT = B(0, 1.46, 0)
_head0 = len(bucket)
ellipsoid((0, 1.56, 0.005), (0.1064, 0.1176, 0.112), 32, 20)  # голова (как у манекена — причёски садятся так же)
if MALE:
    ellipsoid((0, 1.5, 0.03), (0.084, 0.062, 0.074))  # челюсть шире и ниже
else:
    ellipsoid((0, 1.505, 0.03), (0.075, 0.058, 0.07))  # челюсть: лицо сужается к подбородку
# черты лица — мягкий рельеф (глаза, брови, рот нарисованы шейдером спереди — рельеф их не сдвигает)
M = 1.15 if MALE else 1.0
cone((0, 1.575, 0.103), (0, 1.542, 0.115), 0.0065 * M, 0.0085 * M)  # спинка носа
ellipsoid((0, 1.537, 0.117), (0.0115 * M, 0.011, 0.012))  # кончик носа
for s in (1, -1):
    sphere((0.0095 * M * s, 1.535, 0.106), 0.0078 * M)  # крылья носа
    ellipsoid((0.034 * s, 1.583, 0.099), (0.026, 0.0085 * M, 0.012))  # надбровные дуги
    ellipsoid((0.05 * s, 1.54, 0.078), (0.03, 0.018, 0.024))  # скулы
ellipsoid((0, 1.519, 0.103), (0.016, 0.0055, 0.009))  # верхняя губа
ellipsoid((0, 1.507, 0.101), (0.0135, 0.0058, 0.009))  # нижняя губа
ellipsoid((0, 1.484, 0.084), (0.022 * M, 0.017 * M, 0.017))  # подбородок
for s in (1, -1):
    ellipsoid((0.104 * s, 1.552, -0.004), (0.011, 0.027, 0.017))  # уши
_S = Matrix.Translation(HEAD_PIVOT) @ Matrix.Scale(HEAD_K, 4) @ Matrix.Translation(-HEAD_PIVOT)
for o in bucket[_head0:]:
    o.matrix_world = _S @ o.matrix_world

# ---------- руки ----------
A = 1.14 if MALE else 1.0  # толщина рук
for s in (1, -1):
    cone((0.158 * s, 1.345, 0), (0.415 * s, 1.345, 0), 0.044 * A, 0.034 * A)  # плечо
    ellipsoid((0.285 * s, 1.345, 0.01), (0.075, 0.035 * A, 0.036 * A))  # бицепс/трицепс
    cone((0.415 * s, 1.345, 0), (0.645 * s, 1.345, 0), 0.036 * A, 0.026 * A)  # предплечье
    ellipsoid((0.48 * s, 1.345, 0), (0.07, 0.038 * A, 0.036 * A))
    ellipsoid((0.683 * s, 1.345, 0), (0.04, 0.017, 0.033))  # запястье и основание ладони

# ---------- ноги ----------
for s in (1, -1):
    cone((0.085 * s, 0.84, -0.004), (0.085 * s, 0.46, 0), 0.074 if MALE else 0.077, 0.05 if MALE else 0.048)  # бедро
    ellipsoid((0.088 * s, 0.68, 0.018), (0.062, 0.15, 0.055))  # квадрицепс
    sphere((0.085 * s, 0.46, 0.006), 0.049)  # колено
    cone((0.085 * s, 0.46, 0), (0.085 * s, 0.07, 0), 0.046, 0.029)  # голень
    ellipsoid((0.086 * s, 0.335, -0.014), (0.044, 0.1, 0.042))  # икра
    # стопа: щиколотка с косточками, пятка, подъём, плюсна; пальцы — ниже, мелкой сеткой
    ellipsoid((0.085 * s, 0.064, -0.004), (0.026, 0.028, 0.024))  # щиколотка
    sphere((0.085 * s - 0.021 * s, 0.066, -0.004), 0.0125)  # внутренняя косточка (выше)
    sphere((0.085 * s + 0.023 * s, 0.054, -0.012), 0.0115)  # наружная косточка (ниже, сзади)
    ellipsoid((0.085 * s, 0.024, -0.026), (0.026, 0.026, 0.032))  # пятка
    cone((0.085 * s, 0.05, -0.008), (0.088 * s, 0.03, 0.08), 0.031, 0.024)  # подъём
    ellipsoid((0.089 * s, 0.022, 0.035), (0.036, 0.024, 0.07))  # свод и наружный край
    ellipsoid((0.087 * s, 0.017, 0.098), (0.042, 0.017, 0.03))  # подушечка под пальцами

# ---------- кисти: ладонь вниз (как в T-позе VRM), пальцы вдоль +X ----------
hands = []
bucket = hands
FINGER_K = 1.15  # пальцы длиннее: размах рук ≈ росту, как у Дорифора
for s in (1, -1):
    ellipsoid((0.694 * s, 1.345, 0.002), (0.051, 0.0155, 0.037))  # ладонь (канон: кисть = 1/10 роста)
    # пальцы: (сдвиг вперёд по z, длина), чуть согнуты вниз
    for z, ln, r in ((0.026, 0.072, 0.0082), (0.0085, 0.08, 0.0086), (-0.009, 0.075, 0.0082), (-0.026, 0.06, 0.0074)):
        x0 = 0.73
        ln *= FINGER_K
        mid = (x0 + ln * 0.55) * s
        cone((x0 * s, 1.346, z), (mid, 1.344, z * 1.04), r, r * 0.92)
        cone((mid, 1.344, z * 1.04), ((x0 + ln) * s, 1.336, z * 1.06), r * 0.92, r * 0.8)
    # большой палец: от основания ладони вперёд и в сторону
    cone((0.668 * s, 1.341, 0.028), (0.7 * s, 1.338, 0.052), 0.0115, 0.0098)
    cone((0.7 * s, 1.338, 0.052), (0.728 * s, 1.336, 0.062), 0.0098, 0.0082)
    # пальцы ног: большой — к середине тела, остальные короче к краю
    for dx, z0, ln, r in ((-0.022, 0.104, 0.05, 0.0118), (-0.004, 0.106, 0.036, 0.0084),
                          (0.009, 0.102, 0.032, 0.008), (0.021, 0.096, 0.027, 0.0075), (0.032, 0.088, 0.022, 0.0068)):
        x = (0.087 + dx) * s
        y0 = 0.012 + (0.0015 if r > 0.01 else 0.0)
        mid = z0 + ln * 0.55
        cone((x, y0 + 0.002, z0), (x + 0.001 * s * (dx > 0), y0 + 0.001, mid), r, r * 0.95)
        cone((x + 0.001 * s * (dx > 0), y0 + 0.001, mid), (x + 0.002 * s * (dx > 0), y0 - 0.0015, z0 + ln), r * 0.95, r * 0.86)


def fuse(objs, name, voxel, iters, max_tris):
    """Сплавить формы в одну гладкую поверхность: voxel remesh → сглаживание → упрощение"""
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    rm = o.modifiers.new("remesh", "REMESH")
    rm.mode = "VOXEL"
    rm.voxel_size = voxel
    rm.adaptivity = 0
    sm = o.modifiers.new("smooth", "LAPLACIANSMOOTH")
    sm.iterations = iters
    sm.lambda_factor = 0.6
    sm.use_volume_preserve = True
    dec = o.modifiers.new("decimate", "DECIMATE")
    dec.decimate_type = "COLLAPSE"
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    tris = len(o.evaluated_get(deps).data.polygons) * 2
    dec.ratio = min(1.0, max_tris / max(1, tris))
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)
    # после упрощения — лёгкое сглаживание, чтобы не было острых складок
    sm2 = o.modifiers.new("smooth2", "LAPLACIANSMOOTH")
    sm2.iterations = 3
    sm2.lambda_factor = 0.4
    sm2.use_volume_preserve = True
    bpy.ops.object.modifier_apply(modifier=sm2.name)
    # чистка: слить совпадающие вершины, убрать вырожденные треугольники, развернуть нормали наружу
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0004)
    bmesh.ops.dissolve_degenerate(bm, dist=0.0002, edges=bm.edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    nm = sum(1 for e in bm.edges if not e.is_manifold)
    bm.to_mesh(o.data)
    bm.free()
    print("FUSE", name, "non-manifold edges", nm)
    return o


# ---------- сплавить в одну поверхность ----------
main = fuse(shapes, "body", 0.0055, 25, 15000)
fingers = fuse(hands, "hands", 0.002, 8, 7000)
# пальцы — отдельная, более мелкая поверхность; основание прячется в ладони тела
bpy.ops.object.select_all(action="DESELECT")
main.select_set(True)
fingers.select_set(True)
bpy.context.view_layer.objects.active = main
bpy.ops.object.join()
body = bpy.context.active_object
bpy.ops.object.shade_smooth()

# ---------- мерки: сверка с каноном (голова 1/7 роста, пупок на H/φ, пах на H/2, размах рук = росту) ----------
_v = [Vector((p.co.x, p.co.z, -p.co.y)) for p in body.data.vertices]  # обратно в оси three.js
_top = max(p.y for p in _v)
_chin = min((p.y for p in _v if abs(p.x) < 0.015 and p.z > 0.072 and 1.38 < p.y < 1.55), default=0)
_crotch = min((p.y for p in _v if abs(p.x) < 0.006 and 0.5 < p.y < 1.0), default=0)
_span = max(abs(p.x) for p in _v) * 2
print("MEASURE H=%.3f head=%.3f heads=%.2f crotch/H=%.3f span/H=%.3f navel(H/phi)=%.3f" % (
    _top, _top - _chin, _top / (_top - _chin), _crotch / _top, _span / _top, _top / 1.618034))

mat = bpy.data.materials.new("skin")
mat.use_nodes = True
mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.82, 0.6, 0.46, 1)
mat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.6
body.data.materials.append(mat)

# ---------- риг: скелет манекена, веса кожи считает Blender (bone heat) ----------
# суставы T-позы как в mannequin.ts (three.js: Y вверх, лицо +Z, левая сторона +X)
J = {"hips": (0, 0.92, 0), "spine": (0, 1.0, 0), "chest": (0, 1.14, 0), "upperChest": (0, 1.26, 0),
     "neck": (0, 1.39, 0), "head": (0, 1.46, 0)}
for side, k in (("left", 1), ("right", -1)):
    J[side + "Shoulder"] = (0.035 * k, 1.345, 0)
    J[side + "UpperArm"] = (0.155 * k, 1.345, 0)
    J[side + "LowerArm"] = (0.415 * k, 1.345, 0)
    J[side + "Hand"] = (0.655 * k, 1.345, 0)
    J[side + "UpperLeg"] = (0.085 * k, 0.87, 0)
    J[side + "LowerLeg"] = (0.085 * k, 0.46, 0)
    J[side + "Foot"] = (0.085 * k, 0.05, 0)
# кости только для расчёта весов: [голова, хвост] — от сустава к следующему (у таза — от паха до поясницы)
SEG = {"hips": ((0, 0.83, -0.01), J["spine"]), "spine": (J["spine"], J["chest"]), "chest": (J["chest"], J["upperChest"]),
       "upperChest": (J["upperChest"], J["neck"]), "neck": (J["neck"], J["head"]), "head": (J["head"], (0, 1.46 + 0.2 * HEAD_K, 0))}
for side, k in (("left", 1), ("right", -1)):
    n = lambda b: side + b
    SEG[n("Shoulder")] = (J[n("Shoulder")], J[n("UpperArm")])
    SEG[n("UpperArm")] = (J[n("UpperArm")], J[n("LowerArm")])
    SEG[n("LowerArm")] = (J[n("LowerArm")], J[n("Hand")])
    SEG[n("Hand")] = (J[n("Hand")], (0.78 * k, 1.345, 0))
    SEG[n("UpperLeg")] = (J[n("UpperLeg")], J[n("LowerLeg")])
    SEG[n("LowerLeg")] = (J[n("LowerLeg")], J[n("Foot")])
    SEG[n("Foot")] = (J[n("Foot")], (0.087 * k, 0.015, 0.15))
PARENT = {"spine": "hips", "chest": "spine", "upperChest": "chest", "neck": "upperChest", "head": "neck"}
for side in ("left", "right"):
    PARENT.update({side + "Shoulder": "upperChest", side + "UpperArm": side + "Shoulder", side + "LowerArm": side + "UpperArm",
                   side + "Hand": side + "LowerArm", side + "UpperLeg": "hips", side + "LowerLeg": side + "UpperLeg",
                   side + "Foot": side + "LowerLeg"})

arm_data = bpy.data.armatures.new("rig")
rig = bpy.data.objects.new("rig", arm_data)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
eb = {}
for name, (h, t) in SEG.items():
    b = arm_data.edit_bones.new(name)
    b.head = B(*h)
    b.tail = B(*t)
    eb[name] = b
for name, par in PARENT.items():
    eb[name].parent = eb[par]
bpy.ops.object.mode_set(mode="OBJECT")
bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.parent_set(type="ARMATURE_AUTO")
# сгладить веса по соседям и оставить 4 сильнейших кости на вершину
bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.mode_set(mode="WEIGHT_PAINT")
bpy.ops.object.vertex_group_smooth(group_select_mode="ALL", factor=0.5, repeat=3)
bpy.ops.object.vertex_group_limit_total(group_select_mode="ALL", limit=4)
bpy.ops.object.vertex_group_normalize_all(lock_active=False)
bpy.ops.object.mode_set(mode="OBJECT")
empty = sum(1 for v in body.data.vertices if not any(g.weight > 1e-4 for g in v.groups))
print("RIG groups", len(body.vertex_groups), "unweighted verts", empty)

# ---------- корректирующие формы: как кожа должна выглядеть на сильном сгибе ----------
# Сустав ставится в позу, кожа после скиннинга (дуальные кватернионы, как в приложении) сглаживается
# Corrective Smooth — он убирает сплющивания и бугры, сохраняя рельеф. Разница, переведённая обратно
# в T-позу, — форма (shape key). В приложении она включается по углу сустава.
# [кость, ось three.js, угол] — для левой стороны; правая — зеркально (y и z с обратным знаком)
CORR = [("UpperLeg", "x", -1.6), ("UpperLeg", "z", 1.0), ("LowerLeg", "x", 2.4),
        ("UpperArm", "z", -1.3), ("UpperArm", "z", 1.4), ("LowerArm", "y", -2.0)]
from mathutils import Matrix, Quaternion
arm_mod = next(m for m in body.modifiers if m.type == "ARMATURE")
arm_mod.use_deform_preserve_volume = True
cs = body.modifiers.new("cs", "CORRECTIVE_SMOOTH")
cs.smooth_type = "LENGTH_WEIGHTED"
cs.iterations = 12
cs.factor = 0.5
cs.rest_source = "ORCO"
cs.use_pin_boundary = False
C = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))  # three.js → Blender
rest_co = [v.co.copy() for v in body.data.vertices]
gname = {g.index: g.name for g in body.vertex_groups}
vweights = [[(gname[g.group], g.weight) for g in v.groups if g.weight > 1e-4] for v in body.data.vertices]
shapes_out = []
for side, k in (("left", 1), ("right", -1)):
    for bn, axis, ang in CORR:
        bone = side + bn
        a = ang if axis == "x" else ang * k
        ax3 = Vector({"x": (1, 0, 0), "y": (0, 1, 0), "z": (0, 0, 1)}[axis])
        Rb = (C @ Matrix.Rotation(a, 3, ax3) @ C.inverted()).to_4x4()
        pb = rig.pose.bones[bone]
        h = pb.bone.head_local
        pb.matrix = Matrix.Translation(h) @ Rb @ Matrix.Translation(-h) @ pb.bone.matrix_local
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        ev = body.evaluated_get(dg)
        tgt = [v.co.copy() for v in ev.data.vertices]
        # матрицы деформации костей (пространство арматуры = мир, арматура в нуле)
        dm = {p.name: p.matrix @ p.bone.matrix_local.inverted() for p in rig.pose.bones}
        dq = {}
        for nm, m in dm.items():
            q = m.to_quaternion()
            t = m.translation
            d = Quaternion((0.0, t.x, t.y, t.z)) @ q
            dq[nm] = (q, Quaternion((0.5 * d.w, 0.5 * d.x, 0.5 * d.y, 0.5 * d.z)))
        near = {bone, PARENT.get(bone, "")}
        delta = {}
        for i, ws in enumerate(vweights):
            if not any(n in near and w > 0.01 for n, w in ws):
                continue
            r0 = dq[ws[0][0]][0]
            qr = Quaternion((0, 0, 0, 0))
            qd = Quaternion((0, 0, 0, 0))
            for n, w in ws:
                q, d = dq[n]
                if q.dot(r0) < 0:
                    w = -w
                qr = Quaternion((qr.w + q.w * w, qr.x + q.x * w, qr.y + q.y * w, qr.z + q.z * w))
                qd = Quaternion((qd.w + d.w * w, qd.x + d.x * w, qd.y + d.y * w, qd.z + d.z * w))
            ln = qr.magnitude
            qr = Quaternion((qr.w / ln, qr.x / ln, qr.y / ln, qr.z / ln))
            qd = Quaternion((qd.w / ln, qd.x / ln, qd.y / ln, qd.z / ln))
            tq = qd @ qr.conjugated()
            t = Vector((2 * tq.x, 2 * tq.y, 2 * tq.z))
            back = qr.conjugated() @ (tgt[i] - t)
            dv = back - rest_co[i]
            if dv.length > 0.0006:
                delta[i] = dv
        name = "cs|%s|%s|%.3f" % (bone, axis, a)
        shapes_out.append((name, delta))
        print("CORR", name, "verts", len(delta), "max", round(max((d.length for d in delta.values()), default=0), 4))
        pb.matrix = pb.bone.matrix_local
        for p in rig.pose.bones:
            p.matrix_basis = Matrix()
        bpy.context.view_layer.update()
body.modifiers.remove(cs)
# ---------- сгиб пальцев: каждый палец дугой к ладони (ладонь в T-позе смотрит вниз) ----------
# мизинец сгибается сильнее указательного; большой палец не трогаем. В приложении сила — от позы.
import math
X0, Y0, RB = 0.73, 1.346, 0.05 * FINGER_K
for side, k in (("leftHand", 1), ("rightHand", -1)):
    delta = {}
    for i, co in enumerate(rest_co):
        x, y, z = co.x * k, co.z, -co.y  # Blender → three.js, зеркально для правой
        d = x - X0
        if d <= 0 or abs(y - Y0) > 0.03 or abs(z) > 0.045:
            continue
        wz = 1.0 - min(1.0, max(0.0, (abs(z) - 0.032) / 0.01))
        if wz <= 0:
            continue
        Rr = RB / (1.0 + 0.5 * (0.026 - z) / 0.052)  # к мизинцу радиус меньше — сгиб сильнее
        h = y - Y0
        phi = min(d / Rr, 1.75)
        r = Rr + h
        nx = X0 + r * math.sin(phi)
        ny = Y0 - Rr + r * math.cos(phi)
        nx = x + (nx - x) * wz
        ny = y + (ny - y) * wz
        dv = Vector(((nx - x) * k, 0.0, ny - y))
        if dv.length > 0.0003:
            delta[i] = dv
    shapes_out.append(("hand|%s|curl" % side, delta))
    print("CURL", side, len(delta))
body.shape_key_add(name="Basis", from_mix=False)
for name, delta in shapes_out:
    sk = body.shape_key_add(name=name, from_mix=False)
    for i, dv in delta.items():
        sk.data[i].co = rest_co[i] + dv

body.data.calc_loop_triangles()
bb = [body.matrix_world @ Vector(c) for c in body.bound_box]
print("BODY verts", len(body.data.vertices), "tris", len(body.data.loop_triangles),
      "z", round(min(v.z for v in bb), 3), round(max(v.z for v in bb), 3))

bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
rig.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=OUT,
    export_format="GLB",
    use_selection=True,
    export_apply=False,
    export_yup=True,
    export_animations=False,
    export_skins=True,
    export_def_bones=False,
    export_morph=True,
    export_morph_normal=False,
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
