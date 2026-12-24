package records

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// meta rides along with every record response: where the data came from and
// which schema version the payload speaks.
func (a *App) recordMeta() map[string]any {
	r := a.store()
	return map[string]any{
		"schemaVersion": r.Version,
		"source":        r.Source,
		"sample":        false,
		"note":          "记录直接来自 PostgreSQL 的 main 库（0.9.0 存储，按 0.9.0 形状返回；只含 visibility=public）。",
	}
}

func (a *App) writeRecord(w http.ResponseWriter, kind, id string, data map[string]any) {
	if data == nil {
		writeError(w, http.StatusNotFound, fmt.Sprintf("no such %s: %s", kind, id))
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": data, "meta": a.recordMeta()})
}

// legacyMaxLimit caps one legacy list page; the site asks for 12-50.
const legacyMaxLimit = 100

func (a *App) writeList(w http.ResponseWriter, r *http.Request, rows []record) {
	total := len(rows)
	limit, offset := 50, 0
	if v, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil && v > 0 {
		limit = min(v, legacyMaxLimit)
	}
	if v, err := strconv.Atoi(r.URL.Query().Get("offset")); err == nil && v > 0 {
		offset = v
	}
	if offset > total {
		offset = total
	}
	end := min(offset+limit, total)
	meta := a.recordMeta()
	meta["total"] = total
	meta["limit"] = limit
	meta["offset"] = offset
	writeJSON(w, http.StatusOK, map[string]any{"data": rows[offset:end], "meta": meta})
}

func filterMatches(rows []record, r *http.Request) []record {
	q := r.URL.Query()
	disc, round, year := strings.ToUpper(q.Get("discipline")), strings.ToUpper(q.Get("round")), q.Get("year")
	if disc == "" && round == "" && year == "" {
		return rows
	}
	out := []record{}
	for _, m := range rows {
		if disc != "" && str(m["discipline"]) != disc {
			continue
		}
		if round != "" && str(m["round"]) != round {
			continue
		}
		if year != "" && !strings.HasPrefix(str(m["date"]), year) {
			continue
		}
		out = append(out, m)
	}
	return out
}

func (a *App) handleMatches(w http.ResponseWriter, r *http.Request) {
	rows := filterMatches(a.store().matchList(), r)
	if day := r.URL.Query().Get("beijing_day"); day != "" {
		if _, err := time.Parse(time.DateOnly, day); err != nil {
			writeError(w, http.StatusBadRequest, "expected beijing_day=YYYY-MM-DD")
			return
		}
		rows = matchesOnDay(rows, day)
		w.Header().Set("X-Match-Day", day)
	}
	a.writeList(w, r, rows)
}

func (a *App) handleMatch(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	a.writeRecord(w, "match", id, a.store().matchDetail(id))
}

// filterPersons narrows the list by free text (name / Chinese name / sort
// name) and by the three facets the UI exposes. Handedness lives in the
// nested athlete profile.
func filterPersons(rows []record, r *http.Request) []record {
	q := r.URL.Query()
	text := strings.ToLower(strings.TrimSpace(q.Get("q")))
	country := strings.ToUpper(strings.TrimSpace(q.Get("country")))
	gender := strings.ToUpper(strings.TrimSpace(q.Get("gender")))
	hand := strings.ToLower(strings.TrimSpace(q.Get("handedness")))
	if text == "" && country == "" && gender == "" && hand == "" {
		return rows
	}
	out := []record{}
	for _, p := range rows {
		if text != "" {
			hay := strings.ToLower(str(p["name"]) + "\n" + str(p["name_zh"]) + "\n" + str(p["sort_name"]))
			if !strings.Contains(hay, text) {
				continue
			}
		}
		if country != "" && str(p["country_code"]) != country {
			continue
		}
		if gender != "" && str(p["gender"]) != gender {
			continue
		}
		if hand != "" {
			athlete, _ := p["athlete"].(record)
			if athlete == nil || str(athlete["handedness"]) != hand {
				continue
			}
		}
		out = append(out, p)
	}
	return out
}

func (a *App) handlePersons(w http.ResponseWriter, r *http.Request) {
	a.writeList(w, r, filterPersons(a.store().personList(), r))
}

func (a *App) handlePersonFacets(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"data": a.store().personFacets(), "meta": a.recordMeta()})
}

func (a *App) handlePerson(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	a.writeRecord(w, "person", id, a.store().personDetail(id))
}

func (a *App) handleCompetitions(w http.ResponseWriter, r *http.Request) {
	a.writeList(w, r, a.store().competitionList())
}

// filterSeasons narrows the edition list by free text and by start year. The
// text covers the fields a season card shows.
func filterSeasons(rows []record, r *http.Request) []record {
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	year := strings.TrimSpace(r.URL.Query().Get("year"))
	if q == "" && year == "" {
		return rows
	}
	out := []record{}
	for _, se := range rows {
		if year != "" && !strings.HasPrefix(str(se["start_date"]), year) {
			continue
		}
		if q != "" {
			cp, _ := se["competition"].(record)
			hay := strings.ToLower(strings.Join([]string{
				str(se["title"]), str(se["host_country"]), str(se["host_city"]),
				str(se["venue"]), str(cp["name"]),
			}, "\n"))
			if !strings.Contains(hay, q) {
				continue
			}
		}
		out = append(out, se)
	}
	return out
}

