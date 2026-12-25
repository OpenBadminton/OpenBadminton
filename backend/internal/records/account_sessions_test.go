package records

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const testOrigin = "https://review.example.invalid"

func fixture(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	if err := os.Chmod(dir, 0700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "sessions.db")
	t.Setenv("OB_ACCOUNT_SECRET", rand.Text()+rand.Text())
	t.Setenv("OB_ACCOUNT_ORIGIN", testOrigin)
	t.Setenv("OB_ACCOUNT_SESSION_DB", path)
	if err := InitAccountSessions(); err != nil {
		t.Fatal(err)
	}
	return path
}

func service(t *testing.T, path string, now time.Time) *accountService {
	t.Helper()
	s := newAccountService()
	s.origin, s.host = testOrigin, "review.example.invalid"
	s.secret = []byte(os.Getenv("OB_ACCOUNT_SECRET"))
	s.now = func() time.Time { return now }
	s.deliver = func(_ context.Context, _, code string) (map[string]string, error) {
		return map[string]string{"test": code}, nil
	}
	var err error
	s.sessions, err = s.openWebSessions(path, false)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.sessions.db.Close() })
	return s
}

func call(t *testing.T, s *accountService, path string, body map[string]string, c *http.Cookie, want int) *httptest.ResponseRecorder {
	t.Helper()
	method := "POST"
	if path == "me" {
		method = "GET"
	}
	raw, _ := json.Marshal(body)
	r := httptest.NewRequest(method, testOrigin+"/api/account/"+path, bytes.NewReader(raw))
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Origin", testOrigin)
	if c != nil {
		r.AddCookie(c)
	}
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	if w.Code != want || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("%s: got %d, want %d with no-store", path, w.Code, want)
	}
	if want >= 400 && w.Header().Get("Set-Cookie") != "" {
		t.Fatal("failed request changed login state")
	}
	return w
}

func signIn(t *testing.T, s *accountService, email string, prior *http.Cookie, want int) *http.Cookie {
	t.Helper()
	body := map[string]string{"email": email}
	sent := call(t, s, "code", body, prior, 200)
	var reply map[string]string
	if err := json.Unmarshal(sent.Body.Bytes(), &reply); err != nil || reply["test"] == "" {
		t.Fatal("fake delivery failed")
	}
	body["code"] = reply["test"]
	login := call(t, s, "login", body, prior, want)
	if want != 200 {
		return nil
	}
	cookies := login.Result().Cookies()
	if len(cookies) != 1 {
		t.Fatal("expected one cookie")
	}
	c := cookies[0]
	if !c.Secure || !c.HttpOnly || c.SameSite != http.SameSiteStrictMode || c.MaxAge != 604800 || c.Path != "/" {
		t.Fatal("cookie contract changed")
	}
	return c
}

func checkIdentity(t *testing.T, s *accountService, c *http.Cookie, email string) {
	t.Helper()
	var got accountIdentity
	if err := json.Unmarshal(call(t, s, "me", nil, c, 200).Body.Bytes(), &got); err != nil || got != s.identity(email) {
		t.Fatal("wrong account or player link")
	}
}

func TestAccountPersistence(t *testing.T) {
	path := fixture(t)
	now := time.Now().UTC()
	a := service(t, path, now)
	const first = "one@example.invalid"
	c := signIn(t, a, first, nil, 200)
	checkIdentity(t, a, c, first)
	if err := a.sessions.db.Close(); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(path)
	if err != nil || bytes.Contains(data, []byte(c.Value)) {
		t.Fatal("unexpected store contents")
	}
	b := service(t, path, now.Add(time.Hour))
	b.links[first] = "player1"
	checkIdentity(t, b, c, first)
	sibling := signIn(t, b, first, nil, 200)
	other := signIn(t, b, "two@example.invalid", c, 200)
	call(t, b, "me", nil, c, 401)
	checkIdentity(t, b, sibling, first)
	checkIdentity(t, b, other, "two@example.invalid")
	if call(t, b, "logout", nil, other, 204).Result().Cookies()[0].MaxAge >= 0 {
		t.Fatal("logout did not clear cookie")
	}
	b.sessions.db.Close()
	d := service(t, path, now.Add(time.Hour+accountSessionTTL-time.Second))
	call(t, d, "me", nil, other, 401)
	checkIdentity(t, d, sibling, first)
	d.now = func() time.Time { return now.Add(time.Hour + accountSessionTTL) }
	call(t, d, "me", nil, sibling, 401)
	signIn(t, d, "three@example.invalid", nil, 200)
	var rows int
	if err := d.sessions.db.QueryRow("SELECT count(*) FROM sessions").Scan(&rows); err != nil || rows != 1 {
		t.Fatal("expired sessions were not cleared")
	}
}

