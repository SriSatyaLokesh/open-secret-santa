import * as React from "react"
import { cn } from "@/lib/utils"
import { CheckIcon } from "lucide-react"
import { Checkbox as CheckboxPrimitive } from "radix-ui"

// .check input: 24px box, blue (accent-2) when checked like the native accent-color.
function Checkbox({
  className,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "peer mt-2 grid size-6 shrink-0 place-content-center rounded-[6px] border border-input bg-card cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-accent-2 data-[state=checked]:bg-accent-2 data-[state=checked]:text-card",
        className
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator data-slot="checkbox-indicator">
        <CheckIcon className="size-4" strokeWidth={3} aria-hidden="true" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox }
