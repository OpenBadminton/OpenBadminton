package records

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
)

// ── API 形状 ─────────────────────────────────────────────────────────

type SchemaMeta struct {
	ID          string `json:"id"`
	Version     string `json:"version"`
	Title       string `json:"title"`
	Description string `json:"description"`
}

type Counts struct {
	Entities int `json:"entities"`
	Defs     int `json:"defs"`
	Enums    int `json:"enums"`
	Examples int `json:"examples"`
	Fields   int `json:"fields"`
	Units    int `json:"units"`
}

type TypeSummary struct {
	Name          string      `json:"name"`
	Title         string      `json:"title"`
	Chinese       string      `json:"chinese,omitempty"`
	Description   string      `json:"description"`
	Kind          string      `json:"kind"` // entity / object / enum
	Scope         string      `json:"scope,omitempty"`
	ScopeLabel    string      `json:"scopeLabel,omitempty"`
	FieldCount    int         `json:"fieldCount"`
	RequiredCount int         `json:"requiredCount"`
	HasExample    bool        `json:"hasExample"`
	ExampleFile   string      `json:"exampleFile,omitempty"`
	ExampleSource string      `json:"exampleSource,omitempty"`
	Options       []enumValue `json:"options,omitempty"`
	UsedBy        []string    `json:"usedBy"`
}

type FieldInfo struct {
	Name        string      `json:"name"`
	Label       string      `json:"label"`
	Description string      `json:"description,omitempty"`
	Type        string      `json:"type"`
	TypeKind    string      `json:"typeKind"`
	Ref         string      `json:"ref,omitempty"`
	Refs        []string    `json:"refs,omitempty"`
	Unit        string      `json:"unit,omitempty"`
	Default     any         `json:"default,omitempty"`
	HasDefault  bool        `json:"hasDefault"`
	Required    bool        `json:"required"`
	Nullable    bool        `json:"nullable"`
	ReadOnly    bool        `json:"readOnly,omitempty"`
	Derived     bool        `json:"derived,omitempty"`
	Options     []enumValue `json:"options,omitempty"`
}

type TypeDetail struct {
	TypeSummary
	Fields        []FieldInfo `json:"fields"`
	Refs          []string    `json:"refs,omitempty"`
	Example       any         `json:"example,omitempty"`
	ExamplePath   string      `json:"examplePath,omitempty"`
	ExampleEntity string      `json:"exampleEntity,omitempty"`
}

type overview struct {
	Schema SchemaMeta    `json:"schema"`
	Counts Counts        `json:"counts"`
	Types  []TypeSummary `json:"types"`
}

type exampleItem struct {
	Name        string `json:"name"`
	Chinese     string `json:"chinese,omitempty"`
	Title       string `json:"title"`
	Description string `json:"description"`
	File        string `json:"file"`
	Data        any    `json:"data"`
}

// ── schema 文件 ──────────────────────────────────────────────────────

type orderedProps struct {
	Order  []string
	Values map[string]json.RawMessage
}

func (p *orderedProps) UnmarshalJSON(data []byte) error {
	p.Values = map[string]json.RawMessage{}
	dec := json.NewDecoder(bytes.NewReader(data))
	tok, err := dec.Token()
	if err != nil {
		return err
	}
	if delim, ok := tok.(json.Delim); !ok || delim != '{' {
		return fmt.Errorf("properties is not an object")
	}
	for dec.More() {
		keyTok, err := dec.Token()
		if err != nil {
			return err
		}
		key, ok := keyTok.(string)
		if !ok {
			return fmt.Errorf("properties keys are not strings")
		}
		var raw json.RawMessage
		if err := dec.Decode(&raw); err != nil {
			return err
		}
		p.Order = append(p.Order, key)
		p.Values[key] = raw
	}
	_, err = dec.Token()
	return err
}

type rawDef struct {
	Title       string       `json:"title"`
	Description string       `json:"description"`
	Type        string       `json:"type"`
	Scope       string       `json:"x-scope"`
	Required    []string     `json:"required"`
	Enum        []any        `json:"enum"`
	Properties  orderedProps `json:"properties"`
}

