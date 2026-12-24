import { num, obj } from "./data"

export default function EnvironmentPreview({ example }: { example: unknown }) {
  const e = obj(example)
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Derived
          label="空气密度 ρ"
          value={num(e.air_density).toFixed(4)}
          unit="kg/m³"
          note="由温度、湿度、气压算出"
        />
        <Derived
          label="阻力系数 k"
          value={num(e.drag_k).toFixed(4)}
          unit="1/m"
          note="ρSCd / 2m"
        />
        <Derived
          label="终端速度"
          value={num(e.terminal_velocity).toFixed(3)}
          unit="m/s"
          note="√(g / k)"
        />
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Cell label="温度" value={`${num(e.temperature).toFixed(0)} °C`} />
        <Cell label="相对湿度" value={`${Math.round(num(e.humidity) * 100)} %`} />
        <Cell label="海拔" value={`${num(e.altitude).toFixed(0)} m`} />
        <Cell label="气压" value={e.pressure === null ? "按海拔算" : `${num(e.pressure).toFixed(1)} hPa`} />
        <Cell label="球速标号" value={String(num(e.shuttle_class))} />
        <Cell label="球磨损" value={num(e.shuttle_wear).toFixed(2)} />
        <Cell label="地面摩擦" value={num(e.floor_friction).toFixed(2)} />
        <Cell label="天花板" value={`${num(e.ceiling).toFixed(1)} m`} />
      </div>

      <div className="rounded-xl border border-line bg-soft/40 p-3">
        <p className="text-2xs leading-relaxed text-muted-foreground">
          空气密度、阻力系数与终端速度由温度、湿度、气压算出，不需要手动输入。
        </p>
      </div>
    </div>
  )
}

function Derived({
  label,
  value,
  unit,
  note,
}: {
  label: string
  value: string
  unit: string
  note: string
}) {
  return (
    <div className="rounded-xl border border-line bg-card p-4">
      <div className="text-2xs uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-2 flex items-baseline gap-1.5">
        <span className="num text-2xl font-medium leading-none">{value}</span>
        <span className="font-mono text-2xs text-muted-foreground">{unit}</span>
      </div>
      <div className="mt-2 text-2xs text-muted-foreground">{note}</div>
    </div>
  )
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-line bg-card px-3 py-2.5">
      <div className="text-2xs uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="num mt-1 text-sm">{value}</div>
    </div>
  )
}
