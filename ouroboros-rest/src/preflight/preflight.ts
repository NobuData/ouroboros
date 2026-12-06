/**
 * The deployment preflight (EQ.2, [#1611](https://github.com/NobuData/ouroboros/issues/1611)):
 * `HOSTING.md`'s *things to verify before going live*, as a command.
 *
 * ```
 * yarn preflight --app-url https://app.example.com            # from a checkout, after yarn build
 * docker run --env-file .env ouroboros-rest:v0.4.0 preflight --app-url https://app.example.com
 * ```
 *
 * It reads the same environment the service does, validates it with the same
 * `loadConfiguration`, and then checks what validation cannot: the configuration's posture, the
 * services it names, the database, and — given the public URLs — the network from outside.
 * Read only, except one temporary artifact it deletes. Exits 0 when nothing failed, 1 when a
 * check failed, 2 when the options or the configuration are invalid.
 *
 * It builds no Nest application. Booting the module tree would start the service's schedulers
 * and open its pools; the checks need none of that, so each reaches what it checks directly,
 * through the same factories and constants the service uses.
 */

import type { ArtifactSettings } from "../modules/config/config.service";
import {
  type Configuration,
  ConfigurationError,
  loadConfiguration,
} from "../modules/config/configuration";
import { environmentWithDotenv } from "../modules/config/dotenv";
import { secretValues } from "../modules/config/published-values";
import { ArgumentError, parseArguments, PREFLIGHT_USAGE } from "./arguments";
import { type CheckResult, failed } from "./check";
import { configurationChecks } from "./configuration.checks";
import { type DatabaseOpener, databaseChecks, type ManifestFetcher } from "./database.checks";
import { buildReport, renderText, scrub } from "./report";
import { type ArtifactStoreFactory, serviceChecks, type SmtpVerifier } from "./services.checks";
import { type TopologyProbes, topologyChecks } from "./topology.checks";

/** Exit code when every check passed or was skipped. */
export const EXIT_OK = 0;

/** Exit code when any check failed. */
export const EXIT_FAILED = 1;

/** Exit code when the options or the configuration could not be read. */
export const EXIT_INVALID = 2;

/** Everything {@link runPreflight} reaches outside itself. Each defaults to the real thing. */
export interface PreflightOptions {
  /** The arguments after the program name. */
  readonly argv?: readonly string[];
  /** The environment; the process's, layered over the repo's `.env` files, by default. */
  readonly env?: NodeJS.ProcessEnv;
  /** Where output goes. Standard output by default. */
  readonly write?: (text: string) => void;
  /** Where usage and configuration errors go. Standard error by default. */
  readonly writeError?: (text: string) => void;
  /** The clock the JSON report is stamped with. */
  readonly now?: () => Date;
  /** Probe overrides, for a spec. */
  readonly probes?: {
    readonly verifySmtp?: SmtpVerifier;
    readonly createArtifactStore?: ArtifactStoreFactory;
    readonly openDatabase?: DatabaseOpener;
    readonly fetchManifest?: ManifestFetcher;
    readonly topology?: TopologyProbes;
  };
}

/**
 * The artifact store's settings, read from a configuration — the shape `AppConfigService`
 * builds for the service, built here without one.
 *
 * @param configuration - The validated configuration.
 * @returns The settings.
 */
export function artifactSettingsOf(configuration: Configuration): ArtifactSettings {
  return {
    store: configuration.artifactStore,
    dir: configuration.artifactDir,
    s3Endpoint: configuration.artifactS3Endpoint,
    s3Bucket: configuration.artifactS3Bucket,
    s3Region: configuration.artifactS3Region,
    s3AccessKeyId: configuration.artifactS3AccessKeyId,
    s3SecretAccessKey: configuration.artifactS3SecretAccessKey,
    quotaBytes: configuration.artifactQuotaBytes,
    maxFileBytes: configuration.artifactMaxFileBytes,
    maxJobBytes: configuration.artifactMaxJobBytes,
    retentionDays: configuration.artifactRetentionDays,
  };
}

/**
 * Run every check and print the report.
 *
 * @param options - See {@link PreflightOptions}.
 * @returns The exit code: {@link EXIT_OK}, {@link EXIT_FAILED} or {@link EXIT_INVALID}.
 */
export async function runPreflight(options: PreflightOptions = {}): Promise<number> {
  const write = options.write ?? ((text: string) => void process.stdout.write(text));
  const writeError = options.writeError ?? ((text: string) => void process.stderr.write(text));
  const probes = options.probes ?? {};

  let args;
  try {
    args = parseArguments(options.argv ?? process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof ArgumentError)) throw error;
    writeError(`preflight: ${error.message}\n`);
    return EXIT_INVALID;
  }
  if (args.help) {
    write(PREFLIGHT_USAGE);
    return EXIT_OK;
  }

  let configuration: Configuration;
  try {
    configuration = loadConfiguration(options.env ?? environmentWithDotenv(process.env));
  } catch (error) {
    if (!(error instanceof ConfigurationError)) throw error;
    const result = failed(
      "configuration",
      `the configuration does not validate: ${error.message.replace(/\s*\n\s*/g, "; ")}`,
      "fix the variables named; the service refuses to start with them too",
    );
    write(
      args.json
        ? `${JSON.stringify(buildReport([result], undefined), null, 2)}\n`
        : renderText([result]),
    );
    return EXIT_INVALID;
  }

  const results: CheckResult[] = [
    ...configurationChecks(configuration, args),
    ...(await serviceChecks(configuration, artifactSettingsOf(configuration), {
      verifySmtp: probes.verifySmtp,
      createArtifactStore: probes.createArtifactStore,
    })),
    ...(await databaseChecks(configuration.databaseUrl, configuration.stackRelease, {
      open: probes.openDatabase,
      fetchManifest: probes.fetchManifest,
    })),
    ...(await topologyChecks(args.appUrl, args.farmUrl, probes.topology)),
  ];

  const now = options.now?.() ?? new Date();
  const output = args.json
    ? `${JSON.stringify(buildReport(results, configuration.stackRelease, now), null, 2)}\n`
    : renderText(results);
  write(scrub(output, secretValues(configuration)));

  return results.some((result) => result.status === "fail") ? EXIT_FAILED : EXIT_OK;
}

// Only when this file is the process entry point; importing it — which its spec does — runs
// nothing. The exit code is set rather than passed to process.exit(), which could cut off
// buffered output.
if (require.main === module) {
  void runPreflight().then((code) => {
    process.exitCode = code;
  });
}
