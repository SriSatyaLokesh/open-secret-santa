import * as React from "react"
import { cn } from "@/lib/utils"

// .field input look. Native types (date included) stay native.
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "w-full min-w-0 placeholder:text-muted min-h-[52px] rounded-input border border-input bg-card px-4 py-3 text-base leading-[1.4] font-medium text-ink disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      {...props}
    />
  )
}

export { Input }
