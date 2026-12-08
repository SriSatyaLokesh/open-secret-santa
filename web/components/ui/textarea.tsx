import * as React from "react"
import { cn } from "@/lib/utils"

// .field textarea look
function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "w-full min-w-0 placeholder:text-muted min-h-24 resize-y rounded-input border border-input bg-card px-4 py-3 text-base leading-[1.4] font-medium text-ink disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
