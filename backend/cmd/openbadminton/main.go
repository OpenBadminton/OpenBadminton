// open-badminton · single-process service
//
//	Record side (internal/records) + video analysis (internal/video) behind one port:
//
//	  /api/persons|matches|events|competitions|seasons|draws|venues|model|schema|
//	       examples|overview|types|search|coverage|health, /api, /llms.txt  → record side
//	  /v1/*  (stable public contract, docs/api-v1.md)               → record side
//	  /api/account/*                                             → first-party sessions
//	  /api/jobs*, /media/*                                        → video side
//	  /photos/*                                                   → player portraits
//	  everything else                                             → frontend/dist static
//
// Standard library only.
package main

import (
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"openbadminton/backend/internal/records"
	"openbadminton/backend/internal/video"
)

func main() {
	addr := flag.String("addr", "127.0.0.1:8891", "listen address")
	schemaDir := flag.String("schema", "", "sim schema directory (default backend/sim/schema/0.1.0)")
	specDir := flag.String("spec", "", "spec directory (default backend/spec); discovered automatically")
	dbURL := flag.String("db", "", "PostgreSQL connection setting (overrides OB_DATABASE_URL; one is required)")
	webDir := flag.String("web", "", "frontend build output directory (default frontend/dist, discovered automatically)")
	runsDir := flag.String("runs", "./runs", "job output directory (default ./runs, i.e. backend/runs)")
	visionDir := flag.String("vision", "", "vision directory (default backend/vision); discovered automatically")
	pythonBin := flag.String("python", "", "python used to run the pipeline (default <vision>/.venv/bin/python)")
	sample := flag.String("sample", os.Getenv("OB_SAMPLE"), "sample clip for /api/jobs/sample (omit to disable the endpoint)")
	photosDir := flag.String("photos", "", "player portrait directory (default backend/data/assets/photos, or photos/ beside the release dump)")
	videoOn := flag.Bool("video", true, "serve the video side (/api/jobs*, /media/*); -video=false answers 404 there, for public deployments")
	accountOnly := flag.Bool("account-only", false, "local accounttest build only: serve accounts and -web without PostgreSQL or video")
	flag.Parse()

	account, err := records.NewAccountHandler(*addr)
	if err != nil {
		log.Fatal(err)
	}
	if *accountOnly {
		if os.Getenv("OB_ACCOUNT_MODE") != "local" || *webDir == "" {
			log.Fatal("-account-only requires local account mode and explicit -web")
		}
		serve(*addr, &router{account: account, records: http.NotFoundHandler(), video: video.New("", *webDir, "", "", "")})
		return
	}
	if err := records.CheckAuthConfig(); err != nil {
		log.Fatalf("%v (set OB_DEV=1 for local development)", err)
	}
	app, err := records.LoadApp(*schemaDir, *specDir, *webDir, *dbURL)
	if err != nil {
		log.Fatalf("load schema: %v", err)
	}
	web := app.WebDir()
	if _, err := os.Stat(web + "/index.html"); err != nil {
		log.Printf("note: %s has no index.html yet; build the frontend first (make build-web)", web)
	}
	log.Printf("%s", app.Describe())

	// A visibility change or a finished import should not require a restart.
	// The swap is atomic, so requests in flight keep the old snapshot.
	hup := make(chan os.Signal, 1)
	signal.Notify(hup, syscall.SIGHUP)
	go func() {
		for range hup {
			if err := app.ReloadRecords(); err != nil {
				log.Printf("reload records: %v", err)
				continue
			}
			log.Printf("records reloaded: %s", app.Describe())
		}
	}()

	photoDir := resolvePhotos(*photosDir)
	if photoDir == "" {
		log.Printf("note: no portrait directory found; /photos/* answers 404 (run data/tools/photos.py, or pass -photos)")
	}

	vision := resolveVision(*visionDir)
	vid := video.New(*runsDir, web, vision, *pythonBin, *sample)
	if *videoOn {
		vid.Start()
	} else {
		log.Printf("video side disabled (-video=false): /api/jobs* and /media/* answer 404")
	}

	log.Printf("web=%s runs=%s vision=%s photos=%s", web, *runsDir, vision, photoDir)
	serve(*addr, &router{account: account, records: app.APIHandler(), video: vid, videoOn: *videoOn, photos: photos{dir: photoDir}})
}

func serve(addr string, rt *router) {
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		log.Fatalf("listen on %s: %v", addr, err)
	}
	url := "http://" + addr + "/"
	fmt.Printf("LISTENING %s\n", url)
	log.Printf("open-badminton listening on %s", url)
	// Header and idle timeouts only: video uploads and media streams are
	// long-lived, so /v1 sets its own per-request read/write deadlines.
	srv := &http.Server{Handler: rt, ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 120 * time.Second}
	if err := srv.Serve(ln); err != nil {
		log.Fatal(err)
	}
}

// resolveVision locates vision/: the flag wins, otherwise try the candidates
// below relative to the working directory.
func resolveVision(flagValue string) string {
	if flagValue != "" {
		return flagValue
	}
	for _, c := range []string{"vision", "backend/vision", "../backend/vision", "../vision"} {
		if st, err := os.Stat(c); err == nil && st.IsDir() {
			return c
		}
	}
	return "vision"
}

// Keep cookie-based accounts outside the public API and its CORS middleware.
type router struct {
	account http.Handler
	records http.Handler
	video   *video.Server
	videoOn bool
	photos  photos
}

func (rt *router) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	p := r.URL.Path
	switch {
	case p == "/api/account" || strings.HasPrefix(p, "/api/account/"):
		rt.account.ServeHTTP(w, r)
	case p == "/api/jobs" || strings.HasPrefix(p, "/api/jobs/") || strings.HasPrefix(p, "/media/"):
		if !rt.videoOn {
			http.NotFound(w, r)
			return
		}
		rt.video.ServeHTTP(w, r)
	case p == "/llms.txt" || p == "/api" || strings.HasPrefix(p, "/api/") || p == "/v1" || strings.HasPrefix(p, "/v1/"):
		rt.records.ServeHTTP(w, r)
	case p == "/photos" || strings.HasPrefix(p, "/photos/"):
		rt.photos.ServeHTTP(w, r)
	default:
		rt.video.Static(w, r)
	}
}
