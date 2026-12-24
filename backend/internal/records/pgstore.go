package records

// Read-only loader for the record side.
//
// One source of truth: `main.*` in PostgreSQL, modelled as canonical 0.9.0.
// The rows are loaded almost verbatim — the columns are the schema fields, so
// this file maps columns to JSON keys and leaves the folding/expansion to
// records.go:
//
//	person + athlete      → person record with a nested `athlete` object (or null)
//	event                 → its own entity between season and match
//	match.side_a/b        → kept as-is (person_ids); views resolve people later
//
// The connection comes from -db or OB_DATABASE_URL; after connecting the session runs
// `set role ob_site`, the same rule as the Python side — the site can only read,
// writing `main` is impossible at the database layer.

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func (s *recordStore) loadFromPG(dbURL string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()

	// Driver errors may quote the connection settings. Report only the stage.
	cfg, err := pgxpool.ParseConfig(dbURL)
	if err != nil {
		return fmt.Errorf("invalid database configuration")
	}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return fmt.Errorf("database connection setup failed")
	}
	defer pool.Close()

	// The site is read-only: switch to ob_site (SELECT on main/meta only).
	// ob_web can also read auth and staging; the site process needs neither.
	if _, err := pool.Exec(ctx, "set role ob_site"); err != nil {
		return fmt.Errorf("database connection or role selection failed")
	}

	s.Source = "pg"
	for _, step := range []struct {
		name string
		run  func(context.Context, *pgxpool.Pool) error
	}{
		{"persons", s.pgPersons},
		{"athletes", s.pgAthletes},
		{"competitions", s.pgCompetitions},
		{"seasons", s.pgSeasons},
		{"events", s.pgEvents},
		{"formats", s.pgFormats},
		{"matches", s.pgMatches},
		{"games", s.pgGames},
		{"rallies", s.pgRallies},
		{"venues", s.pgVenues},
		{"draws", s.pgDraws},
	} {
		if err := step.run(ctx, pool); err != nil {
			return fmt.Errorf("load %s: %w", step.name, err)
		}
	}
	// Coverage is computed once at startup from the same snapshot as the lists,
	// so the counts and the payloads can never contradict each other.
	s.coverage = s.computeCoverage(ctx, pool)
	return nil
}

func (s *recordStore) pgPersons(ctx context.Context, pool *pgxpool.Pool) error {
	rows, err := pool.Query(ctx, `
		select p.person_id, p.name, p.sort_name, coalesce(p.names, '[]'::jsonb),
		       p.gender, p.dob::text, p.birth_year, p.country_code, p.region,
		       p.photo_url, p.photo_credit, p.status, p.wikidata_id, p.is_minor,
		       p.claimed_by, p.rev, coalesce(p.provenance, '{}'::jsonb),
		       coalesce(p.coverage, '{}'::jsonb), p.created_at, p.updated_at
		  from main.person p
		 where p.visibility = 'public'`)
	if err != nil {
		return fmt.Errorf("query persons: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var (
			id, name, status string
			sortName         *string
			rawNames         []byte
			gender, country  *string
			dob              *string
			birthYear        *int
			region, photo    *string
			photoCredit      *string
			wikidata         *string
			isMinor          *bool
			claimedBy        *string
			rev              int
			rawProvenance    []byte
			rawCoverage      []byte
			createdAt        time.Time
			updatedAt        time.Time
		)
		if err := rows.Scan(&id, &name, &sortName, &rawNames, &gender, &dob, &birthYear,
			&country, &region, &photo, &photoCredit, &status, &wikidata, &isMinor,
			&claimedBy, &rev, &rawProvenance, &rawCoverage, &createdAt, &updatedAt); err != nil {
			return err
		}
		s.persons[id] = record{
			"person_id":    id,
			"name":         name,
			"sort_name":    strOrNil(sortName),
			"names":        decodeJSONB(rawNames),
			"gender":       strOrNil(gender),
			"dob":          strOrNil(dob),
			"birth_year":   nilIfNilI(birthYear),
			"country_code": strOrNil(country),
			"region":       strOrNil(region),
			"photo_url":    strOrNil(photo),
			"photo_credit": strOrNil(photoCredit),
			"status":       status,
			"wikidata_id":  strOrNil(wikidata),
			"is_minor":     nilIfNilBool(isMinor),
			"claimed_by":   strOrNil(claimedBy),
			"rev":          rev,
			"provenance":   decodeJSONB(rawProvenance),
			"coverage":     decodeJSONB(rawCoverage),
			"created_at":   createdAt,
			"updated_at":   updatedAt,
			"athlete":      nil,
		}
	}
	return rows.Err()
}

