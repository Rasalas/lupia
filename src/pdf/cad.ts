export type Drawing = {
  svg: string
  layout: string
  layers: string[]
  hidden: number[]
  incomplete: boolean
}

// The worker writes numeric layer IDs only. SVG is decoded as an isolated image,
// never inserted into the app DOM. Preserve geometry when hiding a layer.
export function drawingSvg({ svg, hidden }: Drawing, edge = 2480) {
  const off = new Set(hidden)
  return svg
    .replace(/data-layer="(\d+)"/g, (_, n) => (off.has(Number(n)) ? 'display="none"' : ''))
    .replace(
      /stroke-width="([0-9.]+)mm"/g,
      (_, n) => 'stroke-width="' + Math.max(1.25, (Math.max(3, Number(n) * 12) * edge) / 2480) + '"',
    )
}
