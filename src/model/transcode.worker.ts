import createCore from '@ffmpeg/core'
import core from '@ffmpeg/core/wasm?url'
import { mediaFallback } from './mediaFallback'

async function transcode(file: File, webm: boolean) {
  const input = mediaFallback(file.name)
  if (!input || file.size > 64 * 1024 * 1024) throw Error()
  const { format, video } = input
  const output = video ? (webm ? 'preview.webm' : 'preview.mp4') : 'preview.wav'
  const wasmURL = new URL(core, import.meta.url).href
  const ff = await createCore({ mainScriptUrlOrBlob: '#' + btoa(JSON.stringify({ wasmURL })) })
  ff.FS.writeFile('input', new Uint8Array(await file.arrayBuffer()))
  const args = video
    ? [
        '-map',
        format === 'mov' ? '0:v:0?' : '0:v:0', // 3GP may contain just a voice recording.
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
    format,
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