type schemaFile struct {
	Schema      string                     `json:"$schema"`
	ID          string                     `json:"$id"`
	Title       string                     `json:"title"`
	Description string                     `json:"description"`
	Version     string                     `json:"x-schema-version"`
	Defs        map[string]json.RawMessage `json:"$defs"`
}

// ── 装载后的模型 ──────────────────────────────────────────────────────

type definition struct {
	Name  string
	Raw   rawDef
	Props map[string]json.RawMessage
	Refs  []string
}

type App struct {
	meta        SchemaMeta
	defs        map[string]*definition
	order       []string // entities first, then objects, then enums
	summaries   map[string]TypeSummary
	details     map[string]TypeDetail
	examples    map[string]json.RawMessage // entity → raw
	exampleList []exampleItem
	rawSchema   []byte
	schemaDir   string
	webDir      string
	records     *recordStore

	// ReloadRecords swaps this pointer; handlers take a snapshot through
	// store() so an in-flight request keeps using the old snapshot.
	recordsMu     sync.RWMutex
	recordSpecDir string
	recordDBURL   string

	// Public API accounts (auth.go), created on first use.
	authOnce sync.Once
	authSvc  *authService
	authErr  error

	quotaMu  sync.Mutex
	quotaSvc *quotaService

	limOnce sync.Once
	lim     Limiter
	limErr  error
}

var entityExampleFile = map[string]string{
	"Player":          "player.json",
	"CourtState":      "court.json",
	"Environment":     "environment.json",
	"Equipment":       "equipment.json",
	"Matchup":         "matchup.json",
	"MatchState":      "match.json",
	"PlayerStateData": "player-state.json",
	"ShuttleState":    "shuttle.json",
	"PointState":      "point.json",
	"Stroke":          "stroke.json",
}

// valueExample 给值对象从实体示例里取一段真实数据。
type valueExample struct {
	Entity string
	Path   string
}

var valueExamples = map[string]valueExample{
	"Body":             {"Player", "body"},
	"Mobility":         {"Player", "body.mobility"},
	"Physiology":       {"Player", "physiology"},
	"Perception":       {"Player", "perception"},
	"Temperament":      {"Player", "temperament"},
	"TacticalPatterns": {"Player", "temperament.patterns"},
	"StrokeSkill":      {"Player", "skills.clear"},
	"Pose":             {"PlayerStateData", "pose"},
	"ArmPose":          {"PlayerStateData", "pose.racket_arm"},
	"LegPose":          {"PlayerStateData", "pose.legs"},
	"Attention":        {"PlayerStateData", "attention"},
	"Intent":           {"PlayerStateData", "intent"},
	"EnergyPools":      {"PlayerStateData", "energy"},
	"RallyContext":     {"PointState", "context"},
	"Injury":           {"Player", "body.injuries"},
}

