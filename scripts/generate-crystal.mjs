// One faceted mineral specimen in the five supported mesh formats.
// Coordinates are in millimetres, Z up. OBJ, PLY and GLB use Y up below.
import { readFileSync, writeFileSync } from 'node:fs'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { Color, Vector3 } from 'three'

const file = ext => new URL('../Beispieldaten/40 Kristall.'+ext,import.meta.url)
const vertices=[], triangles=[]
const point=(x,y,z)=>vertices.push([x,y,z].map(v=>Math.round(v*1000)/1000))-1
function join(a,b) {
  for (let i=0;i<a.length;i++) {
    const j=(i+1)%a.length
    triangles.push([a[i],a[j],b[j]],[a[i],b[j],b[i]])
  }
}
function cap(ring,peak,base=false) {
  ring.forEach((v,i)=>{
    const next=ring[(i+1)%ring.length]
    triangles.push(base ? [next,v,peak] : [v,next,peak])
  })
}
function ring(n,angle,fn) {
  return Array.from({length:n},(_,i)=>{
    const t=2*Math.PI*i/n+angle
    return fn(Math.cos(t),Math.sin(t),i)
  })
}
const base=ring(17,0,(x,y)=>point(37*x,31*y,0))
const rock=ring(17,.08,(x,y,i)=>point((42+3*Math.sin(i*2))*x,(35+4*Math.cos(i*5))*y,6+2*Math.cos(i)))
const top=ring(17,.15,(x,y,i)=>point((34+2*Math.cos(i*3))*x,29*y,12+3*Math.sin(i*7)))
cap(base,point(0,0,0),true)
join(base,rock)
join(rock,top)
cap(top,point(0,0,16))
function prism(x,y,r,h,dx,dy,angle) {
  const size=h-8
  const shoulder=1-1.42*r/size
  const cross=(t,k)=>ring(6,angle,(u,v,i)=>{
    const f=t+Math.sin(4*i+angle)*r*.16/size
    return point(x+dx*f+r*k*u,y+dy*f+r*k*v,8+size*f)
  })
  const foot=cross(0,.84), edge=cross(shoulder,1)
  cap(foot,point(x,y,8),true)
  // Meet the filament change plane exactly, even on long vertical facets.
  if (edge.every(i=>vertices[i][2]>44)) {
    const seam=foot.map((v,i)=>{
      const [x0,y0,z0]=vertices[v], [x1,y1,z1]=vertices[edge[i]]
      const t=(44-z0)/(z1-z0)
      return point(x0+t*(x1-x0),y0+t*(y1-y0),44)
    })
    join(foot,seam)
    join(seam,edge)
  } else join(foot,edge)
  cap(edge,point(x+dx-r*.13,y+dy+r*.16,h))
}
prism(-5,7,13,91,-8,3,.12)
prism(13,10,10,71,16,6,.45)
prism(-21,2,8,56,-17,1,.28)
prism(-10,-9,10,60,-4,-12,.57)
prism(9,-7,11,52,10,-10,.21)
prism(23,-2,7,40,15,-2,.43)
prism(1,-20,6,36,3,-11,.68)
prism(-19,-14,5,30,-8,-7,.13)
prism(20,-15,4,27,9,-7,.39)
for(let i=0;i<19;i++) {
  const t=i*2*Math.PI/19
  prism(29*Math.cos(t),24*Math.sin(t),3+i%3*.55,20+i%4*2,5*Math.cos(t),5*Math.sin(t),i)
}
const pts=triangles.flatMap(face=>face.map(i=>vertices[i]))
const yUp=([x,y,z])=>[x,z,-y]
const colors=['263e60','324f72','3c6180','325372','3674ba','26a8bd','4993d2','57c6c3','91e3e1','c0efe7']
const rgb=triangles.flatMap((f,i)=>{
  const z=f.map(v=>vertices[v][2]).reduce((a,b)=>a+b)/3
  const hex=colors[z<14 ? i%4 : z>62 ? 8+i%2 : 4+Math.floor(i/2)%4]
  return f.map(()=>[0,2,4].map(n=>parseInt(hex.slice(n,n+2),16)))
})
const faces=(prefix,offset)=>triangles.map((_,i)=>prefix+[0,1,2].map(j=>i*3+j+offset).join(' ')).join('\n')
writeFileSync(file('obj'), pts.map((v,i)=>'v '+yUp(v).join(' ')+' '+rgb[i].map(c=>(c/255).toFixed(4)).join(' ')).join('\n')+'\n'+faces('f ',1)+'\n')
writeFileSync(file('ply'),['ply','format ascii 1.0','element vertex '+pts.length,...['x','y','z'].map(k=>'property float '+k),
  ...['red','green','blue'].map(k=>'property uchar '+k),'element face '+triangles.length,'property list uchar int vertex_indices','end_header',
  ...pts.map((v,i)=>[...yUp(v),...rgb[i]].join(' ')),faces('3 ',0),''].join('\n'))
