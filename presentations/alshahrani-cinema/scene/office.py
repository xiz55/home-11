import sys, math, os, random
sys.path.insert(0, os.path.dirname(__file__))
from lib import *
from lib import _p

sc = reset()
MODE = os.environ.get('MODE', 'orbit')   # orbit | window

W, D, H = 8.0, 7.5, 3.7

walnut = wood('walnut')
walnut_v = wood('walnut_v', rot=math.pi / 2)
oak_floor = wood('floor', scale=0.6, dark=(0.10, 0.06, 0.035), light=(0.26, 0.16, 0.09), rough=0.35, coat=0.2)
plaster = plain('plaster', (0.55, 0.52, 0.47), 0.9)
ceil = plain('ceiling', (0.6, 0.57, 0.53), 0.95)
br = brass()
br_dark = brass('brass_dark', 0.42)
lth_black = leather('leather_black', (0.018, 0.016, 0.015), 0.4)
lth_tan = leather('leather_tan', (0.22, 0.10, 0.045), 0.42)
glass_m = glass()
blackm = plain('black_metal', (0.02, 0.02, 0.02), 0.35, 1.0)
paper = plain('paper', (0.85, 0.83, 0.78), 0.8)
cove = emission('cove', (1.0, 0.78, 0.52), 3)
marble = stone('marble', base=(0.86, 0.84, 0.80), vein=(0.45, 0.42, 0.38), scale=1.1, rough=0.08, vein_w=0.1)

# ---- shell ----
fl = box('floor', (W, D + 4, 0.1), (0, D / 2 - 2, -0.05), oak_floor, bevel=0)
box('ceiling', (W, D + 4, 0.1), (0, D / 2 - 2, H + 0.05), ceil, bevel=0)
box('coffer', (W - 2.4, D - 2.4, 0.1), (0, D / 2, H - 0.02), plain('coffer', (0.62, 0.59, 0.55), 0.95), bevel=0)
for (sx, sy, x, y) in [(W - 2.6, 0.04, 0, 1.25), (W - 2.6, 0.04, 0, D - 1.25), (0.04, D - 2.5, -(W - 2.6) / 2, D / 2), (0.04, D - 2.5, (W - 2.6) / 2, D / 2)]:
    box('cove', (sx, sy, 0.03), (x, y, H - 0.09), cove, bevel=0)

# back wall = full glass window with bronze mullions, skyline beyond
for i in range(5):
    x = -W / 2 + i * W / 4
    box('mullion', (0.07, 0.1, H), (x, D, H / 2), br_dark, bevel=0.005)
box('sill', (W, 0.35, 0.1), (0, D - 0.1, 0.05), br_dark, bevel=0.005)
box('head', (W, 0.35, 0.12), (0, D - 0.1, H - 0.06), br_dark, bevel=0.005)
plane('window_glass', W, H, (0, D + 0.02, H / 2), (math.pi / 2, 0, 0), glass_m)
# sheer curtains bunched at sides
sheer = new_mat('sheer')
sp = _p(sheer)
sp.inputs['Base Color'].default_value = (0.9, 0.86, 0.8, 1)
sp.inputs['Transmission Weight'].default_value = 0.6
sp.inputs['Roughness'].default_value = 0.9
for x in (-W / 2 + 0.35, W / 2 - 0.35):
    for k in range(9):
        cyl('curtain', 0.05, H - 0.1, (x + (k - 4) * 0.06, D - 0.25 + 0.03 * math.sin(k * 1.7), H / 2), sheer, verts=12)

from skyline import city
city(D)

