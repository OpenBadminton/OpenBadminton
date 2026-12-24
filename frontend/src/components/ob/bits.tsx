import { ui } from "@/lib/ui"
import type { ReactNode } from "react"
import { Link } from "react-router"
import { ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"
import type { CoverageStatus, PersonRef, Side } from "@/lib/records"
import { personHref, useLabels } from "@/lib/records"

/** 三位国家 / 地区码：等宽小字，不加边框，免得每行多出一个盒子。 */
export function CountryTag({ code, className }: { code?: string | null; className?: string }) {
  if (!code) return null
  return (
    <span className={cn("inline-flex shrink-0 items-baseline font-mono text-2xs tracking-wide text-muted-foreground", className)}>
      {code}
    </span>
  )
}

export function SideMark({ side, className }: { side: Side; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-block size-1.5 shrink-0 rounded-full", side === "a" ? "bg-side-a" : "bg-side-b", className)}
    />
  )
}

/**
 * 签名细节：对阵表上给胜方打的那个小方块。
 * 比分、卡片、搜索结果里凡是出现胜负，都用同一个记号；没分出胜负时留空占位，不换布局。
 */
export function WinnerSquare({ side, className }: { side?: Side | null; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block size-1.5 shrink-0 rounded-[1px]",
        side === "a" ? "bg-side-a" : side === "b" ? "bg-side-b" : "bg-transparent",
        className,
      )}
    />
  )
}

export function PlayerName({
  p,
  className,
  zh = true,
  link = true,
}: {
  p: PersonRef
  className?: string
  zh?: boolean
  link?: boolean
}) {
  const body = (
    <>
      <span className="truncate">{p.name}</span>
      {zh && p.name_zh && <span className="shrink-0 font-normal text-muted-foreground">{p.name_zh}</span>}
    </>
  )
  if (!link || p.unresolved) return <span className={cn("inline-flex min-w-0 items-baseline gap-1.5", className)}>{body}</span>
  return (
    <Link
      to={personHref(p.person_id)}
      className={cn("inline-flex min-w-0 items-baseline gap-1.5 hover:underline hover:underline-offset-4", className)}
    >
      {body}
    </Link>
  )
}

export function Crumbs({ items }: { items: { label: ReactNode; to?: string }[] }) {
  return (
    <nav aria-label={ui("position")} className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
      {items.map((it, i) => (
        <span key={i} className="inline-flex items-center gap-1">
          {i > 0 && <ChevronRight className="size-3 opacity-40" />}
          {it.to ? (
            <Link to={it.to} className="transition-colors hover:text-foreground">
              {it.label}
            </Link>
          ) : (
            <span className="text-foreground/70">{it.label}</span>
          )}
        </span>
      ))}
    </nav>
  )
}

const COVERAGE_CLASS: Record<CoverageStatus, string> = {
  ok: "bg-ok",
  partial: "bg-partial",
  unavailable: "bg-missing",
  not_applicable: "bg-transparent ring-1 ring-inset ring-missing",
}

export function CoverageDot({ status, className }: { status: CoverageStatus; className?: string }) {
  return <span aria-hidden="true" className={cn("inline-block size-1.5 shrink-0 rounded-full", COVERAGE_CLASS[status], className)} />
}

export function CoverageLabel({ status }: { status: CoverageStatus }) {
  const { model } = useLabels()
  return (
    <span className="inline-flex items-center gap-1.5">
      <CoverageDot status={status} />
      {model?.coverageStatuses[status] ?? status}
    </span>
  )
}

/** 分区标题：一行字加一条右侧的注脚，没有眉标、没有色块。 */
export function SectionTitle({
  title,
  aside,
  id,
  className,
}: {
  title: ReactNode
  aside?: ReactNode
  id?: string
  className?: string
}) {
  return (
    <div id={id} className={cn("mb-3 flex scroll-mt-24 items-baseline justify-between gap-4", className)}>
      <h2 className="subsection-title">{title}</h2>
      {aside && <div className="num text-xs text-muted-foreground">{aside}</div>}
    </div>
  )
}

/** 键值事实网格：缺值显示破折号，并可标出覆盖状态 */
export function Facts({
  items,
  className,
}: {
  items: { label: ReactNode; value: ReactNode; status?: CoverageStatus; hint?: ReactNode }[]
  className?: string
}) {
  return (
    <dl className={cn("grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-3", className)}>
      {items.map((it, i) => (
        <div key={i} className="bg-card px-4 py-3">
          <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {it.label}
            {it.status && it.status !== "ok" && <CoverageDot status={it.status} />}
          </dt>
          <dd
            className={cn(
              "num mt-1 line-clamp-2 text-sm font-medium",
              (it.value === "—" || it.value == null) && "font-normal text-muted-foreground",
            )}
          >
            {it.value ?? "—"}
          </dd>
          {it.hint && <dd className="mt-0.5 truncate text-xs text-muted-foreground">{it.hint}</dd>}
        </div>
      ))}
    </dl>
  )
}

export function Code({ children, className }: { children: ReactNode; className?: string }) {
  return <code className={cn("rounded-sm bg-soft px-1 py-0.5 font-mono text-[0.85em]", className)}>{children}</code>
}
