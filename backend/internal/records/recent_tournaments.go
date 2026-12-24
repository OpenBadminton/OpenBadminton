package records

import (
	"net/http"
	"sort"
	"time"
)

const recentSeasonLimit = 12

type tournamentCard struct {
	SeasonID string   `json:"season_id"`
	Matches  []record `json:"matches"`
}

type cardMatch struct {
	match  record
	season string
	start  time.Time
}

// Use the actual instant across day boundaries. A date without a time keeps
// its board day for sorting; never add an invented kickoff to the response.
func cardStart(m record) time.Time {
	extra, _ := m["extra"].(record)
	if stamp := str(extra["start_utc"]); stamp != "" {
		if at, err := time.Parse(time.RFC3339, stamp); err == nil {
			return at
		}
	}
	day, _ := time.ParseInLocation(time.DateOnly, str(m["date"]), boardZone)
	return day
}

// Keep all scheduled matches (their priority changes with now), plus the
// latest two scored and two unscored records per edition. Build once per immutable snapshot,
// without expanding the entire match history just to serve the homepage.
func (s *recordStore) indexCardMatches() {
	type bucket struct {
		season string
		scored bool
	}
	results := make(map[bucket][]cardMatch)
	for _, m := range s.matches {
		event := s.events[str(m["event_id"])]
		id := str(event["season_id"])
		if id == "" || s.seasons[id] == nil {
			continue
		}
		row := cardMatch{m, id, cardStart(m)}
		if str(m["status"]) == "scheduled" {
			s.recentRows = append(s.recentRows, row)
			continue
		}
		key := bucket{id, str(m["winner_side"]) != ""}
		best := results[key]
		if len(best) == 2 && !row.newer(best[1]) {
			continue
		}
		if len(best) < 2 {
			best = append(best, row)
		} else {
			best[1] = row
		}
		if len(best) == 2 && best[1].newer(best[0]) {
			best[0], best[1] = best[1], best[0]
		}
		results[key] = best
	}
	for _, best := range results {
		s.recentRows = append(s.recentRows, best...)
	}
}

func (m cardMatch) newer(other cardMatch) bool {
	if !m.start.Equal(other.start) {
		return m.start.After(other.start)
	}
	if a, b := roundOrder[str(m.match["round"])], roundOrder[str(other.match["round"])]; a != b {
		return a > b
	}
	if a, b := num(m.match["tie_order"]), num(other.match["tie_order"]); a != b {
		return a > b
	}
	return str(m.match["match_id"]) < str(other.match["match_id"])
}

func (s *recordStore) recentTournaments(now time.Time) []tournamentCard {
	s.recentOnce.Do(s.indexCardMatches)
	rows := append([]cardMatch(nil), s.recentRows...)
	upcoming := func(m cardMatch) bool {
		return !m.start.Before(now) && str(m.match["status"]) == "scheduled"
	}
	sort.Slice(rows, func(i, j int) bool {
		a, b := rows[i], rows[j]
		if upcoming(a) != upcoming(b) {
			return upcoming(a)
		}
		if upcoming(a) && !a.start.Equal(b.start) {
			return a.start.Before(b.start)
		}
		return a.newer(b)
	})
	cards := make([]tournamentCard, 0, recentSeasonLimit)
	bySeason := make(map[string][]cardMatch)
	for _, row := range rows {
		if _, ok := bySeason[row.season]; !ok {
			if len(cards) == recentSeasonLimit {
				continue
			}
			cards = append(cards, tournamentCard{SeasonID: row.season})
		}
		bySeason[row.season] = append(bySeason[row.season], row)
	}
	// Keep the station order and upcoming queue intact. Only reorder historical
	// rows inside a station and a single calendar day; never hide a newer date.
	for i, card := range cards {
		group := bySeason[card.SeasonID]
		for from := 0; from < len(group) && from < 2; {
			if upcoming(group[from]) {
				from++
				continue
			}
			day := group[from].start.In(boardZone).Format(time.DateOnly)
			end := from + 1
			for end < len(group) && group[end].start.In(boardZone).Format(time.DateOnly) == day {
				end++
			}
			part := group[from:end]
			sort.SliceStable(part, func(a, b int) bool {
				return str(part[a].match["winner_side"]) != "" && str(part[b].match["winner_side"]) == ""
			})
			from = end
		}
		for _, row := range group[:min(2, len(group))] {
			cards[i].Matches = append(cards[i].Matches, s.matchSummary(row.match))
		}
	}
	return cards
}

func (a *App) handleRecentTournaments(w http.ResponseWriter, r *http.Request) {
	now := time.Now()
	if raw := r.URL.Query().Get("now"); raw != "" {
		var err error
		now, err = time.Parse(time.RFC3339, raw)
		if err != nil {
			writeError(w, http.StatusBadRequest, "expected now=RFC3339")
			return
		}
	}
	writeJSON(w, http.StatusOK, record{"data": a.store().recentTournaments(now), "meta": a.recordMeta()})
}
