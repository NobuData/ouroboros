import { DEVELOPMENT_ENVIRONMENT } from "../modules/config/configuration.fixture";
import { CHECK_IDS, type CheckResult } from "./check";
import {
  APP_ORIGIN,
  captured,
  FARM_ORIGIN,
  fakeDatabase,
  healthyProbes,
  PRODUCTION_DB_PASSWORD,
  PRODUCTION_MASTER_KEY,
  PRODUCTION_SECRET,
  productionEnvironment,
} from "./preflight.fixture";
import { EXIT_FAILED, EXIT_INVALID, EXIT_OK, runPreflight } from "./preflight";
import type { PreflightReport } from "./report";

/**
 * The preflight end to end (EQ.2, #1611), every probe faked: the issue's acceptance criteria
 * that can be held without a network — the development stack fails naming its three
 * problems, a correct fixture exits zero, and no output carries a secret.
 */

/** How long a run of a secret has to appear before this suite calls it a leak. */
const FRAGMENT = 8;

/**
 * Assert no recognisable piece of a secret is in the output.
 *
 * @param output - Everything printed.
 * @param secret - The value that must not appear.
 */
function expectNoFragmentOf(output: string, secret: string): void {
  for (let at = 0; at + FRAGMENT <= secret.length; at += 1) {
    expect(output).not.toContain(secret.slice(at, at + FRAGMENT));
  }
}

