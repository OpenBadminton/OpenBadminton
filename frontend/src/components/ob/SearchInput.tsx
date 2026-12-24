import { Search } from "lucide-react"
import { cn } from "@/lib/utils"

/**
 * The site's one search field: used as a filter on list pages and as the whole
 * point of the search page, so both start with the same control.
 */
export function SearchInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  autoFocus,
  className,
}: {
  value: string
  onChange: (v: string) => void
  placeholder: string
  ariaLabel: string
  autoFocus?: boolean
  className?: string
}) {
  return (
    <div className={cn("relative min-w-[180px] flex-1", className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoFocus={autoFocus}
        className="h-9 w-full rounded-md border border-line bg-card pl-9 pr-3 text-sm outline-none transition-colors placeholder:text-muted-foreground hover:border-foreground/20 focus-visible:border-brand/50"
      />
    </div>
  )
}
