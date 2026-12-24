package video

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

// Job 是一次分析。它落在 runs/<id>/ 里：video.mp4、job.json、progress.json、
// result.json、tracks.json、model.json、analysis.log。
type Job struct {
	ID        string          `json:"id"`
	Kind      string          `json:"kind"` // sample | upload
	Name      string          `json:"name"`
	CreatedAt time.Time       `json:"created_at"`
	StartedAt *time.Time      `json:"started_at,omitempty"`
	EndedAt   *time.Time      `json:"ended_at,omitempty"`
	Status    string          `json:"status"` // queued | running | done | failed
	Error     string          `json:"error,omitempty"`
	ExitCode  int             `json:"exit_code"`
	PID       int             `json:"pid,omitempty"`
	ElapsedS  float64         `json:"elapsed_s"`
	LogTail   []string        `json:"log_tail,omitempty"`
	VideoURL  string          `json:"video_url"`
	Result    json.RawMessage `json:"result,omitempty"`
	Progress  json.RawMessage `json:"progress,omitempty"`

	dir string
	// mu guards every exported field above; the worker writes them while
	// handlers read them. Read through snapshot(), write under lock.
	mu sync.Mutex
}

// jobMu guards Server.jobs and serializes job.json writes.
var jobMu sync.Mutex

// snapshot returns a copy of j that is safe to read or marshal without locks.
// LogTail is copied; Result, Progress, StartedAt and EndedAt are shared with j,
// which is safe because writers only ever replace them, never mutate them.
func (j *Job) snapshot() *Job {
	j.mu.Lock()
	defer j.mu.Unlock()
	return &Job{
		ID: j.ID, Kind: j.Kind, Name: j.Name, CreatedAt: j.CreatedAt,
		StartedAt: j.StartedAt, EndedAt: j.EndedAt, Status: j.Status, Error: j.Error,
		ExitCode: j.ExitCode, PID: j.PID, ElapsedS: j.ElapsedS,
		LogTail: append([]string(nil), j.LogTail...), VideoURL: j.VideoURL,
		Result: j.Result, Progress: j.Progress, dir: j.dir,
	}
}

// update applies f to j under its lock.
func (j *Job) update(f func(j *Job)) {
	j.mu.Lock()
	defer j.mu.Unlock()
	f(j)
}

func (s *Server) jobDir(id string) string { return filepath.Join(s.runs, id) }

func (s *Server) saveJob(j *Job) {
	// Snapshot under jobMu so concurrent saves reach disk in snapshot order.
	// Lock order is jobMu -> j.mu; nothing takes them the other way.
	jobMu.Lock()
	defer jobMu.Unlock()
	c := j.snapshot()
	b, _ := json.MarshalIndent(c, "", " ")
	_ = os.WriteFile(filepath.Join(j.dir, "job.json"), b, 0o644)
}

func (s *Server) getJob(id string) *Job {
	jobMu.Lock()
	defer jobMu.Unlock()
	if j, ok := s.jobs[id]; ok {
		return j
	}
	// 盘上有的（上一次进程留下的）也认
	b, err := os.ReadFile(filepath.Join(s.jobDir(id), "job.json"))
	if err != nil {
		return nil
	}
	var j Job
	if json.Unmarshal(b, &j) != nil {
		return nil
	}
	j.dir = s.jobDir(id)
	// 上一次进程留下的记录：状态还写着 running/queued，但那个进程已经不在了。
	// 盘上有 result.json 就说明当时跑完了；没有则那次没跑出结果。
	// 只在「刚把它从盘上读进来」这一处认一次 —— 不能放进 refresh()：
	//   refresh() 每个请求都会跑，而重跑一个已有 result.json 的 job 时，刚排上队就会被
	//   refresh() 翻成 done，页面把上一轮的旧结果当新的显示出来。
	if j.Status == "running" || j.Status == "queued" {
		if _, err := os.Stat(filepath.Join(j.dir, "result.json")); err == nil {
			j.Status = "done"
		} else {
			j.Status = "failed"
			if j.Error == "" {
				j.Error = "上一次进程结束时这次分析还没跑出结果"
			}
		}
	}
	s.jobs[id] = &j
	return &j
}

func (s *Server) refresh(j *Job) {
	// j.dir is immutable after construction, so it is read without the lock.
	p, perr := os.ReadFile(filepath.Join(j.dir, "progress.json"))
	r, rerr := os.ReadFile(filepath.Join(j.dir, "result.json"))
	j.update(func(j *Job) {
		if perr == nil {
			j.Progress = json.RawMessage(p)
		}
		if rerr == nil {
			j.Result = json.RawMessage(r)
		}
	})
}

