import { ui } from "@/lib/ui"
import { Check, Copy, Download } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useCopy } from "@/lib/format"

export default function CopyButton({
  text,
  label = ui("copy"),
  className,
}: {
  text: string
  label?: string
  className?: string
}) {
  const { copied, copy } = useCopy()
  return (
    <Button variant="outline" size="sm" className={className} onClick={() => copy(text)}>
      {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      {copied ? ui("copied") : label}
    </Button>
  )
}

export function DownloadButton({
  href,
  filename,
  label = ui("downloadJSON"),
  className,
}: {
  href: string
  filename?: string
  label?: string
  className?: string
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      className={className}
      render={<a href={href} download={filename} />}
    >
      <Download className="size-3.5" />
      {label}
    </Button>
  )
}
