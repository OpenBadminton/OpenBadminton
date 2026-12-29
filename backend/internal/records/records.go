package records

// Canonical 0.9.0 record shapes exposed by the read-only site API:
//
//	competition → season → event → match → game → rally
//	                              ├── draw (bracket inside an event)
//	                              └── tie  (team fixture; its rubbers are matches)
//	person is independent; match.side_a/side_b carry person_ids.
//
// The rows come from PostgreSQL `main.*` (pgstore.go) already shaped as the
// schema fields; this file expands references into views the pages can render
// directly (resolved persons, season/competition refs, games, counts), and
// builds the indexes the lists need.

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
)

type record = map[string]any

// matchRef points at s.listCache[idx]; side is which side of that match the
// person played. Indices instead of copied records: 235k matches × two sides
// of full copies would be gigabytes of memory.
type matchRef struct {
	idx  int
	side string
}

type recordStore struct {
	Version     string
	Title       string
	Description string
	Source      string // always "pg"; used by /api/health and llms.txt
	SpecDir     string
	RawSchema   []byte

	persons      map[string]record
	competitions map[string]record
	seasons      map[string]record
	events       map[string]record
	formats      map[string]record
	matches      map[string]record
	games        map[string]record
	rallies      map[string]record
	venues       map[string]record
	draws        map[string]record

	eventsBySeason map[string][]record // season_id → events, in display order

	// games/rallies are indexed by parent id once. Without it gamesOf would
	// scan every game for every match (235k × 508k).
	indexOnce     sync.Once
	gamesByMatch  map[string][]record
	ralliesByGame map[string][]record

	listOnce   sync.Once
	listCache  []record
	byPerson   map[string][]matchRef
	bySeason   map[string][]int
	byEvent    map[string][]int
	personStat map[string]record

	recentOnce sync.Once
	recentRows []cardMatch

	coverage map[string]any

	model recordModel

	// lists caches every entity list once per snapshot. Rebuilding them from
	// map iteration per request let ties reorder between pages.
	listsMu sync.Mutex
	lists   map[string][]record

	// snapshotID identifies this loaded snapshot; v1 cursors are bound to it.
	snapshotOnce sync.Once
	snapshotID   string
}

// cachedList returns the list called name, building it on first use. The
// store is immutable after load (a reload swaps the whole store), so the
// cache never needs invalidation. Callers must not mutate the rows.
func (s *recordStore) cachedList(name string, build func() []record) []record {
	s.listsMu.Lock()
	defer s.listsMu.Unlock()
	if rows, ok := s.lists[name]; ok {
		return rows
	}
	rows := build()
	if s.lists == nil {
		s.lists = map[string][]record{}
	}
	s.lists[name] = rows
	return rows
}

// ── Loading ──────────────────────────────────────────────────────────

const recordVersion = "0.9.0"

func loadRecords(specDir, dbURL string) (*recordStore, error) {
	schemaPath := filepath.Join(specDir, "schema", recordVersion, "openbadminton.schema.json")
	raw, err := os.ReadFile(schemaPath)
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", schemaPath, err)
	}
	var sf struct {
		Title       string                     `json:"title"`
		Description string                     `json:"description"`
		Defs        map[string]json.RawMessage `json:"$defs"`
	}
	if err := json.Unmarshal(raw, &sf); err != nil {
		return nil, fmt.Errorf("parse 0.9.0 schema: %w", err)
	}

	s := &recordStore{
		Version:        recordVersion,
		Title:          sf.Title,
		Description:    sf.Description,
		Source:         "pg",
		SpecDir:        specDir,
		RawSchema:      raw,
		persons:        map[string]record{},
		competitions:   map[string]record{},
		seasons:        map[string]record{},
		events:         map[string]record{},
		formats:        map[string]record{},
		matches:        map[string]record{},
		games:          map[string]record{},
		rallies:        map[string]record{},
		venues:         map[string]record{},
		draws:          map[string]record{},
		eventsBySeason: map[string][]record{},
		byPerson:       map[string][]matchRef{},
		bySeason:       map[string][]int{},
		byEvent:        map[string][]int{},
		personStat:     map[string]record{},
	}
	model, err := buildRecordModel(sf.Title, sf.Description, sf.Defs)
	if err != nil {
		return nil, err
	}
	s.model = model

	if err := s.loadFromPG(dbURL); err != nil {
		return nil, err
	}
	s.sortEvents()
	return s, nil
}

