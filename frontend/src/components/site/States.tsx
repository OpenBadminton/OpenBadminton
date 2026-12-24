import { ui } from "@/lib/ui"
import type { ReactNode } from "react"
import { Button, buttonVariants } from "@/components/ui/button"
import { ArrowLeft, RotateCw } from "lucide-react"
import { Link } from "react-router"
import { t } from "@/lib/messages"
import RateNotice from "./RateNotice"

export function LoadingBlock({ label = ui("loadingLabel") }: { label?: string }) {
  return (
    <div className="container-page flex min-h-[50svh] flex-col items-center justify-center gap-4 py-24">
      <div className="relative size-4">
        <span className="absolute inset-0 animate-spin rounded-full border border-transparent border-t-brand" />
      </div>
      <p className="text-sm text-muted-foreground">{label}…</p>
    </div>
  )
}

export function ErrorBlock({ message, retry = true }: { message: string; retry?: boolean }) {
  if (message === t("api.rateLimited")) return <div className="container-page py-12"><RateNotice /></div>
  return (
    <div className="container-page flex min-h-[50svh] flex-col items-center justify-center gap-4 py-24 text-center">
      <h1 className="display-md">{ui("couldNotLoadThisRecord")}</h1>
      <p className="max-w-md text-sm text-muted-foreground">{message}</p>
      <p className="max-w-md text-xs text-muted-foreground">
        {ui("checkTheDataServiceAndTry")}
      </p>
      <div className="mt-2 flex gap-2">
        {retry && (
          <Button variant="outline" onClick={() => window.location.reload()}>
            <RotateCw className="size-4" />
            {ui("retry")}
          </Button>
        )}
        <Button variant="ghost" render={<Link to="/" />}>
          <ArrowLeft className="size-4" />
          {ui("backToHome")}
        </Button>
      </div>
    </div>
  )
}

export function NotFoundBlock({
  title,
  message,
  backTo,
  backLabel,
}: {
  title: string
  message: string
  backTo: string
  backLabel: string
}) {
  return (
    <section className="container-page flex min-h-[50svh] flex-col items-center justify-center py-20 text-center">
      <span className="num font-mono text-xs text-muted-foreground">404</span>
      <h1 className="display-md mt-4">{title}</h1>
      <p className="mt-3 max-w-md text-sm text-muted-foreground">{message}</p>
      <div className="mt-6 flex gap-2">
        <Link to={backTo} className={buttonVariants()}>
          {backLabel}
        </Link>
        <Link to="/" className={buttonVariants({ variant: "outline" })}>
          {ui("backToHome")}
        </Link>
      </div>
    </section>
  )
}

export function EmptyBlock({
  title,
  children,
}: {
  title: string
  children?: ReactNode
}) {
  return (
    <div className="rounded-xl border border-dashed border-line bg-soft/50 px-6 py-10 text-center">
      <p className="text-sm font-medium">{title}</p>
      {children && <p className="mt-1 text-xs text-muted-foreground">{children}</p>}
    </div>
  )
}
