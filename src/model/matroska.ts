import { BlobSource, BufferTarget, Conversion, CustomSource, EncodedPacketSink, Input, MATROSKA, Mp4OutputFormat, Output, StreamTarget } from 'mediabunny'
import { pathOf } from '../desktop'

// WebKit may support both codecs but reject the Matroska container. Copy
// encoded packets locally into MP4 without modifying the input or transcoding.
export async function playMatroska(file: File, size: number, signal: AbortSignal,
  player: () => HTMLMediaElement | null, show: (url:string) => void) {
  const path = pathOf(file)
  const source = path ? new CustomSource({
    getSize: () => size, prefetchProfile:'fileSystem',
    async read(start, end) {
      const { invoke } = await import('@tauri-apps/api/core')
      const bytes = new Uint8Array(end-start)
      for (let offset=start; offset<end;) {
        signal.throwIfAborted()
        const length = Math.min(end-offset,1024*1024)
        const data = await invoke<ArrayBuffer>('read_media_range',{ path,offset,length })
        if (data.byteLength !== length) throw Error()
        bytes.set(new Uint8Array(data),offset-start)
        offset += length
      }
      return bytes
    },
  }) : new BlobSource(file)
  const input = new Input({ source, formats:[MATROSKA] })
  let conversion: Conversion | undefined
  const stop = () => { void conversion?.cancel().catch(()=>{}); input.dispose() }
  try {
    signal.throwIfAborted()
    signal.addEventListener('abort',stop,{once:true})
    const options = { input, tracks:'primary', copy:{mode:'forced',shiftTolerance:Infinity} } as const
    if (size <= 32*1024*1024) {
      const target = new BufferTarget()
      const output = new Output({target, format:new Mp4OutputFormat()})
      conversion = await Conversion.init({...options,output})
      if (!conversion.utilizedTracks.some(t=>t.isVideoTrack())) throw Error()
      await conversion.execute()
      signal.throwIfAborted()
      show(URL.createObjectURL(new Blob([target.buffer!],{type:'video/mp4'})))
      return
    }

    // Large movies stay on disk. Feed fragments to the decoder and bound
    // both the look-ahead and the played part of the buffer.
    const stream = new MediaSource()
    const opened = once(stream,'sourceopen',signal)
    show(URL.createObjectURL(stream))
    await opened
    const duration = await input.getDurationFromMetadata() ?? await input.computeDuration()
    if (duration > 0) stream.duration = duration
    const el = player()
    const video = await input.getPrimaryVideoTrack()
    if (!el || !video || !duration) throw Error()
    const packets = new EncodedPacketSink(video)
    let buffer: SourceBuffer | undefined
    let seek: number | undefined
    function requestSeek() {
      if (!el || !buffer) return
      const t = el.currentTime
      for (let i=0; i<buffer.buffered.length; i++) {
        if (buffer.buffered.start(i) <= t && t <= buffer.buffered.end(i)) return
      }
      seek = t
    }
    el.addEventListener('seeking',requestSeek,{signal})
    do {
      // Start a new fragment sequence at a keyframe on a seek outside
      // the buffered range. Do not have to read the intervening movie.
      const requested = seek ?? 0
      seek = undefined
      // Include a few seconds of pre-roll for B-frames and audio priming.
      const start = requested > 8 ? (await packets.getKeyPacket(requested - 4))?.timestamp ?? 0 : 0
      let position = 0
      const target = new StreamTarget(new WritableStream({
        async write(chunk) {
          if (position !== chunk.position) throw Error()
          signal.throwIfAborted()
          buffer ??= stream.addSourceBuffer(await output.getMimeType())
          if (!position) buffer.timestampOffset = start
          position += chunk.data.length
          buffer.appendBuffer(chunk.data)
          await once(buffer,'updateend',signal)
        },
      }))
      const output = new Output({target,format:new Mp4OutputFormat({fastStart:'fragmented',minimumFragmentDuration:2})})
      conversion = await Conversion.init({...options,output,trim:{start}})
      if (!conversion.utilizedTracks.some(t=>t.isVideoTrack())) throw Error()
      let until = 0
      while (seek === undefined) {
        signal.throwIfAborted()
        if (finished(conversion) || until+start > el.currentTime+16) {
          await once(el,'timeupdate',signal,'seeking')
          continue
        }
        if (buffer && buffer.buffered.length && buffer.buffered.start(0) < el.currentTime-20) {
          buffer.remove(0,el.currentTime-10)
          await once(buffer,'updateend',signal)
        }
        until += 8
        await conversion.execute({until})
        if (finished(conversion)) stream.endOfStream()
      }
      if (conversion.state !== 'done') await conversion.cancel()
      if (buffer) {
        if (stream.readyState === 'open') buffer.abort()
        buffer.remove(0,Infinity)
        await once(buffer,'updateend',signal)
        stream.duration = duration
      }
    } while (!signal.aborted)
  } finally {
    signal.removeEventListener('abort',stop)
    input.dispose()
  }
}

function finished(conversion: Conversion) { return conversion.state === 'done' }

function once(target: EventTarget, name: string, signal: AbortSignal, alternative?:string) {
  return new Promise<void>((resolve,reject)=>{
    signal.throwIfAborted()
    const cleanup=()=>{
      signal.removeEventListener('abort',fail)
      target.removeEventListener('error',fail)
      target.removeEventListener(name,done)
      if (alternative) target.removeEventListener(alternative,done)
    }
    const fail=()=>{ cleanup(); reject(Error()) }
    const done=()=>{ cleanup(); resolve() }
    target.addEventListener(name,done)
    if (alternative) target.addEventListener(alternative,done)
    target.addEventListener('error',fail)
    signal.addEventListener('abort',fail)
  })
}
