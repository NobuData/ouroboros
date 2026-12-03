"use server";

/**
 * The server hop for the stack release the account menu prints (EQ.1,
 * [#1610](https://github.com/NobuData/ouroboros/issues/1610)).
 *
 * The browser cannot reach REST (`app/api/server.ts`), so the menu — a Client Component —
 * asks through this action. REST answers the question on its heartbeat, `GET /api/v1`, as
 * `release`: the deployment's `OURO_VERSION`, or `unreleased`.
 *
 * ### A Server Action is a POST endpoint anybody can reach
 *
 * This one takes no arguments and returns one public string — the heartbeat it reads is
 * anonymous (`security: []`), and is served to anybody who can reach REST. There is nothing
 * to point elsewhere and nothing to leak.
 *
 * ### Failure posture: quiet
 *
 * The release is a fact to read at the foot of a menu, never a reason to show an error: when
 * REST does not answer, the menu prints its own version alone, as it did before releases
 * existed.
 */

import { unwrap } from "@/app/api/client";
import { anonymousApi } from "@/app/api/server";

/**
 * The stack release this deployment was started from.
 *
 * @returns REST's `release` — `vX.Y.Z`, or `unreleased` — or `null` when REST did not answer.
 */
export async function readStackRelease(): Promise<string | null> {
  try {
    return unwrap(await anonymousApi().GET("/api/v1")).release;
  } catch {
    return null;
  }
}
