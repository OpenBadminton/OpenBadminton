import { useEffect, useRef, useState, type FormEvent } from "react"
import { Link, useNavigate, useParams } from "react-router"
import { ArrowRight, Clapperboard, FileVideo, Trash2 } from "lucide-react"
import { reviewText as t } from "@/lib/reviewText"
import { usePerson } from "@/lib/records"
import { usePageTitle } from "@/lib/format"
import { clock, library, localFile, persist, recordingKey, remove, type Entry } from "@/lib/myReview"
import { loadProfile, ownShots, resolveShot, saveProfile, type Profile } from "@/lib/featured"
import CourtReview from "./CourtReview"
import "./my.css"
import Featured, { Rename } from "./Featured"

type Account = { id: string; email: string; playerId?: string }

async function account(path: string, body?: object) {
  const res = await fetch("/api/account/" + path, {
    cache: "no-store",
    credentials: "same-origin",
    ...(body
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : {}),
  })
  if (!res.ok) throw Error(String(res.status))
  return res.status === 204 ? null : res.json()
}
const tabId = Math.random().toString(36).slice(2)
function notify() {
  if (typeof BroadcastChannel === "undefined") return
  const channel = new BroadcastChannel("ob-account")
  channel.postMessage(tabId)
  channel.close()
}
function Login({ enter }: { enter: (a: Account) => void }) {
  const [email, setEmail] = useState("")
  const [code, setCode] = useState("")
  const [sent, setSent] = useState(false)
  const [test, setTest] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError("")
    try {
      if (!sent) {
        const response = await account("code", { email: email.trim() })
        if (import.meta.env.MODE === "accounttest") setTest(response.testCode || "")
        setSent(true)
      } else {
        const a = await account("login", { email: email.trim(), code })
        if (!a?.id) throw Error("login")
        enter(a)
        notify()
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
          {import.meta.env.MODE === "accounttest" && test ? (
            <p className="my-warn">
              Local test only · 本机测试码 <b data-testid="local-code">{test}</b> · 未发邮件
            </p>
          ) : (
            <p>{t("Enter the code from your email.")}</p>
          )}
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
            setTest("")
          }}
        >
          {t("Change email or request another code")}
        </button>
      )}
    </form>
  )
}

