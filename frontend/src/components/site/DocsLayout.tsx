import { ui } from "@/lib/ui"
import { Link, Outlet, useLocation } from "react-router"
import { cn } from "@/lib/utils"

const TABS = [
  { key: "entities", to: "/model/sim", label: ui("entities") },
  { key: "dictionary", to: "/model/sim/dictionary", label: ui("typeDictionary") },
  { key: "examples", to: "/model/sim/examples", label: ui("examples") },
]

export default function DocsLayout() {
  const { pathname } = useLocation()
  const active = pathname.startsWith("/model/sim/examples")
    ? "examples"
    : pathname.startsWith("/model/sim/dictionary") || pathname.startsWith("/model/sim/types/")
      ? "dictionary"
      : "entities"

  return (
    <>
      <div className="border-b border-line bg-soft/30">
        <div className="container-page flex h-11 items-center gap-1 overflow-x-auto">
          <Link to="/model" className="mr-1 shrink-0 text-sm text-muted-foreground hover:text-foreground">
            {ui("dataModel")}
          </Link>
          <span className="mr-2 shrink-0 text-sm text-muted-foreground">{ui("simulationModel010")}</span>
          {TABS.map((tab) => (
            <Link
              key={tab.key}
              to={tab.to}
              aria-current={active === tab.key ? "page" : undefined}
              className={cn(
                "shrink-0 rounded-full px-3 py-1.5 text-sm transition-colors",
                active === tab.key
                  ? "bg-card font-medium text-foreground shadow-sm ring-1 ring-line"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
            </Link>
          ))}
        </div>
      </div>
      <Outlet />
    </>
  )
}
