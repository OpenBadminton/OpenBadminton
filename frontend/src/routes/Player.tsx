import { ui } from "@/lib/ui"
import { useState } from "react"
import { Link, useParams } from "react-router"
import { Activity, ArrowUpRight, Cake, Hand, Ruler, User, Weight } from "lucide-react"
import { initialsOf, usePageTitle } from "@/lib/format"
import { ageOn, dataHref, matchHref, personHref, useLabels, usePerson } from "@/lib/records"
import { playerOverview, playerSide } from "@/lib/playerOverview"
import { currentLocale } from "@/lib/messages"
import "./player.css"
import type { MatchSummary } from "@/lib/records"
import { ErrorBlock, LoadingBlock, NotFoundBlock } from "@/components/site/States"
import { Crumbs, CoverageDot, SectionTitle } from "@/components/ob/bits"
import { MatchRow, RecordList } from "@/components/ob/Rows"
import { RawRecord, RecordPanel } from "@/components/ob/RecordPanel"
import { BarList, Panel, StackedColumns } from "@/components/ob/charts"

const RECENT = 12
const text = (en: string, cn: string) => currentLocale() === "en" ? en : cn

export default function Player() {
  const { id } = useParams()
  const res = usePerson(id)
  const { label } = useLabels()
  const p = res.data?.data
  const zh = p?.names.find((n) => n.lang === "zh")?.value
  usePageTitle(p ? (zh ? `${p.name} ${zh}` : p.name) : ui("players"))
  const [expanded, setExpanded] = useState<string>()
  const allMatches = expanded === id
  const [pairList, setPairList] = useState<string>()

  if (res.loading) return <LoadingBlock label={ui("loadingPlayer")} />
  if (res.status === 404) return <NotFoundBlock title={ui("playerNotFound")} message={ui("couldNotFind", id)} backTo={dataHref("person")} backLabel={ui("backToPlayers")} />
  if (res.error || !p) return <ErrorBlock message={res.error ?? ui("noData")} />

  const age = ageOn(p.dob)
  const athlete = p.athlete
  const { sorted, decided, record, partners } = playerOverview(p.matches, p.person_id)
  const winRate = record.played ? `${Math.round((record.won / record.played) * 100)}%` : "—"
  const c = p.coverage ?? {}

  const sideOf = (m: MatchSummary) => playerSide(m, p.person_id)
  const isWin = (m: MatchSummary) => m.winner_side != null && sideOf(m) === m.winner_side
  const opponent = (m: MatchSummary) => {
    const other = sideOf(m) === "a" ? m.side_b : m.side_a
    return other.persons.map((x) => x.name).join(" / ") || ui("opponent")
  }

  const years = (() => {
    const map = new Map<string, { won: number; lost: number }>()
    for (const m of decided) {
      if (!m.date) continue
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
    for (const m of decided) {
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
    for (const m of decided) {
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

  const form = decided.slice(0, RECENT)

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

      <header className="player-hero" id="overview">
        <svg viewBox="0 0 1120 312" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
          <path d="M345 312L837 -52H1200V400Z" fill="#08694d" opacity=".67" />
          <path d="M460 312L914 -18H1160V358Z" fill="#12795b" />
          <path d="M602 312L1052 -30H1170V344Z" fill="#105f4d" />
          <path d="M277 362L907 -100M316 364L944 -96M554 364L1182 -96M402 212L1130 268M615 55L1196 103M890 83L645 260" stroke="#e6f6d7" fill="none" strokeWidth="1.6" opacity=".58" />
        </svg>
        <div className="player-heading">
          <div className="player-meta">
            {[p.country_code, athlete?.level && label("athlete", "level", athlete.level),
              athlete?.handedness && label("athlete", "handedness", athlete.handedness),
              athlete?.playing_status && label("athlete", "playing_status", athlete.playing_status),
            ].filter(Boolean).join("  ·  ")}
          </div>
          <h1>{p.name}</h1>
          {zh && zh !== p.name && <p>{zh}</p>}
          <dl className="player-totals">
            <div><dt>{text("Decided", "已决")}</dt><dd>{record.played}</dd></div>
            <div><dt>{text("Wins", "胜")}</dt><dd>{record.won}</dd></div>
            <div><dt>{text("Losses", "负")}</dt><dd>{record.lost}</dd></div>
            <div><dt>{ui("winRate")}</dt><dd>{winRate}</dd></div>
          </dl>
        </div>
        <div className="player-initials" aria-hidden="true">{initialsOf(p.name).slice(0, 2)}</div>
      </header>
      <nav className="player-nav" aria-label={text("Player sections", "球员主页导航")}>
        <a href="#overview">{text("Overview", "概览")}</a>
        <a href="#matches">{text("Matches", "比赛")}</a>
        {partners.length > 0 && <a href="#partners">{text("Partners", "搭档")}</a>}
        <a href="#profile">{ui("profileLabel")}</a>
      </nav>
      <div className="player-highlights">
        <section id="matches">
          <SectionTitle title={text("Matches", "比赛")} aside={ui("matchesLabelTextText", sorted.length)} />
          {sorted.length > decided.length && (
            <p className="mb-3 text-sm text-muted-foreground">
              {text(`${sorted.length - decided.length} without a confirmed result · excluded from W/L`, `${sorted.length - decided.length} 场未定胜负，不计入战绩`)}
            </p>
          )}
          {sorted.length === 0 ? (
            <p className="border-y border-line py-8 text-sm text-muted-foreground">{ui("noMatchesRecordedForThisPlayer")}</p>
          ) : (
            <RecordList>
              {(allMatches ? sorted : sorted.slice(0, RECENT)).map(m => <MatchRow key={m.match_id} m={m} />)}
            </RecordList>
          )}
          {sorted.length > RECENT && (
            <button type="button" aria-expanded={allMatches} onClick={() => setExpanded(allMatches ? undefined : id)}
              className="mt-3 w-full rounded-lg border border-line bg-card py-2.5 text-sm text-muted-foreground transition-colors hover:bg-soft hover:text-foreground">
              {allMatches ? ui("collapse") : ui("showAllMatches", sorted.length)}
            </button>
          )}
        </section>
        <aside>
          {form.length > 0 && <section>
            <SectionTitle title={text("Recent results", "近期战绩")} aside={ui("wLLabel", form.filter(isWin).length, form.filter(m => !isWin(m)).length)} />
            <div className="player-strip">
              {form.map(m => {
                const title = `${m.date ?? ui("dateUnknown")} · ${opponent(m)} · ${m.score_raw ?? label("match", "status", m.status)}`
                return <Link key={m.match_id} to={matchHref(m.match_id)} title={title} aria-label={`${isWin(m) ? ui("w") : ui("l")} · ${title}`} data-win={isWin(m)}>{isWin(m) ? ui("w") : ui("l")}</Link>
              })}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{text("Newest first · select a result to open the match", "最新在前，点胜负回到原场")}</p>
          </section>}
          {partners.length > 0 && <section id="partners">
            <SectionTitle title={text("Doubles partners", "双打搭档")} aside={partners.length} />
            <ul>
              {(pairList === id ? partners : partners.slice(0, 6)).map(({ person, matches }) => (
                <li className="player-pair" key={person.person_id}>
                  <Link to={personHref(person.person_id)}>
                    <span className="player-monogram" aria-hidden="true">{initialsOf(person.name).slice(0, 2)}</span>
                    <span>{person.name}<small>{text(`${matches.length} ${matches.length === 1 ? 'match' : 'matches'} together`, `搭档 ${matches.length} 场`)}</small></span>
                  </Link>
                  <Link to={matchHref(matches[0].match_id)} aria-label={`${person.name} · ${text("Latest match together", "最近同场")}`}>
                    {text("Latest match", "最近同场")}<ArrowUpRight size={16} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
            {partners.length > 6 && <button type="button" className="player-all" aria-expanded={pairList === id}
              onClick={() => setPairList(pairList === id ? undefined : id)}>
              {pairList === id ? ui("collapse") : text("All partners", "全部搭档")}
            </button>}
          </section>}
        </aside>
      </div>
      <div className="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
      <section>
        <SectionTitle title={ui("career")} aside={firstYear && lastYear ? firstYear === lastYear ? firstYear : `${firstYear}–${lastYear}` : undefined} />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          <Panel title={ui("recordByYear")} aside={ui("winsLosses")} className="md:col-span-2 xl:col-span-3">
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

          <Panel title={ui("event")} aside={disciplines.length === 1 ? text("1 event", "1 项") : ui("events", disciplines.length)} className="self-start">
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

      <section id="profile" className="mt-10">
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
