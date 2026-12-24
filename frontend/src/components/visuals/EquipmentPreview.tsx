import { num, obj } from "./data"

function Racket({ mass, balance }: { mass: number; balance: number }) {
  // 简化画法：拍头 340 mm 长、拍柄 200 mm，平衡点按 675 mm 全长映射。
  const total = 675
  const balanceY = 22 + (balance / total) * 170
  return (
    <svg viewBox="0 0 170 250" className="h-auto w-full" role="img" aria-label="球拍参数示意">
      <g fill="none" stroke="var(--brand)" strokeWidth="2">
        <ellipse cx="85" cy="70" rx="38" ry="48" strokeWidth="2.4" />
        <line x1="85" y1="118" x2="85" y2="172" />
        <rect x="78.5" y="172" width="13" height="54" rx="5" fill="var(--brand)" fillOpacity="0.12" />
      </g>
      <clipPath id="head-clip">
        <ellipse cx="85" cy="70" rx="37" ry="47" />
      </clipPath>
      <g clipPath="url(#head-clip)">
        <g stroke="var(--line)" strokeWidth="0.7">
          {Array.from({ length: 7 }).map((_, i) => (
            <line key={`vc${i}`} x1={51 + i * 10} y1={20} x2={51 + i * 10} y2={122} />
          ))}
          {Array.from({ length: 11 }).map((_, i) => (
            <line key={`hc${i}`} x1={40} y1={24 + i * 9} x2={132} y2={24 + i * 9} />
          ))}
        </g>
      </g>
      <line
        x1="38"
        y1={balanceY}
        x2="132"
        y2={balanceY}
        stroke="var(--mark-fill)"
        strokeWidth="1.5"
        strokeDasharray="3 3"
      />
      <circle cx="85" cy={balanceY} r="3" fill="var(--mark-fill)" />
      <text x="136" y={balanceY + 3} fontSize="8" fill="var(--muted-foreground)" fontFamily="var(--font-mono)">
        {balance} mm
      </text>
      <text x="136" y="160" fontSize="8" fill="var(--muted-foreground)" fontFamily="var(--font-mono)">
        {mass} g
      </text>
    </svg>
  )
}

export default function EquipmentPreview({ example }: { example: unknown }) {
  const e = obj(example)
  return (
    <div className="grid gap-4 lg:grid-cols-[0.8fr_1.2fr]">
      <div className="rounded-xl border border-line bg-soft/40 p-4">
        <div className="mb-2 flex items-center justify-between">
          <span className="kicker text-2xs">球拍示意</span>
          <span className="font-mono text-2xs text-muted-foreground">675 mm</span>
        </div>
        <Racket mass={num(e.racket_mass)} balance={num(e.balance)} />
      </div>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <Big label="拍重" value={num(e.racket_mass).toFixed(0)} unit="g" />
          <Big label="平衡点" value={num(e.balance).toFixed(0)} unit="mm" />
          <Big label="线张力" value={num(e.string_tension).toFixed(1)} unit="lb" />
          <Big label="握把" value={num(e.grip_size).toFixed(2)} />
        </div>
        <div className="space-y-3 rounded-xl border border-line bg-soft/40 p-4">
          {[
            ["中杆硬度", num(e.shaft_stiffness)],
            ["鞋底抓地", num(e.shoe_grip)],
            ["握把尺寸", num(e.grip_size)],
          ].map(([label, value]) => (
            <div key={String(label)}>
              <div className="flex justify-between text-2xs">
                <span className="text-muted-foreground">{label}</span>
                <span className="num">{(value as number).toFixed(2)}</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-soft">
                <div
                  className="h-full rounded-full bg-brand"
                  style={{ width: `${Math.min(100, (value as number) * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
        <p className="text-2xs leading-relaxed text-muted-foreground">
          拍重与平衡点决定挥重；线张力与中杆硬度决定力量与控制。示例是 88 g / 295 mm / 28 lb（约 3U）。
        </p>
      </div>
    </div>
  )
}

function Big({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="rounded-lg border border-line bg-card px-3 py-2.5">
      <div className="text-2xs uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1 flex items-baseline gap-1">
        <span className="num text-base font-medium leading-none">{value}</span>
        {unit && <span className="font-mono text-2xs text-muted-foreground">{unit}</span>}
      </div>
    </div>
  )
}
