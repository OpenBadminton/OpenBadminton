// Local, stationary-camera estimates. No models, audio, uploads or decoded frame archive.
export type Rally = { id: string; start: number; end: number; peak: number; intensity?: number }
export type Layer = 'court' | 'boxes' | 'mask' | 'pose' | 'shuttle'
export type Scan = { through: number; rallies: Rally[]; available: Layer[]; done: boolean }

type Point = [number, number]
type Rect = [number, number, number, number]
type Frame = { court: Rect[]; boxes: Rect[]; mask?: Uint16Array; trail?: Point[] }
type Film = { frames: Frame[]; w: number; h: number; dt: number; duration: number }
let current: Film | undefined

// Peak is a timestamp. Intensity measures sustained changed area, not confidence.
function candidates(dt: number) {
  const finished: Rally[] = []
  const history: number[] = []
  const recent: { area: number; long: number }[] = []
  let live: Rally | undefined
  let last = 0, support = 0, stableSince = 0
  let settling = false
  function snapshot(t: number) {
    return live && support >= 0.95 && last - live.start >= 1
      ? { ...live, end: Math.min(t, last + 1.5) } : undefined
  }
  function close(t: number) {
    const rally = snapshot(t)
    if (rally) finished.push(rally)
    live = undefined
    support = 0
  }
  return {
    feed(t: number, area: number | null, longer: number) {
      if (area === null) {
        close(t)
        recent.length = 0
        settling = t > 0
        stableSince = t
        return
      }
      history.push(area)
      if (history.length > 45 / dt) history.shift()
      recent.push({ area, long: longer })
      if (recent.length > Math.max(2, Math.round(1 / dt))) recent.shift()
      if (recent.length < 2) return
      const baseline = [...history].sort((a, b) => a - b)[Math.floor(history.length * 0.2)]
      const amount = recent.reduce((n, r) => n + r.area, 0) / recent.length
      const pace = amount / Math.max(0.0001, recent.reduce((n, r) => n + r.long, 0) / recent.length)
      // After a large camera shift require a settled interval before treating
      // movement as play. Typical non-play movement sets the local noise floor.
      if (amount < Math.min(0.04, baseline * 1.05) || amount < 0.0007 || t - stableSince > 8) settling = false
      const quiet = amount < 0.0007 || amount < baseline || pace < 0.59
      const active = !quiet && (pace > 0.74 || (pace > 0.66 && amount > baseline * 1.8) || baseline < amount * 0.2)
      if (live && t - last > (amount < 0.0007 ? 1.6 : 3.5)) close(t)
      if (settling || t - stableSince < 1 || !active) return
      live ??= { id: `r${finished.length + 1}`, start: Math.max(finished.at(-1)?.end ?? 0, t - (baseline < 0.0007 ? 1 : 2.3)), end: t, peak: t }
      if (amount > (live.intensity ?? 0)) { live.peak = t; live.intensity = amount }
      last = t
      support += dt
    },
    at(t: number, done: boolean) {
      const active = done ? snapshot(t) : undefined
      return active ? [...finished, active] : [...finished]
    },
  }
}

