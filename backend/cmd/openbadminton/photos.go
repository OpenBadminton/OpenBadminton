package main

import (
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

// photos serves the player portraits that main.person.photo_url points at.
//
// The column holds an absolute path ("/photos/80402.jpg"), not an absolute URL:
// the release README tells a host to serve photos/ from the site root, and this
// server does the same. The directory is backend/data/assets/photos in the repo
// (the output of data/tools/photos.py) and photos/ next to the dump in a release.
type photos struct{ dir string }

func (p photos) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimPrefix(r.URL.Path, "/photos/")
	// A portrait is one flat file name. Anything else — a subdirectory, a dotfile,
	// an empty name — is a 404 and never an index.html fallback: the SPA returning
	// HTML for a .jpg gives the browser a file it cannot decode while claiming
	// success, and the prefix check keeps a request from escaping the directory.
	if name == "" || name != filepath.Base(name) || strings.HasPrefix(name, ".") {
		http.NotFound(w, r)
		return
	}
	full := filepath.Join(p.dir, name)
	st, err := os.Stat(full)
	if err != nil || st.IsDir() {
		http.NotFound(w, r)
		return
	}
	if ct := mime.TypeByExtension(filepath.Ext(name)); ct != "" {
		w.Header().Set("Content-Type", ct)
	}
	// A rebuilt portrait keeps its URL, so a max-age here would pin the old crop
	// in every browser for as long as it lives. no-cache still lets the browser
	// keep the bytes; it just revalidates, and ServeFile answers 304 from
	// Last-Modified when the file has not changed.
	w.Header().Set("Cache-Control", "no-cache")
	http.ServeFile(w, r, full)
}

// resolvePhotos locates the portrait directory: the flag, then OB_PHOTOS, then
// photos/ and backend/data/assets/photos from the working directory and the
// binary's directory upwards. An empty result means "no portraits here", and the
// router still owns /photos/* so the answer is a plain 404 rather than the SPA.
func resolvePhotos(flagValue string) string {
	for _, c := range []string{flagValue, os.Getenv("OB_PHOTOS")} {
		if c == "" {
			continue
		}
		if abs, err := filepath.Abs(c); err == nil && isDir(abs) {
			return abs
		}
	}
	starts := []string{"."}
	if exe, err := os.Executable(); err == nil {
		starts = append(starts, filepath.Dir(exe))
	}
	for _, start := range starts {
		dir, err := filepath.Abs(start)
		if err != nil {
			continue
		}
		for {
			for _, rel := range []string{"photos", "backend/data/assets/photos"} {
				if cand := filepath.Join(dir, rel); isDir(cand) {
					return cand
				}
			}
			parent := filepath.Dir(dir)
			if parent == dir {
				break
			}
			dir = parent
		}
	}
	return ""
}

func isDir(path string) bool {
	st, err := os.Stat(path)
	return err == nil && st.IsDir()
}
