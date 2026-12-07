import { cn } from "@/lib/utils"

// .skel: static paper block (no pulse, as before)
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("min-h-5 rounded-stock bg-paper-3", className)}
      {...props}
    />
  )
}

export { Skeleton }
