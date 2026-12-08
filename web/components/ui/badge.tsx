import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

// .pill (+ --mint / --coral)
const badgeVariants = cva(
  "inline-flex min-h-8 items-center justify-self-start rounded-pill px-3 text-sm",
  {
    variants: {
      variant: {
        default: "bg-paper-3 text-ink-2 dark:bg-rule",
        mint: "bg-mint text-ink",
        coral: "bg-accent-3 text-ink",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return (
    <span
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
