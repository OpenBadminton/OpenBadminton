package records

import (
	"compress/gzip"
	"context"
	"crypto/rand"
	"crypto/sha256"
	_ "embed"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

// The /v1 surface is the documented, stable contract (docs/api-v1.md). It
// reuses the in-memory record store behind /api but has its own envelope:
// list responses are {"items","next_cursor"}, single records are {"data"},
// and errors are {"error":{"code","message"}}. Records pass through a
// per-entity allowlist (v1project.go) so internal fields never leak. /api is
// left untouched.

const v1Version = "v1"

// v1RequestTimeout bounds reading the request and writing the response.
const v1RequestTimeout = 60 * time.Second

const (
	v1DefaultLimit = 50
	v1MaxLimit     = 200
)

//go:embed openapi.json
var v1OpenAPI []byte

// v1Param kinds, used both for validation and by the OpenAPI contract test.
const (
	pText       = "text"
	pID         = "id"
	pYear       = "year"
	pCountry    = "country"
	pDiscipline = "discipline"
	pRound      = "round"
	pGender     = "gender"
	pHandedness = "handedness"
)

// v1Route is one registered v1 path. The table is the single source of truth
// for the mux, and the contract tests compare it with openapi.json.
type v1Route struct {
	Method  string            // GET (the default when empty), POST or DELETE
	Path    string            // OpenAPI-style path, e.g. /v1/matches/{id}
	Auth    bool              // requires a valid API key (Authorization: Bearer)
	Login   bool              // ignores Authorization, so a stale key cannot block signing in
	Free    bool              // spends no data quota and sets no RateLimit-* headers
	Params  map[string]string // accepted query parameters (name -> kind), paging excluded
	List    bool              // accepts limit and cursor
	Require []string          // query parameters that must be present
	Entity  string            // record entity served by list and detail routes ("match", ...)
	Cache   string            // Cache-Control for a 200 GET; empty means no-store
	Handler func(*App, http.ResponseWriter, *http.Request)
}

var matchFilters = map[string]string{
	"discipline": pDiscipline, "round": pRound, "year": pYear,
	"person_id": pID, "competition_id": pID, "season_id": pID, "event_id": pID, "draw_id": pID,
}

func v1Routes() []v1Route {
	list := func(path, entity string, params map[string]string, rows func(*App, *http.Request) []record) v1Route {
		return v1Route{Path: path, Entity: entity, Cache: v1CacheData, Params: params, List: true, Handler: func(a *App, w http.ResponseWriter, r *http.Request) {
			a.v1List(w, r, entity, rows(a, r))
		}}
	}
	detail := func(path, entity string, get func(*recordStore, string) record) v1Route {
		return v1Route{Path: path, Entity: entity, Cache: v1CacheData, Handler: func(a *App, w http.ResponseWriter, r *http.Request) {
			id := r.PathValue("id")
			data := get(a.store(), id)
			if data == nil {
				v1Error(w, r, http.StatusNotFound, "not_found", fmt.Sprintf("no such %s: %s", entity, id))
				return
			}
			v1JSON(w, r, http.StatusOK, map[string]any{"data": v1Project(entity, data)})
		}}
	}
	return []v1Route{
		{Path: "/v1/health", Free: true, Handler: func(a *App, w http.ResponseWriter, r *http.Request) {
			v1JSON(w, r, http.StatusOK, map[string]any{"status": "ok", "version": v1Version})
		}},
		{Path: "/v1/openapi.json", Free: true, Cache: "public, max-age=300", Handler: func(a *App, w http.ResponseWriter, r *http.Request) {
			v1Write(w, r, http.StatusOK, "application/json; charset=utf-8", v1OpenAPI)
		}},
		{Path: "/v1/model", Cache: v1CacheData, Handler: func(a *App, w http.ResponseWriter, r *http.Request) {
			v1JSON(w, r, http.StatusOK, map[string]any{"data": a.store().model})
		}},
		{Path: "/v1/coverage", Cache: v1CacheData, Handler: func(a *App, w http.ResponseWriter, r *http.Request) {
			v1JSON(w, r, http.StatusOK, map[string]any{"data": v1Coverage(a.store().coverageView())})
		}},
		{Path: "/v1/search", Cache: v1CacheData, Params: map[string]string{"q": pText}, Handler: func(a *App, w http.ResponseWriter, r *http.Request) {
			q := strings.TrimSpace(r.URL.Query().Get("q"))
			if q == "" {
				v1Error(w, r, http.StatusBadRequest, "bad_request", "query parameter q is required")
				return
			}
			v1JSON(w, r, http.StatusOK, map[string]any{"data": v1Search(a.store().search(q))})
		}},
		list("/v1/matches", "match", matchFilters, func(a *App, r *http.Request) []record {
			return filterMatchRefs(filterMatches(a.store().matchList(), r), r)
		}),
		detail("/v1/matches/{id}", "match", (*recordStore).matchDetail),
		{Path: "/v1/head-to-head", Cache: v1CacheData, Params: map[string]string{"player_a": pID, "player_b": pID},
			Require: []string{"player_a", "player_b"}, Handler: (*App).handleHeadToHead},
		list("/v1/persons", "person", map[string]string{"q": pText, "country": pCountry, "gender": pGender, "handedness": pHandedness},
			func(a *App, r *http.Request) []record { return filterPersons(a.store().personList(), r) }),
		detail("/v1/persons/{id}", "person", (*recordStore).personDetail),
		list("/v1/competitions", "competition", nil, func(a *App, r *http.Request) []record { return a.store().competitionList() }),
		detail("/v1/competitions/{id}", "competition", (*recordStore).competitionDetail),
		list("/v1/seasons", "season", map[string]string{"q": pText, "year": pYear},
			func(a *App, r *http.Request) []record { return filterSeasons(a.store().seasonList(), r) }),
		detail("/v1/seasons/{id}", "season", (*recordStore).seasonDetail),
		list("/v1/events", "event", map[string]string{"q": pText, "discipline": pDiscipline, "season_id": pID, "year": pYear},
			func(a *App, r *http.Request) []record { return filterEvents(a.store().eventList(), r) }),
		detail("/v1/events/{id}", "event", (*recordStore).eventDetail),
		list("/v1/draws", "draw", map[string]string{"q": pText, "discipline": pDiscipline},
			func(a *App, r *http.Request) []record { return filterDraws(a.store().drawList(), r) }),
		detail("/v1/draws/{id}", "draw", (*recordStore).drawDetail),
		list("/v1/venues", "venue", map[string]string{"q": pText},
			func(a *App, r *http.Request) []record { return filterVenues(a.store().venueList(), r) }),
		detail("/v1/venues/{id}", "venue", (*recordStore).venueDetail),
		// Accounts and keys (auth.go, docs/auth.md).
		{Method: http.MethodPost, Path: "/v1/auth/request-code", Login: true, Handler: (*App).handleRequestCode},
		{Method: http.MethodPost, Path: "/v1/auth/verify", Login: true, Handler: (*App).handleVerify},
		{Path: "/v1/me", Auth: true, Handler: (*App).handleMe},
		{Path: "/v1/keys", Auth: true, Handler: (*App).handleListKeys},
		{Method: http.MethodPost, Path: "/v1/keys", Auth: true, Handler: (*App).handleCreateKey},
		{Method: http.MethodDelete, Path: "/v1/keys/{id}", Auth: true, Handler: (*App).handleDeleteKey},
	}
}

// method returns the route's HTTP method, GET when unset.
func (rt v1Route) method() string {
	if rt.Method == "" {
		return http.MethodGet
	}
	return rt.Method
}

// filterMatchRefs applies the v1-only id filters on /v1/matches. Each one
// replaces an array that used to be embedded in the parent's detail record.
func filterMatchRefs(rows []record, r *http.Request) []record {
	q := r.URL.Query()
	pid, cid, sid, eid, did := q.Get("person_id"), q.Get("competition_id"), q.Get("season_id"), q.Get("event_id"), q.Get("draw_id")
	if pid == "" && cid == "" && sid == "" && eid == "" && did == "" {
		return rows
	}
	out := []record{}
	for _, m := range rows {
		if eid != "" && str(m["event_id"]) != eid || did != "" && str(m["draw_id"]) != did {
			continue
		}
		se, _ := m["season"].(record)
		if sid != "" && str(se["season_id"]) != sid {
			continue
		}
		if cid != "" && str(se["competition_id"]) != cid {
			continue
		}
		if pid != "" && !matchHasPerson(m, pid) {
			continue
		}
		out = append(out, m)
	}
	return out
}

func matchHasPerson(m record, id string) bool {
	for _, side := range []string{"side_a", "side_b"} {
		sv, _ := m[side].(record)
		ps, _ := sv["persons"].([]record)
		for _, p := range ps {
			if str(p["person_id"]) == id {
				return true
			}
		}
	}
	return false
}

// v1Handler serves every /v1 path, including the bare /v1. Unknown paths and
// methods get the error envelope instead of the default plain-text responses
// or redirects.
func (a *App) v1Handler() http.Handler {
	mux := http.NewServeMux()
	allow := map[string][]string{}
	for _, rt := range v1Routes() {
		rt := rt
		m := rt.method()
		if m == http.MethodGet {
			allow[rt.Path] = append(allow[rt.Path], "GET", "HEAD")
		} else {
			allow[rt.Path] = append(allow[rt.Path], m)
		}
		mux.HandleFunc(m+" "+rt.Path, func(w http.ResponseWriter, r *http.Request) {
			// The shared server has no global timeouts (video uploads are
			// long), so /v1 bounds its own requests.
			rc := http.NewResponseController(w)
			_ = rc.SetReadDeadline(time.Now().Add(v1RequestTimeout))
			_ = rc.SetWriteDeadline(time.Now().Add(v1RequestTimeout))
			if rt.Cache != "" {
				r = r.WithContext(context.WithValue(r.Context(), v1CacheKey{}, rt.Cache))
			}
			// Every request error that does not need the caller is decided
			// here, before the quota, so it is free and headerless.
			if !v1CheckQuery(w, r, rt) || rt.List && !a.v1CheckPaging(w, r) {
				return
			}
			if rt.Login {
				rt.Handler(a, w, r)
				return
			}
			// Every other route resolves the caller: no Authorization header is
			// anonymous, a bad one is 401 even on public routes, so a client
			// never silently falls back to anonymous limits.
			q, err := a.quota()
			if err != nil {
				v1Internal500(w, r, "quota config", err)
				return
			}
			// Unknown keys are throttled per IP before any database lookup;
			// a key the cache knows to be valid skips the throttle, so a
			// neighbour's bad keys never block a working key.
			var authFail []Rule
			if r.Header.Get("Authorization") != "" && !a.cachedKey(r) {
				authFail = ipRules("auth-fail", clientAddr(r, q.cfg.trustProxy), authFails, v6CoarseFactor, authFailWindow)
				if d := q.lim.Peek(q.now(), authFail...); !d.OK {
					v1RateLimited(w, r, ceilSeconds(d.RetryAfter), "too many requests with invalid API keys from this address; retry later")
					return
				}
			}
			p, err := a.identify(r)
			switch {
			case errors.Is(err, errBadKey):
				q.lim.Record(q.now(), authFail...)
				v1Unauthorized(w, r, "invalid, revoked or suspended API key")
				return
			case err != nil:
				v1Internal500(w, r, "identify", err)
				return
			case rt.Auth && p.anonymous():
				v1Unauthorized(w, r, "this endpoint needs an API key: Authorization: Bearer <key>")
				return
			}
			r = r.WithContext(context.WithValue(r.Context(), principalKey{}, p))
			// Data endpoints spend one unit of the caller's quota; account
			// endpoints (/v1/me, /v1/keys) only report it, so an exhausted
			// quota never locks anyone out of managing their keys.
			if !rt.Free {
				if r = a.applyQuota(w, r, p, !rt.Auth); r == nil {
					return
				}
			}
			rt.Handler(a, w, r)
		})
	}
	// A known path with an unsupported method gets 405 with its own Allow list.
	for path, methods := range allow {
		allowed := strings.Join(methods, ", ")
		mux.HandleFunc(path, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Allow", allowed)
			v1Error(w, r, http.StatusMethodNotAllowed, "method_not_allowed", "supported methods: "+allowed)
		})
	}
	fallback := func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			v1Error(w, r, http.StatusMethodNotAllowed, "method_not_allowed", "only GET and HEAD are supported")
			return
		}
		v1Error(w, r, http.StatusNotFound, "not_found", "no such endpoint: "+r.URL.Path)
	}
	mux.HandleFunc("/v1", fallback)
	mux.HandleFunc("/v1/", fallback)
	return mux
}

