package records

import (
	"reflect"
	"testing"
)

func doublesRecords(winner any) *recordStore {
	s := &recordStore{persons: map[string]record{}, matches: map[string]record{}, byPerson: map[string][]matchRef{}, personStat: map[string]record{}}
	for _, id := range []string{"a1", "a2", "b1", "b2"} {
		s.persons[id] = record{"person_id": id, "name": "Player " + id, "names": []any{}}
	}
	add := func(id, status string, won any, flip bool) {
		a, b := []any{"a1", "a2"}, []any{"b1", "b2"}
		if flip {
			a, b = b, a
		}
		s.matches[id] = record{"match_id": id, "status": status, "winner_side": won, "side_a": record{"person_ids": a}, "side_b": record{"person_ids": b}}
	}
	add("1", "scheduled", nil, false)
	add("2", "unknown", winner, true)
	add("3", "walkover", "a", false)
	add("4", "retired", "a", true)
	return s
}

func TestDecidedPersonRecords(t *testing.T) {
	for _, winner := range []any{nil, "", "unknown", "a", "b"} {
		s := doublesRecords(winner)
		for id := range s.persons {
			won, lost := 1, 1
			if winner == "a" || winner == "b" {
				if (winner == "a") == (id[0] == 'b') {
					won++
				} else {
					lost++
				}
			}
			want := record{"played": won + lost, "won": won, "lost": lost}
			for range 2 {
				detail := s.personDetail(id)
				if len(detail["matches"].([]record)) != 4 {
					t.Fatal("missing fixture")
				}
				check := func(got record) {
					t.Helper()
					if !reflect.DeepEqual(got["record"], want) {
						t.Fatalf("%s, winner %v: got %v, want %v", id, winner, got["record"], want)
					}
				}
				check(detail)
				for _, rows := range [][]record{s.personList(), s.search("Player " + id)["persons"].([]record)} {
					found := false
					for _, row := range rows {
						if row["person_id"] == id {
							check(row)
							found = true
						}
					}
					if !found {
						t.Fatalf("missing player %s", id)
					}
				}
			}
		}
	}
}

func TestOnlyUndecidedFixtures(t *testing.T) {
	s := doublesRecords(nil)
	delete(s.matches, "3")
	delete(s.matches, "4")
	for id := range s.persons {
		p := s.personDetail(id)
		if !reflect.DeepEqual(p["record"], record{"played": 0, "won": 0, "lost": 0}) || len(p["matches"].([]record)) != 2 {
			t.Errorf("%s: unexpected tally %v", id, p["record"])
		}
	}
}
