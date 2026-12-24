// open-badminton · 视频分析侧
//
//	收上传的视频 → 起一次视觉分析（python 子进程） → 任务状态与结果 JSON → 供前端与媒体
//
// 只用标准库。这个包只负责 /api/jobs*、/media/* 和静态分发；
// 与记录侧（internal/records）在 cmd/openbadminton 里合到一个端口。
package video

import (
	"encoding/json"
	"net/http"
	"path/filepath"
)

// Server 是视频分析服务。runs 是任务产出目录，web 是前端构建产物目录，
// vision 是 python 流水线目录，sample 是内置示例素材。
type Server struct {
	runs   string
	web    string
	vision string
	python string
	sample string
	jobs   map[string]*Job
	queue  chan *Job
}

// New 构造视频分析服务。python 为空时用 <vision>/.venv/bin/python。
func New(runs, web, vision, python, sample string) *Server {
	if python == "" {
		python = filepath.Join(absOr(vision), ".venv", "bin", "python")
	}
	return &Server{
		runs:   absOr(runs),
		web:    absOr(web),
		vision: absOr(vision),
		python: python,
		sample: sample,
		jobs:   map[string]*Job{},
		queue:  make(chan *Job, 64),
	}
}

// Start 起消费队列的 worker。
func (s *Server) Start() { go s.worker() }

// ServeHTTP 分派 /api/jobs* 与 /media/*。
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) { s.route(w, r) }

// Static 是前端静态产物分发（SPA 回落），由根分发器在最后兜底调用。
func (s *Server) Static(w http.ResponseWriter, r *http.Request) { s.static(w, r) }

func (s *Server) route(w http.ResponseWriter, r *http.Request) {
	p := r.URL.Path
	switch {
	case p == "/api/jobs" && r.Method == "GET":
		s.listJobs(w, r)
	case p == "/api/jobs" && r.Method == "POST":
		s.upload(w, r)
	case p == "/api/jobs/sample" && r.Method == "POST":
		s.createSample(w, r)
	case len(p) > 10 && p[:10] == "/api/jobs/":
		s.jobAPI(w, r, p[10:])
	case len(p) > 7 && p[:7] == "/media/":
		s.media(w, r, p[7:])
	default:
		s.static(w, r)
	}
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(code)
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(v)
}

func absOr(p string) string {
	a, err := filepath.Abs(p)
	if err != nil {
		return p
	}
	return a
}

// 注意：视频侧（上传、媒体）刻意不加 CORS 头 —— 本机起、本机看。
// 记录侧的只读 API 由 internal/records 单独加 CORS。
