import { Braces } from "lucide-react"
import { cn } from "@/lib/utils"
import { kindLabel } from "@/lib/site"

export default function KindBadge({
  kind,
  className,
}: {
  kind: "entity" | "object" | "enum"
  className?: string
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border border-line bg-soft px-1.5 py-0.5 text-2xs text-muted-foreground",
        className,
      )}
    >
      <Braces className="size-2.5" />
      {kindLabel(kind)}
    </span>
  )
}
