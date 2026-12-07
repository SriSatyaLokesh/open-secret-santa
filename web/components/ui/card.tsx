import * as React from "react"
import { cn } from "@/lib/utils"

// .card: grained card stock, 24px radius, soft shadow. Layout (grid/gap) stays on the page.
function Card({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card"
      className={cn(
        "rounded-card bg-card bg-[image:var(--grain),var(--fibre)] p-6 text-card-foreground shadow-card",
        className
      )}
      {...props}
    />
  )
}

export { Card }
