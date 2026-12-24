package records

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"
)

func (a *App) routes() *http.ServeMux {
	mux := http.NewServeMux()
	a.registerLegacy(mux)
	// Stable public contract (docs/api-v1.md).
	v1 := a.v1Handler()
	mux.Handle("/v1", v1)
	mux.Handle("/v1/", v1)
	return mux
}

// registerLegacy adds the legacy /api/* routes, each metered by
// withLegacyQuota (index and health exempt there).
func (a *App) registerLegacy(outer *http.ServeMux) {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api", a.handleAPIIndex)
	mux.HandleFunc("GET /api/{$}", a.handleAPIIndex)
	mux.HandleFunc("GET /llms.txt", a.handleLLMs)
	mux.HandleFunc("GET /api/health", a.handleHealth)
	// Records (canonical 0.9.0)
	mux.HandleFunc("GET /api/model", a.handleModel)
	mux.HandleFunc("GET /api/model/schema", a.handleModelSchema)
	mux.HandleFunc("GET /api/coverage", a.handleCoverage)
	mux.HandleFunc("GET /api/search", a.handleSearch)
	mux.HandleFunc("GET /api/matches", a.handleMatches)
	mux.HandleFunc("GET /api/matches/{id}", a.handleMatch)
	mux.HandleFunc("GET /api/recent-tournaments", a.handleRecentTournaments)
	mux.HandleFunc("GET /api/persons", a.handlePersons)
	mux.HandleFunc("GET /api/persons/facets", a.handlePersonFacets)
	mux.HandleFunc("GET /api/persons/{id}", a.handlePerson)
	mux.HandleFunc("GET /api/competitions", a.handleCompetitions)
	mux.HandleFunc("GET /api/competitions/{id}", a.handleCompetition)
	mux.HandleFunc("GET /api/seasons", a.handleSeasons)
	mux.HandleFunc("GET /api/seasons/{id}", a.handleSeason)
	mux.HandleFunc("GET /api/events", a.handleEvents)
	mux.HandleFunc("GET /api/events/{id}", a.handleEvent)
	mux.HandleFunc("GET /api/venues", a.handleVenues)
	mux.HandleFunc("GET /api/venues/{id}", a.handleVenue)
	mux.HandleFunc("GET /api/draws", a.handleDraws)
	mux.HandleFunc("GET /api/draws/{id}", a.handleDraw)
	// Simulation model (sim 0.1.0)
	mux.HandleFunc("GET /api/overview", a.handleOverview)
	mux.HandleFunc("GET /api/types/{name}", a.handleType)
	mux.HandleFunc("GET /api/schema", a.handleSchema)
	mux.HandleFunc("GET /api/examples", a.handleExamples)
	mux.HandleFunc("GET /api/examples/{name}", a.handleExample)
	h := a.withLegacyQuota(mux)
	outer.Handle("/api", h)
	outer.Handle("/api/", h)
	outer.Handle("/llms.txt", h)
}

// APIHandler is the read-only record chain: routes + CORS headers.
// Static files and /media are dispatched by backend/cmd/openbadminton; "/" is
// deliberately not registered here.
func (a *App) APIHandler() http.Handler {
	return withCORS(a.routes())
}

// handleHealth is a cheap liveness probe. With ?deep=1 it also runs
// SELECT 1 on the database and reports "db"; a failure answers 503.
func (a *App) handleHealth(w http.ResponseWriter, r *http.Request) {
	body := map[string]any{
		"ok":               true,
		"schemaVersion":    a.store().Version, // canonical record model
		"simSchemaVersion": a.meta.Version,
		"types":            len(a.defs),
		"examples":         len(a.exampleList),
		"uptime":           time.Since(startedAt).Round(time.Second).String(),
	}
	status := http.StatusOK
	if r.URL.Query().Get("deep") == "1" {
		// The deep probe touches the database and is unmetered, so only the
		// container healthcheck (TCP peer on loopback) may run it. RemoteAddr,
		// not X-Forwarded-For: a proxied request is never loopback.
		if a, ok := parseClientIP(r.RemoteAddr); !ok || !a.IsLoopback() {
			writeError(w, http.StatusForbidden, "deep health is loopback-only")
			return
		}
		body["db"] = "ok"
		if err := a.pingDB(r.Context()); err != nil {
			log.Printf("health: deep check failed: %v", err)
			body["ok"], body["db"], status = false, "unavailable", http.StatusServiceUnavailable
		}
	}
	writeJSON(w, status, body)
}

// pingDB runs SELECT 1 on the auth pool, which opens the same database.
func (a *App) pingDB(ctx context.Context) error {
	s, err := a.auth()
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	var one int
	return s.pool.QueryRow(ctx, "select 1").Scan(&one)
}

func (a *App) handleOverview(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, a.overview())
}

func (a *App) handleType(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	d := a.findDef(name)
	if d == nil {
		writeError(w, http.StatusNotFound, fmt.Sprintf("no such type: %s", name))
		return
	}
	detail, ok := a.details[d.Name]
	if !ok {
		writeError(w, http.StatusNotFound, fmt.Sprintf("no such type: %s", name))
		return
	}
	writeJSON(w, http.StatusOK, detail)
}

func (a *App) handleSchema(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", legacyDocCache)
	w.Header().Set("Content-Disposition", `inline; filename="sim.schema.json"`)
	_, _ = w.Write(a.rawSchema)
}

func (a *App) handleExamples(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"version":  a.meta.Version,
		"examples": a.exampleList,
	})
}

func (a *App) handleExample(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	var canonical string
	for _, entity := range entityOrder {
		if strings.EqualFold(entity, name) {
			canonical = entity
			break
		}
	}
	if canonical == "" {
		writeError(w, http.StatusNotFound, fmt.Sprintf("no such example: %s", name))
		return
	}
	file, ok := entityExampleFile[canonical]
	if !ok {
		writeError(w, http.StatusNotFound, fmt.Sprintf("no such example: %s", name))
		return
	}
	raw := a.examples[strings.TrimSuffix(file, ".json")]
	if raw == nil {
		writeError(w, http.StatusNotFound, fmt.Sprintf("example file is missing: %s", file))
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`inline; filename="%s"`, file))
	_, _ = w.Write(raw)
}

// legacyDocCache is the Cache-Control of the static legacy docs (model,
// schemas, llms.txt): they change only on redeploy, so repeat fetches by an
// honest client are served from its cache instead of its quota.
const legacyDocCache = "public, max-age=300"

func writeJSON(w http.ResponseWriter, status int, v any) {
	writeJSONCache(w, status, v, "no-cache")
}

func writeJSONCache(w http.ResponseWriter, status int, v any, cache string) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", cache)
	w.WriteHeader(status)
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	_ = enc.Encode(v)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

var startedAt = time.Now()