func (s *recordStore) sortEvents() {
	for season, rows := range s.eventsBySeason {
		sort.SliceStable(rows, func(i, j int) bool {
			di, dj := disciplineOrder(rows[i]), disciplineOrder(rows[j])
			if di != dj {
				return di < dj
			}
			return str(rows[i]["name"]) < str(rows[j]["name"])
		})
		s.eventsBySeason[season] = rows
	}
}

func disciplineOrder(e record) int {
	switch str(e["discipline"]) {
	case "MS":
		return 1
	case "WS":
		return 2
	case "MD":
		return 3
	case "WD":
		return 4
	case "XD":
		return 5
	case "TEAM":
		return 6
	}
	return 9
}

func str(v any) string {
	s, _ := v.(string)
	return s
}

// ── References and views ─────────────────────────────────────────────

// roundOrder is the canonical round order: OTHER < Q < GROUP < R1 < … < R8 < QF < SF < F.
var roundOrder = map[string]int{"OTHER": 0, "Q": 1, "GROUP": 2, "R1": 3, "R2": 4, "R3": 5, "R4": 6, "R5": 7, "R6": 8, "R7": 9, "R8": 10, "QF": 11, "SF": 12, "F": 13}

func (s *recordStore) personRef(id string) record {
	p, ok := s.persons[id]
	if !ok {
		return record{"person_id": id, "name": id, "unresolved": true}
	}
	return record{
		"person_id":    id,
		"name":         p["name"],
		"name_zh":      nameIn(p, "zh"),
		"country_code": p["country_code"],
		"athlete":      p["athlete"] != nil,
	}
}

// nameIn returns the first name written in the given language prefix, e.g.
// the Chinese alias of a romanised name.
func nameIn(p record, lang string) any {
	names, _ := p["names"].([]any)
	for _, n := range names {
		m, _ := n.(map[string]any)
		if strings.HasPrefix(str(m["lang"]), lang) {
			return m["value"]
		}
	}
	return nil
}

func (s *recordStore) sideView(side any) record {
	m, _ := side.(map[string]any)
	out := record{}
	for k, v := range m {
		out[k] = v
	}
	ids := anySlice(m["person_ids"])
	persons := make([]record, 0, len(ids))
	for _, id := range ids {
		persons = append(persons, s.personRef(str(id)))
	}
	out["persons"] = persons
	if pre, ok := m["pre_elo"].(float64); ok {
		if post, ok := m["post_elo"].(float64); ok {
			out["elo_delta"] = post - pre
		}
	}
	return out
}

func (s *recordStore) index() {
	s.indexOnce.Do(func() {
		s.gamesByMatch = make(map[string][]record, len(s.matches))
		for _, g := range s.games {
			id := str(g["match_id"])
			s.gamesByMatch[id] = append(s.gamesByMatch[id], g)
		}
		s.ralliesByGame = make(map[string][]record, len(s.games))
		for _, r := range s.rallies {
			id := str(r["game_id"])
			s.ralliesByGame[id] = append(s.ralliesByGame[id], r)
		}
	})
}

func (s *recordStore) gamesOf(matchID string, withRallies bool) []record {
	s.index()
	out := []record{}
	for _, g := range s.gamesByMatch[matchID] {
		gv := record{}
		for k, v := range g {
			gv[k] = v
		}
		if withRallies {
			gv["rallies"] = s.ralliesOf(str(g["game_id"]))
		}
		out = append(out, gv)
	}
	sort.Slice(out, func(i, j int) bool { return num(out[i]["game_no"]) < num(out[j]["game_no"]) })
	return out
}

func (s *recordStore) ralliesOf(gameID string) []record {
	s.index()
	out := []record{}
	for _, r := range s.ralliesByGame[gameID] {
		out = append(out, r)
	}
	sort.Slice(out, func(i, j int) bool { return num(out[i]["rally_no"]) < num(out[j]["rally_no"]) })
	return out
}

func num(v any) float64 {
	switch n := v.(type) {
	case float64:
		return n
	case int:
		return float64(n)
	case int64:
		return float64(n)
	}
	return 0
}

func (s *recordStore) competitionRef(id string) record {
	cp, ok := s.competitions[id]
	if !ok {
		return nil
	}
	return record{
		"competition_id": cp["competition_id"],
		"name":           cp["name"],
		"kind":           cp["kind"],
		"level":          cp["level"],
		"governing_body": cp["governing_body"],
	}
}

