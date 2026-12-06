/**
 * Every decision the workflow studio's frame makes, as functions with inputs and outputs
 * (S.1, [#147](https://github.com/NobuData/ouroboros/issues/147)).
 *
 * Mockup 04's frame is a head, a segmented control, three actions and a rail. Most of what
 * those draw is a judgement rather than markup — what the subline says, which tab leads
 * somewhere, why an action cannot act, which rail entry is lit and which carries the err-dot
 * — and each judgement lives here so its acceptance criterion is a unit test on a small value
 * rather than an assertion about rendered text.
 *
 * **Framework-free and pure**, the way `app/models/view.ts` is: nothing here imports React,
 * `next/*` or the server-only client. The read is `app/workflows/data.ts`'s and the drawing is
 * the screen's. The two imports beyond the contract's types are `app/format.ts` (the one
 * clock-to-words rule) and `app/paths.ts`, which is value-only for exactly this reason: the
 * tab set and the rail name routes, and a route typed out here as a string would be a second
 * spelling of one.
 *
 * ### The one sentence this module composes, and the ones it does not
 *
 * The rail's captions and the head's usage figure arrive **composed** — `6 stages ·
 * draft PR`, `used by 61% of runs`, `no runs yet` — and are printed as they arrive
 * (`app/api/workflows.ts` says why). What the contract serves as *structure* is the trigger:
 * `{event: "ticket_queued", conditions: {effort_lte: "m"}}`. The ticket asks for it **in
 * words**, and the honesty rule behind that is worth stating: a stored sentence would be wrong
 * the moment somebody edited the predicate, so the sentence is derived from the definition on
 * every render and there is no field anywhere that holds it.
 */

import type { Reading } from "@/app/api/reading";
import type { RoutingAlias, RoutingTaskKind } from "@/app/api/routing";
import type {
  WorkflowDefinition,
  WorkflowDetail,
  WorkflowRailEntry,
  WorkflowStageCatalog,
} from "@/app/api/workflows";
import { relativeAgo } from "@/app/format";
import { WORKFLOWS_PATH, workflowCodePath, workflowCopilotPath, workflowPath } from "@/app/paths";

import { DRAFT_EDITS, draftDiverges } from "./autosave";
import type { PoolChoice } from "./pools";

/* ------------------------------------------------------------------ what the page reads */

/**
 * Everything the studio was able to read, and why it could not read the rest.
 *
 * It lives in this pure module rather than beside the calls that produce it
 * (`app/workflows/data.ts`, which is server-only) for the reason `ModelsReadings` does: the
 * screen and its tests can then name the shape without pulling `server-only`, `next/headers`
 * and a configured environment in behind it.
 */
export interface StudioReadings {
  /**
   * The rail — every workflow of the workspace with its captions — or why it could not be
   * read. A workspace with no workflows reads successfully and answers an empty array, which is
   * the studio's empty state and a different fact from a rail nobody could read.
   */
  readonly rail: Reading<readonly WorkflowRailEntry[]>;
  /**
   * The slug the URL named, or `null` for the section's landing (`/workflows`), which opens
   * on the rail's first entry. Kept so the page can say *which* workflow it was asked for and
   * could not find.
   */
  readonly requested: string | null;
  /**
   * The workflow the studio is open on: its rail entry, and the full read behind it — or why
   * that second read failed. `null` when nothing was selected: the rail was empty, the rail
   * could not be read, or the URL named a slug the rail does not hold.
   *
   * Two readings rather than one because they are two requests and degrade separately: a
   * workflow whose definition could not be read still has its rail entry, and the head still
   * prints the entry's name, version and usage from it.
   */
  readonly selected: SelectedWorkflow | null;
  /**
   * What the inspector (S.4, [#150](https://github.com/NobuData/ouroboros/issues/150)) reads
   * besides the workflow — or `null` when there is no workflow to inspect (nothing selected, or
   * its read failed), in which case none of these calls is made.
   */
  readonly inspector: InspectorReadings | null;
  /**
   * When the page was read, ISO 8601. Every *Last edited 2h ago* is measured from this one
   * instant rather than from each render's clock, so a server render and its hydration agree.
   */
  readonly now: string;
}

