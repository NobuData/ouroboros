/**
 * The rules of the workflow lifecycle — P.3
 * ([#134](https://github.com/NobuData/ouroboros/issues/134)).
 *
 * Seven operations, and four rules that hold across all of them:
 *
 *   * **Absence answers `404`, and absence includes "not yours".** Every method starts by
 *     resolving the workflow through the repository's org-scoped `find`, which cannot
 *     distinguish a workflow that never existed from one in another workspace — so neither can
 *     this service, so neither can a caller. That resolution is also the *tenancy check for
 *     every version statement*: `workflow_versions` carries no `organization_id` by V029's
 *     design, and reaching it with an id this method has not resolved is the one way to read
 *     another workspace's history.
 *   * **A draft write is guarded or it is refused.** `PUT …/draft` requires `If-Match`, and a
 *     header that does not admit the draft's current etag is a `409` rather than an
 *     overwrite — the ticket's *no silent clobber* criterion. The read the check is made
 *     against is taken `for update` inside the same transaction as the write, so two autosaves
 *     a millisecond apart are separated by the database rather than by luck.
 *   * **Publishing is gated first and written second.** `publish.gate.ts` runs both validators
 *     before a transaction is opened — so a refusal cannot have written anything, because
 *     nothing had been opened to write in — and the transaction then re-checks that the draft
 *     is still the one that was validated. What becomes immutable is the document that passed.
 *   * **The rules that matter are V029's, and this file translates them.** The slug's
 *     uniqueness, the one-draft index and the dense numbering are constraints, not `select`s
 *     taken a moment earlier; every one of them is caught here by name and turned into the
 *     `409` the studio can act on.
 */

import { Injectable } from "@nestjs/common";

import type { Transaction } from "kysely";

import type { Database, DraftEditor, Workflow, WorkflowVersion } from "../db/schema";
import { pageOf, windowOf, type Page, type PageQuery } from "../tenancy/pagination";
import { DatabaseService } from "../db/db.service";
import { diffDraft } from "./draft.diff";
import { draftEtag, ifMatchAdmits } from "./draft.etag";
import { emptyWorkflowDocument } from "./dsl.schema";
import { validateWorkflowDocument } from "./dsl.validator";
import { WorkflowPublishGate } from "./publish.gate";
import { nextFreeSlug, slugify } from "./slug";
import { WorkflowStatsService } from "./stats.service";
import type { WorkflowStats } from "./stats.resources";
import type {
  CreateWorkflowBody,
  PublishWorkflowBody,
  SaveDraftBody,
  UpdateWorkflowBody,
} from "./workflows.dto";
import {
  WORKFLOW_CONSTRAINTS,
  conflictingDraft,
  definitionInvalid,
  draftAbsent,
  draftConflict,
  draftEtagRequired,
  draftInexpressible,
  publishConflict,
  slugRequired,
  slugTaken,
  versionNotFound,
  violates,
  workflowNotFound,
  workflowSlugNotFound,
} from "./workflows.errors";
import { WorkflowsRepository, type DraftActor } from "./workflows.repository";
import {
  workflowDetail,
  workflowDraft,
  workflowSummary,
  workflowVersion,
  workflowVersionSummary,
  type WorkflowDetail,
  type WorkflowDraft,
  type WorkflowSummary,
  type WorkflowVersionResource,
  type WorkflowVersionSummary,
} from "./workflows.resources";

/**
 * The rail, as one answer.
 *
 * A named array rather than a page, in `ProviderHealthStrip`'s shape and for its reason: the
 * rail is a workspace's whole set of workflows, computed by P.4 in two statements that measure
 * every one of them against the same window. A `limit`/`offset` over that would be a window
 * onto an answer that was already complete, and a percentage share is only meaningful beside
 * the rows it was divided among.
 */
export interface WorkflowRail {
  /** One entry per non-archived workflow, in the rail's order. Empty is the studio's empty state. */
  readonly workflows: readonly WorkflowStats[];
}

/** The draft-operation actor each editor's save is recorded as (#1751). */
const DRAFT_ACTORS: Readonly<Record<DraftEditor, DraftActor>> = { visual: "canvas", code: "code" };

/**
 * How many times {@link WorkflowsService.createFromTemplate} re-picks a slug after losing one to
 * a concurrent create. One loss is a race; three in a row is a workspace being hammered.
 */
const SLUG_RACE_ATTEMPTS = 3;

