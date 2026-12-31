import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { annotationLocale, type Mode } from '@/lib/annotationApi'
import { videoDuration, type Session } from '@/lib/librarySession'
import { recordingKey } from '@/lib/myReview'
import AnnotationStart from './AnnotationStart'
import ManualReview from './ManualReview'
import Suggestions from './Suggestions'

export default function AnnotationPage({session,verify,logout}:{session:Session;verify:()=>Promise<boolean>;logout:()=>void}) {
  const [source,setSource] = useState<{file:File;mode:Mode;url:string;duration:number;recordingKey:string}>()
  const [error,setError] = useState('')
  const [progress,setProgress] = useState('')
  const picking = useRef<AbortController | null>(null)
  const zh = annotationLocale()==='zh-Hans'
  useEffect(()=>()=>{ picking.current?.abort() },[])
  useEffect(()=>()=>{ if (source) URL.revokeObjectURL(source.url) },[source])
  async function select(file:File, mode:Mode) {
    if (picking.current) return
    const controller = new AbortController()
    const signal = AbortSignal.any([session.controller.signal,controller.signal])
    picking.current=controller
    setError('')
    setProgress(zh?'正在检查本机播放能力…':'Checking playback on this device…')
    try {
      const duration=await videoDuration(file,signal)
      if (duration > 86400) throw Error('duration')
      setProgress(zh?'正在本机核对原片，数 GB 录像需要一点时间…':'Checking the original on this device. Large files can take a moment…')
      const key=await recordingKey(file,signal)
      if (!signal.aborted && await verify() && !signal.aborted) setSource({file,mode,duration,recordingKey:key,url:URL.createObjectURL(file)})
    } catch {
      if (!signal.aborted) setError(zh?'此设备无法读取这段原片。请用支持该格式的浏览器和设备重试，已有标注未更改。':'Cannot read this original here. Try a browser and device that support the format. Existing annotations are unchanged.')
    } finally {
      if (!signal.aborted) setProgress('')
      picking.current=null
    }
  }
  if (source) return <ManualReview {...source} session={session} verify={verify} close={()=>setSource(undefined)}
    suggestions={source.mode==='review'?<Suggestions url={source.url} recordingKey={source.recordingKey}/>:undefined}/>
  return <>
    <div className="my-line"><Link to="/my">← {zh?'我的录像':'My recordings'}</Link><button onClick={logout}>{zh?'退出登录':'Sign out'}</button></div>
    <AnnotationStart onSelect={select} busy={!!progress} error={error} progress={progress}/>
  </>
}
