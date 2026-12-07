import { FEEDBACK_TRUST, TRUSTED_ASSOCIATIONS, trustOf } from "./run-fix.trust";

/**
 * Whose feedback a fix run acts on (FQ.3,
 * [#2116](https://github.com/NobuData/ouroboros/issues/2116)): the host's own placement of the
 * author, failing closed.
 */
describe("trustOf", () => {
  it("has two tiers", () => {
    expect(FEEDBACK_TRUST).toEqual(["trusted", "untrusted"]);
  });

  it.each(["owner", "member", "collaborator"] as const)("trusts a repository %s", (placed) => {
    expect(trustOf(placed)).toBe("trusted");
    expect(TRUSTED_ASSOCIATIONS).toContain(placed);
  });

  it("does not trust anybody else the host knows", () => {
    expect(trustOf("other")).toBe("untrusted");
  });

  it("does not trust an author the host does not place — unknown is never trusted", () => {
    expect(trustOf(null)).toBe("untrusted");
  });
});
