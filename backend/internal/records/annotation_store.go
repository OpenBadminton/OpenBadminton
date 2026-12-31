package records

import (
	"context"
	"database/sql"
	"errors"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"syscall"
	"time"

	_ "modernc.org/sqlite"
)

// Account annotations are independent of both login sessions and replaceable
// results snapshots. Only the offline initializer may create this database.
const (
	annotationDBEnv   = "OB_ACCOUNT_ANNOTATION_DB"
	annotationDBName  = "annotations.sqlite"
	annotationAppID   = 0x4f42414e // OBAN
	annotationVersion = 1
	annotationTable   = `CREATE TABLE annotations (
 owner TEXT NOT NULL,
 recording_key TEXT NOT NULL,
 mode TEXT NOT NULL CHECK(mode IN ('gold','review')),
 duration REAL NOT NULL CHECK(duration>0),
 revision INTEGER NOT NULL CHECK(revision>=1),
 answer BLOB NOT NULL,
 sealed BLOB,
 PRIMARY KEY(owner,recording_key,mode)
) WITHOUT ROWID`
	annotationSeal = `CREATE TRIGGER preserve_seal BEFORE UPDATE ON annotations
 WHEN OLD.sealed IS NOT NULL AND (NEW.sealed IS NOT OLD.sealed OR NEW.owner IS NOT OLD.owner
 OR NEW.recording_key IS NOT OLD.recording_key OR NEW.mode IS NOT OLD.mode)
 BEGIN SELECT RAISE(ABORT,'immutable seal'); END`
	annotationKeep = `CREATE TRIGGER keep_seal BEFORE DELETE ON annotations
 WHEN OLD.sealed IS NOT NULL BEGIN SELECT RAISE(ABORT,'immutable seal'); END`
)

var errAnnotationDB = errors.New("invalid or unavailable annotation store")

type annotationStore struct {
	db        *sql.DB
	path      string
	dir, file os.FileInfo
}

func annotationDirectory(path string) (os.FileInfo, error) {
	if !filepath.IsAbs(path) || filepath.Clean(path) != path || filepath.Base(path) != annotationDBName {
		return nil, errAnnotationDB
	}
	parent := filepath.Dir(path)
	real, err := filepath.EvalSymlinks(parent)
	if err != nil || real != parent {
		return nil, errAnnotationDB
	}
	info, err := os.Lstat(parent)
	if err != nil || !info.IsDir() || info.Mode().Perm() != 0700 {
		return nil, errAnnotationDB
	}
	stat, ok := info.Sys().(*syscall.Stat_t)
	if !ok || int(stat.Uid) != os.Geteuid() {
		return nil, errAnnotationDB
	}
	return info, nil
}

func annotationFile(info os.FileInfo) bool {
	stat, ok := info.Sys().(*syscall.Stat_t)
	return ok && int(stat.Uid) == os.Geteuid() && stat.Nlink == 1 && info.Mode().IsRegular() && info.Mode().Perm() == 0600
}

// A valid rollback journal may be needed after a crash. Never follow a
// substituted sidecar or switch a database from another journaling mode.
func annotationSidecarsOK(path string) bool {
	for _, suffix := range []string{"-journal", "-wal", "-shm"} {
		info, err := os.Lstat(path + suffix)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil || suffix != "-journal" || !annotationFile(info) {
			return false
		}
	}
	return true
}

func (s *annotationStore) available() bool {
	if s == nil {
		return false
	}
	dir, err := annotationDirectory(s.path)
	if err != nil || !os.SameFile(dir, s.dir) {
		return false
	}
	info, err := os.Lstat(s.path)
	return err == nil && annotationFile(info) && info.Size() > 0 && os.SameFile(info, s.file) && annotationSidecarsOK(s.path)
}

func (s *annotationStore) Close() error {
	if s == nil {
		return nil
	}
	return s.db.Close()
}

