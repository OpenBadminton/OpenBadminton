import { ui } from "@/lib/ui"
import { Link, useParams } from "react-router"
import { usePageTitle } from "@/lib/format"
import type { BaseRecord } from "@/lib/records"
import { dataHref, useVenue } from "@/lib/records"
import { ErrorBlock, LoadingBlock, NotFoundBlock } from "@/components/site/States"
import { CountryTag, Crumbs, Facts, SectionTitle } from "@/components/ob/bits"
import { RawRecord, RecordPanel } from "@/components/ob/RecordPanel"

const KIND_LABEL: Record<string, string> = {
  arena: ui("arena"), hall: ui("venue"), stadium: ui("stadium"), outdoor: ui("outdoorCourt"), other: ui("other"),
}

export default function Venue() {
  const { id } = useParams()
  const res = useVenue(id)
  const v = res.data?.data
  usePageTitle(v?.name ?? ui("venue"))

  if (res.loading) return <LoadingBlock label={ui("loadingVenue")} />
  if (res.status === 404) return <NotFoundBlock title={ui("venueNotFound")} message={ui("couldNotFind", id)} backTo={dataHref("venue")} backLabel={ui("backToVenues")} />
  if (res.error || !v) return <ErrorBlock message={res.error ?? ui("noData")} />

  return (
    <div className="container-page pb-16 pt-8">
      <Crumbs items={[{ label: ui("venue"), to: dataHref("venue") }, { label: v.name }]} />

      <header className="mt-6">
        <h1 className="display-lg">{v.name}</h1>
        <p className="mt-2 flex flex-wrap items-center gap-2 text-base text-muted-foreground">
          {v.kind && <span>{KIND_LABEL[v.kind] ?? v.kind}</span>}
          {v.city && <span>· {v.city}</span>}
          {v.country_code && (
            <>
              <span>·</span>
              <CountryTag code={v.country_code} />
            </>
          )}
        </p>
      </header>

      <Facts
        className="mt-6"
        items={[
          { label: ui("capacity"), value: v.capacity ?? "—", status: v.capacity ? "ok" : "unavailable" },
          { label: ui("indoor"), value: v.indoor === null || v.indoor === undefined ? "—" : v.indoor ? ui("yes") : ui("noLabel") },
          { label: ui("opened"), value: v.opened_year ?? "—" },
          { label: ui("address"), value: v.address ?? "—" },
          { label: "Wikidata", value: v.wikidata_id ?? "—" },
          { label: ui("editionsHosted"), value: v.seasons.length },
        ]}
      />

      <div className="mt-8 grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-10">
          <section>
            <SectionTitle title={ui("editionsAtThisVenue")} aside={ui("editionsLabel", v.seasons.length)} />
            <ul className="mt-4 divide-y divide-line border-y border-line">
              {v.seasons.map((s) => (
                <li key={s.season_id} className="flex items-baseline justify-between gap-4 py-2.5">
                  <Link to={`/competitions/${s.competition_id}#${s.season_id}`} className="min-w-0 truncate text-sm hover:text-brand">
                    {s.competition}
                  </Link>
                  <span className="num shrink-0 text-xs text-muted-foreground">
                    {[s.title, s.start_date].filter(Boolean).join(" · ") || "—"}
                  </span>
                </li>
              ))}
              {v.seasons.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">{ui("noLinkedEditionsYet")}</li>}
            </ul>
          </section>

          {v.names && v.names.length > 1 && (
            <section>
              <SectionTitle title={ui("aliases")} />
              <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
                {v.names.map((n) => (
                  <span key={n.value} className="text-sm text-muted-foreground">
                    {n.value}
                  </span>
                ))}
              </div>
            </section>
          )}

          <RawRecord data={v} />
        </div>

        <div className="lg:sticky lg:top-20 lg:self-start">
          <RecordPanel
            entity="venue"
            record={v as unknown as BaseRecord}
            idField="venue_id"
            externalIds={["wikidata_id"]}
            api={`/api/venues/${v.venue_id}`}
          />
        </div>
      </div>
    </div>
  )
}
