/**
 * The preflight's topology checks (EQ.2, [#1611](https://github.com/NobuData/ouroboros/issues/1611)):
 * what the deployment looks like from outside its network. They run only with `--app-url`
 * (and `--farm-url`), and only mean something when the preflight itself runs outside.
 *
 * `HOSTING.md`'s *things to verify* 2–4: `/internal/*` unreachable on both hosts, the engine and
 * database ports closed, and the farm gateway presenting a certificate and refusing an agent
 * that presents none.
 */

import { randomBytes } from "node:crypto";
import { request as httpsRequest } from "node:https";
import { connect } from "node:net";

import { type CheckResult, failed, passed, reasonOf, skipped } from "./check";

/** How long any one probe may take. */
export const PROBE_TIMEOUT_MS = 5_000;

/** The path probed for `/internal/*` — the one `HOSTING.md` names. */
export const INTERNAL_PROBE_PATH = "/internal/runs";

/** The farm agent's WebSocket path — what a runner connects to with its client certificate. */
export const FARM_AGENT_PATH = "/api/v1/farm/agent";

/** The ports that must be closed on the public hosts, and what listens on each inside. */
export const INTERNAL_PORTS: readonly { port: number; service: string }[] = [
  { port: 8000, service: "engine" },
  { port: 5432, service: "database" },
];

/** The answer to an HTTP probe: its status and content type. */
export interface HttpAnswer {
  readonly status: number;
  readonly contentType: string;
}

/** Makes a GET request and answers its status, without following a redirect. */
export type HttpProbe = (url: URL) => Promise<HttpAnswer>;

/** Whether a TCP port accepts a connection. */
export type PortProbe = (host: string, port: number) => Promise<boolean>;

/** What a farm gateway did with an agent connection that presented no client certificate. */
export interface FarmAnswer {
  /** The upgrade's answer: `101` when it was accepted. */
  readonly status: number;
  /** When the gateway's certificate expires, as the TLS stack reports it. */
  readonly certificateValidTo?: string;
}

/**
 * Attempts the agent's WebSocket upgrade over verified TLS, presenting no client certificate.
 * Throws when TLS fails — an untrusted or expired certificate included.
 */
export type FarmProbe = (farmUrl: URL) => Promise<FarmAnswer>;

/** The probes the topology checks use. Each defaults to the real network. */
export interface TopologyProbes {
  readonly http?: HttpProbe;
  readonly port?: PortProbe;
  readonly farm?: FarmProbe;
}

/**
 * A GET with a timeout and no redirect following — the HTTP probe the process uses.
 *
 * @param url - What to fetch.
 * @returns Its status and content type.
 */
export async function probeHttp(url: URL): Promise<HttpAnswer> {
  const response = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
  });
  await response.body?.cancel();
  return { status: response.status, contentType: response.headers.get("content-type") ?? "" };
}

/**
 * Whether a port accepts a TCP connection — the port probe the process uses. A refusal, a
 * timeout and an unresolvable host all count as closed: none of them lets anyone in.
 *
 * @param host - The host.
 * @param port - The port.
 * @returns True when a connection was established.
 */
export function probePort(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const settle = (open: boolean) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(PROBE_TIMEOUT_MS, () => settle(false));
    socket.once("connect", () => settle(true));
    socket.once("error", () => settle(false));
  });
}

/**
 * The farm probe the process uses: an HTTPS WebSocket upgrade to {@link FARM_AGENT_PATH} with no
 * client certificate, the server's certificate verified against the trusted CAs (set
 * `NODE_EXTRA_CA_CERTS` for a private CA).
 *
 * @param farmUrl - The gateway's origin.
 * @returns The upgrade's status and the server certificate's expiry.
 * @throws When the TLS handshake or the request fails.
 */
export function probeFarm(farmUrl: URL): Promise<FarmAnswer> {
  return new Promise((resolve, reject) => {
    const request = httpsRequest(new URL(FARM_AGENT_PATH, farmUrl), {
      method: "GET",
      timeout: PROBE_TIMEOUT_MS,
      headers: {
        Connection: "Upgrade",
        Upgrade: "websocket",
        "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Key": randomBytes(16).toString("base64"),
      },
    });
    const validTo = (): string | undefined => {
      const socket = request.socket as { getPeerCertificate?: () => { valid_to?: string } } | null;
      return socket?.getPeerCertificate?.().valid_to;
    };

    request.once("upgrade", (_response, socket) => {
      const certificateValidTo = validTo();
      socket.destroy();
      resolve({ status: 101, certificateValidTo });
    });
    request.once("response", (response) => {
      const certificateValidTo = validTo();
      response.resume();
      request.destroy();
      resolve({ status: response.statusCode ?? 0, certificateValidTo });
    });
    request.once("timeout", () => request.destroy(new Error("timed out")));
    request.once("error", reject);
    request.end();
  });
}

/**
 * `/internal/*` does not reach REST through a public host.
 *
 * The answer must be a 404 that is not REST's JSON error envelope: the UI's or the gateway's own
 * not-found page.
 *
 * @param label - `app` or `farm`, for the message.
 * @param origin - The host's origin.
 * @param http - The HTTP probe.
 * @returns One result.
 */