func (s *Server) view(j *Job) map[string]any {
	s.refresh(j)
	j = j.snapshot()
	v := map[string]any{
		"id": j.ID, "kind": j.Kind, "name": j.Name, "status": j.Status,
		"created_at": j.CreatedAt, "elapsed_s": j.ElapsedS, "video_url": j.VideoURL,
		"exit_code": j.ExitCode, "error": j.Error, "log_tail": j.LogTail,
	}
	if j.Result != nil {
		v["result"] = j.Result
	}
	if j.Progress != nil {
		v["progress"] = j.Progress
	}
	return v
}

func (s *Server) listJobs(w http.ResponseWriter, r *http.Request) {
	// Load jobs left on disk first, so the very first request already sees them.
	ents, _ := os.ReadDir(s.runs)
	for _, e := range ents {
		if e.IsDir() {
			s.getJob(e.Name())
		}
	}
	jobMu.Lock()
	list := make([]*Job, 0, len(s.jobs))
	for _, j := range s.jobs {
		list = append(list, j)
	}
	jobMu.Unlock()
	sort.Slice(list, func(i, k int) bool { return list[i].CreatedAt.After(list[k].CreatedAt) })
	out := make([]map[string]any, 0, len(list))
	for _, j := range list {
		out = append(out, s.view(j))
	}
	writeJSON(w, 200, map[string]any{"jobs": out})
}

func (s *Server) jobAPI(w http.ResponseWriter, r *http.Request, rest string) {
	parts := strings.Split(strings.Trim(rest, "/"), "/")
	id := parts[0]
	j := s.getJob(id)
	if j == nil {
		writeJSON(w, 404, map[string]any{"error": "没有这个任务：" + id})
		return
	}
	if len(parts) == 1 {
		writeJSON(w, 200, s.view(j))
		return
	}
	switch parts[1] {
	case "result":
		s.serveFileJSON(w, filepath.Join(j.dir, "result.json"))
	case "tracks":
		s.serveFileJSON(w, filepath.Join(j.dir, "tracks.json"))
	case "model":
		s.serveFileJSON(w, filepath.Join(j.dir, "model.json"))
	case "log":
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		http.ServeFile(w, r, filepath.Join(j.dir, "analysis.log"))
	case "restart":
		if r.Method != "POST" {
			writeJSON(w, 405, map[string]any{"error": "用 POST"})
			return
		}
		j.update(func(j *Job) {
			j.Status = "queued"
			j.Error = ""
		})
		s.saveJob(j)
		s.queue <- j
		writeJSON(w, 202, map[string]any{"queued": id})
	default:
		writeJSON(w, 404, map[string]any{"error": "不认的路径：" + parts[1]})
	}
}

