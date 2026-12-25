package records

import (
	"context"
	"crypto/hmac"
	"database/sql"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"time"

	_ "modernc.org/sqlite"
)

// This private local volume belongs to the single web service, not the
// replaceable results snapshot. Only digests, never bearer tokens, go to disk.
type webSessions struct {
	db   *sql.DB
	path string
	file os.FileInfo
}

const sessionSchema = `
CREATE TABLE store (version INTEGER PRIMARY KEY CHECK(version=1), binding BLOB NOT NULL);
CREATE TABLE sessions (
 digest BLOB PRIMARY KEY CHECK(length(digest)=32),
 email TEXT NOT NULL,
 expires INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX session_expiry ON sessions(expires);`

var errSessionDB = errors.New("invalid or unavailable web session store")

// InitAccountSessions is a one-time provisioning step, never a server fallback.
func InitAccountSessions() error {
	s := newAccountService()
	s.secret = []byte(os.Getenv("OB_ACCOUNT_SECRET"))
	s.origin = os.Getenv("OB_ACCOUNT_ORIGIN")
	u, err := url.Parse(s.origin)
	if len(s.secret) < 32 || err != nil || u.Hostname() == "" || s.origin != "https://"+u.Host {
		return errSessionDB
	}
	store, err := s.openWebSessions(os.Getenv("OB_ACCOUNT_SESSION_DB"), true)
	if err != nil {
		return errSessionDB
	}
	return store.db.Close()
}

func sessionDirectoryOK(path string) bool {
	dir, err := os.Lstat(filepath.Dir(path))
	return filepath.IsAbs(path) && filepath.Clean(path) == path && err == nil && dir.IsDir() && dir.Mode().Perm() == 0700
}

// An open SQLite handle can outlive an unmounted or replaced database. Fail
// closed rather than accepting sign-ins on a detached copy of the store.
func (s *webSessions) available() bool {
	if s == nil || !sessionDirectoryOK(s.path) {
		return false
	}
	info, err := os.Lstat(s.path)
	return err == nil && info.Mode().IsRegular() && info.Mode().Perm() == 0600 && info.Size() > 0 && os.SameFile(s.file, info)
}

func (s *accountService) openWebSessions(path string, provision bool) (*webSessions, error) {
	if !sessionDirectoryOK(path) {
		return nil, errSessionDB
	}
	if provision {
		f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_RDWR, 0600)
		if err != nil {
			return nil, errSessionDB
		}
		if err := f.Close(); err != nil {
			return nil, err
		}
	}
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Mode().Perm() != 0600 {
		return nil, errSessionDB
	}
	u := url.URL{Scheme: "file", Path: path, RawQuery: "mode=rw&_pragma=busy_timeout(2500)&_pragma=synchronous(FULL)&_pragma=secure_delete(ON)"}
	db, err := sql.Open("sqlite", u.String())
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	store := &webSessions{db: db, path: path, file: info}
	if err := store.check(s.mac("web-session-store-v1", s.origin), provision); err != nil || !store.available() {
		db.Close()
		return nil, errSessionDB
	}
	return store, nil
}

func (s *webSessions) check(binding []byte, provision bool) error {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if provision {
		if _, err := tx.ExecContext(ctx, sessionSchema); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO store VALUES (1,?)`, binding); err != nil {
			return err
		}
		return tx.Commit()
	}
	var found []byte
	var result string
	if err := tx.QueryRowContext(ctx, `SELECT binding FROM store WHERE version=1`).Scan(&found); err != nil || !hmac.Equal(binding, found) {
		return errSessionDB
	}
	if err := tx.QueryRowContext(ctx, `PRAGMA quick_check`).Scan(&result); err != nil || result != "ok" {
		return errSessionDB
	}
	// Exercise the actual journal and table before serving. Never commit the probe.
	if _, err := tx.ExecContext(ctx, `INSERT INTO sessions(digest,email,expires) VALUES (zeroblob(32),'',0)`); err != nil {
		return err
	}
	return tx.Rollback()
}

func (s *webSessions) replace(ctx context.Context, old, key [32]byte, email string, now time.Time) error {
	if !s.available() {
		return errSessionDB
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, `DELETE FROM sessions WHERE digest=? OR expires<=?`, old[:], now.UnixNano()); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO sessions(digest,email,expires) VALUES(?,?,?)`, key[:], email, now.Add(accountSessionTTL).UnixNano()); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *webSessions) lookup(ctx context.Context, key [32]byte, now time.Time) (string, error) {
	if !s.available() {
		return "", errSessionDB
	}
	var email string
	err := s.db.QueryRowContext(ctx, `SELECT email FROM sessions WHERE digest=? AND expires>?`, key[:], now.UnixNano()).Scan(&email)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return email, err
}

func (s *webSessions) revoke(ctx context.Context, key [32]byte) error {
	if !s.available() {
		return errSessionDB
	}
	_, err := s.db.ExecContext(ctx, `DELETE FROM sessions WHERE digest=?`, key[:])
	return err
}
