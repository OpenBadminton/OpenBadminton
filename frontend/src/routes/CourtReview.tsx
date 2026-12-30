import { useEffect, useEffectEvent, useRef, useState } from "react"
import { ArrowLeft, Bookmark, Download, Repeat2, Undo2, Upload } from "lucide-react"
import { reviewText as t } from "@/lib/reviewText"
import { analyze, drawOverlay, type Layer, type Scan } from "@/lib/localVision"
import { clock, exchange, importNotes, points, score, type Change, type Entry, type Point } from "@/lib/myReview"
import { merge, split } from '@/lib/reviewActions'
import { ScanSection, ServeOrder, ShotReview } from './ReviewTools'
import { VideoMarks } from './VideoMarks'
import { draftOf,storeDraft } from '@/lib/reviewDraft'

const layers: [Layer, string, string][] = [
  ["court", t("Court lines"), "M5 4h14l4 16H1z M3 12h18 M12 4v16 M4 8h16 M2 16h20"],
  ["boxes", t("Motion regions"), "M2 5h8v15H2z M14 2h7v13h-7z"],
  ["mask", t("Mask"), "M8 22l1-8-5 2 2-6 6-2 6 2 2 6-5-2 1 8z M9 4a3 3 0 1 0 6 0 3 3 0 1 0-6 0"],
]
const emptyScan: Scan = { through: 0, rallies: [], available: [], done: false }
const q = (x: number) => Math.round(x * 100) / 100
const contains = (r: Point, time: number) => time >= r.start - 0.000001 && time <= r.end + 0.000001

