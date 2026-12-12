import Link from "next/link";
import ThemedLogo from "./themed-logo";
import ThemeToggle from "./theme-toggle";
import { MARQUEE_REPEAT, MARQUEE_TEXT, TAGLINE } from "./teaser";

/**
 * One half of the marquee track: {@link MARQUEE_TEXT}, repeated, each copy followed by a loop mark.
 *
 * @param props.hidden Whether this half is the visual duplicate that screen readers skip.
 * @returns The row of phrases.
 */
function MarqueeHalf({ hidden }: { hidden?: boolean }) {
  return (
    <span className="marquee-half" aria-hidden={hidden || undefined}>
      {Array.from({ length: MARQUEE_REPEAT }, (_, i) => (
        <span className="marquee-item" key={i}>
          {MARQUEE_TEXT}
          <span className="marquee-dot" aria-hidden="true">∞</span>
        </span>
      ))}
    </span>
  );
}

/**
 * The teaser: the snake, one line about what Ouroboros is for, a Coming soon marquee, and the
 * way to the invitation-only Ouroboros Lite page.
 *
 * @returns The page.
 */
export default function Home() {
  return (
    <main className="teaser">
      <div className="teaser-toggle">
        <ThemeToggle />
      </div>

      <section className="teaser-hero">
        <ThemedLogo
          name="lockup"
          alt="Ouroboros"
          width={571}
          height={443}
          priority
          className="teaser-logo"
        />
        <h1 className="teaser-tagline">{TAGLINE}</h1>
      </section>

      <div className="marquee" role="marquee" aria-label={MARQUEE_TEXT}>
        <div className="marquee-track">
          <MarqueeHalf />
          <MarqueeHalf hidden />
        </div>
      </div>

      <p className="teaser-lite">
        <Link href="/lite">
          Ouroboros Lite <span className="teaser-lite__badge">Invitation only</span> →
        </Link>
      </p>
    </main>
  );
}
