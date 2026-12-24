package records

import (
	"fmt"
	"net/http"
)

// handleHeadToHead serves /v1/head-to-head: the decided matches in which the
// two persons played on opposite sides, recent first, with a win summary.
func (a *App) handleHeadToHead(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	idA, idB := q.Get("player_a"), q.Get("player_b")
	s := a.store()
	for _, id := range []string{idA, idB} {
		if _, ok := s.persons[id]; !ok {
			v1Error(w, r, http.StatusNotFound, "not_found", fmt.Sprintf("no such person: %s", id))
			return
		}
	}
	list := s.matchList()
	data := headToHead(list, s.byPerson[idA], s.byPerson[idB])
	data["player_a"] = v1Project("person", s.persons[idA])
	data["player_b"] = v1Project("person", s.persons[idB])
	v1JSON(w, r, http.StatusOK, map[string]any{"data": data})
}

// headToHead computes summary and matches from match rows and the two
// persons' refs into them (list order, most recent first).
//
// Rules (docs/api-v1.md): partners are not opponents and are skipped; a
// match without a winner (scheduled, abandoned, unknown) is counted only in
// unplayed and never listed; walkovers and retirements are decided results
// and count as wins, and are also counted separately.
func headToHead(list []record, refsA, refsB []matchRef) record {
	sideB := map[int]string{}
	for _, ref := range refsB {
		sideB[ref.idx] = ref.side
	}
	matches := []record{}
	winsA, winsB, unplayed, walkovers, retirements := 0, 0, 0, 0, 0
	last := ""
	for _, ref := range refsA {
		sb, ok := sideB[ref.idx]
		if !ok || sb == ref.side {
			continue
		}
		m := list[ref.idx]
		switch strOrPtr(m["winner_side"]) {
		case ref.side:
			winsA++
		case sb:
			winsB++
		default:
			unplayed++
			continue
		}
		switch strOrPtr(m["status"]) {
		case "walkover":
			walkovers++
		case "retired":
			retirements++
		}
		if d := str(m["date"]); d > last {
			last = d
		}
		matches = append(matches, v1Project("match", m))
	}
	var lastPlayed any
	if last != "" {
		lastPlayed = last
	}
	return record{
		"summary": record{"played": len(matches), "unplayed": unplayed, "wins_a": winsA, "wins_b": winsB,
			"walkovers": walkovers, "retirements": retirements, "last_played": lastPlayed},
		"matches": matches,
	}
}

// strOrPtr reads a text field that the PostgreSQL loader may store as
// *string (match.status) rather than string.
func strOrPtr(v any) string {
	if p, ok := v.(*string); ok {
		if p == nil {
			return ""
		}
		return *p
	}
	return str(v)
}
