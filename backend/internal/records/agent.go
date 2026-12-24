package records

// The program/agent entry points: the /api index and /llms.txt. Both are
// generated from the same endpoint table and the same model, so they cannot
// drift away from the real routes.

import (
	"fmt"
	"net/http"
	"strings"
)

type endpoint struct {
	Method      string `json:"method"`
	Path        string `json:"path"`
	Description string `json:"description"`
	Example     string `json:"example,omitempty"`
}

var endpoints = []endpoint{
	{"GET", "/api", "接口索引（本页）", ""},
	{"GET", "/llms.txt", "给 LLM / Agent 的站点说明（Markdown 纯文本）", ""},
	// Records (canonical 0.9.0)
	{"GET", "/api/matches", "比赛列表，最新在前；可用 discipline、round、year、limit、offset 过滤。每行已展开项目、赛季、赛事、双方人物与逐局比分", "/api/matches?discipline=MS"},
	{"GET", "/api/matches/{id}", "单场比赛：原始记录 + 展开的人物、项目、赛季、赛事、赛制、各局与回合、Elo 变化", "/api/matches/{id}"},
	{"GET", "/api/recent-tournaments", "Up to 12 editions, two matches each. Optional RFC3339 now ranks upcoming fixtures before recent results and pending scores.", "/api/recent-tournaments"},
	{"GET", "/api/persons", "人物列表：国家/地区、出生日期、运动员档案、战绩；可用 q、country、gender、handedness、limit、offset 过滤", "/api/persons?country=CHN"},
	{"GET", "/api/persons/{id}", "单个人物：多语言名字、外部 ID、嵌套的 athlete 档案、全部比赛与战绩", "/api/persons/{id}"},
	{"GET", "/api/persons/facets", "人物列表的筛选口径：国家/地区、性别、持拍手的取值与条数", ""},
	{"GET", "/api/competitions", "赛事品牌列表与各自的赛季", ""},
	{"GET", "/api/competitions/{id}", "单个赛事：全部赛季，每站带项目、签表与比赛", "/api/competitions/{id}"},
	{"GET", "/api/seasons", "赛季列表，最新在前；可用 q、year、limit、offset 过滤", "/api/seasons?year=2026"},
	{"GET", "/api/seasons/{id}", "单个赛季：日期、级别、主办地、项目、签表与比赛", "/api/seasons/{id}"},
	{"GET", "/api/events", "项目列表；可用 q、discipline、season_id、year、limit、offset 过滤", "/api/events?discipline=MS"},
	{"GET", "/api/events/{id}", "单个项目：所属赛季与赛事、签表、赛制与全部比赛", "/api/events/{id}"},
	{"GET", "/api/draws", "签表列表，最新在前；可用 q、discipline、limit、offset 过滤", "/api/draws?discipline=MS"},
	{"GET", "/api/draws/{id}", "单个签表：槽位（已展开人物）、轮次与其中的比赛", "/api/draws/{id}"},
	{"GET", "/api/venues", "场馆列表；可用 q、limit、offset 过滤", "/api/venues?q=Kuala"},
	{"GET", "/api/venues/{id}", "单个场馆：地址、容量与在这里办过的赛季", "/api/venues/{id}"},
	{"GET", "/api/search", "跨人物（含中文名、别名）、赛事、比赛搜索", "/api/search?q=石宇奇"},
	{"GET", "/api/model", "数据模型 0.9.0：13 个实体与 7 个值对象的字段、类型、可空、枚举及中文含义、不变量", ""},
	{"GET", "/api/model/schema", "数据模型 0.9.0 的原始 JSON Schema", ""},
	{"GET", "/api/coverage", "已整理数据的规模、字段覆盖、缺失原因与来源", ""},
	// Simulation model (sim 0.1.0)
	{"GET", "/api/overview", "模拟模型：schema 元信息、计数、全部类型摘要", ""},
	{"GET", "/api/types/{name}", "模拟模型的单个类型：字段（类型、单位、必填、默认值）、示例、引用关系", "/api/types/Stroke"},
	{"GET", "/api/schema", "模拟模型原始 JSON Schema（sim.schema.json）", ""},
	{"GET", "/api/examples", "模拟模型十个实体的示例数据", ""},
	{"GET", "/api/examples/{name}", "模拟模型单个实体的原始示例 JSON", "/api/examples/Player"},
	{"GET", "/api/health", "健康检查", ""},
}

