import type { Change, Entry, Point } from './myReview'

export type Setup = NonNullable<Entry['service']>
export const initialService: Setup = { doubles: true, first: 'A', server: 1, receiver: 1 }
export const shotKey = (time: number) => time.toFixed(3)
export const shotTimes = (clip: Point) => (clip.shots ?? []).filter(t => t >= clip.start && t <= clip.end)

function cut(clip: Point, start: number, end: number, includeEnd: boolean): Point {
  const shots = (clip.shots ?? []).filter(t => t >= start && (includeEnd ? t <= end : t < end))
  const shotLabels = Object.fromEntries(shots.map(shotKey).filter(k => clip.shotLabels?.[k]).map(k => [k, clip.shotLabels![k]]))
  return { ...clip, start, end, shots, shotLabels, manualShots:clip.manualShots?.filter(t=>shots.includes(t)), peak: Math.max(start, Math.min(clip.peak, end)) }
}

// A change is atomic. Never copy a decision onto both halves or onto the next clip.
export function split(clip: Point, at: number, newId: string): Change {
  if (!(at >= clip.start + .1 && at <= clip.end - .1)) throw new RangeError('Outside clip')
  return {
    point: { ...cut(clip, clip.start, at, false), winner: undefined },
    extra: { ...cut(clip, at, clip.end, true), id: newId, winner: undefined, switchEnds: false },
  }
}

export function merge(first: Point, second: Point): Change {
  const a = cut(first, first.start, first.end, true), b = cut(second, second.start, second.end, true)
  return { hide: b.id, point: { ...a, end: b.end, winner: undefined,
    peak: (b.intensity ?? 0) > (a.intensity ?? 0) ? b.peak : a.peak,
    intensity: Math.max(a.intensity ?? 0, b.intensity ?? 0),
    shots: [...new Set([...shotTimes(a), ...shotTimes(b)])].sort((x,y) => x-y),
    manualShots: [...new Set([...(a.manualShots ?? []), ...(b.manualShots ?? [])])],
    shotLabels: { ...a.shotLabels, ...b.shotLabels },
  } }
}

export function moveShot(clip: Point, from: number | undefined, to: number | undefined): Point {
  const manualShots = (clip.manualShots ?? []).filter(t => t !== from)
  const shots = (clip.shots ?? []).filter(t => t !== from)
  const labels = { ...clip.shotLabels }
  if (to !== undefined) {
    if (!(to >= clip.start && to < clip.end) || manualShots.some(t => Math.abs(t - to) < .05)) throw new RangeError('Invalid time')
    if (!shots.includes(to)) shots.push(to)
    manualShots.push(to)
    if (from !== undefined && labels[shotKey(from)]) labels[shotKey(to)] = labels[shotKey(from)]
  }
  if (from !== undefined && (to === undefined || shotKey(from) !== shotKey(to))) delete labels[shotKey(from)]
  return { ...clip, shots: shots.sort((x,y) => x-y), manualShots, shotLabels: labels }
}

// A and B are team identities, never the side of the camera. Assume one game
// from 0:0. As in the local review, only a serving pair that scores swaps courts.
export function serveAt(list: Point[], index: number, setup: Setup) {
  const other = (s: 'A'|'B') => s === 'A' ? 'B' : 'A'
  const score = { A: 0, B: 0 }
  let side = setup.first
  const right = { A: 1, B: 1 }
  right[side] = setup.server
  right[other(side)] = setup.receiver
  for (let i=0; i<index; i++) {
    const winner = list[i]?.winner
    if (!winner) return null
    if (winner === side && setup.doubles) right[side] = 3-right[side]
    side = winner
    score[side]++
  }
  const left = Boolean(score[side] % 2)
  const player = (s: 'A'|'B') => setup.doubles ? s + (left ? 3-right[s] : right[s]) : s
  return { score, left, server: player(side), receiver: player(other(side)) }
}
