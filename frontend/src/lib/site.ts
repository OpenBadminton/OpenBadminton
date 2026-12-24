import { ui } from "@/lib/ui"
export const BROWSE_TYPES = [
  { key: "all", label: ui("all") },
  { key: "matches", label: ui("match") },
  { key: "persons", label: ui("people") },
  { key: "events", label: ui("tournament") },
] as const

export function kindLabel(kind?: string) {
  if (kind === "entity") return ui("entities")
  if (kind === "enum") return ui("enum")
  return ui("valueObjects")
}
