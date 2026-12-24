import { ui } from "@/lib/ui"
import { useEffect, useState, useSyncExternalStore } from "react"

import { currentLocale, t } from "./messages"

const cache = new Map<string, Promise<unknown>>()
const cooldownKey = "ob:legacy-retry-at"
const listeners = new Set<() => void>()
let retryAt = 0
try {
  const saved = Number(sessionStorage.getItem(cooldownKey))
  if (Number.isFinite(saved) && saved > Date.now()) retryAt = saved
} catch { /* Storage may be unavailable. */ }

function setCooldown(value: number) {
  if (retryAt === value) return
  retryAt = value
  try {
    if (value) sessionStorage.setItem(cooldownKey, String(value))
    else sessionStorage.removeItem(cooldownKey)
  } catch { /* The in-memory deadline still applies. */ }
  listeners.forEach(notify => notify())
}

function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => { listeners.delete(notify) }
}

export function useRetryAt() {
  return useSyncExternalStore(subscribe, () => retryAt, () => 0)
}

// Retry-After accepts either delta seconds or an HTTP date. Keep the longest
// deadline when several legacy endpoints hit the same quota concurrently.
function deadline(header: string | null) {
  const now = Date.now()
  const raw = header?.trim() ?? ""
  const until = /^\d+$/.test(raw) ? now + Number(raw) * 1000 : Date.parse(raw)
  return Number.isSafeInteger(until) && until >= now ? until : now + 60000
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
    this.name = "ApiError"
  }
}

export async function fetchRecords(url: string, init?: RequestInit): Promise<Response> {
  const legacy = url.startsWith("/api/") && !url.startsWith("/api/v1/")
  if (legacy && retryAt > Date.now()) throw new ApiError(429, t("api.rateLimited"))
  const res = await fetch(url, { headers: { Accept: "application/json" }, ...init })
  if (legacy && res.status === 429) {
    setCooldown(Math.max(retryAt, deadline(res.headers.get("Retry-After"))))
    throw new ApiError(429, t("api.rateLimited"))
  }
  if (legacy && res.ok && retryAt && retryAt <= Date.now()) setCooldown(0)
  return res
}

export function getJSON<T>(url: string): Promise<T> {
  const hit = cache.get(url)
  if (hit) return hit as Promise<T>
  const p = fetchRecords(url).then(async (res) => {
    if (!res.ok) {
      let message = ui("requestFailed", res.status)
      try {
        const body = (await res.json()) as { error?: string }
        if (body?.error && (currentLocale() !== "en" || !/\p{Script=Han}/u.test(body.error))) message = body.error
      } catch {
        /* 非 JSON 错误体 */
      }
      throw new ApiError(res.status, message)
    }
    return (await res.json()) as T
  })
  p.catch(() => cache.delete(url))
  cache.set(url, p)
  return p as Promise<T>
}

export function clearApiCache() {
  cache.clear()
}

interface ApiState<T> {
  data?: T
  error?: string
  status?: number
  loading: boolean
}

function useRequest<T>(url: string | null, load: (key: string) => Promise<T>): ApiState<T> {
  const [state, setState] = useState<ApiState<T> & { key: string }>()

  useEffect(() => {
    if (!url) return
    let alive = true
    load(url)
      .then((data) => {
        if (alive) setState({ key: url, data, loading: false })
      })
      .catch((err: unknown) => {
        if (!alive) return
        setState({
          key: url,
          loading: false,
          error: err instanceof Error ? err.message : ui("couldNotLoadData"),
          status: err instanceof ApiError ? err.status : undefined,
        })
      })
    return () => {
      alive = false
    }
  }, [url, load])

  return state?.key === url ? state : { loading: Boolean(url) }
}

export function useApi<T>(url: string | null): ApiState<T> {
  return useRequest<T>(url, getJSON)
}

export function useOverview() {
  return useApi<import("./types").Overview>("/api/overview")
}

export function useType(name: string | undefined) {
  return useApi<import("./types").TypeDetail>(
    name ? `/api/types/${encodeURIComponent(name)}` : null,
  )
}

export function useExamples() {
  return useApi<import("./types").ExamplesResponse>("/api/examples")
}

// Legacy /api lists cap one page at this many rows (backend legacyMaxLimit).
export const LEGACY_PAGE = 100

interface Page<T> {
  data: T[]
  meta: { total: number } & Record<string, unknown>
}

// getAllPages fetches every page of a legacy list and returns one envelope
// with all rows, so callers that filter client-side keep seeing everything.
export async function getAllPages<T>(path: string): Promise<Page<T>> {
  const sep = path.includes("?") ? "&" : "?"
  const first = await getJSON<Page<T>>(`${path}${sep}limit=${LEGACY_PAGE}`)
  const rest = []
  for (let off = LEGACY_PAGE; off < first.meta.total; off += LEGACY_PAGE) {
    rest.push(getJSON<Page<T>>(`${path}${sep}limit=${LEGACY_PAGE}&offset=${off}`))
  }
  const pages = await Promise.all(rest)
  return { ...first, data: first.data.concat(...pages.map((p) => p.data)) }
}

// useAllPages is useApi over getAllPages.
export function useAllPages<T>(path: string | null): ApiState<Page<T>> {
  return useRequest<Page<T>>(path, getAllPages)
}
