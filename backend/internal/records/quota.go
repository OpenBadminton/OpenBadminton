package records

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

// Data quotas for /v1 (docs/api-v1.md, "Rate limits"). Anonymous callers
// are limited per IP bucket, keyed callers per account (all keys share). The paid tier is
// reserved: it is accepted in the database but limited like free for now.

const (
	tierAnonymous = "anonymous"
	tierFree      = "free"
	tierPaid      = "paid"

	authFails      = 20 // requests with an invalid API key per IP bucket per authFailWindow
	authFailWindow = 10 * time.Minute
)

type quotaConfig struct {
	anonPerHour int
	freePerDay  int
	freePerMin  int
	// legacyPerHour meters the legacy /api/* data routes per IP bucket,
	// separately from /v1. 0 (only reachable in tests) leaves them unmetered.
	legacyPerHour int
	legacyPerMin  int // burst cap, so the hourly budget cannot go in seconds
	trustProxy    bool
}

func loadQuotaConfig() (quotaConfig, error) {
	c := quotaConfig{anonPerHour: 60, freePerDay: 10_000, freePerMin: 60, legacyPerHour: 300, legacyPerMin: 60, trustProxy: os.Getenv("OB_TRUST_PROXY") == "1"}
	for _, v := range []struct {
		name string
		dst  *int
	}{
		{"OB_RATE_ANON_PER_HOUR", &c.anonPerHour},
		{"OB_RATE_FREE_PER_DAY", &c.freePerDay},
		{"OB_RATE_FREE_PER_MIN", &c.freePerMin},
		{"OB_RATE_LEGACY_PER_HOUR", &c.legacyPerHour},
		{"OB_RATE_LEGACY_PER_MIN", &c.legacyPerMin},
	} {
		if s := os.Getenv(v.name); s != "" {
			n, err := strconv.Atoi(s)
			if err != nil || n < 1 {
				return c, fmt.Errorf("%s must be a positive integer, got %q", v.name, s)
			}
			*v.dst = n
		}
	}
	return c, nil
}

type quotaService struct {
	cfg quotaConfig
	lim Limiter
	now func() time.Time
}

func newQuotaService(c quotaConfig) *quotaService {
	return &quotaService{cfg: c, lim: newMemLimiter(limiterMaxEntries), now: time.Now}
}

// quota returns the data quota service, built from the environment on
// first use. With the shared store (OB_RATE_STORE) it uses the limiter's
// own pool; it never opens the auth pool.
func (a *App) quota() (*quotaService, error) {
	a.quotaMu.Lock()
	defer a.quotaMu.Unlock()
	if a.quotaSvc == nil {
		c, err := loadQuotaConfig()
		if err != nil {
			return nil, err
		}
		lim, err := a.limiter()
		if err != nil {
			return nil, err
		}
		q := newQuotaService(c)
		q.lim = lim
		a.quotaSvc = q
	}
	return a.quotaSvc, nil
}

// rules returns the quota rules of a caller. For keyed callers the daily
// rule comes first; /v1/me relies on that order.
func (q *quotaService) rules(r *http.Request, p principal) []Rule {
	if p.anonymous() {
		return ipRules(tierAnonymous, clientAddr(r, q.cfg.trustProxy), q.cfg.anonPerHour, v6CoarseFactor, time.Hour)
	}
	// Per account, not per key: extra keys never multiply the quota. paid
	// is reserved and currently limited like free.
	subject := tierFree + ":" + p.AccountID
	return []Rule{
		{Key: subject, N: q.cfg.freePerDay, Window: 24 * time.Hour},
		{Key: subject, N: q.cfg.freePerMin, Window: time.Minute},
	}
}

type quotaKey struct{}

type quotaState struct {
	at time.Time
	d  Decision
}

func quotaOf(r *http.Request) (quotaState, bool) {
	s, ok := r.Context().Value(quotaKey{}).(quotaState)
	return s, ok
}

// binding is the usage the headers report. On a refusal it is the rule that
// blocked (the longest wait; on a tie the later rule, so the coarse /48
// backstop wins over its /64). Otherwise it is the least remaining, and on
// a tie the one that resets last.
func (d Decision) binding() Usage {
	var b Usage
	for i, u := range d.Usage {
		switch {
		case i == 0:
			b = u
		case !d.OK:
			if u.Wait >= b.Wait && u.Wait > 0 {
				b = u
			}
		case u.Remaining < b.Remaining || u.Remaining == b.Remaining && u.Reset > b.Reset:
			b = u
		}
	}
	return b
}

