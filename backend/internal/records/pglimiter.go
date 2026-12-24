package records

import (
	"context"
	"fmt"
	"log"
	"os"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Rate-limit store selection (docs/reviews/rate-limit-store.md).
//
// OB_RATE_STORE=postgres keeps every counter in api.rate_limit_counter
// (migration 0043), shared by all instances and kept across restarts.
// OB_RATE_STORE=memory keeps them in this process. Unset means postgres,
// except under OB_DEV=1 where it means memory.
const (
	rateStorePostgres = "postgres"
	rateStoreMemory   = "memory"
)

func rateStoreKind() (string, error) {
	switch v := os.Getenv("OB_RATE_STORE"); v {
	case "":
		if os.Getenv("OB_DEV") == "1" {
			return rateStoreMemory, nil
		}
		return rateStorePostgres, nil
	case rateStorePostgres, rateStoreMemory:
		return v, nil
	default:
		return "", fmt.Errorf("OB_RATE_STORE must be postgres or memory, got %q", v)
	}
}

// limiter returns the process-wide rate-limit store, built on first use and
// shared by the data quota and the auth plane.
func (a *App) limiter() (Limiter, error) {
	a.limOnce.Do(func() {
		kind, err := rateStoreKind()
		if err != nil {
			a.limErr = err
			return
		}
		if kind == rateStoreMemory {
			a.lim = newMemLimiter(limiterMaxEntries)
			return
		}
		a.lim, a.limErr = newPGLimiter(a.recordDBURL)
		if a.limErr == nil {
			log.Printf("rate limits: shared PostgreSQL store (api.rate_limit_counter)")
		}
	})
	return a.lim, a.limErr
}

// pgSlots is the number of slots one window is split into. A hit counts
// until its whole slot has left the window, so a window is at most
// 1/pgSlots longer than exact and never shorter.
const pgSlots = 60

const (
	pgLimiterTimeout = 250 * time.Millisecond
	pgCleanupEvery   = 10 * time.Minute
	pgCleanupBatch   = 10_000
)

// pgLimiter is the shared store. Each call is one statement
// (api.rate_limit_hit). When the database fails it falls back to a
// per-process memory limiter for that call: fail open, bounded by the
// in-memory limits (docs/reviews/rate-limit-store.md).
type pgLimiter struct {
	pool     *pgxpool.Pool
	fallback *memLimiter
	timeout  time.Duration

	mu          sync.Mutex
	lastCleanup time.Time
	lastErrLog  time.Time
	cleaning    bool
}

func newPGLimiter(dbURL string) (*pgLimiter, error) {
	cfg, err := pgxpool.ParseConfig(dbURL)
	if err != nil {
		return nil, fmt.Errorf("parse database DSN: %w", err)
	}
	cfg.AfterConnect = func(ctx context.Context, conn *pgx.Conn) error {
		_, err := conn.Exec(ctx, "set role ob_api")
		return err
	}
	cfg.MaxConns = 8
	pool, err := pgxpool.NewWithConfig(context.Background(), cfg)
	if err != nil {
		return nil, fmt.Errorf("connect to database: %w", err)
	}
	return newPGLimiterPool(pool), nil
}

func newPGLimiterPool(pool *pgxpool.Pool) *pgLimiter {
	return &pgLimiter{pool: pool, fallback: newMemLimiter(limiterMaxEntries), timeout: pgLimiterTimeout}
}

// slotOf returns the slot width of a window.
func slotOf(window time.Duration) time.Duration {
	return max(window/pgSlots, time.Second)
}

// pgRow is the stored state of one rule before the call.
type pgRow struct {
	starts []time.Time
	hits   []int32
	last   *time.Time
}

// pgUsage computes the usage of r from its stored slots, the same way the
// memory limiter does from its hit log: a slot's hits leave the window at
// slot start + slot + window.
func pgUsage(r Rule, row pgRow, now time.Time) (Usage, time.Duration) {
	slot := slotOf(r.Window)
	u := Usage{Limit: r.N, Window: r.Window, Reset: r.Window}
	var wait time.Duration
	for _, h := range row.hits {
		u.Used += int(h)
	}
	if u.Used > 0 {
		u.Reset = row.starts[0].Add(slot + r.Window).Sub(now)
		if u.Used >= r.N {
			// The slot whose expiry frees room for one more hit.
			need, acc := u.Used-r.N+1, 0
			for i, h := range row.hits {
				if acc += int(h); acc >= need {
					wait = row.starts[i].Add(slot + r.Window).Sub(now)
					break
				}
			}
		}
	}
	if row.last != nil && r.Gap > 0 && now.Sub(*row.last) < r.Gap {
		wait = max(wait, r.Gap-now.Sub(*row.last))
	}
	u.Remaining = max(r.N-u.Used, 0)
	return u, wait
}

func (l *pgLimiter) call(now time.Time, mode string, rules []Rule) (Decision, bool, error) {
	// PostgreSQL keeps microseconds; truncate so both sides see one instant.
	now = now.Truncate(time.Microsecond)
	n := len(rules)
	if n == 0 {
		return Decision{OK: true, Usage: []Usage{}}, mode != "peek", nil
	}
	buckets := make([]string, n)
	starts := make([]time.Time, n)
	expires := make([]time.Time, n)
	limits := make([]int32, n)
	gaps := make([]int64, n)
	for i, r := range rules {
		slot := slotOf(r.Window)
		buckets[i] = r.id()
		starts[i] = now.Truncate(slot)
		expires[i] = starts[i].Add(slot + r.Window)
		limits[i] = int32(r.N)
		gaps[i] = r.Gap.Microseconds()
	}
	ctx, cancel := context.WithTimeout(context.Background(), l.timeout)
	defer cancel()
	rows, err := l.pool.Query(ctx, `select idx, starts, hits, last_hit, recorded
		from api.rate_limit_hit($1, $2, $3, $4, $5, $6, $7)`,
		buckets, starts, expires, limits, gaps, now, mode)
	if err != nil {
		return Decision{}, false, err
	}
	state := make([]pgRow, n)
	recorded := false
	for rows.Next() {
		var idx int32
		var row pgRow
		var rec bool
		if err := rows.Scan(&idx, &row.starts, &row.hits, &row.last, &rec); err != nil {
			rows.Close()
			return Decision{}, false, err
		}
		switch {
		case idx == 0:
			recorded = rec
		case int(idx) <= n:
			state[idx-1] = row
		}
	}
	if err := rows.Err(); err != nil {
		return Decision{}, false, err
	}
	d := Decision{OK: true, Usage: make([]Usage, n)}
	for i, r := range rules {
		u, wait := pgUsage(r, state[i], now)
		u.Wait = wait
		d.Usage[i] = u
		if wait > 0 {
			d.OK = false
			d.RetryAfter = max(d.RetryAfter, wait)
		}
	}
	if mode == "allow" && d.OK != recorded {
		// The database decides; the computed usage only explains it.
		d.OK = recorded
	}
	if recorded && mode == "allow" {
		for i, r := range rules {
			u := &d.Usage[i]
			if u.Used == 0 {
				u.Reset = r.Window
			}
			u.Used++
			u.Remaining = max(r.N-u.Used, 0)
		}
	}
	return d, recorded, nil
}

func (l *pgLimiter) failed(op string, err error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if time.Since(l.lastErrLog) >= time.Minute {
		l.lastErrLog = time.Now()
		log.Printf("rate limits: %s: shared store unavailable, using per-process limits: %v", op, err)
	}
}

func (l *pgLimiter) maybeCleanup() {
	l.mu.Lock()
	if l.cleaning || time.Since(l.lastCleanup) < pgCleanupEvery {
		l.mu.Unlock()
		return
	}
	l.cleaning, l.lastCleanup = true, time.Now()
	l.mu.Unlock()
	go func() {
		defer func() { l.mu.Lock(); l.cleaning = false; l.mu.Unlock() }()
		if _, err := l.cleanup(context.Background()); err != nil {
			log.Printf("rate limits: cleanup: %v", err)
		}
	}()
}

// cleanup deletes expired slots in bounded batches through the expiry index.
func (l *pgLimiter) cleanup(ctx context.Context) (int64, error) {
	var total int64
	for {
		tag, err := l.pool.Exec(ctx, `delete from api.rate_limit_counter where ctid in (
			select ctid from api.rate_limit_counter where expires_at <= now() limit $1)`, pgCleanupBatch)
		if err != nil {
			return total, err
		}
		total += tag.RowsAffected()
		if tag.RowsAffected() < pgCleanupBatch {
			return total, nil
		}
	}
}

func (l *pgLimiter) Allow(now time.Time, rules ...Rule) Decision {
	l.maybeCleanup()
	d, _, err := l.call(now, "allow", rules)
	if err != nil {
		l.failed("allow", err)
		return l.fallback.Allow(now, rules...)
	}
	return d
}

func (l *pgLimiter) Peek(now time.Time, rules ...Rule) Decision {
	d, _, err := l.call(now, "peek", rules)
	if err != nil {
		l.failed("peek", err)
		return l.fallback.Peek(now, rules...)
	}
	return d
}

func (l *pgLimiter) Record(now time.Time, rules ...Rule) {
	if _, _, err := l.call(now, "record", rules); err != nil {
		l.failed("record", err)
		l.fallback.Record(now, rules...)
	}
}
