import { currentLocale, t } from "@/lib/messages"
import { ui } from "@/lib/ui"
import { Link, useParams } from "react-router"
import { usePageTitle } from "@/lib/format"
import type { DrawEntry, MatchSummary } from "@/lib/records"
import { dataHref, useDraw } from "@/lib/records"
import { ErrorBlock, LoadingBlock, NotFoundBlock } from "@/components/site/States"
import { Crumbs, Facts, SectionTitle, WinnerSquare } from "@/components/ob/bits"
import { RawRecord } from "@/components/ob/RecordPanel"

const ROUND_ORDER: Record<string, number> = {
  OTHER: 0, Q: 1, GROUP: 2, R1: 3, R2: 4, R3: 5, R4: 6, R5: 7, R6: 8, R7: 9, R8: 10, QF: 11, SF: 12, F: 13,
}

// R16 是「1/8 决赛」：中文按"还剩几场"说，数字是参赛人数。
function roundLabel(raw: string): string {
  if (!raw) return "—"
  const low = raw.toLowerCase()
  if (low.includes("qual")) return ui("qualifying")
  if (low === "final" || low === "f") return ui("final")
  if (low === "sf" || low.includes("semi")) return ui("semifinal")
  if (low === "qf" || low.includes("quarter")) return ui("quarterfinal")
  const m = /^r(\d+)$/.exec(low)
  if (m) {
    const n = Number(m[1])
    if (n >= 4 && currentLocale() === "en") return t("board.round", { number: n })
    if (n >= 4) return ui("label1Final", n / 2)
  }
  return raw
}

const STAGE_LABEL: Record<string, string> = {
  main: ui("mainDraw"), qualification: ui("qualifying"), group: ui("group"), consolation: ui("consolation"),
}

/** 接口里是英文枚举；页面上不给用户看裸值。 */
const STRUCTURE_LABEL: Record<string, string> = {
  knockout: ui("singleElimination"),
  round_robin: ui("roundRobin"),
  group: ui("roundRobin"),
  consolation: ui("consolation"),
}

const ENTRY_STATUS: Record<string, string> = {
  entered: ui("placed"),
  bye: ui("bye"),
  withdrawn: ui("withdrawn"),
  pending: ui("tbd"),
  unassigned: ui("unplaced"),
  empty: ui("unplaced"),
}

export default function Draw() {
  const { id } = useParams()
  const res = useDraw(id)
  const d = res.data?.data
  usePageTitle(d ? ui("draw", d.name) : ui("draws"))

  if (res.loading) return <LoadingBlock label={ui("loadingDraw")} />
  if (res.status === 404) return <NotFoundBlock title={ui("drawNotFound")} message={ui("couldNotFind", id)} backTo={dataHref("draw")} backLabel={ui("backToDraws")} />
  if (res.error || !d) return <ErrorBlock message={res.error ?? ui("noData")} />

  // 按轮次分列，列的顺序来自签表自己的 rounds（R128 → … → Final）。
  const byRound = new Map<string, MatchSummary[]>()
  for (const m of d.matches) {
    const key = m.round_raw ?? m.round
    const list = byRound.get(key) ?? []
    list.push(m)
    byRound.set(key, list)
  }
  const order = (d.rounds ?? []).filter((r) => byRound.has(r))
  const rounds = order.length > 0 ? order : [...byRound.keys()].sort((a, b) => (ROUND_ORDER[a] ?? 0) - (ROUND_ORDER[b] ?? 0))
  const firstCount = Math.max(1, ...rounds.map((r) => byRound.get(r)?.length ?? 0), (d.size ?? 0) / 2)
  const byes = d.entries.filter((e) => e.status === "bye").length
  const seeds = d.entries.filter((e) => e.seed).length

  return (
    <div className="container-page pb-16 pt-8">
      <Crumbs items={[{ label: ui("draws"), to: dataHref("draw") }, { label: d.name }]} />

      <header className="mt-6">
        <h1 className="display-lg">
          {d.name} <span className="text-muted-foreground">{ui("draws")}</span>
        </h1>
        <p className="mt-2 text-base text-muted-foreground">
          {STAGE_LABEL[d.stage] ?? d.stage} · {d.discipline} · {d.size ? ui("drawOf", d.size) : ui("drawSizeUnknown")}
        </p>
      </header>

      <Facts
        className="mt-6"
        items={[
          { label: ui("structure"), value: STRUCTURE_LABEL[d.structure] ?? d.structure },
          { label: ui("slots"), value: d.entries.length },
          { label: ui("bye"), value: byes },
          { label: ui("seed"), value: seeds },
          { label: ui("played"), value: d.matches.length },
          { label: ui("rounds"), value: rounds.length },
        ]}
      />

      <section className="mt-10">
        <SectionTitle title={ui("draws")} aside={ui("roundsSlots", rounds.length, d.entries.length)} />
        <Bracket rounds={rounds} byRound={byRound} firstCount={firstCount} />
      </section>

      <section className="mt-12">
        <SectionTitle title={ui("slots")} aside={`${d.entries.length}`} />
        <div className="mt-4 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
          {d.entries.slice(0, 64).map((e) => (
            <SlotRow key={e.slot} e={e} />
          ))}
        </div>
      </section>

      <div className="mt-10">
        <RawRecord data={d} />
      </div>
    </div>
  )
}

