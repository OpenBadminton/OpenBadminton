import { ui } from "@/lib/ui"
import type { ReactNode } from "react"
import { Link } from "react-router"
import { cn } from "@/lib/utils"
import { initialsOf } from "@/lib/format"
import { fixtureTime, resultPending } from "@/lib/fixtureTime"
import type {
  CompetitionSummary,
  DrawSummary,
  MatchSummary,
  PersonSummary,
  SeasonSummary,
  VenueSummary,
} from "@/lib/records"
import { competitionHref, fmtInt, matchHref, personHref, seasonHref, useLabels } from "@/lib/records"
import { currentLocale, t } from "@/lib/messages"

/**
 * Every entity list is a results sheet: one row per record, hairline between,
 * the name on the left and the figure that identifies it on the right.
 *
 * A card grid gave six kinds of record the same 4:3 box and turned each one's
 * own facts into a watermark. A row keeps the facts as content, survives a long
 * title, and lets 235,147 matches stay readable.
 */
export function RecordList({ children, className }: { children: ReactNode; className?: string }) {
  return <ul className={cn("record-list divide-y divide-line border-y border-line", className)}>{children}</ul>
}

export function RecordRow({
  to,
  lead,
  title,
  meta,
  trail,
  className,
}: {
  to: string
  lead?: ReactNode
  title: ReactNode
  meta?: ReactNode
  trail?: ReactNode
  className?: string
}) {
  return (
    <li>
      <Link
        to={to}
        className={cn(
          "group -mx-3 grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-3 transition-colors hover:bg-soft/70 sm:grid-cols-[3.5rem_minmax(0,1fr)_auto] sm:gap-x-4",
          className,
        )}
      >
        <span className="num min-w-0 text-xs leading-tight text-muted-foreground">{lead}</span>
        <div className="min-w-0">
          <div className="text-base font-medium leading-snug [overflow-wrap:anywhere]">{title}</div>
          {meta && <div className="mt-1 text-xs [overflow-wrap:anywhere] text-muted-foreground">{meta}</div>}
        </div>
        {trail && <div className="num pl-2 text-right text-sm leading-tight">{trail}</div>}
      </Link>
    </li>
  )
}

export function MatchRow({ m }: { m: MatchSummary }) {
  const { label } = useLabels()
  const slot = fixtureTime(m)
  const time = slot.time && m.extra?.start_estimated === true ? t("board.estimate", { time: slot.time }) : slot.time
  const completed = m.status === "completed" && m.games.length > 0 && m.games.every(g => !!g.winner_side)
  const status = resultPending(m, slot) ? t("browse.pending") : label("match", "status", m.status)
  const event = m.competition?.name || m.season?.competition?.name || m.season?.title
  return <li>
    <Link to={matchHref(m.match_id)} className="sheet-row">
      <div className="sheet-meta">
        <time>{[slot.day, time].filter(Boolean).join(" ")}</time>
        <span>{[event, label("match", "discipline", m.discipline), label("match", "round", m.round)].filter(Boolean).join(" · ")}</span>
        <span className="sheet-state">{!m.games.length && m.score_raw ? m.score_raw : status}</span>
      </div>
      {(["a", "b"] as const).map(side => {
        const team = side === "a" ? m.side_a : m.side_b
        const won = m.winner_side === side
        return <div className="sheet-team" data-won={won} key={side}>
          <span className="sheet-country">{[...new Set(team.persons.map(p => p.country_code).filter(Boolean))].join("/")}</span>
          <span className="sheet-names">{team.persons.map(p => (currentLocale() === "zh-Hans" && p.name_zh) || p.name).join(" / ") || t("board.missing")}</span>
          {m.games.map(g => <span className="sheet-game" data-win={g.winner_side === side} key={g.game_no}>{g[side]}</span>)}
          {completed && <strong>{m.games.filter(g => g.winner_side === side).length}</strong>}
          {won && <span className="sr-only">{t("board.winner")}</span>}
        </div>
      })}
    </Link>
  </li>
}

export function SeasonRow({ s }: { s: SeasonSummary }) {
  const { label } = useLabels()
  const brand = s.competition?.name?.trim()
  const bare = /^\d{4}(\/\d{2,4})?$/.test(s.title.trim())
  const title = bare && brand ? brand : s.title
  const span = [s.start_date?.slice(5).replace("-", "."), s.end_date?.slice(5).replace("-", ".")]
    .filter(Boolean)
    .join("–")
  const meta = [bare ? s.title : brand, s.host_country, span, s.tier ? label("season", "tier", s.tier) : null]
    .filter(Boolean)
    .join(" · ")

  return (
    <RecordRow
      to={seasonHref(s.season_id)}
      lead={<span className="sheet-year">{s.start_date?.slice(0, 4) ?? "—"}</span>}
      title={title}
      meta={meta}
      trail={
        <>
          {s.match_count ? t("browse.games", { n: fmtInt(s.match_count) }) : <span className="text-muted-foreground">{t("browse.noMatches")}</span>}
        </>
      }
    />
  )
}

