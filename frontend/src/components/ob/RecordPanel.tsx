import { ui } from "@/lib/ui"
import { useState, type ReactNode } from "react"
import { Check, ChevronRight, Copy, ExternalLink } from "lucide-react"
import { cn } from "@/lib/utils"
import { useCopy } from "@/lib/format"
import type { BaseRecord, CoverageStatus } from "@/lib/records"
import { useLabels } from "@/lib/records"
import JsonTree from "@/components/site/JsonTree"
import { CoverageDot, CoverageLabel } from "./bits"

function CopyMono({ text, className }: { text: string; className?: string }) {
  const { copied, copy } = useCopy()
  return (
    <button
      onClick={() => copy(text)}
      title={ui("copy")}
      className={cn(
        "group inline-flex max-w-full items-center gap-1.5 font-mono text-xs text-foreground/85 transition-colors hover:text-foreground",
        className,
      )}
    >
      <span className="truncate">{text}</span>
      {copied ? (
        <Check className="size-3 shrink-0 text-brand" />
      ) : (
        <Copy className="size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-60" />
      )}
    </button>
  )
}

const EXTERNAL: Record<string, (v: string) => string | undefined> = {
  wikidata_id: (v) => `https://www.wikidata.org/wiki/${v}`,
}

function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className="shrink-0 text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right text-sm">{children}</dd>
    </div>
  )
}

/**
 * 侧栏：这条记录的身份、来源与覆盖。数据模型里每个实体都内嵌 provenance / coverage，
 * 所以每个记录页都有这一块。
 */
export function RecordPanel({
  entity,
  record,
  idField,
  externalIds = [],
  api,
}: {
  entity: string
  record: BaseRecord
  idField: string
  externalIds?: string[]
  api: string
}) {
  const { model } = useLabels()
  const ent = model?.entities.find((e) => e.name === entity)
  const fieldLabel = (f: string) => ent?.fields.find((x) => x.name === f)?.label ?? f
  // 记录可能没带 provenance（例如从别处导入的行），缺字段就照实说"未知"，不要炸。
  const pv = (record.provenance ?? {}) as unknown as Record<string, string | undefined>
  const cov = Object.entries(record.coverage ?? {}) as [string, CoverageStatus][]
  const order: CoverageStatus[] = ["unavailable", "partial", "not_applicable", "ok"]
  cov.sort((a, b) => order.indexOf(a[1]) - order.indexOf(b[1]))

  return (
    <aside className="space-y-6 text-sm">
      <section>
        <h3 className="mb-1 text-xs font-medium text-muted-foreground">{ui("identifiers")}</h3>
        <dl className="divide-y divide-line">
          <Row label={fieldLabel(idField)}>
            <CopyMono text={String(record[idField])} />
          </Row>
          {externalIds.map((k) => {
            const v = record[k] as string | null | undefined
            const href = v ? EXTERNAL[k]?.(v) : undefined
            return (
              <Row key={k} label={fieldLabel(k)}>
                {v ? (
                  href ? (
                    <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-xs text-brand hover:underline">
                      {v}
                      <ExternalLink className="size-3" />
                    </a>
                  ) : (
                    <CopyMono text={v} />
                  )
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <CoverageDot status={(record.coverage?.[k] as CoverageStatus) ?? "unavailable"} />
                    {ui("none")}
                  </span>
                )}
              </Row>
            )
          })}
        </dl>
      </section>

      <section>
        <h3 className="mb-1 text-xs font-medium text-muted-foreground">{ui("source")}</h3>
        <dl className="divide-y divide-line">
          <Row label={ui("source")}>
            <span className="font-mono text-xs">{pv.source_id ?? ui("unknown")}</span>
            {pv.source_version && <span className="text-muted-foreground"> · v{pv.source_version}</span>}
          </Row>
          <Row label={ui("retrieved")}>
            <span className="num">{pv.retrieved_at ? pv.retrieved_at.slice(0, 10) : "—"}</span>
          </Row>
          {pv.source_record_id && (
            <Row label={ui("sourceRecord")}>
              <CopyMono text={pv.source_record_id} />
            </Row>
          )}
        </dl>
        {pv.notes && <p className="mt-2 rounded-md bg-soft px-3 py-2 text-sm leading-relaxed text-muted-foreground">{pv.notes}</p>}
      </section>

      <section>
        <h3 className="mb-1 text-xs font-medium text-muted-foreground">{ui("fieldCoverage")}</h3>
        {cov.length === 0 ? (
          <p className="py-1.5 text-sm text-muted-foreground">{ui("allFieldsAreComplete")}</p>
        ) : (
          <dl className="divide-y divide-line">
            {cov.map(([k, st]) => (
              <Row key={k} label={<span className="font-mono text-xs">{k}</span>}>
                <span className="text-muted-foreground">
                  <CoverageLabel status={st} />
                </span>
              </Row>
            ))}
          </dl>
        )}
        <p className="mt-1.5 text-xs text-muted-foreground">{ui("unlistedFieldsAreComplete")}</p>
      </section>

      <section>
        <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">{ui("api")}</h3>
        <div className="flex items-center gap-2 rounded-md border border-line bg-card px-2.5 py-1.5">
          <span className="font-mono text-2xs font-semibold text-brand">GET</span>
          <CopyMono text={api} className="min-w-0 flex-1" />
          <a href={api} target="_blank" rel="noreferrer" className="text-muted-foreground hover:text-foreground" aria-label={ui("openInNewTab")}>
            <ExternalLink className="size-3.5" />
          </a>
        </div>
      </section>
    </aside>
  )
}

/** 页面底部：原始记录。默认收起成一行，展开后可在结构 / JSON 之间切换 */
export function RawRecord({ data, title = ui("rawRecord") }: { data: unknown; title?: string }) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<"tree" | "raw">("tree")
  const text = JSON.stringify(data, null, 2)
  const { copied, copy } = useCopy()
  const keys = data && typeof data === "object" ? Object.keys(data as object).length : 0
  return (
    <section id="raw" className="scroll-mt-24 overflow-hidden rounded-xl border border-line bg-card">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <button
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="group flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <ChevronRight className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
          <span className="truncate font-medium">{title}</span>
          <span className="hidden truncate text-sm text-muted-foreground sm:inline">
            {keys} {ui("topLevelFieldsExpandedLinks")}{open ? ui("collapse") : ui("expand")}
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-2 text-sm">
          {open && (
            <div className="flex rounded-md bg-soft p-0.5">
              {(
                [
                  ["tree", ui("structure")],
                  ["raw", "JSON"],
                ] as const
              ).map(([k, l]) => (
                <button
                  key={k}
                  onClick={() => setMode(k)}
                  className={cn("rounded px-2.5 py-1", mode === k ? "bg-card font-medium shadow-sm" : "text-muted-foreground hover:text-foreground")}
                >
                  {l}
                </button>
              ))}
            </div>
          )}
          <button onClick={() => copy(text)} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-muted-foreground hover:bg-soft hover:text-foreground">
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? ui("copied") : ui("copyJSON")}
          </button>
        </div>
      </div>
      {open && (
        <div className="max-h-[520px] overflow-auto border-t border-line p-4">
          {mode === "tree" ? (
            <JsonTree data={data} openDepth={2} />
          ) : (
            <pre className="font-mono text-xs leading-relaxed whitespace-pre-wrap break-all">{text}</pre>
          )}
        </div>
      )}
    </section>
  )
}
