# ouroboros.build — branding site

The marketing site for **Ouroboros** (tagline: *Infinity in Autonomy*), built with
Next.js (App Router, TypeScript) and managed with **Yarn**. Deployed at
[https://ouroboros.build](https://ouroboros.build).

## Develop

```bash
yarn install   # node-modules linker (see .yarnrc.yml)
yarn dev       # http://localhost:3000
```

## Build & run

```bash
yarn build
yarn start
```

## Design

The site shares the product's design system (see `../docs/mockups/assets/ouroboros.css`):

- **Committed dark identity** — charcoal grounds, electric-cyan accent, glow reserved
  for live/primary elements. Tokens are ported into `app/globals.css`.
- **Type** — Chakra Petch (display), IBM Plex Sans (UI), IBM Plex Mono (labels/data),
  loaded via `next/font` (self-hosted at build time, zero layout shift).
- **Imagery** — the brand snake (`public/logo-mark.png`, `public/logo-lockup.png`) and
  real product screenshots from the mockup set (`public/shots/`), framed as app windows.
- **Signature moment** — the loop ring on `#loop`: the eight-stage cycle arranged as a
  circle with the dashed fail-edge returning to CODE. The ouroboros, literally.
- **Motion** — entrance rises on the hero, a stage-name marquee, and scroll-driven
  reveals via CSS `animation-timeline: view()` (progressive enhancement); everything
  respects `prefers-reduced-motion`.

## Structure

- `app/layout.tsx` — fonts, metadata (`metadataBase: https://ouroboros.build`), OG tags
- `app/page.tsx` — the landing page: hero → loop → what is new in the release → dashboard
  shot → nine-feature bento (each tile links to its section) → six deep dives (`#studio`,
  `#models`, `#farm`, `#verify`, `#analyzer`, `#needs-you`) → comparison matrix (`#compare`)
  → Ouroboros Lite (`#lite`) → comparison matrix (`#compare`) → instruments trio (`#more`)
  → self-hosted (`#self-hosted`) → CTA (`#cta`) → footer
- `app/lite.ts`, `app/lite-section.tsx`, `app/lite/page.tsx` — Ouroboros Lite (the `ouro` CLI,
  `NobuData/ouroboros-lite`): the landing page's `#lite` band and the `/lite` page, describing
  what Lite does today. What Lite's own `docs/OOE.md` plans is the `lite-next` group on
  `/coming-soon`, one entry per epic
- `app/compare.ts`, `app/compare-section.tsx` — the feature matrix against other products
- `app/coming-soon.ts`, `app/coming-soon/page.tsx` — `/coming-soon`: every feature that is
  not in the application yet, and pricing
- `app/globals.css` — the full design system + page styles
- `app/icon.png` — favicon generated from the brand mark

## Now, not soon

The landing page describes **only what is in the application today**. Two rules follow, and
`scripts/site-copy.test.mjs` checks both:

- A feature that is not built yet is listed in `app/coming-soon.ts` and nowhere on the landing
  page. When it ships, move it: add it to the page and delete its Coming soon entry in the same
  change. Pricing lives on `/coming-soon#pricing` and says only "coming soon" until there is a
  price.
- In the comparison matrix (`app/compare.ts`) the Ouroboros column is `yes` only for what ships;
  everything else is `soon`. The other columns record what each vendor's public documentation
  showed on `COMPARE_AS_OF` — re-read their documentation and move that date before changing
  a cell.
- The same rule holds for Ouroboros Lite: `/lite` and `#lite` say only what Lite does today, and
  each epic of Lite's OOE is on `/coming-soon#lite-next`. When an epic ships, move it.
