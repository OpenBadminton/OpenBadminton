import { ui } from "@/lib/ui"
import { Link } from "react-router"
import {
  ArrowRight,
  Braces,
  CalendarDays,
  CircleDot,
  GitBranch,
  ListTree,
  MapPin,
  Network,
  Swords,
  Trophy,
  Users,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { usePageTitle } from "@/lib/format"
import { fmtInt, useCoverage, useLabels } from "@/lib/records"
import { t } from "@/lib/messages"
import TournamentBoard from "@/components/ob/TournamentBoard"
import CoverageMatrix, { reasonText } from "@/components/ob/Coverage"
import { CoverageDot } from "@/components/ob/bits"

const ORIGIN = typeof window !== "undefined" ? window.location.origin : ""

const GAP_LABELS: Record<string, string> = {
  doubles: ui("doublesAndMixedDoubles"),
  team: ui("teamEvents"),
  weekly_rankings: ui("weeklyRankings"),
  rally: ui("rallies"),
  media: ui("matchVideo"),
}

export default function Home() {
  usePageTitle()
  const cov = useCoverage()
  const c = cov.data
  const { model } = useLabels()

  const fieldLabel = (path: string) => {
    if (path === "game") return ui("gameScores")
    if (path === "person.names (zh)") return ui("chineseName")
    const parts = path.split(".")
    const fname = parts[parts.length - 1]
    if (fname === "duration_min") return ui("duration")
    const owner = parts.includes("side") ? "side" : parts[0]
    const all = [...(model?.entities ?? []), ...(model?.objects ?? [])]
    return all.find((x) => x.name === owner)?.fields.find((f) => f.name === fname)?.label ?? fname
  }

  const counts = c?.counts
  const atlas = counts
    ? [
        { icon: Swords, label: ui("match"), value: counts.matches, entity: "match" },
        { icon: CircleDot, label: ui("games"), value: counts.games, entity: "game" },
        { icon: Users, label: ui("people"), value: counts.persons, entity: "person" },
        { icon: Trophy, label: ui("tournament"), value: counts.competitions, entity: "competition" },
        { icon: CalendarDays, label: ui("edition"), value: counts.seasons, entity: "season" },
        { icon: Network, label: ui("event"), value: counts.events ?? 0, entity: "event" },
        { icon: ListTree, label: ui("draws"), value: counts.draws ?? 0, entity: "draw" },
        { icon: MapPin, label: ui("venue"), value: counts.venues ?? 0, entity: "venue" },
      ]
    : []

  const chain = counts
    ? [
        [ui("tournament"), "competition", counts.competitions],
        [ui("edition"), "season", counts.seasons],
        [ui("event"), "event", counts.events ?? 0],
        [ui("match"), "match", counts.matches],
        [ui("games"), "game", counts.games],
        [ui("ralliesLabel"), "rally", counts.rallies],
      ]
    : []

  const partial = c?.fields.filter((f) => f.status === "partial").length ?? 0
  const missing = c?.fields.filter((f) => f.status === "unavailable").length ?? 0
  const fieldTotal = Math.max(1, c?.fields.length ?? 1)

  return (
    <>
      <div className="bg-[#f5f7f8] dark:bg-background">
        <TournamentBoard latest={c?.dateRange?.[1]} />
      </div>
      <details>
        <summary className="container-page cursor-pointer py-6 text-sm font-semibold">{t("home.records")}</summary>

      {/* 记录的规模：八个数字就是首页的第二张图 */}
      {c && (
        <section className="border-y border-line bg-soft/40">
          <div className="container-page py-10 md:py-12">
            <SectionHead title={ui("exploreTheRecords")} aside="release main" action={{ to: "/about#sources", label: ui("sourcesAndLicences") }} />
            <div className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-4 lg:grid-cols-8">
              {atlas.map((a) => (
                <div key={a.entity} className="bg-card px-4 py-4">
                  <a.icon className="size-4 text-muted-foreground" strokeWidth={1.6} aria-hidden="true" />
                  {a.entity === "game" || a.entity === "event" ? (
                    <span className="num mt-3 block text-xl font-medium leading-none">{fmtInt(a.value)}</span>
                  ) : (
                    <Link to={`/data/${a.entity}`} className="num mt-3 flex items-center gap-2 text-xl font-medium leading-none text-brand hover:underline" aria-label={`${a.label} · ${fmtInt(a.value)}`}>
                      {fmtInt(a.value)} <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                  )}
                  <div className="mt-1.5 flex items-baseline justify-between gap-2">
                    <span className="text-xs">{a.label}</span>
                    <span className="truncate font-mono text-2xs text-muted-foreground/70">{a.entity}</span>
                  </div>
                </div>
              ))}
            </div>

            <ol className="mt-4 grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-6">
              {chain.map(([label, entity, value], i) => (
                <li key={entity as string} className="relative bg-card px-4 py-3.5">
                  <div className="flex items-baseline gap-1.5">
                    <span className="num text-xs text-muted-foreground">{i + 1}</span>
                    <span className="text-sm font-medium">{label}</span>
                    {i < chain.length - 1 && (
                      <ArrowRight className="ml-auto hidden size-3 text-muted-foreground/40 lg:block" aria-hidden="true" />
                    )}
                  </div>
                  <div className={cn("num mt-2 text-lg font-medium leading-none", entity === "rally" && value === 0 && "text-muted-foreground")}>
                    {entity === "rally" && value === 0 ? "—" : fmtInt(value as number)}
                  </div>
                  <div className="mt-1 font-mono text-2xs text-muted-foreground/70">{entity}</div>
                </li>
              ))}
            </ol>
            <p className="mt-3 text-xs text-muted-foreground">
              {ui("peopleAreIndependentRecordsLinkedTo")}
            </p>
          </div>
        </section>
      )}

      {/* 覆盖：用一条比例尺和一张缺口清单代替字段表 */}
      {c && (
        <section>
          <div className="container-page py-10 md:py-12">
            <SectionHead
              title={ui("dataCoverage")}
              aside={ui("fieldsWithSourceDetails", c.fields.length)}
              action={{ to: "/about#sources", label: ui("sourcesAndLicences") }}
            />

            <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
              <div className="rounded-xl border border-line bg-card p-4 sm:p-5">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="text-sm font-semibold">{ui("fieldStatus")}</h3>
                  <span className="num text-2xs text-muted-foreground">{c.fields.length} {ui("fieldsLabelTextText")}</span>
                </div>
                <div className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-soft">
                  <div className="h-full bg-partial" style={{ width: `${(partial / fieldTotal) * 100}%` }} />
                  <div className="h-full bg-missing" style={{ width: `${(missing / fieldTotal) * 100}%` }} />
                </div>
                <div className="num mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <CoverageDot status="partial" />
                    {ui("partial")}{partial}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <CoverageDot status="unavailable" />
                    {ui("missing")}{missing}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <CoverageDot status="ok" />
                    {ui("completeFieldsAreOmitted")}
                  </span>
                </div>

                <div className="mt-5 grid grid-cols-2 gap-1.5">
                  {c.fields.map((f) => (
                    <div
                      key={f.key ?? f.field}
                      title={reasonText(f.reason) || f.status}
                      className="flex items-center gap-1.5 rounded-md border border-line/70 px-2 py-1.5"
                    >
                      <CoverageDot status={f.status} />
                      <span className="truncate text-2xs">{fieldLabel(f.field)}</span>
                    </div>
                  ))}
                </div>

                <details className="mt-4 border-t border-line pt-3">
                  <summary className="cursor-pointer list-none text-xs text-muted-foreground transition-colors hover:text-foreground">
                    {ui("whyTheseFieldsAreIncomplete")}
                  </summary>
                  <CoverageMatrix cov={c} className="mt-3" />
                </details>
              </div>

              <div className="rounded-xl border border-line bg-card p-4 sm:p-5">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="text-sm font-semibold">{ui("coverage")}</h3>
                  <span className="num text-2xs text-muted-foreground">
                    {c.dateRange[0].slice(0, 4)}–{c.dateRange[1].slice(0, 4)}
                  </span>
                </div>
                <div className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-soft">
                  <div
                    className="h-full bg-brand"
                    style={{ width: `${((c.counts.matches - 59198 - 1239) / c.counts.matches) * 100}%` }}
                  />
                  <div className="h-full bg-brand/45" style={{ width: `${(59198 / c.counts.matches) * 100}%` }} />
                  <div className="h-full bg-brand/20" style={{ width: `${(1239 / c.counts.matches) * 100}%` }} />
                </div>
                <div className="num mt-3 flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-1.5 rounded-[1px] bg-brand" />
                    {ui("singlesMSWSLabel")}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-1.5 rounded-[1px] bg-brand/45" />
                    {ui("label59198DoublesMatches")}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-1.5 rounded-[1px] bg-brand/20" />
                    {ui("label1239TeamMatches")}
                  </span>
                </div>

                <ul className="mt-5 space-y-2">
                  {c.gaps.filter((g) => g.status === "unavailable").map((g) => (
                    <li key={g.key ?? g.label} className="flex items-baseline gap-2 text-xs">
                      <CoverageDot status={g.status} className="translate-y-[-1px]" />
                      <span className="shrink-0">{GAP_LABELS[g.key ?? g.label] ?? g.label}</span>
                      <span className="truncate text-muted-foreground">{reasonText(g.reason)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 给程序与 Agent：三张接口卡，不用代码块铺满屏 */}
      <section className="border-t border-line bg-soft/40">
        <div className="container-page py-10 md:py-12">
          <SectionHead title={ui("dataForAppsAndAgents")} aside={ui("jsonReadOnly")} action={{ to: "/developers", label: ui("apiDocs") }} />
          <div className="mt-6 grid gap-3 md:grid-cols-3">
            {[
              {
                icon: Braces,
                path: "/api/matches/{id}",
                label: ui("aMatchWithRelatedRecords"),
                hint: ui("playersEditionTournamentAndGames"),
                to: "/developers",
              },
              {
                icon: ListTree,
                path: "/llms.txt",
                label: ui("entitiesFieldsAndValues"),
                hint: ui("startHereForAgents"),
                to: "/developers",
              },
              {
                icon: GitBranch,
                path: "/api/model",
                label: ui("fieldTypesAndDescriptions"),
                hint: ui("label13Entities7ValueObjects"),
                to: "/developers",
              },
            ].map((e) => (
              <Link
                key={e.path}
                to={e.to}
                className="lift group rounded-xl border border-line bg-card p-4 sm:p-5"
              >
                <div className="flex items-center gap-2 font-mono text-xs">
                  <span className="rounded-sm bg-brand/10 px-1.5 py-0.5 text-2xs font-semibold text-brand">GET</span>
                  <span className="truncate">{e.path}</span>
                  <ArrowRight className="ml-auto size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                </div>
                <div className="mt-3 flex items-start gap-2.5">
                  <e.icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" strokeWidth={1.6} aria-hidden="true" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{e.label}</div>
                    <div className="mt-0.5 text-xs text-muted-foreground">{e.hint}</div>
                  </div>
                </div>
              </Link>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-2xs text-muted-foreground">
            {[ui("noAuthenticationRequired"), ui("corsEnabled"), ui("eachRecordIncludesProvenanceAndCoverage")].map((t) => (
              <span key={t} className="rounded-full border border-line bg-card px-2.5 py-1">
                {t}
              </span>
            ))}
            <span className="ml-auto hidden font-mono sm:inline">curl {ORIGIN}/llms.txt</span>
          </div>
        </div>
      </section>
      </details>
    </>
  )
}

function SectionHead({
  title,
  aside,
  action,
}: {
  title: string
  aside?: string
  action?: { to: string; label: string }
}) {
  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
      <div>
        <h2 className="section-title">{title}</h2>
        {aside && <p className="num mt-1 text-xs text-muted-foreground">{aside}</p>}
      </div>
      {action && (
        <Link
          to={action.to}
          className="inline-flex shrink-0 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          {action.label}
          <ArrowRight className="size-3.5" />
        </Link>
      )}
    </div>
  )
}
