import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { loadConfiguration } from "../modules/config/configuration";
import { createArtifactStore } from "../modules/farm/artifacts/artifact.store.factory";
import { artifactSettingsOf } from "./preflight";
import { memoryStore, productionEnvironment } from "./preflight.fixture";
import { checkArtifactStore, checkSmtp, PROBE_BODY } from "./services.checks";

describe("checkSmtp", () => {
  it("is skipped when no SMTP server is configured", async () => {
    const verify = jest.fn();

    expect(await checkSmtp(loadConfiguration(productionEnvironment()), verify)).toMatchObject({
      status: "skip",
    });
    expect(verify).not.toHaveBeenCalled();
  });

  describe("when configured", () => {
    const configuration = loadConfiguration(
      productionEnvironment({
        OURO_SMTP_URL: "smtps://mailer:a-long-smtp-password@smtp.example.com:465",
        OURO_MAIL_FROM: "no-reply@example.com",
      }),
    );

    it("passes when the server accepts the connection, naming the host without the login", async () => {
      const verify = jest.fn().mockResolvedValue(undefined);
      const result = await checkSmtp(configuration, verify);

      expect(verify).toHaveBeenCalledWith(configuration.smtpUrl);
      expect(result).toMatchObject({
        status: "pass",
        message: "SMTP server smtp.example.com:465 reachable",
      });
    });

    it("fails with the reason when it does not", async () => {
      const result = await checkSmtp(configuration, () =>
        Promise.reject(
          Object.assign(new Error("connect ECONNREFUSED 10.0.0.5:465"), { code: "ESOCKET" }),
        ),
      );

      expect(result.status).toBe("fail");
      expect(result.message).toBe(
        "SMTP server smtp.example.com:465 unreachable: connect ECONNREFUSED 10.0.0.5:465",
      );
    });
  });
});

describe("checkArtifactStore", () => {
  const settings = artifactSettingsOf(loadConfiguration(productionEnvironment()));

  it("writes one probe, reads it back and deletes it", async () => {
    const { store, objects } = memoryStore();
    const put = jest.spyOn(store, "put");

    const result = await checkArtifactStore(settings, () => store);

    expect(result.status).toBe("pass");
    expect(put).toHaveBeenCalledWith(
      expect.stringMatching(/^preflight-probe-[0-9a-f-]{36}$/),
      expect.anything(),
      PROBE_BODY.length,
    );
    expect(objects.size).toBe(0);
  });

  it("fails, and still deletes, when the bytes come back different", async () => {
    const { store, objects } = memoryStore();
    jest.spyOn(store, "get").mockResolvedValue(Buffer.from("something else"));

    const result = await checkArtifactStore(settings, () => store);

    expect(result.message).toContain("returned different bytes");
    expect(objects.size).toBe(0);
  });

  it("fails naming the reason when the write fails", async () => {
    const { store } = memoryStore();
    jest.spyOn(store, "put").mockRejectedValue(new Error("EACCES: permission denied"));

    const result = await checkArtifactStore(settings, () => store);

    expect(result.status).toBe("fail");
    expect(result.message).toContain("not writable: EACCES: permission denied");
    expect(result.remedy).toContain("OURO_ARTIFACT_DIR");
  });

  it("fails when the store cannot be built", async () => {
    const result = await checkArtifactStore(settings, () => {
      throw new Error("OURO_ARTIFACT_STORE is s3, but the S3 settings are incomplete");
    });

    expect(result.message).toContain("could not be configured");
  });

  it("leaves the local volume exactly as it found it", async () => {
    const dir = await mkdtemp(join(tmpdir(), "preflight-store-"));
    try {
      const result = await checkArtifactStore({ ...settings, dir }, createArtifactStore);

      expect(result.status).toBe("pass");
      expect(await readdir(dir)).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
