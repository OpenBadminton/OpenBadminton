/* eslint-disable @typescript-eslint/no-explicit-any */
export type Json = Record<string, any>

export function obj(value: unknown): Json {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {}
}

export function list(value: unknown): any[] {
  return Array.isArray(value) ? value : []
}

export function num(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback
}

export function str(value: unknown, fallback = "—"): string {
  return typeof value === "string" ? value : fallback
}

export function vec(value: unknown): number[] {
  return Array.isArray(value) ? value.filter((v) => typeof v === "number") : []
}

export function speed(v: number[]): number {
  return Math.sqrt(v.reduce((sum, x) => sum + x * x, 0))
}
