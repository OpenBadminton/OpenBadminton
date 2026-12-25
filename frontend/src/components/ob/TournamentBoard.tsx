import { useContext, useEffect, useState } from "react"
import { Link, useSearchParams } from "react-router"
import { ChevronRight } from "lucide-react"
import RateNotice from "@/components/site/RateNotice"
import { ApiError, fetchRecords, useRetryAt } from "@/lib/api"
import { fixtureTime } from "@/lib/fixtureTime"
import { t } from "@/lib/messages"
import { seasonHref, type MatchSummary } from "@/lib/records"
import { cardDay, TournamentArt } from "@/lib/tournament"
import TournamentMatch from "./TournamentMatch"

type EventCard = { season_id: string; matches: MatchSummary[] }

function Tournament({ event }: { event: EventCard }) {
  const { season_id: id, matches } = event
  const first = matches[0]
  const [noBanner, setNoBanner] = useState(false)
  const [noLogo, setNoLogo] = useState(false)
  const art = useContext(TournamentArt)
  const banner = !noBanner && art?.banner[id]
  const logo = !noLogo && art?.logo[id]
  const dates = new Set(matches.map(m => fixtureTime(m).day))
  const sharedDay = dates.size === 1 ? fixtureTime(first).day : ""
  const name = first.competition?.name || first.season?.competition?.name
  const title = (name && !/^(international (series|challenge)|open)$/i.test(name) ? name : first.season?.title) || t("board.event")
  return <section className={`ob-stop${banner ? " ob-illustrated" : ""}`} data-season={id}>
    <Link to={seasonHref(id)} className="ob-event-link">
      {banner && <img className="ob-cover" src={banner} alt="" onError={() => setNoBanner(true)} />}
      <div className="ob-event-name">
        {logo && <img src={logo} className="ob-logo" alt="" onError={() => setNoLogo(true)} />}
        <h2>{title}</h2>
        {sharedDay && <time dateTime={sharedDay}>{cardDay(sharedDay)}</time>}
        <ChevronRight aria-hidden="true" size={18} />
      </div>
    </Link>
    {matches.map(m => <TournamentMatch key={m.match_id} match={m} showDay={!sharedDay} />)}
  </section>
}

export function useRecentTournaments(instant?: string) {
  const [events, setEvents] = useState<EventCard[]>()
  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)
  const retryAt = useRetryAt()
  useEffect(() => {
    if (retryAt) return
    const controller = new AbortController()
    const query = instant ? `?now=${encodeURIComponent(instant)}` : ""
    let timer: number | undefined
    async function refresh() {
      try {
        const response = await fetchRecords(`/api/recent-tournaments${query}`, { signal: controller.signal, cache: "no-store" })
        if (!response.ok) throw new Error(String(response.status))
        const { data }: { data: EventCard[] } = await response.json()
        if (!controller.signal.aborted) {
          setEvents(data.filter(e => e.matches.length))
          setError(false)
        }
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 429) return
        if (!controller.signal.aborted) setError(true)
      }
      if (!instant && !controller.signal.aborted) timer = window.setTimeout(refresh, 60000)
    }
    void refresh()
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [instant, retry, retryAt])
  return { events, error, retryAt, retry: () => setRetry(i => i + 1) }
}

function Board({ instant, latest }: { instant?: string; latest?: string | null }) {
  const { events, error, retryAt, retry } = useRecentTournaments(instant)
  return <div className="ob-board" id="schedule">
    <h1 className="sr-only">{t("nav.schedule")}</h1>
    {latest && <p className="text-sm text-muted-foreground" data-coverage={latest}>{t("browse.until", {date: latest})}</p>}
    {retryAt ? <RateNotice previous={!!events?.length} />
      : error ? <p role="alert">{t("board.error")} · <button className="underline" onClick={retry}>{t("board.retry")}</button></p>
      : !events?.length && <p role="status">{t(events ? "board.empty" : "board.loading")}</p>}
    {events?.map(e => <Tournament event={e} key={e.season_id} />)}
    {instant && <Link className="col-span-full text-sm underline" to="/data">{t("cards.replay", {time: instant})}</Link>}
  </div>
}

export default function TournamentBoard({ latest }: { latest?: string | null }) {
  const [params] = useSearchParams()
  // The review clock changes schedule order only, never the archived results.
  const clock = import.meta.env.MODE === "review" ? params.get("now") : null
  const instant = clock && Number.isFinite(Date.parse(clock)) ? new Date(clock).toISOString() : undefined
  return <Board key={instant ?? "current"} instant={instant} latest={latest} />
}
