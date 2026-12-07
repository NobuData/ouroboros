/**
 * Whose feedback a fix run acts on — FQ.3
 * ([#2116](https://github.com/NobuData/ouroboros/issues/2116)).
 *
 * On a public repository anybody can comment on a pull request, and a comment is text a model
 * would otherwise read as a request. So every piece of feedback is tiered by its author before it
 * goes anywhere near a prompt: a **trusted** author's is worked through; an **untrusted** author's
 * is listed, reported as not acted on, and its text never reaches the model.
 *
 * **The rule is the host's own placement of the author**, read from the comment's payload:
 * `owner`, `member` and `collaborator` are trusted, everything else is not — including a host that
 * does not say. That is the floor `docs/ROADMAP_AGENT_RUNTIME_SECURITY.md` gives DN.2's resolver
 * ([#1343](https://github.com/NobuData/ouroboros/issues/1343)), which also reads the repository
 * permission and refuses bots; when it lands, {@link trustOf} is the one function it replaces.
 * Ouroboros's own review comments are trusted by the same rule: they are written by the account
 * its token belongs to, which has to be able to push.
 *
 * Failing closed is the whole design: an unknown author is `untrusted`, never the reverse.
 */

import type { PrAuthorAssociation } from "../ticket-sources/ticket-source.pr";

/** The two tiers. */
export const FEEDBACK_TRUST = ["trusted", "untrusted"] as const;

/** One of {@link FEEDBACK_TRUST}. */
export type FeedbackTrust = (typeof FEEDBACK_TRUST)[number];

/** The placements whose feedback is acted on. */
export const TRUSTED_ASSOCIATIONS: readonly PrAuthorAssociation[] = Object.freeze([
  "owner",
  "member",
  "collaborator",
]);

/**
 * The tier of something an author wrote.
 *
 * @param association - How the host places the author, or `null` when it does not say.
 * @returns `trusted` for an owner, a member or a collaborator; `untrusted` for anybody else and
 *   for an author the host does not place.
 */
export function trustOf(association: PrAuthorAssociation | null): FeedbackTrust {
  return association !== null && TRUSTED_ASSOCIATIONS.includes(association)
    ? "trusted"
    : "untrusted";
}
