import { useEffect, useState } from "react"
import { useRetryAt } from "@/lib/api"
import { currentLocale, t } from "@/lib/messages"

function remaining(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  const unit = (value: number, name: string) => new Intl.NumberFormat(currentLocale(), {
    style: "unit", unit: name, unitDisplay: "short",
  }).format(value)
  return [minutes && unit(minutes, "minute"), rest && unit(rest, "second")].filter(Boolean).join(" ")
}

export default function RateNotice({ previous = false }: { previous?: boolean }) {
  const deadline = useRetryAt()
  const [now, setNow] = useState(Date.now)
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000))
  useEffect(() => {
    if (!deadline) return
    const timer = window.setInterval(() => {
      setNow(Date.now())
      if (Date.now() >= deadline) clearInterval(timer)
    }, 1000)
    return () => clearInterval(timer)
  }, [deadline])
  return <div className="col-span-full flex flex-wrap items-center justify-center gap-3 rounded-xl border border-line bg-card p-5 text-sm text-foreground">
    <div>
      <p role="alert" className="font-semibold">{t("api.rateLimited")}</p>
      <p role="timer">{seconds ? t("api.retryIn", {delay: remaining(seconds)}) : t("api.retryReady")}</p>
      {previous && <p className="text-muted-foreground">{t("api.previous")}</p>}
    </div>
    <button type="button" disabled={seconds > 0} onClick={() => window.location.reload()}
      className="rounded-lg bg-[#00746b] px-4 py-2 text-white disabled:cursor-not-allowed disabled:opacity-50">
      {t("board.retry")}
    </button>
  </div>
}