func (s *recordStore) pgAthletes(ctx context.Context, pool *pgxpool.Pool) error {
	rows, err := pool.Query(ctx, `
		select a.person_id, a.level, a.playing_status, a.handedness,
		       a.height_cm::float8, a.weight_kg::float8, a.disciplines,
		       a.career_start_year, a.retired_year, a.bwf_id, a.national_team,
		       a.rev, coalesce(a.provenance, '{}'::jsonb), coalesce(a.coverage, '{}'::jsonb),
		       a.created_at, a.updated_at
		  from main.athlete a
		  join main.person p using (person_id)
		 where a.visibility = 'public' and p.visibility = 'public'`)
	if err != nil {
		return fmt.Errorf("query athletes: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var (
			personID, level, playingStatus string
			handedness                     *string
			height, weight                 *float64
			disciplines                    []string
			careerStart, retiredYear       *int
			bwfID                          *string
			nationalTeam                   *bool
			rev                            int
			rawProvenance, rawCoverage     []byte
			createdAt, updatedAt           time.Time
		)
		if err := rows.Scan(&personID, &level, &playingStatus, &handedness, &height, &weight,
			&disciplines, &careerStart, &retiredYear, &bwfID, &nationalTeam, &rev,
			&rawProvenance, &rawCoverage, &createdAt, &updatedAt); err != nil {
			return err
		}
		p, ok := s.persons[personID]
		if !ok {
			continue
		}
		p["athlete"] = record{
			"person_id":         personID,
			"level":             level,
			"playing_status":    playingStatus,
			"handedness":        strOrNil(handedness),
			"height_cm":         floatOrNil(height),
			"weight_kg":         floatOrNil(weight),
			"disciplines":       stringSlice(disciplines),
			"career_start_year": nilIfNilI(careerStart),
			"retired_year":      nilIfNilI(retiredYear),
			"bwf_id":            strOrNil(bwfID),
			"national_team":     nilIfNilBool(nationalTeam),
			"rev":               rev,
			"provenance":        decodeJSONB(rawProvenance),
			"coverage":          decodeJSONB(rawCoverage),
			"created_at":        createdAt,
			"updated_at":        updatedAt,
		}
	}
	return rows.Err()
}

func (s *recordStore) pgCompetitions(ctx context.Context, pool *pgxpool.Pool) error {
	rows, err := pool.Query(ctx, `
		select c.competition_id, c.name, coalesce(c.names, '[]'::jsonb),
		       c.level, c.kind, c.organizer_org_ids, c.governing_body_org_id,
		       coalesce(o.name, ''), c.bwf_id, c.wikidata_id, c.default_format_id,
		       c.rev, coalesce(c.provenance, '{}'::jsonb), coalesce(c.coverage, '{}'::jsonb),
		       c.created_at, c.updated_at
		  from main.competition c
		  left join main.organization o on o.org_id = c.governing_body_org_id
		 where c.visibility = 'public' order by c.name`)
	if err != nil {
		return fmt.Errorf("query competitions: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var (
			id, name, level, kind, governing string
			rawNames                         []byte
			organizerIDs                     []string
			governingID                      *string
			bwfID, wikidata, defaultFormat   *string
			rev                              int
			rawProvenance, rawCoverage       []byte
			createdAt, updatedAt             time.Time
		)
		if err := rows.Scan(&id, &name, &rawNames, &level, &kind, &organizerIDs,
			&governingID, &governing, &bwfID, &wikidata, &defaultFormat, &rev,
			&rawProvenance, &rawCoverage, &createdAt, &updatedAt); err != nil {
			return err
		}
		s.competitions[id] = record{
			"competition_id":        id,
			"name":                  name,
			"names":                 decodeJSONB(rawNames),
			"level":                 level,
			"kind":                  kind,
			"organizer_org_ids":     stringSlice(organizerIDs),
			"governing_body_org_id": strOrNil(governingID),
			"governing_body":        governing, // view: resolved organization name
			"bwf_id":                strOrNil(bwfID),
			"wikidata_id":           strOrNil(wikidata),
			"default_format_id":     strOrNil(defaultFormat),
			"rev":                   rev,
			"provenance":            decodeJSONB(rawProvenance),
			"coverage":              decodeJSONB(rawCoverage),
			"created_at":            createdAt,
			"updated_at":            updatedAt,
		}
	}
	return rows.Err()
}

