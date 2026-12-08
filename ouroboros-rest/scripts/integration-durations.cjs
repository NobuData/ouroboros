// The integration suite's per-suite durations, for the workflow summary (#2156).
//
// Two halves in one file, because they share one record format:
//
//   * A Jest reporter. `yarn test:integration --reporters=default
//     --reporters=./scripts/integration-durations.cjs` appends one JSON line per finished suite
//     to the file `OURO_SUITE_DURATIONS` names — as each suite ends, not when the run does, so a
//     shard cancelled at its time limit still leaves every suite it finished. With the variable
//     unset it does nothing.
//   * A renderer. `node scripts/integration-durations.cjs <file> [title]` prints a Markdown
//     report of that file — the slowest suites first, the total, and the quarantined suites
//     `OURO_QUARANTINED_SUITES` lists — which the workflow appends to `$GITHUB_STEP_SUMMARY`.
//   * `node scripts/integration-durations.cjs --patterns` prints the quarantined path patterns,
//     one per line, for the workflow to pass to `--testPathIgnorePatterns`. It fails on an entry
//     with no issue, so the run fails before anything is skipped.
//
// `OURO_QUARANTINED_SUITES` is one suite per line: a path pattern, then the open issue that
// tracks it (`src/modules/x/y.integration-spec.ts #1234`). The workflow passes each pattern to
// `--testPathIgnorePatterns`; the report lists every one, so a skipped suite is never silent.
//
// CommonJS rather than TypeScript: Jest loads a reporter without transforming it.

"use strict";

const { appendFileSync, existsSync, readFileSync } = require("node:fs");
const { relative } = require("node:path");

/**
 * One finished suite, as a line of the durations file.
 *
 * @typedef {object} SuiteRecord
 * @property {string} path - The suite's file, relative to the module.
 * @property {number} seconds - How long it ran, wall clock.
 * @property {number} passed - Its passing tests.
 * @property {number} failed - Its failing tests.
 * @property {boolean} errored - True when the suite failed outside any test (a hook, a crash).
 */

/**
 * One quarantined suite.
 *
 * @typedef {object} QuarantineEntry
 * @property {string} pattern - The path pattern passed to `--testPathIgnorePatterns`.
 * @property {string} issue - The open issue that tracks it, as `#1234`.
 */

/** How many of the slowest suites the report lists. */
const SLOWEST = 15;

/**
 * Read `OURO_QUARANTINED_SUITES`.
 *
 * @param {string | undefined} text - The variable's value: one `<pattern> #<issue>` per line.
 *   Blank lines and lines starting with `#` are ignored.
 * @returns {QuarantineEntry[]} The entries, in order.
 * @throws {Error} When a line names no `#<issue>` — a suite cannot be skipped without one.
 */
function parseQuarantine(text) {
  return (text ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((line) => {
      const match = /^(\S+)\s+(#\d+)$/.exec(line);

      if (match === null) {
        throw new Error(
          `Quarantine entry "${line}" must be "<path pattern> #<issue>": no suite is skipped without an open issue.`,
        );
      }

      return { pattern: match[1], issue: match[2] };
    });
}

/**
 * Read a durations file.
 *
 * @param {string} text - The file: one {@link SuiteRecord} per line.
 * @returns {SuiteRecord[]} The records; a malformed line (a write cut off by a cancellation) is
 *   skipped.
 */
function parseRecords(text) {
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
}

/**
 * Seconds, as the report shows them.
 *
 * @param {number} seconds - A duration.
 * @returns {string} `1m 05s` from a minute up, `42.1 s` below.
 */
function formatSeconds(seconds) {
  if (seconds < 60) return `${seconds.toFixed(1)} s`;

  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds - minutes * 60);

  return `${minutes}m ${String(rest).padStart(2, "0")}s`;
}

/**
 * The Markdown report.
 *
 * @param {SuiteRecord[]} records - The suites that finished.
 * @param {QuarantineEntry[]} quarantine - The suites skipped on purpose.
 * @param {string} title - The heading, e.g. `Integration shard 2/4`.
 * @returns {string} The report, ending in a newline.
 */
function render(records, quarantine, title) {
  const total = records.reduce((sum, record) => sum + record.seconds, 0);
  const failing = records.filter((record) => record.failed > 0 || record.errored);
  const slowest = [...records].sort((a, b) => b.seconds - a.seconds).slice(0, SLOWEST);
  const lines = [
    `### ${title}`,
    "",
    `${records.length} suites finished in ${formatSeconds(total)} of test time` +
      (failing.length > 0 ? `; ${failing.length} failing.` : "."),
    "",
  ];

  if (slowest.length > 0) {
    lines.push("| Suite | Duration | Tests | Result |", "| --- | ---: | ---: | --- |");

    for (const record of slowest) {
      const result = record.failed > 0 || record.errored ? "❌" : "✅";

      lines.push(
        `| \`${record.path}\` | ${formatSeconds(record.seconds)} | ${record.passed + record.failed} | ${result} |`,
      );
    }

    lines.push("");
  }

  if (failing.length > 0) {
    lines.push("**Failing suites**", "");
    for (const record of failing) lines.push(`- \`${record.path}\``);
    lines.push("");
  }

  lines.push("**Quarantined suites**", "");

  if (quarantine.length === 0) {
    lines.push("None.");
  } else {
    for (const entry of quarantine) lines.push(`- \`${entry.pattern}\` — ${entry.issue}`);
  }

  return `${lines.join("\n")}\n`;
}

/** The Jest reporter half: one line per finished suite. */
class SuiteDurationsReporter {
  /**
   * @param {{ rootDir: string }} globalConfig - Jest's global configuration.
   */
  constructor(globalConfig) {
    this.rootDir = globalConfig.rootDir;
    this.file = process.env.OURO_SUITE_DURATIONS;
  }

  /**
   * Record a finished suite.
   *
   * @param {unknown} _test - The test file's descriptor (unused).
   * @param {{ testFilePath: string, perfStats: { start: number, end: number },
   *   numPassingTests: number, numFailingTests: number, testExecError?: unknown,
   *   failureMessage?: string | null }} result - The suite's result.
   */
  onTestResult(_test, result) {
    if (this.file === undefined || this.file === "") return;

    /** @type {SuiteRecord} */
    const record = {
      path: relative(this.rootDir, result.testFilePath),
      seconds: Math.max(0, (result.perfStats.end - result.perfStats.start) / 1000),
      passed: result.numPassingTests,
      failed: result.numFailingTests,
      errored: result.testExecError !== undefined && result.testExecError !== null,
    };

    appendFileSync(this.file, `${JSON.stringify(record)}\n`);
  }
}

module.exports = SuiteDurationsReporter;
module.exports.parseQuarantine = parseQuarantine;
module.exports.parseRecords = parseRecords;
module.exports.formatSeconds = formatSeconds;
module.exports.render = render;

if (require.main === module) {
  const [file, title = "Integration suites"] = process.argv.slice(2);

  if (file === "--patterns") {
    for (const entry of parseQuarantine(process.env.OURO_QUARANTINED_SUITES)) {
      process.stdout.write(`${entry.pattern}\n`);
    }
    process.exit(0);
  }

  if (file === undefined) {
    process.stderr.write("usage: node scripts/integration-durations.cjs <file> [title]\n");
    process.exit(2);
  }

  const records = existsSync(file) ? parseRecords(readFileSync(file, "utf8")) : [];

  process.stdout.write(
    render(records, parseQuarantine(process.env.OURO_QUARANTINED_SUITES), title),
  );
}
