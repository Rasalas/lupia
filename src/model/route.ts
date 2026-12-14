import { gpx, kml } from '@tmcw/togeojson'
import type { GeoJSON, Position, Geometry, FeatureCollection } from 'geojson'

export function readRoute(name: string, text: string) {
  let doc: GeoJSON | FeatureCollection<Geometry | null>
  if (/\.geojson$/i.test(name)) doc = JSON.parse(text)
  else {
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error()
    const xml = new DOMParser().parseFromString(text, 'application/xml')
    if (xml.querySelector('parsererror')) throw Error()
    doc = /\.kml$/i.test(name) ? kml(xml) : gpx(xml)
  }
  return geometry(doc)
}

type Path = { points: Position[]; closed: boolean; name: string }
export function geometry(data: GeoJSON | FeatureCollection<Geometry | null>) {
  const paths: Path[] = []
  let total = 0
  function add(points: Position[], closed: boolean, name: string) {
    total += points.length
    if (total > 200000 || paths.length > 10000) throw Error()
    if (
      !points.length ||
      points.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y) || Math.abs(y) > 90 || Math.abs(x) > 180)
    )
      return
    paths.push({ points, closed, name })
  }
  function visit(g: Geometry | null, name = '', depth = 0) {
    if (depth > 32) throw Error()
    switch (g?.type) {
      case 'GeometryCollection':
        g.geometries.forEach((item) => visit(item, name, depth + 1))
        break
      case 'Point':
        add([g.coordinates], false, name)
        break
      case 'MultiPoint':
        g.coordinates.forEach((p) => add([p], false, name))
        break
      case 'LineString':
        add(g.coordinates, false, name)
        break
      case 'MultiLineString':
        g.coordinates.forEach((line) => add(line, false, name))
        break
      case 'Polygon':
        g.coordinates.forEach((line) => add(line, true, name))
        break
      case 'MultiPolygon':
        g.coordinates.forEach((poly) => poly.forEach((line) => add(line, true, name)))
        break
    }
  }
  if (data.type === 'FeatureCollection')
    data.features.forEach((f) => visit(f.geometry, String(f.properties?.name ?? '')))
  else if (data.type === 'Feature') visit(data.geometry, String(data.properties?.name ?? ''))
  else visit(data)
  if (!paths.length) throw Error()
  let km = 0
  const heights: { km: number; z: number; p: Position }[] = []
  const rad = Math.PI / 180
  for (const { points, closed } of paths)
    if (!closed)
      points.forEach((p, i) => {
        if (i) {
          const a = points[i - 1]
          const h =
            Math.sin(((p[1] - a[1]) * rad) / 2) ** 2 +
            Math.cos(a[1] * rad) * Math.cos(p[1] * rad) * Math.sin(((p[0] - a[0]) * rad) / 2) ** 2
          km += 12742 * Math.asin(Math.sqrt(Math.min(1, h)))
        }
        if (Number.isFinite(p[2])) heights.push({ km, z: p[2], p })
      })
  return { paths, km, heights }
}
