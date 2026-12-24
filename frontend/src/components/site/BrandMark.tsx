import { cn } from "@/lib/utils"

/**
 * The site mark: the logo without its paper tile, so it sits on either theme.
 * The favicon keeps the tile — at 16px in a tab strip the background is what
 * makes the two shapes legible.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 100 100"
      width={28}
      height={28}
      className={cn("shrink-0", className)}
      aria-hidden="true"
    >
      <path
        fill="var(--mark-fill)"
        fillRule="evenodd"
        d="M 24 35 A 15 15 0 1 0 24 65 A 15 15 0 1 0 24 35 Z M 24 43.5 A 6.5 6.5 0 1 1 24 56.5 A 6.5 6.5 0 1 1 24 43.5 Z"
      />
      <path
        fill="var(--brand-fill)"
        fillRule="evenodd"
        d="M 32.1 69.37 A 21 21 0 0 0 32.1 30.63 L 68.02 17.56 A 17.5 17.5 0 0 1 81.09 50 A 17.5 17.5 0 0 1 68.02 82.44 Z M 48.16 33.08 L 68.57 25.65 A 10.75 10.75 0 1 1 72.25 46.5 L 53.29 46.5 A 29.5 29.5 0 0 0 48.16 33.08 Z M 53.29 53.5 L 72.25 53.5 A 10.75 10.75 0 1 1 68.57 74.35 L 48.16 66.92 A 29.5 29.5 0 0 0 53.29 53.5 Z"
      />
    </svg>
  )
}