func (s *recordStore) pgSeasons(ctx context.Context, pool *pgxpool.Pool) error {
	rows, err := pool.Query(ctx, `
		select season_id, competition_id, title, tier,
		       coalesce(start_date::text, ''), coalesce(end_date::text, ''),
		       host_country, host_city, venue, coalesce(prize_money, 'null'::jsonb),
		       status, bwf_id, bwf_code, wikidata_id, organizer_org_ids,
		       registration_url, results_url, coalesce(venue_ids, '{}'),
		       rev, coalesce(provenance, '{}'::jsonb), coalesce(coverage, '{}'::jsonb),
		       created_at, updated_at
		  from main.season where visibility = 'public'`)
	if err != nil {
		return fmt.Errorf("query seasons: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var (
			id, comp, title, start, end, status string
			tier                                *string
			hostCountry, hostCity, venue        *string
			rawPrize                            []byte
			bwfID, bwfCode, wikidata            *string
			organizerIDs                        []string
			registration, results               *string
			venueIDs                            []string
			rev                                 int
			rawProvenance, rawCoverage          []byte
			createdAt, updatedAt                time.Time
		)
		if err := rows.Scan(&id, &comp, &title, &tier, &start, &end, &hostCountry, &hostCity,
			&venue, &rawPrize, &status, &bwfID, &bwfCode, &wikidata, &organizerIDs,
			&registration, &results, &venueIDs, &rev, &rawProvenance, &rawCoverage,
			&createdAt, &updatedAt); err != nil {
			return err
		}
		s.seasons[id] = record{
			"season_id":         id,
			"competition_id":    comp,
			"title":             title,
			"tier":              strOrNil(tier),
			"start_date":        start,
			"end_date":          end,
			"host_country":      strOrNil(hostCountry),
			"host_city":         strOrNil(hostCity),
			"venue":             strOrNil(venue),
			"prize_money":       decodeJSONB(rawPrize),
			"status":            status,
			"bwf_id":            strOrNil(bwfID),
			"bwf_code":          strOrNil(bwfCode),
			"wikidata_id":       strOrNil(wikidata),
			"organizer_org_ids": stringSlice(organizerIDs),
			"registration_url":  strOrNil(registration),
			"results_url":       strOrNil(results),
			"venue_ids":         stringSlice(venueIDs),
			"rev":               rev,
			"provenance":        decodeJSONB(rawProvenance),
			"coverage":          decodeJSONB(rawCoverage),
			"created_at":        createdAt,
			"updated_at":        updatedAt,
		}
	}
	return rows.Err()
}

func (s *recordStore) pgEvents(ctx context.Context, pool *pgxpool.Pool) error {
	rows, err := pool.Query(ctx, `
		select e.event_id, e.season_id, e.discipline, e.name,
		       coalesce(e.category, '{}'::jsonb), e.draw_size, e.format_id,
		       e.rev, coalesce(e.provenance, '{}'::jsonb), coalesce(e.coverage, '{}'::jsonb),
		       e.created_at, e.updated_at
		  from main.event e
		  join main.season s on s.season_id = e.season_id
		  join main.competition c on c.competition_id = s.competition_id
		 where e.visibility = 'public' and s.visibility = 'public' and c.visibility = 'public'`)
	if err != nil {
		return fmt.Errorf("query events: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var (
			id, season, discipline, name string
			rawCategory                  []byte
			drawSize                     *int
			formatID                     *string
			rev                          int
			rawProvenance, rawCoverage   []byte
			createdAt, updatedAt         time.Time
		)
		if err := rows.Scan(&id, &season, &discipline, &name, &rawCategory, &drawSize,
			&formatID, &rev, &rawProvenance, &rawCoverage, &createdAt, &updatedAt); err != nil {
			return err
		}
		s.events[id] = record{
			"event_id":   id,
			"season_id":  season,
			"discipline": discipline,
			"name":       name,
			"category":   decodeJSONB(rawCategory),
			"draw_size":  nilIfNilI(drawSize),
			"format_id":  strOrNil(formatID),
			"rev":        rev,
			"provenance": decodeJSONB(rawProvenance),
			"coverage":   decodeJSONB(rawCoverage),
			"created_at": createdAt,
			"updated_at": updatedAt,
		}
	}
	return rows.Err()
}

