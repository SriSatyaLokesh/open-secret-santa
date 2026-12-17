# Dismissible open-cards banner: Design (short)

Date: 2026-12-17. Status: approved (Approach A).

## Intent

Allow members to dismiss the **"Everyone in the group can see your card"** banner (and the **"They're closed again now"** notice after closing) on **My card** so it stays hidden across page refreshes.

## Goals and Non-goals

- **Goals:**
  - Add an accessible dismiss button (`X` icon, `aria-label="Dismiss notice"`, `>= 44×44px` hit target) to both open-cards `Alert`s in `web/pages/MyCard.tsx`.
  - Persist dismissal in `localStorage` keyed by `group.id`, `cardsOpenedAt`, and open/closed state (`ss_dismiss_open_cards:${group.id}:${group.cardsOpenedAt ?? "open"}:${group.openCards ? "open" : "closed"}`), guarded with `try/catch`.
  - Re-show the notice automatically if an admin closes and later re-opens all cards (which updates `cardsOpenedAt`).
  - Move focus cleanly to `#main` when dismissed so keyboard focus is not lost when the banner unmounts.
- **Non-goals:** Server/D1 changes, cross-device sync, or changing open-cards visibility or the inline lock note inside the card sharing section.

## Approaches

1. **Approach A (picked):** Persist dismissal in `localStorage` keyed by group + `cardsOpenedAt` + open/closed state. Zero API or migration overhead.
2. **Approach B (rejected):** Store dismissal in D1 (`group_members`) with a new migration and API route. Unnecessary server complexity for dismissing a UI notice.
