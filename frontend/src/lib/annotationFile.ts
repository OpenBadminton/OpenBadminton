import type { Entry, Marker } from './myReview'

// The archive belongs to the receiving account. Neither its identifier nor
// private notes, player names, titles or local file paths are exchange fields.
export function exportMarkers(e:Entry) {
  return JSON.stringify({ format:'ob-annotations-1', recording:e.key, timebase:'seconds',
    markers:(e.markers ?? []).map(({id,at,kind}) => ({id,at,kind})) })
}

export function importMarkers(e:Entry, text:string) {
  const data=JSON.parse(text)
  if (data?.format!=='ob-annotations-1' || data.recording!==e.key || data.timebase!=='seconds' ||
      !Array.isArray(data.markers) || data.markers.length>5000) throw Error('invalid')
  const merged=new Map((e.markers ?? []).map(m=>[m.id,m]))
  const removed=new Set(e.removedMarkers)
  let conflicts=0, added=0
  for(const m of data.markers) {
    if (m?.kind!=='bookmark' || typeof m.id!=='string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(m.id) ||
        !Number.isFinite(m.at) || m.at<0 || m.at>=e.duration) throw Error('invalid')
    const previous=merged.get(m.id)
    if (removed.has(m.id) || previous && previous.at!==m.at) { conflicts++; continue }
    if (previous) continue
    const marker:Marker={id:m.id,kind:'bookmark',at:m.at,source:'imported'}
    merged.set(m.id,marker);added++
  }
  return {markers:[...merged.values()],added,conflicts}
}
