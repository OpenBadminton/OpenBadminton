import { currentLocale } from "./messages"
import { useMemo } from "react"
import { displayModel, englishLabel } from "./recordLabels"
import { ui } from "@/lib/ui"
import { createContext, createElement, useContext, type ReactNode } from "react"
import { useAllPages, useApi } from "./api"

/* ── Types: canonical 0.9.0, the same shape /api/matches etc. return ─────── */

export type Side = "a" | "b"
export type CoverageStatus = "ok" | "partial" | "unavailable" | "not_applicable"

export interface Provenance {
  source_id: string
  source_record_id?: string | null
  changeset_id?: string | null
  retrieved_at?: string | null
  evidence?: unknown[]
}

export interface BaseRecord {
  provenance: Provenance
  coverage: Record<string, CoverageStatus>
  [key: string]: unknown
}

/** A name written in one language; `kind` distinguishes canonical / alias / variant / nickname. */
export interface NameEntry {
  value: string
  lang: string
  script?: string | null
  kind: string
}

/** The athlete profile nested inside a person; null when the person is not an athlete. */
export interface AthleteProfile {
  person_id: string
  level: string
  playing_status: string
  handedness?: string | null
  height_cm?: number | null
  weight_kg?: number | null
  disciplines?: string[]
  career_start_year?: number | null
  retired_year?: number | null
  bwf_id?: string | null
  national_team?: boolean | null
  provenance?: Provenance
  coverage?: Record<string, CoverageStatus>
}

/** One person as resolved inside a match side, draw slot or search hit. */
export interface PersonRef {
  person_id: string
  name: string
  name_zh?: string | null
  country_code?: string | null
  athlete?: boolean
  unresolved?: boolean
}

export interface SideView {
  person_ids: string[]
  persons: PersonRef[]
  org_id?: string | null
  seed?: number | null
  pre_rank?: number | null
  pre_elo?: number | null
  post_elo?: number | null
  elo_delta?: number
}

export interface CompetitionRef {
  competition_id: string
  name: string
  kind: string
  level: string
  /** View: the governing body's resolved name. */
  governing_body?: string
}

export interface SeasonRef {
  season_id: string
  competition_id: string
  title: string
  tier?: string | null
  start_date?: string | null
  end_date?: string | null
  status?: string | null
  host_country?: string | null
  host_city?: string | null
  venue?: string | null
  competition?: CompetitionRef | null
}

export interface Category {
  gender?: string | null
  age_min?: number | null
  age_max?: number | null
  level?: string | null
  combined_age_min?: number | null
  para_classes?: string[] | null
}

export interface EventRef {
  event_id: string
  season_id: string
  discipline: string
  name: string
  category?: Category
  draw_size?: number | null
  format_id?: string | null
}

export interface Rules {
  games_to_win: number
  points_per_game: number
  win_by?: number
  cap?: number | null
  interval_at?: number | null
  change_ends?: boolean | null
  note?: string | null
}

export interface Format extends BaseRecord {
  format_id: string
  name: string
  rules?: Rules | null
  structure: string
  team?: Record<string, unknown> | null
}

/** Extra match-level fields live in `extra` on the 0.9.0 record. */
export interface MatchExtra {
  time?: string | null
  duration_min?: number | null
  relay?: boolean
  notes?: string | null
  [key: string]: unknown
}

/** One game row in a list/search summary: just what a score sheet prints. */
export interface GameScore {
  game_no: number
  a: number
  b: number
  winner_side: Side | null
  status?: string | null
  score_raw?: string | null
  duration_min?: number | null
}

