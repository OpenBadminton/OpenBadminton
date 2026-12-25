import { useEffect } from "react"
import { Outlet, useLocation, useNavigationType } from "react-router"
import { currentLocale } from "@/lib/messages"
import { useApi } from "@/lib/api"
import { TournamentArt, type Artwork } from "@/lib/tournament"
import Header from "./Header"
import Footer from "./Footer"

const listOffsets = new Map<string, number>()

function ScrollToTop() {
  const { pathname, hash, key } = useLocation()
  const navigation = useNavigationType()
  useEffect(() => {
    if (hash) {
      const target = document.getElementById(hash.slice(1))
      if (target) {
        target.scrollIntoView({ behavior: "instant", block: "start" })
        return
      }
    }
    const restoreList = pathname === "/" || pathname === "/data" ||
      pathname.startsWith("/data/") || pathname.startsWith("/seasons/")
    if (!restoreList) {
      window.scrollTo({ top: 0, behavior: "instant" })
      return
    }
    const saved = navigation === "POP" ? listOffsets.get(key) ?? 0 : 0
    let pending = saved > 0
    const observer = new ResizeObserver(() => {
      if (!pending || document.documentElement.scrollHeight < saved + innerHeight) return
      window.scrollTo({ top: saved, behavior: "instant" })
      cancel()
    })
    function cancel() {
      pending = false
      observer.disconnect()
    }
    if (pending) observer.observe(document.body)
    else if (navigation !== "REPLACE") window.scrollTo({ top: 0, behavior: "instant" })
    const remember = () => {
      if (pending) return
      if (listOffsets.size > 60) listOffsets.delete(listOffsets.keys().next().value!)
      listOffsets.set(key, window.scrollY)
    }
    window.addEventListener("scroll", remember, { passive: true })
    window.addEventListener("wheel", cancel, { passive: true })
    window.addEventListener("touchstart", cancel, { passive: true })
    return () => {
      cancel()
      window.removeEventListener("scroll", remember)
      window.removeEventListener("wheel", cancel)
      window.removeEventListener("touchstart", cancel)
    }
  }, [pathname, hash, key, navigation])
  return null
}

export default function SiteLayout() {
  const art = useApi<Artwork>(import.meta.env.MODE === "review" ? "/review-art/index.json" : "/tournament-art/index.json")
  return (
    <div className="flex min-h-svh flex-col max-md:pb-[calc(60px+env(safe-area-inset-bottom))]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
      >
        {currentLocale() === "en" ? "Skip to content" : "跳到正文"}
      </a>
      <ScrollToTop />
      <Header />
      <main id="main" className="flex-1">
        <TournamentArt.Provider value={art.data}><Outlet /></TournamentArt.Provider>
      </main>
      <Footer />
    </div>
  )
}