// Sweep narrow bright ridges, keeping only long, well-supported runs. Require
// both cross-court markings and a transverse line, not an inferred court template.
function markings(gray: Uint8Array, w: number, h: number): Rect[] {
  function lines(horizontal: boolean) {
    const length = horizontal ? w : h, width = horizontal ? h : w
    const hits: { line: Rect; score: number; middle: number }[] = []
    const ridge = new Uint8Array(gray.length)
    const offset = horizontal ? w * 4 : 4
    for (let y = Math.ceil(h * 0.4); y < h - 4; y++) {
      for (let x = 4; x < w - 4; x++) {
        const i = y * w + x
        if (gray[i] > 120 && gray[i] - Math.max(gray[i - offset], gray[i + offset]) > 21) ridge[i] = 1
      }
    }
    const range = horizontal ? 0.6 : 1.2
    for (let slope = -range; slope <= range; slope += 4 / length) {
      for (let middle = 0; middle < width; middle++) {
        let count = 0, start = 0, end = -10
        const at = (j: number) => Math.round(middle + slope * (j - length / 2))
        for (let j = 0; j < length; j++) {
          const k = at(j)
          if (k < 2 || k >= width - 2 || (horizontal ? k : j) < h * 0.4) continue
          const i = horizontal ? k * w + j : j * w + k
          const d = horizontal ? w : 1
          if (!ridge[i] && !ridge[i - d] && !ridge[i + d]) continue
          if (j - end > 6) { count = 0; start = j }
          end = j
          count++
          if (end - start < length * 0.23 || count < 0.78 * (end - start)) continue
          const line: Rect = horizontal ? [start, at(start), end, k] : [at(start), start, k, end]
          const hit = hits.find(item => Math.abs(item.middle - middle) < 6)
          if (!hit) hits.push({ line, score: count, middle })
          else if (count > hit.score) Object.assign(hit, { line, score: count, middle })
        }
      }
    }
    const kept: Rect[] = []
    for (const { line } of hits.sort((a, b) => b.score - a.score)) {
      // Suppress shorter votes that trace the same stripe at a nearby angle.
      const duplicate = kept.some(([x, y, u, v]) => {
        const distance = (a: number, b: number) =>
          Math.abs((a - x) * (v - y) - (b - y) * (u - x)) / Math.hypot(v - y, u - x)
        return distance(line[0], line[1]) < 6 && distance(line[2], line[3]) < 6
      })
      if (!duplicate) kept.push(line)
      if (kept.length === 8) break
    }
    return kept
  }
  const across = lines(true)
  if (!across.length) return []
  const sides = lines(false)
  return sides.length && across.length + sides.length >= 3 ? [...across, ...sides] : []
}

// Connected components of 2x2 foreground cells. Store runs, not screenshots.
function people(cells: Uint8Array, w: number, h: number) {
  const queue = new Uint16Array(cells.length)
  const boxes: Rect[] = []
  const runs: number[] = []
  for (let i = 0; i < cells.length; i++) {
    if (!cells[i]) continue
    let left = w, right = 0, top = h, bottom = 0
    queue[0] = i
    cells[i] = 0
    let n = 1
    for (let j = 0; j < n; j++) {
      const p = queue[j], x = p % w, y = Math.floor(p / w)
      left = Math.min(left, x); right = Math.max(right, x)
      top = Math.min(top, y); bottom = Math.max(bottom, y)
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const q = p + dy * w + dx
          if (x + dx >= 0 && x + dx < w && cells[q]) {
            cells[q] = 0
            queue[n++] = q
          }
        }
      }
    }
    const width = right - left + 1, height = bottom - top + 1
    if (n < 8 || n > w * h * 0.08 || height < h * 0.07 || height > h * 0.65 ||
        width < height * 0.14 || width > height * 1.25 || n < width * height * 0.2 || bottom < h * 0.28) continue
    boxes.push([left * 2, top * 2, width * 2, height * 2])
    const pixels = queue.subarray(0, n).sort()
    for (let j = 0; j < n; j++) {
      const start = pixels[j]
      while (pixels[j + 1] === pixels[j] + 1 && pixels[j + 1] % w !== 0) j++
      runs.push(start, pixels[j] - start + 1)
    }
  }
  if (boxes.length > 6) return { boxes: [] }
  return { boxes, mask: runs.length && runs.length <= 512 ? new Uint16Array(runs) : undefined }
}

// Only show an unambiguous flight segment through three isolated moving highlights.
function flight(a: Point[], b: Point[], c: Point[], size: number) {
  let result: Point[] | undefined
  for (const p of a) for (const q of b) for (const r of c) {
    const dx = q[0] - p[0], dy = q[1] - p[1]
    const speed = Math.hypot(dx, dy)
    if (speed < size * 0.025 || speed > size * 0.38) continue
    if (Math.hypot(r[0] - q[0] - dx, r[1] - q[1] - dy) > speed * 0.42) continue
    if (result) return undefined
    result = [p, q, r]
  }
  return result
}

