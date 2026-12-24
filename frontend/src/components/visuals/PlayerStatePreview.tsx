import CourtSvg from "./CourtSvg"
import { Meter } from "./Meter"
import { enumLabel } from "./enums"
import { num, obj, vec } from "./data"

export default function PlayerStatePreview({ example }: { example: unknown }) {
  const s = obj(example)
  const player = obj(s.player)
  const body = obj(player.body)
  const pos = vec(s.pos)
  const goal = vec(s.move_goal)
  const predicted = vec(s.predicted)
  const energy = obj(s.energy)
  const attention = obj(s.attention)
  const intent = obj(s.intent)
  const x = pos[0] ?? 0
  const y = pos[1] ?? 0

  return (
    <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
      <div className="space-y-3">
        <div className="overflow-hidden rounded-xl bg-court p-3 text-court-line">
          <div className="mb-1 flex items-center justify-between px-1 font-mono text-2xs opacity-65">
            <span>位置</span>
            <span>
              {String(player.name ?? "A")} · {enumLabel("MotionState", s.motion)}
            </span>
          </div>
          <CourtSvg solid ariaLabel="球员位置、预判落点与移动目标">
            <defs>
              <marker id="move-arrow" markerWidth={0.5} markerHeight={0.5} refX={0.4} refY={0.25} orient="auto" markerUnits="userSpaceOnUse">
                <path d="M0,0 L0.5,0.25 L0,0.5 z" fill="var(--court-line)" />
              </marker>
            </defs>
            {predicted.length >= 2 && (
              <circle
                cx={predicted[0]}
                cy={predicted[1]}
                r={0.22}
                fill="none"
                stroke="var(--mark-fill)"
                strokeWidth={0.035}
                strokeDasharray="0.1 0.1"
              />
            )}
            {goal.length >= 2 && (Math.abs(goal[0] - x) > 0.05 || Math.abs(goal[1] - y) > 0.05) && (
              <line x1={x} y1={y} x2={goal[0]} y2={goal[1]} stroke="var(--court-line)" strokeWidth={0.035} strokeDasharray="0.15 0.12" markerEnd="url(#move-arrow)" opacity={0.7} />
            )}
            <circle cx={x} cy={y} r={0.4} fill="var(--mark-fill)" fillOpacity={0.15} />
            <circle cx={x} cy={y} r={0.17} fill="var(--mark-fill)" />
            <text x={x + 0.28} y={y - 0.24} fontSize={0.3} fill="var(--court-line)">
              {String(player.name ?? "A")}
            </text>
            {predicted.length >= 2 && (
              <text x={predicted[0] + 0.24} y={predicted[1] + 0.36} fontSize={0.26} fill="var(--mark-fill)">
                预判
              </text>
            )}
          </CourtSvg>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Mini label="身高" value={`${num(body.height).toFixed(2)} m`} />
          <Mini label="心率" value={`${num(s.heart_rate).toFixed(0)} bpm`} />
          <Mini label="位置" value={`[${x.toFixed(2)}, ${y.toFixed(2)}]`} />
          <Mini label="信心 / 压力" value={`${num(s.confidence).toFixed(2)} / ${num(s.pressure).toFixed(2)}`} />
        </div>
      </div>

      <div className="space-y-3">
        <div className="rounded-xl border border-line bg-soft/40 p-3">
          <div className="flex items-center justify-between">
            <span className="kicker text-2xs">体能</span>
            <span className="text-2xs text-muted-foreground">{enumLabel("MotionState", s.motion)}</span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-3">
            <Meter label="无氧池" value={num(energy.fast)} max={100} display={num(energy.fast).toFixed(1)} tone="a" />
            <Meter label="有氧池" value={num(energy.slow)} max={100} display={num(energy.slow).toFixed(1)} tone="muted" />
          </div>
        </div>

        <div className="rounded-xl border border-line bg-soft/40 p-3">
          <div className="flex items-center justify-between">
            <span className="kicker text-2xs">注意力</span>
            <span className="num text-2xs text-muted-foreground">预算 {num(attention.budget).toFixed(1)}</span>
          </div>
          <div className="mt-2 flex h-2 overflow-hidden rounded-full">
            <span className="bg-brand" style={{ width: `${num(attention.racket) * 100}%` }} />
            <span className="bg-mark-fill" style={{ width: `${num(attention.shuttle) * 100}%` }} />
            <span className="bg-brand/80" style={{ width: `${num(attention.self) * 100}%` }} />
            <span className="bg-mark/80" style={{ width: `${num(attention.opponent) * 100}%` }} />
          </div>
          <div className="mt-2 grid grid-cols-2 gap-1 text-2xs text-muted-foreground">
            <span>看拍 {num(attention.racket).toFixed(2)}</span>
            <span>看球 {num(attention.shuttle).toFixed(2)}</span>
            <span>看自己 {num(attention.self).toFixed(2)}</span>
            <span>看对手 {num(attention.opponent).toFixed(2)}</span>
          </div>
        </div>

        <div className="rounded-xl border border-line bg-soft/40 p-3 text-2xs">
          <div className="kicker mb-2 text-2xs">意图</div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">选定球种</span>
            <span>{intent.chosen_shot ? enumLabel("ShotType", intent.chosen_shot) : "—"}</span>
          </div>
          <div className="mt-1.5 flex justify-between">
            <span className="text-muted-foreground">注意力目标</span>
            <span>{enumLabel("AttentionTarget", intent.attention_target)}</span>
          </div>
          <div className="mt-1.5 flex justify-between">
            <span className="text-muted-foreground">已修正</span>
            <span>{s.corrected ? "是" : "否"}</span>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <Mini label="势头" value={num(s.momentum).toFixed(2)} />
          <Mini label="伸展" value={num(s.stretch).toFixed(2)} />
          <Mini label="回合" value={String(num(s.rally_len))} />
        </div>
      </div>
    </div>
  )
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-card px-2.5 py-2">
      <div className="text-2xs uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="num mt-0.5 text-xs">{value}</div>
    </div>
  )
}
