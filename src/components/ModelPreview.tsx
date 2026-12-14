import { tr, language } from '../locale'
import { useMagnify } from '../useMagnify'
import { useEffect, useRef, useState } from 'react'
import { Box, Maximize } from 'lucide-react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { SVGRenderer } from 'three/addons/renderers/SVGRenderer.js'

async function load(file: File, signal: AbortSignal) {
  const format = file.name.split('.').at(-1)!.toLowerCase()
  const manager = new THREE.LoadingManager()
  manager.setURLModifier(url => {
    if (!/^(blob:|data:)/i.test(url)) throw new Error(tr("Das Modell verweist auf externe Dateien."))
    return url
  })
  const bytes = await file.arrayBuffer()
  if (format==='step'||format==='stp') {
    const {decode}=await import('../model/decoder')
    const meshes=await decode<import('occt-import-js').StepMesh[]>(new Worker(new URL('../model/step.worker.ts',import.meta.url),{type:'module'}),bytes,signal)
    const model=new THREE.Group()
    for (const mesh of meshes) {
      const geometry=new THREE.BufferGeometry()
      geometry.setAttribute('position',new THREE.Float32BufferAttribute(mesh.attributes.position.array,3))
      geometry.setIndex(mesh.index.array)
      if (mesh.attributes.normal) geometry.setAttribute('normal',new THREE.Float32BufferAttribute(mesh.attributes.normal.array,3))
      else geometry.computeVertexNormals()
      const color=mesh.color ? new THREE.Color(...mesh.color) : new THREE.Color(0x82acd9)
      model.add(new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color,roughness:.65,side:THREE.DoubleSide})))
    }
    return model
  }
  if (format === 'glb') {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
    return (await new GLTFLoader(manager).parseAsync(bytes, '')).scene
  }
  if (format === 'obj') {
    const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js')
    return new OBJLoader(manager).parse(new TextDecoder().decode(bytes))
  }
  if (format === '3mf') {
    // Preflight the central directory without decompressing any parts.
    const { unzipSync } = await import('fflate')
    let remaining = 192 * 1024 * 1024
    const files = unzipSync(new Uint8Array(bytes), { filter: ({ originalSize, name }) => {
      if ((remaining -= originalSize) < 0) throw new Error(tr("Die entpackten Bauteile sind größer als 192 MiB."))
      return originalSize < 8 * 1024 * 1024 && ['Metadata/project_settings.config','Metadata/model_settings.config',
        'Metadata/custom_gcode_per_layer.xml','3D/3dmodel.model'].includes(name)
    } })
    const { ThreeMFLoader } = await import('three/addons/loaders/3MFLoader.js')
    const model = new ThreeMFLoader(manager).parse(bytes)
    try { model.userData.filaments = (await import('../model/filaments')).applyFilaments(model,files) }
    catch { /* Optional slicer metadata may be missing or malformed. */ }
    return model
  }
  const Loader = format === 'ply' ? (await import('three/addons/loaders/PLYLoader.js')).PLYLoader
    : (await import('three/addons/loaders/STLLoader.js')).STLLoader
  const geometry = new Loader(manager).parse(bytes)
  const vertexColors = !!geometry.attributes.color
  if (format === 'ply' && !geometry.index) return new THREE.Points(geometry, new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors }))
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: vertexColors ? 0xffffff : 0x80ace2, vertexColors, roughness: 0.62 }))
}

function release(model: THREE.Object3D) {
  const resources = new Set<{ dispose(): void }>()
  model.traverse(obj => {
    if (!(obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points)) return
    resources.add(obj.geometry)
    for (const mat of [obj.material].flat()) {
      resources.add(mat)
      for (const value of Object.values(mat)) if (value instanceof THREE.Texture) {
        resources.add(value)
        if (typeof ImageBitmap !== 'undefined' && value.image instanceof ImageBitmap) value.image.close()
      }
    }
  })
  resources.forEach(item => item.dispose())
}

