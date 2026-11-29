import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { latestRelease, runnerVersionStatus } from "./fleet.versions";

describe("runnerVersionStatus", () => {
  const both = { minimum: "0.4.0", latest: "0.6.0" };

  it("is unsupported below the minimum, outdated below latest, current otherwise", () => {
    expect(runnerVersionStatus("0.3.0", both, false)).toBe("unsupported");
    expect(runnerVersionStatus("0.4.0", both, false)).toBe("outdated");
    expect(runnerVersionStatus("0.6.0", both, false)).toBe("current");
  });

  it("compares by SemVer, not by string", () => {
    expect(runnerVersionStatus("0.9.0", { minimum: null, latest: "0.10.0" }, false)).toBe(
      "outdated",
    );
  });

  it("never calls a runner unsupported when no floor is set", () => {
    expect(runnerVersionStatus("0.0.1", { minimum: null, latest: null }, false)).toBe("current");
  });

  it("is unknown without a parseable build, and unsupported after a refusal", () => {
    expect(runnerVersionStatus(null, both, false)).toBe("unknown");
    expect(runnerVersionStatus("dev", both, false)).toBe("unknown");
    expect(runnerVersionStatus("0.9.0", both, true)).toBe("unsupported");
  });
});

describe("latestRelease", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "releases-"));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("is the newest stable release directory", async () => {
    for (const name of ["0.9.0", "0.10.0", "0.11.0-rc.1", "notes"]) await mkdir(join(dir, name));

    await expect(latestRelease(dir)).resolves.toBe("0.10.0");
  });

  it("is null when unset, missing or empty", async () => {
    await expect(latestRelease(undefined)).resolves.toBeNull();
    await expect(latestRelease(join(dir, "nope"))).resolves.toBeNull();
    await expect(latestRelease(dir)).resolves.toBeNull();
  });
});