// endpointList returns the index with {id} replaced by a real id from this
// database — so every example link works for any dataset, not just one sample.
func (a *App) endpointList() []endpoint {
	out := make([]endpoint, len(endpoints))
	copy(out, endpoints)
	ids := map[string]string{
		"/api/matches/{id}":      a.store().firstID("match"),
		"/api/persons/{id}":      a.store().firstID("person"),
		"/api/competitions/{id}": a.store().firstID("competition"),
		"/api/seasons/{id}":      a.store().firstID("season"),
		"/api/events/{id}":       a.store().firstID("event"),
		"/api/draws/{id}":        a.store().firstID("draw"),
		"/api/venues/{id}":       a.store().firstID("venue"),
	}
	for i := range out {
		if id, ok := ids[out[i].Path]; ok && id != "" {
			out[i].Example = strings.Replace(out[i].Example, "{id}", id, 1)
		}
	}
	return out
}

func baseURL(r *http.Request) string {
	scheme := "http"
	if r.TLS != nil {
		scheme = "https"
	}
	if p := r.Header.Get("X-Forwarded-Proto"); p != "" {
		scheme = strings.Split(p, ",")[0]
	}
	return scheme + "://" + r.Host
}

func (a *App) handleAPIIndex(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"name":                 "OpenBadminton",
		"description":          "开放的羽毛球比赛、人物与赛事数据。只读 JSON 接口，无需鉴权。",
		"baseUrl":              baseURL(r),
		"simSchemaVersion":     a.meta.Version,
		"endpoints":            a.endpointList(),
		"docs":                 baseURL(r) + "/developers",
		"llms":                 baseURL(r) + "/llms.txt",
		"recordsSchemaVersion": a.store().Version,
		"sample":               false,
	})
}

