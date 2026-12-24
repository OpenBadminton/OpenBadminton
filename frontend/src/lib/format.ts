import { ui } from "@/lib/ui"
import { useEffect, useState } from "react"

export const SCOPES = ["config", "profile", "derived", "event", "runtime"] as const
export type Scope = (typeof SCOPES)[number]

export interface ScopeMeta {
  label: string
  code: string
  dot: string
  chip: string
  bar: string
}

export const SCOPE_META: Record<Scope, ScopeMeta> = {
  config: {
    label: ui("configuration"),
    code: "CONFIG",
    dot: "bg-ink",
    chip: "border-line bg-soft text-foreground/80",
    bar: "bg-ink",
  },
  profile: {
    label: ui("profile"),
    code: "PROFILE",
    dot: "bg-brand-fill",
    chip: "border-line bg-soft text-foreground/80",
    bar: "bg-brand-fill",
  },
  derived: {
    label: ui("computed"),
    code: "DERIVED",
    dot: "bg-mark-fill",
    chip: "border-line bg-soft text-foreground/80",
    bar: "bg-mark-fill",
  },
  event: {
    label: ui("records"),
    code: "EVENT",
    dot: "bg-faint",
    chip: "border-line bg-soft text-foreground/80",
    bar: "bg-faint",
  },
  runtime: {
    label: ui("live"),
    code: "RUNTIME",
    dot: "bg-muted-foreground",
    chip: "border-line bg-soft text-foreground/80",
    bar: "bg-muted-foreground",
  },
}

export function scopeMeta(scope?: string): ScopeMeta {
  if (scope && scope in SCOPE_META) return SCOPE_META[scope as Scope]
  return {
    label: ui("enum"),
    code: "ENUM",
    dot: "bg-muted-foreground",
    chip: "border-border bg-muted text-muted-foreground",
    bar: "bg-muted-foreground",
  }
}

export function typeHref(name: string) {
  return `/model/sim/types/${encodeURIComponent(name)}`
}

export function exampleHref(name: string) {
  return `/model/sim/examples/${encodeURIComponent(name)}`
}

export function fmtNumber(value: unknown, digits = 2): string {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "—"
    if (Number.isInteger(value)) return String(value)
    const abs = Math.abs(value)
    if (abs >= 100) return value.toFixed(Math.min(1, digits))
    return value.toFixed(digits)
  }
  return String(value ?? "—")
}

export function fmtDefault(value: unknown): string {
  if (value === undefined) return "null"
  if (typeof value === "string") return `"${value}"`
  if (Array.isArray(value)) return JSON.stringify(value)
  if (value !== null && typeof value === "object") return JSON.stringify(value)
  return String(value)
}

export function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function useCopy(timeout = 1600) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = window.setTimeout(() => setCopied(false), timeout)
    return () => window.clearTimeout(t)
  }, [copied, timeout])
  const copy = async (text: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
        setCopied(true)
        return true
      }
      throw new Error("clipboard unavailable")
    } catch {
      try {
        const area = document.createElement("textarea")
        area.value = text
        area.setAttribute("readonly", "")
        area.style.position = "fixed"
        area.style.left = "-9999px"
        area.style.top = "0"
        document.body.appendChild(area)
        area.focus()
        area.select()
        const ok = document.execCommand("copy")
        area.remove()
        if (ok) setCopied(true)
        return ok
      } catch {
        return false
      }
    }
  }
  return { copied, copy }
}

export function shortType(type: string): string {
  return type
    .replace("map<string, ", "map<string,")
    .replace(" | null", "?")
}

export function usePageTitle(title?: string) {
  useEffect(() => {
    document.title = title ? `${title} · OpenBadminton` : ui("openbadmintonOpenBadmintonData")
  }, [title])
}

/** Two-letter monogram for a person, used wherever a portrait is missing. */
export function initialsOf(name: string) {
  // "(WJ) YOSEP" must not read as "(", and "Laldhuzuali ." must not read as "L.".
  const clean = name.replace(/\([^)]*\)/g, " ").trim()
  const parts = clean
    .split(/[\s/]+/)
    .map((part) => part.replace(/^[^\p{L}]+/u, ""))
    .filter(Boolean)
  if (parts.length === 0) return "?"
  // A Chinese name written without spaces reads better as two characters.
  if (parts.length === 1 && /[\u3400-\u9fff]/.test(parts[0])) return [...parts[0]].slice(0, 2).join("")
  const first = parts[0][0] ?? ""
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? "") : ""
  return (first + last).toUpperCase() || "?"
}
