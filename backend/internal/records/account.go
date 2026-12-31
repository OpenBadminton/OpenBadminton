package records

// First-party sessions never issue API keys or touch the records snapshot,
// database, or public API's OTP store. Only an operator can supply a player link.
import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"net/mail"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	accountCodeTTL    = 5 * time.Minute
	accountSessionTTL = 7 * 24 * time.Hour
)

type accountIdentity struct {
	ID       string `json:"id"`
	Email    string `json:"email"`
	PlayerID string `json:"playerId,omitempty"`
}

type accountChallenge struct {
	digest    []byte
	expires   time.Time
	remaining int
}

type accountService struct {
	origin, host, cookieName  string
	secure, trustProxy        bool
	secret                    []byte
	links                     map[string]string
	deliver                   func(context.Context, string, string) (map[string]string, error)
	now                       func() time.Time
	lim                       Limiter
	cooldown                  time.Duration
	perEmail, perIP, verifies int

	mu          sync.Mutex
	codes       map[string]accountChallenge
	sessions    *webSessions
	annotations *annotationStore
	nextSweep   time.Time
}

func newAccountService() *accountService {
	return &accountService{
		cookieName: "__Host-ob_account", secure: true,
		cooldown: otpCooldown, perEmail: otpPerEmailHr, perIP: otpPerIPHr, verifies: verifyFails,
		now: time.Now, lim: newMemLimiter(limiterMaxEntries),
		codes: make(map[string]accountChallenge),
		links: make(map[string]string),
	}
}

// NewAccountHandler is opt-in even if email is already enabled for /v1.
func NewAccountHandler(addr string) (http.Handler, error) {
	s := newAccountService()
	mode := os.Getenv("OB_ACCOUNT_MODE")
	if mode == "" || mode == "off" {
		return s, nil
	}
	s.secret = []byte(os.Getenv("OB_ACCOUNT_SECRET"))
	if len(s.secret) > 0 && len(s.secret) < 32 {
		return nil, errors.New("OB_ACCOUNT_SECRET must be at least 32 bytes")
	}
	if raw := os.Getenv("OB_ACCOUNT_PLAYER_LINKS"); raw != "" {
		var links map[string]string
		if json.Unmarshal([]byte(raw), &links) != nil || links == nil {
			return nil, errors.New("invalid OB_ACCOUNT_PLAYER_LINKS object")
		}
		seen := map[string]bool{}
		for key, id := range links {
			email, ok := accountEmail(key)
			if !ok || !playerLinkID.MatchString(id) || seen[id] || s.links[email] != "" {
				return nil, errors.New("invalid or duplicate account player link")
			}
			s.links[email], seen[id] = id, true
		}
	}
	switch mode {
	case "local":
		return localAccountHandler(s, addr)
	case "ses", "smtp":
		if os.Getenv("OB_DEV") == "1" || len(s.secret) < 32 || os.Getenv("OB_MAILER") != mode {
			return nil, errors.New("accounts require OB_ACCOUNT_SECRET, matching OB_MAILER and development mode off")
		}
		s.origin = os.Getenv("OB_ACCOUNT_ORIGIN")
		u, err := url.Parse(s.origin)
		if err != nil || u.Hostname() == "" || s.origin != "https://"+u.Host {
			return nil, errors.New("OB_ACCOUNT_ORIGIN must be an HTTPS origin without trailing slash")
		}
		s.host, s.trustProxy = u.Host, os.Getenv("OB_TRUST_PROXY") == "1"
		m, err := mailerFromEnv()
		if err != nil {
			return nil, errors.New("invalid account mailer configuration")
		}
		switch sender := m.(type) {
		case sesMailer:
			if !strings.HasPrefix(sender.endpoint, "https://") {
				return nil, errors.New("account SES endpoint requires HTTPS")
			}
			sender.codeTTL = accountCodeTTL
			m = sender
		case smtpMailer:
			if sender.tls == smtpTLSNone {
				return nil, errors.New("account SMTP requires TLS")
			}
			sender.codeTTL = accountCodeTTL
			m = sender
		default:
			return nil, errors.New("invalid account delivery provider")
		}
		s.deliver = func(ctx context.Context, email, code string) (map[string]string, error) {
			return map[string]string{}, m.SendCode(ctx, email, code)
		}
		s.sessions, err = s.openWebSessions(os.Getenv("OB_ACCOUNT_SESSION_DB"), false)
		if err != nil {
			return nil, errors.New("cannot open or verify OB_ACCOUNT_SESSION_DB")
		}
		s.annotations, err = OpenAnnotationStoreFromEnv()
		if err != nil {
			s.sessions.db.Close()
			return nil, errors.New("cannot open or verify OB_ACCOUNT_ANNOTATION_DB")
		}
		return s, nil
	default:
		return nil, errors.New("unsupported OB_ACCOUNT_MODE")
	}
}

