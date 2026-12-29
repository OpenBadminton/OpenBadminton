import type { MatchSummary, PersonRef, Side } from './records'

export function playerSide(match: MatchSummary, id: string): Side | undefined {
  const inA = match.side_a.persons.some(p => p.person_id === id)
  const inB = match.side_b.persons.some(p => p.person_id === id)
  if (inA === inB) return undefined
  return inA ? 'a' : 'b'
}

export function playerOverview(matches: MatchSummary[], id: string) {
  const sorted = [...new Map(matches.map(m => [m.match_id, m])).values()]
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
  const decided: MatchSummary[] = []
  const partners = new Map<string, { person: PersonRef; matches: MatchSummary[] }>()
  let won = 0, lost = 0
  for (const m of sorted) {
    const side = playerSide(m, id)
    if (!side) continue
    const result = m.winner_side === 'a' || m.winner_side === 'b'
    if (result) {
      decided.push(m)
      if (m.winner_side === side) won++
      else lost++
    }
    // A scheduled fixture or a walkover does not establish time on court together.
    if (m.status === 'walkover' || m.status === 'scheduled' || (!result && !m.games.length)) continue
    const team = side === 'a' ? m.side_a : m.side_b
    if (team.persons.length !== 2) continue
    const mate = team.persons.find(p => p.person_id && p.person_id !== id && !p.unresolved)
    if (!mate) continue
    const pair = partners.get(mate.person_id) ?? { person: mate, matches: [] as MatchSummary[] }
    pair.matches.push(m)
    partners.set(mate.person_id, pair)
  }
  return {
    sorted, decided, record: { played: won + lost, won, lost },
    partners: [...partners.values()].sort((a, b) => b.matches.length - a.matches.length),
  }
}
