import type { ComponentType } from "react"
import { Navigate, useParams } from "react-router"
import { usePageTitle } from "@/lib/format"
import { useCoverage } from "@/lib/records"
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

const LISTS = {
  season: SeasonsList,
  competition: CompetitionsList,
  draw: DrawsList,
  match: MatchesList,
  person: PersonsList,
  venue: VenuesList,
} satisfies Record<string, ComponentType>

export default function Data() {
  const { type = "season" } = useParams()
  const key = Object.hasOwn(LISTS, type) ? (type as keyof typeof LISTS) : null
  const coverage = useCoverage().data
  usePageTitle(key ? t(`browse.${key}`) : t("browse.title"))
  if (!key) return <Navigate to="/data/season" replace />
  const List = LISTS[key]
  return (
    <div className="browse">
      <section aria-labelledby="data-section-title" className="browse-content">
        <div className="browse-head">
          <h1 id="data-section-title">{t(`browse.${key}`)}</h1>
          {coverage?.dateRange?.[1] && <span>{t("browse.until", { date: coverage.dateRange[1] })}</span>}
        </div>
        <List />
      </section>
    </div>
  )
}
