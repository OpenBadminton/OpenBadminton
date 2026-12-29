import { useLayoutEffect, useRef, useState } from "react"
import { ArrowDown, ArrowRight, ArrowUp, X } from "lucide-react"
import { Link } from "react-router"
import { currentLocale } from "@/lib/messages"
import { usePageTitle } from "@/lib/format"
import doubles from "@/assets/paris/doubles.webp"
import "./landing.css"

const original = "https://commons.wikimedia.org/wiki/File:Épreuve_Badminton_Jeux_Olympiques_2024_Arena_Porte_Chapelle_-_Paris_XVIII_(FR75)_-_2024-07-28_-_54.jpg"
const license = "https://creativecommons.org/licenses/by-sa/4.0/"

// Measured on the same Paris photograph, in a 2000 × 1836 coordinate system.
const corners = [[240, 500], [1174, 438], [1758, 1397], [518, 1506]]
const players = [
  { x: 570, y: 381, w: 132, h: 272, footX: 638, footY: 647 },
  { x: 982, y: 336, w: 160, h: 290, footX: 1044, footY: 613 },
  { x: 811, y: 890, w: 176, h: 331, footX: 895, footY: 1206 },
  { x: 1050, y: 980, w: 255, h: 289, footX: 1182, footY: 1251 },
]

function Court({ zh }: { zh: boolean }) {
  const names = zh ? ["远1", "远2", "近1", "近2"] : ["A1", "A2", "B1", "B2"]
  return <div className="landing-frame">
    <img src={doubles} width={1920} height={1763} fetchPriority="high" draggable={false}
      alt={zh ? "2024 巴黎奥运会羽毛球女双，四名球员在场上对打" : "Four players in a women’s doubles rally at the Paris 2024 Olympics"} />
    <div className="landing-shade" />
    <svg viewBox="0 0 2000 1836" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <clipPath id="landing-reveal"><rect width="2000" height="1836" /></clipPath>
        <mask id="landing-clear">
          <rect width="100%" height="100%" fill="white" />
          <path d="M580 432L668 434L674 531L585 534ZM1011 380L1067 365L1134 451L1110 462L1067 429L1065 511L994 517ZM835 936L948 932L957 1058L850 1074ZM1130 1021L1258 980L1250 1084L1135 1101Z" fill="black" />
        </mask>
      </defs>
      <g className="landing-lines" mask="url(#landing-clear)" clipPath="url(#landing-reveal)">
        <polygon points={corners.map(pair => pair.join(",")).join(" ")} fill="#25fde411" />
        <path d="M312 495L616 1498M1104 443L1664 1405M252 543L1200 480M320 787L1341 715M401 1084L1515 997M495 1428L1716 1332M712 469L838 751M968 1040L1122 1453" fill="none" strokeWidth={1.5} />
        {corners.map(([x, y]) => <circle key={x} cx={x} cy={y} r={14} fill="#072e30" />)}
      </g>
      {players.map(({x, y, w, h, footX, footY}, i) => <g className="landing-person" key={x} color={i < 2 ? "#ffb586" : "#dafa69"}>
        <ellipse cx={footX} cy={footY} rx={51} ry={11} fill="currentColor" fillOpacity=".14" stroke="currentColor" strokeWidth="1.4" />
        <path transform={`translate(${x} ${y})`} d={`M25 0H0v25 M0 ${h-25}v25h25 M${w-25} 0h25v25 M${w} ${h-25}v25h-25`} fill="none" stroke="currentColor" strokeWidth="2.25" />
        <g transform={`translate(${i % 2 ? x + w + 12 : x - 110} ${y})`}>
          <rect width={98} height={52} rx={9} fill="currentColor" />
          <text x={49} y={37} textAnchor="middle" fontSize={34} fontWeight={700} fill="#082923">{names[i]}</text>
        </g>
      </g>)}
      <g className="landing-shuttle" transform="translate(1126 231)" stroke="#ffef5c" fill="none" strokeWidth={2}>
        <circle r={24} /><path d="M24 0H88" />
        <text x={100} y={10} fill="#fff575" stroke="none" fontSize={30} fontWeight={700}>{zh ? "本帧球点" : "Shuttle"}</text>
      </g>
    </svg>
    <div className="landing-beam" />
  </div>
}

const clamp = (x: number) => Math.max(0, Math.min(1, x))
function ease(x: number, a: number, b: number) {
  const t = clamp((x-a)/(b-a))
  return t*t*(3-2*t)
}
const stops = [0, .426, .828, 1]

