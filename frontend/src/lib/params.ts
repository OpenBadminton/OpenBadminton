import { useEffect, useState } from "react"
import { useSearchParams } from "react-router"

/**
 * A text filter backed by one URL search param.
 *
 * The input is local so typing never waits on a request; the URL follows after
 * `delay`. A URL change from elsewhere (back button, a shared link) resets the
 * field during render.
 */
export function useDebouncedParam(key: string, delay = 250) {
  const [params, setParams] = useSearchParams()
  const value = params.get(key) ?? ""
  const [draft, setDraft] = useState(value)
  const [seen, setSeen] = useState(value)

  if (value !== seen) {
    setSeen(value)
    setDraft(value)
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      const next = draft.trim()
      if (next === value) return
      const search = new URLSearchParams(params)
      if (next) search.set(key, next)
      else search.delete(key)
      setParams(search, { replace: true })
    }, delay)
    return () => clearTimeout(timer)
  }, [draft, value, key, params, setParams, delay])

  return { value, draft, setDraft }
}
