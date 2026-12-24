import { ui } from "@/lib/ui"
import { Link, useParams, useSearchParams } from "react-router"
import { usePageTitle } from "@/lib/format"
import { fixtureTime } from "@/lib/fixtureTime"
import { t } from "@/lib/messages"
import { competitionHref, dataHref, fmtDate, fmtRange, useLabels, useSeason, type MatchSummary } from "@/lib/records"
import { ErrorBlock, LoadingBlock, NotFoundBlock } from "@/components/site/States"
import { CountryTag, Crumbs, Facts, SectionTitle } from "@/components/ob/bits"
import TournamentMatch from "@/components/ob/TournamentMatch"
import { RawRecord, RecordPanel } from "@/components/ob/RecordPanel"

const STAGE_LABEL: Record<string, string> = {
  main: ui("mainDraw"),
  qualification: ui("qualifying"),
  group: ui("group"),
  consolation: ui("consolation"),
}

// Group by the displayed day, not the venue day. Keep every match, including
// undated fixtures and those without a confirmed start time.
function scheduleDays(matches: MatchSummary[]) {
  const days = new Map<string, { scheduled: boolean; rows: { match: MatchSummary; start: number }[] }>()
  for (const match of matches) {
    const { day, time } = fixtureTime(match)
    let group = days.get(day)
    if (!group) {
      group = { scheduled: false, rows: [] }
      days.set(day, group)
    }
    group.scheduled ||= match.status === "scheduled" || match.status === "live"
    group.rows.push({ match, start: time ? Date.parse(String(match.extra?.start_utc)) : Infinity })
  }
  for (const { rows } of days.values()) rows.sort((a, b) => a.start - b.start)
  return [...days].sort(([a, left], [b, right]) => {
    if (!a || !b) return a ? -1 : 1
    if (left.scheduled !== right.scheduled) return left.scheduled ? -1 : 1
    return left.scheduled ? a.localeCompare(b) : b.localeCompare(a)
  })
}

function Schedule({ matches }: { matches: MatchSummary[] }) {
  const [params, setParams] = useSearchParams()
  const present = new Set(matches.map(m => m.discipline))
  const disciplines = [...new Set(["MS", "WS", "MD", "WD", "XD", ...present])].filter(code => present.has(code))
  const selected = params.get("discipline") ?? ""
  const discipline = disciplines.includes(selected) ? selected : ""
  const rows = discipline ? matches.filter(m => m.discipline === discipline) : matches
  const choose = (code: string) => {
    const next = new URLSearchParams(params)
    if (code) next.set("discipline", code)
    else next.delete("discipline")
    setParams(next, { replace: true })
  }
  return (
    <section className="mt-6" id="schedule">
      <SectionTitle title={t("nav.schedule")} aside={ui("matchesLabelTextText", rows.length)} />
      {disciplines.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {["", ...disciplines].map(code => (
            <button key={code} type="button" aria-pressed={discipline === code} onClick={() => choose(code)}
              className="min-h-10 cursor-pointer rounded-full bg-soft px-2.5 text-sm font-medium aria-pressed:bg-[#00746b] aria-pressed:text-white">
              {code || t("browse.all")}
            </button>
          ))}
        </div>
      )}
      {!rows.length && <p className="border-y border-line py-8 text-center text-sm text-muted-foreground">{ui("noMatchesRecordedForThisEdition")}</p>}
      {scheduleDays(rows).map(([day, group]) => (
        <div key={day} className="ob-stop mt-5 border border-line">
          <h3 className="num flex items-baseline justify-between gap-2 px-4 py-3 font-semibold min-[1001px]:px-6">
            {day ? <time dateTime={day}>{fmtDate(day)}</time> : ui("dateUnknown")}
            <span className="text-xs font-normal text-muted-foreground">{group.rows.length}</span>
          </h3>
          {group.rows.map(({ match }) => <TournamentMatch key={match.match_id} match={match} showDay={false} schedule />)}
        </div>
      ))}
    </section>
  )
}

