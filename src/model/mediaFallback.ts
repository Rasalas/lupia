// Only force known containers. Never let a renamed playlist choose the demuxer.
const video: Record<string, string> = {
  avi: 'avi',
  wmv: 'asf',
  '3gp': 'mov',
  '3gpp': 'mov',
  '3g2': 'mov',
  mpg: 'mpeg',
  mpeg: 'mpeg',
  mpe: 'mpeg',
}
const audio: Record<string, string> = {
  aiff: 'aiff',
  aif: 'aiff',
  opus: 'ogg',
  aac: 'aac',
}

export function mediaFallback(name: string) {
  const ext = name.includes('.') ? name.split('.').at(-1)!.toLowerCase() : ''
  if (Object.hasOwn(video, ext)) return { format: video[ext], video: true }
  if (Object.hasOwn(audio, ext)) return { format: audio[ext], video: false }
}