func (a *App) handleLLMs(w http.ResponseWriter, r *http.Request) {
	base := baseURL(r)
	rm := a.store().model
	cov := a.store().coverageView()
	counts, _ := cov["counts"].(map[string]any)
	var b strings.Builder

	fmt.Fprintf(&b, "# OpenBadminton\n\n")
	fmt.Fprintf(&b, "> 开放的羽毛球比赛数据。网页给人浏览，同样的记录都能从只读 JSON 接口取到；无需鉴权，带 CORS。\n\n")
	fmt.Fprintf(&b, "数据模型 %s：competition（赛事）→ season（赛季）→ event（项目）→ match（比赛）→ game（局）→ rally（回合），", rm.Version)
	fmt.Fprintf(&b, "draw（签表）与 tie（团体对抗）挂在 event 下。person（人物）是独立实体，用 person_ids 挂在 match 的 side_a / side_b 上，")
	fmt.Fprintf(&b, "运动员资料是 person 里嵌套的 athlete 对象。每条记录内嵌 provenance（来源）和 coverage（字段覆盖）。\n\n")
	fmt.Fprintf(&b, "当前状态：接口直接读 PostgreSQL 的 main 库（0.9.0 存储，只含 visibility=public 的记录）。")
	fmt.Fprintf(&b, "%v 场比赛、%v 局、%v 个人物、%v 个赛季、%v 个项目。\n\n",
		counts["matches"], counts["games"], counts["persons"], counts["seasons"], counts["events"])

	fmt.Fprintf(&b, "## 接口\n\n列表响应是 `{data: [...], meta: {total, limit, offset, sample}}`，详情是 `{data: {...}, meta}`。\n\n")
	for _, e := range a.endpointList() {
		path := e.Path
		if e.Example != "" {
			path = e.Example
		}
		fmt.Fprintf(&b, "- [%s %s](%s%s): %s\n", e.Method, e.Path, base, path, e.Description)
	}

	fmt.Fprintf(&b, "\n## 实体\n\n")
	for _, e := range rm.Entities {
		parent := ""
		if e.Parent != "" {
			parent = fmt.Sprintf("，父级 %s（%s）", e.Parent, e.ParentField)
		}
		fmt.Fprintf(&b, "### %s（%s）\n\n%s（id 是不透明 ULID，不带类型前缀）%s。%s\n\n",
			e.Name, e.Label, e.IDField, parent, e.Summary)
		for _, f := range e.Fields {
			typ := f.Type
			if f.Nullable {
				typ += " | null"
			}
			line := fmt.Sprintf("- `%s` %s：%s", f.Name, typ, f.Label)
			if f.Required {
				line += "（必填）"
			}
			if len(f.Enum) > 0 {
				vals := make([]string, 0, len(f.Enum))
				for _, v := range f.Enum {
					if l := f.EnumLabels[v]; l != "" {
						vals = append(vals, v+"="+l)
					} else {
						vals = append(vals, v)
					}
				}
				line += "；取值 " + strings.Join(vals, ", ")
			}
			if f.Note != "" {
				line += "；" + f.Note
			}
			b.WriteString(line + "\n")
		}
		b.WriteString("\n")
	}

	fmt.Fprintf(&b, "## 值对象\n\n")
	for _, e := range rm.Objects {
		fmt.Fprintf(&b, "### %s（%s）\n\n%s\n\n", e.Name, e.Label, e.Summary)
	}

	fmt.Fprintf(&b, "## 不变量\n\n")
	for _, inv := range rm.Invariants {
		fmt.Fprintf(&b, "- %s\n", inv)
	}

	fmt.Fprintf(&b, "\n## 覆盖\n\n状态：ok=完整，partial=部分，unavailable=缺失，not_applicable=不适用。\n\n")
	if rows, ok := cov["fields"].([]map[string]any); ok {
		for _, row := range rows {
			fmt.Fprintf(&b, "- %v：%v", row["field"], row["status"])
			if row["reason"] != nil {
				fmt.Fprintf(&b, "（%v）", row["reason"])
			}
			b.WriteString("\n")
		}
	}
	if rows, ok := cov["gaps"].([]map[string]any); ok {
		for _, row := range rows {
			fmt.Fprintf(&b, "- 不含 %v（%v）\n", row["label"], row["reason"])
		}
	}

	fmt.Fprintf(&b, "\n## 模拟模型\n\n另有一套一分/一拍的运行时模拟模型（sim %s，%d 个实体），用于物理与战术模拟，见 `%s/api/overview` 与 `%s/model/sim`。\n",
		a.meta.Version, len(entityOrder), base, base)
	fmt.Fprintf(&b, "\n## 页面\n\n- 比赛 `%s/matches/{id}` · 球员 `%s/players/{id}` · 赛事 `%s/competitions/{id}`\n- [数据模型](%s/model) · [API](%s/developers) · [来源与许可](%s/about)\n",
		base, base, base, base, base, base)

	w.Header().Set("Content-Type", "text/markdown; charset=utf-8")
	w.Header().Set("Cache-Control", legacyDocCache)
	_, _ = w.Write([]byte(b.String()))
}

// withCORS adds permissive cross-origin headers to /v1, so browser tools
// and agents can fetch the contract directly. The legacy /api/* routes and
// /llms.txt get none: the site is same-origin, and a third-party page must
// not spend its visitors' per-IP legacy budget.
func withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/v1" || strings.HasPrefix(r.URL.Path, "/v1/") {
			// /v1 carries the account endpoints and bearer keys. No
			// cookies are used, so a wildcard origin stays safe.
			w.Header().Set("Access-Control-Allow-Origin", "*")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, If-None-Match")
			w.Header().Set("Access-Control-Expose-Headers", "RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, RateLimit-Policy, Retry-After, OpenBadminton-Version, ETag")
			w.Header().Set("Access-Control-Max-Age", "600")
			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}