var playerLinkID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

func accountEmail(raw string) (string, bool) {
	email, ok := normalizeEmail(raw)
	if !ok {
		return "", false
	}
	addr, err := mail.ParseAddress(email)
	return email, err == nil && addr.Address == email && addr.Name == ""
}

func accountJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func accountError(w http.ResponseWriter, status int) {
	accountJSON(w, status, map[string]string{"error": http.StatusText(status)})
}

func (s *accountService) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
	path := r.URL.Path
	if s.deliver == nil {
		if path == "/api/account/me" {
			accountError(w, 401)
		} else {
			accountError(w, 503)
		}
		return
	}
	// The TLS terminator must preserve Host. Never infer the allowed origin
	// from a request, forwarded scheme, or untrusted Host header.
	origins := r.Header.Values("Origin")
	if r.Host != s.host || (r.Method != "GET" || len(origins) > 0) && (len(origins) != 1 || origins[0] != s.origin) {
		accountError(w, 403)
		return
	}
	if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" && site != "none" {
		accountError(w, 403)
		return
	}
	want := http.MethodPost
	switch path {
	case "/api/account/annotations":
		s.serveAnnotations(w, r)
		return
	case "/api/account/me":
		want = http.MethodGet
	case "/api/account/code", "/api/account/login", "/api/account/logout":
	default:
		accountError(w, 404)
		return
	}
	if r.Method != want {
		w.Header().Set("Allow", want)
		accountError(w, 405)
		return
	}
	if path == "/api/account/me" {
		s.me(w, r)
		return
	}
	if path == "/api/account/logout" {
		if err := s.sessions.revoke(r.Context(), s.sessionKey(r)); err != nil {
			accountError(w, http.StatusServiceUnavailable)
			return
		}
		s.cookie(w, "", -1)
		w.WriteHeader(204)
		return
	}
	if mt, _, err := mime.ParseMediaType(r.Header.Get("Content-Type")); err != nil || mt != "application/json" {
		accountError(w, 415)
		return
	}
	_ = http.NewResponseController(w).SetReadDeadline(time.Now().Add(10 * time.Second))
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes))
	dec.DisallowUnknownFields()
	var input struct {
		Email string `json:"email"`
		Code  string `json:"code"`
	}
	if dec.Decode(&input) != nil || dec.Decode(new(any)) != io.EOF {
		accountError(w, 400)
		return
	}
	email, ok := accountEmail(input.Email)
	if !ok {
		accountError(w, 400)
		return
	}
	if path == "/api/account/code" {
		s.issue(w, r, email)
	} else {
		s.login(w, r, email, input.Code)
	}
}

func (s *accountService) mac(domain, data string) []byte {
	m := hmac.New(sha256.New, s.secret)
	m.Write([]byte(s.cookieName + "\x00" + domain + "\x00" + data))
	return m.Sum(nil)
}

func (s *accountService) allow(w http.ResponseWriter, rules ...Rule) bool {
	d := s.lim.Allow(s.now(), rules...)
	if !d.OK {
		w.Header().Set("Retry-After", strconv.Itoa(ceilSeconds(d.RetryAfter)))
		accountError(w, 429)
	}
	return d.OK
}