func (s *recordStore) seasonRef(id string) record {
	se, ok := s.seasons[id]
	if !ok {
		return nil
	}
	out := record{
		"season_id":      id,
		"competition_id": se["competition_id"],
		"title":          se["title"],
		"tier":           se["tier"],
		"start_date":     se["start_date"],
		"end_date":       se["end_date"],
		"status":         se["status"],
		"host_country":   se["host_country"],
		"host_city":      se["host_city"],
	}
	if se["venue"] != nil {
		out["venue"] = se["venue"]
	}
	if cp := s.competitionRef(str(se["competition_id"])); cp != nil {
		out["competition"] = cp
	}
	return out
}

func (s *recordStore) eventRef(id string) record {
	e, ok := s.events[id]
	if !ok {
		return nil
	}
	return record{
		"event_id":   e["event_id"],
		"season_id":  e["season_id"],
		"discipline": e["discipline"],
		"name":       e["name"],
		"category":   e["category"],
		"draw_size":  e["draw_size"],
		"format_id":  e["format_id"],
	}
}

func (s *recordStore) formatView(id string) record {
	if id == "" {
		return nil
	}
	f, ok := s.formats[id]
	if !ok {
		return nil
	}
	return f
}

// matchSummary is the list/search shape: the 0.9.0 match fields a row shows,
// with the season/event/competition chain expanded and the sides resolved.
func (s *recordStore) matchSummary(m record) record {
	games := s.gamesOf(str(m["match_id"]), false)
	scores := make([]record, 0, len(games))
	for _, g := range games {
		scores = append(scores, record{
			"game_no":      g["game_no"],
			"a":            g["side_a_points"],
			"b":            g["side_b_points"],
			"winner_side":  g["winner_side"],
			"status":       g["status"],
			"score_raw":    g["score_raw"],
			"duration_min": g["duration_min"],
		})
	}
	out := record{
		"match_id":         m["match_id"],
		"event_id":         m["event_id"],
		"tie_id":           m["tie_id"],
		"tie_order":        m["tie_order"],
		"discipline":       m["discipline"],
		"round":            m["round"],
		"round_raw":        m["round_raw"],
		"group":            m["group"],
		"date":             m["date"],
		"status":           m["status"],
		"winner_side":      m["winner_side"],
		"score_raw":        m["score_raw"],
		"rules":            m["rules"],
		"draw_id":          m["draw_id"],
		"bracket_pos":      m["bracket_pos"],
		"venue_id":         m["venue_id"],
		"venue":            m["venue"],
		"court":            m["court"],
		"umpire_person_id": m["umpire_person_id"],
		"extra":            m["extra"],
		"side_a":           s.sideView(m["side_a"]),
		"side_b":           s.sideView(m["side_b"]),
		"games":            scores,
	}
	out["event"] = s.eventRef(str(m["event_id"]))
	if ev, _ := out["event"].(record); ev != nil {
		out["season"] = s.seasonRef(str(ev["season_id"]))
	}
	if se, _ := out["season"].(record); se != nil {
		if cp := s.competitionRef(str(se["competition_id"])); cp != nil {
			out["competition"] = cp
		}
	}
	return out
}

func (s *recordStore) matchDetail(id string) record {
	m, ok := s.matches[id]
	if !ok {
		return nil
	}
	out := record{}
	for k, v := range m {
		out[k] = v
	}
	out["side_a"] = s.sideView(m["side_a"])
	out["side_b"] = s.sideView(m["side_b"])
	out["games"] = s.gamesOf(id, true)
	out["event"] = s.eventRef(str(m["event_id"]))
	if ev, _ := out["event"].(record); ev != nil {
		out["season"] = s.seasonRef(str(ev["season_id"]))
		if f := s.formatView(str(ev["format_id"])); f != nil {
			out["format"] = f
		}
	}
	if se, _ := out["season"].(record); se != nil {
		if cp := s.competitionRef(str(se["competition_id"])); cp != nil {
			out["competition"] = cp
		}
	}
	return out
}

