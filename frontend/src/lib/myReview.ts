import type { Rally } from "./localVision"

export type Note = { id: string; at: number; text: string; partner?: boolean }
export type Marker = { id: string; at: number; kind: 'bookmark'; source: 'manual'|'imported' }
export type Point = Rally & {
  winner?: "A" | "B"
  shotLabels?: Record<string, string>
  manualShots?: number[]
  hideOnly?: boolean
  switchEnds?: boolean
}
export type Change = { point: Point; hide?: string; extra?: Point }
export type Entry = {
  owner: string
  archive?: string
  markers?: Marker[]
  removedMarkers?: string[]
  analysis?: { version:string; elapsedMs:number; through:number; proposals:Rally[] }
  key: string
  title: string
  date: number
  duration: number
  position: number
  notes: Note[]
  changes: Change[]
  rallies: Rally[]
  played: boolean
  saved: boolean
  scanComplete?: boolean
  scanRange?: { start: number; end: number }
  service?: { doubles: boolean; first: "A" | "B"; server: 1 | 2; receiver: 1 | 2 }
  revision?: string
}

// Reapply the user's edit stack to the immutable stream, including after reload.
export function points(raw: Rally[], changes: Change[]): Point[] {
  const byId = new Map<string, Point>(raw.map((r) => [r.id, r]))
  for (const { point, hide, extra } of changes) {
    if (hide) byId.delete(hide)
    byId.set(point.id, point)
    if (extra) byId.set(extra.id, extra)
  }
  return [...byId.values()].filter((p) => !p.hideOnly).sort((a, b) => a.start - b.start)
}

export function score(list: Point[], at: number) {
  let a = 0,
    b = 0
  for (const p of list)
    if (Math.round(p.end * 1e6) <= Math.round(at * 1e6)) {
      if (p.winner === "A") a++
      if (p.winner === "B") b++
    }
  return `${a} : ${b}`
}

