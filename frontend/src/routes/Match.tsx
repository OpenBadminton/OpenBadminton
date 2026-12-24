import { ui } from "@/lib/ui"
import { Link, useParams } from "react-router"
import { ArrowRight } from "lucide-react"
import { cn } from "@/lib/utils"
import { usePageTitle } from "@/lib/format"
import type { Game, MatchDetail, Rules, Side, SideView } from "@/lib/records"
import { competitionHref, dataHref, effectiveRules, fmtRange, matchDuration, seasonHref, signed, useLabels, useMatch } from "@/lib/records"
import { ErrorBlock, LoadingBlock, NotFoundBlock } from "@/components/site/States"
import { Crumbs, SectionTitle, SideMark, WinnerSquare } from "@/components/ob/bits"
import { ScoreSheet } from "@/components/ob/ScoreSheet"
import { RawRecord, RecordPanel } from "@/components/ob/RecordPanel"
import { GroupedColumns, Panel, StatTile } from "@/components/ob/charts"

export default function Match() {
  const { id } = useParams()
  const res = useMatch(id)
  const { label } = useLabels()
  const m = res.data?.data
  usePageTitle(
    m ? `${m.side_a.persons.map((p) => p.name).join("/")} vs ${m.side_b.persons.map((p) => p.name).join("/")}` : ui("match"),
  )

  if (res.loading) return <LoadingBlock label={ui("loadingMatch")} />
  if (res.status === 404) return <NotFoundBlock title={ui("matchNotFound")} message={ui("couldNotFind", id)} backTo={dataHref("match")} backLabel={ui("backToMatches")} />
  if (res.error || !m) return <ErrorBlock message={res.error ?? ui("noData")} />

  const cp = m.competition
  const se = m.season
  const rules = effectiveRules(m)
  const duration = matchDuration(m)
  const pointsA = m.games.reduce((n, g) => n + g.side_a_points, 0)
  const pointsB = m.games.reduce((n, g) => n + g.side_b_points, 0)
  const maxMargin = m.games.length ? Math.max(...m.games.map((g) => Math.abs(g.side_a_points - g.side_b_points))) : null
  const hasGames = m.games.length > 0
  const hasElo = [m.side_a, m.side_b].some(
    (s) => s.pre_elo != null || s.post_elo != null || s.pre_rank != null,
  )
  const withRallies = m.games.filter((g) => g.rallies.length > 0)
  const aName = m.side_a.persons.map((p) => p.name).join(" / ") || "A"
  const bName = m.side_b.persons.map((p) => p.name).join(" / ") || "B"

  return (
    <div className="container-page pb-16 pt-8">
      <Crumbs
        items={[
          { label: ui("match"), to: dataHref("match") },
          ...(cp ? [{ label: cp.name, to: competitionHref(cp.competition_id) }] : []),
          ...(se ? [{ label: se.title, to: seasonHref(se.season_id) }] : []),
          { label: `${label("match", "discipline", m.discipline)} ${label("match", "round", m.round)}` },
        ]}
      />

      <h1 className="sr-only">
        {m.side_a.persons.map((p) => p.name).join(" / ")} vs {m.side_b.persons.map((p) => p.name).join(" / ")}
      </h1>

      <section className="on-court mt-6 rounded-xl bg-court px-4 py-6 text-court-line sm:px-8">
        <ScoreSheet m={m} size="lg" tone="court" />
      </section>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {m.status !== "scheduled" && <Meta label={ui("status")} value={label("match", "status", m.status)} />}
        <Meta label={ui("formatLabel")} value={fmtRules(rules)} />
        {duration != null && <Meta label={ui("duration")} value={ui("min", Math.round(duration))} />}
        {m.court && <Meta label={ui("court")} value={m.court} />}
        {hasGames && <Meta label={ui("gameScores")} value={ui("gamesLabelText", m.games.length)} />}
      </div>

      <div className="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-8">
          {hasGames && <section>
            <SectionTitle title={ui("keyStats")} />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatTile label={ui("totalPoints")} value={pointsA + pointsB} hint={`${pointsA} – ${pointsB}`} />
              <StatTile label={ui("biggestMargin")} value={maxMargin ?? "—"} unit={ui("pts")} hint={ui("inASingleGame")} />
              <StatTile
                label={ui("pointsPerGame")}
                value={Math.round((pointsA + pointsB) / m.games.length)}
                hint={ui("gamesLabelText", m.games.length)}
              />
              <StatTile label={ui("duration")} value={duration != null ? Math.round(duration) : "—"} unit={ui("minLabel")} />
            </div>
          </section>}

          <section>
            <SectionTitle title={ui("tournamentDetails")} />
            <div className="grid gap-3 sm:grid-cols-3">
              {cp && (
                <LinkCard
                  kicker={ui("tournament")}
                  title={cp.name}
                  meta={[label("competition", "kind", cp.kind), label("competition", "level", cp.level)].filter(Boolean).join(" · ")}
                  to={competitionHref(cp.competition_id)}
                />
              )}
              {se && (
                <LinkCard
                  kicker={ui("edition")}
                  title={se.title}
                  meta={[fmtRange(se.start_date, se.end_date), se.host_city].filter(Boolean).join(" · ")}
                  to={seasonHref(se.season_id)}
                />
              )}
              {m.event && (
                <LinkCard
                  kicker={ui("event")}
                  title={m.event.name}
                  meta={[
                    label("event", "discipline", m.event.discipline),
                    m.event.draw_size ? ui("drawOf", m.event.draw_size) : ui("drawSizeUnknown"),
                  ].join(" · ")}
                  to={dataHref("event")}
                />
              )}
            </div>
          </section>

          {(hasGames || m.status !== "scheduled") && <section>
            {hasGames ? (
              <Panel
                title={ui("gameScoresLabel")}
                aside={ui("dashedLinePointsGames", rules?.points_per_game ?? 21, m.games.length)}
              >
                <GroupedColumns
                  groups={m.games.map((g) => {
                    const winA = g.winner_side === "a"
                    const winB = g.winner_side === "b"
                    return {
                      label: `G${g.game_no}`,
                      a: g.side_a_points,
                      b: g.side_b_points,
                      title: ui("gameLabel", g.game_no, g.side_a_points, g.side_b_points),
                      sub: (
                        <span className={g.winner_side ? "text-foreground" : "text-muted-foreground"}>
                          <span className={cn(winA ? "font-semibold" : "text-muted-foreground")}>{g.side_a_points}</span>
                          <span className="mx-0.5 text-muted-foreground/50">–</span>
                          <span className={cn(winB ? "font-semibold" : "text-muted-foreground")}>{g.side_b_points}</span>
                        </span>
                      ),
                    }
                  })}
                  max={Math.max(21, rules?.points_per_game ?? 21, ...m.games.flatMap((g) => [g.side_a_points, g.side_b_points]))}
                  reference={rules?.points_per_game ?? 21}
                  aLabel={<span className="max-w-40 truncate">{aName}</span>}
                  bLabel={<span className="max-w-40 truncate">{bName}</span>}
                />
              </Panel>
            ) : (
              <Panel title={ui("gameScoresLabel")} aside={label("match", "status", m.status)}>
                <p className="py-10 text-center text-sm text-muted-foreground">
                  {m.score_raw ? ui("originalScoreLabel", m.score_raw) : ui("noGameScoresRecorded")}
                </p>
              </Panel>
            )}
          </section>}

          {hasElo && (
            <section>
              <SectionTitle title={ui("rankingAndElo")} aside={ui("beforeAfter")} />
              <div className="grid gap-3 sm:grid-cols-2">
                <EloCard side="a" v={m.side_a} winner={m.winner_side} />
                <EloCard side="b" v={m.side_b} winner={m.winner_side} />
              </div>
            </section>
          )}

          {withRallies.length > 0 && <Rallies m={m} />}

          <RawRecord data={m} title={ui("rawRecordWithRelatedData")} />
        </div>

        <div className="lg:sticky lg:top-20 lg:self-start">
          <RecordPanel entity="match" record={m} idField="match_id" externalIds={[]} api={`/api/matches/${m.match_id}`} />
        </div>
      </div>
    </div>
  )
}

