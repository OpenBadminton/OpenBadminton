package records

// 0.9.0 schema → a table of fields that the model page and /llms.txt can show,
// plus the Chinese labels and enum meanings. The Chinese lives here once; the
// frontend and both API endpoints read it from the same place.

import (
	"encoding/json"
	"fmt"
	"sort"
	"strings"
)

type recordField struct {
	Name        string            `json:"name"`
	Label       string            `json:"label"`
	Type        string            `json:"type"`
	Ref         string            `json:"ref,omitempty"`
	Required    bool              `json:"required"`
	Nullable    bool              `json:"nullable"`
	Enum        []string          `json:"enum,omitempty"`
	EnumLabels  map[string]string `json:"enumLabels,omitempty"`
	Pattern     string            `json:"pattern,omitempty"`
	Minimum     *float64          `json:"minimum,omitempty"`
	Maximum     *float64          `json:"maximum,omitempty"`
	Description string            `json:"description,omitempty"`
	Note        string            `json:"note,omitempty"` // Chinese addition
}

type recordEntity struct {
	Name        string        `json:"name"`
	Label       string        `json:"label"`
	Plural      string        `json:"plural"`
	IDField     string        `json:"idField"`
	Parent      string        `json:"parent,omitempty"`
	ParentField string        `json:"parentField,omitempty"`
	Summary     string        `json:"summary"`
	Description string        `json:"description"`
	ExternalIDs []string      `json:"externalIds"`
	Fields      []recordField `json:"fields"`
	Kind        string        `json:"kind"` // entity | object
}

type recordModel struct {
	Version     string            `json:"version"`
	Title       string            `json:"title"`
	Description string            `json:"description"`
	Entities    []recordEntity    `json:"entities"`
	Objects     []recordEntity    `json:"objects"`
	Coverage    map[string]string `json:"coverageStatuses"`
	RoundOrder  []string          `json:"roundOrder"`
	Invariants  []string          `json:"invariants"`
}

// recordEntityMeta is the 0.9.0 hierarchy and the order the model page renders
// it in: competition → season → event → (draw, tie) and match → game → rally,
// with person independent and the athlete profile hanging off person.
var recordEntityMeta = []recordEntity{
	{Name: "person", Label: "人物", Plural: "persons", IDField: "person_id",
		Summary: "独立的身份记录：球员、教练、裁判、创作者都是 person；角色写在 athlete / coach / creator / umpire 档案里。", ExternalIDs: []string{"wikidata_id"}},
	{Name: "athlete", Label: "运动员档案", Plural: "athletes", IDField: "person_id", Parent: "person", ParentField: "person_id",
		Summary: "运动员档案，和 person 一对一；主键就是 person_id，没有独立 ID。有没有这行决定这个人算不算运动员。", ExternalIDs: []string{"bwf_id"}},
	{Name: "organization", Label: "组织", Plural: "organizations", IDField: "org_id",
		Summary: "协会、俱乐部、队伍与媒体机构；比赛一方与团体赛的双方可以引用它。", ExternalIDs: []string{"bwf_id", "wikidata_id"}},
	{Name: "competition", Label: "赛事", Plural: "competitions", IDField: "competition_id",
		Summary: "赛事品牌，例如 Malaysia Open、林丹杯。只放跨年份不变的信息；一站一个 season，赛事没有父级。", ExternalIDs: []string{"bwf_id", "wikidata_id"}},
	{Name: "season", Label: "赛季", Plural: "seasons", IDField: "season_id", Parent: "competition", ParentField: "competition_id",
		Summary: "赛事的一次举办，例如 SBH Singapore International Challenge 2026。日期、城市、级别、奖金随举办变化，放在这里。", ExternalIDs: []string{"bwf_id", "bwf_code", "wikidata_id"}},
	{Name: "event", Label: "项目", Plural: "events", IDField: "event_id", Parent: "season", ParentField: "season_id",
		Summary: "一届赛事里的一个项目或组别：男单、男单 A 组、40+ 混双。赛制由 format 承担，比赛可以单独覆盖规则。", ExternalIDs: []string{}},
	{Name: "draw", Label: "签表", Plural: "draws", IDField: "draw_id", Parent: "event", ParentField: "event_id",
		Summary: "一个项目里的一张签表：正赛与资格赛是同一项目的两张签。槽位先摆好，轮空与弃权都是记录。", ExternalIDs: []string{}},
	{Name: "tie", Label: "团体对抗", Plural: "ties", IDField: "tie_id", Parent: "event", ParentField: "event_id",
		Summary: "团体赛里的一轮对抗：一个俱乐部 / 队伍对另一个。盘是普通 match，用 tie_id + tie_order 挂上来。", ExternalIDs: []string{}},
	{Name: "match", Label: "比赛", Plural: "matches", IDField: "match_id", Parent: "event", ParentField: "event_id",
		Summary: "一场比赛。两边直接列 person_ids（单打 1 人、双打 2 人）；团体赛的盘还会带 tie_id 与 tie_order。", ExternalIDs: []string{}},
	{Name: "game", Label: "局", Plural: "games", IDField: "game_id", Parent: "match", ParentField: "match_id",
		Summary: "一局。羽毛球官方叫 game，不叫 set；一场比赛 1–3 局（11 分制最多 5 局）。", ExternalIDs: []string{}},
	{Name: "rally", Label: "回合", Plural: "rallies", IDField: "rally_id", Parent: "game", ParentField: "game_id",
		Summary: "一分：从发球到死球。记录发球方、得分方、这一分后的比分与时长，以及它对应视频的起止秒。", ExternalIDs: []string{}},
	{Name: "venue", Label: "场馆", Plural: "venues", IDField: "venue_id",
		Summary: "体育馆、球馆、体育场。赛季指向它，比赛说在哪片场地；换赞助商是 merge，旧名留在 names 里。", ExternalIDs: []string{"wikidata_id"}},
	{Name: "format", Label: "赛制", Plural: "formats", IDField: "format_id",
		Summary: "计分规则、签表结构与团体赛制式。它是查表行而不是内联对象：3,600 个项目共用同一套规则。", ExternalIDs: []string{}},
}

