import bpy, math, os
from mathutils import Vector

ASSET = '/home/user/home-11/presentations/alshahrani-corporate-3d/assets/img'


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 48
    sc.cycles.use_denoising = True
    try:
        sc.cycles.denoiser = 'OPENIMAGEDENOISE'
    except Exception:
        pass
    sc.cycles.max_bounces = 6
    sc.cycles.glossy_bounces = 3
    sc.cycles.transparent_max_bounces = 4
    sc.cycles.caustics_reflective = False
    sc.cycles.caustics_refractive = False
    sc.cycles.blur_glossy = 1.0
    sc.cycles.light_sampling_threshold = 0.02
    sc.render.resolution_x = 1280
    sc.render.resolution_y = 720
    sc.render.film_transparent = False
    try:
        sc.view_settings.view_transform = 'AgX'
        sc.view_settings.look = 'AgX - Medium High Contrast'
    except Exception:
        sc.view_settings.view_transform = 'Filmic'
    sc.view_settings.exposure = float(os.environ.get('EXPO', '0.3'))
    sc.render.image_settings.file_format = 'JPEG'
    sc.render.image_settings.quality = 90
    return sc


# ---------------- materials ----------------

def _p(m):
    return m.node_tree.nodes.get('Principled BSDF')


def new_mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    return m


def plain(name, color, rough=0.5, metal=0.0, spec=0.5, coat=0.0):
    m = new_mat(name)
    p = _p(m)
    p.inputs['Base Color'].default_value = (*color, 1)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    if coat:
        p.inputs['Coat Weight'].default_value = coat
        p.inputs['Coat Roughness'].default_value = 0.08
    return m


def brass(name='brass', rough=0.28):
    return plain(name, (0.78, 0.56, 0.26), rough, 1.0)


def emission(name, color, strength):
    m = new_mat(name)
    nt = m.node_tree
    nt.nodes.clear()
    o = nt.nodes.new('ShaderNodeOutputMaterial')
    e = nt.nodes.new('ShaderNodeEmission')
    e.inputs['Color'].default_value = (*color, 1)
    e.inputs['Strength'].default_value = strength
    nt.links.new(e.outputs[0], o.inputs[0])
    return m


def wood(name='walnut', scale=1.0, dark=(0.045, 0.022, 0.011), light=(0.16, 0.085, 0.045), rough=0.42, coat=0.35, rot=0.0):
    """Procedural walnut: stretched noise + wave rings along local X."""
    m = new_mat(name)
    nt = m.node_tree
    N = nt.nodes
    L = nt.links
    p = _p(m)
    tc = N.new('ShaderNodeTexCoord')
    mp = N.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (0.35 * scale, 6.0 * scale, 6.0 * scale)
    mp.inputs['Rotation'].default_value = (0, 0, rot)
    L.new(tc.outputs['Object'], mp.inputs[0])
    nz = N.new('ShaderNodeTexNoise')
    nz.inputs['Scale'].default_value = 2.2
    nz.inputs['Detail'].default_value = 8
    nz.inputs['Roughness'].default_value = 0.55
    nz.inputs['Distortion'].default_value = 1.8
    L.new(mp.outputs[0], nz.inputs['Vector'])
    wv = N.new('ShaderNodeTexWave')
    wv.wave_type = 'RINGS'
    wv.inputs['Scale'].default_value = 0.9
    wv.inputs['Distortion'].default_value = 9.0
    wv.inputs['Detail'].default_value = 3
    L.new(mp.outputs[0], wv.inputs['Vector'])
    mx = N.new('ShaderNodeMix')
    mx.data_type = 'FLOAT'
    mx.inputs[0].default_value = 0.22
    L.new(nz.outputs['Fac'], mx.inputs[2])
    L.new(wv.outputs['Fac'], mx.inputs[3])
    cr = N.new('ShaderNodeValToRGB')
    cr.color_ramp.elements[0].position = 0.25
    cr.color_ramp.elements[0].color = (*dark, 1)
    cr.color_ramp.elements[1].position = 0.78
    cr.color_ramp.elements[1].color = (*light, 1)
    L.new(mx.outputs[0], cr.inputs[0])
    L.new(cr.outputs[0], p.inputs['Base Color'])
    # subtle roughness variation
    rr = N.new('ShaderNodeMapRange')
    rr.inputs['To Min'].default_value = rough - 0.08
    rr.inputs['To Max'].default_value = rough + 0.1
    L.new(nz.outputs['Fac'], rr.inputs[0])
    L.new(rr.outputs[0], p.inputs['Roughness'])
    bm = N.new('ShaderNodeBump')
    bm.inputs['Strength'].default_value = 0.05
    bm.inputs['Distance'].default_value = 0.002
    L.new(wv.outputs['Fac'], bm.inputs['Height'])
    L.new(bm.outputs[0], p.inputs['Normal'])
    p.inputs['Coat Weight'].default_value = coat
    p.inputs['Coat Roughness'].default_value = 0.12
    return m


