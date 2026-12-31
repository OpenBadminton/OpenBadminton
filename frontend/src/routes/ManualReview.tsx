import { createContext, useContext, useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@/lib/librarySession'
import { annotationLocale as currentLocale, LibraryError, loadManual, saveManual, type Answer, type ManualState, type Mode } from '@/lib/annotationApi'
import { frameTimes } from '@/lib/localFrames'
import './manual.css'

type Props = {
  session: Session; verify: () => Promise<boolean>; close: () => void
  file: File; recordingKey: string; duration: number; mode: Mode; url: string; suggestions?: ReactNode
}
type Game = Answer['games'][number]
type Point = Game['points'][number]
type Shot = Point['shots'][number]
export type ReviewFields = {
  point?: Point; shot?: Shot; points: Point[]
  apply: (field: 'winner' | 'player' | 'kind' | 'at', value: string) => boolean
}
const Fields = createContext<ReviewFields | null>(null)
export function useReviewFields() { return useContext(Fields) }
type Draft = { revision: number; answer: Answer }
type Source = { key: string; duration: number; signal: AbortSignal; initial: ManualState }
const tr = (en: string, zh: string) => currentLocale() === 'zh-Hans' ? zh : en
const players = ['A1', 'A2', 'B1', 'B2', '?', ''] as const
const uid = () => crypto.randomUUID()
function stamp(t: number) {
  const ms = Math.round(t * 1000)
  return `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`
}
function valid(games: Game[], duration: number) {
  let edge = 0
  for (const game of games) for (const p of game.points) {
    if (!(p.start >= edge && p.start < duration) || (p.end !== null && !(p.end > p.start && p.end <= duration))) return false
    edge = p.end ?? Infinity
    let prev = -1
    for (const s of p.shots) {
      if (!(s.at > prev && s.at >= p.start && s.at <= (p.end ?? duration))) return false
      prev = s.at
    }
  }
  return true
}
// Original presentation timestamps, not an assumed FPS or proxy frame index.
function frameAt(times: number[], time: number) {
  let lo = 0, hi = times.length
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (times[mid] <= time) lo = mid + 1
    else hi = mid
  }
  return Math.max(0, lo - 1)
}
// A seeked event only confirms the playhead. Require a compositor receipt
// matching the source PTS before showing a verified frame or using its time.
function presentFrame(video: HTMLVideoElement, pts: number[], index: number, signal: AbortSignal, retry = false) {
  const target = pts[index]
  const tolerance = Math.min(.0001, (pts[index + 1] - target || 1) / 4, (target - pts[index - 1] || 1) / 4)
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    if (typeof video.requestVideoFrameCallback !== 'function') { reject(Error('Unavailable')); return }
    let callback = 0
    const timer = window.setTimeout(fail, 2500)
    function clear() {
      window.clearTimeout(timer)
      video.cancelVideoFrameCallback(callback)
      signal.removeEventListener('abort', fail)
    }
    function fail() { clear(); reject(Error('No matching frame')) }
    const check: VideoFrameRequestCallback = (_, frame) => {
      if (Math.abs(frame.mediaTime - target) <= tolerance) { clear(); resolve() }
      else callback = video.requestVideoFrameCallback(check)
    }
    signal.addEventListener('abort', fail, { once: true })
    callback = video.requestVideoFrameCallback(check)
    // Stay inside the requested sample even if the browser rounds the seek.
    const span = (pts[index + 1] ?? video.duration) - target
    video.currentTime = target + Math.min(retry ? .001 : .000005, span / (retry ? 3 : 4))
  })
}
function checkAnswer(a: Answer, source: Source) {
  const ids = new Set<string>()
  function fields(o: object, keys: string) {
    return Object.keys(o).every(k => keys.split(' ').includes(k))
  }
  function unique(id: string) {
    if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id) || ids.has(id)) return false
    ids.add(id); return true
  }
  function shots(list: Shot[]) {
    return Array.isArray(list) && list.every((s, i) => fields(s, 'id at player kind') && unique(s.id) && Number.isFinite(s.at)
      && s.at >= 0 && s.at <= source.duration && (!i || list[i - 1].at < s.at) && players.includes(s.player)
      && typeof s.kind === 'string' && [...s.kind].length <= 52 && !/\p{Cc}/u.test(s.kind))
  }
  return fields(a, 'format recordingKey position games loose') && a.format === 'ob-manual-1' && a.recordingKey === source.key
    && Number.isFinite(a.position) && a.position >= 0 && a.position <= source.duration && (a.loose === undefined || shots(a.loose))
    && Array.isArray(a.games) && a.games.every(g => fields(g, 'id points') && unique(g.id) && Array.isArray(g.points)
      && g.points.every(p => fields(p, 'id start end winner shots') && unique(p.id) && Number.isFinite(p.start)
        && (p.end === null || Number.isFinite(p.end)) && ['', '?', 'A', 'B'].includes(p.winner) && shots(p.shots))) && valid(a.games, source.duration)
}
function readDraft(key: string, source: Source): Draft | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(key) ?? 'null') as Draft | null
    if (d && Number.isSafeInteger(d.revision) && checkAnswer(d.answer, source)) return d
  } catch { /* unavailable or malformed tab copy */ }
  return null
}
// The server may reorder fields or normalize omitted loose shots to [].
// Compare all answer data before accepting a write receipt.
function sameAnswer(a: Answer | null, b: Answer | null) {
  function content(value: Answer) {
    const shots = (list: Shot[]) => list.map(s => [s.id, s.at, s.player, s.kind])
    return JSON.stringify([value.format, value.recordingKey, value.position, shots(value.loose ?? []),
      value.games.map(g => [g.id, g.points.map(p => [p.id, p.start, p.end, p.winner, shots(p.shots)])])])
  }
  return a === b || (!!a && !!b && content(a) === content(b))
}
function download(answer: Answer, name: string, mode: Mode) {
  const a = document.createElement('a')
  const envelope = { format: 'ob-manual-1', mode, answer }
  a.href = URL.createObjectURL(new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' }))
  a.download = `manual-${mode}-${name}.json`
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

export default function ManualReview(props: Props) {
  return <Open key={JSON.stringify([props.session.user.id, props.recordingKey, props.mode, props.url])} {...props}/>
}
function Open(props: Props) {
  const { session, verify, close, recordingKey, mode, duration, url } = props
  const [source, setSource] = useState<Source>()
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const check = useEffectEvent(verify)
  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, session.controller.signal])
    const conceal = () => setSource(undefined)
    signal.addEventListener('abort', conceal, { once: true })
    const fail = (e: unknown) => {
      if (signal.aborted) return
      controller.abort()
      setSource(undefined)
      setError(tr('Cannot open this private recording. Check access and retry.', '暂时无法打开私密录像，请确认访问权限后重试。'))
      if (e instanceof LibraryError && [401, 403].includes(e.status)) void check()
    }
    async function open() {
      if (!url.startsWith('blob:') || !recordingKey || !Number.isFinite(duration) || duration <= 0) throw Error('Invalid local file')
      if (!await check()) throw Error('Session changed')
      if (signal.aborted) return
      const initial = await loadManual(session, signal, recordingKey, mode)
      if (signal.aborted) return
      const opened = { key: recordingKey, duration, initial, signal }
      for (const a of [initial.answer, initial.sealed]) if (a && !checkAnswer(a, opened)) throw Error('Wrong source')
      if (mode === 'review' && initial.sealed) throw Error('Wrong mode')
      setSource(opened)
    }
    void open().catch(fail)
    return () => { signal.removeEventListener('abort', conceal); controller.abort() }
  }, [session, recordingKey, mode, duration, url, retry])
  if (source && !source.signal.aborted && !session.controller.signal.aborted) return <Desk {...props} source={source}/>
  return <div className="manual-row"><button onClick={close}>{tr('Back', '返回')}</button>
    {error ? <><p role="alert">{error}</p><button onClick={() => { setError(''); setRetry(n => n + 1) }}>{tr('Retry', '重试')}</button></>
      : <p role="status">{tr('Opening manual review…', '正在打开手动标注…')}</p>}
  </div>
}

