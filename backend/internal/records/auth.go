package records

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math/big"
	"mime"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Passwordless accounts for the public API (docs/auth.md): an emailed
// one-time code proves the address, verifying it creates the account and
// returns an API key, and the key is sent as "Authorization: Bearer <key>".
// Only an HMAC of each code and a SHA-256 of each key are stored, in schema
// api, which only the ob_api role can use (migration 0040). This is the only
// write path of the record-side process.

const (
	otpDigits        = 6
	otpTTL           = 30 * time.Minute
	otpMaxAttempts   = 5  // wrong guesses per (code, IP bucket) and per (code, IPv6 /48)
	otpMaxTotal      = 10 // wrong guesses per code from all addresses
	otpValidPerEmail = 3  // pending codes kept per address; only the newest is guessed against
	otpCooldown      = 60 * time.Second
	otpPerEmailHr    = 3
	otpPerIPHr       = 10
	verifyFails      = 20 // failed verifications per IP bucket per verifyFailWindow
	verifyFailWindow = 10 * time.Minute
	maxActiveKeys    = 10 // user-named keys; the login slot is extra
	loginKeyName     = "login"
	keyRandomLen     = 32
	keyPrefixLen     = 8
	keyPrefix        = "ob_"
	maxBodyBytes     = 4 << 10
	maxKeyNameLen    = 64
	lastUsedEvery    = 60 * time.Second
)

const base62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"

// principal is the caller behind a request. Anonymous callers have no
// AccountID. A2b keys its rate limits and quotas on this value.
type principal struct {
	AccountID string
	KeyID     string
	Tier      string
}

func (p principal) anonymous() bool { return p.AccountID == "" }

type principalKey struct{}

// principalOf returns the caller resolved by v1Handler.
func principalOf(r *http.Request) principal {
	p, _ := r.Context().Value(principalKey{}).(principal)
	return p
}

// authService owns the auth pool, the configuration and the in-memory
// counters. It is created on first use so a process that never sees an
// account request never opens a second pool.
type authService struct {
	pool  *pgxpool.Pool
	cfg   authConfig
	lim   Limiter
	nowMu sync.Mutex
	nowFn func() time.Time

	mu     sync.Mutex
	mailer Mailer

	keys *keyCache
}

func (a *App) auth() (*authService, error) {
	a.authOnce.Do(func() {
		a.authSvc, a.authErr = newAuthService(a.recordDBURL)
		if a.authErr == nil {
			var lim Limiter
			if lim, a.authErr = a.limiter(); a.authErr == nil {
				a.authSvc.lim = lim
			} else {
				a.authSvc = nil
			}
		}
	})
	return a.authSvc, a.authErr
}

func newAuthService(dbURL string) (*authService, error) {
	c, err := loadAuthConfig()
	if err != nil {
		return nil, err
	}
	warnDev(c)
	cfg, err := pgxpool.ParseConfig(dbURL)
	if err != nil {
		return nil, fmt.Errorf("parse database DSN: %w", err)
	}
	cfg.AfterConnect = func(ctx context.Context, conn *pgx.Conn) error {
		_, err := conn.Exec(ctx, "set role ob_api")
		return err
	}
	cfg.MaxConns = 4
	pool, err := pgxpool.NewWithConfig(context.Background(), cfg)
	if err != nil {
		return nil, fmt.Errorf("connect to database: %w", err)
	}
	return &authService{pool: pool, cfg: c, lim: newMemLimiter(limiterMaxEntries), keys: newKeyCache(keyCacheSize), nowFn: time.Now, mailer: c.mailer}, nil
}

func (s *authService) now() time.Time {
	s.nowMu.Lock()
	defer s.nowMu.Unlock()
	return s.nowFn()
}

func (s *authService) getMailer() Mailer {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.mailer
}

func (s *authService) setMailer(m Mailer) {
	s.mu.Lock()
	s.mailer = m
	s.mu.Unlock()
}

// ── helpers ──────────────────────────────────────────────────────────