describe("runPreflight", () => {
  it("exits zero against a correctly configured fixture", async () => {
    const { code, out } = await captured(runPreflight, {
      argv: ["--app-url", APP_ORIGIN, "--farm-url", FARM_ORIGIN],
      env: productionEnvironment(),
      probes: healthyProbes(),
    });

    expect(out).not.toContain("✗");
    expect(out).toMatch(/^0 failed · 14 passed · 2 skipped$/m);
    expect(code).toBe(EXIT_OK);
  });

  it("fails the development stack, naming the seed, the example master key and the non-HTTPS origin", async () => {
    const { code, out } = await captured(runPreflight, {
      argv: [],
      env: { ...DEVELOPMENT_ENVIRONMENT },
      probes: healthyProbes({
        openDatabase: () =>
          Promise.resolve(
            fakeDatabase({ version: "159", seeded: ["ken@acme-robotics.dev"] }).reader,
          ),
      }),
    });

    expect(out).toMatch(/^✗ development seed present \(ken@acme-robotics\.dev\)/m);
    expect(out).toMatch(/^✗ OURO_VAULT_MASTER_KEY is the development example value/m);
    expect(out).toMatch(/^✗ BETTER_AUTH_URL is http:\/\/localhost:4000 — must be the UI origin/m);
    expect(out).toMatch(/^✗ NODE_ENV is development/m);
    expect(code).toBe(EXIT_FAILED);
  });

  it("prints one line per result with its docs link, and a summary", async () => {
    const { out } = await captured(runPreflight, {
      argv: [],
      env: productionEnvironment({ NODE_ENV: "development" }),
      probes: healthyProbes(),
    });

    expect(out).toMatch(
      /^✗ NODE_ENV is development — set NODE_ENV=production.*→ cli\/preflight#node-env$/m,
    );
    expect(out).toMatch(/^– \/internal\/\* not checked: pass --app-url/m);
    expect(out.trimEnd().split("\n").at(-1)).toMatch(/^1 failed · \d+ passed · \d+ skipped$/);
  });

  it("prints one JSON document with --json", async () => {
    const { code, out } = await captured(runPreflight, {
      argv: ["--json", "--app-url", APP_ORIGIN],
      env: productionEnvironment(),
      probes: healthyProbes(),
    });
    const report = JSON.parse(out) as PreflightReport;

    expect(report).toMatchObject({
      reportVersion: 1,
      generatedAt: "2026-12-06T12:00:00.000Z",
      release: "v0.4.0",
      ok: true,
    });
    expect(report.counts.fail).toBe(0);
    for (const check of report.checks) {
      expect(CHECK_IDS).toContain(check.id);
      expect(check.docs).toBe(`cli/preflight#${check.id}`);
    }
    expect(code).toBe(EXIT_OK);
  });

  it("reports every check id the documentation has a section for", async () => {
    const { out } = await captured(runPreflight, {
      argv: ["--json", "--app-url", APP_ORIGIN, "--farm-url", FARM_ORIGIN],
      env: productionEnvironment(),
      probes: healthyProbes(),
    });
    const ids = new Set((JSON.parse(out) as PreflightReport).checks.map((check) => check.id));

    // `configuration` is reported only when the environment does not validate.
    expect([...ids].sort()).toEqual(CHECK_IDS.filter((id) => id !== "configuration").sort());
  });

  it("prints the usage for --help and runs nothing", async () => {
    const openDatabase = jest.fn();
    const { code, out } = await captured(runPreflight, {
      argv: ["--help"],
      env: {},
      probes: { openDatabase },
    });

    expect(out).toContain("Usage: preflight");
    expect(openDatabase).not.toHaveBeenCalled();
    expect(code).toBe(EXIT_OK);
  });

  it("exits 2 naming a bad option", async () => {
    const { code, err } = await captured(runPreflight, { argv: ["--app"], env: {} });

    expect(err).toBe('preflight: unknown option "--app"; see --help\n');
    expect(code).toBe(EXIT_INVALID);
  });

  it("exits 2 with one failing line when the configuration does not validate", async () => {
    const { code, out } = await captured(runPreflight, {
      argv: [],
      env: productionEnvironment({ OURO_REST_REPLICAS: "zero" }),
      probes: healthyProbes(),
    });

    expect(out).toMatch(/^✗ the configuration does not validate: .*OURO_REST_REPLICAS/m);
    expect(code).toBe(EXIT_INVALID);
  });

  it("lets --replicas override OURO_REST_REPLICAS for the local store", async () => {
    const run = (argv: string[]) =>
      captured(runPreflight, {
        argv,
        env: productionEnvironment({ OURO_REST_REPLICAS: "1" }),
        probes: healthyProbes(),
      });

    expect((await run([])).code).toBe(EXIT_OK);
    const { code, out } = await run(["--replicas", "2"]);
    expect(out).toContain("✗ OURO_ARTIFACT_STORE is local with 2 replicas (--replicas)");
    expect(code).toBe(EXIT_FAILED);
  });

  describe("secrecy", () => {
    const secrets = [
      `${PRODUCTION_SECRET}-engine`,
      `${PRODUCTION_SECRET}-auth`,
      `${PRODUCTION_SECRET}-github`,
      PRODUCTION_MASTER_KEY,
      PRODUCTION_DB_PASSWORD,
    ];

    /**
     * Probes whose every failure quotes the secrets back — the worst a driver could do.
     *
     * @returns The probes.
     */
    function leakyProbes() {
      const leak = new Error(`refused: ${secrets.join(" ")}`);
      return healthyProbes({
        verifySmtp: () => Promise.reject(leak),
        createArtifactStore: () => {
          throw leak;
        },
        openDatabase: () => Promise.reject(leak),
        topology: {
          http: () => Promise.reject(leak),
          farm: () => Promise.reject(leak),
        },
      });
    }

    it.each([[[] as string[]], [["--json"]]])(
      "prints no secret, even when every probe's error quotes them (%j)",
      async (extra) => {
        const { out } = await captured(runPreflight, {
          argv: [...extra, "--app-url", APP_ORIGIN, "--farm-url", FARM_ORIGIN],
          env: productionEnvironment({
            OURO_SMTP_URL: "smtps://mailer:smtp-S3cret-Pass@mx.example.com:465",
            OURO_MAIL_FROM: "no-reply@example.com",
          }),
          probes: leakyProbes(),
        });

        for (const secret of [...secrets, "smtp-S3cret-Pass"]) expectNoFragmentOf(out, secret);
        expect(out).toContain("[redacted]");
      },
    );

    it("names a published secret by its variable, never by its value", async () => {
      const { out } = await captured(runPreflight, {
        argv: ["--json"],
        env: productionEnvironment({
          OURO_VAULT_MASTER_KEY: DEVELOPMENT_ENVIRONMENT.OURO_VAULT_MASTER_KEY,
        }),
        probes: healthyProbes(),
      });
      const failures = (JSON.parse(out) as PreflightReport).checks.filter(
        (check: CheckResult) => check.status === "fail",
      );

      expect(failures.map((check) => check.message)).toEqual([
        "OURO_VAULT_MASTER_KEY is the development example value",
      ]);
      expectNoFragmentOf(out, DEVELOPMENT_ENVIRONMENT.OURO_VAULT_MASTER_KEY);
    });
  });
});
