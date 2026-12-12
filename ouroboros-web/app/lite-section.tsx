import Link from "next/link";
import { LITE_DAY, LITE_FEATURES } from "./lite";

/**
 * The landing page's "Ouroboros Lite" section: the loop as a command-line tool, the day it is
 * built for, and what it does today, each tile linked to its part of /lite.
 *
 * @returns The section.
 */
export default function LiteSection() {
  return (
    <section className="section lite-band" id="lite">
      <div className="wrap">
        <div className="section-head center">
          <span className="eyebrow">New · Ouroboros Lite</span>
          <h2>The loop, from your terminal.</h2>
          <p>
            No control plane to host: one command works through a handful of your tickets while you
            do something else, then tells you what it did. A pull request per ticket, a narrated demo
            of each, one page at the end of the day — and nothing merged unless you say so.
          </p>
        </div>
        <div className="lite-day">
          {LITE_DAY.map((m) => (
            <div key={m.when} className="lite-moment reveal">
              <span className="eyebrow">{m.when}</span>
              <h3>{m.title}</h3>
              <p>{m.copy}</p>
              <code className="lite-cmd">{m.cmd}</code>
            </div>
          ))}
        </div>
        <div className="bento" style={{ marginTop: 18 }}>
          {LITE_FEATURES.map((f) => (
            <Link key={f.title} className="tile reveal lite-tile" href={f.href}>
              <h3>{f.title}</h3>
              <p>{f.copy}</p>
              <span className="tags">
                {f.tags.map((t) => <span key={t} className="tag">{t}</span>)}
              </span>
            </Link>
          ))}
        </div>
        <div className="hero-cta">
          <Link className="btn primary" href="/lite">Explore Ouroboros Lite</Link>
          <Link className="btn ghost" href="/lite#start">Install it</Link>
          <Link className="btn ghost" href="/coming-soon#lite-next">What&rsquo;s coming to Lite</Link>
        </div>
      </div>
    </section>
  );
}
