"""Blender 5.3 background render: blender -b -P art/blitz.py -- ball (or city)."""
import bpy, random, sys
from mathutils import Vector
from pathlib import Path
from math import sin, cos, pi

random.seed(27)
out = Path(__file__).resolve().parents[1] / 'tvos/BuzzworthyTV'
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 16
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 4
scene.render.film_transparent = True
scene.render.image_settings.color_mode = 'RGBA'
scene.render.image_settings.file_format = 'PNG'
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.world = bpy.data.worlds.new('Midnight')
scene.world.color = (.045,.04,.12)
prefs = bpy.context.preferences.addons['cycles'].preferences
try:
    prefs.compute_device_type = 'OPTIX'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == 'OPTIX'
    if any(d.use for d in prefs.devices):
        scene.cycles.device = 'GPU'
except TypeError:
    pass

def material(name, color, metallic=0, glow=0, rough=.22):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    shader = m.node_tree.nodes.get('Principled BSDF')
    for key, value in [('Base Color',(*color,1)),('Metallic',metallic),('Roughness',rough),
                       ('Emission Color',(*color,1)),('Emission Strength',glow)]:
        shader.inputs[key].default_value = value
    return m

def light(position, color, power, size):
    bpy.ops.object.light_add(type='AREA',location=position)
    source = bpy.context.object
    source.rotation_euler = (-Vector(position)).to_track_quat('-Z','Y').to_euler()
    source.data.shape = 'DISK'
    source.data.size = size
    source.data.energy = power
    source.data.color = color

def camera(pos, target, width):
    bpy.ops.object.camera_add(location=pos)
    scene.camera = bpy.context.object
    scene.camera.data.type = 'ORTHO'
    scene.camera.data.ortho_scale = width
    scene.camera.rotation_euler = (Vector(target)-Vector(pos)).to_track_quat('-Z','Y').to_euler()

verts, faces, indexes, mats = [], [], [], []
def polygon(points, m):
    if m not in mats:
        mats.append(m)
    faces.append(list(range(len(verts),len(verts)+len(points))))
    verts.extend(points)
    indexes.append(mats.index(m))

def assemble():
    mesh = bpy.data.meshes.new('Blitz')
    mesh.from_pydata(verts,[],faces)
    for m in mats:
        mesh.materials.append(m)
    mesh.polygons.foreach_set('material_index',indexes)
    obj = bpy.data.objects.new('Blitz',mesh)
    scene.collection.objects.link(obj)
    return obj

def ball():
    camera((0,-8,.6),(0,0,0),2.16)
    scene.render.resolution_x = scene.render.resolution_y = 768
    light((-3,-4,4),(1,.92,.72),580,2.2)
    light((2,-1,-2),(.18,.6,1),180,1.6)
    light((3,1,1),(1,.09,.55),680,2.4)
    light((-2,1,-1),(.03,.77,1),440,1.7)
    gold = material('Champagne',(1,.49,.12),.76,.48)
    crystal = [material(str(i),rgb,.6,.12,.13) for i,rgb in enumerate([
        (.035,.49,.83),(.12,.1,.69),(.52,.78,1),(.05,.9,.76),(.52,.06,.54),(.91,.48,.18)])]
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3,radius=1)
    core = bpy.context.object
    core.data.materials.append(gold)
    for face in core.data.polygons:
        tri = [core.data.vertices[i].co.copy() for i in face.vertices]
        mid = sum(tri,Vector())/3
        edge = [v.lerp(mid,.054) for v in tri]
        inner = [v.lerp(mid,.4)+mid.normalized()*.032 for v in edge]
        top = mid + mid.normalized()*.062
        shade = random.choice(crystal[:4] if random.random()<.75 else crystal)
        for i in range(3):
            polygon([edge[i-1],edge[i],inner[i],inner[i-1]],shade)
            polygon([inner[i-1],inner[i],top],random.choice([shade,shade,crystal[2]]))
    assemble()
    pin = material('Diamond',(1,.83,.54),.2,5)
    for v in core.data.vertices:
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2,radius=.015,location=v.co)
        bpy.context.object.data.materials.append(pin)
    scene.render.filepath = str(out/'BlitzCrystal.png')