type Props = { entry: Entry; url: string; update: (e: Entry) => void; close: () => void; noteDraft: { current: string } }
export default function CourtReview({ entry, url, update, close, noteDraft }: Props) {
  const player = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const notesInput = useRef<HTMLInputElement>(null)
  const useSaved = entry.scanComplete || (entry.changes.length > 0 && !entry.analysis)
  const [scan, setScan] = useState<Scan>(() => useSaved ? { ...emptyScan, done: true, through: entry.scanRange?.end ?? entry.duration } : emptyScan)
  const [task, setTask] = useState(() => ({ mode: useSaved ? 'saved' : 'run', bounds: entry.scanRange }))
  const [status, setStatus] = useState(task.mode)
  const [byDuration, sortByDuration] = useState(false)
  const [startMark, setStartMark] = useState<number>()
  const [at, setAt] = useState(entry.position)
  const [show, setShow] = useState<Layer[]>([])
  const [index, setIndex] = useState(0)
  const [initialDraft] = useState(()=>draftOf(entry))
  const [note, setNote] = useState(initialDraft?.text ?? '')
  const [mark, setMark] = useState<number|undefined>(initialDraft?.at)
  const [error, setError] = useState("")
  const [repeat, setRepeat] = useState(false)
  const [focusTime, setFocusTime] = useState<number>()
  const range = useRef<{ start: number; end: number; loop: boolean } | null>(null)
  const state = useRef(entry)
  const lastSave = useRef(entry.position)
  const list = points(entry.rallies, entry.changes)
  const selected = list[index]
  const context = focusTime === undefined ? selected : list.find((r) => contains(r, focusTime))
  const duration = entry.duration || 1
  const sorted = [...entry.notes].sort((a, b) => a.at - b.at)
  const selectedNote = mark ?? at
  function save(delta: Partial<Entry>) {
    const v = player.current
    const position = v && v.readyState >= 1 && !v.error ? v.currentTime : state.current.position
    lastSave.current = position
    state.current = { ...state.current, position, ...delta }
    update(state.current)
  }
  const checkpointSave = useEffectEvent(save)
  useEffect(() => {
    const v = player.current!
    const checkpoint = () => {
      if (v.readyState >= 1 && !v.error && v.currentTime !== lastSave.current) checkpointSave({ position: v.currentTime })
    }
    window.addEventListener("pagehide", checkpoint)
    return () => {
      window.removeEventListener('pagehide', checkpoint)
      checkpoint()
    }
  }, [url])
  useEffect(() => {
    if (task.mode === 'saved' || task.mode === 'stopped') return
    const ac = new AbortController()
    const started = performance.now()
    analyze(url, ac.signal, (s) => {
      if (ac.signal.aborted) return
      setScan(s)
      if (s.done) setStatus('done')
      if (task.mode === 'overlay') return
      const analysis = {version:'motion-2', elapsedMs:Math.round(performance.now()-started),through:s.through,proposals:[...s.rallies]}
      if (task.mode === 'replace') {
        // A new segmentation cannot inherit corrections by ordinal. Keep the
        // corrected timeline and record the new proposals independently.
        if (s.done) {
          const keep = state.current.changes.length > 0
          checkpointSave({ scanComplete:true, scanRange:task.bounds, analysis, ...(keep ? {} : {rallies:[...s.rallies]}) })
          if (!keep) {setIndex(0); setFocusTime(undefined); setStartMark(undefined)}
        }
        return
      }
      const prior = state.current.rallies
      // Never attach an old decision to a different detection by ordinal on retry.
      const same = prior.every((r,i) => r.id===s.rallies[i]?.id && r.start===s.rallies[i].start && r.end===s.rallies[i].end)
      if ((same && (s.done || s.rallies.length > prior.length)) || (s.done && !state.current.changes.length)) {
        checkpointSave({ rallies: [...s.rallies], scanComplete: s.done, scanRange:task.bounds, analysis })
      } else if (s.done && !same) {
        setStatus('stopped')
      }
    }, task.bounds).catch(() => {
      if (!ac.signal.aborted) setStatus('failed')
    })
    return () => ac.abort()
  }, [url, task])
  const scanning = ['run','overlay','replace'].includes(status)
  function run(mode:string, bounds = entry.scanRange) {
    setTask({mode,bounds}); setStatus(mode); setShow([]); setScan(emptyScan)
  }
  function replace(bounds?: Entry['scanRange']) {
    if ((list.length || entry.changes.length) && !confirm(t('Scan again? Corrected timelines, bookmarks and notes are kept. Unedited clips are replaced.'))) return
    clearRange(); setTask({mode:'replace',bounds}); setStatus('replace'); setShow([]); setScan(emptyScan)
  }
  useEffect(() => {
    const v = player.current!
    let frame = 0
    const paint = () => {
      if (canvas.current) drawOverlay(canvas.current, v.currentTime, show)
      const r = range.current
      if (r && !v.seeking && v.currentTime >= r.end - 0.001) {
        if (r.loop) {
          v.currentTime = r.start
          if (v.ended) void v.play().catch(() => {})
        } else {
          range.current = null
          v.pause()
          v.currentTime = r.end
        }
      }
      if (!v.paused) frame = requestAnimationFrame(paint)
    }
    function refresh() {
      cancelAnimationFrame(frame)
      paint()
    }
    for (const event of ["play", "pause", "seeked", "ended", "loadeddata"]) v.addEventListener(event, refresh)
    refresh()
    return () => {
      cancelAnimationFrame(frame)
      for (const event of ["play", "pause", "seeked", "ended", "loadeddata"]) v.removeEventListener(event, refresh)
    }
  }, [show, scan.done])
  function play(start: number, end: number, loop = false) {
    const v = player.current!
    if (!loop) setFocusTime(undefined)
    if (window.innerWidth <= 860) v.parentElement?.scrollIntoView({ block: "center" })
    range.current = { start, end, loop }
    setRepeat(loop)
    v.currentTime = start
    v.playbackRate = loop ? 0.5 : 1
    void v.play().catch(() => setError(t("Press play to start.")))
  }
  function clearRange() {
    range.current = null
    setRepeat(false)
    player.current!.playbackRate = 1
  }
  function moment(time: number) {
    setFocusTime(time)
    const i = list.findIndex((r) => contains(r,time))
    if (i >= 0) setIndex(i)
    play(Math.max(0, time - 2), Math.min(duration, time + 2), true)
  }
  function bookmark() {
    const v=player.current!
    if (v.readyState<1 || v.error || !Number.isFinite(v.duration)) return
    const time=Math.min(v.currentTime, Math.max(0,v.duration-.001))
    v.pause();clearRange();setFocusTime(time)
    const markers=state.current.markers ?? []
    if (!markers.some(m=>Math.abs(m.at-time)<.001)) {
      save({markers:[...markers,{id:crypto.randomUUID(),kind:'bookmark',at:time,source:'manual'}]})
    }
    if (!note.trim()) setMark(time)
  }
  function commit(change: Change) {
    clearRange()
    setFocusTime(undefined)
    const changes = [...state.current.changes, change]
    const updated = points(state.current.rallies,changes)
    const pos = updated.findIndex(r => r.id===change.point.id)
    setIndex(pos < 0 ? Math.max(0,Math.min(index,updated.length-1)) : pos)
    save({changes})
  }
  function edit(point: Point) { commit({point}) }
  function freeze(time: number) {
    const v = player.current!
    clearRange(); v.pause(); v.currentTime=time; setFocusTime(time)
    if (window.innerWidth<=860) v.scrollIntoView({block:'center'})
  }
  function markClip() {
    const v=player.current!
    const time=v.currentTime
    v.pause(); clearRange(); setError('')
    if (startMark===undefined) { setStartMark(time); return }
    if (time-startMark<.1 || list.some(r=>r.start<time && startMark<r.end)) {
      setError(t('Choose at least 0.1 s outside existing clips.')); return
    }
    edit({id:crypto.randomUUID(),start:startMark,end:time,peak:(startMark+time)/2})
    setStartMark(undefined)
  }
  function exportFile() {
    const link = document.createElement("a")
    link.href = URL.createObjectURL(new Blob([exchange(entry)], { type: "application/json" }))
    link.download = "rally-notes.json"
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  async function readNotes(file: File) {
    try {
      if (file.size > 1_000_000) throw Error("size")
      const json = await file.text()
      if (!player.current) return
      save({ notes: importNotes(state.current, json) })
      setError("")
    } catch {
      setError(t("Use a notes file exported for this exact recording."))
    }
  }
  const next = list[index + 1]
  const menu = list.map((r,i)=>({r,i}))
  if (byDuration) menu.sort((a,b)=>(b.r.end-b.r.start)-(a.r.end-a.r.start))
  const undo = <button disabled={!entry.changes.length || status==='replace'} onClick={()=>{
    const changes=entry.changes.slice(0,-1)
    clearRange(); setFocusTime(undefined); setIndex(Math.max(0,Math.min(index,points(entry.rallies,changes).length-1)))
    save({changes})
  }}><Undo2 size={15}/>{t('Undo')}</button>
  return (
    <>
      <div className="my-line my-file">
        <button onClick={close}>
          <ArrowLeft size={16} />
          {t("Library")}
        </button>
        <h2>{entry.title}</h2>
        <button className="my-primary" disabled={!entry.duration} onClick={()=>play(0,duration)}>{t('Play from start')}</button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="my-grid">
        <section>
          <div className="my-picture">
            <video
              ref={player}
              src={url}
              controls
              playsInline
              preload="auto"
              onLoadedMetadata={(e) => {
                const v = e.currentTarget
                if (!Number.isFinite(v.duration)) return
                const position = Math.min(state.current.position, v.duration)
                v.currentTime = position
                const c = canvas.current!
                c.width = Math.min(v.videoWidth, 1280)
                c.height = Math.round((c.width * v.videoHeight) / v.videoWidth)
                save({ duration: v.duration, position })
              }}
              onError={() => setError(t("This browser cannot play this file. Try H.264 MP4."))}
              onTimeUpdate={(e) => {
                const time = e.currentTarget.currentTime
                setAt(time)
                if (Math.abs(lastSave.current - time) > 2) save({ position: time })
              }}
              onPause={e => {if (!e.currentTarget.error && e.currentTarget.readyState>=1) save({})}}
              onSeeking={(e) => {
                const r = range.current
                if (
                  r &&
                  (e.currentTarget.currentTime < r.start - 0.01 || e.currentTarget.currentTime > r.end + 0.1)
                )
                  clearRange()
              }}
            />
            <canvas ref={canvas} />
            <div className="my-score">
              A　{score(list, at)}　B <small>{t("Confirmed points")}</small>
            </div>
          </div>
          <div className="my-quick my-actions">
            <button className="my-primary" onClick={bookmark}>
              <Bookmark size={15} />
              {t("Mark moment")}
            </button>
            {!!entry.markers?.length && <button onClick={()=>freeze(entry.markers!.at(-1)!.at)}>{t('Bookmarks')} · {entry.markers.length} · {clock(entry.markers.at(-1)!.at)}</button>}
            <button
              aria-pressed={repeat}
              onClick={() => (repeat ? clearRange() : moment(player.current!.currentTime))}
            >
              <Repeat2 size={15} />
              {repeat ? t("Stop loop") : t("½× loop")}
            </button>
            <button
              onClick={() =>
                context ? play(context.start, context.end) : play(Math.max(0, (focusTime ?? at) - 2), duration)
              }
            >
              {context ? t("Whole clip") : t("Original from here")}
            </button>
          </div>
          <div className="my-line my-status">
            <b data-scan={status}>{status==='failed'?t('Scan failed'): status==='stopped'?t('Scan stopped'):status==='saved'?t('Saved analysis'):scan.done ? t("Scan complete") : `${t("Scanned")} ${clock(scan.through)}`}</b>
            <span>
              {list.length} {t("candidate clips")}
            </span>
          </div>
          <div className="my-track" aria-label={t("Candidate timeline")}>
            <div style={{ marginLeft:`${100*(task.bounds?.start ?? 0)/duration}%`, width: `${Math.max(0,Math.min(100, ((scan.through-(task.bounds?.start ?? 0)) / duration) * 100))}%` }} />
            {list.map((r, i) => (
              <button
                key={r.id}
                data-winner={r.winner}
                aria-pressed={i === index}
                aria-label={`${t("Clip")} ${i + 1}`}
                style={{
                  left: `${(100 * r.start) / duration}%`,
                  width: `${(100 * (r.end - r.start)) / duration}%`,
                }}
                onClick={() => {
                  setIndex(i)
                  play(r.start, r.end)
                }}
              />
            ))}
            {sorted.map((n) => (
              <i key={n.id} style={{ left: `${(100 * n.at) / duration}%` }} />
            ))}
            {entry.markers?.map(m=><i key={m.id} className="my-pin" style={{left:`${100*m.at/duration}%`}}/>)}
            <em style={{ left: `${(100 * at) / duration}%` }} />
          </div>
          <div className="my-line">
            <small>{clock(at)}</small>
            <small>{clock(duration)}</small>
          </div>
          {status==='failed' && <p role="alert">{t('Analysis interrupted. You can still play and mark moments.')}</p>}
          {scanning && <p>{t('Keep this tab open while scanning. Clips are estimated from motion. Mark shots manually.')}</p>}
          {entry.scanComplete && !entry.rallies.length && !list.length && <p>{t('No sustained movement found. Mark a clip yourself or try another section.')}</p>}
          <div className="my-actions">
            {scanning ? <button onClick={()=>{setTask({...task,mode:'stopped'}); setStatus('stopped')}}>{t('Stop scan')}</button>
              : status!=='done' && <button onClick={()=>run(entry.scanComplete?'overlay':'run')}>{entry.scanComplete?t('Rebuild overlays'):t('Retry')}</button>}
            {list.length>1 && <button onClick={()=>sortByDuration(!byDuration)}>{byDuration?t('Time order'):t('Sort by duration')}</button>}
          </div>
          <ScanSection duration={entry.duration} time={()=>player.current!.currentTime} run={replace} disabled={!entry.duration || status==='replace'}/>
          {entry.scanComplete && entry.changes.length>0 && entry.analysis && <details className="my-review-tools">
            <summary>{t('Automatic suggestions')} · {entry.analysis.proposals.length}</summary>
            <p>{t('Your edits stay on the timeline. These are the results of the last scan only.')}</p>
            <div className="my-chips">{entry.analysis.proposals.map(r=><button key={r.id} onClick={()=>play(r.start,r.end)}>{clock(r.start)} – {clock(r.end)}</button>)}</div>
          </details>}
          {scan.available.length>0 && <details className="my-review-tools"><summary>{t('Unverified overlays')}</summary><div className="my-layers">
            {layers.filter(([id])=>scan.available.includes(id)).map(([id, name, d]) => {
              const available = scan.available.includes(id)
              return (
                <button
                  key={id}
                  disabled={!available}
                  aria-pressed={show.includes(id)}
                  onClick={() =>
                    setShow((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
                  }
                >
                  <svg viewBox="0 0 24 24" width="25" height="25" aria-hidden="true">
                    <path
                      d={d}
                      fill={id === "mask" ? "currentColor" : "none"}
                      stroke="currentColor"
                      strokeWidth="1.5"
                    />
                  </svg>
                  {name}
                  <small>
                    {available
                      ? scan.done
                        ? t("Ready")
                        : clock(scan.through)
                      : id === "pose" || scan.done
                        ? t("No result")
                        : t("Checking")}
                  </small>
                </button>
              )
            })}
          </div></details>}
          <div className="my-chips">
            {menu.map(({r,i}) => (
              <button
                key={r.id}
                aria-pressed={index === i}
                onClick={() => {
                  setIndex(i)
                  play(r.start, r.end)
                }}
              >
                #{i + 1}　{clock(r.start)} · {(r.end-r.start).toFixed(1)}s　{r.winner || "–"}
              </button>
            ))}
          </div>
          {status!=='replace' && !scanning && <div className="my-actions">
            <button onClick={markClip} disabled={!entry.duration}>{startMark===undefined?t('Start clip here'):`${t('End clip here')} · ${clock(startMark)}`}</button>
            {startMark!==undefined && <button onClick={()=>{setStartMark(undefined);setError('')}}>{t('Cancel')}</button>}
            {!selected && undo}
          </div>}
          {selected && status!=='replace' && (
            <div className="my-edit my-card">
              <div className="my-line">
                <h2>
                  {t("Clip")} {index + 1}
                </h2>
                {undo}
              </div>
              <ShotReview clip={selected} key={selected.id} edit={edit} freeze={freeze} slow={moment} time={()=>player.current!.currentTime}/>
              <div className="my-actions">
                {(["start", "end"] as const).map((k) => (
                  <div key={k} className="my-edge">
                    <small>{k === "start" ? t("Start") : t("End")}</small>
                    {[-1, 1].map((sign) => {
                      const value = q(selected[k] + 0.1 * sign)
                      const low = k === "start" ? (list[index - 1]?.end ?? 0) : selected.start + 0.1
                      const high = k === "end" ? (next?.start ?? duration) : selected.end - 0.1
                      return (
                        <button
                          key={sign}
                          disabled={value < low || value > high || (scanning && k==='end' && sign===1 && !next)}
                          aria-label={`${k} ${sign > 0 ? "+" : "-"}0.1`}
                          onClick={() => {
                            edit({ ...selected, [k]: value })
                            player.current!.pause()
                            player.current!.currentTime = value
                          }}
                        >
                          {sign < 0 ? "−" : "+"}
                        </button>
                      )
                    })}
                    <b>{selected[k].toFixed(2)}s</b>
                  </div>
                ))}
              </div>
              <div className="my-actions">
                {(["A", "B", undefined] as const).map((w) => (
                  <button
                    key={w ?? "?"}
                    aria-pressed={selected.winner === w}
                    onClick={() => edit({ ...selected, winner: w })}
                  >
                    {w ? `${t("Point")} ${w}` : t("Undecided")}
                  </button>
                ))}
                <button
                  disabled={!next}
                  onClick={() => commit(merge(selected,next))}
                >
                  {t("Merge next")}
                </button>
                <button disabled={at<selected.start+.1 || at>selected.end-.1} onClick={()=>{
                  const time=player.current!.currentTime
                  if (time>=selected.start+.1 && time<=selected.end-.1) commit(split(selected,time,crypto.randomUUID()))
                }}>{t('Split here')}</button>
                <button onClick={()=>edit({...selected, hideOnly:true})}>{t('Exclude clip')}</button>
              </div>
              <ServeOrder list={list} index={index} entry={entry} save={save}/>
            </div>
          )}
          <label className="my-played">
            <input type="checkbox" checked={entry.played} onChange={(e) => save({ played: e.target.checked })} />
            {t("I played in this recording")}
          </label>
        </section>
        <aside className="my-card">
          <VideoMarks entry={entry} latest={()=>state.current} save={save} seek={freeze} time={()=>player.current!.currentTime}/>
          <h2>{t("Review notes")}</h2>
          <p>{t('Clips, edits, score and notes stay in this browser. Overlays are recalculated on request.')}</p>
          <div className="my-actions">
            <button
              onClick={() => {
                clearRange()
                void player.current!.play().catch(() => {})
                player.current?.scrollIntoView({ block: "center" })
              }}
            >
              {t("Original video")}
            </button>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!note.trim()) return
                save({ notes: [...entry.notes, { id: crypto.randomUUID(), at: selectedNote, text: note.trim() }] })
                setMark(undefined)
                noteDraft.current = ''
                storeDraft(entry)
                setNote("")
            }}
          >
            <label>
              {t("At")} {clock(selectedNote)}.{Math.floor((selectedNote % 1) * 10)}
              <textarea
                id="ob-note"
                rows={3}
                placeholder={t("What would we do differently next time?")}
                maxLength={280}
                value={note}
                onFocus={() => {
                  if (mark === undefined) setMark(player.current!.currentTime)
                }}
                onChange={(e) => {
                  const text=e.target.value
                  noteDraft.current=text
                  storeDraft(entry,{text,at:mark ?? player.current!.currentTime})
                  setNote(text)
                }}
              />
            </label>
            {note && <small>{t('Draft in this tab only. Save before closing.')}</small>}
            <button disabled={!note.trim()}>{t("Save note")}</button>
          </form>
          {sorted.map((n) => (
            <div key={n.id} className="my-line my-note">
              <button
                onClick={() => {
                  if (!note.trim()) setMark(n.at)
                  moment(n.at)
                }}
              >
                <b>
                  {clock(n.at)} · {n.partner ? t("Partner") : t("Me")}
                </b>
                {n.text}
              </button>
              <button
                aria-label={t("Delete note")}
                onClick={() => save({ notes: entry.notes.filter((x) => x.id !== n.id) })}
              >
                ×
              </button>
            </div>
          ))}
          <div className="my-actions">
            <button disabled={!entry.notes.some((n) => !n.partner)} onClick={exportFile}>
              <Download size={15} />
              {t("Export mine")}
            </button>
            <button onClick={() => notesInput.current?.click()}>
              <Upload size={15} />
              {t("Import notes")}
            </button>
          </div>
          <input
            ref={notesInput}
            type="file"
            accept=".json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ""
              if (f) void readNotes(f)
            }}
          />
          <p>{t("Use the same video to exchange notes.")}</p>
          {selected && (
            <button
              className="my-prompt"
              onClick={() => moment(Math.min(selected.end, Math.max(selected.start, selected.peak)))}
            >
              {t("Watch the busiest moment")} →<small>{t("Who covered the open space?")}</small>
            </button>
          )}
        </aside>
      </div>
    </>
  )
}
