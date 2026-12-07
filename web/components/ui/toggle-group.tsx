import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui"

// Three Hum looks for pressed-state groups. type="multiple" items are
// aria-pressed buttons, each its own Tab stop (rovingFocus off, as the old
// checkbox chips were); type="single" items are role="radio" + aria-checked
// with Radix roving focus (one Tab stop, arrow keys move), like a radio group.
const groupVariants = cva("", {
  variants: {
    variant: {
      chip: "flex flex-wrap gap-2", // .chip checkboxes as card-stock chips
      sides: "grid grid-cols-2 gap-1 rounded-stock bg-paper-3 p-1", // .sides segmented switch
      opt: "flex flex-wrap gap-2", // .opt pill choices
    },
  },
  defaultVariants: { variant: "chip" },
})

const itemVariants = cva(
  "inline-flex cursor-pointer items-center justify-center font-semibold disabled:cursor-not-allowed",
  {
    variants: {
      variant: {
        chip: "min-h-11 rounded-stock bg-card px-4 text-[0.9375rem] shadow-[inset_0_0_0_1px_var(--color-rule),0_3px_0_0_var(--color-edge)] transition-[translate,box-shadow] duration-(--dur-micro) ease-snap disabled:opacity-55 data-[state=on]:translate-y-px data-[state=on]:bg-ink data-[state=on]:text-paper data-[state=on]:shadow-[0_3px_0_0_var(--color-ink-2)]",
        sides: "min-h-12 rounded-[calc(var(--radius-stock)-4px)] bg-transparent text-base leading-none text-ink-2 data-[state=on]:bg-card data-[state=on]:text-ink data-[state=on]:shadow-[inset_0_0_0_1px_var(--color-rule),0_3px_0_0_var(--color-edge)]",
        opt: "min-h-11 rounded-pill border border-input bg-card px-4 text-sm leading-none text-ink disabled:opacity-45 data-[state=on]:border-ink data-[state=on]:bg-ink data-[state=on]:text-paper",
      },
    },
    defaultVariants: { variant: "chip" },
  }
)

type Variant = VariantProps<typeof itemVariants>["variant"]
const ToggleGroupContext = React.createContext<Variant>("chip")

function ToggleGroup({
  className,
  variant = "chip",
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Root> & { variant?: Variant }) {
  return (
    <ToggleGroupContext.Provider value={variant}>
      <ToggleGroupPrimitive.Root
        data-slot="toggle-group"
        data-variant={variant}
        rovingFocus={props.type !== "multiple"}
        className={cn(groupVariants({ variant }), className)}
        {...props}
      />
    </ToggleGroupContext.Provider>
  )
}

function ToggleGroupItem({
  className,
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Item>) {
  const variant = React.useContext(ToggleGroupContext)
  return (
    <ToggleGroupPrimitive.Item
      data-slot="toggle-group-item"
      className={cn(itemVariants({ variant }), className)}
      {...props}
    />
  )
}

export { ToggleGroup, ToggleGroupItem }
