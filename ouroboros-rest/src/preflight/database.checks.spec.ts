import {
  checkDevelopmentSeed,
  checkSchemaVersion,
  databaseChecks,
  fetchReleaseManifest,
  RELEASE_MANIFEST_URL,
  sameVersion,
} from "./database.checks";
import { fakeDatabase } from "./preflight.fixture";

const manifest = (schemaVersion: string) => () => Promise.resolve({ schemaVersion });

describe("databaseChecks", () => {
  it("reports reachable, schema and seed, and closes the connection", async () => {
    const database = fakeDatabase({ version: "159" });

    const results = await databaseChecks("postgresql://db/ouroboros", "v0.4.0", {
      open: () => Promise.resolve(database.reader),
      fetchManifest: manifest("159"),
    });

    expect(results.map((result) => [result.id, result.status])).toEqual([
      ["database", "pass"],
      ["schema-version", "pass"],
      ["development-seed", "pass"],
    ]);
    expect(database.closed()).toBe(true);
  });

  it("sends only reads", async () => {
    const database = fakeDatabase({ version: "159" });

    await databaseChecks("postgresql://db/ouroboros", "v0.4.0", {
      open: () => Promise.resolve(database.reader),
      fetchManifest: manifest("159"),
    });

    for (const statement of database.statements) expect(statement).toMatch(/^select /);
  });

  it("fails unreachable, and skips the two checks that needed it", async () => {
    const results = await databaseChecks("postgresql://db/ouroboros", "v0.4.0", {
      open: () => Promise.reject(new Error("connect ECONNREFUSED 10.0.0.9:5432")),
    });

    expect(results.map((result) => [result.id, result.status])).toEqual([
      ["database", "fail"],
      ["schema-version", "skip"],
      ["development-seed", "skip"],
    ]);
    expect(results[0].message).toBe("database unreachable: connect ECONNREFUSED 10.0.0.9:5432");
  });
});

describe("checkSchemaVersion", () => {
  it("fails a schema behind the release", async () => {
    const result = await checkSchemaVersion(
      fakeDatabase({ version: "158" }).reader,
      "v0.4.0",
      manifest("159"),
    );

    expect(result).toMatchObject({
      status: "fail",
      message: "schema V158 does not match release v0.4.0 (V159)",
    });
  });

  it("fails a database with no migration applied", async () => {
    const result = await checkSchemaVersion(fakeDatabase({}).reader, "v0.4.0", manifest("159"));

    expect(result.message).toBe("the database has no migration applied");
  });

  it("is skipped when the deployment names no release", async () => {
    const fetchManifest = jest.fn();
    const result = await checkSchemaVersion(
      fakeDatabase({ version: "159" }).reader,
      undefined,
      fetchManifest,
    );

    expect(result.status).toBe("skip");
    expect(result.message).toContain("OURO_VERSION is unset or latest");
    expect(fetchManifest).not.toHaveBeenCalled();
  });

  it("is skipped, saying why, when the manifest cannot be fetched", async () => {
    const result = await checkSchemaVersion(fakeDatabase({ version: "159" }).reader, "v0.4.0", () =>
      Promise.resolve({ reason: "release.json for v0.4.0 answered 404" }),
    );

    expect(result).toMatchObject({
      status: "skip",
      message: "schema V159; release.json for v0.4.0 answered 404",
    });
  });

  it("fails when the history cannot be read", async () => {
    const reader = {
      query: () =>
        Promise.reject(new Error('relation "ouroboros.flyway_schema_history" does not exist')),
      close: () => Promise.resolve(undefined),
    };

    const result = await checkSchemaVersion(reader, "v0.4.0", manifest("159"));

    expect(result.status).toBe("fail");
    expect(result.message).toContain("schema version unreadable");
  });
});

describe("checkDevelopmentSeed — HOSTING.md item 5", () => {
  it("passes a database with no seed account", async () => {
    expect((await checkDevelopmentSeed(fakeDatabase({}).reader)).status).toBe("pass");
  });

  it("fails naming a seeded account", async () => {
    const result = await checkDevelopmentSeed(
      fakeDatabase({ seeded: ["ken@acme-robotics.dev"] }).reader,
    );

    expect(result).toMatchObject({
      status: "fail",
      message: "development seed present (ken@acme-robotics.dev)",
    });
  });
});

describe("fetchReleaseManifest", () => {
  /**
   * @param response - What the fake fetch answers.
   * @returns The fake and its calls.
   */
  const fakeFetch = (response: Response | Error) =>
    jest.fn(() =>
      response instanceof Error ? Promise.reject(response) : Promise.resolve(response),
    );

  it("reads schemaVersion from the release's release.json", async () => {
    const fetchImpl = fakeFetch(new Response(JSON.stringify({ schemaVersion: "159" })));

    expect(await fetchReleaseManifest("v0.4.0", fetchImpl)).toEqual({
      schemaVersion: "159",
    });
    expect(fetchImpl).toHaveBeenCalledWith(RELEASE_MANIFEST_URL("v0.4.0"), expect.anything());
    expect(RELEASE_MANIFEST_URL("v0.4.0")).toBe(
      "https://github.com/NobuData/ouroboros/releases/download/v0.4.0/release.json",
    );
  });

  it.each([
    [new Response("", { status: 404 }), "release.json for v0.4.0 answered 404"],
    [new Response("{}"), "release.json for v0.4.0 has no schemaVersion"],
    [new Error("getaddrinfo ENOTFOUND github.com"), "could not be fetched: getaddrinfo ENOTFOUND"],
  ])("answers a reason, never throws (%#)", async (response, reason) => {
    const lookup = await fetchReleaseManifest("v0.4.0", fakeFetch(response));

    expect("reason" in lookup && lookup.reason).toContain(reason);
  });
});

describe("sameVersion", () => {
  it.each([
    ["159", "159", true],
    ["0159", "159", true],
    ["159.0", "159", true],
    ["158", "159", false],
    ["1.2", "1.20", false],
  ])("%s vs %s → %s", (left, right, expected) => {
    expect(sameVersion(left, right)).toBe(expected);
  });
});
