import { useEffect, useRef, useState } from 'react'
import { analyze, type Scan } from '@/lib/localVision'
import { annotationLocale } from '@/lib/annotationApi'
import { useReviewFields } from './ManualReview'
import './suggestions.css'

type Field = 'player' | 'kind' | 'at' | 'winner'
type Proposed = {target:string; field:Field; value:string; before:string}

// A suggestion refers to the selected object, not its ordinal or timestamp.
// Never accept a tool's document as a replacement for the user's answer.
function parse(text:string, key:string):Proposed {
  const data = JSON.parse(text)
  if (!data || data.format!=='ob-proposal-1' || data.recordingKey!==key ||
    Object.keys(data).sort().join()!=='before,field,format,recordingKey,target,value' ||
    !['player','kind','at','winner'].includes(data.field) || typeof data.target!=='string' ||
    typeof data.before!=='string' || typeof data.value!=='string' || !data.value ||
    [...data.value].length>52 || /\p{Cc}/u.test(data.value) ||
    (data.field==='player' && !['A1','A2','B1','B2','?'].includes(data.value)) ||
    (data.field==='winner' && !['A','B','?'].includes(data.value)) ||
    (data.field==='at' && !/^\d+(?:\.\d+)?$/.test(data.value))) throw Error('Invalid proposal')
  return data
}

export default function Suggestions({url, recordingKey}:{url:string;recordingKey:string}) {
  const review = useReviewFields()
  const [scan,setScan] = useState<Scan>()
  const [running,setRunning] = useState(false)
  const [raw,setRaw] = useState('')
  const [proposal,setProposal] = useState<Proposed>()
  const [message,setMessage] = useState('')
  const controller=useRef<AbortController|null>(null)
  const zh=annotationLocale()==='zh-Hans'
  useEffect(()=>()=>controller.current?.abort(),[])
  if (!review) return null
  const {shot,point,apply}=review
  const person=zh?'人工':'Manual'
  const fieldLabel={player:zh?'球员':'Player',kind:zh?'球种':'Shot type',winner:zh?'胜方':'Winner',at:zh?'触球秒数':'Contact (s)'}
  const nearest = shot && scan?.done ? scan.rallies.flatMap(r=>r.shots??[]).filter(at=>Math.abs(at-shot.at)<1)
    .sort((a,b)=>Math.abs(a-shot.at)-Math.abs(b-shot.at))[0] : undefined
  async function run(){
    if (controller.current) return
    const job=controller.current=new AbortController()
    setRunning(true);setScan(undefined);setMessage('')
    try { await analyze(url,job.signal,setScan) }
    catch { if(!job.signal.aborted) setMessage(zh?'自动分析未完成，仍可手标。':'Analysis unavailable. You can still annotate.') }
    finally { controller.current=null;setRunning(false) }
  }
  const base=(field:Field)=>field==='winner'?point:shot
  const current=(field:Field)=>field==='winner'?point?.winner:shot?.[field]
  const mismatch=proposal && (base(proposal.field)?.id!==proposal.target || String(current(proposal.field))!==proposal.before)
  function accept(field:Field,value:string){
    const ok=apply(field,value)
    if (ok) setProposal(undefined)
    setMessage(ok?(zh?'已应用到草稿，请核对保存状态。':'Applied to draft. Check save status.'):(zh?'未修改。请检查当前对象和时间范围。':'Not applied. Check selection and time range.'))
  }
  return <div className="suggestion-grid">
    <div><h3>{zh?'本机自动分析':'On-device analysis'}</h3>
      <button onClick={()=>running?controller.current?.abort():void run()}>{running?(zh?'停止':'Stop'):(zh?'分析原片':'Analyze original')}</button>
      {scan && <p>{scan.through.toFixed(1)} s · {scan.rallies.length} {zh?'段候选（不自动写入）':'candidate clips · not applied'}</p>}
      {shot && nearest!==undefined ? <button onClick={()=>accept('at',String(nearest))}>{zh?'采纳候选时刻':'Use suggested time'} {shot.at.toFixed(3)} → {nearest.toFixed(3)} s</button> : <p>{zh?'选择一拍可核对附近的动作提示。':'Select a shot to check nearby motion cues.'}</p>}
    </div>
    <div><h3>{zh?'Agent 字段建议':'Agent proposal'}</h3>
      <p>{zh?'只粘贴一项建议。不会向外部工具发送原片或账号信息。':'Paste one proposal. No video or account data is sent to another tool.'}</p>
      {(shot||point) && <details><summary>{zh?'当前对象的建议格式':'Format for selection'}</summary>
        <code>{JSON.stringify({format:'ob-proposal-1',recordingKey,target:shot?.id??point?.id,field:shot?'kind':'winner',before:shot?shot.kind:point?.winner,value:''})}</code></details>}
      <textarea aria-label="Agent JSON" placeholder="ob-proposal-1" value={raw} maxLength={4096} onChange={e=>{setRaw(e.target.value);setProposal(undefined);setMessage('')}}/>
      <button disabled={!raw} onClick={()=>{try{setProposal(parse(raw,recordingKey));setMessage('')}catch{setMessage(zh?'格式或原片不符，未修改。':'Wrong recording or proposal format. No change.')}}}>{zh?'对比':'Compare'}</button>
      {proposal && <div><p>{fieldLabel[proposal.field]} · {person}: {current(proposal.field)||'—'} → Agent: {proposal.value}</p>
        {mismatch ? <p>{zh?'对象或原值已变化，保留人工结果。':'Selection or value changed. Manual result kept.'}</p> : <button onClick={()=>accept(proposal.field,proposal.value)}>{zh?'只采纳此项':'Apply only this field'}</button>}</div>}
    </div>
    <p role="status">{message}</p>
  </div>
}