const stl=Buffer.alloc(84+50*triangles.length)
stl.writeUInt32LE(triangles.length,80)
triangles.forEach((face,i)=>{
  const [a,b,c]=face.map(n=>new Vector3(...vertices[n]))
  const normal=b.sub(a).cross(c.sub(a)).normalize().toArray()
  const data=[...normal,...face.flatMap(n=>vertices[n])]
  data.forEach((v,j)=>stl.writeFloatLE(v,84+i*50+j*4))
})
writeFileSync(file('stl'),stl)
const coords=pts.map(p=>yUp(p).map(n=>Math.fround(n/1000)))
const bin=Buffer.from(new Float32Array([...coords.flat(),...rgb.flatMap(v=>new Color(...v.map(n=>n/255)).convertSRGBToLinear().toArray())]).buffer)
const accessor={componentType:5126,count:pts.length,type:'VEC3'}
const gltf={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0,COLOR_0:1},material:0}]}],
  materials:[{pbrMetallicRoughness:{metallicFactor:.18,roughnessFactor:.48}}],
  buffers:[{byteLength:bin.length}],bufferViews:[0,1].map(n=>({buffer:0,byteOffset:n*bin.length/2,byteLength:bin.length/2,target:34962})),
  accessors:[{...accessor,bufferView:0,min:[0,1,2].map(i=>Math.min(...coords.map(p=>p[i]))),max:[0,1,2].map(i=>Math.max(...coords.map(p=>p[i])))},{...accessor,bufferView:1}]}
const json=JSON.stringify(gltf)
const chunk=Buffer.from(json.padEnd(Math.ceil(json.length/4)*4))
function uint(...values){const out=Buffer.alloc(values.length*4);values.forEach((n,i)=>out.writeUInt32LE(n,4*i));return out}
writeFileSync(file('glb'),Buffer.concat([uint(0x46546c67,2,28+chunk.length+bin.length,chunk.length,0x4e4f534a),chunk,uint(bin.length,0x004e4942),bin]))
const zip=unzipSync(readFileSync(file('3mf')))
zip['Metadata/custom_gcode_per_layer.xml']=strToU8('<custom_gcodes><layer top_z="44" type="2" extruder="2"/></custom_gcodes>')
zip['3D/3dmodel.model']=strToU8('<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object type="model" id="1"><mesh><vertices>'+
  vertices.map(([x,y,z])=>`<vertex x="${x}" y="${y}" z="${z}"/>`).join('')+'</vertices><triangles>'+
  triangles.map(([a,b,c])=>`<triangle v1="${a}" v2="${b}" v3="${c}"/>`).join('')+'</triangles></mesh></object></resources><build><item objectid="1"/></build></model>')
writeFileSync(file('3mf'),zipSync(zip,{mtime:new Date(2026,11,13)}))
console.log(triangles.length,'triangles')
