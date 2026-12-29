import test from 'node:test'
import assert from 'node:assert/strict'
import { playerOverview } from '../src/lib/playerOverview.ts'

const player = { person_id: 'self', name: 'P' }
function fixture(id, side, winner, partner, status = 'completed') {
  const us = { persons: partner ? [player, { person_id: partner, name: 'Same name' }] : [player] }
  const them = { persons: [{ person_id: 'opponent', name: 'P' }] }
  return {
    match_id: id, date: `2025-01-${id}`, winner_side: winner, status, games: [],
    side_a: side === 'a' ? us : them, side_b: side === 'b' ? us : them,
  }
}

test('both sides stay listed without counting undecided matches as losses', () => {
  const pending = [fixture('04', 'a', null, 'x', 'scheduled'), fixture('03', 'b', null, 'x', 'unknown')]
  const empty = playerOverview(pending, 'self')
  assert.equal(empty.sorted.length, 2)
  assert.equal(empty.partners.length, 0)
  assert.deepEqual(empty.record, { played: 0, won: 0, lost: 0 })
  const matches = [...pending, fixture('01', 'b', 'b', 'x'), fixture('02', 'a', 'b', 'y')]
  const { record, sorted, decided, partners } = playerOverview([...matches, matches[2]], 'self')
  assert.deepEqual(record, { played: 2, won: 1, lost: 1 })
  assert.equal(sorted.length, 4)
  assert.deepEqual(decided.map(m => m.match_id), ['02', '01'])
  assert.deepEqual(partners.map(p => p.person.person_id), ['y', 'x'])
  assert.equal(playerOverview(matches, 'other').decided.length, 0)
})

test('partner history includes earlier matches but not walkovers or scheduled fixtures', () => {
  const rows = Array.from({ length: 14 }, (_, i) => fixture(String(i + 1).padStart(2, '0'), 'a', 'a', 'partner'))
  rows.push(fixture('15', 'a', 'a', 'partner', 'walkover'), fixture('16', 'a', null, 'partner', 'scheduled'))
  const { partners, record } = playerOverview(rows, 'self')
  assert.equal(record.won, 15)
  assert.equal(partners.length, 1)
  assert.equal(partners[0].matches.length, 14)
  assert.equal(partners[0].matches[0].match_id, '14')
})
