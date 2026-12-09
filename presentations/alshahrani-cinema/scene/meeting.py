import sys, math, os, random
sys.path.insert(0, os.path.dirname(__file__))
from lib import *
from lib import _p
from skyline import city

sc = reset()
W, D, H = 9.0, 8.4, 3.6
CY = D / 2 - 0.2   # table centre y

walnut = wood('walnut')
walnut_v = wood('walnut_v', rot=math.pi / 2)
floor_m = stone('stonefloor', base=(0.36, 0.33, 0.29), vein=(0.24, 0.21, 0.18), scale=0.5, rough=0.25, tiles=0.8, vein_w=0.12, grout=(0.2, 0.18, 0.16))
plaster = plain('plaster', (0.5, 0.47, 0.43), 0.9)
ceil = plain('ceiling', (0.58, 0.55, 0.51), 0.95)
br = brass()
br_dark = brass('brass_dark', 0.42)
lth = leather('leather_black', (0.012, 0.011, 0.01), 0.33)
glass_m = glass()
paper = plain('paper', (0.85, 0.83, 0.78), 0.8)
cove = emission('cove', (1.0, 0.78, 0.52), 3)
marble = stone('marble', base=(0.86, 0.84, 0.80), vein=(0.45, 0.42, 0.38), scale=1.1, rough=0.08, vein_w=0.1)
blackm = plain('black_metal', (0.02, 0.02, 0.02), 0.35, 1.0)

box('floor', (W, D, 0.1), (0, D / 2, -0.05), floor_m, bevel=0)
box('ceiling', (W, D, 0.1), (0, D / 2, H + 0.05), ceil, bevel=0)
box('coffer', (W - 2.6, D - 2.8, 0.1), (0, CY, H - 0.02), plain('coffer', (0.62, 0.59, 0.55), 0.95), bevel=0)
for (sx, sy, x, y) in [(W - 2.8, 0.04, 0, CY - (D - 2.8) / 2 - 0.1), (W - 2.8, 0.04, 0, CY + (D - 2.8) / 2 + 0.1),
                       (0.04, D - 3.0, -(W - 2.8) / 2 - 0.1, CY), (0.04, D - 3.0, (W - 2.8) / 2 + 0.1, CY)]:
    box('cove', (sx, sy, 0.03), (x, y, H - 0.09), cove, bevel=0)

# back: window wall + city
for i in range(6):
    x = -W / 2 + i * W / 5
    box('mullion', (0.07, 0.1, H), (x, D, H / 2), br_dark, bevel=0.005)
box('sill', (W, 0.3, 0.1), (0, D - 0.08, 0.05), br_dark, bevel=0.005)
plane('window_glass', W, H, (0, D + 0.02, H / 2), (math.pi / 2, 0, 0), glass_m)
city(D)

# front wall (behind start camera): walnut fluting with double door
box('wall_f', (W, 0.2, H), (0, -0.1, H / 2), walnut_v, bevel=0)
fluted_wall('flutes_f', W - 0.4, H, (0, 0.02, H / 2), walnut_v)
box('door_l', (0.9, 0.06, 2.6), (-0.46, 0.06, 1.3), walnut, bevel=0.006)
box('door_r', (0.9, 0.06, 2.6), (0.46, 0.06, 1.3), walnut, bevel=0.006)
for x in (-0.08, 0.08):
    box('handle', (0.02, 0.04, 0.6), (x, 0.11, 1.15), br, bevel=0.006)