// reEmail accepts printable ASCII only, with exactly one "@" and a dot in the
// domain. It does not try to be RFC 5322; the code delivery proves it.
var reEmail = regexp.MustCompile(`^[!-?A-~]+@[!-?A-~]+\.[!-?A-~]+$`)

func normalizeEmail(s string) (string, bool) {
	e := strings.ToLower(strings.TrimSpace(s))
	if len(e) > 254 || !reEmail.MatchString(e) {
		return "", false
	}
	if local, _, _ := strings.Cut(e, "@"); len(local) > 64 {
		return "", false
	}
	return e, true
}

func emailDomain(e string) string {
	_, d, _ := strings.Cut(e, "@")
	return d
}

func randomString(alphabet string, n int) string {
	max := big.NewInt(int64(len(alphabet)))
	b := make([]byte, n)
	for i := range b {
		v, err := rand.Int(rand.Reader, max)
		if err != nil {
			panic("crypto/rand failed: " + err.Error())
		}
		b[i] = alphabet[v.Int64()]
	}
	return string(b)
}

const ulidAlphabet = "0123456789abcdefghjkmnpqrstvwxyz" // Crockford base32, lowercase

// newULID returns a 26-character lowercase ULID, the shape of every public
// id (backend/dataimport/ob/ids.py).
func newULID() string {
	ts := uint64(time.Now().UnixMilli())
	var b [26]byte
	for i := 0; i < 10; i++ {
		b[i] = ulidAlphabet[(ts>>(5*(9-i)))&31]
	}
	var rnd [16]byte
	_, _ = rand.Read(rnd[:])
	for i := 0; i < 16; i++ {
		b[10+i] = ulidAlphabet[rnd[i]&31]
	}
	return string(b[:])
}

var reULID = regexp.MustCompile(`^[0-9a-z]{26}$`)

func (s *authService) codeHash(email, code string) []byte {
	m := hmac.New(sha256.New, s.cfg.secret)
	m.Write([]byte("otp\x00" + email + "\x00" + code))
	return m.Sum(nil)
}

func keyHash(key string) []byte {
	h := sha256.Sum256([]byte(key))
	return h[:]
}

// newAPIKey returns a fresh key and its display prefix (the first eight
// random characters).
func newAPIKey() (key, prefix string) {
	r := randomString(base62, keyRandomLen)
	return keyPrefix + r, r[:keyPrefixLen]
}

var reAPIKey = regexp.MustCompile(`^ob_[0-9A-Za-z]{32}$`)

// readJSON decodes a small JSON object body strictly.
func readJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	if mt, _, err := mime.ParseMediaType(r.Header.Get("Content-Type")); err != nil || mt != "application/json" {
		v1Error(w, r, http.StatusUnsupportedMediaType, "unsupported_media_type", "send the body as Content-Type: application/json")
		return false
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxBodyBytes)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			v1Error(w, r, http.StatusRequestEntityTooLarge, "payload_too_large", fmt.Sprintf("request body exceeds %d bytes", maxBodyBytes))
			return false
		}
		v1Error(w, r, http.StatusBadRequest, "bad_request", "request body must be a JSON object with the documented fields")
		return false
	}
	if _, err := dec.Token(); err != io.EOF {
		v1Error(w, r, http.StatusBadRequest, "bad_request", "request body must contain a single JSON object")
		return false
	}
	return true
}

func v1Internal500(w http.ResponseWriter, r *http.Request, where string, err error) {
	log.Printf("auth: %s: %v", where, err)
	v1Error(w, r, http.StatusInternalServerError, "internal", "internal error")
}

func v1Unauthorized(w http.ResponseWriter, r *http.Request, msg string) {
	w.Header().Set("WWW-Authenticate", `Bearer realm="openbadminton"`)
	v1Error(w, r, http.StatusUnauthorized, "unauthorized", msg)
}

func v1RateLimited(w http.ResponseWriter, r *http.Request, wait int, msg string) {
	w.Header().Set("Retry-After", fmt.Sprint(wait))
	v1Error(w, r, http.StatusTooManyRequests, "rate_limited", msg)
}