// LoadApp 装载 sim schema、示例与 canonical 记录（记录来自 PostgreSQL）。
// schemaDirFlag / specDirFlag 为空时按仓库布局自动探测；webDirFlag 是前端构建产物目录；
// A nonblank -db takes precedence over OB_DATABASE_URL. Never use driver defaults.
func LoadApp(schemaDirFlag, specDirFlag, webDirFlag, dbURL string) (*App, error) {
	if strings.TrimSpace(dbURL) == "" {
		dbURL = os.Getenv("OB_DATABASE_URL")
	}
	if strings.TrimSpace(dbURL) == "" {
		return nil, fmt.Errorf("database configuration required: set OB_DATABASE_URL or -db")
	}
	schemaDir, err := resolveSchemaDir(schemaDirFlag)
	if err != nil {
		return nil, err
	}
	webDir := resolveWebDir(webDirFlag, schemaDir)

	rawSchema, err := os.ReadFile(filepath.Join(schemaDir, "sim.schema.json"))
	if err != nil {
		return nil, fmt.Errorf("read sim.schema.json: %w", err)
	}
	var sf schemaFile
	if err := json.Unmarshal(rawSchema, &sf); err != nil {
		return nil, fmt.Errorf("parse sim.schema.json: %w", err)
	}

	app := &App{
		meta: SchemaMeta{
			ID:          sf.ID,
			Version:     sf.Version,
			Title:       sf.Title,
			Description: sf.Description,
		},
		defs:      map[string]*definition{},
		summaries: map[string]TypeSummary{},
		details:   map[string]TypeDetail{},
		examples:  map[string]json.RawMessage{},
		rawSchema: rawSchema,
		schemaDir: schemaDir,
		webDir:    webDir,
	}

	for name, raw := range sf.Defs {
		var d rawDef
		if err := json.Unmarshal(raw, &d); err != nil {
			return nil, fmt.Errorf("parse $defs.%s: %w", name, err)
		}
		app.defs[name] = &definition{Name: name, Raw: d, Props: d.Properties.Values}
	}
	if len(app.defs) == 0 {
		return nil, fmt.Errorf("schema has no $defs")
	}

	// 示例文件
	exampleDir := filepath.Join(schemaDir, "examples")
	entries, err := os.ReadDir(exampleDir)
	if err != nil {
		return nil, fmt.Errorf("read examples: %w", err)
	}
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".json") {
			continue
		}
		b, err := os.ReadFile(filepath.Join(exampleDir, e.Name()))
		if err != nil {
			return nil, err
		}
		app.examples[strings.TrimSuffix(e.Name(), ".json")] = b
	}

	specDir, err := resolveSpecDir(specDirFlag, schemaDir)
	if err != nil {
		return nil, err
	}
	app.recordSpecDir, app.recordDBURL = specDir, dbURL
	if app.records, err = loadRecords(specDir, dbURL); err != nil {
		return nil, err
	}

	app.buildOrder()
	app.computeRefs()
	app.buildSummaries()
	app.buildDetails()
	app.buildExampleList()

	return app, nil
}

func (a *App) buildOrder() {
	var objects, enums []string
	for name, d := range a.defs {
		if isEntity(name) {
			continue
		}
		if isEnumDef(d) {
			enums = append(enums, name)
		} else {
			objects = append(objects, name)
		}
	}
	sort.Strings(objects)
	sort.Strings(enums)
	a.order = make([]string, 0, len(a.defs))
	a.order = append(a.order, entityOrder...)
	a.order = append(a.order, objects...)
	a.order = append(a.order, enums...)
}

func (a *App) computeRefs() {
	for _, d := range a.defs {
		seen := map[string]bool{}
		for field, raw := range d.Props {
			refs := collectRefs(raw)
			// schema 里 attention 没有类型；展示层的 override 也算一条引用。
			if override := fieldTypeOverride(d.Name, field); override != "" {
				refs = appendUnique(refs, override)
			}
			for _, ref := range refs {
				if ref != d.Name && !seen[ref] {
					seen[ref] = true
					d.Refs = append(d.Refs, ref)
				}
			}
		}
		sort.Strings(d.Refs)
	}
}

func (a *App) buildSummaries() {
	for _, name := range a.order {
		d := a.defs[name]
		kind := "object"
		if isEntity(name) {
			kind = "entity"
		} else if isEnumDef(d) {
			kind = "enum"
		}
		scope := d.Raw.Scope
		if scope == "" && kind == "enum" {
			scope = "enum"
		}
		desc := typeDescriptions[name]
		if desc == "" {
			desc = d.Raw.Description
		}
		s := TypeSummary{
			Name:          name,
			Title:         d.Raw.Title,
			Chinese:       chineseFor(name),
			Description:   desc,
			Kind:          kind,
			Scope:         scope,
			ScopeLabel:    scopeLabels[scope],
			FieldCount:    len(d.Props),
			RequiredCount: len(d.Raw.Required),
			UsedBy:        a.usedBy(name),
		}
		if kind == "enum" {
			s.Options = a.enumOptions(name, d.Raw.Enum)
		}
		file, ok := entityExampleFile[name]
		if ok && len(a.examples[strings.TrimSuffix(file, ".json")]) > 0 {
			s.HasExample = true
			s.ExampleFile = file
			s.ExampleSource = "examples/" + file
		} else if ve, ok := valueExamples[name]; ok {
			if ex := a.exampleEntity(ve.Entity); ex != nil {
				if v := extractPath(ex, ve.Path); v != nil {
					s.HasExample = true
					s.ExampleSource = "examples/" + entityExampleFile[ve.Entity] + " · " + ve.Path
				}
			}
		}
		a.summaries[name] = s
	}
}

