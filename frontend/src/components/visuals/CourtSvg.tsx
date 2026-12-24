import { useId, type ReactNode } from "react"
import { cn } from "@/lib/utils"

export const COURT = {
  length: 13.4,
  width: 6.1,
  netX: 6.7,
  singlesInset: 0.46,
  shortService: 1.98,
  doublesLongService: 0.76,
} as const

interface CourtSvgProps {
  className?: string
  solid?: boolean
  showDimensions?: boolean
  children?: ReactNode
  ariaLabel?: string
}

/**
 * 标准羽毛球场俯视图，坐标系与数据一致：
 * x ∈ [0, 13.4]，y ∈ [0, 6.1]。
 */
export default function CourtSvg({
  className,
  solid = true,
  showDimensions = false,
  children,
  ariaLabel = "羽毛球场俯视图",
}: CourtSvgProps) {
  const uid = useId().replace(/:/g, "")
  const line = "var(--court-line)"
  return (
    <svg
      viewBox="-1.2 -0.8 15.8 8.2"
      className={cn("h-auto w-full", className)}
      role="img"
      aria-label={ariaLabel}
    >
      <defs>
        <linearGradient id={`court-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--court)" />
          <stop offset="1" stopColor="color-mix(in oklch, var(--court) 78%, black)" />
        </linearGradient>
      </defs>

      <rect
        x={0}
        y={0}
        width={COURT.length}
        height={COURT.width}
        rx={0.06}
        fill={solid ? `url(#court-${uid})` : "transparent"}
        stroke={line}
        strokeOpacity={0.55}
        strokeWidth={0.04}
      />

      <g stroke={line} strokeOpacity={0.42} strokeWidth={0.028}>
        {/* 单打边线 */}
        <line x1={0} y1={COURT.singlesInset} x2={COURT.length} y2={COURT.singlesInset} />
        <line
          x1={0}
          y1={COURT.width - COURT.singlesInset}
          x2={COURT.length}
          y2={COURT.width - COURT.singlesInset}
        />
        {/* 双打后发球线 */}
        <line
          x1={COURT.doublesLongService}
          y1={0}
          x2={COURT.doublesLongService}
          y2={COURT.width}
        />
        <line
          x1={COURT.length - COURT.doublesLongService}
          y1={0}
          x2={COURT.length - COURT.doublesLongService}
          y2={COURT.width}
        />
        {/* 前发球线 */}
        <line
          x1={COURT.netX - COURT.shortService}
          y1={0}
          x2={COURT.netX - COURT.shortService}
          y2={COURT.width}
        />
        <line
          x1={COURT.netX + COURT.shortService}
          y1={0}
          x2={COURT.netX + COURT.shortService}
          y2={COURT.width}
        />
        {/* 中线 */}
        <line x1={0} y1={COURT.width / 2} x2={COURT.netX - COURT.shortService} y2={COURT.width / 2} />
        <line
          x1={COURT.netX + COURT.shortService}
          y1={COURT.width / 2}
          x2={COURT.length}
          y2={COURT.width / 2}
        />
      </g>

      {/* 网 */}
      <line
        x1={COURT.netX}
        y1={-0.12}
        x2={COURT.netX}
        y2={COURT.width + 0.12}
        stroke="var(--mark-fill)"
        strokeOpacity={0.85}
        strokeWidth={0.07}
      />
      <circle cx={COURT.netX} cy={0} r={0.07} fill="var(--mark-fill)" />
      <circle cx={COURT.netX} cy={COURT.width} r={0.07} fill="var(--mark-fill)" />

      {children}

      {showDimensions && (
        <g
          fill="var(--muted-foreground)"
          fontFamily="var(--font-mono)"
          fontSize={0.28}
          opacity={0.75}
        >
          <text x={COURT.netX} y={COURT.width + 0.62} textAnchor="middle">
            13.40 m
          </text>
          <text
            x={-0.5}
            y={COURT.width / 2}
            textAnchor="middle"
            transform={`rotate(-90 -0.5 ${COURT.width / 2})`}
          >
            6.10 m
          </text>
        </g>
      )}
    </svg>
  )
}