function LinkCard({ kicker, title, meta, to }: { kicker: string; title: string; meta?: string; to: string }) {
  return (
    <Link to={to} className="lift group rounded-xl border border-line bg-card p-4">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-2xs text-muted-foreground">{kicker}</span>
        <ArrowRight className="size-3.5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </div>
      <div className="mt-2 line-clamp-2 min-h-[2.6em] text-sm font-medium leading-snug">{title}</div>
      {meta && <div className="mt-1 truncate text-2xs text-muted-foreground">{meta}</div>}
    </Link>
  )
}

function Meta({ label, value }: { label: string; value: string }) {
  const empty = value === "—" || value === ui("notRecorded")
  return (
    <span className="inline-flex items-baseline gap-1.5 rounded-full border border-line bg-card px-2.5 py-1 text-2xs">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("num", empty ? "text-muted-foreground" : "font-medium")}>{value}</span>
    </span>
  )
}

/** 0.4.0 用 rules 对象描述赛制，没有 score_format 枚举了。 */
function fmtRules(r?: Rules | null) {
  if (!r?.points_per_game) return "—"
  const games =
    r.games_to_win === 2 ? ui("bestOf3") : r.games_to_win === 3 ? ui("bestOf5") : r.games_to_win ? ui("firstToGames", r.games_to_win) : ""
  return [ui("points", r.points_per_game), games].filter(Boolean).join(" · ")
}

