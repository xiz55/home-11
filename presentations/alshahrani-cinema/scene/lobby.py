import sys, math, time, os, random
sys.path.insert(0, os.path.dirname(__file__))
from lib import *
from lib import _p

sc = reset()
OUT = sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else '/tmp/lobby.jpg'

W, D, H = 11.0, 9.0, 4.4   # room: x in [-W/2,W/2], y in [0,D] (back wall at y=D), z up

walnut = wood('walnut')
walnut_v = wood('walnut_v', rot=math.pi / 2)
floor_m = stone('travertine', base=(0.46, 0.42, 0.36), vein=(0.32, 0.28, 0.23), scale=0.6, rough=0.18, tiles=1.2, vein_w=0.14)
marble = stone('marble', base=(0.86, 0.84, 0.80), vein=(0.45, 0.42, 0.38), scale=1.1, rough=0.08, vein_w=0.1)
dark_stone = stone('nero', base=(0.02, 0.02, 0.022), vein=(0.30, 0.26, 0.20), scale=0.5, rough=0.12, vein_w=0.06, distort=9)
plaster = plain('plaster', (0.62, 0.58, 0.52), 0.9)
ceil = plain('ceiling', (0.55, 0.52, 0.48), 0.95)
br = brass()
br_dark = brass('brass_dark', 0.45)
lth = leather('leather_tan', (0.24, 0.11, 0.05), 0.42)
lth_black = leather('leather_black')
glass_m = glass()
cove = emission('cove', (1.0, 0.78, 0.52), 3)
ring_led = emission('ringled', (1.0, 0.8, 0.55), 8)
blackm = plain('black_metal', (0.02, 0.02, 0.02), 0.35, 1.0)

# ---- shell ----
box('floor', (W, D + 6, 0.1), (0, D / 2 - 3, -0.05), floor_m, bevel=0)
box('ceiling', (W, D + 6, 0.1), (0, D / 2 - 3, H + 0.05), ceil, bevel=0)
# recessed ceiling coffer with cove light
box('coffer', (W - 3.2, D - 3.2, 0.12), (0, D / 2 + 0.6, H - 0.02), plain('coffer', (0.6, 0.57, 0.53), 0.95), bevel=0)
for (sx, sy, x, y) in [(W - 3.4, 0.04, 0, 2.3), (W - 3.4, 0.04, 0, D - 0.9), (0.04, D - 3.3, -(W - 3.4) / 2, D / 2 + 0.7), (0.04, D - 3.3, (W - 3.4) / 2, D / 2 + 0.7)]:
    box('cove', (sx, sy, 0.03), (x, y, H - 0.1), cove, bevel=0)

# back wall: walnut fluting with central dark stone feature
box('backwall', (W, 0.2, H), (0, D + 0.1, H / 2), walnut_v, bevel=0)
fluted_wall('flutes_l', 3.6, H, (-3.7, D - 0.02, H / 2), walnut_v)
fluted_wall('flutes_r', 3.6, H, (3.7, D - 0.02, H / 2), walnut_v)
box('feature', (3.6, 0.12, H), (0, D - 0.05, H / 2), dark_stone, bevel=0.004)
# brass frame strips
for x in (-1.84, 1.84):
    box('strip', (0.04, 0.06, H), (x, D - 0.08, H / 2), br, bevel=0.005)
# emblem (real logo) with backlight halo
emb = image_mat('emblem', ASSET + '/emblem.webp', emissive=0.0, metal=1.0, rough=0.3)
e = plane('emblem', 2.2, 2.2 * 706 / 817, (0, D - 0.14, 2.55), (math.pi / 2, 0, math.pi), emb)
glow = area_light('emblem_glow', (0, D - 1.2, 2.5), (math.radians(-90), 0, 0), 2.6, 25, (1, 0.82, 0.55))
glow.rotation_euler = (math.radians(90), 0, 0)
spot('emb_spot1', (-1.2, D - 2.0, H - 0.1), (0, D - 0.1, 2.5), 260, 28, 0.7)
spot('emb_spot2', (1.2, D - 2.0, H - 0.1), (0, D - 0.1, 2.5), 260, 28, 0.7)