var (
	reYear    = regexp.MustCompile(`^[0-9]{4}$`)
	reCountry = regexp.MustCompile(`^[A-Za-z]{3}$`)
)

// v1CheckQuery rejects unknown parameters and invalid filter values, so a
// typo never silently returns an unfiltered or empty list.
func v1CheckQuery(w http.ResponseWriter, r *http.Request, rt v1Route) bool {
	for name, vals := range r.URL.Query() {
		kind, ok := rt.Params[name]
		if rt.List && (name == "limit" || name == "cursor") {
			kind, ok = pText, true // value checked by v1List
		}
		if !ok {
			v1Error(w, r, http.StatusBadRequest, "bad_request", "unknown query parameter: "+name)
			return false
		}
		if len(vals) != 1 {
			v1Error(w, r, http.StatusBadRequest, "bad_request", "query parameter given more than once: "+name)
			return false
		}
		if vals[0] != strings.TrimSpace(vals[0]) {
			v1Error(w, r, http.StatusBadRequest, "bad_request", "invalid "+name+": leading or trailing whitespace")
			return false
		}
		if msg := v1CheckValue(kind, vals[0]); msg != "" {
			v1Error(w, r, http.StatusBadRequest, "bad_request", fmt.Sprintf("invalid %s: %s", name, msg))
			return false
		}
	}
	if rt.Path == "/v1/search" && strings.TrimSpace(r.URL.Query().Get("q")) == "" {
		v1Error(w, r, http.StatusBadRequest, "bad_request", "query parameter q is required")
		return false
	}
	for _, name := range rt.Require {
		if r.URL.Query().Get(name) == "" {
			v1Error(w, r, http.StatusBadRequest, "bad_request", "query parameter "+name+" is required")
			return false
		}
	}
	if rt.Path == "/v1/head-to-head" && r.URL.Query().Get("player_a") == r.URL.Query().Get("player_b") {
		v1Error(w, r, http.StatusBadRequest, "bad_request", "player_a and player_b must differ")
		return false
	}
	return true
}