def stone(name='marble', base=(0.82, 0.78, 0.71), vein=(0.42, 0.36, 0.30), scale=1.4, rough=0.16, tiles=None, grout=(0.5, 0.47, 0.42), vein_w=0.22, distort=14):
    m = new_mat(name)
    nt = m.node_tree
    N = nt.nodes
    L = nt.links
    p = _p(m)
    tc = N.new('ShaderNodeTexCoord')
    nz = N.new('ShaderNodeTexNoise')
    nz.inputs['Scale'].default_value = scale
    nz.inputs['Detail'].default_value = 12
    nz.inputs['Roughness'].default_value = 0.62
    nz.inputs['Distortion'].default_value = 3.5
    L.new(tc.outputs['Object'], nz.inputs['Vector'])
    wv = N.new('ShaderNodeTexWave')
    wv.inputs['Scale'].default_value = scale * 0.8
    wv.inputs['Distortion'].default_value = distort
    wv.inputs['Detail'].default_value = 6
    wv.inputs['Detail Scale'].default_value = 1.5
    L.new(nz.outputs['Color'], wv.inputs['Vector'])
    cr = N.new('ShaderNodeValToRGB')
    e = cr.color_ramp.elements
    e[0].position = 0.0
    e[0].color = (*vein, 1)
    e[1].position = vein_w
    e[1].color = (*base, 1)
    L.new(wv.outputs['Fac'], cr.inputs[0])
    col = cr.outputs[0]
    if tiles:
        br = N.new('ShaderNodeTexBrick')
        br.inputs['Scale'].default_value = tiles
        br.inputs['Mortar Size'].default_value = 0.004
        br.inputs['Brick Width'].default_value = 1.0
        br.inputs['Row Height'].default_value = 0.5
        br.offset = 0.5
        L.new(tc.outputs['Object'], br.inputs['Vector'])
        mx = N.new('ShaderNodeMix')
        mx.data_type = 'RGBA'
        L.new(br.outputs['Fac'], mx.inputs[0])
        L.new(col, mx.inputs[6])
        mx.inputs[7].default_value = (*grout, 1)
        col = mx.outputs[2]
        bm = N.new('ShaderNodeBump')
        bm.invert = True
        bm.inputs['Strength'].default_value = 0.3
        bm.inputs['Distance'].default_value = 0.002
        L.new(br.outputs['Fac'], bm.inputs['Height'])
        L.new(bm.outputs[0], p.inputs['Normal'])
    L.new(col, p.inputs['Base Color'])
    p.inputs['Roughness'].default_value = rough
    return m


def leather(name='leather', color=(0.03, 0.025, 0.022), rough=0.48):
    m = new_mat(name)
    nt = m.node_tree
    N = nt.nodes
    L = nt.links
    p = _p(m)
    p.inputs['Base Color'].default_value = (*color, 1)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Sheen Weight'].default_value = 0.0
    vo = N.new('ShaderNodeTexVoronoi')
    vo.inputs['Scale'].default_value = 220
    bm = N.new('ShaderNodeBump')
    bm.inputs['Strength'].default_value = 0.12
    bm.inputs['Distance'].default_value = 0.001
    L.new(vo.outputs['Distance'], bm.inputs['Height'])
    L.new(bm.outputs[0], p.inputs['Normal'])
    return m