// ── authentication ───────────────────────────────────────────────────

var errBadKey = errors.New("invalid API key")

// identify resolves the Authorization header. No header means anonymous;
// a header that is not a valid, active key is errBadKey.
func (a *App) identify(r *http.Request) (principal, error) {
	h := r.Header.Get("Authorization")
	if h == "" {
		return principal{}, nil
	}
	scheme, key, ok := strings.Cut(h, " ")
	key = strings.TrimSpace(key)
	if !ok || !strings.EqualFold(scheme, "Bearer") || !reAPIKey.MatchString(key) {
		return principal{}, errBadKey
	}
	s, err := a.auth()
	if err != nil {
		return principal{}, err
	}
	ctx := r.Context()
	h32 := keyHash(key)
	if p, ok := s.keys.get(h32, s.now()); ok {
		return p, nil
	}
	var p principal
	err = s.pool.QueryRow(ctx, `
		select a.account_id, k.key_id, a.tier
		  from api.api_key k join api.api_account a using (account_id)
		 where k.key_hash = $1 and k.revoked_at is null and a.status = 'active'`, h32).Scan(&p.AccountID, &p.KeyID, &p.Tier)
	if errors.Is(err, pgx.ErrNoRows) {
		return principal{}, errBadKey
	}
	if err != nil {
		return principal{}, err
	}
	// Throttled so a busy key costs at most one write a minute.
	if _, err := s.pool.Exec(ctx, `update api.api_key set last_used_at = now()
		where key_id = $1 and (last_used_at is null or last_used_at < now() - make_interval(secs => $2))`,
		p.KeyID, lastUsedEvery.Seconds()); err != nil {
		log.Printf("auth: touch key: %v", err)
	}
	s.keys.put(h32, p, s.now())
	return p, nil
}

// cachedKey reports whether the request's key is one the cache holds as
// valid, without touching the database.
func (a *App) cachedKey(r *http.Request) bool {
	scheme, key, ok := strings.Cut(r.Header.Get("Authorization"), " ")
	key = strings.TrimSpace(key)
	if !ok || !strings.EqualFold(scheme, "Bearer") || !reAPIKey.MatchString(key) {
		return false
	}
	s, err := a.auth()
	if err != nil {
		return false
	}
	_, hit := s.keys.get(keyHash(key), s.now())
	return hit
}

// ── handlers ─────────────────────────────────────────────────────────

// signupClosed answers 503 signup_closed when OB_SIGNUP=off and reports
// whether it did. A configuration error is left to the handler's own
// a.auth() call.
func (a *App) signupClosed(w http.ResponseWriter, r *http.Request) bool {
	s, err := a.auth()
	if err != nil || !s.cfg.signupOff {
		return false
	}
	v1Error(w, r, http.StatusServiceUnavailable, "signup_closed", "account creation is closed on this instance")
	return true
}