var recordObjectMeta = []recordEntity{
	{Name: "side", Label: "比赛的一方", Summary: "match.side_a / side_b：person_ids、所属组织、种子、赛前排名与 Elo。"},
	{Name: "category", Label: "组别约束", Summary: "event.category：性别、年龄、水平与残障分级；空对象表示不限。"},
	{Name: "rules", Label: "计分规则", Summary: "format.rules / match.rules：几局几胜、每局几分、封顶、技术暂停。"},
	{Name: "draw_entry", Label: "签位", Summary: "draw.entries 的一项：槽位、种子、占位的人或队、入位 / 轮空 / 弃权。"},
	{Name: "provenance", Label: "溯源", Summary: "每条记录都内嵌：来源 slug、源记录 ID、最后一次写入的 changeset。"},
	{Name: "name_entry", Label: "名字", Summary: "person.names 的一项：值、语言、书写系统、类型（标准名 / 别名 / 变体 / 昵称）。"},
	{Name: "prize_money", Label: "奖金", Summary: "season.prize_money：金额与币种。"},
}

var recordFieldLabels = map[string]string{
	// ids
	"person_id": "人物 ID", "org_id": "组织 ID", "competition_id": "赛事 ID",
	"season_id": "赛季 ID", "event_id": "项目 ID", "draw_id": "签表 ID",
	"tie_id": "团体对抗 ID", "match_id": "比赛 ID", "game_id": "局 ID",
	"rally_id": "回合 ID", "venue_id": "场馆 ID", "format_id": "赛制 ID",
	// person
	"name": "名称", "sort_name": "排序名", "names": "多语言名字", "gender": "性别",
	"dob": "出生日期", "birth_year": "出生年份", "country_code": "国家/地区码",
	"region": "地区", "photo_url": "头像链接", "photo_credit": "头像署名",
	"status": "状态", "wikidata_id": "Wikidata ID", "is_minor": "是否未成年",
	"claimed_by": "认领账号",
	// athlete
	"level": "级别", "playing_status": "竞技状态", "handedness": "持拍手",
	"height_cm": "身高", "weight_kg": "体重", "disciplines": "主项",
	"career_start_year": "生涯开始年份", "retired_year": "退役年份",
	"bwf_id": "BWF ID", "national_team": "国家队",
	// organization
	"parent_org_id": "上级组织", "website": "网站", "city": "城市",
	// competition
	"organizer_org_ids": "主办组织", "governing_body_org_id": "主管机构",
	"default_format_id": "默认赛制", "governing_body": "主管机构（名称）",
	// season
	"title": "标题", "tier": "级别", "start_date": "开始日期", "end_date": "结束日期",
	"host_country": "主办国", "host_city": "主办城市", "venue": "场馆",
	"prize_money": "奖金", "bwf_code": "BWF 赛事 GUID", "registration_url": "报名页",
	"results_url": "成绩页", "venue_ids": "场馆",
	// event
	"discipline": "项目", "category": "组别", "draw_size": "签位规模",
	// draw
	"stage": "阶段", "structure": "结构", "size": "签位", "entries": "签位",
	"rounds": "轮次",
	// draw_entry
	"slot": "槽位", "seed": "种子", "person_ids": "人物", "source_ref": "源槽位",
	// tie
	"side_a_org_id": "A 方组织", "side_b_org_id": "B 方组织", "score_a": "A 方得分",
	"score_b": "B 方得分",
	// match
	"tie_order": "出场顺序", "round": "轮次", "round_raw": "轮次原文",
	"group": "小组", "date": "日期", "winner_side": "胜方", "score_raw": "比分原文",
	"rules": "计分规则", "side_a": "A 方", "side_b": "B 方", "court": "场地",
	"umpire_person_id": "裁判", "extra": "其他",
	"bracket_pos": "签位序号",
	// game
	"game_no": "局序", "side_a_points": "A 方得分", "side_b_points": "B 方得分",
	"duration_min": "时长",
	// rally
	"rally_no": "回合序号", "server_side": "发球方", "end_reason": "结束方式",
	"duration_s": "时长", "media_id": "视频", "t_start": "开始时间", "t_end": "结束时间",
	// venue
	"address": "地址", "lat": "纬度", "lon": "经度", "capacity": "容量",
	"indoor": "室内", "opened_year": "启用年份",
	// category
	"age_min": "最小年龄", "age_max": "最大年龄", "combined_age_min": "组合年龄下限",
	"para_classes": "残障分级",
	// rules
	"games_to_win": "胜局数", "points_per_game": "每局分数", "win_by": "领先分",
	"cap": "封顶分", "interval_at": "技术暂停", "change_ends": "交换场地", "note": "备注",
	"team": "团体赛制",
	// provenance
	"source_id": "来源", "source_record_id": "源记录 ID", "changeset_id": "变更批次",
	"retrieved_at": "抓取时间", "evidence": "证据",
	// name_entry / prize_money
	"value": "值", "lang": "语言", "script": "书写系统", "amount": "金额", "currency": "币种",
	// side
	"pre_rank": "赛前排名", "pre_elo": "赛前 Elo", "post_elo": "赛后 Elo",
	// shared
	"rev": "修订号", "visibility": "可见性", "provenance": "溯源", "coverage": "字段覆盖",
	"created_at": "创建时间", "updated_at": "更新时间", "kind": "类型",
}