const STAGE_LABEL: Record<string, string> = {
  main: ui("mainDraw"),
  qualification: ui("qualifying"),
  group: ui("group"),
  consolation: ui("consolation"),
}

export function DrawRow({ d }: { d: DrawSummary }) {
  const { label } = useLabels()
  const se = d.season
  const stage = STAGE_LABEL[d.stage] ?? d.stage
  // 一个赛事在一次办赛里有正赛、资格赛两张签，标题要把它们分开；
  // 签表自己的名字（"MD – Qualification"）只当左侧的项目列，不参与标题。
  const brand = se?.competition?.name ?? d.name
  const title = stage && stage !== ui("mainDraw") ? `${brand} · ${stage}` : brand
  const meta = [se?.start_date?.slice(0, 4), d.size ? ui("drawOf", d.size) : null, label("match", "discipline", d.discipline)]
    .filter(Boolean)
    .join(" · ")

  return (
    <RecordRow
      to={`/draws/${d.draw_id}`}
      lead={<span className="font-mono">{d.discipline}</span>}
      title={title}
      meta={meta}
      trail={
        <>
          {d.match_count} <span className="text-muted-foreground">{ui("matches")}</span>
        </>
      }
    />
  )
}

const LEVEL_LABEL: Record<string, string> = {
  international: ui("international"),
  national: ui("national"),
  regional: ui("regional"),
  amateur: ui("amateur"),
  club: ui("club"),
  invitational: ui("invitational"),
  school: ui("school"),
}

export function CompetitionRow({ c }: { c: CompetitionSummary }) {
  const { label } = useLabels()
  const from = c.first_start_date?.slice(0, 4)
  const to = c.latest_start_date?.slice(0, 4)
  const era = from ? (to && to !== from ? `${from}–${to.slice(2)}` : from) : "—"
  const meta = [label("competition", "kind", c.kind), LEVEL_LABEL[c.level] ?? c.level, c.governing_body]
    .filter(Boolean)
    .join(" · ")

  return (
    <RecordRow
      to={competitionHref(c.competition_id)}
      lead={era}
      title={c.name || "—"}
      meta={meta}
      trail={
        <>
          {t("browse.editions", { n: c.season_count })}
        </>
      }
    />
  )
}

export function PlayerRow({ p }: { p: PersonSummary }) {
  const { label } = useLabels()
  const record = p.record
  const athlete = p.athlete
  const meta = [currentLocale() === "zh-Hans" ? p.name_zh?.trim() : null, p.country_code, athlete?.handedness ? label("person", "handedness", athlete.handedness) : null]
    .filter(Boolean)
    .join(" · ")

  return (
    <li>
      <Link
        to={personHref(p.person_id)}
        className="group -mx-3 grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2.5 transition-colors hover:bg-soft/70 sm:grid-cols-[3.5rem_minmax(0,1fr)_auto] sm:gap-x-4"
      >
        <span aria-hidden="true" className="grid size-8 place-items-center rounded-full bg-soft text-2xs font-medium text-muted-foreground">
          {initialsOf(p.name)}
        </span>
        <div className="min-w-0">
          <div className="text-base font-medium leading-snug [overflow-wrap:anywhere]">{p.name}</div>
          <div className="mt-1 text-xs [overflow-wrap:anywhere] text-muted-foreground">{meta}</div>
        </div>
        <div className="num text-right text-xs text-muted-foreground">
          {record ? (
            <>
              <span className="block text-sm font-medium text-foreground">{t("browse.record", { won: record.won, lost: record.lost })}</span>
              {record.won + record.lost > 0 && <span className="block pt-1">{t("browse.winRate", { rate: Math.round(100 * record.won / (record.won + record.lost)) })}</span>}
            </>
          ) : (
            "—"
          )}
        </div>
      </Link>
    </li>
  )
}

const KIND_LABEL: Record<string, string> = {
  arena: ui("arena"),
  hall: ui("venue"),
  stadium: ui("stadium"),
  outdoor: ui("outdoorCourt"),
  other: ui("other"),
}

export function VenueRow({ v }: { v: VenueSummary }) {
  const meta = [v.city, v.kind ? (KIND_LABEL[v.kind] ?? v.kind) : null, v.indoor == null ? null : v.indoor ? ui("indoor") : ui("outdoor")]
    .filter(Boolean)
    .join(" · ")

  return (
    <RecordRow
      to={`/venues/${v.venue_id}`}
      lead={<span className="font-mono">{v.country_code ?? "—"}</span>}
      title={v.name}
      meta={meta}
      trail={v.capacity ? (
        <>
          {v.capacity.toLocaleString("en-US")} <span className="text-muted-foreground">{ui("seats")}</span>
        </>
      ) : undefined}
    />
  )
}
