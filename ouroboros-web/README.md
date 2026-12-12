# ouroboros.build — teaser site

The public face of **Ouroboros** while it is rebuilt from a smaller core: the brand logo, one
line about what it is for, and a *Coming soon* marquee. Built with Next.js (App Router,
TypeScript) and managed with **Yarn**. Deployed at [https://ouroboros.build](https://ouroboros.build).

## Develop

```bash
yarn install   # node-modules linker (see .yarnrc.yml)
yarn dev       # http://localhost:3000
yarn lint
yarn test      # node --test scripts/*.test.mjs
yarn build
```

## Structure

- `app/layout.tsx` — fonts, metadata, Open Graph tags, the theme bootstrap script
- `app/page.tsx` — the teaser: logo, tagline, marquee, theme toggle
- `app/teaser.ts` — the tagline and marquee text, shared by the page and its test
- `app/themed-logo.tsx`, `public/logo-*.png` — the snake, dark and light. **Do not change the
  logo**: it is what identifies Ouroboros.
- `app/globals.css` — the design tokens and the teaser's styles
- `next.config.ts` — redirects the old `/coming-soon` page to `/`
- `app/lite.ts`, `app/lite/page.tsx`, `app/lite/lite.css` — `/lite`, the Ouroboros Lite page (the `ouro`
  CLI, `NobuData/ouroboros-lite`), with its own stylesheet since the teaser's `globals.css` is minimal

## Rules

- The marquee stops under `prefers-reduced-motion`.
- The site makes no product claims (features, figures, comparisons, pricing) until there is a
  product to back them; `scripts/teaser.test.mjs` checks both.
- `/lite` says only what Lite does today; what Lite's own `docs/OOE.md` plans stays there, linked as
  "Coming next". `scripts/lite.test.mjs` checks it.
