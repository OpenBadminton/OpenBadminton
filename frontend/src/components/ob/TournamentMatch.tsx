import { useContext, useState } from "react"
import { Link } from "react-router"
import { cardDay, TournamentArt } from "@/lib/tournament"
import { fixtureTime, resultPending } from "@/lib/fixtureTime"
import { currentLocale, t } from "@/lib/messages"
import { matchHref, type MatchSummary, type Side } from "@/lib/records"
import "./tournament.css"

function matchLabel(m: MatchSummary, schedule: boolean) {
  const kind = (["MS", "WS", "MD", "WD", "XD"] as const).find(k => k === m.discipline)
  const round = m.round === "F" || m.round === "SF" || m.round === "QF" ? t(`board.${m.round}`) : m.round_raw || m.round
  const status = m.status === "walkover" || (m.status === "retired" && !m.winner_side) ? t(`board.${m.status}`)
    : ["cancelled", "canceled"].includes(m.status) ? t("board.cancelled") : ""
  return [kind ? t(`cards.${kind}`) : m.discipline, schedule && round, status].filter(Boolean).join(" · ")
}

export default function TournamentMatch({ match: m, showDay, schedule = false }: {
  match: MatchSummary; showDay: boolean; schedule?: boolean
}) {
  const slot = fixtureTime(m)
  const pending = resultPending(m, slot)
  const art = useContext(TournamentArt)
  const [failed, setFailed] = useState(false)
  const team = { a: m.side_a?.persons ?? [], b: m.side_b?.persons ?? [] }
  const size = m.discipline.endsWith("D") ? 2 : 1
  const portraits = !failed && team.a.length === size && team.b.length === size &&
    [...team.a, ...team.b].every(p => art?.face[p.person_id])
  const scored = m.status === "completed" && m.games?.length > 0 && m.games.every(g => g.winner_side)
  const sides: Side[] = m.winner_side === "b" ? ["b", "a"] : ["a", "b"]
  const estimate = m.extra?.start_estimated === true
  const stamp = estimate && slot.time ? t("board.estimate", { time: slot.time }) : slot.time
  return <Link to={matchHref(m.match_id)} data-match={m.match_id} className="ob-duel">
    <div className="ob-duel-label">
      <span>{matchLabel(m, schedule)}</span>
      {showDay && <time dateTime={slot.day}>{cardDay(slot.day)}</time>}
    </div>
    <div className="ob-duel-body">
      <div className="ob-teams">
        {sides.map(side => {
          const won = m.winner_side === side
          return <div key={side} className={won ? "ob-side ob-win" : "ob-side"}>
            {portraits && <span className="ob-faces">{team[side].map(p =>
              <img key={p.person_id} alt="" src={art?.face[p.person_id]} onError={() => setFailed(true)} />)}</span>}
            <span className="ob-names">{team[side].length ? team[side].map(p =>
              <span key={p.person_id}>{(currentLocale() === "zh-Hans" && p.name_zh) || p.name}</span>) : t("board.missing")}</span>
            {won && <span className="sr-only">{t("board.winner")}</span>}
            {m.status === "retired" ? <>
              {m.games?.map(g => <span className="num min-w-5 text-right" key={g.game_no}>{g[side]}</span>)}
              {m.winner_side && <span className="w-9 text-center text-sm" aria-label={won ? t("board.winner") : t("board.retired")}>{won ? "✓" : t("board.retiredShort")}</span>}
            </> : (won || scored) && <span className="ob-points">{scored ? m.games.filter(g => g.winner_side === side).length : "✓"}</span>}
          </div>
        })}
      </div>
      {!m.winner_side && m.status === "scheduled" && <div className="ob-slot">
        {stamp ? <time dateTime={String(m.extra?.start_utc)}>{stamp}</time> : !pending && t("board.unknown")}
        {pending && <small>{t("board.pending")}</small>}
      </div>}
    </div>
  </Link>
}
