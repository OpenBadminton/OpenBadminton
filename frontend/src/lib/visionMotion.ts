// Fixed-camera motion estimates. All timestamps refer to the original video, in seconds.
export type Rally = { id: string; start: number; end: number; peak: number; intensity?: number; shots?: number[] }

type Motion = { t: number; area: number; longer: number; burst: number }

// Compare the present frame with two different lags. A robust global brightness
// offset and noise floor keep auto-exposure and low-light grain out of the mask.
export function difference(gray: Uint8Array, reference: Uint8Array) {
  const bins = new Uint32Array(511)
  let count = 0
  for (let i = 0; i < gray.length; i += 13) {
    bins[gray[i] - reference[i] + 255]++
    count++
  }
  let median = 0, n = 0
  while (n + bins[median] < count / 2) n += bins[median++]
  n = bins[median]
  let mad = 0
  while (n < count / 2) {
    mad++
    n += (bins[median - mad] ?? 0) + (bins[median + mad] ?? 0)
  }
  return { offset: median - 255, threshold: Math.max(13, 5 * mad) }
}

// Motion transients are review cues, not confirmed contacts. Use the midpoint
// of a measured change, never a fixed cadence or an unconditional rally peak.
function shotTimes(samples: Motion[], dt: number, end: number) {
  const shots: number[] = []
  if (dt > 0.5) return shots // too sparse to localize a stroke
  let strength = 0
  for (let i = 1; i + 1 < samples.length; i++) {
    const { t, burst, area, longer } = samples[i]
    const left = samples[i - 1].burst, right = samples[i + 1].burst
    if (t > end || area < 0.0009 || area < longer * 0.52 || burst <= left || burst < right) continue
    const prominence = burst - (left + right) / 2
    if (prominence < Math.max(0.00045, burst * 0.18)) continue
    const at = t - dt / 2
    if (shots.length && at - shots[shots.length - 1] < 0.48) {
      if (prominence <= strength) continue
      shots.pop()
    }
    strength = prominence
    shots.push(at)
  }
  return shots
}

export function candidates(dt: number, start: number) {
  const finished: Rally[] = []
  const history: number[] = []
  const recent: Motion[] = []
  const samples: Motion[] = []
  let live: Rally | undefined
  let pending: Rally | undefined
  let last = 0, support = 0, stableSince = start, quietSince: number | undefined
  function publish(t: number) {
    if (!pending) return
    const end = Math.min(pending.end, t)
    finished.push({ ...pending, end, shots: pending.shots?.filter(at => at <= end) })
    pending = undefined
  }
  function close(t: number, tentative = false) {
    if (live && support >= 0.95 && samples.length >= 3 && last-live.start >= 1) {
      // A slow return may continue after strong movement fades. Publish a
      // bounded tail, never across a cut or into the next burst's pre-roll.
      const end = tentative ? last + 5.4 : Math.min(t, last + 5.4)
      const from = live.start
      const shots = shotTimes(samples, dt, end).filter(at => at >= from && at <= end)
      publish(from)
      pending = { ...live, id:`r${finished.length+1}`, end, shots }
    }
    if (!tentative) publish(t)
    live = undefined
    samples.length = 0
    support = 0
  }
  function feed(t: number, motion: Motion | null) {
    if (!motion) {
      close(t)
      recent.length = history.length = 0
      stableSince = t
      quietSince = undefined
      return
    }
    history.push(motion.area)
    if (history.length > Math.max(3, 45 / dt)) history.shift()
    recent.push(motion)
    if (recent.length > Math.max(2, Math.round(1 / dt))) recent.shift()
    if (live) samples.push(motion)
    // A short lull during a return isn't a boundary. Longer dead time or a
    // sustained drop to walking pace closes the segment before the next serve.
    if (motion.area < 0.00065) quietSince ??= t
    else quietSince = undefined
    const silent = quietSince !== undefined && t - quietSince >= 1.2
    if (live && (silent || t - last > 5.4 + 2.3)) close(silent ? last+1.5 : t-2.3)
    if (recent.length < 2 || t - stableSince < 1) return
    const baseline = [...history].sort((a, b) => a - b)[Math.floor(history.length * 0.2)]
    const amount = recent.reduce((sum, m) => sum + m.area, 0) / recent.length
    const longer = recent.reduce((sum, m) => sum + m.longer, 0) / recent.length
    const pace = amount / Math.max(0.0001, longer)
    // A shorter lag captures less displacement from the same swing.
    const fast = dt <= .25
    const active = fast ? amount >= baseline * .85 && pace >= (amount > baseline*1.6 ? .56 : .68)
      : amount >= baseline && pace >= .59 && (pace > .74 || (pace > .66 && amount > baseline * 1.8) || baseline < amount * .2)
    if (amount < .0007 || !active) return
    const lead = baseline < .0007 ? 1 : 2.3
    if (live && t-last > 3.5) close(t,true)
    if (!live) {
      const from = Math.max(stableSince, finished.at(-1)?.end ?? start, pending ? pending.end-3.9 : start, t - lead)
      live = { id: `r${finished.length + 1}`, start: from, end: t, peak: t }
      samples.push(...recent)
    }
    if (amount > (live.intensity ?? 0)) { live.peak = t; live.intensity = amount }
    last = t
    support += Math.min(dt, 0.45)
    // One isolated motion spike must not truncate the preceding review.
    if (support >= .95 && last-live.start >= 1 && samples.length >= 3) publish(live.start)
  }
  return { feed, close, finished }
}