func (a *App) handleRequestCode(w http.ResponseWriter, r *http.Request) {
	if a.signupClosed(w, r) {
		return
	}
	var body struct {
		Email string `json:"email"`
	}
	if !readJSON(w, r, &body) {
		return
	}
	email, ok := normalizeEmail(body.Email)
	if !ok {
		v1Error(w, r, http.StatusBadRequest, "bad_request", "email must be a valid ASCII address of at most 254 characters")
		return
	}
	s, err := a.auth()
	if err != nil {
		v1Internal500(w, r, "init", err)
		return
	}
	if s.cfg.blockedDomains[emailDomain(email)] {
		v1Error(w, r, http.StatusBadRequest, "email_rejected", "disposable email domains are not accepted")
		return
	}
	now := s.now()
	// code-global is a coarse anti-abuse gate on outgoing mail, not a
	// per-client quota. Addresses that already have an account skip it, so a
	// sign-up flood cannot lock existing users out; they keep the per-email
	// and per-IP limits.
	addr := s.clientAddr(r)
	rules := append([]Rule{{Key: "code-email:" + email, N: otpPerEmailHr, Window: time.Hour, Gap: otpCooldown}},
		ipRules("code-ip", addr, otpPerIPHr, v6CodeFactor, time.Hour)...)
	// The per-email and per-IP limits are checked before any database query.
	if d := s.lim.Peek(now, rules...); !d.OK {
		v1RateLimited(w, r, ceilSeconds(d.RetryAfter), "too many code requests; retry later")
		return
	}
	var known bool
	if err := s.pool.QueryRow(r.Context(), `select exists (select 1 from api.api_account where email = $1)`, email).Scan(&known); err != nil {
		v1Internal500(w, r, "lookup account", err)
		return
	}
	if !known {
		rules = append(rules, Rule{Key: "code-global", N: s.cfg.globalCodesHr, Window: time.Hour})
	}
	if d := s.lim.Allow(now, rules...); !d.OK {
		v1RateLimited(w, r, ceilSeconds(d.RetryAfter), "too many code requests; retry later")
		return
	}
	code := randomString("0123456789", otpDigits)
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		v1Internal500(w, r, "begin", err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `delete from api.auth_otp where expires_at < $1`, now); err != nil {
		v1Internal500(w, r, "purge codes", err)
		return
	}
	if _, err := tx.Exec(ctx, `insert into api.auth_otp (email, code_hash, created_at, expires_at) values ($1, $2, $3, $4)`,
		email, s.codeHash(email, code), now, now.Add(otpTTL)); err != nil {
		v1Internal500(w, r, "store code", err)
		return
	}
	// Earlier codes are not consumed (they take over if the newest one
	// expires or runs out of attempts), but only the newest few are kept.
	if _, err := tx.Exec(ctx, `update api.auth_otp set consumed_at = $2
		where otp_id in (select otp_id from api.auth_otp where email = $1 and consumed_at is null
		                 order by created_at desc, otp_id desc offset $3)`, email, now, otpValidPerEmail); err != nil {
		v1Internal500(w, r, "trim codes", err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		v1Internal500(w, r, "commit", err)
		return
	}
	if err := s.getMailer().SendCode(ctx, email, code); err != nil {
		v1Internal500(w, r, "send code", err)
		return
	}
	// The same answer whether or not an account exists for the address.
	v1JSON(w, r, http.StatusAccepted, map[string]any{"status": "sent"})
}

func (a *App) handleVerify(w http.ResponseWriter, r *http.Request) {
	if a.signupClosed(w, r) {
		return
	}
	var body struct {
		Email string `json:"email"`
		Code  string `json:"code"`
	}
	if !readJSON(w, r, &body) {
		return
	}
	s, err := a.auth()
	if err != nil {
		v1Internal500(w, r, "init", err)
		return
	}
	now, addr := s.now(), s.clientAddr(r)
	failRules := ipRules("verify-fail-ip", addr, verifyFails, v6CoarseFactor, verifyFailWindow)
	if d := s.lim.Peek(now, failRules...); !d.OK {
		v1RateLimited(w, r, ceilSeconds(d.RetryAfter), "too many failed verifications from this address; retry later")
		return
	}
	invalid := func() {
		s.lim.Record(now, failRules...)
		v1Error(w, r, http.StatusBadRequest, "invalid_code", "the code is wrong, expired or already used; request a new one")
	}
	email, ok := normalizeEmail(body.Email)
	code := strings.TrimSpace(body.Code)
	if !ok || len(code) != otpDigits || strings.Trim(code, "0123456789") != "" {
		invalid()
		return
	}
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		v1Internal500(w, r, "begin", err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `delete from api.auth_otp where expires_at < $1`, now); err != nil {
		v1Internal500(w, r, "purge codes", err)
		return
	}
	// Row locks serialise concurrent verifies; a second request re-checks
	// consumed_at after the first commits and finds nothing.
	rows, err := tx.Query(ctx, `select otp_id, code_hash from api.auth_otp
		 where email = $1 and consumed_at is null and expires_at > $2 and attempts < $3
		 order by created_at desc, otp_id desc limit $4 for update`, email, now, otpMaxTotal, otpValidPerEmail)
	if err != nil {
		v1Internal500(w, r, "load codes", err)
		return
	}
	want := s.codeHash(email, code)
	// ids are every pending code (a login spends them all). A guess is
	// checked against the newest one only, so pending older codes do not
	// multiply an attacker's odds; the owner always has the newest code in
	// their inbox. Wrong guesses count per (code, IP bucket) and per (code,
	// IPv6 /48), so a stranger needs several networks to burn a code, and
	// otpMaxTotal in the database bounds all addresses together.
	var ids []int64
	var tried, match int64
	for rows.Next() {
		var id int64
		var stored []byte
		if err := rows.Scan(&id, &stored); err != nil {
			rows.Close()
			v1Internal500(w, r, "scan code", err)
			return
		}
		ids = append(ids, id)
		if len(ids) > 1 || !s.lim.Peek(now, otpIPRules(id, addr)...).OK {
			continue
		}
		tried = id
		if subtle.ConstantTimeCompare(stored, want) == 1 {
			match = id
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		v1Internal500(w, r, "load codes", err)
		return
	}
	if match == 0 {
		// The failed attempt must persist even though the request fails.
		if tried != 0 {
			if _, err := tx.Exec(ctx, `update api.auth_otp set attempts = attempts + 1 where otp_id = $1`, tried); err != nil {
				v1Internal500(w, r, "count attempt", err)
				return
			}
			if err := tx.Commit(ctx); err != nil {
				v1Internal500(w, r, "commit", err)
				return
			}
			s.lim.Record(now, otpIPRules(tried, addr)...)
		}
		invalid()
		return
	}
	// One login spends every pending code for the address.
	if _, err := tx.Exec(ctx, `update api.auth_otp set consumed_at = $2 where otp_id = any($1)`, ids, now); err != nil {
		v1Internal500(w, r, "consume code", err)
		return
	}
	var accountID, status string
	err = tx.QueryRow(ctx, `insert into api.api_account (account_id, email, last_login_at) values ($1, $2, now())
		on conflict (email) do update set last_login_at = now()
		returning account_id, status`, newULID(), email).Scan(&accountID, &status)
	if err != nil {
		v1Internal500(w, r, "upsert account", err)
		return
	}
	if status != "active" {
		if err := tx.Commit(ctx); err != nil { // keep the codes consumed
			v1Internal500(w, r, "commit", err)
			return
		}
		v1Unauthorized(w, r, "this account is suspended")
		return
	}
	k, ok := a.insertKey(w, r, tx, accountID, loginKeyName, true)
	if !ok {
		return
	}
	if err := tx.Commit(ctx); err != nil {
		v1Internal500(w, r, "commit", err)
		return
	}
	s.keys.dropAccount(accountID) // the rotated login key stops working at once
	var rotated any
	if k.rotated != "" {
		rotated = k.rotated
	}
	v1JSON(w, r, http.StatusOK, map[string]any{"account_id": accountID, "api_key": k.plain, "key_prefix": k.prefix,
		"key_id": k.id, "rotated_key_id": rotated})
}

type createdKey struct{ id, plain, prefix, rotated string }

// otpIPRules count wrong guesses on one code from one IP bucket and, for
// IPv6, from its /48 (the same budget, so a /48 is one guesser).
func otpIPRules(otpID int64, addr string) []Rule {
	return ipRules(fmt.Sprintf("otp-ip:%d", otpID), addr, otpMaxAttempts, 1, otpTTL)
}

// insertKey creates a key inside tx. User-named keys are capped at
// maxActiveKeys. A login key (login) lives in its own slot outside that
// cap: every login revokes the account's previous login key (returned in
// rotated) and issues a new one, so proving the email always recovers the
// account and never touches a user-named key. The name "login" is reserved
// for these keys (handleCreateKey). It writes the error response itself and
// reports false on failure.
func (a *App) insertKey(w http.ResponseWriter, r *http.Request, tx pgx.Tx, accountID, name string, login bool) (createdKey, bool) {
	ctx := r.Context()
	// Serialise key creation per account so the cap cannot be raced.
	if _, err := tx.Exec(ctx, `select 1 from api.api_account where account_id = $1 for update`, accountID); err != nil {
		v1Internal500(w, r, "lock account", err)
		return createdKey{}, false
	}
	k := createdKey{id: newULID()}
	if login {
		rows, err := tx.Query(ctx, `update api.api_key set revoked_at = now()
			where account_id = $1 and name = $2 and revoked_at is null returning key_id, created_at`, accountID, loginKeyName)
		if err != nil {
			v1Internal500(w, r, "rotate login key", err)
			return createdKey{}, false
		}
		var newest time.Time
		var revoked []string
		for rows.Next() {
			var id string
			var created time.Time
			if err := rows.Scan(&id, &created); err != nil {
				rows.Close()
				v1Internal500(w, r, "rotate login key", err)
				return createdKey{}, false
			}
			revoked = append(revoked, id)
			if k.rotated == "" || created.After(newest) {
				k.rotated, newest = id, created
			}
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			v1Internal500(w, r, "rotate login key", err)
			return createdKey{}, false
		}
		for _, id := range revoked {
			if err := auditRevoke(ctx, tx, id, accountID, accountID, k.id, revokeLoginRotation); err != nil {
				v1Internal500(w, r, "audit login key rotation", err)
				return createdKey{}, false
			}
		}
	} else {
		var n int
		if err := tx.QueryRow(ctx, `select count(*) from api.api_key where account_id = $1 and name <> $2 and revoked_at is null`,
			accountID, loginKeyName).Scan(&n); err != nil {
			v1Internal500(w, r, "count keys", err)
			return createdKey{}, false
		}
		if n >= maxActiveKeys {
			v1Error(w, r, http.StatusConflict, "key_limit",
				fmt.Sprintf("an account can hold at most %d named keys besides its login key; revoke one with DELETE /v1/keys/{id}", maxActiveKeys))
			return createdKey{}, false
		}
	}
	k.plain, k.prefix = newAPIKey()
	if _, err := tx.Exec(ctx, `insert into api.api_key (key_id, account_id, name, prefix, key_hash) values ($1, $2, $3, $4, $5)`,
		k.id, accountID, name, k.prefix, keyHash(k.plain)); err != nil {
		v1Internal500(w, r, "insert key", err)
		return createdKey{}, false
	}
	return k, true
}

func (a *App) handleMe(w http.ResponseWriter, r *http.Request) {
	p := principalOf(r)
	s, _ := a.auth() // identify already initialised it
	var email, tier, status string
	var created time.Time
	var keys int
	err := s.pool.QueryRow(r.Context(), `select email, tier, status, created_at,
		(select count(*) from api.api_key k where k.account_id = a.account_id and k.revoked_at is null and k.name <> $2)
		from api.api_account a where account_id = $1`, p.AccountID, loginKeyName).Scan(&email, &tier, &status, &created, &keys)
	if err != nil {
		v1Internal500(w, r, "load account", err)
		return
	}
	v1JSON(w, r, http.StatusOK, map[string]any{"data": map[string]any{
		"account_id": p.AccountID, "email": email, "tier": tier, "status": status,
		"created_at": created.UTC().Format(time.RFC3339), "active_keys": keys, "max_active_keys": maxActiveKeys,
		"key_id": p.KeyID, "quota": meQuota(r, tier),
	}})
}

func fmtTime(t *time.Time) any {
	if t == nil {
		return nil
	}
	return t.UTC().Format(time.RFC3339)
}

func (a *App) handleListKeys(w http.ResponseWriter, r *http.Request) {
	p := principalOf(r)
	s, _ := a.auth()
	rows, err := s.pool.Query(r.Context(), `select key_id, name, prefix, created_at, last_used_at
		from api.api_key where account_id = $1 and revoked_at is null order by created_at, key_id`, p.AccountID)
	if err != nil {
		v1Internal500(w, r, "list keys", err)
		return
	}
	defer rows.Close()
	items := []map[string]any{}
	for rows.Next() {
		var id, name, prefix string
		var created time.Time
		var used *time.Time
		if err := rows.Scan(&id, &name, &prefix, &created, &used); err != nil {
			v1Internal500(w, r, "scan key", err)
			return
		}
		items = append(items, map[string]any{"key_id": id, "name": name, "key_prefix": prefix,
			"created_at": fmtTime(&created), "last_used_at": fmtTime(used), "current": id == p.KeyID})
	}
	if err := rows.Err(); err != nil {
		v1Internal500(w, r, "list keys", err)
		return
	}
	v1JSON(w, r, http.StatusOK, map[string]any{"items": items, "next_cursor": nil})
}

func (a *App) handleCreateKey(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name string `json:"name"`
	}
	if !readJSON(w, r, &body) {
		return
	}
	name := strings.TrimSpace(body.Name)
	if len([]rune(name)) > maxKeyNameLen || strings.ContainsFunc(name, func(c rune) bool { return c < 0x20 || c == 0x7f }) {
		v1Error(w, r, http.StatusBadRequest, "bad_request", fmt.Sprintf("name must be at most %d printable characters", maxKeyNameLen))
		return
	}
	if strings.EqualFold(name, loginKeyName) {
		v1Error(w, r, http.StatusBadRequest, "bad_request", `the key name "login" is reserved for keys issued by /v1/auth/verify`)
		return
	}
	p := principalOf(r)
	s, _ := a.auth()
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		v1Internal500(w, r, "begin", err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	k, ok := a.insertKey(w, r, tx, p.AccountID, name, false)
	if !ok {
		return
	}
	if err := tx.Commit(ctx); err != nil {
		v1Internal500(w, r, "commit", err)
		return
	}
	v1JSON(w, r, http.StatusCreated, map[string]any{"data": map[string]any{
		"key_id": k.id, "name": name, "key_prefix": k.prefix, "api_key": k.plain,
	}})
}

func (a *App) handleDeleteKey(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !reULID.MatchString(id) {
		v1Error(w, r, http.StatusNotFound, "not_found", "no such key: "+id)
		return
	}
	p := principalOf(r)
	s, _ := a.auth()
	ctx := r.Context()
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		v1Internal500(w, r, "begin", err)
		return
	}
	defer func() { _ = tx.Rollback(ctx) }()
	tag, err := tx.Exec(ctx, `update api.api_key set revoked_at = now()
		where key_id = $1 and account_id = $2 and revoked_at is null`, id, p.AccountID)
	if err != nil {
		v1Internal500(w, r, "revoke key", err)
		return
	}
	if tag.RowsAffected() == 0 {
		v1Error(w, r, http.StatusNotFound, "not_found", "no such key: "+id)
		return
	}
	if err := auditRevoke(ctx, tx, id, p.AccountID, p.AccountID, p.KeyID, revokeByUser); err != nil {
		v1Internal500(w, r, "audit key revocation", err)
		return
	}
	if err := tx.Commit(ctx); err != nil {
		v1Internal500(w, r, "commit", err)
		return
	}
	s.keys.dropKey(id)
	v1NoContent(w)
}

// Reasons recorded in api.key_audit (migration 0044).
const (
	revokeByUser        = "user"           // DELETE /v1/keys/{id}
	revokeLoginRotation = "login_rotation" // a new login replaced the login key
)

// auditRevoke records one key revocation in api.key_audit inside tx, so the
// revocation and its audit row commit or roll back together. actorKeyID is
// the key that made the request (the new login key for a rotation); an empty
// value is stored as null.
func auditRevoke(ctx context.Context, tx pgx.Tx, keyID, accountID, actorAccountID, actorKeyID, reason string) error {
	var actorKey any
	if actorKeyID != "" {
		actorKey = actorKeyID
	}
	_, err := tx.Exec(ctx, `insert into api.key_audit (action, reason, key_id, account_id, actor_account_id, actor_key_id)
		values ('revoke', $1, $2, $3, $4, $5)`, reason, keyID, accountID, actorAccountID, actorKey)
	return err
}

// v1NoContent writes a bodyless 204 with the shared v1 headers.
func v1NoContent(w http.ResponseWriter) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("OpenBadminton-Version", v1Version)
	w.WriteHeader(http.StatusNoContent)
}

