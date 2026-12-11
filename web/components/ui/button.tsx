import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { Slot } from "radix-ui"

// Hum card stock: a paper face sitting on an offset bottom edge (--edge) that
// lifts on hover and presses flat on click. Focus ring comes from the global
// :focus-visible rule in styles.css (3px --color-focus), so no outline-none here.
const stock =
  "[--edge:5px] bg-[image:var(--grain),var(--fibre)] text-ink transition-[translate,box-shadow] duration-(--dur-micro) ease-snap hover:[--edge:7px] hover:-translate-y-0.5 active:[--edge:1px] active:translate-y-1 focus-visible:transition-none disabled:translate-none disabled:[--edge:5px] aria-disabled:translate-none aria-disabled:[--edge:5px]"

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-stock text-center text-base leading-none font-semibold no-underline cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 aria-disabled:cursor-not-allowed aria-disabled:opacity-45",
  {
    variants: {
      variant: {
        // .btn--primary: pear, deep edge, spring. Disabled is flat paper: faded pear turns muddy olive on dark.
        default: `${stock} bg-primary text-primary-foreground ease-spring shadow-[0_var(--edge)_0_0_var(--color-accent-deep),2px_calc(var(--edge)+4px)_10px_-3px_color-mix(in_oklab,var(--color-ink)_32%,transparent)] disabled:opacity-100 disabled:bg-paper-3 disabled:text-muted disabled:shadow-none aria-disabled:opacity-100 aria-disabled:bg-paper-3 aria-disabled:text-muted aria-disabled:shadow-none`,
        // .btn: card stock
        secondary: `${stock} bg-secondary shadow-[inset_0_0_0_1px_var(--color-rule),0_var(--edge)_0_0_var(--color-edge)]`,
        // Quiet action: an outlined button, never underlined text, so it reads as a control (sizing in compoundVariants so it beats `size`)
        ghost: "",
      },
      size: {
        default: "min-h-[54px] px-6",
        sm: "min-h-11 px-4 text-[0.9375rem]",
      },
    },
    compoundVariants: [
      { variant: "ghost", class: "min-h-11 min-w-11 px-4 text-[0.9375rem] bg-transparent text-ink shadow-[inset_0_0_0_1.5px_color-mix(in_oklab,currentColor_45%,transparent)] transition-[background-color,translate] duration-(--dur-micro) hover:bg-paper-3 active:bg-paper-3 active:translate-y-px disabled:hover:bg-transparent" },
    ],
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
