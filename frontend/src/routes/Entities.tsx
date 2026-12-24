import { ui } from "@/lib/ui"
import { useMemo, useState } from "react"
import { Link } from "react-router"
import { ArrowRight, Search, X } from "lucide-react"
import { useOverview } from "@/lib/api"
import { SCOPES, SCOPE_META, usePageTitle } from "@/lib/format"
import { cn } from "@/lib/utils"
import EntityCard from "@/components/site/EntityCard"
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/site/States"
import { buttonVariants } from "@/components/ui/button"

export default function Entities() {
  usePageTitle(ui("entities"))
  const overview = useOverview()
  const [query, setQuery] = useState("")
  const [scope, setScope] = useState<string>("all")

  const entities = useMemo(
    () => overview.data?.types.filter((t) => t.kind === "entity") ?? [],
    [overview.data],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return entities.filter((e) => {
      if (scope !== "all" && e.scope !== scope) return false
      if (!q) return true
      return [e.name, e.chinese ?? "", e.description].some((v) => v.toLowerCase().includes(q))
    })
  }, [entities, query, scope])

  if (overview.loading) return <LoadingBlock label={ui("loadingEntities")} />
  if (overview.error) return <ErrorBlock message={overview.error} />

  return (
    <>
      <section>
        <div className="container-page pb-2 pt-10 md:pt-12">
          <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
            <div>
              <h1 className="display-lg">{ui("entities")}</h1>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground">
                {entities.length} {ui("entitiesFromPlayerProfilesToIndividual")}<code className="code text-foreground/80">/api/types/&#123;name&#125;</code> {ui("periodLabelTextTextTextText")}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link to="/model/sim/dictionary" className={buttonVariants({ variant: "outline" })}>
                {ui("typeDictionaryLabel")}
                <ArrowRight className="size-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="container-page py-8">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="relative w-full max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={ui("searchEntitiesOrDescriptions")}
              aria-label={ui("searchEntities")}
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
            <button
              onClick={() => setScope("all")}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs transition-colors",
                scope === "all"
                  ? "border-foreground bg-foreground text-background"
                  : "border-line bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {ui("all")}<span className="num opacity-70">{entities.length}</span>
            </button>
            {SCOPES.map((s) => {
              const meta = SCOPE_META[s]
              const count = entities.filter((e) => e.scope === s).length
              if (!count) return null
              return (
                <button
                  key={s}
                  onClick={() => setScope(s)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors",
                    scope === s
                      ? "border-foreground bg-foreground text-background"
                      : "border-line bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span className={cn("size-1.5 rounded-full", meta.dot)} />
                  {meta.label} <span className="num opacity-70">{count}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="mt-6">
          {filtered.length === 0 ? (
            <EmptyBlock title={ui("noMatchingEntities")}>{ui("clearYourSearchOrSelectAll")}</EmptyBlock>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((entity) => (
                <EntityCard
                  key={entity.name}
                  entity={entity}
                />
              ))}
            </div>
          )}
        </div>
      </section>
    </>
  )
}
