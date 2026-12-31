package records

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
)

func annotationStorePath(t *testing.T) string {
	t.Helper()
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err = os.Chmod(dir, 0700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, annotationDBName)
	t.Setenv(annotationDBEnv, path)
	return path
}

func requireAnnotationDB(t *testing.T) *annotationStore {
	t.Helper()
	s, err := OpenAnnotationStoreFromEnv()
	if err != nil || !s.available() {
		t.Fatalf("open annotation DB: %v", err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}

func refuseAnnotationDB(t *testing.T) {
	t.Helper()
	if s, err := OpenAnnotationStoreFromEnv(); err == nil || s != nil {
		s.Close()
		t.Fatal("accepted invalid configured store")
	}
	if err := InitAccountAnnotations(); err == nil {
		t.Fatal("unexpected provisioning")
	}
}

func TestAnnotationStoreProvisionAndReopen(t *testing.T) {
	path := annotationStorePath(t)
	if s, err := OpenAnnotationStoreFromEnv(); err == nil || s != nil {
		t.Fatal("server provisioned missing DB")
	}
	if _, err := os.Lstat(path); !os.IsNotExist(err) {
		t.Fatal("server created a file")
	}
	if err := InitAccountAnnotations(); err != nil {
		t.Fatal(err)
	}
	info, err := os.Lstat(path)
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatal("unsafe database mode")
	}
	s := requireAnnotationDB(t)
	var mode string
	if err = s.db.QueryRow(`PRAGMA journal_mode`).Scan(&mode); err != nil || mode != "delete" {
		t.Fatal("not a rollback journal")
	}
	for name, want := range map[string]int{"user_version": 1, "application_id": 0x4f42414e, "synchronous": 2} {
		var got int
		if err = s.db.QueryRow("PRAGMA " + name).Scan(&got); err != nil || got != want {
			t.Fatalf("%s=%d", name, got)
		}
	}
	if _, err = s.db.Exec(`INSERT INTO annotations VALUES('test-owner','test-key','gold',10.25,1,x'01',x'02')`); err != nil {
		t.Fatal(err)
	}
	for _, stmt := range []string{`UPDATE annotations SET sealed=NULL`, `UPDATE annotations SET sealed=x'03'`, `DELETE FROM annotations`, `INSERT OR REPLACE INTO annotations VALUES('test-owner','test-key','gold',10.25,1,x'01',NULL)`} {
		if _, err = s.db.Exec(stmt); err == nil {
			t.Fatalf("seal lost via %s", stmt)
		}
	}
	tx, err := s.db.BeginTx(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if _, err = tx.Exec(`UPDATE annotations SET revision=2,answer=x'03'`); err != nil {
		t.Fatal(err)
	}
	if !s.available() {
		t.Fatal("valid private journal rejected before commit")
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	if err = InitAccountAnnotations(); err == nil {
		t.Fatal("second initialization succeeded")
	}
	s = requireAnnotationDB(t)
	var count int
	if err = s.db.QueryRow(`SELECT count(*) FROM annotations WHERE revision=2 AND answer=x'03' AND sealed=x'02'`).Scan(&count); err != nil || count != 1 {
		t.Fatalf("lost original data: %v", err)
	}
	if err = s.db.QueryRow(`SELECT count(*) FROM annotations`).Scan(&count); err != nil || count != 1 {
		t.Fatal("startup probe left a row")
	}
}

func TestAnnotationStoreRefusesUnsafePaths(t *testing.T) {
	path := annotationStorePath(t)
	dir := filepath.Dir(path)
	if err := os.Unsetenv(annotationDBEnv); err != nil {
		t.Fatal(err)
	}
	if s, err := OpenAnnotationStoreFromEnv(); s != nil || err != nil {
		t.Fatal("unconfigured store should stay disabled")
	}
	for _, bad := range []string{"", annotationDBName, filepath.Join(dir, "other.db"), dir + "/./" + annotationDBName} {
		t.Setenv(annotationDBEnv, bad)
		refuseAnnotationDB(t)
	}
	t.Setenv(annotationDBEnv, path)
	if err := os.Chmod(dir, 0755); err != nil {
		t.Fatal(err)
	}
	refuseAnnotationDB(t)
	if err := os.Chmod(dir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "unrelated"), []byte("x"), 0600); err != nil {
		t.Fatal(err)
	}
	refuseAnnotationDB(t)
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("nonempty directory was modified")
	}
	bad := bytes.Repeat([]byte("not a database"), 50)
	if err := os.WriteFile(path, bad, 0600); err != nil {
		t.Fatal(err)
	}
	refuseAnnotationDB(t)
	if got, err := os.ReadFile(path); err != nil || !bytes.Equal(got, bad) {
		t.Fatal("damaged file was changed")
	}
}

func TestAnnotationStoreRejectsReplacementAndLinks(t *testing.T) {
	path := annotationStorePath(t)
	if err := InitAccountAnnotations(); err != nil {
		t.Fatal(err)
	}
	s := requireAnnotationDB(t)
	if err := os.Chmod(path, 0644); err != nil {
		t.Fatal(err)
	}
	if s.available() {
		t.Fatal("unsafe permissions accepted")
	}
	refuseAnnotationDB(t)
	if err := os.Chmod(path, 0600); err != nil {
		t.Fatal(err)
	}
	if !s.available() {
		t.Fatal("private file unavailable")
	}
	other := annotationStorePath(t)
	if err := InitAccountAnnotations(); err != nil {
		t.Fatal(err)
	}
	s.path = other
	if s.available() {
		t.Fatal("detached store accepted")
	}
	linked := annotationStorePath(t)
	if err := os.Symlink(other, linked); err != nil {
		t.Fatal(err)
	}
	refuseAnnotationDB(t)
	alias := annotationStorePath(t)
	if err := os.Link(other, alias); err != nil {
		t.Fatal(err)
	}
	refuseAnnotationDB(t)
}

func TestAnnotationStoreRejectsUnsafeSidecar(t *testing.T) {
	path := annotationStorePath(t)
	if err := InitAccountAnnotations(); err != nil {
		t.Fatal(err)
	}
	s := requireAnnotationDB(t)
	if err := os.Symlink(path, path+"-journal"); err != nil {
		t.Fatal(err)
	}
	if s.available() {
		t.Fatal("accepted linked rollback journal")
	}
	refuseAnnotationDB(t)
}

func TestAnnotationStoreRejectsChangedSchema(t *testing.T) {
	for _, stmt := range []string{`PRAGMA user_version=2`, `PRAGMA application_id=0`, `DROP TRIGGER preserve_seal`, `DROP TABLE annotations`} {
		t.Run(stmt, func(t *testing.T) {
			annotationStorePath(t)
			if err := InitAccountAnnotations(); err != nil {
				t.Fatal(err)
			}
			s := requireAnnotationDB(t)
			if _, err := s.db.Exec(stmt); err != nil {
				t.Fatal(err)
			}
			if err := s.Close(); err != nil {
				t.Fatal(err)
			}
			refuseAnnotationDB(t)
		})
	}
}
