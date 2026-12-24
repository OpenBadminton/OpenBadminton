import { ui } from "@/lib/ui"
import { Link, useParams } from "react-router"
import { usePageTitle } from "@/lib/format"
import type { SeasonWithMatches } from "@/lib/records"
import { dataHref, fmtRange, seasonHref, useCompetition, useLabels } from "@/lib/records"
import { ErrorBlock, LoadingBlock, NotFoundBlock } from "@/components/site/States"
import { CoverageDot, Crumbs, SectionTitle } from "@/components/ob/bits"
import { MatchRow, RecordList } from "@/components/ob/Rows"
import { RawRecord, RecordPanel } from "@/components/ob/RecordPanel"

export default function Competition() {
  const { id } = useParams()
  const res = useCompetition(id)
  const { label } = useLabels()
  const c = res.data?.data
  usePageTitle(c?.name ?? ui("tournament"))

  if (res.loading) return <LoadingBlock label={ui("loadingTournament")} />
  if (res.status === 404) return <NotFoundBlock title={ui("tournamentNotFound")} message={ui("couldNotFind", id)} backTo={dataHref("competition")} backLabel={ui("backToTournaments")} />
  if (res.error || !c) return <ErrorBlock message={res.error ?? ui("noData")} />

  const matchCount = c.seasons.reduce((n, s) => n + s.matches.length, 0)

  return (
    <div className="container-page pb-16 pt-8">
      <Crumbs items={[{ label: ui("tournament"), to: dataHref("competition") }, { label: c.name }]} />

      <header className="mt-6">
        <h1 className="display-lg">{c.name}</h1>
        <p className="mt-2 text-base text-muted-foreground">
          {label("competition", "kind", c.kind)}
          {c.governing_body && <> · {c.governing_body}</>}
        </p>
      </header>

      <div className="mt-8 grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-12">
          <section>
            <SectionTitle title={ui("edition")} aside={ui("editionsMatches", c.seasons.length, matchCount)} />
            <div className="space-y-6">
              {c.seasons.map((s) => (
                <SeasonBlock key={s.season_id} s={s} />
              ))}
            </div>
          </section>

          <RawRecord data={Object.fromEntries(Object.entries(c).filter(([k]) => k !== "seasons"))} />
        </div>

        <div className="lg:sticky lg:top-20 lg:self-start">
          <RecordPanel
            entity="competition"
            record={c}
            idField="competition_id"
            externalIds={["bwf_id", "wikidata_id"]}
            api={`/api/competitions/${c.competition_id}`}
          />
        </div>
      </div>
    </div>
  )
}

function SeasonBlock({ s }: { s: SeasonWithMatches }) {
  const { label } = useLabels()
  const cov = s.coverage ?? {}
  const missing = Object.entries(cov).filter(([, v]) => v !== "ok")
  const where = [fmtRange(s.start_date, s.end_date), s.host_city, s.host_country, s.venue].filter(Boolean).join(" · ")

  return (
    <article id={s.season_id} className="scroll-mt-24 border-t border-line pt-6">
      <header className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h3 className="min-w-0 text-lg font-medium break-words">
          <Link to={seasonHref(s.season_id)} className="hover:text-brand">
            {s.title}
          </Link>
        </h3>
        <span className="num min-w-0 text-xs text-muted-foreground break-words">{where}</span>
      </header>

      <p className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
        {s.tier && <span>{label("season", "tier", s.tier)}</span>}
        {s.events && s.events.length > 0 && (
          <span className="font-mono">{s.events.map((ev) => ev.discipline).join(" · ")}</span>
        )}
        <span>{label("season", "status", s.status)}</span>
      </p>

      {s.draws && s.draws.length > 0 && (
        <p className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-2xs text-muted-foreground">
          <span>{ui("draws")}</span>
          {s.draws.map((d) => (
            <Link key={d.draw_id} to={`/draws/${d.draw_id}`} className="hover:text-foreground">
              {d.name} <span className="num tabular-nums text-muted-foreground">{d.match_count}</span>
            </Link>
          ))}
        </p>
      )}

      {missing.length > 0 && (
        <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-muted-foreground">
          {missing.map(([k, v]) => (
            <span key={k} className="inline-flex items-center gap-1.5">
              <CoverageDot status={v} />
              <span className="font-mono">{k}</span>
            </span>
          ))}
          <span>{ui("missingFromSource")}</span>
        </p>
      )}

      <div className="mt-3">
        {s.matches.length === 0 ? (
          <p className="border-y border-line py-6 text-center text-sm text-muted-foreground">
            {ui("noMatchesRecordedForThisEdition")}
          </p>
        ) : (
          <RecordList>
            {s.matches.map((m) => (
              <MatchRow key={m.match_id} m={m} />
            ))}
          </RecordList>
        )}
      </div>
    </article>
  )
}