/**
 * The inspector's four reads, each degrading only the part of the panel that needs it.
 *
 * - **catalog** — the node types' config schemas and the skill / task-route suggestions. Without
 *   it the panel still shows the stage's header and says why it has no form.
 * - **routes** — the routing matrix's task kinds, for the model an inherited route resolves to
 *   (the mockup's `claude-fable-5` pill) and nothing else.
 * - **aliases** — the model registry's names, for **Pin model** and the unknown-alias warning.
 * - **pools** — the workspace's runner pools with their online counts, for a build or test stage's
 *   **Runner pool** picker (FE.2, [#1835](https://github.com/NobuData/ouroboros/issues/1835)). Without
 *   it the field falls back to free text and checks nothing.
 */
export interface InspectorReadings {
  readonly catalog: Reading<WorkflowStageCatalog>;
  readonly routes: Reading<readonly RoutingTaskKind[]>;
  readonly aliases: Reading<readonly RoutingAlias[]>;
  readonly pools: Reading<readonly PoolChoice[]>;
}

/** The workflow the studio is open on. */
export interface SelectedWorkflow {
  /** Its row on the rail, with the composed captions. */
  readonly entry: WorkflowRailEntry;
  /** The entity, its draft slot and the version in force — or why they could not be read. */
  readonly detail: Reading<WorkflowDetail>;
}

/* ------------------------------------------------------------------ the page head */

/** The eyebrow — the section's name, as the mockup writes it. */
export const STUDIO_EYEBROW = "Workflow Studio";

/** The separator the composed subline's facts are joined with — the mockup's spaced middle dot. */
export const SEPARATOR = " · ";

/**
 * The five efforts, smallest first — the vocabulary `conditions.effort_lte` is drawn from
 * (`docs/WORKFLOW_DSL.md` § 3).
 */
export const EFFORTS = ["xs", "s", "m", "l", "xl"] as const;

/** One of the five. */
export type Effort = (typeof EFFORTS)[number];

/** The one trigger event the DSL defines today. */
export const TICKET_QUEUED = "ticket_queued";

/**
 * What the subline says for a definition with no trigger to describe — a blank draft, a
 * `{}` canvas, a document nobody has written yet.
 *
 * A sentence rather than an em-dash, because the subline is prose and a dash in the middle of
 * it reads as a typo; and an honest one, because *Runs when …* would be a claim about a
 * predicate that does not exist.
 */
export const NO_TRIGGER = "Runs on nothing yet — the definition names no trigger.";

/**
 * What the subline says for a workflow whose trigger declares the `pull_request` subject (FQ.1,
 * [#2114](https://github.com/NobuData/ouroboros/issues/2114)): it is started on an existing pull
 * request — *Run workflow* on the pull request's page — rather than claimed by a queued issue.
 */
export const RUNS_ON_PULL_REQUEST = "Runs when it is started on a pull request.";

/** The subject of a trigger with an empty `conditions`, which fires on every queued issue. */
export const ANY_ISSUE = "any issue";

/**
 * How each tracker is named in prose — `ticket_sources.kind`'s vocabulary (V030), spelled
 * the way its owner spells it. A source this table does not know is printed as its kind.
 */
const SOURCE_NAMES: Readonly<Record<string, string>> = {
  github: "GitHub",
  gitlab: "GitLab",
  jira: "Jira",
  linear: "Linear",
};