// matchList is the base of every list/detail search. The data does not change
// during the process lifetime, so it is computed once, and the person → match
// and event/season → match indexes are built in the same pass.
func (s *recordStore) matchList() []record {
	s.listOnce.Do(func() {
		out := make([]record, 0, len(s.matches))
		for _, m := range s.matches {
			out = append(out, s.matchSummary(m))
		}
		sort.Slice(out, func(i, j int) bool {
			di, dj := str(out[i]["date"]), str(out[j]["date"])
			if di != dj {
				return di > dj
			}
			ri, rj := roundOrder[str(out[i]["round"])], roundOrder[str(out[j]["round"])]
			if ri != rj {
				return ri > rj
			}
			return str(out[i]["match_id"]) < str(out[j]["match_id"])
		})
		s.listCache = out
		for i, m := range out {
			if se, _ := m["season"].(record); se != nil {
				s.bySeason[str(se["season_id"])] = append(s.bySeason[str(se["season_id"])], i)
			}
			if ev, _ := m["event"].(record); ev != nil {
				s.byEvent[str(ev["event_id"])] = append(s.byEvent[str(ev["event_id"])], i)
			}
			winner := str(m["winner_side"])
			for _, side := range []string{"a", "b"} {
				sv, _ := m["side_"+side].(record)
				ps, _ := sv["persons"].([]record)
				for _, p := range ps {
					id := str(p["person_id"])
					s.byPerson[id] = append(s.byPerson[id], matchRef{idx: i, side: side})
					// Preserve every fixture in the player's history, but only count decided results.
					if winner != "a" && winner != "b" {
						continue
					}
					st := s.personStat[id]
					if st == nil {
						st = record{"played": 0, "won": 0, "lost": 0}
						s.personStat[id] = st
					}
					st["played"] = st["played"].(int) + 1
					if winner == side {
						st["won"] = st["won"].(int) + 1
					} else {
						st["lost"] = st["lost"].(int) + 1
					}
				}
			}
		}
	})
	return s.listCache
}

func (s *recordStore) personMatches(id string) []record {
	list := s.matchList()
	refs := s.byPerson[id]
	out := make([]record, 0, len(refs))
	for _, ref := range refs {
		m := list[ref.idx]
		mm := make(record, len(m)+1)
		for k, v := range m {
			mm[k] = v
		}
		mm["person_side"] = ref.side
		out = append(out, mm)
	}
	return out
}

// personRecord is the win/loss tally for one person, built from their matches.
// A person without matches has no entry; null would make every consumer guard.
func (s *recordStore) personRecord(id string) record {
	if st, ok := s.personStat[id]; ok {
		return st
	}
	return record{"played": 0, "won": 0, "lost": 0}
}

func (s *recordStore) personDetail(id string) record {
	p, ok := s.persons[id]
	if !ok {
		return nil
	}
	s.matchList()
	out := record{}
	for k, v := range p {
		out[k] = v
	}
	out["matches"] = s.personMatches(id)
	out["record"] = s.personRecord(id)
	return out
}

func (s *recordStore) personList() []record {
	s.matchList()
	return s.cachedList("persons", func() []record {
		out := make([]record, 0, len(s.persons))
		for id, p := range s.persons {
			out = append(out, s.personSummary(id, p))
		}
		sort.Slice(out, func(i, j int) bool {
			ki, kj := personSortKey(out[i]), personSortKey(out[j])
			if ki != kj {
				return ki < kj
			}
			return str(out[i]["person_id"]) < str(out[j]["person_id"])
		})
		return out
	})
}

// personSortKey falls back to the display name when sort_name is absent, so
// people without a romanised sort key are not all dumped at the front.
func personSortKey(p record) string {
	if v := str(p["sort_name"]); v != "" {
		return v
	}
	return str(p["name"])
}

// personSummary is one row of /api/persons. The athlete profile stays nested,
// so handedness/height/bwf_id are read from person.athlete, not the person.
func (s *recordStore) personSummary(id string, p record) record {
	return record{
		"person_id":    id,
		"name":         p["name"],
		"name_zh":      nameIn(p, "zh"), // view: the first zh name, for lists
		"sort_name":    p["sort_name"],
		"gender":       p["gender"],
		"country_code": p["country_code"],
		"photo_url":    p["photo_url"],
		"status":       p["status"],
		"athlete":      p["athlete"],
		"record":       s.personRecord(id),
	}
}

