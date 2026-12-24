import CourtSvg from "./CourtSvg"
import { Meter, Stat } from "./Meter"
import { num, obj } from "./data"

export default function CourtPreview({ example }: { example: unknown }) {
  const c = obj(example)
  return (
    <div className="grid gap-4 lg:grid-cols-[1.55fr_1fr]">
      <div className="relative overflow-hidden rounded-xl bg-court p-4 text-court-line">
        <div className="mb-2 flex items-center justify-between font-mono text-2xs opacity-70">
          <span>场地俯视 · 13.40 × 6.10 m</span>
          <span>13.40 × 6.10 m</span>
        </div>
        <CourtSvg solid showDimensions />
      </div>
      <div className="grid grid-cols-2 gap-2 self-start">
        <Stat label="长度" value={num(c.length)} unit="m" />
        <Stat label="宽度" value={num(c.width)} unit="m" />
        <Stat label="网位置" value={num(c.net_x)} unit="m" />
        <Stat label="单打内收" value={num(c.singles_inset)} unit="m" />
        <Stat label="前发球线" value={num(c.short_service)} unit="m" />
        <Stat label="双打后发球线" value={num(c.doubles_long_service)} unit="m" />
        <Stat label="网中央" value={num(c.net_top_center)} unit="m" />
        <Stat label="网柱" value={num(c.net_top_post)} unit="m" />
        <div className="col-span-2 rounded-lg border border-line bg-soft/50 px-3 py-2.5">
          <Meter
            label="单打场地宽度"
            value={4.18}
            max={6.1}
            display="4.18 / 6.10 m"
            tone="mark"
          />
          <p className="mt-2 text-2xs leading-relaxed text-muted-foreground">
            单打边线向内收 0.46 m；网中央比网柱低 26 mm。
          </p>
        </div>
      </div>
    </div>
  )
}
