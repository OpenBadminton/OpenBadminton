import { useState } from "react"
import { ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function Primitive({ value }: { value: unknown }) {
  if (value === null) {
    return <span className="text-muted-foreground italic">null</span>
  }
  if (typeof value === "string") {
    return (
      <span className="break-all text-brand">
        &quot;{value}&quot;
      </span>
    )
  }
  if (typeof value === "number") {
    return <span className="text-foreground">{String(value)}</span>
  }
  if (typeof value === "boolean") {
    return <span className="text-brand">{String(value)}</span>
  }
  return <span className="text-muted-foreground">{String(value)}</span>
}

function Node({
  value,
  name,
  depth,
  openDepth,
  last,
}: {
  value: unknown
  name?: string
  depth: number
  openDepth: number
  last?: boolean
}) {
  const object = isObject(value)
  const array = Array.isArray(value)
  const container = object || array
  const [open, setOpen] = useState(depth < openDepth)

  if (!container) {
    return (
      <div className="flex gap-2 py-0.5 pl-5 leading-relaxed">
        {name !== undefined && <span className="shrink-0 text-foreground/70">{name}</span>}
        <Primitive value={value} />
        {!last && <span className="text-muted-foreground/40">,</span>}
      </div>
    )
  }

  const entries = array
    ? (value as unknown[]).map((v, i) => [String(i), v] as const)
    : Object.entries(value as Record<string, unknown>)
  const summary = array ? `[${entries.length}]` : `{${entries.length}}`

  return (
    <div className="py-0.5">
      <div className="flex items-center gap-1 leading-relaxed">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-1 rounded-sm px-1 -mx-1 text-left transition-colors hover:bg-soft"
          aria-expanded={open}
        >
          <ChevronRight
            className={cn("size-3 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")}
          />
          {name !== undefined && <span className="text-foreground/70">{name}</span>}
          <span className="font-mono text-2xs text-muted-foreground/80">{summary}</span>
        </button>
        {!last && !open && <span className="text-muted-foreground/40">,</span>}
      </div>
      {open && entries.length > 0 && (
        <div className="ml-[5px] border-l border-line pl-3">
          {entries.map(([key, child], i) => (
            <Node
              key={key}
              name={key}
              value={child}
              depth={depth + 1}
              openDepth={openDepth}
              last={i === entries.length - 1}
            />
          ))}
        </div>
      )}
      {open && entries.length > 0 && (
        <div className="pl-5 text-muted-foreground/50">{array ? "]" : "}"}{!last && ","}</div>
      )}
    </div>
  )
}

export default function JsonTree({
  data,
  openDepth = 2,
  className,
}: {
  data: unknown
  openDepth?: number
  className?: string
}) {
  if (isObject(data) || Array.isArray(data)) {
    const entries = Array.isArray(data)
      ? data.map((v, i) => [String(i), v] as const)
      : Object.entries(data as Record<string, unknown>)
    return (
      <div className={cn("font-mono text-sm leading-relaxed", className)}>
        <div className="text-muted-foreground/50">{Array.isArray(data) ? "[" : "{"}</div>
        <div className="border-l border-line pl-3 ml-[5px]">
          {entries.map(([key, value], i) => (
            <Node
              key={key}
              name={key}
              value={value}
              depth={1}
              openDepth={openDepth}
              last={i === entries.length - 1}
            />
          ))}
        </div>
        <div className="text-muted-foreground/50">{Array.isArray(data) ? "]" : "}"}</div>
      </div>
    )
  }
  return (
    <div className={cn("font-mono text-sm", className)}>
      <Primitive value={data} />
    </div>
  )
}
