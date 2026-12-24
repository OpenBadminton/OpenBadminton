import { ui } from "@/lib/ui"
import { Link } from "react-router"
import { cn } from "@/lib/utils"
import type { MatchDetail, MatchSummary, Side } from "@/lib/records"
import { fmtDate, personHref, useLabels } from "@/lib/records"
import { fixtureTime, resultPending } from "@/lib/fixtureTime"
import { t } from "@/lib/messages"
import { CountryTag, WinnerSquare } from "./bits"

type SheetMatch = MatchSummary | MatchDetail
type Score = { a: number; b: number; winner_side: Side | null }

/** Summary rows carry {a,b}; a full record carries {side_a_points,side_b_points}. */
function toScores(games: SheetMatch["games"]): Score[] {
  const rows = games as unknown as {
    a?: number
    b?: number
    side_a_points?: number
    side_b_points?: number
    winner_side: Side | null
  }[]
  return rows.map((g) => ({
    a: g.a ?? g.side_a_points ?? 0,
    b: g.b ?? g.side_b_points ?? 0,
    winner_side: g.winner_side,
  }))
}

/**
 * 记分表：两方各一行，局分一列一局，最后一列是赢下的局数。
 * The only graphite surface on the public site (tone="court"): the score stops being a
 * watermark and becomes the content.
 */
export function ScoreSheet({
  m,
  tone = "paper",
  size = "md",
}: {
  m: SheetMatch
  tone?: "paper" | "court"
  size?: "md" | "lg"
}) {
  const { label } = useLabels()
  const games = toScores(m.games)
  // A retired game may carry a winner without having reached game point.
  const retired = m.status === "retired"
  const result = (s: Side) => retired
    ? m.winner_side === s ? "✓" : m.winner_side ? t("board.retiredShort") : ""
    : games.filter((g) => g.winner_side === s).length
  const big = size === "lg"
  const court = tone === "court"
  const slot = fixtureTime(m)
  const time = slot.time && m.extra?.start_estimated === true ? t("board.estimate", { time: slot.time }) : slot.time

  const sides = [
    { side: "a" as const, persons: m.side_a.persons, rank: m.side_a.pre_rank },
    { side: "b" as const, persons: m.side_b.persons, rank: m.side_b.pre_rank },
  ]

  return (
    <div className={cn(court && "on-court")}>
      <div
        className={cn(
          "flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-2xs",
          court ? "text-court-line/60" : "text-muted-foreground",
        )}
      >
        <span className="font-mono">
          {label("match", "discipline", m.discipline)} · {label("match", "round", m.round)}
        </span>
        <span className="num flex flex-wrap gap-x-2 text-sm">
          <span>{fmtDate(slot.day)}</span>
          {time && <strong className={court ? "text-court-line" : "text-foreground"}>{time}</strong>}
          {time && big && <span>{Intl.DateTimeFormat().resolvedOptions().timeZone}</span>}
        </span>
      </div>

      {games.length === 0 ? (
        <div className={cn("mt-4 space-y-3", big && "space-y-4")}>
          {sides.map(({ side, persons, rank }) => (
            <SideName
              key={side}
              side={side}
              persons={persons}
              rank={rank}
              winner={m.winner_side}
              court={court}
              big={big}
            />
          ))}
        </div>
      ) : (
        <div
          className={cn("mt-4 grid items-center gap-x-2", big ? "gap-y-1" : "gap-y-0.5")}
          style={{ gridTemplateColumns: `minmax(0,1fr) repeat(${games.length}, clamp(1.3rem, 5vw, 2.25rem)) ${retired ? "2.5rem" : "clamp(1.4rem, 6vw, 2.5rem)"}` }}
        >
          <span />
          {games.map((_, i) => (
            <span
              key={i}
              className={cn("num text-right font-mono text-2xs", court ? "text-court-line/60" : "text-muted-foreground")}
            >
              G{i + 1}
            </span>
          ))}
          <span
            className={cn(
              "num text-right font-mono text-2xs",
              court ? "text-court-line/60" : "text-muted-foreground",
            )}
          >
            {retired ? (m.winner_side ? null : t("board.retiredShort")) : ui("gamesShort")}
          </span>

          {sides.map(({ side, persons, rank }) => (
            <SideScore
              key={side}
              side={side}
              persons={persons}
              rank={rank}
              games={games}
              won={result(side)}
              winner={m.winner_side}
              court={court}
              big={big}
            />
          ))}
        </div>
      )}

      {games.length === 0 && (
        <p className={cn("mt-5 text-xs", court ? "text-court-line/65" : "text-muted-foreground")}>
          {m.score_raw ? (
            <>
              {ui("originalScore")}<span className="num font-mono">{m.score_raw}</span>
            </>
          ) : m.status === "scheduled" ? (
            resultPending(m, slot) ? t("board.pending") : time ? label("match", "status", m.status) : t("board.unknown")
          ) : (
            <>
              {label("match", "status", m.status)}
              <span className={cn("mx-1.5", court ? "text-court-line/30" : "text-muted-foreground/40")}>·</span>
              {ui("gameScoresUnavailable")}
            </>
          )}
        </p>
      )}
    </div>
  )
}

