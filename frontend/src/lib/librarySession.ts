export type Account = { id: string; email: string; playerId?: string }
export type Session = { user: Account; controller: AbortController }

export async function account(path: string, body?: object) {
  const res = await fetch("/api/account/" + path, {
    cache: "no-store",
    credentials: "same-origin",
    signal: AbortSignal.timeout(20000),
    ...(body
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : {}),
  })
  if (path === "me" && res.status === 401) return null
  if (!res.ok) throw Error(String(res.status))
  return res.status === 204 ? null : res.json()
}

export async function identity(): Promise<Account | null> {
  const user = await account("me")
  if (user === null) return null
  if (typeof user?.id !== "string" || !user.id || typeof user.email !== "string" || !user.email) {
    throw Error("Missing identity")
  }
  return user
}

// Send invalidations, not reviews or login credentials. Support browsers that
// disable one of these channels; neither one is authoritative for writes.
type Topic = "ob-account" | "ob-review-deleted"
const tabId = Math.random().toString(36).slice(2)
export function notify(topic: Topic, payload = tabId) {
  try {
    const channel = new BroadcastChannel(topic)
    channel.postMessage({ source: tabId, payload })
    channel.close()
  } catch { /* unavailable */ }
  try {
    localStorage.setItem(topic, payload)
    localStorage.removeItem(topic)
  } catch { /* unavailable */ }
}

export function listen(topic: Topic, handle: (data: string) => void) {
  let channel: BroadcastChannel | undefined
  try {
    channel = new BroadcastChannel(topic)
    channel.onmessage = ({ data }) => {
      if (data?.source !== tabId) handle(data?.payload ?? data)
    }
  } catch { /* unavailable */ }
  function onStorage(event: StorageEvent) {
    if (event.key === topic && event.newValue) handle(event.newValue)
  }
  window.addEventListener("storage", onStorage)
  return () => {
    channel?.close()
    window.removeEventListener("storage", onStorage)
  }
}

// Do not create a review for an empty, audio-only or unreadable selection.
// The probe never shares a URL with the player or the analysis pipeline.
export async function videoDuration(blob: Blob, signal: AbortSignal) {
  signal.throwIfAborted()
  const video = document.createElement("video")
  const url = URL.createObjectURL(blob)
  const stop = AbortSignal.any([signal, AbortSignal.timeout(20000)])
  let cancel: (() => void) | undefined
  try {
    return await new Promise<number>((resolve, reject) => {
      const fail = () => reject(new Error("Video unavailable"))
      cancel = fail
      video.onloadedmetadata = () => {
        if (video.videoWidth && video.videoHeight && Number.isFinite(video.duration) && video.duration > 0) {
          resolve(video.duration)
        } else fail()
      }
      video.onerror = fail
      stop.addEventListener("abort", cancel, { once: true })
      video.preload = "metadata"
      video.src = url
    })
  } finally {
    if (cancel) stop.removeEventListener("abort", cancel)
    video.onloadedmetadata = video.onerror = null
    video.removeAttribute("src")
    video.load()
    URL.revokeObjectURL(url)
  }
}
