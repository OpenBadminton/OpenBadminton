const LABELS: Record<string, Record<string, string>> = {
  MotionState: {
    ready: "准备",
    split: "启动步",
    move: "移动",
    lunge: "弓步",
    jump: "起跳",
    dive: "鱼跃",
    fallen: "倒地",
    getup: "起身",
  },
  PointPhase: {
    serve_ready: "准备发球",
    serve: "发球",
    rally: "相持",
    dead: "死球",
    reset: "重置",
  },
  ShuttlePhase: {
    in_hand: "手中",
    flying: "飞行",
    dropping: "下坠",
    dead: "死球",
  },
  ShotType: {
    clear: "高远球",
    attacking_clear: "平高球",
    lift: "挑球",
    drive: "平抽",
    push: "推球",
    smash: "杀球",
    drop: "吊球",
    net_shot: "放网",
    serve_short: "发短球",
    serve_flick: "发长球",
  },
  EndReason: {
    land_in: "界内落地",
    in: "界内",
    net: "下网",
    out_short: "出短",
    out_long: "出长",
    out_wide: "出边",
    wrong_half: "错区",
    timeout: "超时",
  },
  Side: { a: "甲方", b: "乙方" },
  Handedness: { right: "右手", left: "左手" },
  SearchHabit: { shuttle: "先看球", racket: "先看拍" },
  ShotMode: { aim: "定角解速", power: "定速解角" },
  AttentionTarget: { shuttle: "看球", racket: "看拍", self: "看自己", opponent: "看对手" },
  LeftRight: { opposite: "左右手相反", same: "同手" },
}

export function enumLabel(kind: string, value: unknown): string {
  if (typeof value !== "string") return value === null || value === undefined ? "—" : String(value)
  return LABELS[kind]?.[value] ?? value
}

export function shotLabel(value: unknown): string {
  return enumLabel("ShotType", value)
}