/** The template version {@link WorkflowsService.createFromTemplate} instantiates. */
export interface TemplateSource {
  /** The template's slug — `quick-fixes`. Also the slug the workflow is offered first. */
  readonly slug: string;
  /** The version copied — the `3` of `quick-fixes@v3`. */
  readonly version: number;
  /** The template's name, which becomes the workflow's title. */
  readonly name: string;
  /** The version's DSL document, which becomes the workflow's v1. */
  readonly definition: unknown;
  /**
   * Take the template's slug exactly, or refuse — no suffix flow. A chained template pack
   * (#2118) needs it: run chaining finds a chain target by its exact workflow slug.
   */
  readonly exactSlug?: boolean;
}

/** A workflow instantiated from a template, and the version it was published at. */
export interface InstantiatedWorkflow {
  /** The workflow, with `currentVersion` pointing at {@link version}. */
  readonly workflow: WorkflowSummary;
  /** Its v1. */
  readonly version: WorkflowVersionResource;
}

/** The document a proposed change is built on — see {@link WorkflowsService.draftBase}. */
export interface DraftBase {
  /** The workflow. */
  readonly workflow: Workflow;
  /** The base document, or `null` for a workflow with neither a draft nor a version. */
  readonly definition: unknown;
  /** Where it came from. */
  readonly from: "draft" | "version" | "none";
  /** The version number when it came from one. */
  readonly version: number | null;
  /** The draft slot's etag at the read — the `If-Match` a proposal is written with. */
  readonly etag: string;
}

@Injectable()
export class WorkflowsService {
  /**
   * @param workflows - The lifecycle's statements, all org-scoped or resolved through one.
   * @param stats - P.4's derivation. The rail's shape is its, and this service does not define
   *   a second one — `workflows.module.ts` says why.
   * @param gate - The two validators publishing is behind.
   * @param database - For the two operations that are only correct as a unit of work.
   */
  constructor(
    private readonly workflows: WorkflowsRepository,
    private readonly stats: WorkflowStatsService,
    private readonly gate: WorkflowPublishGate,
    private readonly database: DatabaseService,
  ) {}

  /**
   * Every workflow on this workspace's rail, with P.4's captions and usage shares.
   *
   * @param organizationId - The workspace, from the tenant context.
   * @param now - The request instant, from which the 30-day usage window is measured. Passed
   *   through rather than read twice, so every number in one answer is measured from one
   *   instant.
   * @returns The rail. Archived workflows are absent by P.4's own statement, which is what
   *   `archived` means.
   */
  async list(organizationId: string, now: Date = new Date()): Promise<WorkflowRail> {
    return { workflows: await this.stats.forWorkspace(organizationId, now) };
  }

  /**
   * Create a workflow, and the draft its canvas opens on.
   *
   * @param organizationId - The workspace, from the tenant context.
   * @param body - The title, the slug if the caller chose one, and the template stub if it
   *   created from one.
   * @returns The workflow with its draft, and no version — **+ New workflow** publishes
   *   nothing, which is the state `current_version: null` describes.
   * @throws {InvalidRequestError} `workflow_slug_required` when no slug was sent and the title
   *   yields none.
   * @throws {ConflictError} `workflow_slug_taken` when the slug already names a workflow here.
   */
  async create(organizationId: string, body: CreateWorkflowBody): Promise<WorkflowDetail> {
    const slug = body.slug ?? slugify(body.name);

    if (slug === undefined) throw slugRequired(body.name);

    try {
      const { workflow, draft } = await this.workflows.create(organizationId, {
        slug,
        name: body.name,
        // The canvas opens on the empty DSL document when the request named none, so a draft
        // built on it by operations alone carries `dsl_version` (#1744).
        definition: body.definition ?? emptyWorkflowDocument(),
      });

      return workflowDetail(workflow, draft, undefined);
    } catch (error) {
      // The unique index is the thing that is actually true. A `select` first would leave a
      // window two creates could both pass through, and the loser would get a `500` carrying
      // PostgreSQL's own text — `constraints.ts` makes the same argument at length.
      if (violates(error, WORKFLOW_CONSTRAINTS.slugUnique)) throw slugTaken(slug);

      throw error;
    }
  }

