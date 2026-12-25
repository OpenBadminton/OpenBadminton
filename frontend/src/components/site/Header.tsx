import { useState, type FormEvent } from "react"
import { Link, useLocation, useNavigate } from "react-router"
import { ChartNoAxesColumn, Search, UserRound } from "lucide-react"
import { cn } from "@/lib/utils"
import { currentLocale, t } from "@/lib/messages"
import { BrandMark } from "./BrandMark"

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
  const landing = pathname === "/"
  const isMy = pathname === "/my" || pathname.startsWith("/my/")
  const sections = [
    { to: "/data", label: t("nav.data"), icon: ChartNoAxesColumn, active: !landing && !isMy },
    { to: "/my", label: currentLocale() === "zh-Hans" ? "我的" : "My", icon: UserRound, active: isMy },
  ]

  return (
    <header className={cn("sticky top-0 z-50 border-b border-line bg-card", landing && "landing-header")}>
      <div className="mx-auto flex h-[60px] w-[94%] max-w-[1160px] items-center gap-4 md:h-16 lg:gap-8">
        <Link to="/" className="flex h-[60px] shrink-0 items-center gap-2" aria-label={t("nav.home")}>
          <BrandMark className="size-7 lg:size-9" />
          <span className="text-[19px] font-semibold tracking-tight lg:text-[21px]">OpenBadminton</span>
        </Link>

        <nav aria-label={t("nav.main")} className="flex shrink-0 items-center max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:h-[calc(60px+env(safe-area-inset-bottom))] max-md:border-t max-md:border-line max-md:bg-card max-md:pb-[env(safe-area-inset-bottom)] md:h-full md:gap-2">
          {sections.map(({ to, label, icon: Icon, active }) => (
            <Link
              key={to}
              to={to}
              aria-current={active ? "location" : undefined}
              className={cn(
                "flex h-full flex-1 items-center justify-center gap-2 px-3 text-[15px] font-medium transition-colors md:min-w-16 md:border-b-2",
                active ? "border-current text-[#006951] dark:text-emerald-300" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon aria-hidden="true" className="size-5 md:hidden" />
              {label}
            </Link>
          ))}
        </nav>

        <div className="ml-auto min-w-0">
          {pathname !== "/search" && (
            <div className="hidden w-64 max-w-full lg:block xl:w-72">
              <HeaderSearch />
            </div>
          )}
          <Link
            to="/search"
            aria-label={t("nav.search")}
            className="grid size-11 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-soft hover:text-foreground lg:hidden"
          >
            <Search className="size-4" />
          </Link>
        </div>
      </div>
    </header>
  )
}