func (s *recordStore) pgFormats(ctx context.Context, pool *pgxpool.Pool) error {
	rows, err := pool.Query(ctx, `
		select format_id, name, coalesce(rules, 'null'::jsonb), structure,
		       coalesce(team, 'null'::jsonb), rev,
		       coalesce(provenance, '{}'::jsonb), coalesce(coverage, '{}'::jsonb),
		       created_at, updated_at
		  from main.format where visibility = 'public'`)
	if err != nil {
		return fmt.Errorf("query formats: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var (
			id, name, structure   string
			rawRules, rawTeam     []byte
			rev                   int
			rawProvenance, rawCov []byte
			createdAt, updatedAt  time.Time
		)
		if err := rows.Scan(&id, &name, &rawRules, &structure, &rawTeam, &rev,
			&rawProvenance, &rawCov, &createdAt, &updatedAt); err != nil {
			return err
		}
		s.formats[id] = record{
			"format_id":  id,
			"name":       name,
			"rules":      decodeJSONB(rawRules),
			"structure":  structure,
			"team":       decodeJSONB(rawTeam),
			"rev":        rev,
			"provenance": decodeJSONB(rawProvenance),
			"coverage":   decodeJSONB(rawCov),
			"created_at": createdAt,
			"updated_at": updatedAt,
		}
	}
	return rows.Err()
}

func (s *recordStore) pgMatches(ctx context.Context, pool *pgxpool.Pool) error {
	rows, err := pool.Query(ctx, `
		select m.match_id, m.event_id, m.tie_id, m.tie_order, m.discipline,
		       m.round, m.round_raw, m.group, m.date::text, m.status, m.winner_side,
		       m.score_raw, coalesce(m.rules, 'null'::jsonb),
		       coalesce(m.side_a, '{}'::jsonb), coalesce(m.side_b, '{}'::jsonb),
		       m.venue, m.court, m.umpire_person_id, coalesce(m.extra, '{}'::jsonb),
		       m.rev, coalesce(m.provenance, '{}'::jsonb), coalesce(m.coverage, '{}'::jsonb),
		       m.created_at, m.updated_at, m.draw_id, m.bracket_pos, m.venue_id
		  from main.match m
		  join main.event e on e.event_id = m.event_id
		  join main.season s on s.season_id = e.season_id
		  join main.competition c on c.competition_id = s.competition_id
		 where m.visibility = 'public' and e.visibility = 'public'
		   and s.visibility = 'public' and c.visibility = 'public'`)
	if err != nil {
		return fmt.Errorf("query matches: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var (
			id, eventID, discipline, round, date string
			tieID, roundRaw, group               *string
			tieOrder                             *int
			status, winner, scoreRaw             *string
			rawRules, rawA, rawB                 []byte
			venue, court, umpire                 *string
			rawExtra                             []byte
			rev                                  int
			rawProvenance, rawCoverage           []byte
			createdAt, updatedAt                 time.Time
			drawID                               *string
			bracketPos                           *int
			venueID                              *string
		)
		if err := rows.Scan(&id, &eventID, &tieID, &tieOrder, &discipline, &round,
			&roundRaw, &group, &date, &status, &winner, &scoreRaw, &rawRules,
			&rawA, &rawB, &venue, &court, &umpire, &rawExtra, &rev,
			&rawProvenance, &rawCoverage, &createdAt, &updatedAt, &drawID,
			&bracketPos, &venueID); err != nil {
			return err
		}
		s.matches[id] = record{
			"match_id":         id,
			"event_id":         eventID,
			"tie_id":           strOrNil(tieID),
			"tie_order":        nilIfNilI(tieOrder),
			"discipline":       discipline,
			"round":            round,
			"round_raw":        strOrNil(roundRaw),
			"group":            strOrNil(group),
			"date":             date,
			"status":           strOrNil(status),
			"winner_side":      strOrNil(winner),
			"score_raw":        strOrNil(scoreRaw),
			"rules":            decodeJSONB(rawRules),
			"side_a":           jsonRecord(rawA),
			"side_b":           jsonRecord(rawB),
			"venue":            strOrNil(venue),
			"court":            strOrNil(court),
			"umpire_person_id": strOrNil(umpire),
			"extra":            decodeJSONB(rawExtra),
			"rev":              rev,
			"provenance":       decodeJSONB(rawProvenance),
			"coverage":         decodeJSONB(rawCoverage),
			"created_at":       createdAt,
			"updated_at":       updatedAt,
			"draw_id":          strOrNil(drawID),
			"bracket_pos":      nilIfNilI(bracketPos),
			"venue_id":         strOrNil(venueID),
		}
	}
	return rows.Err()
}