func (a *App) buildDetails() {
	for _, name := range a.order {
		d := a.defs[name]
		sum := a.summaries[name]
		detail := TypeDetail{TypeSummary: sum, Fields: []FieldInfo{}}
		required := map[string]bool{}
		for _, r := range d.Raw.Required {
			required[r] = true
		}
		for _, field := range d.Raw.Properties.Order {
			detail.Fields = append(detail.Fields, a.buildField(name, field, d.Props[field], required[field]))
		}
		detail.Refs = append([]string(nil), d.Refs...)

		if file, ok := entityExampleFile[name]; ok {
			if raw := a.examples[strings.TrimSuffix(file, ".json")]; raw != nil {
				if v, err := decodeJSON(raw); err == nil {
					detail.Example = v
					detail.ExampleEntity = name
					detail.ExamplePath = "examples/" + file
				}
			}
		} else if ve, ok := valueExamples[name]; ok {
			if ex := a.exampleEntity(ve.Entity); ex != nil {
				if v := extractPath(ex, ve.Path); v != nil {
					detail.Example = v
					detail.ExampleEntity = ve.Entity
					detail.ExamplePath = "examples/" + entityExampleFile[ve.Entity] + " · " + ve.Path
				}
			}
		}
		a.details[name] = detail
	}
}

func (a *App) buildExampleList() {
	for _, name := range entityOrder {
		file, ok := entityExampleFile[name]
		if !ok {
			continue
		}
		raw := a.examples[strings.TrimSuffix(file, ".json")]
		if raw == nil {
			continue
		}
		v, err := decodeJSON(raw)
		if err != nil {
			continue
		}
		a.exampleList = append(a.exampleList, exampleItem{
			Name:        name,
			Chinese:     chineseFor(name),
			Title:       name,
			Description: a.summaries[name].Description,
			File:        file,
			Data:        v,
		})
	}
}

func (a *App) buildField(defName, fieldName string, raw json.RawMessage, required bool) FieldInfo {
	var m map[string]any
	_ = json.Unmarshal(raw, &m)
	if m == nil {
		m = map[string]any{}
	}
	display, kind, ref, refs, enumVals, nullable := describeProp(m)
	if override := fieldTypeOverride(defName, fieldName); override != "" {
		display = override
		kind = "ref"
		ref = override
		refs = appendUnique(refs, override)
	}
	f := FieldInfo{
		Name:        fieldName,
		Label:       fieldLabel(defName, fieldName),
		Description: fieldDescription(defName, fieldName),
		Type:        display,
		TypeKind:    kind,
		Ref:         ref,
		Refs:        refs,
		Required:    required,
		Nullable:    nullable,
		ReadOnly:    boolOf(m["readOnly"]),
		Derived:     boolOf(m["x-derived"]),
	}
	if unit, ok := m["x-unit"].(string); ok {
		f.Unit = unit
	}
	if def, ok := m["default"]; ok {
		f.Default = def
		f.HasDefault = true
	}
	// 枚举选项：字段自身的 enum、anyOf 分支里的 enum，或 $ref 指向的枚举定义。
	if len(enumVals) > 0 {
		f.Options = makeOptions(enumVals, ref)
	} else if ref != "" {
		if d, ok := a.defs[ref]; ok && isEnumDef(d) {
			f.Options = a.enumOptions(ref, d.Raw.Enum)
		}
	}
	return f
}

func (a *App) enumOptions(name string, values []any) []enumValue {
	labels := enumLabels[name]
	out := make([]enumValue, 0, len(values))
	for _, v := range values {
		s, ok := v.(string)
		if !ok || s == "" {
			continue
		}
		label := labels[s]
		if label == "" {
			label = s
		}
		out = append(out, enumValue{Value: s, Label: label})
	}
	return out
}

