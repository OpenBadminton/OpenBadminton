import { ui } from "@/lib/ui"
import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/*
 * A small chart kit for the public record pages. Everything is drawn with
 * boxes and SVG so a page keeps the same paper-and-ink palette as the rest of
 * the site and never pulls a chart runtime into the bundle.
 *
 * Rules kept across all three shapes:
 * - the figure is the content, not a decoration: no axes that no one reads;
 * - every mark carries a `title`, so the exact record stays one hover away;
 * - one hue per side (ink = A, coral = B) exactly like the score sheet.
 */

type Tone = "a" | "b" | "brand" | "muted"

const TONE: Record<Tone, string> = {
  a: "bg-side-a",
  b: "bg-side-b",
  brand: "bg-brand",
  muted: "bg-muted-foreground/40",
}

/** A bordered card that holds one chart, with the same header rhythm everywhere. */
export function Panel({
  title,
  aside,
  children,
  className,
}: {
  title: ReactNode
  aside?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cn("rounded-xl border border-line bg-card p-4 sm:p-5", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {aside != null && <span className="num shrink-0 text-2xs text-muted-foreground">{aside}</span>}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  )
}

/**
 * One percentage as a ring. The centre holds the figure; the label and the
 * tally sit underneath so the same card works at 280px and at 900px.
 */
export function Ring({
  value,
  label,
  tally,
  className,
}: {
  value: number
  label: ReactNode
  tally?: ReactNode
  className?: string
}) {
  const pct = Math.max(0, Math.min(100, value))
  const r = 42
  const c = 2 * Math.PI * r
  return (
    <div className={cn("flex items-center gap-5", className)}>
      <div className="relative size-24 shrink-0">
        <svg viewBox="0 0 100 100" className="size-full -rotate-90" role="img" aria-label={`${label} ${pct}%`}>
          <circle cx="50" cy="50" r={r} fill="none" stroke="var(--soft)" strokeWidth="9" />
          <circle
            cx="50"
            cy="50"
            r={r}
            fill="none"
            stroke="var(--brand)"
            strokeWidth="9"
            strokeLinecap="round"
            strokeDasharray={`${(pct / 100) * c} ${c}`}
          />
        </svg>
        <div className="absolute inset-0 grid place-items-center">
          <span className="num text-2xl font-semibold leading-none">{pct}%</span>
        </div>
      </div>
      <div className="min-w-0">
        <div className="text-sm font-medium">{label}</div>
        {tally && <div className="num mt-1 whitespace-nowrap text-sm text-muted-foreground">{tally}</div>}
      </div>
    </div>
  )
}

export interface BarItem {
  label: ReactNode
  value: number
  display?: ReactNode
  tone?: Tone
  title?: string
}

/** Horizontal bars for a ranked list (disciplines, tournaments, seasons). */
export function BarList({
  items,
  max,
  className,
}: {
  items: BarItem[]
  max?: number
  className?: string
}) {
  const top = Math.max(1, max ?? 0, ...items.map((i) => i.value))
  return (
    <div className={cn("space-y-2.5", className)}>
      {items.map((it, i) => (
        <div key={i} title={it.title}>
          <div className="flex items-baseline justify-between gap-3 text-xs">
            <span className="truncate">{it.label}</span>
            <span className="num shrink-0 text-muted-foreground">{it.display ?? it.value}</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-soft">
            <div
              className={cn("h-full rounded-full", TONE[it.tone ?? "brand"])}
              style={{ width: `${Math.max(2, (it.value / top) * 100)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  )
}

export interface Group {
  label: ReactNode
  a: number
  b: number
  title?: string
  /** The figure printed under the group label (a game score, for example). */
  sub?: ReactNode
}

/**
 * Grouped columns for values that share one scale (points per game).
 * `reference` draws the finish line (21 in badminton), not a generic axis.
 */
export function GroupedColumns({
  groups,
  max,
  reference,
  aLabel,
  bLabel,
  height = 136,
  className,
}: {
  groups: Group[]
  max: number
  reference?: number
  aLabel: ReactNode
  bLabel: ReactNode
  height?: number
  className?: string
}) {
  const top = Math.max(1, max)
  return (
    <div className={className}>
      <div className="relative" style={{ height }}>
        {reference != null && reference <= top && (
          <div
            className="pointer-events-none absolute inset-x-0 z-10 border-t border-dashed border-line"
            style={{ bottom: `${(reference / top) * 100}%` }}
          >
            <span className="num absolute -top-4 left-0 text-2xs text-muted-foreground">{reference}</span>
          </div>
        )}
        <div className="flex h-full items-end justify-around gap-2">
          {groups.map((g, i) => (
            <div
              key={i}
              className="flex h-full min-w-0 flex-1 items-end justify-center gap-1.5"
              title={g.title}
            >
              <div
                className="w-6 rounded-t-[2px] bg-side-a sm:w-9"
                style={{ height: `${Math.max(g.a > 0 ? 2 : 0, (g.a / top) * 100)}%` }}
              />
              <div
                className="w-6 rounded-t-[2px] bg-side-b sm:w-9"
                style={{ height: `${Math.max(g.b > 0 ? 2 : 0, (g.b / top) * 100)}%` }}
              />
            </div>
          ))}
        </div>
      </div>
      <div className="mt-2 flex justify-around gap-2 border-t border-line pt-1.5">
        {groups.map((g, i) => (
          <div key={i} className="min-w-0 flex-1 text-center">
            <div className="truncate text-2xs text-muted-foreground">{g.label}</div>
            {g.sub != null && <div className="num mt-0.5">{g.sub}</div>}
          </div>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-center gap-4 text-2xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-1.5 rounded-[1px] bg-side-a" />
          {aLabel}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-1.5 rounded-[1px] bg-side-b" />
          {bLabel}
        </span>
      </div>
    </div>
  )
}

export interface StackPoint {
  label: string
  won: number
  lost: number
  title?: string
}

/** Stacked year columns: wins sit on ink, losses on the pale rule colour. */
export function StackedColumns({
  items,
  height = 124,
  className,
}: {
  items: StackPoint[]
  height?: number
  className?: string
}) {
  const top = Math.max(1, ...items.map((i) => i.won + i.lost))
  return (
    <div className={className}>
      <div className="flex items-end gap-1.5" style={{ height }}>
        {items.map((it) => {
          const total = it.won + it.lost
          return (
            <div
              key={it.label}
              className="flex h-full min-w-0 flex-1 flex-col items-center justify-end"
              title={it.title}
            >
              <div
                className="flex w-full max-w-8 flex-col justify-end overflow-hidden rounded-t-[2px]"
                style={{ height: `${Math.max(2, (total / top) * 100)}%` }}
              >
                <div className="w-full bg-missing" style={{ height: `${(it.lost / Math.max(1, total)) * 100}%` }} />
                <div className="w-full bg-side-a" style={{ height: `${(it.won / Math.max(1, total)) * 100}%` }} />
              </div>
            </div>
          )
        })}
      </div>
      <div className="mt-1.5 flex gap-1.5 border-t border-line pt-1.5">
        {items.map((it) => (
          <div key={it.label} className="num min-w-0 flex-1 text-center text-2xs text-muted-foreground">
            {it.label}
          </div>
        ))}
      </div>
    </div>
  )
}

/** The last N results, one mark per match, newest first. */
export function FormStrip({
  items,
  className,
}: {
  items: { won: boolean; title: string }[]
  className?: string
}) {
  return (
    <div className={cn("flex gap-1", className)} role="img" aria-label={ui("recentResults")}>
      {items.map((it, i) => (
        <span
          key={i}
          title={it.title}
          className={cn(
            "h-7 min-w-0 flex-1 rounded-[2px]",
            it.won ? "bg-side-a" : "bg-soft ring-1 ring-inset ring-line",
          )}
        />
      ))}
    </div>
  )
}

/** A labelled figure used in the strip under a page title. */
export function StatTile({
  label,
  value,
  unit,
  hint,
  className,
}: {
  label: ReactNode
  value: ReactNode
  unit?: ReactNode
  hint?: ReactNode
  className?: string
}) {
  return (
    <div className={cn("rounded-lg border border-line bg-card px-3 py-2.5", className)}>
      <div className="text-2xs text-muted-foreground">{label}</div>
      <div className="mt-1 flex items-baseline gap-1">
        <span className="num text-lg font-medium leading-none">{value}</span>
        {unit && value !== "—" && <span className="text-2xs text-muted-foreground">{unit}</span>}
      </div>
      {hint && <div className="mt-1 truncate text-2xs text-muted-foreground">{hint}</div>}
    </div>
  )
}
