import { currentLocale } from "@/lib/messages"
import { ui } from "@/lib/ui"
import { cn } from "@/lib/utils"
import type { CoverageStatus, CoverageView } from "@/lib/records"
import { useLabels } from "@/lib/records"
import { CoverageDot } from "./bits"

const REASONS: Record<string, string> = {
  partial_in_source: ui("partialSourceCoverage"),
  association_name_not_mapped_to_code: ui("someAssociationsHaveNoCountryCode"),
  not_in_source: ui("missingFromSource"),
  no_licensed_source: ui("noLicensedSourceAvailable"),
  not_licensed: ui("permissionRequired"),
  not_covered: ui("outOfScope"),
  not_yet_ingested: ui("notYetAvailable"),
}

const GAP_LABELS: Record<string, string> = {
  doubles: ui("doublesAndMixedDoubles"),
  live: ui("liveScores"),
  rally: ui("rallies"),
  video: ui("matchVideo"),
  weekly_rankings: ui("weeklyRankings"),
}

const coverageNotes: Record<string, string> = {
  "单打数据集没有场地信息": "No venue information in the singles dataset",
  "没有球场编号": "Court number unavailable",
  "零值/缺失都按没有算": "Zero and missing durations are excluded",
  "低级别赛事缺赛前排名": "Pre-match rankings are missing for lower tiers",
  "长尾球员缺生日": "Some birth dates are missing",
  "协会名未对上 BWF/IOC 码时为空": "No matching BWF or IOC code",
  "源里只有 6%，其余来自 Wikidata（能对上 P3620 的人）": "6% from the source; others matched via Wikidata P3620",
  "源里只有 6%，其余来自 Wikidata": "6% from the source; others from Wikidata",
  "BWF 球员 ID": "BWF player ID",
  "中文名来自 Wikidata，覆盖能对上 P3620 的人": "Chinese names from Wikidata via P3620",
  "只有赛前排名快照，没有按周发布的排名实体": "Pre-match rankings only; no weekly history",
  "只有局级比分，没有回合级": "Game scores only; no rallies",
  "还没有视频链接": "No video links yet",
}

const ENTITY_ORDER = ["person", "athlete", "match", "game"]

export function reasonText(r?: string) {
  if (!r) return ""
  if (r.startsWith("walkover")) return ui("walkoversAndUnknownResultsHaveNo")
  if (currentLocale() === "en" && /\p{Script=Han}/u.test(r)) {
    const count = r.match(/(?:共 )([0-9,]+) 场/)
    if (count) return ui("matchesLabelTextText", count[1])
    return coverageNotes[r] ?? ui("partialSourceCoverage")
  }
  return REASONS[r] ?? r
}

/** 已整理数据的字段覆盖：按实体分组，每个字段一个状态 */
export default function CoverageMatrix({ cov, className }: { cov: CoverageView; className?: string }) {
  const { model } = useLabels()
  const entityLabel = (e: string) => model?.entities.find((x) => x.name === e)?.label ?? e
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
  const groups = ENTITY_ORDER.map((e) => ({
    e,
    rows: cov.fields.filter((f) => f.field === e || f.field.startsWith(e + ".")),
  })).filter((g) => g.rows.length)

  return (
    <div className={cn("grid items-start gap-4 sm:grid-cols-2", className)}>
      {groups.map((g) => (
        <div key={g.e} className="rounded-lg border border-line bg-card px-4 pb-2 pt-3.5">
          <h3 className="flex items-baseline justify-between border-b border-line pb-2.5 text-sm font-semibold">
            {entityLabel(g.e)}
            <span className="font-mono text-xs font-normal text-muted-foreground">{g.e}</span>
          </h3>
          <ul className="divide-y divide-line/70">
            {g.rows.map((r) => (
              <li key={r.key ?? r.field} className="py-2" title={r.field}>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span>{fieldLabel(r.field)}</span>
                  <StatusText status={r.status} />
                </div>
                {r.reason && <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{reasonText(r.reason)}</p>}
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="pt-2 sm:col-span-2">
        <h3 className="text-sm text-muted-foreground">{ui("notCovered")}</h3>
        <ul className="mt-2 grid gap-x-8 gap-y-1.5 sm:grid-cols-2">
          {cov.gaps.map((g) => (
            <li key={g.key ?? g.label} className="flex items-baseline gap-2 text-sm">
              <CoverageDot status="unavailable" className="translate-y-[-1px]" />
              <span>{GAP_LABELS[g.key] ?? g.label}</span>
              <span className="text-muted-foreground">{reasonText(g.reason)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

export function StatusPill({ status }: { status: CoverageStatus }) {
  const { model } = useLabels()
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-xs",
        status === "ok" && "bg-ok/12 text-foreground",
        status === "partial" && "bg-partial/18 text-foreground",
        (status === "unavailable" || status === "not_applicable") && "bg-soft text-muted-foreground",
      )}
    >
      <CoverageDot status={status} />
      {model?.coverageStatuses[status] ?? status}
    </span>
  )
}

/** 列表里用的轻量状态：圆点 + 灰字，不加底色 */
export function StatusText({ status }: { status: CoverageStatus }) {
  const { model } = useLabels()
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 text-xs",
        status === "ok" ? "text-foreground/80" : "text-muted-foreground",
      )}
    >
      <CoverageDot status={status} />
      {model?.coverageStatuses[status] ?? status}
    </span>
  )
}