func makeOptions(values []string, ref string) []enumValue {
	labels := enumLabels[ref]
	out := make([]enumValue, 0, len(values))
	for _, v := range values {
		if v == "null" {
			continue
		}
		label := labels[v]
		if label == "" {
			label = labelForValue(v)
		}
		out = append(out, enumValue{Value: v, Label: label})
	}
	return out
}

// labelForValue 给内联枚举（没有枚举类型名）找中文标签。
func labelForValue(v string) string {
	for _, labels := range enumLabels {
		if label, ok := labels[v]; ok && label != "" {
			return label
		}
	}
	return v
}

func (a *App) usedBy(name string) []string {
	var out []string
	for _, d := range a.defs {
		if d.Name == name {
			continue
		}
		for _, ref := range d.Refs {
			if ref == name {
				out = append(out, d.Name)
				break
			}
		}
	}
	sort.Strings(out)
	if out == nil {
		out = []string{}
	}
	return out
}

func (a *App) exampleEntity(name string) any {
	file, ok := entityExampleFile[name]
	if !ok {
		return nil
	}
	raw := a.examples[strings.TrimSuffix(file, ".json")]
	if raw == nil {
		return nil
	}
	v, err := decodeJSON(raw)
	if err != nil {
		return nil
	}
	return v
}

func (a *App) findDef(name string) *definition {
	if d, ok := a.defs[name]; ok {
		return d
	}
	for candidate, d := range a.defs {
		if strings.EqualFold(candidate, name) {
			return d
		}
	}
	return nil
}

func (a *App) overview() overview {
	types := make([]TypeSummary, 0, len(a.order))
	fields, units := 0, 0
	enums := 0
	for _, name := range a.order {
		types = append(types, a.summaries[name])
		fields += a.summaries[name].FieldCount
		if a.summaries[name].Kind == "enum" {
			enums++
		}
		for _, raw := range a.defs[name].Props {
			var m map[string]any
			if json.Unmarshal(raw, &m) == nil {
				if _, ok := m["x-unit"]; ok {
					units++
				}
			}
		}
	}
	return overview{
		Schema: a.meta,
		Counts: Counts{
			Entities: len(entityOrder),
			Defs:     len(a.defs),
			Enums:    enums,
			Examples: len(a.exampleList),
			Fields:   fields,
			Units:    units,
		},
		Types: types,
	}
}

// ── 类型描述 ─────────────────────────────────────────────────────────

func describeProp(m map[string]any) (display, kind, ref string, refs []string, enumVals []string, nullable bool) {
	if m == nil {
		return "unknown", "scalar", "", nil, nil, false
	}
	if enum, ok := m["enum"].([]any); ok && len(enum) > 0 {
		for _, v := range enum {
			if v == nil {
				nullable = true
				continue
			}
			if s, ok := v.(string); ok {
				enumVals = append(enumVals, s)
			} else {
				enumVals = append(enumVals, fmt.Sprint(v))
			}
		}
		return "enum", "enum", "", nil, enumVals, nullable
	}
	if r, ok := m["$ref"].(string); ok {
		name := strings.TrimPrefix(r, "#/$defs/")
		return name, "ref", name, []string{name}, nil, false
	}
	if anyOf, ok := m["anyOf"].([]any); ok {
		var parts []string
		var kinds []string
		var onlyRef string
		nonNull := 0
		for _, branch := range anyOf {
			bm, ok := branch.(map[string]any)
			if !ok {
				continue
			}
			if isNullType(bm) {
				nullable = true
				continue
			}
			nonNull++
			d, k, r, rs, ev, _ := describeProp(bm)
			parts = appendUnique(parts, d)
			kinds = appendUnique(kinds, k)
			onlyRef = r
			for _, x := range rs {
				refs = appendUnique(refs, x)
			}
			for _, x := range ev {
				enumVals = appendUnique(enumVals, x)
			}
			if len(ev) > 0 {
				kind = "enum"
			}
		}
		if len(parts) == 0 {
			return "null", "scalar", "", nil, nil, true
		}
		if len(parts) == 1 {
			if kind == "" {
				kind = kinds[0]
			}
			if nonNull == 1 {
				ref = onlyRef
			}
			return parts[0], kind, ref, refs, enumVals, nullable
		}
		if kind == "" {
			kind = "union"
		}
		return strings.Join(parts, " | "), kind, "", refs, enumVals, nullable
	}

	t := stringType(m["type"])
	if t == "" {
		return "object", "object", "", nil, nil, false
	}
	switch t {
	case "array":
		item, _ := m["items"].(map[string]any)
		d, k, _, rs, ev, _ := describeProp(item)
		suffix := "[]"
		min, hasMin := intOf(m["minItems"])
		max, hasMax := intOf(m["maxItems"])
		if hasMin && hasMax && min == max && min > 0 {
			suffix = fmt.Sprintf("[%d]", min)
		}
		kind = "array"
		if k == "ref" {
			ref = ""
		}
		return d + suffix, kind, "", rs, ev, false
	case "object":
		ap, _ := m["additionalProperties"].(map[string]any)
		if len(ap) > 0 {
			d, _, _, rs, _, _ := describeProp(ap)
			return "map<string, " + d + ">", "map", "", rs, nil, false
		}
		return "object", "object", "", nil, nil, false
	default:
		return t, "scalar", "", nil, nil, t == "null"
	}
}