var recordFieldNotes = map[string]string{
	"height_cm":    "单位 cm",
	"weight_kg":    "单位 kg",
	"duration_min": "单位分钟",
	"duration_s":   "单位秒",
	"t_start":      "单位秒",
	"t_end":        "单位秒",
	"country_code": "三位 IOC / BWF 码，例如 CHN",
	"host_country": "三位码，例如 MAS",
	"score_raw":    "源里的原样比分，永远保留",
	"round":        "顺序：OTHER < Q < GROUP < R1 … R8 < QF < SF < F",
	"winner_side":  "未赛、中止、未知时为 null",
	"coverage":     "键是本实体的字段路径；缺席即 ok",
	"score_a":      "这一分结束后的比分",
	"score_b":      "这一分结束后的比分",
	"bwf_code":     "赛事页 URL 里用的 GUID；同一届的另一个标识是 bwf_id",
	"discipline":   "MS / WS / MD / WD / XD；团体赛的盘按项目各算，TEAM 只出现在 event",
	"draw_size":    "计划签位，不是实际入位人数",
}

// recordEnumLabels maps enum value → Chinese label. Lookup goes through
// enumLabelsFor, so entity.field wins over field (kind means different things
// on competition, venue and name_entry).
var recordEnumLabels = map[string]map[string]string{
	"discipline": {"MS": "男子单打", "WS": "女子单打", "MD": "男子双打", "WD": "女子双打", "XD": "混合双打", "TEAM": "团体"},
	"round": {"F": "决赛", "SF": "半决赛", "QF": "四分之一决赛", "R1": "第一轮", "R2": "第二轮", "R3": "第三轮", "R4": "第四轮",
		"R5": "第五轮", "R6": "第六轮", "R7": "第七轮", "R8": "第八轮", "Q": "资格赛", "GROUP": "小组赛", "OTHER": "其他"},
	"match.status":           {"completed": "已完赛", "walkover": "不战而胜", "retired": "中途退赛", "abandoned": "中止", "scheduled": "未开赛", "unknown": "未知"},
	"tie.status":             {"completed": "已完赛", "walkover": "不战而胜", "retired": "中途退赛", "abandoned": "中止", "scheduled": "未开赛", "unknown": "未知"},
	"game.status":            {"completed": "已完成", "retired": "退赛未完", "unknown": "未知"},
	"season.status":          {"scheduled": "未开始", "live": "进行中", "completed": "已结束", "cancelled": "已取消"},
	"person.status":          {"resolved": "已识别", "unresolved": "待识别"},
	"athlete.level":          {"pro": "职业", "semi_pro": "半职业", "amateur": "业余", "junior": "青少年"},
	"athlete.playing_status": {"active": "现役", "retired": "退役", "unknown": "未知"},
	"gender":                 {"M": "男", "F": "女", "X": "其他"},
	"handedness":             {"left": "左手", "right": "右手", "both": "双手"},
	"organization.kind": {"federation": "协会 / 联合会", "association": "协会", "club": "俱乐部", "school": "学校",
		"company": "公司", "brand": "品牌", "organizer": "主办方", "team": "队伍", "media": "媒体"},
	"competition.kind": {"world_tour": "世界巡回赛", "superseries": "超级系列赛", "grand_prix": "大奖赛", "olympic": "奥运会",
		"world_championship": "世界锦标赛", "continental": "洲际赛事", "team_event": "团体赛",
		"multi_sport": "综合运动会", "national_games": "国内综合运动会", "national_championship": "全国锦标赛",
		"amateur_series": "业余系列赛", "league": "联赛", "other": "其他"},
	"competition.level": {"international": "国际", "national": "全国", "regional": "地区", "amateur": "业余",
		"club": "俱乐部", "invitational": "邀请赛", "school": "学校"},
	"tier": {"OG": "奥运会", "WC": "世锦赛", "WTF": "年终总决赛", "S1000": "超级 1000", "S750": "超级 750", "S500": "超级 500",
		"S300": "超级 300", "S100": "超级 100", "SSF": "超级系列赛总决赛", "SSP": "超级系列赛超级赛", "SS": "超级系列赛",
		"GPG": "大奖赛黄金赛", "GP": "大奖赛", "IC": "国际挑战赛", "IS": "国际系列赛", "FS": "未来系列赛"},
	"draw.stage":        {"main": "正赛", "qualification": "资格赛", "group": "小组赛", "consolation": "安慰赛"},
	"draw.structure":    {"knockout": "单败淘汰", "round_robin": "小组循环"},
	"draw_entry.status": {"entered": "已入位", "qualified": "资格赛晋级", "bye": "轮空", "withdrew": "退赛", "unknown": "未知"},
	"format.structure":  {"knockout": "单败淘汰", "round_robin": "小组循环", "group_knockout": "小组 + 淘汰", "swiss": "瑞士制", "other": "其他"},
	"venue.kind":        {"arena": "体育馆", "hall": "场馆", "stadium": "体育场", "outdoor": "室外场地", "other": "其他"},
	"name_entry.kind":   {"canonical": "标准名", "alias": "别名", "variant": "变体", "nickname": "昵称"},
	"winner_side":       {"a": "A 方", "b": "B 方"},
	"server_side":       {"a": "A 方", "b": "B 方"},
	"script":            {"Latn": "拉丁字母", "Hans": "简体中文", "Hant": "繁体中文"},
	"visibility":        {"public": "公开", "restricted": "受限", "hidden": "隐藏"},
	"coverage":          {"ok": "完整", "partial": "部分", "unavailable": "缺失", "not_applicable": "不适用"},
}

