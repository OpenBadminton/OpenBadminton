import type { Entry } from "./myReview"

export type Shot = { key: string; noteId: string }
export type Profile = { nickname: string; motto: string; shot?: Shot }

// Keep only a pointer, never another copy of the note, recording or image.
const profileKey = (owner: string) => `ob-private-home:v1:${owner}`

export function loadProfile(owner: string, storage = localStorage): Profile {
  const data = JSON.parse(storage.getItem(profileKey(owner)) || "{}")
  const shot = data?.shot
  return {
    nickname: typeof data?.nickname === "string" ? data.nickname.slice(0, 32).trim() : "",
    motto: typeof data?.motto === "string" ? data.motto.slice(0, 120).trim() : "",
    shot:
      typeof shot?.key === "string" && typeof shot?.noteId === "string"
        ? { key: shot.key, noteId: shot.noteId }
        : undefined,
  }
}

export function saveProfile(owner: string, profile: Profile, storage = localStorage) {
  storage.setItem(profileKey(owner), JSON.stringify(profile))
}

export function ownShots(owner: string, entries: Entry[]) {
  return entries.flatMap((entry) =>
    entry.owner !== owner
      ? []
      : entry.notes
          .filter((note) => !note.partner && Number.isFinite(note.at) && note.at >= 0 && note.at <= entry.duration)
          .sort((a, b) => a.at - b.at)
          .map((note) => ({ entry, note })),
  )
}

export function resolveShot(shots: ReturnType<typeof ownShots>, shot?: Shot) {
  return shots.find(({ entry, note }) => entry.key === shot?.key && note.id === shot.noteId)
}

export function loopRange(at: number, duration: number) {
  return { start: Math.max(0, at - 2), end: Math.min(duration, at + 2) }
}

export const homeMessages = {
  "My profile": "我的主页",
  "Edit profile": "编辑主页",
  Nickname: "昵称",
  "Message to myself": "寄语",
  "Save profile": "保存主页",
  Cancel: "取消",
  "Only for this account in this browser. Nothing is published or linked to a player.":
    "仅保存在此浏览器的当前账号下，不公开，也不会认领球员档案。",
  "Featured shot": "代表球",
  "Choose featured shot": "选择代表球",
  "Choose a video below, mark a moment and save a note. Then pick your featured shot here.":
    "在下方选择录像，点「记一拍」保存笔记，再回来挑选代表球。",
  "Pick a moment from your own notes to replay here.": "从自己的笔记里选一拍，在这里反复回看。",
  "Change shot": "更换代表球",
  "Remove shot": "撤下代表球",
  "Play loop": "循环播放",
  Pause: "暂停",
  "Choose the original to watch here. No copy will be saved.": "重选原片即可在这里播放，不会保存副本。",
  "Rename recording": "录像改名",
  "Recording name": "录像名称",
  "Save name": "保存名称",
} as const
