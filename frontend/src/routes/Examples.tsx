import { ui } from "@/lib/ui"
import { useMemo, useState } from "react"
import { Link, useParams } from "react-router"
import { ArrowUpRight } from "lucide-react"
import { useExamples, useOverview } from "@/lib/api"
import { typeHref, usePageTitle } from "@/lib/format"
import { cn } from "@/lib/utils"
import EntityIcon from "@/components/site/EntityIcon"
import JsonTree from "@/components/site/JsonTree"
import CopyButton, { DownloadButton } from "@/components/site/CopyButton"
import { ErrorBlock, LoadingBlock, NotFoundBlock } from "@/components/site/States"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { buttonVariants } from "@/components/ui/button"

export default function Examples() {
  const { name } = useParams()
  const examples = useExamples()
  const overview = useOverview()
  const [tab, setTab] = useState("tree")

  const items = examples.data?.examples ?? []
  const selected = useMemo(() => {
    const list = examples.data?.examples ?? []
    if (!name) return list[0]
    return list.find((e) => e.name.toLowerCase() === name.toLowerCase())
  }, [examples.data, name])
  usePageTitle(
    !name
      ? ui("exampleData")
      : examples.data
        ? selected
          ? ui("example", selected.chinese ?? selected.name)
          : ui("exampleNotFound")
        : ui("exampleData"),
  )

  if (examples.loading) return <LoadingBlock label={ui("loadingExample")} />
  if (examples.error) return <ErrorBlock message={examples.error} />
  if (name && !selected) {
    return (
      <NotFoundBlock
        title={ui("exampleNotFoundLabel")}
        message={ui("isNotInTheExamplesList", name)}
        backTo="/model/sim/examples"
        backLabel={ui("backToExamples")}
      />
    )
  }

  const raw = selected ? JSON.stringify(selected.data, null, 2) : ""
  const fields = selected
    ? overview.data?.types.find((t) => t.name === selected.name)?.fieldCount ?? 0
    : 0

  return (
    <>
      <section className="border-b border-line">
        <div className="container-page pb-8 pt-10 md:pt-12">
          <h1 className="display-lg">{ui("exampleData")}</h1>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground">
            {ui("eachEntityHasACompleteExample")}
          </p>
        </div>
      </section>

      <div className="container-page grid gap-6 py-8 lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside>
          <div className="lg:sticky lg:top-24">
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-xs text-muted-foreground">{ui("label10Entities")}</span>
            </div>
            <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-1">
              {items.map((item) => {
                const active = selected?.name === item.name
                return (
                  <Link
                    key={item.name}
                    to={`/model/sim/examples/${item.name}`}
                    onClick={() => setTab("tree")}
                    className={cn(
                      "group flex items-center gap-2.5 rounded-lg border px-2.5 py-2 transition-colors",
                      active
                        ? "border-foreground/25 bg-card shadow-sm"
                        : "border-transparent hover:border-line hover:bg-card/60",
                    )}
                  >
                    <span
                      className={cn(
                        "grid size-7 shrink-0 place-items-center rounded-md border",
                        active
                          ? "border-foreground bg-foreground text-background"
                          : "border-line bg-soft text-muted-foreground",
                      )}
                    >
                      <EntityIcon name={item.name} className="size-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">
                        {item.chinese ?? item.name}
                      </span>
                      <span className="block truncate font-mono text-2xs text-muted-foreground">
                        {item.file}
                      </span>
                    </span>
                  </Link>
                )
              })}
            </div>
          </div>
        </aside>

        {selected && (
          <div className="min-w-0">
            <div className="rounded-xl border border-line bg-card">
              <div className="flex flex-col gap-4 border-b border-line p-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <h2 className="section-title">
                      {selected.chinese ?? selected.title}
                    </h2>
                    <span className="font-mono text-xs text-muted-foreground">{selected.name}</span>
                  </div>
                  <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-muted-foreground">
                    {selected.description}
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 font-mono text-2xs text-muted-foreground">
                    <span className="rounded border border-line bg-soft px-1.5 py-0.5">
                      {selected.file}
                    </span>
                    <span>{fields} {ui("fieldsLabel")}</span>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Link
                    to={typeHref(selected.name)}
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    {ui("fieldGuide")}
                    <ArrowUpRight className="size-3" />
                  </Link>
                  <DownloadButton
                    href={`/api/examples/${encodeURIComponent(selected.name)}`}
                    filename={selected.file}
                  />
                  <CopyButton text={raw} />
                </div>
              </div>

              <Tabs value={tab} onValueChange={(v) => setTab(String(v))} className="p-4">
                <TabsList>
                  <TabsTrigger value="tree">{ui("structured")}</TabsTrigger>
                  <TabsTrigger value="raw">{ui("rawJSON")}</TabsTrigger>
                </TabsList>
                <TabsContent value="tree">
                  <div className="mt-3 max-h-[640px] overflow-auto rounded-xl border border-line bg-soft/25 p-4">
                    <JsonTree key={selected.name} data={selected.data} openDepth={3} />
                  </div>
                </TabsContent>
                <TabsContent value="raw">
                  <pre className="mt-3 max-h-[640px] overflow-auto rounded-xl border border-line bg-soft/25 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all">
                    {raw}
                  </pre>
                </TabsContent>
              </Tabs>
            </div>
          </div>
        )}
      </div>
    </>
  )
}
