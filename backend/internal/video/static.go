package video

import (
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

// 前端：frontend/dist 里的静态产物；找不到的路由回落 index.html（react-router 的 SPA）。
func (s *Server) static(w http.ResponseWriter, r *http.Request) {
	if strings.HasPrefix(r.URL.Path, "/api/") || strings.HasPrefix(r.URL.Path, "/media/") {
		writeJSON(w, 404, map[string]any{"error": "不认的路径：" + r.URL.Path})
		return
	}
	idx := filepath.Join(s.web, "index.html")
	if _, err := os.Stat(idx); err != nil {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.WriteHeader(503)
		_, _ = w.Write([]byte(`<!doctype html><meta charset="utf-8"><title>open-badminton</title>
<body style="font:16px/1.6 -apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif;max-width:44rem;margin:12vh auto;padding:0 1.5rem">
<h1 style="font-size:1.4rem">前端还没构建</h1>
<p>服务端在跑，但 <code>` + s.web + `</code> 里没有 index.html。</p>
<pre style="background:#f4f4f2;padding:1rem;border-radius:8px">cd frontend &amp;&amp; npm install &amp;&amp; npm run build</pre>
<p>接口本身是通的：<code>/api/jobs</code>、<code>/api/jobs/&lt;id&gt;/result</code>、<code>/media/&lt;id&gt;/video.mp4</code>。</p>
</body>`))
		return
	}
	clean := filepath.Clean("/" + r.URL.Path)
	full := filepath.Join(s.web, clean)
	if !strings.HasPrefix(full, s.web) {
		http.NotFound(w, r)
		return
	}
	if st, err := os.Stat(full); err == nil && !st.IsDir() {
		if ct := mime.TypeByExtension(filepath.Ext(full)); ct != "" {
			w.Header().Set("Content-Type", ct)
		}
		http.ServeFile(w, r, full)
		return
	}
	// SPA 回落
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	http.ServeFile(w, r, idx)
}
