import { useId } from "react"
import CourtSvg from "./CourtSvg"
import { enumLabel } from "./enums"
import { num, obj, vec } from "./data"

export default function StrokePreview({ example }: { example: unknown }) {
  const s = obj(example)
  const uid = useId().replace(/:/g, "")
  const contact = vec(s.contact)
  const landing = vec(s.landing)
  const target = vec(s.target)
  const cx = contact[0] ?? 0
  const cy = contact[1] ?? 0
  const lx = landing[0] ?? 0
  const ly = landing[1] ?? 0
  const tx = target[0] ?? 0
  const ty = target[1] ?? 0
  const same = Math.abs(lx - tx) < 0.01 && Math.abs(ly - ty) < 0.01

  return (
    <div className="grid gap-4 lg:grid-cols-[1.45fr_1fr]">
      <div className="relative overflow-hidden rounded-xl bg-court p-3 text-court-line">
        <div className="mb-1 flex items-center justify-between px-1 font-mono text-2xs opacity-65">
          <span>击球落点</span>
          <span>{enumLabel("ShotType", s.type)}</span>
        </div>
        <CourtSvg solid ariaLabel="一拍：触球点到落点">
          <defs>
            <marker
              id={`arrow-${uid}`}
              markerWidth={0.55}
              markerHeight={0.55}
              refX={0.5}
              refY={0.28}
              orient="auto"
              markerUnits="userSpaceOnUse"
            >
              <path d="M0,0 L0.55,0.28 L0,0.56 z" fill="var(--mark-fill)" />
            </marker>
          </defs>
          <line
            x1={cx}
            y1={cy}
            x2={lx}
            y2={ly}
            stroke="var(--mark-fill)"
            strokeWidth={0.045}
            strokeDasharray="0.28 0.2"
            markerEnd={`url(#arrow-${uid})`}
            opacity={0.9}
          />
          {!same && (
            <circle
              cx={tx}
              cy={ty}
              r={0.26}
              fill="none"
              stroke="var(--court-line)"
              strokeWidth={0.035}
              strokeDasharray="0.12 0.1"
              opacity={0.55}
            />
          )}
          <circle cx={cx} cy={cy} r={0.15} fill="var(--court-line)" />
          <circle cx={cx} cy={cy} r={0.3} fill="none" stroke="var(--court-line)" strokeWidth={0.025} opacity={0.4} />
          <circle cx={lx} cy={ly} r={0.16} fill="var(--mark-fill)" />
          <circle cx={lx} cy={ly} r={0.34} fill="var(--mark-fill)" fillOpacity={0.15} />
          <text x={cx + 0.16} y={cy - 0.18} fontSize={0.3} fill="var(--court-line)" opacity={0.8}>
            触球 {cx.toFixed(1)}, {cy.toFixed(1)}
          </text>
          <text x={lx + 0.16} y={ly - 0.18} fontSize={0.3} fill="var(--mark-fill)">
            落点 {lx.toFixed(1)}, {ly.toFixed(1)}
          </text>
        </CourtSvg>
        <div className="flex items-center justify-between px-1 pt-1 font-mono text-2xs opacity-60">
          <span>触球高度 = {(contact[2] ?? 0).toFixed(2)} m</span>
          <span>落点高度 = {(landing[2] ?? 0).toFixed(2)} m</span>
        </div>
      </div>

      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <Big label="球种" value={enumLabel("ShotType", s.type)} />
          <Big label="出球速率" value={`${(num(s.speed) * 3.6).toFixed(0)}`} unit="km/h" />
          <Big label="飞行时间" value={num(s.flight_t).toFixed(2)} unit="s" />
          <Big label="出球质量" value={`${Math.round(num(s.quality) * 100)}`} unit="%" />
        </div>
        <div className="rounded-xl border border-line bg-soft/40 p-3 text-2xs leading-relaxed text-muted-foreground">
          <div className="flex justify-between">
            <span>触球点</span>
            <span className="font-mono text-foreground/80">
              [{contact.map((v) => v.toFixed(2)).join(", ")}]
            </span>
          </div>
          <div className="mt-1.5 flex justify-between">
            <span>目标落点</span>
            <span className="font-mono text-foreground/80">
              [{target.map((v) => v.toFixed(2)).join(", ")}]
            </span>
          </div>
          <div className="mt-1.5 flex justify-between">
            <span>实际落点</span>
            <span className="font-mono text-foreground/80">
              [{landing.map((v) => v.toFixed(2)).join(", ")}]
            </span>
          </div>
          <div className="mt-1.5 flex justify-between">
            <span>欺骗性 / 出射角</span>
            <span className="font-mono text-foreground/80">
              {num(s.deception).toFixed(2)} / {num(s.outgoing_angle_deg).toFixed(1)}°
            </span>
          </div>
          <div className="mt-1.5 flex justify-between">
            <span>结果</span>
            <span className="font-mono text-foreground/80">
              {s.outcome ? enumLabel("EndReason", s.outcome) : "未判定"}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

function Big({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="rounded-lg border border-line bg-card px-3 py-2.5">
      <div className="text-2xs uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1 flex items-baseline gap-1">
        <span className="font-medium leading-none">{value}</span>
        {unit && <span className="font-mono text-2xs text-muted-foreground">{unit}</span>}
      </div>
    </div>
  )
}