# left wall: floor-to-ceiling bookcases
bookcase('shelves_l', D - 1.4, H - 0.1, (-W / 2 + 0.2, D / 2 - 0.2, 0), math.pi / 2, walnut_v, seed=4)
box('wall_l', (0.2, D + 4, H), (-W / 2 - 0.1, D / 2 - 2, H / 2), plaster, bevel=0)
# right wall: walnut panels + framed credentials + emblem
box('wall_r', (0.2, D + 4, H), (W / 2 + 0.1, D / 2 - 2, H / 2), walnut_v, bevel=0)
fluted_wall('flutes_r', D - 1.5, H, (W / 2 - 0.02, D / 2 - 0.2, H / 2), walnut_v, rot_z=math.pi / 2)
emb = image_mat('emblem', ASSET + '/emblem.webp', metal=1.0, rough=0.3)
box('emb_panel', (0.04, 1.6, 1.4), (W / 2 - 0.07, D / 2 - 0.4, 2.0), plain('nero', (0.02, 0.02, 0.022), 0.15), bevel=0.006)
plane('emblem', 1.25, 1.25 * 706 / 817, (W / 2 - 0.095, D / 2 - 0.4, 2.0), (math.pi / 2, 0, -math.pi / 2), emb)
spot('emb_spot', (W / 2 - 1.4, D / 2 - 0.4, H - 0.05), (W / 2, D / 2 - 0.4, 2.0), 160, 30, 0.7)
for k, yy in enumerate((D / 2 - 2.2, D / 2 + 1.4)):
    box('frame', (0.03, 0.62, 0.8), (W / 2 - 0.06, yy, 1.85), br, bevel=0.006)
    box('mat', (0.032, 0.54, 0.72), (W / 2 - 0.062, yy, 1.85), plain('mat', (0.82, 0.79, 0.72), 0.85), bevel=0)
    box('cert', (0.034, 0.4, 0.55), (W / 2 - 0.064, yy, 1.86), plain('cert', (0.9, 0.87, 0.8), 0.7), bevel=0)
    box('seal', (0.036, 0.08, 0.08), (W / 2 - 0.066, yy + 0.1, 1.68), plain('seal', (0.6, 0.45, 0.15), 0.3, 1.0), bevel=0.01)

# rug
rug = plain('rug', (0.035, 0.04, 0.06), 0.95)
_p(rug).inputs['Sheen Weight'].default_value = 0.8
box('rug', (4.6, 3.4, 0.015), (0, D - 2.8, 0.008), rug, bevel=0.005)
box('rug_border', (4.7, 3.5, 0.012), (0, D - 2.8, 0.006), plain('rugb', (0.35, 0.26, 0.15), 0.9), bevel=0.005)

# ---- executive desk (facing room, back to the window) ----
dy = D - 2.3
box('desk_top', (2.4, 1.05, 0.06), (0, dy, 0.76), walnut, bevel=0.012)
box('desk_inlay', (1.1, 0.6, 0.004), (0, dy + 0.12, 0.792), lth_black, bevel=0.002)
box('modesty', (2.2, 0.04, 0.55), (0, dy - 0.38, 0.45), walnut_v, bevel=0.006)
for x in (-1.08, 1.08):
    box('ped', (0.24, 0.95, 0.72), (x, dy, 0.37), walnut_v, bevel=0.008)
    box('ped_trim', (0.25, 0.96, 0.02), (x, dy, 0.02), br, bevel=0.003)
box('desk_brass', (2.42, 1.07, 0.012), (0, dy, 0.726), br, bevel=0.003)
# props
box('laptop_b', (0.34, 0.24, 0.012), (0.45, dy + 0.05, 0.796), plain('alu', (0.5, 0.5, 0.52), 0.3, 1.0), bevel=0.004, rot=(0, 0, 0.12))
box('folder', (0.24, 0.32, 0.012), (-0.3, dy - 0.05, 0.796), plain('folder', (0.05, 0.08, 0.15), 0.5), bevel=0.003, rot=(0, 0, -0.2))
for k in range(4):
    box('paper', (0.21, 0.297, 0.002), (-0.62 + 0.004 * k, dy - 0.08 + 0.005 * k, 0.797 + 0.002 * k), paper, bevel=0, rot=(0, 0, 0.35 + k * 0.04))
