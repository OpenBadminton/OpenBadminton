package records

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
)

// sesMailer sends the code through the Tencent Cloud SES template API. The
// body lives in the provider's template (deploy/email-templates/), so editing
// the mail is a console change, not a deploy; the only data we send is the
// code and its lifetime.
//
// The request is signed with TC3-HMAC-SHA256 by hand: the whole call is one
// HMAC chain and a JSON body, which does not justify a vendor SDK in a binary
// that otherwise depends on nothing but the standard library.
type sesMailer struct {
	secretID   string
	secretKey  string
	region     string
	templateID string
	from       string
	endpoint   string
	codeTTL    time.Duration // zero uses the public API's existing lifetime

	// now and http are seams for tests.
	now  func() time.Time
	http *http.Client
}

const (
	sesService    = "ses"
	sesAPIVersion = "2020-10-02"
	sesAction     = "SendEmail"
	sesEndpoint   = "https://ses.tencentcloudapi.com"
	sesTimeout    = 20 * time.Second
)

// sesFromEnv builds the mailer from SES_* variables. Values are checked here
// rather than at first send: a missing key should stop the server at startup,
// not the first person who asks for a code.
func sesFromEnv() (Mailer, error) {
	m := sesMailer{
		secretID:   strings.TrimSpace(os.Getenv("SES_SECRET_ID")),
		secretKey:  strings.TrimSpace(os.Getenv("SES_SECRET_KEY")),
		region:     strings.TrimSpace(os.Getenv("SES_REGION")),
		templateID: strings.TrimSpace(os.Getenv("SES_TEMPLATE_ID")),
		from:       strings.TrimSpace(os.Getenv("SES_FROM")),
		endpoint:   strings.TrimSpace(os.Getenv("SES_ENDPOINT")),
		now:        time.Now,
		http:       &http.Client{Timeout: sesTimeout},
	}
	if m.region == "" {
		m.region = "ap-guangzhou"
	}
	if m.endpoint == "" {
		m.endpoint = sesEndpoint
	}
	var missing []string
	for name, v := range map[string]string{
		"SES_SECRET_ID": m.secretID, "SES_SECRET_KEY": m.secretKey,
		"SES_TEMPLATE_ID": m.templateID, "SES_FROM": m.from,
	} {
		if v == "" {
			missing = append(missing, name)
		}
	}
	if len(missing) > 0 {
		return nil, fmt.Errorf("OB_MAILER=ses needs %s", strings.Join(missing, ", "))
	}
	if _, err := strconv.Atoi(m.templateID); err != nil {
		return nil, fmt.Errorf("SES_TEMPLATE_ID must be numeric, got %q", m.templateID)
	}
	return m, nil
}

// SendCode renders the template with the code and its lifetime.
func (m sesMailer) SendCode(ctx context.Context, email, code string) error {
	subject := codeSubject
	ttl := m.codeTTL
	if ttl == 0 {
		ttl = otpTTL
	}
	// TemplateID is a uint64 in the API; sending it as a string is rejected
	// with InvalidParameter.
	id, err := strconv.ParseUint(m.templateID, 10, 64)
	if err != nil {
		return fmt.Errorf("ses: template id %q is not a number: %w", m.templateID, err)
	}
	payload := map[string]any{
		"FromEmailAddress": m.from,
		"Destination":      []string{email},
		"Subject":          subject,
		"Template": map[string]any{
			"TemplateID":   id,
			"TemplateData": fmt.Sprintf(`{"code":%q,"minutes":%q}`, code, strconv.Itoa(int(ttl.Minutes()))),
		},
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, m.endpoint, bytes.NewReader(body))
	if err != nil {
		return err
	}
	m.sign(req, body, m.now())
	req.Header.Set("Content-Type", "application/json; charset=utf-8")
	resp, err := m.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return err
	}
	var out struct {
		Response struct {
			MessageID string `json:"MessageId"`
			RequestID string `json:"RequestId"`
			Error     *struct {
				Code    string `json:"Code"`
				Message string `json:"Message"`
			} `json:"Error"`
		} `json:"Response"`
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return fmt.Errorf("ses: unreadable response (HTTP %d): %s", resp.StatusCode, truncate(string(raw), 200))
	}
	if e := out.Response.Error; e != nil {
		return fmt.Errorf("ses: %s: %s", e.Code, e.Message)
	}
	if out.Response.MessageID == "" {
		return fmt.Errorf("ses: HTTP %d without a message id: %s", resp.StatusCode, truncate(string(raw), 200))
	}
	// The id is the only handle the provider offers for a delivery question;
	// log it without the address.
	log.Printf("auth: code sent via ses template %s (message %s)", m.templateID, out.Response.MessageID)
	return nil
}

// sign adds the TC3-HMAC-SHA256 headers. Split out so a test can check the
// canonical request against a fixed clock.
func (m sesMailer) sign(req *http.Request, body []byte, now time.Time) {
	ts := now.Unix()
	date := time.Unix(ts, 0).UTC().Format("2006-01-02")
	host := req.URL.Host

	hashedPayload := sha256Hex(body)
	canonical := "POST\n/\n\ncontent-type:application/json; charset=utf-8\nhost:" + host + "\n\ncontent-type;host\n" + hashedPayload
	scope := date + "/" + sesService + "/tc3_request"
	toSign := "TC3-HMAC-SHA256\n" + strconv.FormatInt(ts, 10) + "\n" + scope + "\n" + sha256Hex([]byte(canonical))

	kDate := hmacSHA256([]byte("TC3"+m.secretKey), date)
	kService := hmacSHA256(kDate, sesService)
	kSigning := hmacSHA256(kService, "tc3_request")
	signature := hex.EncodeToString(hmacSHA256(kSigning, toSign))

	req.Header.Set("Authorization", "TC3-HMAC-SHA256 Credential="+m.secretID+"/"+scope+
		", SignedHeaders=content-type;host, Signature="+signature)
	req.Header.Set("X-TC-Action", sesAction)
	req.Header.Set("X-TC-Version", sesAPIVersion)
	req.Header.Set("X-TC-Region", m.region)
	req.Header.Set("X-TC-Timestamp", strconv.FormatInt(ts, 10))
}

func hmacSHA256(key []byte, msg string) []byte {
	h := hmac.New(sha256.New, key)
	h.Write([]byte(msg))
	return h.Sum(nil)
}

func sha256Hex(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}
