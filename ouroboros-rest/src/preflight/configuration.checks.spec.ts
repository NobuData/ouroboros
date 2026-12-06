import { loadConfiguration } from "../modules/config/configuration";
import { DEVELOPMENT_ENVIRONMENT } from "../modules/config/configuration.fixture";
import {
  checkArtifactReplicas,
  checkAuthOrigin,
  checkCustody,
  checkNodeEnvironment,
  checkPublishedSecrets,
} from "./configuration.checks";
import { APP_ORIGIN, productionEnvironment } from "./preflight.fixture";

/**
 * @param overrides - Variables to change from the production fixture.
 * @returns The validated configuration.
 */
const production = (overrides: NodeJS.ProcessEnv = {}) =>
  loadConfiguration(productionEnvironment(overrides));

describe("checkNodeEnvironment", () => {
  it("passes production", () => {
    expect(checkNodeEnvironment(production()).status).toBe("pass");
  });

  it("fails anything else, naming it", () => {
    const result = checkNodeEnvironment(production({ NODE_ENV: "development" }));

    expect(result).toMatchObject({ status: "fail", message: "NODE_ENV is development" });
    expect(result.remedy).toContain("NODE_ENV=production");
  });
});

describe("checkAuthOrigin — HOSTING.md item 1", () => {
  it("passes an HTTPS BETTER_AUTH_URL equal to the UI origin", () => {
    expect(checkAuthOrigin(production())).toEqual([
      expect.objectContaining({ status: "pass", id: "auth-origin" }),
    ]);
  });

  it("passes when --app-url agrees too", () => {
    expect(checkAuthOrigin(production(), new URL(APP_ORIGIN))[0].status).toBe("pass");
  });

  it("fails REST's own address, the .env.example default", () => {
    const [result] = checkAuthOrigin(production({ BETTER_AUTH_URL: "http://rest:4000" }));

    expect(result.status).toBe("fail");
    expect(result.message).toBe(
      "BETTER_AUTH_URL is http://rest:4000 — must be the UI origin (https://app.example.com)",
    );
    expect(result.remedy).toBe("set BETTER_AUTH_URL=https://app.example.com");
  });

  it("fails a matching origin that is not HTTPS", () => {
    const [result] = checkAuthOrigin(
      production({
        BETTER_AUTH_URL: "http://app.example.com",
        OURO_UI_URL: "http://app.example.com",
      }),
    );

    expect(result.message).toBe("BETTER_AUTH_URL is http://app.example.com — must be https://");
  });

  it("measures against --app-url, and says when OURO_UI_URL disagrees with it", () => {
    const results = checkAuthOrigin(production(), new URL("https://ouro.example.org"));

    expect(results.map((result) => result.message)).toEqual([
      "OURO_UI_URL is https://app.example.com, not the --app-url origin https://ouro.example.org",
      "BETTER_AUTH_URL is https://app.example.com — must be the UI origin (https://ouro.example.org)",
    ]);
  });
});

describe("checkPublishedSecrets", () => {
  it("passes generated secrets", () => {
    expect(checkPublishedSecrets(production())).toEqual([
      expect.objectContaining({ status: "pass" }),
    ]);
  });

  it("fails each published secret on its own line, by name", () => {
    const results = checkPublishedSecrets(
      production({
        OURO_VAULT_MASTER_KEY: DEVELOPMENT_ENVIRONMENT.OURO_VAULT_MASTER_KEY,
        BETTER_AUTH_SECRET: DEVELOPMENT_ENVIRONMENT.BETTER_AUTH_SECRET,
      }),
    );

    expect(results.map((result) => result.message)).toEqual([
      "BETTER_AUTH_SECRET is the development example value",
      "OURO_VAULT_MASTER_KEY is the development example value",
    ]);
    expect(results.every((result) => result.status === "fail")).toBe(true);
  });

  it("recognises the committed artifact store secret", () => {
    const results = checkPublishedSecrets(
      production({
        OURO_ARTIFACT_STORE: "s3",
        OURO_ARTIFACT_S3_ENDPOINT: "https://s3.example.com",
        OURO_ARTIFACT_S3_BUCKET: "artifacts",
        OURO_ARTIFACT_S3_ACCESS_KEY_ID: "ouroboros",
        OURO_ARTIFACT_S3_SECRET_ACCESS_KEY: "ouroboros-dev-minio-secret",
      }),
    );

    expect(results.map((result) => result.message)).toEqual([
      "OURO_ARTIFACT_S3_SECRET_ACCESS_KEY is the development example value",
    ]);
  });
});

describe("checkCustody", () => {
  it("is skipped until EN.4 (#1596), saying so", () => {
    expect(checkCustody()).toMatchObject({ status: "skip", id: "custody" });
    expect(checkCustody().message).toContain("#1596");
  });
});

describe("checkArtifactReplicas", () => {
  it("passes the local store with one replica", () => {
    expect(checkArtifactReplicas(production()).status).toBe("pass");
  });

  it("fails the local store with more than one declared replica", () => {
    const result = checkArtifactReplicas(production({ OURO_REST_REPLICAS: "2" }));

    expect(result.message).toBe(
      "OURO_ARTIFACT_STORE is local with 2 replicas (OURO_REST_REPLICAS)",
    );
    expect(result.status).toBe("fail");
  });

  it("lets --replicas win over OURO_REST_REPLICAS", () => {
    expect(checkArtifactReplicas(production({ OURO_REST_REPLICAS: "3" }), 1).status).toBe("pass");
    expect(checkArtifactReplicas(production(), 4).message).toContain("(--replicas)");
  });

  it("passes s3 with any number of replicas", () => {
    const configuration = production({
      OURO_REST_REPLICAS: "4",
      OURO_ARTIFACT_STORE: "s3",
      OURO_ARTIFACT_S3_ENDPOINT: "https://s3.example.com",
      OURO_ARTIFACT_S3_BUCKET: "artifacts",
      OURO_ARTIFACT_S3_ACCESS_KEY_ID: "key-id",
      OURO_ARTIFACT_S3_SECRET_ACCESS_KEY: "a-generated-s3-secret-value",
    });

    expect(checkArtifactReplicas(configuration)).toMatchObject({
      status: "pass",
      message: "artifact store s3 suits 4 replicas",
    });
  });
});