# left wall: large display with the emblem, flanked by walnut
box('wall_l', (0.2, D, H), (-W / 2 - 0.1, D / 2, H / 2), walnut_v, bevel=0)
fluted_wall('flutes_l', D - 0.4, H, (-W / 2 + 0.02, D / 2, H / 2), walnut_v, rot_z=-math.pi / 2)
box('screen_frame', (0.06, 2.6, 1.5), (-W / 2 + 0.08, CY, 1.75), blackm, bevel=0.01)
scr = new_mat('screen')
snt = scr.node_tree
sp = _p(scr)
sp.inputs['Base Color'].default_value = (0.005, 0.006, 0.01, 1)
sp.inputs['Roughness'].default_value = 0.08
tx = snt.nodes.new('ShaderNodeTexImage')
tx.image = bpy.data.images.load(ASSET + '/emblem.webp')
tx.extension = 'CLIP'
mp = snt.nodes.new('ShaderNodeMapping')
mp.inputs['Scale'].default_value = (2.6 / 1.5 * 0.75 * 817 / 706 / 1.0, 1.3, 1)
mp.inputs['Location'].default_value = (-0.35 * 1.6, -0.15, 0)
tcs = snt.nodes.new('ShaderNodeTexCoord')
snt.links.new(tcs.outputs['UV'], mp.inputs[0])
snt.links.new(mp.outputs[0], tx.inputs[0])
mix = snt.nodes.new('ShaderNodeMix')
mix.data_type = 'RGBA'
snt.links.new(tx.outputs['Alpha'], mix.inputs[0])
mix.inputs[6].default_value = (0.004, 0.008, 0.02, 1)
snt.links.new(tx.outputs['Color'], mix.inputs[7])
snt.links.new(mix.outputs[2], sp.inputs['Emission Color'])
sp.inputs['Emission Strength'].default_value = 2.0
plane('screen', 2.5, 1.4, (-W / 2 + 0.115, CY, 1.75), (math.pi / 2, 0, -math.pi / 2), scr)

# right wall: plaster with art + credenza
box('wall_r', (0.2, D, H), (W / 2 + 0.1, D / 2, H / 2), plaster, bevel=0)
box('cred', (0.5, 3.0, 0.7), (W / 2 - 0.3, CY, 0.35), walnut_v, bevel=0.008)
box('cred_top', (0.52, 3.02, 0.03), (W / 2 - 0.3, CY, 0.715), marble, bevel=0.004)
art = stone('art', base=(0.62, 0.52, 0.38), vein=(0.08, 0.06, 0.05), scale=0.7, rough=0.7, vein_w=0.3, distort=6)
box('art_frame', (0.04, 1.9, 1.1), (W / 2 - 0.04, CY, 1.95), br, bevel=0.006)
box('art', (0.045, 1.8, 1.0), (W / 2 - 0.045, CY, 1.95), art, bevel=0)
spot('art_spot', (W / 2 - 1.2, CY, H - 0.05), (W / 2, CY, 1.9), 140, 35, 0.8)
for k, yy in enumerate((CY - 0.9, CY + 0.9)):
    cyl('cvase', 0.07 + 0.02 * k, 0.28 + 0.12 * k, (W / 2 - 0.3, yy, 0.73 + (0.28 + 0.12 * k) / 2), plain('cer%d' % k, (0.07, 0.065, 0.06) if k else (0.78, 0.72, 0.64), 0.35), bevel=0.01)

# ---- conference table ----
TL, TW = 4.6, 1.45
top = box('table_top', (TW, TL, 0.07), (0, CY, 0.75), walnut, bevel=0.02, segs=4)
box('table_inlay', (0.03, TL - 0.6, 0.003), (0, CY, 0.786), br, bevel=0.001)
box('table_edge', (TW + 0.01, TL + 0.01, 0.014), (0, CY, 0.712), br, bevel=0.003)
for yy in (CY - TL / 2 + 0.7, CY + TL / 2 - 0.7):
    box('pedestal', (0.5, 0.18, 0.7), (0, yy, 0.36), walnut_v, bevel=0.01)
    box('ped_foot', (0.9, 0.3, 0.03), (0, yy, 0.015), br_dark, bevel=0.006)

# chairs: 4 per side + 1 each end
seats = []
for side in (-1, 1):
    for k in range(4):
        y = CY - 1.65 + k * 1.1
        seats.append(((side * (TW / 2 + 0.42), y), (math.pi / 2 if side < 0 else -math.pi / 2)))