// personFacets tallies the values the persons list filters on, so the filter
// menu offers every country in the data rather than only the first page.
func (s *recordStore) personFacets() record {
	countries := map[string]int{}
	genders := map[string]int{}
	hands := map[string]int{}
	for _, p := range s.persons {
		if v := str(p["country_code"]); v != "" {
			countries[v]++
		}
		if v := str(p["gender"]); v != "" {
			genders[v]++
		}
		if a, _ := p["athlete"].(record); a != nil {
			if v := str(a["handedness"]); v != "" {
				hands[v]++
			}
		}
	}
	return record{
		"countries":  tally(countries, "code"),
		"genders":    tally(genders, "value"),
		"handedness": tally(hands, "value"),
	}
}

// tally turns a value→count map into rows sorted by count desc, then value.
func tally(counts map[string]int, key string) []record {
	out := make([]record, 0, len(counts))
	for v, n := range counts {
		out = append(out, record{key: v, "count": n})
	}
	sort.Slice(out, func(i, j int) bool {
		ci, cj := out[i]["count"].(int), out[j]["count"].(int)
		if ci != cj {
			return ci > cj
		}
		return str(out[i][key]) < str(out[j][key])
	})
	return out
}

// ── Competition / season / event ─────────────────────────────────────

func (s *recordStore) competitionDetail(id string) record {
	cp, ok := s.competitions[id]
	if !ok {
		return nil
	}
	out := record{}
	for k, v := range cp {
		out[k] = v
	}
	s.matchList()
	seasons := []record{}
	for _, se := range s.seasons {
		if str(se["competition_id"]) != id {
			continue
		}
		sv := record{}
		for k, v := range se {
			sv[k] = v
		}
		sid := str(se["season_id"])
		ms := make([]record, 0, len(s.bySeason[sid]))
		for _, i := range s.bySeason[sid] {
			ms = append(ms, s.listCache[i])
		}
		sv["matches"] = ms
		sv["events"] = s.eventsBySeason[sid]
		draws := []record{}
		for _, d := range s.drawsOfSeason(sid) {
			draws = append(draws, record{
				"draw_id": d["draw_id"], "event_id": d["event_id"], "name": d["name"],
				"stage": d["stage"], "size": d["size"], "match_count": d["match_count"],
			})
		}
		sv["draws"] = draws
		seasons = append(seasons, sv)
	}
	sort.Slice(seasons, func(i, j int) bool {
		di, dj := str(seasons[i]["start_date"]), str(seasons[j]["start_date"])
		if di != dj {
			return di > dj
		}
		return str(seasons[i]["title"]) > str(seasons[j]["title"])
	})
	out["seasons"] = seasons
	return out
}

func (s *recordStore) competitionList() []record {
	return s.cachedList("competitions", s.buildCompetitionList)
}

func (s *recordStore) buildCompetitionList() []record {
	out := make([]record, 0, len(s.competitions))
	for id, cp := range s.competitions {
		d := s.competitionDetail(id)
		seasons := d["seasons"].([]record)
		titles := make([]any, 0, len(seasons))
		matches := 0
		var latest record
		firstStart := ""
		for _, se := range seasons {
			titles = append(titles, se["title"])
			matches += len(se["matches"].([]record))
			if latest == nil || str(se["start_date"]) > str(latest["start_date"]) {
				latest = se
			}
			if d := str(se["start_date"]); d != "" && (firstStart == "" || d < firstStart) {
				firstStart = d
			}
		}
		// A brand's era comes from all its seasons, so the card can show when
		// the competition ran without borrowing one season's year.
		var firstStartValue any
		if firstStart != "" {
			firstStartValue = firstStart
		}
		latestTitle, latestStart, latestStatus, latestHost := any(nil), any(nil), any(nil), any(nil)
		if latest != nil {
			latestTitle = latest["title"]
			latestStart = latest["start_date"]
			latestStatus = latest["status"]
			latestHost = latest["host_country"]
		}
		row := record{}
		for k, v := range cp {
			row[k] = v
		}
		row["seasons"] = titles
		row["season_count"] = len(seasons)
		row["first_start_date"] = firstStartValue
		row["latest_season"] = latestTitle
		row["latest_start_date"] = latestStart
		row["latest_status"] = latestStatus
		row["latest_host_country"] = latestHost
		row["match_count"] = matches
		out = append(out, row)
	}
	sort.Slice(out, func(i, j int) bool {
		if ni, nj := str(out[i]["name"]), str(out[j]["name"]); ni != nj {
			return ni < nj
		}
		return str(out[i]["competition_id"]) < str(out[j]["competition_id"])
	})
	return out
}

