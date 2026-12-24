import { ui } from "@/lib/ui"
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { cn } from "@/lib/utils"

/**
 * 瀑布流：列表改成无限滚动之后，卡片高度不一样（比分 1–3 行、标题会折行），
 * 等高的 grid 会留下大片空隙，所以按列排、每列各自流动。
 *
 * 摆放规则是"放进当前最矮的一列"，这样追加新一页时不会把已经看过的卡片重新洗牌
 * —— 这是 CSS multi-column 做不到的（它每次都会整体重排，滚动到一半内容会跳）。
 *
 * 列数按容器宽度算（ResizeObserver），最多 4 列。
 */
export function Masonry<T>({
  items,
  render,
  keyOf,
  resetKey,
  minColumnWidth = 260,
  gap = 12,
  className,
}: {
  items: T[]
  render: (item: T) => ReactNode
  keyOf: (item: T) => string
  /** 变了就整体重排（例如换了筛选条件） */
  resetKey?: string
  minColumnWidth?: number
  gap?: number
  className?: string
}) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const colRefs = useRef<(HTMLDivElement | null)[]>([])
  const heights = useRef<number[]>([])
  const counts = useRef<number[]>([])
  const placed = useRef(0)
  const lastReset = useRef<string | undefined>(undefined)

  const [columns, setColumns] = useState(1)
  const [buckets, setBuckets] = useState<T[][]>([[]])

  // 列数跟着容器宽度走
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const calc = () => {
      const w = el.clientWidth
      if (!w) return
      const n = Math.max(1, Math.min(4, Math.floor((w + gap) / (minColumnWidth + gap))))
      setColumns((prev) => (prev === n ? prev : n))
    }
    calc()
    const ro = new ResizeObserver(calc)
    ro.observe(el)
    return () => ro.disconnect()
  }, [gap, minColumnWidth])

  useEffect(() => {
    const rebuild =
      lastReset.current !== resetKey ||
      buckets.length !== columns ||
      items.length < placed.current

    if (!rebuild && items.length === placed.current) return

    if (rebuild) {
      lastReset.current = resetKey
      placed.current = 0
      heights.current = []
      counts.current = []
    }

    const next: T[][] = rebuild
      ? Array.from({ length: columns }, () => [] as T[])
      : buckets.map((c) => c.slice())

    for (let i = placed.current; i < items.length; i++) {
      // 放进当前最矮的一列。空列量出来是 0，不能当成"已知高度 0"——
      // 那样永远只会往第一列堆，先按条数估一个高度。
      let best = 0
      let bestH = Infinity
      for (let c = 0; c < next.length; c++) {
        const measured = heights.current[c]
        const h = measured && measured > 0 ? measured : (counts.current[c] ?? 0) * 240
        if (h < bestH) {
          bestH = h
          best = c
        }
      }
      next[best].push(items[i])
      counts.current[best] = (counts.current[best] ?? 0) + 1
      placed.current += 1
    }
    setBuckets(next)
  }, [items, columns, resetKey, buckets])

  // 每次渲染后量一下各列高度，供下一次摆放用
  useLayoutEffect(() => {
    heights.current = colRefs.current.map((el) => el?.offsetHeight ?? 0)
  })

  return (
    <div ref={wrapRef} className={cn("flex items-start", className)} style={{ gap }}>
      {buckets.map((column, i) => (
        <div
          key={i}
          ref={(el) => {
            colRefs.current[i] = el
          }}
          className="flex min-w-0 flex-1 flex-col"
          style={{ gap }}
        >
          {column.map((item) => (
            <div key={keyOf(item)} className="min-w-0">
              {render(item)}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

/** 无限滚动的触发点与状态行。 */
export function FeedFooter({
  loading,
  hasMore,
  error,
  loaded,
  total,
  onLoad,
}: {
  loading: boolean
  hasMore: boolean
  error?: string
  loaded: number
  total: number
  onLoad: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // 用滚动位置判断，而不是 IntersectionObserver：
    // IO 只在"交集状态变化"时回调，追加一页之后哨兵仍在视口里就不会再触发，
    // 只能靠重连兜底；而重连依赖 DOM 变化，很容易卡在某一页上。
    // 直接量 rect 没有这个状态问题，代价是一帧内一次 getBoundingClientRect。
    if (!hasMore || error) return

    const check = () => {
      const el = ref.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      if (rect.top < window.innerHeight + 900) onLoad()
    }

    check()
    window.addEventListener("scroll", check, { passive: true })
    window.addEventListener("resize", check)
    return () => {
      window.removeEventListener("scroll", check)
      window.removeEventListener("resize", check)
    }
  }, [hasMore, onLoad, error, loaded, loading])

  return (
    <div ref={ref} className="mt-8 flex flex-col items-center gap-1 text-sm text-muted-foreground">
      {error ? (
        <span className="text-side-b">{ui("couldNotLoad")}{error}</span>
      ) : hasMore ? (
        loading ? (
          <span>{ui("loading")}</span>
        ) : (
          <button
            onClick={onLoad}
            className="rounded-lg border border-line bg-card px-3 py-1.5 transition-colors hover:bg-soft"
          >
            {ui("scrollDownOrLoadMore")}
          </button>
        )
      ) : (
        <span>{ui("endOfResults")}{total.toLocaleString("en-US")} {ui("results")}</span>
      )}
      {loaded > 0 && hasMore && (
        <span className="num text-muted-foreground/60">
          {loaded.toLocaleString("en-US")} / {total.toLocaleString("en-US")}
        </span>
      )}
    </div>
  )
}
