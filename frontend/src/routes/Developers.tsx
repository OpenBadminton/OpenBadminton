import { ui } from "@/lib/ui"
import { ArrowUpRight } from "lucide-react"
import { useApi } from "@/lib/api"
import { usePageTitle } from "@/lib/format"
import CopyButton from "@/components/site/CopyButton"

interface Endpoint {
  method: string
  path: string
  description: string
  example?: string
}

interface ApiIndex {
  baseUrl: string
  endpoints: Endpoint[]
}

const FACTS = [
  [ui("format"), ui("jsonUTF8MarkdownForLlms")],
  [ui("authentication"), ui("noneReadOnly")],
  [ui("cors"), "Access-Control-Allow-Origin: *"],
  [ui("response"), ui("dataMetaMetaSampleIndicatesExample")],
] as const

export default function Developers() {
  usePageTitle(ui("developers"))
  const index = useApi<ApiIndex>("/api")
  const base = index.data?.baseUrl ?? window.location.origin

  const snippet = ui("overviewOfEntitiesFieldsEndpointsAnd", base, base, base, base, base)

  return (
    <div className="container-page py-10 md:py-12">
      <h1 className="display-lg">{ui("developers")}</h1>
      <p className="mt-3 max-w-2xl text-base leading-relaxed text-muted-foreground">
        {ui("eachRecordHasAJSONRepresentation")} <a href="/llms.txt" className="code text-brand hover:underline">/llms.txt</a>{ui("forEntitiesFieldsAndEndpoints")}
      </p>

      <dl className="mt-8 grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
        {FACTS.map(([k, v]) => (
          <div key={k} className="bg-card px-4 py-3">
            <dt className="text-xs text-muted-foreground">{k}</dt>
            <dd className="mt-1 text-sm">{v}</dd>
          </div>
        ))}
      </dl>

      <section className="mt-12">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h2 className="section-title">{ui("quickStart")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{ui("baseURL")}<span className="code">{base}</span></p>
          </div>
          <CopyButton text={snippet} />
        </div>
        <pre className="mt-4 overflow-x-auto rounded-xl bg-court px-5 py-4 font-mono text-xs leading-[1.8] text-court-line">
          {snippet.split("\n").map((line, i) => (
            <div key={i} className={line.startsWith("#") ? "opacity-50" : undefined}>
              {line || " "}
            </div>
          ))}
        </pre>
      </section>

      <section className="mt-12">
        <h2 className="section-title">{ui("api")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {ui("theEndpointListComesFrom")}<a href="/api" className="code hover:text-foreground">GET /api</a>{ui("andReflectsTheServerRoutes")}
        </p>
        <div className="mt-4 overflow-x-auto rounded-xl border border-line bg-card">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b border-line bg-soft/50 text-left text-sm">
              <tr>
                <th className="px-4 py-2.5 font-medium">{ui("path")}</th>
                <th className="px-4 py-2.5 font-medium">{ui("description")}</th>
                <th className="w-20 px-4 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {index.loading && (
                <tr>
                  <td colSpan={3} className="px-4 py-6 text-center text-muted-foreground">
                    {ui("loadingLabelText")}
                  </td>
                </tr>
              )}
              {index.error && (
                <tr>
                  <td colSpan={3} className="px-4 py-6 text-center text-muted-foreground">
                    {ui("unableToLoadAPIIndex")}{index.error}
                  </td>
                </tr>
              )}
              {index.data?.endpoints.map((e) => {
                const href = e.example ?? (e.path.includes("{") ? undefined : e.path)
                return (
                  <tr key={e.path} className="align-top">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-sm">
                      <span className="mr-2 text-xs font-medium text-brand">{e.method}</span>
                      {e.path}
                    </td>
                    <td className="px-4 py-3 text-sm leading-relaxed text-muted-foreground">{e.description}</td>
                    <td className="px-4 py-3 text-right">
                      {href && (
                        <a
                          href={href}
                          className="inline-flex items-center gap-0.5 whitespace-nowrap text-xs text-muted-foreground hover:text-brand"
                          title={href}
                        >
                          {ui("open")}
                          <ArrowUpRight className="size-3.5" />
                        </a>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-12">
        <h2 className="section-title">{ui("responseFormat")}</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div>
            <p className="text-sm text-muted-foreground">{ui("listsIncludePaginationInMetaMaximum")}</p>
            <pre className="mt-2 overflow-x-auto rounded-xl border border-line bg-card p-4 font-mono text-xs leading-relaxed">{`{
  "data": [ { "match_id": "01m7…", … } ],
  "meta": {
    "schemaVersion": "0.9.0",
    "sample": true,
    "total": 1, "limit": 50, "offset": 0
  }
}`}</pre>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">{ui("errorsIncludeAnHTTPStatusCode")}</p>
            <pre className="mt-2 overflow-x-auto rounded-xl border border-line bg-card p-4 font-mono text-xs leading-relaxed">{ui("http11404NotFound")}</pre>
          </div>
        </div>
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
          {ui("idsAreOpaque26CharacterLowercase")}
          <span className="code">match_id</span> {ui("refersToAMatch")}<span className="code">event_id</span> {ui("toAnEventDoNotDecode")} <span className="code">null</span>{ui("withReasonsRecordedIn")}<span className="code">coverage</span> {ui("periodLabelTextTextText")}
        </p>
      </section>
    </div>
  )
}