seats.append(((0, CY - TL / 2 - 0.45), 0.0))
seats.append(((0, CY + TL / 2 + 0.45), math.pi))
random.seed(5)
for i, ((x, y), rz) in enumerate(seats):
    jitter = random.uniform(-0.12, 0.12)
    exec_chair('c%d' % i, (x, y, 0), rz + math.pi + jitter, lth, br_dark)

# table props: folders, papers, glasses, tablets
glass_cup = glass('cup', (0.95, 0.97, 0.97), 0.02)
water = glass('water', (0.9, 0.95, 0.97), 0.0)
for i, ((x, y), rz) in enumerate(seats[:8]):
    side = -1 if x < 0 else 1
    px = side * (TW / 2 - 0.3)
    box('folder', (0.3, 0.23, 0.012), (px, y, 0.792), plain('fold%d' % (i % 2), (0.03, 0.05, 0.1) if i % 2 else (0.02, 0.02, 0.02), 0.45), bevel=0.003, rot=(0, 0, random.uniform(-0.15, 0.15)))
    if i % 3 != 2:
        box('sheet', (0.21, 0.297, 0.002), (px - side * 0.12, y + 0.18, 0.791), paper, bevel=0, rot=(0, 0, random.uniform(-0.3, 0.3)))
    cyl('cup', 0.035, 0.11, (px - side * 0.05, y - 0.26, 0.845), glass_cup, verts=32)
    cyl('pen', 0.004, 0.14, (px + side * 0.02, y + 0.05, 0.8), br, verts=10, rot=(0, math.pi / 2, random.uniform(0, 3)))
    if i in (1, 5):
        box('tablet', (0.17, 0.25, 0.008), (px - side * 0.1, y - 0.05, 0.79), blackm, bevel=0.004, rot=(0, 0, 0.2))
cyl('carafe', 0.06, 0.26, (0, CY + 0.6, 0.92), glass_cup, verts=40)
cyl('carafe2', 0.06, 0.26, (0, CY - 0.6, 0.92), glass_cup, verts=40)
box('tray', (0.3, 0.5, 0.012), (0, CY, 0.792), br, bevel=0.004)

# linear pendant
box('pend', (0.12, TL - 0.8, 0.06), (0, CY, 2.55), br, bevel=0.01)
box('pend_led', (0.08, TL - 0.9, 0.005), (0, CY, 2.517), emission('led', (1.0, 0.82, 0.6), 6), bevel=0)
for yy in (CY - TL / 2 + 0.6, CY + TL / 2 - 0.6):
    cyl('cable', 0.003, H - 2.58, (0, yy, 2.58 + (H - 2.58) / 2), blackm, verts=8)
area_light('pend_light', (0, CY, 2.5), (0, 0, 0), 0.15, 120, (1.0, 0.8, 0.58), size_y=TL - 0.9)

# lights
area_light('ceil_soft', (0, CY, H - 0.2), (0, 0, 0), 4, 70, (1.0, 0.82, 0.62), size_y=4)
for x in (-3.4, 3.4):
    for y in (1.5, CY, D - 1.5):
        spot('wash', (x, y, H - 0.05), (x * 1.3, y, 1.0), 110, 60, 0.9)
area_light('window_bounce', (0, D - 0.4, H / 2), (math.radians(90), 0, 0), W - 1, 50, (0.7, 0.8, 1.0), size_y=H - 0.6)


def cam_orbit(t):
    # full 360 orbit around the table, starting from the door side
    a = math.radians(-90 + 360 * t)
    R = 3.35
    loc = (R * 1.12 * math.cos(a), CY + R * math.sin(a), 2.15 + 0.12 * math.sin(2 * math.pi * t))
    tgt = (0.0, CY, 0.8)
    return loc, tgt, 26, R + 0.3


render_seq(cam_orbit, os.environ.get('OUTDIR', '/tmp/meeting'), int(os.environ.get('N', '72')))
