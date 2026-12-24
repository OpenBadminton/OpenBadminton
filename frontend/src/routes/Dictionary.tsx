import { ui } from "@/lib/ui"
import { useMemo, useState } from "react"
import { Link } from "react-router"
import { ArrowUpRight, Search, X } from "lucide-react"
import { useOverview } from "@/lib/api"
import { typeHref, usePageTitle } from "@/lib/format"
import { cn } from "@/lib/utils"
import type { TypeSummary } from "@/lib/types"
import ScopeBadge from "@/components/site/ScopeBadge"
import EntityIcon from "@/components/site/EntityIcon"
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/site/States"

function matches(t: TypeSummary, q: string) {
  if (!q) return true
  const haystack = [
    t.name,
    t.chinese ?? "",
    t.description,
    ...(t.options?.map((o) => o.value + o.label) ?? []),
  ]
  return haystack.some((v) => v.toLowerCase().includes(q))
}

function TypeRow({ type }: { type: TypeSummary }) {
  return (
    <Link
      to={typeHref(type.name)}
      className="group grid gap-3 border-b border-line px-4 py-3.5 transition-colors last:border-b-0 hover:bg-soft/60 sm:grid-cols-[auto_1fr_auto] sm:items-center"
    >
      <span className="grid size-8 place-items-center rounded-lg border border-line bg-card text-brand">
        <EntityIcon name={type.name} className="size-4" />
      </span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-sm font-medium">{type.chinese ?? type.title}</span>
          <span className="font-mono text-xs text-muted-foreground">{type.name}</span>
        </div>
        <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{type.description}</p>
        {type.options && type.options.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {type.options.slice(0, 8).map((o) => (
              <span
                key={o.value}
                className="rounded border border-line bg-soft/70 px-1.5 py-0.5 text-2xs text-muted-foreground"
              >
                {o.label}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="flex items-center gap-2 text-2xs text-muted-foreground">
        {type.kind !== "enum" && type.scope && <ScopeBadge scope={type.scope} />}
        <span className="num w-16 text-right">
          {type.kind === "enum" ? ui("values", type.options?.length ?? 0) : ui("fieldsLabelText", type.fieldCount)}
        </span>
        <ArrowUpRight className="size-3.5 opacity-40 transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:opacity-100" />
      </div>
    </Link>
  )
}

export default function Dictionary() {
  usePageTitle(ui("typeDictionary"))
  const overview = useOverview()
  const [query, setQuery] = useState("")
  const [kind, setKind] = useState("all")

  const types = overview.data?.types ?? []
  const entities = types.filter((t) => t.kind === "entity")
  const objects = types.filter((t) => t.kind === "object")
  const enums = types.filter((t) => t.kind === "enum")

  const filtered = useMemo(() => {
    const all = overview.data?.types ?? []
    const q = query.trim().toLowerCase()
    return all.filter((t) => (kind === "all" || t.kind === kind) && matches(t, q))
  }, [overview.data, query, kind])

  if (overview.loading) return <LoadingBlock label={ui("loadingTypeDictionary")} />
  if (overview.error) return <ErrorBlock message={overview.error} />

  const shown = {
    entity: filtered.filter((t) => t.kind === "entity"),
    object: filtered.filter((t) => t.kind === "object"),
    enum: filtered.filter((t) => t.kind === "enum"),
  }

  return (
    <>
      <section className="border-b border-line">
        <div className="container-page pb-8 pt-10 md:pt-12">
          <h1 className="display-lg">{ui("typeDictionary")}</h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            {ui("exploreFieldsTypesUnitsAndEnum")}
          </p>
        </div>
      </section>

      <section className="container-page py-8">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative w-full max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={ui("searchTypesValuesOrDescriptions")}
              aria-label={ui("searchTypes")}
              className="h-9 w-full rounded-lg border border-line bg-card pl-9 pr-8 text-sm outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-brand/50 focus:ring-2 focus:ring-brand/10"
            />
            {query && (
              <button
                onClick={() => setQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                aria-label={ui("clearSearch")}
              >
                <X className="size-3" />
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              ["all", ui("all"), types.length],
              ["entity", ui("entities"), entities.length],
              ["object", ui("valueObjects"), objects.length],
              ["enum", ui("enum"), enums.length],
            ].map(([value, label, count]) => (
              <button
                key={String(value)}
                onClick={() => setKind(String(value))}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs transition-colors",
                  kind === value
                    ? "border-foreground bg-foreground text-background"
                    : "border-line bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                {label} <span className="num opacity-70">{count}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="mt-7 space-y-8">
          {shown.entity.length > 0 && (
            <div>
              <h2 className="mb-2 text-sm font-medium">{ui("entities")}</h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {shown.entity.map((t) => (
                  <Link
                    key={t.name}
                    to={typeHref(t.name)}
                    className="lift group rounded-xl border border-line bg-card p-4"
                  >
                    <div className="flex items-center justify-between">
                      <span className="grid size-8 place-items-center rounded-lg bg-soft text-brand">
                        <EntityIcon name={t.name} className="size-4" />
                      </span>
                      <ScopeBadge scope={t.scope} />
                    </div>
                    <div className="mt-3 flex items-baseline gap-2">
                      <span className="text-sm font-medium">{t.chinese}</span>
                      <span className="font-mono text-2xs text-muted-foreground">{t.name}</span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                      {t.description}
                    </p>
                    <div className="mt-3 flex items-center justify-between text-2xs text-muted-foreground">
                      <span className="num">{t.fieldCount} {ui("fieldsLabel")}</span>
                      <ArrowUpRight className="size-3.5 opacity-40 transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:opacity-100" />
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {shown.object.length > 0 && (
            <div>
              <h2 className="mb-2 text-sm font-medium">{ui("valueObjects")}</h2>
              <div className="overflow-hidden rounded-xl border border-line bg-card">
                {shown.object.map((t) => (
                  <TypeRow key={t.name} type={t} />
                ))}
              </div>
            </div>
          )}

          {shown.enum.length > 0 && (
            <div>
              <h2 className="mb-2 text-sm font-medium">{ui("enum")}</h2>
              <div className="overflow-hidden rounded-xl border border-line bg-card">
                {shown.enum.map((t) => (
                  <TypeRow key={t.name} type={t} />
                ))}
              </div>
            </div>
          )}

          {filtered.length === 0 && (
            <EmptyBlock title={ui("noMatchingTypes")}>{ui("clearYourSearchOrSelectAll")}</EmptyBlock>
          )}
        </div>
      </section>
    </>
  )
}
