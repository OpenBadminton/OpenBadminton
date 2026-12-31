import { useEffect, useRef, useState } from "react"
import { Link, useLocation } from "react-router"
import { Moon, Sun, X } from "lucide-react"
import { currentLocale, t } from "@/lib/messages"
import { ui } from "@/lib/ui"

const copyrightYear = new Date().getFullYear()

function PhotoLicence() {
  const zh = currentLocale() === "zh-Hans"
  const credits = useRef<HTMLDialogElement>(null)
  const original = "https://commons.wikimedia.org/wiki/File:Épreuve_Badminton_Jeux_Olympiques_2024_Arena_Porte_Chapelle_-_Paris_XVIII_(FR75)_-_2024-07-28_-_54.jpg"
  return (
    <>
      <button type="button" className="landing-credit" aria-haspopup="dialog" onClick={() => credits.current?.showModal()}>
        {zh ? "摄影与许可" : "Photo & licence"}
      </button>
      <dialog className="landing-rights" ref={credits} aria-labelledby="landing-attribution">
        <button type="button" aria-label={zh ? "关闭" : "Close"} onClick={() => credits.current?.close()}><X aria-hidden /></button>
        <h2 id="landing-attribution">{zh ? "摄影与许可" : "Photo and licence"}</h2>
        <p>
          <a href={original} target="_blank" rel="noopener noreferrer">
            {zh ? "2024 巴黎奥运会羽毛球女双原图" : "Women’s doubles at the Paris 2024 Olympics · Original photo"}
          </a><br />Chabe01 / Wikimedia Commons
        </p>
        <p>{zh ? "OpenBadminton 调整了尺寸，转换为 WebP，移除了元数据，并对照片进行了裁切、压暗、人物分层和人工标注。原图与改编图均采用"
          : "OpenBadminton resized the photo, converted it to WebP, removed metadata, cropped and shaded it, masked the players and added manual annotations. The original and adaptation are licensed under"}{" "}
          <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>{zh ? "。" : "."}
        </p>
      </dialog>
    </>
  )
}

function ThemeToggle({ landing }: { landing: boolean }) {
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    typeof document !== "undefined" && document.documentElement.classList.contains("dark") ? "dark" : "light",
  )
  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle("dark", theme === "dark")
    root.style.colorScheme = theme
    try {
      localStorage.setItem("ob-theme", theme)
    } catch {
      /* Storage may be disabled. */
    }
  }, [theme])
  useEffect(() => {
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", landing ? "#082b25" : theme === "dark" ? "#131312" : "#f7f6f2")
  }, [theme, landing])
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
  const landing = useLocation().pathname === "/"
  return (
    <footer className={landing ? "landing-footer" : "mt-12 border-t border-line"}>
      <div className="site-width flex items-center justify-between gap-2 py-3 text-sm text-muted-foreground">
        <Link to="/about#license" title={ui("licensing")} className="transition-colors hover:text-foreground hover:underline">
          © {copyrightYear} OpenBadminton
        </Link>
        {landing && <PhotoLicence />}
        <ThemeToggle landing={landing} />
      </div>
    </footer>
  )
}
