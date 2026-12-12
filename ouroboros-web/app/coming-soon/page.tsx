import type { Metadata } from "next";
import Link from "next/link";
import ThemedLogo from "../themed-logo";
import ThemeToggle from "../theme-toggle";
import { DOCS_URL } from "../release";
import { PRICING_NOTE, SOON_GROUPS } from "../coming-soon";

export const metadata: Metadata = {
  title: "Coming soon — Ouroboros",
  description:
    "What is not in Ouroboros yet: the features in progress for the first full release, what follows, what is next in Ouroboros Lite, and pricing.",
};

/**
 * The Coming soon page: every feature that is not in the application yet, and pricing.
 * The landing page links here instead of describing any of it.
 *
 * @returns The page.
 */
export default function ComingSoon() {
  return (
    <>
      <header className="topbar">
        <div className="topbar-in">
          <Link className="brand" href="/">
            <ThemedLogo name="mark" width={55} height={34} />
            <span>OURO<b>BOROS</b></span>
          </Link>
          <nav className="topnav" aria-label="Site">
            <Link href="/">What ships today</Link>
            <Link href="/lite">Lite today</Link>
            {SOON_GROUPS.map((g) => (
              <a key={g.id} href={`#${g.id}`}>{g.title}</a>
            ))}
            <a href="#pricing">Pricing</a>
          </nav>
          <ThemeToggle />
        </div>
      </header>

      <main id="top">
        <section className="section wrap soon-head">
          <span className="eyebrow">Coming soon</span>
          <h1>Not in the application yet.</h1>
          <p>
            The <Link href="/">front page</Link> describes only what Ouroboros does today, and the{" "}
            <Link href="/lite">Lite page</Link> only what Ouroboros Lite does. Everything else is
            listed here, each item linked to the work that tracks it.
          </p>
        </section>

        {SOON_GROUPS.map((g) => (
          <section className="section wrap soon-group" id={g.id} key={g.id}>
            <div className="section-head">
              <h2>{g.title}</h2>
              <p>{g.lede}</p>
            </div>
            <ul className="soon-list">
              {g.items.map((item) => (
                <li key={item.title} className="soon-item">
                  <h3>{item.title}</h3>
                  <p>{item.copy}</p>
                  {item.href ? (
                    <a className="go" href={item.href} target="_blank" rel="noopener">Follow the work →</a>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ))}

        <section className="section wrap soon-group" id="pricing">
          <div className="section-head">
            <h2>Pricing</h2>
            <p>{PRICING_NOTE}</p>
          </div>
          <div className="hero-cta" style={{ justifyContent: "flex-start", marginTop: 0 }}>
            <a className="btn primary" href={DOCS_URL}>Read the docs</a>
            <Link className="btn ghost" href="/">What ships today</Link>
          </div>
        </section>
      </main>

      <footer>
        <div className="foot-base">
          <div className="foot-base-in">
            <span>© 2026 Ouroboros · ouroboros.build</span>
            <span>the loop bites its tail ↺</span>
          </div>
        </div>
      </footer>
    </>
  );
}
