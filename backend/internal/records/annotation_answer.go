package records

import (
	"encoding/json"
	strict "encoding/json/v2"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

const annotationLimit = 512 << 10

var annotationKey = regexp.MustCompile(`^[0-9a-f]{64}$`)
var annotationID = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)

type annotationLookup struct {
	Key  string `json:"recordingKey"`
	Mode string `json:"mode"`
}

func (p annotationLookup) valid() bool {
	return annotationKey.MatchString(p.Key) && (p.Mode == "gold" || p.Mode == "review")
}

type annotationWrite struct {
	annotationLookup
	Duration float64          `json:"duration"`
	Revision *int64           `json:"revision"`
	Answer   annotationAnswer `json:"answer"`
	Seal     *bool            `json:"seal"`
}

type annotationAnswer struct {
	Format   string           `json:"format"`
	Key      string           `json:"recordingKey"`
	Position *float64         `json:"position"`
	Games    []annotationGame `json:"games"`
	Loose    []annotationShot `json:"loose"`
}

type annotationGame struct {
	ID     string            `json:"id"`
	Points []annotationPoint `json:"points"`
}

type annotationPoint struct {
	ID     string           `json:"id"`
	Start  *float64         `json:"start"`
	End    json.RawMessage  `json:"end"` // Explicit null means open. Omission is an error.
	Winner *string          `json:"winner"`
	Shots  []annotationShot `json:"shots"`
}

type annotationShot struct {
	ID     string   `json:"id"`
	At     *float64 `json:"at"`
	Player *string  `json:"player"`
	Kind   *string  `json:"kind"`
}

// IDs are unique across all games, points and shots of one recording.
type annotationIDs map[string]bool

func (ids annotationIDs) add(id string) bool {
	if ids[id] || !annotationID.MatchString(id) {
		return false
	}
	ids[id] = true
	return true
}

func (ids annotationIDs) validShots(shots []annotationShot, start, end float64) bool {
	if shots == nil {
		return false
	}
	last := -1.0
	for _, shot := range shots {
		if !ids.add(shot.ID) || shot.At == nil || *shot.At < start || *shot.At > end || *shot.At <= last {
			return false
		}
		if shot.Player == nil || shot.Kind == nil || utf8.RuneCountInString(*shot.Kind) > 52 || strings.IndexFunc(*shot.Kind, unicode.IsControl) >= 0 {
			return false
		}
		// Blank means unfilled; '?' is an explicit unknown.
		switch *shot.Player {
		case "", "?", "A1", "A2", "B1", "B2":
		default:
			return false
		}
		last = *shot.At
	}
	return true
}

func (a annotationAnswer) valid(key string, seconds float64, seal bool) bool {
	if a.Format != "ob-manual-1" || a.Key != key || a.Position == nil || *a.Position < 0 || *a.Position > seconds || a.Games == nil || seal && len(a.Games) == 0 {
		return false
	}
	ids := annotationIDs{}
	last := 0.0
	for i, g := range a.Games {
		if !ids.add(g.ID) || g.Points == nil || seal && len(g.Points) == 0 {
			return false
		}
		for j, p := range g.Points {
			if !ids.add(p.ID) || p.Start == nil || *p.Start < last || *p.Start >= seconds || p.Winner == nil {
				return false
			}
			switch *p.Winner {
			case "", "?", "A", "B":
			default:
				return false
			}
			var end *float64
			if strict.Unmarshal(p.End, &end) != nil {
				return false
			}
			if end == nil {
				if seal || i != len(a.Games)-1 || j != len(g.Points)-1 {
					return false
				}
				last = seconds
			} else {
				if *end <= *p.Start || *end > seconds {
					return false
				}
				last = *end
			}
			if !ids.validShots(p.Shots, *p.Start, last) {
				return false
			}
		}
	}
	return ids.validShots(a.Loose, 0, seconds)
}

func decodeAnnotation(raw []byte) (annotationWrite, []byte, int) {
	var input annotationWrite
	// Optional loose list defaults to empty; null is not a list. JSON v2 also
	// rejects duplicate fields, invalid UTF-8, wrong case and trailing values.
	input.Answer.Loose = []annotationShot{}
	if strict.Unmarshal(raw, &input, strict.RejectUnknownMembers(true)) != nil || !input.annotationLookup.valid() ||
		input.Revision == nil || *input.Revision < 0 || input.Duration <= 0 || input.Duration > 86400 || input.Seal == nil ||
		*input.Seal && input.Mode != "gold" || !input.Answer.valid(input.Key, input.Duration, *input.Seal) {
		return input, nil, 400
	}
	body, err := json.Marshal(input.Answer)
	if err != nil {
		return input, nil, 400
	}
	if len(body) > annotationLimit {
		return input, nil, 413
	}
	return input, body, 200
}
