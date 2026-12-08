import { Logger } from "@nestjs/common";

import { RouteSaveListeners } from "./route.listeners";

describe("RouteSaveListeners", () => {
  afterEach(() => jest.restoreAllMocks());

  it("tells every listener which workspace saved", () => {
    const listeners = new RouteSaveListeners();
    const first = { routesSaved: jest.fn() };
    const second = { routesSaved: jest.fn() };

    listeners.add(first);
    listeners.add(second);
    listeners.emit("org-1");

    expect(first.routesSaved).toHaveBeenCalledWith("org-1");
    expect(second.routesSaved).toHaveBeenCalledWith("org-1");
  });

  it("keeps telling the others when one throws", () => {
    const error = jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    const listeners = new RouteSaveListeners();
    const after = { routesSaved: jest.fn() };

    listeners.add({
      routesSaved: () => {
        throw new Error("down");
      },
    });
    listeners.add(after);

    expect(() => listeners.emit("org-1")).not.toThrow();
    expect(after.routesSaved).toHaveBeenCalled();
    expect(error).toHaveBeenCalled();
  });

  it("stops telling a listener that unregistered", () => {
    const listeners = new RouteSaveListeners();
    const listener = { routesSaved: jest.fn() };

    listeners.add(listener)();
    listeners.emit("org-1");

    expect(listener.routesSaved).not.toHaveBeenCalled();
  });
});
