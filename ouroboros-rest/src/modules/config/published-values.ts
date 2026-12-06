/**
 * The secret values the repository publishes — and which a deployment must therefore never run
 * with (EQ.2, [#1611](https://github.com/NobuData/ouroboros/issues/1611)).
 *
 * The configuration schema refuses a secret shorter than `MINIMUM_SECRET_LENGTH` but cannot
 * tell a published value from a generated one: `dev-better-auth-secret-change-me` is long enough.
 * The deployment preflight can, because it knows what the repository's `.env.example` files and
 * the development `docker-compose.yml` hand out. `published-values.spec.ts` reads those files and
 * holds this list to them, so a new example value that is not listed here fails a suite.
 *
 * It lives in `src/modules/config/` because this directory is the one that names secrets in
 * order to protect them — the same reason `SECRET_VARIABLES` is here (see `redaction.ts`).
 */

import { type Configuration, VARIABLES } from "./configuration";
import { SECRET_VARIABLES } from "./redaction";

/**
 * The suffix `scripts/setup.sh` recognises as a placeholder and replaces with a generated value.
 * Any secret still ending in it was never replaced.
 */
export const PLACEHOLDER_SUFFIX = "change-me";

/**
 * Each secret variable's published development values: the committed `.env.example` value and
 * the `docker-compose.yml` fallback, which are the same string today.
 *
 * `OURO_VAULT_MASTER_KEY` and `OURO_ARTIFACT_S3_SECRET_ACCESS_KEY` matter most. `setup.sh`
 * generates a value for every `…-change-me` placeholder, but these two are not placeholders —
 * they are working development values, and a `.env` copied from a development checkout carries
 * them into production unchanged.
 */
export const PUBLISHED_SECRET_VALUES: Readonly<Record<string, readonly string[]>> = {
  [VARIABLES.engineSharedSecret]: ["dev-engine-shared-secret-change-me"],
  [VARIABLES.runSimulatorSecret]: ["dev-run-simulator-secret-change-me"],
  [VARIABLES.betterAuthSecret]: ["dev-better-auth-secret-change-me"],
  [VARIABLES.githubClientSecret]: ["dev-github-client-secret"],
  [VARIABLES.vaultMasterKey]: ["b3Vyb2Jvcm9zLWRldi12YXVsdC1tYXN0ZXIta2V5ISE="],
  [VARIABLES.artifactS3SecretAccessKey]: ["ouroboros-dev-minio-secret"],
};

/**
 * Whether a value is one the repository publishes for a variable.
 *
 * @param variable - The variable's name, such as `OURO_VAULT_MASTER_KEY`.
 * @param value - Its configured value.
 * @returns True when it is a listed published value, or still carries the
 *   {@link PLACEHOLDER_SUFFIX} `setup.sh` replaces.
 */
export function isPublishedValue(variable: string, value: string): boolean {
  return (
    value.endsWith(PLACEHOLDER_SUFFIX) || (PUBLISHED_SECRET_VALUES[variable] ?? []).includes(value)
  );
}

/**
 * The secret variables a configuration sets to a published value.
 *
 * Returns names only, never values: the caller reports *which* variable is wrong, and printing
 * the value — even a published one — would teach a reader to expect secrets in that output.
 *
 * @param configuration - The validated configuration.
 * @returns The variable names, in {@link VARIABLES} order. Empty when none is published.
 */
export function publishedSecretVariables(configuration: Configuration): string[] {
  return Object.entries(VARIABLES)
    .filter(([, variable]) => SECRET_VARIABLES.has(variable))
    .filter(([field, variable]) => {
      const value: unknown = configuration[field as keyof Configuration];
      return typeof value === "string" && isPublishedValue(variable, value);
    })
    .map(([, variable]) => variable);
}

/**
 * Every secret value a configuration holds — what no line of preflight output may contain.
 *
 * The secret variables' values, plus the passwords inside the database and SMTP URLs, which are
 * the two partly-secret values (see `redactDatabaseUrl`).
 *
 * @param configuration - The validated configuration.
 * @returns The non-empty secret strings.
 */
export function secretValues(configuration: Configuration): string[] {
  const values = Object.entries(VARIABLES)
    .filter(([, variable]) => SECRET_VARIABLES.has(variable))
    .map(([field]) => configuration[field as keyof Configuration])
    .filter((value): value is string => typeof value === "string");

  for (const url of [configuration.databaseUrl, configuration.smtpUrl]) {
    const password = urlPassword(url);
    if (password) values.push(password, decoded(password));
  }

  return [...new Set(values)].filter((value) => value.length > 0);
}

/**
 * A percent-encoded string, decoded — or as written, when it does not decode.
 *
 * @param value - The encoded string.
 * @returns The decoded string.
 */
function decoded(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * The password in a URL, as written.
 *
 * @param url - A connection URL, or `undefined`.
 * @returns The password, or `undefined` when there is none or the URL does not parse.
 */
function urlPassword(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).password || undefined;
  } catch {
    return undefined;
  }
}
