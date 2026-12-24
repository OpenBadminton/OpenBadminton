package records

import (
	"context"
	"crypto/tls"
	"fmt"
	"log"
	"net"
	"net/smtp"
	"os"
	"strconv"
	"strings"
	"time"
)

// Mailer delivers a login code. Implementations must not log the address.
type Mailer interface {
	SendCode(ctx context.Context, email, code string) error
}

// mailerFromEnv picks the mailer from OB_MAILER: "log", "smtp" (any
// submission or mailbox service) or "ses" (Tencent Cloud template API).
// Unset means log; loadAuthConfig allows that only with OB_DEV=1.
func mailerFromEnv() (Mailer, error) {
	switch m := strings.ToLower(strings.TrimSpace(os.Getenv("OB_MAILER"))); m {
	case "", "log":
		return logMailer{}, nil
	case "ses":
		return sesFromEnv()
	case "smtp":
		s := smtpMailer{
			host: os.Getenv("SMTP_HOST"), port: os.Getenv("SMTP_PORT"),
			user: os.Getenv("SMTP_USER"), pass: os.Getenv("SMTP_PASS"), from: os.Getenv("SMTP_FROM"),
			tls: strings.TrimSpace(os.Getenv("SMTP_TLS")),
		}
		switch s.tls {
		case "":
			// A submission port (587) upgrades with STARTTLS; a mailbox service
			// that only listens on 465 expects TLS from the first byte, so the
			// port decides the default.
			if s.port == "465" {
				s.tls = smtpTLSImplicit
			} else {
				s.tls = smtpTLSStartTLS
			}
		case smtpTLSStartTLS, smtpTLSImplicit, smtpTLSNone:
		default:
			return nil, fmt.Errorf("SMTP_TLS must be starttls, implicit or none, got %q", s.tls)
		}
		if s.port == "" {
			s.port = "587"
		}
		if s.host == "" || s.from == "" {
			return nil, fmt.Errorf("OB_MAILER=smtp needs SMTP_HOST and SMTP_FROM")
		}
		if s.tls == smtpTLSNone && !isLoopback(s.host) {
			return nil, fmt.Errorf("SMTP_TLS=none is only allowed for a loopback relay, got %q", s.host)
		}
		return s, nil
	default:
		return nil, fmt.Errorf("unknown OB_MAILER %q (want log, smtp or ses)", m)
	}
}

// logMailer writes the code to the server log. Local development only: the
// address is replaced by a short hash tag.
type logMailer struct{}

func (logMailer) SendCode(_ context.Context, email, code string) error {
	log.Printf("auth: login code %s for email tag %s (OB_MAILER=log; development only)", code, emailTag(email))
	return nil
}

const (
	smtpTLSStartTLS = "starttls" // plain connection, then STARTTLS (port 587)
	smtpTLSImplicit = "implicit" // TLS from the first byte (port 465)
	smtpTLSNone     = "none"     // loopback relay only
)

type smtpMailer struct {
	host, port, user, pass, from, tls string
	codeTTL                           time.Duration // zero uses the public API's existing lifetime
}

// smtpTLSConfig is a seam for tests: production verifies the server name,
// a test with its own certificate replaces it.
var smtpTLSConfig = func(host string) *tls.Config { return &tls.Config{ServerName: host} }

// smtpTimeout bounds a whole delivery: dial, STARTTLS, auth and data.
const smtpTimeout = 20 * time.Second

// codeSubject is the subject of every code email. The bodies live in
// deploy/email-templates/ as the source of truth: the SES console holds the
// same markup, and a test keeps the two in step.
const codeSubject = "OpenBadminton 验证码"

const codeText = `OpenBadminton 公开数据服务

你的验证码：{{code}}

验证码 {{minutes}} 分钟内有效，仅可使用一次。如果你没有发起过这个请求，忽略这封邮件即可。

Your OpenBadminton verification code is {{code}} (valid for {{minutes}} minutes, single use).

本邮件由系统自动发送，请勿回复。`

const codeHTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<title>OpenBadminton 验证码</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f1ec;-webkit-font-smoothing:antialiased;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#f4f1ec;">你的验证码是 {{code}}，{{minutes}} 分钟内有效。</div>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f1ec;">
  <tr>
    <td align="center" style="padding:40px 16px 48px 16px;">

      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background-color:#ffffff;border:1px solid #e6e1d7;border-radius:14px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Hiragino Sans GB','Microsoft YaHei',Helvetica,Arial,sans-serif;">

        <!-- brand -->
        <tr>
          <td style="padding:22px 32px;border-bottom:1px solid #efeae1;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
              <tr>
                <td align="left" style="font-size:0;">
                  <span style="display:inline-block;width:9px;height:9px;background-color:#14352b;border-radius:3px;margin-right:8px;vertical-align:middle;"></span>
                  <span style="font-size:15px;font-weight:600;letter-spacing:0.4px;color:#26251f;vertical-align:middle;">OpenBadminton</span>
                </td>
                <td align="right" style="font-size:12px;color:#8a8578;letter-spacing:0.6px;">公开比赛数据</td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- body -->
        <tr>
          <td style="padding:36px 32px 8px 32px;">
            <p style="margin:0 0 10px 0;font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:#8a8578;">邮箱验证</p>
            <h1 style="margin:0 0 18px 0;font-size:24px;line-height:1.35;font-weight:600;color:#171712;">你的验证码</h1>
            <p style="margin:0;font-size:15px;line-height:1.75;color:#4a463c;">在下方输入这串数字完成验证。验证码只对应这一次请求，转发给他人无效。</p>
          </td>
        </tr>

        <!-- code -->
        <tr>
          <td style="padding:26px 32px 6px 32px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f7f5f0;border:1px dashed #d8d2c4;border-radius:10px;">
              <tr>
                <td align="center" style="padding:28px 16px;">
                  <div style="font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,'Liberation Mono',monospace;font-size:34px;line-height:1;font-weight:600;letter-spacing:12px;color:#14352b;text-indent:12px;white-space:nowrap;-webkit-user-select:all;user-select:all;">{{code}}</div>
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- note -->
        <tr>
          <td style="padding:24px 32px 0 32px;">
            <p style="margin:0;font-size:13.5px;line-height:1.8;color:#6a6558;">验证码 {{minutes}} 分钟内有效，仅可使用一次。如果你没有发起过这个请求，忽略这封邮件即可，你的账号不会有任何变化。</p>
          </td>
        </tr>

        <!-- divider -->
        <tr>
          <td style="padding:28px 32px 0 32px;">
            <div style="height:1px;background-color:#efeae1;"></div>
          </td>
        </tr>

        <!-- footer -->
        <tr>
          <td style="padding:18px 32px 30px 32px;">
            <p style="margin:0 0 6px 0;font-size:12px;line-height:1.7;color:#8a8578;">本邮件由系统自动发送，请勿回复。</p>
            <p style="margin:0;font-size:12px;line-height:1.7;color:#a8a294;">OpenBadminton · 公开羽毛球比赛数据 · 每一场都能查到出处</p>
          </td>
        </tr>

      </table>

    </td>
  </tr>