cyl('pen', 0.005, 0.14, (-0.05, dy - 0.2, 0.8), plain('penb', (0.02, 0.02, 0.02), 0.2), verts=12, rot=(0, math.pi / 2, 0.4))
cyl('pencap', 0.0055, 0.05, (0.02, dy - 0.17, 0.8), br, verts=12, rot=(0, math.pi / 2, 0.4))
# desk lamp
cyl('lamp_b', 0.08, 0.02, (-0.95, dy + 0.25, 0.8), br, bevel=0.004)
cyl('lamp_p', 0.008, 0.42, (-0.95, dy + 0.25, 1.0), br, verts=12)
lsh = cyl('lamp_s', 0.12, 0.12, (-0.95, dy + 0.25, 1.24), plain('lampshade', (0.02, 0.05, 0.03), 0.2, 0.0, coat=1.0))
point('lamp_l', (-0.95, dy + 0.25, 1.18), 18, (1.0, 0.75, 0.45), 0.04)
# brass justice scale (simple)
cyl('sc_base', 0.06, 0.02, (0.95, dy + 0.25, 0.8), br)
cyl('sc_post', 0.006, 0.32, (0.95, dy + 0.25, 0.96), br, verts=12)
cyl('sc_beam', 0.004, 0.3, (0.95, dy + 0.25, 1.11), br, verts=12, rot=(0, math.pi / 2, 0))
for sx in (-0.15, 0.15):
    cyl('sc_pan', 0.05, 0.008, (0.95 + sx, dy + 0.25, 0.98), br)
    cyl('sc_ch', 0.0015, 0.13, (0.95 + sx, dy + 0.25, 1.045), br, verts=6)

exec_chair('exec', (0, dy + 0.75, 0), math.pi, lth_black, br_dark)
exec_chair('exec', (0, dy + 0.75, 0), 0, lth_black, br_dark) if False else None
guest_chair('g1', (-0.55, dy - 1.15, 0), math.pi + 0.15, lth_tan, br_dark)
guest_chair('g2', (0.55, dy - 1.15, 0), math.pi - 0.15, lth_tan, br_dark)

# side credenza under emblem
box('credenza', (0.5, 2.0, 0.7), (W / 2 - 0.4, D / 2 - 0.4, 0.35), walnut_v, bevel=0.008)
box('cred_top', (0.52, 2.02, 0.03), (W / 2 - 0.4, D / 2 - 0.4, 0.715), marble, bevel=0.004)
cyl('vase', 0.09, 0.3, (W / 2 - 0.4, D / 2 - 1.0, 0.88), plain('ceramic', (0.75, 0.70, 0.62), 0.35), bevel=0.01)

# ---- lighting ----
area_light('ceil_soft', (0, D / 2, H - 0.2), (0, 0, 0), 4, 90, (1.0, 0.82, 0.62), size_y=4)
for x in (-2.2, 0, 2.2):
    for y in (1.5, D - 2.3):
        spot('down', (x, y, H - 0.05), (x, y, 0), 150, 55, 0.8)
spot('desk_key', (0, dy - 1.6, H - 0.05), (0, dy, 0.8), 320, 40, 0.7)
area_light('window_bounce', (0, D - 0.4, H / 2), (math.radians(90), 0, 0), W - 1, 60, (0.7, 0.8, 1.0), size_y=H - 0.6)
for x in (-W / 2 + 0.5, W / 2 - 0.5):
    spot('shelf_wash', (x * 0.85, D / 2, H - 0.05), (x, D / 2, 1.2), 120, 70, 0.9)


def cam_orbit(t):
    # sweeping 110 deg arc in front of the desk
    e = ease(t)
    a = math.radians(-55 + 110 * e)
    R = 3.9 - 0.35 * math.sin(math.pi * e)
    loc = (R * math.sin(a), dy - R * math.cos(a), 1.45)
    tgt = (0, dy + 0.2, 0.95)
    return loc, tgt, 30, R


def cam_window(t):
    # starts close to the glass looking at skyline, pulls back to reveal the office
    e = ease(t)
    y = D - 0.9 - 4.6 * e
    loc = (0.6 - 0.6 * e, y, 1.55 + 0.1 * e)
    tgt = (0.3 - 0.3 * e, D + 30, 1.4 + 0.4 * e)
    return loc, tgt, 32 - 6 * e, max(1.0, D - y)


render_seq(cam_orbit if MODE == 'orbit' else cam_window, os.environ.get('OUTDIR', '/tmp/office'), int(os.environ.get('N', '48')))