  /**
   * Instantiate a template: create a workflow from its definition and publish it as v1, with the
   * template's slug and version recorded as provenance (BB.3,
   * [#386](https://github.com/NobuData/ouroboros/issues/386), decision **O4**).
   *
   * ```
   * gate: zod, registry, engine ─┬─ findings ─▶ 422, and nothing is opened
   *                              └─ green ───▶ transaction:
   *                                            insert workflow {template: slug@vN} + draft
   *                                            publish v1 · point current_version at it
   * ```
   *
   * **The same gate as every publish, and no other door.** The definition goes through
   * {@link WorkflowPublishGate.check} exactly as {@link publish} sends a draft, so a template
   * that would fail validation fails here, loudly; and because the gate runs before the
   * transaction opens, a refusal leaves no workflow behind — not even an unpublished one.
   *
   * **A slug collision takes the suffix flow.** The template's slug is offered first, then
   * `slug-2`, `slug-3`, … (`nextFreeSlug`), and a suffixed workflow's title carries the same
   * ordinal — `Quick fixes (2)` — so the rail can tell them apart. A create that loses the slug
   * to a concurrent one re-picks rather than failing. A template marked `exactSlug` takes its
   * slug or nothing: a taken slug is `workflow_slug_taken`.
   *
   * @param organizationId - The workspace, from the tenant context.
   * @param template - The template version to copy.
   * @param publishedBy - Who asked — `"user"."id"`, for `workflow_versions.published_by`.
   * @param now - The publish instant.
   * @returns The workflow and its v1.
   * @throws {InvalidRequestError} `workflow_definition_invalid` with the gate's findings — and
   *   nothing written.
   * @throws {UpstreamError} `engine_unavailable` when the engine could not answer.
   * @throws {ConflictError} `workflow_slug_taken` when every suffix is taken, the slug was
   *   lost to concurrent creates on every attempt, or an `exactSlug` template's slug is taken.
   */
  async createFromTemplate(
    organizationId: string,
    template: TemplateSource,
    publishedBy: string,
    now: Date = new Date(),
  ): Promise<InstantiatedWorkflow> {
    const verdict = await this.gate.check(organizationId, template.definition);

    if (verdict.findings.length > 0) throw definitionInvalid(verdict.findings);

    const taken = new Set(await this.workflows.slugFamily(organizationId, template.slug));

    for (let attempt = 0; attempt < SLUG_RACE_ATTEMPTS; attempt += 1) {
      const free =
        template.exactSlug === true
          ? taken.has(template.slug)
            ? undefined
            : { slug: template.slug, ordinal: 1 }
          : nextFreeSlug(template.slug, taken);

      if (free === undefined) break;

      try {
        return await this.database.transaction(async (trx) => {
          const { workflow } = await this.workflows.create(
            organizationId,
            {
              slug: free.slug,
              name: free.ordinal === 1 ? template.name : `${template.name} (${free.ordinal})`,
              definition: template.definition,
              template: { slug: template.slug, version: template.version },
            },
            trx,
          );
          const version = await this.workflows.publish(
            workflow.id,
            {
              definition: template.definition,
              changeNote: `Instantiated from ${template.slug}@v${template.version}.`,
              publishedBy,
              publishedAt: now,
            },
            trx,
          );

          return {
            workflow: workflowSummary({ ...workflow, current_version: version.version }),
            version: workflowVersion(version),
          };
        });
      } catch (error) {
        if (!violates(error, WORKFLOW_CONSTRAINTS.slugUnique)) throw error;

        taken.add(free.slug);
      }
    }

    throw slugTaken(template.slug);
  }

  /**
   * One workflow, its draft slot, and one of its versions.
   *
   * @param organizationId - The workspace, from the tenant context.
   * @param id - The workflow.
   * @param version - A historical version to read instead of the one in force. Omitted, the
   *   detail carries `workflows.current_version` — the `v14` chip — or `null` for a workflow
   *   that has only ever had a draft.
   * @returns The detail. The draft slot is carried whichever version was asked for, so the
   *   studio has one shape to read and a person browsing history still knows there is
   *   unpublished work.
   * @throws {NotFoundError} `workflow_not_found` — absent, or another workspace's,
   *   indistinguishably. `workflow_version_not_found` when `?version=` names no version of a
   *   workflow this caller *can* see, which discloses nothing they were not already shown.
   */
  async read(organizationId: string, id: string, version?: number): Promise<WorkflowDetail> {
    const workflow = await this.require(organizationId, id);

    const [draft, row] = await Promise.all([
      this.workflows.draftOf(workflow.id),
      this.versionToShow(workflow.id, version ?? workflow.current_version),
    ]);

    if (version !== undefined && row === undefined) throw versionNotFound(id, version);

    return workflowDetail(workflow, draft, row);
  }

