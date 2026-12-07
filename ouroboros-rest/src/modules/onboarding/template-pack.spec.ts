/** Template packs — a template and what its chains reach (#2118). */

import {
  chainTargets,
  isTileTemplate,
  packProductSkills,
  templatePack,
  templateSubject,
} from "./template-pack";

/**
 * A template whose one agent stage is bound to a skill and whose terminal chains on.
 *
 * @param slug - The template.
 * @param subject - What it runs on, or undefined for the DSL default.
 * @param chain - Its terminal's chain target.
 * @returns The template.
 */
function template(slug: string, subject?: string, chain?: string) {
  return {
    slug,
    definition: {
      trigger: subject === undefined ? {} : { subject },
      nodes: [
        { id: "agent", type: "llm", config: { mode: "skill", skill: slug } },
        { id: "end", type: "term", config: { options: chain === undefined ? {} : { chain } } },
      ],
    },
  };
}

const IMPLEMENT = template("implement", "issue", "code-review");
const REVIEW = template("code-review", "pull_request", "fix-code");
const FIX = template("fix-code", "pull_request", "code-review");

describe("template packs", () => {
  it("reads the subject, defaulting to an issue", () => {
    expect(templateSubject(REVIEW.definition)).toBe("pull_request");
    expect(templateSubject(template("quick-fixes").definition)).toBe("issue");
    expect(templateSubject(null)).toBe("issue");
  });

  it("makes only issue-subject templates tiles", () => {
    expect([IMPLEMENT, REVIEW, FIX].filter(isTileTemplate)).toEqual([IMPLEMENT]);
  });

  it("reads each terminal's chain once, ignoring non-terminals and blanks", () => {
    const definition = {
      nodes: [
        { type: "term", config: { options: { chain: "a" } } },
        { type: "term", config: { options: { chain: "a" } } },
        { type: "term", config: { options: { chain: "" } } },
        { type: "llm", config: { options: { chain: "b" } } },
      ],
    };

    expect(chainTargets(definition)).toEqual(["a"]);
    expect(chainTargets({})).toEqual([]);
  });

  it("follows chains transitively, once each, even round a cycle", () => {
    expect(templatePack(IMPLEMENT, [IMPLEMENT, REVIEW, FIX]).map((t) => t.slug)).toEqual([
      "implement",
      "code-review",
      "fix-code",
    ]);
  });

  it("skips a chain target no template provides", () => {
    expect(templatePack(IMPLEMENT, [IMPLEMENT]).map((t) => t.slug)).toEqual(["implement"]);
  });

  it("lists the product skills the pack's stages are bound to, and no others", () => {
    const own = template("zephyr-conventions", "issue");

    expect(packProductSkills([IMPLEMENT, REVIEW, FIX, own])).toEqual([
      "implement",
      "code-review",
      "fix-code",
    ]);
  });
});
