package records

import (
	"errors"
	"fmt"
	"log"
	"os"
	"strconv"
	"strings"
	"sync"
)

// authConfig is the environment-driven configuration of the account plane.
type authConfig struct {
	secret         []byte
	mailer         Mailer
	dev            bool
	trustProxy     bool
	globalCodesHr  int
	blockedDomains map[string]bool
	// signupOff closes account creation (OB_SIGNUP=off): no codes are sent
	// or verified, so no mailer is needed. Existing keys keep working.
	signupOff bool
}

// defaultBlockedDomains is a short list of well-known disposable mail
// services. OB_AUTH_BLOCKED_DOMAINS replaces it (comma-separated; "-" for none).
var defaultBlockedDomains = []string{
	"mailinator.com", "guerrillamail.com", "guerrillamail.net", "sharklasers.com", "10minutemail.com",
	"temp-mail.org", "tempmail.com", "yopmail.com", "trashmail.com", "getnada.com",
	"dispostable.com", "maildrop.cc", "throwawaymail.com", "fakeinbox.com", "mailnesia.com",
}

// loadAuthConfig reads OB_AUTH_SECRET, OB_MAILER and friends. Outside dev mode
// (OB_DEV=1) a missing secret or mailer is an error: the defaults would put
// codes into the log and break codes across instances.
func loadAuthConfig() (authConfig, error) {
	c := authConfig{dev: os.Getenv("OB_DEV") == "1", trustProxy: os.Getenv("OB_TRUST_PROXY") == "1", globalCodesHr: 1000}
	if v := os.Getenv("OB_AUTH_CODES_PER_HOUR"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 {
			return c, fmt.Errorf("OB_AUTH_CODES_PER_HOUR must be a positive integer, got %q", v)
		}
		c.globalCodesHr = n
	}
	domains := defaultBlockedDomains
	if v, ok := os.LookupEnv("OB_AUTH_BLOCKED_DOMAINS"); ok {
		domains = nil
		if strings.TrimSpace(v) != "-" {
			domains = strings.Split(v, ",")
		}
	}
	c.blockedDomains = map[string]bool{}
	for _, d := range domains {
		if d = strings.ToLower(strings.TrimSpace(d)); d != "" {
			c.blockedDomains[d] = true
		}
	}

	switch v := strings.ToLower(strings.TrimSpace(os.Getenv("OB_SIGNUP"))); v {
	case "", "open":
	case "off", "closed", "0":
		c.signupOff = true
	default:
		return c, fmt.Errorf("OB_SIGNUP must be open or off, got %q", v)
	}

	var problems []string
	c.secret = []byte(os.Getenv("OB_AUTH_SECRET"))
	if len(c.secret) == 0 {
		if !c.dev {
			problems = append(problems, "OB_AUTH_SECRET is not set")
		} else {
			c.secret = []byte(randomString(base62, 43))
		}
	} else if len(c.secret) < 32 && !c.dev {
		problems = append(problems, "OB_AUTH_SECRET must be at least 32 bytes")
	}
	if c.signupOff {
		// Nothing is ever sent; the mailer settings are not consulted.
		c.mailer = logMailer{}
	} else {
		if m := strings.ToLower(strings.TrimSpace(os.Getenv("OB_MAILER"))); (m == "" || m == "log") && !c.dev {
			problems = append(problems, "OB_MAILER must be smtp outside development (the log mailer needs OB_DEV=1)")
		}
		m, err := mailerFromEnv()
		if err != nil {
			problems = append(problems, err.Error())
		}
		c.mailer = m
	}
	if len(problems) > 0 {
		return c, errors.New("auth configuration: " + strings.Join(problems, "; "))
	}
	return c, nil
}

var devWarnOnce sync.Once

// CheckAuthConfig validates the account-plane configuration at startup so a
// misconfigured server fails before it serves a request.
func CheckAuthConfig() error {
	c, err := loadAuthConfig()
	if err != nil {
		return err
	}
	warnDev(c)
	_, err = loadQuotaConfig()
	return err
}

func warnDev(c authConfig) {
	if c.dev {
		devWarnOnce.Do(func() {
			log.Printf("auth: OB_DEV=1: development mode (log mailer allowed, random secret if OB_AUTH_SECRET is unset); never use in production")
		})
	}
}
