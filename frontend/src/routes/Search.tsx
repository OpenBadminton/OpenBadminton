import { ui } from "@/lib/ui"
import { useEffect, useState } from "react"
import { useSearchParams } from "react-router"
import { usePageTitle } from "@/lib/format"
import { useSearch } from "@/lib/records"
import { RecordList, CompetitionRow, MatchRow, PlayerRow } from "@/components/ob/Rows"

export default function Search() {
  const [params, setParams] = useSearchParams()
  const q = params.get("q") ?? ""
  // Same rhythm as the list-page filters: the field is local, the URL follows 250ms later.
  const [draft, setDraft] = useState(q)
  const [seenQ, setSeenQ] = useState(q)
  if (q !== seenQ) {
    setSeenQ(q)
    setDraft(q)
  }
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = draft.trim()
      if (next === q) return
      setParams(next ? { q: next } : {}, { replace: true })
    }, 250)
    return () => clearTimeout(timer)
  }, [draft, q, setParams])
  usePageTitle(q ? ui("search", q) : ui("searchLabel"))
  const res = useSearch(q)
  const d = res.data?.data
  const t = d?.totals
  const total = d ? (t ? t.persons + t.competitions + t.matches : d.persons.length + d.competitions.length + d.matches.length) : 0

  return (
    <div className="container-page pb-16 pt-10">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          setParams(draft.trim() ? { q: draft.trim() } : {}, { replace: true })
        }}
        role="search"
        className="max-w-xl"
      >
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={ui("playerTournamentYearOrScore")}
          aria-label={ui("searchLabel")}
          className="h-11 w-full rounded-lg border border-line bg-card px-4 text-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-brand/50"
        />
      </form>

      {q && (
        <p className="num mt-4 text-xs text-muted-foreground">
          {res.loading ? ui("searching") : res.error ?? ui("resultsLabel", q, total)}
        </p>
      )}

      {d && total > 0 && (
        <div className="mt-8 space-y-10">
          {d.persons.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm text-muted-foreground">
                {ui("players")}{" "}
                <span className="num">{t?.persons ?? d.persons.length}</span>
                {t && t.persons > d.persons.length && (
                  <span className="text-muted-foreground"> {ui("showingFirst")}{d.persons.length} {ui("results")}</span>
                )}
              </h2>
              <RecordList>
                {d.persons.map((p) => (
                  <PlayerRow key={p.person_id} p={p} />
                ))}
              </RecordList>
            </section>
          )}
          {d.competitions.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm text-muted-foreground">
                {ui("tournament")}{" "}
                <span className="num">{t?.competitions ?? d.competitions.length}</span>
                {t && t.competitions > d.competitions.length && (
                  <span className="text-muted-foreground"> {ui("showingFirst")}{d.competitions.length} {ui("results")}</span>
                )}
              </h2>
              <RecordList>
                {d.competitions.map((c) => (
                  <CompetitionRow key={c.competition_id} c={c} />
                ))}
              </RecordList>
            </section>
          )}
          {d.matches.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm text-muted-foreground">
                {ui("match")}{" "}
                <span className="num">{t?.matches ?? d.matches.length}</span>
                {t && t.matches > d.matches.length && (
                  <span className="text-muted-foreground"> {ui("showingFirst")}{d.matches.length} {ui("results")}</span>
                )}
              </h2>
              <RecordList>
                {d.matches.map((m) => (
                  <MatchRow key={m.match_id} m={m} />
                ))}
              </RecordList>
            </section>
          )}
        </div>
      )}

      {q && d && total === 0 && (
        <div className="mt-10 max-w-xl">
          <p className="text-sm">{ui("noResultsFor", q)}</p>
          <p className="mt-1 text-sm text-muted-foreground">{ui("searchByPlayerTournamentYearOr")}</p>
          <Suggestions onPick={(s) => setParams({ q: s })} />
        </div>
      )}

      {!q && (
        <div className="mt-8 max-w-xl">
          <p className="text-sm text-muted-foreground">{ui("try")}</p>
          <Suggestions onPick={(s) => setParams({ q: s })} />
        </div>
      )}
    </div>
  )
}

function Suggestions({ onPick }: { onPick: (q: string) => void }) {
  return (
    <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
      {["Viktor Axelsen", "AN Se Young", "Antonsen", "Malaysia Open", "2025"].map((s) => (
        <button
          key={s}
          type="button"
          onClick={() => onPick(s)}
          className="text-sm text-foreground/80 underline decoration-line underline-offset-4 transition-colors hover:text-brand hover:decoration-brand/40"
        >
          {s}
        </button>
      ))}
    </div>
  )
}