function view(host: HTMLElement, model: THREE.Object3D) {
  const box = new THREE.Box3().setFromObject(model)
  const center = box.getCenter(new THREE.Vector3())
  let radius = box.getBoundingSphere(new THREE.Sphere()).radius
  if (!Number.isFinite(radius) || radius <= 0) throw new Error(tr("Leeres Modell"))
  const parts = new Set<THREE.MeshStandardMaterial>()
  let triangles = 0
  model.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return
    if (!obj.geometry.attributes.normal) obj.geometry.computeVertexNormals()
    triangles += Math.floor((obj.geometry.index ?? obj.geometry.attributes.position).count / 3)
    for (const mat of [obj.material].flat()) {
      mat.side = THREE.DoubleSide
      parts.add(mat)
    }
  })
  // The corners of the bounding box often contain no geometry at all.
  if (triangles && triangles<300000) {
    const v = new THREE.Vector3()
    let max = 0
    model.traverse(o=>{
      if (!(o instanceof THREE.Mesh)) return
      for (let i=0;i<o.geometry.attributes.position.count;i++) {
        v.fromBufferAttribute(o.geometry.attributes.position,i).applyMatrix4(o.matrixWorld)
        max = Math.max(max,v.distanceToSquared(center))
      }
    })
    if (max>0 && Number.isFinite(max)) radius=Math.sqrt(max)
  }
  const scene = new THREE.Scene()
  const group = new THREE.Group()
  group.add(model)
  group.position.copy(center).negate().divideScalar(radius)
  group.scale.setScalar(1 / radius)
  scene.add(group, new THREE.HemisphereLight(0xfffaff, 0x7787aa, 1.12))
  const key = new THREE.DirectionalLight(0xfff7ec, 2.8)
  key.position.set(-3.5, 6, 4)
  const rim = new THREE.DirectionalLight(0xa6ceff, 2)
  rim.position.set(4, 2, -3)
  scene.add(key, rim)
  const camera = new THREE.PerspectiveCamera(36, 1, 0.005, 1000)
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true, preserveDrawingBuffer: true })
  if (!context && (triangles > 25000 || !triangles)) throw new Error(tr("Dieses Modell benötigt WebGL 2."))
  const renderer = context ? new THREE.WebGLRenderer({ canvas, context, alpha: true }) : new SVGRenderer()
  if (renderer instanceof THREE.WebGLRenderer) renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  else renderer.setPrecision(3)
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(8,8),new THREE.ShadowMaterial({opacity:.32,depthWrite:false}))
  if (context && renderer instanceof THREE.WebGLRenderer && triangles && triangles<1000000) {
    renderer.shadowMap.enabled=true
    renderer.shadowMap.type=THREE.PCFShadowMap
    key.castShadow=true
    key.shadow.mapSize.set(1024,1024)
    Object.assign(key.shadow.camera,{left:-1.25,right:1.25,top:1.25,bottom:-1.25,near:4,far:12})
    key.shadow.camera.updateProjectionMatrix()
    key.shadow.normalBias=.007
    key.shadow.bias=-.0003
    key.shadow.radius=3
    model.traverse(obj=>{
      if (obj instanceof THREE.Mesh) obj.castShadow=obj.receiveShadow=true
    })
    ground.rotation.x=-Math.PI/2
    ground.position.y=(box.min.y-center.y)/radius-.002
    ground.receiveShadow=true
    scene.add(ground)
  }
  const surface = renderer.domElement
  host.append(surface)
  const controls = new OrbitControls(camera, host)
  controls.minDistance = 0.05
  controls.maxDistance = 150
  const render = () => renderer.render(scene, camera)
  const fit = () => {
    const angle = Math.atan(Math.tan(Math.PI / 10) * Math.min(1, camera.aspect))
    camera.position.set(1, 0.72, 1.5).setLength(1.17 / Math.sin(angle))
    controls.target.set(0, 0, 0)
    controls.update()
    render()
  }
  let fitted = false
  const resize = () => {
    const width = Math.max(host.clientWidth, 1)
    const height = Math.max(host.clientHeight, 1)
    renderer.setSize(width, height)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    if (!fitted) { fitted = true; fit() } else render()
  }
  const observer = new ResizeObserver(resize)
  controls.addEventListener('change', render)
  observer.observe(host)
  resize()
  return {
    fit, triangles, filaments: (model.userData.filaments ?? []) as string[],
    magnify(k:number) {
      camera.position.sub(controls.target).multiplyScalar(1/k).add(controls.target)
      controls.update()
    },
    wireframe(value: boolean) { ground.visible=!value; parts.forEach(mat => { mat.wireframe = value }); render() },
    close() {
      observer.disconnect()
      controls.dispose()
      ground.geometry.dispose()
      ground.material.dispose()
      key.shadow.dispose()
      surface.remove()
      if (renderer instanceof THREE.WebGLRenderer) { renderer.dispose(); renderer.forceContextLoss() }
    },
  }
}

export default function ModelPreview({ file }: { file: File }) {
  const host = useRef<HTMLDivElement>(null)
  const [viewer, setViewer] = useState<ReturnType<typeof view>>()
  useMagnify(host,k=>viewer?.magnify(k))
  const [wire, setWire] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (file.size > 96 * 1024 * 1024) return setError(tr("Das Modell ist größer als 96 MiB."))
    let active = true
    let close: (() => void) | undefined
    const controller = new AbortController()
    void load(file, controller.signal).then(model => {
      if (!active) return release(model)
      close = () => release(model)
      if (/\.(3mf|stl)$/i.test(file.name)) model.rotateX(-Math.PI / 2)
      const api = view(host.current!, model)
      setViewer(api)
      close = () => { release(model); api.close() }
    }).catch(e => {
      if (active) setError(/^(Dieses Modell|Die entpackten|Das Modell)/.test(e.message) ? e.message : tr("Das Modell konnte nicht dargestellt werden."))
    })
    return () => { active = false; controller.abort(); close?.() }
  }, [file])
  return <section className="model-preview" aria-label={tr("3D-Modell")}>
    <div ref={host} className="model-stage" />
    {!viewer ? <p className="preview-message">{error || tr("Modell wird geladen …")}</p> :
      <div className="model-controls">
        {viewer.filaments.map(color => <i key={color} title={color} style={{ background:color }} />)}
        <span>{viewer.triangles ? viewer.triangles.toLocaleString(language()) + tr(" Dreiecke") : tr("Punktwolke")}</span>
        {!!viewer.triangles && <button className="tool" aria-label={tr("Drahtgitter")} aria-pressed={wire} onClick={() => {
          viewer.wireframe(!wire); setWire(!wire)
        }}><Box size={17} /></button>}
        <button className="tool" aria-label={tr("Ansicht zurücksetzen")} onClick={viewer.fit}><Maximize size={17} /></button>
      </div>}
  </section>
}
