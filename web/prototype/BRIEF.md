# UI prototype brief (shared by every screen agent)

PROTOTYPE — throwaway code that answers "what should this screen look like?". It is not production code.

## Read first
1. `docs/superpowers/specs/2026-12-04-secret-santa-design.md` — the product (sections 1, 6, 7, 8 matter most).
2. `C:/Users/SatyaK/AppData/Local/Temp/claude/80efc4493a6c2b5f/75bc297d-902f-4664-bf8f-fd09f8e06a1a/scratchpad/hallmark/references/themes/hum.md` — the visual theme (Hum: cream grained paper, card-stock controls that press down, blue-black ink, Chillax, pear = primary action, blue = links/focus, coral = one loud moment, mint = growth/done).
3. `web/prototype/shared.css` (tokens, card-stock `.btn`, `.btn--primary`, `.field`, `.card`, `.pill`, `.app`, `.topbar`, `mark`), `web/prototype/data.js` (`window.SAMPLE`), `web/prototype/switcher.js` (`Prototype.init`).

## What to build
- ONE file: `web/prototype/screens/<screen>.html`. Touch no other file.
- Head: `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`, the Chillax link `<link href="https://api.fontshare.com/v2/css?f[]=chillax@500,600&display=swap" rel="stylesheet">`, `<link rel="stylesheet" href="../shared.css">`, then a `<style>` for this screen only. Scripts: `../data.js`, `../switcher.js`, then an inline script.
- **3 radically different variants** (A, B, C) of the same screen, switchable via `?variant=`. Different layout, information hierarchy and primary affordance — not colour tweaks. Give each a short name.
- **States** via `?state=`: `full` always; add `empty`, `loading` (skeleton in the shape of the content, using `.skel`) and `error` (what broke + one action) wherever the screen loads data. Wire with `Prototype.init({ variants: {A:'…',B:'…',C:'…'}, states: [...], render(variant, state) })` rendering into `<main id="root">`.
- Data comes only from `window.SAMPLE`. Interactions may update in-memory state and re-render (no network, no storage).
- Mobile AND desktop are both first-class. Phone at 375px; desktop at 1280-1440px. At `min-width: 900px` `.app` widens to 1120px and the screen MUST use the space with its own desktop layout (columns, side panels, split views), not a stretched phone column. Running text keeps a readable measure (`.measure`, 62ch).

## Rules (Hallmark floor, app scope, fast mode)
- Every colour and font through tokens from `tokens.css`/`shared.css`. No literal colours or font-family in your `<style>` (the switcher is exempt).
- Never `transition: all`; animate only `transform`/`opacity`/`translate`/`box-shadow`. Every animation has a `prefers-reduced-motion: reduce` fallback.
- No eyebrows, no tracked uppercase labels, no small caps. Labels are sentence case, a step smaller, `--color-muted`.
- No emoji as icons. No invented metrics or testimonials. No purple-blue gradient, no card inside a card, no middle-dot meta strings, no decorative status dots.
- Controls ≥44px hit target; every interactive element has `:focus-visible`. Real `<label>` for every input. Buttons are `<button>`, links are `<a>`.
- One primary (pear) action per view. Accent jobs: pear primary, blue links/focus, coral one loud moment, mint done/growth.
- Copy: plain, warm, sentence case, written from the user's side ("Your giftee", "Mark as sent"). Budgets in ₹.
- Privacy is part of the design: never show who is whose Santa except where spec §8 allows; the admin never sees pairs.
- First lines of your `<style>`: the Hallmark stamp + critique comment, copied from the top of `shared.css`, with `signature:` and `states:` filled for your screen.

## Check before finishing
Run: `node "C:/Users/SatyaK/AppData/Local/Temp/claude/80efc4493a6c2b5f/75bc297d-902f-4664-bf8f-fd09f8e06a1a/scratchpad/hallmark/scripts/sloplint.mjs" web/prototype/screens/<screen>.html --scope app --genre playful`
Fix every FAIL. (If `--render` works in your environment add it; if it errors, run without it.) Open the file mentally at 375px: nothing overflows sideways.

## Do not
- Do not commit. Do not edit shared files (if you need a shared change, note it in your report).
- Do not dispatch subagents.
- Report back in under 15 lines: file path, the three variant names with one line each on what makes them different, states covered, sloplint result, any shared-file changes you would suggest.
