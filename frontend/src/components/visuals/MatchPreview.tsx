import CourtSvg, { COURT } from "./CourtSvg"
import { Meter } from "./Meter"
import { enumLabel } from "./enums"
import { num, obj } from "./data"

function sideLabel(value: unknown) {
  if (value === "near") return "近端"
  if (value === "far") return "远端"
  return typeof value === "string" ? value : "—"
}

function PlayerDot({
  name,
  pos,
  color,
}: {
  name: string
  pos: number[]
  color: string
}) {
  const x = Math.max(0.2, Math.min(COURT.length - 0.2, pos[0] ?? 0))
  const y = Math.max(0.2, Math.min(COURT.width - 0.2, pos[1] ?? 0))
  return (
    <g>
      <circle cx={x} cy={y} r={0.34} fill={color} fillOpacity={0.2} />
      <circle cx={x} cy={y} r={0.17} fill={color} />
      <text
        x={x}
        y={y - 0.36}
        textAnchor="middle"
        fontSize={0.32}
        fill="var(--court-line)"
        fontFamily="var(--font-mono)"
      >
        {name}
      </text>
    </g>
  )
}

export default function MatchPreview({ example }: { example: unknown }) {
  const m = obj(example)
  const score = obj(m.score)
  const games = obj(m.games_won)
  const sides = obj(m.sides)
  const states = obj(m.states)
  const a = obj(states.a)
  const b = obj(states.b)
  const aPlayer = obj(a.player)
  const bPlayer = obj(b.player)
  const server = m.server === "a" ? "a" : "b"

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-xl bg-court text-court-line">
        <div className="court-grid px-5 py-5">
          <div className="flex items-center justify-between font-mono text-2xs uppercase tracking-wider opacity-65">
            <span>
              第 {num(m.game_no)} 局 · 第 {num(m.point_no)} 分
            </span>
            <span>{String(m.format ?? "21x3")}</span>
          </div>

          <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-4">
            <div className="text-right">
              <div className="text-sm opacity-80">{String(aPlayer.name ?? "A")}</div>
              <div className="mt-0.5 font-mono text-2xs opacity-55">
                {sideLabel(sides.a)} · {enumLabel("MotionState", a.motion)}
              </div>
            </div>
            <div className="flex items-baseline gap-3">
              <span className="num text-5xl font-semibold leading-none">{num(score.a)}</span>
              <span className="num text-lg opacity-40">:</span>
              <span className="num text-5xl font-semibold leading-none">{num(score.b)}</span>
            </div>
            <div>
              <div className="text-sm opacity-80">{String(bPlayer.name ?? "B")}</div>
              <div className="mt-0.5 font-mono text-2xs opacity-55">
                {sideLabel(sides.b)} · {enumLabel("MotionState", b.motion)}
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-2xs">
            <span className="rounded-full border border-white/20 bg-white/10 px-2 py-0.5">
              发球 · {server === "a" ? String(aPlayer.name ?? "A") : String(bPlayer.name ?? "B")}
            </span>
            <span className="rounded-full border border-white/20 px-2 py-0.5 opacity-70">
              局数 {num(games.a)}–{num(games.b)}
            </span>
            <span className="rounded-full border border-white/20 px-2 py-0.5 opacity-70">
              {m.interval ? String(m.interval) : "无间歇"}
            </span>
          </div>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-[1.1fr_1fr]">
        <div className="overflow-hidden rounded-xl bg-court p-3">
          <CourtSvg solid ariaLabel="比赛双方位置">
            <PlayerDot name={String(aPlayer.name ?? "A")} pos={Array.isArray(a.pos) ? a.pos : []} color="var(--mark-fill)" />
            <PlayerDot name={String(bPlayer.name ?? "B")} pos={Array.isArray(b.pos) ? b.pos : []} color="var(--court-line)" />
          </CourtSvg>
          <div className="mt-1 flex justify-between px-1 font-mono text-2xs text-court-line/60">
            <span>a · {sideLabel(sides.a)}</span>
            <span>b · {sideLabel(sides.b)}</span>
          </div>
        </div>

        <div className="space-y-4">
          {[
            { side: "a", label: String(aPlayer.name ?? "A"), state: a },
            { side: "b", label: String(bPlayer.name ?? "B"), state: b },
          ].map((row) => {
            const state = obj(row.state)
            const energy = obj(state.energy)
            return (
              <div key={row.side} className="rounded-xl border border-line bg-card p-3">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-medium">
                    <span className={`size-1.5 rounded-full ${row.side === "a" ? "bg-side-a" : "bg-side-b"}`} />
                    {row.label}
                    <span className="font-mono text-2xs text-muted-foreground">{row.side}</span>
                  </span>
                  <span className="num text-2xs text-muted-foreground">
                    {num(state.heart_rate).toFixed(0)} bpm
                  </span>
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-3">
                  <Meter
                    label="无氧池"
                    value={num(energy.fast)}
                    max={100}
                    display={num(energy.fast).toFixed(1)}
                    tone={row.side === "a" ? "a" : "b"}
                  />
                  <Meter
                    label="有氧池"
                    value={num(energy.slow)}
                    max={100}
                    display={num(energy.slow).toFixed(1)}
                    tone={row.side === "a" ? "a" : "b"}
                  />
                </div>
                <div className="mt-2.5 flex flex-wrap gap-1.5 text-2xs text-muted-foreground">
                  <span className="rounded border border-line px-1.5 py-0.5">
                    信心 {num(state.confidence).toFixed(2)}
                  </span>
                  <span className="rounded border border-line px-1.5 py-0.5">
                    压力 {num(state.pressure).toFixed(2)}
                  </span>
                  <span className="rounded border border-line px-1.5 py-0.5">
                    势头 {num(state.momentum).toFixed(2)}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-2xs text-muted-foreground">
        <span className="rounded border border-line bg-soft px-2 py-1">
          历史 {Array.isArray(m.history) ? m.history.length : 0} 分
        </span>
        <span className="rounded border border-line bg-soft px-2 py-1">
          对位 {m.matchup ? "已计算" : "未计算"}
        </span>
        <span className="font-mono">states.a · states.b</span>
      </div>
    </div>
  )
}
