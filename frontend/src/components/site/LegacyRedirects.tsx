import { Navigate, useParams } from "react-router"

export function LegacyType() {
  const { name } = useParams()
  return <Navigate to={name ? `/model/sim/types/${name}` : "/model/sim/dictionary"} replace />
}

export function LegacyExample() {
  const { name } = useParams()
  return <Navigate to={name ? `/model/sim/examples/${name}` : "/model/sim/examples"} replace />
}
