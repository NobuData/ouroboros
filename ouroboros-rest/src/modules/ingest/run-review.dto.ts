/**
 * What the engine sends to publish a review run's findings (FQ.2,
 * [#2115](https://github.com/NobuData/ouroboros/issues/2115)).
 *
 * snake_case on the wire, like the rest of the execution contract. **There is no event field**: a
 * review is always posted as a comment, and the validation pipe refuses a body carrying anything
 * this class does not name — so a request cannot ask for an approval or a request for changes,
 * and neither can a property smuggled inside a finding.
 */

import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";

import { MAX_REVIEW_COMMENTS } from "../ticket-sources/ticket-source.pr";
import { MAX_EXEC_EPOCH, MAX_IDEMPOTENCY_KEY_LENGTH } from "./ingest.dto";
import { REVIEW_SEVERITIES, type ReviewSeverity } from "./run-review.format";

/** The longest path, and the longest body or replacement, one finding carries. */
export const MAX_FINDING_PATH_LENGTH = 1024;

/** The longest body or replacement one finding carries. */
export const MAX_FINDING_TEXT_LENGTH = 4000;

/** One finding. */
export class ReviewFindingDto {
  /** The changed file, repository-relative. */
  @MaxLength(MAX_FINDING_PATH_LENGTH)
  @Matches(/\S/, { message: "path must not be blank" })
  @IsString()
  path!: string;

  /** The line in the file's new version. */
  @Max(10_000_000)
  @Min(1)
  @IsInt()
  line!: number;

  /** How bad it is. */
  @IsIn(REVIEW_SEVERITIES)
  severity!: ReviewSeverity;

  /** What is wrong and why. */
  @MaxLength(MAX_FINDING_TEXT_LENGTH)
  @Matches(/\S/, { message: "body must not be blank" })
  @IsString()
  body!: string;

  /** The line's corrected text, posted as a suggested change. */
  @MaxLength(MAX_FINDING_TEXT_LENGTH)
  @IsString()
  @IsOptional()
  replacement?: string;
}

/** `POST /internal/runs/:id/review`. */
export class PublishReviewDto {
  /**
   * The caller's name for this submission. Carried for the contract's shape; the route is
   * idempotent by head commit on the host itself, so no receipt is kept under it.
   */
  @Matches(/^\S(.*\S)?$/, {
    message: "idempotency_key must not be empty or padded with whitespace",
  })
  @MaxLength(MAX_IDEMPOTENCY_KEY_LENGTH)
  @MinLength(1)
  @IsString()
  idempotency_key!: string;

  /** `runs.exec_epoch`, as the start answered it. A different one is `409 fenced`. */
  @Max(MAX_EXEC_EPOCH)
  @Min(1)
  @IsInt()
  @IsOptional()
  epoch?: number;

  /** The pull request's head commit the findings are about. */
  @Matches(/^[0-9a-f]{40}$/, { message: "head_sha must be a 40-character commit id" })
  @IsString()
  head_sha!: string;

  /** The model that produced the findings, as the run's transcript recorded it. */
  @MaxLength(200)
  @Matches(/\S/, { message: "model must not be blank" })
  @IsString()
  model!: string;

  /** The findings anchored in the diff. May be empty: a clean review still gets its summary. */
  @ValidateNested({ each: true })
  @Type(() => ReviewFindingDto)
  @ArrayMaxSize(MAX_REVIEW_COMMENTS)
  @IsArray()
  findings!: ReviewFindingDto[];

  /** How many findings were left out because their line is not in the diff. */
  @Max(100_000)
  @Min(0)
  @IsInt()
  dropped!: number;
}
