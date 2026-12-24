import CourtSvg, { COURT } from "./CourtSvg"
import { enumLabel } from "./enums"
import { num, obj, speed, vec } from "./data"

function SideView({ x, z }: { x: number; z: number }) {
  const scaleX = 10 // px per meter-ish via viewBox
  const groundY = 47
  return (
    <svg viewBox="0 0 152 60" className="h-auto w-full" role="img" aria-label="羽毛球侧视图">
      <line x1="4" y1={groundY} x2="146" y2={groundY} stroke="var(--court-line)" strokeWidth="1.2" opacity="0.5" />
      {/* 网 */}
      <line
        x1={4 + COURT.netX * scaleX}
        y1={groundY - 15.5}
        x2={4 + COURT.netX * scaleX}
        y2={groundY}
        stroke="var(--mark-fill)"
        strokeWidth="1.6"
        opacity="0.85"
      />
      <line
        x1={4 + COURT.netX * scaleX}
        y1={groundY - 15.5}
        x2={4 + COURT.netX * scaleX}
        y2={groundY - 15.5}
        stroke="var(--mark-fill)"
        strokeWidth="3"
        strokeLinecap="round"
      />
      {/* 球 */}
      <circle cx={4 + x * scaleX} cy={groundY - z * 10} r="4.5" fill="var(--mark-fill)" />
      <circle cx={4 + x * scaleX} cy={groundY - z * 10} r="8" fill="var(--mark-fill)" fillOpacity="0.12" />
      <line
        x1={4 + x * scaleX}
        y1={groundY}
        x2={4 + x * scaleX}
        y2={groundY - z * 10}
        stroke="var(--court-line)"
        strokeWidth="1"
        strokeDasharray="2 3"
        opacity="0.4"
      />
      <text
        x={4 + x * scaleX + 7}
        y={groundY - z * 10 + 2}
        fontSize="5"
        fill="var(--court-line)"
        fontFamily="var(--font-mono)"
      >
        {z.toFixed(2)} m
      </text>
      <text x="4" y="56" fontSize="4" fill="var(--court-line)" opacity="0.5" fontFamily="var(--font-mono)">
        0
      </text>
      <text x="139" y="56" fontSize="4" fill="var(--court-line)" opacity="0.5" fontFamily="var(--font-mono)">
        13.4
      </text>
    </svg>
  )
}

export default function ShuttlePreview({ example }: { example: unknown }) {
  const s = obj(example)
  const p = vec(s.p)
  const v = vec(s.v)
  const vx = v[0] ?? 0
  const vy = v[1] ?? 0
  const vz = v[2] ?? 0
  const total = speed(v)
  const x = p[0] ?? 0
  const y = p[1] ?? 0
  const z = p[2] ?? 0

  return (
    <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
      <div className="space-y-3">
        <div className="overflow-hidden rounded-xl bg-court p-3 text-court-line">
          <div className="mb-1 flex items-center justify-between px-1 font-mono text-2xs opacity-65">
            <span>侧视 · 高度</span>
            <span>p = [{p.map((n) => n.toFixed(2)).join(", ")}]</span>
          </div>
          <SideView x={x} z={z} />
        </div>
        <div className="overflow-hidden rounded-xl bg-court p-3 text-court-line">
          <div className="mb-1 flex items-center justify-between px-1 font-mono text-2xs opacity-65">
            <span>俯视 · 位置</span>
            <span>{enumLabel("ShuttlePhase", s.phase)}</span>
          </div>
          <CourtSvg solid ariaLabel="羽毛球位置与速度">
            <circle cx={x} cy={y} r={0.36} fill="var(--mark-fill)" fillOpacity={0.15} />
            <circle cx={x} cy={y} r={0.16} fill="var(--mark-fill)" />
            <line
              x1={x}
              y1={y}
              x2={x + vx * 0.25}
              y2={y + vy * 0.25}
              stroke="var(--mark-fill)"
              strokeWidth={0.05}
              markerEnd="url(#v-arrow)"
            />
            <defs>
              <marker id="v-arrow" markerWidth={0.5} markerHeight={0.5} refX={0.4} refY={0.25} orient="auto" markerUnits="userSpaceOnUse">
                <path d="M0,0 L0.5,0.25 L0,0.5 z" fill="var(--mark-fill)" />
              </marker>
            </defs>
          </CourtSvg>
        </div>
      </div>

      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <Stat label="位置 x" value={x.toFixed(2)} unit="m" />
          <Stat label="位置 y" value={y.toFixed(2)} unit="m" />
          <Stat label="高度 z" value={z.toFixed(2)} unit="m" />
          <Stat label="速率 |v|" value={total.toFixed(2)} unit="m/s" />
          <Stat label="旋转" value={num(s.spin).toFixed(2)} unit="rps" />
          <Stat label="磨损" value={num(s.wear).toFixed(2)} />
        </div>
        <div className="rounded-xl border border-line bg-soft/40 p-3 text-2xs">
          <div className="mb-2 font-mono text-2xs uppercase tracking-wider text-muted-foreground">
            速度分量
          </div>
          <div className="grid grid-cols-3 gap-2 font-mono text-center">
            {[
              ["vx", vx],
              ["vy", vy],
              ["vz", vz],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-lg border border-line bg-card py-2">
                <div className="text-2xs text-muted-foreground">{label}</div>
                <div className="mt-0.5 text-sm">{(value as number).toFixed(2)}</div>
              </div>
            ))}
          </div>
          <div className="mt-3 flex justify-between text-muted-foreground">
            <span>阶段</span>
            <span className="text-foreground/80">{enumLabel("ShuttlePhase", s.phase)}</span>
          </div>
          <div className="mt-1.5 flex justify-between text-muted-foreground">
            <span>触网 / 滚网</span>
            <span className="text-foreground/80">
              {s.hit_net ? "是" : "否"} / {s.cord ? "是" : "否"}
            </span>
          </div>
          <div className="mt-1.5 flex justify-between text-muted-foreground">
            <span>上次击球</span>
            <span className="text-foreground/80">{enumLabel("Side", s.last_hit)}</span>
          </div>
        </div>
      </div>
    </div>
  )
}

function Stat({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="rounded-lg border border-line bg-card px-3 py-2.5">
      <div className="text-2xs uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1 flex items-baseline gap-1">
        <span className="num text-base font-medium leading-none">{value}</span>
        {unit && <span className="font-mono text-2xs text-muted-foreground">{unit}</span>}
      </div>
    </div>
  )
}
