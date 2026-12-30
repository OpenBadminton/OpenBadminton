import { useRef, useState } from 'react'
import { reviewText as t } from '@/lib/reviewText'
import { clock, type Entry } from '@/lib/myReview'
import { exportMarkers,importMarkers } from '@/lib/annotationFile'

export function VideoMarks({entry,latest,save,seek,time}:{entry:Entry;latest:()=>Entry;save:(delta:Partial<Entry>)=>void;seek:(at:number)=>void;time:()=>number}) {
  const input=useRef<HTMLInputElement>(null)
  const [message,report]=useState('')
  const markers=entry.markers ?? []
  function download() {
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob([exportMarkers(latest())],{type:'application/json'}))
    link.download='video-marks.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)
  }
  async function read(file:File) {
    try {
      if (file.size>1_000_000) throw Error('large')
      const text=await file.text()
      if (!input.current) return
      const result=importMarkers(latest(),text)
      if (result.added) save({markers:result.markers})
      report(`${t('Added')}: ${result.added} · ${t('Local edits kept')}: ${result.conflicts}`)
    } catch { report(t('Invalid marks file or different video. Nothing was imported.')) }
  }
  return <div className="my-marks">
    <h2>{t('Bookmarks')} · {markers.length}</h2>
    <p>{t('Bookmarks use original video time. Export includes all bookmarks, not your video or notes.')}</p>
    <div className="my-bookmarks">{[...markers].sort((a,b)=>a.at-b.at).map(m=><div className="my-actions" key={m.id}>
      <button onClick={()=>seek(m.at)}>{clock(m.at)}.{String(Math.floor(m.at*1000)%1000).padStart(3,'0')} · {m.source==='manual'?t('Me'):t('Imported')}</button>
      <button onClick={()=>{const at=time();if (at>=0 && at<entry.duration) save({markers:markers.map(v=>v.id===m.id?{...v,at,source:'manual'}:v)})}}>{t('Move here')}</button>
      <button aria-label={t('Delete bookmark')} onClick={()=>save({markers:markers.filter(v=>v.id!==m.id),removedMarkers:[...entry.removedMarkers??[],m.id]})}>×</button>
    </div>)}</div>
    <div className="my-actions"><button disabled={!markers.length} onClick={download}>{t('Export bookmarks')}</button>
      <button onClick={()=>input.current?.click()}>{t('Import bookmarks')}</button></div>
    <input hidden ref={input} type="file" accept="application/json,.json" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void read(f)}}/>
    {message && <p role="status">{message}</p>}
  </div>
}
