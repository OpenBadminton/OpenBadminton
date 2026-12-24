package records

import (
	"container/heap"
	"math"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"time"
)

// Rule is one sliding-window limit: at most N hits per Window for Key, and
// optionally at least Gap between consecutive hits. Key is "tier:subject"
// (for example "anon:198.51.100.4" or "free:<account id>"); the limiter stores
// it as "tier:subject:window", so one subject can carry several windows.
type Rule struct {
	Key    string
	N      int
	Window time.Duration
	Gap    time.Duration
}

func (r Rule) id() string { return r.Key + ":" + r.Window.String() }

// Usage is the state of one rule at a point in time.
type Usage struct {
	Limit, Used, Remaining int
	Window                 time.Duration
	// Reset is the time until the oldest counted hit leaves the window,
	// that is until Remaining next grows; Window when nothing is counted.
	Reset time.Duration
	// Wait is how long this rule alone would refuse a hit (0 when it allows).
	Wait time.Duration
}

// Decision is the outcome of a limiter call. Usage is per rule, in the
// order the rules were given, and reflects the hit when one was recorded.
type Decision struct {
	OK         bool
	RetryAfter time.Duration
	Usage      []Usage
}

// Limiter is the rate-limit store. The in-memory implementation below is
// per process; A4 can swap in a shared store behind the same interface.
type Limiter interface {
	// Allow checks every rule and records one hit on each when all pass.
	Allow(now time.Time, rules ...Rule) Decision
	// Peek reports what Allow would decide, without recording anything.
	Peek(now time.Time, rules ...Rule) Decision
	// Record adds one hit to every rule unconditionally (failure counters).
	Record(now time.Time, rules ...Rule)
}

// memLimiter keeps a log of hit times per rule id. Entries expire with
// their own window; the table holds at most maxEntries, and a new entry on a
// full table evicts the entry that would expire soonest (last hit + window).
// A flood of fresh short-window subjects therefore mostly evicts itself, and
// an exhausted long-window counter (a refused key, a blocked address) is
// the last thing to go; no request is ever refused for lack of room.
type memLimiter struct {
	mu         sync.Mutex
	entries    map[string]*memEntry
	byExpiry   expiryHeap
	maxEntries int
	lastSweep  time.Time
}

type memEntry struct {
	id     string
	window time.Duration
	hits   []int64 // unix nanoseconds, oldest first
	expiry int64   // last hit + window, unix nanoseconds
	index  int     // position in byExpiry
}

// expiryHeap is a min-heap of entries by expiry.
type expiryHeap []*memEntry

func (h expiryHeap) Len() int           { return len(h) }
func (h expiryHeap) Less(i, j int) bool { return h[i].expiry < h[j].expiry }
func (h expiryHeap) Swap(i, j int)      { h[i], h[j] = h[j], h[i]; h[i].index = i; h[j].index = j }
func (h *expiryHeap) Push(x any)        { e := x.(*memEntry); e.index = len(*h); *h = append(*h, e) }
func (h *expiryHeap) Pop() any {
	old := *h
	e := old[len(old)-1]
	*h = old[:len(old)-1]
	return e
}

const limiterMaxEntries = 100_000

func newMemLimiter(maxEntries int) *memLimiter {
	return &memLimiter{entries: map[string]*memEntry{}, maxEntries: maxEntries}
}

func (l *memLimiter) size() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return len(l.entries)
}

// forget drops every entry whose id starts with prefix (tests only).
func (l *memLimiter) forget(prefix string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	for id, e := range l.entries {
		if strings.HasPrefix(id, prefix) {
			l.removeLocked(e)
		}
	}
}

func (l *memLimiter) removeLocked(e *memEntry) {
	heap.Remove(&l.byExpiry, e.index)
	delete(l.entries, e.id)
}

// prunedLocked returns the live entry for id with hits older than its
// window dropped, or nil (removing an emptied entry).
func (l *memLimiter) prunedLocked(id string, now time.Time) *memEntry {
	e := l.entries[id]
	if e == nil {
		return nil
	}
	cut := now.Add(-e.window).UnixNano()
	i := 0
	for i < len(e.hits) && e.hits[i] <= cut {
		i++
	}
	e.hits = e.hits[i:]
	if len(e.hits) == 0 {
		l.removeLocked(e)
		return nil
	}
	return e
}

func (l *memLimiter) sweepLocked(now time.Time) {
	if now.Sub(l.lastSweep) < time.Minute {
		return
	}
	l.lastSweep = now
	for id := range l.entries {
		l.prunedLocked(id, now)
	}
}

func (l *memLimiter) usageLocked(r Rule, now time.Time) (Usage, time.Duration) {
	u := Usage{Limit: r.N, Window: r.Window, Reset: r.Window}
	var wait time.Duration
	if e := l.prunedLocked(r.id(), now); e != nil {
		u.Used = len(e.hits)
		u.Reset = time.Unix(0, e.hits[0]).Add(r.Window).Sub(now)
		if u.Used >= r.N {
			// The hit that must expire before one more fits.
			wait = time.Unix(0, e.hits[u.Used-r.N]).Add(r.Window).Sub(now)
		}
		if last := time.Unix(0, e.hits[u.Used-1]); r.Gap > 0 && now.Sub(last) < r.Gap {
			wait = max(wait, r.Gap-now.Sub(last))
		}
	}
	u.Remaining = max(r.N-u.Used, 0)
	return u, wait
}

