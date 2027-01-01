"""Build a compact PBR beauty corner and preview render with Blender 5.x.

Run from the repository root:
  blender --background --factory-startup --python scripts/build_beauty_corner.py
"""
import bpy
import math
import os
import random
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'assets', 'models', 'ruins', 'frostspire_beauty_corner.glb')
PREVIEW = os.path.join(ROOT, '.verify', 'beauty-corner-render.png')
os.makedirs(os.path.dirname(OUT), exist_ok=True)
os.makedirs(os.path.dirname(PREVIEW), exist_ok=True)

bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
for block in bpy.data.materials: bpy.data.materials.remove(block)

def image_texture(name, kind):
    size = 384
    img = bpy.data.images.new(name, width=size, height=size, alpha=False)
    pixels = [0.0] * (size * size * 4)
    heights = [0.0] * (size * size)
    for y in range(size):
        v = y / size
        for x in range(size):
            u = x / size
            if kind == 'ice':
                low = (math.sin(u*math.tau*3 + math.sin(v*math.tau*2))*0.5 + math.sin(v*math.tau*5-u*math.tau*2)*0.5)
                grain = math.sin(u*math.tau*29 + math.cos(v*math.tau*17))*0.5 + math.cos(v*math.tau*37 + u*math.tau*13)*0.5
                vein = max(0.0, 1.0 - abs(math.sin((u*8.0 + math.sin(v*11.0)*0.08)*math.pi)) * 12.0)
                h = 0.46 + low*0.075 + grain*0.026 + vein*0.24
                col = (0.12 + h*0.30, 0.31 + h*0.36, 0.43 + h*0.40)
            else:
                cell = abs(math.sin(u*math.tau*13 + math.sin(v*math.tau*7)*0.35) * math.cos(v*math.tau*15-u*math.tau*4))
                grain = math.sin(u*math.tau*51)*math.cos(v*math.tau*43)
                h = 0.48 + cell*0.19 + grain*0.035
                col = (0.035+h*0.20, 0.055+h*0.22, 0.08+h*0.25)
            i = (y*size+x)*4
            pixels[i:i+4] = [max(0,min(1,c)) for c in (*col, 1.0)]
            heights[y*size+x] = h
    img.pixels.foreach_set(pixels)
    img.pack()
    return img, heights, size

def pbr_material(name, kind, roughness):
    color, heights, size = image_texture(name + '_Albedo', kind)
    rough_img = bpy.data.images.new(name + '_Roughness', width=size, height=size, alpha=False)
    rough_pixels = [0.0]*(size*size*4)
    for i,h in enumerate(heights):
        v = max(0.0,min(1.0, (0.28 + h*0.6) if kind == 'ice' else (0.62 + h*0.32)))
        rough_pixels[i*4:i*4+4] = [v,v,v,1.0]
    rough_img.pixels.foreach_set(rough_pixels)
    rough_img.pack()
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (0.45,0.6,0.72,1) if kind == 'ice' else (0.26,0.31,0.38,1)
    mat.use_nodes = True
    nt = mat.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.inputs['Roughness'].default_value = roughness
    if kind == 'ice':
        bsdf.inputs['Metallic'].default_value = 0.08
        bsdf.inputs['Coat Weight'].default_value = 0.52
        bsdf.inputs['Coat Roughness'].default_value = 0.18
    tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = color; tex.label = 'Packed procedural albedo'
    rough = nt.nodes.new('ShaderNodeTexImage'); rough.image = rough_img; rough.image.colorspace_settings.name = 'Non-Color'; rough.label = 'Packed roughness variation'
    bump = nt.nodes.new('ShaderNodeBump'); bump.inputs['Strength'].default_value = 0.24 if kind == 'ice' else 0.32; bump.inputs['Distance'].default_value = 0.07
    nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(rough.outputs['Color'], bsdf.inputs['Roughness'])
    nt.links.new(tex.outputs['Color'], bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    tex.location=(-600,160); rough.location=(-600,-40); bump.location=(-300,-100); bsdf.location=(0,120); out.location=(300,120)
    return mat

ice = pbr_material('Glacier_Ground_PBR', 'ice', 0.34)
stone = pbr_material('Frosted_Basalt_PBR', 'stone', 0.82)

# A small raised slab gives the composition a clear, authored display boundary.
bpy.ops.mesh.primitive_cube_add(size=1, location=(0,0,-0.16))
ground = bpy.context.object; ground.name='PBR Glacier Display Ground'; ground.dimensions=(5.4,5.4,0.28); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); ground.data.materials.append(ice)
bev = ground.modifiers.new('Soft chipped slab edges','BEVEL'); bev.width=0.12; bev.segments=3
ground.modifiers.new('Weighted corner normals','WEIGHTED_NORMAL')
ground.select_set(True); bpy.context.view_layer.objects.active=ground; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(island_margin=0.02); bpy.ops.object.mode_set(mode='OBJECT')

