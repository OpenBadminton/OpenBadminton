package records

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func annotationTestService(t *testing.T) *accountService {
	t.Helper()
	sessions := fixture(t)
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err = os.Chmod(dir, 0700); err != nil {
		t.Fatal(err)
	}
	t.Setenv(annotationDBEnv, filepath.Join(dir, annotationDBName))
	if err = InitAccountAnnotations(); err != nil {
		t.Fatal(err)
	}
	s := service(t, sessions, time.Now())
	s.annotations, err = OpenAnnotationStoreFromEnv()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.annotations.Close() })
	return s
}

func annotationRequest(s *accountService, cookie *http.Cookie, owner, method, body string) *http.Request {
	r := httptest.NewRequest(method, s.origin+"/api/account/annotations", strings.NewReader(body))
	r.Header.Set("Origin", s.origin)
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("X-Account", owner)
	if cookie != nil {
		r.AddCookie(cookie)
	}
	return r
}

func annotationResponse(t *testing.T, s *accountService, r *http.Request, want int) annotationState {
	t.Helper()
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	if w.Code != want || w.Header().Get("Cache-Control") != "no-store" || w.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("%s: got %d want %d", r.Method, w.Code, want)
	}
	var state annotationState
	if want == 200 {
		if err := json.Unmarshal(w.Body.Bytes(), &state); err != nil || state.Answer == nil || state.Sealed == nil {
			t.Fatal("invalid state response")
		}
	} else if strings.Contains(w.Body.String(), "recordingKey") {
		t.Fatal("error exposed an answer")
	}
	return state
}

func annotationPayload(key, mode string, rev int, seal bool) string {
	return fmt.Sprintf(`{"recordingKey":"%s","mode":"%s","revision":%d,"seal":%t,"duration":12,"answer":{
 "format":"ob-manual-1","recordingKey":"%s","position":6.25,"games":[{
 "id":"10000000-0000-4000-8000-000000000001","points":[{"id":"10000000-0000-4000-8000-000000000002",
 "start":0,"end":8,"winner":"?","shots":[{"id":"10000000-0000-4000-8000-000000000003","at":0,"player":"A1","kind":"serve"},
 {"id":"10000000-0000-4000-8000-000000000004","at":8,"player":"?","kind":"?"}]}]}]}}`, key, mode, rev, seal, key)
}

func TestAccountAnnotationIsolation(t *testing.T) {
	s := annotationTestService(t)
	a, b := "one@example.invalid", "two@example.invalid"
	ca, cb := signIn(t, s, a, nil, 200), signIn(t, s, b, nil, 200)
	id, other := s.identity(a).ID, s.identity(b).ID
	key := strings.Repeat("a", 64)
	lookup := `{"recordingKey":"` + key + `","mode":"gold"}`
	req := func(method, body string, want int) annotationState {
		t.Helper()
		return annotationResponse(t, s, annotationRequest(s, ca, id, method, body), want)
	}
	empty := func(st annotationState) {
		t.Helper()
		if st.Revision != 0 || string(st.Answer) != "null" || string(st.Sealed) != "null" {
			t.Fatal("unexpected prefill")
		}
	}
	empty(req("POST", lookup, 200))
	req("PUT", annotationPayload(key, "review", 0, false), 200)
	empty(req("POST", lookup, 200))
	req("PUT", annotationPayload(key, "review", 1, true), 400)
	draft := req("PUT", annotationPayload(key, "gold", 0, false), 200)
	if draft.Revision != 1 || string(draft.Sealed) != "null" {
		t.Fatal("incorrect first draft")
	}
	req("PUT", annotationPayload(key, "gold", 0, true), 409)
	sealed := req("PUT", annotationPayload(key, "gold", 1, true), 200)
	if sealed.Revision != 2 || !bytes.Equal(sealed.Answer, sealed.Sealed) || !bytes.Equal(sealed.Answer, draft.Answer) {
		t.Fatal("first seal not preserved")
	}
	req("PUT", annotationPayload(key, "gold", 2, true), 409)
	edit := strings.Replace(annotationPayload(key, "gold", 2, false), `"winner":"?"`, `"winner":"B"`, 1)
	req("PUT", strings.Replace(edit, `"duration":12`, `"duration":13`, 1), 409)
	near := strings.Replace(edit, `"duration":12`, `"duration":12.1`, 1)
	req("PUT", strings.Replace(near, "6.25", "12.05", 1), 400)
	after := req("PUT", near, 200)
	if after.Revision != 3 || bytes.Equal(after.Answer, sealed.Answer) || !bytes.Equal(after.Sealed, sealed.Sealed) {
		t.Fatal("draft changed seal")
	}
	empty(req("POST", strings.Replace(lookup, key, strings.Repeat("b", 64), 1), 200))
	empty(annotationResponse(t, s, annotationRequest(s, cb, other, "POST", lookup), 200))
	annotationResponse(t, s, annotationRequest(s, cb, id, "POST", lookup), 403)
	annotationResponse(t, s, annotationRequest(s, cb, id, "PUT", edit), 403)
	annotationResponse(t, s, annotationRequest(s, nil, id, "POST", lookup), 401)
	if err := s.annotations.Close(); err != nil {
		t.Fatal(err)
	}
	var err error
	s.annotations, err = OpenAnnotationStoreFromEnv()
	if err != nil {
		t.Fatal(err)
	}
	read := req("POST", lookup, 200)
	if read.Revision != 3 || !bytes.Equal(read.Answer, after.Answer) || !bytes.Equal(read.Sealed, sealed.Sealed) {
		t.Fatal("state lost on reopen")
	}
	call(t, s, "logout", nil, ca, 204)
	req("POST", lookup, 401)
}

