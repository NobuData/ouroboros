import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * `scripts/integration-durations.cjs` — the integration workflow's per-suite durations and its
 * quarantine list (#2156).
 *
 * Driven as the workflow drives it, in a subprocess: the reporter is loaded the way Jest loads
 * it (`require`, no transform), and the renderer and `--patterns` run as the workflow's steps
 * run them.
 */

/** The module root. */
const ROOT = join(__dirname, "..", "..");

/** The script under test. */
const SCRIPT = join(ROOT, "scripts", "integration-durations.cjs");

/** One finished suite, as the reporter receives it from Jest. */
interface JestSuiteResult {
  testFilePath: string;
  perfStats: { start: number; end: number };
  numPassingTests: number;
  numFailingTests: number;
  testExecError?: { message: string };
}

describe("integration-durations.cjs", () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "ouro-durations-"));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  /**
   * Run the script.
   *
   * @param args - Its arguments.
   * @param quarantine - `OURO_QUARANTINED_SUITES`, when set.
   * @returns Its exit status, standard output and standard error.
   */
  function run(
    args: string[],
    quarantine?: string,
  ): { status: number | null; stdout: string; stderr: string } {
    const result = spawnSync(process.execPath, [SCRIPT, ...args], {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        ...(quarantine === undefined ? {} : { OURO_QUARANTINED_SUITES: quarantine }),
      },
    });

    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  }

  /**
   * Feed suites through the reporter, as Jest would, in a fresh process.
   *
   * @param file - `OURO_SUITE_DURATIONS`, or undefined to leave it unset.
   * @param results - The suites, in the order they finish.
   */
  function report(file: string | undefined, results: JestSuiteResult[]): void {
    const program = [
      `const Reporter = require(${JSON.stringify(SCRIPT)});`,
      `const reporter = new Reporter({ rootDir: ${JSON.stringify(ROOT)} });`,
      `for (const result of ${JSON.stringify(results)}) reporter.onTestResult(null, result);`,
    ].join("\n");

    execFileSync(process.execPath, ["-e", program], {
      env: {
        PATH: process.env.PATH,
        ...(file === undefined ? {} : { OURO_SUITE_DURATIONS: file }),
      },
    });
  }

  /** A suite result that took `seconds`. */
  function suite(path: string, seconds: number, failed = 0): JestSuiteResult {
    return {
      testFilePath: join(ROOT, path),
      perfStats: { start: 1_000, end: 1_000 + seconds * 1000 },
      numPassingTests: 4,
      numFailingTests: failed,
    };
  }

  describe("the reporter", () => {
    it("appends one line per finished suite, relative to the module", () => {
      const file = join(directory, "durations.jsonl");

      report(file, [
        suite("src/a.integration-spec.ts", 12.5),
        suite("src/b.integration-spec.ts", 3, 1),
      ]);

      expect(
        readFileSync(file, "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line) as unknown),
      ).toEqual([
        { path: "src/a.integration-spec.ts", seconds: 12.5, passed: 4, failed: 0, errored: false },
        { path: "src/b.integration-spec.ts", seconds: 3, passed: 4, failed: 1, errored: false },
      ]);
    });

    it("marks a suite that failed outside any test", () => {
      const file = join(directory, "durations.jsonl");

      report(file, [
        { ...suite("src/a.integration-spec.ts", 1), testExecError: { message: "hook failed" } },
      ]);

      expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ errored: true });
    });

    it("writes nothing when no file is named", () => {
      expect(() => report(undefined, [suite("src/a.integration-spec.ts", 1)])).not.toThrow();
    });
  });

  describe("the report", () => {
    it("lists the slowest suites first, totals them, and names the failing ones", () => {
      const file = join(directory, "durations.jsonl");
      report(file, [
        suite("src/fast.integration-spec.ts", 2),
        suite("src/slow.integration-spec.ts", 125),
        suite("src/red.integration-spec.ts", 30, 2),
      ]);

      const { status, stdout } = run([file, "Integration shard 1/4"]);

      expect(status).toBe(0);
      expect(stdout).toContain("### Integration shard 1/4");
      expect(stdout).toContain("3 suites finished in 2m 37s of test time; 1 failing.");
      const rows = stdout.split("\n").filter((line) => line.startsWith("| `"));
      expect(rows).toEqual([
        "| `src/slow.integration-spec.ts` | 2m 05s | 4 | ✅ |",
        "| `src/red.integration-spec.ts` | 30.0 s | 6 | ❌ |",
        "| `src/fast.integration-spec.ts` | 2.0 s | 4 | ✅ |",
      ]);
      expect(stdout).toContain("**Failing suites**\n\n- `src/red.integration-spec.ts`");
      expect(stdout).toContain("**Quarantined suites**\n\nNone.");
    });

    it("reports a shard that finished nothing, rather than failing", () => {
      const { status, stdout } = run([join(directory, "absent.jsonl")]);

      expect(status).toBe(0);
      expect(stdout).toContain("0 suites finished in 0.0 s of test time.");
    });

    it("skips a line a cancellation cut off", () => {
      const file = join(directory, "durations.jsonl");
      writeFileSync(
        file,
        `${JSON.stringify({ path: "src/a.integration-spec.ts", seconds: 1, passed: 1, failed: 0, errored: false })}\n{"path":"src/b`,
      );

      expect(run([file]).stdout).toContain("1 suites finished");
    });

    it("lists every quarantined suite with its issue", () => {
      const { stdout } = run(
        [join(directory, "absent.jsonl")],
        "src/modules/x/y.integration-spec.ts #1234\n\n# a comment\nsrc/z #99\n",
      );

      expect(stdout).toContain(
        "**Quarantined suites**\n\n- `src/modules/x/y.integration-spec.ts` — #1234\n- `src/z` — #99\n",
      );
    });

    it("fails without a file", () => {
      expect(run([]).status).toBe(2);
    });
  });

  describe("--patterns", () => {
    it("prints each quarantined pattern on its own line, and nothing for none", () => {
      expect(run(["--patterns"], "src/a #1\nsrc/b #2").stdout).toBe("src/a\nsrc/b\n");
      expect(run(["--patterns"]).stdout).toBe("");
    });

    it("refuses an entry with no issue, so nothing is skipped silently", () => {
      const { status, stderr } = run(["--patterns"], "src/a.integration-spec.ts");

      expect(status).not.toBe(0);
      expect(stderr).toContain("no suite is skipped without an open issue");
    });
  });
});