func (s *recordStore) pgGames(ctx context.Context, pool *pgxpool.Pool) error {
	rows, err := pool.Query(ctx, `
		select g.game_id, g.match_id, g.game_no, g.side_a_points, g.side_b_points,
		       g.winner_side, g.status, g.score_raw, g.duration_min::float8,
		       g.rev, coalesce(g.provenance, '{}'::jsonb), coalesce(g.coverage, '{}'::jsonb),
		       g.created_at, g.updated_at
		  from main.game g join main.match m using (match_id)
		 where m.visibility = 'public'`)
	if err != nil {
		return fmt.Errorf("query games: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var (
			id, matchID                string
			no, a, b                   int
			winner, status, scoreRaw   *string
			duration                   *float64
			rev                        int
			rawProvenance, rawCoverage []byte
			createdAt, updatedAt       time.Time
		)
		if err := rows.Scan(&id, &matchID, &no, &a, &b, &winner, &status, &scoreRaw,
			&duration, &rev, &rawProvenance, &rawCoverage, &createdAt, &updatedAt); err != nil {
			return err
		}
		s.games[id] = record{
			"game_id":       id,
			"match_id":      matchID,
			"game_no":       no,
			"side_a_points": a,
			"side_b_points": b,
			"winner_side":   strOrNil(winner),
			"status":        strOrNil(status),
			"score_raw":     strOrNil(scoreRaw),
			"duration_min":  floatOrNil(duration),
			"rev":           rev,
			"provenance":    decodeJSONB(rawProvenance),
			"coverage":      decodeJSONB(rawCoverage),
			"created_at":    createdAt,
			"updated_at":    updatedAt,
		}
	}
	return rows.Err()
}

func (s *recordStore) pgRallies(ctx context.Context, pool *pgxpool.Pool) error {
	rows, err := pool.Query(ctx, `
		select r.rally_id, r.game_id, r.rally_no, r.server_side, r.winner_side,
		       r.score_a, r.score_b, r.end_reason, r.duration_s::float8, r.media_id,
		       r.t_start::float8, r.t_end::float8, r.rev,
		       coalesce(r.provenance, '{}'::jsonb), coalesce(r.coverage, '{}'::jsonb),
		       r.created_at, r.updated_at
		  from main.rally r join main.game g using (game_id)
		 where r.visibility = 'public' and g.visibility = 'public'`)
	if err != nil {
		return fmt.Errorf("query rallies: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var (
			id, gameID, server, winner string
			no                         int
			scoreA, scoreB             *int
			endReason                  *string
			duration                   *float64
			mediaID                    *string
			tStart, tEnd               *float64
			rev                        int
			rawProvenance, rawCoverage []byte
			createdAt, updatedAt       time.Time
		)
		if err := rows.Scan(&id, &gameID, &no, &server, &winner, &scoreA, &scoreB,
			&endReason, &duration, &mediaID, &tStart, &tEnd, &rev,
			&rawProvenance, &rawCoverage, &createdAt, &updatedAt); err != nil {
			return err
		}
		s.rallies[id] = record{
			"rally_id":    id,
			"game_id":     gameID,
			"rally_no":    no,
			"server_side": server,
			"winner_side": winner,
			"score_a":     nilIfNilI(scoreA),
			"score_b":     nilIfNilI(scoreB),
			"end_reason":  strOrNil(endReason),
			"duration_s":  floatOrNil(duration),
			"media_id":    strOrNil(mediaID),
			"t_start":     floatOrNil(tStart),
			"t_end":       floatOrNil(tEnd),
			"rev":         rev,
			"provenance":  decodeJSONB(rawProvenance),
			"coverage":    decodeJSONB(rawCoverage),
			"created_at":  createdAt,
			"updated_at":  updatedAt,
		}
	}
	return rows.Err()
}