// v1CheckPaging validates limit and cursor ahead of the quota; v1List
// applies them.
func (a *App) v1CheckPaging(w http.ResponseWriter, r *http.Request) bool {
	q := r.URL.Query()
	if s := q.Get("limit"); s != "" {
		if v, err := strconv.Atoi(s); err != nil || v < 1 || v > v1MaxLimit {
			v1Error(w, r, http.StatusBadRequest, "bad_request", fmt.Sprintf("limit must be an integer between 1 and %d", v1MaxLimit))
			return false
		}
	}
	if c := q.Get("cursor"); c != "" {
		if _, ok := decodeCursor(c, a.store().snapshot(), filterHash(r.URL.Path, q)); !ok {
			v1Error(w, r, http.StatusBadRequest, "bad_request",
				"invalid or expired cursor (cursors are bound to one dataset snapshot and one set of filters)")
			return false
		}
	}
	return true
}

func v1CheckValue(kind, v string) string {
	enum := func(name string, fold func(string) string) string {
		if _, ok := recordEnumLabels[name][fold(v)]; ok {
			return ""
		}
		return "must be one of " + strings.Join(sortedNames(recordEnumLabels[name]), ", ")
	}
	switch kind {
	case pYear:
		if !reYear.MatchString(v) {
			return "must be a 4-digit year"
		}
	case pCountry:
		if !reCountry.MatchString(v) {
			return "must be a 3-letter country code"
		}
	case pDiscipline:
		return enum("discipline", strings.ToUpper)
	case pRound:
		return enum("round", strings.ToUpper)
	case pGender:
		return enum("gender", strings.ToUpper)
	case pHandedness:
		return enum("handedness", strings.ToLower)
	case pID, pText:
		if v == "" {
			return "must not be empty"
		}
	}
	return ""
}

