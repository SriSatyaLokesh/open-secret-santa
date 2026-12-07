import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

const alertVariants = cva("", {
  variants: {
    variant: {
      // .err-note: small note with a coral edge
      default:
        "grid gap-1 rounded-stock bg-card p-4 shadow-[inset_4px_0_0_var(--color-accent-3),var(--shadow-card)] *:data-[slot=button]:mt-2 *:data-[slot=button]:justify-self-start",
      // .card.errbox: page-level error card with a red edge
      error:
        "grid justify-items-start gap-4 rounded-card bg-card bg-[image:var(--grain),var(--fibre)] p-6 shadow-[var(--shadow-card),inset_4px_0_0_var(--color-error)]",
      // .notice: quiet paper strip
      notice: "rounded-stock bg-paper-2 px-4 py-3 text-sm text-ink-2",
    },
  },
  defaultVariants: {
    variant: "default",
  },
})

// No built-in role: pass role="alert" (errors) or role="status" yourself, as the pages did.
function Alert({
  className,
  variant,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  return (
    <div
      data-slot="alert"
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  )
}

function AlertTitle({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="alert-title" className={cn("font-semibold", className)} {...props} />
}

function AlertDescription({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="alert-description" className={cn("text-muted", className)} {...props} />
}

export { Alert, AlertTitle, AlertDescription }