export default function Season() {
  const { id } = useParams()
  const res = useSeason(id)
  const { label } = useLabels()
  const s = res.data?.data
  const cp = s?.competition
  usePageTitle(s?.title ?? ui("edition"))

  if (res.loading) return <LoadingBlock label={ui("loadingEdition")} />
  if (res.status === 404)
    return <NotFoundBlock title={ui("editionNotFound")} message={ui("couldNotFind", id)} backTo={dataHref("season")} backLabel={ui("backToEditions")} />
  if (res.error || !s) return <ErrorBlock message={res.error ?? ui("noData")} />

  // Some editions only have a year for a title. Use the competition name instead.
  const brand = cp?.name?.trim()
  const bare = /^\d{4}(\/\d{2,4})?$/.test(s.title.trim())
  const title = bare && brand ? brand : s.title
  const cov = s.coverage ?? {}
  const events = s.events ?? []
  const draws = s.draws ?? []
  const venue = s.venues?.[0]

  return (
    <div className="container-page max-w-4xl pb-16 pt-6">
      <Crumbs
        items={[
          { label: ui("edition"), to: dataHref("season") },
          ...(cp ? [{ label: cp.name, to: competitionHref(cp.competition_id) }] : []),
          { label: s.title },
        ]}
      />

      <header className="mt-4">
        <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-3xl">{title}</h1>
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          {bare && <span className="num">{s.title}</span>}
          <a href="#tournament-details" className="hover:underline">{ui("tournamentDetails")}</a>
          {draws.length > 0 && <a href="#draws" className="hover:underline">{ui("draws")}</a>}
        </p>
      </header>

      <Schedule matches={s.matches} />

      <SectionTitle id="tournament-details" className="mt-10" title={ui("tournamentDetails")} />
      <Facts
        items={[
          { label: ui("date"), value: fmtRange(s.start_date, s.end_date), status: cov.start_date },
          { label: ui("level"), value: s.tier ? label("season", "tier", s.tier) : "—", status: cov.tier },
          {
            label: ui("host"),
            value: s.host_country ? (
              <span className="inline-flex items-center gap-2">
                <CountryTag code={s.host_country} />
                {s.host_city ?? ""}
              </span>
            ) : (
              "—"
            ),
            status: cov.host_city,
          },
          {
            label: ui("venue"),
            value: venue ? (
              <Link to={`/venues/${venue.venue_id}`} className="hover:underline">{venue.name}</Link>
            ) : (
              s.venue || "—"
            ),
            status: cov.venue,
          },
          { label: ui("match"), value: s.matches.length },
          { label: ui("event"), value: events.length },
          { label: ui("draws"), value: draws.length },
          {
            label: ui("prizeMoney"),
            value: s.prize_money ? `${s.prize_money.amount.toLocaleString("en-US")} ${s.prize_money.currency}` : "—",
            status: cov.prize_money,
          },
          { label: ui("status"), value: label("season", "status", s.status), status: cov.status },
        ]}
      />

      {events.length > 0 && (
        <section className="mt-8">
          <SectionTitle title={ui("event")} aside={`${events.length}`} />
          <ul className="divide-y divide-line border-y border-line">
            {events.map((ev) => (
              <li key={ev.event_id} className="grid grid-cols-[2.5rem_1fr] items-baseline gap-2 py-2.5 text-sm">
                <span className="font-mono text-2xs text-muted-foreground">{ev.discipline}</span>
                <span>{ev.name}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {draws.length > 0 && (
        <section className="mt-8">
          <SectionTitle id="draws" title={ui("draws")} aside={`${draws.length}`} />
          <ul className="divide-y divide-line border-y border-line">
            {draws.map((d) => (
              <li key={d.draw_id}>
                <Link
                  to={`/draws/${d.draw_id}`}
                  className="flex items-baseline justify-between gap-4 py-2.5 text-sm transition-colors hover:text-brand"
                >
                  <span>
                    {d.name}
                    <span className="ml-2 text-xs text-muted-foreground">
                      {[STAGE_LABEL[d.stage] ?? d.stage, d.size ? ui("drawOf", d.size) : null].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="num text-xs text-muted-foreground">{d.match_count} {ui("matches")}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mt-8 grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <RawRecord
            data={Object.fromEntries(
              Object.entries(s).filter(([k]) => !["matches", "events", "draws", "venues", "competition"].includes(k)),
            )}
          />
        </div>

        <div className="lg:sticky lg:top-20 lg:self-start">
          <RecordPanel
            entity="season"
            record={s}
            idField="season_id"
            externalIds={["bwf_id", "bwf_code", "wikidata_id"]}
            api={`/api/seasons/${s.season_id}`}
          />
        </div>
      </div>
    </div>
  )
}