func (s *accountService) issue(w http.ResponseWriter, r *http.Request, email string) {
	rules := ipRules("send", clientAddr(r, s.trustProxy), s.perIP, v6CodeFactor, time.Hour)
	rules = append(rules, Rule{Key: "global", N: 1000, Window: time.Hour},
		Rule{Key: "email:" + hex.EncodeToString(s.mac("rate", email)), N: s.perEmail, Gap: s.cooldown, Window: time.Hour})
	if !s.allow(w, rules...) {
		return
	}
	code := randomString("0123456789", otpDigits)
	s.mu.Lock()
	s.sweepLocked(s.now())
	delete(s.codes, email)
	s.mu.Unlock()
	// Delivery is bounded to 20s, shorter than the resend cooldown. Never hold
	// the session lock during delivery or disclose recipient rejection.
	result, err := s.deliver(r.Context(), email, code)
	if err != nil {
		accountJSON(w, 200, map[string]string{})
		return
	}
	s.mu.Lock()
	s.codes[email] = accountChallenge{s.mac("otp", email+"\x00"+code), s.now().Add(accountCodeTTL), otpMaxAttempts}
	s.mu.Unlock()
	accountJSON(w, 200, result)
}

func (s *accountService) login(w http.ResponseWriter, r *http.Request, email, code string) {
	if !s.allow(w, ipRules("verify", clientAddr(r, s.trustProxy), s.verifies, v6CoarseFactor, verifyFailWindow)...) {
		return
	}
	digest := s.mac("otp", email+"\x00"+code)
	s.mu.Lock()
	now := s.now()
	c, ok := s.codes[email]
	delete(s.codes, email)
	if !ok || !now.Before(c.expires) || !hmac.Equal(c.digest, digest) {
		if ok && now.Before(c.expires) && c.remaining > 1 {
			c.remaining--
			s.codes[email] = c
		}
		s.mu.Unlock()
		accountError(w, 401)
		return
	}
	s.mu.Unlock()
	token := rand.Text()
	if err := s.sessions.replace(r.Context(), s.sessionKey(r), sha256.Sum256([]byte(token)), email, now); err != nil {
		accountError(w, http.StatusServiceUnavailable)
		return
	}
	s.cookie(w, token, int(accountSessionTTL.Seconds()))
	accountJSON(w, 200, s.identity(email))
}

func (s *accountService) identity(email string) accountIdentity {
	return accountIdentity{ID: "my_" + hex.EncodeToString(s.mac("identity", email)[:16]), Email: email, PlayerID: s.links[email]}
}

func (s *accountService) sessionKey(r *http.Request) [32]byte {
	if c, err := r.Cookie(s.cookieName); err == nil {
		return sha256.Sum256([]byte(c.Value))
	}
	return [32]byte{}
}

func (s *accountService) cookie(w http.ResponseWriter, value string, age int) {
	http.SetCookie(w, &http.Cookie{Name: s.cookieName, Value: value, Path: "/", MaxAge: age,
		HttpOnly: true, Secure: s.secure, SameSite: http.SameSiteStrictMode})
}

func (s *accountService) me(w http.ResponseWriter, r *http.Request) {
	key := s.sessionKey(r)
	if key == [32]byte{} {
		accountError(w, 401)
		return
	}
	email, err := s.sessions.lookup(r.Context(), key, s.now())
	if err != nil {
		accountError(w, http.StatusServiceUnavailable)
		return
	}
	if email == "" {
		accountError(w, 401)
		return
	}
	accountJSON(w, 200, s.identity(email))
}

func (s *accountService) sweepLocked(now time.Time) {
	if now.Before(s.nextSweep) {
		return
	}
	s.nextSweep = now.Add(time.Minute)
	for k, c := range s.codes {
		if !now.Before(c.expires) {
			delete(s.codes, k)
		}
	}
}
