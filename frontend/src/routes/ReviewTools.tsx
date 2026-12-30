import { useState } from 'react'
import { reviewText as t } from '@/lib/reviewText'
import { clock, type Entry, type Point } from '@/lib/myReview'
import { initialService, moveShot, serveAt, shotKey, shotTimes, type Setup } from '@/lib/reviewActions'

export function ShotReview({ clip, edit, freeze, slow, time }: {
  clip: Point; edit: (clip: Point) => void; freeze: (at: number) => void
  slow: (at: number) => void; time: () => number
}) {
  const times = shotTimes(clip)
  const shots = times.filter(at=>clip.manualShots?.includes(at))
  const cues = times.filter(at=>!clip.manualShots?.includes(at))
  const [picked, pick] = useState<number>()
  const [error, warn] = useState(false)
  const current = picked !== undefined && shots.includes(picked) ? picked : shots[0]
  const key = current === undefined ? '' : shotKey(current)
  function change(from?: number, to?: number) {
    let next: Point
    try { next = moveShot(clip, from, to) } catch { warn(true); return }
    edit(next); pick(to); warn(false)
  }
  return <div className="my-shot-review">
    <div className="my-line"><h2>{t('Marked shots')} · {shots.length}</h2>
      <button onClick={() => change(undefined, time())}>{t('Add shot here')}</button>
    </div>
    <p>{t('Pause at contact to mark a shot. Player and shot type are optional.')}</p>
    {error && <p role="alert">{t('Select a time in this clip, at least 0.05 s from another shot.')}</p>}
    <div className="my-chips">{shots.map((at, i) => <button key={at} aria-pressed={at === current}
      onClick={() => { pick(at); warn(false); slow(at) }}>
      {i + 1} · {clock(at)}.{Math.floor(at*10)%10} {clip.shotLabels?.[shotKey(at)]}
    </button>)}</div>
    {current !== undefined && <>
      <div className="my-actions">
        <button onClick={() => slow(current)}>{t('Slow replay')}</button>
        <button onClick={() => freeze(current)}>{t('Freeze')} · {current.toFixed(2)}s</button>
        <button onClick={() => change(current,time())}>{t('Move shot here')}</button>
        <button onClick={() => change(current)}>{t('Remove shot')}</button>
      </div>
      <form className="my-actions" key={key + ':' + (clip.shotLabels?.[key] ?? '')} onSubmit={e => {
        e.preventDefault()
        const value = String(new FormData(e.currentTarget).get('label') ?? '').trim()
        edit({ ...clip, shotLabels: { ...clip.shotLabels, [key]: value } })
      }}>
        <input name="label" maxLength={52} aria-label={t('Player and shot type')} placeholder={t('Player and shot type')}
          defaultValue={clip.shotLabels?.[key] ?? ''}/>
        <button>{t('Save label')}</button>
      </form>
    </>}
    {cues.length>0 && <details className="my-review-tools">
      <summary>{t('Motion cues')}</summary>
      <p>{t('Motion cues, not confirmed hits. Select one to loop at half speed.')}</p>
      <div className="my-chips">{cues.map(at=><button key={at} onClick={()=>slow(at)}>{clock(at)}.{Math.floor(at*10)%10}</button>)}</div>
    </details>}
  </div>
}

export function ServeOrder({ list, index, entry, save }: {
  list: Point[]; index: number; entry: Entry; save: (delta: Partial<Entry>) => void
}) {
  const setup = entry.service ?? initialService
  const patch = (change: Partial<Setup>) => save({ service: { ...setup, ...change } })
  const before = serveAt(list,index,setup)
  const after = serveAt(list,index+1,setup)
  return <details className="my-review-tools">
    <summary>{t('Serve order')}</summary>
    <p>{t('From 0:0 in one game. Keep the same team letters after changing ends.')}</p>
    <div className="my-actions">{[true,false].map(doubles => <button key={String(doubles)} aria-pressed={setup.doubles===doubles}
      onClick={() => patch({doubles})}>{doubles ? t('Doubles') : t('Singles')}</button>)}</div>
    <div className="my-actions">{t('First serving team')}{(['A','B'] as const).map(first => <button key={first} aria-pressed={setup.first===first} onClick={() => patch({first})}>{first}</button>)}</div>
    {setup.doubles && (['server','receiver'] as const).map(role => <div className="my-actions" key={role}>
      {role==='server' ? t('First server') : t('First receiver')}
      {([1,2] as const).map(who => <button key={who} aria-pressed={setup[role]===who} onClick={() => patch({[role]:who})}>
        {role==='server' ? setup.first : setup.first==='A' ? 'B' : 'A'}{who}
      </button>)}
    </div>)}
    {!before && <p>{t('Confirm earlier points first.')}</p>}
    {[before,after].map((s,i) => s && <p key={i}>{i?t('Next serve'):t('Serve this point')} · {s.score.A}:{s.score.B} · <strong>{s.server} → {s.receiver}</strong> · {s.left?t('Left court'):t('Right court')}</p>)}
  </details>
}

export function ScanSection({ duration, time, run, disabled }: {
  duration: number; time: () => number; run: (range?: {start:number;end:number}) => void; disabled: boolean
}) {
  const [start,setStart] = useState('0')
  const [end,setEnd] = useState('')
  const stop = end || String(duration)
  return <details className="my-review-tools">
    <summary>{t('Analyze a section')}</summary>
    <div className="my-actions">
      {([['start', start, setStart],['end',stop,setEnd]] as const).map(([key,value,set]) => <div key={key}>
        <label>{key==='start'? t('Start (seconds)'): t('End (seconds)')}
          <input type="number" min={0} max={duration} step="any" value={value} onChange={e => set(e.target.value)} />
        </label>
        <button onClick={() => set(String(Math.min(duration,Number(time().toFixed(3)))))}>{t('Use current time')}</button>
      </div>)}
    </div>
    <div className="my-actions">
      <button disabled={disabled || !start || !(+start>=0 && +stop<=duration && +stop- +start>=1)} onClick={() => run({start:+start,end:+stop})}>{t('Analyze selection')}</button>
      <button disabled={disabled} onClick={() => run()}>{t('Analyze entire video')}</button>
    </div>
  </details>
}
