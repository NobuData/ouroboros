/**
 * The preflight's command line (EQ.2, [#1611](https://github.com/NobuData/ouroboros/issues/1611)).
 *
 * {@link PREFLIGHT_USAGE} is what `--help` prints, and it is also what `ouroboros-docs`' flag
 * check reads (`scripts/cli-flags.ts`): a flag added here without adding it to the
 * `cli/preflight` page's `flags:` front matter fails the docs build.
 */

import { MAX_REST_REPLICAS } from "../modules/config/configuration";

/**
 * The usage text. Each option line starts two spaces in with the flag — the shape the docs'
 * flag check reads.
 */
export const PREFLIGHT_USAGE = `Usage: preflight [options]

Checks a deployment before it goes live. Read only: it writes nothing but one temporary
artifact, which it deletes. Exits 0 when every check passed or was skipped, 1 when any
check failed, and 2 when the options or the configuration are invalid.

Options:
  --app-url URL    The UI's public origin, such as https://app.example.com. Turns on the
                   checks run from outside the network: /internal/* unreachable, the engine
                   and database ports closed. BETTER_AUTH_URL must equal it.
  --farm-url URL   The build-farm gateway's public origin, such as https://farm.example.com.
                   Adds the farm host to those checks, and checks its certificate and that it
                   refuses an agent with no client certificate.
  --replicas N     How many REST replicas the deployment runs. Overrides OURO_REST_REPLICAS.
  --json           Print one JSON document instead of one line per check.
  -h, --help       Print this text.
`;

/** What the command line asked for. */
export interface PreflightArguments {
  /** `--app-url`: the UI's public origin, when given. */
  readonly appUrl?: URL;
  /** `--farm-url`: the farm gateway's public origin, when given. */
  readonly farmUrl?: URL;
  /** `--replicas`: the declared replica count, when given. */
  readonly replicas?: number;
  /** `--json`: print JSON rather than lines. */
  readonly json: boolean;
  /** `--help`: print the usage and nothing else. */
  readonly help: boolean;
}

/** The command line could not be read. The message names the option. */
export class ArgumentError extends Error {
  override readonly name = "ArgumentError";
}

/**
 * Read the command line.
 *
 * Accepts `--flag value` and `--flag=value`. An unknown option, a missing value or a repeated
 * option is an error rather than a guess.
 *
 * @param argv - The arguments after the program's name.
 * @returns What they ask for.
 * @throws {ArgumentError} When an argument cannot be read.
 */
export function parseArguments(argv: readonly string[]): PreflightArguments {
  const values = new Map<string, string>();
  let json = false;
  let help = false;

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const [flag, inline] = splitFlag(argument);

    switch (flag) {
      case "--json":
        if (inline !== undefined) throw new ArgumentError("--json takes no value");
        json = true;
        break;
      case "-h":
      case "--help":
        help = true;
        break;
      case "--app-url":
      case "--farm-url":
      case "--replicas": {
        if (values.has(flag)) throw new ArgumentError(`${flag} is given twice`);
        const value = inline ?? argv[(index += 1)];
        if (value === undefined || value === "" || value.startsWith("--")) {
          throw new ArgumentError(`${flag} needs a value`);
        }
        values.set(flag, value);
        break;
      }
      default:
        throw new ArgumentError(`unknown option ${JSON.stringify(argument)}; see --help`);
    }
  }

  const appUrl = values.get("--app-url");
  const farmUrl = values.get("--farm-url");
  const replicas = values.get("--replicas");

  return {
    ...(appUrl === undefined ? {} : { appUrl: origin("--app-url", appUrl) }),
    ...(farmUrl === undefined ? {} : { farmUrl: origin("--farm-url", farmUrl) }),
    ...(replicas === undefined ? {} : { replicas: replicaCount(replicas) }),
    json,
    help,
  };
}

/**
 * Split `--flag=value` into its two halves.
 *
 * @param argument - One argument.
 * @returns The flag, and the inline value when there was one.
 */
function splitFlag(argument: string): [string, string | undefined] {
  const equals = argument.indexOf("=");
  if (!argument.startsWith("--") || equals < 0) return [argument, undefined];
  return [argument.slice(0, equals), argument.slice(equals + 1)];
}

/**
 * Read a URL option as an origin.
 *
 * @param flag - The option, for the message.
 * @param value - What was given.
 * @returns The URL, reduced to its origin.
 * @throws {ArgumentError} When it is not an `http(s)` URL, or carries credentials or a path.
 */
function origin(flag: string, value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ArgumentError(`${flag} must be a URL such as https://app.example.com`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new ArgumentError(`${flag} must be an http or https URL`);
  }
  if (url.username || url.password) {
    throw new ArgumentError(`${flag} must not carry credentials`);
  }
  if (url.pathname !== "/" || url.search || url.hash) {
    throw new ArgumentError(`${flag} must be an origin, with no path: ${url.origin}`);
  }
  return new URL(url.origin);
}

/**
 * Read `--replicas`.
 *
 * @param value - What was given.
 * @returns The count.
 * @throws {ArgumentError} When it is not a whole number between 1 and {@link MAX_REST_REPLICAS}.
 */
function replicaCount(value: string): number {
  const count = /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isInteger(count) || count < 1 || count > MAX_REST_REPLICAS) {
    throw new ArgumentError(`--replicas must be a whole number between 1 and ${MAX_REST_REPLICAS}`);
  }
  return count;
}
