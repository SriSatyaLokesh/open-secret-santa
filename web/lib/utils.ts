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

// Native select in the Input look (no select component in components/ui).
export const SELECT = "w-full min-w-0 min-h-[52px] rounded-input border border-input bg-card pl-3 pr-2 py-3 text-base leading-[1.4] font-medium text-ink disabled:cursor-not-allowed disabled:text-ink-2";

/** The host a link opens first (a short link may go on from there); empty for an old row that doesn't parse. */
export const linkHost = (u: string) => { try { return new URL(u).host; } catch { return ""; } };

/** Storage key for dismissing the open-cards or closed-again notice on My card, or null when no notice applies. */
export const openCardsNoticeKey = (g: { id: string; openCards: boolean; cardsOpenedAt: string | null }) =>
  !g.openCards && !g.cardsOpenedAt
    ? null
    : `ss_dismiss_open_cards:${g.id}:${g.cardsOpenedAt ?? "open"}:${g.openCards ? "open" : "closed"}`;