// emailTag is a short, non-reversible tag for an address, used in logs so a
// developer can match a code to a request without the address in the log.
func emailTag(email string) string {
	h := sha256.Sum256([]byte(email))
	return hex.EncodeToString(h[:4])
}

// clientAddr is the caller's raw address under this service's proxy setting.
func (s *authService) clientAddr(r *http.Request) string { return clientAddr(r, s.cfg.trustProxy) }

// meQuota reports the caller's data quota as the RateLimit-* headers of the
// same response do: the sliding 24-hour window first, then the per-minute
// window. Both windows slide; neither resets at a calendar boundary.
func meQuota(r *http.Request, tier string) any {
	st, ok := quotaOf(r)
	if !ok || len(st.d.Usage) < 2 {
		return nil
	}
	day, min := st.d.Usage[0], st.d.Usage[1]
	b := st.d.binding()
	return map[string]any{
		"tier":                  tier,
		"limit_24h":             day.Limit,
		"used_24h":              day.Used,
		"remaining_24h":         day.Remaining,
		"reset_24h_seconds":     ceilSeconds(day.Reset),
		"reset_24h_at":          st.at.Add(day.Reset).UTC().Format(time.RFC3339),
		"limit_per_minute":      min.Limit,
		"used_this_minute":      min.Used,
		"remaining_this_minute": min.Remaining,
		"reset_minute_seconds":  ceilSeconds(min.Reset),
		"remaining":             b.Remaining,
		"reset_seconds":         ceilSeconds(b.Reset),
	}
}

