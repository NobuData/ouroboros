/** The registry skills a run's skill-mode stages fall back to (#2118). */

import { boundSkills, registrySkills } from "./run-skills";

const DOCUMENT = {
  nodes: [
    { id: "a", type: "llm", config: { mode: "skill", skill: "implement" } },
    { id: "b", type: "llm", config: { mode: "skill", skill: "implement" } },
    { id: "c", type: "llm", config: { mode: "prompt", skill: "ignored" } },
    { id: "d", type: "infra", config: { mode: "skill", skill: "ignored" } },
    { id: "e", type: "llm", config: { mode: "skill", skill: "code-review" } },
  ],
};

describe("a run's bound skills", () => {
  it("names each skill a skill-mode llm stage binds, once, in order", () => {
    expect(boundSkills(DOCUMENT)).toEqual(["implement", "code-review"]);
  });

  it("names none for a document without nodes", () => {
    expect(boundSkills(null)).toEqual([]);
    expect(boundSkills({ nodes: "x" })).toEqual([]);
  });

  it("hands over the registry copies the workspace can run and omits the rest", async () => {
    const resolve = jest.fn((slug: string) =>
      Promise.resolve(slug === "implement" ? { slug, version: 2, body: "# Implement" } : undefined),
    );

    await expect(registrySkills(DOCUMENT, resolve)).resolves.toEqual([
      { slug: "implement", version: 2, body: "# Implement" },
    ]);
  });
});