  /**
   * Rename a workflow, pause it, or archive it.
   *
   * @param organizationId - The workspace, from the tenant context.
   * @param id - The workflow.
   * @param body - What to change. A body with neither field changes nothing and answers with
   *   the workflow as it stands — see `workflows.dto.ts` on why that is not an error.
   * @returns The workflow after the change. `status: "paused"` is what flips the rail to the
   *   mockup's err-dot state, and the caption P.4 composes follows from the same column with no
   *   second write.
   * @throws {NotFoundError} `workflow_not_found`.
   */
  async update(
    organizationId: string,
    id: string,
    body: UpdateWorkflowBody,
  ): Promise<WorkflowSummary> {
    if (body.name === undefined && body.status === undefined) {
      return workflowSummary(await this.require(organizationId, id));
    }

    const row = await this.workflows.rename(organizationId, id, body);

    if (row === undefined) throw workflowNotFound(id);

    return workflowSummary(row);
  }

  /**
   * Save the draft from the canvas, if it is still the draft the writer read.
   *
   * @param organizationId - The workspace, from the tenant context.
   * @param id - The workflow.
   * @param ifMatch - The `If-Match` header, verbatim. `undefined` when the request carried
   *   none, which is refused rather than tolerated.
   * @param body - The whole document, as the canvas holds it.
   * @param actorUserId - The person saving, recorded on the batch the save becomes (#1751).
   * @returns The draft slot after the write, carrying the etag for the next save.
   * @throws {NotFoundError} `workflow_not_found`.
   * @throws {BadRequestError} `workflow_draft_etag_required` when there is no `If-Match`.
   * @throws {InvalidRequestError} `workflow_draft_inexpressible`; see {@link writeGuarded}.
   * @throws {ConflictError} `workflow_draft_conflict` when the draft moved; see
   *   {@link writeGuarded}.
   */
  async saveDraft(
    organizationId: string,
    id: string,
    ifMatch: string | undefined,
    body: SaveDraftBody,
    actorUserId: string | null = null,
  ): Promise<WorkflowDraft> {
    const workflow = await this.require(organizationId, id);

    if (ifMatch === undefined) throw draftEtagRequired();

    return workflowDraft(
      await this.writeGuarded(workflow, ifMatch, body.definition, "visual", actorUserId),
    );
  }