function detector(w: number, h: number, dt: number) {
  const history: Uint8Array[] = []
  let court: Rect[] = [], nextCourt = 0
  let first: Point[] = [], second: Point[] = []
  const rallies = candidates(dt)
  const available = new Set<Layer>()
  function sample(data: Uint8ClampedArray, t: number): Frame {
    const gray = new Uint8Array(w * h)
    for (let i = 0; i < gray.length; i++) {
      const j = i * 4
      gray[i] = (data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29) >> 8
    }
    const prev = history.at(-1), older = history.at(-3), oldest = history[0]
    const cells = new Uint8Array(w * h / 4)
    const dots: Point[] = []
    let count = 0, changed = 0, longer = 0, floor = 0
    if (prev) {
      for (let y = Math.ceil(h * 0.1); y < h * 0.94; y++) {
        for (let x = Math.ceil(w * 0.08); x < w * 0.92; x++) {
          const i = y * w + x, v = gray[i]
          count++
          const moving = Math.abs(v - prev[i]) > 22
          if (moving) { changed++; if (y > h * 0.84) floor++ }
          if (older && Math.abs(v - older[i]) > 22) longer++
          if (older && Number(moving) + Number(Math.abs(v - older[i]) > 25) + Number(Math.abs(v - oldest[i]) > 25) >= 2) {
            cells[(y >> 1) * (w / 2) + (x >> 1)]++
          }
          if (dt > 0.25 || dots.length > 8 || v < 180 || v - prev[i] < 55 || x < 5 || y < 5 || x + 5 >= w || y + 5 >= h) continue
          if (v <= gray[i - 1] || v < gray[i + 1] || v <= gray[i - w] || v < gray[i + w]) continue
          const ring = [4, -4, 4 * w, -4 * w, 3 * w + 3, 3 * w - 3, -3 * w + 3, -3 * w - 3]
          if (ring.every(d => v - gray[i + d] > 48 && Math.abs(gray[i + d] - prev[i + d]) < 25)) dots.push([x, y])
        }
      }
    }
    const cut = !prev || changed > count * 0.14 || floor > count * 0.018
    if (cut) { history.length = 0; first = second = []; court = []; nextCourt = t }
    if (t >= nextCourt && (!cut || !prev)) { court = markings(gray, w, h); nextCourt = t + 3 }
    history.push(gray)
    if (history.length > 6) history.shift()
    // A lunge near the lens can invalidate masks without ending the rally.
    rallies.feed(t, !prev || changed > count * 0.22 ? null : changed / count, older ? longer / count : changed / count * 1.5)
    for (let i = 0; i < cells.length; i++) cells[i] = cells[i] >= 2 ? 1 : 0
    const frame: Frame = cut ? { court, boxes: [] } : { court, ...people(cells, w / 2, h / 2) }
    const points = cut || dots.length > 8 ? [] : dots.filter(([x, y]) => !frame.boxes.some(([l, top, width, height]) =>
      x >= l - 6 && x <= l + width + 6 && y >= top - 6 && y <= top + height + 6))
    frame.trail = flight(first, second, points, Math.max(w, h))
    first = second; second = points
    if (court.length) available.add('court')
    if (frame.boxes.length) available.add('boxes')
    if (frame.mask) available.add('mask')
    if (frame.trail) available.add('shuttle')
    return frame
  }
  return { sample, available, rallies }
}

function waitFor(video: HTMLVideoElement, event: string, signal: AbortSignal, start: () => void) {
  return new Promise<void>((resolve, reject) => {
    const finish = (error?: unknown) => {
      clearTimeout(timer)
      video.removeEventListener(event, ready)
      video.removeEventListener('error', failed)
      signal.removeEventListener('abort', abort)
      if (error) reject(error)
      else resolve()
    }
    const ready = () => finish()
    const failed = () => finish(new Error('Unable to decode local video'))
    const abort = () => finish(signal.reason ?? new DOMException('Aborted', 'AbortError'))
    const timer = setTimeout(failed, 15000)
    video.addEventListener(event, ready)
    video.addEventListener('error', failed)
    signal.addEventListener('abort', abort)
    if (signal.aborted) abort()
    else try { start() } catch (error) { finish(error) }
  })
}

