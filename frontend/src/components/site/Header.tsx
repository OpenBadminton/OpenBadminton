import { useState, type FormEvent } from "react"
import { Link, useLocation, useNavigate } from "react-router"
import { ChartNoAxesColumn, Search, UserRound } from "lucide-react"
import { cn } from "@/lib/utils"
import { currentLocale, t } from "@/lib/messages"
import { BrandMark } from "./BrandMark"

const DATA_NAV = [
  { to: "/", label: "cards.home", active: /^\/$/ },
  { to: "/data/match", label: "browse.match", active: /^\/(matches|data\/match)\b/ },
  { to: "/data/season", label: "browse.competition", active: /^\/(seasons|competitions|draws|data\/(season|competition|draw))\b/ },
  { to: "/data/person", label: "nav.players", active: /^\/(players|data\/person)\b/ },
] as const

function HeaderSearch() {
  const navigate = useNavigate()
  const [q, setQ] = useState("")
  const submit = (e: FormEvent) => {
    e.preventDefault()
    navigate(q.trim() ? `/search?q=${encodeURIComponent(q.trim())}` : "/search")
    setQ("")
  }
  return (
    <form onSubmit={submit} role="search" className="relative w-full">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t("cards.query")}
        aria-label={t("nav.query")}
        className="h-11 w-full rounded-xl bg-soft pl-9 pr-3 text-sm outline-none transition-colors placeholder:text-muted-foreground focus:ring-1 focus:ring-brand"
      />
    </form>
  )
}

export default function Header() {
  const { pathname } = useLocation()
  const isMy = pathname === "/me" || pathname.startsWith("/me/")
  const sections = [
    { to: "/", label: t("nav.data"), icon: ChartNoAxesColumn, active: !isMy },
    { to: "/me", label: currentLocale() === "zh-Hans" ? "我的" : "My", icon: UserRound, active: isMy },
  ]

  return (
    <header className="sticky top-0 z-50 border-b border-line bg-card">
      <div className="mx-auto flex w-[94%] max-w-[1160px] flex-wrap items-center gap-x-3 md:h-[76px] md:flex-nowrap lg:gap-x-5 xl:gap-x-8">
        <Link to="/" className="flex h-[60px] shrink-0 items-center gap-2" aria-label={t("nav.home")}>
          <BrandMark className="size-7 lg:size-9" />
          <span className="text-[19px] font-semibold tracking-tight lg:text-[21px]">OpenBadminton</span>
        </Link>

        <nav aria-label={t("nav.main")} className="flex shrink-0 items-center max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:h-[calc(60px+env(safe-area-inset-bottom))] max-md:border-t max-md:border-line max-md:bg-card max-md:pb-[env(safe-area-inset-bottom)] md:gap-1 md:rounded-xl md:bg-soft md:p-1">
          {sections.map(({ to, label, icon: Icon, active }) => (
            <Link
              key={to}
              to={to}
              aria-current={active ? "location" : undefined}
              className={cn(
                "flex h-full flex-1 items-center justify-center gap-2 px-3 text-sm transition-colors md:h-8 md:min-w-14 md:rounded-lg lg:text-base",
                active ? "font-semibold text-[#006951] md:bg-card md:shadow-sm dark:text-emerald-300" : "font-medium text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon aria-hidden="true" className="size-5 md:hidden" />
              {label}
            </Link>
          ))}
        </nav>

        {!isMy && (
          <nav aria-label={t("nav.data")} className="flex shrink-0 items-center justify-between max-md:order-last max-md:h-10 max-md:w-full md:h-full md:gap-3 lg:gap-5 xl:gap-6">
            {DATA_NAV.map(({ to, label, active }) => {
              const selected = active.test(pathname)
              return (
                <Link
                  key={to}
                  to={to}
                  aria-current={selected ? "page" : undefined}
                  className={cn(
                    "flex h-full items-center whitespace-nowrap border-b-2 text-sm transition-colors max-[375px]:text-[13px] xl:text-[15px]",
                    selected ? "border-current font-semibold text-[#006951] dark:text-emerald-300" : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t(label)}
                </Link>
              )
            })}
          </nav>
        )}

        <div className="ml-auto min-w-0">
          {pathname !== "/search" && (
            <div className="hidden w-64 max-w-full lg:block xl:w-72">
              <HeaderSearch />
            </div>
          )}
          <Link
            to="/search"
            aria-label={t("nav.search")}
            className="grid size-10 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-soft hover:text-foreground lg:hidden"
          >
            <Search className="size-4" />
          </Link>
        </div>
      </div>
    </header>
  )
}
