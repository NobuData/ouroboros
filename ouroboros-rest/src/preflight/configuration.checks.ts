/**
 * The preflight's configuration checks (EQ.2, [#1611](https://github.com/NobuData/ouroboros/issues/1611)):
 * what can be judged from the validated environment alone, with no network and no database.
 *
 * Each function is pure — a configuration in, results out — so the spec beside this file covers
 * every branch without a socket.
 */

import type { Configuration } from "../modules/config/configuration";
import { publishedSecretVariables } from "../modules/config/published-values";
import { type CheckResult, failed, passed, skipped } from "./check";

/**
 * `NODE_ENV` is `production`.
 *
 * It is what turns off the development email/password sign-in and binds every interface; the
 * image pins it, so a failure here is a deployment that overrode it.
 *
 * @param configuration - The validated configuration.
 * @returns One result.
 */
export function checkNodeEnvironment(configuration: Configuration): CheckResult {
  if (configuration.nodeEnv === "production") {
    return passed("node-env", "NODE_ENV is production");
  }
  return failed(
    "node-env",
    `NODE_ENV is ${configuration.nodeEnv}`,
    "set NODE_ENV=production (the published image already does; remove the override)",
  );
}

/**
 * `BETTER_AUTH_URL` is HTTPS and is the UI's origin — `HOSTING.md`'s first *thing to verify*.
 *
 * The `.env.example` files set it to REST's own address, which works only while both services
 * are on `localhost`. Deployed, the browser and GitHub's redirect reach only the UI, so the
 * origin sign-in URLs are built from has to be the UI's. The UI's origin is `--app-url` when it
 * was given and `OURO_UI_URL` otherwise; when both are known they must agree too.
 *
 * @param configuration - The validated configuration.
 * @param appUrl - `--app-url`, when given.
 * @returns One result per problem, or one passing result.
 */
export function checkAuthOrigin(configuration: Configuration, appUrl?: URL): CheckResult[] {
  const authUrl = configuration.betterAuthUrl;
  const uiOrigin = originOf(configuration.uiUrl);
  const expected = appUrl?.origin ?? uiOrigin;
  const results: CheckResult[] = [];

  if (appUrl && uiOrigin !== appUrl.origin) {
    results.push(
      failed(
        "auth-origin",
        `OURO_UI_URL is ${configuration.uiUrl}, not the --app-url origin ${appUrl.origin}`,
        `set OURO_UI_URL=${appUrl.origin}`,
      ),
    );
  }
  if (originOf(authUrl) !== expected) {
    results.push(
      failed(
        "auth-origin",
        `BETTER_AUTH_URL is ${authUrl} — must be the UI origin (${expected ?? "OURO_UI_URL"})`,
        `set BETTER_AUTH_URL=${expected ?? "<the UI's public origin>"}`,
      ),
    );
  } else if (!authUrl.startsWith("https://")) {
    results.push(
      failed(
        "auth-origin",
        `BETTER_AUTH_URL is ${authUrl} — must be https://`,
        "serve the UI over HTTPS and set BETTER_AUTH_URL to that https:// origin",
      ),
    );
  }

  return results.length > 0
    ? results
    : [passed("auth-origin", `BETTER_AUTH_URL is the UI origin (${authUrl})`)];
}

/**
 * No secret is a value the repository publishes.
 *
 * Reports each offending variable by name on its own line — never its value.
 *
 * @param configuration - The validated configuration.
 * @returns One failing result per published secret, or one passing result.
 */
export function checkPublishedSecrets(configuration: Configuration): CheckResult[] {
  const published = publishedSecretVariables(configuration);
  if (published.length === 0) {
    return [passed("published-secrets", "no secret is a development example value")];
  }
  return published.map((variable) =>
    failed(
      "published-secrets",
      `${variable} is the development example value`,
      `generate a new value (openssl rand -base64 32) and set ${variable}`,
    ),
  );
}

/**
 * The custody wrapper's configuration is complete.
 *
 * Skipped until EN.4 ([#1596](https://github.com/NobuData/ouroboros/issues/1596)) adds the
 * custody operations it would check.
 *
 * @returns One skipped result.
 */
export function checkCustody(): CheckResult {
  return skipped(
    "custody",
    "custody wrapper configuration is not checked until EN.4 (#1596) adds custody operations",
  );
}

/**
 * The local artifact store is not shared by more than one replica.
 *
 * A local store is one volume, and two replicas do not share a disk: an artifact written by one
 * is missing on the other.
 *
 * @param configuration - The validated configuration.
 * @param replicasOverride - `--replicas`, when given; it wins over `OURO_REST_REPLICAS`.
 * @returns One result.
 */
export function checkArtifactReplicas(
  configuration: Configuration,
  replicasOverride?: number,
): CheckResult {
  const replicas = replicasOverride ?? configuration.restReplicas;
  const source = replicasOverride === undefined ? "OURO_REST_REPLICAS" : "--replicas";
  const store = configuration.artifactStore;

  if (store === "local" && replicas > 1) {
    return failed(
      "artifact-replicas",
      `OURO_ARTIFACT_STORE is local with ${replicas} replicas (${source})`,
      "set OURO_ARTIFACT_STORE=s3, or run one replica",
    );
  }
  return passed(
    "artifact-replicas",
    `artifact store ${store} suits ${replicas} ${replicas === 1 ? "replica" : "replicas"}`,
  );
}

/**
 * Every configuration check, in report order.
 *
 * @param configuration - The validated configuration.
 * @param options - The command-line values the checks read.
 * @returns The results.
 */
export function configurationChecks(
  configuration: Configuration,
  options: { appUrl?: URL; replicas?: number },
): CheckResult[] {
  return [
    checkNodeEnvironment(configuration),
    ...checkAuthOrigin(configuration, options.appUrl),
    ...checkPublishedSecrets(configuration),
    checkCustody(),
    checkArtifactReplicas(configuration, options.replicas),
  ];
}

/**
 * The origin of a URL.
 *
 * @param url - An absolute URL.
 * @returns Its origin, or `undefined` when it does not parse.
 */
function originOf(url: string): string | undefined {
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}