func TestAccountAnnotationGuardrails(t *testing.T) {
	s := annotationTestService(t)
	email := "one@example.invalid"
	cookie := signIn(t, s, email, nil, 200)
	owner := s.identity(email).ID
	key := strings.Repeat("c", 64)
	lookup := `{"recordingKey":"` + key + `","mode":"gold"}`
	request := func(method, body string) *http.Request { return annotationRequest(s, cookie, owner, method, body) }
	for _, method := range []string{"GET", "DELETE", "PATCH"} {
		annotationResponse(t, s, request(method, ""), 405)
	}
	for _, mutate := range []func(*http.Request){
		func(r *http.Request) { r.Header.Del("Origin") }, func(r *http.Request) { r.Host = "other.example.invalid" },
		func(r *http.Request) { r.Header.Set("Sec-Fetch-Site", "cross-site") }, func(r *http.Request) { r.Header.Add("X-Account", owner) },
		func(r *http.Request) { r.Header.Del("X-Account") },
	} {
		r := request("POST", lookup)
		mutate(r)
		annotationResponse(t, s, r, 403)
	}
	r := request("POST", lookup)
	r.URL.RawQuery = "mode=review"
	annotationResponse(t, s, r, 400)
	r = request("PUT", "not media")
	r.Header.Set("Content-Type", "video/mp4")
	annotationResponse(t, s, r, 415)
	annotationResponse(t, s, request("PUT", strings.Repeat(" ", annotationLimit+1)), 413)
	for _, bad := range []string{"{}", lookup + lookup, strings.Replace(lookup, "gold", "unknown", 1), strings.Replace(lookup, "mode", "Mode", 1), strings.Replace(lookup, key, "invalid", 1), annotationPayload(key, "gold", 0, false)} {
		annotationResponse(t, s, request("POST", bad), 400)
	}
	if err := os.Chmod(s.annotations.path, 0400); err != nil {
		t.Fatal(err)
	}
	annotationResponse(t, s, request("POST", lookup), 503)
	annotationResponse(t, s, request("PUT", annotationPayload(key, "gold", 0, false)), 503)
}

func TestAccountAnnotationConcurrentSeal(t *testing.T) {
	s := annotationTestService(t)
	email := "one@example.invalid"
	cookie := signIn(t, s, email, nil, 200)
	owner := s.identity(email).ID
	key := strings.Repeat("d", 64)
	start := make(chan struct{})
	results := make(chan *httptest.ResponseRecorder, 2)
	for _, winner := range []string{"A", "B"} {
		body := strings.Replace(annotationPayload(key, "gold", 0, true), `"winner":"?"`, `"winner":"`+winner+`"`, 1)
		r := annotationRequest(s, cookie, owner, "PUT", body)
		go func() {
			<-start
			w := httptest.NewRecorder()
			s.ServeHTTP(w, r)
			results <- w
		}()
	}
	close(start)
	first, second := <-results, <-results
	if first.Code == 409 {
		first, second = second, first
	}
	if first.Code != 200 || second.Code != 409 {
		t.Fatalf("concurrent seal statuses: %d, %d", first.Code, second.Code)
	}
	var saved annotationState
	if err := json.Unmarshal(first.Body.Bytes(), &saved); err != nil {
		t.Fatal(err)
	}
	lookup := `{"recordingKey":"` + key + `","mode":"gold"}`
	got := annotationResponse(t, s, annotationRequest(s, cookie, owner, "POST", lookup), 200)
	if got.Revision != 1 || !bytes.Equal(got.Answer, saved.Answer) || !bytes.Equal(got.Sealed, saved.Answer) {
		t.Fatal("sealed answer differs from the winning save")
	}
}