# side walls: left = plaster with walnut wainscot + art niche, right = glass curtain wall to skyline
box('wall_l', (0.2, D + 6, H), (-W / 2 - 0.1, D / 2 - 3, H / 2), plaster, bevel=0)
fluted_wall('flutes_side', D - 1.0, 1.1, (-W / 2 + 0.03, D / 2, 0.55), walnut, rot_z=-math.pi / 2)
box('rail_l', (0.06, D - 1.0, 0.03), (-W / 2 + 0.05, D / 2, 1.12), br, bevel=0.004)
# right: windows with mullions
for i in range(6):
    y = -1.0 + i * 1.8
    box('mullion', (0.08, 0.08, H), (W / 2 - 0.05, y, H / 2), blackm, bevel=0.005)
box('sill', (0.3, D + 6, 0.08), (W / 2 - 0.1, D / 2 - 3, 0.04), blackm, bevel=0.005)
box('head', (0.3, D + 6, 0.12), (W / 2 - 0.1, D / 2 - 3, H - 0.06), blackm, bevel=0.005)
plane('window_glass', D + 6, H, (W / 2 + 0.02, D / 2 - 3, H / 2), (math.pi / 2, 0, math.pi / 2), glass_m)

# skyline outside the right-hand windows (dusk, same city as the office)
from skyline import city
before = set(bpy.data.objects)
city(0.0)
cityroot = bpy.data.objects.new('cityroot', None)
link(cityroot)
for o in set(bpy.data.objects) - before:
    if o is not cityroot and o.parent is None:
        o.parent = cityroot
cityroot.rotation_euler = (0, 0, -math.pi / 2)
cityroot.location = (W / 2, D / 2, 0)

# ---- reception desk (curved front built from a ring segment) ----
desk_y = D - 3.0
bpy.ops.mesh.primitive_cylinder_add(radius=3.2, depth=1.08, vertices=128, location=(0, desk_y + 2.6, 0.54))
outer = bpy.context.active_object
bpy.ops.mesh.primitive_cylinder_add(radius=2.6, depth=1.3, vertices=128, location=(0, desk_y + 2.6, 0.54))
inner = bpy.context.active_object
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, desk_y + 2.6 + 2.2, 0.54))
cut = bpy.context.active_object
cut.scale = (8, 6.2, 2)
for c in (inner, cut):
    m = outer.modifiers.new('b', 'BOOLEAN')
    m.object = c
    m.operation = 'DIFFERENCE'
bpy.context.view_layer.objects.active = outer
for mname in [m.name for m in outer.modifiers]:
    bpy.ops.object.modifier_apply(modifier=mname)
bpy.data.objects.remove(inner)
bpy.data.objects.remove(cut)
outer.name = 'desk_body'
outer.data.materials.clear()
outer.data.materials.append(walnut_v)
bv = outer.modifiers.new('bev', 'BEVEL')
bv.width = 0.012
bv.segments = 3
bv.limit_method = 'ANGLE'
bpy.ops.object.shade_smooth()
# marble top (copy and flatten)
top = outer.copy()
top.data = outer.data.copy()
link(top)
top.name = 'desk_top'
top.scale = (1.015, 1.015, 0.045 / 1.08)
top.location.z = 1.08 + 0.022
top.data.materials.clear()
top.data.materials.append(marble)
# brass base kick + light strip
kick = outer.copy()
kick.data = outer.data.copy()
link(kick)
kick.scale = (0.985, 0.985, 0.08 / 1.08)
kick.location.z = 0.04
kick.data.materials.clear()
kick.data.materials.append(br_dark)
# desk props
box('monitor', (0.62, 0.025, 0.38), (0.6, desk_y + 0.35, 1.35), blackm, bevel=0.006, rot=(0, 0, math.radians(10)))
box('mstand', (0.05, 0.05, 0.22), (0.6, desk_y + 0.38, 1.15), br, bevel=0.004)
cyl('vase', 0.11, 0.34, (-0.9, desk_y + 0.1, 1.3), plain('ceramic', (0.06, 0.06, 0.065), 0.3), bevel=0.01)
for i in range(5):
    a = i * 1.2
    cyl('stem', 0.004, 0.6, (-0.9 + 0.05 * math.cos(a), desk_y + 0.1 + 0.05 * math.sin(a), 1.7), br_dark, verts=8, rot=(0.25 * math.cos(a), 0.25 * math.sin(a), 0))

# ---- lounge: two leather armchairs + coffee table + rug ----
rug = plain('rug', (0.12, 0.10, 0.09), 0.95)
rp = _p(rug)
rp.inputs['Sheen Weight'].default_value = 0.8
box('rug', (3.0, 2.6, 0.015), (-4.28, 2.9, 0.008), rug, bevel=0.005)