// InitAccountAnnotations requires a new, empty private directory. Failed or
// interrupted provisioning never authorizes another attempt over existing data.
func InitAccountAnnotations() error {
	path := os.Getenv(annotationDBEnv)
	dir, err := annotationDirectory(path)
	if err != nil {
		return errAnnotationDB
	}
	d, err := os.Open(filepath.Dir(path))
	if err != nil {
		return errAnnotationDB
	}
	defer d.Close()
	actual, err := d.Stat()
	if err != nil || !os.SameFile(actual, dir) {
		return errAnnotationDB
	}
	if _, err = d.Readdirnames(1); err != io.EOF {
		return errAnnotationDB
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_RDWR, 0600)
	if err != nil {
		return errAnnotationDB
	}
	created, err := f.Stat()
	if closeErr := f.Close(); err != nil || closeErr != nil {
		return errAnnotationDB
	}
	store, err := openAnnotationDB(path, created)
	if err != nil {
		return errAnnotationDB
	}
	if store.Close() != nil || d.Sync() != nil {
		return errAnnotationDB
	}
	return nil
}

// OpenAnnotationStoreFromEnv returns nil only for a deliberately unconfigured
// store. A configured blank, missing, incompatible or damaged store is an error.
func OpenAnnotationStoreFromEnv() (*annotationStore, error) {
	path, set := os.LookupEnv(annotationDBEnv)
	if !set {
		return nil, nil
	}
	return openAnnotationDB(path, nil)
}

func openAnnotationDB(path string, created os.FileInfo) (*annotationStore, error) {
	dir, err := annotationDirectory(path)
	if err != nil {
		return nil, errAnnotationDB
	}
	info, err := os.Lstat(path)
	if err != nil || !annotationFile(info) || !annotationSidecarsOK(path) {
		return nil, errAnnotationDB
	}
	if created != nil {
		if !os.SameFile(created, info) || info.Size() != 0 {
			return nil, errAnnotationDB
		}
	} else if info.Size() == 0 {
		return nil, errAnnotationDB
	}
	u := url.URL{Scheme: "file", Path: path, RawQuery: "mode=rw&_txlock=immediate&_pragma=busy_timeout(2500)&_pragma=synchronous(FULL)&_pragma=secure_delete(ON)&_pragma=recursive_triggers(ON)&_pragma=trusted_schema(OFF)"}
	db, err := sql.Open("sqlite", u.String())
	if err != nil {
		return nil, errAnnotationDB
	}
	db.SetMaxOpenConns(1)
	s := &annotationStore{db: db, path: path, dir: dir, file: info}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if created != nil {
		if err = s.provision(ctx); err != nil {
			db.Close()
			return nil, errAnnotationDB
		}
	}
	if err = s.check(ctx); err != nil || !s.available() {
		db.Close()
		return nil, errAnnotationDB
	}
	return s, nil
}

func (s *annotationStore) provision(ctx context.Context) error {
	if _, err := s.db.ExecContext(ctx, `PRAGMA journal_mode=DELETE`); err != nil {
		return err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, stmt := range []string{annotationTable, annotationSeal, annotationKeep, `PRAGMA application_id=0x4f42414e`, `PRAGMA user_version=1`} {
		if _, err = tx.ExecContext(ctx, stmt); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *annotationStore) check(ctx context.Context) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for pragma, want := range map[string]int{"application_id": annotationAppID, "user_version": annotationVersion, "synchronous": 2, "recursive_triggers": 1} {
		var got int
		if err = tx.QueryRowContext(ctx, "PRAGMA "+pragma).Scan(&got); err != nil || got != want {
			return errAnnotationDB
		}
	}
	var mode, result string
	if err = tx.QueryRowContext(ctx, `PRAGMA journal_mode`).Scan(&mode); err != nil || mode != "delete" {
		return errAnnotationDB
	}
	var total, matched int
	if err = tx.QueryRowContext(ctx, `SELECT count(*), count(*) FILTER(WHERE sql IN (?,?,?)) FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*'`, annotationTable, annotationSeal, annotationKeep).Scan(&total, &matched); err != nil || total != 3 || matched != 3 {
		return errAnnotationDB
	}
	if err = tx.QueryRowContext(ctx, `PRAGMA quick_check`).Scan(&result); err != nil || result != "ok" {
		return errAnnotationDB
	}
	// Exercise the real rollback journal without committing a record, even on
	// the very first startup. Never repair, migrate or recreate a missing table.
	if _, err = tx.ExecContext(ctx, `INSERT INTO annotations(owner,recording_key,mode,duration,revision,answer) VALUES ('',hex(randomblob(32)),'review',1,1,x'')`); err != nil {
		return err
	}
	return tx.Rollback()
}