def fabric(name, color, rough=0.85):
    m = plain(name, color, rough)
    p = _p(m)
    p.inputs['Sheen Weight'].default_value = 0.6
    p.inputs['Sheen Tint'].default_value = (1, 1, 1, 1)
    return m


def glass(name='glass', tint=(0.92, 0.95, 0.95), rough=0.0):
    m = new_mat(name)
    p = _p(m)
    p.inputs['Base Color'].default_value = (*tint, 1)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Transmission Weight'].default_value = 1.0
    p.inputs['IOR'].default_value = 1.45
    return m


def image_mat(name, path, emissive=0.0, metal=0.0, rough=0.35, alpha=True, tint=None):
    m = new_mat(name)
    nt = m.node_tree
    N = nt.nodes
    L = nt.links
    p = _p(m)
    tx = N.new('ShaderNodeTexImage')
    tx.image = bpy.data.images.load(path)
    tx.extension = 'CLIP'
    L.new(tx.outputs['Color'], p.inputs['Base Color'])
    if alpha:
        L.new(tx.outputs['Alpha'], p.inputs['Alpha'])
    p.inputs['Metallic'].default_value = metal
    p.inputs['Roughness'].default_value = rough
    if emissive:
        L.new(tx.outputs['Color'], p.inputs['Emission Color'])
        p.inputs['Emission Strength'].default_value = emissive
    return m


# ---------------- geometry ----------------

def link(o):
    bpy.context.scene.collection.objects.link(o)
    return o


def box(name, size, loc, mat=None, bevel=0.01, rot=(0, 0, 0), segs=3):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        b = o.modifiers.new('bev', 'BEVEL')
        b.width = bevel
        b.segments = segs
        b.limit_method = 'ANGLE'
        b.harden_normals = False
    if mat:
        o.data.materials.append(mat)
    for poly in o.data.polygons:
        poly.use_smooth = True
    return o


def cyl(name, r, h, loc, mat=None, verts=48, rot=(0, 0, 0), bevel=0.0):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, vertices=verts, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    if bevel:
        b = o.modifiers.new('bev', 'BEVEL')
        b.width = bevel
        b.segments = 3
        b.limit_method = 'ANGLE'
    bpy.ops.object.shade_auto_smooth() if hasattr(bpy.ops.object, 'shade_auto_smooth') else None
    if mat:
        o.data.materials.append(mat)
    return o


def torus(name, R, r, loc, mat=None, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, location=loc, rotation=rot, major_segments=96, minor_segments=16)
    o = bpy.context.active_object
    o.name = name
    bpy.ops.object.shade_smooth()
    if mat:
        o.data.materials.append(mat)
    return o


def sphere(name, r, loc, mat=None, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=loc, segments=48, ring_count=24)
    o = bpy.context.active_object
    o.name = name
    o.scale = scale
    bpy.ops.object.shade_smooth()
    if mat:
        o.data.materials.append(mat)
    return o