func (l *memLimiter) decideLocked(now time.Time, rules []Rule) Decision {
	d := Decision{OK: true, Usage: make([]Usage, len(rules))}
	for i, r := range rules {
		u, wait := l.usageLocked(r, now)
		u.Wait = wait
		d.Usage[i] = u
		if wait > 0 {
			d.OK = false
			d.RetryAfter = max(d.RetryAfter, wait)
		}
	}
	return d
}

func (l *memLimiter) hitLocked(r Rule, now time.Time) {
	id := r.id()
	e := l.entries[id]
	if e == nil {
		for len(l.entries) >= l.maxEntries && len(l.byExpiry) > 0 {
			l.removeLocked(l.byExpiry[0])
		}
		e = &memEntry{id: id, window: r.Window}
		e.hits = append(e.hits, now.UnixNano())
		e.expiry = now.Add(r.Window).UnixNano()
		l.entries[id] = e
		heap.Push(&l.byExpiry, e)
		return
	}
	e.hits = append(e.hits, now.UnixNano())
	e.expiry = now.Add(e.window).UnixNano()
	heap.Fix(&l.byExpiry, e.index)
}

func (l *memLimiter) Allow(now time.Time, rules ...Rule) Decision {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.sweepLocked(now)
	d := l.decideLocked(now, rules)
	if !d.OK {
		return d
	}
	for i, r := range rules {
		l.hitLocked(r, now)
		u := &d.Usage[i]
		if u.Used == 0 {
			u.Reset = r.Window
		}
		u.Used++
		u.Remaining = max(r.N-u.Used, 0)
	}
	return d
}

func (l *memLimiter) Peek(now time.Time, rules ...Rule) Decision {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.sweepLocked(now)
	return l.decideLocked(now, rules)
}

func (l *memLimiter) Record(now time.Time, rules ...Rule) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.sweepLocked(now)
	for _, r := range rules {
		l.prunedLocked(r.id(), now)
		l.hitLocked(r, now)
	}
}

// ceilSeconds rounds a duration up to whole seconds, at least 1 when d > 0.
func ceilSeconds(d time.Duration) int {
	if d <= 0 {
		return 0
	}
	return int(math.Ceil(d.Seconds()))
}

// ── client address buckets ────────────────────────────────────────────

// v6CoarseFactor sizes the IPv6 /48 backstop of the data quota and failed
// verifications: one /48 may use this many /64 quotas before it is limited
// as a whole. Code requests use the smaller v6CodeFactor, so a handful of
// /48s cannot drain the server-wide code cap.
const (
	v6CoarseFactor = 16
	v6CodeFactor   = 3
)

// invalidIPBucket is the shared bucket for peer addresses that do not
// parse: failing closed means they share one small quota instead of each
// raw string getting its own.
const invalidIPBucket = "invalid"

// clientAddr is the caller's address as seen by the limiter: the TCP peer,
// or with trustProxy the rightmost X-Forwarded-For entry (the address our
// own proxy saw).
func clientAddr(r *http.Request, trustProxy bool) string {
	if trustProxy {
		if xff := r.Header.Values("X-Forwarded-For"); len(xff) > 0 {
			parts := strings.Split(xff[len(xff)-1], ",")
			if v := strings.TrimSpace(parts[len(parts)-1]); v != "" {
				return v
			}
		}
	}
	return r.RemoteAddr
}

// parseClientIP accepts "ip", "ip:port", "[ip]:port" and "[ip]", with or
// without an IPv6 zone, and returns the unmapped, zone-free address.
func parseClientIP(s string) (netip.Addr, bool) {
	s = strings.TrimSpace(s)
	var a netip.Addr
	if ap, err := netip.ParseAddrPort(s); err == nil {
		a = ap.Addr()
	} else if v, err := netip.ParseAddr(strings.TrimSuffix(strings.TrimPrefix(s, "["), "]")); err == nil {
		a = v
	} else {
		return netip.Addr{}, false
	}
	return a.WithZone("").Unmap(), true
}

// ipBuckets returns the fine bucket of an address (IPv4 exact, IPv6 /64,
// the smallest block an end site is normally given) and, for IPv6, the
// coarse /48 backstop bucket ("" for IPv4).
func ipBuckets(s string) (fine, coarse string) {
	a, ok := parseClientIP(s)
	if !ok {
		return invalidIPBucket, ""
	}
	if a.Is4() {
		return a.String(), ""
	}
	p64, _ := a.Prefix(64)
	p48, _ := a.Prefix(48)
	return p64.String(), p48.String()
}

func ipBucket(s string) string {
	fine, _ := ipBuckets(s)
	return fine
}

// ipRules applies n per window to the fine bucket of addr and, for IPv6,
// n*factor to its /48.
func ipRules(prefix, addr string, n, factor int, window time.Duration) []Rule {
	fine, coarse := ipBuckets(addr)
	rules := []Rule{{Key: prefix + ":" + fine, N: n, Window: window}}
	if coarse != "" {
		rules = append(rules, Rule{Key: prefix + "48:" + coarse, N: n * factor, Window: window})
	}
	return rules
}