# One faceted basalt pillar with a broken, tapered crown.
random.seed(43)
n=10; verts=[]; faces=[]
rings=[(0.03,0.62),(0.26,0.53),(2.75,0.43),(3.15,0.48)]
for ri,(yy,rad) in enumerate(rings):
    for j in range(n):
        a=math.tau*j/n + (ri%2)*0.10
        wobble=1+random.uniform(-0.08,0.08)
        topdrop=(random.uniform(-0.16,0.22) if ri==len(rings)-1 else 0)
        verts.append((math.cos(a)*rad*wobble, math.sin(a)*rad*wobble, yy+topdrop))
for ri in range(len(rings)-1):
    for j in range(n):
        a=ri*n+j; b=ri*n+(j+1)%n; c=(ri+1)*n+(j+1)%n; d=(ri+1)*n+j
        faces.extend([(a,b,c),(a,c,d)])
faces.append(tuple(range(n-1,-1,-1))); faces.append(tuple((len(rings)-1)*n+j for j in range(n)))
mesh=bpy.data.meshes.new('Eroded ten-sided pillar mesh'); mesh.from_pydata(verts,[],faces); mesh.materials.append(stone)
pillar=bpy.data.objects.new('The Splitwatch Pillar',mesh); bpy.context.collection.objects.link(pillar); pillar.location=(-1.05,0,0.05)
for p in mesh.polygons: p.use_smooth=False
pillar.select_set(True); bpy.context.view_layer.objects.active=pillar; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(island_margin=0.02); bpy.ops.object.mode_set(mode='OBJECT')

# Dark inset fissure and ice splinters make a readable Earthshatter hero beat.
crackmat=bpy.data.materials.new('Earthshatter deep cyan fissure'); crackmat.diffuse_color=(0.018,0.18,0.28,1); crackmat.use_nodes=True
pbs=crackmat.node_tree.nodes.get('Principled BSDF'); pbs.inputs['Base Color'].default_value=(0.012,0.12,0.21,1); pbs.inputs['Metallic'].default_value=0.12; pbs.inputs['Roughness'].default_value=0.32; pbs.inputs['Emission Color'].default_value=(0.01,0.18,0.36,1); pbs.inputs['Emission Strength'].default_value=0.9
for branch in range(9):
    angle=math.tau*branch/9+0.1
    length=1.6+0.35*(branch%3)
    curve=bpy.data.curves.new('Jagged ice fracture','CURVE'); curve.dimensions='3D'; curve.bevel_depth=0.018; curve.bevel_resolution=2
    spline=curve.splines.new('POLY'); spline.points.add(4)
    for k,pt in enumerate(spline.points):
        dist=0.18+length*k/4; side=(random.random()-0.5)*0.15
        pt.co=(math.cos(angle)*dist-math.sin(angle)*side,math.sin(angle)*dist+math.cos(angle)*side,0.0,1)
    obj=bpy.data.objects.new('Earthshatter fissure',curve); bpy.context.collection.objects.link(obj); obj.location=(0,0,0.005); curve.materials.append(crackmat)