export default function My() {
  const [user, setUser] = useState<Account | null>()
  const [error, setError] = useState(false)
  usePageTitle(t("My recordings"))
  useEffect(() => {
    let active = true
    account("me")
      .then((a) => {
        if (active) setUser(a?.id ? a : null)
      })
      .catch(() => {
        if (active) setUser(null)
      })
    const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("ob-account") : null
    if (channel)
      channel.onmessage = (event) => {
        if (event.data !== tabId) {
          active = false
          setUser(null)
        }
      }
    function onShow(e: PageTransitionEvent) {
      if (e.persisted) location.reload()
    }
    window.addEventListener("pageshow", onShow)
    return () => {
      active = false
      channel?.close()
      window.removeEventListener("pageshow", onShow)
    }
  }, [])
  async function logout() {
    try {
      await account("logout", {})
      setUser(null)
      setError(false)
      notify()
    } catch {
      setError(true)
    }
  }
  return (
    <div className="my-shell">
      {error && <p role="alert">{t("Reconnect to sign out. Your session is still active.")}</p>}
      {user === undefined ? (
        "…"
      ) : user ? (
        <Shelf key={user.id} user={user} logout={logout} />
      ) : (
        <Login enter={setUser} />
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

function Shelf({ user, logout }: { user: Account; logout: () => void }) {
  const [entries, setEntries] = useState<Entry[]>([])
  const [profile, setProfile] = useState<Profile>({ nickname: "", motto: "" })
  const [active, setActive] = useState<{ key: string; url: string }>()
  const [ready, setReady] = useState(false)
  const [keep, setKeep] = useState(false)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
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
  useEffect(() => {
    let alive = true
    library(user.id)
      .then((rows) => {
        if (alive) {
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
      .catch(() => setError(storageError))
    return () => {
      alive = false
      picking.current?.abort()
    }
  }, [user.id, storageError])
  function saveHome(next: Profile) {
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
  useEffect(() => {
    const url = active?.url
    return () => {
      if (url) URL.revokeObjectURL(url)
    }
  }, [active])
  function update(e: Entry) {
    if (profile.shot?.key === e.key && !resolveShot(ownShots(user.id, [e]), profile.shot)) {
      saveHome({ ...profile, shot: undefined })
    }
    setEntries((prev) => prev.map((row) => (row.key === e.key ? e : row)))
    persist(e).catch(() => setError(storageError))
  }
  function open(entry: Entry, blob: Blob) {
    setActive({ key: entry.key, url: URL.createObjectURL(blob) })
    if (tab !== "recordings") navigate("/my/recordings")
    else window.scrollTo(0, 0)
  }
  function pick(entry: Entry | null) {
    target.current = entry
    picker.current?.click()
  }
  async function resume(entry: Entry) {
    setError("")
    if (!entry.saved) return pick(entry)
    const controller = new AbortController()
    picking.current = controller
    setBusy(true)
    try {
      const blob = await localFile(entry)
      if (controller.signal.aborted) return
      if (blob) return open(entry, blob)
      update({ ...entry, saved: false })
    } catch {
      setError(storageError)
    } finally {
      setBusy(false)
    }
  }
  async function choose(file: File) {
    setError("")
    setBusy(true)
    const controller = new AbortController()
    picking.current = controller
    try {
      const key = await recordingKey(file, controller.signal)
      if (controller.signal.aborted) return
      if (target.current && key !== target.current.key) {
        setError(t("Different recording. Choose the original file for these notes."))
        return
      }
      const old = entries.find((e) => e.key === key)
      const entry: Entry = old || {
        owner: user.id,
        key,
        title: file.name,
        duration: 0,
        position: 0,
        date: Date.now(),
        notes: [],
        rallies: [],
        changes: [],
        played: false,
        saved: false,
      }
      const next = { ...entry, date: Date.now(), saved: entry.saved || keep }
      try {
        await persist(next, keep && !entry.saved ? file : undefined)
      } catch {
        next.saved = false
        await persist(next)
        setError(t("Not enough room for the video. Only notes and timestamps are saved."))
      }
      if (controller.signal.aborted) return
      setEntries((prev) => [next, ...prev.filter((e) => e.key !== key)])
      open(next, file)
    } catch {
      if (!controller.signal.aborted) setError(storageError)
    } finally {
      setBusy(false)
    }
  }
  async function rename(e: Entry, title: string) {
    setBusy(true)
    try {
      const next = { ...e, title }
      await persist(next)
      setEntries((prev) => prev.map((row) => (row.key === e.key ? next : row)))
      setError("")
      return true
    } catch {
      setError(storageError)
      return false
    } finally {
      setBusy(false)
    }
  }
  async function forget(e: Entry) {
    if (!confirm(t("Remove this review, notes and any browser copy? Your original file stays intact."))) return
    setBusy(true)
    try {
      await remove(e)
      if (active?.key === e.key) setActive(undefined)
      if (profile.shot?.key === e.key) saveHome({ ...profile, shot: undefined })
      setEntries((prev) => prev.filter((row) => row.key !== e.key))
    } catch {
      setError(storageError)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {error && <p role="alert">{error}</p>}
      <input
        ref={picker}
        type="file"
        hidden
        accept="video/*"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ""
          if (file) void choose(file)
        }}
      />
      {tab === "recordings" && active && current ? (
        <CourtReview
          key={active.url}
          entry={current}
          url={active.url}
          update={update}
          close={() => {
            setActive(undefined)
            navigate("/my", { replace: true })
          }}
        />
      ) : (
        <>
          {ready ? (
            <Featured owner={user.id} email={user.email} entries={entries} profile={profile} save={saveHome} logout={logout}>
              {user.playerId && <LinkedProfile id={user.playerId} />}
              {profile.shot && activity}
            </Featured>
          ) : (
            <button className="my-signout" onClick={logout}>{t("Sign out")}</button>
          )}
          <section className={entries.length ? "my-upload" : "my-upload my-first my-card"}>
            <div>
              <h2>{entries.length ? t("My recordings") : t("Analyze your game")}</h2>
              {!entries.length && <p>{t("Find rallies, slow down a shot and mark key moments.")}</p>}
            </div>
            <div className="my-pick">
              <button className="my-primary" disabled={!ready || busy} onClick={() => pick(null)}>
                <FileVideo size={18} />
                {busy ? t("Checking file…") : t("Choose video")}
              </button>
              <label>
                <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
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
          {entries.length > 0 && (
            <section>
              {entries.map((e) => (
                <div key={e.key} className="my-line my-entry">
                  <button disabled={busy} onClick={() => resume(e)}>
                    <span>
                      <b>{e.title}</b>
                      <small>
                        {clock(e.position)} / {clock(e.duration)} · {e.notes.length} {e.notes.length === 1 ? t("note") : t("notes")} ·{" "}
                        {e.saved ? t("Resume") : t("Reselect original")}
                      </small>
                    </span>
                    <ArrowRight size={17} />
                  </button>
                  <Rename entry={e} busy={busy} rename={(title) => rename(e, title)} />
                  <button disabled={busy} aria-label={t("Delete review")} onClick={() => forget(e)}>
                    <Trash2 size={16} />
                  </button>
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