// ── key cache ─────────────────────────────────────────────────────────

const (
	keyCacheSize = 10_000
	keyCacheTTL  = 60 * time.Second
)

// keyCache remembers resolved keys for keyCacheTTL so a busy key does not
// cost a database round trip per request. Revocations made by this process
// (DELETE /v1/keys, login rotation) drop entries at once; a suspension or a
// revocation made elsewhere takes effect within keyCacheTTL. Only valid keys
// are cached; invalid ones are throttled per IP instead (v1Handler).
type keyCache struct {
	mu      sync.Mutex
	max     int
	entries map[string]keyCacheEntry
}

type keyCacheEntry struct {
	p       principal
	expires time.Time
}

func newKeyCache(max int) *keyCache {
	return &keyCache{max: max, entries: map[string]keyCacheEntry{}}
}

func (c *keyCache) get(hash []byte, now time.Time) (principal, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	e, ok := c.entries[string(hash)]
	if !ok || !now.Before(e.expires) {
		delete(c.entries, string(hash))
		return principal{}, false
	}
	return e.p, true
}

func (c *keyCache) put(hash []byte, p principal, now time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.entries) >= c.max {
		for k, e := range c.entries {
			if !now.Before(e.expires) {
				delete(c.entries, k)
			}
		}
		for k := range c.entries { // still full: drop arbitrary entries
			if len(c.entries) < c.max {
				break
			}
			delete(c.entries, k)
		}
	}
	c.entries[string(hash)] = keyCacheEntry{p: p, expires: now.Add(keyCacheTTL)}
}

func (c *keyCache) drop(match func(principal) bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for k, e := range c.entries {
		if match(e.p) {
			delete(c.entries, k)
		}
	}
}

func (c *keyCache) dropKey(keyID string) { c.drop(func(p principal) bool { return p.KeyID == keyID }) }
func (c *keyCache) dropAccount(id string) {
	c.drop(func(p principal) bool { return p.AccountID == id })
}

func (c *keyCache) flush() { c.drop(func(principal) bool { return true }) }