func TestAccountStorageFailures(t *testing.T) {
	path := fixture(t)
	s := service(t, path, time.Now())
	c := signIn(t, s, "one@example.invalid", nil, 200)
	if err := s.sessions.db.Close(); err != nil {
		t.Fatal(err)
	}
	call(t, s, "me", nil, c, 503)
	call(t, s, "logout", nil, c, 503)
	signIn(t, s, "two@example.invalid", c, 503)
	checkIdentity(t, service(t, path, time.Now()), c, "one@example.invalid")
	if InitAccountSessions() == nil {
		t.Fatal("reprovisioning should fail")
	}
	missing := filepath.Join(filepath.Dir(path), "absent.db")
	if _, err := s.openWebSessions(missing, false); err == nil {
		t.Fatal("missing database accepted")
	}
	if _, err := os.Stat(missing); !os.IsNotExist(err) {
		t.Fatal("created missing database")
	}
	bad := filepath.Join(filepath.Dir(path), "corrupt.db")
	original := bytes.Repeat([]byte("not a database"), 50)
	if err := os.WriteFile(bad, original, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := s.openWebSessions(bad, false); err == nil {
		t.Fatal("corrupt database accepted")
	}
	if got, err := os.ReadFile(bad); err != nil || !bytes.Equal(got, original) {
		t.Fatal("corrupt database overwritten")
	}
	for _, mode := range []os.FileMode{0400, 0644} {
		if err := os.Chmod(path, mode); err != nil {
			t.Fatal(err)
		}
		if _, err := s.openWebSessions(path, false); err == nil {
			t.Fatal("unsafe permissions accepted")
		}
	}
	if err := os.Chmod(path, 0600); err != nil {
		t.Fatal(err)
	}
	s.secret = []byte(strings.Repeat("x", 32))
	if _, err := s.openWebSessions(path, false); err == nil {
		t.Fatal("wrong binding accepted")
	}
}

func TestAccountVolumeUnavailable(t *testing.T) {
	path := fixture(t)
	s := service(t, path, time.Now())
	c := signIn(t, s, "one@example.invalid", nil, 200)
	if err := os.Chmod(path, 0400); err != nil {
		t.Fatal(err)
	}
	call(t, s, "me", nil, c, 503)
	call(t, s, "logout", nil, c, 503)
	signIn(t, s, "two@example.invalid", c, 503)
	if err := os.Chmod(path, 0600); err != nil {
		t.Fatal(err)
	}
	checkIdentity(t, s, c, "one@example.invalid")
	// A different private file with a plausible name must not rebind the handle.
	s.sessions.path = fixture(t)
	call(t, s, "me", nil, c, 503)
	call(t, s, "logout", nil, c, 503)
}

func TestAccountProductionWiring(t *testing.T) {
	path := fixture(t)
	for key, value := range map[string]string{
		"OB_ACCOUNT_MODE": "smtp", "OB_MAILER": "smtp", "OB_DEV": "0",
		"SMTP_HOST": "smtp.example.invalid", "SMTP_FROM": "test@example.invalid",
		"SMTP_USER": "", "SMTP_PASS": "", "SMTP_TLS": "starttls", "OB_ACCOUNT_PLAYER_LINKS": "",
	} {
		t.Setenv(key, value)
	}
	// Exercise normal startup twice, replacing only mail delivery for this test.
	open := func() *accountService {
		h, err := NewAccountHandler("127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		s := h.(*accountService)
		s.deliver = func(_ context.Context, _, code string) (map[string]string, error) {
			return map[string]string{"test": code}, nil
		}
		t.Cleanup(func() { s.sessions.db.Close() })
		return s
	}
	first := open()
	c := signIn(t, first, "one@example.invalid", nil, 200)
	first.sessions.db.Close()
	checkIdentity(t, open(), c, "one@example.invalid")
	for _, bad := range []string{"", path + ".missing"} {
		t.Setenv("OB_ACCOUNT_SESSION_DB", bad)
		if _, err := NewAccountHandler("127.0.0.1:0"); err == nil {
			t.Fatal("session store silently bypassed")
		}
	}
	t.Setenv("OB_ACCOUNT_MODE", "off")
	if _, err := NewAccountHandler("127.0.0.1:0"); err != nil {
		t.Fatal(err)
	}
}

func TestAccountConcurrentSessions(t *testing.T) {
	path := fixture(t)
	s := service(t, path, time.Now())
	for _, email := range []string{"one@example.invalid", "two@example.invalid", "three@example.invalid"} {
		t.Run(email, func(t *testing.T) {
			t.Parallel()
			c := signIn(t, s, email, nil, 200)
			checkIdentity(t, s, c, email)
			call(t, s, "logout", nil, c, 204)
			call(t, s, "me", nil, c, 401)
		})
	}
}
