import { strFromU8, type Unzipped } from 'fflate'
import * as THREE from 'three'

// Some slicers keep colour assignments in project files, outside the 3MF mesh.
// Use their part IDs and build order, without executing embedded printer commands.
export function applyFilaments(model: THREE.Group, files: Unzipped) {
  const project = files['Metadata/project_settings.config']
  const settings = files['Metadata/model_settings.config']
  if (!project || !settings) return []
  const used = new Set<string>()
  const xml = (data: Uint8Array) => {
    const text = strFromU8(data)
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error()
    return new DOMParser().parseFromString(text,'application/xml')
  }
  const palette = JSON.parse(strFromU8(project)).filament_colour
  if (!Array.isArray(palette)) return []
  const color = (n: number) => /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(palette[n-1]) ? String(palette[n-1]).slice(0,7) : ''
  const extruder = (el?: Element) => Number(el && Array.from(el.children).find(c=>c.getAttribute('key')==='extruder')?.getAttribute('value'))
  const objects = Array.from(xml(settings).querySelectorAll('object'))
  const layers = files['Metadata/custom_gcode_per_layer.xml']
  const changes = layers ? Array.from(xml(layers).querySelectorAll('[top_z][extruder]'))
    .filter(n => n.getAttribute('type') === '2').map(n => ({ z:Number(n.getAttribute('top_z')), color:color(Number(n.getAttribute('extruder'))) }))
    .filter(n=>n.color && Number.isFinite(n.z)).sort((a,b)=>a.z-b.z).slice(0,64) : []
  const build = xml(files['3D/3dmodel.model'])
  const resources = Array.from(build.querySelectorAll('resources > object'))
  model.updateMatrixWorld(true)
  Array.from(build.querySelectorAll('build > item')).forEach((item,i) => {
    const root = model.children[i]
    const id = item.getAttribute('objectid')
    const obj = objects.find(o=>o.getAttribute('id')===id)
    const resource = resources.find(o=>o.getAttribute('id')===id)
    if (!root || !obj || !resource) return
    const components = resource.querySelectorAll('components > component')
    const parts = Array.from(obj.querySelectorAll('part'))
    root.children.forEach((group,j) => {
      const componentId = components[j]?.getAttribute('objectid') ?? id
      const part = parts.find(p=>p.getAttribute('id')===componentId)
      const base = color(extruder(part) || extruder(obj))
      if (!base) return
      group.traverse(mesh => {
        if (!(mesh instanceof THREE.Mesh) || mesh.geometry.attributes.color || Array.isArray(mesh.material) || mesh.material.map) return
        const geometry = mesh.geometry.clone()
        const positions = geometry.attributes.position
        const matrix = mesh.matrixWorld.elements
        const elevation = (i: number) => {
          const index = geometry.index?.getX(i) ?? i
          return matrix[2]*positions.getX(index)+matrix[6]*positions.getY(index)+matrix[10]*positions.getZ(index)+matrix[14]
        }
        const count = geometry.index?.count ?? positions.count
        const groups = new Map<string,number[]>()
        for (let k=0;k<count;k+=3) {
          const z = (elevation(k)+elevation(k+1)+elevation(k+2))/3
          const fill = changes.findLast(c=>c.z<=z)?.color || base
          const faces = groups.get(fill) ?? []
          for (let v=0;v<3;v++) faces.push(geometry.index?.getX(k+v) ?? k+v)
          groups.set(fill,faces)
        }
        const indices: number[] = []
        const materials: THREE.MeshStandardMaterial[] = []
        geometry.clearGroups()
        for (const [fill,faces] of groups) {
          geometry.addGroup(indices.length,faces.length,materials.length)
          for (const v of faces) indices.push(v)
          materials.push(new THREE.MeshStandardMaterial({ color:fill, roughness:.74, flatShading:true }))
          used.add(fill)
        }
        geometry.setIndex(indices)
        mesh.geometry = geometry
        mesh.material = materials
      })
    })
  })
  return Array.from(used)
}
