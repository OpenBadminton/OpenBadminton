export interface SchemaMeta {
  id: string
  version: string
  title: string
  description: string
}

export interface Counts {
  entities: number
  defs: number
  enums: number
  examples: number
  fields: number
  units: number
}

export interface EnumValue {
  value: string
  label: string
}

export type TypeKind = "entity" | "object" | "enum"
export type FieldKind = "ref" | "array" | "map" | "enum" | "scalar" | "union" | "object"

export interface TypeSummary {
  name: string
  title: string
  chinese?: string
  description: string
  kind: TypeKind
  scope?: string
  scopeLabel?: string
  fieldCount: number
  requiredCount: number
  hasExample: boolean
  exampleFile?: string
  exampleSource?: string
  options?: EnumValue[]
  usedBy: string[]
}

export interface FieldInfo {
  name: string
  label: string
  description?: string
  type: string
  typeKind: FieldKind
  ref?: string
  refs?: string[]
  unit?: string
  default?: unknown
  hasDefault: boolean
  required: boolean
  nullable: boolean
  readOnly?: boolean
  derived?: boolean
  options?: EnumValue[]
}

export interface TypeDetail extends TypeSummary {
  fields: FieldInfo[]
  refs?: string[]
  example?: unknown
  examplePath?: string
  exampleEntity?: string
}

export interface Overview {
  schema: SchemaMeta
  counts: Counts
  types: TypeSummary[]
}

export interface ExampleItem {
  name: string
  chinese?: string
  title: string
  description: string
  file: string
  data: unknown
}

export interface ExamplesResponse {
  version: string
  examples: ExampleItem[]
}
