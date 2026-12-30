import test from 'node:test'
import assert from 'node:assert/strict'
import { analyze, drawOverlay } from '../src/lib/localVision.ts'
import { candidates } from '../src/lib/visionMotion.ts'

// Use synthetic, timestamp-dependent pixels without a browser, media or network.
function setup(t, pixels, options = {}) {
  const updates = [], seeks = []
  const ac = new AbortController()
  const video = new EventTarget()
  let time = 0, released = false
  Object.assign(video, {
    duration: options.duration ?? 24, videoWidth: 224, videoHeight: 126, readyState: 2,
    removeAttribute() {}, load() { released = true },
  })
  Object.defineProperties(video, {
    src: { set() { queueMicrotask(() => video.dispatchEvent(new Event('loadedmetadata'))) } },
    currentTime: {
      get: () => time,
      set(at) {
        time = at
        seeks.push(time)
        if (options.abortAt <= time) queueMicrotask(() => ac.abort())
        else queueMicrotask(() => video.dispatchEvent(new Event(options.failAt <= time ? 'error' : 'seeked')))
      },
    },
  })
  const ctx = {
    drawImage() {},
    getImageData(x, y, w, h) {
      const data = new Uint8ClampedArray(w * h * 4)
      const frame = Math.round(time * 5)
      pixels(data, frame, w, h)
      return { data }
    },
  }
  const previous = globalThis.document
  globalThis.document = { createElement: tag => tag === 'video' ? video : { getContext: () => ctx } }
  t.after(() => {
    if (previous === undefined) delete globalThis.document
    else globalThis.document = previous
  })
  return {
    run: range => analyze('blob:synthetic', ac.signal, s => updates.push(s), range),
    updates, seeks, ac, released: () => released,
  }
}

function rectangle(data, w, x, y, width, height, value) {
  for (let i = 0; i < height; i++) {
    const start = ((y + i) * w + x) * 4
    data.fill(value, start, start + width * 4)
  }
}

function play(data, frame, w) {
  data.fill(18)
  if ((frame >= 30 && frame < 50) || (frame >= 70 && frame < 90)) {
    const k = frame % 10
    // Mostly small steps with a sharp excursion at k=5. No bright dots.
    const x = 76 + [0, 4, 8, 12, 16, 0, 4, 8, 12, 8][k]
    rectangle(data, w, x, 65, 8, 18, 63)
  }
}

test('dark stationary camera, exposure changes and isolated highlights do not become play or shuttle paths', async t => {
  const scan = setup(t, (data, frame, w) => {
    const level = frame % 2 ? 10 : 34
    data.fill(level)
    rectangle(data, w, 98, 32, 16, 35, level + 24)
    rectangle(data, w, 40 + frame % 12 * 10, 25, 2, 2, 240)
  })
  await scan.run()
  const final = scan.updates.at(-1)
  assert.equal(final.done, true)
  assert.equal(final.through, 24)
  assert.deepEqual(final.rallies, [])
  assert.deepEqual(final.available, [])
  assert.ok(scan.released())
})

test('real pixel bursts produce bounded, separated clips and localized absolute cues before scan completes', async t => {
  const scan = setup(t, play)
  await scan.run({ start: 5, end: 21 })
  assert.ok(scan.seeks.every(at => at >= 5 && at < 21))
  const final = scan.updates.at(-1)
  assert.equal(final.through, 21)
  assert.equal(final.done, true)
  assert.equal(final.rallies.length, 2)
  assert.ok(scan.updates.some(s => !s.done && s.rallies.length === 1 && s.through < 14))
  assert.ok(final.rallies[0].end < final.rallies[1].start)
  for (const [i, rally] of final.rallies.entries()) {
    assert.ok(5 <= rally.start && rally.start <= rally.peak && rally.peak <= rally.end && rally.end <= 21)
    assert.ok(rally.shots.every((at, j) => at >= rally.start && at <= rally.end && (!j || at - rally.shots[j - 1] >= 0.48)))
    for (const spike of [6.9, 8.9]) assert.ok(rally.shots.some(at => Math.abs(at - spike - i * 8) < 0.01))
  }
  assert.ok(final.available.includes('boxes'))
  assert.ok(!final.available.includes('shuttle'))
  let rectangles = 0
  const ctx = { clearRect() {}, save() {}, scale() {}, strokeRect() { rectangles++ }, restore() {} }
  const draw = at => drawOverlay({ getContext: () => ctx, width: 224, height: 126 }, at, ['boxes'])
  draw(2)
  draw(22)
  assert.equal(rectangles, 0)
  draw(7)
  assert.ok(rectangles > 0)
})

test('global scene changes and low-light grain do not turn into rallies', async t => {
  let seed = 12
  const scan = setup(t, (data, frame, w) => {
    for (let i = 0; i < data.length; i += 4) {
      seed = (seed * 16807) % 2147483647
      const v = seed % 23 + (frame > 50 && (i / 4 + frame * 3) % w % 12 < 6 ? 100 : 0)
      data[i] = data[i + 1] = data[i + 2] = v
    }
  })
  await scan.run()
  assert.deepEqual(scan.updates.at(-1).rallies, [])
})

test('a seek failure rejects; it never publishes completion', async t => {
  const scan = setup(t, play, { failAt: 13 })
  await assert.rejects(scan.run(), /decode/)
  assert.ok(scan.updates.some(s => s.rallies.length === 1))
  assert.ok(scan.updates.every(s => !s.done))
  assert.ok(scan.released())
})

test('abort during a pending seek stops sampling and releases the decoder', async t => {
  const scan = setup(t, play, { abortAt: 1 })
  await assert.rejects(scan.run(), { name: 'AbortError' })
  assert.equal(scan.seeks.at(-1), 1)
  assert.ok(scan.updates.every(s => !s.done))
  assert.ok(scan.released())
})

test('reject invalid intervals and remote inputs, clamp valid intervals to duration', async t => {
  const scan = setup(t, play)
  await assert.rejects(analyze('https://example.invalid/', scan.ac.signal, () => {}), /local video blob/)
  await assert.rejects(scan.run({ start: 25, end: 31 }), /range/)
  assert.equal(scan.updates.length, 0)
  await scan.run({ start: 22, end: 28 })
  assert.equal(scan.updates.at(-1).through, 24)
  assert.ok(scan.seeks.every(at => at >= 22 && at < 24))
})

test('steady motion has no synthetic shot cadence and a cut resets the segment', () => {
  const stream = candidates(1 / 3, 0)
  for (let i = 0; i < 90; i++) {
    const t = i / 3
    stream.feed(t, i === 45 ? null : { t, area: 0.01, longer: 0.012, burst: 0.008 })
  }
  stream.close(30)
  assert.equal(stream.finished.length, 2)
  assert.equal(stream.finished[0].end, 15)
  assert.equal(stream.finished[1].start, 15)
  assert.ok(stream.finished.every(r => !r.shots.length))
})

test('long scans reach the tail and publish a final moving segment', async t => {
  const scan = setup(t, (data, frame, w) => {
    if (frame >= 975) play(data, 30 + frame % 10, w)
  }, { duration: 200 })
  await scan.run()
  const final = scan.updates.at(-1)
  assert.equal(scan.seeks.length, 599)
  assert.equal(final.through, 200)
  assert.equal(final.rallies.length, 1)
  assert.equal(final.rallies[0].end, 200)
  assert.ok(final.rallies[0].shots.length > 0)
})
