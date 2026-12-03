import { AppService, UNRELEASED } from "./app.service";
import { AppConfigService } from "../config/config.service";
import { SERVICE_NAME, serviceVersion } from "../../version";

/**
 * A config service that answers the one question the heartbeat asks.
 *
 * @param stackRelease - What `OURO_VERSION` resolved to; `undefined` for none.
 * @returns A stand-in for {@link AppConfigService}.
 */
function configWith(stackRelease?: string): AppConfigService {
  return { stackRelease } as AppConfigService;
}

describe("AppService", () => {
  it("names the service and the build that is answering", () => {
    const heartbeat = new AppService(configWith()).heartbeat();

    expect(heartbeat.service).toBe(SERVICE_NAME);
    expect(heartbeat.version).toBe(serviceVersion());
    expect(heartbeat.status).toBe("ok");
  });

  it("reports the stack release the deployment was started from", () => {
    expect(new AppService(configWith("v0.4.0")).heartbeat().release).toBe("v0.4.0");
  });

  it("says unreleased when no release names the images", () => {
    expect(new AppService(configWith()).heartbeat().release).toBe(UNRELEASED);
    expect(UNRELEASED).toBe("unreleased");
  });

  it("reports the seconds since it was constructed", () => {
    jest.useFakeTimers();
    try {
      jest.setSystemTime(new Date("2026-08-10T12:00:00.000Z"));
      const service = new AppService(configWith());

      jest.setSystemTime(new Date("2026-08-10T12:00:02.500Z"));

      expect(service.heartbeat().uptimeSeconds).toBe(2.5);
    } finally {
      jest.useRealTimers();
    }
  });

  it("starts at zero rather than at a negative or a rounded-up second", () => {
    jest.useFakeTimers();
    try {
      jest.setSystemTime(new Date("2026-08-10T12:00:00.000Z"));

      expect(new AppService(configWith()).heartbeat().uptimeSeconds).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });
});
