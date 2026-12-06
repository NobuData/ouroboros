/**
 * Shared fixtures for the preflight's specs (EQ.2, #1611): a correctly configured production
 * environment, and fakes for every probe, so a spec reaches no network and no database.
 */

import { Readable } from "node:stream";

import { testEnvironment } from "../modules/config/configuration.fixture";
import {
  ArtifactNotFoundError,
  type ArtifactStore,
} from "../modules/farm/artifacts/artifact.store";
import type { DatabaseReader, ManifestLookup } from "./database.checks";
import type { PreflightOptions } from "./preflight";
import type { FarmAnswer, HttpAnswer } from "./topology.checks";

/** A generated-looking secret no published file contains. */
export const PRODUCTION_SECRET = "Qm9vdHN0cmFwcGVkLXByb2R1Y3Rpb24tc2VjcmV0LTAx";

/** A 32-byte vault master key, base64, that is not the development one. */
export const PRODUCTION_MASTER_KEY = Buffer.alloc(32, 7).toString("base64");

/** The database password the production fixture uses. */
export const PRODUCTION_DB_PASSWORD = "pg-Pr0duction-Passw0rd";

/** The UI's public origin in the production fixture. */
export const APP_ORIGIN = "https://app.example.com";

/** The farm gateway's public origin in the production fixture. */
export const FARM_ORIGIN = "https://farm.example.com";

/**
 * A correctly configured production environment.
 *
 * @param overrides - Variables to add or replace.
 * @returns The environment.
 */
export function productionEnvironment(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return testEnvironment({
    NODE_ENV: "production",
    OURO_DATABASE_URL: `postgresql://ouroboros:${PRODUCTION_DB_PASSWORD}@db:5432/ouroboros`,
    OURO_REST_URL: APP_ORIGIN,
    OURO_UI_URL: APP_ORIGIN,
    OURO_CORS_ORIGINS: APP_ORIGIN,
    OURO_ENGINE_URL: "http://engine:8000",
    OURO_ENGINE_SHARED_SECRET: `${PRODUCTION_SECRET}-engine`,
    BETTER_AUTH_SECRET: `${PRODUCTION_SECRET}-auth`,
    BETTER_AUTH_URL: APP_ORIGIN,
    OURO_GITHUB_CLIENT_SECRET: `${PRODUCTION_SECRET}-github`,
    OURO_VAULT_MASTER_KEY: PRODUCTION_MASTER_KEY,
    OURO_VERSION: "v0.4.0",
    ...overrides,
  });
}

/**
 * An in-memory artifact store.
 *
 * @returns The store and the map it keeps its objects in, to assert on.
 */
export function memoryStore(): { store: ArtifactStore; objects: Map<string, Buffer> } {
  const objects = new Map<string, Buffer>();
  const store: ArtifactStore = {
    driver: "memory",
    async put(key, body) {
      const chunks: Buffer[] = [];
      for await (const chunk of body) chunks.push(Buffer.from(chunk as Buffer));
      objects.set(key, Buffer.concat(chunks));
    },
    get(key) {
      const value = objects.get(key);
      return value ? Promise.resolve(value) : Promise.reject(new ArtifactNotFoundError(key));
    },
    async open(key) {
      return Readable.from([await store.get(key)]);
    },
    delete(key) {
      objects.delete(key);
      return Promise.resolve();
    },
  };
  return { store, objects };
}

/**
 * A database that answers the preflight's two queries.
 *
 * @param state - The schema version, and the seeded emails.
 * @returns The reader, and the statements it was sent.
 */
export function fakeDatabase(state: { version?: string; seeded?: string[] }): {
  reader: DatabaseReader;
  statements: string[];
  closed: () => boolean;
} {
  const statements: string[] = [];
  let closed = false;
  const reader: DatabaseReader = {
    query<Row extends object>(sql: string): Promise<Row[]> {
      statements.push(sql);
      const rows = sql.includes("flyway_schema_history")
        ? state.version === undefined
          ? []
          : [{ version: state.version }]
        : (state.seeded ?? []).slice(0, 1).map((email) => ({ email }));
      return Promise.resolve(rows as Row[]);
    },
    close() {
      closed = true;
      return Promise.resolve();
    },
  };
  return { reader, statements, closed: () => closed };
}

/**
 * Probes for a deployment that passes every check.
 *
 * @param overrides - Probes to replace.
 * @returns The probes.
 */
export function healthyProbes(
  overrides: NonNullable<PreflightOptions["probes"]> = {},
): NonNullable<PreflightOptions["probes"]> {
  const notFound: HttpAnswer = { status: 404, contentType: "text/html" };
  const refused: FarmAnswer = { status: 401, certificateValidTo: "Jan  1 00:00:00 2027 GMT" };
  const manifest: ManifestLookup = { schemaVersion: "159" };
  return {
    verifySmtp: () => Promise.resolve(undefined),
    createArtifactStore: () => memoryStore().store,
    openDatabase: () => Promise.resolve(fakeDatabase({ version: "159" }).reader),
    fetchManifest: () => Promise.resolve(manifest),
    ...overrides,
    topology: {
      http: () => Promise.resolve(notFound),
      port: () => Promise.resolve(false),
      farm: () => Promise.resolve(refused),
      ...overrides.topology,
    },
  };
}

/**
 * Run the preflight, capturing what it prints.
 *
 * @param run - The runner.
 * @param options - Its options.
 * @returns The exit code, standard output and standard error.
 */
export async function captured(
  run: (options: PreflightOptions) => Promise<number>,
  options: PreflightOptions,
): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const code = await run({
    now: () => new Date("2026-12-06T12:00:00Z"),
    ...options,
    write: (text) => (out += text),
    writeError: (text) => (err += text),
  });
  return { code, out, err };
}
