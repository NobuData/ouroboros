import { createServer as createHttpServer, type Server } from "node:http";
import { createServer as createTcpServer, type AddressInfo } from "node:net";

import {
  checkClosedPorts,
  checkFarmGateway,
  checkInternalPaths,
  probeHttp,
  probePort,
  topologyChecks,
} from "./topology.checks";

const APP = new URL("https://app.example.com");
const FARM = new URL("https://farm.example.com");

describe("checkInternalPaths — HOSTING.md item 2", () => {
  it("passes the UI's or gateway's own 404", async () => {
    const http = jest.fn().mockResolvedValue({ status: 404, contentType: "text/html" });

    expect((await checkInternalPaths("app", APP, http)).status).toBe("pass");
    expect(http).toHaveBeenCalledWith(new URL("https://app.example.com/internal/runs"));
  });

  it("fails REST's own JSON 404, which means the path reached REST", async () => {
    const http = () =>
      Promise.resolve({ status: 404, contentType: "application/json; charset=utf-8" });

    const result = await checkInternalPaths("app", APP, http);

    expect(result.status).toBe("fail");
    expect(result.message).toContain("(JSON — REST answered)");
  });

  it.each([401, 200, 302])("fails a %s", async (status) => {
    const result = await checkInternalPaths("farm", FARM, () =>
      Promise.resolve({
        status,
        contentType: "text/plain",
      }),
    );

    expect(result.message).toBe(`https://farm.example.com/internal/runs answered ${status}`);
  });

  it("fails an unreachable host, naming it", async () => {
    const result = await checkInternalPaths("app", APP, () =>
      Promise.reject(new Error("fetch failed")),
    );

    expect(result.message).toBe("app host app.example.com unreachable: fetch failed");
  });
});

describe("checkClosedPorts — HOSTING.md item 3", () => {
  it("passes closed ports, one line per service", async () => {
    const results = await checkClosedPorts(["app.example.com"], () => Promise.resolve(false));

    expect(results.map((result) => result.message)).toEqual([
      "engine port 8000 closed on app.example.com",
      "database port 5432 closed on app.example.com",
    ]);
  });

  it("fails an open port, naming the host", async () => {
    const results = await checkClosedPorts(["app.example.com", "farm.example.com"], (host, port) =>
      Promise.resolve(host === "farm.example.com" && port === 5432),
    );

    expect(results.map((result) => result.status)).toEqual(["pass", "fail"]);
    expect(results[1].message).toBe("database port 5432 is open on farm.example.com");
  });
});

describe("checkFarmGateway — HOSTING.md item 4", () => {
  it("passes a trusted certificate and a 401 for an agent with none", async () => {
    const results = await checkFarmGateway(FARM, () =>
      Promise.resolve({
        status: 401,
        certificateValidTo: "Mar  1 00:00:00 2027 GMT",
      }),
    );

    expect(results.map((result) => [result.id, result.status, result.message])).toEqual([
      [
        "farm-certificate",
        "pass",
        "farm gateway farm.example.com presents a trusted certificate (valid until Mar  1 00:00:00 2027 GMT)",
      ],
      [
        "farm-client-certificate",
        "pass",
        "farm gateway refuses an agent with no client certificate",
      ],
    ]);
  });

  it("fails a gateway that accepts an agent with no certificate", async () => {
    const [, result] = await checkFarmGateway(FARM, () => Promise.resolve({ status: 101 }));

    expect(result.status).toBe("fail");
    expect(result.message).toContain("answered 101");
  });

  it("fails a gateway that does not forward the agent path", async () => {
    const [, result] = await checkFarmGateway(FARM, () => Promise.resolve({ status: 404 }));

    expect(result.remedy).toContain("forward /api/v1/farm/agent");
  });

  it("fails an untrusted certificate, and skips the client certificate check", async () => {
    const results = await checkFarmGateway(FARM, () =>
      Promise.reject(
        Object.assign(new Error("unable to verify the first certificate"), {
          code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
        }),
      ),
    );

    expect(results.map((result) => result.status)).toEqual(["fail", "skip"]);
    expect(results[0].remedy).toContain("NODE_EXTRA_CA_CERTS");
  });

  it("fails a farm URL that is not https without probing it", async () => {
    const farm = jest.fn();

    const results = await checkFarmGateway(new URL("http://farm.example.com"), farm);

    expect(results[0].status).toBe("fail");
    expect(farm).not.toHaveBeenCalled();
  });
});

describe("topologyChecks", () => {
  it("is skipped, saying how to run it, with no public URL", async () => {
    const results = await topologyChecks(undefined, undefined);

    expect(results.every((result) => result.status === "skip")).toBe(true);
    expect(results[0].message).toContain("pass --app-url");
  });

  it("probes each distinct host's ports once", async () => {
    const port = jest.fn().mockResolvedValue(false);

    await topologyChecks(APP, new URL("https://app.example.com:8443"), {
      http: () => Promise.resolve({ status: 404, contentType: "text/html" }),
      port,
      farm: () => Promise.resolve({ status: 401 }),
    });

    expect(port.mock.calls).toEqual([
      ["app.example.com", 8000],
      ["app.example.com", 5432],
    ]);
  });

  it("skips the farm gateway without --farm-url", async () => {
    const results = await topologyChecks(APP, undefined, {
      http: () => Promise.resolve({ status: 404, contentType: "text/html" }),
      port: () => Promise.resolve(false),
    });

    expect(results.at(-1)).toMatchObject({ id: "farm-certificate", status: "skip" });
  });
});

describe("the real probes", () => {
  let server: Server;
  let origin: URL;

  beforeAll(async () => {
    server = createHttpServer((request, response) => {
      response.writeHead(request.url === "/internal/runs" ? 404 : 302, {
        "content-type": "text/html",
        location: "/elsewhere",
      });
      response.end("<h1>not here</h1>");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("probeHttp reads the status and content type, and follows no redirect", async () => {
    expect(await probeHttp(new URL("/internal/runs", origin))).toEqual({
      status: 404,
      contentType: "text/html",
    });
    expect((await probeHttp(new URL("/moved", origin))).status).toBe(302);
  });

  it("probePort tells an open port from a closed one", async () => {
    const listener = createTcpServer((socket) => socket.end());
    await new Promise<void>((resolve) => listener.listen(0, "127.0.0.1", resolve));
    const { port } = listener.address() as AddressInfo;

    expect(await probePort("127.0.0.1", port)).toBe(true);
    await new Promise<void>((resolve) => listener.close(() => resolve()));
    expect(await probePort("127.0.0.1", port)).toBe(false);
  });
});