func enumLabelsFor(entity, field string) map[string]string {
	if m, ok := recordEnumLabels[entity+"."+field]; ok {
		return m
	}
	return recordEnumLabels[field]
}

type rawProp struct {
	Type        json.RawMessage    `json:"type"`
	Ref         string             `json:"$ref"`
	Enum        []any              `json:"enum"`
	Const       any                `json:"const"`
	Pattern     string             `json:"pattern"`
	Minimum     *float64           `json:"minimum"`
	Maximum     *float64           `json:"maximum"`
	Description string             `json:"description"`
	Items       *rawProp           `json:"items"`
	AnyOf       []rawProp          `json:"anyOf"`
	Properties  map[string]rawProp `json:"properties"`
}

type rawObject struct {
	Description string             `json:"description"`
	Required    []string           `json:"required"`
	Properties  map[string]rawProp `json:"properties"`
}

// orderedKeys returns the properties keys in schema order (Go maps are unordered).
func orderedKeys(raw json.RawMessage) []string {
	var probe struct {
		Properties json.RawMessage `json:"properties"`
	}
	if json.Unmarshal(raw, &probe) != nil || len(probe.Properties) == 0 {
		return nil
	}
	dec := json.NewDecoder(strings.NewReader(string(probe.Properties)))
	keys := []string{}
	depth := 0
	for {
		tok, err := dec.Token()
		if err != nil {
			break
		}
		switch t := tok.(type) {
		case json.Delim:
			if t == '{' || t == '[' {
				depth++
			} else {
				depth--
			}
		case string:
			if depth == 1 {
				keys = append(keys, t)
				var skip json.RawMessage
				if err := dec.Decode(&skip); err != nil {
					return keys
				}
			}
		}
	}
	return keys
}

