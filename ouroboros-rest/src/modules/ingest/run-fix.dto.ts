/**
 * What the engine sends to the fix routes (FQ.3,
 * [#2116](https://github.com/NobuData/ouroboros/issues/2116)).
 *
 * snake_case on the wire, like the rest of the execution contract. The report names each item by
 * the number the feedback route gave it and says what became of it; **it carries no comment text
 * of anybody's** — only the run's own notes — so nothing a commenter wrote is echoed back to the
 * host under Ouroboros's name.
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

import { PR_FEEDBACK_SOURCES, type PrFeedbackSource } from "../ticket-sources/ticket-source.pr";
import { MAX_EXEC_EPOCH, MAX_IDEMPOTENCY_KEY_LENGTH } from "./ingest.dto";
import {
  FIX_OUTCOMES,
  MAX_FEEDBACK_ITEMS,
  MAX_NOTE_LENGTH,
  type FixOutcome,
} from "./run-fix.format";

/** The longest login one resolution carries. */
export const MAX_RESOLUTION_AUTHOR_LENGTH = 100;

/** The longest path one resolution carries. */
export const MAX_RESOLUTION_PATH_LENGTH = 1024;

/** What every engine call to these routes carries. */
class FencedRequestDto {
  /**
   * The caller's name for this submission. Carried for the contract's shape: the feedback route
   * only reads, and the report is idempotent by its comment key on the host itself.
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
}

/** `POST /internal/runs/:id/feedback`. */
export class CollectFeedbackDto extends FencedRequestDto {}

/** One item and what became of it. */
export class FixResolutionDto {
  /** The item's number in the list the feedback route answered. */
  @Max(MAX_FEEDBACK_ITEMS)
  @Min(1)
  @IsInt()
  number!: number;

  /** Where the item was written. */
  @IsIn(PR_FEEDBACK_SOURCES)
  source!: PrFeedbackSource;

  /** Its author's login. */
  @MaxLength(MAX_RESOLUTION_AUTHOR_LENGTH)
  @IsString()
  @IsOptional()
  author?: string | null;

  /** The file, for an inline item. */
  @MaxLength(MAX_RESOLUTION_PATH_LENGTH)
  @IsString()
  @IsOptional()
  path?: string | null;

  /** The line, for an inline item the host could still place. */
  @Max(10_000_000)
  @Min(1)
  @IsInt()
  @IsOptional()
  line?: number | null;

  /** What became of it. */
  @IsIn(FIX_OUTCOMES)
  outcome!: FixOutcome;

  /** What was done, or why not. */
  @MaxLength(MAX_NOTE_LENGTH)
  @IsString()
  @IsOptional()
  note?: string;
}

/** `POST /internal/runs/:id/fix-report`. */
export class PublishFixReportDto extends FencedRequestDto {
  /**
   * The commit the run pushed to the pull request's branch — absent when nothing was pushed
   * (nothing changed, or dry-run held the push back).
   */
  @Matches(/^[0-9a-f]{40}$/, { message: "pushed_sha must be a 40-character commit id" })
  @IsString()
  @IsOptional()
  pushed_sha?: string;

  /** The model that made the changes, as the run's transcript recorded it. */
  @MaxLength(200)
  @Matches(/\S/, { message: "model must not be blank" })
  @IsString()
  model!: string;

  /** Every item of the list with its outcome, in list order. May be empty. */
  @ValidateNested({ each: true })
  @Type(() => FixResolutionDto)
  @ArrayMaxSize(MAX_FEEDBACK_ITEMS)
  @IsArray()
  resolutions!: FixResolutionDto[];

  /** How many entries the list left out. */
  @Max(100_000)
  @Min(0)
  @IsInt()
  omitted!: number;
}
