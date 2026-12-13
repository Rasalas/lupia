import { tr } from '../locale'
/** Leave cue settings, text and overlapping cues to the native WebVTT decoder. */
export function webVtt(text: string) {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
  if (/^WEBVTT(?:\s|$)/.test(clean)) return clean + '\n'
  const srt = /^(\d{2,}:\d{2}:\d{2})[,.](\d{3})\s*-->\s*(\d{2,}:\d{2}:\d{2})[,.](\d{3})/gm
  if (!srt.test(clean)) throw new Error(tr("Keine Zeitangaben gefunden."))
  return 'WEBVTT\n\n' + clean.replace(srt, '$1.$2 --> $3.$4') + '\n'
}
