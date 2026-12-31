// Non-fragmented ISO BMFF / QuickTime. Only box headers and timing metadata
// are read; a large mdat is skipped in a single seek, regardless of codec.
const maxBoxes = 1024
const maxFrames = 1_000_000
const maxEdits = 1024

type Box = { type: string; start: number; end: number }

function check(condition: unknown): asserts condition {
  if (!condition) throw Error('Invalid, unsupported or oversized movie timing metadata')
}

function child(boxes: Box[], type: string) {
  const matches = boxes.filter(box => box.type === type)
  check(matches.length === 1)
  return matches[0]
}

function fourCC(data: DataView, offset: number) {
  return String.fromCharCode(...new Uint8Array(data.buffer, offset, 4))
}

async function parse(file: File, signal: AbortSignal) {
  check(Number.isSafeInteger(file.size) && file.size >= 8)
  let remaining = maxBoxes

  async function read(box: Box, length: number, offset = 0) {
    signal.throwIfAborted()
    check(length <= box.end - box.start - offset)
    const start = box.start + offset
    const data = await file.slice(start, start + length).arrayBuffer()
    signal.throwIfAborted()
    check(data.byteLength === length)
    return new DataView(data)
  }

  async function children(parent: Box) {
    const result: Box[] = []
    let pos = parent.start
    while (pos < parent.end) {
      check(remaining-- > 0)
      const header = await read(parent, 8, pos - parent.start)
      const type = fourCC(header, 4)
      let size = header.getUint32(0)
      const prefix = size === 1 ? 16 : 8
      if (size === 1) size = Number((await read(parent, 8, pos - parent.start + 8)).getBigUint64(0))
      else if (size === 0) size = file.size - pos
      check(Number.isSafeInteger(size) && size >= prefix && size <= parent.end - pos)
      result.push({ type, start: pos + prefix, end: pos + size })
      pos += size
    }
    return result
  }

  async function timescale(box: Box) {
    const data = await read(box, Math.min(32, box.end - box.start))
    const version = data.getUint8(0)
    check(version <= 1 && data.byteLength >= (version ? 32 : 20))
    const scale = data.getUint32(version ? 20 : 12)
    check(scale > 0)
    return scale
  }

  async function table(box: Box) {
    const header = await read(box, 8)
    const version = header.getUint8(0)
    check(version === 0 || (version === 1 && box.type !== 'stts'))
    const count = header.getUint32(4)
    const edits = box.type === 'elst'
    check(count > 0 && count <= (edits ? maxEdits : maxFrames))
    const stride = edits ? (version ? 20 : 12) : 8
    const length = stride * count
    check(length === box.end - box.start - 8)
    return { version, stride, data: await read(box, length, 8) }
  }

  const root = await children({ type: 'file', start: 0, end: file.size })
  const movie = await children(child(root, 'moov'))
  check(!root.some(box => box.type === 'moof') && !movie.some(box => box.type === 'mvex'))
  const movieScale = await timescale(child(movie, 'mvhd'))
  for (const track of movie.filter(box => box.type === 'trak')) {
    const trackBoxes = await children(track)
    const media = await children(child(trackBoxes, 'mdia'))
    if (fourCC(await read(child(media, 'hdlr'), 12), 8) !== 'vide') continue
    const mediaScale = await timescale(child(media, 'mdhd'))
    const info = await children(child(media, 'minf'))
    const samples = await children(child(info, 'stbl'))
    const { data: runs } = await table(child(samples, 'stts'))
    const pts: number[] = []
    let dts = 0
    for (let i = 0; i < runs.byteLength; i += 8) {
      const count = runs.getUint32(i)
      const delta = runs.getUint32(i + 4)
      check(count > 0 && count <= maxFrames - pts.length && delta > 0 && Number.isSafeInteger(dts + count * delta))
      for (let j = 0; j < count; j++) {
        pts.push(dts)
        dts += delta
      }
    }
    const sizes = samples.filter(box => box.type === 'stsz' || box.type === 'stz2')
    if (sizes.length) check(sizes.length === 1 && (await read(sizes[0], 12)).getUint32(8) === pts.length)

    if (samples.some(box => box.type === 'ctts')) {
      const { data, version } = await table(child(samples, 'ctts'))
      let sample = 0
      for (let i = 0; i < data.byteLength; i += 8) {
        const count = data.getUint32(i)
        const offset = version ? data.getInt32(i + 4) : data.getUint32(i + 4)
        check(count > 0 && count <= pts.length - sample)
        for (let j = 0; j < count; j++, sample++) {
          pts[sample] += offset
          check(Number.isSafeInteger(pts[sample]))
        }
      }
      check(sample === pts.length)
      pts.sort((a, b) => a - b)
    }

    const edits = trackBoxes.some(box => box.type === 'edts') ? await children(child(trackBoxes, 'edts')) : []
    if (!edits.some(box => box.type === 'elst')) return pts.filter(t => t >= 0).map(t => t / mediaScale)
    const { data, stride, version } = await table(child(edits, 'elst'))
    const times: number[] = []
    let timeline = 0
    for (let i = 0; i < data.byteLength; i += stride) {
      const duration = version ? Number(data.getBigUint64(i)) : data.getUint32(i)
      const start = version ? Number(data.getBigInt64(i + 8)) : data.getInt32(i + 4)
      check(duration > 0 && Number.isSafeInteger(timeline + duration) && Number.isSafeInteger(start) && start >= -1)
      check(data.getInt32(i + stride - 4) === 0x10000) // only normal playback, not dwell or reverse
      if (start !== -1) {
        // Map the half-open edit interval exactly, even across different clocks.
        // Binary search avoids a full rescan for repeated or non-linear edits.
        const span = BigInt(duration) * BigInt(mediaScale)
        const limit = (span + BigInt(movieScale - 1)) / BigInt(movieScale)
        let lo = 0
        let hi = pts.length
        while (lo < hi) {
          const mid = (lo + hi) >>> 1
          if (pts[mid] < start) lo = mid + 1
          else hi = mid
        }
        for (let j = lo; j < pts.length && pts[j] - start < limit; j++) {
          check(times.length < maxFrames)
          times.push(timeline / movieScale + (pts[j] - start) / mediaScale)
        }
      }
      timeline += duration // media time -1 is an empty edit (gap)
    }
    return times
  }
  throw Error('Missing video track')
}

/** Presentation seconds for the first video track, on the edited playback timeline. */
export async function frameTimes(file: File, signal: AbortSignal): Promise<number[]> {
  signal.throwIfAborted()
  // Blob.arrayBuffer cannot be cancelled; reject immediately and stop subsequent reads.
  let cancel: () => void
  const aborted = new Promise<never>((_, reject) => {
    cancel = () => reject(signal.reason)
    signal.addEventListener('abort', cancel, { once: true })
  })
  try {
    const result = await Promise.race([parse(file, signal), aborted])
    signal.throwIfAborted()
    check(result.length > 0 && result.every((time, i) => !i || time > result[i - 1]))
    return result
  } finally {
    signal.removeEventListener('abort', cancel!)
  }
}
