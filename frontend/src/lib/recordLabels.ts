import type { ModelEntity, RecordModel } from "./records"
import { currentLocale } from "./messages"

// The API supplies Chinese display labels. Map the stable enum codes for English;
// never replace values in the API cache, raw JSON, IDs or query parameters.
const labels: Record<string, Record<string, string>> = {
  discipline: { MS: "Men’s singles", WS: "Women’s singles", MD: "Men’s doubles", WD: "Women’s doubles", XD: "Mixed doubles", TEAM: "Team" },
  round: { F: "Final", SF: "Semifinal", QF: "Quarterfinal", Q: "Qualifying", GROUP: "Group stage", OTHER: "Other" },
  gender: { M: "Male", F: "Female", X: "Other" },
  handedness: { right: "Right-handed", left: "Left-handed", both: "Ambidextrous" },
  status: { resolved: "Verified", unresolved: "Unverified", completed: "Completed", walkover: "Walkover", retired: "Retired", live: "In progress", scheduled: "Scheduled" },
  level: { pro: "Professional", semi_pro: "Semi-professional" },
  kind: { olympic: "Olympic Games", superseries: "Superseries", grand_prix: "Grand Prix", multi_sport: "Multi-sport", world_tour: "World Tour", world_championship: "World Championships" },
  tier: { OG: "Olympic Games", WC: "World Championships", WTF: "World Tour Finals", SSF: "Superseries Finals", SSP: "Superseries Premier", SS: "Superseries", GPG: "Grand Prix Gold", GP: "Grand Prix", IC: "International Challenge", IS: "International Series", FS: "Future Series" },
  script: { Latn: "Latin", Hans: "Simplified Chinese", Hant: "Traditional Chinese" },
  coverage: { ok: "Complete", partial: "Partial", unavailable: "Unavailable", not_applicable: "Not applicable" },
}

export function humanize(code: string) {
  return code.replace(/_/g, " ").replace(/^./, c => c.toUpperCase()).replace(/\bid\b/gi, "ID")
}

export function englishLabel(field: string, code: string) {
  if (field === "round" && /^R\d+$/.test(code)) return `Round ${+code.slice(1) > 8 ? "of " : ""}${code.slice(1)}`
  if (field === "tier" && /^S\d+$/.test(code)) return `Super ${code.slice(1)}`
  return labels[field]?.[code] ?? humanize(code)
}

function displayEntity(entity: ModelEntity): ModelEntity {
  return {
    ...entity,
    label: humanize(entity.name),
    fields: entity.fields.map(field => ({
      ...field,
      label: humanize(field.name),
      enumLabels: field.enumLabels && Object.fromEntries(Object.keys(field.enumLabels).map(code => [code, englishLabel(field.name, code)])),
    })),
  }
}

export function displayModel(model: RecordModel): RecordModel {
  if (currentLocale() !== "en") return model
  return {
    ...model,
    entities: model.entities.map(displayEntity),
    objects: model.objects.map(displayEntity),
    coverageStatuses: { ok: "Complete", partial: "Partial", unavailable: "Unavailable", not_applicable: "Not applicable" },
  }
}
