/**
 * The preflight's database checks (EQ.2, [#1611](https://github.com/NobuData/ouroboros/issues/1611)):
 * reachable, migrated to the release's schema, and free of the development seed.
 *
 * The connection is opened with `default_transaction_read_only=on`, so PostgreSQL itself refuses
 * any write a later change to this file might make by mistake.
 */

import { Client } from "pg";

import { SCHEMA_NAME } from "../modules/db/schema";
import { type CheckResult, failed, passed, reasonOf, skipped } from "./check";

/** How long connecting may take, and any one query. */
export const DATABASE_TIMEOUT_MS = 5_000;

/** What the database checks need from a connection. */
export interface DatabaseReader {
  /**
   * Run one read-only statement.
   *
   * @param sql - The statement.
   * @returns Its rows.
   */
  query<Row extends object>(sql: string): Promise<Row[]>;
  /** Close the connection. */
  close(): Promise<void>;
}

/** Opens a {@link DatabaseReader}, or throws why it could not. */
export type DatabaseOpener = (databaseUrl: string) => Promise<DatabaseReader>;

/**
 * The expected schema version for a release, or why it is not known.
 *
 * `schemaVersion` is `release.json`'s field of that name; `reason` is set instead when the
 * manifest could not be had.
 */
export type ManifestLookup = { schemaVersion: string } | { reason: string };

/** Looks up a release's manifest. */
export type ManifestFetcher = (release: string) => Promise<ManifestLookup>;

/** Where a stack release's `release.json` is published (EQ.1, #1610). */
export const RELEASE_MANIFEST_URL = (release: string): string =>
  `https://github.com/NobuData/ouroboros/releases/download/${release}/release.json`;

/** How long fetching the manifest may take before the check is skipped. */
export const MANIFEST_TIMEOUT_MS = 10_000;

/** The domain every development seed account is at (`ouroboros-db/migrations/R__dev_seed.sql`). */
export const SEED_DOMAIN = "acme-robotics.dev";

/**
 * Open a read-only connection — the opener the process uses.
 *
 * @param databaseUrl - `OURO_DATABASE_URL`.
 * @returns The connection.
 * @throws Whatever `pg` threw when it could not connect.
 */
export async function openDatabase(databaseUrl: string): Promise<DatabaseReader> {
  const client = new Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: DATABASE_TIMEOUT_MS,
    query_timeout: DATABASE_TIMEOUT_MS,
    statement_timeout: DATABASE_TIMEOUT_MS,
    application_name: "ouroboros-rest preflight",
    options: "-c default_transaction_read_only=on",
  });
  try {
    await client.connect();
  } catch (error) {
    await client.end().catch(() => undefined);
    throw error;
  }
  return {
    query: async <Row extends object>(sql: string) => (await client.query<Row>(sql)).rows,
    close: () => client.end(),
  };
}

/**
 * Fetch a release's `release.json` from its GitHub release — the fetcher the process uses.
 *
 * Any failure is a reason, not an error: a host with no route to GitHub (an air-gapped install)
 * still runs every other check, and this one is skipped saying why.
 *
 * @param release - The stack release, such as `v0.4.0`.
 * @param fetchImpl - The `fetch` to use; the global one in the process.
 * @returns The schema version, or the reason it is not known.
 */