// v1List pages rows with limit + cursor. The cursor binds an offset to the
// loaded snapshot and to the filter parameters, so it cannot be replayed
// against a reloaded dataset or a different query.
func (a *App) v1List(w http.ResponseWriter, r *http.Request, entity string, rows []record) {
	q := r.URL.Query()
	limit := v1DefaultLimit
	if s := q.Get("limit"); s != "" {
		v, err := strconv.Atoi(s)
		if err != nil || v < 1 || v > v1MaxLimit {
			v1Error(w, r, http.StatusBadRequest, "bad_request",
				fmt.Sprintf("limit must be an integer between 1 and %d", v1MaxLimit))
			return
		}
		limit = v
	}
	snap, fhash := a.store().snapshot(), filterHash(r.URL.Path, q)
	offset := 0
	if c := q.Get("cursor"); c != "" {
		v, ok := decodeCursor(c, snap, fhash)
		if !ok {
			v1Error(w, r, http.StatusBadRequest, "bad_request",
				"invalid or expired cursor (cursors are bound to one dataset snapshot and one set of filters)")
			return
		}
		offset = min(v, len(rows))
	}
	end := min(offset+limit, len(rows))
	var next any
	if end < len(rows) {
		next = encodeCursor(snap, fhash, end)
	}
	items := make([]record, 0, end-offset)
	for _, row := range rows[offset:end] {
		items = append(items, v1Project(entity, row))
	}
	v1JSON(w, r, http.StatusOK, map[string]any{"items": items, "next_cursor": next})
}

