import { useEffect, useState } from "react"
import { Link } from "react-router"
import { Moon, Sun } from "lucide-react"
import { t } from "@/lib/messages"
import { ui } from "@/lib/ui"

const copyrightYear = new Date().getFullYear()

function ThemeToggle() {
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    typeof document !== "undefined" && document.documentElement.classList.contains("dark") ? "dark" : "light",
  )
  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle("dark", theme === "dark")
    root.style.colorScheme = theme
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", theme === "dark" ? "#131312" : "#f7f6f2")
    try {
      localStorage.setItem("ob-theme", theme)
    } catch {
      /* Storage may be disabled. */
    }
  }, [theme])
  const next = t(theme === "dark" ? "nav.light" : "nav.dark")
  return (
    <button
      type="button"
      aria-label={next}
      title={next}
      onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
      className="grid size-10 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-soft hover:text-foreground"
    >
      {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  )
}

export default function Footer() {
  return (
    <footer className="mt-12 border-t border-line">
      <div className="mx-auto flex w-[94%] max-w-[1160px] items-center justify-between gap-2 py-3 text-sm text-muted-foreground">
        <Link to="/about#license" title={ui("licensing")} className="transition-colors hover:text-foreground hover:underline">
          © {copyrightYear} OpenBadminton
        </Link>
        <ThemeToggle />
      </div>
    </footer>
  )
}