def armchair(x, y, rz):
    import bpy as _b
    g = []
    g.append(box('seat', (0.82, 0.78, 0.18), (0, 0, 0.36), lth, bevel=0.06, segs=5))
    g.append(box('back', (0.82, 0.16, 0.5), (0, 0.33, 0.68), lth, bevel=0.07, segs=5, rot=(math.radians(-8), 0, 0)))
    g.append(box('arm_l', (0.12, 0.74, 0.32), (-0.42, 0.02, 0.56), lth, bevel=0.05, segs=5))
    g.append(box('arm_r', (0.12, 0.74, 0.32), (0.42, 0.02, 0.56), lth, bevel=0.05, segs=5))
    g.append(box('frame', (0.9, 0.82, 0.05), (0, 0.0, 0.25), br_dark, bevel=0.01))
    for sx in (-0.4, 0.4):
        for sy in (-0.35, 0.35):
            g.append(cyl('leg', 0.018, 0.24, (sx, sy, 0.12), br_dark, verts=16))
    root = bpy.data.objects.new('chair', None)
    link(root)
    for o in g:
        o.parent = root
    root.location = (x, y, 0)
    root.rotation_euler = (0, 0, rz)


armchair(-4.95, 2.9, math.radians(-90 + 180))
armchair(-3.6, 2.9, math.radians(90 + 180))
cyl('table_top', 0.48, 0.05, (-4.28, 2.9, 0.42), marble, bevel=0.01)
cyl('table_base', 0.16, 0.4, (-4.28, 2.9, 0.2), br_dark, bevel=0.01)
box('book1', (0.28, 0.2, 0.035), (-4.23, 2.85, 0.465), plain('book', (0.05, 0.08, 0.14), 0.6), bevel=0.003, rot=(0, 0, 0.3))
box('book2', (0.24, 0.18, 0.03), (-4.25, 2.86, 0.497), plain('book2', (0.55, 0.47, 0.35), 0.6), bevel=0.003, rot=(0, 0, 0.1))

# floor lamp next to lounge
cyl('lamp_pole', 0.012, 1.6, (-4.9, 4.2, 0.8), br, verts=16)
cyl('lamp_base', 0.16, 0.03, (-4.9, 4.2, 0.015), br_dark)
shade = cyl('shade', 0.22, 0.3, (-4.9, 4.2, 1.65), fabric('shade', (0.85, 0.78, 0.66)), verts=48)
point('lamp_bulb', (-4.9, 4.2, 1.62), 60, (1.0, 0.75, 0.5), 0.08)

# pendant rings over desk
for i, x in enumerate((-1.1, 0, 1.1)):
    z = 2.95 + (0.15 if i == 1 else 0)
    torus('ring', 0.32, 0.018, (x, desk_y + 0.6, z), br)
    torus('ringglow', 0.32, 0.006, (x, desk_y + 0.6, z - 0.016), ring_led)
    cyl('cable', 0.003, H - z, (x, desk_y + 0.6, z + (H - z) / 2), blackm, verts=8)
    point('pend', (x, desk_y + 0.6, z - 0.05), 35, (1.0, 0.78, 0.55), 0.3)

# tall ceramic vase with dry branches, right corner
cyl('planter', 0.32, 1.1, (4.3, D - 1.4, 0.55), plain('planter', (0.05, 0.048, 0.045), 0.35), bevel=0.03)
random.seed(3)
for i in range(14):
    a = random.random() * 6.28
    t = 0.15 + random.random() * 0.25
    L = 1.0 + random.random() * 0.9
    cx, cy = 4.3 + math.sin(t) * math.cos(a) * L / 2, D - 1.4 + math.sin(t) * math.sin(a) * L / 2
    cyl('branch', 0.006, L, (cx, cy, 1.1 + math.cos(t) * L / 2), plain('bark', (0.10, 0.075, 0.05), 0.8), verts=6, rot=(-t * math.sin(a), t * math.cos(a), 0))

# ---- lighting ----
# window daylight / dusk fill from the right
area_light('window_fill', (W / 2 - 0.3, D / 2, H / 2), (0, math.radians(-90), 0), 6, 180, (0.75, 0.82, 1.0), size_y=4)
# warm ceiling downlights
for x in (-3.5, 0, 3.5):
    for y in (1.5, 4.5):
        spot('down', (x, y, H - 0.06), (x, y, 0), 220, 60, 0.8)