// snapshot returns a random id minted once per loaded store.
func (s *recordStore) snapshot() string {
	s.snapshotOnce.Do(func() {
		b := make([]byte, 8)
		_, _ = rand.Read(b)
		s.snapshotID = hex.EncodeToString(b)
	})
	return s.snapshotID
}

// filterHash fingerprints the path and every non-paging parameter.
func filterHash(path string, q url.Values) string {
	keys := make([]string, 0, len(q))
	for k := range q {
		if k != "limit" && k != "cursor" {
			keys = append(keys, k)
		}
	}
	sort.Strings(keys)
	h := sha256.New()
	h.Write([]byte(path))
	for _, k := range keys {
		fmt.Fprintf(h, "\x00%s=%s", k, strings.Join(q[k], "\x01"))
	}
	return hex.EncodeToString(h.Sum(nil)[:8])
}

func encodeCursor(snap, fhash string, offset int) string {
	return base64.RawURLEncoding.EncodeToString([]byte(snap + "." + fhash + "." + strconv.Itoa(offset)))
}

func decodeCursor(c, snap, fhash string) (int, bool) {
	raw, err := base64.RawURLEncoding.DecodeString(c)
	if err != nil {
		return 0, false
	}
	parts := strings.Split(string(raw), ".")
	if len(parts) != 3 || parts[0] != snap || parts[1] != fhash {
		return 0, false
	}
	v, err := strconv.Atoi(parts[2])
	if err != nil || v < 0 {
		return 0, false
	}
	return v, true
}

