import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Teach tailwind-merge the Hum theme names, so a page's className="rounded-card"
// or "text-display-s" overrides the component default instead of being kept
// alongside it (or mistaken for a colour).
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      radius: ["card", "stock", "input", "pill"],
      text: ["display-s", "display", "section", "title", "lead"],
      shadow: ["card"],
      ease: ["spring", "snap"],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
