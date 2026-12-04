# The approved dashboard — before and after

The design the UI polish epics (FM–FO of
[`../../ROADMAP_UIUX_APP_SHELL.md`](../../ROADMAP_UIUX_APP_SHELL.md)) carry out. Its one
finding: **the chrome is louder than the work.** The rules it settled are in
[`../../DESIGN_SYSTEM_APP_SHELL.md`](../../DESIGN_SYSTEM_APP_SHELL.md) § 2 and § 3.

| Before — the product as reviewed | After — approved |
|---|---|
| ![Dashboard before the polish](dashboard-before.png) | ![Approved dashboard design](dashboard-after.png) |

## What changed and why

| Change | Why | Rule |
|---|---|---|
| Eyebrow and greeting slogan → the title "Dashboard" and a status line | The sidebar already says where the reader is; a status line is worth more than a strapline | § 2 (P4) |
| Origin switch, actions and title share one row; alerts sit beneath | One page head on every page | § 2 (P4) |
| Display face on the wordmark and page title only; labels in sentence-case Plex Sans | Used on every heading, the brand voice becomes noise, and its tracking renders unevenly | § 3.7 (P1) |
| Mono left to identifiers and data | When everything is mono, real identifiers stop standing out | § 3.7 (P2) |
| Flat primary button, flat active nav item, no glow on static things | Glow has to keep meaning "this is running" | § 3.8 (P3) |
| One "Demo data" strip instead of a strip plus seven badges | One fact, said once; nothing non-live is left unlabelled | § 3.9 (P5) |
| "Pull next issue" is dashed and tagged "Soon"; "Edit workflows" is the primary | A greyed button with a tooltip reads as broken | § 3.10 (P6) |
| Stat labels in one row without badges, so values share a baseline | Wrapping badges pushed the four figures out of line | FN.2 |
| Loop rows are one line, with dot-plus-label status | Titles wrapped to four lines and a three-row table filled the screen | FN.3 |
| Pulse card sized to its content, glyph removed, "Last 7 days" in the head | The card left an empty band under three meters | FN.5, FO.1 |

## Reading the captures

- They are renders of the approved design board's two artboards at its 1440px frame width,
  not screenshots of the running product, and are not recaptured as the product changes.
- The board is **dark only**. The light theme is derived from the same rules (decision P10),
  and FO.7 reviews it.
- The figures and names are demo content.
- In the "after" capture the issue titles truncate hard and the last column is clipped at the
  card's edge. Take the structure from the board, not those widths: FN.3 requires a title's
  full text to be reachable and a table to scroll inside its own wrapper.
