import type { ReactNode } from "react"
import type { TypeDetail } from "@/lib/types"
import CourtPreview from "./CourtPreview"
import PlayerPreview from "./PlayerPreview"
import MatchPreview from "./MatchPreview"
import StrokePreview from "./StrokePreview"
import ShuttlePreview from "./ShuttlePreview"
import PointPreview from "./PointPreview"
import PlayerStatePreview from "./PlayerStatePreview"
import EnvironmentPreview from "./EnvironmentPreview"
import EquipmentPreview from "./EquipmentPreview"
import MatchupPreview from "./MatchupPreview"

const PREVIEWS: Record<string, (props: { example: unknown }) => ReactNode> = {
  CourtState: CourtPreview,
  Player: PlayerPreview,
  MatchState: MatchPreview,
  Stroke: StrokePreview,
  ShuttleState: ShuttlePreview,
  PointState: PointPreview,
  PlayerStateData: PlayerStatePreview,
  Environment: EnvironmentPreview,
  Equipment: EquipmentPreview,
  Matchup: MatchupPreview,
}

export function hasPreview(detail: TypeDetail) {
  return Boolean(detail.example && PREVIEWS[detail.name])
}

export default function EntityPreview({ detail }: { detail: TypeDetail }) {
  const Preview = PREVIEWS[detail.name]
  if (!Preview || !detail.example) return null
  return <Preview example={detail.example} />
}