// seasonList is the browser view of the season entity: one row per edition,
// newest first, with just the counts a card needs.
func (s *recordStore) seasonList() []record {
	s.matchList() // also fills bySeason
	return s.cachedList("seasons", s.buildSeasonList)
}

func (s *recordStore) buildSeasonList() []record {
	drawCount := make(map[string]int, len(s.draws))
	for _, d := range s.draws {
		if ev, ok := s.events[str(d["event_id"])]; ok {
			drawCount[str(ev["season_id"])]++
		}
	}
	out := make([]record, 0, len(s.seasons))
	for id, se := range s.seasons {
		row := record{}
		for k, v := range se {
			row[k] = v
		}
		row["season_id"] = id
		row["match_count"] = len(s.bySeason[id])
		row["event_count"] = len(s.eventsBySeason[id])
		row["draw_count"] = drawCount[id]
		if cp := s.competitionRef(str(se["competition_id"])); cp != nil {
			row["competition"] = cp
		}
		out = append(out, row)
	}
	sort.Slice(out, func(i, j int) bool {
		di, dj := str(out[i]["start_date"]), str(out[j]["start_date"])
		if di != dj {
			return di > dj
		}
		if ti, tj := str(out[i]["title"]), str(out[j]["title"]); ti != tj {
			return ti < tj
		}
		return str(out[i]["season_id"]) < str(out[j]["season_id"])
	})
	return out
}

func (s *recordStore) seasonDetail(id string) record {
	se, ok := s.seasons[id]
	if !ok {
		return nil
	}
	s.matchList()
	out := record{}
	for k, v := range se {
		out[k] = v
	}
	out["season_id"] = id
	if cp, ok := s.competitions[str(se["competition_id"])]; ok {
		out["competition"] = cp
	}
	out["events"] = s.eventsBySeason[id]
	draws := []record{}
	for _, d := range s.drawsOfSeason(id) {
		draws = append(draws, record{
			"draw_id": d["draw_id"], "event_id": d["event_id"], "name": d["name"],
			"stage": d["stage"], "structure": d["structure"], "size": d["size"],
			"match_count": d["match_count"],
		})
	}
	out["draws"] = draws
	venues := []record{}
	for _, vid := range anySlice(se["venue_ids"]) {
		if v, ok := s.venues[str(vid)]; ok {
			venues = append(venues, v)
		}
	}
	out["venues"] = venues
	ms := make([]record, 0, len(s.bySeason[id]))
	for _, i := range s.bySeason[id] {
		ms = append(ms, s.listCache[i])
	}
	out["matches"] = ms
	return out
}

// eventList is the browser view of one grouping inside a season: the card
// shows its discipline, draw size and how many fixtures it holds.
func (s *recordStore) eventList() []record {
	s.matchList() // also fills byEvent
	return s.cachedList("events", s.buildEventList)
}

func (s *recordStore) buildEventList() []record {
	out := make([]record, 0, len(s.events))
	for id, e := range s.events {
		row := record{}
		for k, v := range e {
			row[k] = v
		}
		row["event_id"] = id
		row["match_count"] = len(s.byEvent[id])
		row["draw_count"] = s.drawCountOfEvent(id)
		if se := s.seasonRef(str(e["season_id"])); se != nil {
			row["season"] = se
		}
		if cp := s.competitionRef(str(s.seasons[str(e["season_id"])]["competition_id"])); cp != nil {
			row["competition"] = cp
		}
		out = append(out, row)
	}
	sort.Slice(out, func(i, j int) bool {
		si, _ := out[i]["season"].(record)
		sj, _ := out[j]["season"].(record)
		di, dj := str(si["start_date"]), str(sj["start_date"])
		if di != dj {
			return di > dj
		}
		oi, oj := disciplineOrder(out[i]), disciplineOrder(out[j])
		if oi != oj {
			return oi < oj
		}
		if ni, nj := str(out[i]["name"]), str(out[j]["name"]); ni != nj {
			return ni < nj
		}
		return str(out[i]["event_id"]) < str(out[j]["event_id"])
	})
	return out
}