export async function checkInternalPaths(
  label: string,
  origin: URL,
  http: HttpProbe,
): Promise<CheckResult> {
  const url = new URL(INTERNAL_PROBE_PATH, origin);
  let answer: HttpAnswer;
  try {
    answer = await http(url);
  } catch (error) {
    return failed(
      "internal-paths",
      `${label} host ${origin.host} unreachable: ${reasonOf(error)}`,
      "run the preflight from outside the network, with the host's public address",
    );
  }
  if (answer.status === 404 && !answer.contentType.includes("json")) {
    return passed("internal-paths", `/internal/* unreachable from outside on ${origin.host}`);
  }
  return failed(
    "internal-paths",
    `${url.href} answered ${answer.status}${answer.contentType.includes("json") ? " (JSON — REST answered)" : ""}`,
    `forward only the documented paths to REST on ${origin.host}; everything else must be a 404`,
  );
}

/**
 * The engine and database ports are closed on every public host.
 *
 * @param hosts - The public hosts' names.
 * @param port - The port probe.
 * @returns One result per internal port.
 */
export async function checkClosedPorts(
  hosts: readonly string[],
  port: PortProbe,
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  for (const { port: number, service } of INTERNAL_PORTS) {
    const open: string[] = [];
    for (const host of hosts) {
      if (await port(host, number)) open.push(host);
    }
    results.push(
      open.length === 0
        ? passed("closed-ports", `${service} port ${number} closed on ${hosts.join(", ")}`)
        : failed(
            "closed-ports",
            `${service} port ${number} is open on ${open.join(", ")}`,
            `publish no port but the proxy's; close ${number} on the host's public interfaces`,
          ),
    );
  }
  return results;
}

/**
 * The farm gateway presents a trusted certificate, and refuses an agent that presents none.
 *
 * REST answers `401` to an agent upgrade with no client certificate. A `101` means something
 * accepted the connection anyway; a `404` means the gateway does not forward the agent path.
 *
 * @param farmUrl - The gateway's origin.
 * @param farm - The farm probe.
 * @returns Two results: the certificate, and the client-certificate requirement.
 */
export async function checkFarmGateway(farmUrl: URL, farm: FarmProbe): Promise<CheckResult[]> {
  if (farmUrl.protocol !== "https:") {
    return [
      failed(
        "farm-certificate",
        `--farm-url ${farmUrl.origin} is not https`,
        "the gateway must terminate TLS; pass its https:// origin",
      ),
      skipped(
        "farm-client-certificate",
        "client certificate not checked: the farm URL is not https",
      ),
    ];
  }

  let answer: FarmAnswer;
  try {
    answer = await farm(farmUrl);
  } catch (error) {
    return [
      failed(
        "farm-certificate",
        `farm gateway ${farmUrl.host} TLS failed: ${reasonOf(error)}`,
        "install a certificate this host trusts for the farm hostname " +
          "(for a private CA, set NODE_EXTRA_CA_CERTS when running the preflight)",
      ),
      skipped("farm-client-certificate", "client certificate not checked: TLS failed"),
    ];
  }

  const expiry = answer.certificateValidTo ? ` (valid until ${answer.certificateValidTo})` : "";
  const certificate = passed(
    "farm-certificate",
    `farm gateway ${farmUrl.host} presents a trusted certificate${expiry}`,
  );

  if (answer.status === 401) {
    return [
      certificate,
      passed("farm-client-certificate", "farm gateway refuses an agent with no client certificate"),
    ];
  }
  const remedy =
    answer.status === 404
      ? `forward ${FARM_AGENT_PATH} to REST, with the client certificate in OURO_FARM_CLIENT_CERT_HEADER`
      : "forward the client certificate and let REST decide; never accept an agent without one";
  return [
    certificate,
    failed(
      "farm-client-certificate",
      `farm gateway answered ${answer.status} to an agent with no client certificate (expected 401)`,
      remedy,
    ),
  ];
}

/**
 * Every topology check, in report order.
 *
 * @param appUrl - `--app-url`, when given.
 * @param farmUrl - `--farm-url`, when given.
 * @param probes - Overrides, for a spec.
 * @returns The results; skipped ones when the URLs were not given.
 */
export async function topologyChecks(
  appUrl: URL | undefined,
  farmUrl: URL | undefined,
  probes: TopologyProbes = {},
): Promise<CheckResult[]> {
  const http = probes.http ?? probeHttp;
  const port = probes.port ?? probePort;
  const farm = probes.farm ?? probeFarm;
  const results: CheckResult[] = [];

  const hosts = [appUrl, farmUrl].filter((url): url is URL => url !== undefined);
  if (hosts.length === 0) {
    const notice = "pass --app-url (and --farm-url) from outside the network to check";
    return [
      skipped("internal-paths", `/internal/* not checked: ${notice}`),
      skipped("closed-ports", `engine and database ports not checked: ${notice}`),
    ];
  }

  for (const [label, url] of [
    ["app", appUrl],
    ["farm", farmUrl],
  ] as const) {
    if (url) results.push(await checkInternalPaths(label, url, http));
  }
  results.push(...(await checkClosedPorts([...new Set(hosts.map((url) => url.hostname))], port)));
  if (farmUrl) {
    results.push(...(await checkFarmGateway(farmUrl, farm)));
  } else {
    results.push(skipped("farm-certificate", "farm gateway not checked: pass --farm-url to check"));
  }
  return results;
}
