package records

import (
	"time"
)

var boardZone = time.FixedZone("UTC+8", 8*3600)

// Match lists are descending by tournament date. Only neighbouring dates
// can move across a day boundary. Undated times retain the tournament date.
func matchesOnDay(rows []record, day string) []record {
	d, _ := time.Parse(time.DateOnly, day)
	lo, hi := d.AddDate(0, 0, -1).Format(time.DateOnly), d.AddDate(0, 0, 1).Format(time.DateOnly)
	out := []record{}
	for _, m := range rows {
		date := str(m["date"])
		if date < lo {
			break
		}
		if date > hi {
			continue
		}
		extra, _ := m["extra"].(record)
		stamp := str(extra["start_utc"])
		if stamp != "" {
			if t, err := time.Parse(time.RFC3339, stamp); err == nil {
				date = t.In(boardZone).Format(time.DateOnly)
			}
		}
		if date == day {
			out = append(out, m)
		}
	}
	return out
}
