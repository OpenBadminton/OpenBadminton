import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from "react"
import { Link, useNavigate, useParams } from "react-router"
import { ArrowRight, Clapperboard, FileVideo, Trash2 } from "lucide-react"
import { reviewText as t } from "@/lib/reviewText"
import { usePerson } from "@/lib/records"
import { usePageTitle } from "@/lib/format"
import { clock, library, localFile, persist, recordingKey, remove, ReviewConflict, type Entry } from "@/lib/myReview"
import { account, identity, listen, notify, videoDuration, type Session } from "@/lib/librarySession"
import { loadProfile, ownShots, resolveShot, saveProfile, type Profile } from "@/lib/featured"
import { lazy, Suspense } from 'react'
import { annotationLocale } from '@/lib/annotationApi'
import CourtReview from "./CourtReview"
import "./my.css"
import Featured, { Rename } from "./Featured"
import { points } from '@/lib/myReview'
import { draftOf,storeDraft } from '@/lib/reviewDraft'

const AnnotationPage = lazy(() => import('./AnnotationPage'))

function Login({ enter }: { enter: () => void }) {
  const [email, setEmail] = useState("")
  const [code, setCode] = useState("")
  const [sent, setSent] = useState(false)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError("")
    try {
      if (!sent) {
        await account("code", { email: email.trim() })
        setSent(true)
      } else {
        const a = await account("login", { email: email.trim(), code })
        if (!a?.id) throw Error("login")
        notify("ob-account")
        enter()
      }
    } catch (e) {
      setError(
        e instanceof Error && e.message === "429"
          ? t("Please wait before trying again.")
          : sent
            ? t("Check the code or request a new one.")
            : t("Could not send a code. Check your email address and try again later."),
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="my-login my-card" onSubmit={submit}>
      <Clapperboard size={32} className="my-accent" />
      <h1>{t("My recordings")}</h1>
      <p>{t("Sign in to analyze your rallies and save notes.")}</p>
      <label>
        {t("Email address")}
        <input
          name="email"
          type="email"
          autoComplete="email"
          required
          readOnly={sent || busy}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
        />
      </label>
      {sent && (
        <>
          <p>{t("Enter the code from your email.")}</p>
          <label>
            {t("Verification code")}
            <input
              required
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              name="code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button className="my-primary" disabled={busy}>
        {busy ? "…" : sent ? t("Sign in") : t("Get email code")} <ArrowRight size={17} />
      </button>
      {sent && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setSent(false)
            setError("")
            setCode("")
          }}
        >
          {t("Change email or request another code")}
        </button>
      )}
    </form>
  )
}

export default function My() {
  const {tab} = useParams()
  const [session, setSession] = useState<Session | null>()
  const [error, setError] = useState("")
  const current = useRef<Session | null>(null)
  const generation = useRef(0)
  const privateView = useRef<HTMLDivElement>(null)
  usePageTitle(t("My recordings"))
  function lock(message = "") {
    generation.current++
    current.current?.controller.abort()
    current.current = null
    setSession(null)
    setError(message)
  }
  async function check() {
    const request = ++generation.current
    setError("")
    setSession(undefined)
    try {
      const user = await identity()
      if (request !== generation.current) return
      current.current = user ? { user, controller: new AbortController() } : null
      setSession(current.current)
    } catch {
      if (request === generation.current) lock(t("Could not verify your session. Reconnect and try again."))
    }
  }
  async function verify(expected: Session) {
    if (expected !== current.current) return false
    try {
      const user = await identity()
      if (expected !== current.current) return false
      if (user?.id === expected.user.id) return true
      lock()
    } catch {
      if (expected === current.current) lock(t("Could not verify your session. Reconnect and try again."))
    }
    return false
  }
  useEffect(() => {
    void check()
    const unsubscribe = listen("ob-account", () => lock())
    function hide() {
      if (privateView.current) privateView.current.hidden = true
    }
    async function refresh() {
      const expected = current.current
      if (document.hidden) return hide()
      if (expected && await verify(expected) && privateView.current && !document.hidden) {
        privateView.current.hidden = false
      }
    }
    async function onShow(e: PageTransitionEvent) {
      // The bfcache may have missed both account and deletion notifications.
      if (e.persisted && current.current && await verify(current.current)) location.reload()
    }
    document.addEventListener("visibilitychange", refresh)
    window.addEventListener("focus", refresh)
    window.addEventListener("pagehide", hide)
    window.addEventListener("pageshow", onShow)
    return () => {
      generation.current++
      current.current = null
      unsubscribe()
      document.removeEventListener("visibilitychange", refresh)
      window.removeEventListener("focus", refresh)
      window.removeEventListener("pagehide", hide)
      window.removeEventListener("pageshow", onShow)
    }
  }, [])
  async function logout() {
    lock()
    setSession(undefined)
    const request = generation.current
    try {
      await account("logout", {})
      if (request === generation.current) setSession(null)
      notify("ob-account")
    } catch {
      if (request === generation.current) lock(t("Reconnect to sign out. Your session is still active."))
    }
  }
  return (
    <div className="my-shell">
      {error ? (
        <p role="alert">{error} <button onClick={check}>{t("Retry")}</button></p>
      ) : session === undefined ? (
        "…"
      ) : session ? (
        <div ref={privateView}>
          {tab === 'annotate' ? <Suspense fallback="…">
            <AnnotationPage key={session.user.id} session={session} verify={() => verify(session)} logout={logout} />
          </Suspense> : <Shelf key={session.user.id} session={session} verify={() => verify(session)} logout={logout} />}
        </div>
      ) : (
        <Login enter={check} />
      )}
    </div>
  )
}