  /**
   * Write a workflow's draft, if it is still the draft the writer read — the one guard both
   * editors save through (decision **C3**: one draft, two editors; U.3,
   * [#167](https://github.com/NobuData/ouroboros/issues/167)).
   *
   * The whole of P.3's concurrency criterion lives in these lines, and the order is the argument
   * for them: the transaction opens, the draft is read **`for update`**, the etag is compared
   * against what that locked read found, and only then is anything written. A second save
   * arriving mid-flight — another tab, or the other editor — blocks on the lock, re-reads the row
   * the first one committed, and finds an etag its `If-Match` does not admit, so it is told rather
   * than winning. The row records which editor wrote it, and that is what the loser's `409` names.
   *
   * **The write is a batch of draft operations** (#1751). The saved document is diffed against
   * the stored draft — or, for a first save, against the base `apply_draft_batch()` starts from —
   * into the typed operations the copilot also proposes (`draft.diff.ts`), and applied as one
   * `canvas` or `code` batch. So a studio edit moves the draft's revision and its per-actor
   * counts, a stage a person added or changed reads `human`, and the log still replays to the
   * draft. A save that changes nothing records nothing and writes nothing.
   *
   * A first save has no draft row to lock, so the workflow row is locked and the slot read
   * again before the batch: a draft another request created meanwhile is the conflict the
   * one-draft index used to raise. (The lock order — draft, then workflow — is the copilot's.)
   *
   * @param workflow - The workflow, as an org-scoped read returned it. A row rather than an id on
   *   purpose: `workflow_versions` has no `organization_id`, so resolving the workflow through the
   *   tenant *is* this write's tenancy check, and a caller cannot hold a row without having made
   *   that read.
   * @param ifMatch - The `If-Match` header, verbatim. A missing one is the caller's to refuse
   *   first, as `workflow_draft_etag_required`, because it is a different mistake from a stale one.
   * @param definition - The whole document to store.
   * @param editedIn - Which editor is writing: `visual` is recorded as the `canvas` actor, `code`
   *   as `code`.
   * @param actorUserId - The person saving, or `null` when no person is (a Build Analyzer
   *   proposal).
   * @param changeNote - A proposed change note to set on the draft (#514); `undefined` leaves the
   *   draft's note as it is.
   * @returns The draft row after the write.
   * @throws {InvalidRequestError} `workflow_draft_inexpressible` when the document holds a change
   *   the operations cannot record; nothing is written.
   * @throws {ConflictError} `workflow_draft_conflict` when the draft moved — including when
   *   another request created one between this one's read and its write.
   */
  async writeGuarded(
    workflow: Workflow,
    ifMatch: string,
    definition: unknown,
    editedIn: DraftEditor,
    actorUserId: string | null,
    changeNote?: string,
  ): Promise<WorkflowVersion> {
    return this.database.transaction(async (trx) => {
      const existing = await this.workflows.draftOf(workflow.id, trx, true);

      if (!ifMatchAdmits(ifMatch, draftEtag(existing))) {
        throw draftConflict(ifMatch, conflictingDraft(existing));
      }

      if (existing === undefined) {
        await this.workflows.lock(workflow.organization_id, workflow.id, trx);
        const raced = await this.workflows.draftOf(workflow.id, trx, true);

        if (raced !== undefined) throw draftConflict(ifMatch, conflictingDraft(raced));
      }

      const base = existing?.definition ?? (await this.workflows.draftBase(workflow.id, trx));
      const diff = diffDraft(base, definition);

      if (!diff.ok) throw draftInexpressible(diff.problems);

      if (diff.operations.length === 0) {
        // Nothing to record. A first save still opens the slot, on the base it would have
        // changed — which replays to itself at revision 0.
        if (existing === undefined) {
          return this.insertFirstDraft(workflow.id, base, editedIn, trx, changeNote);
        }
        if (changeNote === undefined) return existing;
      } else {
        await this.workflows.applyBatch(
          workflow.organization_id,
          workflow.id,
          DRAFT_ACTORS[editedIn],
          actorUserId,
          diff.operations,
          trx,
        );
      }

      const written = await this.workflows.draftOf(workflow.id, trx);

      // The batch writes the draft under the locks held here, so it is there to read; the check
      // keeps a silently missing row from answering `200` with nothing.
      if (written === undefined) throw draftConflict(ifMatch, conflictingDraft(existing));

      if (changeNote === undefined) return written;

      await this.workflows.setChangeNote(written.id, changeNote, trx);

      return (await this.workflows.draftOf(workflow.id, trx)) ?? written;
    });
  }

  /**
   * The document a proposed change is built on (#514): the draft when there is one, else the
   * version in force — the one the studio would open — and the etag a proposal must be checked
   * against, so a proposal never overwrites a draft somebody saved after it was read.
   *
   * Read-only: the Build Analyzer's preview calls it, and a preview has no side effects.
   *
   * @param organizationId - The workspace.
   * @param slug - The workflow's slug — `standard-fix`.
   * @returns The workflow, the base document (`null` for a workflow with neither), where it came
   *   from, and the draft slot's etag.
   * @throws {NotFoundError} `workflow_not_found` naming the slug.
   */
  async draftBase(organizationId: string, slug: string): Promise<DraftBase> {
    const workflow = await this.workflows.findBySlug(organizationId, slug);

    if (workflow === undefined) throw workflowSlugNotFound(slug);

    const draft = await this.workflows.draftOf(workflow.id);
    const etag = draftEtag(draft);

    if (draft !== undefined) {
      return { workflow, definition: draft.definition, from: "draft", version: null, etag };
    }

    const current = await this.versionToShow(workflow.id, workflow.current_version);

    return current === undefined
      ? { workflow, definition: null, from: "none", version: null, etag }
      : {
          workflow,
          definition: current.definition,
          from: "version",
          version: current.version,
          etag,
        };
  }