func isNullType(m map[string]any) bool {
	t := stringType(m["type"])
	return t == "null"
}

func stringType(v any) string {
	switch t := v.(type) {
	case string:
		return t
	case []any:
		for _, x := range t {
			if s, ok := x.(string); ok && s != "null" {
				return s
			}
		}
	}
	return ""
}

func collectRefs(raw json.RawMessage) []string {
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		return nil
	}
	var out []string
	var walk func(map[string]any)
	walk = func(node map[string]any) {
		if r, ok := node["$ref"].(string); ok {
			out = appendUnique(out, strings.TrimPrefix(r, "#/$defs/"))
		}
		if anyOf, ok := node["anyOf"].([]any); ok {
			for _, b := range anyOf {
				if bm, ok := b.(map[string]any); ok {
					walk(bm)
				}
			}
		}
		if items, ok := node["items"].(map[string]any); ok {
			walk(items)
		}
		if ap, ok := node["additionalProperties"].(map[string]any); ok {
			walk(ap)
		}
	}
	walk(m)
	return out
}

func isEntity(name string) bool {
	for _, e := range entityOrder {
		if e == name {
			return true
		}
	}
	return false
}

func isEnumDef(d *definition) bool {
	return len(d.Raw.Enum) > 0 && len(d.Props) == 0
}

func extractPath(data any, path string) any {
	cur := data
	for _, seg := range strings.Split(path, ".") {
		m, ok := cur.(map[string]any)
		if !ok {
			return nil
		}
		cur = m[seg]
	}
	return cur
}

func decodeJSON(b []byte) (any, error) {
	dec := json.NewDecoder(bytes.NewReader(b))
	dec.UseNumber()
	var v any
	if err := dec.Decode(&v); err != nil {
		return nil, err
	}
	return v, nil
}

func appendUnique(list []string, v string) []string {
	for _, x := range list {
		if x == v {
			return list
		}
	}
	return append(list, v)
}

func boolOf(v any) bool {
	b, _ := v.(bool)
	return b
}

func intOf(v any) (int, bool) {
	switch n := v.(type) {
	case float64:
		return int(n), true
	case json.Number:
		i, err := n.Int64()
		return int(i), err == nil
	}
	return 0, false
}

// ── 路径解析 ─────────────────────────────────────────────────────────
//
// 三个目录都按「旗标/环境变量优先，否则从 cwd 与可执行文件所在目录向上找仓库根」解析。
// 这样从仓库根、backend/、包目录任何一处启动都能找到 sim/、spec/、frontend/dist。

// findUp 从 start 向上逐级找，返回第一个满足 has 的目录。
func findUp(start string, has func(dir string) bool) (string, bool) {
	dir, err := filepath.Abs(start)
	if err != nil {
		return "", false
	}
	for {
		if has(dir) {
			return dir, true
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return "", false
		}
		dir = parent
	}
}

func startsOf() []string {
	out := []string{}
	if wd, err := os.Getwd(); err == nil {
		out = append(out, wd)
	}
	if exe, err := os.Executable(); err == nil {
		out = append(out, filepath.Dir(exe))
	}
	return out
}