func (s *recordStore) pgVenues(ctx context.Context, pool *pgxpool.Pool) error {
	rows, err := pool.Query(ctx, `
		select venue_id, name, coalesce(names, '[]'::jsonb), kind, city, region,
		       country_code, address, lat::float8, lon::float8, capacity, indoor,
		       opened_year, website, wikidata_id, rev,
		       coalesce(provenance, '{}'::jsonb), coalesce(coverage, '{}'::jsonb),
		       created_at, updated_at
		  from main.venue where visibility = 'public' order by name`)
	if err != nil {
		return fmt.Errorf("query venues: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var (
			id, name             string
			rawNames             []byte
			kind, city, region   *string
			country, address     *string
			lat, lon             *float64
			capacity, opened     *int
			indoor               *bool
			website, wikidata    *string
			rev                  int
			rawProvenance        []byte
			rawCoverage          []byte
			createdAt, updatedAt time.Time
		)
		if err := rows.Scan(&id, &name, &rawNames, &kind, &city, &region, &country,
			&address, &lat, &lon, &capacity, &indoor, &opened, &website, &wikidata,
			&rev, &rawProvenance, &rawCoverage, &createdAt, &updatedAt); err != nil {
			return err
		}
		s.venues[id] = record{
			"venue_id":     id,
			"name":         name,
			"names":        decodeJSONB(rawNames),
			"kind":         strOrNil(kind),
			"city":         strOrNil(city),
			"region":       strOrNil(region),
			"country_code": strOrNil(country),
			"address":      strOrNil(address),
			"lat":          floatOrNil(lat),
			"lon":          floatOrNil(lon),
			"capacity":     nilIfNilI(capacity),
			"indoor":       nilIfNilBool(indoor),
			"opened_year":  nilIfNilI(opened),
			"website":      strOrNil(website),
			"wikidata_id":  strOrNil(wikidata),
			"rev":          rev,
			"provenance":   decodeJSONB(rawProvenance),
			"coverage":     decodeJSONB(rawCoverage),
			"created_at":   createdAt,
			"updated_at":   updatedAt,
		}
	}
	return rows.Err()
}

func (s *recordStore) pgDraws(ctx context.Context, pool *pgxpool.Pool) error {
	rows, err := pool.Query(ctx, `
		select d.draw_id, d.event_id, d.name, d.stage, d.structure, d.size,
		       coalesce(d.entries, '[]'::jsonb), d.rounds, d.rev,
		       coalesce(d.provenance, '{}'::jsonb), coalesce(d.coverage, '{}'::jsonb),
		       d.created_at, d.updated_at,
		       (select count(*) from main.match m where m.draw_id = d.draw_id)
		  from main.draw d
		  join main.event e on e.event_id = d.event_id
		 where d.visibility = 'public' and e.visibility = 'public'`)
	if err != nil {
		return fmt.Errorf("query draws: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var (
			id, eventID, name, stage, structure string
			size                                *int
			rawEntries                          []byte
			rounds                              []string
			rev                                 int
			rawProvenance, rawCoverage          []byte
			createdAt, updatedAt                time.Time
			matchCount                          int
		)
		if err := rows.Scan(&id, &eventID, &name, &stage, &structure, &size,
			&rawEntries, &rounds, &rev, &rawProvenance, &rawCoverage, &createdAt,
			&updatedAt, &matchCount); err != nil {
			return err
		}
		s.draws[id] = record{
			"draw_id":    id,
			"event_id":   eventID,
			"name":       name,
			"stage":      stage,
			"structure":  structure,
			"size":       nilIfNilI(size),
			"entries":    decodeJSONB(rawEntries),
			"rounds":     stringSlice(rounds),
			"rev":        rev,
			"provenance": decodeJSONB(rawProvenance),
			"coverage":   decodeJSONB(rawCoverage),
			"created_at": createdAt,
			"updated_at": updatedAt,
			// View: the list page shows how many fixtures sit in the bracket.
			"match_count": matchCount,
		}
	}
	return rows.Err()
}

func decodeJSONB(raw []byte) any {
	if len(raw) == 0 {
		return []any{}
	}
	var v any
	if err := json.Unmarshal(raw, &v); err != nil {
		return []any{}
	}
	return v
}

