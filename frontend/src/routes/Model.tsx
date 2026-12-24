import { ui } from "@/lib/ui"
import { Link } from "react-router"
import { ArrowRight, Download } from "lucide-react"
import { cn } from "@/lib/utils"
import { usePageTitle } from "@/lib/format"
import type { CoverageStatus, ModelEntity, ModelField } from "@/lib/records"
import { useRecordModel } from "@/lib/records"
import { ErrorBlock, LoadingBlock } from "@/components/site/States"
import { CoverageDot } from "@/components/ob/bits"

/** Entities with a browser list page under /data/{type}; others are API-only. */
const EXAMPLE_LINKS: Record<string, string> = {
  competition: "/data/competition",
  season: "/data/season",
  draw: "/data/draw",
  match: "/data/match",
  person: "/data/person",
  venue: "/data/venue",
}

/** Entities exposed as a top-level endpoint; the model page prints — otherwise. */
const EXPOSED = new Set(["persons", "competitions", "seasons", "events", "draws", "matches", "venues"])

export default function Model() {
  usePageTitle(ui("dataModel"))
  const res = useRecordModel()
  if (res.loading) return <LoadingBlock label={ui("loadingDataModel")} />
  if (res.error || !res.data) return <ErrorBlock message={res.error ?? ui("noData")} />
  const m = res.data
  const entity = (name: string) => m.entities.find((e) => e.name === name)!
  const chain = ["competition", "season", "event", "match", "game", "rally"].map(entity)
  const person = entity("person")
  const draw = entity("draw")
  const tie = entity("tie")

  const toc = [
    { id: "overview", label: ui("structure") },
    ...m.entities.map((e) => ({ id: e.name, label: `${e.label} ${e.name}` })),
    { id: "objects", label: ui("valueObjects") },
    { id: "rules", label: ui("conventionsAndInvariants") },
  ]

  return (
    <div className="container-page grid gap-12 pb-16 pt-10 md:pt-12 lg:grid-cols-[180px_minmax(0,1fr)]">
      <nav className="hidden lg:block" aria-label={ui("onThisPage")}>
        <ul className="sticky top-24 space-y-1 text-sm">
          {toc.map((t) => (
            <li key={t.id}>
              <a href={`#${t.id}`} className="block rounded-md px-2 py-1 text-muted-foreground transition-colors hover:bg-soft hover:text-foreground">
                {t.label}
              </a>
            </li>
          ))}
          <li className="pt-3">
            <Link to="/model/sim" className="block rounded-md px-2 py-1 text-muted-foreground hover:bg-soft hover:text-foreground">
              {ui("simulationModel")}
            </Link>
          </li>
        </ul>
      </nav>

      <div className="min-w-0">
        <header>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="display-lg">{ui("dataModel")}</h1>
            <span className="rounded-md bg-soft px-2 py-0.5 font-mono text-sm text-muted-foreground">v{m.version}</span>
          </div>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-muted-foreground">
            {ui("tournamentEditionEventMatchGameRallyLabel")}
          </p>
          <div className="mt-5 flex flex-wrap gap-2 text-sm">
            <a href="/api/model" className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 hover:border-foreground/25">
              <span className="font-mono text-xs font-semibold text-brand">GET</span> /api/model
            </a>
            <a href="/api/model/schema" download="openbadminton.schema.json" className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 hover:border-foreground/25">
              <Download className="size-3.5" /> JSON Schema
            </a>
          </div>
        </header>

        <section id="overview" className="mt-12 scroll-mt-24">
          <h2 className="section-title">{ui("structure")}</h2>
          <div className="mt-4 space-y-3">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
              {chain.map((e) => (
                <ModelNode key={e.name} e={e} />
              ))}
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <ModelNode e={draw} dashed />
              <ModelNode e={tie} dashed />
              <ModelNode e={person} dashed />
              <p className="self-center px-1 text-sm leading-relaxed text-muted-foreground">
                {ui("drawsAndTiesBelongToEvents")}{" "}
                <code className="font-mono text-foreground/80">side_a.person_ids</code> {ui("andAthleteProfilesAreEmbeddedAs")}{" "}
                <code className="font-mono text-foreground/80">athlete</code>。
              </p>
            </div>
          </div>
        </section>

        {m.entities.map((e) => (
          <EntitySection key={e.name} e={e} example={EXAMPLE_LINKS[e.name]} />
        ))}

        <section id="objects" className="mt-16 scroll-mt-24">
          <h2 className="section-title">{ui("valueObjects")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{ui("embeddedStructuresWithoutTheirOwnID")}</p>
          <div className="mt-6 space-y-10">
            {m.objects.map((o) => (
              <EntitySection key={o.name} e={o} nested />
            ))}
          </div>
        </section>

        <section id="rules" className="mt-16 scroll-mt-24">
          <h2 className="section-title">{ui("conventionsAndInvariants")}</h2>
          <div className="mt-6 grid gap-8 md:grid-cols-2">
            <div>
              <h3 className="text-sm font-medium">{ui("roundOrder")}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{ui("orderFollowsTheRoundItselfWithout")}</p>
              <div className="mt-3 flex flex-wrap items-center gap-1">
                {m.roundOrder.map((r, i) => (
                  <span key={r} className="inline-flex items-center gap-1">
                    {i > 0 && <span className="text-xs text-muted-foreground">&lt;</span>}
                    <span className="rounded bg-soft px-1.5 py-0.5 font-mono text-xs">{r}</span>
                  </span>
                ))}
              </div>
            </div>
            <div>
              <h3 className="text-sm font-medium">{ui("fieldCoverage")}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{ui("coverageKeysAreFieldPathsSuch")}</p>
              <div className="mt-3 flex flex-wrap gap-3 text-sm">
                {(Object.entries(m.coverageStatuses) as [CoverageStatus, string][]).map(([k, v]) => (
                  <span key={k} className="inline-flex items-center gap-1.5">
                    <CoverageDot status={k} />
                    {v}
                    <span className="font-mono text-xs text-muted-foreground">{k}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>
          <h3 className="mt-10 text-sm font-medium">{ui("invariants")}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{ui("rulesEnforcedByTheValidatorAnd")}</p>
          <ol className="mt-4 divide-y divide-line border-y border-line">
            {m.invariants.map((inv, i) => (
              <li key={i} className="flex gap-4 px-4 py-3 text-sm leading-relaxed">
                <span className="num w-4 shrink-0 text-muted-foreground">{i + 1}</span>
                {inv}
              </li>
            ))}
          </ol>
        </section>

        <section className="mt-16 rounded-lg border border-line bg-soft/50 p-6">
          <h2 className="subsection-title">{ui("simulationModelSim010")}</h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            {ui("tenRuntimeEntitiesDescribePlayersCourts")}
          </p>
          <Link to="/model/sim" className="mt-4 inline-flex items-center gap-1 text-sm font-medium hover:underline">
            {ui("viewSimulationModel")}
            <ArrowRight className="size-3.5" />
          </Link>
        </section>
      </div>
    </div>
  )
}

function EntitySection({ e, example, nested }: { e: ModelEntity; example?: string; nested?: boolean }) {
  return (
    <section id={e.name} className={cn("scroll-mt-24", !nested && "mt-16")}>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className={cn(nested ? "subsection-title" : "section-title")}>{e.label}</h2>
          <span className="font-mono text-sm text-muted-foreground">{e.name}</span>
        </div>
        {example && (
          <Link to={example} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            {ui("exampleRecords")}
            <ArrowRight className="size-3.5" />
          </Link>
        )}
      </div>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">{e.summary}</p>
      {!nested && (
        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <div className="flex gap-1.5">
            <dt className="text-muted-foreground">{ui("parent")}</dt>
            <dd>{e.parent ? <a href={`#${e.parent}`} className="font-mono hover:underline">{e.parent}.{e.parentField}</a> : "—"}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-muted-foreground">{ui("externalIDs")}</dt>
            <dd className="font-mono">{e.externalIds.length ? e.externalIds.join(", ") : "—"}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-muted-foreground">{ui("api")}</dt>
            <dd className="font-mono">{EXPOSED.has(e.plural) ? `/api/${e.plural}` : "—"}</dd>
          </div>
        </dl>
      )}
      <FieldTable fields={e.fields} />
    </section>
  )
}

function FieldTable({ fields }: { fields: ModelField[] }) {
  return (
    <div className="mt-4 overflow-x-auto rounded-xl border border-line bg-card">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="border-b border-line text-left text-xs text-muted-foreground">
          <tr>
            <th className="w-[34%] px-4 py-2 font-medium">{ui("fields")}</th>
            <th className="w-[20%] px-4 py-2 font-medium">{ui("type")}</th>
            <th className="px-4 py-2 font-medium">{ui("description")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {fields.map((f) => (
            <tr key={f.name} className="align-top">
              <td className="px-4 py-2">
                <div className="flex items-baseline gap-2">
                  <span className={cn("size-1.5 shrink-0 translate-y-[-1px] self-center rounded-full", f.required ? "bg-foreground" : "bg-transparent ring-1 ring-muted-foreground/50")} title={f.required ? ui("required") : ui("optional")} />
                  <span className="font-mono font-medium">{f.name}</span>
                  <span className="truncate text-muted-foreground">{f.label}</span>
                </div>
              </td>
              <td className="px-4 py-2 font-mono text-xs">
                {f.ref && ["side", "category", "rules", "draw_entry", "provenance", "name_entry", "prize_money"].includes(f.ref) ? (
                  <a href={`#${f.ref}`} className="text-brand hover:underline">
                    {f.type}
                  </a>
                ) : (
                  <span>{f.type}</span>
                )}
                {f.nullable && <span className="text-muted-foreground"> | null</span>}
              </td>
              <td className="px-4 py-2 leading-relaxed text-foreground/85">
                {f.note && <div>{f.note}</div>}
                {f.minimum != null || f.maximum != null ? (
                  <div className="num text-muted-foreground">
                    {ui("range")}{f.minimum ?? "−∞"} – {f.maximum ?? "∞"}
                  </div>
                ) : null}
                {f.enum && (
                  <div className="mt-0.5 flex flex-wrap gap-1">
                    {f.enum.map((v) => (
                      <span key={v} className="inline-flex items-baseline gap-1 rounded bg-soft px-1.5 py-0.5 text-xs">
                        <span className="font-mono">{v}</span>
                        {f.enumLabels?.[v] && f.enumLabels[v] !== v && <span className="text-muted-foreground">{f.enumLabels[v]}</span>}
                      </span>
                    ))}
                  </div>
                )}
                {f.pattern && !f.enum && !/_id$/.test(f.name) && <div className="font-mono text-xs text-muted-foreground">{f.pattern}</div>}
                {f.description && <div className="mt-0.5 text-xs text-muted-foreground">{f.description}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex gap-4 border-t border-line px-4 py-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-foreground" />{ui("required")}</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-1.5 rounded-full ring-1 ring-muted-foreground/50" />{ui("optional")}</span>
      </div>
    </div>
  )
}

const SKIP = new Set(["provenance", "coverage"])

/** 结构图里的一个实体：名字、前缀，再列几个关键字段 */
function ModelNode({ e, dashed }: { e: ModelEntity; dashed?: boolean }) {
  const key = e.fields.filter((f) => f.required && !SKIP.has(f.name) && !f.name.endsWith("_id")).slice(0, 3)
  return (
    <a
      href={`#${e.name}`}
      className={cn(
        "block h-full rounded-xl border px-3 py-3 transition-colors hover:border-foreground/25 hover:bg-soft/50",
        dashed ? "border-dashed border-foreground/20" : "border-line",
      )}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold">{e.label}</span>
      </div>
      <div className="whitespace-nowrap font-mono text-xs text-muted-foreground">{e.name}</div>
      <ul className="mt-2.5 space-y-1 border-t border-line pt-2">
        {key.map((f) => (
          <li key={f.name} className="truncate font-mono text-2xs text-foreground/70" title={f.label}>
            {f.name}
          </li>
        ))}
        <li className="num text-2xs text-muted-foreground">{ui("total")}{e.fields.length} {ui("fieldsLabel")}</li>
      </ul>
    </a>
  )
}