func (s *recordStore) eventDetail(id string) record {
	e, ok := s.events[id]
	if !ok {
		return nil
	}
	s.matchList()
	out := record{}
	for k, v := range e {
		out[k] = v
	}
	out["event_id"] = id
	if se, ok := s.seasons[str(e["season_id"])]; ok {
		out["season"] = se
		if cp := s.competitionRef(str(se["competition_id"])); cp != nil {
			out["competition"] = cp
		}
	}
	if f := s.formatView(str(e["format_id"])); f != nil {
		out["format"] = f
	}
	draws := []record{}
	for _, d := range s.draws {
		if str(d["event_id"]) == id {
			draws = append(draws, d)
		}
	}
	sort.Slice(draws, func(i, j int) bool {
		if str(draws[i]["stage"]) != str(draws[j]["stage"]) {
			return str(draws[i]["stage"]) == "main"
		}
		return str(draws[i]["name"]) < str(draws[j]["name"])
	})
	out["draws"] = draws
	if len(draws) > 0 {
		out["draw"] = draws[0]
	}
	ms := make([]record, 0, len(s.byEvent[id]))
	for _, i := range s.byEvent[id] {
		ms = append(ms, s.listCache[i])
	}
	out["matches"] = ms
	return out
}

func (s *recordStore) drawCountOfEvent(eventID string) int {
	n := 0
	for _, d := range s.draws {
		if str(d["event_id"]) == eventID {
			n++
		}
	}
	return n
}

// ── Search ──────────────────────────────────────────────────────────

// searchLimit caps each category. A two-letter query matches nearly every
// match in the database, which no browser can parse; the response carries the
// first hits per category and the real totals alongside them.
const searchLimit = 40

func (s *recordStore) search(q string) record {
	q = strings.ToLower(strings.TrimSpace(q))
	persons, comps, matches := []record{}, []record{}, []record{}
	totals := record{"persons": 0, "competitions": 0, "matches": 0}
	if q == "" {
		return record{"persons": persons, "competitions": comps, "matches": matches, "totals": totals}
	}
	hit := func(vals ...any) bool {
		for _, v := range vals {
			if strings.Contains(strings.ToLower(fmt.Sprint(v)), q) {
				return true
			}
		}
		return false
	}
	for _, p := range s.personList() {
		full := s.persons[str(p["person_id"])]
		names := []any{p["name"], p["country_code"]}
		if ns, ok := full["names"].([]any); ok {
			for _, n := range ns {
				names = append(names, n.(map[string]any)["value"])
			}
		}
		if hit(names...) {
			if len(persons) < searchLimit {
				persons = append(persons, p)
			}
			totals["persons"] = totals["persons"].(int) + 1
		}
	}
	for _, c := range s.competitionList() {
		if hit(append([]any{c["name"], c["governing_body"]}, c["seasons"].([]any)...)...) {
			if len(comps) < searchLimit {
				comps = append(comps, c)
			}
			totals["competitions"] = totals["competitions"].(int) + 1
		}
	}
	for _, m := range s.matchList() {
		vals := []any{m["date"], m["discipline"], m["round"], m["score_raw"]}
		if se, _ := m["season"].(record); se != nil {
			vals = append(vals, se["title"])
			if cp, _ := se["competition"].(record); cp != nil {
				vals = append(vals, cp["name"])
			}
		}
		for _, side := range []string{"side_a", "side_b"} {
			for _, p := range m[side].(record)["persons"].([]record) {
				vals = append(vals, p["name"], p["name_zh"], p["country_code"])
			}
		}
		if hit(vals...) {
			if len(matches) < searchLimit {
				matches = append(matches, m)
			}
			totals["matches"] = totals["matches"].(int) + 1
		}
	}
	return record{"persons": persons, "competitions": comps, "matches": matches, "totals": totals}
}

// ── Venues and draws ────────────────────────────────────────────────

func (s *recordStore) venueList() []record {
	return s.cachedList("venues", func() []record {
		out := make([]record, 0, len(s.venues))
		for _, v := range s.venues {
			out = append(out, v)
		}
		sort.Slice(out, func(i, j int) bool {
			if ni, nj := str(out[i]["name"]), str(out[j]["name"]); ni != nj {
				return ni < nj
			}
			return str(out[i]["venue_id"]) < str(out[j]["venue_id"])
		})
		return out
	})
}

