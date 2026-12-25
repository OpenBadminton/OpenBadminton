import { ui } from "@/lib/ui"
import { t } from "@/lib/messages"
import { Link } from "react-router"
import { ExternalLink } from "lucide-react"
import { usePageTitle } from "@/lib/format"
import { fmtInt, useCoverage } from "@/lib/records"

export default function About() {
  usePageTitle(ui("about"))
  const cov = useCoverage()
  const c = cov.data

  return (
    <div className="container-page grid gap-12 pb-8 pt-10 md:pt-12 lg:grid-cols-[minmax(0,1fr)_220px]">
      <article className="max-w-2xl">
        <h1 className="display-lg">{ui("aboutOpenBadminton")}</h1>
        <p className="mt-4 text-lg leading-relaxed text-muted-foreground">
          {ui("explorePublicBadmintonRecordsInOne")}
        </p>

        <section id="model" className="mt-12 scroll-mt-24">
          <h2 className="section-title">{ui("howRecordsFitTogether")}</h2>
          <p className="mt-3 text-base leading-relaxed text-foreground/85">
            {ui("tournamentEditionEventMatchGameRally")}<Link to="/model" className="text-brand underline underline-offset-4">{ui("dataModel")}</Link>。
          </p>
        </section>

        <section id="sources" className="mt-12 scroll-mt-24">
          <h2 className="section-title">{ui("sources")}</h2>
          {c && (
            <p className="mt-3 text-base leading-relaxed text-foreground/85">
              {ui("releaseLabel")}{c.release}{ui("singlesMSWS")}{c.dateRange[0]} {ui("to")}{c.dateRange[1]}，{fmtInt(c.counts.matches)} {ui("matchesLabel")}
              {fmtInt(c.counts.games)} {ui("gamesLabel")}{fmtInt(c.counts.persons)} {ui("peopleLabel")}{fmtInt(c.counts.seasons)} {ui("editions")}{fmtInt(c.counts.events)} {ui("eventsTheExamplesIllustrateTheData")}
            </p>
          )}
          <div className="mt-5 space-y-3">
            {c?.sources.map((s) => (
              <div key={s.source_id} className="rounded-xl border border-line bg-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <a href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium hover:underline">
                      {s.name}
                      <ExternalLink className="size-3.5 text-muted-foreground" />
                    </a>
                    <div className="mt-0.5 font-mono text-xs text-muted-foreground">{s.source_id}</div>
                  </div>
                </div>
                {s.upstream && <p className="mt-3 text-sm text-muted-foreground">{ui("upstream")}{s.upstream}</p>}
                {s.notes && <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{s.notes}</p>}
              </div>
            ))}
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            {ui("thisReleaseExcludesDoublesTeamsVenues")}<Link to="/data" className="underline underline-offset-4">{t("nav.data")}</Link>{ui("andAlongsideEachRecord")}
          </p>
        </section>

        <section id="license" className="mt-12 scroll-mt-24">
          <h2 className="section-title">{ui("licensing")}</h2>
          <p className="mt-3 text-base leading-relaxed text-foreground/85">
            {ui("dataReleasesAreAvailableUnderCC")}
            <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer" className="text-brand underline underline-offset-4">CC BY 4.0</a>。
          </p>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            {ui("playerPhotosFromWikimediaCommonsRetain")}
          </p>
          <p className="mt-3 text-sm text-muted-foreground">{ui("thisSiteProvidesReadOnlyAccess")}</p>
        </section>
      </article>

      <aside className="hidden lg:block">
        <nav className="sticky top-24 space-y-1 text-sm" aria-label={ui("onThisPage")}>
          {[
            ["model", ui("howRecordsFitTogether")],
            ["sources", ui("sources")],
            ["license", ui("licensing")],
          ].map(([id, label]) => (
            <a key={id} href={`#${id}`} className="block rounded-md px-2 py-1 text-muted-foreground hover:bg-soft hover:text-foreground">
              {label}
            </a>
          ))}
        </nav>
      </aside>
    </div>
  )
}