func (a *App) handleSeasons(w http.ResponseWriter, r *http.Request) {
	a.writeList(w, r, filterSeasons(a.store().seasonList(), r))
}

// filterEvents narrows the event list by free text, discipline, season and
// start year (the year of the parent season).
func filterEvents(rows []record, r *http.Request) []record {
	q := r.URL.Query()
	text := strings.ToLower(strings.TrimSpace(q.Get("q")))
	disc := strings.ToUpper(strings.TrimSpace(q.Get("discipline")))
	seasonID := strings.TrimSpace(q.Get("season_id"))
	year := strings.TrimSpace(q.Get("year"))
	if text == "" && disc == "" && seasonID == "" && year == "" {
		return rows
	}
	out := []record{}
	for _, e := range rows {
		if disc != "" && str(e["discipline"]) != disc {
			continue
		}
		if seasonID != "" && str(e["season_id"]) != seasonID {
			continue
		}
		se, _ := e["season"].(record)
		if year != "" && !strings.HasPrefix(str(se["start_date"]), year) {
			continue
		}
		if text != "" {
			cp, _ := e["competition"].(record)
			hay := strings.ToLower(strings.Join([]string{
				str(e["name"]), str(e["discipline"]), str(se["title"]), str(cp["name"]),
			}, "\n"))
			if !strings.Contains(hay, text) {
				continue
			}
		}
		out = append(out, e)
	}
	return out
}

func (a *App) handleEvents(w http.ResponseWriter, r *http.Request) {
	a.writeList(w, r, filterEvents(a.store().eventList(), r))
}

func (a *App) handleEvent(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	a.writeRecord(w, "event", id, a.store().eventDetail(id))
}

// filterDraws narrows brackets by free text and discipline. The text includes
// the parent event, edition and competition because the card is titled by them.
func filterDraws(rows []record, r *http.Request) []record {
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	disc := strings.ToUpper(strings.TrimSpace(r.URL.Query().Get("discipline")))
	if q == "" && disc == "" {
		return rows
	}
	out := []record{}
	for _, d := range rows {
		if disc != "" && str(d["discipline"]) != disc {
			continue
		}
		if q != "" {
			se, _ := d["season"].(record)
			cp, _ := se["competition"].(record)
			ev, _ := d["event"].(record)
			hay := strings.ToLower(strings.Join([]string{
				str(d["name"]), str(d["discipline"]), str(d["stage"]),
				str(se["title"]), str(cp["name"]), str(ev["name"]),
			}, "\n"))
			if !strings.Contains(hay, q) {
				continue
			}
		}
		out = append(out, d)
	}
	return out
}

func (a *App) handleDraws(w http.ResponseWriter, r *http.Request) {
	a.writeList(w, r, filterDraws(a.store().drawList(), r))
}

func (a *App) handleCompetition(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	a.writeRecord(w, "competition", id, a.store().competitionDetail(id))
}

func (a *App) handleVenues(w http.ResponseWriter, r *http.Request) {
	a.writeList(w, r, filterVenues(a.store().venueList(), r))
}

// filterVenues matches the fields shown on a venue card.
func filterVenues(rows []record, r *http.Request) []record {
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	if q == "" {
		return rows
	}
	out := []record{}
	for _, v := range rows {
		hay := strings.ToLower(strings.Join([]string{
			str(v["name"]), str(v["city"]), str(v["region"]), str(v["country_code"]), str(v["address"]),
		}, "\n"))
		if strings.Contains(hay, q) {
			out = append(out, v)
		}
	}
	return out
}

func (a *App) handleVenue(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	a.writeRecord(w, "venue", id, a.store().venueDetail(id))
}

func (a *App) handleDraw(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	a.writeRecord(w, "draw", id, a.store().drawDetail(id))
}

func (a *App) handleSeason(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	a.writeRecord(w, "season", id, a.store().seasonDetail(id))
}

func (a *App) handleSearch(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query().Get("q")
	meta := a.recordMeta()
	meta["q"] = q
	writeJSON(w, http.StatusOK, map[string]any{"data": a.store().search(q), "meta": meta})
}

func (a *App) handleModelSchema(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/schema+json; charset=utf-8")
	w.Header().Set("Cache-Control", legacyDocCache)
	w.Header().Set("Content-Disposition", `inline; filename="openbadminton.schema.json"`)
	_, _ = w.Write(a.store().RawSchema)
}

func (a *App) handleModel(w http.ResponseWriter, r *http.Request) {
	writeJSONCache(w, http.StatusOK, a.store().model, legacyDocCache)
}

// handleCoverage returns the current database's size and field coverage.
func (a *App) handleCoverage(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, a.store().coverageView())
}
