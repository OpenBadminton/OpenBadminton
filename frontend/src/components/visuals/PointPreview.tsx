import { enumLabel } from "./enums"
import { num, obj } from "./data"

const PHASES = ["serve_ready", "serve", "rally", "dead", "reset"]

export default function PointPreview({ example }: { example: unknown }) {
  const p = obj(example)
  const context = obj(p.context)
  const score = Array.isArray(context.score) ? context.score : [0, 0]
  const currentPhase = String(p.phase ?? "serve_ready")
  const activeIndex = Math.max(0, PHASES.indexOf(currentPhase))

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-line bg-soft/40 p-4">
        <div className="flex items-center justify-between">
          <span className="kicker text-2xs">阶段</span>
          <span className="num text-2xs text-muted-foreground">rally_no {num(p.rally_no)}</span>
        </div>
        <div className="mt-4 flex items-center">
          {PHASES.map((phase, i) => {
            const active = i === activeIndex
            const passed = i < activeIndex
            return (
              <div key={phase} className="flex flex-1 items-center last:flex-none">
                <div className="flex flex-col items-center gap-1.5">
                  <span
                    className={`grid size-6 place-items-center rounded-full border text-2xs font-mono ${
                      active
                        ? "border-foreground bg-foreground text-background"
                        : passed
                          ? "border-foreground/20 bg-soft text-foreground/70"
                          : "border-line bg-card text-muted-foreground"
                    }`}
                  >
                    {i + 1}
                  </span>
                  <span
                    className={`whitespace-nowrap text-2xs ${
                      active ? "font-medium text-foreground" : "text-muted-foreground"
                    }`}
                  >
                    {enumLabel("PointPhase", phase)}
                  </span>
                </div>
                {i < PHASES.length - 1 && (
                  <span
                    className={`mx-1 mb-5 h-px flex-1 ${
                      i < activeIndex ? "bg-foreground/40" : "bg-line"
                    }`}
                  />
                )}
              </div>
            )
          })}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-[1fr_1fr]">
        <div className="overflow-hidden rounded-xl bg-court text-court-line">
          <div className="court-grid px-5 py-5">
            <div className="flex items-center justify-between font-mono text-2xs uppercase tracking-wider opacity-65">
              <span>比分</span>
              <span>server · {enumLabel("Side", p.server)}</span>
            </div>
            <div className="mt-3 flex items-baseline justify-center gap-4">
              <span className="num text-5xl font-semibold leading-none">{num(score[0])}</span>
              <span className="num text-lg opacity-40">:</span>
              <span className="num text-5xl font-semibold leading-none">{num(score[1])}</span>
            </div>
            <div className="mt-4 flex flex-wrap justify-center gap-2 text-2xs">
              <span className="rounded-full border border-white/20 px-2 py-0.5">
                发球 {enumLabel("Side", p.server)}
              </span>
              <span className="rounded-full border border-white/20 px-2 py-0.5">
                接发 {enumLabel("Side", p.receiver)}
              </span>
              <span className="rounded-full border border-white/20 px-2 py-0.5">
                得分 {enumLabel("Side", p.winner)}
              </span>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <Row label="阶段" value={enumLabel("PointPhase", p.phase)} />
          <Row label="回合序号" value={String(num(p.rally_no))} />
          <Row label="结束原因" value={p.ended_by ? enumLabel("EndReason", p.ended_by) : "—"} />
          <Row label="得分方" value={p.winner ? enumLabel("Side", p.winner) : "—"} />
          <div className="mt-3 rounded-xl border border-line bg-soft/40 p-3">
            <div className="kicker mb-2 text-2xs">回合信息</div>
            <div className="grid grid-cols-2 gap-2 text-2xs">
              <div className="flex justify-between rounded-lg bg-card px-2.5 py-2">
                <span className="text-muted-foreground">拍数</span>
                <span className="num">{num(context.rally_length)}</span>
              </div>
              <div className="flex justify-between rounded-lg bg-card px-2.5 py-2">
                <span className="text-muted-foreground">已用</span>
                <span className="num">{num(context.elapsed).toFixed(1)} s</span>
              </div>
              <div className="col-span-2 flex justify-between rounded-lg bg-card px-2.5 py-2">
                <span className="text-muted-foreground">上一分</span>
                <span>{context.last_point ? enumLabel("Side", context.last_point) : "—"}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between rounded-lg border border-line bg-card px-3 py-2 text-2xs">
      <span className="text-muted-foreground">{label}</span>
      <span>{value}</span>
    </div>
  )
}