function Desk({ source, session, file, url, mode, suggestions, verify, close }: Props & { source: Source }) {
  const { duration, signal, initial } = source
  const key = 'ob:manual:' + JSON.stringify([session.user.id, mode, source.key])
  const [recovered] = useState(() => {
    const draft = readDraft(key, source)
    return draft && !sameAnswer(draft.answer, initial.answer) ? draft : null
  })
  const [server, setServer] = useState(initial)
  const [base, setBase] = useState(recovered?.revision ?? initial.revision)
  const [answer, setAnswer] = useState<Answer>(() => recovered?.answer ?? initial.answer ?? {
    format: 'ob-manual-1', recordingKey: source.key, position: 0, games: [],
  })
  const [history, setHistory] = useState<Answer[]>([])
  const [dirty, setDirty] = useState(!!recovered)
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [blocked, setBlocked] = useState(!!recovered && recovered.revision !== initial.revision)
  const [notice, setNotice] = useState(recovered ? tr('Recovered the unsaved copy from this tab.', '已恢复本标签页未保存的标注。') : '')
  const [problem, setProblem] = useState('')
  const [at, setAt] = useState(answer.position)
  const [playing, setPlaying] = useState(false)
  const [ready, setReady] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [kind, setKind] = useState('')
  const [linked] = useState(() => answer.games.find(g => g.id === new URLSearchParams(location.search).get('game')))
  const [gameId, setGameId] = useState(() => linked?.id ?? answer.games.find(g => g.points.at(-1)?.end === null)?.id ?? answer.games.at(-1)?.id)
  const game = answer.games.find(g => g.id === gameId) ?? answer.games.at(-1)
  const [pointId, setPointId] = useState(() => game?.points.find(p => p.end === null)?.id
    ?? game?.points.find(p => p.start <= at && (p.end ?? duration) >= at)?.id ?? (linked?.points[0] ?? game?.points.at(-1))?.id)
  const point = game?.points.find(p => p.id === pointId) ?? game?.points.at(-1)
  const [shotId, setShotId] = useState<string>()
  const [exact, setExact] = useState<{ index: number; time: number }>()
  const [fetching, setFetching] = useState(false)
  const player = useRef<HTMLVideoElement>(null)
  const initialized = useRef(false)
  // The media element may round down to whole microseconds. Never overwrite
  // a saved timestamp with its transient playhead while awaiting a frame.
  const restoreTime = useRef<number | undefined>(answer.position)
  const times = useRef<number[]>([])
  const pending = useRef<AbortController | null>(null)
  const active = useRef(false)
  const latest = useRef(answer)
  const complete = answer.games.length > 0 && answer.games.every(g => g.points.length && g.points.every(p => p.end !== null))
  const position = () => restoreTime.current ?? exact?.time ?? (player.current && player.current.readyState >= 1 ? Math.min(duration, player.current.currentTime) : at)
  const snapshot = (): Answer => ({ ...answer, position: position() })

  function backup(draft: Answer, revision = base) {
    try { sessionStorage.setItem(key, JSON.stringify({ answer: draft, revision })) }
    catch { setNotice(tr('Tab backup unavailable. Save before leaving.', '无法暂存到本标签页，请先保存再离开。')) }
  }
  const checkpoint = useEffectEvent((flush = false) => {
    if (signal.aborted || fetching) return
    if (dirty || position() !== answer.position) {
      backup(snapshot())
      if (flush && !blocked) void save(false, false, true)
    }
  })
  const guard = useEffectEvent((e: BeforeUnloadEvent) => {
    checkpoint()
    if (dirty || busy || saving) { e.preventDefault(); e.returnValue = true }
  })
  useEffect(() => {
    const hide = () => checkpoint(true)
    const visibility = () => { if (document.hidden) hide() }
    const leave = (e: BeforeUnloadEvent) => guard(e)
    window.addEventListener('pagehide', hide)
    window.addEventListener('beforeunload', leave)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      pending.current?.abort()
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('beforeunload', leave)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [])
  useEffect(() => {
    // A previous page may have closed after the PUT but before its receipt.
    // Once read back, do not resurrect that old tab copy on a later login.
    if (!recovered && initial.answer) {
      try {
        const draft = readDraft(key, source)
        if (draft && sameAnswer(draft.answer, initial.answer)) sessionStorage.removeItem(key)
      } catch { /* storage disabled */ }
    }
  }, [key, recovered, initial, source])

  function seek(time: number) {
    pending.current?.abort()
    restoreTime.current = undefined
    setFetching(false)
    setExact(undefined)
    const t = Math.max(0, Math.min(time, duration))
    const v = player.current!
    v.pause()
    if (v.readyState >= 1) v.currentTime = t
    setAt(t)
  }
  function restore(time: number) {
    if (time <= 0 || time >= duration) { seek(time); return }
    restoreTime.current = time
    void step(0, time)
  }
  async function step(delta: number, saved?: number) {
    if ((saved === undefined && (fetching || busy)) || signal.aborted) return
    // A fractional PTS can be truncated by currentTime into the preceding
    // sample. Resolve the stored value before touching the browser playhead.
    const now = saved ?? position()
    pending.current?.abort()
    player.current!.pause()
    const controller = new AbortController()
    pending.current = controller
    const stop = AbortSignal.any([signal, controller.signal])
    setFetching(true)
    setProblem('')
    try {
      if (!times.current.length) {
        const pts = await frameTimes(file, stop)
        stop.throwIfAborted()
        if (!pts.length || pts.some((t, i) => !Number.isFinite(t) || t < 0 || (i > 0 && t <= pts[i - 1]))) throw Error('Invalid timestamps')
        times.current = pts
      }
      const pts = times.current
      const anchor = saved === undefined && exact ? exact.index : frameAt(pts, now)
      // Free seeks are not frame annotations: retain their original seconds.
      if (saved !== undefined && pts[anchor] !== saved) { seek(saved); return }
      const index = Math.max(0, Math.min(pts.length - 1, anchor + delta))
      if (index === exact?.index && player.current!.paused && Math.abs(player.current!.currentTime - pts[index]) < .00001) return
      if (pts[index] >= duration) throw Error('Frame outside recording')
      setExact(undefined)
      try {
        await presentFrame(player.current!, pts, index, stop)
      } catch {
        stop.throwIfAborted()
        // A cold decoder can drop the initial compositor notification. Seek
        // to a different instant inside this same sample, never its neighbor.
        await presentFrame(player.current!, pts, index, stop, true)
      }
      stop.throwIfAborted()
      restoreTime.current = undefined
      setExact({ index, time: pts[index] })
      setAt(pts[index])
    } catch {
      if (stop.aborted) return
      if (saved !== undefined && !times.current.length) { seek(now); return }
      restoreTime.current = now
      setAt(now)
      const prev = frameAt(times.current, now)
      const gap = (times.current[prev + 1] ?? duration) - now
      player.current!.currentTime = now + (times.current[prev] === now ? Math.min(.000005, gap / 4) : 0)
      setProblem(tr('This browser could not verify the original frame. Playback position restored.', '此浏览器未能确认原始帧，已恢复播放位置。'))
    } finally { if (!stop.aborted) setFetching(false) }
  }
  function toggle() {
    const v = player.current!
    if (!v.paused) { v.pause(); return }
    if (fetching) return
    void v.play().catch(() => setProblem(tr('Cannot start playback.', '暂时无法播放。')))
  }

  function change(games: Game[], selectedGame = game?.id, selectedPoint = point?.id, loose = answer.loose) {
    if (busy || fetching || signal.aborted) return
    if (!valid(games, duration) || loose?.some((s, i) => s.at < 0 || s.at > duration || (i && loose[i - 1].at >= s.at))) {
      setProblem(tr('Points must not overlap. Keep shots inside their point at distinct times. Only the last point may be open.', '各分不能重叠。击球时间须在本分内且不能重复，只有最后一分可以未结束。'))
      return
    }
    const next = { ...snapshot(), games, loose }
    latest.current = next
    setHistory(h => [...h.slice(-49), answer])
    setGameId(selectedGame); setPointId(selectedPoint)
    setAnswer(next); setDirty(true); setProblem(''); setNotice('')
    backup(next)
  }
  function undo() {
    const prev = history.at(-1)
    if (!prev || busy || fetching) return
    const next = { ...prev, position: position() }
    latest.current = next
    setHistory(history.slice(0, -1))
    setAnswer(next); setDirty(true); setProblem(''); setNotice('')
    backup(next)
  }
  function newGame() {
    if (answer.games.some(g => g.points.at(-1)?.end === null)) {
      setProblem(tr('End the open point before adding a game.', '请先结束当前分，再开始新局。'))
      return
    }
    const g = { id: uid(), points: [] }
    change([...answer.games, g], g.id)
  }
  function start() {
    const p: Point = { id: uid(), start: position(), end: null, winner: '', shots: [] }
    const g = game ?? { id: uid(), points: [] }
    const next = { ...g, points: [...g.points, p] }
    change(game ? answer.games.map(v => v.id === g.id ? next : v) : [next], g.id, p.id)
  }
  function replacePoint(p: Point | null, loose = answer.loose) {
    if (!game || !point) return
    const points = game.points.flatMap(v => v.id !== point.id ? [v] : p ? [p] : [])
    change(answer.games.map(g => g.id === game.id ? { ...g, points } : g), game.id, p?.id, loose)
  }
  function edit(patch: Partial<Point>) { if (point) replacePoint({ ...point, ...patch }) }
  function ordered(list: Shot[]) { return list.sort((a, b) => a.at - b.at) }
  function shots(list: Shot[], loose: boolean) {
    if (loose) change(answer.games, game?.id, point?.id, ordered(list))
    else edit({ shots: ordered(list) })
  }
  function hit(who: Shot['player'], loose = !point) {
    const list = loose ? answer.loose : point?.shots
    const shot = { id: uid(), at: position(), player: who, kind: kind.trim() || (who === '?' ? '?' : '') }
    shots([...(list ?? []), shot], loose)
    setShotId(shot.id)
  }
  function install(next: Answer, imported: boolean) {
    latest.current = next
    setNotice('')
    if (!imported) setBlocked(false)
    setHistory(imported ? [answer] : [])
    setAnswer(next); setDirty(imported); setProblem('')
    const g = next.games.at(-1)
    setGameId(g?.id); setPointId(g?.points.at(-1)?.id)
    restore(next.position)
    if (imported) backup(next)
    else { setBase(server.revision); try { sessionStorage.removeItem(key) } catch { /* unavailable */ } }
  }
  async function importFile(file: File) {
    if (active.current) return
    active.current = true; setBusy(true)
    try {
      if (file.size > 2_097_152) throw Error()
      const envelope = JSON.parse(await file.text())
      if (signal.aborted) return
      if (envelope?.format !== 'ob-manual-1' || envelope.mode !== mode || Object.keys(envelope).length !== 3) throw Error()
      const a: Answer = envelope.answer
      if (!checkAnswer(a, source) || new Blob([JSON.stringify(a)]).size > 512 * 1024 - 100) throw Error()
      if (!confirm(tr('Replace this draft with the imported answer?', '用导入的答案替换当前草稿？'))) return
      install(a, true)
      setNotice(tr('Imported into the draft.', '已导入当前草稿。'))
    } catch { setProblem(tr('Check the file size, format, IDs, recording and annotation mode.', '请检查文件大小、格式、编号、录像和标注模式是否匹配。')) }
    finally { active.current = false; setBusy(false) }
  }
  async function save(seal = false, leave = false, automatic = false) {
    if (active.current || fetching || signal.aborted) return
    if (!automatic) player.current?.pause()
    const draft = snapshot()
    if (leave && !dirty && draft.position === answer.position) { close(); return }
    if (seal && (mode !== 'gold' || !complete || server.sealed || !confirm(tr('Seal this first answer permanently? Future edits only change the draft.', '永久封存这份首答？此后修改只会更新草稿。')))) return
    active.current = true; setSaving(true); setBusy(!automatic); setNotice(''); backup(draft)
    if (!automatic) setProblem('')
    try {
      if (!checkAnswer(draft, source)) throw Error('Invalid answer')
      // Automatic saves never rebase. Only a deliberate retry can replace a
      // newer server revision, and even that PUT uses a revision precondition.
      if (!automatic && !await verify()) throw Error('Session changed')
      if (signal.aborted) return
      const remote = automatic ? server : await loadManual(session, signal, source.key, mode)
      if (signal.aborted) return
      if (remote.answer && !checkAnswer(remote.answer, source)) throw Error('Wrong source')
      if (remote.sealed && (mode !== 'gold' || !checkAnswer(remote.sealed, source))) throw Error('Wrong seal')
      setServer(remote)
      if (seal && remote.sealed) { setBlocked(true); setProblem(tr('A first answer has already been sealed.', '首份答案已封存。')); return }
      if (remote.revision !== base && (automatic || !confirm(tr('Another version is saved. Replace its draft with this copy? Cancel to keep both for comparison.', '服务器上有新版本。用当前内容覆盖服务器草稿？取消可保留两份以便比较。')))) {
        setBlocked(true)
        setProblem(tr('Not saved. Export both copies before choosing.', '未覆盖，请先导出两份答案进行比较。')); return
      }
      const saved = await saveManual(session, signal, source.key, mode, remote.revision, draft, seal, duration)
      if (signal.aborted) return
      if (!saved.answer || !Number.isSafeInteger(saved.revision) || saved.revision <= remote.revision || !sameAnswer(saved.answer, draft)
        || !sameAnswer(saved.sealed, seal ? draft : remote.sealed)) throw Error('Missing receipt')
      setServer(saved); setBase(saved.revision); setBlocked(false)
      if (latest.current !== answer) {
        backup(latest.current, saved.revision)
        return
      }
      latest.current = saved.answer
      setAnswer(saved.answer); setDirty(false)
      setNotice(seal ? tr('First answer sealed.', '首份答案已封存。') : tr('Draft saved.', '草稿已保存。'))
      try { sessionStorage.removeItem(key) } catch { /* unavailable */ }
      if (leave) close()
    } catch (e) {
      if (signal.aborted) return
      setDirty(true); setBlocked(true)
      setProblem(e instanceof LibraryError && e.status === 409 ? tr('Version changed. Save again to compare.', '版本已改变，请再次保存以比较。')
        : tr('Save not confirmed. Your edits are still here. Retry or export.', '未能确认保存，当前修改仍保留，请重试或导出。'))
      if (e instanceof LibraryError && [401, 403].includes(e.status)) await verify()
    } finally { active.current = false; if (!signal.aborted) { setBusy(false); setSaving(false) } }
  }
  const autoSave = useEffectEvent(() => { void save(false, false, true) })
  useEffect(() => {
    if (!dirty || blocked || busy || saving || fetching) return
    const timer = window.setTimeout(() => autoSave(), 700)
    return () => window.clearTimeout(timer)
  }, [answer, dirty, blocked, busy, saving, fetching])
  const shortcut = useEffectEvent((e: KeyboardEvent) => {
    if (busy || fetching || !ready || e.repeat || e.altKey || e.isComposing || (e.target instanceof HTMLElement && e.target.matches('input,select,textarea,[contenteditable]'))) return
    const key = e.key.toLowerCase()
    if (e.metaKey || e.ctrlKey) {
      if (key === 'z') undo()
      else if (key === 's') void save()
      else return
    } else if (key === ' ' && !(e.target instanceof HTMLButtonElement)) toggle()
    else if (key === ',' || key === '.') void step(key === ',' ? -1 : 1)
    else if (key === 'g') newGame()
    else if (key === 'i') start()
    else if (key === 'o') edit({ end: position() })
    else if (key === 'a' || key === 'b') edit({ winner: key === 'a' ? 'A' : 'B' })
    else if (/^[1-4]$/.test(key)) hit(players[Number(key) - 1])
    else if (key === '0' || key === 'h') hit(key === '0' ? '?' : '')
    else return
    e.preventDefault()
  })
  useEffect(() => {
    const listen = (e: KeyboardEvent) => shortcut(e)
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])

  const looseShot = answer.loose?.find(s => s.id === shotId)
  const shot = looseShot ?? point?.shots.find(s => s.id === shotId)
  const apply: ReviewFields['apply'] = (field, value) => {
    if (mode !== 'review' || busy || fetching || signal.aborted || latest.current !== answer) return false
    if (field === 'winner') {
      if (!point || !['', '?', 'A', 'B'].includes(value)) return false
      edit({ winner: value as Point['winner'] })
      return true
    }
    const list = looseShot ? answer.loose : point?.shots
    if (!list || !shot) return false
    const next = { ...shot }
    if (field === 'at') {
      const time = Number(value)
      if (!value.trim() || !Number.isFinite(time) || time < 0 || time > duration
        || (!looseShot && point && (time < point.start || time > (point.end ?? duration)))
        || list.some(s => s.id !== shot.id && s.at === time)) return false
      next.at = time
    } else if (field === 'player' && players.includes(value as Shot['player'])) next.player = value as Shot['player']
    else if (field === 'kind' && [...value].length <= 52 && !/\p{Cc}/u.test(value)) next.kind = value
    else return false
    shots(list.map(s => s.id === shot.id ? next : s), !!looseShot)
    return true
  }
  function shotRows(list: Shot[], loose = false) {
    return <div className="manual-shots">{list.map((s, i) => {
      const patch = (fields: Partial<Shot>) => shots(list.map(v => v.id === s.id ? { ...s, ...fields } : v), loose)
      return <div className="manual-row" key={s.id} data-shot={s.id}>
        <button aria-pressed={s.id === shotId} onClick={() => { setShotId(s.id); restore(s.at) }}>#{i + 1} · {stamp(s.at)}</button>
        <select aria-label={tr('Player', '击球人')} value={s.player} onChange={e => patch({ player: e.target.value as Shot['player'] })}>
          {players.map(who => <option key={who} value={who}>{who || tr('Blank', '未填')}</option>)}
        </select>
        <input aria-label={tr('Shot type', '球路')} maxLength={52} value={s.kind} placeholder={tr('Shot type', '球路')} onChange={e => patch({ kind: e.target.value })}/>
        <button data-action="retime" onClick={() => patch({ at: position() })}>{tr('Move here', '移至此刻')}</button>
        {loose && point && <button onClick={() => replacePoint({ ...point, shots: ordered([...point.shots, s]) }, list.filter(v => v.id !== s.id))}>{tr('Attach to point', '归到当前分')}</button>}
        <button aria-label={tr('Delete shot', '删除击球')} onClick={() => shots(list.filter(v => v.id !== s.id), loose)}>×</button>
      </div>
    })}</div>
  }
  const locked = busy || fetching
  return <section className="manual" data-mode={mode}>
    <header className="manual-row">
      <button disabled={locked || saving} onClick={() => void save(false, true)}>{tr('Save & back', '保存并返回')}</button>
      <div className="manual-title"><h2>{mode === 'gold' ? tr('Blind annotation', '独立盲标') : tr('Assisted review', '辅助复盘')} · {tr('Only you', '仅自己可见')}</h2><small>{file.name} · {tr('Video stays on this device', '录像仅在本机播放')}</small></div>
      <button data-action="undo" disabled={locked || !history.length} onClick={undo}>{tr('Undo', '撤销')}</button>
      <button data-action="save" className="my-primary" disabled={locked || saving} onClick={() => void save()}>{saving ? tr('Saving…', '保存中…') : tr('Save draft', '保存草稿')}</button>
    </header>
    <div role="status">{dirty && tr('Unsaved · ', '未保存 · ')}{notice || `${tr('Draft', '草稿')} v${base}`} {mode === 'gold' && server.sealed && tr(' · Original sealed', ' · 首答已封存')}</div>
    {blocked && <p role="alert">{tr('Autosave paused. Save manually to compare versions and retry.', '自动保存已暂停，请手动保存以对比版本并重试。')}</p>}
    {problem && <div role="alert">{problem} <button disabled={busy} onClick={() => { if (confirm(tr('Leave without saving? Export your copy first.', '不保存就离开？请先导出当前草稿。'))) close() }}>{tr('Leave', '离开')}</button></div>}
    <div className="manual-grid">
      <div className="manual-playback">
        <div className="manual-screen">
          <video ref={player} src={url} playsInline preload="auto"
            onLoadedData={() => {
              if (initialized.current) return
              initialized.current = true
              setReady(true)
              const target = linked?.points.find(p => p.start <= answer.position && (p.end ?? duration) >= answer.position) ? answer.position : linked?.points[0]?.start ?? answer.position
              restore(target)
              if (linked) document.getElementById(`game-${linked.id}`)?.scrollIntoView({ block: 'nearest' })
            }}
            onPlay={() => { restoreTime.current = undefined; setExact(undefined); setPlaying(true) }} onPause={() => setPlaying(false)}
            onSeeking={e => { if (exact && !fetching && Math.abs(e.currentTarget.currentTime - exact.time) > .00101) setExact(undefined) }}
            onTimeUpdate={() => { if (!exact) setAt(position()) }} onSeeked={() => { if (!exact) setAt(position()) }}
            onError={() => setProblem(tr('Video unavailable. You can still export your draft.', '视频暂时不可用，仍可导出草稿。'))}/>
        </div>
        <input type="range" aria-label={tr('Position', '播放位置')} disabled={!ready || busy} min={0} max={duration} step="any" value={at} onChange={e => seek(Number(e.target.value))}/>
        <div className="manual-row"><output data-verified-frame={exact?.index} data-pts={exact?.time ?? at}>{stamp(exact?.time ?? at)} / {stamp(duration)}</output>
          <b>{fetching ? tr('Loading frame…', '正在取帧…') : exact ? `${tr('Original frame', '原始帧')} #${exact.index + 1} · ${exact.time}s` : tr('Playback', '视频播放')}</b></div>
        <fieldset disabled={busy || !ready} className="manual-row">
          <button data-action="play" className="my-primary" onClick={toggle}>{playing ? tr('Pause', '暂停') : tr('Play', '播放')}</button>
          <button onClick={() => seek(position() - 3)}>−3s</button><button onClick={() => seek(position() + 3)}>+3s</button>
          <select aria-label={tr('Speed', '倍速')} value={speed} onChange={e => { const rate = Number(e.target.value); setSpeed(rate); player.current!.playbackRate = rate }}>
            {[.25, .5, 1, 1.5, 2].map(n => <option key={n} value={n}>{n}×</option>)}
          </select>
          <button data-action="prev" disabled={fetching} onClick={() => void step(-1)}>{tr('Previous frame', '上一帧')}</button>
          <button data-action="frame" disabled={fetching} onClick={() => void step(0)}>{tr('Original frame', '原始帧')}</button>
          <button data-action="next" disabled={fetching} onClick={() => void step(1)}>{tr('Next frame', '下一帧')}</button>
        </fieldset>
        <small>{tr('Space play · , / . step · G game · I / O point start / end · H shot · 1–4 players · 0 unknown · A / B winner · Ctrl/⌘ Z undo · Ctrl/⌘ S save', '空格 播放 · , / . 逐帧 · G 新局 · I / O 开始 / 结束一分 · H 击球 · 1–4 球员 · 0 未知 · A / B 得分 · Ctrl/⌘ Z 撤销 · Ctrl/⌘ S 保存')}</small>
      </div>
      <fieldset className="manual-pad my-card" disabled={locked || !ready}>
        <div className="manual-row"><button data-action="game" onClick={newGame}>{tr('+ Game', '+ 新局')}</button>
          {answer.games.map((g, i) => <button key={g.id} id={`game-${g.id}`} aria-pressed={g === game} onClick={() => {
            setGameId(g.id); setPointId(g.points.at(-1)?.id); if (g.points.length) restore(g.points.at(-1)!.start)
          }}>{tr('Game', '局')} {i + 1}</button>)}
        </div>
        <div className="manual-row"><button className="my-primary" data-action="start" onClick={start}>{tr('Start point', '开始一分')}</button>
          <button data-action="end" disabled={!point} onClick={() => edit({ end: position() })}>{point?.end != null ? tr('Move end here', '修改结束时间') : tr('End point', '结束本分')}</button>
          {point && <button onClick={() => edit({ start: position() })}>{tr('Move start here', '修改开始时间')}</button>}
        </div>
        {point ? <>
          <b>{tr('Point', '分')} {game!.points.indexOf(point) + 1} · {stamp(point.start)} – {point.end === null ? tr('Open', '未结束') : stamp(point.end)}</b>
          <div className="manual-row">{tr('Winner', '得分方')} {(['A', 'B', '?', ''] as const).map(w => <button key={w} data-winner={w} aria-pressed={point.winner === w} onClick={() => edit({ winner: w })}>{w || tr('Blank', '未填')}</button>)}</div>
        </> : <p>{tr('Start a point or log unassigned shots below.', '开始一分，或直接记录未归属的击球。')}</p>}
        <div className="manual-row"><input value={kind} maxLength={52} placeholder={tr('Shot type (optional)', '球路（选填）')} aria-label={tr('Next shot type', '下次击球类型')} onChange={e => setKind(e.target.value)}/>
          <button className="my-primary" data-action="shot" onClick={() => hit('')}>{tr('+ Shot', '+ 击球')}</button>
          <button data-action="unknown" onClick={() => hit('?')}>{tr('Unknown', '未知')}</button>
        </div>
        <div className="manual-row">{players.slice(0, 4).map(w => <button key={w} data-player={w} onClick={() => hit(w)}>+ {w}</button>)}
          <button onClick={() => hit('', true)}>{tr('+ Unassigned', '+ 未归属击球')}</button></div>
        {point && <><b>{tr('Shots', '击球')} · {point.shots.length}</b>{shotRows(point.shots)}</>}
        {!!answer.loose?.length && <><b>{tr('Unassigned', '未归属')} · {answer.loose.length}</b>{shotRows(answer.loose, true)}</>}
        <div className="manual-row">{game?.points.map((p, i) => <button key={p.id} aria-pressed={point === p} onClick={() => { setPointId(p.id); restore(p.start) }}>#{i + 1} · {stamp(p.start)} · {p.winner || '–'}</button>)}</div>
        <div className="manual-row">
          {point && <button onClick={() => { if (confirm(tr('Delete this point and its shots?', '删除这分和所含击球？'))) replacePoint(null) }}>{tr('Delete point', '删除本分')}</button>}
          {game && <button onClick={() => { if (confirm(tr('Delete this game and its points?', '删除这局和所含各分？'))) change(answer.games.filter(g => g !== game)) }}>{tr('Delete game', '删除本局')}</button>}
        </div>
      </fieldset>
    </div>
    {mode === 'review' && suggestions && <aside className="manual-suggestions my-card">
      <Fields.Provider value={{ point, shot, points: answer.games.flatMap(g => g.points), apply }}>{suggestions}</Fields.Provider>
    </aside>}
    <fieldset className="manual-row manual-files" disabled={locked || saving}>
      <button data-action="export" onClick={() => download(snapshot(), 'draft', mode)}>{tr('Export draft', '导出当前草稿')}</button>
      <label>{tr('Import answer', '导入答案')} <input data-action="import" type="file" accept=".json,application/json" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f) }}/></label>
      {server.answer && <button onClick={() => download(server.answer!, 'saved', mode)}>{tr('Export server copy', '导出服务器版本')}</button>}
      {server.answer && dirty && <button onClick={() => { if (confirm(tr('Discard the local draft?', '丢弃本地修改？'))) install(server.answer!, false) }}>{tr('Use server copy', '使用服务器版本')}</button>}
      {mode === 'gold' && <>
        {server.sealed ? <button data-action="sealed" onClick={() => download(server.sealed!, 'sealed', mode)}>{tr('Export sealed original', '导出已封存首答')}</button>
          : <button data-action="seal" disabled={!complete} onClick={() => void save(true)}>{tr('Seal first answer', '封存首答')}</button>}
        <small>{tr('Finish all points before sealing. The first sealed answer cannot be changed. Edits and imports affect the draft only.', '结束全部分后可封存。封存的首答不可更改，后续编辑和导入只更新草稿。')}</small>
      </>}
    </fieldset>
  </section>
}