def plane(name, w, h, loc, rot, mat=None):
    bpy.ops.mesh.primitive_plane_add(size=1, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = (w, h, 1)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if mat:
        o.data.materials.append(mat)
    return o


def area_light(name, loc, rot, size, power, color=(1.0, 0.86, 0.7), shape='RECTANGLE', size_y=None, spread=180):
    d = bpy.data.lights.new(name, 'AREA')
    d.energy = power
    d.color = color
    d.shape = shape
    d.size = size
    if size_y:
        d.size_y = size_y
    d.spread = math.radians(spread)
    o = bpy.data.objects.new(name, d)
    o.location = loc
    o.rotation_euler = rot
    return link(o)


def spot(name, loc, target, power, angle=40, blend=0.6, color=(1.0, 0.82, 0.62), radius=0.03):
    d = bpy.data.lights.new(name, 'SPOT')
    d.energy = power
    d.color = color
    d.spot_size = math.radians(angle)
    d.spot_blend = blend
    d.shadow_soft_size = radius
    o = bpy.data.objects.new(name, d)
    o.location = loc
    link(o)
    look_at(o, target)
    return o


def point(name, loc, power, color=(1.0, 0.8, 0.6), radius=0.05):
    d = bpy.data.lights.new(name, 'POINT')
    d.energy = power
    d.color = color
    d.shadow_soft_size = radius
    o = bpy.data.objects.new(name, d)
    o.location = loc
    return link(o)


def look_at(o, target):
    d = Vector(target) - o.location
    o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()


def camera(loc, target, lens=35, fstop=4.0, focus=None):
    d = bpy.data.cameras.new('cam')
    d.lens = lens
    d.sensor_width = 36
    o = bpy.data.objects.new('cam', d)
    o.location = loc
    link(o)
    look_at(o, target)
    if focus:
        d.dof.use_dof = True
        d.dof.aperture_fstop = fstop
        d.dof.focus_distance = focus
    bpy.context.scene.camera = o
    return o


def world_sky(strength=0.6, sun_el=4, sun_rot=210, dusk=True):
    w = bpy.data.worlds.new('w')
    bpy.context.scene.world = w
    w.use_nodes = True
    nt = w.node_tree
    bg = nt.nodes.get('Background')
    sk = nt.nodes.new('ShaderNodeTexSky')
    try:
        sk.sky_type = 'NISHITA'
        sk.sun_elevation = math.radians(sun_el)
        sk.sun_rotation = math.radians(sun_rot)
        sk.altitude = 300
        sk.air_density = 1.6
        sk.dust_density = 2.5
    except Exception:
        pass
    nt.links.new(sk.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = strength
    return w


def fluted_wall(name, width, height, loc, mat, rot_z=0.0, pitch=0.06, depth=0.025):
    """Vertical half-round flutes, built with an array of cylinders."""
    n = int(width / pitch)
    bpy.ops.mesh.primitive_cylinder_add(radius=pitch / 2, depth=height, vertices=16, location=(0, 0, 0))
    o = bpy.context.active_object
    o.name = name
    o.scale = (1, depth / (pitch / 2), 1)
    bpy.ops.object.transform_apply(scale=True)
    bpy.ops.object.shade_smooth()
    a = o.modifiers.new('arr', 'ARRAY')
    a.count = n
    a.relative_offset_displace = (1, 0, 0)
    a.use_relative_offset = True
    o.location = (loc[0] - width / 2 + pitch / 2, loc[1], loc[2])
    if mat:
        o.data.materials.append(mat)
    par = bpy.data.objects.new(name + '_root', None)
    link(par)
    par.location = loc
    o.parent = par
    o.location = (-width / 2 + pitch / 2, 0, 0)
    par.rotation_euler = (0, 0, rot_z)
    return par


# ---------------- furniture ----------------
import random as _r


def group(name, objs, loc=(0, 0, 0), rz=0.0):
    root = bpy.data.objects.new(name, None)
    link(root)
    for o in objs:
        o.parent = root
    root.location = loc
    root.rotation_euler = (0, 0, rz)
    return root


def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        for m in list(o.modifiers):
            bpy.context.view_layer.objects.active = o
            bpy.ops.object.modifier_apply(modifier=m.name)
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    return o


_BOOK_MATS = []


def book_mats():
    if not _BOOK_MATS:
        cols = [(0.20, 0.03, 0.03), (0.04, 0.06, 0.12), (0.05, 0.09, 0.06), (0.12, 0.06, 0.03), (0.55, 0.45, 0.30),
                (0.03, 0.03, 0.035), (0.30, 0.18, 0.08), (0.62, 0.58, 0.50)]
        for i, c in enumerate(cols):
            m = plain('book%d' % i, c, 0.55)
            p = m.node_tree.nodes.get('Principled BSDF')
            p.inputs['Sheen Weight'].default_value = 0.3
            _BOOK_MATS.append(m)
    return _BOOK_MATS


def bookcase(name, width, height, loc, rz, wood_m, depth=0.38, shelves=6, fill=0.85, seed=1, gold=None):
    """Built-in walnut bookcase with rows of books (joined per material for speed)."""
    _r.seed(seed)
    parts = []
    parts.append(box('bc_back', (width, 0.03, height), (0, depth / 2 - 0.015, height / 2), wood_m, bevel=0))
    parts.append(box('bc_l', (0.04, depth, height), (-width / 2 + 0.02, 0, height / 2), wood_m, bevel=0.004))
    parts.append(box('bc_r', (0.04, depth, height), (width / 2 - 0.02, 0, height / 2), wood_m, bevel=0.004))
    bays = max(1, int(width / 0.9))
    bw = width / bays
    for b in range(1, bays):
        parts.append(box('bc_div', (0.035, depth, height), (-width / 2 + b * bw, 0, height / 2), wood_m, bevel=0.004))
    sh = height / shelves
    for s in range(shelves + 1):
        parts.append(box('bc_sh', (width, depth, 0.035), (0, 0, s * sh + 0.0175 if s < shelves else height - 0.0175), wood_m, bevel=0.004))
    shelf = join(parts, name + '_case')
    mats = book_mats()
    books = {i: [] for i in range(len(mats))}
    for s in range(shelves):
        z0 = s * sh + 0.035
        for b in range(bays):
            x = -width / 2 + b * bw + 0.04
            xe = -width / 2 + (b + 1) * bw - 0.03
            if _r.random() > fill:
                # decorative object instead of books
                continue
            while x < xe - 0.03:
                t = 0.025 + _r.random() * 0.035
                h = min(sh - 0.06, 0.22 + _r.random() * 0.12)
                d = depth * (0.65 + _r.random() * 0.2)
                if x + t > xe:
                    break
                mi = _r.randrange(len(mats))
                lean = 0.0
                o = box('bk', (t, d, h), (x + t / 2, -depth / 2 + d / 2 + 0.03, z0 + h / 2), None, bevel=0.002, segs=1)
                books[mi].append(o)
                x += t + 0.002
                if _r.random() < 0.05:
                    x += 0.08
    objs = [shelf]
    for mi, lst in books.items():
        if lst:
            j = join(lst, name + '_books%d' % mi)
            j.data.materials.clear()
            j.data.materials.append(mats[mi])
            objs.append(j)
    if gold:
        # brass spine accent strip under each shelf
        pass
    return group(name, objs, loc, rz)


def exec_chair(name, loc, rz, lth_m, metal_m):
    p = []
    p.append(box('ec_seat', (0.56, 0.54, 0.12), (0, 0, 0.5), lth_m, bevel=0.05, segs=5))
    p.append(box('ec_back', (0.54, 0.12, 0.78), (0, 0.29, 0.98), lth_m, bevel=0.055, segs=5, rot=(math.radians(-10), 0, 0)))
    for x in (-0.31, 0.31):
        p.append(box('ec_arm', (0.06, 0.42, 0.04), (x, 0.02, 0.72), metal_m, bevel=0.015))
        p.append(box('ec_armp', (0.03, 0.03, 0.2), (x, 0.14, 0.61), metal_m, bevel=0.008))
    p.append(cyl('ec_post', 0.03, 0.36, (0, 0, 0.27), metal_m, verts=24))
    for i in range(5):
        a = i * 2 * math.pi / 5
        p.append(box('ec_leg', (0.34, 0.04, 0.03), (0.17 * math.cos(a), 0.17 * math.sin(a), 0.08), metal_m, bevel=0.01, rot=(0, 0, a)))
        p.append(sphere('ec_wheel', 0.025, (0.33 * math.cos(a), 0.33 * math.sin(a), 0.03), plain('wheel', (0.02, 0.02, 0.02), 0.4)))
    return group(name, p, loc, rz)


def guest_chair(name, loc, rz, lth_m, metal_m):
    p = []
    p.append(box('gc_seat', (0.52, 0.5, 0.1), (0, 0, 0.46), lth_m, bevel=0.04, segs=4))
    p.append(box('gc_back', (0.5, 0.08, 0.42), (0, 0.24, 0.76), lth_m, bevel=0.035, segs=4, rot=(math.radians(-8), 0, 0)))
    for x in (-0.23, 0.23):
        for y in (-0.2, 0.2):
            p.append(cyl('gc_leg', 0.014, 0.42, (x, y, 0.21), metal_m, verts=12))
    return group(name, p, loc, rz)


def render_seq(cam_fn, outdir, n=48):
    """cam_fn(t)->(loc, target, lens, focus). Env: FRAMES='0,24' subset, S samples, RX/RY."""
    import time
    sc = bpy.context.scene
    sc.cycles.samples = int(os.environ.get('S', '32'))
    sc.render.resolution_x = int(os.environ.get('RX', '1280'))
    sc.render.resolution_y = int(os.environ.get('RY', '720'))
    sc.render.image_settings.file_format = 'JPEG'
    sc.render.image_settings.quality = 92
    os.makedirs(outdir, exist_ok=True)
    frames = [int(x) for x in os.environ['FRAMES'].split(',')] if os.environ.get('FRAMES') else range(n)
    if os.environ.get('DUMP'):
        import json
        cams = []
        for f in range(n):
            loc, tgt, lens, focus = cam_fn(f / (n - 1))
            cams.append([round(v, 4) for v in (*loc, *tgt, lens)])
        json.dump({'n': n, 'sensor': 36, 'aspect': sc.render.resolution_x / sc.render.resolution_y, 'cams': cams}, open(os.environ['DUMP'], 'w'))
        print('DUMPED', os.environ['DUMP'])
        return
    loc, tgt, lens, focus = cam_fn(0.0)
    cam = camera(loc, tgt, lens=lens, fstop=float(os.environ.get('FSTOP', '2.8')), focus=focus)
    for f in frames:
        t = f / (n - 1)
        out = os.path.join(outdir, 'f%03d.jpg' % f)
        if os.path.exists(out) and not os.environ.get('FORCE'):
            continue
        loc, tgt, lens, focus = cam_fn(t)
        cam.location = loc
        look_at(cam, tgt)
        cam.data.lens = lens
        cam.data.dof.focus_distance = focus
        sc.render.filepath = out
        t0 = time.time()
        bpy.ops.render.render(write_still=True)
        print('FRAME', f, round(time.time() - t0, 1), flush=True)


def ease(t):
    return t * t * (3 - 2 * t)


def world_dusk(strength=1.0, stops=None):
    """Gradient twilight sky (navy zenith -> amber horizon)."""
    w = bpy.data.worlds.new('dusk')
    bpy.context.scene.world = w
    w.use_nodes = True
    nt = w.node_tree
    bg = nt.nodes.get('Background')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(tc.outputs['Generated'], sep.inputs[0])
    cr = nt.nodes.new('ShaderNodeValToRGB')
    stops = stops or [(0.0, (0.008, 0.008, 0.012)), (0.5, (0.02, 0.018, 0.02)), (0.505, (0.9, 0.38, 0.12)),
                      (0.53, (0.45, 0.20, 0.16)), (0.6, (0.08, 0.07, 0.14)), (1.0, (0.008, 0.015, 0.045))]
    el = cr.color_ramp.elements
    el[0].position, el[0].color = stops[0][0], (*stops[0][1], 1)
    el[1].position, el[1].color = stops[-1][0], (*stops[-1][1], 1)
    for pos, col in stops[1:-1]:
        e = el.new(pos)
        e.color = (*col, 1)
    mr = nt.nodes.new('ShaderNodeMapRange')
    mr.inputs['From Min'].default_value = -1
    mr.inputs['From Max'].default_value = 1
    nt.links.new(sep.outputs['Z'], mr.inputs[0])
    nt.links.new(mr.outputs[0], cr.inputs[0])
    nt.links.new(cr.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = strength
    return w