area_light('ceil_soft', (0, D / 2, H - 0.25), (0, 0, 0), 5, 120, (1.0, 0.82, 0.62), size_y=5)

# front wall (entrance) so a full orbit never sees the void
FY = -3.4
box('wall_front', (W, 0.2, H), (0, FY - 0.1, H / 2), walnut_v, bevel=0)
fluted_wall('flutes_front_l', 3.8, H, (-3.6, FY + 0.02, H / 2), walnut_v)
fluted_wall('flutes_front_r', 3.8, H, (3.6, FY + 0.02, H / 2), walnut_v)
box('door_frame', (3.4, 0.12, 3.0), (0, FY + 0.02, 1.5), br_dark, bevel=0.01)
box('door_void', (3.2, 0.14, 2.9), (0, FY + 0.02, 1.45), emission('corridor', (0.35, 0.25, 0.16), 0.12), bevel=0)
plane('door_glass_l', 1.58, 2.88, (-0.8, FY + 0.12, 1.45), (math.pi / 2, 0, 0), glass_m)
plane('door_glass_r', 1.58, 2.88, (0.8, FY + 0.12, 1.45), (math.pi / 2, 0, 0), glass_m)
for x in (-0.12, 0.12):
    box('pull', (0.03, 0.05, 1.2), (x, FY + 0.2, 1.3), br, bevel=0.008)
box('door_mid', (0.04, 0.1, 2.9), (0, FY + 0.12, 1.45), br_dark, bevel=0.004)

# left wall art + console, emblem over the entrance, extra front light
art = stone('art', base=(0.62, 0.50, 0.34), vein=(0.06, 0.05, 0.045), scale=0.45, rough=0.75, vein_w=0.32, distort=5)
box('art_frame', (0.05, 2.6, 1.55), (-W / 2 + 0.06, 1.2, 2.25), br, bevel=0.006)
box('art', (0.055, 2.48, 1.43), (-W / 2 + 0.065, 1.2, 2.25), art, bevel=0)
spot('art_spot', (-W / 2 + 1.6, 1.2, H - 0.05), (-W / 2, 1.2, 2.2), 260, 36, 0.8)
box('console', (0.45, 2.2, 0.08), (-W / 2 + 0.3, 1.2, 0.82), walnut, bevel=0.01)
for yy in (0.2, 2.2):
    box('console_leg', (0.04, 0.04, 0.8), (-W / 2 + 0.3, yy, 0.4), br_dark, bevel=0.005)
cyl('console_vase', 0.1, 0.36, (-W / 2 + 0.3, 0.6, 1.04), plain('cer', (0.78, 0.72, 0.64), 0.35), bevel=0.01)
emb2 = image_mat('emblem2', ASSET + '/emblem.webp', metal=1.0, rough=0.3)
plane('emblem_front', 0.9, 0.9 * 706 / 817, (0, FY + 0.06, 3.55), (math.pi / 2, 0, 0), emb2)
spot('emb_front_spot', (0, FY + 1.6, H - 0.05), (0, FY, 3.5), 120, 30, 0.7)
for x in (-3.5, 0, 3.5):
    spot('down_front', (x, -1.8, H - 0.06), (x, -1.8, 0), 200, 60, 0.8)

# ---- camera ----
def cam_fn(t):
    e = ease(t)
    y = -2.6 + 5.6 * e
    x = 1.2 * (1 - e)
    loc = (x, y, 1.6 + 0.05 * e)
    tgt = (0.15 * (1 - e), D, 2.15 + 0.25 * e)
    return loc, tgt, 28 + 4 * e, D - y


P = (0.0, 2.0)
R = 3.4


def cam_orbit(t):
    # 360 around the presenter: left side, back, right side, front again
    th = 2 * math.pi * t
    rx, ry = math.cos(th), math.sin(th)          # camera right vector
    loc = (P[0] + R * math.sin(th), P[1] - R * math.cos(th), 1.62)
    tgt = (P[0] - 0.85 * rx, P[1] - 0.85 * ry, 1.22)
    return loc, tgt, 24, R


if os.environ.get('MODE') == 'orbit':
    render_seq(cam_orbit, os.environ.get('OUTDIR', '/tmp/lobby_orbit'), int(os.environ.get('N', '120')))
else:
    render_seq(cam_fn, os.environ.get('OUTDIR', '/tmp/lobby'), int(os.environ.get('N', '48')))