func jsonRecord(raw []byte) record {
	out := record{}
	if len(raw) == 0 {
		return out
	}
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		return out
	}
	for k, v := range m {
		out[k] = v
	}
	return out
}

func strOrNil(s *string) any {
	if s == nil {
		return nil
	}
	return *s
}

func floatOrNil(v *float64) any {
	if v == nil {
		return nil
	}
	return *v
}

func nilIfNil(s *string) any {
	return strOrNil(s)
}

func nilIfNilI(v *int) any {
	if v == nil {
		return nil
	}
	return *v
}

func nilIfNilInt(v *int16) any {
	if v == nil {
		return nil
	}
	return float64(*v)
}

func nilIfNilBool(v *bool) any {
	if v == nil {
		return nil
	}
	return *v
}

func stringSlice(v []string) []string {
	if v == nil {
		return []string{}
	}
	return v
}

// ── Coverage: computed from the database at startup ─────────────────────

func (s *recordStore) computeCoverage(ctx context.Context, pool *pgxpool.Pool) map[string]any {
	var (
		persons, matches, games               int64
		seasons, comps, events, draws, venues int64
		minDate, maxDate                      *string
	)
	_ = pool.QueryRow(ctx, `select count(*) from main.person where visibility = 'public'`).Scan(&persons)
	_ = pool.QueryRow(ctx, `select count(*) from main.match where visibility = 'public'`).Scan(&matches)
	_ = pool.QueryRow(ctx, `select count(*) from main.game g join main.match m using (match_id)
	                         where m.visibility = 'public'`).Scan(&games)
	_ = pool.QueryRow(ctx, `select count(*) from main.season where visibility = 'public'`).Scan(&seasons)
	_ = pool.QueryRow(ctx, `select count(*) from main.competition where visibility = 'public'`).Scan(&comps)
	_ = pool.QueryRow(ctx, `select count(*) from main.event where visibility = 'public'`).Scan(&events)
	_ = pool.QueryRow(ctx, `select count(*) from main.draw where visibility = 'public'`).Scan(&draws)
	_ = pool.QueryRow(ctx, `select count(*) from main.venue where visibility = 'public'`).Scan(&venues)
	_ = pool.QueryRow(ctx, `select min(date)::text, max(date)::text from main.match
	                         where visibility = 'public'`).Scan(&minDate, &maxDate)

	var venue, court, dur, ranks, doubles, teams int64
	_ = pool.QueryRow(ctx, `
		select count(venue), count(court), count(extra->>'duration_min'),
		       count(*) filter (where side_a ? 'pre_rank' and side_b ? 'pre_rank')
		  from main.match where visibility = 'public'`).Scan(&venue, &court, &dur, &ranks)
	_ = pool.QueryRow(ctx, `select count(*) from main.match
	                         where visibility = 'public' and discipline in ('MD','WD','XD')`).
		Scan(&doubles)
	_ = pool.QueryRow(ctx, `select count(*) from main.tie where visibility = 'public'`).Scan(&teams)

	var dob, cc, height, handed, bwf, zhNames int64
	_ = pool.QueryRow(ctx, `select count(dob), count(country_code) from main.person
	                         where visibility = 'public'`).Scan(&dob, &cc)
	_ = pool.QueryRow(ctx, `
		select count(a.height_cm), count(a.handedness), count(a.bwf_id)
		  from main.athlete a join main.person p using (person_id)
		 where p.visibility = 'public'`).Scan(&height, &handed, &bwf)
	_ = pool.QueryRow(ctx, `
		select count(*) from main.person p
		 where p.visibility = 'public'
		   and exists (select 1 from jsonb_array_elements(coalesce(p.names,'[]'::jsonb)) n
		                where n->>'lang' like 'zh%')`).Scan(&zhNames)

	fields := []map[string]any{
		covRow("match.venue", venue, matches, "单打数据集没有场地信息"),
		covRow("match.court", court, matches, "没有球场编号"),
		covRow("match.extra.duration_min", dur, matches, "零值/缺失都按没有算"),
		covRow("match.side.pre_rank", ranks, matches, "低级别赛事缺赛前排名"),
		covRow("person.dob", dob, persons, "长尾球员缺生日"),
		covRow("person.country_code", cc, persons, "协会名未对上 BWF/IOC 码时为空"),
		covRow("athlete.height_cm", height, persons, "源里只有 6%，其余来自 Wikidata（能对上 P3620 的人）"),
		covRow("athlete.handedness", handed, persons, "源里只有 6%，其余来自 Wikidata"),
		covRow("athlete.bwf_id", bwf, persons, "BWF 球员 ID"),
		covRow("person.names (zh)", zhNames, persons, "中文名来自 Wikidata，覆盖能对上 P3620 的人"),
	}
	gaps := []map[string]any{
		gapRow("doubles", doubles, "MD/WD/XD 共 %d 场"),
		gapRow("team", teams, "团体赛 tie 共 %d 场"),
		{"label": "weekly_rankings", "status": "unavailable", "reason": "只有赛前排名快照，没有按周发布的排名实体"},
		{"label": "rally", "status": "unavailable", "reason": "只有局级比分，没有回合级"},
		{"label": "media", "status": "unavailable", "reason": "还没有视频链接"},
	}

	disc := []string{}
	rows, err := pool.Query(ctx, `select distinct discipline from main.match where visibility = 'public' order by 1`)
	if err == nil {
		for rows.Next() {
			var d string
			if rows.Scan(&d) == nil {
				disc = append(disc, d)
			}
		}
		rows.Close()
	}

	return map[string]any{
		"release":     "main",
		"generatedAt": time.Now().UTC().Format(time.RFC3339),
		"disciplines": disc,
		"dateRange":   []any{strOrNil(minDate), strOrNil(maxDate)},
		"counts": map[string]any{
			"persons":      persons,
			"competitions": comps,
			"seasons":      seasons,
			"events":       events,
			"draws":        draws,
			"venues":       venues,
			"matches":      matches,
			"games":        games,
			"rallies":      0,
		},
		"fields":   fields,
		"gaps":     gaps,
		"sources":  s.pgSources(ctx, pool),
		"statuses": recordEnumLabels["coverage"],
		"note":     "规模与覆盖在服务启动时从 main 库算一次（0.9.0，只算 visibility=public）；导入完要重启服务才看得到。",
	}
}

