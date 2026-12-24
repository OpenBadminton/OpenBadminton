import {
  Activity,
  Feather,
  LayoutGrid,
  Swords,
  Target,
  Trophy,
  UserRound,
  Wind,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react"

const ICONS: Record<string, LucideIcon> = {
  Player: UserRound,
  CourtState: LayoutGrid,
  Environment: Wind,
  Equipment: Wrench,
  Matchup: Swords,
  MatchState: Trophy,
  PlayerStateData: Activity,
  ShuttleState: Feather,
  PointState: Target,
  Stroke: Zap,
}

export function entityIcon(name: string): LucideIcon {
  return ICONS[name] ?? Feather
}

export default function EntityIcon({
  name,
  className,
}: {
  name: string
  className?: string
}) {
  const Icon = entityIcon(name)
  return <Icon className={className} strokeWidth={1.6} />
}
