import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { getJSON } from "./api"
import { useLocation, useNavigationType } from "react-router"
import { t } from "./messages"

// Retain the depth of each visited list, not copies of the underlying records.
const depths = new Map<string, number>()

interface Page<T> {
  data: T[]
  meta: { total?: number }
}

/**
 * 分页取数的累加器：无限滚动用。
 *
 * 和 useApi 的区别是它保留已经取到的行，只在 offset 上往后追加；
 * query 变了（换筛选条件）就整体重置。并发的旧请求用 generation 丢掉，
 * 否则快速切筛选时会把上一份结果悄悄拼进来。
 */
export function useFeed<T>(
  path: string,
  query: Record<string, string | undefined>,
  limit: number,
) {
  const key = JSON.stringify(query)
  const location = useLocation()
  const visit = `${location.key}:${path}:${key}`
  const restore = useNavigationType() === "POP"
  const depth = useMemo(() => restore ? depths.get(visit) ?? 0 : 0, [visit, restore])
  const [items, setItems] = useState<T[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | undefined>()
  const [hasMore, setHasMore] = useState(true)

  // 用 key 反解出参数，而不是在渲染期往 ref 里写 —— ref 只该在 effect 里动。
  const params = useMemo(() => JSON.parse(key) as Record<string, string | undefined>, [key])
  const offset = useRef(0)
  const inflight = useRef(false)
  const gen = useRef(0)

  const fetchPage = useCallback(
    async (from: number, mine: number) => {
      const p = new URLSearchParams()
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== "") p.set(k, v)
      }
      p.set("limit", String(limit))
      p.set("offset", String(from))
      const page = await getJSON<Page<T>>(`${path}?${p}`)
      if (mine !== gen.current) return
      setItems((prev) => (from === 0 ? page.data : [...prev, ...page.data]))
      offset.current = from + page.data.length
      if (depths.size >= 60 && !depths.has(visit)) depths.delete(depths.keys().next().value!)
      depths.set(visit, offset.current)
      const t = page.meta.total ?? 0
      setTotal(t)
      const more = page.data.length > 0 && offset.current < t
      setHasMore(more)
      return more
    },
    [limit, path, params, visit],
  )

  useEffect(() => {
    gen.current += 1
    const mine = gen.current
    offset.current = 0
    inflight.current = false
    setItems([])
    setTotal(0)
    setHasMore(true)
    setError(undefined)
    setLoading(true)
    const restorePages = async () => {
      let more = await fetchPage(0, mine)
      while (more && mine === gen.current && offset.current < depth) {
        more = await fetchPage(offset.current, mine)
      }
    }
    restorePages()
      .catch((e: unknown) => {
        if (mine === gen.current) setError(e instanceof Error ? e.message : t("board.error"))
      })
      .finally(() => {
        if (mine === gen.current) setLoading(false)
      })
  }, [key, fetchPage, depth])

  const loadMore = useCallback(() => {
    if (loading || inflight.current || !hasMore) return
    inflight.current = true
    const mine = gen.current
    setLoading(true)
    fetchPage(offset.current, mine)
      .catch((e: unknown) => {
        if (mine === gen.current) setError(e instanceof Error ? e.message : t("board.error"))
      })
      .finally(() => {
        inflight.current = false
        if (mine === gen.current) setLoading(false)
      })
  }, [fetchPage, hasMore, loading])

  return { items, total, loading, error, hasMore, loadMore }
}