func setRateHeaders(w http.ResponseWriter, d Decision) {
	if len(d.Usage) == 0 {
		return
	}
	b := d.binding()
	h := w.Header()
	h.Set("RateLimit-Limit", strconv.Itoa(b.Limit))
	h.Set("RateLimit-Remaining", strconv.Itoa(b.Remaining))
	h.Set("RateLimit-Reset", strconv.Itoa(ceilSeconds(b.Reset)))
	policy := make([]string, len(d.Usage))
	for i, u := range d.Usage {
		policy[i] = fmt.Sprintf("%d;w=%d", u.Limit, int(u.Window.Seconds()))
	}
	h.Set("RateLimit-Policy", strings.Join(policy, ", "))
}

// applyQuota charges (or, for account endpoints, only reads) the caller's
// quota and sets the RateLimit-* headers. It writes the 429 itself and
// returns the request carrying the quota state, or nil when it answered.
func (a *App) applyQuota(w http.ResponseWriter, r *http.Request, p principal, charge bool) *http.Request {
	q, err := a.quota()
	if err != nil {
		v1Internal500(w, r, "quota config", err)
		return nil
	}
	now, rules := q.now(), q.rules(r, p)
	var d Decision
	if charge {
		d = q.lim.Allow(now, rules...)
	} else {
		d = q.lim.Peek(now, rules...)
		d.OK = true // reading the quota is never refused
	}
	setRateHeaders(w, d)
	if !d.OK {
		msg := "anonymous quota exhausted for this address; send an API key for a higher quota (docs/auth.md)"
		if !p.anonymous() {
			msg = "quota exhausted for this account (shared by all its keys); retry after the Retry-After delay"
		}
		v1RateLimited(w, r, ceilSeconds(d.RetryAfter), msg)
		return nil
	}
	return r.WithContext(context.WithValue(r.Context(), quotaKey{}, quotaState{at: now, d: d}))
}

// tierLegacy is the rule prefix of the legacy /api/* budget; a distinct
// prefix keeps it from consuming the /v1 anonymous quota.
const tierLegacy = "legacy"

// legacyExempt lists the tiny index and liveness responses of the legacy
// mux that stay unmetered. Data lists and records are always metered.
var legacyExempt = map[string]bool{
	"/api":        true,
	"/api/":       true,
	"/api/health": true, // ?deep=1 is loopback-only (handleHealth)
}

// withLegacyQuota meters the legacy /api/* routes per client IP bucket
// under OB_RATE_LEGACY_PER_HOUR. Legacy is best-effort: no RateLimit-*
// headers, only 429 rate_limited with Retry-After on exhaustion.
func (a *App) withLegacyQuota(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if (!strings.HasPrefix(r.URL.Path, "/api/") && r.URL.Path != "/llms.txt") || legacyExempt[r.URL.Path] || r.Method == http.MethodOptions {
			next.ServeHTTP(w, r)
			return
		}
		q, err := a.quota()
		if err != nil {
			log.Printf("legacy quota config: %v", err)
			writeError(w, http.StatusInternalServerError, "internal error")
			return
		}
		if q.cfg.legacyPerHour > 0 {
			addr := clientAddr(r, q.cfg.trustProxy)
			rules := ipRules(tierLegacy, addr, q.cfg.legacyPerHour, v6CoarseFactor, time.Hour)
			if q.cfg.legacyPerMin > 0 {
				rules = append(rules, ipRules(tierLegacy, addr, q.cfg.legacyPerMin, v6CoarseFactor, time.Minute)...)
			}
			if d := q.lim.Allow(q.now(), rules...); !d.OK {
				w.Header().Set("Retry-After", strconv.Itoa(ceilSeconds(d.RetryAfter)))
				writeJSON(w, http.StatusTooManyRequests, map[string]string{
					"error":   "rate_limited",
					"message": "legacy /api quota exhausted for this address; use /v1 (docs/api-v1.md)",
				})
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}
