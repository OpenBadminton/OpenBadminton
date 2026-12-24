import { ui } from "@/lib/ui"
import { Link } from "react-router"
import type { FieldInfo } from "@/lib/types"
import { cn } from "@/lib/utils"
import { fmtDefault, typeHref } from "@/lib/format"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

function TypeCell({ field }: { field: FieldInfo }) {
  const refs = field.refs?.filter((r) => r !== "null") ?? []
  if (field.ref) {
    return (
      <Link
        to={typeHref(field.ref)}
        className="font-mono text-xs text-brand underline-offset-4 hover:underline"
      >
        {field.type}
      </Link>
    )
  }
  if (refs.length > 0) {
    return (
      <span className="font-mono text-xs text-foreground/75">
        {field.type.split(new RegExp(`(${refs.join("|")})`)).map((part, i) =>
          refs.includes(part) ? (
            <Link key={i} to={typeHref(part)} className="text-brand underline-offset-4 hover:underline">
              {part}
            </Link>
          ) : (
            <span key={i}>{part}</span>
          ),
        )}
      </span>
    )
  }
  return <span className="font-mono text-xs text-foreground/75">{field.type}</span>
}

export default function FieldTable({ fields }: { fields: FieldInfo[] }) {
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-card">
      <Table>
        <TableHeader>
          <TableRow className="bg-soft/60 hover:bg-soft/60">
            <TableHead className="h-9 pl-4 text-xs font-medium">{ui("fields")}</TableHead>
            <TableHead className="h-9 text-xs font-medium">{ui("type")}</TableHead>
            <TableHead className="h-9 text-xs font-medium">{ui("constraints")}</TableHead>
            <TableHead className="h-9 pr-4 text-xs font-medium">{ui("description")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {fields.map((field) => (
            <TableRow key={field.name} id={`field-${field.name}`} className="scroll-mt-24">
              <TableCell className="max-w-[190px] pl-4 align-top whitespace-normal">
                <div className="flex items-start gap-2">
                  <span
                    className={cn(
                      "mt-[7px] size-1.5 shrink-0 rounded-full",
                      field.required ? "bg-foreground" : "bg-line",
                    )}
                    title={field.required ? ui("required") : ui("optional")}
                  />
                  <div className="min-w-0">
                    <div className="font-mono text-sm font-medium leading-snug">{field.name}</div>
                    <div className="mt-0.5 text-xs text-muted-foreground">{field.label}</div>
                  </div>
                </div>
              </TableCell>
              <TableCell className="align-top whitespace-normal">
                <TypeCell field={field} />
                {field.nullable && (
                  <div className="mt-1 font-mono text-2xs text-muted-foreground">{ui("nullable")}</div>
                )}
              </TableCell>
              <TableCell className="align-top whitespace-normal">
                <div className="flex flex-wrap items-center gap-1">
                  {field.unit && (
                    <span className="rounded border border-line bg-soft px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">
                      {field.unit}
                    </span>
                  )}
                  {field.hasDefault && (
                    <span className="font-mono text-2xs text-muted-foreground">
                      = {fmtDefault(field.default)}
                    </span>
                  )}
                </div>
              </TableCell>
              <TableCell className="max-w-[420px] align-top whitespace-normal pr-4">
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {field.description || "—"}
                </p>
                {field.options && field.options.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {field.options.slice(0, 6).map((opt) => (
                      <span
                        key={opt.value}
                        className="rounded border border-line bg-soft px-1.5 py-0.5 text-2xs text-muted-foreground"
                        title={opt.value}
                      >
                        {opt.label}
                      </span>
                    ))}
                    {field.options.length > 6 && (
                      <span className="px-1 text-2xs text-muted-foreground">
                        +{field.options.length - 6}
                      </span>
                    )}
                  </div>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="flex items-center gap-3 border-t border-line bg-soft/40 px-4 py-2 text-2xs text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <span className="size-1.5 rounded-full bg-foreground" />
          {ui("required")}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="size-1.5 rounded-full bg-line" />
          {ui("optional")}
        </span>
        <span className="ml-auto">{ui("total")}{fields.length} {ui("fieldsLabel")}</span>
      </div>
    </div>
  )
}