const COL_W = 220
const COL_GAP = 16
const ROW_H = 96
const ROW_GAP = 8
const ROW = ROW_H + ROW_GAP
const CARD_H = 84

// 每一场的中心 y：它占 span 行，取中点。
function centerY(pos: number, roundIndex: number): number {
  const span = 1 << roundIndex
  return ((pos - 1) * span + span / 2) * ROW
}

function Bracket({
  rounds,
  byRound,
  firstCount,
}: {
  rounds: string[]
  byRound: Map<string, MatchSummary[]>
  firstCount: number
}) {
  const width = rounds.length * (COL_W + COL_GAP)
  const height = firstCount * ROW
  const posOf = new Map<string, number>()
  rounds.forEach((r, ri) => {
    for (const m of byRound.get(r) ?? []) {
      posOf.set(`${ri}:${m.bracket_pos ?? 0}`, centerY(m.bracket_pos ?? 1, ri))
    }
  })

  const lines: string[] = []
  rounds.forEach((r, ri) => {
    if (ri === rounds.length - 1) return
    for (const m of byRound.get(r) ?? []) {
      const pos = m.bracket_pos ?? 1
      const parentPos = Math.ceil(pos / 2)
      const y1 = centerY(pos, ri)
      const y2 = posOf.get(`${ri + 1}:${parentPos}`)
      if (y2 === undefined) continue
      const x1 = ri * (COL_W + COL_GAP) + COL_W
      const x2 = (ri + 1) * (COL_W + COL_GAP)
      const mid = x1 + (x2 - x1) / 2
      lines.push(`M${x1},${y1} H${mid} V${y2} H${x2}`)
    }
  })

  if (rounds.length === 0) {
    return <p className="mt-4 text-sm text-muted-foreground">{ui("noMatchesHaveBeenImportedFor")}</p>
  }

  return (
    <div className="mt-4 overflow-x-auto pb-2">
      <div className="relative" style={{ width }}>
        <div className="flex gap-4 pb-3">
          {rounds.map((r) => (
            <div key={r} className="shrink-0" style={{ width: COL_W }}>
              <span className="text-2xs text-muted-foreground">{roundLabel(r)}</span>
              <span className="ml-1.5 font-mono text-2xs text-muted-foreground/60">{r}</span>
            </div>
          ))}
        </div>

        <div className="relative" style={{ height, marginTop: 4 }}>
          <svg className="pointer-events-none absolute left-0 top-0" width={width} height={height} aria-hidden="true">
            {lines.map((p, i) => (
              <path key={i} d={p} fill="none" stroke="currentColor" strokeWidth={1.2} className="text-muted-foreground/45" />
            ))}
          </svg>

          {rounds.map((r, ri) => (
            <div
              key={r}
              className="absolute top-0"
              style={{ left: ri * (COL_W + COL_GAP), width: COL_W, height }}
            >
              {[...(byRound.get(r) ?? [])].map((m) => (
                <div
                  key={m.match_id}
                  className="absolute"
                  style={{ top: centerY(m.bracket_pos ?? 1, ri) - CARD_H / 2, height: CARD_H, width: COL_W }}
                >
                  <MatchCell m={m} />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function MatchCell({ m }: { m: MatchSummary }) {
  const aWin = m.winner_side === "a"
  const bWin = m.winner_side === "b"
  return (
    <Link
      to={`/matches/${m.match_id}`}
      className="block h-[84px] w-full overflow-hidden rounded-md border border-line bg-card px-3 py-2 text-xs transition-colors hover:bg-soft/60"
    >
      <div className="flex items-center gap-1.5">
        <WinnerSquare side={aWin ? "a" : null} />
        <span className={`truncate ${aWin ? "font-medium" : "text-muted-foreground"}`}>{sideNames(m.side_a)}</span>
      </div>
      <div className="mt-0.5 flex items-center gap-1.5">
        <WinnerSquare side={bWin ? "b" : null} />
        <span className={`truncate ${bWin ? "font-medium" : "text-muted-foreground"}`}>{sideNames(m.side_b)}</span>
      </div>
      <div className="num mt-1 font-mono text-2xs text-muted-foreground">
        {m.games.length > 0
          ? m.games.map((g) => `${g.a}–${g.b}`).join("  ")
          : (m.score_raw ?? "")}
      </div>
    </Link>
  )
}

function sideNames(side: MatchSummary["side_a"]): string {
  const persons = side.persons ?? []
  if (persons.length === 0) return "—"
  return persons.map((p) => p.name ?? "—").join(" / ")
}

function SlotRow({ e }: { e: DrawEntry }) {
  const bye = e.status === "bye"
  const names = (e.persons ?? []).map((p) => p.name).filter(Boolean).join(" / ")
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-line py-2 text-sm">
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="num w-6 shrink-0 font-mono text-2xs text-muted-foreground">{e.slot}</span>
        {e.seed && <span className="shrink-0 font-mono text-2xs text-muted-foreground">#{e.seed}</span>}
        <span className={bye ? "truncate text-muted-foreground" : "truncate"}>{bye ? ui("bye") : names || ui("unplaced")}</span>
      </span>
      <span className="shrink-0 text-2xs text-muted-foreground">{ENTRY_STATUS[e.status] ?? e.status}</span>
    </div>
  )
}
