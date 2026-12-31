package records

import (
	"context"
	"database/sql"
	"encoding/json"
	strict "encoding/json/v2"
	"errors"
	"io"
	"math"
	"mime"
	"net/http"
	"time"
)

type annotationState struct {
	Revision int64           `json:"revision"`
	Answer   json.RawMessage `json:"answer"`
	Sealed   json.RawMessage `json:"sealed"`
}

// X-Account is a precondition against tab/account changes, never an identity
// source. Only the authenticated account ID is used to address stored answers.
func (s *accountService) annotationOwner(r *http.Request) (string, int) {
	if len(r.CookiesNamed(s.cookieName)) != 1 {
		return "", 401
	}
	email, err := s.sessions.lookup(r.Context(), s.sessionKey(r), s.now())
	if err != nil {
		return "", 503
	}
	if email == "" {
		return "", 401
	}
	owner := s.identity(email).ID
	if len(r.Header.Values("X-Account")) != 1 || r.Header.Get("X-Account") != owner {
		return "", 403
	}
	return owner, 200
}

// Called after accountService's Host, Origin and Fetch Metadata checks. Lookup
// uses a small POST so recording fingerprints never appear in request URLs.
func (s *accountService) serveAnnotations(w http.ResponseWriter, r *http.Request) {
	if s.annotations == nil {
		accountError(w, 404)
		return
	}
	if r.Method != "POST" && r.Method != "PUT" {
		w.Header().Set("Allow", "POST, PUT")
		accountError(w, 405)
		return
	}
	if r.URL.RawQuery != "" || r.URL.ForceQuery || r.URL.RawPath != "" {
		accountError(w, 400)
		return
	}
	owner, status := s.annotationOwner(r)
	if status != 200 {
		accountError(w, status)
		return
	}
	if !s.annotations.available() {
		accountError(w, 503)
		return
	}
	mt, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || mt != "application/json" || len(r.Header.Values("Content-Type")) != 1 || len(r.Header.Values("Content-Encoding")) != 0 {
		accountError(w, 415)
		return
	}
	limit := int64(annotationLimit)
	if r.Method == "POST" {
		limit = 1024
	}
	if r.ContentLength > limit {
		accountError(w, 413)
		return
	}
	_ = http.NewResponseController(w).SetReadDeadline(time.Now().Add(10 * time.Second))
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, limit))
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			accountError(w, 413)
		} else {
			accountError(w, 400)
		}
		return
	}
	var state annotationState
	if r.Method == "POST" {
		var p annotationLookup
		if strict.Unmarshal(raw, &p, strict.RejectUnknownMembers(true)) != nil || !p.valid() {
			accountError(w, 400)
			return
		}
		state, _, err = s.annotations.read(r.Context(), s.annotations.db, owner, p)
		if err != nil || !s.annotations.available() {
			accountError(w, 503)
			return
		}
		_, status = s.annotationOwner(r)
	} else {
		input, body, code := decodeAnnotation(raw)
		if code != 200 {
			accountError(w, code)
			return
		}
		state, status = s.saveAnnotation(r, owner, input, body)
	}
	if status != 200 {
		accountError(w, status)
		return
	}
	accountJSON(w, 200, state)
}

type annotationReader interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func (s *annotationStore) read(ctx context.Context, q annotationReader, owner string, p annotationLookup) (annotationState, float64, error) {
	var state annotationState
	var duration float64
	var answer, sealed []byte
	err := q.QueryRowContext(ctx, `SELECT revision,duration,answer,sealed FROM annotations WHERE owner=? AND recording_key=? AND mode=?`, owner, p.Key, p.Mode).Scan(&state.Revision, &duration, &answer, &sealed)
	if errors.Is(err, sql.ErrNoRows) {
		return annotationState{}, 0, nil
	}
	if err != nil || len(answer) > annotationLimit || len(sealed) > annotationLimit || !json.Valid(answer) || sealed != nil && !json.Valid(sealed) {
		return annotationState{}, 0, errAnnotationDB
	}
	state.Answer, state.Sealed = answer, sealed
	return state, duration, nil
}

func (s *accountService) saveAnnotation(r *http.Request, owner string, p annotationWrite, answer []byte) (annotationState, int) {
	ctx := r.Context()
	store := s.annotations
	// BEGIN IMMEDIATE serializes the compare-and-set across tabs and processes.
	tx, err := store.db.BeginTx(ctx, nil)
	if err != nil {
		return annotationState{}, 503
	}
	defer tx.Rollback()
	current, seconds, err := store.read(ctx, tx, owner, p.annotationLookup)
	if err != nil {
		return annotationState{}, 503
	}
	if current.Revision != *p.Revision || *p.Seal && current.Sealed != nil {
		return annotationState{}, 409
	}
	// Browsers may report slightly different durations for the same source. The
	// first duration stays authoritative; later edits may not extend the timeline.
	if current.Revision != 0 && seconds != p.Duration {
		if math.Abs(seconds-p.Duration) > 0.100000001 {
			return annotationState{}, 409
		}
		if !p.Answer.valid(p.Key, seconds, *p.Seal) {
			return annotationState{}, 400
		}
	}
	current.Revision++
	current.Answer = answer
	if *p.Seal {
		current.Sealed = answer
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO annotations(owner,recording_key,mode,duration,revision,answer,sealed) VALUES(?,?,?,?,?,?,?)
 ON CONFLICT(owner,recording_key,mode) DO UPDATE SET revision=excluded.revision,answer=excluded.answer,sealed=coalesce(annotations.sealed,excluded.sealed)`, owner, p.Key, p.Mode, p.Duration, current.Revision, answer, []byte(current.Sealed))
	if err != nil {
		return annotationState{}, 503
	}
	// A slow body or queued writer can outlive the session or its private volume.
	if _, status := s.annotationOwner(r); status != 200 {
		return annotationState{}, status
	}
	if !store.available() || tx.Commit() != nil {
		return annotationState{}, 503
	}
	return current, 200
}
