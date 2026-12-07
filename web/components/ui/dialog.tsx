import * as React from "react"
import { cn } from "@/lib/utils"
import { Dialog as DialogPrimitive } from "radix-ui"

// .sheet look: a bottom sheet on phones, centred card from 640px. Opens with
// the Hum "rise" keyframe; closes instantly (as the native <dialog> did).
export const sheet = "fixed inset-x-0 bottom-0 z-50 mx-auto grid max-h-[92dvh] w-full max-w-[560px] gap-4 overflow-auto rounded-t-card bg-card bg-[image:var(--grain),var(--fibre)] p-6 text-ink shadow-card animate-[rise_var(--dur-short)_var(--ease-snap)] sm:top-0 sm:my-auto sm:h-fit sm:rounded-card"
export const sheetOverlay = "fixed inset-0 z-50 bg-ink/55 dark:bg-black/60"

const Dialog = DialogPrimitive.Root
const DialogTrigger = DialogPrimitive.Trigger
const DialogClose = DialogPrimitive.Close

function DialogContent({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content>) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay data-slot="dialog-overlay" className={sheetOverlay} />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(sheet, className)}
        {...props}
      />
    </DialogPrimitive.Portal>
  )
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn("flex flex-wrap justify-end gap-3", className)}
      {...props}
    />
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-xl", className)}
      {...props}
    />
  )
}

const DialogDescription = DialogPrimitive.Description

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
}