export function clock(t: number) {
  const s = Math.floor(Math.max(0, t))
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`
}

// Hash fixed-size blocks to avoid reading a long match into memory at once.
export async function recordingKey(file: Blob, signal: AbortSignal) {
  const block = 4 * 1024 * 1024
  const hashes = new Uint8Array(32 * Math.ceil(file.size / block))
  for (let i = 0; i < file.size; i += block) {
    signal.throwIfAborted()
    const digest = await crypto.subtle.digest("SHA-256", await file.slice(i, i + block).arrayBuffer())
    hashes.set(new Uint8Array(digest), 32 * (i / block))
  }
  const id = await crypto.subtle.digest("SHA-256", hashes)
  signal.throwIfAborted()
  return Array.from(new Uint8Array(id), (b) => b.toString(16).padStart(2, "0")).join("")
}

export function exchange(entry: Entry) {
  return JSON.stringify({
    format: "ob-notes-1",
    recording: entry.key,
    notes: entry.notes.filter((n) => !n.partner).map(({ id, at, text }) => ({ id, at, text })),
  })
}

export function importNotes(entry: Entry, json: string) {
  const data = JSON.parse(json)
  if (
    data?.format !== "ob-notes-1" ||
    data.recording !== entry.key ||
    !Array.isArray(data.notes) ||
    data.notes.length > 500
  )
    throw Error("file")
  const all = new Map(entry.notes.map((n) => [n.id, n]))
  for (const n of data.notes) {
    if (
      typeof n?.id !== "string" ||
      !/^[\da-f-]{36}$/i.test(n.id) ||
      !Number.isFinite(n.at) ||
      n.at < 0 ||
      n.at > entry.duration ||
      typeof n.text !== "string" ||
      !n.text.trim() ||
      n.text.length > 280
    )
      throw Error("note")
    if (!all.has(n.id)) all.set(n.id, { id: n.id, at: n.at, text: n.text, partner: true })
  }
  return [...all.values()]
}

// Metadata and opt-in video copies are kept separate: a seek never rewrites the file.
let opened: IDBDatabase | undefined
const database = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    // Old pages open v1 explicitly and write without a revision check. Fence
    // them out after migration, without copying/deleting any existing stores.
    const request = indexedDB.open("ob-private-reviews", 2)
    let blocked = false
    request.onblocked = () => { blocked = true; reject(new Error('Close older review tabs')) }
    request.onupgradeneeded = (event) => {
      if (blocked) { request.transaction?.abort(); return }
      if (event.oldVersion > 0) return
      const db = request.result
      db.createObjectStore("entries", { keyPath: ["owner", "key"] }).createIndex("owner", "owner")
      db.createObjectStore("files")
    }
    request.onsuccess = () => {
      if (blocked) { request.result.close(); return }
      const db = request.result
      if (opened) { db.close(); resolve(opened); return }
      const reset = () => { if (opened === db) opened = undefined; db.close() }
      db.onversionchange = reset
      db.onclose = reset
      opened = db
      resolve(db)
    }
    request.onerror = () => reject(request.error)
  })

async function transact<T>(write: boolean, run: (tx: IDBTransaction) => IDBRequest<T>, signal?: AbortSignal) {
  signal?.throwIfAborted()
  // Start the write in the same event as Save rather than after another
  // open request. A tab may be closed as soon as it renders the saved item.
  const db = opened ?? await database()
  signal?.throwIfAborted()
  return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(["entries", "files"], write ? "readwrite" : "readonly")
      function abort() {
        // The commit may already have finished, with `complete` still queued.
        try { tx.abort() } catch { /* inactive */ }
      }
      signal?.addEventListener("abort", abort, { once: true })
      tx.onabort = () => {
        signal?.removeEventListener("abort", abort)
        reject(signal?.reason ?? tx.error ?? new Error("Review transaction aborted"))
      }
      try {
        const req = run(tx)
        tx.oncomplete = () => {
          signal?.removeEventListener("abort", abort)
          resolve(req.result)
        }
      } catch (error) {
        abort()
        reject(error)
      }
    })
}
// An empty revision identifies an existing v1 row; undefined means a new recording.
// No eager rewrite of old reviews (and their large blobs) is needed.
export async function library(owner: string): Promise<Entry[]> {
  const rows: Entry[] = await transact(false, (tx) => tx.objectStore("entries").index("owner").getAll(owner))
  return rows.map((row) => ({ ...row, revision: row.revision ?? "" }))
}
export const localFile = (e: Entry): Promise<Blob | undefined> =>
  transact(false, (tx) => tx.objectStore("files").get([e.owner, e.key]))
export class ReviewConflict extends Error {}

// Compare and replace in *one* IndexedDB write transaction. Even if tab events are
// unavailable, an old player cannot resurrect a deletion or edit a new incarnation.
export async function persist(e: Entry, file?: Blob, signal?: AbortSignal): Promise<Entry> {
  const next = { ...e, revision: crypto.randomUUID() }
  const id = [e.owner, e.key]
  let failure: unknown
  await transact(true, (tx) => {
    const entries = tx.objectStore("entries")
    const read = entries.get(id)
    read.onsuccess = () => {
      const current: Entry | undefined = read.result
      if ((current ? current.revision ?? "" : undefined) !== e.revision) {
        failure = new ReviewConflict()
        return
      }
      try {
        const files = tx.objectStore("files")
        if (file) files.put(file, id)
        else if (!next.saved && current?.saved) files.delete(id)
        entries.put(next)
      } catch (error) {
        // A synchronous clone/quota failure must also roll back a staged blob.
        failure = error
        tx.abort()
      }
    }
    return read
  }, signal).catch((error) => { throw failure ?? error })
  if (failure) throw failure
  return next
}
export async function remove(e: Entry, signal?: AbortSignal) {
  const id = [e.owner, e.key]
  let matched = false
  await transact(true, (tx) => {
    const store = tx.objectStore('entries')
    const req = store.get(id)
    req.onsuccess = () => {
      const row: Entry | undefined = req.result
      if (!row || row.archive !== e.archive || (row.revision ?? '') !== e.revision) return
      tx.objectStore('files').delete(id)
      store.delete(id)
      matched = true
    }
    return req
  }, signal)
  if (!matched) throw new ReviewConflict()
}
