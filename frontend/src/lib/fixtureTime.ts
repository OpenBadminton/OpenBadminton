type Fixture = { date?: string | null; extra?: Record<string, unknown> }
type Slot = { day: string; time: string }

const clocks = new Map<string | undefined, Intl.DateTimeFormat>()

function localSlot(instant: number, timeZone?: string): Slot {
  let clock = clocks.get(timeZone)
  if (!clock) {
    clock = new Intl.DateTimeFormat("en-GB", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    })
    clocks.set(timeZone, clock)
  }
  const parts = Object.fromEntries(clock.formatToParts(instant).map(p => [p.type, p.value]))
  return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` }
}

/** A tournament day alone is not midnight UTC. Only convert an explicit instant. */
export function fixtureTime(m: Fixture, timeZone?: string): Slot {
  const start = m.extra?.start_utc
  if (typeof start === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(start)) {
    const instant = Date.parse(start)
    if (Number.isFinite(instant)) return localSlot(instant, timeZone)
  }
  return { day: m.date ?? "", time: "" }
}

export function resultPending(m: Fixture & { status: string }, slot: Slot): boolean {
  if (m.status !== "scheduled") return false
  if (slot.time) return Date.parse(String(m.extra?.start_utc)) < Date.now()
  return !!slot.day && slot.day < localSlot(Date.now()).day
}
