import { useEffect, useRef, useState, type FormEvent } from "react"
import { Link, useLocation, useNavigate, useSearchParams } from "react-router"
import { ChartNoAxesColumn, Search, UserRound } from "lucide-react"
import { cn } from "@/lib/utils"
import { currentLocale, t } from "@/lib/messages"
import { BrandMark } from "./BrandMark"

function HeaderSearch({ results }: { results: boolean }) {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const query = results ? params.get("q") ?? "" : ""
  const input = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState(query)
  const [composing, setComposing] = useState(false)
  // Keep the same DOM input during navigation. History and suggestions own the committed term.
  useEffect(() => {
    // A pause after a space in a full name must not join the next word to it.
    setDraft(value => results && value.trim() === query ? value : query)
  }, [results, query])
  useEffect(() => {
    if (results) input.current?.focus({ preventScroll: true })
  }, [results])
  useEffect(() => {
    const next = draft.trim()
    if (!results || composing || next === query) return
    const timer = window.setTimeout(() => {
      setParams(next ? { q: next } : {}, { replace: true })
    }, 250)
    return () => window.clearTimeout(timer)
  }, [draft, query, results, composing, setParams])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (composing) return
    const next = draft.trim()
    setDraft(next)
    navigate(next ? `/search?q=${encodeURIComponent(next)}` : "/search", { replace: results })
  }
  return (
    <form onSubmit={submit} role="search" className={cn("site-search", !results && "max-lg:hidden")}>
      <Search size={16} strokeWidth={1.6} aria-hidden />
      <input
        ref={input}
        type="search"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)}
        placeholder={t("cards.query")}
        aria-label={t("nav.query")}
      />
    </form>
  )
}

export default function Header() {
  const { pathname } = useLocation()
  const landing = pathname === "/"
  const results = /^\/search\/?$/i.test(pathname)
  const isMy = pathname === "/my" || pathname.startsWith("/my/")
  const sections = [
    { to: "/data", label: t("nav.data"), icon: ChartNoAxesColumn, active: !landing && !isMy },
    { to: "/my", label: currentLocale() === "zh-Hans" ? "我的" : "My", icon: UserRound, active: isMy },
  ]

  return (
    <header className="site-header sticky top-0 z-50">
      <div className="site-width flex flex-wrap items-center gap-x-4 lg:gap-x-12">
        <Link to="/" className="flex h-[60px] shrink-0 items-center gap-2" aria-label={t("nav.home")}>
          <BrandMark className="size-7 lg:size-9" />
          <span className="text-[19px] font-semibold tracking-[-.04em] lg:text-[23px]">OpenBadminton</span>
        </Link>

        <nav aria-label={t("nav.main")} className="flex shrink-0 items-center max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:h-[calc(60px+env(safe-area-inset-bottom))] max-md:pb-[env(safe-area-inset-bottom)] md:h-full md:gap-2">
          {sections.map(({ to, label, icon: Icon, active }) => (
            <Link
              key={to}
              to={to}
              aria-current={active ? "location" : undefined}
              className="flex h-full flex-1 items-center justify-center gap-2 border-b-2 border-transparent px-3 font-medium md:min-w-16 lg:text-lg"
            >
              <Icon aria-hidden="true" className="size-5 md:hidden" />
              {label}
            </Link>
          ))}
        </nav>

        <HeaderSearch results={results} />
        {!results && (
          <Link
            to="/search"
            aria-label={t("nav.search")}
            className="ml-auto grid size-11 place-items-center rounded-lg lg:hidden"
          >
            <Search className="size-4" />
          </Link>
        )}
      </div>
    </header>
  )
}
