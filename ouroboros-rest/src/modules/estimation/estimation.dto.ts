/**
 * The one thing `POST /api/v1/backlog/{id}/estimate` takes from its caller.
 *
 * L.4 ([#108](https://github.com/NobuData/ouroboros/issues/108)). Neither endpoint has a body:
 * *re-estimate this* and *re-estimate everything* carry no options, and a body with nothing
 * required in it would be a shape a client has to guess at.
 *
 * **`{id}` is `github_issues.id`, not GitHub's issue number**, and the ticket's own diagram is
 * where the confusion would come from: it writes `POST /backlog/485/estimate`, where `485` is
 * the issue the mockup draws rather than a path segment this service would accept. A number
 * cannot address an issue here — `github_issues` is unique on `(github_repo_id, number)`, so a
 * workspace watching two repositories has two issue `#485`s and the path would name neither.
 * Every other addressable row in this API is addressed by its uuid, and this is that.
 */

import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsUUID } from "class-validator";

/** The path of `POST /api/v1/backlog/{id}/estimate`. */
export class EstimateParams {
  /**
   * `github_issues.id`.
   *
   * A uuid check rather than a bare string, so a path that could not name a row is a `422`
   * before a statement is issued — and so a caller cannot use this path to send arbitrary text
   * into a `where` clause's parameter, which costs a round trip to answer `404`.
   */
  @IsUUID()
  id!: string;
}

/** The most issues one **Size selected** may name — the same bound as queueing a selection. */
export const MAX_SELECTED_ESTIMATES = 100;

/** The body of `POST /api/v1/backlog/estimate-selected` (#2204). */
export class EstimateSelectedBody {
  /**
   * `github_issues.id` of each selected issue. Unique, non-empty and bounded: an id sent twice is
   * a selection that counted a row twice, and an empty list asks for nothing.
   */
  @IsUUID(undefined, { each: true })
  @ArrayUnique()
  @ArrayMaxSize(MAX_SELECTED_ESTIMATES)
  @ArrayMinSize(1)
  @IsArray()
  issueIds!: string[];
}