ice_mat=bpy.data.materials.new('Shattered Glacier Crystal'); ice_mat.diffuse_color=(0.27,0.76,0.94,1); ice_mat.use_nodes=True
ip=ice_mat.node_tree.nodes.get('Principled BSDF'); ip.inputs['Base Color'].default_value=(0.18,0.62,0.82,1); ip.inputs['Metallic'].default_value=0.16; ip.inputs['Roughness'].default_value=0.24; ip.inputs['Transmission Weight'].default_value=0.18; ip.inputs['Emission Color'].default_value=(0.06,0.28,0.42,1); ip.inputs['Emission Strength'].default_value=0.32
ice_albedo=bpy.data.images.get('Glacier_Ground_PBR_Albedo')
ice_rough=bpy.data.images.get('Glacier_Ground_PBR_Roughness')
ice_tex=ice_mat.node_tree.nodes.new('ShaderNodeTexImage'); ice_tex.image=ice_albedo; ice_tex.label='Packed Earthshatter crystal texture'
ice_rough_tex=ice_mat.node_tree.nodes.new('ShaderNodeTexImage'); ice_rough_tex.image=ice_rough; ice_rough_tex.image.colorspace_settings.name='Non-Color'
ice_bump=ice_mat.node_tree.nodes.new('ShaderNodeBump'); ice_bump.inputs['Strength'].default_value=0.28; ice_bump.inputs['Distance'].default_value=0.035
ice_mat.node_tree.links.new(ice_tex.outputs['Color'],ip.inputs['Base Color']); ice_mat.node_tree.links.new(ice_rough_tex.outputs['Color'],ip.inputs['Roughness']); ice_mat.node_tree.links.new(ice_tex.outputs['Color'],ice_bump.inputs['Height']); ice_mat.node_tree.links.new(ice_bump.outputs['Normal'],ip.inputs['Normal'])
for j in range(13):
    a=math.tau*j/13+random.uniform(-0.18,0.18); r=random.uniform(0.55,1.65); h=random.uniform(0.32,0.9)
    bpy.ops.mesh.primitive_cone_add(vertices=5, radius1=random.uniform(0.10,0.2), radius2=0.025, depth=h, location=(math.cos(a)*r,math.sin(a)*r,h*0.48+0.04))
    shard=bpy.context.object; shard.name='Earthshatter ice splinter'; shard.data.materials.append(ice_mat); shard.rotation_euler[2]=a; shard.rotation_euler[0]=random.uniform(-0.12,0.12)

# Blender preview lighting uses a sky environment plus broad area lights.
world=bpy.data.worlds.new('Frostspire HDR sky lighting'); bpy.context.scene.world=world; world.use_nodes=True
wn=world.node_tree.nodes; wn.clear(); bg=wn.new('ShaderNodeBackground'); sky=wn.new('ShaderNodeTexSky'); sky.sky_type='MULTIPLE_SCATTERING'; sky.sun_elevation=math.radians(24); sky.sun_rotation=math.radians(225); sky.air_density=1.15
world.node_tree.links.new(sky.outputs['Color'],bg.inputs['Color']); bg.inputs['Strength'].default_value=0.42
wo=wn.new('ShaderNodeOutputWorld'); world.node_tree.links.new(bg.outputs['Background'],wo.inputs['Surface'])
def area(name,loc,power,color,size,target):
    data=bpy.data.lights.new(name,'AREA'); data.energy=power; data.color=color; data.shape='DISK'; data.size=size
    obj=bpy.data.objects.new(name,data); bpy.context.collection.objects.link(obj); obj.location=loc; obj.rotation_euler=(Vector(target)-obj.location).to_track_quat('-Z','Y').to_euler()
area('Cold softbox key',(1.5,5.8,4.0),780,(0.66,0.82,1.0),4.5,(0,0.8,0))
area('Glacier rim',(0.2,3.6,-4.0),1050,(0.24,0.66,1.0),3.0,(0,1,0))
area('Warm ruin bounce',(-4.0,2.0,1.0),280,(1.0,0.67,0.38),2.4,(-0.6,1,0))

scene=bpy.context.scene; scene.render.engine='CYCLES'; scene.cycles.samples=32; scene.cycles.use_denoising=True
scene.render.resolution_x=1120; scene.render.resolution_y=800; scene.render.resolution_percentage=100
scene.view_settings.view_transform='AgX'
camdata=bpy.data.cameras.new('Beauty corner camera'); cam=bpy.data.objects.new('Beauty corner camera',camdata); bpy.context.collection.objects.link(cam)
cam.location=(7.8,-9.0,7.0); target=Vector((0,0,1.0)); cam.rotation_euler=(target- cam.location).to_track_quat('-Z','Y').to_euler(); camdata.lens=48; scene.camera=cam
scene.render.image_settings.file_format='PNG'; scene.render.filepath=PREVIEW
bpy.ops.render.render(write_still=True)

# Export just the authored set piece; Blender preview camera/lights stay in this script's render.
bpy.ops.object.select_all(action='DESELECT')
for obj in scene.objects:
    if obj.type in {'MESH','CURVE'}: obj.select_set(True)
bpy.context.view_layer.objects.active=ground
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_apply=True, export_texcoords=True, export_normals=True, export_materials='EXPORT', export_image_format='AUTO', export_yup=True)
print('BEAUTY_CORNER_GLTF',OUT,os.path.getsize(OUT))
print('BEAUTY_CORNER_RENDER',PREVIEW)