// The document owns scrolling and the site router owns positions on Back/Forward.
// Only the stage is sticky. Recompute each frame from scroll position, not timers.
function useCourtScroll() {
  const root = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [step, setStep] = useState(0)
  useLayoutEffect(() => {
    const container = root.current!, panel = stage.current!
    const labels = panel.querySelectorAll<SVGGElement>(".landing-person")
    const reduced = matchMedia("(prefers-reduced-motion: reduce)")
    let frame = 0, previous = -1
    function update() {
      frame = 0
      const total = Math.max(1, container.offsetHeight - panel.offsetHeight)
      const p = clamp(scrollY / total)
      const phase = p < .102 ? 0 : p < .474 ? 1 : p < .886 ? 2 : 3
      if (phase !== previous) { setStep(phase); previous = phase }
      const down = clamp((p - .102) / .294), up = clamp((p - .474) / .282)
      const sweep = phase === 2 ? up : down
      const focus = reduced.matches ? +(p >= .792) : ease(p, .756, .828)
      const reveal = reduced.matches ? +(phase === 3) : ease(p, .858, 1)
      const line = (145 + 1435 * down) / 1836
      const beam = phase === 2 ? (1580 - 1435 * up) / 1836 : line
      const css = (name: string, value: number) => panel.style.setProperty(`--${name}`, String(value))
      css("page", p)
      css("down", down); css("up", up)
      css("wipe", reduced.matches ? +(down > .45) : line)
      css("beam", reduced.matches ? 0 : ease(sweep, 0, .095) * (1 - ease(sweep, .9, 1)))
      css("scan-y", beam)
      css("shade", focus * .64 - reveal * .24)
      css("lines", down === 0 ? 0 : 1 - .32 * ease(p, .474, .552) - .43 * focus)
      css("ball", ease(p, .732, .786))
      css("annotation", 1 - ease(p, .842, .895))
      labels.forEach((label, i) => {
        const at = (1580 - players[i].y - players[i].h / 2) / 1435
        label.style.opacity = String(reduced.matches ? +(up > .5) : ease(up, at - .094, at + .094))
      })
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(update) }
    update()
    const observer = new ResizeObserver(schedule)
    observer.observe(container)
    window.addEventListener("scroll", schedule, { passive: true })
    window.addEventListener("pageshow", schedule)
    reduced.addEventListener("change", schedule)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener("scroll", schedule)
      window.removeEventListener("pageshow", schedule)
      reduced.removeEventListener("change", schedule)
    }
  }, [])
  function jump(index: number) {
    const distance = root.current!.offsetHeight - stage.current!.offsetHeight
    window.scrollTo({ top: Math.round(distance * stops[index]), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" })
  }
  return { root, stage, step, jump }
}

export default function Landing() {
  usePageTitle()
  const zh = currentLocale() === "zh-Hans"
  const { root, stage, step, jump } = useCourtScroll()
  const credits = useRef<HTMLDialogElement>(null)
  const scans = zh ? ["场地标定", "球员识别"] : ["Court lines", "Players"]
  const cues = zh ? ["向下滚动", "继续扫描", "比赛查询", "回到顶部"] : ["Scroll down", "Scan players", "Match results", "Back to top"]
  return <div ref={root} className="landing" lang={zh ? "zh-Hans" : "en"}>
    <div ref={stage} className="landing-stage" data-step={step}>
      <div className="landing-meter" />
      <Court zh={zh} />
      <div className="landing-copy">
        <div hidden={step !== 0}>
          <h1>{zh ? <>看懂一场比赛，<br />也看懂自己打的<br /><em>每一分。</em></> : <>Read the match.<br />See your game,<br /><em>rally by rally.</em></>}</h1>
          <div className="landing-actions">
            <button onClick={() => jump(3)}>{zh ? "比赛查询" : "Match results"}<ArrowDown aria-hidden /></button>
            <button onClick={() => jump(1)}>{zh ? "看场上标注" : "See the court"}<ArrowDown aria-hidden /></button>
          </div>
        </div>
        <div className="landing-scan" hidden={step !== 1 && step !== 2}>
          <div className="landing-label">{zh ? "人工标注" : "Annotated photo"}</div>
          <h2>{scans[step - 1]}</h2>
          <p>{step === 1 ? (zh ? "沿着四个场角，看清双打边界和发球线。" : "Follow the four corners to see the doubles court and service lines.") : (zh ? "两队四个人，谁在网前，谁守后场？" : "Who covers the net? Who guards the back court?")}</p>
          <div className="landing-steps">
            {scans.map((name, i) => <button key={name} onClick={() => jump(i+1)} aria-current={step === i+1 ? "step" : undefined}>{name}</button>)}
          </div>
        </div>
        <div hidden={step !== 3}>
          <h2>{zh ? <>查赛果，<br /><em>看交手记录</em></> : <>Match results.<br /><em>Head-to-heads.</em></>}</h2>
          <div className="landing-actions"><Link to="/data">{zh ? "查比赛" : "Find matches"}<ArrowRight aria-hidden /></Link></div>
        </div>
      </div>
      <div className="landing-controls">
        <button className="landing-credit" aria-haspopup="dialog" onClick={() => credits.current?.showModal()}>{zh ? "摄影" : "Photo"} · Chabe01</button>
        <button className="landing-cue" onClick={() => jump((step+1)%4)}>{cues[step]}{step === 3 ? <ArrowUp aria-hidden /> : <ArrowDown aria-hidden />}</button>
      </div>
    </div>
    <dialog className="landing-rights" ref={credits} aria-labelledby="landing-attribution">
      <button aria-label={zh ? "关闭" : "Close"} onClick={() => credits.current?.close()}><X aria-hidden /></button>
      <h2 id="landing-attribution">{zh ? "摄影与许可" : "Photo and licence"}</h2>
      <p><a href={original} target="_blank" rel="noopener noreferrer">{zh ? "2024 巴黎奥运会羽毛球女双" : "Women’s doubles at the Paris 2024 Olympics"}</a><br />Chabe01 / Wikimedia Commons</p>
      <p>{zh ? "原图及经缩放、裁切、压暗、人物分层和人工标注的改编图均采用" : "The original and this resized, cropped, shaded, layered and annotated adaptation are licensed under"} <a href={license} target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>{zh ? "。" : "."}</p>
    </dialog>
  </div>
}