</table>
</body>
</html>`

// codeBody fills the template. strings.Replacer rather than Sprintf: the
// markup contains percent signs.
func (m smtpMailer) codeBody(tmpl, code string) string {
	ttl := m.codeTTL
	if ttl == 0 {
		ttl = otpTTL
	}
	return strings.NewReplacer("{{code}}", code,
		"{{minutes}}", strconv.Itoa(int(ttl.Minutes()))).Replace(tmpl)
}

func (m smtpMailer) SendCode(ctx context.Context, email, code string) error {
	msg := m.message(email, code)
	ctx, cancel := context.WithTimeout(ctx, smtpTimeout)
	defer cancel()
	var d net.Dialer
	addr := net.JoinHostPort(m.host, m.port)
	var conn net.Conn
	var err error
	if m.tls == smtpTLSImplicit {
		td := tls.Dialer{NetDialer: &d, Config: smtpTLSConfig(m.host)}
		conn, err = td.DialContext(ctx, "tcp", addr)
	} else {
		conn, err = d.DialContext(ctx, "tcp", addr)
	}
	if err != nil {
		return err
	}
	deadline, _ := ctx.Deadline()
	_ = conn.SetDeadline(deadline)
	c, err := smtp.NewClient(conn, m.host)
	if err != nil {
		conn.Close()
		return err
	}
	defer c.Close()
	// With an implicit-TLS connection the session is already encrypted.
	// Otherwise STARTTLS is mandatory: a stripped EHLO must not make the code
	// travel in clear. SMTP_TLS=none is accepted only for a loopback relay.
	if m.tls != smtpTLSImplicit {
		if ok, _ := c.Extension("STARTTLS"); ok {
			if err := c.StartTLS(smtpTLSConfig(m.host)); err != nil {
				return err
			}
		} else if m.tls != smtpTLSNone {
			return fmt.Errorf("SMTP server %s does not offer STARTTLS; refusing to send in clear", m.host)
		}
	}
	if m.user != "" {
		if err := m.auth(c, m.host); err != nil {
			return err
		}
	}
	if err := c.Mail(m.from); err != nil {
		return err
	}
	if err := c.Rcpt(email); err != nil {
		return err
	}
	wc, err := c.Data()
	if err != nil {
		return err
	}
	if _, err := wc.Write([]byte(msg)); err != nil {
		return err
	}
	if err := wc.Close(); err != nil {
		return err
	}
	return c.Quit()
}

// message builds a multipart/alternative mail: a plain-text part for text
// clients and the styled part for everyone else. Both carry the code.
func (m smtpMailer) message(email, code string) string {
	boundary := "ob-" + randomString(base62, 24)
	text := m.codeBody(codeText, code)
	html := m.codeBody(codeHTML, code)
	var b strings.Builder
	b.WriteString("From: " + m.from + "\r\nTo: " + email + "\r\nSubject: " + codeSubject)
	b.WriteString("\r\nDate: " + time.Now().UTC().Format(time.RFC1123Z))
	b.WriteString("\r\nMIME-Version: 1.0")
	b.WriteString("\r\nContent-Type: multipart/alternative; boundary=\"" + boundary + "\"")
	b.WriteString("\r\n\r\n--" + boundary + "\r\n")
	b.WriteString("Content-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n")
	b.WriteString(text)
	b.WriteString("\r\n--" + boundary + "\r\n")
	b.WriteString("Content-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n")
	b.WriteString(html)
	b.WriteString("\r\n--" + boundary + "--\r\n")
	return b.String()
}

// auth authenticates with whichever mechanism the server advertises. AUTH
// PLAIN is the default; some Chinese providers, Tencent Cloud SES among them,
// list only AUTH LOGIN, which net/smtp does not implement.
func (m smtpMailer) auth(c *smtp.Client, host string) error {
	_, params := c.Extension("AUTH")
	mechs := strings.ToUpper(params)
	switch {
	case strings.Contains(mechs, "PLAIN"):
		return c.Auth(smtp.PlainAuth("", m.user, m.pass, host))
	case strings.Contains(mechs, "LOGIN"):
		if err := c.Auth(loginAuth{user: m.user, pass: m.pass}); err != nil {
			return err
		}
		return nil
	default:
		return fmt.Errorf("SMTP server %s offers no supported AUTH mechanism (%q)", host, strings.TrimSpace(params))
	}
}

// loginAuth implements the AUTH LOGIN challenge/response exchange.
type loginAuth struct{ user, pass string }

func (a loginAuth) Start(*smtp.ServerInfo) (string, []byte, error) {
	return "LOGIN", nil, nil
}

func (a loginAuth) Next(fromServer []byte, more bool) ([]byte, error) {
	if !more {
		return nil, nil
	}
	if strings.Contains(strings.ToLower(string(fromServer)), "user") {
		return []byte(a.user), nil
	}
	return []byte(a.pass), nil
}

func isLoopback(host string) bool {
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}
