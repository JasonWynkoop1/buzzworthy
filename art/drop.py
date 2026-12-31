"""Called by blitz.py -- drop. Render a 10 second, 24 fps orbit with Cycles."""
import os
from mathutils import Euler
folder = Path(os.environ['BLITZ_FRAMES'])
folder.mkdir(parents=True,exist_ok=True)
ball()
bpy.ops.object.select_all(action='DESELECT')
pieces = [obj for obj in scene.objects if obj.type=='MESH']
for obj in pieces:
    obj.select_set(True)
bpy.context.view_layer.objects.active = pieces[0]
bpy.ops.object.join()
orb = bpy.context.object
bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
lights=[obj for obj in scene.objects if obj.type=='LIGHT']
# Keep studio lights fixed relative to camera rather than spinning with the jewels.
for obj in lights:
    obj['start']=tuple(obj.location)
verts.clear();faces.clear();indexes.clear();mats.clear()
buildings=city()
buildings.location=(0,6,0)
for i in (-1,1):
    second=buildings.copy()
    scene.collection.objects.link(second)
    second.location=(i*7,12,1.4)
    second.scale=(.85,1,1.32)
cam=scene.camera
cam.data.type='PERSP'
cam.data.lens=44
scene.render.resolution_x,scene.render.resolution_y=1280,720
scene.cycles.samples=5
scene.cycles.denoiser='OPTIX' if scene.cycles.device=='GPU' else 'OPENIMAGEDENOISE'
scene.cycles.max_bounces=2
scene.render.use_persistent_data=True
scene.render.film_transparent=False
scene.render.image_settings.file_format='JPEG'
scene.render.image_settings.quality=96
scene.render.fps=24
scene.frame_end=240
# Violet twilight gradient in world space.
world=scene.world
world.use_nodes=True
nodes=world.node_tree.nodes
links=world.node_tree.links
coord=nodes.new('ShaderNodeTexCoord')
xyz=nodes.new('ShaderNodeSeparateXYZ')
links.new(coord.outputs['Normal'],xyz.inputs[0])
mapping=nodes.new('ShaderNodeMapRange')
mapping.inputs[1].default_value=-.22
mapping.inputs[2].default_value=.43
links.new(xyz.outputs['Z'],mapping.inputs[0])
ramp=nodes.new('ShaderNodeValToRGB')
ramp.color_ramp.elements[0].color=(.004,.003,.033,1)
ramp.color_ramp.elements[1].color=(.75,.058,.25,1)
ramp.color_ramp.elements.new(.45).color=(.042,.009,.17,1)
links.new(mapping.outputs[0],ramp.inputs[0])
links.new(ramp.outputs[0],nodes.get('Background').inputs[0])
nodes.get('Background').inputs[1].default_value=.85
brass=material('Rail',(.98,.41,.036),.84,.18)
lit=material('Lamp',(1,.41,.07),.45,4)
aqua=material('Aqua',(.018,.82,1),.23,3)
pink=material('Rose',(1,.038,.25),.18,2)
def cylinder(r,z,h,mat):
    bpy.ops.mesh.primitive_cylinder_add(vertices=48,radius=r,depth=h,location=(0,0,z))
    bpy.context.object.data.materials.append(mat)
cylinder(.053,8,16,brass)
cylinder(.36,1.5,3,brass)
for i in range(14):
    cylinder(.38+i*.037,2.45+i*.042,.04,lit if i%3==0 else brass)
# Distant bursts are individual 3D light trails with ballistic arcs.
sparks=[]
for i in range(16):
    verts.clear();faces.clear();indexes.clear();mats.clear()
    for j in range(80):
        a=j*2.39996
        ray=Vector((sin(a),random.uniform(-.58,.58),cos(a)))*random.uniform(1.4,3.7)
        side=Vector((cos(a),0,-sin(a)))*.014
        shade=[lit,aqua,pink][i%3]
        for q in [.33,.58,.76,.94]:
            p=ray*q
            tail=p+ray*(.16 if q==.33 else .048)
            polygon([p-side,p+side,tail+side,tail-side],shade)
            polygon([p-side,p+side,tail+side,tail-side][::-1],shade)
    obj=assemble()
    sparks.append(obj)
    start=i*.62-.8
    x=(-1 if i%2==0 else 1)*random.uniform(4.3,7.7)
    height=11.6-.78*start+random.uniform(-1,2.3)
    for k in range(0,49,2):
        t=k/48
        obj.location=(x,10+(.5 if i%2 else 0),height-1.4*t*t)
        size=(1-(1-t)**3)*min(1,(1-t)*4)
        obj.scale=(size,size,size)
        obj.keyframe_insert('location',frame=round(start*24)+k)
        obj.keyframe_insert('scale',frame=round(start*24)+k)
# Gold streamers tumbling in front of the city.
verts.clear();faces.clear();indexes.clear();mats.clear()
for i in range(980):
    x=random.uniform(-9,9)
    if abs(x)<1.45:continue
    pos=Vector((x,random.uniform(-2.5,6),random.uniform(0,24)))
    rot=Euler((random.random()*pi,random.random()*pi,random.random()*pi)).to_matrix()
    polygon([pos+rot@Vector((u,0,v)) for u,v in [(-.018,-.061),(.018,-.061),(.018,.061),(-.018,.061)]],random.choice([lit,brass,pink,aqua]))
confetti=assemble()
for f in range(1,241):
    t=(f-1)/239
    z=11.5-7.4*t
    orb.location=(0,0,z)
    orb.rotation_euler=(.12*sin(t*10),.16*sin(6*t),t*pi*3.6)
    for obj in [orb]:
        obj.keyframe_insert('location',frame=f)
        obj.keyframe_insert('rotation_euler',frame=f)
    for obj in lights:
        obj.location=Vector(obj['start'])+Vector((0,0,z))
        obj.keyframe_insert('location',frame=f)
    angle=.39*cos(t*pi*1.18)
    distance=6.6+1.8*sin(pi*t)-.32*t
    cam.location=(distance*sin(angle),-distance*cos(angle),z+.95-1.42*t)
    cam.rotation_euler=(Vector((0,0,z))-cam.location).to_track_quat('-Z','Y').to_euler()
    cam.keyframe_insert('location',frame=f)
    cam.keyframe_insert('rotation_euler',frame=f)
    confetti.location=(.18*sin(12*t),0,-13*t)
    confetti.rotation_euler.z=t*.6
    confetti.keyframe_insert('location',frame=f)
    confetti.keyframe_insert('rotation_euler',frame=f)
scene.render.filepath=str(folder/'frame')
if os.environ.get('BLITZ_PREVIEW'):
    for frame in (1,120,240):
        scene.frame_set(frame)
        scene.render.filepath=str(folder/f'preview{frame}.jpg')
        bpy.ops.render.render(write_still=True)
else:
    bpy.ops.render.render(animation=True)