func (s *recordStore) pgSources(ctx context.Context, pool *pgxpool.Pool) []map[string]any {
	out := []map[string]any{}
	rows, err := pool.Query(ctx, `
		select coalesce(m.provenance->>'source_id', 'unknown') as source_id,
		       coalesce(max(src.name), coalesce(m.provenance->>'source_id', 'unknown')) as name,
		       count(*) as n
		  from main.match m
		  left join meta.source src
		         on src.source_id = m.provenance->>'source_id'
		 where m.visibility = 'public'
		 group by 1 order by 3 desc`)
	if err != nil {
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var id, name string
		var n int64
		if rows.Scan(&id, &name, &n) == nil {
			out = append(out, map[string]any{"source_id": id, "name": name, "records": n})
		}
	}
	return out
}

func gapRow(label string, n int64, reasonFmt string) map[string]any {
	if n == 0 {
		return map[string]any{"label": label, "status": "unavailable", "reason": "库里还没有这部分数据"}
	}
	return map[string]any{"label": label, "status": "ok",
		"reason": fmt.Sprintf(reasonFmt, n)}
}

func covRow(field string, have, total int64, reason string) map[string]any {
	status := "ok"
	switch {
	case total == 0 || have == 0:
		status = "unavailable"
	case have < total:
		status = "partial"
	}
	return map[string]any{"field": field, "status": status, "reason": reason}
}

// coverageView is the handler entry point: the startup snapshot, the same
// rows the lists were built from.
func (s *recordStore) coverageView() map[string]any {
	if s.coverage != nil {
		return s.coverage
	}
	return map[string]any{"error": "覆盖统计未装载"}
}

// firstID returns the first id of one entity set, used to build real example
// links in the /api index.
func (s *recordStore) firstID(kind string) string {
	var m map[string]record
	switch kind {
	case "match":
		m = s.matches
	case "person":
		m = s.persons
	case "competition":
		m = s.competitions
	case "season":
		m = s.seasons
	case "event":
		m = s.events
	case "draw":
		m = s.draws
	case "venue":
		m = s.venues
	}
	if len(m) == 0 {
		return ""
	}
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out[0]
}
