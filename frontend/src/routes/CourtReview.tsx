import { useEffect, useEffectEvent, useRef, useState } from "react"
import { ArrowLeft, Bookmark, Download, Repeat2, Undo2, Upload } from "lucide-react"
import { reviewText as t } from "@/lib/reviewText"
import { analyze, drawOverlay, type Layer, type Scan } from "@/lib/localVision"
import { clock, exchange, importNotes, points, score, type Change, type Entry, type Point } from "@/lib/myReview"

const layers: [Layer, string, string][] = [
  ["court", t("Court"), "M5 4h14l4 16H1z M3 12h18 M12 4v16 M4 8h16 M2 16h20"],
  ["boxes", t("Players"), "M2 5h8v15H2z M14 2h7v13h-7z"],
  ["mask", t("Mask"), "M8 22l1-8-5 2 2-6 6-2 6 2 2 6-5-2 1 8z M9 4a3 3 0 1 0 6 0 3 3 0 1 0-6 0"],
  ["pose", t("Pose"), "M12 7v6l-5 8 M12 13l5 8 M3 12l9-5 8 5 M10 4a2 2 0 1 0 4 0 2 2 0 1 0-4 0"],
  ["shuttle", t("Shuttle"), "M1 17Q12 -8 21 14 M19 14a2 2 0 1 0 4 0 2 2 0 1 0-4 0"],
]
const emptyScan: Scan = { through: 0, rallies: [], available: [], done: false }
const q = (x: number) => Math.round(x * 100) / 100
const contains = (r: Point, time: number) => time >= r.start - 0.000001 && time <= r.end + 0.000001

type Props = { entry: Entry; url: string; update: (e: Entry) => void; close: () => void }
export default function CourtReview({ entry, url, update, close }: Props) {
  const player = useRef<HTMLVideoElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const notesInput = useRef<HTMLInputElement>(null)
  const [scan, setScan] = useState(emptyScan)
  const [at, setAt] = useState(entry.position)
  const [show, setShow] = useState<Layer[]>([])
  const [index, setIndex] = useState(0)
  const [note, setNote] = useState("")
  const [mark, setMark] = useState<number>()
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
    const position = player.current?.currentTime ?? state.current.position
    lastSave.current = position
    state.current = { ...state.current, position, ...delta }
    update(state.current)
  }
  const checkpointSave = useEffectEvent(save)
  useEffect(() => {
    const ac = new AbortController()
    const v = player.current!
    const checkpoint = () => {
      if (v.readyState >= 1) checkpointSave({ position: v.currentTime })
    }
    window.addEventListener("pagehide", checkpoint)
    analyze(url, ac.signal, (s) => {
      if (ac.signal.aborted) return
      setScan(s)
      // Keep previously indexed points usable immediately while rebuilding overlays.
      const prior = state.current.rallies
      if (
        s.rallies.length > prior.length &&
        prior.every((r, i) => r.start === s.rallies[i].start && r.end === s.rallies[i].end)
      ) {
        checkpointSave({ rallies: [...s.rallies] })
      } else if (s.done && state.current.changes.length === 0) {
        checkpointSave({ rallies: [...s.rallies] })
      }
    }).catch(() => {
      if (!ac.signal.aborted) setError(t("Analysis interrupted. You can still play and mark moments."))
    })
    return () => {
      ac.abort()
      window.removeEventListener("pagehide", checkpoint)
      checkpoint()
    }
  }, [url])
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
  function edit(point: Point, hide?: string) {
    const change: Change = { point, hide }
    clearRange()
    save({ changes: [...state.current.changes, change] })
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
  return (
    <>
      <div className="my-line my-file">
        <button onClick={close}>
          <ArrowLeft size={16} />
          {t("Library")}
        </button>
        <h2>{entry.title}</h2>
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
              onPause={() => save({})}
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
            <button
              className="my-primary"
              onClick={() => {
                player.current!.pause()
                setFocusTime(player.current!.currentTime)
                setMark(player.current!.currentTime)
                document.getElementById("ob-note")?.focus()
              }}
            >
              <Bookmark size={15} />
              {t("Mark moment")}
            </button>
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
            <b>{scan.done ? t("Scan complete") : `${t("Scanned")} ${clock(scan.through)}`}</b>
            <span>
              {list.length} {t("candidate clips")}
            </span>
          </div>
          <div className="my-track" aria-label={t("Candidate timeline")}>
            <div style={{ width: `${Math.min(100, (scan.through / duration) * 100)}%` }} />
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
            <em style={{ left: `${(100 * at) / duration}%` }} />
          </div>
          <div className="my-line">
            <small>{clock(at)}</small>
            <small>{clock(duration)}</small>
          </div>
          <div className="my-layers">
            {layers.map(([id, name, d]) => {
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
          </div>
          <p>
            {t(
              "Motion estimates can miss or split a rally. Only points you award count. Layers show estimates, not confirmed tracks.",
            )}
          </p>
          <div className="my-chips">
            {list.map((r, i) => (
              <button
                key={r.id}
                aria-pressed={index === i}
                onClick={() => {
                  setIndex(i)
                  play(r.start, r.end)
                }}
              >
                #{i + 1}　{clock(r.start)}　{r.winner || "–"}
              </button>
            ))}
          </div>
          {selected && (
            <div className="my-edit my-card">
              <div className="my-line">
                <h2>
                  {t("Clip")} {index + 1}
                </h2>
                <button
                  disabled={!entry.changes.length}
                  onClick={() => {
                    clearRange()
                    setIndex(0)
                    save({ changes: entry.changes.slice(0, -1) })
                  }}
                >
                  <Undo2 size={15} />
                  {t("Undo")}
                </button>
              </div>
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
                          disabled={value < low || value > high}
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
                  onClick={() => edit({ ...selected, end: next.end, winner: undefined }, next.id)}
                >
                  {t("Merge next")}
                </button>
              </div>
            </div>
          )}
          <label className="my-played">
            <input type="checkbox" checked={entry.played} onChange={(e) => save({ played: e.target.checked })} />
            {t("I played in this recording · personal stats only")}
          </label>
        </section>
        <aside className="my-card">
          <h2>{t("Review notes")}</h2>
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
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <button disabled={!note.trim()}>{t("Save note")}</button>
          </form>
          {sorted.map((n) => (
            <div key={n.id} className="my-line my-note">
              <button
                onClick={() => {
                  setMark(n.at)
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
          <p>
            {t(
              "Share only your notes and time marks. Your partner needs the same video. Nothing appears on your public profile.",
            )}
          </p>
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
