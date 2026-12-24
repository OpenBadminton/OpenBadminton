import { useCallback, useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react"
import { LockKeyhole, Pause, Pencil, Play } from "lucide-react"
import { currentLocale } from "@/lib/messages"
import { reviewText as t } from "@/lib/reviewText"
import { clock, localFile, recordingKey, type Entry } from "@/lib/myReview"
import { homeMessages, loopRange, ownShots, resolveShot, type Profile } from "@/lib/featured"
import "./featured.css"

function h(key: keyof typeof homeMessages) {
  return currentLocale() === "zh-Hans" ? homeMessages[key] : key
}

export function Rename({
  entry,
  busy,
  rename,
}: {
  entry: Entry
  busy: boolean
  rename: (title: string) => Promise<boolean>
}) {
  const [title, setTitle] = useState<string>()
  return title === undefined ? (
    <button
      disabled={busy}
      aria-label={h("Rename recording")}
      title={h("Rename recording")}
      onClick={() => setTitle(entry.title)}
    >
      <Pencil size={16} />
    </button>
  ) : (
    <form
      className="my-rename"
      onSubmit={async (event) => {
        event.preventDefault()
        if (title.trim() && !busy && (await rename(title.trim()))) setTitle(undefined)
      }}
    >
      <input
        aria-label={h("Recording name")}
        autoFocus
        required
        name="title"
        maxLength={255}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
      />
      <button className="my-primary" disabled={busy || !title.trim()}>
        {h("Save name")}
      </button>
      <button type="button" disabled={busy} onClick={() => setTitle(undefined)}>
        {h("Cancel")}
      </button>
    </form>
  )
}

type HomeProps = {
  owner: string
  email: string
  entries: Entry[]
  profile: Profile
  save: (next: Profile) => boolean
  children: ReactNode
}

export default function Featured({ owner, email, entries, profile, save, children }: HomeProps) {
  const [draft, setDraft] = useState<Pick<Profile, "nickname" | "motto">>()
  const [choosing, setChoosing] = useState(false)
  const shots = ownShots(owner, entries)
  const selected = resolveShot(shots, profile.shot)
  const name = profile.nickname || email.split("@")[0] || h("My profile")
  return (
    <div className="my-home">
      <div className="my-bio">
        <div className="my-identity">
          <span className="my-badge" aria-hidden="true">
            {Array.from(name)[0]}
          </span>
          <div>
            <h1>{name}</h1>
            <small>{email}</small>
          </div>
        </div>
        {draft ? (
          <form
            className="my-profile-form"
            onSubmit={(event) => {
              event.preventDefault()
              if (save({ ...profile, nickname: draft.nickname.trim(), motto: draft.motto.trim() }))
                setDraft(undefined)
            }}
          >
            <label>
              {h("Nickname")}
              <input
                name="nickname"
                autoComplete="off"
                maxLength={32}
                autoFocus
                value={draft.nickname}
                onChange={(event) => setDraft({ ...draft, nickname: event.target.value })}
              />
            </label>
            <label>
              {h("Message to myself")}
              <textarea
                name="motto"
                rows={2}
                maxLength={120}
                value={draft.motto}
                onChange={(event) => setDraft({ ...draft, motto: event.target.value })}
              />
            </label>
            <div className="my-home-actions">
              <button className="my-primary">{h("Save profile")}</button>
              <button type="button" onClick={() => setDraft(undefined)}>
                {h("Cancel")}
              </button>
            </div>
          </form>
        ) : (
          <>
            {profile.motto && <p className="my-motto">{profile.motto}</p>}
            <button onClick={() => setDraft({ nickname: profile.nickname, motto: profile.motto })}>
              <Pencil size={16} />
              {h("Edit profile")}
            </button>
          </>
        )}
        <p className="my-private">
          <LockKeyhole size={14} />
          {h("Only for this account in this browser. Nothing is published or linked to a player.")}
        </p>
        {children}
      </div>
      <section className="my-feature my-card" aria-label={h("Featured shot")}>
        <div className="my-line">
          <h2>{h("Featured shot")}</h2>
          {choosing && shots.length > 0 ? (
            <button onClick={() => setChoosing(false)}>{h("Cancel")}</button>
          ) : (
            selected && (
              <div className="my-home-actions">
                <button onClick={() => setChoosing(true)}>{h("Change shot")}</button>
                <button onClick={() => save({ ...profile, shot: undefined })}>{h("Remove shot")}</button>
              </div>
            )
          )}
        </div>
        {choosing && shots.length > 0 ? (
          <div className="my-choices">
            {shots.map(({ entry, note }) => (
              <button
                key={entry.key + note.id}
                aria-pressed={selected?.note === note}
                onClick={() => {
                  if (save({ ...profile, shot: { key: entry.key, noteId: note.id } })) setChoosing(false)
                }}
              >
                <b>{clock(note.at)}</b>
                <span>
                  {note.text}
                  <small>{entry.title}</small>
                </span>
              </button>
            ))}
          </div>
        ) : selected ? (
          <>
            <ShotPlayer key={selected.entry.key + selected.note.id} entry={selected.entry} at={selected.note.at} />
            <div className="my-caption">
              <b>{clock(selected.note.at)}</b>
              <span>
                {selected.note.text}
                <small>{selected.entry.title}</small>
              </span>
            </div>
          </>
        ) : (
          <div className="my-home-empty">
            <svg viewBox="0 0 216 104" fill="none" stroke="currentColor" aria-hidden="true">
              <path
                opacity=".4"
                d="M4 5h208v94H4zM4 12h208M4 92h208M16 5v94M200 5v94M78 5v94M138 5v94M4 52h74m60 0h74"
              />
              <path d="M108 1v102" strokeWidth="2" />
              <path d="M34 78Q87 10 171 28" strokeDasharray="4 5" strokeWidth="2" />
              <circle cx="171" cy="28" r="5" fill="currentColor" />
            </svg>
            <p>
              {shots.length
                ? h("Pick a moment from your own notes to replay here.")
                : h("Choose a video below, mark a moment and save a note. Then pick your featured shot here.")}
            </p>
            {shots.length > 0 && (
              <button className="my-primary" onClick={() => setChoosing(true)}>
                {h("Choose featured shot")}
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  )
}

function ShotPlayer({ entry, at }: { entry: Entry; at: number }) {
  const [blob, setBlob] = useState<Blob>()
  const [busy, setBusy] = useState(entry.saved)
  const [error, setError] = useState("")
  const picker = useRef<HTMLInputElement>(null)
  const checking = useRef<AbortController | null>(null)
  const { owner, key, saved } = entry
  const readCopy = useEffectEvent(() => localFile(entry))
  useEffect(() => {
    let active = true
    if (saved) {
      readCopy()
        .then((file) => {
          if (active) setBlob(file)
        })
        .catch(() => {
          if (active) setError(t("Could not save on this device. Check available browser storage."))
        })
        .finally(() => {
          if (active) setBusy(false)
        })
    }
    return () => {
      active = false
      checking.current?.abort()
    }
  }, [owner, key, saved])
  async function verify(file: File) {
    const controller = new AbortController()
    checking.current = controller
    setBusy(true)
    setError("")
    try {
      const digest = await recordingKey(file, controller.signal)
      if (controller.signal.aborted) return
      if (digest === key) setBlob(file)
      else setError(t("Different recording. Choose the original file for these notes."))
    } catch {
      if (!controller.signal.aborted) setError(t("This browser cannot play this file. Try H.264 MP4."))
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  if (blob) return <Loop blob={blob} at={at} />
  return (
    <div className="my-home-empty">
      {error && <p role="alert">{error}</p>}
      {busy ? (
        <p role="status">{t("Checking file…")}</p>
      ) : (
        <>
          <p>{h("Choose the original to watch here. No copy will be saved.")}</p>
          <input
            type="file"
            hidden
            ref={picker}
            accept="video/*,.mp4,.mov,.webm"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ""
              if (file) void verify(file)
            }}
          />
          <button onClick={() => picker.current?.click()}>{t("Reselect original")}</button>
        </>
      )}
    </div>
  )
}

function Loop({ blob, at }: { blob: Blob; at: number }) {
  const player = useRef<HTMLVideoElement | null>(null)
  const [playing, setPlaying] = useState(false)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState("")
  // Tie the URL to the physical video node, including Strict Mode detach/reattach.
  const attach = useCallback(
    (video: HTMLVideoElement | null) => {
      if (!video) return
      player.current = video
      const url = URL.createObjectURL(blob)
      video.src = url
      return () => {
        player.current = null
        video.pause()
        video.removeAttribute("src")
        video.load()
        URL.revokeObjectURL(url)
      }
    },
    [blob],
  )
  function play(video: HTMLVideoElement) {
    setError("")
    video.currentTime = loopRange(at, video.duration).start
    void video.play().catch(() => setError(t("Press play to start.")))
  }
  return (
    <div className="my-loop">
      <video
        ref={attach}
        muted
        playsInline
        preload="auto"
        aria-label={h("Featured shot")}
        onLoadedMetadata={({ currentTarget: video }) => {
          video.currentTime = Math.min(at, video.duration)
        }}
        onLoadedData={() => setReady(true)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={({ currentTarget: video }) => {
          const { start, end } = loopRange(at, video.duration)
          if (!video.paused && !video.seeking && video.currentTime >= end) video.currentTime = start
        }}
        onEnded={({ currentTarget }) => play(currentTarget)}
        onError={() => setError(t("This browser cannot play this file. Try H.264 MP4."))}
      />
      <button
        disabled={!ready}
        onClick={() => {
          const video = player.current
          if (video) {
            if (video.paused) play(video)
            else video.pause()
          }
        }}
      >
        {playing ? <Pause size={16} /> : <Play size={16} />}
        {playing ? h("Pause") : h("Play loop")}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
