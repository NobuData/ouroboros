import Link from "next/link";
import { COMPARE_AS_OF, COMPARE_ROWS, COMPARE_SOURCES, COMPETITORS, type Mark } from "./compare";

const SYMBOL: Record<Mark, { glyph: string; label: string }> = {
  yes: { glyph: "●", label: "Documented" },
  partial: { glyph: "◐", label: "Partial, preview or one tier only" },
  none: { glyph: "○", label: "Not found in their documentation" },
  unknown: { glyph: "·", label: "Not assessed" },
};

/**
 * The comparison section: one row per capability, Ouroboros first, then each other product.
 * A capability Ouroboros does not have yet links to the Coming soon page instead of claiming it.
 *
 * @returns The section with its table, legend and source line.
 */
export default function CompareSection() {
  return (
    <section className="section" id="compare">
      <div className="wrap">
        <div className="section-head center">
          <span className="eyebrow">How it compares</span>
          <h2>What is out there, and what Ouroboros provides today.</h2>
          <p>
            Every product here turns an issue into a pull request. The difference is who holds
            the control plane, the keys and the hardware — and what stands between generated
            code and your main branch.
          </p>
        </div>
        <div className="matrix-scroll">
          <table className="matrix">
            <thead>
              <tr>
                <th scope="col">Capability</th>
                <th scope="col" className="ours">Ouroboros</th>
                {COMPETITORS.map((c) => (
                  <th scope="col" key={c}>
                    <a className="matrix-source" href={COMPARE_SOURCES[c]} target="_blank" rel="noopener">{c}</a>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {COMPARE_ROWS.map((row) => (
                <tr key={row.capability}>
                  <th scope="row">
                    {row.capability}
                    {row.note ? <span className="matrix-note">{row.note}</span> : null}
                  </th>
                  <td className="ours">
                    {row.ours === "yes" ? (
                      <span className="mark yes" title="In the application today">
                        <span aria-hidden="true">●</span>
                        <span className="sr-only">Yes</span>
                      </span>
                    ) : (
                      <Link className="mark soon" href="/coming-soon">Coming soon</Link>
                    )}
                  </td>
                  {row.others.map((m, i) => (
                    <td key={COMPETITORS[i]}>
                      <span className={`mark ${m}`} title={SYMBOL[m].label}>
                        <span aria-hidden="true">{SYMBOL[m].glyph}</span>
                        <span className="sr-only">{SYMBOL[m].label}</span>
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="matrix-legend">
          ● documented · ◐ partial, preview or one tier only · ○ not found in their documentation
          (not proven absent) · · not assessed
        </p>
        <p className="matrix-legend">
          Other products: each vendor&rsquo;s public documentation, linked from its column, as read
          on {COMPARE_AS_OF}; they may have changed since. Ouroboros: what is in the application today.
        </p>
      </div>
    </section>
  );
}
