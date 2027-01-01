"""blender -b -P blender/render.py -- <out_dir> <scale> [names...]
Renders every illustration of the app as transparent WebP."""
import bpy, sys, math
from mathutils import Vector, Matrix
args = sys.argv[sys.argv.index('--')+1:]
OUT, SCALE, ONLY = args[0], float(args[1]), args[2:]

def col(h):
    h = h.lstrip('#'); c = [int(h[i:i+2], 16)/255 for i in (0, 2, 4)]
    return [(x/12.92 if x <= .04045 else ((x+.055)/1.055)**2.4) for x in c] + [1]

def mat(name, base, rough=.18, metal=0, coat=1, sss=0, trans=0, emit=0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    def s(k, v):
        if k in b.inputs: b.inputs[k].default_value = v
    s('Base Color', col(base)); s('Roughness', rough); s('Metallic', metal)
    s('Coat Weight', coat); s('Coat Roughness', .04)
    s('Subsurface Weight', sss); s('Subsurface Radius', (.5, .2, .25)); s('Subsurface Scale', .25)
    s('Transmission Weight', trans); s('IOR', 1.4)
    if emit: s('Emission Color', col(base)); s('Emission Strength', emit)
    return m

def finish(o, m, sub=0):
    o.data.materials.clear(); o.data.materials.append(m)
    for p in o.data.polygons: p.use_smooth = True
    if sub:
        x = o.modifiers.new('s', 'SUBSURF'); x.levels = x.render_levels = sub
    return o

def sphere(loc, sc, m, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, location=loc, rotation=rot)
    o = bpy.context.object; o.scale = sc; return finish(o, m)

def cyl(loc, r, d, m, rot=(0, 0, 0), bev=.06, r2=None):
    if r2 is None: bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=r, depth=d, location=loc, rotation=rot)
    else: bpy.ops.mesh.primitive_cone_add(vertices=96, radius1=r, radius2=r2, depth=d, location=loc, rotation=rot)
    o = bpy.context.object
    b = o.modifiers.new('b', 'BEVEL'); b.width = bev; b.segments = 8; b.limit_method = 'ANGLE'
    return finish(o, m)