func refName(ref string) string {
	return strings.TrimPrefix(ref, "#/$defs/")
}

func describeRecordProp(entity, name string, p rawProp, required bool, defs map[string]json.RawMessage) recordField {
	f := recordField{
		Name:        name,
		Label:       recordFieldLabels[name],
		Required:    required,
		Pattern:     p.Pattern,
		Minimum:     p.Minimum,
		Maximum:     p.Maximum,
		Description: p.Description,
		Note:        recordFieldNotes[name],
	}
	types := []string{}
	if len(p.Type) > 0 {
		var one string
		if json.Unmarshal(p.Type, &one) == nil {
			types = []string{one}
		} else {
			_ = json.Unmarshal(p.Type, &types)
		}
	}
	// $ref and anyOf[$ref, null]
	ref := p.Ref
	for _, alt := range p.AnyOf {
		if alt.Ref != "" {
			ref = alt.Ref
		}
		var t string
		if json.Unmarshal(alt.Type, &t) == nil && t == "null" {
			f.Nullable = true
		}
	}
	if ref != "" {
		rn := refName(ref)
		var target rawProp
		_ = json.Unmarshal(defs[rn], &target)
		switch rn {
		case "date", "timestamp", "datetime":
			f.Type = rn
			if f.Pattern == "" {
				f.Pattern = target.Pattern
			}
			var tt []string
			if json.Unmarshal(target.Type, &tt) == nil {
				for _, t := range tt {
					if t == "null" {
						f.Nullable = true
					}
				}
			}
		case "source_id":
			f.Type = "string"
			f.Pattern = target.Pattern
		default:
			f.Type = rn
			f.Ref = rn
		}
		if f.Description == "" && rn != "provenance" && rn != "coverage" && rn != "side" {
			f.Description = target.Description
		}
	}
	if p.Items != nil {
		if p.Items.Ref != "" {
			f.Type = "array<" + refName(p.Items.Ref) + ">"
			f.Ref = refName(p.Items.Ref)
		} else {
			var t string
			_ = json.Unmarshal(p.Items.Type, &t)
			f.Type = "array<" + t + ">"
			if p.Items.Pattern != "" && f.Pattern == "" {
				f.Pattern = p.Items.Pattern
			}
		}
	}
	if f.Type == "" {
		for _, t := range types {
			if t == "null" {
				f.Nullable = true
				continue
			}
			f.Type = t
		}
	}
	for _, e := range p.Enum {
		if e == nil {
			f.Nullable = true
			continue
		}
		f.Enum = append(f.Enum, fmt.Sprint(e))
	}
	if len(f.Enum) > 0 {
		f.Type = "enum"
		f.EnumLabels = enumLabelsFor(entity, name)
	}
	if f.Label == "" {
		f.Label = name
	}
	return f
}

