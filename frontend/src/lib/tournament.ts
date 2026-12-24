import { createContext } from "react"
import { currentLocale } from "./messages"

export type Artwork = Record<"banner" | "logo" | "face", Record<string, string>>
export const TournamentArt = createContext<Artwork | undefined>(undefined)

export function cardDay(day: string) {
  if (!day) return ""
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(currentLocale() === "en" ? "en-GB" : "zh-CN", {
    month: "short", day: "numeric", timeZone: "UTC",
  })
}
