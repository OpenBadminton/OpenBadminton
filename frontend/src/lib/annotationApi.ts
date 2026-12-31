import type { Session } from './librarySession'

export type Mode = 'gold' | 'review'
export type ManualShot = {id:string; at:number; player:''|'?'|'A1'|'A2'|'B1'|'B2'; kind:string}
export type Answer = {
  format: 'ob-manual-1'; recordingKey:string; position:number; loose?:ManualShot[]
  games: {id:string; points:{id:string;start:number;end:number|null;winner:''|'?'|'A'|'B';shots:ManualShot[]}[]}[]
}
export type ManualState = {revision:number; answer:Answer|null; sealed:Answer|null}
export const annotationLocale = () => /^zh(?:-|$)/i.test(navigator.language) ? 'zh-Hans' : 'en'
export class LibraryError extends Error {
  status: number
  constructor(status:number) { super(String(status)); this.status=status }
}

// Neither filenames nor content identifiers belong in URLs or access logs.
async function exchange(session:Session, signal:AbortSignal, key:string, mode:Mode,
  update?:{revision:number;answer:Answer;seal:boolean;duration:number}):Promise<ManualState> {
  if (!/^[a-f0-9]{64}$/.test(key) || !['gold','review'].includes(mode) ||
    (update && (update.answer.recordingKey !== key || (update.seal && mode !== 'gold')))) throw new LibraryError(400)
  const stop = AbortSignal.any([signal, session.controller.signal, AbortSignal.timeout(20000)])
  stop.throwIfAborted()
  const response = await fetch('/api/account/annotations', {
    method:update ? 'PUT' : 'POST', credentials:'same-origin', cache:'no-store', mode:'same-origin',
    redirect:'error', referrerPolicy:'no-referrer', signal:stop,
    headers:{'Content-Type':'application/json','X-Account':session.user.id},
    body:JSON.stringify({recordingKey:key, mode, ...update}),
  })
  if (response.status !== 200) throw new LibraryError(response.status)
  const data = await response.json()
  stop.throwIfAborted()
  if (!Number.isSafeInteger(data?.revision) || data.revision < 0 || (update && data.revision !== update.revision+1) ||
    (data.revision === 0) !== (data.answer === null) || (mode !== 'gold' && data.sealed !== null) ||
    [data.answer,data.sealed].some(a=>a !== null && (a?.format !== 'ob-manual-1' || a.recordingKey !== key || !Array.isArray(a.games)))) {
    throw new Error('Unconfirmed annotation state')
  }
  return data
}
export function loadManual(session:Session, signal:AbortSignal, key:string, mode:Mode) {
  return exchange(session,signal,key,mode)
}
export function saveManual(session:Session, signal:AbortSignal, key:string, mode:Mode, revision:number, answer:Answer, seal:boolean, duration:number) {
  return exchange(session,signal,key,mode,{revision,answer,seal,duration})
}
