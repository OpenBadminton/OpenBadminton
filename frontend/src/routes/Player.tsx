import { ui } from "@/lib/ui"
import { useState } from "react"
import { useParams } from "react-router"
import { Activity, Cake, Hand, Ruler, User, Weight } from "lucide-react"
import { initialsOf, usePageTitle } from "@/lib/format"
import { EMPTY_PERSON_RECORD, ageOn, dataHref, useLabels, usePerson } from "@/lib/records"
import type { MatchSummary } from "@/lib/records"
import { ErrorBlock, LoadingBlock, NotFoundBlock } from "@/components/site/States"
import { CountryTag, Crumbs, CoverageDot, SectionTitle } from "@/components/ob/bits"
import { MatchRow, RecordList } from "@/components/ob/Rows"
import { RawRecord, RecordPanel } from "@/components/ob/RecordPanel"
import { BarList, FormStrip, Panel, Ring, StackedColumns } from "@/components/ob/charts"

const RECENT = 12

export default function Player() {
  const { id } = useParams()
  const res = usePerson(id)
  const { label } = useLabels()
  const p = res.data?.data
  const zh = p?.names.find((n) => n.lang === "zh")?.value
  usePageTitle(p ? (zh ? `${p.name} ${zh}` : p.name) : ui("players"))
  const [allMatches, setAllMatches] = useState(false)

  if (res.loading) return <LoadingBlock label={ui("loadingPlayer")} />
  if (res.status === 404) return <NotFoundBlock title={ui("playerNotFound")} message={ui("couldNotFind", id)} backTo={dataHref("person")} backLabel={ui("backToPlayers")} />
  if (res.error || !p) return <ErrorBlock message={res.error ?? ui("noData")} />

  const age = ageOn(p.dob)
  const athlete = p.athlete
  const record = p.record ?? EMPTY_PERSON_RECORD
  const winRate = record.played ? Math.round((record.won / record.played) * 100) : 0
  const c = p.coverage ?? {}

  const sorted = [...p.matches].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))
  const sideOf = (m: MatchSummary) =>
    m.person_side ?? (m.side_a.persons.some((x) => x.person_id === p.person_id) ? "a" : "b")
  const isWin = (m: MatchSummary) => m.winner_side != null && sideOf(m) === m.winner_side
  const opponent = (m: MatchSummary) => {
    const other = sideOf(m) === "a" ? m.side_b : m.side_a
    return other.persons.map((x) => x.name).join(" / ") || ui("opponent")
  }

  const years = (() => {
    const map = new Map<string, { won: number; lost: number }>()
    for (const m of p.matches) {
      if (!m.date || !m.winner_side) continue
      const y = m.date.slice(0, 4)
      const row = map.get(y) ?? { won: 0, lost: 0 }
      if (isWin(m)) row.won++
      else row.lost++
      map.set(y, row)
    }
    return [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-10)
      .map(([y, r]) => ({
        label: y.slice(2),
        won: r.won,
        lost: r.lost,
        title: ui("wL", y, r.won, r.lost),
      }))
  })()

  const disciplines = (() => {
    const map = new Map<string, { n: number; won: number }>()
    for (const m of p.matches) {
      const key = m.discipline
      const row = map.get(key) ?? { n: 0, won: 0 }
      row.n++
      if (isWin(m)) row.won++
      map.set(key, row)
    }
    return [...map.entries()]
      .sort((a, b) => b[1].n - a[1].n)
      .slice(0, 6)
      .map(([k, v]) => ({
        label: label("match", "discipline", k),
        value: v.n,
        display: ui("matchesLabelText", v.n, v.n ? Math.round((v.won / v.n) * 100) : 0),
        title: ui("matchesWins", label("match", "discipline", k), v.n, v.won),
      }))
  })()

  const competitions = (() => {
    const map = new Map<string, { n: number; won: number }>()
    for (const m of p.matches) {
      const key = m.competition?.name ?? m.season?.competition?.name ?? ui("noLinkedTournament")
      const row = map.get(key) ?? { n: 0, won: 0 }
      row.n++
      if (isWin(m)) row.won++
      map.set(key, row)
    }
    return [...map.entries()]
      .sort((a, b) => b[1].n - a[1].n)
      .slice(0, 6)
      .map(([k, v]) => ({
        label: k,
        value: v.n,
        display: ui("matchesLabelTextText", v.n),
        title: ui("matchesWins", k, v.n, v.won),
      }))
  })()

  const form = sorted
    .filter((m) => m.winner_side != null)
    .slice(0, 12)
    .map((m) => ({
      won: isWin(m),
      title: `${m.date ?? ui("dateUnknown")} vs ${opponent(m)} · ${m.score_raw ?? label("match", "status", m.status)}`,
    }))
  const formWins = form.filter((f) => f.won).length

  const dated = sorted.filter((m) => m.date).map((m) => m.date!.slice(0, 4)).sort()
  const firstYear = dated[0]
  const lastYear = dated[dated.length - 1]

  const profile = [
    { icon: User, label: ui("gender"), value: label("person", "gender", p.gender), status: c.gender },
    {
      icon: Cake,
      label: ui("born"),
      value: p.dob ?? "—",
      hint: age != null ? ui("age", age) : undefined,
      status: c.dob,
    },
    {
      icon: Hand,
      label: ui("playingHand"),
      value: athlete ? label("athlete", "handedness", athlete.handedness) : "—",
      status: athlete?.coverage?.handedness,
    },
    {
      icon: Ruler,
      label: ui("height"),
      value: athlete?.height_cm != null ? `${athlete.height_cm} cm` : "—",
      status: athlete?.coverage?.height_cm,
    },
    {
      icon: Weight,
      label: ui("weight"),
      value: athlete?.weight_kg != null ? `${athlete.weight_kg} kg` : "—",
      status: athlete?.coverage?.weight_kg,
    },
    {
      icon: Activity,
      label: ui("playingStatus"),
      value: athlete ? label("athlete", "playing_status", athlete.playing_status) : "—",
      status: athlete?.coverage?.playing_status,
    },
  ]

  return (
    <div className="container-page pb-16 pt-8">
      <Crumbs items={[{ label: ui("players"), to: dataHref("person") }, { label: p.name }]} />

      <header className="mt-6 flex flex-col gap-5 border-b border-line pb-6 md:flex-row md:items-end md:justify-between">
        <div className="flex min-w-0 items-center gap-5">
          <div className="grid size-14 shrink-0 place-items-center rounded-full bg-soft text-base font-medium text-muted-foreground">
            {initialsOf(p.name)}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h1 className="display-lg">{p.name}</h1>
              {zh && <span className="text-xl text-muted-foreground">{zh}</span>}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <CountryTag code={p.country_code} />
              {athlete?.level && <span>{label("athlete", "level", athlete.level)}</span>}
              <span>·</span>
              <span>{label("person", "status", p.status)}</span>
              {athlete?.playing_status && (
                <>
                  <span>·</span>
                  <span>{label("athlete", "playing_status", athlete.playing_status)}</span>
                </>
              )}
            </div>
          </div>
        </div>
        <dl className="num flex shrink-0 gap-8 text-right">
          <div>
            <dt className="text-xs text-muted-foreground">{ui("recordedMatches")}</dt>
            <dd className="mt-1 text-xl font-medium leading-none">{record.played} {ui("matches")}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{ui("years")}</dt>
            <dd className="mt-1 text-xl font-medium leading-none">{firstYear && lastYear ? `${firstYear}–${lastYear.slice(2)}` : "—"}</dd>
          </div>
        </dl>
      </header>

      <div className="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
      <section>
        <SectionTitle title={ui("career")} aside={ui("wLLabel", record.won, record.lost)} />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <Panel title={ui("winRate")} aside={ui("matchesLabelTextText", record.played)}>
            <Ring value={winRate} label={ui("winRate")} tally={ui("wLLabelText", record.won, record.lost)} />
            {form.length > 0 && (
              <>
                <div className="mt-5 flex items-baseline justify-between text-2xs text-muted-foreground">
                  <span>{ui("last")}{form.length} {ui("matches")}</span>
                  <span className="num">{formWins} {ui("w")}</span>
                </div>
                <FormStrip items={form} className="mt-2" />
                <div className="mt-2 flex items-center gap-4 text-2xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-1.5 rounded-[1px] bg-side-a" />
                    {ui("w")}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-1.5 rounded-[1px] bg-soft ring-1 ring-inset ring-line" />
                    {ui("l")}
                  </span>
                  <span className="ml-auto">{ui("hoverToSeeTheOpponent")}</span>
                </div>
              </>
            )}
          </Panel>

          <Panel title={ui("recordByYear")} aside={ui("winsLosses")} className="md:col-span-2">
            {years.length > 0 ? (
              <>
                <StackedColumns items={years} height={132} />
                <div className="mt-3 flex items-center justify-end gap-4 text-2xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-1.5 rounded-[1px] bg-side-a" />
                    {ui("w")}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-1.5 rounded-[1px] bg-missing" />
                    {ui("l")}
                  </span>
                </div>
              </>
            ) : (
              <p className="py-10 text-center text-sm text-muted-foreground">{ui("noDatedMatchesYet")}</p>
            )}
          </Panel>

          <Panel title={ui("event")} aside={ui("events", disciplines.length)} className="self-start">
            {disciplines.length > 0 ? (
              <BarList items={disciplines} />
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">{ui("noneYet")}</p>
            )}
          </Panel>

          <Panel title={ui("tournament")} aside={ui("top6ByMatchesPlayed")} className="md:col-span-2">
            {competitions.length > 0 ? (
              <BarList items={competitions} />
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">{ui("noneYet")}</p>
            )}
          </Panel>
        </div>
      </section>

      <section className="mt-10">
        <SectionTitle title={ui("profileLabel")} />
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-3 lg:grid-cols-6">
          {profile.map((it) => (
            <div key={it.label} className="bg-card px-4 py-3.5">
              <dt className="flex items-center gap-1.5 text-2xs text-muted-foreground">
                <it.icon className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                {it.label}
                {it.status && it.status !== "ok" && <CoverageDot status={it.status} className="ml-auto" />}
              </dt>
              <dd className={`num mt-2 text-sm font-medium ${it.value === "—" ? "font-normal text-muted-foreground" : ""}`}>
                {it.value}
              </dd>
              {it.hint && <dd className="mt-0.5 text-2xs text-muted-foreground">{it.hint}</dd>}
            </div>
          ))}
        </dl>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-2xs text-muted-foreground">{ui("names")}</span>
          {p.names.map((n, i) => (
            <span
              key={i}
              className="inline-flex items-baseline gap-2 rounded-full border border-line bg-card px-2.5 py-1 text-xs"
            >
              {n.value}
              <span className="font-mono text-2xs text-muted-foreground">{n.lang}</span>
            </span>
          ))}
        </div>
      </section>

      <section className="mt-10">
        <SectionTitle
          title={ui("match")}
          aside={
            sorted.length > RECENT
              ? ui("latestOfMatches", allMatches ? sorted.length : RECENT, sorted.length)
              : ui("matchesLabelTextText", sorted.length)
          }
        />
        {sorted.length === 0 ? (
          <p className="border-y border-line py-8 text-center text-sm text-muted-foreground">
            {ui("noMatchesRecordedForThisPlayer")}
          </p>
        ) : (
          <>
            <RecordList>
              {(allMatches ? sorted : sorted.slice(0, RECENT)).map((m) => (
                <MatchRow key={m.match_id} m={m} />
              ))}
            </RecordList>
            {sorted.length > RECENT && (
              <button
                type="button"
                onClick={() => setAllMatches((v) => !v)}
                className="mt-3 w-full rounded-lg border border-line bg-card py-2.5 text-sm text-muted-foreground transition-colors hover:bg-soft hover:text-foreground"
              >
                {allMatches ? ui("collapse") : ui("showAllMatches", sorted.length)}
              </button>
            )}
          </>
        )}
      </section>

        <div className="mt-10">
          <RawRecord data={Object.fromEntries(Object.entries(p).filter(([k]) => k !== "matches" && k !== "record"))} />
        </div>
        </div>

        <div className="lg:sticky lg:top-20 lg:self-start">
          <RecordPanel entity="person" record={p} idField="person_id" externalIds={["wikidata_id"]} api={`/api/persons/${p.person_id}`} />
        </div>
      </div>
    </div>
  )
}