/** A trigger's predicate, read out of a definition as facts rather than as a document. */
export interface TriggerFacts {
  /** The event, as the document spells it. */
  readonly event: string;
  /** Whether the trigger's `subject` is `pull_request` (#2114) — an issue otherwise. */
  readonly onPullRequest: boolean;
  /** The `effort_lte` condition, or `null` when there is none — or when it names no effort. */
  readonly effortLte: Effort | null;
  /** The `labels` condition — every label the ticket must carry. Empty when there is none. */
  readonly labels: readonly string[];
  /** The `source` condition, or `null` when there is none. */
  readonly source: string | null;
}

/**
 * Whether a value is a plain object — the only thing true of every document on this API.
 *
 * @param value Anything.
 * @returns `true` for a non-null object that is not an array.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Whether a value is one of the five efforts.
 *
 * @param value Anything.
 * @returns `true` for `xs` … `xl`, exactly as the DSL spells them.
 */
function isEffort(value: unknown): value is Effort {
  return typeof value === "string" && (EFFORTS as readonly string[]).includes(value);
}

/**
 * Read a definition's trigger as facts.
 *
 * **Defensive on purpose.** A definition is typed as a JSON object and nothing more, because
 * a draft is stored unvalidated (`app/api/workflows.ts`): `{}` is the blank canvas, and a
 * half-built document may carry a trigger with no conditions, conditions with no trigger, or a
 * label list holding something that is not a string. Each of those is read as *absent* rather
 * than thrown on — the head of a workflow somebody is still building has to render.
 *
 * @param definition The document, or `null` when the workflow has none.
 * @returns The facts, or `null` when the document names no trigger event at all.
 */
export function readTrigger(definition: WorkflowDefinition | null): TriggerFacts | null {
  const trigger = definition?.trigger;
  if (!isRecord(trigger) || typeof trigger.event !== "string") return null;

  const conditions = isRecord(trigger.conditions) ? trigger.conditions : {};
  const labels = Array.isArray(conditions.labels)
    ? conditions.labels.filter((label): label is string => typeof label === "string")
    : [];

  return {
    event: trigger.event,
    // An issue unless the document says otherwise — every document before FQ.1 (#2114).
    onPullRequest: trigger.subject === "pull_request",
    effortLte: isEffort(conditions.effort_lte) ? conditions.effort_lte : null,
    labels,
    source: typeof conditions.source === "string" ? conditions.source : null,
  };
}

/**
 * A list in prose — `docs`, `dependencies and tech-debt`, `a, b and c`.
 *
 * @param items The words, in the order the document holds them.
 * @returns The list, joined the way a sentence joins one.
 */
