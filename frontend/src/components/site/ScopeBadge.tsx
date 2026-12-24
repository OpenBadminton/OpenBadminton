import { cn } from "@/lib/utils"
import { scopeMeta } from "@/lib/format"

export default function ScopeBadge({
  scope,
  code = false,
  className,
}: {
  scope?: string
  code?: boolean
  className?: string
}) {
  const meta = scopeMeta(scope)
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium",
        meta.chip,
        className,
      )}
    >
      <span className={cn("size-1.5 rounded-full", meta.dot)} />
      {code ? meta.code : meta.label}
    </span>
  )
}