def city():
    camera((0,-45,4.7),(0,0,4.7),40)
    scene.render.resolution_x, scene.render.resolution_y = 2560, 768
    light((-9,-12,12),(.17,.34,1),1250,13)
    light((13,5,9),(1,.04,.35),1900,10)
    blocks = [material('Dusk'+str(i),c,.32,.36) for i,c in enumerate(
        [(.009,.006,.034),(.026,.023,.11),(.11,.04,.22),(.18,.055,.27)])]
    lamps = [material('Neon'+str(i),c,.15,2.1) for i,c in enumerate(
        [(1,.51,.13),(.95,.13,.34),(.03,.58,1),(.67,.29,1),(1,.82,.52)])]
    def box(x,y,z,w,d,h,m):
        corners = [(x-w/2,y,z),(x+w/2,y,z),(x+w/2,y+d,z),(x-w/2,y+d,z)]
        top = [(a,b,z+h) for a,b,_ in corners]
        for j in range(4):
            polygon([corners[j-1],corners[j],top[j],top[j-1]],m)
        polygon(top,m)
    def tower(x,y,w,h,layer,spire):
        m = blocks[layer]
        neon = random.choice(lamps)
        n = max(2,int(w/.115))
        step = w/n
        box(x,y,0,w,w,h,m)
        for row in range(int(h/.16)):
            if random.random()<.18:
                continue
            for col in range(n):
                if random.random()<.56:
                    continue
                a = x-w/2+(col+.22)*step
                b = row*.16+.03
                polygon([(a,y-.01,b),(a+step*.55,y-.01,b),(a+step*.55,y-.01,b+.057),(a,y-.01,b+.057)],
                        random.choice([neon,lamps[0],lamps[4]]))
        if spire or random.random()<.23:
            for side in [-1,1]:
                box(x+side*w*.46,y-.025,.2*h,.018,.02,.8*h,neon)
            for k in range(1,5):
                box(x,y,h,w*(1-.17*k),w,.16,m)
                box(x,y-.027,h,w*(1-.17*k),.04,.026,neon)
                h+=.16
            box(x,y,h,.035,.03,.86,neon)
            box(x,y,h+.86,.06,.04,.05,lamps[1])
        else:
            box(x,y,h,w*.66,w,.16,m)
            if random.random()<.48:
                box(x,y-.03,h,w,.04,.027,neon)
    for layer in [3,2,1,0]:
        x=-21
        while x<21:
            w=random.uniform(.38,1.28)
            height=random.uniform(.35,1.3)*(.58+layer*.35+2.4*(abs(x)/20)**5)
            tower(x+w/2,layer*2,w,height,layer,False)
            x+=w+random.uniform(.015,.16)
    for x,h in [(-18,6.9),(-16.3,4.2),(17,5.6),(19,7.8),(-10,2.4),(12.4,2.15)]:
        tower(x,-2,1.1,h,1,True)
    box(0,-3,-1.5,42,.3,1.5,blocks[0])
    for x in range(-200,201,2):
        color=random.choice(lamps)
        for i in range(random.randint(3,15)):
            w=random.uniform(.02,.21)
            z=-random.random()**2*1.4
            a=x*.1+random.uniform(-.16,.16)
            polygon([(a,-3.1,z),(a+w,-3.1,z),(a+w,-3.1,z+.012),(a,-3.1,z+.012)],color)
    scene.render.filepath=str(out/'BlitzSkyline.png')
    return assemble()


if sys.argv[-1]=='drop':
    exec(Path(__file__).with_name('drop.py').read_text())
    raise SystemExit(0)
elif sys.argv[-1]=='ball':
    ball()
else:
    city()
bpy.ops.render.render(write_still=True)