// venueDetail adds the editions played there, newest first.
func (s *recordStore) venueDetail(id string) record {
	v, ok := s.venues[id]
	if !ok {
		return nil
	}
	out := record{}
	for k, val := range v {
		out[k] = val
	}
	seasons := []record{}
	for _, se := range s.seasons {
		for _, vid := range anySlice(se["venue_ids"]) {
			if str(vid) != id {
				continue
			}
			competition := any(nil)
			if cp, ok := s.competitions[str(se["competition_id"])]; ok {
				competition = cp["name"]
			}
			seasons = append(seasons, record{
				"season_id":      se["season_id"],
				"title":          se["title"],
				"start_date":     se["start_date"],
				"competition_id": se["competition_id"],
				"competition":    competition,
			})
		}
	}
	sort.Slice(seasons, func(i, j int) bool { return str(seasons[i]["start_date"]) > str(seasons[j]["start_date"]) })
	out["seasons"] = seasons
	return out
}

// drawsOfSeason lists the brackets of one edition, main draw first.
func (s *recordStore) drawsOfSeason(seasonID string) []record {
	out := []record{}
	for _, d := range s.draws {
		ev, ok := s.events[str(d["event_id"])]
		if !ok || str(ev["season_id"]) != seasonID {
			continue
		}
		out = append(out, d)
	}
	sort.Slice(out, func(i, j int) bool {
		if str(out[i]["stage"]) != str(out[j]["stage"]) {
			return str(out[i]["stage"]) == "main"
		}
		return str(out[i]["name"]) < str(out[j]["name"])
	})
	return out
}

// drawView is the list shape: the slot list is dropped because a 128-draw
// would dominate the response, and /api/draws/{id} already carries it.
func (s *recordStore) drawView(d record) record {
	out := record{}
	for k, v := range d {
		if k == "entries" {
			continue
		}
		out[k] = v
	}
	ev, _ := s.events[str(d["event_id"])]
	if ev != nil {
		out["season"] = s.seasonRef(str(ev["season_id"]))
		// View: the event's discipline, so a bracket row can be filtered/read
		// without a second request.
		out["discipline"] = ev["discipline"]
		out["event"] = s.eventRef(str(d["event_id"]))
	}
	return out
}

func (s *recordStore) drawList() []record {
	return s.cachedList("draws", s.buildDrawList)
}

func (s *recordStore) buildDrawList() []record {
	out := make([]record, 0, len(s.draws))
	for _, d := range s.draws {
		out = append(out, s.drawView(d))
	}
	sort.Slice(out, func(i, j int) bool {
		si, _ := out[i]["season"].(record)
		sj, _ := out[j]["season"].(record)
		di, dj := str(si["start_date"]), str(sj["start_date"])
		if di != dj {
			return di > dj
		}
		if str(out[i]["name"]) != str(out[j]["name"]) {
			return str(out[i]["name"]) < str(out[j]["name"])
		}
		return str(out[i]["draw_id"]) < str(out[j]["draw_id"])
	})
	return out
}

// drawDetail adds every match of the bracket, in bracket order, and resolves
// the slot occupants to person refs.
func (s *recordStore) drawDetail(id string) record {
	d, ok := s.draws[id]
	if !ok {
		return nil
	}
	out := s.drawView(d)
	raw := []record{}
	for _, m := range s.matches {
		if str(m["draw_id"]) == id {
			raw = append(raw, m)
		}
	}
	sort.Slice(raw, func(i, j int) bool {
		pi, pj := anyInt(raw[i]["bracket_pos"]), anyInt(raw[j]["bracket_pos"])
		if pi != pj {
			return pi < pj
		}
		return str(raw[i]["date"]) < str(raw[j]["date"])
	})
	ms := []record{}
	for _, m := range raw {
		ms = append(ms, s.matchSummary(m))
	}
	out["matches"] = ms

	entries := []record{}
	for _, e := range anySlice(d["entries"]) {
		row, ok := e.(map[string]any)
		if !ok {
			continue
		}
		copied := record{}
		for k, v := range row {
			copied[k] = v
		}
		persons := []record{}
		for _, pid := range anySlice(row["person_ids"]) {
			if _, ok := s.persons[str(pid)]; ok {
				persons = append(persons, s.personRef(str(pid)))
			}
		}
		copied["persons"] = persons
		entries = append(entries, copied)
	}
	out["entries"] = entries
	return out
}

func anySlice(v any) []any {
	switch xs := v.(type) {
	case []any:
		return xs
	case []string:
		out := make([]any, 0, len(xs))
		for _, x := range xs {
			out = append(out, x)
		}
		return out
	}
	return nil
}

func anyInt(v any) int {
	switch n := v.(type) {
	case int:
		return n
	case int32:
		return int(n)
	case float64:
		return int(n)
	}
	return 0
}
