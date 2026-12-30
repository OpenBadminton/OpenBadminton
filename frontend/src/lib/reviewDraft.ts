import type { Entry } from './myReview'

export type NoteDraft = { at:number; text:string }
const memory = new Map<string,NoteDraft>()
const key = (e:Entry) => 'ob:draft:' + JSON.stringify([e.owner,e.archive])

// Private, per-tab recovery. Never sent in a broadcast or exported with notes.
// A deleted/reselected file has a different archive even when its bytes match.
export function draftOf(e:Entry): NoteDraft | undefined {
  if (!e.archive) return
  const k = key(e)
  if (memory.has(k)) return memory.get(k)
  try {
    const d = JSON.parse(sessionStorage.getItem(k) ?? 'null')
    if (d && typeof d.text === 'string' && d.text.length <= 280 && Number.isFinite(d.at) && d.at>=0 && d.at<=e.duration) return d
  } catch { /* private mode or malformed cache */ }
}

export function storeDraft(e:Entry, draft?:NoteDraft) {
  if (!e.archive) return
  const k=key(e)
  if (draft?.text) memory.set(k,draft)
  else memory.delete(k)
  try {
    if (draft?.text) sessionStorage.setItem(k,JSON.stringify(draft))
    else sessionStorage.removeItem(k)
  } catch { /* retain the in-memory copy while the tab survives */ }
}
