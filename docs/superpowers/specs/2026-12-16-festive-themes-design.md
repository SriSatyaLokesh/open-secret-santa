# Festive themes and a stronger nav bar

Status: look approved by the owner from the prototype, `web/prototype/themes.html`. Replaces the "colours and one motif" limits in `2026-12-09-group-themes-design.md`; its data model and API stay.

## Why

A group theme changes a few colours and one tiny picture, so people don't notice it. The section tabs are thin text, so people miss them too.

## What people see

| | Christmas | Diwali | Winter |
|---|---|---|---|
| Header | Pine garland, twinkling lights, red bows, a row of trees | Marigold garland, hanging lamps with flickering flames, gold arches | Icicles, hanging snowflakes, light snowfall, drifts |
| Page | Holly pattern on pale green | Rangoli pattern on warm cream | Snowflake pattern on pale blue |
| Gift tags | Ribbon down the side, bow at the hole | Double gold border, marigold at the hole | Frosted edge, snow on top |
| Opening the reveal | Red, green and gold confetti | Fireworks | A flurry of snow |

- **Christmas in dark mode** is a night scene: starry blue sky, brighter trees, a line of snow, deep red gift tags with a gold ribbon, gold buttons and ticks.
- **Hum** keeps its colours and has no decoration or burst. It does get the new nav bar.
- **Nav bar:** a solid raised bar with an icon and a label for each section. The current one is filled with the theme's button colour. Same bar for the admin sections on phones; on wide screens admins keep the side rail, with the same filled highlight.
- **Header size:** full on the invite page and the reveal, about 60% on every other group page, so cards stay near the top.
- **Group name:** in a pill beside the wordmark. Under 520px it moves to its own line, because it was being broken mid-word there.
- **Invite page** shows the group's theme before someone joins.

## Rules

- Text meets WCAG AA (4.5:1; 3:1 for large text and icons) in every theme, light and dark, including text over the page pattern and the header.
- Nothing decorative sits between someone and a control: it ignores pointer events and is hidden from screen readers.
- With reduced motion on, nothing twinkles, flickers, falls or bursts.
- A theme never leaks: leaving the group's pages brings Hum back.
- No new dependencies, fonts or image files. No sideways scrolling from 320px up.
- Moving between a group's tabs must not flash the plain header first.

## Approaches

- **CSS for colour, tags and patterns, one small SVG generator for the garland: chosen.** The garland has to fit any width, so it is drawn for the measured width.
- Image files per theme: heavier, and they stretch or repeat badly across widths.
- A full illustrated scene per page: slower on phones, and it competes with the cards.

## Not included

- Themes on the home page, My groups, sign-in or privacy.
- New themes, or a custom colour picker.
- Themed sounds.
