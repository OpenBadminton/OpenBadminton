import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

export function Meter({
  label,
  value,
  max = 1,
  display,
  tone = "brand",
  className,
}: {
  label: string
  value: number
  max?: number
  display?: string
  tone?: "brand" | "mark" | "a" | "b" | "muted"
  className?: string
}) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100))
  const tones = {
    brand: "bg-brand",
    mark: "bg-mark-fill",
    a: "bg-side-a",
    b: "bg-side-b",
    muted: "bg-muted-foreground/40",
  }
  return (
    <div className={className}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-2xs text-muted-foreground">{label}</span>
        <span className="num text-2xs font-medium">{display ?? value.toFixed(2)}</span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-soft">
        <div
          className={cn("h-full rounded-full transition-[width] duration-700", tones[tone])}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}

export function Stat({
  label,
  value,
  unit,
  className,
}: {
  label: string
  value: string | number
  unit?: string
  className?: string
}) {
  return (
    <div className={cn("rounded-lg border border-line bg-card px-3 py-2.5", className)}>
      <div className="text-2xs uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1 flex items-baseline gap-1">
        <span className="num text-lg font-medium leading-none">{value}</span>
        {unit && <span className="font-mono text-2xs text-muted-foreground">{unit}</span>}
      </div>
    </div>
  )
}

export function Pill({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border border-line bg-soft px-2 py-0.5 text-2xs text-muted-foreground",
        className,
      )}
    >
      {children}
    </span>
  )
}
