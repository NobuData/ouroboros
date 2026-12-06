/**
 * The preflight's service checks (EQ.2, [#1611](https://github.com/NobuData/ouroboros/issues/1611)):
 * the SMTP server and the artifact store, reached with the deployment's own settings.
 *
 * Read only, with one exception the issue allows: the artifact store is proved writable by
 * writing one small temporary object, reading it back and deleting it.
 */

import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";

import { createTransport } from "nodemailer";

import type { ArtifactSettings } from "../modules/config/config.service";
import type { Configuration } from "../modules/config/configuration";
import type { ArtifactStore } from "../modules/farm/artifacts/artifact.store";
import { createArtifactStore } from "../modules/farm/artifacts/artifact.store.factory";
import { SMTP_CONNECTION_TIMEOUT_MS, SMTP_GREETING_TIMEOUT_MS } from "../modules/mail/smtp.mailer";
import { type CheckResult, failed, passed, reasonOf, skipped } from "./check";

/** Connects to an SMTP server and resolves once it has greeted and accepted the login. */
export type SmtpVerifier = (url: string) => Promise<void>;

/** Builds the artifact store a configuration names. */
export type ArtifactStoreFactory = (settings: ArtifactSettings) => ArtifactStore;

/** The probe object's bytes — small, and recognisable if one is ever found left behind. */
export const PROBE_BODY = Buffer.from("ouroboros preflight probe\n");

/**
 * The SMTP verifier the process uses: nodemailer's `verify`, which connects, negotiates TLS and
 * logs in, and sends nothing.
 *
 * @param url - `OURO_SMTP_URL`.
 * @returns When the server accepted the connection and the login.
 */
export async function verifySmtp(url: string): Promise<void> {
  const transport = createTransport({
    url,
    connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
    greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
    socketTimeout: SMTP_CONNECTION_TIMEOUT_MS,
  });
  try {
    await transport.verify();
  } finally {
    transport.close();
  }
}

/**
 * The SMTP server is reachable, when one is configured.
 *
 * @param configuration - The validated configuration.
 * @param verify - How to reach it. {@link verifySmtp} in the process.
 * @returns One result; skipped when `OURO_SMTP_URL` is unset.
 */
export async function checkSmtp(
  configuration: Configuration,
  verify: SmtpVerifier = verifySmtp,
): Promise<CheckResult> {
  const url = configuration.smtpUrl;
  if (!url) return skipped("smtp", "SMTP is not configured (OURO_SMTP_URL is unset)");

  const server = serverOf(url);
  try {
    await verify(url);
    return passed("smtp", `SMTP server ${server} reachable`);
  } catch (error) {
    return failed(
      "smtp",
      `SMTP server ${server} unreachable: ${reasonOf(error)}`,
      "check OURO_SMTP_URL's host, port and login, and that this host may reach it",
    );
  }
}

/**
 * The artifact store is reachable and writable.
 *
 * Writes one {@link PROBE_BODY} object under a fresh single-segment key — so the local store
 * creates no directory — reads it back, and deletes it whatever happened.
 *
 * @param settings - The artifact store's settings.
 * @param create - How to build the store. The service's own factory in the process.
 * @returns One result.
 */
export async function checkArtifactStore(
  settings: ArtifactSettings,
  create: ArtifactStoreFactory = createArtifactStore,
): Promise<CheckResult> {
  const where =
    settings.store === "local" ? `local (${settings.dir})` : `s3 (${settings.s3Bucket})`;
  const key = `preflight-probe-${randomUUID()}`;
  let store: ArtifactStore;

  try {
    store = create(settings);
  } catch (error) {
    return failed(
      "artifact-store",
      `artifact store ${where} could not be configured: ${reasonOf(error)}`,
      "complete the OURO_ARTIFACT_* settings",
    );
  }

  try {
    await store.put(key, Readable.from([PROBE_BODY]), PROBE_BODY.length);
    const read = await store.get(key);
    if (!read.equals(PROBE_BODY)) {
      return failed(
        "artifact-store",
        `artifact store ${where} returned different bytes than were written`,
        "check the store is not rewriting objects (a proxy, or a misconfigured bucket)",
      );
    }
    return passed("artifact-store", `artifact store ${where} reachable and writable`);
  } catch (error) {
    return failed(
      "artifact-store",
      `artifact store ${where} not writable: ${reasonOf(error)}`,
      settings.store === "local"
        ? "mount a volume at OURO_ARTIFACT_DIR that the service user can write"
        : "check the endpoint, that the bucket exists, and that the key may write to it",
    );
  } finally {
    await store.delete(key).catch(() => undefined);
  }
}

/**
 * Every service check, in report order.
 *
 * @param configuration - The validated configuration.
 * @param settings - The artifact store's settings, derived from it.
 * @param probes - Overrides, for a spec.
 * @returns The results.
 */
export async function serviceChecks(
  configuration: Configuration,
  settings: ArtifactSettings,
  probes: { verifySmtp?: SmtpVerifier; createArtifactStore?: ArtifactStoreFactory } = {},
): Promise<CheckResult[]> {
  return [
    await checkSmtp(configuration, probes.verifySmtp),
    await checkArtifactStore(settings, probes.createArtifactStore),
  ];
}

/**
 * The host and port of a server URL, without its credentials.
 *
 * @param url - A validated URL.
 * @returns `host:port`, or the host alone when the URL names no port.
 */
function serverOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "(unparseable URL)";
  }
}
