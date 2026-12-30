// Local, stationary-camera estimates. No models, audio, uploads or decoded frame archive.
import { candidates, difference, type Rally } from './visionMotion.ts'
export type { Rally } from './visionMotion.ts'
export type Layer = 'court' | 'boxes' | 'mask' | 'pose' | 'shuttle'
export type Scan = { through: number; rallies: Rally[]; available: Layer[]; done: boolean }
export type ScanRange = { start: number; end: number }

type Rect = [number, number, number, number]
type Frame = { court: Rect[]; boxes: Rect[]; mask?: Uint16Array }
type Film = ScanRange & { frames: Frame[]; w: number; h: number; dt: number }
let current: Film | undefined
let generation = 0

// Sweep narrow bright ridges, keeping only long, well-supported runs. Require
// both cross-court markings and a transverse line, not an inferred court template.
function markings(gray: Uint8Array, w: number, h: number): Rect[] {
  function lines(horizontal: boolean) {
    const length = horizontal ? w : h, width = horizontal ? h : w
    const hits: { line: Rect; score: number; middle: number }[] = []
    const ridge = new Uint8Array(gray.length)
    const offset = horizontal ? w * 4 : 4
    const points: number[] = []
    for (let y = Math.ceil(h * 0.4); y < h - 4; y++) {
      for (let x = 4; x < w - 4; x++) {
        const i = y * w + x
        if (gray[i] > 120 && gray[i] - Math.max(gray[i - offset], gray[i + offset]) > 21) {
          ridge[i] = 1
          points.push(i)
        }
      }
    }
    // Vote only from actual ridges, then verify contiguous support. A dark
    // frame needs no sweep, and dense textures aren't reliable court evidence.
    if (points.length < length * 0.18 || points.length > gray.length * 0.12) return []
    const votes = new Uint16Array(width)
    const range = horizontal ? 0.6 : 1.2
    for (let slope = -range; slope <= range; slope += 4 / length) {
      votes.fill(0)
      for (const i of points) {
        const x = i % w, y = Math.floor(i / w)
        const m = Math.round((horizontal ? y : x) - slope * ((horizontal ? x : y) - length / 2))
        if (m >= 0 && m < width) votes[m]++
      }
      for (let middle = 1; middle < width - 1; middle++) {
        if (votes[middle - 1] + votes[middle] + votes[middle + 1] < length * 0.17) continue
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
  return { boxes, mask: runs.length && runs.length <= 256 ? new Uint16Array(runs) : undefined }
}

// At scan rates, three moving highlights cannot establish identity or flight.
// Do not enable shuttle/pose layers or infer speed from uncalibrated motion.
function detector(w: number, h: number, dt: number, start: number) {
  const history: Uint8Array[] = []
  let court: Rect[] = [], nextCourt = start
  const rallies = candidates(dt, start)
  const available = new Set<Layer>()
  const cells = new Uint8Array(w * h / 4)
  const tiles = new Uint16Array(16)
  const x0 = Math.ceil(w * 0.04) * 2, y0 = Math.ceil(h * 0.05) * 2
  const x1 = w - x0, y1 = h - Math.ceil(h * 0.03) * 2
  const size = (x1 - x0) * (y1 - y0)
  const left = Math.ceil(w * .08), right = Math.ceil(w * .92)
  const top = Math.ceil(h * .1), bottom = Math.ceil(h * .94)
  const field = (right-left)*(bottom-top)
  function sample(data: Uint8ClampedArray, t: number): Frame {
    const gray = new Uint8Array(w * h)
    for (let i = 0; i < gray.length; i++) {
      const j = i * 4
      gray[i] = (data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29) >> 8
    }
    const prev = history.at(-1), older = history[0]
    let changed = 0, strong = 0, longer = 0
    tiles.fill(0)
    cells.fill(0)
    if (prev) {
      const a = difference(gray, prev), b = difference(gray, older)
      // Keep the same field of view at the edges for portrait and landscape.
      // Ignore tiny exposure shifts when computing the strong-motion ratio.
      const offsetA = Math.abs(a.offset) > 3 ? a.offset : 0
      const offsetB = Math.abs(b.offset) > 3 ? b.offset : 0
      const limitA = Math.max(22, a.threshold), limitB = Math.max(22, b.threshold)
      for (let y=top; y<bottom; y++) {
        for (let i=y*w+left; i<y*w+right; i++) {
          if (Math.abs(gray[i]-prev[i]-offsetA)>limitA) strong++
          if (Math.abs(gray[i]-older[i]-offsetB)>limitB) longer++
        }
      }
      // Require at least two changed pixels per cell. Compare motion at
      // short/long lags, and only mask foreground supported by both.
      for (let y = y0; y < y1; y += 2) {
        const row = Math.floor((y - y0) * 4 / (y1 - y0)) * 4
        for (let x = x0; x < x1; x += 2) {
          let near = 0, both = 0
          const i = y * w + x
          for (let k = 0; k < 4; k++) {
            const p = i + (k & 1) + (k >> 1) * w
            const short = Math.abs(gray[p] - prev[p] - a.offset) > a.threshold
            const long = Math.abs(gray[p] - older[p] - b.offset) > b.threshold
            if (short) near++
            if (short && long) both++
          }
          if (near >= 2) {
            changed += near
            tiles[row + Math.floor((x - x0) * 4 / (x1 - x0))] += near
          }
          if (both >= 2 && history.length >= 3) cells[(y * w >> 2) + (x >> 1)] = 1
        }
      }
    }
    // Diffuse activity across the field is more likely a shake, pan or cut.
    const diffuse = tiles.filter(n => n > size / 16 * 0.025).length >= 13
    // A nearby lunge can fill the foreground. Only break the timeline for
    // strong, widespread change; keep the stricter mask for drawing boxes.
    const cut = !prev || strong > field * 0.22 || diffuse
    if (cut) {
      history.length = 0
      court = []
      rallies.feed(t, null)
    } else {
      const area = strong / field
      const burst = (Math.max(...tiles) + changed * 0.35) / size
      rallies.feed(t, { t, area, longer: history.length < 3 ? area * 1.5 : longer / field, burst })
    }
    if (t >= nextCourt && (!cut || !prev)) {
      court = markings(gray, w, h)
      nextCourt = t + (court.length ? 20 : 8)
    }
    history.push(gray)
    if (history.length > 3) history.shift()
    const frame: Frame = cut || !changed ? { court, boxes: [] } : { court, ...people(cells, w / 2, h / 2) }
    if (court.length) available.add('court')
    if (frame.boxes.length) available.add('boxes')
    if (frame.mask) available.add('mask')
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

// Scan a local blob or an optional interval. Progress, rallies, overlays and
// shot cues always use the original absolute timeline. Only closed clips are
// published, so edits made while the rest of the video scans remain stable.
export async function analyze(
  url: string, signal: AbortSignal, onProgress: (s: Scan) => void, range?: ScanRange,
): Promise<void> {
  signal.throwIfAborted()
  if (!url.startsWith('blob:')) throw new Error('Expected a local video blob')
  const run = ++generation
  current = undefined
  const video = document.createElement('video')
  video.muted = video.playsInline = true
  video.preload = 'auto'
  const check = () => {
    signal.throwIfAborted()
    if (run !== generation) throw new DOMException('Scan superseded', 'AbortError')
  }
  try {
    await waitFor(video, 'loadedmetadata', signal, () => { video.src = url })
    check()
    const { duration, videoWidth, videoHeight } = video
    if (!Number.isFinite(duration) || duration <= 0 || !videoWidth || !videoHeight) throw new Error('Invalid video metadata')
    const start = range ? Math.max(0, range.start) : 0
    const end = range ? Math.min(duration, range.end) : duration
    if (!(end > start)) throw new Error('Empty scan range')
    const scale = 320 / Math.max(videoWidth, videoHeight)
    const w = Math.max(16, 2 * Math.round(videoWidth * scale / 2))
    const h = Math.max(16, 2 * Math.round(videoHeight * scale / 2))
    const canvas = document.createElement('canvas')
    canvas.width = w; canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('Canvas is unavailable')
    // One asynchronous seek at a time yields to input/abort between samples.
    // At most 24k sparse observations (512 B mask each) and three reference frames.
    const span = end - start
    const rate = span <= 180 ? 5 : 3
    const count = Math.min(24000, Math.ceil(span * rate))
    const dt = Math.max(1 / rate, span / count)
    const film: Film = { frames: [], w, h, dt, start, end }
    current = film
    const { sample, rallies, available } = detector(w, h, dt, start)
    let next = 0, published = 0
    for (let i = 0; i < count; i++) {
      const t = start + i * dt
      if (t !== video.currentTime || video.readyState < 2) {
        await waitFor(video, 'seeked', signal, () => { video.currentTime = t })
      }
      check()
      if (video.error || video.readyState < 2 || Math.abs(video.currentTime - t) > 0.12) {
        throw new Error('Unable to read the requested frame')
      }
      ctx.drawImage(video, 0, 0, w, h)
      film.frames.push(sample(ctx.getImageData(0, 0, w, h).data, t))
      const done = i === count - 1
      if (done) rallies.close(end)
      const now = performance.now()
      if (done || now >= next || published !== rallies.finished.length) {
        onProgress({ through: done ? end : t, rallies: [...rallies.finished], available: [...available], done })
        published = rallies.finished.length
        next = now + 150
      }
    }
  } catch (error) {
    if (run === generation) current = undefined
    throw error
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}

export function drawOverlay(canvas: HTMLCanvasElement, time: number, layers: Layer[]): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  if (!current || time < current.start || time > current.end || !layers.length) return
  const { frames, w, h, dt, start } = current
  const index = Math.round((time - start) / dt)
  const frame = frames[index]
  if (!frame || Math.abs(time - start - index * dt) > 0.2) return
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
  ctx.restore()
}
