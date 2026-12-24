import type { ComponentType } from "react"
import { Link, Navigate, useParams } from "react-router"
import { CalendarDays, GitFork, MapPin, Swords, Trophy, Users } from "lucide-react"
import { usePageTitle } from "@/lib/format"
import { fmtInt, useCoverage } from "@/lib/records"
import {
  CompetitionsList,
  DrawsList,
  MatchesList,
  PersonsList,
  SeasonsList,
  VenuesList,
} from "./DataLists"

import { t } from "@/lib/messages"
import "./browse.css"

const DATA_TYPES = [
  { key: "match", icon: Swords, count: "matches" },
  { key: "person", icon: Users, count: "persons" },
  { key: "competition", icon: Trophy, count: "competitions" },
  { key: "season", icon: CalendarDays, count: "seasons" },
  { key: "draw", icon: GitFork, count: "draws" },
  { key: "venue", icon: MapPin, count: "venues" },
] as const

type DataKey = (typeof DATA_TYPES)[number]["key"]

const LISTS: Record<DataKey, ComponentType> = {
  season: SeasonsList,
  competition: CompetitionsList,
  draw: DrawsList,
  match: MatchesList,
  person: PersonsList,
  venue: VenuesList,
}

export default function Data() {
  const { type = "season" } = useParams()
  const active = DATA_TYPES.find((t) => t.key === type)
  const cov = useCoverage()
  usePageTitle(active ? t(`browse.${active.key}`) : t("browse.title"))
  if (!active) return <Navigate to="/data/season" replace />
  const List = LISTS[active.key]
  const coverage = cov.data
  return <div className="browse">
    <div className="browse-grid">
      <aside>
        <nav aria-label={t("browse.title")}>
          <h2>{t("browse.title")}</h2>
          <div className="browse-links">
            {DATA_TYPES.map(({ key, count, icon: Icon }) => (
              <Link key={key} to={`/data/${key}`} aria-current={key === active.key ? "page" : undefined}>
                <Icon size={16} strokeWidth={1.5} aria-hidden="true" />{t(`browse.${key}`)}
                <span>{coverage && fmtInt(coverage.counts[count])}</span>
              </Link>
            ))}
          </div>
          <a className="browse-api" href="/api">{t("browse.api")} →</a>
        </nav>
      </aside>
      <section aria-labelledby="data-section-title" className="browse-content">
        <div className="browse-head">
          <h1 id="data-section-title">{t(`browse.${active.key}`)}</h1>
          {coverage?.dateRange?.[1] && <span>{t("browse.until", { date: coverage.dateRange[1] })}</span>}
        </div>
        <List />
      </section>
    </div>
  </div>
}