function Rallies({ m }: { m: MatchDetail }) {
  const { label } = useLabels()
  const withRallies = m.games.filter((g) => g.rallies.length > 0)
  return (
    <section>
      <SectionTitle title={ui("ralliesLabel")} aside={ui("ralliesServerWinnerAndRunningScore")} />
      {withRallies.map((g) => {
        return (
          <div key={g.game_id} className="space-y-3">
            <div className="flex items-baseline justify-between text-sm">
              <span className="font-medium">
                {ui("gameLabelText")}{g.game_no} {ui("recorded")}{g.rallies.length} / {g.side_a_points + g.side_b_points} {ui("pts")}
              </span>
              <span className="font-mono text-xs text-muted-foreground">{g.rallies[0].provenance.source_id}</span>
            </div>
            <RallyStrip g={g} />
            <div className="overflow-x-auto rounded-lg border border-line bg-card">
              <table className="w-full min-w-[520px] text-sm">
                <thead className="border-b border-line text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 font-medium">#</th>
                    <th className="px-4 py-2 font-medium">{ui("server")}</th>
                    <th className="px-4 py-2 font-medium">{ui("pointWinner")}</th>
                    <th className="px-4 py-2 text-right font-medium">{ui("score")}</th>
                    <th className="px-4 py-2 font-medium">{ui("endReason")}</th>
                    <th className="px-4 py-2 text-right font-medium">{ui("duration")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {g.rallies.map((r) => (
                    <tr key={r.rally_id}>
                      <td className="num px-4 py-2 text-muted-foreground">{r.rally_no}</td>
                      <td className="px-4 py-2">
                        <span className="inline-flex items-center gap-1.5">
                          <SideMark side={r.server_side} className="size-1.5" />
                          {label("rally", "server_side", r.server_side)}
                        </span>
                      </td>
                      <td className="px-4 py-2">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <SideMark side={r.winner_side} className="size-1.5" />
                          {label("rally", "winner_side", r.winner_side)}
                        </span>
                      </td>
                      <td className="num px-4 py-2 text-right font-medium">
                        {r.score_a ?? "—"} – {r.score_b ?? "—"}
                      </td>
                      <td className="px-4 py-2 text-muted-foreground">{r.end_reason ?? "—"}</td>
                      <td className="num px-4 py-2 text-right text-muted-foreground">{r.duration_s != null ? `${r.duration_s.toFixed(1)} s` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      })}
    </section>
  )
}

/** 一局的逐分条：每一分一个格，颜色是得分方；未记录的分用浅格占位，长度等于这一局的总分 */
function RallyStrip({ g }: { g: Game }) {
  const total = g.side_a_points + g.side_b_points
  const cells = Array.from({ length: total }, (_, i) => g.rallies.find((r) => r.rally_no === i + 1))
  return (
    <div className="rounded-lg border border-line bg-card px-4 py-3">
      <div className="flex gap-[3px]">
        {cells.map((r, i) => (
          <span
            key={i}
            title={r ? ui("pointTo", r.rally_no, r.winner_side.toUpperCase(), r.score_a, r.score_b) : ui("notRecordedLabel", i + 1)}
            className={cn(
              "h-5 min-w-0 flex-1 rounded-[2px]",
              r ? (r.winner_side === "a" ? "bg-side-a" : "bg-side-b") : "bg-soft",
            )}
          />
        ))}
      </div>
      <div className="num mt-2 flex justify-between text-2xs text-muted-foreground">
        <span>{ui("point1")}</span>
        <span className="inline-flex items-center gap-3">
          <span className="inline-flex items-center gap-1"><SideMark side="a" className="size-1.5" />{ui("pointToA")}</span>
          <span className="inline-flex items-center gap-1"><SideMark side="b" className="size-1.5" />{ui("pointToB")}</span>
          <span className="inline-flex items-center gap-1"><span className="size-1.5 rounded-full bg-soft ring-1 ring-line" />{ui("notRecordedLabelText")}</span>
        </span>
        <span>{ui("lastPoint", total)}</span>
      </div>
    </div>
  )
}

function EloCard({ side, v, winner }: { side: Side; v: SideView; winner: Side | null }) {
  const delta = v.elo_delta
  return (
    <div className="rounded-xl border border-line bg-card p-4">
      <div className="flex items-center gap-2 text-sm font-medium">
        <SideMark side={side} />
        <span className="truncate">{v.persons.map((p) => p.name).join(" /")}</span>
        {winner === side && (
          <span className="ml-auto inline-flex items-center gap-1.5 text-2xs text-muted-foreground">
            <WinnerSquare side={side} />
            {ui("w")}
          </span>
        )}
      </div>
      <div className="mt-4 flex items-end justify-between gap-4">
        <div>
          <div className="text-xs text-muted-foreground">Elo</div>
          <div className="num mt-0.5 text-base">
            <span className="text-muted-foreground">{v.pre_elo ?? "—"}</span>
            <span className="mx-1.5 text-muted-foreground">→</span>
            <span className="text-xl font-semibold">{v.post_elo ?? "—"}</span>
          </div>
        </div>
        <div className={cn("num text-xl font-semibold", delta == null ? "text-muted-foreground" : delta >= 0 ? "text-brand" : "text-side-b")}>
          {signed(delta)}
        </div>
      </div>
      <div className="num mt-3 border-t border-line pt-3 text-sm text-muted-foreground">
        {ui("preMatchRanking")}<b className="font-medium text-foreground">{v.pre_rank != null ? `#${v.pre_rank}` : "—"}</b>
        {v.seed != null && <> {ui("seedLabel")}{v.seed}</>}
      </div>
    </div>
  )
}