func TestAccountAnnotationProductionWiring(t *testing.T) {
	s := annotationTestService(t)
	if err := s.annotations.Close(); err != nil {
		t.Fatal(err)
	}
	for key, value := range map[string]string{
		"OB_ACCOUNT_MODE": "smtp", "OB_MAILER": "smtp", "OB_DEV": "0", "OB_ACCOUNT_PLAYER_LINKS": "",
		"SMTP_HOST": "smtp.example.invalid", "SMTP_FROM": "test@example.invalid", "SMTP_TLS": "starttls", "SMTP_USER": "", "SMTP_PASS": "",
	} {
		t.Setenv(key, value)
	}
	// Startup only: no mail is sent and no network listener is opened.
	h, err := NewAccountHandler("127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	account := h.(*accountService)
	defer account.sessions.db.Close()
	defer account.annotations.Close()
	if !account.annotations.available() || account.annotations.path == account.sessions.path {
		t.Fatal("missing separate annotation store")
	}
	t.Setenv(annotationDBEnv, "")
	if _, err := NewAccountHandler("127.0.0.1:0"); err == nil {
		t.Fatal("configured but invalid annotation store ignored")
	}
}

func TestAccountAnnotationValidation(t *testing.T) {
	key := strings.Repeat("a", 64)
	draft := annotationPayload(key, "gold", 0, false)
	open := strings.Replace(draft, `"end":8`, `"end":null`, 1)
	loose := strings.Replace(draft, `"games":`, `"loose":[{"id":"10000000-0000-4000-8000-000000000005","at":9,"player":"","kind":""}],"games":`, 1)
	empty := `{"recordingKey":"` + key + `","mode":"gold","duration":3,"revision":0,"seal":false,"answer":{"recordingKey":"` + key + `","format":"ob-manual-1","position":0,"games":[]}}`
	for _, raw := range []string{draft, open, loose, empty, strings.Replace(draft, `"winner":"?"`, `"winner":""`, 1)} {
		if _, _, status := decodeAnnotation([]byte(raw)); status != 200 {
			t.Errorf("unexpected rejection: %d", status)
		}
	}
	bad := []string{strings.Replace(open, "false", "true", 1), strings.Replace(empty, "false", "true", 1), draft + `{}`}
	for _, replace := range [][2]string{
		{"ob-manual-1", "ob-other"}, {key, strings.Repeat("b", 64)}, {`"revision":0,`, ``}, {`"seal":false`, `"seal":false,"seal":true`},
		{`"answer":`, `"Answer":`}, {`"mode":"gold"`, `"mode":"auto"`}, {`"position":6.25`, `"position":12.1`}, {`"duration":12`, `"duration":1e999`},
		{`"winner":"?"`, `"winner":null`}, {`"winner":"?"`, `"winner":"?","source":"model"`}, {`"start":0,`, ``}, {`"end":8,`, ``},
		{`"end":8`, `"end":0`}, {`"at":8`, `"at":0`}, {`"at":8`, `"at":9`}, {`"player":"A1"`, `"player":"A3"`}, {`"kind":"serve"`, `"kind":"` + strings.Repeat("字", 53) + `"`},
		{`"games":`, `"loose":null,"games":`}, {`"games":`, `"predictions":[],"games":`}, {"000004", "000001"}, {"-4000-", "-1000-"},
	} {
		bad = append(bad, strings.Replace(draft, replace[0], replace[1], 1))
	}
	for i, raw := range bad {
		if _, _, status := decodeAnnotation([]byte(raw)); status != 400 {
			t.Errorf("invalid case %d: got %d", i, status)
		}
	}
}
