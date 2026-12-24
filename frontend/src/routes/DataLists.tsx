import { playerQuery } from "@/lib/records"
import { ui } from "@/lib/ui"
import { useMemo, type ReactNode } from "react"
import { useSearchParams } from "react-router"
import { ChevronDown } from "lucide-react"
import { t } from "@/lib/messages"
import { cn } from "@/lib/utils"
import { useDebouncedParam } from "@/lib/params"
import { useCompetitions, useCoverage, useLabels, usePersonFacets, useSeason } from "@/lib/records"
import type { CompetitionSummary, DrawSummary, MatchSummary, PersonSummary, SeasonSummary, VenueSummary } from "@/lib/records"
import { ErrorBlock } from "@/components/site/States"
import { FeedFooter } from "@/components/ob/Masonry"
import { useFeed } from "@/lib/feed"
import { SearchInput } from "@/components/ob/SearchInput"
import {
  CompetitionRow,
  DrawRow,
  MatchRow,
  PlayerRow,
  RecordList,
  SeasonRow,
  VenueRow,
} from "@/components/ob/Rows"

/**
 * Filters sit on one hairline, like the tabs on a results sheet.
 * A pill per filter turned the top of every list into a row of buttons.
 */
function Tabs<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: ReactNode; count?: number }[]
}) {
  return (
    <div className="browse-tabs">
      {options.map((o) => {
        const active = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            aria-pressed={active}
            className={cn(
              "inline-flex items-center gap-1.5 border-b py-2 text-sm transition-colors",
              active ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {o.label}
            {o.count != null && <span className="num text-xs">{o.count}</span>}
          </button>
        )
      })}
    </div>
  )
}

function SelectControl({
  label,
  value,
  onChange,
  children,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  children: ReactNode
}) {
  return (
    <div className="relative">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        className={cn(
          "h-9 cursor-pointer appearance-none rounded-md border border-line bg-card pl-3 pr-8 text-sm outline-none transition-colors hover:border-foreground/20 focus-visible:border-brand/50",
          value ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  )
}

function FeedState({
  loading,
  count,
  error,
  empty,
}: {
  loading: boolean
  count: number
  error?: string
  empty: ReactNode
}) {
  if (count === 0 && loading) return <p className="py-10 text-center text-sm text-muted-foreground">{ui("loadingLabelText")}</p>
  if (count === 0 && error) return <ErrorBlock message={error} />
  if (count === 0) return <p className="py-14 text-center text-sm text-muted-foreground">{empty}</p>
  return null
}

export function MatchesList() {
  const [params, setParams] = useSearchParams()
  const discipline = params.get("discipline") ?? ""
  const year = params.get("year") ?? ""
  const round = params.get("round") ?? ""
  const season = params.get("season") ?? ""
  const query = params.get("q") ?? ""
  const selected = useSeason(season || undefined)
  const lookup = query.trim().replace(/巴黎奥运会|巴黎奥运|奥运会|奥运|巴黎|^Paris$/i, "Olympic Games")
  const results = selected.data?.data.matches?.filter(m => (!discipline || m.discipline === discipline) && (!round || m.round === round)) ?? []
  const { model, label } = useLabels()
  const cov = useCoverage()
  // Only offer disciplines the database actually has: the model enum contains
  // doubles, but this release may be singles only and would open an empty list.
  const modelDisciplines =
    model?.entities.find((e) => e.name === "match")?.fields.find((f) => f.name === "discipline")?.enum ?? []
  const present = cov.data?.disciplines ?? []
  const disciplines = present.length ? modelDisciplines.filter((d) => present.includes(d)) : modelDisciplines

  const set = (key: string, v: string) => {
    const next = new URLSearchParams(window.location.search)
    if (key === "year" || key === "q") next.delete("season")
    if (v) next.set(key, v)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  return (
    <div>
      <div className="browse-filters">
        <SearchInput value={query} onChange={v => set("q", v)} placeholder={t("browse.search")} ariaLabel={t("browse.search")} />
        <SelectControl label={t("browse.year")} value={year} onChange={v => set("year", v)}>
          <option value="">{t("browse.year")}</option>
          {yearsOf(cov.data?.dateRange).map(y => <option key={y} value={y}>{y}</option>)}
        </SelectControl>
        <SelectControl label={t("browse.round")} value={round} onChange={v => set("round", v)}>
          <option value="">{t("browse.round")}</option>
          {["F", "SF", "QF", "R16", "R32"].map(code => <option key={code} value={code}>{label("match", "round", code)}</option>)}
        </SelectControl>
        {!!params.size && <button type="button" className="browse-reset" onClick={() => setParams({}, { replace: true })}>{t("browse.clear")}</button>}
      </div>
      <Tabs
        value={discipline}
        onChange={v => set("discipline", v)}
        options={[
          { value: "", label: t("browse.all") },
          ...disciplines.map((d) => ({ value: d, label: d === "MS" || d === "WS" || d === "MD" || d === "WD" || d === "XD" ? t(`board.${d}`) : label("match", "discipline", d) })),
        ]}
      />

      {season ? <div className="mt-4">
        <button type="button" className="browse-choice" onClick={() => set("season", "")}>{selected.data?.data.title ?? query} ×</button>
        <FeedState loading={selected.loading} count={results.length} error={selected.error} empty={t("board.none")} />
        <RecordList>{results.map(m => <MatchRow key={m.match_id} m={m} />)}</RecordList>
      </div> : lookup ? <EditionChoices key={`${lookup}:${year}`} query={lookup} year={year} choose={id => set("season", id)} />
        : <MatchFeed discipline={discipline} year={year} round={round} />}
    </div>
  )
}

function EditionChoices({ query, year, choose }: { query: string; year: string; choose: (id: string) => void }) {
  const feed = useFeed<SeasonSummary>("/api/seasons", { q: query, year }, 48)
  return <div className="mt-4">
    <FeedState loading={feed.loading} count={feed.items.length} error={feed.error} empty={t("board.none")} />
    {!!feed.items.length && <p className="mb-2 text-sm text-muted-foreground">{t("browse.choose")}</p>}
    {feed.items.map(s => <button className="browse-choice" key={s.season_id} type="button" onClick={() => choose(s.season_id)}>
      {s.season_id === "01m7mjpa4zp2jkgx1yt1t0ff6m" ? t("browse.olympics") : s.title} · {s.host_country} · {s.start_date}
    </button>)}
    {!!feed.items.length && <FeedFooter loading={feed.loading} hasMore={feed.hasMore} error={feed.error} loaded={feed.items.length} total={feed.total} onLoad={feed.loadMore} />}
  </div>
}

function MatchFeed({ discipline, year, round }: { discipline: string; year: string; round: string }) {
  const { label } = useLabels()
  const feed = useFeed<MatchSummary>("/api/matches", { discipline, year, round }, 48)
  return (
      <div className="mt-4">
        <FeedState
          loading={feed.loading}
          count={feed.items.length}
          error={feed.error}
          empty={discipline ? ui("noMatchesFound", label("match", "discipline", discipline)) : ui("noMatchesRecordedYet")}
        />
        <RecordList>
          {feed.items.map((m) => (
            <MatchRow key={m.match_id} m={m} />
          ))}
        </RecordList>
        {feed.items.length > 0 && (
          <FeedFooter
            loading={feed.loading}
            hasMore={feed.hasMore}
            error={feed.error}
            loaded={feed.items.length}
            total={feed.total}
            onLoad={feed.loadMore}
          />
        )}
      </div>
  )
}

export function PersonsList() {
  const [params, setParams] = useSearchParams()
  const country = params.get("country") ?? ""
  const gender = params.get("gender") ?? ""
  const hand = params.get("handedness") ?? ""
  const { value: q, draft, setDraft } = useDebouncedParam("q")
  const { label } = useLabels()

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(window.location.search)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  const feed = useFeed<PersonSummary>("/api/persons", { q: playerQuery(q), country, gender, handedness: hand }, 60)
  const facets = usePersonFacets()
  const filtered = Boolean(q || country || gender || hand)

  const countryOptions = (facets.data?.data.countries ?? []).map((c) => ({
    value: c.code,
    label: `${c.code} · ${c.count}`,
  }))
  const genderOptions = (facets.data?.data.genders ?? []).map((g) => ({
    value: g.value,
    label: `${label("person", "gender", g.value)} · ${g.count}`,
  }))
  const handOptions = (facets.data?.data.handedness ?? []).map((h) => ({
    value: h.value,
    label: `${label("person", "handedness", h.value)} · ${h.count}`,
  }))

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={draft} onChange={setDraft} placeholder={ui("searchPlayers")} ariaLabel={ui("searchPlayers")} className="sm:max-w-72" />
        <div className="browse-facets flex flex-wrap items-center gap-2 sm:ml-auto">
          {filtered && <button type="button" className="browse-reset" onClick={() => { setDraft(""); setParams({}, { replace: true }) }}>{t("browse.clear")}</button>}
          <SelectControl label={ui("countryRegion")} value={country} onChange={(v) => set("country", v)}>
            <option value="">{ui("countryRegion")}</option>
            {countryOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </SelectControl>
          <SelectControl label={ui("gender")} value={gender} onChange={(v) => set("gender", v)}>
            <option value="">{ui("gender")}</option>
            {genderOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </SelectControl>
          <SelectControl label={ui("playingHand")} value={hand} onChange={(v) => set("handedness", v)}>
            <option value="">{ui("playingHand")}</option>
            {handOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </SelectControl>
        </div>
      </div>

      <div className="mt-4">
        <FeedState
          loading={feed.loading}
          count={feed.items.length}
          error={feed.error}
          empty={filtered ? ui("noMatchingPlayers") : ui("noPlayersRecordedYet")}
        />
        <RecordList>
          {feed.items.map((p) => (
            <PlayerRow key={p.person_id} p={p} />
          ))}
        </RecordList>
        {feed.items.length > 0 && (
          <FeedFooter
            loading={feed.loading}
            hasMore={feed.hasMore}
            error={feed.error}
            loaded={feed.items.length}
            total={feed.total}
            onLoad={feed.loadMore}
          />
        )}
      </div>
    </div>
  )
}

const COMPETITION_GROUP_KINDS: Record<string, string[] | null> = {
  "": null,
  international: ["world_tour", "superseries", "grand_prix", "olympic", "world_championship", "continental", "team_event"],
  multi_sport: ["multi_sport"],
  national: ["national_games", "national_championship", "regional"],
  league: ["league"],
  amateur: ["amateur_series", "invitational", "school"],
  other: ["other"],
}

const COMPETITION_GROUPS = [
  { key: "", label: ui("all") },
  { key: "international", label: ui("internationalLabel") },
  { key: "multi_sport", label: ui("multiSport") },
  { key: "national", label: ui("nationalLabel") },
  { key: "league", label: ui("league") },
  { key: "amateur", label: ui("commercialAmateur") },
  { key: "other", label: ui("other") },
] as const

const COMPETITION_SORTS = [
  { key: "latest", label: ui("latestEdition") },
  { key: "name", label: ui("name") },
  { key: "matches", label: ui("matchesPlayed") },
] as const

function competitionSearchText(c: CompetitionSummary) {
  return [c.name, ...(c.names ?? []).map((n) => n.value), c.governing_body ?? "", ...c.seasons]
    .join(" ")
    .toLowerCase()
}

export function CompetitionsList() {
  const [params, setParams] = useSearchParams()
  const q = params.get("q") ?? ""
  const group = params.get("group") ?? ""
  const sort = params.get("sort") ?? "latest"
  const res = useCompetitions()
  const rows = res.data?.data ?? []

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(window.location.search)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  const groupCounts = useMemo(() => {
    const counts: Record<string, number> = { "": rows.length }
    for (const g of COMPETITION_GROUPS) {
      if (!g.key) continue
      const kinds = COMPETITION_GROUP_KINDS[g.key]
      counts[g.key] = kinds ? rows.filter((c) => kinds.includes(c.kind)).length : 0
    }
    return counts
  }, [rows])

  const filtered = useMemo(() => {
    const text = q.trim().toLowerCase()
    const kinds = COMPETITION_GROUP_KINDS[group] ?? null
    const out = rows.filter((c) => {
      if (kinds && !kinds.includes(c.kind)) return false
      return !text || competitionSearchText(c).includes(text)
    })
    out.sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name, "zh-Hans")
      if (sort === "matches") return b.match_count - a.match_count || a.name.localeCompare(b.name, "zh-Hans")
      if (!a.latest_start_date && !b.latest_start_date) return a.name.localeCompare(b.name, "zh-Hans")
      if (!a.latest_start_date) return 1
      if (!b.latest_start_date) return -1
      return b.latest_start_date.localeCompare(a.latest_start_date)
    })
    return out
  }, [rows, q, group, sort])

  if (res.error) return <ErrorBlock message={res.error} />

  return (
    <div>
      <Tabs
        value={group}
        onChange={(v) => set("group", v)}
        options={COMPETITION_GROUPS.map((g) => ({ value: g.key, label: g.label, count: groupCounts[g.key] ?? 0 }))}
      />

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <SearchInput
          value={q}
          onChange={(v) => set("q", v)}
          placeholder={ui("searchTournamentsEGMalaysiaOpen")}
          ariaLabel={ui("searchTournaments")}
        />
        <SelectControl label={ui("sortBy")} value={sort} onChange={(v) => set("sort", v)}>
          {COMPETITION_SORTS.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </SelectControl>
      </div>

      <div className="mt-4">
        {res.loading && <p className="py-10 text-center text-sm text-muted-foreground">{ui("loadingLabelText")}</p>}
        {!res.loading && filtered.length === 0 && (
          <p className="py-14 text-center text-sm text-muted-foreground">{ui("noMatchingTournaments")}</p>
        )}
        <RecordList>
          {filtered.map((c) => (
            <CompetitionRow key={c.competition_id} c={c} />
          ))}
        </RecordList>
      </div>
    </div>
  )
}

function yearsOf(range?: [string, string]) {
  const start = Number(range?.[0]?.slice(0, 4))
  const end = Number(range?.[1]?.slice(0, 4))
  if (!start || !end || end < start) return []
  const out: string[] = []
  for (let y = end; y >= start; y--) out.push(String(y))
  return out
}

export function SeasonsList() {
  const { value: q, draft, setDraft } = useDebouncedParam("q")
  const [params, setParams] = useSearchParams()
  const year = params.get("year") ?? ""
  const cov = useCoverage()
  const years = yearsOf(cov.data?.dateRange)
  const feed = useFeed<SeasonSummary>("/api/seasons", { q, year }, 48)

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(window.location.search)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput
          value={draft}
          onChange={setDraft}
          placeholder={ui("searchEditionsTournamentsOrHosts")}
          ariaLabel={ui("searchEditions")}
          className="sm:max-w-80"
        />
        {years.length > 0 && (
          <SelectControl label={ui("year")} value={year} onChange={(v) => set("year", v)}>
            <option value="">{ui("allYears")}</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </SelectControl>
        )}
      </div>

      <div className="mt-4">
        <FeedState
          loading={feed.loading}
          count={feed.items.length}
          error={feed.error}
          empty={q || year ? ui("noMatchingEditions") : ui("noEditionsRecordedYet")}
        />
        <RecordList>
          {feed.items.map((s) => (
            <SeasonRow key={s.season_id} s={s} />
          ))}
        </RecordList>
        {feed.items.length > 0 && (
          <FeedFooter
            loading={feed.loading}
            hasMore={feed.hasMore}
            error={feed.error}
            loaded={feed.items.length}
            total={feed.total}
            onLoad={feed.loadMore}
          />
        )}
      </div>
    </div>
  )
}

export function DrawsList() {
  const { value: q, draft, setDraft } = useDebouncedParam("q")
  const [params, setParams] = useSearchParams()
  const discipline = params.get("discipline") ?? ""
  const cov = useCoverage()
  const disciplines = cov.data?.disciplines ?? []
  const { label } = useLabels()
  const feed = useFeed<DrawSummary>("/api/draws", { q, discipline }, 48)

  const set = (v: string) => {
    const next = new URLSearchParams(window.location.search)
    if (v) next.set("discipline", v)
    else next.delete("discipline")
    setParams(next, { replace: true })
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={draft} onChange={setDraft} placeholder={ui("searchDrawsTournamentsOrEditions")} ariaLabel={ui("searchDraws")} className="sm:max-w-80" />
      </div>
      <div className="mt-3">
        <Tabs
          value={discipline}
          onChange={set}
          options={[
            { value: "", label: t("browse.all") },
            ...disciplines.map((d) => ({ value: d, label: d === "MS" || d === "WS" || d === "MD" || d === "WD" || d === "XD" ? t(`board.${d}`) : label("match", "discipline", d) })),
          ]}
        />
      </div>

      <div className="mt-4">
        <FeedState
          loading={feed.loading}
          count={feed.items.length}
          error={feed.error}
          empty={q || discipline ? ui("noMatchingDraws") : ui("noDrawsRecordedYet")}
        />
        <RecordList>
          {feed.items.map((d) => (
            <DrawRow key={d.draw_id} d={d} />
          ))}
        </RecordList>
        {feed.items.length > 0 && (
          <FeedFooter
            loading={feed.loading}
            hasMore={feed.hasMore}
            error={feed.error}
            loaded={feed.items.length}
            total={feed.total}
            onLoad={feed.loadMore}
          />
        )}
      </div>
    </div>
  )
}

export function VenuesList() {
  const { value: q, draft, setDraft } = useDebouncedParam("q")
  const feed = useFeed<VenueSummary>("/api/venues", { q }, 48)

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput
          value={draft}
          onChange={setDraft}
          placeholder={ui("searchVenuesCitiesOrCountries")}
          ariaLabel={ui("searchVenues")}
          className="sm:max-w-80"
        />
      </div>

      <div className="mt-4">
        <FeedState
          loading={feed.loading}
          count={feed.items.length}
          error={feed.error}
          empty={q ? ui("noMatchingVenues") : ui("noVenuesRecordedYet")}
        />
        <RecordList>
          {feed.items.map((v) => (
            <VenueRow key={v.venue_id} v={v} />
          ))}
        </RecordList>
        {feed.items.length > 0 && (
          <FeedFooter
            loading={feed.loading}
            hasMore={feed.hasMore}
            error={feed.error}
            loaded={feed.items.length}
            total={feed.total}
            onLoad={feed.loadMore}
          />
        )}
      </div>
    </div>
  )
}
