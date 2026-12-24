import { ui } from "@/lib/ui"
import { Link, useParams } from "react-router"
import { ArrowLeft, Check, Copy } from "lucide-react"
import { useOverview, useType } from "@/lib/api"
import { typeHref, useCopy, usePageTitle } from "@/lib/format"
import type { TypeSummary } from "@/lib/types"
import KindBadge from "@/components/site/KindBadge"
import ScopeBadge from "@/components/site/ScopeBadge"
import EntityIcon from "@/components/site/EntityIcon"
import FieldTable from "@/components/site/FieldTable"
import JsonTree from "@/components/site/JsonTree"
import CopyButton, { DownloadButton } from "@/components/site/CopyButton"
import { ErrorBlock, LoadingBlock, NotFoundBlock } from "@/components/site/States"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import EntityPreview, { hasPreview } from "@/components/visuals/EntityPreview"

function TypeLink({ name, types }: { name: string; types: TypeSummary[] }) {
  const t = types.find((x) => x.name === name)
  return (
    <Link
      to={typeHref(name)}
      className="group inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs transition-colors hover:border-brand/40"
    >
      <span className="font-mono text-muted-foreground transition-colors group-hover:text-brand">
        {name}
      </span>
      {t?.chinese && <span className="text-2xs text-muted-foreground">{t.chinese}</span>}
    </Link>
  )
}

function ApiPath({ path }: { path: string }) {
  const { copied, copy } = useCopy()
  return (
    <span className="inline-flex items-center overflow-hidden rounded-md border border-line bg-card text-xs">
      <span className="border-r border-line bg-soft/60 px-2 py-1 font-mono font-medium text-brand">GET</span>
      <a href={path} className="px-2 py-1 font-mono text-foreground/80 hover:text-foreground">
        {path}
      </a>
      <button
        onClick={() => copy(`${window.location.origin}${path}`)}
        className="border-l border-line px-2 py-1 text-muted-foreground transition-colors hover:text-foreground"
        aria-label={ui("copyAPIURL")}
      >
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      </button>
    </span>
  )
}

