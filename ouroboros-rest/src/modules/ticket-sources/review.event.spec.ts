import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { PR_REVIEW_EVENT } from "./ticket-source.pr";
import { PR_MEMBERS } from "./ticket-source.provider";

/**
 * **No code path can approve** — FQ.2 ([#2115](https://github.com/NobuData/ouroboros/issues/2115)),
 * the acceptance criterion *"No code path can submit `APPROVE` or `REQUEST_CHANGES`; a spec asserts
 * it."*
 *
 * The SPI's `createReview` has no event parameter, so the only way an approval could ever reach a
 * host is a literal written somewhere in the code that talks to one. This suite reads that code and
 * requires the two words to be absent: the SPI and its providers (`ticket-sources/`), the client
 * they send through (`github/`), the pull-request plane that calls them (`pull-requests/`) and the
 * engine-facing routes (`ingest/`). Specs and fixtures are read too, except this file — a fixture
 * that could approve is one a later test would copy.
 */

/** The directories whose code can reach a git host's review API. */
const ROOTS = ["ticket-sources", "github", "pull-requests", "ingest"].map((name) =>
  join(__dirname, "..", name),
);

/** The review events this codebase must never be able to send. */
const FORBIDDEN = /\b(APPROVE|REQUEST_CHANGES)\b/;

/**
 * Every TypeScript file under a directory.
 *
 * @param directory - Where to look.
 * @returns The files' paths, depth first.
 */
function sources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);

    if (entry.isDirectory()) return sources(path);

    return entry.name.endsWith(".ts") && path !== __filename ? [path] : [];
  });
}

describe("a review's event", () => {
  it("is a comment, and the only one the SPI names", () => {
    expect(PR_REVIEW_EVENT).toBe("COMMENT");
    expect(PR_MEMBERS).toContain("createReview");
  });

  it("can never be an approval or a request for changes: no source that reaches a host spells one", () => {
    const files = ROOTS.flatMap(sources);
    const offenders = files.filter((file) => FORBIDDEN.test(readFileSync(file, "utf8")));

    expect(files.length).toBeGreaterThan(100);
    expect(offenders).toEqual([]);
  });
});
