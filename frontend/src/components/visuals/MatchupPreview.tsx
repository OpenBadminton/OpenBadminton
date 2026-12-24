import { Meter } from "./Meter"
import { enumLabel } from "./enums"
import { num, obj } from "./data"

function DeltaBar({
  label,
  value,
  max,
  unit,
}: {
  label: string
  value: number
  max: number
  unit: string
}) {
  const pct = Math.min(50, (Math.abs(value) / max) * 50)
  return (
    <div>
      <div className="flex justify-between text-2xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="num">
          {value > 0 ? "+" : ""}
          {value.toFixed(2)} {unit}
        </span>
      </div>
      <div className="relative mt-1.5 h-1.5 rounded-full bg-soft">
        <span className="absolute inset-y-0 left-1/2 w-px bg-line" />
        <span
          className="absolute top-0 h-full rounded-full bg-brand"
          style={{
            left: value >= 0 ? "50%" : `${50 - pct}%`,
            width: `${pct}%`,
          }}
        />
      </div>
    </div>
  )
}

export default function MatchupPreview({ example }: { example: unknown }) {
  const m = obj(example)
  const h2h = Array.isArray(m.h2h) ? m.h2h : [0, 0]
  return (
    <div className="grid gap-4 md:grid-cols-[1fr_1fr]">
      <div className="space-y-3 rounded-xl border border-line bg-soft/40 p-4">
        <div className="flex items-center justify-between">
          <span className="kicker text-2xs">交手记录</span>
          <span className="font-mono text-2xs text-muted-foreground">
            {m.left_right ? enumLabel("LeftRight", m.left_right) : "—"}
          </span>
        </div>
        <div className="flex items-baseline justify-center gap-4 py-2">
          <span className="num text-4xl font-semibold">{num(h2h[0])}</span>
          <span className="num text-lg text-muted-foreground">:</span>
          <span className="num text-4xl font-semibold">{num(h2h[1])}</span>
        </div>
        <div className="text-center font-mono text-2xs text-muted-foreground">a / b</div>
      </div>

      <div className="space-y-3 rounded-xl border border-line bg-soft/40 p-4">
        <DeltaBar label="身高差" value={num(m.height_delta)} max={0.2} unit="m" />
        <DeltaBar label="臂展差" value={num(m.reach_delta)} max={0.3} unit="m" />
        <DeltaBar label="速度差" value={num(m.speed_delta)} max={1} unit="m/s" />
        <Meter label="风格冲突" value={num(m.style_clash)} display={num(m.style_clash).toFixed(2)} tone="mark" />
        <Meter label="熟悉度" value={num(m.familiarity)} display={num(m.familiarity).toFixed(2)} tone="brand" />
      </div>
    </div>
  )
}