function LinkedProfile({ id }: { id: string }) {
  const p = usePerson(id).data?.data
  return (
    <Link className="my-line my-card" to={"/players/" + encodeURIComponent(id)}>
      <span>
        <b>{p?.name || t("Public player profile")}</b>
        {p?.record && (
          <small>
            {p.record.played} {t("matches")} · {p.record.won} {t("wins")}
          </small>
        )}
      </span>
      <ArrowRight size={18} />
    </Link>
  )
}

type Draft = { committed: Entry; latest: Entry; writing: boolean }

function Shelf({ session, verify, logout }: { session: Session; verify: () => Promise<boolean>; logout: () => void }) {
  const { user, controller: { signal } } = session
  const [entries, setEntries] = useState<Entry[]>([])
  const [profile, setProfile] = useState<Profile>({ nickname: "", motto: "" })
  const [active, setActive] = useState<{ key: string; blob: Blob; edit: Draft }>()
  const [url, setUrl] = useState("")
  const [reload, setReload] = useState(0)
  const [ready, setReady] = useState(false)
  const [keep, setKeep] = useState(false)
  const [error, setError] = useState("")
  const [checking, setBusy] = useState(false)
  const [writing, setWriting] = useState(false)
  const [unsaved, setUnsaved] = useState(false)
  const [orphan, setOrphan] = useState('')
  const [detail, setDetail] = useState<string>()
  const noteDraft = useRef('')
  useEffect(() => {
    function guard(e: BeforeUnloadEvent) {
      if (draft.current?.writing || unsaved || orphan || noteDraft.current.trim()) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    window.addEventListener('beforeunload',guard)
    return () => window.removeEventListener('beforeunload',guard)
  }, [unsaved,orphan])
  const busy = checking || writing || unsaved
  const draft = useRef<Draft | null>(null)
  const picking = useRef<AbortController | null>(null)
  const target = useRef<Entry | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()
  const { tab } = useParams()
  const current = entries.find((e) => e.key === active?.key)
  const mine = entries.filter((e) => e.played)
  const activity = entries.length > 0 && (
    <div className="my-stats">
      {[
        [entries.length, t("All recordings")],
        [mine.length, t("Recordings I played in")],
        [mine.reduce((n, e) => n + e.notes.length, 0), t("Notes on my play")],
      ].map(([v, label]) => (
        <div key={label}>
          <b>{v}</b>
          <small>{label}</small>
        </div>
      ))}
    </div>
  )
  const storageError = t("Could not save on this device. Check available browser storage.")
  const conflict = t("This review changed or was deleted in another tab. Reopen it from the library.")
  function refreshLibrary() {
    setReady(false)
    setReload((n) => n + 1)
  }
  useEffect(() => {
    let alive = true
    library(user.id)
      .then((rows) => {
        if (alive && !signal.aborted) {
          setEntries(rows.sort((a, b) => b.date - a.date))
          setReady(true)
          const home = loadProfile(user.id)
          if (home.shot && !resolveShot(ownShots(user.id, rows), home.shot)) {
            home.shot = undefined
            setProfile(home)
            saveProfile(user.id, home)
          } else setProfile(home)
        }
      })
      .catch(() => {
        if (alive && !signal.aborted) setError(storageError)
      })
    return () => {
      alive = false
      picking.current?.abort()
    }
  }, [user.id, storageError, signal, reload])
  function saveHome(next: Profile) {
    if (signal.aborted) return false
    try {
      saveProfile(user.id, next)
      setProfile(next)
      setError("")
      return true
    } catch {
      setError(storageError)
      return false
    }
  }
  function invalidate() {
    if (noteDraft.current.trim()) setOrphan(noteDraft.current)
    noteDraft.current = ''
    draft.current = null
    setUnsaved(false)
    setWriting(false)
    setActive(undefined)
    setUrl("")
  }
  function failed(reason: unknown) {
    if (signal.aborted) return
    if (reason instanceof ReviewConflict) {
      invalidate()
      setEntries([])
      refreshLibrary()
      setError(conflict)
    } else setError(storageError)
  }
  const deleted = useEffectEvent((id: string) => {
    const row = entries.find((e) => JSON.stringify([user.id, e.key, e.archive]) === id)
    if (!row || signal.aborted) return
    if (draft.current?.committed.key === row.key) invalidate()
    storeDraft(row)
    if (detail===row.key) setDetail(undefined)
    if (target.current?.key === row.key) picking.current?.abort()
    if (profile.shot?.key === row.key) setProfile({ ...profile, shot: undefined })
    setEntries((prev) => prev.filter((e) => e.key !== row.key))
    setError(conflict)
  })
  useEffect(() => listen("ob-review-deleted", deleted), [])
  // Keep the requested fingerprint until the next explicit pick. Some native
  // file pickers emit cancel before change; never turn a reselect into a new file.
  // Lease the URL only for the mounted route. Back/forward must not reuse a
  // revoked URL or keep the original file alive after leaving the player.
  useEffect(() => {
    if (tab !== "recordings") setActive(undefined)
  }, [tab])
  useEffect(() => {
    if (!active || tab !== "recordings") return
    const src = URL.createObjectURL(active.blob)
    setUrl(src)
    return () => {
      URL.revokeObjectURL(src)
      setUrl("")
    }
  }, [active, tab])
  function replace(e: Entry) {
    setEntries((prev) => prev.map((row) => (row.key === e.key ? e : row)))
  }
  // There can be several synchronous editor changes before IDB finishes a
  // commit. Coalesce them without letting a late completion roll the UI back.
  async function flush(edit: Draft) {
    if (edit.writing || signal.aborted || edit !== draft.current) return
    edit.writing = true
    setWriting(true)
    try {
      while (edit === draft.current) {
        const snapshot = edit.latest
        edit.committed = await persist({ ...snapshot, revision: edit.committed.revision }, undefined, signal)
        if (signal.aborted || edit !== draft.current) return
        if (snapshot !== edit.latest) continue
        replace(edit.committed)
        setUnsaved(false)
        if (profile.shot?.key === snapshot.key && !resolveShot(ownShots(user.id, [snapshot]), profile.shot)) {
          saveHome({ ...profile, shot: undefined })
        }
        break
      }
    } catch (reason) {
      if (signal.aborted || edit !== draft.current) return
      if (reason instanceof ReviewConflict) failed(reason)
      else setUnsaved(true)
    } finally {
      edit.writing = false
      if (edit === draft.current) setWriting(false)
    }
  }
  function update(edit: Draft, e: Entry) {
    if (signal.aborted || edit !== draft.current || e.owner !== user.id || e.key !== edit.committed.key) return
    edit.latest = e
    replace(e)
    void flush(edit)
  }
  function open(entry: Entry, blob: Blob) {
    noteDraft.current = draftOf(entry)?.text ?? ''
    setDetail(undefined)
    const edit = { committed: entry, latest: entry, writing: false }
    draft.current = edit
    setEntries((prev) => [entry, ...prev.filter((e) => e.key !== entry.key)])
    setActive({ key: entry.key, blob, edit })
    if (tab !== "recordings") navigate("/my/recordings")
    else window.scrollTo(0, 0)
  }
  function pick(entry: Entry | null) {
    if (signal.aborted || busy) return
    setError("")
    target.current = entry
    picker.current?.click()
  }
  async function choose(original: Entry | null, file?: File) {
    if (signal.aborted || (original && original.owner !== user.id)) return
    picking.current?.abort()
    const controller = new AbortController()
    picking.current = controller
    const operation = AbortSignal.any([signal, controller.signal])
    target.current = original
    setError("")
    setBusy(true)
    if (file) setKeep(false)
    try {
      if (!await verify() || operation.aborted) return
      const blob = file ?? (original && await localFile(original))
      let key = ""
      try {
        if (blob?.size) key = await recordingKey(blob, operation)
      } catch {
        if (!operation.aborted) setError(t("This browser cannot play this file. Try H.264 MP4."))
        return
      }
      if (original && key !== original.key) {
        if (file) {
          setError(t("Different recording. Choose the original file for these notes."))
          return
        }
        // A missing or mismatched copy cannot be used for this review. Keep
        // all metadata and require the original fingerprint on re-selection.
        replace(await persist({ ...original, saved: false }, undefined, operation))
        setError(t("The browser copy is unavailable. Reselect the original to continue."))
        return
      }
      let duration: number
      try {
        if (!blob?.size) throw Error("Missing file")
        duration = await videoDuration(blob, operation)
      } catch {
        // A missing decoder or a timeout is not permission to delete a saved video.
        if (!operation.aborted) setError(t("This browser cannot play this file. Try H.264 MP4."))
        return
      }
      // Hashing a long recording may outlive the session or a different tab's deletion.
      if (operation.aborted || !await verify() || operation.aborted) return
      const old = original ?? entries.find((e) => e.key === key)
      const entry: Entry = old ?? {
        owner: user.id,
        key,
        title: file!.name,
        duration,
        position: 0,
        date: Date.now(),
        notes: [],
        rallies: [],
        changes: [],
        played: false,
        saved: false,
      }
      const copy = file && keep && !entry.saved ? file : undefined
      const next = { ...entry, archive:entry.archive ?? crypto.randomUUID(), duration, date: Date.now(), saved: entry.saved || !!copy }
      let committed: Entry
      try {
        committed = await persist(next, copy, operation)
      } catch (reason) {
        if (!copy || operation.aborted || reason instanceof ReviewConflict) throw reason
        committed = await persist({ ...next, saved: false }, undefined, operation)
        setError(t("Not enough room for the video. Only notes and timestamps are saved."))
      }
      if (!operation.aborted) open(committed, blob)
    } catch (reason) {
      if (!operation.aborted) failed(reason)
    } finally {
      if (picking.current === controller) {
        target.current = null
        picking.current = null
        setBusy(false)
      }
    }
  }
  async function rename(e: Entry, title: string) {
    setBusy(true)
    try {
      if (e.owner !== user.id || !await verify()) return false
      replace(await persist({ ...e, title }, undefined, signal))
      setError("")
      return true
    } catch (reason) {
      failed(reason)
      return false
    } finally {
      setBusy(false)
    }
  }
  async function forget(e: Entry) {
    if (!confirm(t("Remove this review, notes and any browser copy? Your original file stays intact."))) return
    setBusy(true)
    try {
      if (e.owner !== user.id || !await verify()) return
      await remove(e, signal)
      notify("ob-review-deleted", JSON.stringify([user.id, e.key, e.archive]))
      storeDraft(e)
      if (e.key===detail) setDetail(undefined)
      if (draft.current?.committed.key === e.key) invalidate()
      setError("")
      if (profile.shot?.key === e.key) saveHome({ ...profile, shot: undefined })
      setEntries((prev) => prev.filter((row) => row.key !== e.key))
    } catch (reason) {
      failed(reason)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {writing && <small role="status" className="my-saving">{t('Saving…')}</small>}
      {error && (
        <p role="alert">
          {error} {!ready && <button onClick={() => { setError(""); refreshLibrary() }}>{t("Retry")}</button>}
        </p>
      )}
      {orphan && <div className="my-warn">
        <label>{t('Unsaved draft. Copy it before leaving. It will not be saved to the deleted review.')}<textarea readOnly value={orphan} /></label>
        <button onClick={()=>setOrphan('')}>{t('Dismiss draft')}</button>
      </div>}
      {unsaved && (
        <p role="alert">
          {t("Your latest changes are not saved.")} {storageError}{" "}
          <button disabled={writing} onClick={async () => {
            const edit = draft.current
            if (edit && await verify()) void flush(edit)
          }}>{t("Retry save")}</button>
        </p>
      )}
      <input
        ref={picker}
        type="file"
        hidden
        accept="video/*,.mp4,.mov,.webm"
        disabled={busy || !ready || !!active}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ""
          if (file) void choose(target.current, file)
        }}
      />
      {tab === "recordings" && active && current ? (url && (
        <CourtReview
          key={url}
          entry={current}
          url={url}
          noteDraft={noteDraft}
          update={(e) => update(active.edit, e)}
          close={() => {
            noteDraft.current = ''
            setActive(undefined)
            navigate("/my", { replace: true })
          }}
        />
      )) : (
        <>
          {ready ? (
            <Featured owner={user.id} email={user.email} entries={entries} profile={profile} save={saveHome} logout={logout}>
              {user.playerId && <LinkedProfile id={user.playerId} />}
              {profile.shot && activity}
            </Featured>
          ) : (
            <button className="my-signout" onClick={logout}>{t("Sign out")}</button>
          )}
          <Link className="my-card my-line" to="/my/annotate">
            <b>{annotationLocale()==='zh-Hans' ? '协作标注 · 原片留在本机，标注保存到账号' : 'Annotate video · Local original, annotations saved to your account'}</b><ArrowRight size={18}/>
          </Link>
          <section className={entries.length ? "my-upload" : "my-upload my-first my-card"}>
            <div>
              <h2>{entries.length ? t("My recordings") : t("Analyze your game")}</h2>
              {!entries.length && <p>{t("Find rallies, slow down a shot and mark key moments.")}</p>}
              <small>{t('Choose a video your browser can play (MP4/H.264 recommended). Fixed cameras work best. Long videos use fewer samples per second. You can stop or scan just a section.')}</small>
            </div>
            <div className="my-pick">
              <button className="my-primary" disabled={!ready || busy} onClick={() => pick(null)}>
                <FileVideo size={18} />
                {checking ? t("Checking file…") : t("Choose video")}
              </button>
              <label>
                <input type="checkbox" disabled={busy} checked={keep} onChange={(e) => setKeep(e.target.checked)} />
                {t("Keep a copy on this device")}
              </label>
            </div>
            {!entries.length && (
              <svg className="my-court" viewBox="0 0 300 156" fill="none" stroke="currentColor" aria-hidden="true">
                <path opacity=".45" strokeWidth="1.5" d="M6 12h288v132H6zM6 23h288M6 133h288M22 12v132M278 12v132M108 12v132M192 12v132M6 78h102m84 0h102" />
                <path d="M150 6v144" strokeWidth="3" />
                <path d="M52 114Q114 18 244 46" strokeDasharray="5 6" strokeLinecap="round" strokeWidth="3" />
                <circle cx="244" cy="46" r="6" fill="currentColor" />
              </svg>
            )}
          </section>
          <p className="my-privacy">
            {t("Videos stay on this device. This browser keeps your review and notes for this account after sign-out. Only select the box to keep a video copy too. Delete the review or clear site data to remove them.")}
          </p>
          {entries.length > 0 && (
            <section>
              {entries.map((e) => (
                <div key={e.key}>
                <div className="my-line my-entry">
                  <button disabled={busy} aria-expanded={e.saved?undefined:detail===e.key} onClick={() => e.saved ? void choose(e) : setDetail(detail===e.key?undefined:e.key)}>
                    <span>
                      <b>{e.title}</b>
                      <small>
                        {clock(e.position)} / {clock(e.duration)} · {e.notes.length} {e.notes.length === 1 ? t("note") : t("notes")} ·{" "}
                        {e.saved ? t("Resume") : t('Review details')}
                      </small>
                    </span>
                    <ArrowRight size={17} />
                  </button>
                  <Rename entry={e} busy={busy} rename={(title) => rename(e, title)} />
                  <button disabled={checking || writing} aria-label={t("Delete review")} onClick={() => forget(e)}>
                    <Trash2 size={16} />
                  </button>
                </div>
                {!e.saved && detail===e.key && <ReviewDetails entry={e} busy={busy} play={()=>pick(e)}/>}
                </div>
              ))}
              {!profile.shot && activity}
            </section>
          )}
        </>
      )}
    </>
  )
}

function ReviewDetails({entry:e,busy,play}:{entry:Entry;busy:boolean;play:()=>void}) {
  const clips=points(e.rallies,e.changes), draft=draftOf(e)
  return <article className="my-card my-details">
    <div className="my-line"><h2>{t('Review details')}</h2><button className="my-primary" disabled={busy} onClick={play}>{t('Reselect original to play')}</button></div>
    <p>{t('This device has no video copy. Your review is available below.')}</p>
    {draft && <p>{t('Draft')} · {clock(draft.at)} — {draft.text}</p>}
    <b>{t('Bookmarks')} · {e.markers?.length ?? 0}</b>
    <div className="my-chips">{e.markers?.map(m=><span key={m.id}>{clock(m.at)}.{String(Math.floor(m.at*1000)%1000).padStart(3,'0')}</span>)}</div>
    <b>{t('Review notes')} · {e.notes.length}</b>
    {e.notes.map(n=><p key={n.id}>{clock(n.at)} — {n.text}</p>)}
    <b>{clips.length} {t('candidate clips')}</b>
    <div className="my-chips">{clips.map((r,i)=><span key={r.id}>#{i+1} · {clock(r.start)}–{clock(r.end)} {r.winner ?? ''}</span>)}</div>
  </article>
}
