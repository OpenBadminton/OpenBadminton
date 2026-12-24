import { ui } from "@/lib/ui"
import { Link } from "react-router"
import { ArrowLeft } from "lucide-react"
import { buttonVariants } from "@/components/ui/button"
import { usePageTitle } from "@/lib/format"

export default function NotFound() {
  usePageTitle(ui("pageNotFound"))
  return (
    <section className="container-page flex min-h-[60svh] flex-col items-center justify-center py-20 text-center">
      <span className="num font-mono text-xs text-muted-foreground">404</span>
      <h1 className="display-lg mt-4">{ui("pageNotFound")}</h1>
      <p className="mt-3 max-w-md text-sm text-muted-foreground">{ui("thisPageMayHaveMovedOr")}</p>
      <div className="mt-7 flex gap-2">
        <Link to="/" className={buttonVariants()}>
          <ArrowLeft className="size-4" />
          {ui("backToHome")}
        </Link>
        <Link to="/data" className={buttonVariants({ variant: "outline" })}>
          {ui("browseRecords")}
        </Link>
      </div>
    </section>
  )
}