export async function analyze(url: string, signal: AbortSignal, onProgress: (s: Scan) => void): Promise<void> {
  current = undefined
  if (!url.startsWith('blob:')) throw new Error('Expected a local video blob')
  const video = document.createElement('video')
  video.muted = video.playsInline = true
  video.preload = 'auto'
  try {
    await waitFor(video, 'loadedmetadata', signal, () => { video.src = url })
    signal.throwIfAborted()
    const { duration, videoWidth, videoHeight } = video
    if (!Number.isFinite(duration) || duration <= 0 || !videoWidth || !videoHeight) throw new Error('Invalid video metadata')
    const scale = 320 / Math.max(videoWidth, videoHeight)
    const w = Math.max(16, 2 * Math.round(videoWidth * scale / 2))
    const h = Math.max(16, 2 * Math.round(videoHeight * scale / 2))
    const canvas = document.createElement('canvas')
    canvas.width = w; canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('Canvas is unavailable')
    // Limit retained sparse overlays to 18k observations, <= 1 KiB mask each.
    const dt = Math.max(duration <= 300 ? 0.2 : 1 / 3, duration / 18000)
    const film: Film = { frames: [], w, h, dt, duration }
    current = film
    const { sample, rallies, available } = detector(w, h, dt)
    let next = 0
    for (let i = 0; i * dt < duration; i++) {
      const t = i * dt
      await waitFor(video, 'seeked', signal, () => { video.currentTime = t })
      signal.throwIfAborted()
      if (current !== film) return
      ctx.drawImage(video, 0, 0, w, h)
      film.frames.push(sample(ctx.getImageData(0, 0, w, h).data, t))
      const done = (i + 1) * dt >= duration
      if (t >= next || done) {
        const through = done ? duration : t
        onProgress({ through, rallies: rallies.at(through, done), available: [...available], done })
        next = t + 0.5
      }
    }
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}

export function drawOverlay(canvas: HTMLCanvasElement, time: number, layers: Layer[]): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  if (!current || time < 0 || time > current.duration || !layers.length) return
  const { frames, w, h, dt, duration } = current
  const frame = frames[Math.min(Math.round(time / dt), Math.ceil(duration / dt) - 1)]
  if (!frame) return
  ctx.save()
  ctx.scale(canvas.width / w, canvas.height / h)
  ctx.lineWidth = 1
  if (layers.includes('court')) {
    ctx.strokeStyle = '#81faff'
    for (const [x, y, x2, y2] of frame.court) {
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke()
    }
  }
  if (layers.includes('mask') && frame.mask) {
    ctx.fillStyle = 'rgba(56,241,177,0.42)'
    for (let j = 0; j < frame.mask.length; j += 2) {
      const p = frame.mask[j]
      ctx.fillRect((p % (w / 2)) * 2, Math.floor(p / (w / 2)) * 2, frame.mask[j + 1] * 2, 2)
    }
  }
  if (layers.includes('boxes')) {
    ctx.strokeStyle = '#47ffb6'
    for (const box of frame.boxes) ctx.strokeRect(...box)
  }
  if (layers.includes('shuttle') && frame.trail) {
    ctx.strokeStyle = '#ffeb4c'
    ctx.beginPath(); ctx.moveTo(...frame.trail[0]); ctx.lineTo(...frame.trail[1]); ctx.lineTo(...frame.trail[2]); ctx.stroke()
    ctx.beginPath(); ctx.arc(...frame.trail[2], 3, 0, 2 * Math.PI); ctx.stroke()
  }
  ctx.restore()
}
