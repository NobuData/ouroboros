import { readFileSync } from "node:fs";
import { join } from "node:path";

import { VARIABLES } from "./configuration";
import { DEVELOPMENT_ENVIRONMENT, testConfiguration } from "./configuration.fixture";
import {
  isPublishedValue,
  PUBLISHED_SECRET_VALUES,
  publishedSecretVariables,
  secretValues,
} from "./published-values";
import { SECRET_VARIABLES } from "./redaction";

/** The repository root. */
const ROOT = join(__dirname, "..", "..", "..", "..");

/**
 * Every `NAME=value` assignment in an env file.
 *
 * @param path - The file, relative to the repository root.
 * @returns The values by name.
 */
function envFile(path: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const line of readFileSync(join(ROOT, path), "utf8").split("\n")) {
    const match = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (match) values.set(match[1], match[2]);
  }
  return values;
}

/**
 * Every `${NAME:-fallback}` default in the development compose file.
 *
 * @returns The fallbacks by name.
 */
function composeDefaults(): Map<string, string> {
  const compose = readFileSync(join(ROOT, "docker-compose.yml"), "utf8");
  return new Map([...compose.matchAll(/\$\{([A-Z0-9_]+):-([^}]*)\}/g)].map((m) => [m[1], m[2]]));
}

describe("the published secret values (EQ.2, #1611)", () => {
  it.each([".env.example", "ouroboros-rest/.env.example"])(
    "list every secret %s publishes",
    (path) => {
      for (const [name, value] of envFile(path)) {
        if (SECRET_VARIABLES.has(name) && value !== "") {
          expect([name, isPublishedValue(name, value)]).toEqual([name, true]);
        }
      }
    },
  );

  it("list every secret default the development compose file falls back to", () => {
    for (const [name, value] of composeDefaults()) {
      if (SECRET_VARIABLES.has(name) && value !== "") {
        expect([name, isPublishedValue(name, value)]).toEqual([name, true]);
      }
    }
  });

  it("name only secret variables", () => {
    for (const name of Object.keys(PUBLISHED_SECRET_VALUES)) {
      expect(SECRET_VARIABLES.has(name)).toBe(true);
    }
  });

  it("treat any value still ending in the setup placeholder as published", () => {
    expect(isPublishedValue(VARIABLES.betterAuthSecret, "my-own-but-change-me")).toBe(true);
    expect(isPublishedValue(VARIABLES.betterAuthSecret, "Zm9vYmFyYmF6cXV4cXV1eA")).toBe(false);
  });
});

describe("publishedSecretVariables", () => {
  it("names every published secret of the development environment", () => {
    expect(publishedSecretVariables(testConfiguration())).toEqual([
      "OURO_ENGINE_SHARED_SECRET",
      "BETTER_AUTH_SECRET",
      "OURO_GITHUB_CLIENT_SECRET",
      "OURO_VAULT_MASTER_KEY",
    ]);
  });
});

describe("secretValues", () => {
  it("collects the secret variables and the URL passwords", () => {
    const values = secretValues(
      testConfiguration({
        OURO_DATABASE_URL: "postgresql://ouroboros:p%40ss-w0rd!@db:5432/ouroboros",
        OURO_SMTP_URL: "smtps://mailer:smtp-pass-123@smtp.example.com:465",
        OURO_MAIL_FROM: "no-reply@example.com",
      }),
    );

    expect(values).toEqual(
      expect.arrayContaining([
        DEVELOPMENT_ENVIRONMENT.OURO_VAULT_MASTER_KEY,
        DEVELOPMENT_ENVIRONMENT.BETTER_AUTH_SECRET,
        "p%40ss-w0rd!",
        "p@ss-w0rd!",
        "smtp-pass-123",
      ]),
    );
  });
});