export function naturalList(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * The subject of the trigger sentence — *a sized issue with effort ≤ M*, *an issue labelled
 * docs*, *any issue*.
 *
 * Three clauses, each present exactly when its condition is: the effort makes the issue a
 * *sized* one, because an unsized ticket satisfies no effort condition
 * (`ouroboros-rest/src/modules/workflows/trigger.evaluation.ts`); the labels are the ones the
 * ticket must carry, **all** of them, which is what *labelled a and b* means; the source is
 * the tracker it came from. A trigger with none of the three is the catch-all, and says so.
 *
 * @param facts The predicate.
 * @returns The subject, without its verb.
 */
export function triggerSubject(facts: TriggerFacts): string {
  const { effortLte, labels, source } = facts;

  if (effortLte === null && labels.length === 0 && source === null) return ANY_ISSUE;

  const subject =
    effortLte === null ? "an issue" : `a sized issue with effort ≤ ${effortLte.toUpperCase()}`;
  const labelled = labels.length === 0 ? "" : ` labelled ${naturalList(labels)}`;
  const from = source === null ? "" : ` from ${SOURCE_NAMES[source] ?? source}`;

  return `${subject}${labelled}${from}`;
}

/**
 * The trigger predicate, in words — the mockup's *Runs when a sized issue with effort ≤ M is
 * queued.*
 *
 * Composed from the definition on every read and stored nowhere, which is the ticket's own
 * criterion: *the trigger sentence is composed from the definition rather than stored*.
 *
 * @param definition The document the sentence describes, or `null` for a workflow with none.
 * @returns The sentence, with its full stop. {@link NO_TRIGGER} for a document that names no
 *   event; a document naming an event this build does not know is described by that event's
 *   name rather than guessed at.
 */
export function triggerSentence(definition: WorkflowDefinition | null): string {
  const facts = readTrigger(definition);

  if (facts === null) return NO_TRIGGER;
  if (facts.event !== TICKET_QUEUED) return `Runs on ${facts.event}.`;
  // A pull-request workflow claims no ticket (#2114): its conditions describe issues, and a
  // sentence about queued issues would be a claim about runs it never starts.
  if (facts.onPullRequest) return RUNS_ON_PULL_REQUEST;

  return `Runs when ${triggerSubject(facts)} is queued.`;
}

/**
 * Which document the head describes: the version in force, or — for a workflow that has
 * published nothing — the draft the canvas opens on.
 *
 * The version first, because the subline sits beside `v14` and *runs when* is a claim about
 * what runs; a draft's trigger is what *will* run once it is published, and is described only
 * when there is nothing in force to describe instead.
 *
 * @param detail The workflow.
 * @returns The document, or `null` when the workflow has neither a version nor a draft.
 */
export function describedDefinition(detail: WorkflowDetail): WorkflowDefinition | null {
  return detail.version?.definition ?? detail.draft.definition;
}

/** A document with nothing in it — the blank canvas, and what the create endpoint stores. */
export const BLANK_DEFINITION: WorkflowDefinition = {};

/**
 * Which document the canvas opens on: the draft when one is open, else the version in force,
 * else a blank document.
 *
 * The reverse of {@link describedDefinition}'s order, and for the same reason: the head
 * describes what *runs*, and the canvas is where what runs next is *edited*. A workflow with a
 * draft open is mid-edit, and its canvas shows the edit; one with none shows the version in
 * force, which is what P.3's start-editing copies into a draft on the first change (S.6). A
 * workflow with neither — one **+ New workflow** just made, before the service has stored a
 * document for it — opens on nothing, which is the only honest picture of it.
 *
 * @param detail The workflow.
 * @returns The document.
 */
export function canvasDefinition(detail: WorkflowDetail): WorkflowDefinition {
  return detail.draft.definition ?? detail.version?.definition ?? BLANK_DEFINITION;
}

/** What the subline says of a workflow with no draft open. */
export const NO_DRAFT = "No open draft";

/** What the version segment reads for a workflow that has published nothing — P.4's own word. */
export const NOT_PUBLISHED = "not published";

/**
 * The mockup's *Last edited 2h ago*, from the draft's stamp.
 *
 * The draft's rather than the entity's, deliberately: `WorkflowSummary.updatedAt` moves on a
 * rename, a pause or a publish, and `WorkflowDraft.updatedAt` is what the contract names as
 * *the mockup's Last edited*. A workflow with no draft has not been edited since it was
 * published, and says so rather than borrowing a stamp that means something else.
 *
 * @param updatedAt The draft's stamp, ISO 8601, or `null` when there is no draft.
 * @param now The instant the page was read.
 * @returns *Last edited 2h ago*, or {@link NO_DRAFT}.
 */
export function lastEdited(updatedAt: string | null, now: Date): string {
  return updatedAt === null ? NO_DRAFT : `Last edited ${relativeAgo(updatedAt, now)}`;
}

/**
 * The version in force, as the head's chip spells it.
 *
 * @param version `currentVersion`, or `null` for a workflow that has published nothing.
 * @returns `v14`, or {@link NOT_PUBLISHED}.
 */
export function versionWord(version: number | null): string {
  return version === null ? NOT_PUBLISHED : `v${version}`;
}

/** What the subline is composed from — read off a workflow on the server, off the session in the browser. */
export interface SublineFacts {
  /** The document the trigger sentence describes: the version in force, else the draft. */
  readonly definition: WorkflowDefinition | null;
  /** The draft's *Last edited* stamp, or `null` when there is no draft. */
  readonly draftUpdatedAt: string | null;
  /** The version in force, or `null`. */
  readonly currentVersion: number | null;
  /** Whether the draft diverges from the version in force — the ticket's `v14 · draft edits`. */
  readonly draftEdits: boolean;
  /** P.4's usage caption, printed as it arrived. */
  readonly usageCaption: string;
}

/**
 * The subline, from its facts: the trigger in words, then *Last edited*, the version, `draft edits` when
 * the draft diverges from it (S.6, [#152](https://github.com/NobuData/ouroboros/issues/152)), and the
 * usage caption.
 *
 * @param facts What it is composed from.
 * @param now The instant *Last edited* is measured from.
 * @returns The subline.
 */
export function sublineOf(facts: SublineFacts, now: Date): string {
  const parts = [
    lastEdited(facts.draftUpdatedAt, now),
    versionWord(facts.currentVersion),
    ...(facts.draftEdits ? [DRAFT_EDITS] : []),
    facts.usageCaption,
  ];

  return `${triggerSentence(facts.definition)} ${parts.join(SEPARATOR)}.`;
}

/**
 * The subline, as the mockup composes it: the trigger in words, then the facts.
 *
 * *Runs when a sized issue with effort ≤ M is queued. Last edited 2h ago · v14 · used by 61%
 * of runs.* — the first sentence derived here, the usage caption served by P.4 and printed as
 * it arrived, and the ones between them read off the workflow itself.
 *
 * @param detail The workflow, for its definition, its draft's stamp and its version.
 * @param entry Its rail entry, for the usage caption.
 * @param now The instant the page was read.
 * @returns The subline.
 */
export function studioSubline(detail: WorkflowDetail, entry: WorkflowRailEntry, now: Date): string {
  return sublineOf(
    {
      definition: describedDefinition(detail),
      draftUpdatedAt: detail.draft.updatedAt,
      currentVersion: detail.currentVersion,
      draftEdits:
        detail.draft.definition !== null &&
        draftDiverges(detail.draft.definition, detail.version?.definition ?? null),
      usageCaption: entry.usageCaption,
    },
    now,
  );
}

/* ------------------------------------------------------------------ the actions */

/** The mockup's first ghost action. */
export const BROWSE_TEMPLATES_LABEL = "Browse templates";

/**
 * Why it cannot act yet.
 *
 * The ticket routes it to the onboarding placeholder until T.5 makes it real; there is no
 * such placeholder in this module (#49's routes were never pages, only *soon* rows), so the
 * honest rendering is the product's one way of switching a control off — a reason that names
 * what is missing (`docs/DESIGN_SYSTEM_APP_SHELL.md` § 3.5). The templates themselves exist as
 * data since #381; what is missing is the surface that browses them.
 */
export const BROWSE_TEMPLATES_SOON =
  "The template library arrives with #159 — the starter workflows are seeded (#381), and " +
  "this is where they will be browsed.";

/**
 * The mockup's second ghost action, without the mockup's `#485`: the issue a dry run walks is
 * chosen in the picker (S.6, #152), and the sheet's title names it once it is walked.
 */
export const DRY_RUN_LABEL = "Dry run";

/** Why **Dry run** cannot act on a page whose workflow could not be read. */
export const DRY_RUN_NEEDS_WORKFLOW =
  "A dry run walks a workflow's definition, and this page has none it could read.";

/**
 * The primary action's label — *Publish v15* beside a `v14` chip.
 *
 * The next number rather than the current one, which is what the button *does*: V029 holds
 * versions dense from 1, so the next version of a workflow at 14 is 15 and of one that has
 * published nothing is 1.
 *
 * @param currentVersion The version in force, or `null` for a workflow that has none.
 * @returns The label.
 */
export function publishLabel(currentVersion: number | null): string {
  return `Publish v${(currentVersion ?? 0) + 1}`;
}

/** Why **Publish** cannot act on a page whose workflow could not be read. */
export const PUBLISH_NEEDS_WORKFLOW =
  "Publishing freezes a workflow's draft, and this page has none it could read.";

/* ------------------------------------------------------------------ the segmented control */

/**
 * The studio's surfaces — the ids a page may claim as the tab it *is*.
 *
 * A type rather than a list, so the tab set below cannot link to a surface that does not
 * exist. `"code"` joined it with V.1 ([#169](https://github.com/NobuData/ouroboros/issues/169))
 * and `"copilot"` with CE.1 ([#565](https://github.com/NobuData/ouroboros/issues/565)), the
 * amendment recorded on S.1's ticket: since then every segment of the control is a surface.
 */
export type StudioSurface = "visual" | "code" | "copilot";

/** Every segment's id. Since CE.1 (#565) each one is a surface. */
export type StudioTabId = StudioSurface;

/** What every segment carries: a stable id, which is also the React key, and what it says. */
interface StudioTabBase {
  readonly id: StudioTabId;
  readonly label: string;
}

/** A segment that leads somewhere from this page. It links there. */
export interface LiveStudioTab extends StudioTabBase {
  /** Where it goes — spelled from `app/paths.ts`, so the tab and the route are one fact. */
  readonly href: string;
}

/**
 * A segment that cannot be pressed from here. It says why instead of linking.
 *
 * `note` is required here and impossible on a live segment — the honesty pair `NavEntry` and
 * the Models tab set already use: a surface that is not reachable is **labelled**, never dead
 * and never a link to a `404`. S.1's words: *they ship visibly disabled and labelled, not as
 * buttons that quietly do nothing.*
 *
 * There is one reason left for a segment to be inert. **Code** and **Copilot** are both built,
 * but a file and a conversation are always one workflow's, so on a page with no workflow
 * selected — an empty workspace, a refused rail — they have nothing to open. Neither is marked
 * *soon*, which would be untrue: the *soon* state this type once carried for Copilot went with
 * CE.1 ([#565](https://github.com/NobuData/ouroboros/issues/565)).
 */
export interface InertStudioTab extends StudioTabBase {
  /** Why it is not reachable — what has to be selected first. */
  readonly note: string;
}

/** One segment of the control: linking, or inert and saying why. */
export type StudioTab = LiveStudioTab | InertStudioTab;

/**
 * Whether a segment leads somewhere.
 *
 * @param tab The segment.
 * @returns `true` for a segment with somewhere to go, narrowing the type to the one that
 *   carries an `href`.
 */
export function isLiveTab(tab: StudioTab): tab is LiveStudioTab {
  return "href" in tab;
}

/** Why **Code** cannot be pressed on a page with no workflow selected. */
export const CODE_NEEDS_WORKFLOW_NOTE =
  "A workflow's code opens once a workflow is selected — pick one from the rail.";

/** Why **Copilot** cannot be pressed on a page with no workflow selected. */
export const COPILOT_NEEDS_WORKFLOW_NOTE =
  "A workflow's copilot opens once a workflow is selected — pick one from the rail.";

/**
 * The segmented control — Visual · Code · Copilot — in the order mockups 04, 05 and 20 draw it.
 *
 * A function rather than a constant, because the live segments link to *this* workflow: the
 * Visual surface of `standard-fix` is `/workflows/standard-fix`, its Code surface is
 * `/workflows/standard-fix/code` and its Copilot surface is `/workflows/standard-fix/copilot`,
 * and a tab set that linked to the section's landing would deselect the workflow on every
 * press. With nothing selected — an empty rail, a refused read — Visual links to the landing,
 * which is the only Visual surface there is, and Code and Copilot are inert and say why (see
 * {@link InertStudioTab}).
 *
 * @param slug The selected workflow's slug, or `null` when nothing is selected.
 * @returns The three segments.
 */
export function studioTabs(slug: string | null): readonly StudioTab[] {
  return [
    { id: "visual", label: "Visual", href: slug === null ? WORKFLOWS_PATH : workflowPath(slug) },
    slug === null
      ? { id: "code", label: "Code", note: CODE_NEEDS_WORKFLOW_NOTE }
      : { id: "code", label: "Code", href: workflowCodePath(slug) },
    slug === null
      ? { id: "copilot", label: "Copilot", note: COPILOT_NEEDS_WORKFLOW_NOTE }
      : { id: "copilot", label: "Copilot", href: workflowCopilotPath(slug) },
  ];
}

/* ------------------------------------------------------------------ the rail */

/** The rail's accessible name — the navigation region a reader moves between workflows in. */
export const RAIL_LABEL = "Workflows";

/** The dashed tile's label, as the mockup writes it. */
export const NEW_WORKFLOW_LABEL = "+ New workflow";

/** Why the tile cannot act for a reader whose role may not create a workflow. */
export const NEW_WORKFLOW_MEMBER_REASON =
  "Creating a workflow is for workspace owners and admins.";

/**
 * Why the tile cannot act, or `undefined` when it can.
 *
 * The gate that **enforces** is the service's (`app/workflows/create-actions.ts`); this is
 * presentation, and its job is that a member sees the tile labelled with the reason rather
 * than a dialog that ends in a `403`.
 *
 * @param mayAdminister `app/api/membership.ts`'s answer for this reader.
 * @returns The reason, or `undefined`.
 */
export function newWorkflowReason(mayAdminister: boolean): string | undefined {
  return mayAdminister ? undefined : NEW_WORKFLOW_MEMBER_REASON;
}

/** One entry on the rail, decided. */
export interface RailItem {
  /** The slug — the React key, and what the URL names. */
  readonly slug: string;
  /** The human title the rail prints. */
  readonly name: string;
  /** The composed caption, printed as served — `6 stages · draft PR`, `5 stages · paused`. */
  readonly caption: string;
  /** Where the entry links — this workflow, on the surface the page is. */
  readonly href: string;
  /** Whether this is the workflow the studio is open on: the accent-gradient treatment. */
  readonly active: boolean;
  /**
   * Whether the entry carries the mockup's err-dot. `paused` and nothing else: `archived`
   * never reaches the rail, and an `active` workflow is the ordinary case.
   */
  readonly paused: boolean;
}

/**
 * The rail, decided: one item per entry, in the order the service listed them.
 *
 * The order is not touched. P.4 lists by `created_at`, which is what makes the seeded rail
 * read `standard-fix`, `feature-loop`, `deps-refresh`, `docs-loop`, `hotfix-p0` — and a sort
 * here would be a second opinion about what the rail's order means.
 *
 * @param entries The rail as served.
 * @param activeSlug The selected workflow's slug, or `null` when nothing is selected.
 * @param surface The surface the page is. The copilot's rail (CE.1,
 *   [#565](https://github.com/NobuData/ouroboros/issues/565)) links each workflow to its own
 *   conversation, so following the rail changes the workflow and not the surface; every other
 *   rail links to the canvas, as it always has.
 * @returns The items.
 */
export function railItems(
  entries: readonly WorkflowRailEntry[],
  activeSlug: string | null,
  surface: StudioSurface = "visual",
): readonly RailItem[] {
  return entries.map((entry) => ({
    slug: entry.slug,
    name: entry.name,
    caption: entry.caption,
    href: surface === "copilot" ? workflowCopilotPath(entry.slug) : workflowPath(entry.slug),
    active: entry.slug === activeSlug,
    paused: entry.status === "paused",
  }));
}
