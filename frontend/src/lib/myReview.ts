import type { Rally } from "./localVision"

export type Note = { id: string; at: number; text: string; partner?: boolean }
export type Point = Rally & { winner?: "A" | "B" }
export type Change = { point: Point; hide?: string }
export type Entry = {
  owner: string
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
}

// Reapply the user's edit stack to the immutable stream, including after reload.
export function points(raw: Rally[], changes: Change[]): Point[] {
  const byId = new Map<string, Point>(raw.map((r) => [r.id, r]))
  for (const { point, hide } of changes) {
    if (hide) byId.delete(hide)
    byId.set(point.id, point)
  }
  return [...byId.values()].sort((a, b) => a.start - b.start)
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
const database = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("ob-private-reviews", 1)
    request.onupgradeneeded = () => {
      const db = request.result
      db.createObjectStore("entries", { keyPath: ["owner", "key"] }).createIndex("owner", "owner")
      db.createObjectStore("files")
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

async function transact<T>(write: boolean, run: (tx: IDBTransaction) => IDBRequest<T>) {
  const db = await database()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(["entries", "files"], write ? "readwrite" : "readonly")
      tx.onabort = () => reject(tx.error)
      const req = run(tx)
      tx.oncomplete = () => resolve(req.result)
    })
  } finally {
    db.close()
  }
}
export const library = (owner: string): Promise<Entry[]> =>
  transact(false, (tx) => tx.objectStore("entries").index("owner").getAll(owner))
export const localFile = (e: Entry): Promise<Blob | undefined> =>
  transact(false, (tx) => tx.objectStore("files").get([e.owner, e.key]))
export const persist = (e: Entry, file?: Blob) =>
  transact(true, (tx) => {
    if (file) tx.objectStore("files").put(file, [e.owner, e.key])
    return tx.objectStore("entries").put(e)
  })
export const remove = (e: Entry) =>
  transact(true, (tx) => {
    tx.objectStore("files").delete([e.owner, e.key])
    return tx.objectStore("entries").delete([e.owner, e.key])
  })