func buildRecordModel(title, desc string, defs map[string]json.RawMessage) (recordModel, error) {
	m := recordModel{
		Version:     recordVersion,
		Title:       title,
		Description: desc,
		Coverage:    recordEnumLabels["coverage"],
		RoundOrder:  []string{"OTHER", "Q", "GROUP", "R1", "R2", "R3", "R4", "R5", "R6", "R7", "R8", "QF", "SF", "F"},
		Invariants: []string{
			"person 与 actor 档案（athlete / coach / creator / umpire）一对一，主键都是 person_id；有 athlete 行才算运动员。",
			"match.side_a 与 side_b 的 person_ids 不相交；单打每边 1 人、双打每边 2 人。",
			"match.event_id → event.season_id → season.competition_id 必须指向存在的记录；团体赛的盘另有 tie_id。",
			"draw.event_id 指向一个 event；draw_entry.slot 从 1 连续，persons 与 org_id 至少有一个。",
			"match.winner_side 与各局胜负一致；已完赛的比赛胜方赢下多数局。",
			"game 的得分与胜方和 score_raw 一致；game_no 从 1 连续；rally_no 从 1 连续。",
			"match.rules 只在这一场偏离 event 的赛制时才填；生效规则是 match.rules ?? format.rules。",
			"不战而胜没有 game；中途退赛保留已打完的局和未完局。",
		},
	}
	build := func(meta recordEntity, kind string) (recordEntity, error) {
		raw, ok := defs[meta.Name]
		if !ok {
			return meta, fmt.Errorf("0.9.0 schema is missing $defs.%s", meta.Name)
		}
		var obj rawObject
		if err := json.Unmarshal(raw, &obj); err != nil {
			return meta, fmt.Errorf("parse $defs.%s: %w", meta.Name, err)
		}
		req := map[string]bool{}
		for _, r := range obj.Required {
			req[r] = true
		}
		keys := orderedKeys(raw)
		if len(keys) != len(obj.Properties) {
			keys = keys[:0]
			for k := range obj.Properties {
				keys = append(keys, k)
			}
			sort.Strings(keys)
		}
		e := meta
		e.Kind = kind
		e.Description = obj.Description
		e.Fields = make([]recordField, 0, len(keys))
		for _, k := range keys {
			e.Fields = append(e.Fields, describeRecordProp(meta.Name, k, obj.Properties[k], req[k], defs))
		}
		if e.ExternalIDs == nil {
			e.ExternalIDs = []string{}
		}
		return e, nil
	}
	for _, meta := range recordEntityMeta {
		e, err := build(meta, "entity")
		if err != nil {
			return m, err
		}
		m.Entities = append(m.Entities, e)
	}
	for _, meta := range recordObjectMeta {
		e, err := build(meta, "object")
		if err != nil {
			return m, err
		}
		m.Objects = append(m.Objects, e)
	}
	return m, nil
}