export interface MatchSummary {
  match_id: string
  event_id: string
  tie_id?: string | null
  tie_order?: number | null
  discipline: string
  round: string
  round_raw?: string | null
  group?: string | null
  date?: string | null
  status: string
  winner_side: Side | null
  score_raw?: string | null
  rules?: Rules | null
  draw_id?: string | null
  bracket_pos?: number | null
  venue_id?: string | null
  venue?: string | null
  court?: string | null
  umpire_person_id?: string | null
  extra?: MatchExtra
  side_a: SideView
  side_b: SideView
  games: GameScore[]
  event?: EventRef | null
  season?: SeasonRef | null
  competition?: CompetitionRef | null
  /** Present on /api/persons/{id} matches: which side the person played. */
  person_side?: Side
}

export interface Rally extends BaseRecord {
  rally_id: string
  game_id: string
  rally_no: number
  server_side: Side
  winner_side: Side
  score_a?: number | null
  score_b?: number | null
  end_reason?: string | null
  duration_s?: number | null
  media_id?: string | null
  t_start?: number | null
  t_end?: number | null
}

export interface Game extends BaseRecord {
  game_id: string
  match_id: string
  game_no: number
  side_a_points: number
  side_b_points: number
  winner_side: Side | null
  status: string
  score_raw: string
  duration_min?: number | null
  rallies: Rally[]
}

export interface Competition extends BaseRecord {
  competition_id: string
  name: string
  names?: NameEntry[]
  level: string
  kind: string
  organizer_org_ids?: string[]
  governing_body_org_id?: string | null
  /** View: the governing body's resolved name. */
  governing_body?: string
  bwf_id?: string | null
  wikidata_id?: string | null
  default_format_id?: string | null
}

export interface Season extends BaseRecord {
  season_id: string
  competition_id: string
  title: string
  tier?: string | null
  start_date?: string | null
  end_date?: string | null
  host_country?: string | null
  host_city?: string | null
  venue?: string | null
  prize_money?: { amount: number; currency: string } | null
  status: string
  bwf_id?: string | null
  bwf_code?: string | null
  wikidata_id?: string | null
  organizer_org_ids?: string[]
  registration_url?: string | null
  results_url?: string | null
  venue_ids?: string[]
}

export interface Event extends BaseRecord {
  event_id: string
  season_id: string
  discipline: string
  name: string
  category?: Category
  draw_size?: number | null
  format_id?: string | null
}

export interface MatchDetail extends BaseRecord {
  match_id: string
  event_id: string
  tie_id?: string | null
  tie_order?: number | null
  discipline: string
  round: string
  round_raw?: string | null
  group?: string | null
  date?: string | null
  status: string
  winner_side: Side | null
  score_raw?: string | null
  rules?: Rules | null
  draw_id?: string | null
  bracket_pos?: number | null
  venue_id?: string | null
  venue?: string | null
  court?: string | null
  umpire_person_id?: string | null
  extra?: MatchExtra
  side_a: SideView
  side_b: SideView
  games: Game[]
  event?: EventRef | null
  season?: SeasonRef | null
  competition?: CompetitionRef | null
  /** View: the effective format when the match does not override the rules. */
  format?: Format | null
}

/** Match rules: the record's own override first, the event's format otherwise. */
export function effectiveRules(m: Pick<MatchSummary, "rules"> & { format?: Format | null }) {
  return m.rules ?? m.format?.rules ?? null
}

/** The 0.9.0 record keeps match time/duration in `extra`. */
export const matchDuration = (m: { extra?: MatchExtra }) => m.extra?.duration_min ?? null
export const matchTime = (m: { extra?: MatchExtra }) => m.extra?.time ?? null

export interface PersonDetail extends BaseRecord {
  person_id: string
  name: string
  sort_name?: string | null
  names: NameEntry[]
  gender?: string | null
  dob?: string | null
  birth_year?: number | null
  country_code?: string | null
  region?: string | null
  photo_url?: string | null
  photo_credit?: string | null
  status: string
  wikidata_id?: string | null
  is_minor?: boolean | null
  athlete?: AthleteProfile | null
  matches: MatchSummary[]
  record?: PersonRecord | null
}

/** Win/loss tally for one person, computed from their matches. */
export interface PersonRecord {
  played: number
  won: number
  lost: number
}

