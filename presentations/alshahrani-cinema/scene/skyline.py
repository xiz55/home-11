import math, random
from lib import *


def city(D, emis=2.2):
    # skyline
    random.seed(11)
    bld = new_mat('bld')
    nt = bld.node_tree
    p = nt.nodes.get('Principled BSDF')
    tcb = nt.nodes.new('ShaderNodeTexCoord')
    brk = nt.nodes.new('ShaderNodeTexBrick')
    sxyz = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(tcb.outputs['Object'], sxyz.inputs[0])
    addn = nt.nodes.new('ShaderNodeMath')
    nt.links.new(sxyz.outputs['X'], addn.inputs[0])
    nt.links.new(sxyz.outputs['Y'], addn.inputs[1])
    cxyz = nt.nodes.new('ShaderNodeCombineXYZ')
    nt.links.new(addn.outputs[0], cxyz.inputs['X'])
    nt.links.new(sxyz.outputs['Z'], cxyz.inputs['Y'])
    nt.links.new(cxyz.outputs[0], brk.inputs['Vector'])
    brk.inputs['Scale'].default_value = 0.28
    brk.inputs['Brick Width'].default_value = 1.0
    brk.inputs['Row Height'].default_value = 1.0
    brk.inputs['Mortar Size'].default_value = 0.4
    brk.inputs['Bias'].default_value = -0.75
    brk.inputs['Color1'].default_value = (1.0, 0.70, 0.40, 1)
    brk.inputs['Color2'].default_value = (0.0, 0.0, 0.0, 1)
    brk.inputs['Mortar'].default_value = (0.0, 0.0, 0.0, 1)
    brk.offset = 0.0
    nt.links.new(brk.outputs['Color'], p.inputs['Emission Color'])
    p.inputs['Emission Strength'].default_value = emis
    p.inputs['Base Color'].default_value = (0.01, 0.012, 0.016, 1)
    p.inputs['Roughness'].default_value = 0.55
    # office is on a high floor: tower tops sit mostly below eye level
    for i in range(160):
        ang = random.uniform(-1.25, 1.25)
        dist = 120 + random.random() ** 0.7 * 1400
        x = math.sin(ang) * dist
        y = D + math.cos(ang) * dist
        h = 30 + random.random() ** 2.5 * 120
        s_ = 14 + random.random() * 30
        box('tower', (s_, s_, h), (x, y, -160 + h / 2), bld, bevel=0)
    box('lm', (22, 22, 300), (140, D + 1500, -160 + 150), bld, bevel=0)
    box('lm_top', (6, 6, 50), (140, D + 1500, 15), bld, bevel=0)
    # ground: carpet of tiny city lights
    gm = new_mat('ground')
    gn = gm.node_tree
    gp = gn.nodes.get('Principled BSDF')
    gp.inputs['Base Color'].default_value = (0.006, 0.006, 0.008, 1)
    gp.inputs['Roughness'].default_value = 0.9
    vo = gn.nodes.new('ShaderNodeTexVoronoi')
    vo.inputs['Scale'].default_value = 0.09
    gtc = gn.nodes.new('ShaderNodeTexCoord')
    gn.links.new(gtc.outputs['Object'], vo.inputs['Vector'])
    gr = gn.nodes.new('ShaderNodeValToRGB')
    gr.color_ramp.elements[0].position = 0.0
    gr.color_ramp.elements[0].color = (1.0, 0.62, 0.32, 1)
    gr.color_ramp.elements[1].position = 0.16
    gr.color_ramp.elements[1].color = (0, 0, 0, 1)
    gn.links.new(vo.outputs['Distance'], gr.inputs[0])
    gn.links.new(gr.outputs[0], gp.inputs['Emission Color'])
    gp.inputs['Emission Strength'].default_value = 10.0
    box('ground', (12000, 12000, 1), (0, D + 4000, -160), gm, bevel=0)
    # city glow
    world_dusk(1.2)