def torus(loc, R, r, m, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(location=loc, rotation=rot, major_radius=R, minor_radius=r, major_segments=96, minor_segments=24)
    return finish(bpy.context.object, m)

def rbox(loc, size, m, rad, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object; o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    b = o.modifiers.new('b', 'BEVEL'); b.width = rad; b.segments = 14
    return finish(o, m)

def tube(pts, r, m, taper=None):
    c = bpy.data.curves.new('t', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = r; c.bevel_resolution = 8; c.use_fill_caps = True; c.resolution_u = 24
    s = c.splines.new('NURBS'); s.points.add(len(pts)-1); s.use_endpoint_u = True; s.order_u = 4 if len(pts) > 3 else 3
    for i, p in enumerate(pts):
        s.points[i].co = (*p, 1); s.points[i].radius = taper[i] if taper else 1
    o = bpy.data.objects.new('t', c); bpy.context.collection.objects.link(o); c.materials.append(m); return o

def fuse(objs, m, voxel=.035, smooth=14):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join()
    o = bpy.context.object
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    r = o.modifiers.new('r', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = voxel; r.use_smooth_shade = True
    s = o.modifiers.new('sm', 'SMOOTH'); s.iterations = smooth; s.factor = .6
    return finish(o, m)

def capsule(R, L, top, bottom, seam=None):
    """Capsule along Z, two halves."""
    import bmesh
    res = []
    for sign, m in ((1, top), (-1, bottom)):
        rr = R if sign > 0 else R*.965
        prof = [(rr, 0), (rr, L/2)] + [(rr*math.cos(a), L/2+rr*math.sin(a)) for a in [math.pi/2*i/20 for i in range(1, 20)]] + [(0, L/2+rr)]
        me = bpy.data.meshes.new('c'); bm = bmesh.new()
        vs = [bm.verts.new((x, 0, z*sign)) for x, z in prof]
        es = [bm.edges.new((vs[i], vs[i+1])) for i in range(len(vs)-1)]
        bmesh.ops.spin(bm, geom=vs+es, cent=(0, 0, 0), axis=(0, 0, 1), angle=2*math.pi, steps=96)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me); bm.free()
        o = bpy.data.objects.new('c', me); bpy.context.collection.objects.link(o); finish(o, m); res.append(o)
    if seam: res.append(torus((0, 0, 0), R*.985, R*.035, seam))
    return res

def group(objs, rot=(0, 0, 0), loc=(0, 0, 0), sc=1):
    e = bpy.data.objects.new('g', None); bpy.context.collection.objects.link(e)
    for o in objs: o.parent = e
    e.rotation_euler = [math.radians(a) for a in rot]; e.location = loc; e.scale = (sc,)*3
    return e

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene; s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'; s.cycles.samples = 64; s.cycles.use_denoising = True
    s.render.film_transparent = True; s.view_settings.view_transform = 'Standard'
    s.render.image_settings.file_format = 'WEBP'; s.render.image_settings.color_mode = 'RGBA'; s.render.image_settings.quality = 88
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs[0].default_value = (1, .78, .86, 1); bg.inputs[1].default_value = .45
    for loc, size, e, c in [((-4, -4, 5), 3, 330, (1, 1, 1)), ((5, -3, 3), 2, 200, (1, .75, .86)),
                            ((0, 4, 5), 4, 330, (1, .45, .7)), ((0, -6, -2), 3, 50, (1, .6, .8))]:
        l = bpy.data.lights.new('a', 'AREA'); l.energy = e; l.size = size; l.color = c
        o = bpy.data.objects.new('a', l); bpy.context.collection.objects.link(o); o.location = loc
        o.rotation_euler = (Vector((0, 0, .6))-Vector(loc)).to_track_quat('-Z', 'Y').to_euler()

def shoot(name, target, ortho, px, elev=6, az=0):
    s = bpy.context.scene; c = bpy.data.cameras.new('c'); c.type = 'PERSP'; c.lens = 85
    o = bpy.data.objects.new('c', c); bpy.context.collection.objects.link(o); s.camera = o
    d = ortho*85/36; a, z = math.radians(elev), math.radians(az); t = Vector(target)
    o.location = t+Vector((math.sin(z)*math.cos(a)*d, -math.cos(z)*math.cos(a)*d, math.sin(a)*d))
    o.rotation_euler = (t-o.location).to_track_quat('-Z', 'Y').to_euler()
    s.render.resolution_x = s.render.resolution_y = int(px*SCALE); s.render.filepath = f'{OUT}/{name}.' + s.render.image_settings.file_format.lower()
    bpy.ops.render.render(write_still=True)

# ---------- characters
def buddy():
    pink = mat('pink', '#ff1f6d', sss=.35, rough=.12); pale = mat('pale', '#ffc4da', sss=.5, rough=.12)
    dark = mat('visor', '#08080b', rough=.08); eye = mat('eye', '#3dff8f', emit=1.6, coat=0); rim = mat('rim', '#c40f4e', rough=.15)
    o = capsule(1, 1.5, pink, pale, rim)
    o += [rbox((0, -.72, .78), (1.34, .62, .92), rim, .29), rbox((0, -.8, .78), (1.18, .6, .77), dark, .26)]
    for x in (-.2, .2): o.append(rbox((x, -.99, .78), (.26, .3, .38), eye, .11))
    o += [sphere((x*1.07, -.1, -.2), (.2, .2, .36), pink, (0, x*-.45, 0)) for x in (-1, 1)]
    group(o, (0, 9, -10)); shoot('buddy', (0, 0, 0), 4.0, 900)

# Lucik: snowshoe coat taken from his photos.
BEIGE, BROWN, DARK, WHITE, IRIS = '#c9a684', '#8d6a50', '#2b1c19', '#fffaf6', '#8fd0f2'

def coat(o, rule):
    """Bake modifiers, then paint every vertex with rule(x, y, z) -> linear rgba."""
    dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    o.modifiers.clear(); o.data = me
    at = me.color_attributes.new('coat', 'FLOAT_COLOR', 'POINT')
    for v in me.vertices: at.data[v.index].color = rule(*v.co)
    m = mat('coat', '#ffffff', sss=.08, rough=.24); nt = m.node_tree
    n = nt.nodes.new('ShaderNodeVertexColor'); n.layer_name = 'coat'
    nt.links.new(n.outputs['Color'], next(x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED').inputs['Base Color'])
    finish(o, m)

def mix(a, b, t): return [x+(y-x)*t for x, y in zip(a, b)]
def step(a, b, x):
    t = max(0, min(1, (x-a)/(b-a))); return t*t*(3-2*t)
def blob(x, y, z, c, r, soft=.18):
    """1 inside the ellipsoid, 0 outside."""
    d = math.sqrt(sum(((p-q)/k)**2 for p, q, k in zip((x, y, z), c, r))); return 1-step(1-soft, 1+soft, d)

def lucik_coat(x, y, z):
    be, br, dk, wh = map(col, (BEIGE, BROWN, DARK, WHITE))
    c = mix(be, br, step(.5, 1.0, abs(x))*step(1.0, .2, z)*.8)
    c = mix(c, br, step(.45, .8, abs(x))*step(1.0, 1.5, z)*.55)
    c = mix(c, dk, blob(x, y, z, (0, -.95, 1.42), (.86, .8, .58), .2))
    c = mix(c, wh, blob(x, y, z, (0, -.85, .22), (.56, .62, .78), .07))
    c = mix(c, dk, blob(x, y, z, (.76*(1 if x > 0 else -1), .05, 2.55), (.56, .8, .55), .16))
    for sx in (-1, 1):  # dark sleeves, white socks
        c = mix(c, dk, blob(x, y, z, (sx*.4, -.74, -.25), (.27, .36, .5), .12))
        c = mix(c, wh, blob(x, y, z, (sx*.34, -.95, -.84), (.42, .5, .31), .1))
    c = mix(c, wh, blob(x, y, z, (-.17, -1.05, 1.06), (.27, .35, .27), .08))
    c = mix(c, wh, blob(x, y, z, (-.07, -1.0, 1.36), (.085, .3, .24), .15))
    return c

def cat(mask=False, sleepy=False):
    dark = mat('dark', DARK, sss=.05, rough=.22); light = mat('light', WHITE, sss=.3, rough=.22)
    pink = mat('pink', '#ff3d84', sss=.3); inner = mat('inner', '#8a4a4c', rough=.3); eye = mat('eye', IRIS, emit=.35, rough=.05); blk = mat('blk', '#08070b', rough=.06)
    wht = mat('wht', '#ffffff', emit=1); chrome = mat('chrome', '#f1eef2', rough=.08, metal=1)
    parts = [sphere((0, 0, 1.45), (1.16, .95, .94), light), sphere((0, .1, .05), (.92, .8, 1.05), light),
             sphere((-.55, -.05, -.62), (.52, .62, .42), light), sphere((.55, -.05, -.62), (.52, .62, .42), light)]
    for x in (-1, 1): parts.append(cyl((x*.72, .05, 2.33), .5, 1.0, light, (0, x*.3, 0), 0, .05))
    for x in (-1, 1):
        parts += [sphere((x*.44, -.58, -.1), (.25, .25, .42), light, (-.35, 0, 0)), sphere((x*.36, -.74, -.5), (.22, .24, .36), light, (-.2, 0, 0)),
                  sphere((x*.34, -.88, -.84), (.29, .36, .21), light), sphere((x*.18, -.86, 1.12), (.27, .22, .2), light)]
    parts += [sphere((0, -.82, 1.0), (.2, .18, .13), light), sphere((0, -.86, 1.28), (.14, .16, .2), light)]
    coat(fuse(parts, light, .028, 10), lucik_coat)
    for x in (-1, 1):
        o = cyl((x*.715, -.2, 2.25), .27, .6, inner, (.14, x*.3, 0), 0, .03); o.scale[1] = .62
        if sleepy: tube([(x*.47-.2, -.9, 1.5), (x*.47-.1, -.99, 1.4), (x*.47+.1, -.99, 1.4), (x*.47+.2, -.9, 1.5)], .035, light)
        else:
            sphere((x*.46, -.765, 1.5), (.235, .14, .19), eye, (0, x*-.3, x*.4)); sphere((x*.45, -.868, 1.5), (.1, .05, .165), blk, (0, 0, x*.4))
            sphere((x*.45-.06, -.905, 1.57), (.042, .02, .045), wht)
        if not mask:
            for k in (-.11, .02, .15): tube([(x*.34, -1.02, 1.13+k*.4), (x*.8, -1.08, 1.13+k), (x*1.22, -.9, 1.1+k*1.7)], .012, wht)
    sphere((.01, -1.08, 1.24), (.105, .07, .07), blk)
    tube([(.6, .5, -.7), (1.3, .5, -.75), (1.6, .2, -.1), (1.35, .1, .5), (1.6, .05, .85)], .2, dark, [1, 1, .95, .9, .75]); sphere((1.6, .05, .85), (.15, .15, .15), dark)
    torus((0, -.02, .68), .74, .09, pink, (.12, 0, 0)); sphere((0, -.84, .55), (.14, .09, .14), chrome)
    if mask:
        clear = mat('clear', '#ffb3cf', rough=.05, trans=.55)
        ax = Vector((.62, -.72, -.3)).normalized(); base = Vector((0, -.93, 1.15)); q = ax.to_track_quat('Z', 'Y').to_euler()
        cyl(base+ax*.16, .5, .42, clear, q, .05, .3); torus(base-ax*.03, .48, .07, pink, q)
        cyl(base+ax*.95, .33, 1.25, clear, q, .05); torus(base+ax*.37, .33, .05, pink, q)
        cyl(base+ax*1.62, .36, .2, pink, q, .05)
        e = base+ax*1.86; rbox(e, (.42, .42, .42), pink, .12, q); cyl(e+Vector((0, 0, .42)), .19, .62, chrome, (0, 0, 0), .06)

def medal():
    chrome = mat('chrome', '#f4f2f5', rough=.1, metal=1, coat=0); import bmesh
    me = bpy.data.meshes.new('s'); bm = bmesh.new(); n = 96; ring = []
    for i in range(n):
        a = 2*math.pi*i/n; r = 1.2/(abs(math.cos(a))**.6+abs(math.sin(a))**.6)**(1/.6)+.17; ring.append(bm.verts.new((r*math.sin(a), 0, r*math.cos(a))))
    f = bm.faces.new(ring); g = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, verts=[v for v in g['geom'] if isinstance(v, bmesh.types.BMVert)], vec=(0, .34, 0))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('s', me); bpy.context.collection.objects.link(o)
    r = o.modifiers.new('r', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = .022; s = o.modifiers.new('sm', 'SMOOTH'); s.iterations = 35; s.factor = .7
    nt = bpy.context.scene.world.node_tree; bg = next(x for x in nt.nodes if x.type == 'BACKGROUND'); bg.inputs[1].default_value = 1
    co = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ'); ramp = nt.nodes.new('ShaderNodeValToRGB'); mp = nt.nodes.new('ShaderNodeMapRange')
    mp.inputs['From Min'].default_value = -1
    nt.links.new(co.outputs['Generated'], sep.inputs[0]); nt.links.new(sep.outputs['Z'], mp.inputs[0]); nt.links.new(mp.outputs[0], ramp.inputs[0]); nt.links.new(ramp.outputs[0], bg.inputs[0])
    el = ramp.color_ramp.elements; el[0].color = (.9, .9, .92, 1); el[1].color = (1, 1, 1, 1)
    for pos, v in ((.3, .75), (.4, .03), (.46, .25), (.55, .92), (.72, .8), (.8, .12), (.88, 1)):
        e = el.new(pos); e.color = (v, v, v*1.02, 1)
    finish(o, chrome); group([o], (14, 14, 20))

def icon():
    cat(); import bmesh
    def flat(name, h, verts, y):
        m = mat(name, h); n = m.node_tree; n.nodes.clear(); e = n.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = col(h)
        n.links.new(e.outputs[0], n.nodes.new('ShaderNodeOutputMaterial').inputs[0])
        me = bpy.data.meshes.new(name); me.from_pydata([(x, y, z) for x, z in verts], [], [range(len(verts))]); me.materials.append(m)
        o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
        for k in ('visible_diffuse', 'visible_glossy', 'visible_transmission', 'visible_shadow'): setattr(o, k, False)
    flat('bg', '#ff1668', [(-9, -9), (9, -9), (9, 9), (-9, 9)], 3)
    for i in range(12):
        a = 2*math.pi*i/12+.13; flat(f'r{i}', '#ff5a95', [(0, 1.5)]+[(9*math.sin(a+d), 1.5+9*math.cos(a+d)) for d in (-.13, .13)], 2.9)
    s = bpy.context.scene; s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGB'
    shoot('icon', (0, 0, 1.58), 3.5, 512, 4)

def run(name, f):
    if ONLY and name not in ONLY: return
    reset(); f()

P = lambda: mat('p', '#ff1f6d', sss=.35, rough=.12)
W = lambda: mat('w', '#fff3f7', sss=.3, rough=.15)
def f_caps(): group(capsule(.55, .95, P(), W()), (0, 42, 0), (0, 0, 0)); shoot('form-capsule', (0, 0, 0), 2.5, 360)
def f_tab():
    w = mat('w', '#ffd0e0', sss=.3, rough=.2); d = mat('d', '#e8417f', rough=.3)
    group([cyl((0, 0, 0), .95, .42, w, (math.pi/2, 0, 0), .16), rbox((0, -.215, 0), (.07, .03, 1.45), d, .012)], (14, 0, 32)); shoot('form-tablet', (0, 0, 0), 2.5, 360)
def f_gel():
    g = mat('g', '#ff9a1f', sss=.4, rough=.08); group([sphere((0, 0, 0), (.62, .62, 1.0), g)], (0, -40, 0)); shoot('form-gel', (0, 0, 0), 2.5, 360)
def f_drops():
    b = mat('b', '#b13cff', sss=.4, rough=.1); w = W(); l = mat('l', '#ffffff', rough=.3)
    group([cyl((0, 0, -.25), .58, 1.15, b, bev=.18), cyl((0, 0, -.28), .595, .55, l, bev=.02), cyl((0, 0, .48), .3, .36, w, bev=.05), cyl((0, 0, .82), .2, .42, P(), bev=.1)], (0, 14, 0)); shoot('form-drops', (0, 0, .08), 2.5, 360)
def f_powder():
    """Sachet: a pillow with crimped ends, a cut corner and a heap of powder in front."""
    import random; random.seed(4)
    mint = mat('mint', '#12cdb4', sss=.25, rough=.14); w = mat('w', '#ffffff', rough=.3); pw = mat('pw', '#fff6fa', rough=.75, coat=0, sss=.2); d = P()
    n, k, W2, H = 64, 96, .66, 1.02; vs = []; fs = []
    def y(u, v):  # half thickness; ribs on the sealed ends
        seal = step(.8, .7, abs(v)); return .03+.3*seal*(1-abs(u)**2.6)*(1-(abs(v)/.8)**4 if abs(v) < .8 else 0)+(1-seal)*.014*math.sin(v*H*95)
    for side in (-1, 1):
        for j in range(k+1):
            for i in range(n+1):
                u, v = 2*i/n-1, 2*j/k-1; vs.append((u*W2*(1-.05*math.cos(v*math.pi/2)), side*y(u, v), v*H))
    N = (n+1)*(k+1); at = lambda s, i, j: s*N+j*(n+1)+i
    for j in range(k):
        for i in range(n): fs += [(at(0, i, j), at(0, i+1, j), at(0, i+1, j+1), at(0, i, j+1)), (at(1, i, j), at(1, i, j+1), at(1, i+1, j+1), at(1, i+1, j))]
        fs += [(at(0, 0, j), at(0, 0, j+1), at(1, 0, j+1), at(1, 0, j)), (at(0, n, j), at(1, n, j), at(1, n, j+1), at(0, n, j+1))]
    for i in range(n): fs += [(at(0, i, 0), at(1, i, 0), at(1, i+1, 0), at(0, i+1, 0)), (at(0, i, k), at(0, i+1, k), at(1, i+1, k), at(1, i, k))]
    me = bpy.data.meshes.new('sachet'); me.from_pydata(vs, [], fs); o = bpy.data.objects.new('sachet', me); bpy.context.collection.objects.link(o); finish(o, mint)
    label = sphere((0, -.3, .1), (.34, .07, .34), w); drop = [rbox((0, -.385, .1), (.1, .05, .36), d, .02), rbox((0, -.388, .1), (.36, .05, .1), d, .02)]
    group([o, label]+drop, (-6, 12, -14), (-.06, .12, .12))
    heap = [sphere((.3, -.5, -.98), (.68, .42, .2), pw), sphere((.34, -.5, -.86), (.42, .32, .24), pw), sphere((.36, -.5, -.74), (.2, .18, .16), pw)]
    h = fuse(heap, pw, .03, 12); t = bpy.data.textures.new('grain', 'CLOUDS'); t.noise_scale = .05; m = h.modifiers.new('d', 'DISPLACE'); m.texture = t; m.strength = .05
    for _ in range(16):
        r = random.uniform(.018, .04); sphere((random.uniform(-.45, 1.0), random.uniform(-.95, -.75), -1.08), (r, r, r), pw)
    shoot('form-powder', (.04, 0, .02), 2.85, 360)
run('buddy', buddy)
run('lucik', lambda: (cat(), shoot('lucik', (.12, 0, .78), 4.5, 900)))
run('lucik-mask', lambda: (cat(True), shoot('lucik-mask', (.25, 0, .78), 4.5, 900)))
run('lucik-sleep', lambda: (cat(False, True), shoot('lucik-sleep', (.12, 0, .78), 4.5, 900)))
run('star', lambda: (medal(), shoot('star', (0, .1, 0), 2.7, 320)))
run('form-capsule', f_caps); run('form-tablet', f_tab); run('form-gel', f_gel); run('form-drops', f_drops); run('form-powder', f_powder)
run('icon', icon)