/** A person with no matches has an empty record; render it as 0-0, not blank. */
export const EMPTY_PERSON_RECORD: PersonRecord = { played: 0, won: 0, lost: 0 }

export interface PersonSummary {
  person_id: string
  name: string
  name_zh?: string | null
  sort_name?: string | null
  gender?: string | null
  country_code?: string | null
  /** Portrait link; the image bytes are never stored in the record itself. */
  photo_url?: string | null
  status: string
  athlete?: AthleteProfile | null
  /** Absent when the person has no matches; the API used to send null here. */
  record?: PersonRecord | null
}

export interface CountryFacet {
  code: string
  count: number
}

export interface ValueFacet {
  value: string
  count: number
}

export interface PersonFacets {
  countries: CountryFacet[]
  genders: ValueFacet[]
  handedness: ValueFacet[]
}

export interface CompetitionSummary extends Competition {
  seasons: string[]
  season_count: number
  first_start_date?: string | null
  latest_season?: string | null
  latest_start_date?: string | null
  latest_status?: string | null
  latest_host_country?: string | null
  match_count: number
}

export interface DrawRef {
  draw_id: string
  event_id: string
  name: string
  stage: string
  structure?: string
  size?: number | null
  match_count: number
}

export interface SeasonWithMatches extends Season {
  events?: Event[]
  matches: MatchSummary[]
  draws?: DrawRef[]
}

/** One row of /api/seasons: the card view, without the fixture list. */
export interface SeasonSummary {
  season_id: string
  competition_id: string
  title: string
  tier?: string | null
  start_date?: string | null
  end_date?: string | null
  host_country?: string | null
  host_city?: string | null
  venue?: string | null
  venue_ids?: string[]
  status: string
  match_count: number
  event_count: number
  draw_count: number
  competition?: CompetitionRef | null
}

/** One row of /api/events: the grouping card. */
export interface EventSummary extends Event {
  match_count: number
  draw_count: number
  season?: SeasonRef | null
  competition?: CompetitionRef | null
}

export interface EventDetail extends Event {
  season?: Season | null
  competition?: CompetitionRef | null
  format?: Format | null
  draws: DrawDetail[]
  draw?: DrawDetail | null
  matches: MatchSummary[]
}

export interface CompetitionDetail extends Competition {
  seasons: SeasonWithMatches[]
}

export interface RecordMeta {
  schemaVersion: string
  source: string
  sample: boolean
  note?: string
  total?: number
  limit?: number
  offset?: number
}

export interface Envelope<T> {
  data: T
  meta: RecordMeta
}

export interface ModelField {
  name: string
  label: string
  type: string
  ref?: string
  required: boolean
  nullable: boolean
  enum?: string[]
  enumLabels?: Record<string, string>
  pattern?: string
  minimum?: number
  maximum?: number
  description?: string
  note?: string
}

export interface ModelEntity {
  name: string
  label: string
  plural: string
  idField: string
  parent?: string
  parentField?: string
  summary: string
  description: string
  externalIds: string[]
  fields: ModelField[]
  kind: "entity" | "object"
}

export interface RecordModel {
  version: string
  title: string
  description: string
  entities: ModelEntity[]
  objects: ModelEntity[]
  coverageStatuses: Record<CoverageStatus, string>
  roundOrder: string[]
  invariants: string[]
}

export interface CoverageView {
  release: string
  generatedAt: string
  disciplines: string[]
  dateRange: [string, string]
  counts: {
    persons: number
    competitions: number
    seasons: number
    events?: number
    draws?: number
    venues?: number
    matches: number
    games: number
    rallies: number
  }
  fields: { key: string; field: string; status: CoverageStatus; reason?: string }[]
  gaps: { key: string; label: string; status: CoverageStatus; reason?: string }[]
  sources: { source_id: string; name: string; records: number; url?: string; upstream?: string; notes?: string; version?: string; retrieved_at?: string }[]
  statuses: Record<CoverageStatus, string>
  note: string
}

