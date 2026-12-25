import { ArrowRight } from "lucide-react"
import { Link } from "react-router"
import { useRecentTournaments } from "@/components/ob/TournamentBoard"
import { fixtureTime } from "@/lib/fixtureTime"
import { usePageTitle } from "@/lib/format"
import { currentLocale, t } from "@/lib/messages"
import { matchHref, type SideView } from "@/lib/records"
import { cardDay } from "@/lib/tournament"
import "./landing.css"

function teamName(side: SideView) {
  return side.persons.map(p => {
    if (currentLocale() === "zh-Hans" && p.name_zh) return p.name_zh
    // Use the capitalised family name when supplied, retaining compound names.
    const family = p.name.split(" ").filter(part => /^[A-Z][A-Z'-]+$/.test(part))
    return family.length ? family.map(part => part[0] + part.slice(1).toLowerCase()).join(" ") : p.name
  }).join(" / ")
}

function LatestResult() {
  const { events, retryAt, error } = useRecentTournaments()
  // The board ranks upcoming fixtures first. Pick the newest scored match, not the first event.
  const match = events?.flatMap(e => e.matches)
    .filter(m => m.status === "completed" && m.winner_side && m.games?.length && m.games.every(g => g.winner_side) &&
      m.side_a?.persons?.length && m.side_b?.persons?.length && fixtureTime(m).day)
    .sort((a, b) => fixtureTime(b).day.localeCompare(fixtureTime(a).day))[0]
  if (!match || error || retryAt) return null
  const [winner, other] = match.winner_side === "a" ? [match.side_a, match.side_b] : [match.side_b, match.side_a]
  const wins = match.games.filter(g => g.winner_side === match.winner_side).length
  const day = fixtureTime(match).day
  const kind = (["MS", "WS", "MD", "WD", "XD"] as const).find(k => k === match.discipline)
  return <Link className="landing-match" to={matchHref(match.match_id)}>
    <b>{match.competition?.name || match.season?.competition?.name || match.season?.title}</b>
    <time dateTime={day}>{cardDay(day)}</time>
    <span>{kind ? t(`cards.${kind}`) : match.discipline}</span>
    <b>{teamName(winner)}</b>
    <strong>{wins} – {match.games.length - wins}</strong>
    <span>{teamName(other)}</span>
  </Link>
}

export default function Landing() {
  usePageTitle()
  return <div className="landing">
    <div className="landing-stage">
      <div className="landing-copy">
        <h1>{t("landing.rally")}<br /><span>{t("landing.repeat")}</span></h1>
        <p>{t("landing.review")}<br />{t("landing.follow")}</p>
        <div className="landing-actions">
          <Link to="/my">{t("landing.my")}</Link>
          <Link to="/data">{t("landing.results")}<ArrowRight size={20} aria-hidden /></Link>
        </div>
      </div>
      <figure>
        <img width="1776" height="1365" fetchPriority="high" src="/liu-kaohsiung-2023.webp" alt={t("landing.photo")} />
        <figcaption>
          <span>LIU Kuang-heng　/　Kaohsiung Masters 2023</span>
          <span>Photo: Tony2803.tw　·　<a href="https://commons.wikimedia.org/wiki/File:劉廣珩2023高雄羽球大師賽.jpg">Wikimedia Commons</a>　·　<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>　·　{t("landing.changes")}</span>
        </figcaption>
      </figure>
    </div>
    <div className="landing-results">
      <Link to="/data">{t("landing.latest")}<ArrowRight size={20} aria-hidden /></Link>
      <LatestResult />
    </div>
  </div>
}
