import { tr } from '../locale'
import { consumeScrubPause } from './useVideoScrub'
import { Playback, toggle, usePlayback } from './Playback'
import { useEffect, useRef, useState, type RefObject, type SyntheticEvent } from 'react'
import { Film } from 'lucide-react'
import type { Clip } from './useABLoop'
import { VideoEditor } from './VideoEditor'
import {decode} from '../model/decoder'
import { decoderFile, mediaSource, pathOf } from '../desktop'
import { mediaFallback } from '../model/mediaFallback'
import { previewType } from '../model/folder'
import { RecordGroove } from './RecordGroove'
import type { Tracking } from './useVideoTracking'
import { VideoViewport } from './VideoViewport'
import { VideoText } from './VideoText'

interface Props {
  file: File
  // Only the main player receives a pause preference. Thumbnails never play.
  remember?:boolean
  paused?: RefObject<boolean>
}

export function MediaPreview({ file, paused, remember=false }: Props) {
  const video = previewType(file.name).startsWith('video/')
  const [bytes,setBytes] = useState(file.size)
  const [url, setUrl] = useState('')
  const [info, setInfo] = useState<{ cover?: string; title?: string; artist?: string }>({})
  const [error, setError] = useState(false)
  const [convert,setConvert] = useState(false)
  const [remux, setRemux] = useState(false)
  const path = pathOf(file)
  const [editing, setEditing] = useState<Clip|'all'>()
  const [mode,change]=useState<Tracking>('off')
  const tracker={mode,change}
  const editingPause = useRef(false)
  const player = useRef<HTMLMediaElement>(null)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let src = ''
    let cover: string | undefined
    const source = video || paused || path ? mediaSource(file) : Promise.resolve({ url: '', size: file.size })
    void source.then(async ({ url, size }) => {
      if (signal.aborted) {
        if (url.startsWith('blob:')) URL.revokeObjectURL(url)
        return
      }
      if (convert) {
        if (url.startsWith('blob:')) URL.revokeObjectURL(url)
        const webm=video && !document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"')
        let blob:Blob|undefined
        if(path && !webm){
          const {invoke}=await import('@tauri-apps/api/core')
          const bytes=await invoke<ArrayBuffer>('media_fallback',{path}).catch(()=>undefined)
          if(bytes)blob=new Blob([bytes],{type:video?'video/mp4':'audio/mp4'})
        }
        if(!blob){
          signal.throwIfAborted()
          const input=await decoderFile(file,64,signal)
          blob=await decode<Blob>(new Worker(new URL('../model/transcode.worker.ts',import.meta.url),{type:'module'}),{file:input,webm},signal,90000)
        }
        if (!signal.aborted) {
          src=URL.createObjectURL(blob)
          setUrl(src)
        }
        return
      }
      if (remux) {
        if (url.startsWith('blob:')) URL.revokeObjectURL(url)
        return import('../model/matroska').then(m=>m.playMatroska(file,size,signal,()=>player.current, value=>{
          src=value
          setUrl(src)
        }))
      }
      src = url
      setBytes(size)
      setUrl(url)
      if (!video) {
        void import('../model/audio').then(({ audioInfo }) => audioInfo(file, size, signal))
          .then(({ art, title, artist }) => {
            if (signal.aborted) return
            cover = art && URL.createObjectURL(art)
            setInfo({ cover, title, artist })
          }).catch(() => { /* Missing or malformed tags do not prevent playback. */ })
      }
    }).catch(() => { if (!signal.aborted) setError(true) })
    return () => {
      controller.abort()
      if (src.startsWith('blob:')) URL.revokeObjectURL(src)
      if (cover) URL.revokeObjectURL(cover)
    }
  }, [file, video, paused, path, remux, convert])

  useEffect(() => {
    const el = player.current
    if (!el || !paused || paused.current) return
    // A browser may require a click before playing audible media.
    void el.play().catch(() => { /* Keep native controls available if autoplay is blocked. */ })
  }, [url, paused])

  usePlayback(player,paused ? url : '',path)
  const artwork = info.cover
    ? <img alt="" draggable={false} src={info.cover} onError={() => setInfo({ ...info, cover: undefined })} />
    : paused ? <RecordGroove player={player}/> : <span className="record" aria-hidden="true"><i/></span>
  if (!paused) {
    if (!video) return artwork
    if (!url || error) return <Film size={22} />
    return <video tabIndex={-1} muted playsInline preload="metadata" src={url} onLoadedMetadata={(e) => {
      const el = e.currentTarget
      if (Number.isFinite(el.duration)) el.currentTime = Math.min(1, el.duration / 10)
    }} onError={() => setError(true)} />
  }
  if (error) return <p className="preview-message" role="alert">{tr("Wiedergabe nicht möglich. Die Datei ist beschädigt oder der benötigte Codec fehlt auf diesem Gerät.")}</p>
  if (!url) return <p className="preview-message" role="status">{convert?tr("Medienvorschau wird vorbereitet …"):tr("Wird geladen …")}</p>
  const fallback = !convert && mediaFallback(file.name)
  function convertPreview() {
    change('off')
    setUrl('')
    setConvert(true)
  }
  const props = {
    src: url, controls: false, preload: 'auto',
    onPlay: () => { paused.current = false },
    onPause: ({ currentTarget: el }: SyntheticEvent<HTMLMediaElement>) => {
      if (consumeScrubPause(el)) return
      if (editingPause.current) { editingPause.current = false; return }
      if (el.isConnected && !el.ended && !el.error) paused.current = true
    },
    onLoadedMetadata: ({ currentTarget: el }: SyntheticEvent<HTMLMediaElement>) => {
      // Some players accept the audio track of a 3GP file but silently drop H.263.
      if (fallback && fallback.video && el instanceof HTMLVideoElement && !el.videoWidth) convertPreview()
    },
    onError: () => {
      if (fallback) return convertPreview()
      change('off')
      if (!remux && /\.mkv$/i.test(file.name)) {
        setUrl('')
        setRemux(true)
      } else setError(true)
    },
  }
  const edit = video && path && !remux && !convert ? (clip?:Clip)=>{
    change('off')
    editingPause.current = !!player.current && !player.current.paused
    player.current?.pause()
    setEditing(clip ?? 'all')
  } : undefined
  return <div className="media-preview">
    {editing && path && <VideoEditor url={url} path={path} clip={editing==='all'?undefined:editing} close={() => setEditing(undefined)} />}
    {video ? <VideoViewport key={'viewport:'+url} tracker={tracker}>
      <video crossOrigin="anonymous" playsInline tabIndex={0} onClick={e=>toggle(e.currentTarget)} ref={(el) => { player.current = el }} {...props} />
      {!editing && <VideoText player={player} />}
    </VideoViewport> : <>
      {artwork}
      <div className="track-info"><strong>{info.title || file.name}</strong>{info.artist && <span>{info.artist}</span>}</div>
      <audio tabIndex={-1} ref={(el) => { player.current = el }} {...props} />
    </>}
    <Playback tracker={tracker} key={url} url={url} name={file.name} editVideo={edit} identity={JSON.stringify([path ?? file.name,bytes])} remember={remember} player={player} video={video}/>
  </div>
}