/* ── API ──────────────────────────────────────────────────────────────── */

export const useMatches = (query = "") => useApi<Envelope<MatchSummary[]>>(`/api/matches${query}`)
export const useMatch = (id?: string) => useApi<Envelope<MatchDetail>>(id ? `/api/matches/${encodeURIComponent(id)}` : null)
export const usePersons = (query = "") => useApi<Envelope<PersonSummary[]>>(`/api/persons${query}`)
export const usePersonFacets = () => useApi<Envelope<PersonFacets>>("/api/persons/facets")
export const usePerson = (id?: string) => useApi<Envelope<PersonDetail>>(id ? `/api/persons/${encodeURIComponent(id)}` : null)
// The competitions page filters client-side, so it loads every page
// (legacy lists cap at LEGACY_PAGE rows per request).
export const useCompetitions = () => useAllPages<CompetitionSummary>("/api/competitions")
export const useCompetition = (id?: string) =>
  useApi<Envelope<CompetitionDetail>>(id ? `/api/competitions/${encodeURIComponent(id)}` : null)
export const useEvents = (query = "") => useApi<Envelope<EventSummary[]>>(`/api/events${query}`)
export const useEvent = (id?: string) => useApi<Envelope<EventDetail>>(id ? `/api/events/${encodeURIComponent(id)}` : null)
export const useCoverage = () => useApi<CoverageView>("/api/coverage")
export function useRecordModel() {
  const response = useApi<RecordModel>("/api/model")
  const data = useMemo(() => response.data && displayModel(response.data), [response.data])
  return { ...response, data }
}
export interface SearchResult {
  persons: PersonSummary[]
  competitions: CompetitionSummary[]
  matches: MatchSummary[]
  /** 每类只返回前 40 条，totals 是真实命中数。 */
  totals?: { persons: number; competitions: number; matches: number }
}

// Keep the input and URL intact; only resolve exact aliases at the API boundary.
export function playerQuery(input: string) {
  const query = input.trim()
  return /^(安赛龙|安賽龍|viktor\s+axelsen)$/i.test(query) ? "Viktor Axelsen" : query
}

export const useSearch = (q: string) =>
  useApi<Envelope<SearchResult>>(q.trim() ? `/api/search?q=${encodeURIComponent(playerQuery(q))}` : null)

/* ── Display labels from /api/model, shared by the whole app ─────────────── */

type Labeler = (entity: string, field: string, value: unknown) => string

const LabelContext = createContext<{ model?: RecordModel; label: Labeler }>({
  label: (_e, _f, v) => (v == null ? "—" : String(v)),
})

export function ModelProvider({ children }: { children: ReactNode }) {
  const { data } = useRecordModel()
  const label: Labeler = (entity, field, value) => {
    if (value == null || value === "") return "—"
    if (currentLocale() === "en") return englishLabel(field, String(value))
    const all = [...(data?.entities ?? []), ...(data?.objects ?? [])]
    const f = all.find((e) => e.name === entity)?.fields.find((x) => x.name === field)
    return f?.enumLabels?.[String(value)] ?? String(value)
  }
  return createElement(LabelContext.Provider, { value: { model: data, label } }, children)
}

export function useLabels() {
  return useContext(LabelContext)
}

/* ── Small helpers ────────────────────────────────────────────────────── */

export const matchHref = (id: string) => `/matches/${id}`
export const personHref = (id: string) => `/players/${id}`
export const competitionHref = (id: string, seasonId?: string) =>
  `/competitions/${id}${seasonId ? `#${seasonId}` : ""}`
export const seasonHref = (id: string) => `/seasons/${encodeURIComponent(id)}`
export const eventHref = (id: string) => `/events/${encodeURIComponent(id)}`

/** Canonical browser URL for one entity type. */
export const dataHref = (type: string) => `/data/${type}`