  /**
   * Write a proposed draft — a whole document and the change note that says why (#514, decision
   * A4: the Build Analyzer proposes, a person publishes). **It never publishes.**
   *
   * The document is held to P.2's grammar before anything is written — unlike a person's save,
   * which may be half-finished, a proposal that does not parse would be a draft nobody can open
   * — and is then written through {@link writeGuarded} with the etag its base was read at. It is
   * recorded as a `canvas` batch with no person behind it (#1751): the analyzer edits the draft
   * the way the canvas does, and a person still decides whether to publish.
   *
   * @param organizationId - The workspace.
   * @param workflowId - The workflow, from {@link draftBase}.
   * @param ifMatch - The draft slot's etag when the base was read.
   * @param definition - The whole proposed document.
   * @param changeNote - The proposal's note, at most 500 characters (V029).
   * @returns The draft slot after the write.
   * @throws {NotFoundError} `workflow_not_found`.
   * @throws {InvalidRequestError} `workflow_definition_invalid` when the document does not parse.
   * @throws {ConflictError} `workflow_draft_conflict` when the draft moved since the base was read.
   */
  async proposeDraft(
    organizationId: string,
    workflowId: string,
    ifMatch: string,
    definition: unknown,
    changeNote: string,
  ): Promise<WorkflowDraft> {
    const workflow = await this.require(organizationId, workflowId);
    const verdict = validateWorkflowDocument(definition);

    if (!verdict.valid) {
      throw definitionInvalid(
        verdict.errors.map((error) => ({
          source: "dsl" as const,
          code: error.code,
          message: error.message,
          path: error.path,
        })),
      );
    }

    return workflowDraft(
      await this.writeGuarded(workflow, ifMatch, definition, "visual", null, changeNote),
    );
  }

  /**
   * Publish the draft as the next immutable version.
   *
   * ```
   * read the draft ─▶ gate: zod, then the engine ─┬─ findings ─▶ 422, and nothing is opened
   *                                               └─ green ───▶ transaction:
   *                                                             lock the workflow
   *                                                             the draft is still the one validated?
   *                                                             insert v+1 · point current_version at it
   * ```
   *
   * **The gate runs outside the transaction, deliberately.** It makes a network call with a
   * five-second deadline, and holding a pooled connection across that would put the engine's
   * latency into this service's connection budget. What replaces the transaction's protection
   * is the re-check inside it: the draft's etag is compared against the one the validated
   * document came from, so the document that becomes immutable is the document that passed.
   *
   * @param organizationId - The workspace, from the tenant context.
   * @param id - The workflow.
   * @param body - The change note, when the publisher wrote one.
   * @param publishedBy - Who pressed Publish — `"user"."id"`, from the session.
   * @param now - The publish instant. Passed in so one request has one clock.
   * @returns The version as it was stored. `workflows.current_version` now names it, and the
   *   workflow's active copilot session — if it had one — is `promoted` (CE.1, #565).
   * @throws {NotFoundError} `workflow_not_found`.
   * @throws {ConflictError} `workflow_draft_absent` when there is nothing to publish, and
   *   `workflow_draft_conflict` when the draft changed while the gate was running.
   * @throws {InvalidRequestError} `workflow_definition_invalid` with node-anchored findings —
   *   and nothing written, because nothing had been opened.
   * @throws {UpstreamError} `engine_unavailable` when the engine publishes the validate route
   *   and could not answer.
   */
  async publish(
    organizationId: string,
    id: string,
    body: PublishWorkflowBody,
    publishedBy: string,
    now: Date = new Date(),
  ): Promise<WorkflowVersionResource> {
    const workflow = await this.require(organizationId, id);
    const draft = await this.workflows.draftOf(workflow.id);

    if (draft === undefined) throw draftAbsent(id);

    const validated = draftEtag(draft);
    const verdict = await this.gate.check(organizationId, draft.definition);

    if (verdict.findings.length > 0) throw definitionInvalid(verdict.findings);

    return this.database.transaction(async (trx) => {
      // Locked for the numbering, not for the tenancy — `require` above already answered that.
      // Re-resolving under the lock is what makes "this workflow was deleted while the engine
      // was thinking" a 404 rather than a foreign-key failure.
      const locked = await this.workflows.lock(organizationId, id, trx);

      if (locked === undefined) throw workflowNotFound(id);

      const current = await this.workflows.draftOf(workflow.id, trx, true);

      if (current === undefined) throw draftAbsent(id);

      // The document that passed the gate is the document that becomes immutable. A draft that
      // moved while the engine was being asked is a `409`, not a version of something nobody
      // validated.
      if (draftEtag(current) !== validated) {
        throw draftConflict(validated, conflictingDraft(current));
      }

      try {
        const version = await this.workflows.publish(
          workflow.id,
          {
            definition: current.definition,
            // The publisher's own note replaces a proposed one; with none, the proposal the
            // draft carries (#514 — the Build Analyzer's citation) is what the version keeps.
            changeNote: body.changeNote ?? current.change_note ?? null,
            publishedBy,
            publishedAt: now,
          },
          trx,
        );

        // Publishing is promoting (CE.1, #565): the conversation that produced this draft, if
        // one is still open, closes as `promoted` with the version it became — in this
        // transaction, so there is never a published draft with a live conversation about it,
        // nor a promoted conversation whose publish rolled back.
        await this.workflows.promoteCopilotSession(organizationId, workflow.id, trx);

        return workflowVersion(version);
      } catch (error) {
        // Both rules refuse the same race from different sides — the trigger checks the number
        // is next, the unique key checks nobody else took it — and both mean *somebody
        // published while you were publishing*. V029 is explicit that this is a retry the
        // writer must see rather than one this service should make on their behalf: their
        // definition may no longer be the one they meant to publish on top of.
        if (
          violates(error, WORKFLOW_CONSTRAINTS.versionUnique) ||
          violates(error, WORKFLOW_CONSTRAINTS.versionDense)
        ) {
          throw publishConflict(id);
        }

        throw error;
      }
    });
  }

