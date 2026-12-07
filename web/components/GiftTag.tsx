import type { HTMLAttributes } from "react";

export type TagVariant = "swing" | "still" | "coral";

/** Class list for a gift tag, for elements that aren't a <section> (links in a list). */
export const tagClass = (v: TagVariant) =>
  "card gift-tag" + (v === "still" ? " gift-tag--still" : v === "coral" ? " gift-tag--still gift-tag--coral" : "");

/** Card stock on a kraft string. A "swing" (hero) tag swings in when it mounts; CSS animations
 *  don't replay on re-render, so later renders of the same tag sit still. Lists use "still". */
export function GiftTag({ variant = "swing", className = "", ...rest }: { variant?: TagVariant } & HTMLAttributes<HTMLElement>) {
  return <section {...rest} className={`${tagClass(variant)} ${className}`} />;
}