export default function TypeDetail() {
  const { name } = useParams()
  const detail = useType(name)
  const overview = useOverview()

  usePageTitle(
    detail.status === 404 ? ui("typeNotFound") : detail.data ? detail.data.chinese ?? detail.data.name : name,
  )

  if (detail.loading) return <LoadingBlock label={ui("loadingFields")} />
  if (detail.error) {
    if (detail.status === 404) {
      return (
        <NotFoundBlock
          title={ui("typeNotFoundLabel")}
          message={ui("isNotInTheTypeDictionary", name)}
          backTo="/model/sim/dictionary"
          backLabel={ui("backToDictionary")}
        />
      )
    }
    return <ErrorBlock message={detail.error} />
  }
  const d = detail.data!
  const exampleText = d.example ? JSON.stringify(d.example, null, 2) : ""
  const isEnum = d.kind === "enum"
  const exampleFilename =
    d.exampleFile ?? d.examplePath?.split(" · ")[0]?.split("/").pop() ?? "example.json"
  const related = Array.from(new Set([...(d.refs ?? []), ...d.usedBy]))

  return (
    <>
      <section className="border-b border-line">
        <div className="container-page pb-8 pt-8 md:pt-10">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Link to="/model/sim/dictionary" className="text-muted-foreground hover:text-foreground">
              {ui("typeDictionary")}
            </Link>
            <span className="text-muted-foreground/50">/</span>
            <KindBadge kind={d.kind} />
            {!isEnum && <ScopeBadge scope={d.scope} />}
          </div>
          <div className="mt-4 flex items-center gap-3">
            <EntityIcon name={d.name} className="size-6 shrink-0 text-brand" />
            <h1 className="display-lg">{d.chinese ?? d.title}</h1>
            <span className="mt-2 font-mono text-sm text-muted-foreground">{d.name}</span>
          </div>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-muted-foreground">
            {d.description}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm text-muted-foreground">
            <span className="num">
              {isEnum ? (
                <>{d.options?.length ?? 0} {ui("valuesLabel")}</>
              ) : (
                <>
                  <b className="font-medium text-foreground">{d.fieldCount}</b> {ui("fieldsLabelTextTextText")}{" "}
                  <b className="font-medium text-foreground">{d.requiredCount}</b> {ui("requiredLabel")}
                </>
              )}
              {d.hasExample && ui("exampleAvailable")}
            </span>
            <ApiPath path={`/api/types/${d.name}`} />
          </div>
        </div>
      </section>

      <div className="container-page grid gap-10 py-9 lg:grid-cols-[minmax(0,1fr)_276px] lg:gap-8">
        <div className="min-w-0 space-y-10">
          {hasPreview(d) && (
            <section>
              <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="section-title">{ui("examplePreview")}</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">{ui("usingExampleData")}</p>
                </div>
              </div>
              <div className="rounded-xl border border-line bg-card p-3">
                <EntityPreview detail={d} />
              </div>
            </section>
          )}

          {isEnum ? (
            <section>
              <div className="mb-3 flex items-end justify-between">
                <div>
                  <h2 className="section-title">{ui("enumValues")}</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">{ui("availableOptions")}</p>
                </div>
                <span className="num text-xs text-muted-foreground">
                  {d.options?.length ?? 0} {ui("valuesLabel")}
                </span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {d.options?.map((opt) => (
                  <div
                    key={opt.value}
                    className="flex items-center justify-between rounded-xl border border-line bg-card px-3.5 py-3"
                  >
                    <div>
                      <div className="text-sm font-medium">{opt.label}</div>
                      <div className="mt-0.5 font-mono text-2xs text-muted-foreground">
                        {opt.value}
                      </div>
                    </div>
                    <span className="size-2 rounded-full bg-mark-fill" />
                  </div>
                ))}
              </div>
            </section>
          ) : (
            <section>
              <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="section-title">{ui("fields")}</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {d.fieldCount} {ui("fieldsLabelTextTextTextText")}{d.requiredCount} {ui("requiredSelectATypeToSee")}
                  </p>
                </div>
              </div>
              <FieldTable fields={d.fields} />
            </section>
          )}

          <section>
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="section-title">{ui("examples")}</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {d.examplePath ? <>{ui("from")}{d.examplePath}</> : ui("noStandaloneExampleAvailable")}
                </p>
              </div>
              {d.example !== undefined && (
                <div className="flex items-center gap-2">
                  <CopyButton text={exampleText} />
                  {d.exampleEntity && (
                    <DownloadButton
                      href={`/api/examples/${encodeURIComponent(d.exampleEntity)}`}
                      filename={exampleFilename}
                      label={d.exampleFile ? ui("downloadJSON") : ui("downloadFullExample")}
                    />
                  )}
                </div>
              )}
            </div>
            {d.example === undefined ? (
              <div className="rounded-xl border border-dashed border-line bg-soft/40 px-5 py-10 text-center">
                <p className="text-sm text-muted-foreground">{ui("noExampleAvailable")}</p>
                <p className="mt-1 text-2xs text-muted-foreground">
                  {ui("exampleDataCoversTenEntitiesOnly")}
                </p>
              </div>
            ) : (
              <Tabs key={d.name} defaultValue="tree">
                <div className="flex items-center justify-between gap-3">
                  <TabsList>
                    <TabsTrigger value="tree">{ui("structured")}</TabsTrigger>
                    <TabsTrigger value="raw">{ui("rawJSON")}</TabsTrigger>
                  </TabsList>
                </div>
                <TabsContent value="tree">
                  <div className="mt-3 max-h-[560px] overflow-auto rounded-xl border border-line bg-card p-4">
                    <JsonTree data={d.example} openDepth={3} />
                  </div>
                </TabsContent>
                <TabsContent value="raw">
                  <pre className="mt-3 max-h-[560px] overflow-auto rounded-xl border border-line bg-card p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all">
                    {exampleText}
                  </pre>
                </TabsContent>
              </Tabs>
            )}
          </section>
        </div>

        <aside className="min-w-0">
          <div className="space-y-4 lg:sticky lg:top-24">
            {related.length > 0 && (
              <div className="rounded-xl border border-line bg-card p-4">
                <h3 className="text-xs text-muted-foreground">{ui("relatedTypes")}</h3>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {related.map((ref) => (
                    <TypeLink key={ref} name={ref} types={overview.data?.types ?? []} />
                  ))}
                </div>
              </div>
            )}

            <Link
              to="/model/sim/dictionary"
              className="flex items-center gap-2 rounded-xl border border-line px-4 py-3 text-xs text-muted-foreground transition-colors hover:border-brand/40 hover:text-brand"
            >
              <ArrowLeft className="size-3.5" />
              {ui("backToDictionary")}
            </Link>
          </div>
        </aside>
      </div>
    </>
  )
}