export function fmtDate(d?: string | null, opts: { year?: boolean } = {}) {
  if (!d) return "—"
  const [y, m, day] = d.split("-").map(Number)
  if (!y || !m || !day) return d
  if (currentLocale() === "en") {
    return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString("en-GB", {
      day: "numeric", month: "short", year: opts.year === false ? undefined : "numeric", timeZone: "UTC",
    })
  }
  return opts.year === false ? ui("period", m, day) : ui("periodLabel", y, m, day)
}

export function fmtRange(a?: string | null, b?: string | null) {
  if (!a) return "—"
  if (!b || a === b) return fmtDate(a)
  const [ya, ma] = a.split("-")
  const [yb, mb, db] = b.split("-")
  if (currentLocale() === "en") {
    if (ya === yb && ma === mb) return `${Number(a.slice(-2))}–${fmtDate(b)}`
    return `${fmtDate(a, { year: ya !== yb })} – ${fmtDate(b)}`
  }
  if (ya === yb && ma === mb) return ui("periodLabelText", fmtDate(a), Number(db))
  if (ya === yb) return ui("periodLabelTextText", fmtDate(a), Number(mb), Number(db))
  return `${fmtDate(a)} – ${fmtDate(b)}`
}

export function ageOn(dob?: string | null, on = new Date()) {
  if (!dob) return null
  const [y, m, d] = dob.split("-").map(Number)
  let age = on.getFullYear() - y
  if (on.getMonth() + 1 < m || (on.getMonth() + 1 === m && on.getDate() < d)) age--
  return age
}

export function signed(n?: number | null, digits = 0) {
  if (n == null) return "—"
  const v = n.toFixed(digits)
  return n > 0 ? `+${v}` : n < 0 ? `−${v.slice(1)}` : v
}

export const fmtInt = (n?: number | null) => (n == null ? "—" : n.toLocaleString("en-US"))

// ── Venues ──────────────────────────────────────────────────────────────

export interface VenueSummary {
  venue_id: string
  name: string
  kind?: string | null
  city?: string | null
  region?: string | null
  country_code?: string | null
  capacity?: number | null
  indoor?: boolean | null
}

export interface VenueSeasonRef {
  season_id: string
  title: string
  start_date?: string | null
  competition_id: string
  competition: string
}

export interface VenueDetail extends VenueSummary {
  names?: NameEntry[]
  address?: string | null
  lat?: number | null
  lon?: number | null
  capacity?: number | null
  opened_year?: number | null
  website?: string | null
  wikidata_id?: string | null
  seasons: VenueSeasonRef[]
}

/** /api/seasons/{id}: an edition with its fixtures, events and brackets. */
export interface SeasonDetail extends SeasonWithMatches {
  competition?: Competition | null
  venues?: VenueSummary[]
}

export const useSeason = (id?: string) => useApi<Envelope<SeasonDetail>>(id ? `/api/seasons/${encodeURIComponent(id)}` : null)

export const useVenues = (query = "") => useApi<Envelope<VenueSummary[]>>(`/api/venues${query}`)
export const useVenue = (id?: string) => useApi<Envelope<VenueDetail>>(id ? `/api/venues/${encodeURIComponent(id)}` : null)

// ── Draws ───────────────────────────────────────────────────────────────

export interface DrawEntry {
  slot: number
  seed?: number | null
  person_ids?: string[] | null
  org_id?: string | null
  status: string
  persons?: PersonRef[]
}

export interface DrawSummary extends BaseRecord {
  draw_id: string
  event_id: string
  name: string
  stage: string
  structure: string
  size?: number | null
  rounds?: string[] | null
  match_count: number
  /** View: the event's discipline. */
  discipline?: string
  event?: EventRef | null
  season?: SeasonRef | null
}

export interface DrawDetail extends DrawSummary {
  entries: DrawEntry[]
  matches: MatchSummary[]
}

export const useDraw = (id?: string) => useApi<Envelope<DrawDetail>>(id ? `/api/draws/${encodeURIComponent(id)}` : null)
