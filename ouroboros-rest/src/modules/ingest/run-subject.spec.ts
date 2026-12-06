import type { PullRequestState } from "../db/schema";
import { isForkPullRequest, isOpenPullRequest } from "./run-subject";

/** FQ.1 (#2114): the two rules every handler of a pull-request subject shares. */
describe("whether a run may be opened on a pull request", () => {
  it.each<[PullRequestState, boolean]>([
    ["open", true],
    ["verifying", true],
    ["blocked", true],
    ["armed", true],
    ["merged", false],
    ["closed", false],
  ])("%s → %s", (state, open) => {
    expect(isOpenPullRequest(state)).toBe(open);
  });
});

describe("whether a pull request comes from a fork", () => {
  const REPOSITORY = "acme-robotics/helios-firmware";

  it("is not a fork when the head branch lives in the repository it targets", () => {
    expect(isForkPullRequest(REPOSITORY, REPOSITORY)).toBe(false);
  });

  it("compares owner and name without case", () => {
    expect(isForkPullRequest("Acme-Robotics/Helios-Firmware", REPOSITORY)).toBe(false);
  });

  it("is a fork when the head branch lives anywhere else", () => {
    expect(isForkPullRequest("a-contributor/helios-firmware", REPOSITORY)).toBe(true);
    expect(isForkPullRequest("acme-robotics/helios-greeter", REPOSITORY)).toBe(true);
  });

  it("treats a head repository the mirror does not have as a fork — unknown is refused", () => {
    expect(isForkPullRequest(null, REPOSITORY)).toBe(true);
  });
});