// resolveDir 先试旗标与环境变量（它们直接指向目标目录），再向上找仓库根并拼 rel。
func resolveDir(flagValue, env, rel string, ok func(dir string) bool) (string, bool) {
	for _, c := range []string{flagValue, os.Getenv(env)} {
		if c == "" {
			continue
		}
		abs, err := filepath.Abs(c)
		if err != nil {
			continue
		}
		if ok(abs) {
			return abs, true
		}
	}
	for _, start := range startsOf() {
		if root, found := findUp(start, func(d string) bool {
			return ok(filepath.Join(d, rel))
		}); found {
			return filepath.Join(root, rel), true
		}
	}
	return "", false
}

func resolveSchemaDir(flagValue string) (string, error) {
	if dir, ok := resolveDir(flagValue, "OB_SIM_SCHEMA", "backend/sim/schema/0.1.0", func(d string) bool {
		return fileExists(filepath.Join(d, "sim.schema.json"))
	}); ok {
		return dir, nil
	}
	return "", fmt.Errorf("cannot find backend/sim/schema/0.1.0; pass -schema with a directory containing sim.schema.json")
}

func resolveSpecDir(flagValue, simSchemaDir string) (string, error) {
	if dir, ok := resolveDir(flagValue, "OB_SPEC", "backend/spec", func(d string) bool {
		return fileExists(filepath.Join(d, "schema", recordVersion, "openbadminton.schema.json"))
	}); ok {
		return dir, nil
	}
	return "", fmt.Errorf("cannot find backend/spec/schema/%s; pass -spec with the spec directory", recordVersion)
}

// resolveWebDir 找前端构建产物；没构建过就返回一个合理路径（供提示用）。
func resolveWebDir(flagValue, schemaDir string) string {
	if dir, ok := resolveDir(flagValue, "OB_WEB_DIST", "frontend/dist", func(d string) bool {
		return fileExists(filepath.Join(d, "index.html"))
	}); ok {
		return dir
	}
	if flagValue != "" {
		return flagValue
	}
	for _, start := range startsOf() {
		if root, ok := findUp(start, func(d string) bool { return dirExists(filepath.Join(d, "frontend")) }); ok {
			return filepath.Join(root, "frontend", "dist")
		}
	}
	return "frontend/dist"
}

func fileExists(path string) bool {
	st, err := os.Stat(path)
	return err == nil && !st.IsDir()
}

func dirExists(path string) bool {
	st, err := os.Stat(path)
	return err == nil && st.IsDir()
}

// ── 给入口用的摘要 ──────────────────────────────────────────────────

// store returns the current records snapshot. A reload never mutates the
// snapshot an in-flight request already holds.
func (a *App) store() *recordStore {
	a.recordsMu.RLock()
	defer a.recordsMu.RUnlock()
	return a.records
}

// ReloadRecords re-reads main.* and swaps the snapshot. The public site uses it
// on SIGHUP so a visibility change (or a fresh import) does not need a restart.
func (a *App) ReloadRecords() error {
	if a.recordSpecDir == "" {
		return fmt.Errorf("records are not configured")
	}
	s, err := loadRecords(a.recordSpecDir, a.recordDBURL)
	if err != nil {
		return err
	}
	a.recordsMu.Lock()
	a.records = s
	a.recordsMu.Unlock()
	return nil
}

// Describe returns the one-line startup summary (versions, type count,
// example count, record counts).
func (a *App) Describe() string {
	rec := "records not loaded"
	if r := a.store(); r != nil {
		rec = fmt.Sprintf("records %s (%s) · %d persons · %d competitions · %d seasons · %d events · %d matches · %d games · %d rallies",
			r.Version, r.Source, len(r.persons), len(r.competitions), len(r.seasons),
			len(r.events), len(r.matches), len(r.games), len(r.rallies))
	}
	return fmt.Sprintf("sim schema %s · %d types · %d examples · %s",
		a.meta.Version, len(a.defs), len(a.exampleList), rec)
}

// WebDir 是前端构建产物目录（可能还没构建）。
func (a *App) WebDir() string { return a.webDir }
