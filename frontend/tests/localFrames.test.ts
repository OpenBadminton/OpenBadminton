import assert from 'node:assert/strict'
import test from 'node:test'
import { frameTimes } from '../src/lib/localFrames.ts'

function words(...values: number[]) {
  const data = Buffer.alloc(values.length * 4)
  values.forEach((value, index) => data.writeUInt32BE(value >>> 0, index * 4))
  return data
}

function wide(value: bigint) {
  const data = Buffer.alloc(8)
  data.writeBigUInt64BE(BigInt.asUintN(64, value))
  return data
}

function box(type: string, ...parts: Buffer[]) {
  const payload = Buffer.concat(parts)
  return Buffer.concat([words(8 + payload.length), Buffer.from(type), payload])
}

function runs(type: string, version: number, ...pairs: number[]) {
  return box(type, words(version << 24, pairs.length / 2, ...pairs))
}

function movie(tables: Buffer[], ...edits: Buffer[]) {
  const audio = box('trak', box('mdia', box('hdlr', words(0, 0), Buffer.from('soun'))))
  const video = box('mdia', box('hdlr', words(0, 0), Buffer.from('vide')),
    box('mdhd', words(0, 0, 0, 1000, 0, 0)), box('minf', box('stbl', ...tables)))
  const header = box('mvhd', words(1 << 24, 0, 0, 0, 0, 100, 0, 0), Buffer.alloc(80))
  return box('moov', header, audio, box('trak', video, ...edits))
}

function times(...chunks: Buffer[]) {
  return frameTimes(new File([Buffer.concat(chunks)], 'sample.mov'), new AbortController().signal)
}

const vfr = runs('stts', 0, 2, 40, 2, 20, 1, 60)

test('selects video, expands variable durations, and sorts signed B-frame composition times', async () => {
  assert.deepEqual(await times(movie([vfr])), [0, 0.04, 0.08, 0.1, 0.12])
  const reorder = runs('ctts', 1, 1, 0, 1, 40, 1, -50, 2, 0)
  assert.deepEqual(await times(movie([vfr, reorder])), [0, 0.03, 0.08, 0.1, 0.12])
})

test('maps unsigned composition offsets through v0 trim, gap and repeated edits', async () => {
  const offsets = runs('ctts', 0, 5, 40)
  const edits = box('edts', box('elst', words(0, 3, 8, 40, 65536, 2, -1, 65536, 4, 40, 65536)))
  assert.deepEqual(await times(movie([vfr, offsets], edits)), [0, 0.04, 0.1])
})

test('handles v1 edit times beyond 32 bits and unsigned v0 composition offsets', async () => {
  const offsets = runs('ctts', 0, 3, 0x80000000)
  const decode = runs('stts', 0, 1, 0x80000010, 2, 20)
  const edits = box('edts', box('elst', words(1 << 24, 2),
    wide(25n), wide(-1n), words(65536), wide(0x100000001n), wide(0x100000010n), words(65536)))
  assert.deepEqual(await times(movie([decode, offsets], edits)), [0.25, 0.27])
})

test('skips a sparse extended-size mdat larger than 4 GiB without reading media', async () => {
  const offset = 2 ** 32 + 256
  const first = Buffer.concat([words(1), Buffer.from('mdat'), wide(BigInt(offset))])
  const tail = movie([vfr])
  const file = {
    size: offset + tail.length,
    slice(start: number, end: number) {
      assert.ok(end <= first.length || start >= offset)
      return new Blob([start >= offset ? tail.subarray(start - offset, end - offset) : first.subarray(start, end)])
    },
  }
  assert.deepEqual(await frameTimes(file as File, new AbortController().signal), [0, 0.04, 0.08, 0.1, 0.12])
})

test('rejects mismatched, oversized, truncated, fragmented or unsafe metadata', async () => {
  for (const input of [
    movie([vfr, runs('ctts', 0, 4, 1)]), movie([vfr, runs('ctts', 0, 6, 1)]),
    movie([vfr, box('stsz', words(0, 1, 3))]), movie([vfr, vfr]), movie([runs('stts', 1, 1, 1)]),
    movie([runs('stts', 0, 0xffffffff, 1)]), movie([runs('stts', 0, 2, 0)]),
    movie([box('stts', words(0, 2, 1, 1))]), movie([vfr], box('edts', box('elst', words(0, 1, 5, 0, 0)))),
    movie([vfr], box('edts', box('elst', words(1 << 24, 1), wide(2n ** 53n), wide(0n), words(65536)))),
    Buffer.concat([movie([vfr]), box('moof')]), Buffer.concat([words(1), Buffer.from('moov'), wide(2n ** 53n)]),
    Buffer.concat([words(4), Buffer.from('moov')]), movie([vfr]).subarray(0, -1),
  ]) await assert.rejects(times(input))
})

test('abort stops before reading and rejects even when a slice stalls', async () => {
  let reads = 0
  const file = {
    size: 8,
    slice() {
      reads++
      return { arrayBuffer: () => new Promise<ArrayBuffer>(() => {}) }
    },
  } as unknown as File
  await assert.rejects(frameTimes(file, AbortSignal.abort()), { name: 'AbortError' })
  assert.equal(reads, 0)
  const controller = new AbortController()
  const pending = frameTimes(file, controller.signal)
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(reads, 1)
})