function SideName({
  side,
  persons,
  rank,
  winner,
  court,
  big,
}: {
  side: Side
  persons: { person_id: string; name: string; country_code?: string | null }[]
  rank?: number | null
  winner: Side | null
  court: boolean
  big: boolean
}) {
  const isWinner = winner === side
  const names = persons.map((p) => p.name).join(" / ")
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <WinnerSquare side={isWinner ? side : null} className={cn(big && "size-2")} />
      <div className="min-w-0">
        <div
          className={cn(
            "leading-snug [overflow-wrap:anywhere]",
            big ? "text-base sm:text-xl" : "text-base",
            isWinner ? "font-medium" : "font-normal",
            court ? (isWinner ? "text-court-line" : "text-court-line/70") : isWinner ? "text-foreground" : "text-foreground/75",
          )}
          title={names}
        >
          {persons.map((p, index) => (
            <span key={p.person_id} className="block sm:inline">
              {index > 0 && <span className="hidden sm:inline"> / </span>}
              <Link to={personHref(p.person_id)} className="underline decoration-current/30 underline-offset-4 hover:decoration-current">
                {p.name}
              </Link>
            </span>
          ))}
        </div>
        <div
          className={cn(
            "mt-0.5 flex flex-wrap items-center gap-1.5 text-2xs",
            court ? "text-court-line/60" : "text-muted-foreground",
          )}
        >
          <CountryTag code={persons[0]?.country_code} className={court ? "text-court-line/60" : ""} />
          <span aria-hidden="true">·</span>
          <span className="num">{rank != null ? ui("no", rank) : ui("unranked")}</span>
        </div>
      </div>
    </div>
  )
}

function SideScore({
  side,
  persons,
  rank,
  games,
  won,
  winner,
  court,
  big,
}: {
  side: Side
  persons: { person_id: string; name: string; country_code?: string | null }[]
  rank?: number | null
  games: Score[]
  won: number | string
  winner: Side | null
  court: boolean
  big: boolean
}) {
  const isWinner = winner === side
  return (
    <>
      <SideName side={side} persons={persons} rank={rank} winner={winner} court={court} big={big} />

      {games.map((g, i) => {
        const pts = side === "a" ? g.a : g.b
        return (
          <span
            key={i}
            className={cn(
              "num text-right leading-none",
              big ? "text-lg sm:text-xl" : "text-lg",
              g.winner_side === side
                ? court
                  ? "font-medium text-court-line"
                  : "font-medium text-foreground"
                : court
                  ? "text-court-line/60"
                  : "text-muted-foreground",
            )}
          >
            {pts}
          </span>
        )
      })}

      <span
        className={cn(
          "num text-right leading-none",
          big ? "text-lg sm:text-xl" : "text-lg",
          isWinner
            ? court
              ? "font-medium text-court-line"
              : "font-medium text-foreground"
            : court
              ? "text-court-line/60"
              : "text-muted-foreground",
        )}
      >
        {typeof won === "string" && won ? <span className="text-sm" aria-label={isWinner ? t("board.winner") : t("board.retired")}>{won}</span> : won}
      </span>
    </>
  )
}
