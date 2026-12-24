import { ui } from "@/lib/ui"
import { Link } from "react-router"
import type { TypeSummary } from "@/lib/types"
import { cn } from "@/lib/utils"
import { scopeMeta, typeHref } from "@/lib/format"
import EntityIcon from "./EntityIcon"

export default function EntityCard({
  entity,
  className,
}: {
  entity: TypeSummary
  index?: number
  className?: string
}) {
  const scope = scopeMeta(entity.scope)
  return (
    <Link
      to={typeHref(entity.name)}
      className={cn(
        "lift group flex h-full flex-col rounded-xl border border-line bg-card p-4",
        className,
      )}
    >
      <div className="flex items-center gap-2.5">
        <EntityIcon name={entity.name} className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-brand" />
        <h3 className="font-semibold">{entity.chinese ?? entity.title}</h3>
        <span className="truncate font-mono text-xs text-muted-foreground">{entity.name}</span>
      </div>

      <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">{entity.description}</p>

      <div className="num mt-3 flex items-center gap-3 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className={cn("size-1.5 rounded-full", scope.dot)} />
          {scope.label}
        </span>
        <span>{entity.fieldCount} {ui("fields")}</span>
        <span>{entity.requiredCount} {ui("required")}</span>
      </div>
    </Link>
  )
}