export async function fetchReleaseManifest(
  release: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ManifestLookup> {
  try {
    const response = await fetchImpl(RELEASE_MANIFEST_URL(release), {
      signal: AbortSignal.timeout(MANIFEST_TIMEOUT_MS),
    });
    if (!response.ok) return { reason: `release.json for ${release} answered ${response.status}` };
    const manifest = (await response.json()) as { schemaVersion?: unknown };
    if (typeof manifest.schemaVersion !== "string" && typeof manifest.schemaVersion !== "number") {
      return { reason: `release.json for ${release} has no schemaVersion` };
    }
    return { schemaVersion: String(manifest.schemaVersion) };
  } catch (error) {
    return { reason: `release.json for ${release} could not be fetched: ${reasonOf(error)}` };
  }
}

/**
 * Every database check, in report order.
 *
 * @param databaseUrl - `OURO_DATABASE_URL`.
 * @param release - `OURO_VERSION`, when the deployment names a release.
 * @param probes - How to open the database and fetch the manifest.
 * @returns The results: reachable, schema version, development seed.
 */
export async function databaseChecks(
  databaseUrl: string,
  release: string | undefined,
  probes: { open?: DatabaseOpener; fetchManifest?: ManifestFetcher } = {},
): Promise<CheckResult[]> {
  const open = probes.open ?? openDatabase;
  const fetchManifest = probes.fetchManifest ?? ((name: string) => fetchReleaseManifest(name));

  let reader: DatabaseReader;
  try {
    reader = await open(databaseUrl);
  } catch (error) {
    return [
      failed(
        "database",
        `database unreachable: ${reasonOf(error)}`,
        "check OURO_DATABASE_URL, and that the database is up and reachable from this host",
      ),
      skipped("schema-version", "schema version not checked: the database is unreachable"),
      skipped("development-seed", "development seed not checked: the database is unreachable"),
    ];
  }

  try {
    return [
      passed("database", "database reachable"),
      await checkSchemaVersion(reader, release, fetchManifest),
      await checkDevelopmentSeed(reader),
    ];
  } finally {
    await reader.close().catch(() => undefined);
  }
}

/**
 * The database's schema version equals the release manifest's.
 *
 * The database's version is the newest successful versioned migration in Flyway's history.
 *
 * @param reader - The connection.
 * @param release - `OURO_VERSION`, when set to a release.
 * @param fetchManifest - How to fetch the manifest.
 * @returns One result.
 */
export async function checkSchemaVersion(
  reader: DatabaseReader,
  release: string | undefined,
  fetchManifest: ManifestFetcher,
): Promise<CheckResult> {
  let current: string | undefined;
  try {
    const rows = await reader.query<{ version: string }>(
      `select "version" from ${SCHEMA_NAME}."flyway_schema_history" ` +
        `where "success" and "version" is not null order by "installed_rank" desc limit 1`,
    );
    current = rows[0]?.version;
  } catch (error) {
    return failed(
      "schema-version",
      `schema version unreadable: ${reasonOf(error)}`,
      "run the migrate job, and check the REST role may read flyway_schema_history",
    );
  }
  if (current === undefined) {
    return failed(
      "schema-version",
      "the database has no migration applied",
      "run the migrate job (ouroboros-db) before starting the stack",
    );
  }
  if (release === undefined) {
    return skipped(
      "schema-version",
      `schema V${current}; no release to compare with (OURO_VERSION is unset or latest)`,
    );
  }

  const manifest = await fetchManifest(release);
  if ("reason" in manifest)
    return skipped("schema-version", `schema V${current}; ${manifest.reason}`);
  if (sameVersion(current, manifest.schemaVersion)) {
    return passed("schema-version", `schema V${current} matches release ${release}`);
  }
  return failed(
    "schema-version",
    `schema V${current} does not match release ${release} (V${manifest.schemaVersion})`,
    `run the ouroboros-db:${release} migrate job, or set OURO_VERSION to the release you run`,
  );
}

/**
 * The development seed is absent — `HOSTING.md`'s fifth *thing to verify*.
 *
 * @param reader - The connection.
 * @returns One result, naming one seeded account when the seed is present.
 */
export async function checkDevelopmentSeed(reader: DatabaseReader): Promise<CheckResult> {
  let rows: { email: string }[];
  try {
    rows = await reader.query<{ email: string }>(
      `select "email" from ${SCHEMA_NAME}."user" ` +
        `where "email" like '%@${SEED_DOMAIN}' order by "id" limit 1`,
    );
  } catch (error) {
    return failed(
      "development-seed",
      `users unreadable: ${reasonOf(error)}`,
      "run the migrate job, and check the REST role may read the user table",
    );
  }
  if (rows.length === 0) return passed("development-seed", "no development seed");
  return failed(
    "development-seed",
    `development seed present (${rows[0].email})`,
    "start again from an empty database volume, migrating without flyway.seed.toml",
  );
}

/**
 * Whether two Flyway versions are the same version: `159`, `0159` and `159.0` are.
 *
 * @param left - One version.
 * @param right - The other.
 * @returns True when they name the same version.
 */
export function sameVersion(left: string, right: string): boolean {
  const parts = (version: string) =>
    version
      .split(/[._]/)
      .map((part) => String(Number(part)))
      .join(".")
      .replace(/(\.0)+$/, "");
  return parts(left) === parts(right);
}
