import { useId, useRef, useState } from "react"
import { FileVideo } from "lucide-react"
import { annotationLocale as currentLocale } from "@/lib/annotationApi"
import "./annotation-start.css"

type Mode = "gold" | "review"
type Props = {
  onSelect: (file: File, mode: Mode) => void
  busy: boolean
  error: string
  progress?: string
}

function CourtLines() {
  return (
    <svg className="annotation-court" viewBox="0 0 400 144" fill="none" aria-hidden="true">
      <g transform="matrix(1 .08 -.6 .74 95 -46)" stroke="currentColor" strokeWidth="2">
        <path d="M0 0H440V200H0ZM0 15H440M0 185H440M25 0V200M415 0V200M155 0V200M285 0V200M0 100H155M285 100H440" />
        <path d="M220-8V208" strokeWidth="4" />
      </g>
      <g transform="translate(292 68) rotate(45)" fill="var(--lime)" stroke="var(--lime)" strokeLinejoin="round">
        <path d="M-11 13H11V18A11 11 0 0 1-11 18Z" />
        <path d="M-11 8-27-23-19-29-9-25 0-31 9-25 19-29 27-23 11 8Z" />
        <path d="M-18-29-6 8M0-31V8M18-29 6 8M-17-3H17" stroke="#074c3c" strokeWidth="2" />
      </g>
    </svg>
  )
}

export default function AnnotationStart({ onSelect, busy, error, progress }: Props) {
  const zh = currentLocale() === "zh-Hans"
  const [mode, setMode] = useState<Mode>("gold")
  const picker = useRef<HTMLInputElement>(null)
  const id = useId()
  const choose = zh ? "选择原片" : "Choose original video"
  const modes = [
    {
      value: "gold",
      title: zh ? "独立盲标（金标）" : "Blind annotation (gold)",
      description: zh ? "逐拍手动标记，不显示自动识别结果或外部建议。"
        : "Mark shots by hand without seeing automatic results or external suggestions.",
    },
    {
      value: "review",
      title: zh ? "辅助复盘（常规协作）" : "Assisted review",
      description: zh ? "可参考自动识别结果，手动调整标记。外部建议需你确认后才会采用。"
        : "Edit automatic results by hand. External suggestions are optional and require your approval.",
    },
  ] as const

  return (
    <section className="annotation-start" aria-labelledby={`${id}-heading`}>
      <div className="annotation-panel">
        <div className="annotation-intro">
          <CourtLines />
          <h2 id={`${id}-heading`}>{zh ? "逐拍标注" : "Shot annotation"}</h2>
          <p id={`${id}-storage`}>
            {zh ? "原片留在本机，标注保存到你的账号。下次选择同一文件即可继续。"
              : "Your video stays on this device. Annotations are saved to your account. Select the same file to continue later."}
          </p>
        </div>
        <div className="annotation-controls">
          <fieldset disabled={busy}>
            <legend>{zh ? "标注模式" : "Annotation mode"}</legend>
            {modes.map(option => (
              <label className="annotation-option" key={option.value}>
                <input type="radio" name={`${id}-mode`} value={option.value} data-action={`mode-${option.value}`}
                  checked={mode === option.value} onChange={() => setMode(option.value)}
                  aria-labelledby={`${id}-${option.value}`} aria-describedby={`${id}-${option.value}-info`} />
                <span>
                  <strong id={`${id}-${option.value}`}>{option.title}</strong>
                  <small id={`${id}-${option.value}-info`}>{option.description}</small>
                </span>
              </label>
            ))}
          </fieldset>
          <input ref={picker} hidden type="file" accept="video/*,.mp4,.mov,.webm" data-action="original-file"
            aria-label={choose} disabled={busy} onChange={event => {
              const file = event.currentTarget.files?.[0]
              // Allow choosing the same original again after a failed or cancelled open.
              event.currentTarget.value = ""
              if (file && !busy) onSelect(file, mode)
            }} />
          <button type="button" className="my-primary" data-action="choose-original" disabled={busy}
            aria-describedby={`${id}-storage`} onClick={() => picker.current?.click()}>
            <FileVideo size={18} aria-hidden="true" />{choose}
          </button>
          {error ? <p data-action="annotation-error" role="alert">{error}</p>
            : (busy || progress) && <p data-action="annotation-progress" role="status">{progress || (zh ? "处理中…" : "Working…")}</p>}
        </div>
      </div>
    </section>
  )
}
