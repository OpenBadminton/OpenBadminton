package records

import (
	"sort"
	"strings"
)

// v1 projection: the one place that decides which record fields are part of
// the public contract. Top-level fields are allowlisted per entity; nested
// objects (expanded refs such as event, season, athlete) are copied with the
// internal keys below removed. Store maps are never mutated.

// v1Internal are keys that never leave the server through /v1, at any depth:
// row bookkeeping, import lineage, account linkage, personal data of minors,
// per-record coverage bookkeeping and raw source payloads.
var v1Internal = map[string]bool{
	"rev": true, "provenance": true, "claimed_by": true, "created_at": true, "updated_at": true,
	"dob": true, "is_minor": true, "coverage": true, "extra": true,
}

// v1EmbeddedMatches is dropped from entity records at any depth (for example
// competition.seasons[].matches); /v1/matches with an id filter replaces it.
// It is not dropped from non-entity payloads such as coverage counts.
const v1EmbeddedMatches = "matches"

func fieldSet(names ...string) map[string]bool {
	out := make(map[string]bool, len(names))
	for _, n := range names {
		out[n] = true
	}
	return out
}

// v1Fields lists the top-level fields of each entity, list rows and detail
// records together. A field missing here is not exposed.
var v1Fields = map[string]map[string]bool{
	"match": fieldSet("match_id", "event_id", "draw_id", "venue_id", "tie_id", "tie_order",
		"discipline", "round", "round_raw", "group", "date", "status", "winner_side", "score_raw",
		"rules", "bracket_pos", "venue", "court", "umpire_person_id",
		"side_a", "side_b", "games", "event", "season", "competition", "format"),
	"person": fieldSet("person_id", "name", "name_zh", "names", "sort_name", "gender", "birth_year",
		"country_code", "region", "photo_url", "photo_credit", "status", "wikidata_id",
		"athlete", "record"),
	"competition": fieldSet("competition_id", "name", "names", "kind", "level", "governing_body",
		"governing_body_org_id", "organizer_org_ids", "default_format_id", "bwf_id", "wikidata_id",
		"seasons", "season_count", "first_start_date", "latest_season", "latest_start_date",
		"latest_status", "latest_host_country", "match_count"),
	"season": fieldSet("season_id", "competition_id", "title", "start_date", "end_date", "status",
		"tier", "host_country", "host_city", "venue", "venue_ids", "organizer_org_ids", "prize_money",
		"registration_url", "results_url", "bwf_id", "bwf_code", "wikidata_id",
		"competition", "events", "draws", "venues", "match_count", "event_count", "draw_count"),
	"event": fieldSet("event_id", "season_id", "format_id", "name", "discipline", "category",
		"draw_size", "season", "competition", "format", "draw", "draws", "match_count", "draw_count"),
	"draw": fieldSet("draw_id", "event_id", "name", "discipline", "stage", "structure", "size",
		"rounds", "entries", "event", "season", "match_count"),
	"venue": fieldSet("venue_id", "name", "names", "kind", "address", "city", "region", "country_code",
		"lat", "lon", "capacity", "indoor", "opened_year", "website", "wikidata_id", "seasons"),
}

// v1Project returns the public view of one record of the given entity.
func v1Project(entity string, rec record) record {
	allowed := v1Fields[entity]
	out := make(record, len(allowed))
	for k, v := range rec {
		if allowed[k] && !v1Internal[k] && k != v1EmbeddedMatches {
			out[k] = v1Clean(v, true)
		}
	}
	// A minor's birth year is withheld along with is_minor itself.
	if entity == "person" && rec["is_minor"] == true {
		if _, ok := out["birth_year"]; ok {
			out["birth_year"] = nil
		}
	}
	return out
}

// v1Clean deep-copies a nested value without the internal keys, and without
// embedded match arrays when dropMatches is set.
func v1Clean(v any, dropMatches bool) any {
	switch x := v.(type) {
	case map[string]any:
		out := make(map[string]any, len(x))
		for k, vv := range x {
			if !v1Internal[k] && !(dropMatches && k == v1EmbeddedMatches) {
				out[k] = v1Clean(vv, dropMatches)
			}
		}
		return out
	case []record:
		out := make([]any, len(x))
		for i, vv := range x {
			out[i] = v1Clean(vv, dropMatches)
		}
		return out
	case []any:
		out := make([]any, len(x))
		for i, vv := range x {
			out[i] = v1Clean(vv, dropMatches)
		}
		return out
	}
	return v
}

// v1HiddenField reports whether a dotted coverage field path names a field
// that v1 does not expose (for example person.dob or match.extra.*).
func v1HiddenField(path string) bool {
	for _, seg := range strings.Split(path, ".") {
		if v1Internal[seg] {
			return true
		}
	}
	return false
}

// v1Search projects each hit list of the store search.
func v1Search(res record) record {
	out := record{"totals": res["totals"]}
	for key, entity := range map[string]string{"persons": "person", "competitions": "competition", "matches": "match"} {
		rows, _ := res[key].([]record)
		items := make([]record, 0, len(rows))
		for _, row := range rows {
			items = append(items, v1Project(entity, row))
		}
		out[key] = items
	}
	return out
}

// v1Coverage keeps the size and coverage figures and drops source names,
// localized labels and operator notes.
func v1Coverage(cov map[string]any) record {
	out := record{}
	for _, k := range []string{"counts", "dateRange", "disciplines", "generatedAt"} {
		if v, ok := cov[k]; ok {
			out[k] = v1Clean(v, false)
		}
	}
	pick := func(key string, fields ...string) {
		rows := []any{}
		for _, row := range anyRecords(cov[key]) {
			if key == "fields" && v1HiddenField(str(row["field"])) {
				continue
			}
			kept := map[string]any{}
			for _, f := range fields {
				kept[f] = row[f]
			}
			rows = append(rows, kept)
		}
		out[key] = rows
	}
	pick("fields", "field", "status")
	pick("gaps", "label", "status")
	return out
}

func anyRecords(v any) []map[string]any {
	switch xs := v.(type) {
	case []record:
		return xs
	case []any:
		out := []map[string]any{}
		for _, x := range xs {
			if m, ok := x.(map[string]any); ok {
				out = append(out, m)
			}
		}
		return out
	}
	return nil
}

func sortedNames[T any](m map[string]T) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}