func v1Error(w http.ResponseWriter, r *http.Request, status int, code, msg string) {
	v1JSON(w, r, status, map[string]any{"error": map[string]string{"code": code, "message": msg}})
}

func v1JSON(w http.ResponseWriter, r *http.Request, status int, v any) {
	body, err := json.Marshal(v)
	if err != nil {
		status = http.StatusInternalServerError
		body = []byte(`{"error":{"code":"internal","message":"failed to encode response"}}`)
	}
	v1Write(w, r, status, "application/json; charset=utf-8", body)
}

// v1Write sets the shared v1 headers and gzips the body when the client
// accepts it.
func v1Write(w http.ResponseWriter, r *http.Request, status int, contentType string, body []byte) {
	h := w.Header()
	h.Set("Content-Type", contentType)
	h.Set("OpenBadminton-Version", v1Version)
	h.Add("Vary", "Accept-Encoding")
	policy, _ := r.Context().Value(v1CacheKey{}).(string)
	if status != http.StatusOK || policy == "" || r.Method != http.MethodGet && r.Method != http.MethodHead {
		h.Set("Cache-Control", "no-store")
	} else {
		sum := sha256.Sum256(body)
		// Weak: the gzip and identity representations share the tag.
		etag := `W/"` + hex.EncodeToString(sum[:]) + `"`
		h.Set("Cache-Control", policy)
		h.Set("ETag", etag)
		if etagMatches(strings.Join(r.Header.Values("If-None-Match"), ","), etag) {
			h.Del("Content-Type")
			w.WriteHeader(http.StatusNotModified)
			return
		}
	}
	if !acceptsGzip(r.Header.Get("Accept-Encoding")) {
		w.WriteHeader(status)
		_, _ = w.Write(body)
		return
	}
	h.Set("Content-Encoding", "gzip")
	w.WriteHeader(status)
	gz := gzip.NewWriter(w)
	_, _ = gz.Write(body)
	_ = gz.Close()
}

// v1CacheData is the Cache-Control of cacheable data responses. The body is
// the same for every caller, but RateLimit-* headers, key revocation and
// the quota itself are per caller, so only private caches may store them.
const v1CacheData = "private, max-age=60"

// v1CacheKey carries the route's Cache-Control policy to v1Write.
type v1CacheKey struct{}

// etagMatches applies the weak comparison of If-None-Match (RFC 9110
// 13.1.2): "*" or any listed tag equal to etag, ignoring a W/ prefix.
func etagMatches(header, etag string) bool {
	if header == "" {
		return false
	}
	for _, part := range strings.Split(header, ",") {
		tag := strings.TrimPrefix(strings.TrimSpace(part), "W/")
		if tag == "*" || tag == strings.TrimPrefix(etag, "W/") {
			return true
		}
	}
	return false
}

// acceptsGzip reports whether an Accept-Encoding value allows gzip: an
// explicit gzip entry decides, otherwise "*" does, and q=0 means refused.
func acceptsGzip(header string) bool {
	gzipQ, starQ := -1.0, -1.0
	for _, part := range strings.Split(header, ",") {
		fields := strings.Split(part, ";")
		name := strings.ToLower(strings.TrimSpace(fields[0]))
		q := 1.0
		for _, p := range fields[1:] {
			k, v, _ := strings.Cut(strings.TrimSpace(p), "=")
			if strings.EqualFold(strings.TrimSpace(k), "q") {
				f, err := strconv.ParseFloat(strings.TrimSpace(v), 64)
				if err != nil {
					f = 0
				}
				q = f
			}
		}
		switch name {
		case "gzip", "x-gzip":
			gzipQ = q
		case "*":
			starQ = q
		}
	}
	if gzipQ >= 0 {
		return gzipQ > 0
	}
	return starQ > 0
}