func (s *Server) serveFileJSON(w http.ResponseWriter, path string) {
	b, err := os.ReadFile(path)
	if err != nil {
		writeJSON(w, 404, map[string]any{"error": "还没跑出这个文件：" + filepath.Base(path)})
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(b)
}

func (s *Server) media(w http.ResponseWriter, r *http.Request, rest string) {
	parts := strings.Split(strings.Trim(rest, "/"), "/")
	if len(parts) < 2 {
		http.NotFound(w, r)
		return
	}
	id := parts[0]
	j := s.getJob(id)
	if j == nil {
		http.NotFound(w, r)
		return
	}
	rel := filepath.Clean("/" + strings.Join(parts[1:], "/"))
	path := filepath.Join(j.dir, rel)
	if !strings.HasPrefix(path, j.dir+string(os.PathSeparator)) {
		http.Error(w, "path is outside this job", http.StatusBadRequest)
		return
	}
	if _, err := os.Stat(path); err != nil {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Accept-Ranges", "bytes")
	http.ServeFile(w, r, path)
}

func (s *Server) createSample(w http.ResponseWriter, r *http.Request) {
	id := "sample-clip-a"
	if j := s.getJob(id); j != nil {
		if st := j.snapshot().Status; st == "done" || st == "running" || st == "queued" {
			writeJSON(w, 200, s.view(j))
			return
		}
	}
	if _, err := os.Stat(s.sample); err != nil {
		writeJSON(w, 500, map[string]any{"error": "示例素材不在：" + s.sample})
		return
	}
	dir := s.jobDir(id)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	link := filepath.Join(dir, "video.mp4")
	_ = os.Remove(link)
	if err := os.Symlink(s.sample, link); err != nil {
		writeJSON(w, 500, map[string]any{"error": "建符号链接失败：" + err.Error()})
		return
	}
	j := &Job{ID: id, Kind: "sample", Name: filepath.Base(s.sample), CreatedAt: time.Now(),
		Status: "queued", VideoURL: "/media/" + id + "/video.mp4", dir: dir}
	s.start(j)
	writeJSON(w, 202, s.view(j))
}

const maxUpload = 2 << 30 // 2 GB

func (s *Server) upload(w http.ResponseWriter, r *http.Request) {
	if r.Method != "POST" {
		writeJSON(w, 405, map[string]any{"error": "用 POST"})
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxUpload)
	if err := r.ParseMultipartForm(64 << 20); err != nil {
		writeJSON(w, 400, map[string]any{"error": "读上传失败：" + err.Error()})
		return
	}
	f, hdr, err := r.FormFile("video")
	if err != nil {
		writeJSON(w, 400, map[string]any{"error": "表单里要有 video 这个文件字段：" + err.Error()})
		return
	}
	defer f.Close()
	id := "up-" + time.Now().Format("20060102-150405")
	dir := s.jobDir(id)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	dst := filepath.Join(dir, "video.mp4")
	out, err := os.Create(dst)
	if err != nil {
		writeJSON(w, 500, map[string]any{"error": err.Error()})
		return
	}
	n, err := io.Copy(out, f)
	out.Close()
	if err != nil {
		writeJSON(w, 500, map[string]any{"error": "存上传失败：" + err.Error()})
		return
	}
	j := &Job{ID: id, Kind: "upload", Name: hdr.Filename, CreatedAt: time.Now(),
		Status: "queued", VideoURL: "/media/" + id + "/video.mp4", dir: dir}
	s.start(j)
	writeJSON(w, 202, map[string]any{"job": s.view(j), "bytes": n})
}

func (s *Server) start(j *Job) {
	jobMu.Lock()
	s.jobs[j.ID] = j
	jobMu.Unlock()
	s.saveJob(j)
	s.queue <- j
}

func (s *Server) worker() {
	for j := range s.queue {
		s.runOne(j)
	}
}

func (s *Server) runOne(j *Job) {
	now := time.Now()
	j.update(func(j *Job) {
		j.Status = "running"
		// 上一轮可能失败过：这一轮从干净的状态开始，别把旧的非零退出码留在页面上
		j.ExitCode = 0
		j.Error = ""
		j.StartedAt = &now
	})
	s.saveJob(j)
	logf := filepath.Join(j.dir, "analysis.log")
	lf, _ := os.Create(logf)
	cmd := exec.Command(s.python, filepath.Join(s.vision, "run_analysis.py"),
		"--video", filepath.Join(j.dir, "video.mp4"),
		"--out", j.dir,
		"--job-id", j.ID,
		"--media-url", j.VideoURL)
	cmd.Dir = s.vision
	var tail []string
	pr, pw := io.Pipe()
	cmd.Stdout, cmd.Stderr = pw, pw
	// A grandchild that inherits stdout must not block Wait forever.
	cmd.WaitDelay = 5 * time.Second
	if err := cmd.Start(); err != nil {
		_ = pw.Close()
		_ = pr.Close()
		if lf != nil {
			lf.Close()
		}
		end := time.Now()
		j.update(func(j *Job) {
			j.Status = "failed"
			j.Error = "起 python 失败：" + err.Error()
			j.EndedAt = &end
		})
		s.saveJob(j)
		return
	}
	pid := cmd.Process.Pid
	j.update(func(j *Job) { j.PID = pid })
	s.saveJob(j)
	scanned := make(chan struct{})
	go func() {
		defer close(scanned)
		sc := bufio.NewScanner(pr)
		sc.Buffer(make([]byte, 1<<20), 1<<20)
		for sc.Scan() {
			line := sc.Text()
			if lf != nil {
				fmt.Fprintln(lf, line)
			}
			tail = append(tail, line)
			if len(tail) > 60 {
				tail = tail[len(tail)-60:]
			}
		}
		// Scan stops early on an over-long line; keep draining so the child
		// never blocks on a full pipe and Wait can return.
		_, _ = io.Copy(io.Discard, pr)
	}()
	err := cmd.Wait()
	_ = pw.Close()
	<-scanned // the scanner owns tail and lf until it drains the pipe
	if lf != nil {
		lf.Close()
	}
	end := time.Now()
	j.update(func(j *Job) {
		j.EndedAt = &end
		j.ElapsedS = end.Sub(now).Seconds()
		j.LogTail = tail
		if err != nil {
			j.Status = "failed"
			j.Error = "分析没跑完：" + err.Error()
			if ee, ok := err.(*exec.ExitError); ok {
				j.ExitCode = ee.ExitCode()
			} else {
				j.ExitCode = 1
			}
		} else {
			j.Status = "done"
			j.ExitCode = 0
		}
	})
	s.refresh(j)
	s.saveJob(j)
}
