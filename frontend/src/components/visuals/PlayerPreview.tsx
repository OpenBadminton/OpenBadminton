import { Meter } from "./Meter"
import { enumLabel } from "./enums"
import { num, obj } from "./data"

const SKILL_ORDER = [
  "clear",
  "attacking_clear",
  "lift",
  "drive",
  "push",
  "smash",
  "drop",
  "net_shot",
  "serve_short",
  "serve_flick",
] as const

interface SkillPoint {
  zh: string
  value: number
}

function SkillRadar({ skills }: { skills: SkillPoint[] }) {
  const cx = 170
  const cy = 158
  const radius = 106
  const n = skills.length
  const angle = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / n
  const point = (i: number, r: number) => [cx + Math.cos(angle(i)) * r, cy + Math.sin(angle(i)) * r]

  const rings = [0.25, 0.5, 0.75, 1]
  const polygon = (scale: number) =>
    skills.map((_, i) => point(i, radius * scale).join(",")).join(" ")
  const dataPolygon = skills
    .map((s, i) => point(i, radius * Math.min(1, Math.max(0.06, s.value / 100))).join(","))
    .join(" ")

  return (
    <svg viewBox="0 0 340 316" className="h-auto w-full" role="img" aria-label="十个球种的速度上限雷达图">
      <g stroke="var(--line)" fill="none" strokeWidth={1}>
        {rings.map((r) => (
          <polygon key={r} points={polygon(r)} strokeDasharray={r === 1 ? undefined : "2 4"} />
        ))}
        {skills.map((_, i) => {
          const [x, y] = point(i, radius)
          return <line key={i} x1={cx} y1={cy} x2={x} y2={y} strokeDasharray="2 4" />
        })}
      </g>
      <polygon
        points={dataPolygon}
        fill="color-mix(in oklch, var(--chart-1) 22%, transparent)"
        stroke="var(--chart-1)"
        strokeWidth={1.6}
      />
      {skills.map((s, i) => {
        const [x, y] = point(i, radius * Math.min(1, Math.max(0.06, s.value / 100)))
        return <circle key={i} cx={x} cy={y} r={2.6} fill="var(--chart-1)" />
      })}
      {skills.map((s, i) => {
        const [x, y] = point(i, radius + 20)
        const cos = Math.cos(angle(i))
        const anchor = cos > 0.2 ? "start" : cos < -0.2 ? "end" : "middle"
        return (
          <text
            key={i}
            x={x}
            y={y}
            textAnchor={anchor}
            dominantBaseline="middle"
            fontSize={10}
            fill="var(--muted-foreground)"
          >
            {s.zh}
          </text>
        )
      })}
    </svg>
  )
}

export default function PlayerPreview({ example }: { example: unknown }) {
  const p = obj(example)
  const body = obj(p.body)
  const physiology = obj(p.physiology)
  const perception = obj(p.perception)
  const temperament = obj(p.temperament)
  const skills = obj(p.skills)
  const points: SkillPoint[] = SKILL_ORDER.map((key) => {
    const s = obj(skills[key])
    return { zh: typeof s.zh === "string" ? s.zh : key, value: num(s.max_speed) }
  })
  const smash = obj(skills.smash)

  return (
    <div className="grid gap-4 lg:grid-cols-[1.05fr_1fr]">
      <div className="rounded-xl border border-line bg-soft/40 p-4">
        <div className="flex items-center justify-between">
          <span className="kicker text-2xs">十个球种 · 速度上限</span>
          <span className="num text-2xs text-muted-foreground">0–100 m/s</span>
        </div>
        <SkillRadar skills={points} />
        <div className="mt-1 flex items-center justify-between border-t border-line pt-3 text-2xs">
          <span className="text-muted-foreground">杀球上限</span>
          <span className="num font-medium">{num(smash.max_speed).toFixed(0)} m/s</span>
        </div>
      </div>

      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          <Metric label="身高" value={num(body.height).toFixed(2)} unit="m" />
          <Metric label="体重" value={num(body.mass).toFixed(1)} unit="kg" />
          <Metric label="体脂率" value={`${Math.round(num(body.body_fat) * 100)}`} unit="%" />
          <Metric label="惯用手" value={enumLabel("Handedness", body.handedness)} />
          <Metric label="最大摄氧量" value={num(physiology.vo2max).toFixed(0)} unit="ml/kg/min" />
          <Metric label="静息 / 最大心率" value={`${num(physiology.hr_rest).toFixed(0)}–${num(physiology.hr_max).toFixed(0)}`} unit="bpm" />
        </div>

        <div className="space-y-3 rounded-xl border border-line bg-soft/40 p-4">
          <Meter
            label="简单反应时"
            value={num(perception.simple_rt)}
            max={0.4}
            display={`${num(perception.simple_rt).toFixed(3)} s`}
            tone="mark"
          />
          <Meter
            label="预判先验"
            value={num(perception.anticipation_prior)}
            display={num(perception.anticipation_prior).toFixed(2)}
            tone="brand"
          />
          <Meter
            label="稳定性"
            value={num(temperament.consistency)}
            display={num(temperament.consistency).toFixed(2)}
            tone="brand"
          />
          <Meter
            label="风险偏好"
            value={num(temperament.risk)}
            display={num(temperament.risk).toFixed(2)}
            tone="mark"
          />
        </div>
      </div>
    </div>
  )
}

function Metric({ label, value, unit }: { label: string; value: string; unit?: string }) {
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
