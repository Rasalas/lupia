import createCore from '@ffmpeg/core'
import core from '@ffmpeg/core/wasm?url'

// Isolated in-memory filesystem. Only accept the named demuxers, never playlists.
const formats: Record<string, string> = {
  avi: 'avi',
  wmv: 'asf',
  aiff: 'aiff',
  aif: 'aiff',
  opus: 'ogg',
  aac: 'aac',
}
async function transcode(file: File, webm: boolean) {
  const ext = file.name.split('.').at(-1)!.toLowerCase()
  if (!Object.hasOwn(formats, ext) || file.size > 64 * 1024 * 1024) throw Error()
  const video = ext === 'avi' || ext === 'wmv'
  const output = video ? (webm ? 'preview.webm' : 'preview.mp4') : 'preview.wav'
  const wasmURL = new URL(core, import.meta.url).href
  const ff = await createCore({ mainScriptUrlOrBlob: '#' + btoa(JSON.stringify({ wasmURL })) })
  ff.FS.writeFile('input', new Uint8Array(await file.arrayBuffer()))
  const args = video
    ? [
        '-map',
        '0:v:0',
        '-map',
        '0:a:0?',
        '-vf',
        "scale=w='min(iw,1280)':h='min(ih,720)':force_original_aspect_ratio=decrease:force_divisible_by=2",
        '-pix_fmt',
        'yuv420p',
        ...(webm
          ? ['-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libopus']
          : ['-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac']),
      ]
    : ['-vn', '-map', '0:a:0', '-ac', '2', '-ar', '44100', '-c:a', 'pcm_s16le']
  const result = ff.exec(
    '-loglevel',
    'error',
    '-protocol_whitelist',
    'file',
    '-f',
    formats[ext],
    '-i',
    'input',
    '-sn',
    '-dn',
    '-map_metadata',
    '-1',
    '-threads',
    '1',
    ...args,
    '-fs',
    '100663296',
    output,
  )
  if (result !== 0) throw Error()
  const bytes = ff.FS.readFile(output)
  if (!bytes.length || bytes.length >= 99_000_000) throw Error()
  return new Blob([bytes], { type: video ? (webm ? 'video/webm' : 'video/mp4') : 'audio/wav' })
}
self.onmessage = ({ data }) =>
  void transcode(data.file, data.webm)
    .then((result) => self.postMessage(result))
    .catch(() => self.postMessage(null))