  /**
   * One page of a workflow's version history, newest first.
   *
   * @param organizationId - The workspace, from the tenant context.
   * @param id - The workflow.
   * @param query - `limit` and `offset`.
   * @returns The page, without the documents — see `workflows.resources.ts` on why a history
   *   does not carry them. `isCurrent` marks the version in force, which is not necessarily the
   *   newest.
   * @throws {NotFoundError} `workflow_not_found`.
   */
  async versions(
    organizationId: string,
    id: string,
    query: PageQuery,
  ): Promise<Page<WorkflowVersionSummary>> {
    const workflow = await this.require(organizationId, id);
    const window = windowOf(query);

    const [rows, total] = await Promise.all([
      this.workflows.versions(workflow.id, window),
      this.workflows.countVersions(workflow.id),
    ]);

    return pageOf(
      rows.map((row) => workflowVersionSummary(row, workflow.current_version)),
      total,
      window,
    );
  }

  /**
   * The workflow, or the `404` that covers both ways it can be missing.
   *
   * @param organizationId - The workspace, from the tenant context.
   * @param id - The workflow.
   * @returns The row.
   * @throws {NotFoundError} `workflow_not_found`.
   */
  private async require(organizationId: string, id: string) {
    const workflow = await this.workflows.find(organizationId, id);

    if (workflow === undefined) throw workflowNotFound(id);

    return workflow;
  }

  /**
   * The version a detail should carry, if there is one.
   *
   * @param workflowId - A workflow already resolved through {@link require}.
   * @param version - The number asked for, or `workflows.current_version`, or `null` for a
   *   workflow that has published nothing.
   * @returns The row, or `undefined`. The caller decides whether `undefined` is a `404` — it is
   *   when the number came from the request, and it is the ordinary unpublished state when it
   *   came from the pointer.
   */
  private async versionToShow(workflowId: string, version: number | null) {
    return version === null ? undefined : this.workflows.versionAt(workflowId, version);
  }

  /**
   * Write the first draft a workflow has had, turning the index's refusal into a conflict.
   *
   * @param workflowId - A workflow already resolved through {@link require}.
   * @param definition - The document to store.
   * @param editedIn - Which editor is writing it.
   * @param trx - The transaction the caller's guard was checked in.
   * @param changeNote - A proposed change note (#514), when the writer brings one.
   * @returns The draft as it was stored.
   * @throws {ConflictError} `workflow_draft_conflict` when another request created the draft
   *   first. `workflow_versions_one_draft_idx` is where the two meet — V029: *"where two
   *   concurrent start-editing requests collide instead of producing two drafts nobody can
   *   choose between"* — and both writers are told the same thing: reload, then save again.
   */
  private async insertFirstDraft(
    workflowId: string,
    definition: unknown,
    editedIn: DraftEditor,
    trx: Transaction<Database>,
    changeNote?: string,
  ) {
    try {
      return await this.workflows.insertDraft(
        workflowId,
        definition,
        editedIn,
        trx,
        changeNote ?? null,
      );
    } catch (error) {
      if (violates(error, WORKFLOW_CONSTRAINTS.oneDraft)) {
        throw draftConflict(draftEtag(undefined));
      }

      throw error;
    }
  }
}
