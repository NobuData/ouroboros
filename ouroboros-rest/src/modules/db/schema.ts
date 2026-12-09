/**
 * The tenancy schema, as TypeScript — one interface per table Flyway has created.
 *
 * `docs/ARCHITECTURE.md` decision **D3**: `ouroboros-rest` writes no DDL. `ouroboros-db`'s
 * migrations own every table, index, constraint and trigger, and this file *mirrors* them
 * so a query can be type-checked. Nothing here creates anything, and nothing here is
 * consulted at run time by PostgreSQL — if the two disagree, the migration is right and
 * this file is wrong.
 *
 * Which is exactly the failure mode a mirror has, so the disagreement is checked rather
 * than trusted. {@link TABLE_COLUMNS} restates the same column names as *values*;
 * `schema.spec.ts` fails to compile if that list and these interfaces drift apart, and
 * `db.integration-spec.ts` fails if the list and a migrated database drift apart. The two
 * together are what make "the types mirror the migrations" a claim something checks.
 *
 * Three conventions, each of them a decision:
 *
 *   * **Names are the database's, not JavaScript's.** `display_name`, not `displayName`.
 *     Kysely offers a `CamelCasePlugin` that would translate them, and translating is the
 *     one thing a mirror must not do: a name that differs between the migration and the
 *     type is a mapping nobody can grep for, and it puts the drift check — which compares
 *     literal strings against `information_schema` — one convention away from being
 *     unable to compare anything at all.
 *   * **A `CHECK (x in (…))` becomes a union type.** `ouroboros-db` deliberately uses text
 *     with a check constraint rather than a PostgreSQL enum, so that adding a value later
 *     is an ordinary migration. The union here is what gives the same value a compile-time
 *     meaning; widening it is the migration's counterpart in this file.
 *   * **What the database fills in, application code may not overwrite.** `created_at` and
 *     `updated_at` are {@link Stamped}: readable, optional on insert, and absent from the
 *     update type — because `ouroboros.touch_updated_at()` sets `updated_at` from the
 *     server clock on every update and ignores whatever the statement supplied. A type that
 *     let someone write it would promise something the trigger then quietly discards.
 *
 * Regenerating this by hand is deliberate. The issue permits either hand-maintenance or
 * `kysely-codegen` against the development database; hand-maintained wins here because
 * the generator's output cannot carry the union types above, the trigger-owned columns, or
 * the reasons — and the drift check makes the generator's real contribution (catching a
 * column that moved) something CI does on every run rather than something a developer has
 * to remember to run.
 */

import type { ColumnType, Generated, GeneratedAlways, Insertable, Selectable } from "kysely";

/**
 * The PostgreSQL schema every table below lives in.
 *
 * The migrations qualify their own DDL — `create table ouroboros.tenants` — so the name is
 * fixed by them rather than configurable here, and `OURO_DB_SCHEMA` only tells Flyway
 * which schema to create and record history in. `db.service.ts` applies this in two
 * places, both from this constant: Kysely's `WithSchemaPlugin`, which qualifies every
 * generated statement, and the connection's `search_path`, which covers a raw `sql`
 * fragment the plugin cannot see.
 */
export const SCHEMA_NAME = "ouroboros";

/**
 * A timestamp the database is responsible for.
 *
 * Selectable as a `Date` (`pg` parses `timestamptz` for us), optional on insert — every
 * one of these columns has a `default now()` — and **not updateable**: see this file's
 * header on `touch_updated_at()`.
 */
export type Stamped = ColumnType<Date, Date | undefined, never>;

/**
 * Where a row came from (V141, DJ.1 [#1313](https://github.com/NobuData/ouroboros/issues/1313)):
 * a real executor or person, the run simulator, or a seed file. Set once by the path, never by a
 * caller.
 */
export type DataOrigin = "live" | "simulated" | "seeded";

/** Every {@link DataOrigin}, in the order a reader is told them. */
export const DATA_ORIGINS = [
  "live",
  "simulated",
  "seeded",
] as const satisfies readonly DataOrigin[];

/**
 * The tables BetterAuth owns, which this service reads and does not write.
 *
 * `V004` and `V005` are the library's own DDL, and the library is the only thing that writes
 * those rows — through its adapter, which mints ids, maps field names and converts dates the
 * way its own routes expect. A hand-written `insert` into `organization` or `member` would be
 * a second implementation of all three, and the first one to drift would drift silently.
 *
 * It is a rule rather than a type, deliberately, after the type was tried: a column of
 * `ColumnType<T, never, never>` makes Kysely's `Insertable` resolve to `{}`, which accepts
 * *any* object literal rather than refusing every one — a guarantee that reads as airtight in
 * the schema and holds nothing at the call site. `organization.repository.spec.ts` enforces
 * the rule where it can actually be enforced: it reads this module's own source and fails on
 * a write verb naming any of them.
 *
 * **`"user"` joined the list with AD.4** ([#225](https://github.com/NobuData/ouroboros/issues/225)),
 * and it is the first of the library's tables here that no *authorization* decision reads.
 * The audit trail's one query joins it for a person's `name`, because a trail of ids is a
 * trail nobody can read and the alternative is the browser resolving each distinct actor
 * against BetterAuth's own routes — one round trip per person, to render a column.
 *
 * Mirroring it does not make it writable. The rule above covers all three, and every foreign
 * key that points at this table from our own schema (`provider_connections.added_by`,
 * `model_aliases.updated_by`, `route_revisions.actor`, `audit_events.actor_id`) already
 * treated a person as somebody else's row; this only lets a `select` say their name.
 *
 * **`session` and `invitation` joined with BR.1** ([#485](https://github.com/NobuData/ouroboros/issues/485)):
 * the Members card reads a person's newest `session.updatedAt` as *last active* and lists pending
 * invitations; every write to either is the plugin's (`members/members.auth.ts`).
 */
export const LIBRARY_OWNED_TABLES = [
  "user",
  "organization",
  "member",
  "session",
  "invitation",
] as const;

/**
 * `member.role` — what a person may do in one organization (V005).
 *
 * The same four words `tenant_members.role` held, which is what made
 * [#708](https://github.com/NobuData/ouroboros/issues/708) a rename rather than a re-think.
 * The difference is where the vocabulary is *decided*: V002 pinned it with a check
 * constraint, and V005 deliberately does not — the list is the organization plugin's
 * configuration, and `src/auth/organization.roles.ts` is where this service states it.
 * `organization.roles.spec.ts` asserts the two agree, which is what keeps this union from
 * becoming a third opinion.
 *
 * Because nothing in the database enforces it, a value outside this union is *possible* in a
 * row — a plugin upgrade, a hand-written insert — and the tenancy code treats one as a role
 * it does not recognise rather than assuming it away. See `organization.repository.ts`.
 */
export type OrganizationRole = "owner" | "admin" | "member" | "viewer";

/**
 * `ouroboros."user"` — a person, as BetterAuth's core schema declares them (V004,
 * [#706](https://github.com/NobuData/ouroboros/issues/706)).
 *
 * The successor to V002's `users`, which V006 dropped. Quoted everywhere because `user` is a
 * reserved word, and named in the library's camelCase for the reason V004's header gives:
 * these are the names `@better-auth/cli generate` emits, and a mirror that translated them
 * would make every drift check compare nothing.
 *
 * **Read-only here, and read by exactly one query.** It is in
 * {@link LIBRARY_OWNED_TABLES} — the library mints these rows through its own adapter — and
 * the only statement in this service that names it is the audit trail's join, for `name`. A
 * session's user is not read from here: `auth/principal.ts` gets it from BetterAuth, which
 * has already resolved it.
 */
export interface UserTable {
  /** The person's id. Text, because the library mints its own; V006 preserved uuids. */
  id: string;
  /** What a human reads, and the only column anything in this service selects. */
  name: string;
  /** Unique across the installation. Deliberately not selected by the trail — see below. */
  email: string;
  /** Whether the address has been confirmed. */
  emailVerified: boolean;
  /** An avatar URL, or null when none is set. */
  image: string | null;
  createdAt: Date;
  updatedAt: Date;
  /**
   * Account approval (V149): `approved`, `pending` or `denied`. Defaults to `approved` for a
   * direct insert; a sign-in that creates a user is decided by `auth/account.approval.ts`.
   */
  account_status: Generated<AccountStatus>;
  /** When {@link account_status} was last decided; null while it holds the default. */
  account_status_changed_at: Date | null;
  /** The administrator who decided it, lower-cased email; null for an automatic decision. */
  account_status_changed_by: string | null;
  /** Why — see {@link AccountStatusReason}. Null for an undecided default. */
  account_status_reason: AccountStatusReason | null;
  /** The GitHub login at the first sign-in, for the admin page. Display only. */
  github_login: string | null;
}

/** `"user".account_status` (V149). */
export type AccountStatus = "approved" | "pending" | "denied";

/** `"user".account_status_reason` (V149) — the automatic reason or the administrator's action. */
export type AccountStatusReason =
  | "existing"
  | "invited"
  | "preapproved"
  | "app_admin"
  | "held"
  | "approved_by_admin"
  | "denied_by_admin";

/**
 * `ouroboros.app_preapproved_emails` — addresses an application administrator let in ahead of
 * their first sign-in (V149). Deployment-level: no organization.
 */
export interface AppPreapprovedEmailsTable {
  /** Lower-cased, bare. The primary key. */
  email: string;
  /** The administrator who added it, lower-cased email. */
  added_by: string;
  created_at: Generated<Date>;
  /** Optional, at most 200 characters. */
  note: string | null;
}

/** `app_account_events.action` (V149). */
export type AppAccountEventAction =
  "held" | "approved" | "denied" | "preapproved_added" | "preapproved_removed";

/**
 * `ouroboros.app_account_events` — account approval's deployment-level, append-only trail
 * (V149). `audit_events` needs an organization; a held person has none.
 */
export interface AppAccountEventsTable {
  id: Generated<string>;
  at: Generated<Date>;
  /** The administrator, lower-cased email; null when the system decided. */
  actor_email: string | null;
  action: AppAccountEventAction;
  /** `"user".id`, deliberately without a foreign key. Null for an address with no account. */
  subject_user_id: string | null;
  subject_email: string;
  /** A JSON object. */
  detail: Generated<Record<string, unknown>>;
}

/**
 * `ouroboros.tenant_domains` — the email domains that resolve a workspace at sign-in (V001,
 * re-parented by V006).
 *
 * Stored lower-cased and globally unique, so a lookup is `where domain = lower($1)` and
 * one domain names exactly one workspace. `tenant_domains_domain_key` is the index #712's
 * discovery route reads, and V006 preserved it untouched.
 */
export interface TenantDomainsTable {
  id: Generated<string>;
  /** Lower-cased domain, unique across the whole table. */
  domain: string;
  /** The domain displayed back to the user. At most one per workspace; zero is legal. */
  is_primary: Generated<boolean>;
  created_at: Stamped;
  updated_at: Stamped;
  /**
   * Owning organization — `organization."id"`, as text. `on delete cascade`.
   *
   * Was `tenant_id` until [#708](https://github.com/NobuData/ouroboros/issues/708). It is
   * *last* here rather than second because that is where V006's `alter table … add column`
   * put it, and this file's own rule is that the order is the migration's — so a diff of the
   * interface against the DDL still reads top to bottom.
   */
  organization_id: string;
}

/**
 * `ouroboros.organization` — a workspace, as the organization plugin holds one (V005).
 *
 * The successor to {@link TenantsTable}: #708 moved every tenant into this table with its id
 * preserved, and dropped the old one. Names are the *library's* — camelCase, quoted — for
 * the reason V004's header gives, and this file's rule about mirroring rather than
 * translating applies with more force here than anywhere: these are the names a
 * `@better-auth/cli generate` emits, and a drift check that compared translated ones would
 * compare nothing.
 *
 * There is no `status` and no `updated_at`. V001 had both; the plugin's schema has neither,
 * and adding them would be columns the library never writes and every future `generate`
 * would report as drift ([#710](https://github.com/NobuData/ouroboros/issues/710)).
 */
export interface OrganizationTable {
  /** The workspace's id. Text, because the library mints its own; V006 preserved uuids. */
  id: string;
  /** What a human reads — V001's `display_name` under the library's name for it. */
  name: string;
  /** URL- and CLI-safe handle, unique across the installation. */
  slug: string;
  /** The workspace's avatar as a URL, or null when none is set. */
  logo: string | null;
  /** When it came into being. No `updatedAt` counterpart — the plugin declares none. */
  createdAt: Date;
  /**
   * JSON held as **text**, and `organization_metadata_is_json` keeps it parseable.
   *
   * Carries `{"personal": true}` for the organization made for somebody at their first
   * sign-in — see `src/auth/active.organization.ts`, which is the only thing that writes it.
   */
  metadata: string | null;
}

/**
 * `ouroboros.member` — a person's role in one organization (V005).
 *
 * The successor to {@link TenantMembersTable}, and the table every tenant-scoped request is
 * authorized against ([#713](https://github.com/NobuData/ouroboros/issues/713)). The
 * difference from V002 is the key: a membership has a surrogate `id` here, because the
 * plugin's `removeMember` and `updateMemberRole` address one by a single value, and the
 * `(organizationId, userId)` pair it used to be keyed on is a unique constraint instead.
 */
export interface MemberTable {
  /** Surrogate key, minted by the library. */
  id: string;
  /** The organization. Half of `member_organization_user_key`. `on delete cascade`. */
  organizationId: string;
  /** The person — `"user".id`. The other half. `on delete cascade`. */
  userId: string;
  /**
   * What they may do here.
   *
   * Typed as text rather than as {@link OrganizationRole} because the column is *not*
   * check-constrained and holds a **comma-separated list** for a member holding more than
   * one role (V005's column comment). Narrowing it to the union in the type would be this
   * file claiming a guarantee the database does not make; `organization.repository.ts` is
   * where the text becomes roles, and where a word this service does not recognise is
   * dropped rather than trusted.
   */
  role: string;
  /** When the membership was created. The plugin's only timestamp on it. */
  createdAt: Date;
}

/**
 * `ouroboros.github_orgs` — GitHub organisations a workspace has enabled (V003, re-parented
 * by V006).
 *
 * With {@link GithubReposTable}, the boundary of where Ouroboros may operate: a repo is in
 * scope only when its own `enabled` and its org's are **both** true.
 *
 * **Not to be confused with {@link OrganizationTable}.** These are *GitHub's* organisations;
 * that one is the workspace they are enabled in. The API keeps the two apart in its paths —
 * `/api/v1/orgs/{orgId}/github-orgs/{login}` — and this file keeps them apart by name.
 */
export interface GithubOrgsTable {
  id: Generated<string>;
  /** Lower-cased GitHub org login, unique within the workspace. */
  login: string;
  /** Deliberate opt-in; defaults false, so anything created by a future flow is off. */
  enabled: Generated<boolean>;
  /** When the GitHub App was installed, or null until the installation flow exists. */
  installed_at: Date | null;
  created_at: Stamped;
  updated_at: Stamped;
  /**
   * Owning organization — enablement is per workspace, not global. `on delete cascade`.
   *
   * Was `tenant_id` until #708, and last for the reason
   * {@link TenantDomainsTable.organization_id} gives. `github_orgs_org_login_key` is the
   * `(organization_id, login)` unique key V006 declared in its place.
   */
  organization_id: string;
}

/**
 * `user_preferences.font_scale` — the five steps of the reader's font-size preference
 * (V007, [#649](https://github.com/NobuData/ouroboros/issues/649)).
 *
 * The union is `user_preferences_font_scale`'s CHECK, mirrored the way this file's header
 * says a CHECK becomes a type. Text rather than a number end to end, because the value is a
 * *label* the UI stamps onto `<html>` — nothing computes with it, `'100.0'` must not equal
 * `'100'`, and a numeric would round-trip through JSON as a float.
 */
export type FontScale = "87.5" | "100" | "112.5" | "125" | "150";

/**
 * The same five, as a list — what a DTO validates against and a test iterates.
 *
 * In the order the CHECK declares them, smallest step first. `satisfies` keeps the list and
 * {@link FontScale} from drifting; `preferences.dto.ts` reads this rather than restating it.
 */
export const FONT_SCALES = [
  "87.5",
  "100",
  "112.5",
  "125",
  "150",
] as const satisfies readonly FontScale[];

/** What a person with no stored choice reads as — the column default, § 4's default. */
export const DEFAULT_FONT_SCALE: FontScale = "100";

/**
 * `ouroboros.user_preferences` — per-person product preferences (V007,
 * [#649](https://github.com/NobuData/ouroboros/issues/649)).
 *
 * One row per person, keyed by the BetterAuth user id, holding **choices only**: a person
 * with no row is at every default, and `preferences.repository.ts` synthesizes that answer
 * rather than writing a row nobody asked for. Not a column on `"user"` — that table is the
 * library's shape, held to `betterauth-schema.sql` by ci/db, and a product column there
 * would be drift on the next `generate`. The migration's header carries the full argument.
 */
export interface UserPreferencesTable {
  /** The person — `"user".id`, text (V004). Primary key: one row each. `on delete cascade`. */
  user_id: string;
  /** The reader's font-size step. Defaults to `'100'`; the CHECK holds it to the five. */
  font_scale: Generated<FontScale>;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.github_repos` — repositories within an enabled GitHub org (V003).
 *
 * Hung off the GitHub org rather than off the workspace: the workspace is reachable through
 * `org_id`, and a second copy of that fact could disagree with the org's. That is also why
 * V006 left this table alone while it re-parented every other one.
 */
export interface GithubReposTable {
  id: Generated<string>;
  /** Owning org. `on delete cascade`, which is the second hop of the tenant cascade. */
  org_id: string;
  /** Lower-cased repo name within the org, without the owner prefix. Unique per org. */
  name: string;
  /** Deliberate opt-in, independent of the org's flag. */
  enabled: Generated<boolean>;
  /** The branch work is cut from; null until discovered from GitHub. */
  default_branch: string | null;
  created_at: Stamped;
  updated_at: Stamped;
  /**
   * When this repository's issues were last polled (V014,
   * [#99](https://github.com/NobuData/ouroboros/issues/99)) — what the backlog card's
   * *"synced 40s ago"* tag is rendered from. Null until the first sync, and moved by a poll
   * that found nothing changed, because that is exactly what the tag claims.
   */
  issues_synced_at: Date | null;
  /**
   * The `since` watermark the next incremental poll sends to GitHub — decision **K2**, and
   * the reason it lives here rather than on an issue: it is one value per repository per
   * poll. `string`, and opaque: the sync service owns the format, and a second parser here
   * would be a second opinion about time zones. Null until a poll has produced one, which
   * `github_repos_issues_cursor_after_sync` holds to *after* a sync rather than before.
   */
  issues_sync_cursor: string | null;
}

/**
 * `ouroboros.github_credentials` — the per-workspace GitHub token the backlog sync
 * authenticates with (V027, [#101](https://github.com/NobuData/ouroboros/issues/101)).
 *
 * One row per workspace, and **no row is the ordinary state**: a workspace that has never
 * had a token has nothing here, which is what the intake page's *"no token configured"*
 * guidance (N.6, [#120](https://github.com/NobuData/ouroboros/issues/120)) is rendered from.
 * Clearing a token deletes the row rather than nulling a column, so there is one state to
 * read instead of two that mean the same thing.
 *
 * **Nothing outside `github/` may select {@link token_encrypted}.** The column holds one of
 * the vault's envelopes (AD.1, [#222](https://github.com/NobuData/ouroboros/issues/222)),
 * `github_credentials_token_sealed` refuses anything else, and the only code that turns one
 * back into a token is `github/github.credentials.service.ts`.
 */
export interface GithubCredentialsTable {
  /**
   * The workspace. Primary key — one token each — and the `recordId` the envelope's
   * additional authenticated data is bound to, which is why it must be a value that never
   * changes. `on delete cascade`.
   */
  organization_id: string;
  /**
   * The token, sealed — `ouro.v1.<version>.<nonce>.<ciphertext>`. Never returned by an API,
   * never logged, and never read by anything but the vault.
   */
  token_encrypted: string;
  created_at: Stamped;
  /**
   * When the token was last written. Past `created_at` means it has been rotated; *who*
   * rotated it is `audit_events` (V022), not this row.
   */
  updated_at: Stamped;
}

/**
 * `github_issues.state` — GitHub's own two (V014,
 * [#99](https://github.com/NobuData/ouroboros/issues/99)).
 *
 * The `github_issues_state` CHECK, mirrored the way this file's header says a CHECK becomes a
 * type, and the filter bar's *State* select. Two words rather than three: a *merged* pull
 * request is not an issue state, and pull requests never reach this table at all — see
 * {@link GithubIssuesTable}.
 */
export type GithubIssueState = "open" | "closed";

/** The same two, in the order the CHECK declares them — what a test iterates. */
export const GITHUB_ISSUE_STATES = [
  "open",
  "closed",
] as const satisfies readonly GithubIssueState[];

/**
 * `github_issues.sizing_status` — where an issue is in *our* sizing pipeline (V014, decision
 * **K4**).
 *
 * The one column of that table this product owns, and the pill mockup 03's backlog table
 * renders. The lifecycle is `unsized → estimating → sized | needs_human`, and moving a row
 * along it is L.3's ([#107](https://github.com/NobuData/ouroboros/issues/107)); the sync
 * writes only the first, because a freshly mirrored issue has no estimate and a row that
 * arrived with any other value would be claiming one that does not exist.
 */
export type SizingStatus = "unsized" | "estimating" | "sized" | "needs_human";

/** The four, in the order the CHECK declares them — lifecycle order, as {@link RunStatus}' lists are. */
export const SIZING_STATUSES = [
  "unsized",
  "estimating",
  "sized",
  "needs_human",
] as const satisfies readonly SizingStatus[];

/**
 * What a freshly mirrored issue is — the column default, and the only value K.4 writes.
 *
 * Named rather than spelled at the one call site, because the sync's *"a new issue enters the
 * estimation pipeline"* handoff and this default are the same fact seen from two sides: the
 * pipeline claims `unsized` work, and the sync is what makes work `unsized`.
 */
export const DEFAULT_SIZING_STATUS: SizingStatus = "unsized";

/**
 * `ouroboros.github_issues` — the mirror of an enabled repository's GitHub issues (V014,
 * [#99](https://github.com/NobuData/ouroboros/issues/99)), filled by K.4
 * ([#102](https://github.com/NobuData/ouroboros/issues/102)).
 *
 * **Decision K3: this is a cache and GitHub is the source of truth.** Of the columns below,
 * exactly one is this product's — {@link sizing_status}. Everything from {@link number} to
 * {@link gh_url} is a *copy of something GitHub owns*, and nothing in this service authors
 * one: a title is re-read from GitHub and overwritten here, never edited here. The migration
 * carries the full argument, and the shape is deliberately unhelpful to the alternative —
 * there is no `edited_by`, no `local_title` and no dirty flag.
 *
 * **Pull requests are not in this table.** GitHub's issues endpoint returns both, and
 * `backlog-sync/issue.mapping.ts` drops anything carrying a `pull_request` key before a row
 * is built. There is no column that would record the difference, deliberately: a PR in the
 * backlog is a bug a user sees immediately, and the only way to be sure one is not stored is
 * for the mirror to have no way to say *this one is a pull request*.
 *
 * **Was deliberately absent from this file until K.4.** V014 landed the table in the same
 * release that left it empty, and a mirrored table with no reader is drift waiting to happen;
 * the sync that fills it is the first thing here that reads or writes a row.
 */
export interface GithubIssuesTable {
  id: Generated<string>;
  /**
   * Owning workspace, and the leading column of every read the backlog screen makes.
   *
   * Held to the repository's own workspace by the `github_issues_repo_in_organization`
   * trigger — the composite foreign key `github_repos` cannot offer, because it reaches the
   * workspace through `github_orgs`. Same rule, same trigger function, as {@link RunsTable}
   * and {@link QueueItemsTable}.
   */
  organization_id: string;
  /** Repository the issue lives in. The upsert key with {@link number}. */
  github_repo_id: string;
  /**
   * The issue number GitHub assigns — the `485` the table renders as `#485`.
   *
   * Unique *within the repository* and meaningless outside it: every repo has a `#1`. That is
   * why `github_issues_repo_number_key` is `(github_repo_id, number)` and not
   * `(organization_id, number)`.
   */
  number: number;
  /**
   * The title as GitHub currently has it.
   *
   * Overwritten by the next sync that sees it change — unlike {@link RunsTable.issue_title},
   * which is frozen at the moment a run started. The two columns look alike and mean opposite
   * things.
   */
  title: string;
  /** The body in full, or null when GitHub's is: an issue opened with no description. */
  body: string | null;
  /** GitHub's own two. The filter bar's *State* select, and what a close flips. */
  state: GithubIssueState;
  /**
   * **GitHub's** label names, as a JSON array of strings — `["bug", "i2c", "watchdog"]`.
   *
   * Not Ouroboros' vocabulary: that is {@link sizing_status} and K.2's estimate. Typed as
   * `string[]` rather than `unknown`, because `github_issues_labels_shape` is a CHECK that
   * refuses anything else and this file's header says a CHECK becomes a type. Read by
   * containment through `github_issues_labels_idx`.
   *
   * `ColumnType` rather than a bare `string[]`: `pg` hands a `jsonb` column back parsed, and
   * Kysely wants the value *written* to be the string a driver will send. Every write here
   * goes through `JSON.stringify`, which is what the `insert`/`update` position says.
   */
  labels: ColumnType<string[], string, string>;
  /**
   * Who opened it — `by field-support` on the panel's meta line.
   *
   * GitHub's login in the case GitHub returns it, **unfolded**: this is a mirrored value and
   * folding it would be an edit, which K3 forbids. Null when GitHub's author is — an issue
   * whose author deleted their account comes back with no user at all.
   */
  author_login: string | null;
  /** When GitHub says the issue was opened — what *"opened 2d ago"* counts from. */
  gh_created_at: Date;
  /**
   * When GitHub last touched it.
   *
   * The value the per-repo `since` watermark is drawn from (decision **K2**), which is why it
   * is not nullable: a row with no update time could not take part in an incremental sync.
   */
  gh_updated_at: Date;
  /** The issue on GitHub — the href behind *"Open on GitHub ↗"*, constrained to `https`. */
  gh_url: string;
  /**
   * When this row was last written from GitHub.
   *
   * Distinct from {@link updated_at}, which the `github_issues_touch_updated_at` trigger moves
   * on *every* update. The sync keeps the two apart the only way an unconditional trigger
   * allows — by not issuing an update when nothing in the row differs — so a row whose
   * `updated_at` moved is a row GitHub actually changed. `github_repos.issues_synced_at` is
   * the per-repository freshness the card renders, and that one moves on every poll,
   * including a poll that found nothing.
   */
  synced_at: Generated<Date>;
  /**
   * Our sizing pipeline (decision **K4**). Defaults to `unsized`, which is what the sync
   * writes and the only value it writes.
   */
  sizing_status: Generated<SizingStatus>;
  /**
   * What the latest estimation did, summarised for the issue panel (V166, #2207). Null until an
   * estimation runs, and set back to null when one is requested. Written as a JSON string;
   * `pg` hands it back parsed.
   */
  estimation_attempt: ColumnType<EstimationAttemptDocument | null, string | null, string | null>;
  created_at: Stamped;
  updated_at: Stamped;
}

/** `github_issues.estimation_attempt.outcome` — the V166 CHECK, mirrored. */
export type EstimationAttemptOutcome = "running" | "sized" | "needs_human" | "no_route";

/**
 * `github_issues.estimation_attempt` (V166, #2207): a summary of one estimation, never its
 * request or the engine's answer. Keys are the database's `snake_case`.
 */
export interface EstimationAttemptDocument {
  /** Where it got to. */
  readonly outcome: EstimationAttemptOutcome;
  /** When the estimator claimed the issue, ISO-8601. */
  readonly started_at: string;
  /** When it reached its outcome, ISO-8601; null while running. */
  readonly ended_at: string | null;
  /** The model the request named, or null. */
  readonly model: string | null;
  /** Why the request named no model, or null. */
  readonly model_unavailable: string | null;
  /** Engine calls made so far. */
  readonly attempts: number;
  /** The last failed call's short reason, or null. */
  readonly last_error: string | null;
}

/**
 * `issue_estimates.effort` — how much work an issue is (V026, decision **F9**).
 *
 * The `issue_estimates_effort` CHECK, mirrored the way this file's header says a CHECK becomes
 * a type, and the *Effort* column's chip. The same five sizes {@link QueueEffort} holds, and
 * deliberately a separate type from it: the two columns are checked against each other by
 * `ouroboros-db/tests/constraints.sql` rather than by sharing a declaration here, because a
 * shared type would make widening one of them silently widen the other.
 */
export type EstimateEffort = "xs" | "s" | "m" | "l" | "xl";

/** The five, in the order the CHECK declares them — smallest first, so an index is a rank. */
export const ISSUE_ESTIMATE_EFFORTS = [
  "xs",
  "s",
  "m",
  "l",
  "xl",
] as const satisfies readonly EstimateEffort[];

/**
 * `issue_estimates.risk` — how likely the change is to break something (V026).
 *
 * The `issue_estimates_risk` CHECK, and the regression-risk meter's three colours.
 */
export type EstimateRisk = "low" | "medium" | "high";

/** The three, in the order the CHECK declares them — least severe first. */
export const ISSUE_ESTIMATE_RISKS = [
  "low",
  "medium",
  "high",
] as const satisfies readonly EstimateRisk[];

/**
 * `issue_estimates.breakdown` — the *AI Work Breakdown* panel as one document (V026).
 *
 * Named in the **database's** `snake_case` rather than this service's `camelCase`, and that is
 * this file's naming rule reaching one level into a `jsonb` column: the keys are stored bytes
 * that `ouroboros.issue_estimate_breakdown_valid()` checks by name, so a mirror that renamed
 * them would be a mapping nobody can grep for. `estimation/estimation.outcome.ts` is where the
 * engine's `camelCase` becomes this, once.
 *
 * Closed on both sides — the CHECK counts the keys — so an added key is an edit here, in
 * V026 and in the engine's contract, together.
 */
export interface EstimateBreakdownDocument {
  /** Paths the work is believed to touch. `[]` is a real answer; `heuristic-v0` always sends it. */
  files: string[];
  /** What the *work* is expected to cost in model tokens — not what the estimate cost. */
  est_tokens: number;
  /** The optimistic end of the wall-clock range, in minutes. Never above {@link cycle_max}. */
  cycle_min: number;
  /** The pessimistic end, in minutes. */
  cycle_max: number;
  /** The single number M.3's queue write plans with, in minutes. Not confined to the range. */
  est_minutes: number;
}

/**
 * `issue_estimates.trace` — where the estimate came from (V026, decision **K10**).
 *
 * `snake_case` for {@link EstimateBreakdownDocument}'s reason, and one key more than the
 * engine's `EstimateTrace` sends: {@link sized_at} is the writer's, because the engine does not
 * own the clock and a timestamp in a response body is one two services can disagree about.
 */
export interface EstimateTraceDocument {
  /**
   * What produced it — `heuristic-v0` today. Non-blank by `issue_estimates_provenance`, which
   * is decision **K10** as a constraint: an estimate that cannot say what produced it does not
   * get to exist.
   */
  estimator: string;
  /**
   * When the estimate was produced, as an ISO-8601 instant **with an offset**.
   *
   * Checked by regex rather than by cast — see V026 — so `new Date().toISOString()` is the
   * shape that satisfies it and a local time with no zone does not. The same instant as
   * {@link IssueEstimatesTable.created_at} for L.3's synchronous call, and deliberately
   * earlier for O.2's ([#123](https://github.com/NobuData/ouroboros/issues/123)) escalate-and-poll.
   */
  sized_at: string;
  /** What producing the estimate cost in model tokens. `0` for a rule engine. */
  tokens_used: number;
  /** What the answer was reached from, one line each. Empty rather than absent. */
  signals: string[];
}

/**
 * `ouroboros.issue_estimates` — versioned, latest-wins estimates for a mirrored issue (V026,
 * [#100](https://github.com/NobuData/ouroboros/issues/100)), written by L.3
 * ([#107](https://github.com/NobuData/ouroboros/issues/107)).
 *
 * Everything mockup 03 calls *AI Work Breakdown*. **Decision K4: an estimate is a row, and
 * re-estimation is the next one** — there is no update path and no `updated_at`, because the
 * trace is only worth reading beside the answer it replaced.
 *
 * **`version` is computed by the writer and checked by the database.** V026 refuses a version
 * that is not above every version the issue already has, and
 * `issue_estimates_issue_version_key` refuses two writers who computed the same one. So
 * `estimation.repository.ts` asks for `max(version) + 1`, and a second writer that got there
 * first is a unique violation it retries rather than a corruption anybody has to detect.
 * That is the acceptance criterion *"concurrent estimation of the same issue produces
 * sequential versions"*, and it is the database's guarantee rather than this service's.
 *
 * **Was deliberately absent from this file until L.3**, for the reason {@link GithubIssuesTable}
 * gives: V026 landed the table with no writer, and a mirrored table nothing reads or writes is
 * drift waiting to happen.
 */
export interface IssueEstimatesTable {
  id: Generated<string>;
  /**
   * The issue this sizes, when the subject is an issue. Cascades.
   *
   * **Nullable since V034** ([#272](https://github.com/NobuData/ouroboros/issues/272)): an
   * estimate now has exactly one subject — this or {@link draft_id}, never both and never
   * neither, by `issue_estimates_one_subject`. It remains the whole of an issue estimate's
   * tenancy.
   */
  github_issue_id: string | null;
  /**
   * Which estimate of this issue this is; 1 for the first.
   *
   * Monotonic within the issue by trigger and unique with it by key. Gaps are legal —
   * monotonic is not dense — and the only question asked of these numbers is which is largest.
   */
  version: number;
  /** The *Effort* column's chip. */
  effort: EstimateEffort;
  /**
   * How much the estimator trusts its own answer, 0-100.
   *
   * Read against a floor by `estimation/estimation.outcome.ts`: below it the issue goes to
   * `needs_human` rather than `sized`. The floor is *this* service's policy — the engine
   * publishes the value its tables were calibrated against and deliberately has no
   * `needs_human` field.
   */
  confidence: number;
  /** Which workflow should run it — opaque (decision **K5**), one of the tags the request offered. */
  suggested_workflow: string;
  /** Which model it should run on — opaque (decision **K6**), resolved and never invoked. */
  routed_model: string;
  /**
   * The *AI Work Breakdown* panel's numbers.
   *
   * `ColumnType` for {@link GithubIssuesTable.labels}' reason: `pg` hands a `jsonb` column back
   * parsed, and Kysely wants the value *written* to be the string a driver will send — so
   * every write goes through `JSON.stringify`.
   */
  breakdown: ColumnType<EstimateBreakdownDocument, string, string>;
  /** The regression-risk meter. */
  risk: EstimateRisk;
  /** The sentence under the meter, saying why. Non-blank by constraint. */
  risk_note: string;
  /** Where the estimate came from. `ColumnType` for {@link breakdown}'s reason. */
  trace: ColumnType<EstimateTraceDocument, string, string>;
  /**
   * When the row was written.
   *
   * `Generated` rather than {@link Stamped}: the table is append-only, so there is no
   * `touch_updated_at` trigger to protect a written value from, and V026 defaults it to
   * `now()`. Distinct from `trace.sized_at` — see {@link EstimateTraceDocument.sized_at}.
   */
  created_at: Generated<Date>;
  /**
   * The ticket draft this sizes, when the subject is a draft (V034,
   * [#272](https://github.com/NobuData/ouroboros/issues/272)).
   *
   * Decision **N3**: there is one sizer in the product, so drafts are sized by *this* table
   * through *this* pipeline rather than by an estimation path of their own — a second sizer
   * would eventually disagree with the first, and mockup 09's `✓ all sized` would mean
   * something different from mockup 03's. Exactly one of this and {@link github_issue_id} is
   * set.
   *
   * Nothing here writes it yet: AL.4 ([#280](https://github.com/NobuData/ouroboros/issues/280))
   * is the planning API that dispatches draft auto-sizing through the same orchestrator.
   */
  draft_id: string | null;
  /**
   * The canonical ticket this sizes, when the subject is a ticket (V038,
   * [#281](https://github.com/NobuData/ouroboros/issues/281)).
   *
   * The third subject, by {@link draft_id}'s pattern: AL.5's nightly re-estimation sizes open,
   * unsized `tickets` rows through the one orchestrator, and this is where the answer is stored.
   * Exactly one of this, {@link draft_id} and {@link github_issue_id} is set.
   */
  ticket_id: string | null;
}

/**
 * `runs.status` — where one run of the loop is in its life (V008,
 * [#64](https://github.com/NobuData/ouroboros/issues/64)).
 *
 * The `runs_status` CHECK, mirrored the way this file's header says a CHECK becomes a type.
 * The six words split in two, and the split is decision **F2**: a run is *active* while it
 * has no `finished_at` and *terminal* once it has one, the two halves are mockup 02's two
 * tables, and there is no second table for completions. `runs_terminal_finished_at` is what
 * makes the split a property of the row rather than a convention — a terminal status and a
 * null `finished_at` cannot both be true.
 */
export type RunStatus =
  "coding" | "building" | "review" | "merged" | "needs_human" | "failed" | "canceled";

/**
 * The three statuses a run still in flight may hold, in lifecycle order.
 *
 * Ordered rather than alphabetical, and the order is load-bearing: `dashboard/` reads down
 * it to sort the *Active loops* card, so the card reads the way the pipeline runs. Widening
 * the lifecycle is one migration, this list, and {@link RunStatus}.
 */
export const ACTIVE_RUN_STATUSES = [
  "coding",
  "building",
  "review",
] as const satisfies readonly RunStatus[];

/**
 * The four a run rests at, in the order the CHECK declares them.
 *
 * `canceled` is V050's ([#306](https://github.com/NobuData/ouroboros/issues/306), AP.4): where
 * an acknowledged abort leaves a run. A person's decision rather than the agent's failure,
 * which is why it is not `failed`.
 */
export const TERMINAL_RUN_STATUSES = [
  "merged",
  "needs_human",
  "failed",
  "canceled",
] as const satisfies readonly RunStatus[];

/** A status a run in flight may hold — the narrowing {@link ACTIVE_RUN_STATUSES} carries. */
export type ActiveRunStatus = (typeof ACTIVE_RUN_STATUSES)[number];

/**
 * What a queue item's or a run's `issue_number` names (V160, FQ.1
 * [#2114](https://github.com/NobuData/ouroboros/issues/2114)): an `issue` — every row before V160
 * — or a `pull_request` the run checks out and may push to.
 */
export type RunSubjectType = "issue" | "pull_request";

/**
 * `ouroboros.runs` — one run of the loop against one issue (V008,
 * [#64](https://github.com/NobuData/ouroboros/issues/64)).
 *
 * The read-model behind three of mockup 02's six surfaces, and nothing writes it yet: the
 * loop engine is deliberately v2 (#54), so the rows come from the development seed
 * ([#68](https://github.com/NobuData/ouroboros/issues/68)) and are read by `dashboard/`.
 *
 * `model` and `workflow_tag` are **opaque** (decision F8) — bounded, non-blank, and
 * otherwise unconstrained text. The model registry is mockup 06/21's and workflow entities
 * are mockup 04's; a union here would be this file inventing a catalogue it does not own,
 * and would reject a run the engine legitimately performed.
 */
export interface RunsTable {
  id: Generated<string>;
  /** Owning workspace. Every dashboard query is scoped by it, and it leads both indexes. */
  organization_id: string;
  /**
   * Repository the issue lives in.
   *
   * Held to the same workspace as `organization_id` by the `runs_repo_in_organization`
   * trigger — the composite foreign key `github_repos` cannot offer, because it reaches the
   * workspace through `github_orgs`.
   */
  github_repo_id: string;
  issue_number: number;
  /** The title as it was when the run started — stored, not fetched: a card renders it on every poll. */
  issue_title: string;
  /** Workflow label, plain text and no foreign key. Opaque, per decision F8. */
  workflow_tag: string;
  /** Model identifier as recorded, opaque: `claude-fable-5`, `ollama/qwen3-coder`, … */
  model: string;
  status: RunStatus;
  /** The workflow's word for the current step, captioning the `stage_index`/`stage_total` meter. */
  stage_label: string;
  stage_index: number;
  stage_total: number;
  /**
   * When the loop started on this issue — what *Elapsed* counts from.
   *
   * `Generated`, not {@link Stamped}: it has a `default now()` so an insert may omit it, and
   * no trigger owns it, so a correction may write it. `created_at` is the different fact of
   * when the row appeared.
   */
  started_at: Generated<Date>;
  /** When the run reached a terminal status; null exactly while it has not. */
  finished_at: Date | null;
  pr_number: number | null;
  /** Checks that passed, paired with {@link RunsTable.checks_total}: both set or both null. */
  checks_passed: number | null;
  /** Total checks on the pull request. `0/0` is a repository with no checks, which is not "not known yet". */
  checks_total: number | null;
  created_at: Stamped;
  updated_at: Stamped;
  /**
   * The `Loop #1847` counter mockup 10's page head prints (V045,
   * [#298](https://github.com/NobuData/ouroboros/issues/298)).
   *
   * A **per-workspace** display sequence, unique within one. `Generated`, not a plain
   * `number`: `runs_allocate_loop_seq()` assigns the workspace's highest plus one to an
   * insert that omits it — under an advisory lock, so two runs starting in the same
   * millisecond serialise rather than collide — and an insert that supplies one keeps it,
   * which is how the development seed renders `#482` as `Loop #1847` in every database.
   *
   * Gapless in the ordinary case and not promised to be: a transaction that allocates a
   * number and rolls back takes that number with it.
   */
  loop_seq: Generated<number>;
  /**
   * The branch the loop is working on — `loop/482-canbus-flake` (V045).
   *
   * Null until the run has one: a run still queued has no branch, and the console head
   * renders no chip for it.
   */
  branch_name: string | null;
  /**
   * The published workflow version this run was pinned to — the `14` of `standard-fix v14`
   * (V045).
   *
   * The slug half is {@link RunsTable.workflow_tag}; the DSL defines a pin as that pair, and
   * `queue_items` stores the same pair (V032). Null when the workflow had nothing published
   * to pin, and a later publish does not move it.
   */
  workflow_version_pin: number | null;
  /**
   * Whether this run is driven by a simulator rather than by an executor (V046,
   * [#299](https://github.com/NobuData/ouroboros/issues/299), decision **R4**).
   *
   * The source of truth every {@link RunEventsTable.simulated} inherits from. Set here from
   * the principal that opened the run — which is what makes the transcript's watermark a fact
   * about the writer rather than a field in a report — and **fixed once the run has written
   * anything**: `runs_simulated_is_fixed()` refuses a change after the first entry, because an
   * entry keeps the flag the run had when it landed and moving the run's afterwards would
   * leave an export whose header disagreed with its lines.
   */
  simulated: Generated<boolean>;
  /**
   * The highest transcript sequence number handed out for this run (V046).
   *
   * The database's, entirely: `run_events_append()` reads it, allocates the next number from
   * it and writes it back, so nothing here may set it. Because the sequence is dense it is
   * also the number of rows the transcript holds.
   */
  event_seq: ColumnType<number, never, never>;
  /**
   * How many bytes of `body` and `payload` the stored transcript holds (V046). The trigger's.
   *
   * A `string`, as every `bigint` in this mirror is: `pg` hands back `int8` as text rather
   * than risk a value past `Number.MAX_SAFE_INTEGER` arriving as a rounded float.
   */
  event_bytes: ColumnType<string, never, never>;
  /**
   * How many transcript entries this run may store (V046).
   *
   * Per run because a long loop legitimately says more than a one-stage fix, and settable —
   * unlike the two totals above — because it is a configuration rather than an observation.
   */
  event_cap: Generated<number>;
  /** How many bytes of `body` and `payload` the transcript may store (V046). A `bigint`. */
  event_byte_cap: Generated<string>;
  /**
   * When either cap first refused an entry of this run's transcript (V046) — the answer to
   * *"was this transcript cut short?"* without reaching for the elision marker. Null on a run
   * that said everything it said. The trigger's.
   */
  events_elided_at: ColumnType<Date | null, never, never>;
  /**
   * How the pinned workflow says this run's pull request will land (V047,
   * [#300](https://github.com/NobuData/ouroboros/issues/300)).
   *
   * The DSL's `open_pr_automerge` `options.merge_method`, snapshotted at pin time — the source
   * of mockup 10's *will squash on merge* tag. A snapshot rather than a join for decision
   * **F8**'s reason: the workflow can be republished, renamed or deleted, and a closed run must
   * still answer for what it ran under. Null when the pinned terminal opens no pull request, and
   * the card then renders no tag rather than a default one.
   */
  merge_strategy: RunMergeStrategy | null;
  /**
   * The build job this run holds on the farm (V047, decision **R8**) — what the Resources card
   * renders as *"forge-02 reserved"*, by way of {@link BuildJobsTable.runner_id}.
   *
   * Nullable, and its absence is an omitted row rather than a placeholder. Constrained with
   * `organization_id`, so a run can only ever reserve a build job of its own workspace, and
   * released — not cascaded — when the job is deleted.
   */
  reserved_build_job_id: string | null;
  /**
   * The highest executor-side ordering hint this run has accepted (V049, AP.1).
   *
   * {@link RunEventsTable.seq} is the *server's* order and is assigned on arrival, so it can
   * never disagree with itself — which means it also cannot notice that two concurrent batches
   * arrived in the wrong order. This can, because it is the executor's own monotonic counter,
   * and a batch whose first hint does not exceed it is refused with both numbers rather than
   * reordered: renumbering a dense sequence AP.2's `?after=` pages by would change the
   * transcript under a reader's cursor.
   *
   * `0` on a run that has accepted no batch. Moved only by the ingestion contract, under the
   * same lock the append takes.
   */
  event_hint: Generated<number>;
  /**
   * How many times this run has reported its change-set (V049, AP.1).
   *
   * The counter {@link GuardrailEvaluationsTable.change_set_seq} is allocated from, which V048
   * stores and deliberately does not assign. From 1 on the first accepted
   * `PUT /internal/runs/:id/files`; a run standing at `0` has reported nothing, which is the
   * schema half of *"a run with no file changes triggers no evaluation"*.
   */
  change_set_seq: Generated<number>;
  /**
   * The playbook this run was launched through, or `null` (V072,
   * [#407](https://github.com/NobuData/ouroboros/issues/407)). A playbook's *run 9×* is the count
   * of runs carrying its id — there is no counter column. Set null when the playbook is deleted.
   */
  playbook_id: string | null;
  /**
   * When the retention sweep removed this run's transcript (V101,
   * [#482](https://github.com/NobuData/ouroboros/issues/482)) — written by `run_events_sweep()`
   * alone, only on a finished run. Null while the transcript is kept.
   */
  events_swept_at: ColumnType<Date | null, never, never>;
  /**
   * `live`, `simulated` or `seeded` — set once by the path that wrote the row (V141, DJ.1 #1313).
   * Inherited from the run where there is one; never updated, which is why its update type is
   * `never`.
   */
  origin: ColumnType<DataOrigin, DataOrigin | undefined, never>;
  /**
   * The queue item the run was opened from (V145, #91), or null for a run opened without one.
   * No foreign key: opening the run removes the item.
   */
  queue_item_id: ColumnType<string | null, string | null | undefined, never>;
  /**
   * How many times an engine worker has started this run (V147, #160) — the epoch every engine
   * write carries and a stale one is refused `409 fenced` against. 0 until the first start,
   * always 0 for a simulated or seeded run; never decreases.
   */
  exec_epoch: Generated<number>;
  /** The worker holding the current epoch, as it named itself (V147). Null until started. */
  exec_worker: ColumnType<string | null, string | null | undefined, string | null>;
  /**
   * When the worker holding the epoch was last heard from (V147) — start, heartbeat or
   * checkpoint. The run supervisor resubmits a run whose heartbeat is stale. A heartbeat alone
   * does not move {@link RunsTable.updated_at}.
   */
  exec_heartbeat_at: ColumnType<Date | null, Date | null | undefined, Date | null>;
  /** The 40-hex commit the run's working tree was cut from (V147); set once, then immutable. */
  exec_base_commit: ColumnType<string | null, string | null | undefined, string | null>;
  /** The interpreter's opaque resume state (V147): a JSON object of at most 64 KiB, or null. */
  exec_checkpoint: ColumnType<
    Record<string, unknown> | null,
    Record<string, unknown> | null | undefined,
    Record<string, unknown> | null
  >;
  /** When {@link RunsTable.exec_checkpoint} was last written (V147); null exactly when it is. */
  exec_checkpoint_at: ColumnType<Date | null, Date | null | undefined, Date | null>;
  /**
   * The user who confirmed the queue item this run was opened from (V151, #1310) — the co-author
   * of its commits and the actor of its push audit rows. Null for a run no person started.
   */
  started_by: ColumnType<string | null, string | null | undefined, string | null>;
  /**
   * The pool this run's `$default` build stages resolved to (V156, #1834) — pinned at the first
   * such submission so a later change of the workspace default does not move the run.
   */
  default_pool_id: ColumnType<string | null, string | null | undefined, string | null>;
  /**
   * What `issue_number` names (V160, #2114): `issue` by default, or `pull_request`. Set once at
   * open, which is why its update type is `never`.
   */
  subject_type: ColumnType<RunSubjectType, RunSubjectType | undefined, never>;
  /**
   * The mirrored pull request this run acted on (V160, #2114) — only a `pull_request` subject has
   * one, and it is how a pull request lists its runs. Set null if the mirror row is deleted.
   */
  pull_request_id: ColumnType<string | null, string | null | undefined, string | null>;
}

/**
 * `run_stages.status` — where one attempt at one stage is (V045,
 * [#298](https://github.com/NobuData/ouroboros/issues/298)).
 *
 * The `run_stages_status` CHECK. Three of the five are the stepper's node treatments —
 * `succeeded` is `✓` with a duration, `active` is `●`, `pending` is `○`. `failed` is an
 * attempt that ended badly, usually superseded by the next attempt of the same stage; and
 * `skipped` is a stage the path went around.
 */
export type RunStageStatus = "pending" | "active" | "succeeded" | "failed" | "skipped";

/** The five, in the order the CHECK declares them — what a DTO validates against. */
export const RUN_STAGE_STATUSES = [
  "pending",
  "active",
  "succeeded",
  "failed",
  "skipped",
] as const satisfies readonly RunStageStatus[];

/**
 * `run_stages.return_reason` — how the previous attempt ended (V045).
 *
 * Closed, and closed for a reason a widening has to respect: `run_stages.note` maps each word
 * to a phrase, so a word the migration's `case` has no phrase for composes a note that is
 * null. Adding one is a migration that edits the generated column, this union, and the array
 * below — in that order.
 */
export type RunStageReturnReason =
  | "failed_tests"
  | "failed_build"
  | "failed_checks"
  | "failed_review"
  | "gate_rejected"
  | "budget_exhausted"
  | "timed_out"
  | "errored";

/** The eight, in the order the CHECK declares them. */
export const RUN_STAGE_RETURN_REASONS = [
  "failed_tests",
  "failed_build",
  "failed_checks",
  "failed_review",
  "gate_rejected",
  "budget_exhausted",
  "timed_out",
  "errored",
] as const satisfies readonly RunStageReturnReason[];

/**
 * `run_stages.returned_from_kind` — what kind of node a loop edge left from (V045).
 *
 * The workflow DSL's node `type` with `flow` resolved into the two words §4.4 gives it, because
 * *gate* is the word the canvas prints, the code view prints and the stepper's note prints.
 */
export type RunStageReturnKind = "trigger" | "llm" | "infra" | "gate" | "decision" | "term";

/** The six, in the order the CHECK declares them. */
export const RUN_STAGE_RETURN_KINDS = [
  "trigger",
  "llm",
  "infra",
  "gate",
  "decision",
  "term",
] as const satisfies readonly RunStageReturnKind[];

/**
 * `ouroboros.run_stages` — one run of one workflow stage, one row per attempt (V045,
 * [#298](https://github.com/NobuData/ouroboros/issues/298), AO.1).
 *
 * The stage timeline mockup 10 draws, and the history `runs`' three current-stage columns
 * cannot hold: durations need two timestamps, `attempt 2/3` needs a row that knows attempt 1
 * happened, and the warn note is the record of a transition.
 *
 * **Decision R1 is structural here.** {@link RunStagesTable.note} is
 * `generated always … stored` over {@link RunStagesTable.attempt} and the three transition
 * columns, so PostgreSQL refuses any statement that supplies one — which is why its
 * `ColumnType` is read-only in both write positions rather than merely discouraged by a
 * comment.
 */
export interface RunStagesTable {
  id: Generated<string>;
  /**
   * The run this is the history of, and the whole of this row's tenancy — V029's choice, since
   * a stage has no meaning apart from its run and every read enters through one.
   */
  run_id: string;
  /**
   * The pinned workflow's DSL node id — `implement`, `checks-green`, `open-pr`.
   *
   * Held to the node-id slug shape and deliberately not a foreign key: a closed run must still
   * render its timeline under a workflow that has since been renamed or deleted (decision F8).
   */
  stage_key: string;
  /** The node title as the pinned version had it — a snapshot, so an old run reads as it read. */
  stage_label: string;
  /** Order within the pinned workflow, from 1. What orders the stepper. */
  position: number;
  /** Which try this is, from 1 — the `2` of `attempt 2/3`. */
  attempt: Generated<number>;
  status: Generated<RunStageStatus>;
  /** When this attempt began. Half of the computed duration; no column stores the answer. */
  started_at: Date | null;
  /** When this attempt ended. Null while it has not — `run_stages_clock`. */
  finished_at: Date | null;
  /**
   * The `/3` of `attempt 2/3` — the DSL's `limits.max_retries` **plus one**, snapshotted at
   * pin time. Null for a node that carries no `limits` object, which is every node that is
   * not an `llm`.
   */
  max_attempts: number | null;
  /** The stage's `limits.token_budget` at pin time — the `400k` of the Resources meter. */
  token_budget: number | null;
  /** The DSL node id a loop edge brought the run back from. One of three that arrive together. */
  returned_from_stage_key: string | null;
  returned_from_kind: RunStageReturnKind | null;
  return_reason: RunStageReturnReason | null;
  /**
   * The stepper's warn note — *"attempt 1 failed tests — loop returned from gate ↺"*.
   *
   * `ColumnType<string | null, never, never>` because the column is `generated always … stored`:
   * this service reads it and may never write it, in any role. Decision **R1** — a note that is
   * copy drifts from the run it describes; this one cannot. Null when there was no transition.
   */
  note: ColumnType<string | null, never, never>;
  /**
   * Which copy of its skill a skill-mode agent stage ran (V163, #2118) — null on any other
   * stage. `run_stages_skill_provenance`: a `repository` copy carries its path and blob id, a
   * `registry` copy its published version.
   */
  skill_slug: string | null;
  skill_source: RunStageSkillSource | null;
  skill_path: string | null;
  skill_blob: string | null;
  skill_version: number | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/** `run_stages.skill_source` — where a stage's skill came from (V163). */
export const RUN_STAGE_SKILL_SOURCES = ["repository", "registry"] as const;
/** One of {@link RUN_STAGE_SKILL_SOURCES}. */
export type RunStageSkillSource = (typeof RUN_STAGE_SKILL_SOURCES)[number];

/**
 * `ouroboros.run_stage_current` — where each run with stage history is, derived (V045).
 *
 * A **view**, one row per run that has any stages. The active stage if there is one —
 * `run_stages_one_active_idx` says there is at most one — else the stage the run got furthest
 * into, else the one it is about to enter. `stage_index` counts the distinct stages entered,
 * so three attempts at `implement` advance it once; `stage_total` counts the distinct stages
 * the run materialised.
 */
export interface RunStageCurrentView {
  run_id: string;
  /** `run_stages.id` of the row this answer came from. */
  run_stage_id: string;
  stage_key: string;
  stage_label: string;
  position: number;
  attempt: number;
  max_attempts: number | null;
  token_budget: number | null;
  status: RunStageStatus;
  note: string | null;
  started_at: Date | null;
  finished_at: Date | null;
  /** Distinct stages this run has entered — the `4` of `4/8`, and `0` before it enters one. */
  stage_index: number;
  /** Distinct stages this run materialised — the `8` of `4/8`. */
  stage_total: number;
}

/**
 * `ouroboros.runs_with_stage` — `runs`, with the stage meter resolved from history (V045).
 *
 * A **view**, and the amendment filed on [#64](https://github.com/NobuData/ouroboros/issues/64):
 * every column {@link RunsTable} has, with `stage_label`, `stage_index` and `stage_total`
 * answered from {@link RunStageCurrentView} where a run has stage history and from V008's
 * columns where it has none. A read moves onto it by changing one word and answers identically
 * for every run written before V045, which is what keeps mockup 02 rendering while those
 * columns are still there. Their removal is a later migration.
 *
 * Read-only, so every column is a plain type rather than {@link Generated} or {@link Stamped}.
 */
export interface RunsWithStageView {
  id: string;
  organization_id: string;
  github_repo_id: string;
  issue_number: number;
  issue_title: string;
  workflow_tag: string;
  model: string;
  status: RunStatus;
  stage_label: string;
  stage_index: number;
  stage_total: number;
  started_at: Date;
  finished_at: Date | null;
  pr_number: number | null;
  checks_passed: number | null;
  checks_total: number | null;
  created_at: Date;
  updated_at: Date;
  loop_seq: number;
  branch_name: string | null;
  workflow_version_pin: number | null;
  simulated: boolean;
  event_seq: number;
  event_bytes: string;
  event_cap: number;
  event_byte_cap: string;
  events_elided_at: Date | null;
  merge_strategy: RunMergeStrategy | null;
  reserved_build_job_id: string | null;
  event_hint: number;
  change_set_seq: number;
  playbook_id: string | null;
  events_swept_at: Date | null;
  /** `runs.origin` (V141). */
  origin: DataOrigin;
  /** `runs.queue_item_id` (V145). */
  queue_item_id: string | null;
  /** `runs.exec_epoch` (V147). */
  exec_epoch: number;
  /** `runs.exec_worker` (V147). */
  exec_worker: string | null;
  /** `runs.exec_heartbeat_at` (V147). */
  exec_heartbeat_at: Date | null;
  /** `runs.exec_base_commit` (V147). */
  exec_base_commit: string | null;
  /** `runs.exec_checkpoint` (V147). */
  exec_checkpoint: Record<string, unknown> | null;
  /** `runs.exec_checkpoint_at` (V147). */
  exec_checkpoint_at: Date | null;
  /** `runs.started_by` (V151). */
  started_by: string | null;
  /** `runs.default_pool_id` (V156). */
  default_pool_id: string | null;
  /** `runs.subject_type` (V160). */
  subject_type: RunSubjectType;
  /** `runs.pull_request_id` (V160). */
  pull_request_id: string | null;
}

/**
 * `run_events.actor` — the chip mockup 10's transcript draws (V046,
 * [#299](https://github.com/NobuData/ouroboros/issues/299), decision **R3**).
 *
 * The `run_events_actor` CHECK, and the console's six treatments: `plan` is the PLAN note,
 * `tool` is a TOOL row with its tag, `model` is the violet reasoning paragraph, `gate` is the
 * warn line a loop edge writes, `user` is a person steering, and `system` is the store
 * speaking for itself — which today is the elision marker and nothing else.
 */
export type RunEventActor = "plan" | "tool" | "model" | "gate" | "user" | "system";

/** The six, in the order the CHECK declares them — what a DTO validates against. */
export const RUN_EVENT_ACTORS = [
  "plan",
  "tool",
  "model",
  "gate",
  "user",
  "system",
] as const satisfies readonly RunEventActor[];

/**
 * `run_events.payload.hunks[].kind` — a diff line's treatment (V046, decision **R3**).
 *
 * Three, because the code view has three line treatments: context, deleted, added. Held by
 * `run_events_payload_hunks_typed`, which is a jsonpath rather than a CHECK expression because
 * a CHECK cannot hold a subquery — so widening this union is a migration that edits that path
 * as well.
 */
export type RunEventHunkKind = "ctx" | "del" | "add";

/** The three, in the order the console draws them. */
export const RUN_EVENT_HUNK_KINDS = [
  "ctx",
  "del",
  "add",
] as const satisfies readonly RunEventHunkKind[];

/**
 * `ouroboros.run_events` — mockup 10's agent transcript, as typed append-only rows (V046,
 * [#299](https://github.com/NobuData/ouroboros/issues/299), AO.2).
 *
 * The product's flight recorder: the artifact somebody reads when a run goes wrong at 3 a.m.,
 * and what every other card on the run page summarises. Three things about it are structural
 * rather than conventional, and all three show up in this interface.
 *
 * **Append-only.** `run_events_refuse_update()` refuses every UPDATE for every role including
 * the owner, so nothing here is writable after the insert — which is why the four `elided_*`
 * columns are `never` in both write positions rather than merely discouraged by a comment. The
 * one update the table permits is the cap's own, and the cap is not this service.
 *
 * **The database owns `seq`.** `run_events_append()` allocates it densely from
 * {@link RunsTable.event_seq}; a supplied value is accepted only if it continues the stream, so
 * it is `Generated` rather than required.
 *
 * **Decision R4.** {@link RunEventsTable.simulated} is raised to the run's own on insert, so a
 * value passed here can only ever be raised and never lowered, and a `model` entry that does
 * not name its model, stage and attempt is refused outright.
 */
export interface RunEventsTable {
  id: Generated<string>;
  /**
   * The run this is the transcript of, and the whole of this row's tenancy — V029's and V045's
   * choice, since an entry has no meaning apart from its run. ON DELETE CASCADE.
   */
  run_id: string;
  /**
   * The transcript's order, dense from 1 — the offset cursor `?after=` pages by.
   *
   * `Generated`: the database assigns it, and a supplied value that does not continue the
   * stream is refused rather than quietly re-based, because a cursor addressed by an offset
   * the store does not own is a reader that silently skips entries.
   */
  seq: Generated<number>;
  /**
   * When the entry happened — the `14:04:40` the transcript prints — as against
   * {@link RunEventsTable.received_at}, which is when it landed. The transcript is ordered by
   * `seq` rather than by this, so a clock that steps backwards cannot reorder a diff after the
   * edit that produced it.
   */
  ts: Generated<Date>;
  actor: RunEventActor;
  /**
   * The DSL node id this entry happened under, paired with {@link RunEventsTable.attempt}:
   * both set or both absent. Deliberately not a foreign key — a report can arrive before the
   * stage transition that created the row it names.
   */
  stage_key: string | null;
  attempt: number | null;
  /** The tag beside the TOOL chip — `read_file`, `edit_file`, `run_tests`. Only on `actor: tool`. */
  tool_tag: string | null;
  /**
   * The model this entry came from — `claude-fable-5`, the word the violet chip prints.
   * Required on a `model` entry (decision **R4**) and permitted elsewhere.
   */
  model_id: string | null;
  /** What the entry says. Unbounded in length; the run's byte cap is what bounds the transcript. */
  body: string | null;
  /**
   * Everything about the entry that is not a sentence: a diff's
   * `{file, hunks: [{kind, text}]}`, a test result, a progress fraction.
   *
   * `unknown` for the reason every other jsonb column in this mirror is: the shape varies by
   * entry type, and a type that claimed one would be claiming more than the column enforces.
   * What *is* enforced is {@link RunEventHunkKind} — a `hunks` key is held to the three kinds
   * the console can draw.
   */
  payload: unknown;
  /**
   * Decision **R4**'s watermark, per entry — the UI's overlay and the JSONL's field, read from
   * one column so the page and the export cannot disagree.
   *
   * `Generated` because the value written is not necessarily the value passed:
   * `run_events_append()` raises it to {@link RunsTable.simulated}, so a client cannot report
   * an unwatermarked entry into a simulated run. Raising it on an otherwise real run is
   * allowed, because that direction is a confession rather than a claim.
   */
  simulated: Generated<boolean>;
  /**
   * On the cap's elision marker, how many entries the transcript refused — and null on every
   * entry a run reported.
   *
   * `never` in both write positions: the four `elided_*` columns are the database's account of
   * its own refusal, and `run_events_append()` rejects an insert that carries any of them. A
   * marker somebody else could write is the product describing a hole that was never there.
   */
  elided_events: ColumnType<number | null, never, never>;
  /** On the marker, how many bytes those entries weighed. A `bigint`, so a `string`. */
  elided_bytes: ColumnType<string | null, never, never>;
  /** On the marker, the `ts` of the first entry the cap refused — the start of the hole. */
  elided_from: ColumnType<Date | null, never, never>;
  /** On the marker, the `ts` of the most recent one. The one figure on this table that moves. */
  elided_to: ColumnType<Date | null, never, never>;
  /** When the entry landed here, as against `ts`, which is when it happened. */
  received_at: ColumnType<Date, Date | undefined, never>;
}

/**
 * `ouroboros.run_events_jsonl` — one run's transcript as JSONL lines (V046).
 *
 * A **view**, and the shape mockup 10's **Raw JSONL ↗** streams: one row of
 * {@link RunEventsTable} to one line, in the field order `V046__run_event_store.sql`'s header
 * specifies, with null fields absent, UTC ISO 8601 timestamps and `payload` passed through in
 * `jsonb`'s canonical rendering.
 *
 * `run_id` and `seq` are columns rather than fields of the line, because the export is one
 * run's transcript: the run is the file's identity, and these two are what the export filters
 * and resumes on. Deliberately unordered — a caller orders by `seq`.
 *
 * The bytes are pinned by `ouroboros-db/tests/lib/run-events-jsonl.sql`, so a change to the
 * projection is a change to a fixture somebody has to read rather than a diff nobody notices.
 */
export interface RunEventsJsonlView {
  run_id: string;
  seq: number;
  /** The JSONL line, without its newline — the caller joins them. */
  line: string;
}

/**
 * `runs.merge_strategy` — how a run's pull request will land (V047,
 * [#300](https://github.com/NobuData/ouroboros/issues/300)).
 *
 * The workflow DSL's `merge_method` (`docs/WORKFLOW_DSL.md` §4.5), which is the vocabulary
 * because it is the one the pinned document wrote it in. The `runs_merge_strategy` CHECK.
 */
export type RunMergeStrategy = "squash" | "merge" | "rebase";

/** The three, in the order the CHECK declares them — what a DTO validates against. */
export const RUN_MERGE_STRATEGIES = [
  "squash",
  "merge",
  "rebase",
] as const satisfies readonly RunMergeStrategy[];

/**
 * `run_files.status` — what happened to a file of the change-set (V047).
 *
 * Git's own four words, and the `run_files_status` CHECK. Two of them are constrained against
 * the counts beside them: an `added` file has no deletions and a `deleted` one no additions,
 * because a file that did not exist before this run has no lines to have removed and one that
 * does not exist after it has none to have added.
 */
export type RunFileStatus = "added" | "modified" | "deleted" | "renamed";

/** The four, in the order the CHECK declares them. */
export const RUN_FILE_STATUSES = [
  "added",
  "modified",
  "deleted",
  "renamed",
] as const satisfies readonly RunFileStatus[];

/**
 * `ouroboros.run_files` — where each file of a run's change-set stands, now (V047,
 * [#300](https://github.com/NobuData/ouroboros/issues/300), AO.3).
 *
 * Mockup 10's *Changes so far* card, file rows. **The counts are cumulative and a report
 * replaces them**: an executor states where a file stands against the run's base, not the
 * delta since it last spoke, so a write is an upsert on `(run_id, path)` —
 *
 * ```ts
 * await db
 *   .insertInto("run_files")
 *   .values(reported)
 *   .onConflict((oc) =>
 *     oc.columns(["run_id", "path"]).doUpdateSet((eb) => ({
 *       additions: eb.ref("excluded.additions"),
 *       deletions: eb.ref("excluded.deletions"),
 *       status: eb.ref("excluded.status"),
 *       last_reported_at: eb.ref("excluded.last_reported_at"),
 *     })),
 *   )
 *   .execute();
 * ```
 *
 * — and never an addition, because a delta added to a cumulative row is a count that climbs
 * forever. The card's `3 files` and its totals are `count()` and `sum()` over these rows;
 * **no aggregate of them is stored** (decision **R8**).
 */
export interface RunFilesTable {
  id: Generated<string>;
  /** The run whose change-set this is, and the whole of this row's tenancy. Cascades. */
  run_id: string;
  /**
   * The repository-relative path, as the executor reports it —
   * `drivers/can/telemetry_buf.c`.
   *
   * Held relative and segment-clean by `run_files_path_is_relative`, because AO.4's
   * allowed-path rules are matched against this column and a rule written for `drivers/` is not
   * one anybody wrote for `/drivers/` or `app/../drivers/`.
   */
  path: string;
  /** Lines gained against the run's base — the `+38`. Cumulative: replaced, never added to. */
  additions: Generated<number>;
  /** Lines lost against the run's base — the `−12`. Cumulative, as `additions` is. */
  deletions: Generated<number>;
  status: RunFileStatus;
  /**
   * When the executor measured this row.
   *
   * There is no `updated_at` beside it: a report is the only thing that writes this table, so
   * the row's clock and the report's are one instant named once.
   */
  last_reported_at: Generated<Date>;
  /** When this file first entered the run's change-set. */
  created_at: Stamped;
}

/**
 * `ouroboros.run_commits` — the commits a run has made, in the order its card draws them
 * (V047, [#300](https://github.com/NobuData/ouroboros/issues/300), AO.3).
 *
 * A commit is immutable, so a **redelivered report is a no-op** rather than an update. The
 * table carries two unique keys — `(run_id, sha)`, the commit's identity, and `(run_id, seq)`,
 * its place in the list — so the write is an *untargeted* `onConflict(oc => oc.doNothing())`,
 * which covers both. A target names one key and the other then raises instead of doing nothing.
 */
export interface RunCommitsTable {
  id: Generated<string>;
  run_id: string;
  /**
   * The commit's name as reported — an abbreviation or the whole forty characters, both of
   * which name the same commit and render as the same seven-character chip. Lower-case hex.
   */
  sha: string;
  /** What the commit says. The card prints the first line; the column keeps what was reported. */
  message: string;
  /**
   * Where this commit sits in the run's list, from 1.
   *
   * The writer's order rather than the clock's: a rebase rewrites commit times, and a list that
   * reordered itself when the loop rebased would disagree with the branch it describes.
   */
  seq: number;
  /** When the commit was made, by git's clock. May disagree with {@link RunCommitsTable.seq}. */
  committed_at: Date;
  /** When the report carrying it landed — the gap from `committed_at` is ingestion lag. */
  reported_at: Generated<Date>;
}

/**
 * `pull_requests.state` — where a mirrored PR stands (V052, [#352](https://github.com/NobuData/ouroboros/issues/352)).
 *
 * Shared by rule: the host reports `open`, `merged` and `closed`, and the verification plane
 * refines an open PR into `verifying`, `blocked` and `armed`. `pull_requests_state_transition` holds
 * every write to V052's graph, and `merged` is terminal.
 */
export type PullRequestState = "open" | "verifying" | "blocked" | "armed" | "merged" | "closed";

/** The six, in the order `pull_requests_state` declares them. */
export const PULL_REQUEST_STATES = [
  "open",
  "verifying",
  "blocked",
  "armed",
  "merged",
  "closed",
] as const satisfies readonly PullRequestState[];

/**
 * `ouroboros.pull_requests` — a PR mirrored from its git host (V052, decision **V1**).
 *
 * The host owns the content: everything from `source_id` to `merged_by` is **sync-owned**, written
 * only by the SPI PR sync (AX.1, [#357](https://github.com/NobuData/ouroboros/issues/357)) and never
 * edited locally. Ouroboros owns `run_id` and `ticket_id`. The application role may insert and
 * update, never delete — a mirror leaves with its source.
 */
export interface PullRequestsTable {
  id: Generated<string>;
  organization_id: string;
  /** The git-host source it is mirrored from — `github`, `gitlab` or `custom`. */
  source_id: string;
  /** The host's number — `#514`. Unique per source. */
  external_number: number;
  /** The PR's page on the host. */
  external_url: string;
  /** Sync-owned. Changing it is an SPI call to the host; the next sync brings it back. */
  title: string;
  /** The branch it merges from. */
  head_branch: string;
  /** The branch it merges into. */
  base_branch: string;
  /** Lines added across the PR, as the host reports. `default 0`. */
  additions: Generated<number>;
  /** Lines deleted across the PR, as the host reports. `default 0`. */
  deletions: Generated<number>;
  /** Files changed across the PR, as the host reports. `default 0`. */
  changed_files: Generated<number>;
  /** When the host merged it — set exactly when `state` is `merged`. */
  merged_at: Date | null;
  /** The host login that merged it; only on a merged PR. */
  merged_by: string | null;
  /** See {@link PullRequestState}. `default 'open'`. */
  state: Generated<PullRequestState>;
  /** The loop that opened it — null until a loop opens one (AZ.5, #375). */
  run_id: string | null;
  /** The canonical ticket it closes. */
  ticket_id: string | null;
  created_at: Stamped;
  updated_at: Stamped;
  /**
   * Sync-owned. When the sync last asked the host about this PR and was answered (V066,
   * [#370](https://github.com/NobuData/ouroboros/issues/370)). Null until the first sync; moved by
   * a sync that found nothing changed, which leaves `updated_at` where it was.
   */
  synced_at: Date | null;
  /**
   * `live`, `simulated` or `seeded` — set once by the path that wrote the row (V141, DJ.1 #1313).
   * Inherited from the run where there is one; never updated, which is why its update type is
   * `never`.
   */
  origin: ColumnType<DataOrigin, DataOrigin | undefined, never>;
  /**
   * Whether the host holds it as a draft (V152, DI.3
   * [#1311](https://github.com/NobuData/ouroboros/issues/1311)) — sync-owned, written from the
   * host's PR on every sync, and set true by the draft publisher when it links a loop-opened PR to
   * its run. `default false`.
   */
  draft: Generated<boolean>;
  /**
   * `owner/name` of the repository the head branch lives in (V161, FQ.1
   * [#2114](https://github.com/NobuData/ouroboros/issues/2114)) — sync-owned. Anything but the
   * repository the PR targets (a fork, or null for a deleted fork or a row not synced since V161)
   * makes the PR read-only to a run.
   */
  head_repository: ColumnType<string | null, string | null | undefined, string | null>;
}

/**
 * One file of a revision's snapshot — the changed-files card's row, and one element of
 * `pr_revisions.files`. `ouroboros.pr_revision_files_valid()` holds the column to this shape.
 */
export interface PrRevisionFile {
  /** Repository-relative, non-blank, one entry per path. */
  path: string;
  /** Lines added, a whole number ≥ 0. */
  additions: number;
  /** Lines deleted, a whole number ≥ 0. */
  deletions: number;
}

/**
 * `ouroboros.pr_revisions` — one push to a PR (V052, decisions **V1** and **V4**): the page's
 * *Revision 1 · 2*.
 *
 * Unique by `(pr_id, revision_seq)` and by `(pr_id, head_sha)`. `pr_id`, `revision_seq`, `head_sha`
 * and `pushed_at` are frozen once written (`pr_revisions_history_frozen`); `files` and
 * `diff_excerpt` may still be filled in by a later sync.
 */
export interface PrRevisionsTable {
  id: Generated<string>;
  pr_id: string;
  /** Revision 1, 2 — the push's ordinal within the PR. */
  revision_seq: number;
  /** The head after the push, 7–40 lowercase hex. */
  head_sha: string;
  /** When the host saw the push. */
  pushed_at: Date;
  /**
   * The changed-files card's rows. Typed rather than `unknown` because a CHECK closes the shape;
   * written through `JSON.stringify`, as every jsonb write here is.
   */
  files: ColumnType<PrRevisionFile[], string | undefined, string>;
  /** A bounded diff sample — at most 16384 characters. */
  diff_excerpt: string | null;
  /** The run attempt whose commit this is (decision V4) — matched by sha, never asserted. */
  run_stage_id: string | null;
  created_at: Stamped;
}

/**
 * `pr_gate_results.verdict` — what a gate decided on one revision (V056,
 * [#353](https://github.com/NobuData/ouroboros/issues/353)).
 *
 * Six, not three: `waived` and `not_required` are policy (they satisfy the merge precondition but
 * are not `green`), and `unavailable` — no provider exists yet — is never `pending`, which is a
 * provider that exists and is evaluating.
 */
export type PrGateVerdict = "green" | "red" | "pending" | "waived" | "not_required" | "unavailable";

/** The six, in the order `pr_gate_results_verdict` declares them. */
export const PR_GATE_VERDICTS = [
  "green",
  "red",
  "pending",
  "waived",
  "not_required",
  "unavailable",
] as const satisfies readonly PrGateVerdict[];

/** The seven built-in `pr_gate_definitions.gate_key` values, in the card's order (V056). */
export const BUILT_IN_GATE_KEYS = [
  "build",
  "test_suite",
  "physical_hil",
  "diff_vs_plan",
  "secrets_license",
  "model_review",
  "human_approval",
] as const;

/** A built-in gate key. */
export type BuiltInGateKey = (typeof BUILT_IN_GATE_KEYS)[number];

/** `pr_gate_definitions.gate_key` — a built-in key, or `custom:<name>`. */
export type PrGateKey = BuiltInGateKey | `custom:${string}`;

/** `pr_gate_results.evidence_ref.kind` — `vote` and `approval` are reserved and refused until their tables land. */
export type PrGateEvidenceKind =
  "build_job" | "test_run" | "hil_measurement" | "guardrail_evaluation" | "vote" | "approval";

/** `pr_gate_results.evidence_ref` — exactly `{kind, id}` (`pr_gate_evidence_ref_shaped`). */
export interface PrGateEvidenceRef {
  kind: PrGateEvidenceKind;
  /** A lowercase uuid of a row in the PR's own workspace. */
  id: string;
}

/**
 * `ouroboros.pr_gate_definitions` — one gate a PR is held to (V056, decision **V2**), materialized
 * from the pinned workflow policy and org config by the gate engine (AX.2,
 * [#358](https://github.com/NobuData/ouroboros/issues/358)).
 *
 * `pr_id` and `gate_key` are frozen once written; `required`, `source`, `label` and `sort_order`
 * may move. Never deleted — a definition takes its results with it.
 */
export interface PrGateDefinitionsTable {
  id: Generated<string>;
  pr_id: string;
  gate_key: PrGateKey;
  /** Provenance — `standard-fix@v14 pin`, `org config`. */
  source: string;
  /** Counts toward `pr_gate_aggregate`'s denominator. `default true`. */
  required: Generated<boolean>;
  /** The card's order. `default 0`. */
  sort_order: Generated<number>;
  /** The card's row title — Build, Test suite. */
  label: string;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.pr_gate_results` — one evaluation of one gate on one revision (V056). **Append-only**
 * by grant: a re-evaluation is a new row, unique by `(definition_id, revision_id, evaluated_at)`.
 */
export interface PrGateResultsTable {
  id: Generated<string>;
  definition_id: string;
  revision_id: string;
  verdict: PrGateVerdict;
  /** The row's mono line — at most 512 characters, never blank. */
  evidence: string | null;
  /** The row the line was composed from, resolved in the PR's workspace at write. */
  evidence_ref: ColumnType<PrGateEvidenceRef | null, PrGateEvidenceRef | null | undefined, never>;
  evaluated_at: Generated<Date>;
  /** Which provider build said so — `gate-build@1.0.0`. */
  provider_version: string;
  created_at: Stamped;
}

/**
 * `ouroboros.pr_gate_results_latest` — the newest result per gate per revision (V056), with the
 * definition's columns beside it. The card's read. Read-only.
 */
export interface PrGateResultsLatestView {
  result_id: string;
  pr_id: string;
  revision_id: string;
  definition_id: string;
  gate_key: PrGateKey;
  label: string;
  required: boolean;
  sort_order: number;
  source: string;
  verdict: PrGateVerdict;
  evidence: string | null;
  evidence_ref: PrGateEvidenceRef | null;
  evaluated_at: Date;
  provider_version: string;
}

/** `pr_criteria.source` — decision **V6**'s provenance (V057). `extracted` is reserved for AZ.2 (#372). */
export type PrCriterionSource = "plan" | "manual" | "extracted";

/** `pr_criteria.status` (V057). `verified` needs evidence; `waived` exactly when `waiver_ref` is set. */
export type PrCriterionStatus = "unverified" | "verified" | "waived";

/** The three, in the order `pr_criteria_status` declares them. */
export const PR_CRITERION_STATUSES = [
  "unverified",
  "verified",
  "waived",
] as const satisfies readonly PrCriterionStatus[];

/** `pr_criteria_evidence.kind` — which typed reference an evidence row carries (V057). */
export type PrEvidenceKind =
  "test_case" | "hil_measurement" | "hunk" | "analysis_note" | "build_artifact";

/** The five, in the order `pr_criteria_evidence_kind` declares them. */
export const PR_EVIDENCE_KINDS = [
  "test_case",
  "hil_measurement",
  "hunk",
  "analysis_note",
  "build_artifact",
] as const satisfies readonly PrEvidenceKind[];

/**
 * `ouroboros.pr_criteria` — one quoted claim of the ticket and whether the PR meets it (V057,
 * [#354](https://github.com/NobuData/ouroboros/issues/354), decision **V6**): a row of mockup 12's
 * *Does the PR do what the ticket says?* matrix. Written by the criteria service (AX.3,
 * [#359](https://github.com/NobuData/ouroboros/issues/359)). `pr_id` is frozen.
 */
export interface PrCriteriaTable {
  id: Generated<string>;
  pr_id: string;
  /** The quoted claim — at most 1024 characters, never blank. */
  claim: string;
  source: PrCriterionSource;
  /** `default 'unverified'`. */
  status: Generated<PrCriterionStatus>;
  /** The AS.4 waiver, exactly when `waived` — one of the PR's own run. */
  waiver_ref: string | null;
  /** The matrix's order, ascending; ties break by `created_at`. `default 0`. */
  sort_order: Generated<number>;
  /** Who authored or confirmed it; null once the person is removed. */
  created_by: string | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.pr_criteria_evidence` — one typed reference showing a criterion holds (V057). Exactly
 * the reference columns of `kind` are set, each resolved at write; never updated.
 */
export interface PrCriteriaEvidenceTable {
  id: Generated<string>;
  criterion_id: string;
  kind: PrEvidenceKind;
  test_case_id: string | null;
  hil_measurement_id: string | null;
  test_artifact_id: string | null;
  /** `hunk` and `analysis_note`: a revision of the criterion's PR. */
  revision_id: string | null;
  /** `hunk`: a path in the revision's files snapshot. */
  hunk_path: string | null;
  hunk_line_start: number | null;
  hunk_line_end: number | null;
  /** The composed mono line the matrix renders — at most 512 characters. */
  display_text: string;
  created_at: Stamped;
}

/** `pr_thread_entries.author_kind` (V057) — who wrote a review-thread entry. */
export type PrThreadAuthorKind = "model" | "policy_bot" | "human";

/** `pr_thread_entries.tag` (V057) — the chip beside the author. */
export type PrThreadTag = "self-review" | "second opinion" | "policy";

/**
 * `ouroboros.pr_thread_entries` — one entry of a PR's review thread (V057,
 * [#354](https://github.com/NobuData/ouroboros/issues/354)), read by the PR page (AX.5,
 * [#361](https://github.com/NobuData/ouroboros/issues/361)). What was said is fixed; only the
 * one-way lifecycle (`blocking` → `resolved` with its reply) moves.
 */
export interface PrThreadEntriesTable {
  id: Generated<string>;
  pr_id: string;
  /** The revision the entry was about — `second opinion · rev 1`. Null for a PR-wide entry. */
  revision_id: string | null;
  author_kind: PrThreadAuthorKind;
  /** An Ouroboros user — human entries only. */
  author_id: string | null;
  /** The mono label — `claude-fable-5`, `ouroboros policy bot`. */
  author_name: string;
  tag: PrThreadTag;
  body: string;
  blocking: Generated<boolean>;
  resolved: Generated<boolean>;
  /** The resolving reply — `Addressed in attempt 4 — …`. */
  resolution_body: string | null;
  /** R4's watermark: required on a model entry until AZ.1 (#371). */
  simulated: Generated<boolean>;
  created_at: Stamped;
}

/** `pr_approvals.state` (V065) — where a human-approval slot stands. */
export type PrApprovalState = "requested" | "approved" | "declined";

/** `pr_approvals.host_request` (V065) — how the optional SPI `requestReview` landed. */
export type PrApprovalHostRequest = "requested" | "unsupported" | "failed";

/**
 * `ouroboros.pr_approvals` — one human-approval slot of a PR (V065, AX.5,
 * [#361](https://github.com/NobuData/ouroboros/issues/361), decision **V5**): opened by *Request
 * human review*, answered once by an approve or a decline. At most one open slot per PR; the open
 * slot is the PR's needs-you item. `pr_approvals_lifecycle` freezes an answered slot.
 */
export interface PrApprovalsTable {
  id: Generated<string>;
  pr_id: string;
  state: Generated<PrApprovalState>;
  requested_revision_id: string | null;
  requested_by: string | null;
  requested_at: Generated<Date>;
  /** The git-host login asked, set with {@link PrApprovalsTable.host_request}. */
  host_reviewer: string | null;
  host_request: PrApprovalHostRequest | null;
  /** The host's refusal, at most 512 characters. */
  host_detail: string | null;
  /** The revision the reviewer answered on — the gate honours the answer only while it is the latest. */
  decided_revision_id: string | null;
  decided_by: string | null;
  decided_at: Date | null;
  /** The reviewer's note — required on a decline, at most 2000 characters. */
  note: string | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.pr_loop_returns` — one *Return to loop* of a PR (V065, AX.5,
 * [#361](https://github.com/NobuData/ouroboros/issues/361), decision **V5**): the AP.4 correction
 * round it queued, the revision and gates whose evidence the steer carried, and the attempt the
 * next revision is expected from. Appended, never edited; one row per control.
 */
export interface PrLoopReturnsTable {
  id: Generated<string>;
  pr_id: string;
  revision_id: string | null;
  control_id: string;
  gate_keys: string[];
  expected_stage_key: string | null;
  expected_attempt: number | null;
  requested_by: string | null;
  created_at: Stamped;
}

/**
 * `guardrail_evaluations.check` — which of the card's four rows a verdict is (V048, decision
 * **R5**).
 *
 * The vocabulary mockup 10's **Guardrails** card draws a sentence for, and `guardrail_evaluations_check`
 * is what keeps it closed: the card has a line for each of these and none for a fifth.
 */
export type GuardrailCheck = "allowed_paths" | "ci_config" | "secrets" | "review_required";

/**
 * Whether a failed guardrail check stops the run — `guardrail_modes.mode` and
 * `guardrail_evaluations.mode` (V148, [#315](https://github.com/NobuData/ouroboros/issues/315),
 * AR.1 decision 1).
 *
 * `block`: a fail sets `needsHuman` on the change-set answer and the executor halts the stage.
 * `warn`: a fail is drawn on the Guardrails card in a warn tone and the run carries on. A check a
 * workspace never chose a mode for is `block`.
 */
export type GuardrailMode = "block" | "warn";

/** The four, in the order the card draws them and the CHECK declares them. */
export const GUARDRAIL_CHECKS = [
  "allowed_paths",
  "ci_config",
  "secrets",
  "review_required",
] as const satisfies readonly GuardrailCheck[];

/**
 * `guardrail_evaluations.verdict` — what a check decided (V048).
 *
 * `not_applicable` is the mockup's `○` — *Human review not required (auto-merge eligible)* —
 * and is a **third** answer rather than a pass, because *this did not apply to you* and *you
 * were checked and were fine* are different things to tell somebody. `pending` is a check that
 * has been scheduled and has not answered, which is what the card draws while a change-set is
 * being evaluated.
 */
export type GuardrailVerdict = "pass" | "fail" | "not_applicable" | "pending";

/** The four, in the order the CHECK declares them. */
export const GUARDRAIL_VERDICTS = [
  "pass",
  "fail",
  "not_applicable",
  "pending",
] as const satisfies readonly GuardrailVerdict[];

/**
 * `guardrail_evaluations.evidence` — where, and by which rule. **Never what.**
 *
 * The one jsonb column in this mirror that is typed rather than `unknown`, and the reason is
 * the reverse of every other one's: this column's shape is not a convention the database
 * leaves open, it is a **closed key set enforced by CHECK** (decision **R5**). There is no
 * `value`, no `match` and no `matched_text`, because a field a secret could be placed in is a
 * field a secret will one day be placed in — and each key that *is* here is typed and shaped,
 * so a credential cannot wear one of their names either.
 *
 * Widening this interface without widening
 * `guardrail_evaluations_evidence_closed_keys` produces a type that compiles and a row
 * PostgreSQL refuses, which is the drift this file exists to prevent — and here the refusal is
 * the point rather than the accident.
 */
export interface GuardrailEvidence {
  /** The offending file, repository-relative — the same grammar {@link RunFilesTable.path} is held to. */
  path?: string;
  /** The line within it, from 1. A number, which is a place a secret cannot go. */
  line?: number;
  /** The rule that fired, from the ruleset's own vocabulary — `aws-access-key-id`. */
  rule_id?: string;
  /** The allowed-path pattern that decided it — `drivers/can/**`. */
  glob?: string;
  /** The sentence a person reads. Bounded, because evidence is a pointer and not a report. */
  detail?: string;
}

/**
 * `ouroboros.guardrail_evaluations` — the Guardrails card's verdicts, with evidence (V048,
 * [#301](https://github.com/NobuData/ouroboros/issues/301), AO.4, decision **R5**).
 *
 * **History, not state.** A run reports its change-set many times and each report re-runs the
 * four checks, so rows accumulate and {@link RunGuardrailsLatestView} is what the card reads.
 * The table is append-only to this service by grant — a re-evaluation is a new row, which is
 * what makes *latest* mean anything and what keeps *fail → fixed → pass* recoverable — so
 * there is no `Updateable` counterpart to {@link NewGuardrailEvaluation}.
 *
 * `check` is the database's own spelling of a reserved word. Kysely quotes identifiers, so it
 * needs no special handling here; it is named `check` because the issue, the API and the card
 * all say the word out loud.
 */
export interface GuardrailEvaluationsTable {
  id: Generated<string>;
  /** The run these checks judged, and the whole of this row's tenancy. Cascades. */
  run_id: string;
  check: GuardrailCheck;
  verdict: GuardrailVerdict;
  /** Where and by which rule — never what. See {@link GuardrailEvidence}. */
  evidence: GuardrailEvidence | null;
  /**
   * The version of the ruleset that produced this verdict — `v3` for the secrets ruleset.
   *
   * What makes a re-run comparable: the same diff under a newer ruleset is the explanation for
   * a verdict that changed while the code did not. Null where the check has no ruleset of its
   * own, which {@link GuardrailEvaluationsTable.policy_ref} already versions.
   */
  ruleset_version: string | null;
  /**
   * The pinned workflow version the policy was read from — the `14` of *standard-fix v14*.
   *
   * A deliberate second copy of {@link RunsTable.workflow_version_pin}: a verdict is
   * answerable for the policy **it applied**, and reading the run's pin at render time would
   * answer a question about the run when the question was about the evaluation. The slug half
   * stays on `runs.workflow_tag`, so the card's footer is composed from the two.
   */
  policy_ref: number | null;
  /** When the checks ran, and what the card's *latest* is the max of. */
  evaluated_at: Generated<Date>;
  /**
   * Which report of the change-set was judged.
   *
   * Null when the evaluation was not of a numbered report — `review_required` is a policy
   * question that can be answered before a run has changed a file.
   */
  change_set_seq: number | null;
  /**
   * The workspace's mode for this check when the verdict was made (V148, #315) — a snapshot, so
   * a later change of mode does not rewrite history. Defaults to `block`, which is also what
   * every row written before V148 reads.
   */
  mode: Generated<GuardrailMode>;
}

/**
 * `ouroboros.guardrail_modes` — a workspace's block-or-warn choice for one guardrail check (V148,
 * [#315](https://github.com/NobuData/ouroboros/issues/315), AR.1 decision 1).
 *
 * One row per check a workspace has chosen a mode for; **a check with no row is `block`**. Stored
 * and re-stored by `PATCH /api/v1/settings/guardrails` (no `delete` grant), read by the guardrail
 * evaluator, which stamps {@link GuardrailEvaluationsTable.mode}.
 */
export interface GuardrailModesTable {
  /** The workspace. Cascades. */
  organization_id: string;
  /** Which check — V048's vocabulary. */
  check: GuardrailCheck;
  /** What a fail of it does. */
  mode: Generated<GuardrailMode>;
  /** Who last set it, or null (removed person, or a seeded row). */
  updated_by: string | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.v_run_guardrails_latest` — the latest verdict per check per run (V048).
 *
 * A **view**, and the Guardrails card's read: exactly four rows for a fully evaluated run
 * however many times its change-set was reported. The rows it passes over stay in
 * {@link GuardrailEvaluationsTable}, which is the point of the pair.
 *
 * Read-only, so every column is a plain type rather than {@link Generated}.
 */
export interface RunGuardrailsLatestView {
  id: string;
  run_id: string;
  check: GuardrailCheck;
  verdict: GuardrailVerdict;
  evidence: GuardrailEvidence | null;
  ruleset_version: string | null;
  policy_ref: number | null;
  evaluated_at: Date;
  change_set_seq: number | null;
  /** The mode the latest verdict was made under (V148, #315). */
  mode: GuardrailMode;
}

/**
 * `ouroboros.guardrail_exceptions_live` — a run's allow-once grants that may still be consumed
 * (V096, [#459](https://github.com/NobuData/ouroboros/issues/459), decision **X3**).
 *
 * A **view** over `guardrail_exceptions`: unused, unrevoked and unexpired. AP.3 reads it per run
 * and spends a grant through `ouroboros.guardrail_exception_consume(id, evaluation)`, which is
 * the only write it makes — never an update of its own.
 */
export interface GuardrailExceptionsLiveView {
  id: string;
  organization_id: string;
  run_id: string;
  /** What the grant permits — `boot/rollback_flag.c`, never `boot/**`. */
  path_glob: string;
  granted_by: string | null;
  /** The decision item that authorised the grant. */
  granted_via: string;
  expires_at: Date;
  created_at: Date;
}

/**
 * `ouroboros.guardrail_exceptions` — allow-once grants (V096,
 * [#459](https://github.com/NobuData/ouroboros/issues/459), decision **X3**). BN.2's executor
 * ([#462](https://github.com/NobuData/ouroboros/issues/462)) inserts one when a person presses
 * **Allow once**; AP.3 spends it. One run, one narrow glob, granted through a decision item, within
 * the workspace's TTL — the table's trigger refuses anything wider.
 */
export interface GuardrailExceptionsTable {
  id: Generated<string>;
  organization_id: string;
  run_id: string;
  /** `boot/rollback_flag.c`, never `boot/**`. */
  path_glob: string;
  /** Required when written; null once the person is deleted. */
  granted_by: string | null;
  /** The decision item that authorised the grant. */
  granted_via: string;
  expires_at: Date;
  used_at: Date | null;
  used_by_evaluation: string | null;
  revoked_at: Date | null;
  revoked_by: string | null;
  created_at: Generated<Date>;
}

/**
 * `run_controls.kind` — which control was asked for (V048, decision **R6**).
 *
 * The page head's toggle and red button, and the box under the transcript. AP.4
 * ([#306](https://github.com/NobuData/ouroboros/issues/306)) gates `abort` behind a typed
 * confirmation; the row is the record of the decision rather than of the dialog.
 */
export type RunControlKind = "pause" | "resume" | "abort" | "steer";

/** The four, in the order the CHECK declares them. */
export const RUN_CONTROL_KINDS = [
  "pause",
  "resume",
  "abort",
  "steer",
] as const satisfies readonly RunControlKind[];

/**
 * `run_controls.state` — where a control has got to (V048, decision **R6**).
 *
 * What lets the console say *acknowledged*, *sent* and *no response* and mean all three
 * instead of rendering them as one success. The machine is forward-only and its terminal
 * states are immutable, enforced by `run_controls_transition()` rather than by this service:
 *
 * ```
 * pending   → delivered | expired | rejected
 * delivered → acked     | expired
 * ```
 */
export type RunControlState = "pending" | "delivered" | "acked" | "expired" | "rejected";

/** The five, in the order the CHECK declares them. */
export const RUN_CONTROL_STATES = [
  "pending",
  "delivered",
  "acked",
  "expired",
  "rejected",
] as const satisfies readonly RunControlState[];

/**
 * `ouroboros.run_controls` — the durable, ack-tracked control queue (V048,
 * [#301](https://github.com/NobuData/ouroboros/issues/301), AO.4, decision **R6**).
 *
 * *Abort* is needed exactly when an executor is wedged, which is when a synchronous RPC fails
 * — so a control is a row rather than a call. **A duplicate submission is a no-op**: a writer
 * supplies an idempotency key and conflicts on it, so two presses of *Pause loop*, or the
 * retry of a request whose response was lost, are one control.
 *
 * ```ts
 * await db
 *   .insertInto("run_controls")
 *   .values(submitted)
 *   .onConflict((oc) => oc.columns(["run_id", "idempotency_key"]).doNothing())
 *   .execute();
 * ```
 *
 * **Every write of this table lands in `audit_events`,** written by the database rather than
 * by `AuditService` — see the migration's header for why that amends V022's rule — and the
 * body cannot contain {@link RunControlsTable.payload}, because it has four fields and none of
 * them is a string the steer text could be put in.
 *
 * An `update` is how a control moves along and is the only reason this table has one. What it
 * may move is `state`, `delivered_at`, `acked_at` and `ack_detail`; everything that describes
 * what was *asked* is fixed at insert, and a terminal row refuses every update at all.
 */
export interface RunControlsTable {
  id: Generated<string>;
  /** The run being controlled, and the whole of this row's tenancy. Cascades. */
  run_id: string;
  kind: RunControlKind;
  /**
   * The steering text, and null for every other kind — held to that by
   * `run_controls_payload_belongs_to_steer`.
   *
   * Structurally absent from the audit body: what is recorded there is `has_payload`, a
   * boolean.
   */
  payload: string | null;
  /** Where the control has got to. Every row starts at `pending`. */
  state: Generated<RunControlState>;
  /**
   * Who asked — `"user".id`, `on delete set null`.
   *
   * Null for a control nobody asked for, and set-null rather than cascade because removing a
   * person must not remove the record of the run they aborted.
   */
  requested_by: string | null;
  requested_at: Generated<Date>;
  /** When the control reached the executor. Set for `delivered` and `acked`, null for `pending` and `rejected`. */
  delivered_at: Date | null;
  /** When the executor answered. Set for exactly the `acked` rows. */
  acked_at: Date | null;
  /**
   * The TTL, set at insert.
   *
   * Required — and deliberately not defaulted in the database: how long a control is worth
   * delivering is this service's policy and differs by kind, but a control with no expiry
   * could sit `pending` for ever and be invisible to the sweep, which is the failure the TTL
   * exists for.
   */
  expires_at: Date;
  /**
   * What the ack said — *"steering applied to attempt 2"* — or why the control was refused.
   *
   * The executor's own sentence, and therefore the one field of this row the audit body
   * deliberately does not carry.
   */
  ack_detail: string | null;
  /**
   * The caller's name for this submission.
   *
   * `Generated` because the database supplies a fresh uuid when a writer does not: *"I did not
   * say this was a retry"* is a key that collides with nothing, where a null would be a key
   * that guarantees nothing at all.
   */
  idempotency_key: Generated<string>;
  /**
   * The steer's explicit *remember this* flag (V050, the #412 amendment on
   * [#306](https://github.com/NobuData/ouroboros/issues/306), decision **K5**).
   *
   * Steer-only (`run_controls_remember_belongs_to_steer`), false unless set, and frozen at
   * insert with the rest of what was asked. Only a flagged steer becomes a fact candidate, and
   * the candidate still lands `awaiting review`: the flag is a hint, not a confirmation.
   */
  remember: Generated<boolean>;
  /**
   * A **correction round** (V061, [#332](https://github.com/NobuData/ouroboros/issues/332),
   * decision **T6**): the steer's text goes into the planning context, and the executor then
   * starts the current stage's next attempt. Steer-only, false unless set, frozen at insert.
   */
  retry_stage: Generated<boolean>;
}

/**
 * `run_ingest_receipts.operation` — which of the ingestion contract's idempotency-keyed writes
 * a receipt answers for (V049, AP.1; V147 added `run.finish` for #160).
 *
 * The `run_ingest_receipts_operation` CHECK, and the six operations `openapi.internal.yaml`
 * publishes under `/internal/runs`. It is part of the idempotency key, so an executor that
 * numbers its submissions from one *per kind* — the obvious thing to do — does not have its
 * first event batch answered with its first stage transition's result.
 */
export type RunIngestOperation =
  | "run.create"
  | "run.stage_transition"
  | "run.events"
  | "run.files"
  | "run.commits"
  | "run.resources"
  | "run.finish"
  | "run.push_result"
  | "run.pull_request";

/** The nine, in the order the contract performs them — what a DTO validates and a test iterates. */
export const RUN_INGEST_OPERATIONS = [
  "run.create",
  "run.stage_transition",
  "run.events",
  "run.files",
  "run.commits",
  "run.resources",
  "run.finish",
  "run.push_result",
  "run.pull_request",
] as const satisfies readonly RunIngestOperation[];

/**
 * `ouroboros.run_ingest_receipts` — one row per answered ingestion submission (V049, AP.1,
 * [#303](https://github.com/NobuData/ouroboros/issues/303)).
 *
 * The ledger behind *"replaying any write with the same idempotency key is a no-op that
 * returns the original result"*. A **receipt** rather than a natural key, because four of the
 * six operations have no key a caller could supply: opening a run has no natural identity, a
 * stage transition moves a row that already exists, an event batch is numbered by
 * `run_events_append()`, and a change-set report is idempotent in its rows and emphatically
 * not in the evaluation it triggers.
 *
 * {@link RunIngestReceiptsTable.request_digest} is what makes a stored response safe: a key
 * reused with a *different* body is refused rather than answered with the first body's
 * result, which is recoverable because the caller still holds the report.
 */
export interface RunIngestReceiptsTable {
  id: Generated<string>;
  /**
   * The workspace the key is unique within.
   *
   * Resolved by the contract from a row the caller named — the ticket a run opens for, or the
   * run itself — and never from a field of the request, which is AD.3's rule for this whole
   * channel.
   */
  organization_id: string;
  /**
   * The run this submission was about.
   *
   * Deliberately *not* part of the key: a replayed create must collide with the first create,
   * whose run id is exactly what the replay is asking for.
   */
  run_id: string;
  /** Which of the six. Part of the key. */
  operation: RunIngestOperation;
  /** The caller's name for this submission. Required and undefaulted, unlike a control's. */
  idempotency_key: string;
  /** SHA-256 of the canonical request, lower-case hex — `run_ingest_receipts_request_digest_shape`. */
  request_digest: string;
  /**
   * The answer exactly as it was first given, returned verbatim on a replay.
   *
   * `unknown` on the way out for the reason every `jsonb` column here is: what shape it holds
   * is the operation's, and a reader narrows it where it knows which operation it asked
   * about.
   */
  response: unknown;
  created_at: Stamped;
}

/**
 * `queue_items.effort` — the five size chips mockup 02 renders (V009, decision F9).
 *
 * Stored lower-case, which is the class name the UI stamps, and held to these five by
 * `queue_items_effort`.
 */
export type QueueEffort = "xs" | "s" | "m" | "l" | "xl";

/** The same five, smallest first — what a DTO would validate against and a test iterates. */
export const QUEUE_EFFORTS = ["xs", "s", "m", "l", "xl"] as const satisfies readonly QueueEffort[];

/**
 * `queue_items.workflow_pin_reason` — why the queued workflow claimed the issue (V032,
 * [#143](https://github.com/NobuData/ouroboros/issues/143)).
 *
 * One word per rung of R.1's resolution order, which `workflows/trigger.evaluation.ts` documents
 * and decides:
 *
 *   * `explicit` — the request named the workflow, and a person's choice wins over any predicate.
 *   * `predicate` — exactly one active workflow's trigger matched.
 *   * `most_specific` — several matched, and one carried strictly the most conditions.
 *   * `alphabetical` — the most specific tied, and the lowest slug won.
 *   * `suggested` — nothing matched, so the estimate's own suggestion stood.
 */
export type QueueWorkflowPinReason =
  "explicit" | "predicate" | "most_specific" | "alphabetical" | "suggested";

/** The five, in resolution order — what the CHECK declares and a test iterates. */
export const QUEUE_WORKFLOW_PIN_REASONS = [
  "explicit",
  "predicate",
  "most_specific",
  "alphabetical",
  "suggested",
] as const satisfies readonly QueueWorkflowPinReason[];

/**
 * `ouroboros.queue_items` — the ordered, estimable per-workspace issue queue (V009,
 * [#65](https://github.com/NobuData/ouroboros/issues/65)).
 *
 * The read-model behind mockup 02's *Up next in queue* card and its *Queued issues* stat.
 * Ordering is total and enforced; density is the writer's convention. The writes — reorder,
 * remove — are the issues screen's ([#73](https://github.com/NobuData/ouroboros/issues/73)).
 */
export interface QueueItemsTable {
  id: Generated<string>;
  /** Owning workspace. Leads both unique keys. */
  organization_id: string;
  /** Repository the issue lives in, held to this workspace by `queue_items_repo_in_organization`. */
  github_repo_id: string;
  issue_number: number;
  issue_title: string;
  effort: QueueEffort;
  /**
   * The workflow the issue is queued under — a slug, opaque by decision **F8**. Since R.1
   * ([#143](https://github.com/NobuData/ouroboros/issues/143)) it is also the slug half of the
   * pin, with {@link QueueItemsTable.workflow_version} the version half: V032 explains why there
   * is no separate `workflow_slug` column.
   */
  workflow_tag: string;
  /**
   * The version of {@link QueueItemsTable.workflow_tag} in force when the issue was queued — the
   * pin T.6 will execute (V032).
   *
   * `null` when that workflow had nothing published to pin, and on every row queued before R.1.
   * A later publish does not move it.
   */
  workflow_version: number | null;
  /**
   * Why that workflow claimed the issue, or `null` for a row queued before R.1 (V032). Never
   * `null` when {@link QueueItemsTable.workflow_version} is set —
   * `queue_items_workflow_version_reasoned`.
   */
  workflow_pin_reason: QueueWorkflowPinReason | null;
  /**
   * The playbook this issue was launched through, or `null` (V072,
   * [#407](https://github.com/NobuData/ouroboros/issues/407)) — a playbook of the same workspace,
   * set null when the playbook is deleted. The run that claims the item inherits it.
   */
  playbook_id: string | null;
  /**
   * Place in the queue; `1` is next.
   *
   * Unique within the workspace and **deferrable**, so a reorder swaps two positions inside
   * one transaction without ceremony. Density is a convention, not a constraint.
   */
  position: number;
  /**
   * Expected minutes of autonomous work, or null for **not estimated** — which is not zero.
   *
   * The *Queued issues* stat is `sum(est_minutes)`, and `sum` skips the nulls without being
   * asked. A card rendering this must not read an absent estimate as no work.
   */
  est_minutes: number | null;
  /** When the issue joined the queue — not `created_at`, which is when the row appeared. */
  enqueued_at: Generated<Date>;
  created_at: Stamped;
  updated_at: Stamped;
  /**
   * The lease an engine worker holds on the item (V145, #91) — all five set together, or none.
   * An item whose lease has run out is claimable again; nothing clears the columns but the next
   * claim, and opening a run from the item removes it.
   */
  claimed_at: ColumnType<Date | null, Date | null | undefined, Date | null>;
  /** When the lease runs out. */
  claim_expires_at: ColumnType<Date | null, Date | null | undefined, Date | null>;
  /** The worker holding the lease, as it named itself. */
  claimed_by: ColumnType<string | null, string | null | undefined, string | null>;
  /** The lease's secret, which opening a run from the item must present. */
  claim_token: ColumnType<string | null, string | null | undefined, string | null>;
  /** The claim's idempotency key — a replay answers this item rather than taking another. */
  claim_key: ColumnType<string | null, string | null | undefined, string | null>;
  /**
   * When a member holding `can_approve_loops` made the item claimable by a live run (V146,
   * [#1312](https://github.com/NobuData/ouroboros/issues/1312)) — null until then, and on every
   * row queued before V146: the claim skips it with `needs_confirmation`.
   */
  confirmed_at: ColumnType<Date | null, Date | null | undefined, Date | null>;
  /** Who confirmed it, or null once that user is deleted (the time is kept). */
  confirmed_by: ColumnType<string | null, string | null | undefined, string | null>;
  /**
   * What `issue_number` names (V160, #2114): `issue` by default, or `pull_request`. Set at
   * enqueue and never changed.
   */
  subject_type: ColumnType<RunSubjectType, RunSubjectType | undefined, never>;
  /** The mirrored pull request the item is queued against — set exactly for a `pull_request`. */
  pull_request_id: ColumnType<string | null, string | null | undefined, never>;
}

/**
 * A run-scoped credential a stage harness presents to the Anthropic Messages facade (V140,
 * DH.2 [#1303](https://github.com/NobuData/ouroboros/issues/1303)).
 *
 * The token is never stored — only its sha-256 — and every column but `revoked_at` and the
 * reconciliation pair is fixed at minting.
 */
export interface HarnessCredentialsTable {
  id: Generated<string>;
  organization_id: string;
  run_id: string;
  stage: string;
  alias: string;
  attempt: Generated<number>;
  /** sha-256 of the token, 32 bytes. */
  token_hash: Buffer;
  created_at: Stamped;
  expires_at: Date;
  revoked_at: Date | null;
  /** The harness's per-model totals beside the recorded usage, with the differences. */
  reconciliation: Record<string, unknown> | null;
  reconciled_at: Date | null;
}

/** What a `token_usage` row is attributed to (V139) — the four owners of an invocation. */
export type TokenUsageSubjectKind =
  | "run"
  | "copilot_session"
  | "dry_run"
  | "investigation"
  /** A sizing call (V144, #123): the GitHub issue, ticket or draft the estimator sized. */
  | "estimate";

/**
 * `ouroboros.token_usage` — the append-only token spend ledger (V010,
 * [#66](https://github.com/NobuData/ouroboros/issues/66)).
 *
 * One row per call, not one row per workspace: decision **F10** — totals are aggregates over
 * events, because a stored total drifts the moment anything is corrected. Read through
 * {@link TokenUsageDailyView} rather than directly; this interface is here so the mirror
 * describes the table the view is over.
 */
export interface TokenUsageTable {
  id: Generated<string>;
  /** Who is billed. Leads the b-tree index. */
  organization_id: string;
  /** The run that incurred the spend, or null for usage no run caused — planning, triage, chat. */
  run_id: string | null;
  /** Who was paid, folded lower-case so `count(distinct provider)` counts providers rather than spellings. */
  provider: string;
  /** Model identifier as recorded, opaque and unfolded — the same shape as `runs.model`. */
  model: string;
  tokens_in: number;
  /** Output tokens. Kept apart from `tokens_in` because every provider prices the two differently. */
  tokens_out: number;
  /**
   * Cost in cents, or null for **unpriced** — never `0`, which would claim the call was free.
   *
   * `numeric(14, 4)`, and therefore a **string**: `pg` hands numerics back as text rather than
   * lose the precision the column exists to keep. Anything doing arithmetic on it either does
   * the arithmetic in SQL or converts deliberately, which is the trade the type states.
   */
  cost_cents: string | null;
  /** When the spend happened — what the day is computed from. Not `created_at`, which is when the row appeared. */
  occurred_at: Generated<Date>;
  /**
   * Which routed kind of work this call served — `task_kinds.name` as the router placed it
   * (V020, [#192](https://github.com/NobuData/ouroboros/issues/192), decision M7).
   *
   * Plain text and deliberately **no foreign key**, on V008's decision F8 precedent: a ledger
   * row records what happened, and retiring or renaming a task kind must not block, delete or
   * rewrite the history routed under it.
   *
   * Null is **not routed work** — provider-level spend, an import, a completion the router did
   * not place — and is what makes mockup 06's per-kind `$/run avg` an honest em-dash rather
   * than `$0.00`.
   */
  task_kind: string | null;
  /**
   * How long this call took, in whole milliseconds — the only source mockup 06's `p50 latency`
   * column has (V020, decision M7).
   *
   * Null means nobody timed it, and a median over no latencies is null, which renders the
   * em-dash. Never defaulted to `0`: zero is a call that returned inside a millisecond, which
   * a local daemon on loopback really does, and it must stay tellable apart from *unmeasured*.
   */
  latency_ms: number | null;
  /** The provider connection that served this hop (V139, AF.2 #235). Null for ingest rows. */
  connection_id: string | null;
  /** The routing alias of the hop that served it. */
  alias: string | null;
  /** The hop's index in the resolved chain, or null outside a chain. */
  hop: number | null;
  /** The stage or task kind the worker named. */
  stage: string | null;
  /** The stage attempt, for the Messages-format facade (R9). */
  attempt: number | null;
  /** A vote's own invocation (R5). */
  is_vote: Generated<boolean>;
  /** Prompt tokens served from the provider's cache. */
  cache_read_tokens: Generated<number>;
  /** Prompt tokens written to the provider's cache. */
  cache_write_tokens: Generated<number>;
  /** What the usage is attributed to when it is not only a run. */
  subject_kind: TokenUsageSubjectKind | null;
  /** The subject's id; equals `run_id` for a run. */
  subject_id: string | null;
  /** The resolution this call executed (gap G1). */
  resolution_snapshot_id: string | null;
  /** The harness credential whose facade call this row records (V140, DH.2 #1303). */
  harness_credential_id: string | null;
  created_at: Stamped;
  /**
   * `live`, `simulated` or `seeded` — set once by the path that wrote the row (V141, DJ.1 #1313).
   * Inherited from the run where there is one; never updated, which is why its update type is
   * `never`.
   */
  origin: ColumnType<DataOrigin, DataOrigin | undefined, never>;
}

/**
 * `workspace_settings.research_start_role` — who may start an investigation (V123,
 * [#625](https://github.com/NobuData/ouroboros/issues/625)): `member` is owner, admin and
 * member; `admin` is owner and admin. A viewer never may.
 */
export type ResearchStartRole = "member" | "admin";

/**
 * `ouroboros.workspace_settings` — org-scoped typed product settings (V011,
 * [#67](https://github.com/NobuData/ouroboros/issues/67)).
 *
 * One row per workspace, holding **choices only**: a workspace with no row is at every
 * default. Read through {@link WorkspaceSettingsEffectiveView}, which resolves that, and
 * write here with an upsert on the primary key — the same shape `user_preferences` has, at
 * the workspace's scale rather than the person's.
 */
export interface WorkspaceSettingsTable {
  /** The workspace, and the key. Also what the settings upsert conflicts on. */
  organization_id: string;
  /** Mockup 02's *Auto-merge when checks pass* switch (decision F6) — the dashboard's only write. */
  auto_merge_on_checks: Generated<boolean>;
  /**
   * Whether this workspace permits a runner to enrol without a client certificate (V041,
   * [#250](https://github.com/NobuData/ouroboros/issues/250), decision **B3**).
   *
   * Default `false`, so a deployment that never considers the question never has the weaker
   * path. A runner that takes it is recorded as `bearer_fallback` and rendered as visibly
   * degraded by AI.2 ([#257](https://github.com/NobuData/ouroboros/issues/257)).
   */
  runner_bearer_fallback: Generated<boolean>;
  /**
   * The longest an allow-once guardrail exception may live, in minutes (V096,
   * [#459](https://github.com/NobuData/ouroboros/issues/459)) — default 1440, at most 10080.
   */
  guardrail_exception_max_ttl_minutes: Generated<number>;
  /** How long an emailed action token lives, in minutes (V096) — default 2880, 5 to 10080. */
  action_token_ttl_minutes: Generated<number>;
  /**
   * The lowest role that may start an investigation (V123,
   * [#625](https://github.com/NobuData/ouroboros/issues/625)) — default `member`.
   */
  research_start_role: Generated<ResearchStartRole>;
  /**
   * The most one deep dry run may spend, in integer cents (V126,
   * [#562](https://github.com/NobuData/ouroboros/issues/562)) — default 1000, 1 to 100000.
   */
  dry_run_cap_cents: Generated<number>;
  /**
   * How many live runs may execute at once in the workspace (V146,
   * [#1312](https://github.com/NobuData/ouroboros/issues/1312)) — default 1, 1 to 100.
   */
  live_run_ceiling: Generated<number>;
  /** Who last changed a setting here, or null. `on delete set null`, never cascade. */
  updated_by: string | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.tenant_keys.status` — whether new writes are sealed with this key version
 * (V013).
 *
 * `retired` is not *revoked*: a retired version is still read, because the ciphertext it
 * sealed stays readable until the re-encrypt sweep has worked through it. What retirement
 * means is only that nothing new will be sealed with it.
 */
export type TenantKeyStatus = "active" | "retired";

/**
 * `ouroboros.tenant_keys` — the sealed per-workspace data-encryption keys (V013,
 * [#222](https://github.com/NobuData/ouroboros/issues/222)).
 *
 * One row per workspace per key version. Rotation is additive, so an old version coexists
 * with the active one and keeps its ciphertext readable; at most one row per workspace is
 * `active`, enforced by `tenant_keys_one_active_idx` rather than by the service.
 *
 * **Nothing in this interface is key material.** `sealed_dek` is ciphertext under the KEK,
 * which never enters the database — see `src/modules/vault/`.
 *
 * `created_at` is a plain {@link Stamped}, but note that `version` is **not** `Generated`:
 * the service computes it as the previous active version plus one inside the rotation
 * transaction, because "the next version" is a question about the rows and not a sequence
 * — a sequence would leave gaps on a rotation that lost a race, and the numbers are stored
 * inside every ciphertext this schema's data columns hold.
 */
export interface TenantKeysTable {
  /** The workspace — `organization."id"`, as text. `on delete cascade`, which is the shred. */
  organization_id: string;
  /** Which generation of this workspace's key, from 1. The second half of the primary key. */
  version: number;
  /** The DEK after AES-256-GCM under the KEK. Never the key itself. */
  sealed_dek: Buffer;
  /** Which `KeyWrapper` sealed it — `env-master` today, a KMS or Vault id after AF.3. */
  wrapper: string;
  /** Whether new writes use this version. At most one `active` row per workspace. */
  status: Generated<TenantKeyStatus>;
  /** When this version stopped being the active one; null exactly while it is active. */
  rotated_at: Date | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.model_prices.billing_mode` — how the money works for one priced model (V012).
 *
 * Four words, and the whole reason the table is not two nullable amounts. Each of them is a
 * different *shape* of answer rather than a different value of one answer, which is why
 * mockup 21's `$ per 1M in·out` column renders four things and why `pricing/render.ts` is a
 * `switch` over this union rather than a format string with a fallback:
 *
 * | Mode | What it claims | The cell |
 * |---|---|---|
 * | `token` | per-token rates, both present | `$10 · $50` |
 * | `seat` | billed per person, not per call | `seat-based` |
 * | `usage` | metered on terms this catalog cannot express | `usage-based` |
 * | `free` | no per-call charge — a model running locally | `$0` |
 *
 * The fifth shape, `—`, is deliberately **not** a member: *we have no price for this* is the
 * absence of a row, not a mode a row can carry. See {@link ModelPricesTable}.
 */
export type BillingMode = "token" | "seat" | "usage" | "free";

/**
 * `ouroboros.model_prices.source` — who made this claim about money (V012).
 *
 * `bundled` is the vendored snapshot's statement and applies to every workspace; `override`
 * is one workspace's own, and it wins. The column is stamped rather than inferred from
 * `organization_id` being null — V012's own reasoning — and it is what a price's provenance
 * is reported from, which the registry's hover surfaces (#592).
 */
export type PriceSource = "bundled" | "override";

/**
 * `ouroboros.model_prices` — the model pricing catalog (V012,
 * [#580](https://github.com/NobuData/ouroboros/issues/580)).
 *
 * The truth source behind mockup 21's `$ per 1M in·out` column, and the shared price table
 * DASH-J.4 (#92), Z.5 (#198) and AB.4 (#210) read rather than re-invent. Two populations in
 * one table, told apart by {@link ModelPricesTable.source}: the bundled snapshot
 * (`organization_id` null, swept and replaced wholesale by each import) and a workspace's
 * own overrides, which survive every import and beat the snapshot on lookup.
 *
 * **Absence is the fifth shape.** No row means *we do not know what this costs*, which
 * renders `—`; a `free` row means *this costs nothing*, which renders `$0`. Nothing in this
 * mirror defaults an amount to zero, for the reason V012 refuses to: on a page a user sizes
 * a budget from, turning "unknown" into "free" is the one lie the schema is built to
 * prevent.
 *
 * **Read it through `ouroboros.model_price()`**, never by re-deriving the precedence here.
 * The function is `language sql stable` so PostgreSQL inlines it, which is what makes a
 * lookup one indexed scan; `pricing/pricing.repository.ts` is the only thing in this service
 * that calls it.
 */
export interface ModelPricesTable {
  id: Generated<string>;
  /**
   * Whose statement this is: null for the bundled catalog, set for a workspace's override.
   *
   * `on delete cascade` — an override for a deleted workspace is unreachable, and leaving it
   * would let a later workspace that reused the id inherit somebody else's negotiated rate.
   */
  organization_id: string | null;
  /** The provider kind this row prices, or `'*'` for every kind. Folded lower-case. */
  match_provider_kind: string;
  /** The model identifier this row prices, or `'*'` for every model of the kind. Unfolded. */
  match_model: string;
  /** Which of the four cells this row renders, and which amounts it may carry at all. */
  billing_mode: BillingMode;
  /**
   * Input rate in cents per **one million** tokens, or null.
   *
   * `numeric(14, 4)`, and therefore a **string** — the same trade, and the same reason, as
   * {@link TokenUsageTable.cost_cents}: `pg` hands numerics back as text rather than lose the
   * precision the column exists to keep, and whole cents per 1M would round the cheapest
   * models to a `0` that reads as the `$0` this whole surface refuses to fake.
   *
   * Required exactly when `billing_mode` is `token`; zero or null when `free`; never present
   * on `seat` or `usage`. Four CHECKs in V012 make that structural rather than conventional.
   */
  input_cents_per_1m: string | null;
  /** Output rate, same rules and same type. Kept apart because every vendor prices the two differently. */
  output_cents_per_1m: string | null;
  /** `bundled` or `override` — the first half of a price's provenance. */
  source: PriceSource;
  /**
   * Which snapshot a bundled row came from — `2026-08-15+litellm.70d51a1`. The second half of
   * a price's provenance, and null on an override, which is not a version of anything.
   */
  catalog_version: string | null;
  /**
   * What the catalog knows besides the price — context window, maximum output, capability
   * flags, the upstream entry the row was transformed from.
   *
   * `Generated` rather than writeable: it has a `default '{}'::jsonb`, and **nothing in this
   * service writes it**. An override this service creates carries the default, because a
   * workspace correcting a rate is not thereby claiming a context window. CH.2
   * ([#585](https://github.com/NobuData/ouroboros/issues/585)) is what gives this object a
   * shape; until then it is read as what it is, an upstream vendor's vocabulary.
   */
  meta: Generated<Record<string, unknown>>;
  /**
   * When these prices took effect as far as the source knows — the snapshot's upstream commit
   * date for a bundled row, and when a workspace says its own rate started for an override.
   *
   * **Not a history axis.** One row per (workspace, kind, model), so the table holds what is
   * true now; re-pricing a ledger against last quarter's rates is #598's question.
   */
  effective_at: Generated<Date>;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.provider_connections.kind` — which adapter reaches one provider (V015,
 * [#189](https://github.com/NobuData/ouroboros/issues/189)).
 *
 * The same six spellings AC.1's adapter registry keys on, and the same ones
 * {@link ModelPricesTable.match_provider_kind} carries, so a connection and a price agree
 * about what kind of thing they are describing without either translating.
 *
 * Two of them — `ollama` and `openai_compatible` — are the pair `src/modules/internal/`
 * calls leasable (AD.3, [#224](https://github.com/NobuData/ouroboros/issues/224)): both are
 * reachable without a credential, which is the property that makes an address worth handing
 * to a worker. That is why V015 requires a `base_url` for exactly those two and not for the
 * rest: they have no public endpoint to fall back on.
 */
export type ProviderConnectionKind =
  "anthropic" | "openai_compatible" | "ollama" | "copilot" | "cursor" | "custom";

/** The six kinds as values, in the order V015's CHECK declares them. */
export const PROVIDER_CONNECTION_KINDS = [
  "anthropic",
  "openai_compatible",
  "ollama",
  "copilot",
  "cursor",
  "custom",
] as const satisfies readonly ProviderConnectionKind[];

/**
 * `ouroboros.provider_connections.status` — whether a connection is usable, as far as
 * anything knows (V015).
 *
 * **`unknown` is a state, not a placeholder** — roadmap decision **M8**. A connection
 * nothing has checked is `unknown`, and mockup 06's `.phealth` strip renders it as such,
 * because the alternative is a green dot the product has no evidence for. It is also the
 * column's default, so the honest answer is what a row starts with rather than something a
 * writer has to remember.
 *
 * `paused` is the odd one out and is worth knowing about: it is an *operator's intent*
 * rather than a conclusion from a check, which is why V015 deliberately does not tie
 * `status` to `last_checked_at`. Z.3 ([#196](https://github.com/NobuData/ouroboros/issues/196))
 * owns the transitions between the other three.
 */
export type ProviderConnectionStatus = "active" | "paused" | "error" | "unknown";

/** The four statuses as values, in the order V015's CHECK declares them. */
export const PROVIDER_CONNECTION_STATUSES = [
  "active",
  "paused",
  "error",
  "unknown",
] as const satisfies readonly ProviderConnectionStatus[];

/**
 * `ouroboros.provider_connections` — where a workspace's model providers are (V015,
 * [#189](https://github.com/NobuData/ouroboros/issues/189)).
 *
 * The shared foundation mockup 07 (*Providers & keys*) builds its management UI on — roadmap
 * decision **M2**. This service reads it to resolve an alias and to answer *what providers
 * does this workspace have*, and writes it from exactly one module:
 * `src/modules/provider-connections/`, the credential lifecycle AD.2
 * ([#223](https://github.com/NobuData/ouroboros/issues/223)) owns. `registry/` still declares
 * no create, update or delete surface of its own, which is what M2 asked for.
 *
 * **{@link ProviderConnectionsTable.credentials_encrypted} is the one column in this mirror
 * that must never reach a response.** `src/modules/registry/` selects it in exactly one
 * file — the vault's re-encryption store — and `registry.repository.spec.ts` reads this
 * module's own source to keep that true. The `ouroboros/no-secret-in-internal-response`
 * lint rule is the second half, and V015's own CHECK is the third: the column cannot hold a
 * plaintext at all, so what leaks in the worst case is ciphertext.
 */
export interface ProviderConnectionsTable {
  id: Generated<string>;
  /** The workspace — `organization."id"`, as text. `on delete cascade`. */
  organization_id: string;
  /** Which adapter reaches this provider. */
  kind: ProviderConnectionKind;
  /** What the `.phealth` strip prints. Free text, and deliberately not unique. */
  display_name: string;
  /**
   * Where this provider is — `http`/`https`, and RFC-1918 is deliberately allowed.
   *
   * Required by V015 for `ollama` and `openai_compatible`, which have no public endpoint,
   * and optional elsewhere, where a proxy or a regional endpoint is a legitimate reason to
   * set one. The type cannot express the implication; the CHECK does.
   */
  base_url: string | null;
  /**
   * The provider credential, sealed — an `ouro.v1.…` envelope from `src/modules/vault/`.
   *
   * **Never selected outside the re-encryption store.** See this interface's header, and
   * note that V015 refuses any value that is not an envelope, so this column cannot hold a
   * key in the clear whatever writes it. Null where the provider needs none, which is the
   * ordinary state of a local one rather than an unfinished row.
   */
  credentials_encrypted: string | null;
  /** Whether the connection is usable. `Generated` — V015 defaults it to `unknown`. */
  status: Generated<ProviderConnectionStatus>;
  /** When the last health check finished; null until one has. */
  last_checked_at: Date | null;
  /**
   * What that check measured — `{ latency_ms: 42 }`, `{ detail: "elevated latency" }`.
   *
   * **Empty means nothing was measured**, and V015 keeps that honest rather than
   * conventional: content requires a `last_checked_at`, and a `latency_ms` must be a
   * non-negative number. Nothing here defaults a latency to zero, for the reason the
   * pricing mirror refuses to default an amount — on a strip a person reads reliability
   * from, `0ms` is not "unknown", it is a very good latency.
   *
   * `Generated` because the column has a `default '{}'::jsonb`; unlike
   * {@link ModelPricesTable.meta} it *is* written from this service, by Z.3 (#196).
   */
  health: Generated<Record<string, unknown>>;
  /**
   * The card's monthly cap in whole cents — `$600` is `60000` (V017,
   * [#221](https://github.com/NobuData/ouroboros/issues/221)).
   *
   * **Null is a value**: it is *no cap*, which mockup 07 renders as an em-dash for both
   * local providers, and it is not the same as a cap of zero — which is a real instruction
   * meaning *spend nothing*. Cents rather than a decimal for the reason V016's
   * `routes.max_cost_cents_per_run` is: money in a float is a rounding error waiting to be
   * argued about.
   *
   * Warning-only until AF.4 ([#237](https://github.com/NobuData/ouroboros/issues/237)) —
   * decision **P7**. Nothing in this service enforces it today; the meter beside it is
   * calendar-month spend summed out of {@link TokenUsageTable} per connection kind.
   */
  monthly_cap_cents: number | null;
  /**
   * Who connected this provider — the card's *"Added by Ken"* (V017).
   *
   * `"user"."id"`, and **`on delete set null`** rather than a cascade: deleting the person
   * who added a provider must not delete the workspace's provider. Null is therefore both
   * *nobody in this table added it* — an import, a service account — and *the person who
   * did has since gone*, and the card renders the connection without a name in front of it
   * rather than not at all.
   */
  added_by: string | null;
  /**
   * When something last invoked through this connection — the card's *last used 3m ago*.
   *
   * Maintained by AF.2 ([#235](https://github.com/NobuData/ouroboros/issues/235)), the
   * invocation gateway, which is the only thing that knows a call happened. Null until
   * then, and rendered as *never used* rather than as an unfilled column.
   */
  last_used_at: Date | null;
  /**
   * The card's capability line, verbatim — *api.anthropic.com · primary coding lane*.
   *
   * Stored rather than composed, and V017's header argues why: the mockup's five lines are
   * not derivable from any other column, so a derived line would be a rule with five
   * exceptions. Nullable, and a card with no note simply draws one line instead of two.
   */
  capability_note: string | null;
  /**
   * The card's switch — may this connection be used at all (V017).
   *
   * **Not {@link ProviderConnectionsTable.status}.** The status is what the last health
   * check measured (Z.3, decision **M8**); this is what a person decided, and a card draws
   * both — *connected* beside a switch that is off is a real state. A disabled connection
   * drops out of routing and out of the health strip while its aliases and routes survive,
   * which is the difference between switched off and deleted.
   *
   * `Generated` because V017 defaults it to `true`: a provider somebody has just added is
   * one they intend to use.
   */
  enabled: Generated<boolean>;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.provider_models` — the models a connection has, as discovery reported them
 * (V017, [#221](https://github.com/NobuData/ouroboros/issues/221), decision **P6**).
 *
 * Written by `ModelProviderAdapter.discoverModels()` as an upsert on
 * `(provider_connection_id, model_id)`, so re-running discovery refreshes rather than
 * duplicates. Read here by `src/modules/registry/` — CH.2
 * ([#585](https://github.com/NobuData/ouroboros/issues/585)) merges
 * {@link ProviderModelsTable.meta} into the param schema an alias's inspector renders, which
 * is what lets a context clamp be bounded by the context the provider actually published.
 *
 * **It carries no `organization_id`, and that is not an omission.** A discovered model is a
 * fact about a connection, and a connection belongs to exactly one workspace — so the tenancy
 * is the foreign key, and every read in this service enters through a join onto
 * `provider_connections` that carries the workspace predicate. V017 argues the same from the
 * other side.
 */
export interface ProviderModelsTable {
  id: Generated<string>;
  /**
   * The connection this model was discovered on, and this row's only tenancy.
   *
   * `on delete cascade` — a catalog outliving the connection it describes would be a list of
   * models nothing can reach.
   */
  provider_connection_id: string;
  /**
   * The provider's own identifier, unfolded — `claude-fable-5`, `qwen3-coder:32b`.
   *
   * The same spelling {@link ModelAliasesTable.model_id} carries, which is what makes *is this
   * alias's model one the provider still lists* a join rather than a normalisation exercise.
   * Not a second home for decision **M1**'s raw model id: M1 governs what may name a model in
   * a route, and a route still reaches one only through an alias.
   */
  model_id: string;
  /** What a chip prints — `local/llama-4-maverick` beside a `model_id` of `llama-4-maverick`. */
  display: string;
  /**
   * On-disk size in bytes for a locally-hosted model, null for a cloud one.
   *
   * A `bigint`, and therefore a **string** — `pg` will not narrow one to a `number`, and it is
   * right not to: a 63 GB model is 6.3e10. Null rather than zero, for
   * {@link ModelPricesTable}'s reason: a zero would be a tag claiming a model that takes no
   * space.
   */
  size_bytes: string | null;
  /**
   * What else discovery reported — `{"context_tokens": 200000}`, `{"tier": "priority"}`.
   *
   * `context_tokens` is the key {@link ModelPricesTable.meta} already uses, so CH.2 merging a
   * discovered model with a catalog entry is not made to translate — which is the whole reason
   * V017 chose the spelling. `Generated` for its `default '{}'::jsonb`; discovery
   * (`provider-connections/provider-models.repository.ts`, AE.4
   * [#230](https://github.com/NobuData/ouroboros/issues/230)) writes it from the adapter's
   * `NormalizedModel`.
   */
  meta: Generated<Record<string, unknown>>;
  /**
   * When discovery last reported this model; moved by every upsert.
   *
   * This table has no `updated_at` because that is what this column is — a cache of what a
   * provider said, stamped with when it said it. It is what mockup 21's *listed live from the
   * provider* is true of, and what tells a stale catalog from a fresh one.
   *
   * Not {@link Stamped}: that alias forbids an update, and V017's upsert sets this column from
   * `excluded.discovered_at` on every conflict — moving it is the whole of what the column is.
   */
  discovered_at: ColumnType<Date, Date | undefined, Date>;
}

/**
 * `ouroboros.model_aliases` — the names a workspace's routes may use (V015,
 * [#189](https://github.com/NobuData/ouroboros/issues/189)), extended into mockup 21's
 * management surface by V019 ([#579](https://github.com/NobuData/ouroboros/issues/579),
 * decision **R1** — extended, never forked).
 *
 * The shared foundation mockup 21 (*Model registry*) will build its management UI on —
 * decision **M2** again, and the same division: this service resolves aliases and lists
 * them, and creates none. The write surface over the four columns V019 added is CH.1's
 * ([#584](https://github.com/NobuData/ouroboros/issues/584)).
 *
 * **{@link ModelAliasesTable.model_id} is the only place in this schema a raw provider
 * model string lives** — roadmap decision **M1**. Y.2's routes and hops, Y.3's escalation
 * rules and the DSL's `route.task(...)` all name an alias, which is what makes swapping
 * `coder-max` from one model to another one edit of one row.
 */
export interface ModelAliasesTable {
  id: Generated<string>;
  /** The workspace — `organization."id"`, as text. `on delete cascade`. */
  organization_id: string;
  /**
   * The name routes use — `coder-max`, `sizer`, `local-docs`. Unique per workspace.
   *
   * Lower-case kebab by CHECK, which V015 argues is a correctness rule rather than a style
   * one: uniqueness is enforced on the stored text, so admitting `Coder-Max` beside
   * `coder-max` would give one name two resolutions.
   */
  alias: string;
  /**
   * The connection this alias resolves on, or `null` for the **unbound** state.
   *
   * Held to the *same workspace* as `organization_id` by a composite foreign key rather
   * than by a trigger — V015 creates both tables, so it can declare the unique key that
   * makes the rule referential. An alias reaching another workspace's connection would
   * resolve onto that workspace's credential.
   *
   * **Nullable since V019** ([#579](https://github.com/NobuData/ouroboros/issues/579),
   * decision **R2**): mockup 21's `gpt5-experiments` is a name created ahead of its key,
   * with a {@link ModelAliasesTable.model_id} and no provider to reach it on. The composite
   * key is `MATCH SIMPLE`, so a row with a null binding is not checked against it rather
   * than being a dangling reference — and such a row depends on no connection, so it blocks
   * no provider deletion.
   *
   * Every statement in `registry.repository.ts` reads this through an `innerJoin` or an
   * equality, both of which drop a null: an unbound alias resolves to nothing, which is
   * what it is.
   */
  provider_connection_id: string | null;
  /** The raw provider model string, and the only one in this schema (decision M1). Unfolded. */
  model_id: string;
  /**
   * Mockup 21's `On` switch — may routing use this alias right now (V019,
   * [#579](https://github.com/NobuData/ouroboros/issues/579)).
   *
   * **Not provider health** ({@link ProviderConnectionsTable.status}, decision **M8**) and
   * **not the provider's own switch** ({@link ProviderConnectionsTable.enabled}): those are
   * about a connection, this is about one name on it. Switching an alias off leaves every
   * route and workflow reference intact; deleting it does not, which is why the switch
   * exists.
   *
   * `Generated` because V019 defaults it to `true`. An **unbound** alias must therefore say
   * `enabled: false` explicitly — `model_aliases_unbound_disabled` refuses the row
   * otherwise, because enabling one would let resolution select a binding that resolves to
   * nothing.
   */
  enabled: Generated<boolean>;
  /**
   * Per-alias invocation defaults — the inspector's *"(max thinking)"*, a pinned
   * temperature.
   *
   * `Generated` for its `default '{}'::jsonb`. Opaque here even though V019 closed the
   * vocabulary at the database — `thinking` (`off`/`std`/`max`), `token_budget`,
   * `max_output`, `context_clamp` and `temperature`, and nothing else — because giving it a
   * shape here is CH.2's ([#585](https://github.com/NobuData/ouroboros/issues/585)), where
   * the adapter's own param schema decides which of those keys the bound model can honour.
   */
  params: Generated<Record<string, unknown>>;
  /**
   * What this workspace allows this alias to be used for — `review_vote_only` and
   * `batch_ok`, mockup 21's *review vote only* and *batch ok* chips (V019,
   * [#579](https://github.com/NobuData/ouroboros/issues/579)).
   *
   * Registry **policy** rather than provider capability, which is why it is not
   * {@link ModelAliasesTable.params}: a param is merged into a request body and a
   * restriction never leaves this product. `Generated` for its `default '{}'::jsonb`.
   */
  restrictions: Generated<Record<string, unknown>>;
  /**
   * An operator's prose about why this alias exists — *"dev key, do not point routes at
   * this"*. Null is the ordinary state; a blank string is refused by the schema.
   */
  notes: string | null;
  /**
   * Who last wrote this row — half of the revision record CH.1
   * ([#584](https://github.com/NobuData/ouroboros/issues/584)) emits; the other half is
   * {@link ModelAliasesTable.updated_at}, which V015's touch trigger moves.
   *
   * References `"user"."id"` and **sets null** rather than cascading, exactly as
   * {@link ProviderConnectionsTable.added_by} does: deleting the person who last edited an
   * alias must not delete the alias.
   */
  updated_by: string | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.model_aliases.params`' closed vocabulary — the five keys V019 will store, and
 * nothing else ([#579](https://github.com/NobuData/ouroboros/issues/579), decision **R3**).
 *
 * `ouroboros.model_alias_params_valid()` is the authority and `model_aliases_params_known` is
 * what applies it; these constants are the mirror, and they exist for the reason
 * {@link PROVIDER_CONNECTION_KINDS} does — a vocabulary a service has to agree with is one it
 * should be unable to misspell.
 *
 * **They are read by two very different callers, which is why they live here rather than in
 * either.** CH.2 ([#585](https://github.com/NobuData/ouroboros/issues/585)) is both: a provider
 * adapter's `paramSchema()` may offer only these keys — an adapter offering a sixth would be
 * rendering a field whose valid-looking value the database refuses — and the registry's chip
 * derivation reads the stored document by them. A copy in `providers/` and a copy in
 * `registry/` would be two vocabularies that agree until somebody edits one.
 *
 * A key here is **shape**, never meaning: that `thinking` is a word this column accepts is
 * V019's rule, and whether the *bound model* can honour it is CH.2's, decided from the
 * adapter's own schema. See `registry/params.merge.ts`.
 */
export type ModelAliasParamKey =
  "thinking" | "token_budget" | "max_output" | "context_clamp" | "temperature";

/**
 * The five keys as values, in the order `ouroboros.model_alias_params_valid()` declares them.
 *
 * The order is also the order mockup 21's inspector draws the fields in and the order its param
 * chips are derived in, so a table cell and a form read top to bottom the same way.
 */
export const MODEL_ALIAS_PARAM_KEYS = [
  "thinking",
  "token_budget",
  "max_output",
  "context_clamp",
  "temperature",
] as const satisfies readonly ModelAliasParamKey[];

/**
 * `params.thinking` — how much reasoning effort an alias asks for (V019).
 *
 * Three words rather than a boolean, because mockup 21 draws three chips: *max thinking*, *std
 * thinking*, and a model told explicitly not to think. `off` is a real instruction and not the
 * absence of the key — an alias that says nothing about thinking leaves it to the provider's
 * own default, which is a different request from one that turns it off.
 */
export type ThinkingLevel = "off" | "std" | "max";

/** The three levels as values, in the order V019's function declares them. */
export const THINKING_LEVELS = ["off", "std", "max"] as const satisfies readonly ThinkingLevel[];

/**
 * The smallest token count `token_budget`, `max_output` and `context_clamp` may carry.
 *
 * One rather than zero, and V019 means it: a budget of zero is not a small budget, it is an
 * instruction to produce nothing, and the honest way to say *no budget* is to leave the key out.
 */
export const MODEL_ALIAS_TOKENS_MIN = 1;

/**
 * The largest token count those three may carry — ten million.
 *
 * A sanity bound rather than a model's context window: what any particular model will accept is
 * smaller and is CH.2's to say, from the adapter's schema and `provider_models.meta`. This is
 * only the width past which a number is a typo.
 */
export const MODEL_ALIAS_TOKENS_MAX = 10_000_000;

/** The lowest `temperature` V019 accepts. */
export const MODEL_ALIAS_TEMPERATURE_MIN = 0;

/**
 * The highest `temperature` V019 accepts.
 *
 * Two, which is the widest range any provider this product reaches publishes. A model whose own
 * ceiling is one — Anthropic's is — narrows it in its adapter's `paramSchema()`, and the
 * narrower of the two is what a write is checked against.
 */
export const MODEL_ALIAS_TEMPERATURE_MAX = 2;

/**
 * `ouroboros.model_aliases.restrictions`' two flags (V019, decision **R3**).
 *
 * Registry **policy**, not provider capability — which is why they are not
 * {@link ModelAliasParamKey}s: a param is merged into a request body and a restriction never
 * leaves this product. CH.2 appends them to every param schema it serves, bound or unbound,
 * because they are true of the alias regardless of what is on the other end of it.
 */
export type ModelAliasRestrictionKey = "review_vote_only" | "batch_ok";

/** The two flags as values, in the order `ouroboros.model_alias_restrictions_valid()` declares them. */
export const MODEL_ALIAS_RESTRICTION_KEYS = [
  "review_vote_only",
  "batch_ok",
] as const satisfies readonly ModelAliasRestrictionKey[];

/**
 * `ouroboros.task_kinds` — the eight rows of mockup 06's routing matrix (V016,
 * [#190](https://github.com/NobuData/ouroboros/issues/190)).
 *
 * A workspace's own list rather than a vocabulary: V016 constrains the *shape* of a name and
 * never the set of them, so a team that never generates tests deletes that row and a team
 * with a `triage` step adds one. That is why {@link TaskKindsTable.name} is the key
 * resolution is asked for — `resolve("implement", …)` — and why nothing in this service
 * carries a closed list of kinds to check it against.
 *
 * Mirrored here by Z.1 ([#194](https://github.com/NobuData/ouroboros/issues/194)), which is
 * the first thing in this service to read any of V016's three tables. Decision **M2** again:
 * the write surface is Z.2's ([#195](https://github.com/NobuData/ouroboros/issues/195)), and
 * resolution creates nothing.
 */
export interface TaskKindsTable {
  id: Generated<string>;
  /** The workspace — `organization."id"`, as text. `on delete cascade`. */
  organization_id: string;
  /** The mono label the matrix row prints — `implement`, `commit-msg`. Unique per workspace. */
  name: string;
  /** The grey line under it — *"Write the change, run tests, iterate to green"*. */
  description: string;
  /** The order the matrix draws the rows in; 1 is first. Unique per workspace, deferrable. */
  sort_order: number;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.routes` — one task kind's route: the chain's owner and its policy triple (V016,
 * [#190](https://github.com/NobuData/ouroboros/issues/190), decision **M4**).
 *
 * Exactly one row per task kind *by constraint*, which is what lets
 * `routing/routing.repository.ts` ask for "the route of this kind" and get one answer rather
 * than a list it would have to pick from. The three policy columns are mockup 06's three
 * inspector controls, and all three are read by Z.1
 * ([#194](https://github.com/NobuData/ouroboros/issues/194)): the local switch, the floor, and
 * the cost cap that travels with a resolution to whatever executes it.
 */
export interface RoutesTable {
  id: Generated<string>;
  /** The workspace — `organization."id"`, as text. `on delete cascade`. */
  organization_id: string;
  /** The kind this route answers for. Unique, so a kind has exactly one route. */
  task_kind_id: string;
  /** The pill the matrix prints and the inspector's title — `implement-primary`. */
  tag: string;
  /**
   * Mockup 06's **Allow fallback to local models** switch. `Generated` — V016 defaults it
   * to `true`.
   *
   * Off is a policy about the *chain*, not about a provider: `routing/resolve.ts` drops the
   * hops that resolve on a local provider and says so, rather than omitting them.
   */
  allow_local_fallback: Generated<boolean>;
  /**
   * Mockup 06's **Fail run instead of degrading below fallback N** — the deepest hop this
   * route may run on, or `null` for the switch being off.
   *
   * Null rather than a number is what *off* means here, and V016 says why: a floor is a hop
   * index, and there is no index that means "no floor". It is measured against
   * {@link RouteHopsTable.position}, which is dense from 1 by constraint — a chain numbered
   * 1, 2, 5 would make *below fallback 2* mean nothing.
   */
  floor_hop_index: number | null;
  /**
   * Mockup 06's **Max cost per run**, in cents — `250` is the inspector's `$2.50`. Null for
   * a route with no cap configured.
   *
   * Cents rather than a float, for the reason {@link ModelPricesTable} gives at length:
   * money in a float is a rounding error waiting to be discovered by an invoice.
   */
  max_cost_cents_per_run: number | null;
  /** Who last saved this route — `"user"."id"`, `on delete set null`. */
  updated_by: string | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.route_hops` — the inspector's numbered chain, in `position` order (V016,
 * [#190](https://github.com/NobuData/ouroboros/issues/190)).
 *
 * **There is no `model_id` here and there cannot be** — decision **M1**. A hop names an
 * alias by foreign key, so the raw provider model string a hop eventually resolves to lives
 * in {@link ModelAliasesTable.model_id} and nowhere else, and swapping `coder-max` onto
 * another model stays one edit of one row.
 */
export interface RouteHopsTable {
  id: Generated<string>;
  /** The workspace — `organization."id"`, as text. `on delete cascade`. */
  organization_id: string;
  /** The route this hop belongs to. `on delete cascade`. */
  route_id: string;
  /**
   * Where in the chain this hop sits; 1 is the primary.
   *
   * Unique per route *and* dense from 1, held by V016's `route_chain_intact()` constraint
   * trigger — which is what makes {@link RoutesTable.floor_hop_index} a statement anybody
   * can count.
   */
  position: number;
  /** The alias this hop uses. `on delete restrict` — an alias a route names cannot be deleted. */
  model_alias_id: string;
  /**
   * The operator's sentence for this hop — *"Fallback on 5xx / timeouts"*. Null is ordinary.
   *
   * Deliberately not a composed one: the inspector's hop 1 prints *"Primary · API key valid,
   * 42ms to us-east"*, which is a position, a status and a latency measured minutes ago.
   * Storing that would freeze a latency into a note. Composing it is `routing/explanations.ts`'s.
   */
  note: string | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `escalation_rules."when".diff_kind` — how a change was classified (V018,
 * [#191](https://github.com/NobuData/ouroboros/issues/191)).
 *
 * One value, and V018 argues that a one-value vocabulary is honest rather than odd: a diff
 * classification nothing computes is a rule that can never fire, which reads on the card as a
 * protection the workspace has and does not. Widening it is one line in the migration plus
 * the classifier that produces the new value.
 */
export type DiffKind = "docs_only";

/** The classifications as values, in the order `ouroboros.escalation_rule_when_valid()` declares them. */
export const DIFF_KINDS = ["docs_only"] as const satisfies readonly DiffKind[];

/**
 * `escalation_rules."when"` — the WF-P8 predicate grammar as routing scopes it (V018,
 * [#191](https://github.com/NobuData/ouroboros/issues/191), decision **M5**).
 *
 * At least one key, no key outside these three, and every key present is **ANDed** with the
 * others — so `{effort_gte: "l", label: "security"}` is both. The empty object is refused by
 * `ouroboros.escalation_rule_when_valid()`: a rule with no condition always fires, which is
 * not an escalation, it is a route.
 *
 * Typed rather than left as an opaque document — the opposite of the choice
 * {@link ModelAliasesTable.params} makes, and for the symmetric reason. `params` is opaque
 * here because *which keys a model can honour* is decided elsewhere; this grammar is closed
 * at the column by a domain, and Z.1 ([#194](https://github.com/NobuData/ouroboros/issues/194))
 * is the thing that evaluates it. A predicate evaluator reading `Record<string, unknown>`
 * would have to re-discover the vocabulary the database already refuses to store anything
 * outside of.
 */
export interface EscalationWhen {
  /**
   * Fires at this size **or larger** — V009's five F9 sizes, not a second effort scale.
   *
   * `_gte` rather than the workflow builder's `_lte` because the two ask opposite questions
   * of the same scale: a trigger gates work *small enough* to run unattended, an escalation
   * catches work *big enough* to deserve a better model.
   */
  effort_gte?: QueueEffort;
  /** Fires when the issue carries this GitHub label — `security`. GitHub's vocabulary, not ours. */
  label?: string;
  /** Fires on this diff classification. One value today, and V018 argues that is honest. */
  diff_kind?: DiffKind;
}

/**
 * `escalation_rules."then"`'s `use_alias` — swap the primary model for one task kind.
 *
 * The mockup's *"(max thinking)"* is the rule's `params`, **not
 * prose**: the same shape {@link ModelAliasesTable.params} holds, so resolution merges the
 * rule's over the alias's and has nothing to parse.
 */
export interface EscalationUseAlias {
  use_alias: {
    /** The kind this modification applies to — `task_kinds.name`. */
    task_kind: string;
    /** The alias that becomes the primary — `model_aliases.alias`. */
    alias: string;
    /** Invocation defaults merged **over** the alias's own. Absent when the rule only swaps. */
    params?: Record<string, unknown>;
  };
}

/** `escalation_rules."then"`'s `add_vote` — a second opinion appended to a kind's resolution. */
export interface EscalationAddVote {
  add_vote: {
    /** The kind this modification applies to — `task_kinds.name`. */
    task_kind: string;
    /** The alias that casts the vote — the mockup's `second-opinion`. */
    alias: string;
  };
}

/**
 * `escalation_rules."then"`'s `route_local` — *everything routes local*.
 *
 * The one action with **no task kind**, which is what makes it the mockup's *"everything"*.
 * Its body is an empty object rather than `null` or a bare string, so the three actions are
 * one shape and a later option (*"except these kinds"*) is a key rather than a fourth
 * encoding.
 */
export interface EscalationRouteLocal {
  route_local: Record<string, never>;
}

/**
 * `escalation_rules."then"` — exactly one of three route modifications (V018, decision **M5**).
 *
 * A union rather than an object of optional keys, because V018 counts the action keys and
 * refuses a document carrying two: a rule whose effect depends on which action a reader
 * notices first is a rule nobody can predict.
 */
export type EscalationThen = EscalationUseAlias | EscalationAddVote | EscalationRouteLocal;

/**
 * `ouroboros.escalation_rules` — mockup 06's *ESCALATION RULES* card as structured
 * predicates rather than as sentences (V018,
 * [#191](https://github.com/NobuData/ouroboros/issues/191), decision **M5**).
 *
 * The three lines on the card read like sentences, so the cheap implementation stores them
 * *as* sentences — and then nothing can evaluate them. A rule is instead two checked jsonb
 * documents and a switch, and {@link EscalationRulesTable.display} is **generated from the
 * pair** by PostgreSQL, so the sentence cannot be hand-written and cannot drift from what
 * the rule does.
 *
 * Evaluated in {@link EscalationRulesTable.sort_order} by Z.1
 * ([#194](https://github.com/NobuData/ouroboros/issues/194)); written by Z.2
 * ([#195](https://github.com/NobuData/ouroboros/issues/195)).
 */
export interface EscalationRulesTable {
  id: Generated<string>;
  /** The workspace — `organization."id"`, as text. `on delete cascade`. */
  organization_id: string;
  /**
   * The card's switch. `Generated` — V018 defaults it to `true`.
   *
   * A disabled rule is still a row with its `sort_order` and its `display`, so turning it
   * back on restores it exactly where it was. *The rules this workspace has* and *the rules
   * that currently fire* are different questions, and the card asks both.
   */
  enabled: Generated<boolean>;
  /**
   * Evaluation order; 1 is first, and it is what gives *which rule wins* one answer when two
   * match the same run.
   *
   * Unique per workspace and deliberately **not** dense, unlike {@link RouteHopsTable.position}:
   * nothing counts these numbers, they are only compared.
   */
  sort_order: number;
  /** The predicate. Quoted in SQL because `when` is reserved; the ticket, the API and the builder all call it that. */
  when: EscalationWhen;
  /** The route modification. Quoted in SQL for the same reason. */
  then: EscalationThen;
  /**
   * The sentence the card renders — *"effort ≥ L → implement uses coder-max (max thinking)"*.
   *
   * `ColumnType<string, never, never>` because the column is `generated always … stored`:
   * PostgreSQL refuses a writer that supplies one, and a type that let somebody try would be
   * promising something the database then rejects. Read by resolution and reported back on
   * every applied rule, so the explanation and the card print the same string.
   */
  display: ColumnType<string, never, never>;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * One side of one change a revision recorded — a value before, and the value after.
 *
 * `unknown` on both sides deliberately: what a column holds is that column's business, and
 * V021's CHECK constrains only that a change *has two sides*. A reader that knows which
 * column it is looking at narrows; a reader paging the audit log (#26) does not have to.
 */
export interface RouteRevisionChange {
  /** What the column held before the save. */
  from: unknown;
  /** What it holds now. */
  to: unknown;
}

/** One hop as a revision records it — the alias's **name**, never its id. See {@link RouteRevisionsTable.diff}. */
export interface RouteRevisionHop {
  /** `model_aliases.alias` — `coder-max`. */
  alias: string;
  /** The operator's sentence for the hop, or null. */
  note: string | null;
}

/** Everything one route changed in one save, keyed by the column that changed. */
export interface RouteRevisionEntry {
  /** `task_kinds.name` — the matrix row this entry is about. */
  task_kind: string;
  /**
   * The columns that moved, and nothing else.
   *
   * Non-empty by CHECK: a route that changed nothing contributes no entry, which is what
   * makes a revision a record of a decision rather than a record of a button press.
   */
  changes: Record<string, RouteRevisionChange>;
}

/**
 * `route_revisions.diff` — what one press of **Save routes** moved (V021,
 * [#195](https://github.com/NobuData/ouroboros/issues/195)).
 *
 * Typed rather than left opaque, for {@link EscalationWhen}'s reason: V021 closes the shape
 * at the column with `ouroboros.route_revision_diff_valid()`, so a reader that had to
 * re-discover the grammar would be re-discovering something the database already refuses to
 * store anything outside of.
 */
export interface RouteRevisionDiff {
  /** One entry per route that changed. Non-empty by CHECK — a no-op save is unstorable. */
  routes: RouteRevisionEntry[];
}

/**
 * `ouroboros.route_revisions` — one row per **Save routes** batch commit (V021,
 * [#195](https://github.com/NobuData/ouroboros/issues/195)).
 *
 * The audit trail behind mockup 06's staged editing model. {@link RoutesTable.updated_by} and
 * `updated_at` say who wrote the state a route is *in*; both are overwritten by the next
 * save, so the transitions between them live here — which is what turns *"why did last
 * Tuesday's runs go to the fallback provider"* from a shrug into a row.
 *
 * **Append-only, and there is nowhere to put an edit.** No `updated_at`, no touch trigger,
 * and nothing in this service updates it: an event that can be revised is not one. Read
 * later by the audit log ([#26](https://github.com/NobuData/ouroboros/issues/26)), which is
 * why V021 checks the diff's shape rather than trusting whoever writes it.
 */
export interface RouteRevisionsTable {
  id: Generated<string>;
  /** The workspace — `organization."id"`, as text. `on delete cascade`. */
  organization_id: string;
  /**
   * Who pressed **Save routes** — `"user"."id"`, `on delete set null`.
   *
   * Nullable for both of {@link RoutesTable.updated_by}'s reasons: a route can be written by
   * something that is not a person, and deleting the person must not delete the record of
   * what they changed.
   */
  actor: string | null;
  /** What moved. See {@link RouteRevisionDiff}. */
  diff: RouteRevisionDiff;
  created_at: Stamped;
}

/**
 * `ouroboros.alias_revisions.action` — what one registry write was (V025,
 * [#584](https://github.com/NobuData/ouroboros/issues/584)).
 *
 * One per write, from a closed vocabulary the inspector's History tab (CJ.2,
 * [#599](https://github.com/NobuData/ouroboros/issues/599)) branches on. A `PATCH` that
 * renamed, rebound and edited params at once records the most consequential of them —
 * `registry/aliases.changes.ts` ranks them in this order — and its diff carries the rest.
 */
export const ALIAS_REVISION_ACTIONS = [
  "created",
  "renamed",
  "rebound",
  "enabled",
  "disabled",
  "edited",
  "duplicated",
  "deleted",
] as const;

/** One of {@link ALIAS_REVISION_ACTIONS}. */
export type AliasRevisionAction = (typeof ALIAS_REVISION_ACTIONS)[number];

/** One entry of an alias revision's diff — a column's value before the write, and after it. */
export interface AliasRevisionChange {
  from: unknown;
  to: unknown;
}

/**
 * `alias_revisions.diff` — the columns one registry write moved, keyed by column name (V025,
 * [#584](https://github.com/NobuData/ouroboros/issues/584)).
 *
 * `duplicate_of` is the one key that is not a column: a duplicate records the alias it was
 * copied from under it, in the same `{from, to}` shape. Typed rather than left opaque for
 * {@link RouteRevisionDiff}'s reason: V025 closes the shape at the column with
 * `ouroboros.alias_revision_diff_valid()`.
 */
export type AliasRevisionDiff = Record<string, AliasRevisionChange>;

/**
 * `ouroboros.alias_revisions` — one row per registry write (V025,
 * [#584](https://github.com/NobuData/ouroboros/issues/584)).
 *
 * V021's table again, for the registry: {@link ModelAliasesTable.updated_by} and `updated_at`
 * say who wrote the state an alias is *in*, both are overwritten by the next edit, and the
 * transitions between them live here — which is what turns *who rebound `coder-max` to what,
 * when* into a row. **Append-only by construction**, as `route_revisions` is: no `updated_at`,
 * no touch trigger, and nothing in this service updates it.
 *
 * The columns are `audit_events`' nouns on purpose — `actor`, an `action` from a vocabulary,
 * the alias as a subject, a before/after document — so CJ.2's promotion into that table is a
 * copy rather than a rewrite.
 */
export interface AliasRevisionsTable {
  id: Generated<string>;
  /** The workspace — `organization."id"`, as text. `on delete cascade`. */
  organization_id: string;
  /**
   * The alias this revision was about — `model_aliases.id`, `on delete set null`.
   *
   * Null after the alias is deleted, which is what lets a `deleted` revision survive the row
   * it describes; the name lives in {@link AliasRevisionsTable.alias} for exactly that case.
   */
  alias_id: string | null;
  /** The alias's name as it read after the write — `coder-max`, or `coder-max-copy`. */
  alias: string;
  /** Who made the write — `"user"."id"`, `on delete set null`. Null for a seed or an import. */
  actor: string | null;
  /** What the write was. See {@link ALIAS_REVISION_ACTIONS}. */
  action: AliasRevisionAction;
  /** What moved. See {@link AliasRevisionDiff}. */
  diff: AliasRevisionDiff;
  created_at: Stamped;
}

/**
 * A snapshot hop's provider — where the hop's model ran, as the health snapshot then saw it.
 *
 * V024's `resolution_snapshot_provider_valid()`, shape version 1
 * ([#582](https://github.com/NobuData/ouroboros/issues/582), contracted by
 * [#589](https://github.com/NobuData/ouroboros/issues/589)). The stored spelling — snake_case,
 * because this is a persisted document rather than a resource. An optional member that is absent
 * and one that is `null` both mean *not known*.
 */
export interface ResolutionSnapshotProviderDocument {
  /** The adapter kind, as it read then — `anthropic`. */
  kind: string;
  /** The connection's display name, as it read then — `Anthropic Claude`. */
  display_name: string;
  /**
   * The masked tail of the key the hop resolved with — `Xq4A`. At most sixteen alphanumerics by
   * CHECK, a shape no credential fits; null where no credential was involved.
   */
  key_suffix?: string | null;
  /** The connection's state from the health snapshot the resolution was made against. */
  status: ProviderConnectionStatus;
  /** The last measured latency, in ms, or null. */
  latency_ms?: number | null;
  /** Why the provider was in that state, when there was something to say. */
  detail?: string | null;
}

/** One hop of a stored chain — V024's `resolution_snapshot_hop_valid()`, shape version 1. */
export interface ResolutionSnapshotHopDocument {
  /** 1-based place in the resolved chain, dropped hops included; dense by CHECK. */
  index: number;
  /** `route_hops.position`, or null for a hop a rule prepended. */
  position?: number | null;
  /** The alias the hop named — a name, never a reference. */
  alias: string;
  /** The raw provider model id it resolved to. */
  model_id: string;
  /** The params the hop resolved with. */
  params?: Record<string, unknown>;
  /** Where it ran, or null for an unbound alias. */
  provider: ResolutionSnapshotProviderDocument | null;
  /** The operator's note on the hop, or null. */
  note?: string | null;
  /** Whether the executor would try it. A kept hop has a provider by CHECK. */
  decision: "kept" | "dropped";
  /** Z.1's stable code — `provider_healthy`, `alias_disabled`. */
  code: string;
  /** Z.1's sentence, as it was written then. */
  explanation: string;
  /** How long the hop took, in whole ms — only on a kept hop that was tried. */
  duration_ms?: number | null;
}

/** One evaluated escalation rule — V024's `resolution_snapshot_rules_valid()`, shape version 1. */
export interface ResolutionSnapshotRuleDocument {
  /** The rule's id, as text — a name rather than a reference. */
  id: string;
  /** Its evaluation order then, or null. */
  sort_order?: number | null;
  /** V018's generated sentence, copied. */
  display: string;
  /** Whether it changed the resolution. */
  applied: boolean;
  /** What it did, or why it did not. */
  code: string;
  /** The same, as a sentence, or null. */
  explanation?: string | null;
}

/**
 * `resolution_snapshots` — what a run's routing resolution decided, kept
 * ([#582](https://github.com/NobuData/ouroboros/issues/582), decision **R9**).
 *
 * V024 landed the table with CG.4's run #482 fixture; CH.6
 * ([#589](https://github.com/NobuData/ouroboros/issues/589)) owns the contract and the read
 * (`GET /api/v1/registry/resolutions/latest`), and AF.2
 * ([#235](https://github.com/NobuData/ouroboros/issues/235)) is the writer. **Append-only in the
 * database** — `resolution_snapshots_no_update` refuses every UPDATE — so every column carries
 * `never` in its update position.
 */
export interface ResolutionSnapshotsTable {
  id: Generated<string>;
  /** The workspace. `on delete cascade`. */
  organization_id: ColumnType<string, string, never>;
  /** The run the resolution served — `runs.id`, cascading, held to this workspace by trigger. */
  run_id: ColumnType<string, string, never>;
  /** Which shape `chain` and `rules` are written in. `1` is V024's, and the only one admitted. */
  shape_version: ColumnType<number, number | undefined, never>;
  /** The task kind resolved for, by name. */
  task_kind: ColumnType<string, string, never>;
  /** The route that answered, by tag. */
  route_tag: ColumnType<string, string, never>;
  /** `resolved` exactly when some hop was kept. */
  outcome: ColumnType<"resolved" | "fail_run", "resolved" | "fail_run", never>;
  /** How long the resolution took, in whole ms, or null when nobody timed it. Never 0 as a stand-in. */
  duration_ms: ColumnType<number | null, number | null | undefined, never>;
  /** The chain, hop by hop. Written as JSON text; read back parsed. */
  chain: ColumnType<ResolutionSnapshotHopDocument[], string, never>;
  /** The rules evaluated. Written as JSON text; read back parsed. */
  rules: ColumnType<ResolutionSnapshotRuleDocument[], string | undefined, never>;
  /** When the resolution was made. */
  resolved_at: Stamped;
}

/**
 * The four storage shapes a model alias can be referenced from — V023's
 * `alias_reference_kind` domain ([#581](https://github.com/NobuData/ouroboros/issues/581),
 * decision **R5**). Two are live (`route`, `escalation`); `workflow` and `chat_pin` are in
 * the vocabulary and contribute no rows until their storage exists.
 */
export const ALIAS_REFERENCE_KINDS = ["route", "escalation", "workflow", "chat_pin"] as const;

/** One of {@link ALIAS_REFERENCE_KINDS}. */
export type AliasReferenceKind = (typeof ALIAS_REFERENCE_KINDS)[number];

/**
 * `ouroboros.alias_references` — what references a model alias, one row per reference (V023,
 * [#581](https://github.com/NobuData/ouroboros/issues/581)).
 *
 * A **view**, and read-only: mockup 21's `USED BY` column, the inspector's chip list, the
 * blocked **Remove** and the rename guard all read this one definition (decision **R5**), and
 * no count is stored anywhere — the column is `count(*)` over it. Read it through
 * `alias_reference_guard()` from inside a delete or rename transaction; selecting from the
 * view directly takes no lock and its answer can go stale before the next statement runs.
 */
export interface AliasReferencesView {
  /** The workspace, carried from the referring row. */
  organization_id: string;
  /** `model_aliases.id` — what a delete or rename is about. */
  alias_id: string;
  /** `model_aliases.alias` — the name, so the view can be entered by it. */
  alias: string;
  /** Which storage shape the reference lives in. */
  kind: AliasReferenceKind;
  /** The referring row — `route_hops.id` for a route, `escalation_rules.id` for a rule. */
  ref_id: string;
  /** Mockup 21's chip, verbatim — a route's tag, or `escalation:effort≥L`. */
  ref_label: string;
  /** Whether this reference refuses a delete (409) rather than warns about one (422). */
  blocking: boolean;
}

/**
 * `ouroboros.audit_events` — who did what to which subject, from where, and when (V022,
 * [#225](https://github.com/NobuData/ouroboros/issues/225)).
 *
 * The platform audit trail. Specified by scaffolding
 * [#26](https://github.com/NobuData/ouroboros/issues/26) and landed early by AD.4, because
 * decision **P5** puts credential auditing in the MVP — so this is one table rather than a
 * credential-specific one that v2 would have to reconcile.
 *
 * **Append-only, and the database says so rather than this service promising it.** There is
 * no `updated_at`, `audit_events_no_update` refuses a revision from any role including the
 * owner, and the application role holds `select` and `insert` and nothing else. The one
 * update the table permits is the actor foreign key's own `on delete set null` — *what
 * happened cannot be rewritten; who did it can be forgotten* — which is why
 * {@link AuditEventsTable.actor_id} is `ColumnType<…>` rather than a plain `string | null`:
 * this service may read it and insert it, and may never write it again.
 *
 * **Nothing here is secret material.** {@link AuditEventsTable.detail} is the only free-form
 * column, and it is built from a closed field set by `src/modules/audit/audit.events.ts`;
 * `audit.secrecy.spec.ts` greps the rows a full credential lifecycle actually writes against
 * the vault's own redaction vocabulary, and `ouroboros/no-secret-logging` refuses a field
 * whose name would make one look at home there.
 *
 * **`action` and `subject_type` are `string` here and unions in the audit module.** V022
 * constrains them to an identifier grammar and deliberately not to a vocabulary — adding an
 * event has to be an application release rather than a migration — so this mirror declares
 * what the column holds and `audit.events.ts` declares what this service writes. That split
 * is the same one {@link ProviderConnectionsTable} does *not* make, and the difference is the
 * point: V015 CHECKs its `kind` against a list, so the list belongs here.
 */
export interface AuditEventsTable {
  id: Generated<string>;
  /** The workspace — `organization."id"`, as text. `on delete cascade`. */
  organization_id: string;
  /**
   * Who did it — `"user"."id"`, `on delete set null`.
   *
   * Null when nobody did: a `credential.lease_granted` is a worker authenticated by a
   * service key rather than a person, and naming one there would be inventing them. Also
   * null after the person is deleted, which is the one update the table permits.
   *
   * `ColumnType` with `never` in the update position, matching {@link Stamped}'s reasoning:
   * the set-null is the foreign key's statement and not this service's, and a column this
   * service could update is one it eventually would.
   */
  actor_id: ColumnType<string | null, string | null, never>;
  /**
   * The service account the request authenticated as (V091,
   * [#485](https://github.com/NobuData/ouroboros/issues/485)) — rendered `service:<name>`. A name
   * rather than a foreign key, so the trail outlives the account. Exclusive with `actor_id` by
   * CHECK. Never updated, like every column here.
   */
  actor_service: ColumnType<string | null, string | null | undefined, never>;
  /**
   * What happened — `provider.revealed`, `credential.lease_granted`. `family.event`, lower
   * snake on both sides, by CHECK.
   *
   * `string` rather than a union: see this interface's header, and `audit.events.ts` for the
   * vocabulary this service writes.
   */
  action: string;
  /** What kind of thing it was about — `provider_connection`, `run`. Lower snake by CHECK. */
  subject_type: string;
  /**
   * The subject's id, as text.
   *
   * Deliberately not a foreign key — an event about a connection has to outlive the
   * connection, and `provider.deleted` is exactly the row an FK would make unwritable. Null
   * when the event names a kind rather than an instance.
   */
  subject_id: string | null;
  /**
   * The client address the operation arrived from, as PostgreSQL's `inet`.
   *
   * `string` on the way in and on the way out — `pg` parses `inet` as text, and this service
   * has no arithmetic to do on an address. Null when none is honestly knowable; see
   * `audit/audit.context.ts` for what "knowable" means behind a proxy.
   */
  ip: string | null;
  /**
   * The rest of what happened — a flat object of scalars.
   *
   * `Generated` because the column defaults to `'{}'::jsonb`, so an event with nothing more
   * to say inserts nothing here. Flat and scalar by convention rather than by CHECK, which
   * is what makes enumerating its keys the whole of reading it — the property both secrecy
   * greps depend on.
   */
  detail: Generated<Record<string, string | number | boolean | null>>;
  /**
   * When it happened.
   *
   * {@link Stamped}, and the `never` in its update position is load-bearing here rather than
   * conventional: it is the compiler's half of the rule `audit_events_no_update` enforces in
   * the database.
   */
  occurred_at: Stamped;
  /**
   * What kind of actor did it (V102, [#486](https://github.com/NobuData/ouroboros/issues/486)) —
   * stored, so a person erased by the `actor_id` set-null still reads `human`. Optional on insert:
   * `audit_events_derive_actor_kind()` fills it by the same rule `audit.resources.ts`'s
   * `actorKindOf` applies. Never updated.
   */
  actor_kind: ColumnType<AuditActorKind, AuditActorKind | undefined, never>;
  /**
   * The action's family — `policy` for `policy.published` (V102). Generated by the database from
   * `action`, so never written.
   */
  plane: GeneratedAlways<string>;
}

/**
 * `audit_events.actor_kind` — the `audit_events_actor_kind_known` CHECK (V102,
 * [#486](https://github.com/NobuData/ouroboros/issues/486)): a person, the GitHub App bot, a
 * service account (#485), or nobody.
 */
export type AuditActorKind = "human" | "bot" | "service" | "system";

/** The four actor kinds as values, in the order V102's CHECK declares them. */
export const AUDIT_ACTOR_KINDS = [
  "human",
  "bot",
  "service",
  "system",
] as const satisfies readonly AuditActorKind[];

/**
 * `workflows.status` — what the rail draws a workflow as (V029,
 * [#132](https://github.com/NobuData/ouroboros/issues/132)).
 *
 * The `workflows_status_valid` CHECK, mirrored the way this file's header says a CHECK
 * becomes a type. Three words, and each is a different thing on mockup 04's `.wf-list`:
 *
 *   * `active` — an ordinary rail entry, and the only status the assign-workflow vocabulary
 *     offers (see `workflows/registry.service.ts`).
 *   * `paused` — the `hotfix-p0` entry, whose err-dot *is* this value and whose caption reads
 *     `5 stages · paused`.
 *   * `archived` — the soft delete. Its version history stays readable, and it is off the rail
 *     and out of the vocabulary.
 */
export type WorkflowStatus = "active" | "paused" | "archived";

/** The three, in the order the CHECK declares them. */
export const WORKFLOW_STATUSES = [
  "active",
  "paused",
  "archived",
] as const satisfies readonly WorkflowStatus[];

/**
 * `ouroboros.workflows` — one workspace's workflow entities (V029,
 * [#132](https://github.com/NobuData/ouroboros/issues/132)), read by P.4
 * ([#135](https://github.com/NobuData/ouroboros/issues/135)).
 *
 * Mockup 04's page head and its `.wf-list` rail: the title, the `v14` chip, the err-dot. The
 * entities that decision **K5** deferred — `runs.workflow_tag` and `queue_items.workflow_tag`
 * are still opaque text by decision **F8**, and V029 deliberately did not come back and
 * tighten them, so **the bridge between a stored tag and one of these rows is the slug**: a
 * lookup on `(organization_id, slug)`, which is unique, and a tag that resolves to nothing is
 * a workflow that was renamed or removed rather than a broken row.
 *
 * **Nothing in this service writes it.** P.3 ([#134](https://github.com/NobuData/ouroboros/issues/134))
 * is the CRUD and publish API and #136 is the seed that fills the rail; P.4 is the first
 * reader, which is why the mirror arrives with it rather than with V029 — a mirrored table
 * with no reader is drift waiting to happen, as {@link GithubIssuesTable} and
 * {@link IssueEstimatesTable} both say from the other side.
 */
export interface WorkflowsTable {
  id: Generated<string>;
  /** The workspace — `organization."id"`, as text. `on delete cascade`, taking the history with it. */
  organization_id: string;
  /**
   * **The name the rest of the product already knows this workflow by.**
   *
   * Lower-case kebab, at most 64 characters by `workflows_slug_format` — which is exactly what
   * a `workflow_tag` can hold, so every tag already stored is a slug this column could carry.
   * Unique within the workspace, and per workspace rather than globally: two tenants both
   * running a `standard-fix` is the ordinary case.
   */
  slug: string;
  /** The human title. Free text — the slug is the identifier, and the two are often the same string. */
  name: string;
  /** `active` on the rail, `paused` as its err-dot, `archived` as the soft delete. */
  status: WorkflowStatus;
  /**
   * **Which published version is in force** — the `v14` chip.
   *
   * Null is *nothing in force yet*: the state of a workflow that has only ever had a draft,
   * which is what **+ New workflow** leaves behind. Not a cache of `max(version)` — held to a
   * real published version of *this* workflow by `workflows_current_version_fk`.
   *
   * P.4's stats read the definition through it, which is why a null renders `not published`
   * rather than a stage count of zero: a workflow with no version in force has no definition
   * to count, and `0 stages` would be a number about a document nobody published.
   */
  current_version: number | null;
  created_at: Stamped;
  updated_at: Stamped;
  /**
   * The workflow template this workflow was instantiated from — `quick-fixes` (V068,
   * [#381](https://github.com/NobuData/ouroboros/issues/381)). Null for a workflow made from
   * scratch. A label rather than a foreign key, set together with `template_version` or not at all.
   */
  template_slug: string | null;
  /** The template version copied at instantiation — the `3` of `quick-fixes@v3`. Null with `template_slug`. */
  template_version: number | null;
  /**
   * The N of the draft's `v{current_version or 0}.N` (V110,
   * [#556](https://github.com/NobuData/ouroboros/issues/556)) — operation batches applied since
   * the draft's base. Written only by `ouroboros.apply_draft_batch()`; back to 0 on publish.
   */
  draft_rev: ColumnType<number, never, never>;
  /**
   * Batches each actor applied to the current draft (V110) — the dry-run footer's
   * `2 copilot edits applied` is `copilot`. Written only by `apply_draft_batch()`.
   */
  provenance_summary: ColumnType<DraftProvenanceSummary, never, never>;
}

/** `workflows.provenance_summary` — operation batches per actor on the current draft (V110, #556). */
export interface DraftProvenanceSummary {
  readonly canvas: number;
  readonly code: number;
  readonly copilot: number;
  readonly suggestion: number;
}

/**
 * `workflow_versions.edited_in` — which editor last wrote a draft (V033,
 * [#167](https://github.com/NobuData/ouroboros/issues/167)).
 *
 * The `workflow_versions_edited_in_known` CHECK, mirrored. Decision **C3** gives a workflow one
 * draft and two editors, and a stale save's `409` names the one whose change it lost to:
 *
 *   * `visual` — the canvas, through `PUT /api/v1/workflows/{id}/draft`.
 *   * `code` — the code editor, through `PUT /api/v1/workflows/{slug}/code`.
 */
export type DraftEditor = "visual" | "code";

/** The two, in the order the CHECK declares them. */
export const DRAFT_EDITORS = ["visual", "code"] as const satisfies readonly DraftEditor[];

/** `dry_runs.status` (V111; `cancelled` since V126, #562). */
export type DryRunStatus =
  "precheck" | "running" | "complete" | "failed" | "budget_stopped" | "cancelled";

/** The statuses a dry run ends in — each terminal and distinct. */
export const DRY_RUN_TERMINAL_STATUSES = [
  "complete",
  "failed",
  "budget_stopped",
  "cancelled",
] as const satisfies readonly DryRunStatus[];

/** `dry_runs.mode` — `deep_build` is reserved until CF.3 (#572). */
export type DryRunMode = "deep" | "deep_build";

/** `dry_run_stages.verdict`. */
export type DryRunStageVerdict = "ok" | "skipped" | "failed" | "not_reached";

/**
 * `dry_run_stages.skip_kind` (V128, #563) — why a skipped stage skipped, as a value the
 * suggestion rules read.
 */
export type DryRunSkipKind =
  "branch_not_taken" | "unreached" | "unresolved_reference" | "nothing_to_do";

/** `dry_run_stages.how` — how a row's result was produced. */
export type DryRunStageHow = "llm" | "replayed" | "deterministic" | "skipped";

/** `dry_run_artifacts.kind`. */
export type DryRunArtifactKind = "overlay_diff" | "plan_excerpt" | "review_excerpt";

/** One entry of `dry_runs.guard_audit` — a call the tool boundary refused. */
export interface DryRunGuardAuditEntry {
  /** Which guard held — `allow_list`, `workspace_boundary`. */
  readonly guard: string;
  /** What was attempted. */
  readonly call: string;
  /** How many times. */
  readonly count: number;
  /** The stage that attempted it. */
  readonly stage_key?: string;
}

/** One entry of `dry_run_artifacts.path_summary`. */
export interface DryRunPathChange {
  readonly path: string;
  readonly added: number;
  readonly removed: number;
}

/**
 * `ouroboros.dry_runs` — one deep dry run of a draft revision against a canonical ticket (V111,
 * [#557](https://github.com/NobuData/ouroboros/issues/557), CC.3), in a domain of its own
 * (decision **W4**): nothing here reaches the run read-model. Written by the orchestrator
 * ([#562](https://github.com/NobuData/ouroboros/issues/562)).
 */
export interface DryRunsTable {
  id: Generated<string>;
  organization_id: string;
  workflow_id: string;
  /** The published version the tested draft was based on; null before the first publish. */
  base_version: number | null;
  /** The draft revision tested. */
  draft_rev: number;
  /** The copilot session that proposed it, or null. */
  session_id: string | null;
  /** The canonical ticket it ran against. */
  ticket_id: string;
  /** The full commit sha the virtual workspace read at. */
  pinned_sha: string;
  mode: Generated<DryRunMode>;
  status: Generated<DryRunStatus>;
  /** Wall time; set exactly when finished. A `bigint`, so a `string` when read. */
  duration_ms: ColumnType<string | null, number | null | undefined, number | null>;
  /** Cents; null when unpriced — never a fabricated 0. */
  cost_cents: number | null;
  /** Tokens metered; null when nothing was. A `bigint`, so a `string` when read. */
  tokens: ColumnType<string | null, number | null | undefined, number | null>;
  /** `[{guard, call, count, stage_key?}]`; `[]` on a clean run. Written as a JSON string. */
  guard_audit: ColumnType<DryRunGuardAuditEntry[], string | undefined, string>;
  /** Generated from {@link guard_audit}: whether it is empty. */
  guards_clean: ColumnType<boolean, never, never>;
  /** The R.2 pre-check's findings; null until it has run. Written as a JSON string. */
  precheck_findings: ColumnType<
    Record<string, unknown>[] | null,
    string | null | undefined,
    string | null
  >;
  /** Why it stopped — set exactly for `failed` and `budget_stopped`. */
  failure_reason: string | null;
  started_at: Generated<Date>;
  finished_at: Date | null;
}

/**
 * `ouroboros.dry_run_stages` — a dry run's per-stage result rows in card order (V111). Writable
 * only while the run is open (`dry_run_stages_open`).
 */
export interface DryRunStagesTable {
  id: Generated<string>;
  organization_id: string;
  dry_run_id: string;
  /** The row's place on the card, from 1. */
  seq: number;
  stage_key: string;
  display_name: string;
  verdict: DryRunStageVerdict;
  how: DryRunStageHow;
  /** The composed result line; blank only for a stage never reached. */
  note: Generated<string>;
  /** See `dry_run_stage_metrics_valid()`. Written as a JSON string. */
  metrics: ColumnType<Record<string, unknown>, string | undefined, string>;
  /** Present exactly when the verdict is `skipped`. */
  skip_reason: string | null;
  started_at: Date | null;
  finished_at: Date | null;
  /** Why it skipped, as a value. Null on a stage that did not skip, or a row older than V128. */
  skip_kind: DryRunSkipKind | null;
  /** On a `nothing_to_do` skip, the ticket label that would have carried the missing input. */
  skip_input: string | null;
}

/** `dry_run_suggestions.source` (V114). */
export type DryRunSuggestionSource = "rule" | "llm";

/** `dry_run_suggestions.status` (V114): written `open`, settled once. */
export type DryRunSuggestionStatus = "open" | "applied" | "ignored";

/** One typed draft operation, as `proposed_ops` and `draft_operations.op` store it (V110). */
export interface StoredDraftOperation {
  readonly kind: string;
  readonly params: Record<string, unknown>;
}

/** `dry_run_suggestions.confidence_basis` — how a figure was scored, and from what. */
export interface DryRunConfidenceBasis {
  readonly method: string;
  readonly inputs: Readonly<Record<string, unknown>>;
}

/**
 * `ouroboros.dry_run_suggestions` — a dry run's improvement suggestions as records with a basis
 * (V114, [#558](https://github.com/NobuData/ouroboros/issues/558); advisory and unscored ones
 * since V128, #563). Nothing but the resolution is ever updated
 * (`dry_run_suggestions_transition`).
 */
export interface DryRunSuggestionsTable {
  id: Generated<string>;
  organization_id: string;
  dry_run_id: string;
  source: DryRunSuggestionSource;
  /** The rule and its version — set exactly on a `rule` suggestion. */
  rule_id: string | null;
  rule_version: number | null;
  title: string;
  body: string;
  /** What the rule computed. Written as a JSON string. */
  evidence: ColumnType<Record<string, unknown>, string, never>;
  /** The operations Apply executes; empty on an advisory suggestion. Written as a JSON string. */
  proposed_ops: ColumnType<StoredDraftOperation[], string, never>;
  /** 0–100 on a rule's suggestion; null exactly on the copilot's. */
  confidence: number | null;
  confidence_basis: ColumnType<DryRunConfidenceBasis, string, never>;
  status: Generated<DryRunSuggestionStatus>;
  /** The `draft_operations` batch an Apply produced. */
  applied_op_batch_id: string | null;
  resolved_by: string | null;
  resolved_at: Date | null;
  created_at: Generated<Date>;
}

/** `review_replay_pairs.disagreement_class` (V114). */
export type ReviewDisagreementClass = "style" | "substance";

/**
 * `ouroboros.review_replay_pairs` — reviewer-pair replays over historical diffs (V114; produced
 * for real by CF.5, #574): the basis the `reviewer-disagreement` suggestion stands on.
 */
export interface ReviewReplayPairsTable {
  id: Generated<string>;
  organization_id: string;
  workflow_id: string;
  replay_set: string;
  sample_ref: string;
  reviewer_stages: string[];
  agreed: boolean;
  disagreement_class: ReviewDisagreementClass | null;
  replayed_at: Date;
}

/**
 * `ouroboros.dry_run_artifacts` — the overlay diff and the plan/review excerpts, at most 64 KiB
 * each with an explicit truncation flag (V111).
 */
export interface DryRunArtifactsTable {
  id: Generated<string>;
  organization_id: string;
  dry_run_id: string;
  kind: DryRunArtifactKind;
  content: string;
  truncated: boolean;
  /** The size before truncation. A `bigint`, so a `string` when read. */
  original_bytes: ColumnType<string, number, never>;
  /** `[{path, added, removed}]` on an overlay diff; null on an excerpt. Written as a JSON string. */
  path_summary: ColumnType<DryRunPathChange[] | null, string | null | undefined, never>;
  created_at: Stamped;
}

/** `copilot_sessions.status` (V107, #555). */
export type CopilotSessionStatus = "active" | "promoted" | "discarded";

/** One entry of `copilot_sessions.model_provenance` — the alias an exchange resolved to (Z.1). */
export interface CopilotModelProvenanceEntry {
  /** The copilot reply's `copilot_messages.seq`. Strictly rising. */
  readonly seq: number;
  /** The routing alias the `copilot-workflow` task kind resolved to. */
  readonly alias: string;
  /** The model the chain's primary hop named. */
  readonly model_id: string;
}

/**
 * `ouroboros.copilot_sessions` — one Workflow Copilot conversation (V107,
 * [#555](https://github.com/NobuData/ouroboros/issues/555), CC.1), bound to the workflow whose
 * shared draft it edits. At most one active session per workflow (`copilot_sessions_one_active`).
 */
export interface CopilotSessionsTable {
  id: Generated<string>;
  organization_id: string;
  /** The workflow whose draft this conversation edits, of the same workspace. */
  workflow_id: string;
  /** `active` while editing; `promoted` or `discarded` once closed — both terminal. */
  status: Generated<CopilotSessionStatus>;
  /**
   * The resolved alias per exchange: `[{seq, alias, model_id}]`, appended to, never rewritten
   * (`copilot_sessions_transition`). Written as a JSON string.
   */
  model_provenance: ColumnType<CopilotModelProvenanceEntry[], string | undefined, string>;
  /** The `draft: security-patch` tag — the workflow slug grammar. */
  draft_name: string;
  /** Who started it; null once that person is removed. */
  created_by: string | null;
  created_at: Stamped;
  /** When promoted or discarded; null exactly while active. */
  closed_at: Date | null;
  /** The highest `copilot_messages.seq` handed out. Written only by the allocating trigger. */
  last_seq: ColumnType<number, never, never>;
}

/** `copilot_messages.role`. */
export type CopilotMessageRole = "user" | "copilot";

/** `copilot_messages.status`. */
export type CopilotMessageStatus = "streaming" | "complete" | "interrupted";

/** One `ask_user` question of a reply — a chip row — with its answer once given. */
export interface CopilotChoice {
  readonly prompt: string;
  readonly options: readonly string[];
  readonly selected: string | null;
  readonly answered_at: string | null;
}

/** One operation of a reply's tool trace: what was proposed, and what became of it. */
export interface CopilotTraceOperation {
  /** The operation as proposed — `{kind, params}`. */
  readonly op: { readonly kind: string; readonly params?: Record<string, unknown> };
  readonly outcome: "proposed" | "applied" | "bounced";
  /** The validator's message — present exactly on a bounce. */
  readonly validator_message?: string;
}

/** `copilot_messages.tool_trace` — how a reply came to be. */
export interface CopilotToolTrace {
  readonly operations: readonly CopilotTraceOperation[];
  readonly reads: readonly { readonly tool: string; readonly [key: string]: unknown }[];
  readonly dry_run_proposals: readonly {
    readonly ticket: string;
    readonly [key: string]: unknown;
  }[];
}

/**
 * `ouroboros.copilot_messages` — the messages of a session in order (V107, CC.1): bubbles, the
 * `ask_user` questions with their answers, and the tool trace behind each reply. `seq` is
 * allocated in commit order by `copilot_messages_allocate_seq()` and never supplied.
 */
export interface CopilotMessagesTable {
  id: Generated<string>;
  organization_id: string;
  session_id: string;
  /** The message's place in its session, from 1. Allocated, never supplied. */
  seq: ColumnType<number, never, never>;
  role: CopilotMessageRole;
  /** The bubble's text. Empty only while streaming or when interrupted. */
  body: Generated<string>;
  /** The chip rows, copilot replies only. Written as a JSON string or null. */
  choices: ColumnType<CopilotChoice[] | null, string | null | undefined, string | null>;
  /** `{operations, reads, dry_run_proposals}`. Written as a JSON string. */
  tool_trace: ColumnType<CopilotToolTrace, string | undefined, string>;
  /** Prompt tokens; null when not metered, and always for a user message. */
  tokens_in: number | null;
  /** Completion tokens; null with `tokens_in`. */
  tokens_out: number | null;
  /** Cents; null when not priced — never a fabricated 0 — and only on a metered exchange. */
  cost_cents: number | null;
  /** `streaming → complete | interrupted` only; a user message is always `complete`. */
  status: Generated<CopilotMessageStatus>;
  created_at: Stamped;
}

/** `draft_operations.actor` (V110, #556). */
export type DraftOperationActor = "canvas" | "code" | "copilot" | "suggestion";

/**
 * `ouroboros.draft_operations` — per-operation provenance on a workflow's shared draft (V110,
 * [#556](https://github.com/NobuData/ouroboros/issues/556), CC.2). Written only by
 * `ouroboros.apply_draft_batch()`; the application role may read it and nothing else.
 */
export interface DraftOperationsTable {
  id: GeneratedAlways<string>;
  organization_id: string;
  workflow_id: string;
  /** The `workflows.current_version` the operation was applied over; null before the first publish. */
  base_version: number | null;
  /** The N of `v{base}.N` the operation's batch produced. */
  draft_rev: number;
  /** The atomic group — one `apply_draft_batch()` call. */
  batch_id: string;
  /** Position within the batch, from 1. */
  seq: number;
  /** `{kind, params}` — `draft_op_shape_valid()`. */
  op: ColumnType<{ kind: string; params: Record<string, unknown> }, never, never>;
  actor: DraftOperationActor;
  actor_user_id: string | null;
  /** The copilot session, for `copilot` and `suggestion` operations; null once the session is swept. */
  session_id: string | null;
  suggestion_id: string | null;
  applied_at: GeneratedAlways<Date>;
}

/** `workflow_draft_node_provenance.provenance` (V110, #556) — who a draft's stage is by. */
export type DraftNodeProvenance = "human" | "copilot" | "suggestion" | "published";

/**
 * `ouroboros.workflow_draft_node_provenance` — per stage of each workflow's draft, who added it
 * (V110, [#556](https://github.com/NobuData/ouroboros/issues/556)): derived from
 * {@link DraftOperationsTable}, so a stage a person has since reconfigured reads `human`.
 * **Read only**, and no row for a workflow without a draft.
 */
export interface WorkflowDraftNodeProvenanceView {
  workflow_id: string;
  organization_id: string;
  /** The stage's `id` in the draft's `definition.nodes`. */
  node_id: string;
  provenance: DraftNodeProvenance;
  /** The `draft_rev` whose batch added the stage; null for a `published` one. */
  added_rev: number | null;
}

/**
 * `ouroboros.workflow_versions` — a workflow's version history plus its one mutable draft
 * (V029, [#132](https://github.com/NobuData/ouroboros/issues/132)).
 *
 * **Decision P1: published versions are immutable, and the draft is the row that becomes
 * one.** A run pins the version it executed, so editing a published definition would rewrite
 * what that run did. `workflow_versions_no_update` enforces it in the database for every role,
 * which is why there is no `Updateable` counterpart to {@link NewWorkflowVersion} — the same
 * shape of rule {@link IssueEstimatesTable} and {@link AuditEventsTable} carry.
 *
 * **`version is null` *is* the draft**, rather than an `is_draft` flag beside a number the row
 * has not earned: `workflow_versions_version_publish_stamp` ties the number to the publish
 * stamp, so a row has both or neither and no reader has to know which of two facts wins.
 * `workflow_versions_one_draft_idx` holds a workflow to at most one of them.
 */
export interface WorkflowVersionsTable {
  id: Generated<string>;
  /**
   * The workflow this is a version of, and the whole of this row's tenancy.
   *
   * V017's and V026's choice: a version has no meaning apart from a workflow and every read
   * enters through one, so the single cascading foreign key is its tenancy and there is no
   * second `organization_id` for a trigger to keep in agreement.
   */
  workflow_id: string;
  /** The published version number — dense from 1, assigned by publishing, never reused. Null is the draft. */
  version: number | null;
  /**
   * The P.2 DSL document ([#133](https://github.com/NobuData/ouroboros/issues/133)).
   *
   * CHECKed to be a jsonb *object* and no further — the grammar has one owner, and an empty
   * `{}` is the legal state of a canvas with nothing on it yet. So what is stored here is
   * **not** known to be a valid document, and a reader that needs one parses it:
   * `validateWorkflowDocument` for the whole grammar, or — for the rail's two facts —
   * `workflows/stats.repository.ts`, which asks PostgreSQL for the node count and the terminal
   * actions and treats anything else as a document it cannot read.
   *
   * `ColumnType` for {@link IssueEstimatesTable.breakdown}'s reason: `pg` hands a `jsonb`
   * column back parsed, and Kysely wants the value *written* to be the string a driver will
   * send — so every write goes through `JSON.stringify`. `unknown` on the way out rather than
   * a document type, because the column's own constraint promises no more than an object.
   */
  definition: ColumnType<unknown, string, string>;
  /** When this row became a version. Null exactly while {@link version} is null. */
  published_at: Date | null;
  /**
   * Who pressed Publish — `"user"."id"`, `on delete set null`.
   *
   * Nullable because a version can be published by a seed or a template import, and the
   * set-null rather than a cascade because removing a person must not delete what they
   * published. That set-null is the one update `workflow_versions_no_update` permits.
   */
  published_by: string | null;
  /** What changed, in the publisher's words. Optional, never blank, and never on a draft. */
  change_note: string | null;
  /**
   * **Which editor last wrote this draft** — {@link DraftEditor} (V033,
   * [#167](https://github.com/NobuData/ouroboros/issues/167)).
   *
   * What a stale save's `409` names. Null on a draft neither editor has written since it was
   * created or seeded, and on every published version (`workflow_versions_edited_in_draft_only`).
   */
  edited_in: DraftEditor | null;
  created_at: Stamped;
  /**
   * **Last edited** — the mockup's *Last edited 2h ago*.
   *
   * Moved by the touch trigger only while the row is a draft: a published version cannot be
   * edited, so its stamp stays where publishing left it rather than drifting when the foreign
   * key erases an attribution.
   */
  updated_at: Stamped;
}

/**
 * `ticket_sources.kind` — which tracker a source is (V030, decision **P6**).
 *
 * The `ticket_sources_kind` CHECK, mirrored the way this file's header says a CHECK becomes a
 * type, and **the key Q.2's registry resolves a provider by**
 * ([#139](https://github.com/NobuData/ouroboros/issues/139)). That is what makes this union
 * different from the other vocabularies here: the others partition something a page renders,
 * and this one partitions the set of implementations a build has.
 *
 * `custom` is in the set from the start rather than added when somebody needs it — it is what
 * a community provider registers as, and leaving it out would mean the first such provider
 * needed a migration before it could store a row.
 */
export type TicketSourceKind = "github" | "gitlab" | "jira" | "linear" | "custom";

/**
 * The five, in the order the CHECK declares them.
 *
 * Iterated by `ticket-sources/ticket-source.registry.ts`, which answers *which kinds does this
 * build have a provider for* by filtering this list — so the catalog's order is the
 * migration's rather than an injector's.
 */
export const TICKET_SOURCE_KINDS = [
  "github",
  "gitlab",
  "jira",
  "linear",
  "custom",
] as const satisfies readonly TicketSourceKind[];

/**
 * `ticket_sources.status` — the sync loop's filter and the settings list's dot (V030).
 *
 * Three states rather than a boolean, and the third is the reason: a source that is *failing*
 * must not be confusable with one somebody switched off, because the two are fixed by
 * different people. `active` is the working state and the only one Q.2's loop polls, `paused`
 * is a person's choice, and `error` is the sync's own report.
 *
 * All four provider error classes coarsen into `error` — see
 * `ticket-sources/ticket-source.errors.ts`, which carries that table and the
 * {@link TicketSourcesTable.status_reason} that keeps them distinguishable.
 */
export type TicketSourceStatus = "active" | "paused" | "error";

/** The three, in the order the CHECK declares them. */
export const TICKET_SOURCE_STATUSES = [
  "active",
  "paused",
  "error",
] as const satisfies readonly TicketSourceStatus[];

/**
 * `tickets.state` — the one state vocabulary every tracker in the set maps onto (V030).
 *
 * The same two words {@link GithubIssueState} carries, and deliberately the same two: Jira's
 * workflow states and Linear's are richer than two, and collapsing them is the **provider's**
 * job in `mapTicket`. A wider union here would be a filter whose options changed depending on
 * which tracker a workspace happened to use.
 */
export type TicketState = "open" | "closed";

/** The two, in the order the CHECK declares them. */
export const TICKET_STATES = ["open", "closed"] as const satisfies readonly TicketState[];

/**
 * `ouroboros.ticket_sources` — where a workspace's tickets come from (V030,
 * [#138](https://github.com/NobuData/ouroboros/issues/138)), polled by Q.2
 * ([#139](https://github.com/NobuData/ouroboros/issues/139)).
 *
 * One row per configured tracker per workspace. Decision **P6**, and the reason mockup 04's
 * trigger node reads `Issue queued` rather than *GitHub issue queued*.
 *
 * **Almost nothing reads this interface — reads go through {@link TicketSourcesPublicView}.**
 * The table is declared because {@link credentials_encrypted} lives on it and nowhere else,
 * and because a write has to name a table; the view is declared because the credential is
 * absent from it, which is what makes *"never selected by read paths"* a property of the
 * projection rather than of everybody's care. `ticket-sources.repository.ts` has exactly one
 * statement that names this table for reading, and it selects one column.
 */
export interface TicketSourcesTable {
  id: Generated<string>;
  /** Owning workspace. `on delete cascade` — a deleted workspace takes its sealed credentials with it. */
  organization_id: string;
  /** Which tracker, and the key the provider registry resolves by. */
  kind: TicketSourceKind;
  /** What the settings list calls this source. Unique per workspace — the one column here nothing external owns. */
  display_name: string;
  /**
   * Non-secret settings: a base URL, the project keys to poll, a GitHub-kind source's
   * repository list.
   *
   * `unknown` on the way out rather than a shape, because the column's CHECK promises an
   * object and no more: the per-kind grammar belongs to the provider that reads it, and a type
   * spelled here would be GitHub's grammar under a neutral name — the special case V030 exists
   * to remove. A provider parses it in `validateConfig`.
   *
   * `ColumnType` for {@link WorkflowVersionsTable.definition}'s reason: `pg` hands a `jsonb`
   * column back parsed, and Kysely wants the value *written* to be the string a driver will
   * send, so every write goes through `JSON.stringify`.
   */
  config: ColumnType<unknown, string, string>;
  /**
   * The sealed credential, or null while a source is configured and not yet credentialed.
   *
   * One of `VaultService`'s envelopes, always — `ticket_sources_credentials_sealed` refuses
   * anything else, for *every* writer rather than for the service that is supposed to
   * encrypt. Selected by one statement in this service and decrypted inside the call that
   * needs it; see `ticket-sources.repository.ts` and `ticket-sources.service.ts`.
   */
  credentials_encrypted: string | null;
  /** `active` | `paused` | `error`. Defaults to `active`: a source somebody just added is meant to be polled. */
  status: Generated<TicketSourceStatus>;
  /**
   * Why it is in that state, in words fit to render — `rate limited until 14:20 UTC` (V031,
   * [#139](https://github.com/NobuData/ouroboros/issues/139)).
   *
   * Null when there is nothing to say. Composed by `ticket-source.errors.ts` from a closed set
   * of phrases, never from a provider's error body.
   */
  status_reason: string | null;
  /**
   * The watermark the next incremental sync sends to the tracker.
   *
   * **Opaque**, and that is an acceptance criterion of Q.2 rather than a convenience: the loop
   * stores what a provider returned and never interprets it. Null until a poll has produced
   * one, which is what makes a poll a full sync rather than an incremental one.
   */
  sync_cursor: string | null;
  /** When this source was last polled successfully. Null until the first poll; moved by a poll that found nothing. */
  synced_at: Date | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.ticket_sources_public` — every column of {@link TicketSourcesTable} except the
 * sealed credential (V030, widened by V031).
 *
 * **What every read path selects.** The secret is not forgotten here, it is *absent*: there is
 * nothing for a listing, a join or a debug dump to leak. `ouroboros-db/tests/constraints.sql`
 * asserts the column list against `information_schema`, so a later migration that widened it
 * back would fail that build rather than quietly re-expose the column.
 *
 * It is in {@link READ_ONLY_VIEWS}, and it is the first entry there that PostgreSQL itself
 * would happily accept a write through — one base table, no filter, so it is auto-updatable.
 * That makes the rule *more* necessary rather than less: an `insertInto` here would compile,
 * run, and create a source with no credential and no way to be given one.
 */
export interface TicketSourcesPublicView {
  id: string;
  organization_id: string;
  kind: TicketSourceKind;
  display_name: string;
  config: unknown;
  status: TicketSourceStatus;
  sync_cursor: string | null;
  synced_at: Date | null;
  created_at: Date;
  updated_at: Date;
  /** V031's column, appended rather than inserted, so V030's ten keep their ordinals. */
  status_reason: string | null;
}

/**
 * `ouroboros.tickets` — the canonical intake row (V030,
 * [#138](https://github.com/NobuData/ouroboros/issues/138)), written by Q.2's sync loop
 * ([#139](https://github.com/NobuData/ouroboros/issues/139)).
 *
 * One row per ticket per source, whatever tracker it came from. Source-agnostic by
 * construction: no repository, no issue number, no `gh_` prefix — decision **P6**, and the
 * four columns of {@link GithubIssuesTable} that stop being columns are named in V030's
 * header.
 *
 * **Decision K3 still applies, generalized: this is a cache and the tracker is the source of
 * truth.** Exactly one column below is this product's — {@link sizing_status} — and it keeps
 * V014's four values and V014's default *verbatim*, which is what lets the estimation pipeline
 * stay as it is. Everything from {@link external_id} to {@link source_updated_at} is a copy of
 * something a tracker owns, and nothing in this service authors one.
 *
 * **`github_issues` is still the shipped intake table.** V030 generalized additively and left
 * it exactly as it was found, and the cut-over — the intake surfaces reading this table, the
 * estimates re-pointing at {@link id} — belongs to Q.3
 * ([#140](https://github.com/NobuData/ouroboros/issues/140)), which is the ticket that makes
 * GitHub a provider. What Q.2 contributes is the writer.
 */
export interface TicketsTable {
  id: Generated<string>;
  /** Owning workspace, and the leading column of every read. Held to the source's own workspace by a trigger. */
  organization_id: string;
  /** Where this ticket came from. The upsert key with {@link external_id}. */
  source_id: string;
  /**
   * The tracker's own identity — `485`, `PROJ-142`, a Linear uuid.
   *
   * Text, which is what makes those three one column, and unique within its source rather than
   * globally: every tracker has a first ticket.
   */
  external_id: string;
  /**
   * The display form — `#485`, `PROJ-142`, `ENG-123`.
   *
   * Supplied by the provider rather than computed, because a Linear key has no relationship to
   * the uuid that identifies it. Deliberately not unique: two sources may hold the same key.
   */
  external_key: string;
  /** The ticket in its own tracker — the href behind *"Open ↗"*, constrained to `https` and a host. */
  external_url: string;
  /** Title as the tracker currently has it. Overwritten by every sync that sees it change. */
  title: string;
  /** Body in full, or null when the tracker's is. */
  body: string | null;
  /** `open` | `closed`. Collapsing a richer workflow onto these two is the provider's job. */
  state: TicketState;
  /**
   * The **tracker's** label names as a JSON array of strings — not this product's vocabulary.
   *
   * `ColumnType` for {@link GithubIssuesTable.labels}' reason: parsed on the way out, a string
   * on the way in.
   */
  labels: ColumnType<string[], string, string>;
  /**
   * Who opened it, in whatever form the tracker returns — a GitHub login, a Jira account id, a
   * Linear display name.
   *
   * **No login grammar**, deliberately: V014's GitHub pattern on a source-agnostic column
   * would reject legitimate authors from three of the five kinds. Null when the tracker
   * returns no author.
   */
  author: string | null;
  /** When the tracker says it was opened — and the column the backlog's newest-first ordering is defined over. */
  source_created_at: Date;
  /** The tracker's last-updated time. Not nullable: a row without one could not take part in an incremental sync. */
  source_updated_at: Date;
  /**
   * When this row was last confirmed against its source.
   *
   * Moved by every sync, including one that found nothing changed. Distinct from
   * {@link updated_at}, which the touch trigger moves only when the row actually differed.
   */
  synced_at: Generated<Date>;
  /** Our sizing pipeline. V014's four values and default, verbatim — see {@link SizingStatus}. */
  sizing_status: Generated<SizingStatus>;
  /**
   * Provider specifics the canonical columns do not name — a GitHub repository, a Jira
   * project, a Linear team.
   *
   * Where `github_repo_id` went (decision **P6**), and still queryable: the repository filter
   * becomes a containment query served by `tickets_meta_idx`. `unknown` on the way out for
   * {@link TicketSourcesTable.config}'s reason.
   */
  meta: ColumnType<unknown, string, string>;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `draft_batches.status` — where a planning batch is in its life (V034).
 *
 * `pushing` is also the state a batch rests in when a push stopped short — a throttle, a failed
 * draft — because it is the state a resume starts from (AL.3,
 * [#279](https://github.com/NobuData/ouroboros/issues/279)).
 */
export type DraftBatchStatus = "drafting" | "sized" | "pushing" | "pushed" | "abandoned";

/** The five, in the order the CHECK declares them. */
export const DRAFT_BATCH_STATUSES = [
  "drafting",
  "sized",
  "pushing",
  "pushed",
  "abandoned",
] as const satisfies readonly DraftBatchStatus[];

/** `ticket_drafts.push_state` — one draft's progress through a push (V034, decision N6). */
export type DraftPushState = "pending" | "pushed" | "failed";

/** The three, in the order the CHECK declares them. */
export const DRAFT_PUSH_STATES = [
  "pending",
  "pushed",
  "failed",
] as const satisfies readonly DraftPushState[];

/**
 * `ticket_drafts.push_error` — why a draft's push failed, as V034's
 * `ticket_draft_push_error_valid` holds it: a machine code, a sentence, and an optional object.
 */
export interface DraftPushError {
  /** `^[a-z][a-z0-9_]*$`, at most 64 characters — what a client branches on. */
  readonly code: string;
  /** Non-blank, at most 1024 characters — what a person reads. */
  readonly message: string;
  /** Anything further, as an object. */
  readonly detail?: Readonly<Record<string, unknown>>;
}

/** `ticket_drafts.provenance` — whether a person has edited a draft since it was planned (V037). */
export type DraftProvenance = "planned" | "edited";

/** The two, in the order the CHECK declares them. */
export const DRAFT_PROVENANCES = [
  "planned",
  "edited",
] as const satisfies readonly DraftProvenance[];

/** `planning_epics.tint` — the lane's colour token (V036). */
export type EpicTint = "accent" | "model" | "warn" | "ok" | "neutral";

/** The five, in the order the CHECK declares them. */
export const EPIC_TINTS = [
  "accent",
  "model",
  "warn",
  "ok",
  "neutral",
] as const satisfies readonly EpicTint[];

/** `planning_epics.status` — how the lane is drawn (V036). */
export type EpicStatus = "active" | "proposed" | "done" | "unscoped";

/** The four, in the order the CHECK declares them. */
export const EPIC_STATUSES = [
  "active",
  "proposed",
  "done",
  "unscoped",
] as const satisfies readonly EpicStatus[];

/** `epic_mirrors.kind` — what an epic became in one source (V036). */
export type EpicMirrorKind = "milestone" | "parent_issue" | "jira_epic";

/** The three, in the order the CHECK declares them. */
export const EPIC_MIRROR_KINDS = [
  "milestone",
  "parent_issue",
  "jira_epic",
] as const satisfies readonly EpicMirrorKind[];

/**
 * `ouroboros.draft_batches` — one generation run from mockup 09's generator card (V034, V036).
 *
 * Mirrored by AL.3 ([#279](https://github.com/NobuData/ouroboros/issues/279)), whose push service
 * is the first thing here to read one. Held to its target source's and its epic's workspace by
 * triggers, which is what makes *a push cannot target another organization's source* true in
 * the database as well as in the service's `where`.
 */
export interface DraftBatchesTable {
  id: Generated<string>;
  /** Owning workspace. */
  organization_id: string;
  /** What somebody asked for. */
  source_prompt: string;
  /** The structured outline, when one was given. */
  outline: string | null;
  /** Which planner produced the drafts — `outline-v0`. */
  planner: string;
  /** The source a push files into. Same workspace, by trigger. */
  target_source_id: string;
  /** The milestone name a push ensures and assigns, or null. */
  target_milestone: string | null;
  auto_size: Generated<boolean>;
  queue_small: Generated<boolean>;
  status: Generated<DraftBatchStatus>;
  created_by: string | null;
  created_at: Stamped;
  updated_at: Stamped;
  /** The planning epic the batch's drafts belong to (V036), or null. */
  epic_id: string | null;
}

/**
 * `ouroboros.ticket_drafts` — one proposed ticket in a batch (V034).
 *
 * `push_state`, `pushed_ticket_id` and `push_error` move together under two database rules the
 * push service is written against: `ticket_drafts_push_state_coherent` (a `pushed` draft has no
 * error, a `failed` one has one and no ticket) and `ticket_drafts_push_state_transition` (a
 * pushed draft names its ticket and never moves again).
 */
export interface TicketDraftsTable {
  id: Generated<string>;
  batch_id: string;
  /** The planner's key within the batch — `OTA-3`. Unique per batch. */
  local_key: string;
  title: string;
  body: string | null;
  /** Whether the draft is in the push. */
  selected: Generated<boolean>;
  suggested_workflow: string | null;
  push_state: Generated<DraftPushState>;
  /** The canonical ticket a push created, once it has. */
  pushed_ticket_id: string | null;
  /** Parsed on the way out; a JSON string on the way in. */
  push_error: ColumnType<DraftPushError | null, string | null, string | null>;
  created_at: Stamped;
  updated_at: Stamped;
  /**
   * Whose words the draft holds (V037, [#280](https://github.com/NobuData/ouroboros/issues/280)):
   * `planned` as the planner answered, `edited` once a person has changed its title or body.
   */
  provenance: Generated<DraftProvenance>;
  /**
   * Where in research the draft came from (V125, [#624](https://github.com/NobuData/ouroboros/issues/624)),
   * or null for a draft research did not write. Parsed on the way out; a JSON string on the way in.
   */
  research_provenance: ColumnType<
    DraftResearchProvenance | null,
    string | null | undefined,
    string | null
  >;
  /** The tracker milestone this draft is filed under, winning over the batch's (V125). */
  milestone_name: string | null;
  /** The due date sent when the push creates {@link milestone_name}, `YYYY-MM-DD` (V125). */
  milestone_due: ColumnType<string | null, string | null | undefined, string | null>;
  /** The labels the push sends (V125). Parsed on the way out; a JSON string on the way in. */
  labels: ColumnType<string[], string | undefined, string>;
}

/**
 * `ticket_drafts.research_provenance` (V125, `draft_research_provenance_valid`): the investigation
 * a draft came from, and the matrix gap or roadmap item it was written for.
 */
export interface DraftResearchProvenance {
  investigation_id: string;
  /** A matrix gap, or an item of a roadmap document. */
  origin: "gap" | "roadmap";
  /** The gap's capability; null for a roadmap item. */
  capability: string | null;
  /** The gap's severity; null for a roadmap item. */
  severity: "high" | "med" | null;
  /** The roadmap item's key; null for a gap. */
  item_key: string | null;
  /** The effort the brief proposed, or null. */
  effort: "xs" | "s" | "m" | "l" | "xl" | null;
  /** The `source_records` ids the draft cites. */
  sources: string[];
}

/**
 * `ouroboros.ticket_dependencies` — `blocker blocks blocked`, over drafts and tickets alike (V035).
 *
 * Each end is exactly one of a draft or a ticket; a push rewrites a draft end to the ticket it
 * became, in the transaction that creates the ticket.
 */
export interface TicketDependenciesTable {
  id: Generated<string>;
  organization_id: string;
  blocker_draft_id: string | null;
  blocker_ticket_id: string | null;
  blocked_draft_id: string | null;
  blocked_ticket_id: string | null;
  /** `planned` or `synced`. */
  origin: Generated<string>;
  created_at: Stamped;
  updated_at: Stamped;
}

/** `reestimation_runs.status` — where one night of the re-estimation job is (V039). */
export type ReestimationRunStatus = "running" | "succeeded" | "failed";

/**
 * `ouroboros.reestimation_runs` — one night of AL.5's nightly re-estimation job (V039,
 * [#281](https://github.com/NobuData/ouroboros/issues/281)).
 *
 * Deployment-wide: *when it ran* is any workspace's to read. `night` is unique, which is what lets
 * every replica schedule the job while only the first to start a night runs it.
 */
export interface ReestimationRunsTable {
  id: Generated<string>;
  /** The UTC date of the scheduled slot this run belongs to. */
  night: ColumnType<Date, string, string>;
  started_at: Generated<Date>;
  finished_at: Date | null;
  status: Generated<ReestimationRunStatus>;
  /** The most tickets the run was allowed to queue, across every workspace. */
  batch_limit: number;
}

/**
 * `ouroboros.reestimation_run_counts` — what one run did in one workspace (V039).
 *
 * Tenant data, which is why it is not a column of {@link ReestimationRunsTable}. `queued +
 * in_flight = found`, by constraint.
 */
export interface ReestimationRunCountsTable {
  run_id: string;
  organization_id: string;
  /** Open, unsized tickets of this workspace the run selected. */
  found: number;
  /** How many were handed to the orchestrator. */
  queued: number;
  /** How many the orchestrator was already sizing. */
  in_flight: number;
}

/** `ouroboros.planning_epics` — one lane on mockup 09's roadmap (V036). */
export interface PlanningEpicsTable {
  id: Generated<string>;
  organization_id: string;
  name: string;
  tint: Generated<EpicTint>;
  start_month: Date | null;
  end_month: Date | null;
  status: Generated<EpicStatus>;
  sort_order: number;
  roadmap_name: string | null;
  roadmap_window: string | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.planning_epic_progress` — every epic with its `12 issues · 8 done` chip computed
 * from linked ticket states (V036).
 *
 * A **view**, mirrored by AL.4 ([#280](https://github.com/NobuData/ouroboros/issues/280)) for the
 * roadmap payload: the one definition of *done* the card and the API share. The counts are
 * `bigint`s and therefore arrive as strings.
 */
export interface PlanningEpicProgressView {
  epic_id: string;
  organization_id: string;
  name: string;
  tint: EpicTint;
  start_month: Date | null;
  end_month: Date | null;
  status: EpicStatus;
  sort_order: number;
  roadmap_name: string | null;
  roadmap_window: string | null;
  ticket_count: string;
  done_count: string;
}

/** `ouroboros.epic_tickets` — which tickets an epic counts (V036). */
export interface EpicTicketsTable {
  id: Generated<string>;
  epic_id: string;
  ticket_id: string;
  created_at: Stamped;
}

/**
 * `ouroboros.epic_mirrors` — where an epic lives in one source (V036).
 *
 * `(epic_id, source_id, kind)` is unique, and it is the push's idempotency key for a container: a
 * second push reads the row rather than asking the tracker again.
 */
export interface EpicMirrorsTable {
  id: Generated<string>;
  epic_id: string;
  source_id: string;
  kind: EpicMirrorKind;
  external_ref: string;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.token_usage_daily` — per-workspace, per-day, per-provider rollup of
 * {@link TokenUsageTable} (V010).
 *
 * A **view**, and a plain one rather than materialized: decision F10 again. The read behind
 * mockup 02's *Token spend · today*.
 *
 * Every aggregate below is a `bigint` or a `numeric` and therefore arrives as a **string** —
 * `pg` will not narrow either to a `number` on its own, and it is right not to. The dashboard
 * repository casts in SQL rather than converting here, so the value that reaches JavaScript
 * is one PostgreSQL already knows fits.
 */
export interface TokenUsageDailyView {
  organization_id: string;
  /**
   * The **UTC** calendar day `occurred_at` falls in, fixed rather than session-dependent.
   *
   * A `date` column, which `pg` parses into a `Date` at the *process's* local midnight — so
   * comparing it against a `Date` computed in UTC is a bug on any machine that is not on UTC.
   * Filter it against a `'YYYY-MM-DD'` string cast to `date` instead; `dashboard.repository.ts`
   * is where that is done and where the trap is written down.
   */
  day: Date;
  provider: string;
  events: string;
  /**
   * How many of the day's events have no `cost_cents` yet.
   *
   * Non-zero means {@link TokenUsageDailyView.cost_cents} is a **lower bound**, which is the
   * `≈` on the card. Today it is every event; #92 prices them.
   */
  unpriced_events: string;
  tokens_in: string;
  tokens_out: string;
  /** `tokens_in + tokens_out` summed — the `4.2M` the stat renders. */
  tokens_total: string;
  /** Cost of the day's **priced** events in cents, and null when none of them are priced. */
  cost_cents: string | null;
  /** The usage rows' data origin (V154, DJ.2): one row per origin. */
  origin: DataOrigin;
}

/**
 * `ouroboros.org_policies_effective` — every workspace's policies with the defaults resolved
 * (V075, [#382](https://github.com/NobuData/ouroboros/issues/382)). **Read here, write the table.**
 */
export interface OrgPoliciesEffectiveView {
  organization_id: string;
  /** Whether dry-run is active — `false` for a workspace that has never answered (no row). */
  dry_run: boolean;
  /** Whether the workspace has answered — an `org_policies` row whose `dry_run` is not null. */
  is_explicit: boolean;
  /** When a policy last changed, or null when nothing ever has. */
  updated_at: Date | null;
  updated_by: string | null;
}

/**
 * `ouroboros.workspace_settings_effective` — every workspace's settings with the defaults
 * resolved (V011).
 *
 * One row per workspace whether or not it has a {@link WorkspaceSettingsTable} row, which is
 * what makes a newly created workspace read `auto_merge_on_checks = false` from the database
 * rather than from an application default. **Read here, write the table.**
 */
export interface WorkspaceSettingsEffectiveView {
  organization_id: string;
  /** The switch's position, `false` for a workspace that has never set it. */
  auto_merge_on_checks: boolean;
  /** Whether the workspace has ever written a settings row — i.e. whether the values are choices or defaults. */
  is_explicit: boolean;
  /** When a setting last changed, or null when nothing ever has. Not coalesced: there is no honest time to invent. */
  updated_at: Date | null;
  updated_by: string | null;
  /**
   * Whether certificate-less runner enrollment is permitted, `false` for a workspace that has
   * never set it (V041, [#250](https://github.com/NobuData/ouroboros/issues/250)).
   *
   * Last rather than beside `auto_merge_on_checks`, because `create or replace view` may
   * append columns and may not reorder them — see V041.
   */
  runner_bearer_fallback: boolean;
  /** The allow-once exception TTL ceiling in minutes, 1440 unless set (V096). */
  guardrail_exception_max_ttl_minutes: number;
  /** The action token lifetime in minutes, 2880 unless set (V096). */
  action_token_ttl_minutes: number;
  /** The lowest role that may start an investigation, `member` unless set (V123). */
  research_start_role: ResearchStartRole;
  /** The most one deep dry run may spend, in cents — 1000 unless set (V126). */
  dry_run_cap_cents: number;
  /** How many live runs may execute at once — 1 unless set (V146). */
  live_run_ceiling: number;
}

/**
 * The entries of {@link Database} that are **views**, and are therefore read-only.
 *
 * The same kind of rule {@link LIBRARY_OWNED_TABLES} is, and stated for the same reason: a
 * type cannot express it usefully. Kysely will happily compile an `insertInto` against either
 * of these, and PostgreSQL will refuse it at run time — an auto-updatable view needs a single
 * base table and neither of these has one. Both are windows onto a table this mirror also
 * declares, and that table is where a write goes.
 *
 * **`ticket_sources_public` (V030, [#138](https://github.com/NobuData/ouroboros/issues/138))
 * is the third, and it is the first entry here that PostgreSQL itself would accept a write
 * through**: one base table, no filter, so it is auto-updatable and the run-time refusal the
 * paragraph above relies on does not arrive. That makes the rule load-bearing rather than
 * belt-and-braces — an `insertInto` here would compile *and* succeed, and would create a
 * ticket source whose sealed credential column the statement had no way to reach. Writes go
 * to `ticket_sources`, which {@link Database} also declares.
 *
 * **`runs_with_stage` (V045, [#298](https://github.com/NobuData/ouroboros/issues/298)) is the
 * one entry here a caller is meant to reach for by name.** It is `runs` with the stage meter
 * resolved from stage history, and the amendment on
 * [#64](https://github.com/NobuData/ouroboros/issues/64) is the four run reads moving onto it;
 * {@link RunWithStage} and {@link Run} are the same shape, which `schema.spec.ts` asserts at
 * the type level so the move stays a one-word change. Writes still go to `runs`.
 *
 * **`v_run_guardrails_latest` (V048, [#301](https://github.com/NobuData/ouroboros/issues/301))
 * is the eighth**, and it is here for the reason this list exists rather than in spite of it:
 * it is a `DISTINCT ON` over `guardrail_evaluations`, so PostgreSQL would refuse a write
 * through it — and a writer that reached for it would be trying to *replace* a verdict, which
 * is the one thing that table is shaped to prevent. A re-evaluation is a new row in
 * `guardrail_evaluations`, which {@link Database} also declares.
 *
 * **`test_run_coverage` (V059, [#328](https://github.com/NobuData/ouroboros/issues/328)) is the
 * ninth**: an aggregate with a window function, which PostgreSQL would refuse a write through.
 * The percentage and delta are computed from `test_artifacts`' line counts; AT.1
 * ([#329](https://github.com/NobuData/ouroboros/issues/329)) reads it for the prior attempt.
 *
 * **`pr_gate_results_latest` (V056, [#353](https://github.com/NobuData/ouroboros/issues/353)) is
 * the tenth**: a `DISTINCT ON` over `pr_gate_results`, for `v_run_guardrails_latest`'s reason — a
 * re-evaluation is a new row in `pr_gate_results`, never a rewrite.
 *
 * **`history_index_entries` (V119, [#618](https://github.com/NobuData/ouroboros/issues/618)) is
 * the fourteenth**: a `UNION ALL` of tickets, PRs and imported documents, which PostgreSQL would
 * refuse a write through.
 *
 * **`workflow_draft_node_provenance` (V110, [#556](https://github.com/NobuData/ouroboros/issues/556))
 * is the fifteenth**: a lateral join over `draft_operations`, which only `apply_draft_batch()`
 * writes — the stage list (#567) reads who added each stage through it.
 *
 * `schema.spec.ts` holds this list to the view interfaces above; `db.integration-spec.ts`
 * compares their columns against `information_schema` exactly as it does a table's, because a
 * view that lost a column breaks a query the same way a table that lost one does.
 */
export const READ_ONLY_VIEWS = [
  "token_usage_daily",
  "workspace_settings_effective",
  "ticket_sources_public",
  "planning_epic_progress",
  "run_stage_current",
  "runs_with_stage",
  "run_events_jsonl",
  "v_run_guardrails_latest",
  "guardrail_exceptions_live",
  "test_run_coverage",
  "pr_gate_results_latest",
  "org_policies_effective",
  "notification_routes_effective",
  "history_index_entries",
  "workflow_draft_node_provenance",
  "chat_connections_public",
] as const;

/**
 * Every table `ouroboros-rest` may query, keyed by its name in the database.
 *
 * This is the type parameter the whole module is built around: `Kysely<Database>` is what
 * makes `selectFrom("organization").select("slug")` compile and `select("slugg")` not.
 *
 * **Two of the sixteen entries are views** rather than tables — see {@link READ_ONLY_VIEWS},
 * which is the rule that keeps a write off them. `Database` has no vocabulary for the
 * difference, so the list beside it is the vocabulary.
 *
 * **The last six arrived with the dashboard read-model** (V008–V011,
 * [#70](https://github.com/NobuData/ouroboros/issues/70)): the four tables mockup 02 is
 * assembled from and the two views V010 and V011 publish over two of them. Nothing in this
 * service writes any of them today — the loop engine is v2 (#54), so the rows come from the
 * development seed — and the mirror declares them anyway, because a read is a query and a
 * query is what these types exist to check.
 *
 * **`tenant_keys` (V013, [#222](https://github.com/NobuData/ouroboros/issues/222)) is the
 * thirteenth**, and the first table here that this service both writes and is the *only*
 * writer of: `src/modules/vault/` owns every statement against it, and there is no seed row,
 * because a workspace's key is created the first time it stores a secret.
 *
 * **`model_prices` (V012, [#580](https://github.com/NobuData/ouroboros/issues/580)) is the
 * fourteenth**, and the first with *two* writers that are not the same thing: a repeatable
 * migration writes the bundled catalog through `ouroboros.import_model_price_catalog()`, and
 * `src/modules/pricing/` writes a workspace's overrides and nothing else
 * ([#586](https://github.com/NobuData/ouroboros/issues/586)). The two populations cannot
 * collide — every row the import writes is `organization_id null / source bundled`, and every
 * row this service writes is the opposite — which is a property of the conflict target rather
 * than of anybody's care.
 *
 * **`provider_connections` and `model_aliases` (V015,
 * [#189](https://github.com/NobuData/ouroboros/issues/189)) are the fifteenth and
 * sixteenth**, and they are the first pair here that this service *reads* on behalf of two
 * roadmaps that have not started. Decision **M2** puts the schema and the resolution
 * accessors in `src/modules/registry/` and leaves every create, update and delete to mockup
 * 07 and mockup 21 — so the mirror declares the columns those surfaces will write, and this
 * service writes exactly one of them: `credentials_encrypted`, and only when the vault's
 * re-encryption sweep re-seals a value it already held.
 *
 * **`provider_models` (V017, [#221](https://github.com/NobuData/ouroboros/issues/221)) is the
 * seventeenth**, and the first table here whose only writer is discovery —
 * `provider-connections/provider-models.repository.ts`, AE.4's
 * ([#230](https://github.com/NobuData/ouroboros/issues/230)) upsert. It is mirrored because CH.2
 * ([#585](https://github.com/NobuData/ouroboros/issues/585)) reads `meta` to bound a param
 * schema by the context length the provider actually published — a bound taken from a live
 * catalog rather than from a number written down here.
 *
 * **`route_revisions` (V021, [#195](https://github.com/NobuData/ouroboros/issues/195)) is the
 * eighteenth**, and the first table this service *only ever writes*. Nothing here reads it:
 * it is the audit trail one press of **Save routes** leaves behind, and the surface that pages
 * it is the audit log ([#26](https://github.com/NobuData/ouroboros/issues/26)). Mirrored now
 * because the write is Z.2's, and V021 exists because Z.2 needed somewhere to put it.
 *
 * **`audit_events` (V022, [#225](https://github.com/NobuData/ouroboros/issues/225)) is the
 * nineteenth**, and the first table here that is **append-only in the database** rather than
 * by convention — see {@link AuditEventsTable} for what that costs the two columns whose
 * `ColumnType` says `never`. It is #26's table, landed early because decision **P5** puts
 * credential auditing in the MVP, and it is the one #26 will inherit rather than replace.
 *
 * **`github_issues` (V014, [#99](https://github.com/NobuData/ouroboros/issues/99)) is the
 * twenty-eighth**, and it arrived a release late on purpose: the table landed with K.1 and
 * nothing in this service read or wrote a row of it until K.4
 * ([#102](https://github.com/NobuData/ouroboros/issues/102)) landed the sync that fills it,
 * and a mirrored table with no reader is drift waiting to happen. It is the first table here
 * whose rows are **somebody else's** — see {@link GithubIssuesTable} on decision K3.
 *
 * **`issue_estimates` (V026, [#100](https://github.com/NobuData/ouroboros/issues/100)) is the
 * twenty-ninth**, and it arrived a release late for the same reason and by the same rule: the
 * table landed with K.2 and nothing here wrote a row of it until L.3
 * ([#107](https://github.com/NobuData/ouroboros/issues/107)) landed the orchestration that
 * fills it. It is the second table in this list that is **append-only in the database** rather
 * than by convention — `audit_events` is the first — and, like it, has no `Updateable`
 * counterpart to its {@link NewIssueEstimate}.
 *
 * **`workflows` and `workflow_versions` (V029,
 * [#132](https://github.com/NobuData/ouroboros/issues/132)) are the thirtieth and
 * thirty-first**, and they arrived a release late by the same rule for the third time: V029
 * landed both tables with no writer anywhere, and nothing here read a row of either until P.4
 * ([#135](https://github.com/NobuData/ouroboros/issues/135)) — the rail's stage counts,
 * terminal captions and usage share. Every write is still somewhere else's: P.3
 * ([#134](https://github.com/NobuData/ouroboros/issues/134)) is the CRUD and publish API and
 * #136 is the seed, so what this mirror declares today is a **read model** — the columns two
 * statements in `src/modules/workflows/` select, plus the two `New…` shapes the suites arrange
 * a rail with.
 *
 * **Four tables are deliberately absent.** `tenants`, `tenant_members`, `users` and
 * `user_identities` were dropped by V006 and are gone from here with it
 * ([#714](https://github.com/NobuData/ouroboros/issues/714)) — a mirror that still declared
 * them would let a query compile against a table PostgreSQL would refuse, which is the exact
 * failure this file exists to prevent. `ouroboros-db/tests/constraints.sql` asserts all four
 * stay gone, so there is no state in which re-adding them here would be right.
 */
/** `runner_pools.executor` — the two worlds a build runs in (V040, decision **B4**). */
export type PoolExecutor = "container" | "shell";

/**
 * `ouroboros.runner_pools` — an execution world builds are dispatched to (V040,
 * [#249](https://github.com/NobuData/ouroboros/issues/249)).
 *
 * Mirrored by AH.2 ([#250](https://github.com/NobuData/ouroboros/issues/250)) for one
 * question: *which pool does this name mean, in this workspace?* — which is what makes an
 * enrollment token's scope enforceable.
 */
export interface RunnerPoolsTable {
  id: Generated<string>;
  organization_id: string;
  /** Slug-shaped and unique per workspace, because it travels on a command line as `--pool`. */
  name: string;
  description: string | null;
  executor: PoolExecutor;
  image: string | null;
  env_allowlist: Generated<unknown>;
  /** How much one runner of this pool may run at once. */
  max_concurrency: Generated<number>;
  enabled: Generated<boolean>;
  autoscale_pref: Generated<unknown>;
  tags: Generated<unknown>;
  /**
   * The command a build of this pool runs when its submission names none (V043,
   * [#252](https://github.com/NobuData/ouroboros/issues/252)), as the canonical rendering of an
   * argv — the form `build_jobs.command` holds, read by `farm/dispatch/command.ts`.
   */
  default_command: string | null;
  created_at: Stamped;
  updated_at: Stamped;
  /**
   * Files every build of this pool uploads beyond the built-in result set (V060,
   * [#330](https://github.com/NobuData/ouroboros/issues/330)) — a JSON array of relative globs.
   */
  artifact_globs: Generated<unknown>;
  /**
   * Whether this is the workspace default pool (V156, #1834) — where a stage naming
   * `runner_pool: "$default"` builds. At most one per workspace; the first pool becomes it.
   */
  is_default: Generated<boolean>;
}

/** `runners.status` — what the fleet last **observed** (V040). */
export type RunnerStatus = "online" | "building" | "draining" | "offline" | "removed";

/** `runners.desired_state` — what an operator **intended** (V040). */
export type RunnerDesiredState = "active" | "draining" | "removed";

/** `runners.arch` — the three architectures AG.6 ([#248](https://github.com/NobuData/ouroboros/issues/248)) builds for. */
export type RunnerArch = "linux/arm64" | "linux/x86_64" | "darwin/arm64";

/**
 * `runners.security_mode` — how a runner proves who it is (V040, decision **B3**).
 *
 * Recorded rather than assumed, so AI.2 ([#257](https://github.com/NobuData/ouroboros/issues/257))
 * can render a connection that fell back to a bearer token as visibly degraded.
 */
export type RunnerSecurityMode = "mtls" | "bearer_fallback";

/**
 * `ouroboros.runners` — one machine in a workspace's build farm (V040, V041).
 *
 * **Observation and intent are two columns.** `status` is what the fleet last saw and
 * `desired_state` is what somebody decided; V040's own header is where that is argued.
 *
 * `cert_serial` and `bearer_sealed` are the evidence for whichever `security_mode` the row
 * claims, and each is present exactly when its mode is — `runners_cert_serial_with_mtls` and
 * `runners_bearer_with_fallback`. **Neither is a credential this mirror lets a caller confuse
 * for one**: a serial is public, and `bearer_sealed` is an AD.1 envelope that only
 * `VaultService` can open.
 */
export interface RunnersTable {
  id: Generated<string>;
  organization_id: string;
  pool_id: string;
  /** `forge-01`, `anvil-mac` — unique per workspace, and how a person refers to a machine. */
  name: string;
  arch: RunnerArch;
  status: Generated<RunnerStatus>;
  desired_state: Generated<RunnerDesiredState>;
  /** Null until the first heartbeat: an enrolled runner that has never connected has not been seen. */
  last_seen_at: Date | null;
  agent_version: string | null;
  capabilities: Generated<unknown>;
  security_mode: Generated<RunnerSecurityMode>;
  /** The serial of the certificate the farm CA issued. Present exactly when `security_mode` is `mtls`. */
  cert_serial: string | null;
  /** The fallback secret, as an AD.1 envelope. Present exactly when `security_mode` is `bearer_fallback`. */
  bearer_sealed: string | null;
  /**
   * What the machine called itself in its last `hello` (V042, [#251](https://github.com/NobuData/ouroboros/issues/251)).
   * Recognition, never identity — the certificate is the identity. Null until it has connected.
   */
  hostname: string | null;
  enrolled_at: Generated<Date>;
  enrolled_by: string | null;
  uptime_seconds: string | null;
  telemetry: Generated<unknown>;
  created_at: Stamped;
  updated_at: Stamped;
  /**
   * The farm health note an `infra_rig` classification writes (V061,
   * [#332](https://github.com/NobuData/ouroboros/issues/332)). Informational; dispatch never
   * reads it. Set together with {@link health_noted_at}.
   */
  health_note: string | null;
  health_noted_at: Date | null;
  /** Who wrote the note; set null if the person is removed. */
  health_noted_by: string | null;
  /** The `refuse` code of the last hello this runner was refused (V158, #1845); null once it connects. */
  last_refusal_code: string | null;
  /** The sentence the agent was told; set and cleared with {@link last_refusal_code}. */
  last_refusal_detail: string | null;
  /** When it was refused; set and cleared with {@link last_refusal_code}. */
  last_refusal_at: Date | null;
}

/**
 * `ouroboros.enrollment_tokens` — the scoped secret the install one-liner carries (V040,
 * decision **B3**).
 *
 * `token_sealed` is an AD.1 envelope and the schema refuses any other shape. There is
 * deliberately **no lookup column**: a presented token names its own row — see
 * `farm/farm.tokens.ts`.
 */
export interface EnrollmentTokensTable {
  id: Generated<string>;
  organization_id: string;
  /** The pool a runner enrolled with this token joins. The mockup's `--pool pool-a`. */
  pool_id: string;
  /** The secret, sealed. Never returned by any API after minting and never logged. */
  token_sealed: string;
  expires_at: Date;
  max_uses: Generated<number>;
  uses: Generated<number>;
  revoked: Generated<boolean>;
  revoked_at: Date | null;
  created_by: string | null;
  created_at: Generated<Date>;
}

/**
 * `ouroboros.farm_authorities` — one workspace's build-farm certificate authority (V041,
 * [#250](https://github.com/NobuData/ouroboros/issues/250)).
 *
 * **`key_sealed` is the most consequential column in this mirror.** It is an AD.1 envelope,
 * the schema refuses anything else, no API returns it, and `ouroboros/no-ca-key-escape` is
 * the lint rule that keeps the last of those true. Everything else here is public: the
 * certificate and the fingerprint are what a runner pins.
 */
export interface FarmAuthoritiesTable {
  /** The workspace, and the key. One authority per workspace. */
  organization_id: string;
  certificate_pem: string;
  /** The CA's private key, sealed by AD.1. Opened in-process for one signature, then zeroized. */
  key_sealed: string;
  serial: string;
  /** `sha256` over the CA certificate's DER, lowercase hex — the pin an agent checks. */
  fingerprint: string;
  not_before: Date;
  not_after: Date;
  created_at: Generated<Date>;
}

/** `runner_certificates.issued_for` — which exchange produced a certificate (V041). */
export type CertificateIssuedFor = "enrollment" | "renewal";

/**
 * `ouroboros.runner_certificates` — every certificate the farm CA has issued, and therefore
 * the revocation list the gateway checks at each handshake (V041).
 *
 * `revoked` and `superseded_at` are different states: superseded is routine, revoked is an
 * incident. The gateway refuses both; the audit trail tells them apart. Rows are never
 * deleted — see V041's header on why *not found* has to mean *refuse*.
 */
export interface RunnerCertificatesTable {
  id: Generated<string>;
  organization_id: string;
  runner_id: string;
  /** Lowercase hex, unique within the workspace — the handshake's lookup. */
  serial: string;
  fingerprint: string;
  issued_for: CertificateIssuedFor;
  not_before: Date;
  not_after: Date;
  issued_at: Generated<Date>;
  revoked: Generated<boolean>;
  revoked_at: Date | null;
  revoked_by: string | null;
  revocation_reason: string | null;
  superseded_at: Date | null;
}

/** `build_jobs.status` — the seven-name lifecycle V040 closes (decision **B5**). */
export type BuildJobStatus =
  "queued" | "offered" | "running" | "succeeded" | "failed" | "retried" | "canceled";

/** `build_jobs.executor` — what an attempt actually ran under, as a snapshot of its pool's. */
export type BuildExecutor = "container" | "shell";

/**
 * `ouroboros.build_jobs` — one build attempt (V040, [#249](https://github.com/NobuData/ouroboros/issues/249)).
 *
 * Mirrored by AH.3 ([#251](https://github.com/NobuData/ouroboros/issues/251)), whose gateway is
 * the first writer: an agent's `job.start` and `job.finish` move a job to `running` and to its
 * terminal status. Dispatch — creating rows, offering them, retrying them — is AH.4's
 * ([#252](https://github.com/NobuData/ouroboros/issues/252)).
 *
 * The bigint counters arrive as strings, as `runners.uptime_seconds` does: `pg` will not turn a
 * 64-bit integer into a JavaScript number that might not hold it.
 */
export interface BuildJobsTable {
  id: Generated<string>;
  organization_id: string;
  /** The job's public name within its workspace — mockup 08's `#479`. */
  number: number;
  pool_id: string;
  runner_id: string | null;
  run_id: string | null;
  github_repo_id: string;
  git_ref: string;
  commit_sha: string | null;
  label: string;
  title: string;
  executor: BuildExecutor;
  image: string | null;
  command: string;
  env: Generated<unknown>;
  status: Generated<BuildJobStatus>;
  queued_at: Generated<Date>;
  offered_at: Date | null;
  started_at: Date | null;
  finished_at: Date | null;
  exit_code: number | null;
  /** The ccache summary, or null — and null is not zero (decision **B5**). */
  ccache_stats: unknown;
  retry_of: string | null;
  log_bytes: Generated<string>;
  /**
   * Bytes elided after the last stored byte — the log's tail: the cap's count, the agent's own
   * tail drops and the rate guard's (V040, widened by V044, [#253](https://github.com/NobuData/ouroboros/issues/253)).
   */
  log_dropped_bytes: Generated<string>;
  log_cap_bytes: Generated<string>;
  log_truncated_at: Date | null;
  /** The agent's elided bytes as received so far — what splits a finish's total from its tail (V044). */
  log_agent_dropped_bytes: Generated<string>;
  /** Chunks after the last that arrived that never did, from `job.finish.log.chunks` (V044). */
  log_missing_chunks: Generated<number>;
  /** When the retention sweep removed this finished job's log — all of it (V044). */
  log_swept_at: Date | null;
  created_at: Stamped;
  updated_at: Stamped;
  /**
   * The pool's artifact globs plus the submission's own, snapshotted at submit (V060,
   * [#330](https://github.com/NobuData/ouroboros/issues/330)) — a JSON array of relative globs.
   */
  artifact_globs: Generated<unknown>;
  /**
   * A re-run's case set, snapshotted at submit (V061,
   * [#332](https://github.com/NobuData/ouroboros/issues/332)): `{scope, test_run_id, case_keys}`.
   * Null for every job that is not a re-run.
   */
  test_selection: ColumnType<TestSelection | null, string | null | undefined, never>;
  /**
   * Newline-terminated lines the farm stored for this job, counted where the bytes land (V086,
   * [#510](https://github.com/NobuData/ouroboros/issues/510)) — the Build Analyzer's `log_lines`
   * without reading a byte. A history count: the retention sweep does not lower it. bigint, so a
   * string when read.
   */
  log_lines: ColumnType<string, never, never>;
  /**
   * `live`, `simulated` or `seeded` — set once by the path that wrote the row (V141, DJ.1 #1313).
   * Inherited from the run where there is one; never updated, which is why its update type is
   * `never`.
   */
  origin: ColumnType<DataOrigin, DataOrigin | undefined, never>;
  /**
   * The run's workflow stage this job builds for — `run_stages.stage_key` (V153, AJ.3
   * [#265](https://github.com/NobuData/ouroboros/issues/265)). Null for every job no build stage
   * submitted; copied onto an automatic retry.
   */
  stage_key: ColumnType<string | null, string | null | undefined, never>;
  /** The attempt of `stage_key` it builds for, 1-based; set with `stage_key` or not at all (V153). */
  stage_attempt: ColumnType<number | null, number | null | undefined, never>;
}

/** `build_jobs.test_selection.scope` — which re-run button asked (V061). */
export type TestSelectionScope = "failed" | "full";

/** `build_jobs.test_selection` — exactly these three keys (`build_jobs_test_selection_shaped`). */
export interface TestSelection {
  scope: TestSelectionScope;
  /** The attempt being re-run. */
  test_run_id: string;
  /** At least one distinct 64-hex `case_key`. */
  case_keys: string[];
}

/**
 * `ouroboros.build_log_chunks` — a build's log, in the chunks it was streamed as (V040, mirrored
 * by AH.5, [#253](https://github.com/NobuData/ouroboros/issues/253)).
 *
 * `byte_start` and `truncation_meta` are the cap trigger's to write: a chunk is inserted without
 * either, in `seq` order, and the trigger assigns the offset from the job's running total and
 * clamps the chunk that crosses the cap. `elided_bytes` and `missing_chunks` (V044) are where an
 * elision before the chunk is kept, so the console draws one marker per hole.
 */
export interface BuildLogChunksTable {
  id: Generated<string>;
  job_id: string;
  seq: number;
  /** Assigned by `build_log_chunk_cap()`; bigint, so it arrives as a string. */
  byte_start: ColumnType<string, string | undefined, never>;
  content: Buffer;
  /** The cap's elision marker, on the one chunk it clamped. Written only by the trigger. */
  truncation_meta: ColumnType<unknown, never, never>;
  received_at: Generated<Date>;
  retain_until: Generated<Date>;
  /** Bytes elided immediately before this chunk — the agent's throttle and the rate guard (V044). */
  elided_bytes: Generated<string>;
  /** Chunks immediately before this one that never arrived (V044). */
  missing_chunks: Generated<number>;
}

/** `runner_terminal_frames.frame_type` — an enum of one, as the protocol's `receipt.of_type` is. */
export type TerminalFrameType = "job.finish";

/**
 * `ouroboros.runner_terminal_frames` — the gateway's ledger of terminal frames (V042,
 * [#251](https://github.com/NobuData/ouroboros/issues/251)).
 *
 * The receiver's half of the protocol's resume rule: a `job.finish` is recorded here by its
 * envelope id in the transaction that applies it, before its `receipt` is written, and a
 * re-send finds its row. **Append-only in the database** — `runner_terminal_frames_no_update`
 * — so every column carries a `never` in its update position.
 */
export interface RunnerTerminalFramesTable {
  organization_id: ColumnType<string, string, never>;
  runner_id: ColumnType<string, string, never>;
  /** The frame's envelope id — the idempotency key the agent repeats on every re-send. */
  frame_id: ColumnType<string, string, never>;
  frame_type: ColumnType<TerminalFrameType, TerminalFrameType, never>;
  /** The build it finished, when it named one of this runner's. */
  job_id: ColumnType<string | null, string | null, never>;
  /** Whether recording it changed that build. */
  applied: ColumnType<boolean, boolean, never>;
  received_at: ColumnType<Date, Date | undefined, never>;
}

/** `test_runs.status` — where an attempt's results stand (V051, [#324](https://github.com/NobuData/ouroboros/issues/324)). */
export type TestRunStatus = "running" | "complete" | "error";

/**
 * `ouroboros.test_runs` — one results tree per build attempt (V051, decision **T1**): mockup 11's
 * *Build 1 · 2 · 3*.
 *
 * Unique by `(run_id, attempt_seq)`; `run_id` and `attempt_seq` are frozen once written
 * (`test_runs_identity_frozen`). The five counts are a cache of `test_run_counts_computed`,
 * rewritten by `ouroboros.test_run_recount()` after every parse (AT.1,
 * [#329](https://github.com/NobuData/ouroboros/issues/329)). No `delete` is granted.
 */
export interface TestRunsTable {
  id: Generated<string>;
  organization_id: string;
  run_id: string;
  /** The farm job that produced it; null once the job is pruned. */
  build_job_id: string | null;
  /** Build 1 · 2 · 3 — the ordinal within its run, from 1. */
  attempt_seq: number;
  commit_sha: string | null;
  total: Generated<number>;
  passed: Generated<number>;
  /** Cases with status `failed` **or** `error`. */
  failed: Generated<number>;
  flaky: Generated<number>;
  skipped: Generated<number>;
  /** Wall time — a `bigint`, so a `string`. All three null, or all set with wall = sim + physical. */
  wall_ms: ColumnType<string | null, string | number | null | undefined, string | number | null>;
  sim_ms: ColumnType<string | null, string | number | null | undefined, string | number | null>;
  physical_ms: ColumnType<
    string | null,
    string | number | null | undefined,
    string | number | null
  >;
  status: Generated<TestRunStatus>;
  started_at: Generated<Date>;
  /** What the parser could not read but did not refuse the report over — a JSON array. */
  parse_warnings: ColumnType<unknown[], string | undefined, string>;
  created_at: Stamped;
  updated_at: Stamped;
  /**
   * `live`, `simulated` or `seeded` — set once by the path that wrote the row (V141, DJ.1 #1313).
   * Inherited from the run where there is one; never updated, which is why its update type is
   * `never`.
   */
  origin: ColumnType<DataOrigin, DataOrigin | undefined, never>;
}

/** `test_suites.kind` — which half of the wall-time split a suite belongs to (V051). */
export type TestSuiteKind = "sim" | "physical";

/** `test_suites.results_format` — JUnit alone, or `ouro-hil-results.json` (V053). */
export type TestSuiteResultsFormat = "junit" | "hil";

/**
 * `ouroboros.test_suites` — one suite on one platform within an attempt (V051): a row of the
 * suites card. Unique by `(test_run_id, name, platform)`; `name` and `results_format` are frozen.
 */
export interface TestSuitesTable {
  id: Generated<string>;
  organization_id: string;
  test_run_id: string;
  name: string;
  /** `native_sim`, `qemu_cortex_m3`, `rig:helios-rig-02`. A `rig:` platform is always physical. */
  platform: string;
  kind: TestSuiteKind;
  total: Generated<number>;
  passed: Generated<number>;
  failed: Generated<number>;
  flaky: Generated<number>;
  skipped: Generated<number>;
  /** Parser-specific detail — a JSON object; a rig's bench is `meta.bench`. */
  meta: ColumnType<Record<string, unknown>, string | undefined, string>;
  created_at: Stamped;
  results_format: Generated<TestSuiteResultsFormat>;
}

/** `test_cases.status` (V051). */
export type TestCaseStatus = "passed" | "failed" | "flaky" | "skipped" | "error";

/** One attempt's outcome in `test_cases.retry_outcomes` (V051). */
export type TestAttemptOutcome = "passed" | "failed" | "error" | "skipped";

/** `test_cases.failure` — each field optional, each a string when present (V051). */
export interface TestCaseFailure {
  message?: string;
  log_excerpt?: string;
  path?: string;
}

/**
 * `ouroboros.test_cases` — one case's result within a suite (V051), retries included.
 *
 * `case_key` is the durable identity (decision **T2**): derived by `test_cases_derive_case_key`
 * when written null, refused when it disagrees with `ouroboros.test_case_key()`.
 */
export interface TestCasesTable {
  id: Generated<string>;
  organization_id: string;
  test_suite_id: string;
  /** 64 lowercase hex digits. Optional on insert — the trigger derives it. */
  case_key: ColumnType<string, string | null | undefined, string>;
  name: string;
  classname: string | null;
  status: TestCaseStatus;
  /** Re-attempts after the first. */
  retries: Generated<number>;
  /** Every attempt's outcome in order — `retries + 1` entries. */
  retry_outcomes: ColumnType<TestAttemptOutcome[], string, string>;
  /** A `bigint`, so a `string`. */
  duration_ms: ColumnType<
    string | null,
    string | number | null | undefined,
    string | number | null
  >;
  failure: ColumnType<TestCaseFailure | null, string | null | undefined, string | null>;
  meta: ColumnType<Record<string, unknown>, string | undefined, string>;
  created_at: Stamped;
}

/** `hil_measurements.limit_kind` (V053). */
export type HilLimitKind = "max" | "min";

/** `hil_measurements.verdict` (V053) — always `ouroboros.hil_verdict(value, limit_value, limit_kind)`. */
export type HilVerdict = "pass" | "fail";

/**
 * `ouroboros.hil_measurements` — one metric measured on one physical case (V053,
 * [#325](https://github.com/NobuData/ouroboros/issues/325)). Only a `results_format = 'hil'`
 * suite's cases carry them. `value` and `limit_value` are `numeric`, so strings.
 */
export interface HilMeasurementsTable {
  id: Generated<string>;
  organization_id: string;
  test_case_id: string;
  /** The what-it-did line — the same for every measurement of a case. */
  procedure: string;
  /** Trial objects in the order they ran. */
  trials: ColumnType<Record<string, unknown>[], string | undefined, string>;
  metric: string;
  value: ColumnType<string, string | number, string | number>;
  unit: string;
  limit_value: ColumnType<string, string | number, string | number>;
  limit_kind: HilLimitKind;
  verdict: HilVerdict;
  /** "was 37 in build 1" — composed by the trigger when written null, never typed. */
  context: ColumnType<string | null, null | undefined, null>;
  created_at: Stamped;
}

/** `test_artifacts.kind` — what an uploaded file is (V055, [#327](https://github.com/NobuData/ouroboros/issues/327)). */
export type TestArtifactKind = "junit" | "hil" | "coverage" | "log" | "capture" | "other";

/**
 * `ouroboros.test_artifacts` — one file an attempt uploaded (V055, option **3-A**; coverage counts
 * V059). Written by the job-scoped upload (AT.2, [#330](https://github.com/NobuData/ouroboros/issues/330)).
 * Only `storage_ref`, `retained_until` and `expired_at` may change afterwards
 * (`test_artifacts_lifecycle`), and no `delete` is granted: expiry is a tombstone.
 */
export interface TestArtifactsTable {
  id: Generated<string>;
  organization_id: string;
  test_run_id: string;
  /** Unique per attempt; the path the agent collected it at, relative to the working directory. */
  name: string;
  kind: TestArtifactKind;
  /** `bigint`, so a string when read. */
  size_bytes: ColumnType<string, string | number, never>;
  /** `{"driver": "local" | "s3", "key": "…"}`. */
  storage_ref: ColumnType<unknown, string, string>;
  /** `sha256:<64 hex>`. */
  checksum: string;
  retained_until: Date;
  expired_at: Date | null;
  truncated: Generated<boolean>;
  /** Present exactly when `truncated`. */
  truncation_note: string | null;
  created_at: Generated<Date>;
  /** Present exactly on a `coverage` artifact (V059). */
  lines_covered: ColumnType<string | null, number | null | undefined, never>;
  lines_total: ColumnType<string | null, number | null | undefined, never>;
}

/** `failure_classifications.class` — the Mark & Route card's four radios (V055). */
export const FAILURE_CLASSES = ["product_bug", "test_update", "flake_retry", "infra_rig"] as const;
export type FailureClass = (typeof FAILURE_CLASSES)[number];

/** `failure_classifications.actor` — who picked the class, and what the card's affix reads (V055). */
export type ClassificationActor = "human" | "heuristic" | "model";

/** `failure_classifications.subtype` — the #434 amendment (V061). */
export const FAILURE_SUBTYPES = ["unclear_requirements"] as const;
export type FailureSubtype = (typeof FAILURE_SUBTYPES)[number];

/**
 * `failure_classifications.routed` — the dispatch receipt (V055). At least one key; other keys
 * are allowed and the routing service writes a few (`routing`, `runner_id`, …).
 */
export interface ClassificationReceipt {
  control_id?: string;
  rerun_job_id?: string;
  target_attempt?: number;
  [key: string]: unknown;
}

/**
 * `ouroboros.failure_classifications` — one Mark & Route decision about one failing case
 * occurrence (V055, [#327](https://github.com/NobuData/ouroboros/issues/327); `subtype` V061).
 * Frozen once written except `routed` (once), `superseded_by` (once) and a nulled `created_by`;
 * a new row supersedes the case's current one by trigger.
 */
export interface FailureClassificationsTable {
  id: Generated<string>;
  organization_id: string;
  test_case_id: string;
  class: FailureClass;
  note: string | null;
  actor: ClassificationActor;
  /** Heuristic only. */
  rule_id: string | null;
  /** Model only, 0–100 — `numeric`, so a string when read. */
  confidence: ColumnType<string | null, number | null | undefined, never>;
  routed: ColumnType<ClassificationReceipt | null, string | null | undefined, string>;
  created_by: string | null;
  created_at: Generated<Date>;
  superseded_by: ColumnType<string | null, never, string>;
  subtype: FailureSubtype | null;
}

/**
 * `ouroboros.run_pr_intents` — the Mark & Route card's PR toggles for one run (V055, decision
 * **T8**). Intents, not gates: nothing enforces them yet.
 */
export interface RunPrIntentsTable {
  run_id: string;
  organization_id: string;
  block_until_green: Generated<boolean>;
  auto_rerun_physical: Generated<boolean>;
  updated_by: string | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `pr_waivers.annotation_state` (V055, widened by V062 for
 * [#359](https://github.com/NobuData/ouroboros/issues/359)): `pending_pr_plane` — not posted;
 * `annotated` — the host holds the comment (final); `failed` — the post was refused.
 */
export type PrWaiverAnnotationState = "pending_pr_plane" | "annotated" | "failed";

/**
 * `ouroboros.pr_waivers` — *Waive & annotate PR* (V055). Append-only but for the annotation
 * (V062): the app role may update only the four `annotation*` columns, and an `annotated` waiver
 * not at all. A test-results waiver of cases (#332) stays `pending_pr_plane`; a criterion's waiver
 * is posted to the host PR by the criteria service (#359).
 */
export interface PrWaiversTable {
  id: Generated<string>;
  organization_id: string;
  run_id: string;
  author: string | null;
  reason: string;
  case_keys: Generated<string[]>;
  annotation_state: Generated<PrWaiverAnnotationState>;
  created_at: Generated<Date>;
  /** The host's id for the annotating comment — exactly when `annotated`. */
  annotation_comment_id: string | null;
  /** The comment's page — only when `annotated`, and null there when the host did not say. */
  annotation_url: string | null;
  /** When the annotation was posted — exactly when `annotated`. */
  annotated_at: Date | null;
}

/** `pr_merge_plans.strategy` (V058) — how the host is asked to merge. */
export type PrMergeStrategy = "squash" | "merge" | "rebase";

/** One configured action a merge can have executed — `merged_result.actions_executed` (V058). */
export type PrMergeAction =
  "close_ticket" | "comment_evidence" | "back_annotate_epic" | "delete_branch";

/**
 * `pr_merge_plans.merged_result` — what the merge did, exactly these four keys (V058's
 * `pr_merge_result_valid`). `identity_used` may not claim a `[bot]` identity while merges are
 * token-based (`pr_merge_plans_identity_not_bot`).
 */
export interface PrMergedResult {
  /** The merge commit — 7 to 40 lowercase hex. */
  sha: string;
  /** Who the host recorded as merging. */
  identity_used: string;
  /** The configured actions that actually ran, each once. */
  actions_executed: PrMergeAction[];
  /** When it merged, ISO 8601. */
  merged_at: string;
}

/**
 * `ouroboros.pr_merge_plans` — how a PR will be merged, one per PR (V058,
 * [#355](https://github.com/NobuData/ouroboros/issues/355), decision **V3**): the plan, the armed
 * "merge when all gates green" intent, why a re-check disarmed it, and what the merge did. Written
 * by the merge executor (AX.4, [#360](https://github.com/NobuData/ouroboros/issues/360)); every
 * arm, disarm, edit and merge writes an audit row by trigger, naming `updated_by` where a person
 * acted. `pr_id` is frozen and a merged plan is final.
 */
export interface PrMergePlansTable {
  id: Generated<string>;
  pr_id: string;
  strategy: Generated<PrMergeStrategy>;
  delete_branch: Generated<boolean>;
  /** Filled from `pr_merge_commit_message_template` when written null. */
  commit_message: ColumnType<string, string | null | undefined, string>;
  close_ticket: Generated<boolean>;
  comment_evidence: Generated<boolean>;
  back_annotate_epic: Generated<boolean>;
  epic_id: string | null;
  armed: Generated<boolean>;
  armed_by: string | null;
  armed_at: Date | null;
  armed_against_revision_id: string | null;
  /** Why a re-check disarmed it — only on a disarmed plan. */
  disarm_reason: string | null;
  merged_result: PrMergedResult | null;
  /** The person the last write acted for — the audit row's actor. */
  updated_by: string | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/** `planning_epic_notes.kind` (V064) — what a note records. */
export type PlanningEpicNoteKind = "pr_merged";

/**
 * `ouroboros.planning_epic_notes` — an annotation on a planning epic (V064,
 * [#360](https://github.com/NobuData/ouroboros/issues/360)): mockup 12's *Back-annotate roadmap*
 * toggle, written once per epic, PR and kind by the merge executor and never edited.
 */
export interface PlanningEpicNotesTable {
  id: Generated<string>;
  epic_id: string;
  /** Released when the PR is deleted. */
  pr_id: string | null;
  kind: Generated<PlanningEpicNoteKind>;
  /** The line the roadmap shows — at most 2048 characters. */
  body: string;
  created_at: Stamped;
}

/**
 * `ouroboros.test_case_history` — one occurrence per case per attempt (V054,
 * [#326](https://github.com/NobuData/ouroboros/issues/326)). A writer supplies the case; the
 * trigger derives the rest, so everything else is `undefined` on insert. The outcome — `status`,
 * `retries`, `pass_on_retry` — is rewritten with a re-parsed case (V063,
 * [#331](https://github.com/NobuData/ouroboros/issues/331)); the trigger still refuses a value the
 * case does not have.
 */
export interface TestCaseHistoryTable {
  id: Generated<string>;
  organization_id: string;
  test_case_id: string;
  github_repo_id: ColumnType<string, undefined, never>;
  case_key: ColumnType<string, undefined, never>;
  test_run_id: ColumnType<string, undefined, never>;
  status: ColumnType<TestCaseStatus, undefined, TestCaseStatus>;
  retries: ColumnType<number, undefined, number>;
  pass_on_retry: ColumnType<boolean, undefined, boolean>;
  observed_at: ColumnType<Date, undefined, never>;
  created_at: Generated<Date>;
}

/** `flake_scores.state` (V054) — `quarantined` is storable now and never written by the scorer. */
export type FlakeState = "healthy" | "watching" | "quarantined";

/**
 * `ouroboros.flake_score_formulas` — every versioned flake score formula (V054,
 * [#326](https://github.com/NobuData/ouroboros/issues/326)). Shipped by migrations and frozen, so
 * read-only here. The `numeric` columns arrive as strings.
 */
export interface FlakeScoreFormulasTable {
  version: ColumnType<number, never, never>;
  window_size: ColumnType<number, never, never>;
  decay: ColumnType<string, never, never>;
  watch_at: ColumnType<string, never, never>;
  clear_below: ColumnType<string, never, never>;
  min_observations: ColumnType<number, never, never>;
  description: ColumnType<string, never, never>;
  created_at: ColumnType<Date, never, never>;
}

/**
 * `ouroboros.flake_scores` — one current score and state per case per workspace (V054,
 * [#326](https://github.com/NobuData/ouroboros/issues/326)), written by the flake scorer (#331).
 * `score` is `numeric`, so a string when read; `state_changed_at` is the trigger's.
 */
export interface FlakeScoresTable {
  id: Generated<string>;
  organization_id: string;
  github_repo_id: string;
  case_key: string;
  score: ColumnType<string, string | number, string | number>;
  window_runs: number;
  formula_version: number;
  state: ColumnType<FlakeState, FlakeState | undefined, FlakeState>;
  last_scored_at: ColumnType<Date, Date | undefined, Date>;
  state_changed_at: ColumnType<Date, never, never>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

/** `flake_scorer_runs.status` (V054). */
export type FlakeScorerRunStatus = "running" | "complete" | "error";

/**
 * `ouroboros.flake_scorer_runs` — the nightly re-scorer's bookkeeping, one row per pass per
 * workspace (V054, [#326](https://github.com/NobuData/ouroboros/issues/326)). `duration_ms` is
 * generated from the two instants, and a `bigint`, so a string when read.
 */
export interface FlakeScorerRunsTable {
  id: Generated<string>;
  organization_id: string;
  formula_version: number;
  status: ColumnType<FlakeScorerRunStatus, FlakeScorerRunStatus | undefined, FlakeScorerRunStatus>;
  started_at: ColumnType<Date, Date | undefined, never>;
  finished_at: Date | null;
  duration_ms: ColumnType<string | null, never, never>;
  cases_scored: ColumnType<number, number | undefined, number>;
  state_changes: ColumnType<number, number | undefined, number>;
  error: string | null;
}

/** `protected_path_policies.source` (V067) — who wrote the glob. */
export type ProtectedPathSource = "suggested" | "edited";

/**
 * `ouroboros.protected_path_policies` — the globs a change may not touch, per repository (V067,
 * [#380](https://github.com/NobuData/ouroboros/issues/380)). Suggested by repo detection, owned by
 * a person once `edited` (an edited row never returns to `suggested`). AP.3's `allowed_paths`
 * check reads them: a change-set path matching one fails the check.
 */
export interface ProtectedPathPoliciesTable {
  id: Generated<string>;
  organization_id: string;
  /** The repository as `owner/name` — for GitHub, `github_orgs.login/github_repos.name`. */
  repo_ref: string;
  /** The glob, in AP.3's grammar (`boot/**`), relative to the repository root. */
  path_glob: string;
  source: ColumnType<ProtectedPathSource, ProtectedPathSource | undefined, ProtectedPathSource>;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.onboarding_state` — the onboarding wizard's memory, one row per repository (V067,
 * [#380](https://github.com/NobuData/ouroboros/issues/380); `bypassed_at` V070,
 * [#385](https://github.com/NobuData/ouroboros/issues/385); `protected_paths_edited_at` V105,
 * [#391](https://github.com/NobuData/ouroboros/issues/391)). Holds only what nothing else owns —
 * the choices. **There is no step-status column** (decision O1): BB.2's wizard API derives every
 * step on read, in `onboarding/onboarding.derivation.ts`.
 */
export interface OnboardingStateTable {
  id: Generated<string>;
  organization_id: string;
  /** The repository as `owner/name` — the `ouroboros.repo_ref` domain. */
  repo_ref: string;
  /** The template slug picked in step 3 — `quick-fixes`. Null until picked. */
  selected_template: string | null;
  /** The canonical ticket picked for the first run; set null when the ticket is deleted. */
  picked_ticket_id: string | null;
  /** The person asked not to be shown the wizard. `default false`. */
  dismissed: Generated<boolean>;
  /** When the wizard was completed (step 4), or null. */
  completed_at: Date | null;
  created_at: Stamped;
  updated_at: Stamped;
  /** When the import-skip was taken (V070) — distinct from a dismissal; imports nothing. */
  bypassed_at: Date | null;
  /** When a person last saved the protected-path list (V105, #391) — scans then suggest none. */
  protected_paths_edited_at: Date | null;
}

/**
 * `ouroboros.repo_detection_scans` — one scan of a repository by the detection service (V067,
 * [#380](https://github.com/NobuData/ouroboros/issues/380)). Re-scans are new rows with the next
 * `scan_seq`. BB.2 reads only the newest scan's identity, as the detection card's reference.
 */
export interface RepoDetectionScansTable {
  id: Generated<string>;
  organization_id: string;
  repo_ref: string;
  scan_seq: number;
  scanned_at: ColumnType<Date, Date | undefined, Date>;
  duration_ms: number;
  pack_versions: ColumnType<unknown, string | undefined, string>;
  probe_budget_used: number | null;
}

/** `repo_detections.verdict` (V067) — ok (✓), warn, missing. */
export type RepoDetectionVerdict = "ok" | "warn" | "missing";

/** `repo_detections.label` (V067) — a probe saw it, or real data measured it. */
export type RepoDetectionLabel = "detected" | "measured";

/**
 * `ouroboros.repo_detections` — one row of the *"We already figured this out"* card, for one scan
 * (V067, [#380](https://github.com/NobuData/ouroboros/issues/380)). Written by BB.1's detection
 * service ([#384](https://github.com/NobuData/ouroboros/issues/384)); the only update the grants
 * allow is the `detected → measured` relabel of `verdict`, `value`, `evidence` and `label`.
 */
export interface RepoDetectionsTable {
  id: Generated<string>;
  organization_id: string;
  repo_ref: string;
  scan_seq: number;
  /** `language` · `build` · `devcontainer` · `tests` · `protected_paths` · `conventions` · `custom:<name>`. */
  row_key: string;
  verdict: RepoDetectionVerdict;
  /** The line the card prints — `west + twister (found west.yml)`. */
  value: string;
  /** Which probes hit and missed — an object; the rule packs own its shape. */
  evidence: ColumnType<unknown, string | undefined, string>;
  label: ColumnType<RepoDetectionLabel, RepoDetectionLabel | undefined, RepoDetectionLabel>;
  created_at: Stamped;
  updated_at: Stamped;
}

/** `skills.scope` (V069) — where a skill applies; closest scope wins on conflict (decision K8). */
export type SkillScope = "org" | "repo" | "workflow";

/** The scopes, in the ladder's order from widest to closest. */
export const SKILL_SCOPES: readonly SkillScope[] = ["org", "repo", "workflow"];

/** `skills.origin` (V069) — a person, a rules file, or the #415 generator (`repo-map`). */
export type SkillOrigin = "authored" | "imported" | "generated";

/**
 * `ouroboros.skills` — the knowledge domain's skill registry (V069,
 * [#405](https://github.com/NobuData/ouroboros/issues/405)); served by BF.1
 * ([#410](https://github.com/NobuData/ouroboros/issues/410)). Scoped `org|repo|workflow` with the
 * referent stored (`skills_scope_referent`), locked on by `required` (`skills_required_enabled`),
 * held out of assembly by `draft`, and pointed at the published version in force. No usage column:
 * *61% of runs* is counted from `context_injections`.
 */
export interface SkillsTable {
  id: Generated<string>;
  organization_id: string;
  /** Lower-case kebab, unique per workspace — what a workflow's `skill:` names. */
  slug: string;
  name: string;
  description: string;
  scope: SkillScope;
  /** `owner/name`, set exactly when `scope = repo`. */
  repo_ref: string | null;
  /** A workflow of the same workspace, set exactly when `scope = workflow`. */
  workflow_id: string | null;
  enabled: Generated<boolean>;
  required: Generated<boolean>;
  draft: Generated<boolean>;
  origin: ColumnType<SkillOrigin, SkillOrigin | undefined, SkillOrigin>;
  /** The published version in force — the `v12` of `v12 · 2d ago` — or null before a publish. */
  current_version: number | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.skill_versions` — a skill's immutable published history plus its one mutable draft
 * (V069, V029's model). `version` null is the draft; publishing gives it the next number.
 */
export interface SkillVersionsTable {
  id: Generated<string>;
  skill_id: string;
  version: number | null;
  /** The markdown after the frontmatter. */
  body: string;
  /** The frontmatter, parsed and typed (`skill_frontmatter_typed`). */
  frontmatter: ColumnType<unknown, string | undefined, string>;
  published_at: Date | null;
  published_by: string | null;
  change_note: string | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/** `facts.status` (V071, decision K3) — moved only along `facts_legal_transition`'s edges. */
export type FactStatus = "proposed" | "confirmed" | "rejected" | "stale" | "expired";

/** The statuses, in the lifecycle's order. */
export const FACT_STATUSES: readonly FactStatus[] = [
  "proposed",
  "confirmed",
  "rejected",
  "stale",
  "expired",
];

/** `facts.proposer` (V071) — who proposed a fact; `llm` is reserved for #423. */
export type FactProposer = "manual" | "correction_note" | "waiver" | "steer" | "import" | "llm";

/** The proposers V071's `facts_proposer_valid` accepts. */
export const FACT_PROPOSERS: readonly FactProposer[] = [
  "manual",
  "correction_note",
  "waiver",
  "steer",
  "import",
  "llm",
];

/** `fact_anchors.kind` (V071, decision K4) — why a fact can expire. */
export type FactAnchorKind = "path_glob" | "dependency" | "platform_version";

/** The anchor kinds V071's `fact_anchors_kind_valid` accepts. */
export const FACT_ANCHOR_KINDS: readonly FactAnchorKind[] = [
  "path_glob",
  "dependency",
  "platform_version",
];

/**
 * `ouroboros.facts` — learned facts with a lifecycle (V071,
 * [#406](https://github.com/NobuData/ouroboros/issues/406)); served by BF.2
 * ([#411](https://github.com/NobuData/ouroboros/issues/411)). Born `proposed`, moved only along
 * K3's edges, every status change audited in `fact_transitions` by trigger. The writer sets
 * `status_changed_by` / `status_reason` in the same statement as the status.
 */
export interface FactsTable {
  id: Generated<string>;
  organization_id: string;
  /** `owner/name`, or null for the whole workspace. */
  repo_ref: string | null;
  text: string;
  status: ColumnType<FactStatus, FactStatus | undefined, FactStatus>;
  proposer: FactProposer;
  /** `{"line": …, "refs": [...]}` (`fact_provenance_typed`). Written through `JSON.stringify`. */
  provenance: ColumnType<unknown, string, string>;
  confirmed_by: string | null;
  confirmed_at: Date | null;
  expired_reason: string | null;
  /** The use count snapshotted at expiry — `was used 31×`. */
  previous_use_count: number | null;
  /** The expired fact a re-learn proposal names; fixed at insert. */
  relearned_from_fact_id: string | null;
  status_changed_by: string | null;
  status_reason: string | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/** `ouroboros.fact_anchors` — why a fact can expire (V071, K4); what the staleness sweep reads. */
export interface FactAnchorsTable {
  id: Generated<string>;
  fact_id: string;
  kind: FactAnchorKind;
  /** `tests/hil/**`, `west`, `zephyr-4.0`. */
  value: string;
  /** When the sweep last evaluated this anchor; null until it has. */
  last_checked_at: Date | null;
  created_at: Stamped;
}

/**
 * `ouroboros.fact_transitions` — every fact status change with its actor (V071). Written only by
 * the `fact_transitions_record()` trigger; the application role may only select it.
 */
export interface FactTransitionsTable {
  id: ColumnType<string, never, never>;
  fact_id: ColumnType<string, never, never>;
  /** Null on the row recording the fact's creation. */
  from_status: ColumnType<FactStatus | null, never, never>;
  to_status: ColumnType<FactStatus, never, never>;
  /** Null for the staleness sweep. */
  actor_id: ColumnType<string | null, never, never>;
  reason: ColumnType<string | null, never, never>;
  at: ColumnType<Date, never, never>;
}

/** `fact_suppressions.proposer` (V074) — every automatic proposer; a manual fact is never suppressed. */
export type FactSuppressionProposer = Exclude<FactProposer, "manual">;

/**
 * `ouroboros.fact_suppressions` — a candidate a proposer did not propose because its normalized
 * text matched an existing fact of the repository or the workspace in any status (V074,
 * [#412](https://github.com/NobuData/ouroboros/issues/412), BF.3). One row per (source, matched
 * fact); append-only by trigger and grant — the application role may select and insert.
 */
export interface FactSuppressionsTable {
  id: Generated<string>;
  organization_id: string;
  /** `owner/name`, or null for the whole workspace. */
  repo_ref: string | null;
  proposer: FactSuppressionProposer;
  /** The proposer's registry version that produced the candidate. */
  proposer_version: number;
  /** The candidate as extracted. */
  text: string;
  /** The key it was matched on. */
  normalized_text: string;
  /** The existing fact it matched, in any status. */
  matched_fact_id: string;
  /** The candidate's typed provenance (`fact_provenance_typed`). Written through `JSON.stringify`. */
  provenance: ColumnType<unknown, string, never>;
  /** The source row, `<kind>:<id>`. */
  source_key: string;
  created_at: Stamped;
}

/** `context_injections.consumer` (V071) — who assembled the manifest. */
export type ContextInjectionConsumer = "estimator" | "run_stage" | "playbook";

/**
 * `ouroboros.context_injections` — what context assembly actually injected, one row per manifest
 * (V071, [#406](https://github.com/NobuData/ouroboros/issues/406)). Append-only; the sole source
 * of every usage number BF.1's stats serve.
 */
export interface ContextInjectionsTable {
  id: Generated<string>;
  organization_id: string;
  consumer: ContextInjectionConsumer;
  estimate_id: string | null;
  run_stage_id: string | null;
  run_id: string | null;
  skill_version_ids: ColumnType<string[], string[] | undefined, never>;
  fact_ids: ColumnType<string[], string[] | undefined, never>;
  manifest_hash: string;
  injected_at: ColumnType<Date, Date | undefined, never>;
}

/**
 * `ouroboros.playbooks` — the knowledge domain's recipes (V072,
 * [#407](https://github.com/NobuData/ouroboros/issues/407), decision **K6**); served by BF.6
 * ([#415](https://github.com/NobuData/ouroboros/issues/415)). A pinned published workflow version,
 * skill overrides relative to assembly, a typed context preset, an optional issue filter and the run
 * it was learned from. *run 9×* is `count(*)` of `runs.playbook_id` — there is no counter column.
 */
/**
 * `ouroboros.org_policies` — org-level policies the PR plane enforces (V075,
 * [#382](https://github.com/NobuData/ouroboros/issues/382), decision **O3**).
 *
 * {@link WorkspaceSettingsTable}'s shape: one row per workspace, created lazily — by onboarding
 * completion or by a person. Read through {@link OrgPoliciesEffectiveView}, which reads a workspace
 * that never answered as dry-run off.
 */
export interface OrgPoliciesTable {
  /** The workspace, and the key the onboarding default and the flip conflict on. */
  organization_id: string;
  /**
   * The dry-run policy — draft PRs, no merges. Defaults `true`: onboarding completion's answer.
   * Null (since V092, #480) is "never answered" — a handle row a policy publish created — and
   * reads as off, exactly like an absent row.
   */
  dry_run: Generated<boolean | null>;
  /** Who last changed it, or null for the onboarding default. `on delete set null`. */
  updated_by: string | null;
  created_at: Stamped;
  updated_at: Stamped;
  /**
   * Which published `org_policy_versions` row is in force — the card's `policy v7` (V092,
   * [#480](https://github.com/NobuData/ouroboros/issues/480)). Null until the first publish; moved
   * only by `ouroboros.org_policy_publish`, only forward.
   */
  current_version: number | null;
}

export interface PlaybooksTable {
  id: Generated<string>;
  organization_id: string;
  /** "Flaky test hunt" — unique per workspace, at most 120 characters. */
  name: string;
  /** The line beneath the name, at most 300 characters. */
  description: string;
  /** The workflow the recipe runs, a workflow of the same workspace. */
  workflow_id: string;
  /** The pinned published version of that workflow — never its head. */
  workflow_version: number;
  /** `{"enable"?: [skill id…], "disable"?: [skill id…]}`. Written through `JSON.stringify`. */
  skill_overrides: ColumnType<unknown, string | undefined, string>;
  /** `{"steer_notes"?: [text…], "fact_ids"?: [fact id…]}`. Written through `JSON.stringify`. */
  context_preset: ColumnType<unknown, string | undefined, string>;
  /** The run it was created from, or null for a hand-authored recipe. */
  source_run_id: string | null;
  /** Null (every issue) or `{"labels"?: […], "repos"?: [owner/name…]}`. */
  issue_filter: ColumnType<unknown, string | null | undefined, string | null>;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.estimate_outcomes` — estimator calibration (V077,
 * [#435](https://github.com/NobuData/ouroboros/issues/435), decision **I7**): one row per merged
 * loop PR, joined to the estimate **in force when the work was queued** — never a later revision —
 * with the lead-time actual and a grade the database computes.
 *
 * Written only by `ouroboros.record_estimate_outcome(org, pr)`, the idempotent fill; read by the
 * calibration report. An unestimated merge is a row whose `predicted_*` columns are all null.
 */
export interface EstimateOutcomesTable {
  id: Generated<string>;
  organization_id: string;
  /** The merged PR. Unique — one outcome per merge — and held to the workspace by composite key. */
  pr_id: string;
  /** The canonical ticket the PR closed, or null when it named none (or the ticket is gone). */
  ticket_id: string | null;
  /** The governing estimate, or null for unestimated work (or once the estimate row is gone). */
  estimate_id: string | null;
  /** The instant the governing estimate was chosen at — the queue row's, else the loop's start. */
  queued_at: Date;
  /** The governing estimate's effort; null when unestimated. */
  predicted_effort: EstimateEffort | null;
  /** The governing estimate's `breakdown.cycle_min`, in minutes; null when unestimated. */
  predicted_cycle_min: number | null;
  /** The governing estimate's `breakdown.cycle_max`, in minutes; null when unestimated. */
  predicted_cycle_max: number | null;
  /** Lead time (`ouroboros.lead_time_ms`). A `bigint`, so a string. */
  actual_duration_ms: string;
  /**
   * `ColumnType<boolean | null, never, never>` because the column is `generated always … stored`:
   * the actual lies inside the band, inclusive. Null when unestimated.
   */
  within_band: ColumnType<boolean | null, never, never>;
  /**
   * Generated, signed: the actual minus the band's midpoint — positive ran over. A `bigint`, so a
   * string. Null when unestimated.
   */
  deviation_ms: ColumnType<string | null, never, never>;
  merged_at: Date;
  /** When the fill last wrote the row. */
  computed_at: Generated<Date>;
}

/**
 * `ouroboros.research_tools` — the research-tool slugs an investigation may name (V106,
 * [#608](https://github.com/NobuData/ouroboros/issues/608)). Read by CM.3's estimator
 * ([#622](https://github.com/NobuData/ouroboros/issues/622)) to refuse an unknown slug before
 * the database would.
 */
export interface ResearchToolsTable {
  /** `web`, `competitor`, `code`, `tickets`, `telemetry`, `docs`. */
  slug: string;
  /** The tools card's row title — *Web search & page reader*. */
  display_name: string;
  created_at: Stamped;
}

/** A depth preset — the composer's Depth menu (V106's `investigations_depth` CHECK). */
export type InvestigationDepth = "quick" | "standard" | "deep_dive";

/** Every {@link InvestigationDepth}, shallowest first — the composer's menu order. */
export const INVESTIGATION_DEPTHS: readonly InvestigationDepth[] = [
  "quick",
  "standard",
  "deep_dive",
];

/** An investigation's lifecycle state (V106's `investigations_status` CHECK). */
export type InvestigationStatus =
  "queued" | "running" | "brief_ready" | "issues_filed" | "failed" | "cancelled";

/** Who opened an investigation (V106's `investigations_origin` CHECK). */
export type InvestigationOrigin = "user" | "regression_watch" | "scheduled";

/** An inclusive `{min, max}` of non-negative integers — V106's `jsonb_int_range_valid`. */
export interface IntRangeDocument {
  readonly min: number;
  readonly max: number;
}

/**
 * `investigations.estimate` — the composer's `est. 40–60 sources · ~$6` (V106, decision V5).
 * `cost_cents` is null when the routed alias is unpriced: a source range and no dollar figure.
 */
export interface InvestigationEstimateDocument {
  readonly sources: IntRangeDocument;
  readonly cost_cents: IntRangeDocument | null;
}

/** `investigations.actuals` — what a run used and spent (V106). Null spend is unpriced. */
export interface InvestigationActualsDocument {
  readonly sources_used: number;
  readonly spend_cents: number | null;
  readonly duration_ms: number;
}

/** `investigations.provenance` — which researcher ran it, under which alias (V106). */
export interface InvestigationProvenanceDocument {
  readonly researcher: string;
  readonly alias: string;
  readonly resolution_ref: string | null;
}

/** `investigation_kinds.playbook` — a kind's versioned configuration (V106, decision V10). */
export interface InvestigationPlaybookDocument {
  readonly version: number;
  readonly default_tools: readonly string[];
  readonly synthesis_template: string;
  readonly deliverables: readonly ("brief" | "matrix" | "roadmap_doc" | "fix_draft")[];
}

/**
 * `ouroboros.investigation_kinds` — the per-workspace kind registry (V106,
 * [#608](https://github.com/NobuData/ouroboros/issues/608)). Kinds differ by playbook only.
 */
export interface InvestigationKindsTable {
  id: Generated<string>;
  organization_id: string;
  /** `gap_analysis`. Unique per workspace. */
  slug: string;
  /** The composer's segment label — *Gap analysis*. */
  display_name: string;
  /** The chip's hue key — `bug`, `reg`, `road`, `gap`. */
  tint_key: string;
  /** Written as JSON text; its `version` must rise on every change (V106's trigger). */
  playbook: ColumnType<InvestigationPlaybookDocument, string, string>;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.investigations` — one row per `RS-###` (V106,
 * [#608](https://github.com/NobuData/ouroboros/issues/608); V109's calibration version,
 * [#622](https://github.com/NobuData/ouroboros/issues/622)).
 */
export interface InvestigationsTable {
  id: Generated<string>;
  organization_id: string;
  /** Allocated by `investigations_allocate_seq()` when omitted. */
  seq: Generated<number>;
  /** `RS-127` — generated from `seq`. */
  display_id: GeneratedAlways<string>;
  kind_id: string;
  question: string;
  depth: InvestigationDepth;
  /** A non-empty set of registered `research_tools` slugs. */
  tools_enabled: ColumnType<string[], string, string>;
  status: ColumnType<InvestigationStatus, InvestigationStatus | undefined, InvestigationStatus>;
  /** Null until estimated; `cost_cents` null for an unpriced alias. */
  estimate: ColumnType<
    InvestigationEstimateDocument | null,
    string | null | undefined,
    string | null
  >;
  /**
   * Which calibration of CM.3's estimator produced {@link estimate} (V109). Null exactly when
   * `estimate` is — `investigations_estimate_calibration_version_paired`.
   */
  estimate_calibration_version: ColumnType<number | null, number | null | undefined, number | null>;
  /** Null until run. */
  actuals: ColumnType<
    InvestigationActualsDocument | null,
    string | null | undefined,
    string | null
  >;
  /** Required from `running` on. */
  provenance: ColumnType<
    InvestigationProvenanceDocument | null,
    string | null | undefined,
    string | null
  >;
  origin: ColumnType<InvestigationOrigin, InvestigationOrigin | undefined, InvestigationOrigin>;
  engine_task_ref: string | null;
  created_by: string | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/** `competitor_watches.source_kind` (V112, #610). */
export type CompetitorSourceKind =
  "release_notes" | "changelog" | "github_releases" | "rss" | "filings" | "page";

/** `competitor_watches.cadence` (V112). */
export type CompetitorCadence = "hourly" | "daily" | "weekly";

/** `competitor_watches.last_outcome` (V117, #616). */
export type CompetitorCheckOutcome =
  | "first"
  | "changed"
  | "unchanged"
  | "failed"
  | "render_required"
  | "unsupported"
  | "robots_denied";

/**
 * `ouroboros.competitors` — a workspace's rivals (V112, [#610](https://github.com/NobuData/ouroboros/issues/610)),
 * managed by #616's registry. Name unique per workspace, case-insensitively.
 */
export interface CompetitorsTable {
  id: Generated<string>;
  organization_id: ColumnType<string, string, never>;
  name: string;
  /** `{site?, aliases?, notes?}`. Written as JSON text. */
  meta: ColumnType<Record<string, unknown>, string | undefined, string>;
  created_at: Stamped;
}

/**
 * `ouroboros.competitor_watches` — what is watched for a rival (V112), and its schedule (V117,
 * [#616](https://github.com/NobuData/ouroboros/issues/616)).
 */
export interface CompetitorWatchesTable {
  id: Generated<string>;
  competitor_id: ColumnType<string, string, never>;
  source_kind: CompetitorSourceKind;
  url: string;
  /** The CSS region the diff is scoped to; null for the whole document. */
  selector: string | null;
  cadence: ColumnType<CompetitorCadence, CompetitorCadence | undefined, CompetitorCadence>;
  /** Moved forward by the snapshot insert trigger. */
  last_snapshot_at: ColumnType<Date | null, never, never>;
  enabled: ColumnType<boolean, boolean | undefined, boolean>;
  render_required: ColumnType<boolean, boolean | undefined, boolean>;
  next_check_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  last_checked_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  last_success_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  last_outcome: CompetitorCheckOutcome | null;
  last_note: string | null;
  created_at: Stamped;
}

/**
 * `ouroboros.competitor_snapshots` — a watch's archived snapshots, one chain per watch (V112). A
 * successor carries a diff exactly when its content changed. Never updated.
 */
export interface CompetitorSnapshotsTable {
  id: ColumnType<string, string | undefined, never>;
  watch_id: ColumnType<string, string, never>;
  previous_id: ColumnType<string | null, string | null | undefined, never>;
  content_hash: ColumnType<string, string, never>;
  content_ref: ColumnType<string, string, never>;
  diff: ColumnType<string | null, string | null | undefined, never>;
  taken_at: ColumnType<Date, Date | string, never>;
  created_at: Stamped;
}

/**
 * `ouroboros.competitor_snapshot_contents` — a snapshot's selector-scoped text, which its hash
 * describes and the next snapshot is diffed against (V117, #616). Never updated.
 */
export interface CompetitorSnapshotContentsTable {
  snapshot_id: ColumnType<string, string, never>;
  content: ColumnType<string, string, never>;
  created_at: Stamped;
}

/** A matrix cell's status (V112's `matrix_cells_status` CHECK). */
export type MatrixCellStatus = "shipping" | "partial" | "none" | "unknown" | "wip";

/** A matrix row's gap severity (V112's `matrix_rows_gap_severity` CHECK). */
export type MatrixGapSeverity = "high" | "med" | "low" | "wip" | "lead";

/**
 * `ouroboros.capability_matrices` — a gap analysis's matrix, one per investigation (V112,
 * [#610](https://github.com/NobuData/ouroboros/issues/610)). Built by the matrix builder
 * ([#621](https://github.com/NobuData/ouroboros/issues/621)).
 */
export interface CapabilityMatricesTable {
  id: ColumnType<string, string | undefined, never>;
  investigation_id: ColumnType<string, string, never>;
  title: string;
  /** The first column's name — `Helios`; the card adds `(us)`. */
  us_label: string;
  /** The rival columns, left to right — `competitors` ids. */
  rivals: ColumnType<string[], string[], string[]>;
  created_at: Stamped;
}

/**
 * `ouroboros.matrix_rows` — a matrix's capabilities, in order, each with its gap severity and the
 * derivation that produced it (V112). A severity cannot change without its derivation.
 */
export interface MatrixRowsTable {
  id: ColumnType<string, string | undefined, never>;
  matrix_id: ColumnType<string, string, never>;
  capability: string;
  sort_order: number;
  gap_severity: MatrixGapSeverity;
  /** The inputs that produced the severity — at most 1000 characters. */
  severity_derivation: string;
  created_at: Stamped;
}

/**
 * `ouroboros.matrix_cells` — one cell per row and subject (V112). `competitor_id` null is us; a
 * cell that is not `unknown` is cited by commit (`matrix_cells_cited`).
 */
export interface MatrixCellsTable {
  id: ColumnType<string, string | undefined, never>;
  investigation_id: ColumnType<string, string, never>;
  matrix_id: ColumnType<string, string, never>;
  row_id: ColumnType<string, string, never>;
  competitor_id: ColumnType<string | null, string | null, never>;
  status: MatrixCellStatus;
  /** The label beside the glyph when it is not the status — `in flight`, `beta`. */
  note: string | null;
  created_at: Stamped;
}

/** `ouroboros.matrix_cell_sources` — the citations behind a cell (V112). */
export interface MatrixCellSourcesTable {
  investigation_id: ColumnType<string, string, never>;
  cell_id: ColumnType<string, string, never>;
  source_id: ColumnType<string, string, never>;
}

/** `code_bisects.status` (V118, #617). */
export type CodeBisectStatus = "running" | "converged" | "inconclusive" | "failed" | "canceled";

/**
 * `ouroboros.code_bisects` — one bisect between a good and a bad commit, and its checkpoint (V118,
 * [#617](https://github.com/NobuData/ouroboros/issues/617), CL.4): the first-parent candidate line,
 * the window `lo..hi` the culprit is still among, the step bound ⌊log₂ n⌋ + 1 and, once
 * converged, the culprit.
 */
export interface CodeBisectsTable {
  id: Generated<string>;
  organization_id: ColumnType<string, string, never>;
  investigation_id: ColumnType<string | null, string | null | undefined, never>;
  github_repo_id: ColumnType<string, string, never>;
  /** `owner/name`. */
  repository: ColumnType<string, string, never>;
  /** The farm pool each step builds in, by name. */
  pool: ColumnType<string, string, never>;
  /** What a step tests — `hil:hover_drift`. */
  test_ref: ColumnType<string, string, never>;
  /** The argv each step runs; null for the pool's default. Written as a JSON string. */
  command: ColumnType<string[] | null, string | null | undefined, never>;
  good_ref: ColumnType<string, string, never>;
  bad_ref: ColumnType<string, string, never>;
  good_sha: ColumnType<string, string, never>;
  bad_sha: ColumnType<string, string, never>;
  /** The ref each build fetches — `refs/heads/nightly`. */
  build_ref: ColumnType<string, string, never>;
  /** The candidates, oldest first. Written as a JSON string. */
  commits: ColumnType<string[], string, never>;
  lo: ColumnType<number, number | undefined, number>;
  hi: ColumnType<number, number, number>;
  max_steps: ColumnType<number, number, never>;
  status: ColumnType<CodeBisectStatus, CodeBisectStatus | undefined, CodeBisectStatus>;
  culprit_sha: ColumnType<string | null, never, string | null>;
  note: ColumnType<string | null, never, string | null>;
  created_by: ColumnType<string | null, string | null | undefined, never>;
  created_at: Stamped;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
  finished_at: ColumnType<Date | null, never, Date | string | null>;
}

/**
 * `ouroboros.code_bisect_steps` — one build-farm job per bisect step, and its verdict (V118, #617).
 */
export interface CodeBisectStepsTable {
  bisect_id: ColumnType<string, string, never>;
  step: ColumnType<number, number, never>;
  /** The candidate built, by index into the bisect's line. */
  candidate: ColumnType<number, number, never>;
  commit_sha: ColumnType<string, string, never>;
  /** The job deciding the step — after an infrastructure retry, the retry. */
  build_job_id: ColumnType<string, string, string>;
  organization_id: ColumnType<string, string, never>;
  verdict: ColumnType<"good" | "bad" | null, never, "good" | "bad">;
  created_at: Stamped;
  decided_at: ColumnType<Date | null, never, Date | string>;
}

/** `document_imports.format` (V119, #618) — how an imported file was read. */
export type DocumentImportFormat = "csv" | "markdown";

/**
 * `ouroboros.document_imports` — one imported document set (V119,
 * [#618](https://github.com/NobuData/ouroboros/issues/618), CL.5), addressed
 * `issue-index://<collection>/<name>`. Never updated: replacing a set is removing it and importing
 * it again.
 */
export interface DocumentImportsTable {
  id: Generated<string>;
  organization_id: ColumnType<string, string, never>;
  /** The locator's first segment — `support`. */
  collection: ColumnType<string, string, never>;
  /** The locator's second segment — `churn-2026-q2`. */
  name: ColumnType<string, string, never>;
  title: ColumnType<string, string, never>;
  description: ColumnType<string | null, string | null | undefined, never>;
  format: ColumnType<DocumentImportFormat, DocumentImportFormat, never>;
  /** `sha256:<hex>` of the imported file. */
  content_hash: ColumnType<string, string, never>;
  imported_by: ColumnType<string | null, string | null | undefined, never>;
  created_at: Stamped;
}

/**
 * `ouroboros.document_import_items` — one document of an imported set (V119, #618), addressed
 * `issue-index://<collection>/<name>/<item_key>`. Never updated.
 */
export interface DocumentImportItemsTable {
  id: Generated<string>;
  import_id: ColumnType<string, string, never>;
  organization_id: ColumnType<string, string, never>;
  /** Its place in the file, from 1. */
  position: ColumnType<number, number, never>;
  item_key: ColumnType<string, string, never>;
  title: ColumnType<string, string, never>;
  body: ColumnType<string, string, never>;
  /** Written as a JSON string. */
  labels: ColumnType<string[], string | undefined, never>;
  occurred_at: ColumnType<Date | null, Date | string | null | undefined, never>;
  /** The file's other columns. Written as a JSON string. */
  meta: ColumnType<Record<string, unknown>, string | undefined, never>;
  created_at: Stamped;
}

/** `history_index_entries.kind` (V119) — what a row of the corpus is. */
export type HistoryIndexKind = "ticket" | "pr" | "document_set" | "document";

/**
 * `ouroboros.history_index_entries` — the issue & PR history index's corpus (V119, #618): every
 * canonical ticket, mirrored PR, imported set and imported document of a workspace, in one shape.
 * It never reads which tracker fed a ticket. **Read only, and always by `organization_id`.**
 */
export interface HistoryIndexEntriesView {
  organization_id: string;
  kind: HistoryIndexKind;
  entry_id: string;
  /** Where it came from: the source's slug, or `<collection>/<name>`. */
  set_key: string;
  /** `issue-index://…`. */
  locator: string;
  /** What a person calls it — `#482`, `PROJ-142`, `acct-07`. */
  ref: string;
  title: string;
  body: string | null;
  state: string | null;
  labels: string[];
  author: string | null;
  repo: string | null;
  url: string | null;
  occurred_at: Date;
  changed_at: Date;
  meta: Record<string, unknown>;
  /** The full-text document (`tsvector`) — matched in SQL, never selected. */
  document: string;
}

/** A ledger row's kind (V108's `source_records_kind` CHECK). */
export type SourceRecordKindColumn =
  "web" | "competitor_diff" | "code" | "ticket" | "telemetry" | "doc";

/** `source_skips.reason` (V116, #615). */
export type SourceSkipReason = "robots_denied" | "unsupported_type";

/**
 * `ouroboros.source_skips` — the sources an investigation declined to read, and why (V116,
 * [#615](https://github.com/NobuData/ouroboros/issues/615), CL.2): a robots denial, or a type the
 * tool does not read (a PDF waits for the papers tool). Not sources — never cited — but recorded so
 * a brief's gaps are visible. One per investigation, tool, locator and reason; never edited.
 */
export interface SourceSkipsTable {
  id: Generated<string>;
  investigation_id: string;
  /** The tool that declined it — a `research_tools` slug. */
  tool_slug: string;
  /** The page as it was asked for. */
  locator: string;
  reason: SourceSkipReason;
  /** What the sources panel shows — `robots.txt disallows /dealers/`, `papers tool arrives in v2`. */
  note: string;
  /** The rule that matched, the content type. Written as a JSON string. */
  meta: ColumnType<Record<string, unknown>, string | undefined, never>;
  skipped_at: ColumnType<Date, Date | string | undefined, never>;
}

/**
 * `ouroboros.source_records` — the citation ledger (V108,
 * [#609](https://github.com/NobuData/ouroboros/issues/609); V112's `snapshot_id`,
 * [#610](https://github.com/NobuData/ouroboros/issues/610)). Written by CL.1's internal tool
 * surface ([#614](https://github.com/NobuData/ouroboros/issues/614)) as each operation's sources
 * arrive. Never updated: every column but the insert is `never` on update.
 */
export interface SourceRecordsTable {
  id: ColumnType<string, string | undefined, never>;
  investigation_id: ColumnType<string, string, never>;
  /** The `research_tools` slug of the adapter that produced it. */
  tool_slug: ColumnType<string, string, never>;
  kind: ColumnType<SourceRecordKindColumn, SourceRecordKindColumn, never>;
  title: ColumnType<string, string, never>;
  /** A URL or internal URI, validated per kind by `source_locator_valid()`. */
  locator: ColumnType<string, string, never>;
  retrieved_at: ColumnType<Date, Date | string, never>;
  /** `sha256:<hex>` of everything that was read. */
  content_hash: ColumnType<string, string, never>;
  excerpt: ColumnType<string, string, never>;
  /** Written as JSON text. */
  meta: ColumnType<Record<string, unknown>, string | undefined, never>;
  /** The `[07]` — allocated by `source_records_allocate_cite_no()` when omitted. */
  cite_no: ColumnType<number, number | undefined, never>;
  /** A symbolic alias — `[git]`. */
  cite_key: ColumnType<string | null, string | null | undefined, never>;
  /** The competitor snapshot a `competitor_diff` source cites (V112). */
  snapshot_id: ColumnType<string | null, string | null | undefined, never>;
  created_at: Stamped;
}

/** Why the investigation loop failed a run (V120's `investigation_loops_failure_reason` CHECK). */
export type InvestigationFailureReason =
  "tool_exhaustion" | "budget_breach" | "synthesis_failure" | "engine_error";

/** The step of the loop a model call was made from (V120's `investigation_usage_stage` CHECK). */
export type InvestigationUsageStage = "plan" | "select" | "digest" | "synthesize";

/** What a playbook produces besides the brief (V120's deliverable CHECK). */
export type InvestigationDeliverable = "matrix" | "roadmap_doc" | "fix_draft";

/** A claim's standing (V108's `brief_claims_claim_type` CHECK). */
export type BriefClaimType = "finding" | "open_question";

/** `briefs.body` — paragraphs of spans, a span optionally stating a claim (V108). */
export interface BriefBodyDocument {
  paragraphs: { spans: { text: string; claim?: string }[] }[];
}

/**
 * `ouroboros.briefs` — an investigation's brief, versioned (V108,
 * [#609](https://github.com/NobuData/ouroboros/issues/609)). Written by the investigation loop's
 * delivery ([#620](https://github.com/NobuData/ouroboros/issues/620)). Never updated.
 */
export interface BriefsTable {
  id: ColumnType<string, string | undefined, never>;
  investigation_id: ColumnType<string, string, never>;
  /** 1, 2, 3, … — the next version, checked by `briefs_version_next`. */
  version: ColumnType<number, number, never>;
  /** Written as JSON text. */
  body: ColumnType<BriefBodyDocument, string, never>;
  /** Refs to the other deliverables. Written as JSON text. */
  deliverables: ColumnType<Record<string, string>, string | undefined, never>;
  created_at: Stamped;
}

/**
 * `ouroboros.brief_claims` — the claims a brief states (V108; `demoted` V120,
 * [#620](https://github.com/NobuData/ouroboros/issues/620)). Never updated.
 */
export interface BriefClaimsTable {
  id: ColumnType<string, string | undefined, never>;
  investigation_id: ColumnType<string, string, never>;
  brief_id: ColumnType<string, string, never>;
  span_ref: ColumnType<string, string, never>;
  claim_type: ColumnType<BriefClaimType, BriefClaimType, never>;
  text: ColumnType<string, string, never>;
  /** Offered as a finding, cited nothing, written as an open question. */
  demoted: ColumnType<boolean, boolean | undefined, never>;
  created_at: Stamped;
}

/** `ouroboros.brief_claim_sources` — which sources back which claim (V108). Never updated. */
export interface BriefClaimSourcesTable {
  investigation_id: ColumnType<string, string, never>;
  claim_id: ColumnType<string, string, never>;
  source_id: ColumnType<string, string, never>;
}

/**
 * `ouroboros.investigation_loops` — the investigation loop's durable state (V120,
 * [#620](https://github.com/NobuData/ouroboros/issues/620)): attempt, checkpoint, working time, a
 * cancel request and the failure reason. `attempt`, `checkpoint_seq` and `duration_ms` only rise.
 */
export interface InvestigationLoopsTable {
  investigation_id: ColumnType<string, string, never>;
  /** `loop-v1` — fixed once written. */
  loop_version: ColumnType<string, string, never>;
  attempt: ColumnType<number, number | undefined, number>;
  /** The engine's resume state. Written as JSON text. */
  checkpoint: ColumnType<Record<string, unknown> | null, string | null | undefined, string | null>;
  checkpoint_seq: ColumnType<number, number | undefined, number>;
  checkpointed_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  /** A bigint: pg returns it as a string. */
  duration_ms: ColumnType<string, number | undefined, number>;
  cancel_requested_at: ColumnType<
    Date | null,
    Date | string | null | undefined,
    Date | string | null
  >;
  cancel_requested_by: string | null;
  failure_reason: InvestigationFailureReason | null;
  failure_detail: string | null;
  started_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.investigation_usage` — one row per model call an investigation made, as the
 * invocation gateway reported it (V120, #620). `actuals.spend_cents` is
 * `investigation_spend_cents()` over these rows. Never updated.
 */
export interface InvestigationUsageTable {
  investigation_id: ColumnType<string, string, never>;
  /** The call's number within the investigation — the idempotency key. */
  seq: ColumnType<number, number, never>;
  stage: ColumnType<InvestigationUsageStage, InvestigationUsageStage, never>;
  alias: ColumnType<string, string, never>;
  hop: ColumnType<number, number, never>;
  connection: ColumnType<string, string, never>;
  model: ColumnType<string, string, never>;
  /** Bigints: pg returns them as strings. */
  input_tokens: ColumnType<string, number, never>;
  output_tokens: ColumnType<string, number, never>;
  /** `numeric(14,4)` cents, or null when unpriced: pg returns it as a string. */
  cost_cents: ColumnType<string | null, number | null, never>;
  recorded_at: Stamped;
}

/**
 * `ouroboros.investigation_deliverable_inputs` — what a playbook produced besides the brief
 * (V120, #620): matrix rows, the roadmap-doc input, the fix-draft input. Never updated.
 */
export interface InvestigationDeliverableInputsTable {
  investigation_id: ColumnType<string, string, never>;
  brief_id: ColumnType<string, string, never>;
  deliverable: ColumnType<InvestigationDeliverable, InvestigationDeliverable, never>;
  /** Written as JSON text. */
  payload: ColumnType<Record<string, unknown>, string, never>;
  created_at: Stamped;
}

/**
 * `ouroboros.investigation_estimate_outcomes` — estimate vs actuals, one row per investigation
 * (V109, [#622](https://github.com/NobuData/ouroboros/issues/622)). Written only by
 * `ouroboros.record_investigation_estimate_outcome(org, investigation)`, the idempotent fill;
 * the calibration loop is arithmetic over these rows.
 */
export interface InvestigationEstimateOutcomesTable {
  investigation_id: string;
  organization_id: string;
  /** The estimator calibration the estimate was computed under. */
  calibration_version: number;
  depth: InvestigationDepth;
  tools_enabled: ColumnType<string[], string, string>;
  /** The alias that ran it (`provenance.alias`), or null when none was recorded. */
  alias: string | null;
  estimated_sources_min: number;
  estimated_sources_max: number;
  /** Null (with its max) when the estimate carried no cost — an unpriced alias. */
  estimated_cost_cents_min: number | null;
  estimated_cost_cents_max: number | null;
  actual_sources: number;
  /** Null when the spend could not be priced. */
  actual_spend_cents: number | null;
  /** Generated: the actual source count lies inside the estimate, inclusive. */
  sources_within_estimate: ColumnType<boolean, never, never>;
  /** Generated: the actual spend lies inside the cost range; null when either side is unpriced. */
  cost_within_estimate: ColumnType<boolean | null, never, never>;
  recorded_at: Generated<Date>;
}

/**
 * `ouroboros.metric_definitions` — the Insights methodology registry (V076,
 * [#432](https://github.com/NobuData/ouroboros/issues/432); V078,
 * [#433](https://github.com/NobuData/ouroboros/issues/433)). Rows ship in migrations and the service
 * only reads them; the rollup extractors check their declared versions against `version`.
 */
export interface MetricDefinitionsTable {
  metric_id: string;
  family: string;
  title: string;
  formula_text: string;
  source_planes: string[];
  caveats: string;
  unit: "count" | "pct" | "duration_ms" | "cents" | "tokens";
  /** Whether daily rows carry numerator and denominator — exactly the `ratio` aggregation. */
  is_rate: boolean;
  version: Generated<number>;
  proxy: Generated<boolean>;
  /** How a window re-derives the metric (V078): never an average of daily values. */
  aggregation: MetricAggregation;
  /** What `metric_daily.dimension` names for the metric, or null when undimensioned (V078). */
  dimension_kind:
    "stage" | "suite" | "effort" | "cause" | "task_kind" | "job_label" | "pool" | null;
  /** How the metric treats data origin, in words (V154, DJ.2 #1315). */
  origin_rule: Generated<string>;
  created_at: Stamped;
  updated_at: Stamped;
}

/** `metric_definitions.aggregation` — V078's re-windowing rule per metric. */
export type MetricAggregation = "sum" | "ratio" | "median";

/**
 * `ouroboros.metric_daily` — the Insights daily grain (V076, V078): one row per (workspace,
 * repository, metric, dimension, UTC day), replaced day by day by the rollup extractors
 * ([#433](https://github.com/NobuData/ouroboros/issues/433)). `metric_daily_shape_guard` holds a
 * row to its definition's dimension and aggregation.
 */
export interface MetricDailyTable {
  id: Generated<string>;
  organization_id: string;
  /** `owner/name`, or null for an org-level row (#451). */
  repo_ref: string | null;
  metric_id: string;
  /** The definition's `is_rate`, held to it by a composite foreign key. */
  is_rate: boolean;
  /** A suite, stage or effort label, or `""` for an undimensioned metric. */
  dimension: Generated<string>;
  /** `YYYY-MM-DD`; `pg` reads a `date` as a `Date` at local midnight unless parsed otherwise. */
  day: ColumnType<Date, string, string>;
  /** A `numeric`, so a string when read. */
  value: ColumnType<string, number, number>;
  numerator: ColumnType<string | null, number | null, number | null>;
  denominator: ColumnType<string | null, number | null, number | null>;
  /** Raw numbers for the tooltip; a median row's ascending `samples`. */
  meta: ColumnType<Record<string, unknown>, string | undefined, string>;
  /** The origin of every source row behind the figure (V154, DJ.2 #1315); part of the grain key. */
  origin: ColumnType<DataOrigin, DataOrigin | undefined, never>;
  /** How many source rows are behind the figure; a `bigint`, so a string when read. */
  population: ColumnType<string | null, number | null | undefined, number | null>;
  computed_at: Generated<Date>;
}

/**
 * `ouroboros.metric_rollup_state` — rollup bookkeeping per (workspace, family) (V076): the last
 * day filled, the backfill cursor and its end, and the last run's outcome.
 */
export interface MetricRollupStateTable {
  organization_id: string;
  family: string;
  last_filled_day: ColumnType<Date | null, string | null, string | null>;
  backfill_cursor: ColumnType<Date | null, string | null, string | null>;
  backfill_until: ColumnType<Date | null, string | null, string | null>;
  last_run_status: "running" | "succeeded" | "failed" | null;
  last_run_at: Date | null;
  last_error: string | null;
  updated_at: Stamped;
}

/** `intervention_events.source` — the plane a moment a person stepped in was recorded on (V079). */
export type InterventionSource =
  "needs_human_run" | "classification" | "waiver" | "policy_gate" | "guardrail" | "vote_block";

/** The five causes of mockup 15's *"Where loops still need humans"* card (V079, decision I5). */
export const INTERVENTION_CAUSES = [
  "infra_rig",
  "ambiguous_ticket",
  "policy_gate",
  "model_disagreement",
  "other",
] as const;

/** One of {@link INTERVENTION_CAUSES}. */
export type InterventionCause = (typeof INTERVENTION_CAUSES)[number];

/**
 * `ouroboros.intervention_cause_rules` — the declarative, versioned cause mapping (V079,
 * [#434](https://github.com/NobuData/ouroboros/issues/434)). Ships in migrations; the service only
 * reads it, and a rule change bumps its `version`.
 */
export interface InterventionCauseRulesTable {
  rule_id: string;
  version: Generated<number>;
  /** Lowest matching priority wins. */
  priority: number;
  /** The source the rule applies to; null for any. */
  source: InterventionSource | null;
  /** The signal the event must carry; null for any. */
  signal: string | null;
  cause: InterventionCause;
  description: string;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.intervention_events` — every moment a person stepped into a loop (V079,
 * [#434](https://github.com/NobuData/ouroboros/issues/434)). Written by the database's hooks
 * (`sync_intervention_events`), never by the service; a rule-origin cause is recomputed from
 * `signals` on every write, and a person changes it only through `recategorize_intervention()`.
 */
export interface InterventionEventsTable {
  id: Generated<string>;
  organization_id: string;
  run_id: string;
  source: InterventionSource;
  /** The source record: a run, classification or waiver id, `<run id>/<check>`, or a vote id. */
  source_ref: string;
  detected_at: Date;
  /** What the rules read — `class:infra_rig`, `check:review_required`, … */
  signals: Generated<string[]>;
  cause: InterventionCause;
  /** `rule` — the rules' answer; `human` — a person's, which no rule run overwrites. */
  cause_origin: Generated<"rule" | "human">;
  /** The rule and version that assigned the cause; null exactly when a person set it. */
  rule_id: string | null;
  rule_version: number | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.intervention_overrides` — the re-categorization audit (V079,
 * [#434](https://github.com/NobuData/ouroboros/issues/434)). Append-only; written with the event's
 * change by `recategorize_intervention()`.
 */
export interface InterventionOverridesTable {
  id: Generated<string>;
  organization_id: string;
  event_id: string;
  /** Who; null once the person is removed. */
  actor_id: string | null;
  from_cause: InterventionCause;
  to_cause: InterventionCause;
  reason: string;
  created_at: Stamped;
}

/**
 * `ouroboros.insights_digest_subscriptions` — who asked for the weekly Insights email (V084,
 * [#440](https://github.com/NobuData/ouroboros/issues/440), decision **I9**). One row per
 * (workspace, person); the row is the consent, so there is no `enabled` column and no update.
 */
export interface InsightsDigestSubscriptionsTable {
  id: Generated<string>;
  organization_id: string;
  user_id: string;
  /** When they opted in. A run mails only people subscribed at or before its slot. */
  created_at: Stamped;
}

/**
 * `ouroboros.insights_digest_schedules` — a workspace's weekly slot in UTC (V084). A workspace
 * with no row uses the default, which the service applies.
 */
export interface InsightsDigestSchedulesTable {
  organization_id: string;
  /** ISO day of week, 1 = Monday … 7 = Sunday. */
  weekly_day: Generated<number>;
  /** Time of day in UTC; `pg` answers a `time` as `HH:MM:SS`. */
  weekly_time: Generated<string>;
  /** Who last saved it; null once the person is removed. */
  updated_by: string | null;
  created_at: Stamped;
  updated_at: Generated<Date>;
}

/**
 * `ouroboros.insights_digest_runs` — one weekly digest run per (workspace, slot) (V084). The
 * unique key is the claim across replicas; `content` is the assembly every send renders from,
 * set once with its window and version (`insights_digest_runs_guard`).
 */
export interface InsightsDigestRunsTable {
  id: Generated<string>;
  organization_id: string;
  slot_at: Date;
  window_from: ColumnType<Date | null, string | null, string | null>;
  window_to: ColumnType<Date | null, string | null, string | null>;
  content_version: number | null;
  /** The digest assembly. Written through `JSON.stringify`. */
  content: ColumnType<unknown, string | null, string | null>;
  started_at: Stamped;
  completed_at: Date | null;
}

/** `insights_digest_sends.status` (V084) — a send is claimed, then settled once. */
export type InsightsDigestSendStatus = "claimed" | "sent" | "failed";

/**
 * `ouroboros.insights_digest_sends` — the digest's send audit (V084): one row per
 * (run, person, attempt), inserted `claimed` before the mail leaves and settled `sent` or
 * `failed` (`insights_digest_sends_guard`). The recipient address outlives the person.
 */
export interface InsightsDigestSendsTable {
  id: Generated<string>;
  organization_id: string;
  run_id: string;
  /** The recipient; null once the person is removed. */
  user_id: string | null;
  recipient: string;
  attempt: number;
  status: Generated<InsightsDigestSendStatus>;
  message_id: string;
  /** SHA-256 (hex) of the unsubscribe token this attempt's mail carries. */
  unsubscribe_token_hash: string;
  error: string | null;
  claimed_at: Generated<Date>;
  settled_at: Date | null;
}

/** `analysis_runs.trigger` — what started an analysis (V080). */
export type AnalysisTrigger = "manual" | "weekly" | "every_n_builds";

/** `analysis_runs.status` — how an analysis stands; every value but `running` is terminal (V080). */
export type AnalysisStatus = "running" | "complete" | "failed" | "budget_exceeded";

/** `analysis_runs.phase` — the step a running analysis is in, or the one a finished one ended in (V086). */
export type AnalysisPhase = "assembling" | "analyzing" | "composing";

/**
 * `ouroboros.analysis_schedules` — one Build Analyzer schedule per (workspace, repository) (V080,
 * [#506](https://github.com/NobuData/ouroboros/issues/506)): the weekly slot, the every-N-builds
 * threshold with its running counter, and the budgets every run of the repository is held to.
 */
export interface AnalysisSchedulesTable {
  id: Generated<string>;
  organization_id: string;
  repo_ref: string;
  enabled: Generated<boolean>;
  weekly_enabled: Generated<boolean>;
  /** ISO day of week, 1 = Monday … 7 = Sunday. */
  weekly_day: number | null;
  /** `HH:MM:SS`, UTC; `pg` reads a `time` as a string. */
  weekly_time: string | null;
  every_n_builds: number | null;
  build_counter: Generated<number>;
  max_builds: Generated<number>;
  /** bigint, so a string when read. */
  max_log_lines: ColumnType<string, number | undefined, number>;
  compute_ceiling_seconds: Generated<number>;
  updated_by: string | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.analysis_runs` — one Build Analyzer run (V080, V086;
 * [#506](https://github.com/NobuData/ouroboros/issues/506),
 * [#510](https://github.com/NobuData/ouroboros/issues/510)). The partial unique index
 * `analysis_runs_one_running` admits one `running` row per (workspace, repository, origin) — the
 * concurrent-run guard (V155, [#2022](https://github.com/NobuData/ouroboros/issues/2022)). `corpus_manifest` and `analyzer_set` are held to their contracts by
 * check functions; the service writes them as JSON text.
 */
export interface AnalysisRunsTable {
  id: Generated<string>;
  organization_id: string;
  repo_ref: string;
  trigger: AnalysisTrigger;
  schedule_id: string | null;
  status: Generated<AnalysisStatus>;
  corpus_manifest: ColumnType<unknown, string | null | undefined, string | null>;
  analyzer_set: ColumnType<unknown, string, string>;
  started_at: Generated<Date>;
  finished_at: Date | null;
  compute_seconds: Generated<number>;
  llm_cost_cents: number | null;
  confidence_note: string | null;
  failure_reason: string | null;
  created_at: Stamped;
  phase: Generated<AnalysisPhase>;
  progress: ColumnType<unknown, string | undefined, string>;
  /** The one data origin the run read (V155, #2022). Defaults to `data_origin_default()`. */
  origin: ColumnType<DataOrigin, DataOrigin | undefined, DataOrigin>;
}

/**
 * `ouroboros.workspace_lifecycle.state` — the organization state (V090,
 * [#489](https://github.com/NobuData/ouroboros/issues/489)). A workspace with no row is `active`.
 */
export type WorkspaceLifecycleState = "active" | "paused" | "pending_delete";

/**
 * `ouroboros.workspace_lifecycle` — where a workspace stands in the Danger zone's state machine
 * (V090, [#489](https://github.com/NobuData/ouroboros/issues/489)).
 *
 * One row per workspace that has ever left `active`; `src/modules/lifecycle/` is its only writer.
 * Farm dispatch, stage advancement and run opening read it.
 */
export interface WorkspaceLifecycleTable {
  /** The workspace, and the key. `on delete cascade`. */
  organization_id: string;
  /** `active`, `paused` or `pending_delete`. */
  state: WorkspaceLifecycleState;
  /** Who moved it last — `"user".id`, or null once they are removed. */
  changed_by: string | null;
  /** When it was moved last. Written by the service, so it is updateable. */
  changed_at: ColumnType<Date, Date | undefined, Date>;
  /** When the recovery window closes. Non-null exactly while `pending_delete`. */
  purge_after: Date | null;
}

/**
 * `ouroboros.session` — BetterAuth's sessions (V004, `activeOrganizationId` from V005). Read-only
 * here: the library writes it. The Members card reads `updatedAt` as *last active*
 * ([#485](https://github.com/NobuData/ouroboros/issues/485)) — it rolls with the session's
 * `updateAge`, so it is a coarse but real signal.
 */
export interface SessionTable {
  id: string;
  expiresAt: Date;
  token: string;
  createdAt: Date;
  updatedAt: Date;
  ipAddress: string | null;
  userAgent: string | null;
  userId: string;
  activeOrganizationId: string | null;
}

/**
 * `ouroboros.invitation` — the organization plugin's invitations (V005). Read-only here: invite,
 * resend and revoke go through the plugin's API (#485). `createdAt` is the card's *invited 2h ago*.
 */
export interface InvitationTable {
  id: string;
  organizationId: string;
  email: string;
  /** The role the invitee will hold; may be a comma-separated list, like `member.role`. */
  role: string | null;
  /** `pending | accepted | rejected | canceled`. */
  status: string;
  expiresAt: Date;
  createdAt: Date;
  inviterId: string;
}

/**
 * `ouroboros.member_capabilities` — explicit per-member capability settings (V091,
 * [#485](https://github.com/NobuData/ouroboros/issues/485)). No row means the role default.
 */
export interface MemberCapabilitiesTable {
  /** `member.id`, the primary key. `on delete cascade`. */
  member_id: string;
  organization_id: string;
  /** Whether the member may approve, waive and merge (decision S3). */
  can_approve_loops: boolean;
  updated_by: string | null;
  updated_at: ColumnType<Date, Date | undefined, Date>;
}

/**
 * `ouroboros.service_accounts` — non-human principals (V091,
 * [#485](https://github.com/NobuData/ouroboros/issues/485)).
 */
export interface ServiceAccountsTable {
  id: Generated<string>;
  organization_id: string;
  /** `devops-bot` — what the audit trail prints after `service:`. */
  name: string;
  /** Scopes from the registered allow-list (`service.scopes.ts`), CHECK-constrained. */
  scopes: ColumnType<string[], string, string>;
  created_by: string | null;
  created_at: Stamped;
  /** Set by revoke; a disabled account authenticates nothing. */
  disabled_at: Date | null;
}

/**
 * `ouroboros.service_tokens` — hash-only bearer tokens (V091,
 * [#485](https://github.com/NobuData/ouroboros/issues/485)). The token itself is never stored.
 */
export interface ServiceTokensTable {
  id: Generated<string>;
  organization_id: string;
  service_account_id: string;
  /** SHA-256 of the token, lower-case hex. */
  token_hash: string;
  /** The masked display form, as an AD.1 envelope under the workspace DEK. */
  hint_sealed: string;
  created_by: string | null;
  created_at: Stamped;
  last_used_at: Date | null;
  revoked_at: Date | null;
}

/** `decision_items.severity` — the card's left border (V093). */
export type DecisionSeverity = "err" | "warn" | "info";

/** `decision_items.status` (V093, V095). The pill counts `open`. */
export type DecisionItemStatus = "open" | "snoozed" | "resolved" | "expired";

/** `decision_resolutions.resolver` — who answered: a person or a policy (V095). */
export type DecisionResolver = "human" | "policy";

/** `decision_resolutions.channel` — where the answer came from (V095). */
export type DecisionChannel = "web" | "email" | "github" | "slack" | "push" | "api";

/**
 * A PostgreSQL `interval` as `pg` parses it — `postgres-interval`'s object, whose fields are
 * present only when non-zero. Written as interval text (`'30 minutes'`).
 */
export interface PgInterval {
  readonly years?: number;
  readonly months?: number;
  readonly days?: number;
  readonly hours?: number;
  readonly minutes?: number;
  readonly seconds?: number;
  readonly milliseconds?: number;
}

/**
 * `ouroboros.decision_kinds` — one published version of a decision kind's declaration (V093,
 * [#457](https://github.com/NobuData/ouroboros/issues/457); the six remaining MVP kinds V097,
 * [#461](https://github.com/NobuData/ouroboros/issues/461)).
 *
 * **Immutable for every role**: a trigger refuses UPDATE and DELETE, so an item pinned to a
 * version renders as it was filed. `DecisionKindRegistry` reads the newest version of each kind
 * for new emissions and appends a version when a kind registers a changed declaration.
 */
export interface DecisionKindsTable {
  /** One of the nine MVP kinds, an amendment kind, or `custom:<slug>`. */
  kind_id: string;
  /** 1, 2, 3 … dense per kind — the writer names the next one, which the database checks. */
  version: number;
  severity_default: DecisionSeverity;
  /** `{slot}` names a required scalar fact of `payload_schema` (X2). */
  question_template: string;
  why_template: string;
  /** JSON Schema — V093's supported subset, closed. */
  payload_schema: ColumnType<unknown, string, never>;
  /** The ordered action row. */
  actions: ColumnType<unknown, string, never>;
  /** `{answered_by, closes_source, auto_resolvable}`. */
  resolution_semantics: ColumnType<unknown, string, never>;
  /** `{required, optional, tags}`. */
  ref_shape: ColumnType<unknown, string, never>;
  escalation_window: ColumnType<PgInterval, string | undefined, never>;
  merge_class: ColumnType<boolean, boolean | undefined, never>;
  created_at: Stamped;
}

/**
 * `ouroboros.decision_items` — one question asked of a workspace, filed against a pinned kind
 * version (V093, #457; snooze columns V095, #458).
 *
 * Filed only through `ouroboros.decision_item_emit` — the upsert on `(organization_id,
 * idempotency_key)` — and closed out of band only through `ouroboros.decision_item_source_resolve`
 * (V097, #461). Its payload is validated against the pinned schema at write time.
 */
export interface DecisionItemsTable {
  id: Generated<string>;
  organization_id: string;
  kind_id: string;
  kind_version: number;
  /** Facts only — `{checks_passed: 14, …}`. */
  payload: ColumnType<Record<string, unknown>, string, string>;
  severity: DecisionSeverity;
  status: ColumnType<DecisionItemStatus, DecisionItemStatus | undefined, DecisionItemStatus>;
  /** Ordered typed refs `[{type: run|pr|ticket|path, id, label}]`. */
  refs: ColumnType<unknown, string | undefined, string>;
  /** The plane that filed it — `guardrails`, `pr.gates`. */
  emitted_by: string;
  /** The plane's own reference — `run:<id>:path:boot/rollback_flag.c`. */
  source_ref: string;
  /** `emitted_by:source_ref`, generated. */
  idempotency_key: ColumnType<string, never, never>;
  created_at: Stamped;
  updated_at: Stamped;
  snoozed_until: Date | null;
  snoozed_by: string | null;
  snooze_reason: string | null;
  /**
   * The item's short number in its workspace (V133,
   * [#537](https://github.com/NobuData/ouroboros/issues/537)) — shown to people as `q-231` and
   * what `/ouro answer` addresses. Assigned by the database on insert; never written here.
   */
  short_seq: ColumnType<number, never, never>;
  /**
   * When the item's escalation timer fired (V135,
   * [#538](https://github.com/NobuData/ouroboros/issues/538)) — nobody answered within the
   * window. Stamped once, by `decision_escalation_fire`; never written here.
   */
  escalated_at: ColumnType<Date | null, never, never>;
}

/** `decision_escalation_timers.cancel_reason` (V135) — why a timer will never fire. */
export type EscalationCancelReason = "resolved" | "snoozed" | "withdrawn";

/**
 * `ouroboros.decision_escalation_timers` — the timer behind a decision card's countdown (V135,
 * [#538](https://github.com/NobuData/ouroboros/issues/538)). One per item, started by
 * `decision_escalation_timer_start`, ended exactly once: fired by `decision_escalation_fire`, or
 * cancelled by the database when the item leaves `open`. Read here; written only through those
 * two functions.
 */
export interface DecisionEscalationTimersTable {
  id: Generated<string>;
  organization_id: string;
  decision_item_id: string;
  kind_id: string;
  /** The window it started with — the workspace's override, or the pinned kind's. */
  escalation_window: ColumnType<PgInterval, string, never>;
  /** The item's filing instant. */
  started_at: ColumnType<Date, Date, never>;
  /** `started_at` + the window: when the item escalates if nobody has answered. */
  due_at: ColumnType<Date, Date, never>;
  fired_at: Date | null;
  cancelled_at: Date | null;
  cancel_reason: EscalationCancelReason | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/**
 * `ouroboros.decision_escalation_overrides` — a workspace's own escalation window for a decision
 * kind (V135, [#538](https://github.com/NobuData/ouroboros/issues/538)). Read by
 * `decision_escalation_window` when a timer starts.
 */
export interface DecisionEscalationOverridesTable {
  organization_id: string;
  kind_id: string;
  escalation_window: ColumnType<PgInterval, string, string>;
  updated_by: string | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/** `webhook_deliveries.status` (V094). */
export type WebhookDeliveryStatus = "pending" | "succeeded" | "failed" | "dead_lettered";

/**
 * `ouroboros.retention_policies` — how long each class of a workspace's data is kept (V094,
 * [#484](https://github.com/NobuData/ouroboros/issues/484); ceiling V101,
 * [#482](https://github.com/NobuData/ouroboros/issues/482)). One row per (workspace, class); a
 * class with no row takes `retention/retention.policy.ts`'s default.
 */
export interface RetentionPoliciesTable {
  organization_id: string;
  /** `transcripts | build_logs | artifacts | audit`, or `custom:<slug>`. */
  data_class: string;
  /** Whole days: audit 90–3650, loop data 7–365, custom 7–3650 (CHECKs). */
  days: number;
  updated_by: string | null;
  updated_at: Stamped;
}

/**
 * `ouroboros.webhook_endpoints` — where signed events go (V094,
 * [#484](https://github.com/NobuData/ouroboros/issues/484); description, registry version and
 * exact-type subscriptions V098, [#487](https://github.com/NobuData/ouroboros/issues/487)).
 */
export interface WebhookEndpointsTable {
  id: Generated<string>;
  organization_id: string;
  name: string;
  /** https only, no user-info (CHECK). Which hosts may be reached is the SSRF policy's question. */
  url: string;
  /** The HMAC-SHA256 signing key as an AD.1 `ouro.v1.…` envelope. Never echoed. */
  hmac_key_sealed: string;
  /** `["audit.*", "run.merged"]` — family wildcards or exact types. */
  event_families: ColumnType<string[], string, string>;
  /** The workspace's SIEM route — at most one, subscribed to `audit.*`. */
  siem: Generated<boolean>;
  active: Generated<boolean>;
  created_by: string | null;
  created_at: Stamped;
  updated_at: Stamped;
  description: string | null;
  /** The event-registry version the subscription was made under. */
  registry_version: Generated<number>;
}

/** `notification_routes.channel` (V094) — where a route delivers. Only `email` can in this build. */
export type NotificationRouteChannel = "email" | "slack" | "pagerduty";

/**
 * `notification_routes.config` (V094) — each key optional, nothing else permitted
 * (`notification_route_config_valid`).
 */
export interface NotificationRouteConfig {
  /** `HH:MM`, UTC. */
  time?: string;
  /** `monday` … `sunday`. */
  weekday?: string;
  /** A non-empty list of email addresses. */
  recipients?: string[];
}

/**
 * `ouroboros.notification_routes` — org-level notification routes (V094,
 * [#484](https://github.com/NobuData/ouroboros/issues/484); API and senders BR.4,
 * [#488](https://github.com/NobuData/ouroboros/issues/488)). One per (workspace, kind). **Read
 * through {@link NotificationRoutesEffectiveView}**, which derives whether the route can deliver.
 */
export interface NotificationRoutesTable {
  organization_id: string;
  /** `needs_you_dm | daily_digest | loop_failures | weekly_insights`, or `custom:<slug>`. */
  kind: string;
  channel: NotificationRouteChannel;
  config: ColumnType<NotificationRouteConfig, string | undefined, string>;
  enabled: Generated<boolean>;
  updated_by: string | null;
  updated_at: Stamped;
  /**
   * The chat channel a Slack route posts to (V130,
   * [#531](https://github.com/NobuData/ouroboros/issues/531)), or `null`. Mirrored so the table's
   * columns match the migration; nothing reads or writes it until the Chat Ops services land.
   */
  chat_channel_id: ColumnType<string | null, string | null | undefined, string | null>;
  /** Whether a Slack route also DMs the designated on-call (V130) — mockup 19's `+ DM on-call`. */
  dm_on_call: Generated<boolean>;
}

/**
 * `ouroboros.notification_routes_effective` — the routes with the lock derived (V094): a route
 * whose channel has no connection in this build is `locked` with the reason the card prints, and
 * `delivering` is `enabled ∧ ¬locked`. **Read here, write the table.**
 */
export interface NotificationRoutesEffectiveView {
  organization_id: string;
  kind: string;
  channel: NotificationRouteChannel;
  config: NotificationRouteConfig;
  enabled: boolean;
  locked_reason: string | null;
  locked: boolean;
  delivering: boolean;
  updated_by: string | null;
  updated_at: Date;
}

/** `notification_route_sends.kind` (V103) — the route kinds that mail. */
export type NotificationRouteSendKind = "daily_digest" | "weekly_insights";

/** `notification_route_sends.status` (V103). */
export type NotificationRouteSendStatus = "claimed" | "sent" | "failed";

/**
 * `ouroboros.notification_route_sends` — every mail an org route sent (V103,
 * [#488](https://github.com/NobuData/ouroboros/issues/488)): one row per (workspace, kind, slot,
 * recipient, attempt), claimed before the mail leaves, settled once.
 */
export interface NotificationRouteSendsTable {
  id: Generated<string>;
  organization_id: string;
  kind: NotificationRouteSendKind;
  slot_at: Date;
  recipient: string;
  attempt: number;
  message_id: string;
  status: Generated<NotificationRouteSendStatus>;
  error: string | null;
  claimed_at: Stamped;
  settled_at: Date | null;
}

/**
 * `ouroboros.webhook_deliveries` — the delivery log, one row per attempt (V094,
 * [#484](https://github.com/NobuData/ouroboros/issues/484); retry columns V098,
 * [#487](https://github.com/NobuData/ouroboros/issues/487)).
 */
export interface WebhookDeliveriesTable {
  id: Generated<string>;
  organization_id: string;
  endpoint_id: string;
  /** A registered event type, or `ping`. */
  event_type: string;
  /** The `webhook_outbox` row delivered; `null` for a ping. No foreign key. */
  event_id: string | null;
  attempt: number;
  status: WebhookDeliveryStatus;
  response_code: number | null;
  latency_ms: number | null;
  /** At most 1 024 characters of the receiver's answer, credentials redacted. */
  response_excerpt: string | null;
  /** When the attempt was made — set again when a leased attempt settles. */
  attempted_at: ColumnType<Date, Date | undefined, Date>;
  /** `X-Ouro-Delivery` — the same on every attempt at one event for one endpoint. */
  delivery_key: Generated<string>;
  /** When a pending attempt is due; present exactly while pending. */
  next_attempt_at: Date | null;
  /** Why the attempt failed when no response explains it. At most 512 characters. */
  error: string | null;
}

/**
 * `ouroboros.decision_resolutions` — how an item was answered, or that it was closed because its
 * source settled elsewhere (V095, #458; `source_resolved` V097, #461). One per item, immutable.
 */
export interface DecisionResolutionsTable {
  item_id: string;
  organization_id: string;
  /** A declared action of the pinned kind, or the reserved `source_resolved`. */
  action_id: string;
  resolver: DecisionResolver;
  resolved_by_user: string | null;
  /** `auto_accept_resize`, the reserved `source_resolved`, or `custom:<slug>`. */
  resolved_by_policy: string | null;
  channel: DecisionChannel;
  note: string | null;
  /** The handler's receipt — `{merge_sha}`, `{source: "pr_merged"}`. */
  outcome: ColumnType<Record<string, unknown>, string | undefined, never>;
  resolved_at: Stamped;
  /** Computed by the database; any value written is replaced. */
  answer_latency: ColumnType<PgInterval, never, never>;
  loop_wait: ColumnType<PgInterval | null, never, never>;
  created_at: Stamped;
}

/** `decision_action_attempts.status` (V099) — how a press of a card's action ended. */
export type DecisionActionAttemptStatus = "running" | "succeeded" | "failed";

/**
 * `ouroboros.decision_action_attempts` — every press of a decision card's action (V099,
 * [#462](https://github.com/NobuData/ouroboros/issues/462), decision **X3**). One per (item,
 * idempotency key); at most one `running` per item, which is the first-answer-wins guard; a
 * `failed` attempt leaves its item open.
 */
export interface DecisionActionAttemptsTable {
  id: Generated<string>;
  organization_id: string;
  item_id: string;
  action_id: string;
  /** Required when written; null once the person is deleted. */
  actor_id: string | null;
  channel: DecisionChannel;
  idempotency_key: string;
  status: ColumnType<DecisionActionAttemptStatus, DecisionActionAttemptStatus | undefined>;
  /** The receipt — present exactly when the attempt succeeded. */
  outcome: ColumnType<Record<string, unknown> | null, string | null | undefined, string | null>;
  error_code: string | null;
  error_message: string | null;
  error_status: number | null;
  started_at: Stamped;
  finished_at: Date | null;
}

/**
 * `ouroboros.webhook_outbox` — events awaiting outbound webhook delivery (V090 as
 * `audit_event_outbox`, [#489](https://github.com/NobuData/ouroboros/issues/489); renamed and
 * widened to every registered family by V098, [#487](https://github.com/NobuData/ouroboros/issues/487)).
 *
 * `organization_id` is deliberately not a foreign key: the purge event outlives its workspace.
 */
export interface WebhookOutboxTable {
  id: Generated<string>;
  organization_id: string;
  /** `audit.workspace.paused`, `run.merged`, `pr.criterion_verified` — a registered event type. */
  event_type: string;
  /** The event's `data`, as delivered. */
  payload: ColumnType<Record<string, unknown>, string, string>;
  occurred_at: Stamped;
  /** Set by the dispatcher once every subscribed endpoint has a delivery queued. */
  dispatched_at: Date | null;
}

/**
 * `ouroboros.workspace_tombstones` — the progress and completion record of a purge (V090,
 * [#489](https://github.com/NobuData/ouroboros/issues/489); resumable since V104,
 * [#490](https://github.com/NobuData/ouroboros/issues/490)). Written before anything is destroyed;
 * `purged_at` is null until the purge completes. No foreign key: the workspace is gone.
 */
export interface WorkspaceTombstonesTable {
  organization_id: string;
  name: string;
  slug: string | null;
  /** Who asked for the deletion. A copy of an id rather than a reference. */
  requested_by: string | null;
  requested_at: Date;
  /** When the purge began — before the DEK was destroyed. */
  started_at: Stamped;
  /** When it completed; null while in progress. Set once (V104's trigger). */
  purged_at: Date | null;
  /** How many versions of the tenant's DEK were destroyed — counted before the shred. */
  dek_versions_destroyed: number;
  /** How many artifact-store objects were deleted. */
  artifacts_deleted: number;
  /** Rows still naming the workspace after the purge — asserted to be zero. */
  rows_remaining: number;
}

/**
 * `ouroboros.analysis_findings` — one analyzer's finding in one run (V081,
 * [#507](https://github.com/NobuData/ouroboros/issues/507)). Written only into a `running` run, by
 * an analyzer in its `analyzer_set`, with evidence that resolves; immutable once written.
 */
export interface AnalysisFindingsTable {
  id: Generated<string>;
  run_id: string;
  organization_id: string;
  repo_ref: string;
  analyzer: string;
  analyzer_version: number;
  finding_type: string;
  subject_key: string;
  /** Generated: `analyzer@v<version>/<subject_key>`. */
  identity_key: ColumnType<string, never, never>;
  data: ColumnType<unknown, string, never>;
  evidence_refs: ColumnType<unknown, string, never>;
  confidence: number;
  confidence_basis: ColumnType<unknown, string, never>;
  created_at: Stamped;
}

/**
 * `ouroboros.env_recipes` — a repository's environment recipe, one immutable row per version
 * (V073, [#408](https://github.com/NobuData/ouroboros/issues/408), decision **K7**); served for
 * mockup 14's Repo Profile card by BG.4 ([#420](https://github.com/NobuData/ouroboros/issues/420)).
 * `version` is dense from 1 per `(organization_id, repo_ref)` (`env_recipes_next_version`), a
 * written row never changes (`env_recipes_no_update`), and a `detected` draft cannot follow an
 * `edited` version (`env_recipes_provenance`). Read the newest through
 * {@link EnvRecipesCurrentView}; write the table.
 */
export interface EnvRecipesTable {
  id: Generated<string>;
  organization_id: string;
  /** `acme-robotics/helios-firmware` — V067's `repo_ref` domain, a label rather than a key. */
  repo_ref: string;
  /** The version within the repository — exactly one above the highest, or the trigger refuses. */
  version: number;
  /** `[{"command": "west init …", "comment"?: "manifest repo"}, …]`, 1–64 in run order. Written through `JSON.stringify`. */
  commands: ColumnType<unknown, string, never>;
  /** `detected` (a rule pack seeded it, no person) or `edited` (a person saved it). */
  source: EnvRecipeSource;
  /** Who saved this version — null for a detected draft, or once the person is removed. */
  updated_by: string | null;
  updated_at: Generated<Date>;
}

/** `env_recipes.source` (V073) — who wrote the version. */
export type EnvRecipeSource = "detected" | "edited";

/**
 * `ouroboros.env_recipes_current` — each repository's newest recipe version (V073): the card's
 * and the consumers' read path. A repository with no row has no recipe, a valid state.
 */
export interface EnvRecipesCurrentView {
  id: string;
  organization_id: string;
  repo_ref: string;
  version: number;
  commands: unknown;
  source: EnvRecipeSource;
  updated_by: string | null;
  updated_at: Date;
}

/**
 * `ouroboros.build_job_artifact_uploads` — the job-scoped upload's token ledger while open, and its
 * receipt once closed (V060, [#330](https://github.com/NobuData/ouroboros/issues/330)): the attempt
 * it filled, the manifest of every collected file and the job warnings. `build_jobs`' result
 * linkage. Frozen once `closed_at` is set (`build_job_artifact_uploads_lifecycle`).
 */
export interface BuildJobArtifactUploadsTable {
  build_job_id: string;
  organization_id: string;
  /** SHA-256 of the single-use upload token, lowercase hex. The token itself is never stored. */
  token_hash: string;
  minted_at: Generated<Date>;
  expires_at: Date;
  closed_at: Date | null;
  test_run_id: string | null;
  /** A JSON array of manifest entries; null while open. */
  manifest: ColumnType<unknown, string | null | undefined, string | null>;
  /** A JSON array of job warnings. */
  warnings: ColumnType<unknown[], string | undefined, string>;
  /** `bigint`, so a string when read. */
  stored_bytes: ColumnType<string, string | number | undefined, string | number>;
}

/**
 * `ouroboros.build_job_source_credentials` — the ledger of the single-use ticket a build runner
 * redeems for its checkout's git credential (V150, [#991](https://github.com/NobuData/ouroboros/issues/991),
 * decision **L9**). The credential it answers — the workspace's GitHub token — is never stored
 * here. Frozen once `redeemed_at` is set (`build_job_source_credentials_lifecycle`).
 */
export interface BuildJobSourceCredentialsTable {
  build_job_id: string;
  organization_id: string;
  /** SHA-256 of the single-use ticket, lowercase hex. The ticket itself is never stored. */
  token_hash: string;
  minted_at: Generated<Date>;
  expires_at: Date;
  /** When the ticket was redeemed — set once; a redeemed row refuses every later presentation. */
  redeemed_at: Date | null;
}

/**
 * `ouroboros.test_run_coverage` — one row per attempt with a coverage artifact (V059,
 * [#328](https://github.com/NobuData/ouroboros/issues/328)): the summed line counts, the
 * percentage to one decimal and the delta against the previous attempt with coverage. Read-only.
 */
export interface TestRunCoverageView {
  test_run_id: string;
  organization_id: string;
  run_id: string;
  attempt_seq: number;
  /** `bigint` sums, so strings. */
  lines_covered: string;
  lines_total: string;
  /** `numeric`, so a string. */
  percent: string;
  previous_attempt_seq: number | null;
  /** `numeric` percentage points; null when there is no earlier attempt with coverage. */
  delta: string | null;
}

/** `chat_connections.platform` (V130) — `teams` is reserved and inert. */
export type ChatPlatform = "slack" | "teams";

/** `chat_connections.status` (V130) — revoked and error both say why in `status_detail`. */
export type ChatConnectionStatus = "active" | "revoked" | "error";

/** `chat_connections.install_meta` (V130) — what the install granted; each key optional. */
export interface ChatInstallMeta {
  /** The scopes Slack granted the bot. */
  scopes?: string[];
  /** The Slack app's id (`A07…`). */
  app_id?: string;
  /** The version of the app manifest this deployment registered — the header's `app v2.4`. */
  app_version?: string;
}

/**
 * `ouroboros.chat_connections` — an installed chat workspace (V130,
 * [#531](https://github.com/NobuData/ouroboros/issues/531); written by BZ.1,
 * [#535](https://github.com/NobuData/ouroboros/issues/535)). **Read through
 * {@link ChatConnectionsPublicView}**: this table carries the sealed bot token, which only the
 * code about to call the platform selects.
 */
export interface ChatConnectionsTable {
  id: Generated<string>;
  organization_id: string;
  platform: ChatPlatform;
  /** The platform's own id for the workspace (`T024AB`). */
  workspace_id: string;
  workspace_name: string;
  /** The bot token as the vault's `ouro.v1.…` envelope, bound to this row's id. Never the token. */
  bot_token_sealed: string | null;
  bot_user_id: string | null;
  install_meta: ColumnType<ChatInstallMeta, string | undefined, string>;
  status: Generated<ChatConnectionStatus>;
  /** The platform's reason — null exactly when `status` is `active`. */
  status_detail: string | null;
  installed_by: string | null;
  installed_at: ColumnType<Date, Date | undefined, Date>;
  last_verified_at: Date | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/** `ouroboros.chat_connections_public` — a connection without its bot token (V130). */
export interface ChatConnectionsPublicView {
  id: string;
  organization_id: string;
  platform: ChatPlatform;
  workspace_id: string;
  workspace_name: string;
  bot_user_id: string | null;
  install_meta: ChatInstallMeta;
  status: ChatConnectionStatus;
  status_detail: string | null;
  installed_by: string | null;
  installed_at: Date;
  last_verified_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

/**
 * `ouroboros.chat_channels` — a connection's channels (V130): addressed by `channel_id`, drawn
 * by `channel_name`. `joined` and `archived` are separate facts.
 */
export interface ChatChannelsTable {
  id: Generated<string>;
  organization_id: string;
  connection_id: string;
  platform: ChatPlatform;
  channel_id: string;
  /** Without the leading `#`. */
  channel_name: string;
  is_private: Generated<boolean>;
  joined: Generated<boolean>;
  joined_at: Date | null;
  member_count: number | null;
  purpose_tag: string | null;
  archived: Generated<boolean>;
  created_at: Stamped;
  updated_at: Stamped;
}

/** `chat_identity_links.state` (V132) — revoked is kept and final. */
export type ChatIdentityLinkState = "linked" | "pending" | "revoked";

/** `chat_identity_links.verified_via` (V132) — how a link was established. */
export type ChatIdentityVerification = "oauth_session" | "email_match_confirmed" | "admin_assigned";

/**
 * `ouroboros.chat_identity_links` — a platform user is a member (V132,
 * [#533](https://github.com/NobuData/ouroboros/issues/533)). A pending row holds the SHA-256 of
 * its single-use link token and an expiry; `user_id` is set by the database from the member.
 */
export interface ChatIdentityLinksTable {
  id: Generated<string>;
  organization_id: string;
  connection_id: string;
  platform_user_id: string;
  member_id: string | null;
  /** Copied from the member by trigger — never written here. */
  user_id: ColumnType<string | null, never, never>;
  state: Generated<ChatIdentityLinkState>;
  verified_via: ChatIdentityVerification | null;
  display_name_cache: string | null;
  link_token_hash: string | null;
  expires_at: Date | null;
  linked_at: Date | null;
  revoked_at: Date | null;
  revoked_by: string | null;
  created_at: Stamped;
  updated_at: Stamped;
}

/** `chat_messages.kind` (V131) — what was said. */
export type ChatMessageKind = "decision_card" | "event_card" | "command_reply" | "system_line";

/** An event card's family (V131's closed check) — a new one is a migration. */
export type ChatEventFamily = "loop_finished" | "build_green" | "build_failed" | "digest";

/** `chat_messages.state` (V131) — a decision card's, and nothing else's. */
export type ChatCardState = "open" | "resolved";

/**
 * `ouroboros.chat_messages` — what was published to a chat channel (V131,
 * [#532](https://github.com/NobuData/ouroboros/issues/532)). Written by the publisher
 * ([#536](https://github.com/NobuData/ouroboros/issues/536)): a row exists before the platform
 * answers (`platform_ts` null), and `(channel_id, payload_digest, dedupe_bucket)` is unique.
 */
export interface ChatMessagesTable {
  id: Generated<string>;
  organization_id: string;
  channel_id: string;
  /** What `chat.update` addresses. Null until the platform has answered the post. */
  platform_ts: string | null;
  platform_message_id: string | null;
  kind: ChatMessageKind;
  /** A decision card's kind id, or an event card's family. */
  card_kind: string | null;
  decision_item_id: string | null;
  /** Ordered typed refs `[{type: run|pr|ticket|path, id, label}]`. */
  refs: ColumnType<unknown, string | undefined, string>;
  /** The figures a renderer prints — facts, never prose. */
  facts: ColumnType<Record<string, unknown>, string | undefined, string>;
  state: ChatCardState | null;
  /** The action id a resolved card was answered with. */
  outcome: string | null;
  resolved_by: string | null;
  resolved_at: Date | null;
  /** SHA-256 (hex) of what was about to be posted. */
  payload_digest: string;
  thread_ts: string | null;
  escalated_at: Date | null;
  posted_at: ColumnType<Date, Date | undefined, Date>;
  edited_at: Date | null;
  /** `posted_at` binned to the UTC hour — generated. */
  dedupe_bucket: ColumnType<Date, never, never>;
}

/** `chat_outbox.status` (V134). */
export type ChatOutboxStatus = "pending" | "sent" | "absorbed" | "skipped" | "dead_lettered";

/** `chat_outbox.operation` (V134) — a new message, or an edit of a stored one. */
export type ChatOutboxOperation = "post" | "update";

/**
 * `ouroboros.chat_outbox` — what is about to be published (V134,
 * [#536](https://github.com/NobuData/ouroboros/issues/536)): one row per (target, thing to say),
 * unique on its `dedupe_key`, claimed `for update skip locked` and settled.
 */
export interface ChatOutboxTable {
  id: Generated<string>;
  organization_id: string;
  connection_id: string;
  /** The channel it goes to — or null for a DM. Exactly one of the two targets is set. */
  channel_id: string | null;
  dm_platform_user_id: string | null;
  operation: Generated<ChatOutboxOperation>;
  message_kind: Exclude<ChatMessageKind, "command_reply">;
  card_kind: string;
  decision_item_id: string | null;
  /** What the renderer reads to compose the message — ids and instants, never prose. */
  subject: ColumnType<Record<string, unknown>, string | undefined, string>;
  /** The notification route whose binding sent it here. */
  route_kind: string;
  dedupe_key: string;
  status: Generated<ChatOutboxStatus>;
  attempts: Generated<number>;
  /** When a pending row is next due; null exactly when it is settled. */
  next_attempt_at: ColumnType<Date | null, Date | null | undefined, Date | null>;
  last_error: string | null;
  /** The message an update edits, or the one a post created. */
  message_id: string | null;
  created_at: Stamped;
  updated_at: Stamped;
  settled_at: Date | null;
}

/**
 * `ouroboros.on_call_assignments` — the human an escalation DMs (V132,
 * [#533](https://github.com/NobuData/ouroboros/issues/533)). At most one active row per
 * (workspace, scope). Read by the chat publisher's *DM on-call* routes (#536); written by nothing
 * here yet.
 */
export interface OnCallAssignmentsTable {
  id: Generated<string>;
  organization_id: string;
  member_id: string | null;
  scope: Generated<string>;
  active: Generated<boolean>;
  assigned_by: string | null;
  assigned_at: Generated<Date>;
  created_at: Stamped;
  updated_at: Stamped;
}

/** `chat_commands.surface` (V131). */
export type ChatCommandSurface = "slack" | "console";

/** `chat_commands.outcome` (V131) — `async_pending` exactly while `completed_at` is null. */
export type ChatCommandOutcome = "ok" | "error" | "denied" | "unlinked" | "async_pending";

/**
 * `chat_commands.reply` (V137) and `chat_commands.settled_reply` (V136) — a reply's text and its
 * one link, as every surface draws it.
 */
export interface ChatSettledReply {
  text: string;
  link?: { label: string; url: string };
}

/**
 * `ouroboros.chat_commands` — every `/ouro` command invoked (V131,
 * [#532](https://github.com/NobuData/ouroboros/issues/532)); written by the dispatcher
 * ([#537](https://github.com/NobuData/ouroboros/issues/537)). An audit trail: the application
 * role holds no `delete`.
 */
export interface ChatCommandsTable {
  id: Generated<string>;
  organization_id: string;
  /** The connection a Slack command arrived through; null for a console command (V136, #539). */
  connection_id: string | null;
  /**
   * The `chat_channels` row it was typed in; null for a DM or a channel the app has not joined.
   * A console command names one only when it was typed under a channel's mirror (V137, #542);
   * the palette's stay null.
   */
  channel_id: string | null;
  /** The invoker's identity link; null for an unlinked attempt, and always for a console command. */
  invoker_link_id: string | null;
  /** The platform's id for whoever typed it — always on the slack surface, never on the console. */
  platform_user_id: string | null;
  /**
   * The person the command acted as (V136): the session's person in the console, the linked
   * person in Slack. Null for an unlinked Slack attempt, and once the person is deleted.
   */
  invoker_user_id: string | null;
  surface: ChatCommandSurface;
  /** The command as dispatched — `status`, `pause all`. */
  command: string;
  args: ColumnType<Record<string, unknown>, string | undefined, string>;
  raw_text: string;
  outcome: ChatCommandOutcome;
  /** What it produced, as an object of ids — `{"message": …}`; null when nothing. */
  result_ref: ColumnType<Record<string, unknown> | null, string | null | undefined, string | null>;
  error_detail: string | null;
  audit_event_id: string | null;
  invoked_at: ColumnType<Date, Date | undefined, Date>;
  completed_at: Date | null;
  /**
   * What an asynchronous command said when it finished (V136) — written when an `async_pending`
   * row settles; null for a command that answered at once.
   */
  settled_reply: ColumnType<ChatSettledReply | null, string | null | undefined, string | null>;
  /**
   * What the command said **at once** (V137, #542), on both surfaces — the reply to the
   * invocation itself, where `settled_reply` is an async command's later word. Null for a row
   * written before V137 and for a command that said nothing.
   */
  reply: ColumnType<ChatSettledReply | null, string | null | undefined, string | null>;
}

export interface Database {
  user: UserTable;
  tenant_domains: TenantDomainsTable;
  organization: OrganizationTable;
  member: MemberTable;
  github_orgs: GithubOrgsTable;
  github_repos: GithubReposTable;
  github_credentials: GithubCredentialsTable;
  github_issues: GithubIssuesTable;
  issue_estimates: IssueEstimatesTable;
  user_preferences: UserPreferencesTable;
  runs: RunsTable;
  run_stages: RunStagesTable;
  run_events: RunEventsTable;
  run_files: RunFilesTable;
  run_commits: RunCommitsTable;
  pull_requests: PullRequestsTable;
  pr_revisions: PrRevisionsTable;
  pr_gate_definitions: PrGateDefinitionsTable;
  pr_gate_results: PrGateResultsTable;
  pr_criteria: PrCriteriaTable;
  pr_criteria_evidence: PrCriteriaEvidenceTable;
  pr_merge_plans: PrMergePlansTable;
  pr_thread_entries: PrThreadEntriesTable;
  pr_approvals: PrApprovalsTable;
  pr_loop_returns: PrLoopReturnsTable;
  guardrail_evaluations: GuardrailEvaluationsTable;
  guardrail_modes: GuardrailModesTable;
  run_controls: RunControlsTable;
  run_ingest_receipts: RunIngestReceiptsTable;
  queue_items: QueueItemsTable;
  token_usage: TokenUsageTable;
  workspace_settings: WorkspaceSettingsTable;
  tenant_keys: TenantKeysTable;
  model_prices: ModelPricesTable;
  provider_connections: ProviderConnectionsTable;
  model_aliases: ModelAliasesTable;
  provider_models: ProviderModelsTable;
  task_kinds: TaskKindsTable;
  routes: RoutesTable;
  route_hops: RouteHopsTable;
  escalation_rules: EscalationRulesTable;
  route_revisions: RouteRevisionsTable;
  alias_revisions: AliasRevisionsTable;
  resolution_snapshots: ResolutionSnapshotsTable;
  harness_credentials: HarnessCredentialsTable;
  audit_events: AuditEventsTable;
  workflows: WorkflowsTable;
  workflow_versions: WorkflowVersionsTable;
  copilot_sessions: CopilotSessionsTable;
  copilot_messages: CopilotMessagesTable;
  draft_operations: DraftOperationsTable;
  workflow_draft_node_provenance: WorkflowDraftNodeProvenanceView;
  dry_runs: DryRunsTable;
  dry_run_stages: DryRunStagesTable;
  dry_run_artifacts: DryRunArtifactsTable;
  dry_run_suggestions: DryRunSuggestionsTable;
  review_replay_pairs: ReviewReplayPairsTable;
  ticket_sources: TicketSourcesTable;
  tickets: TicketsTable;
  draft_batches: DraftBatchesTable;
  ticket_drafts: TicketDraftsTable;
  ticket_dependencies: TicketDependenciesTable;
  planning_epics: PlanningEpicsTable;
  epic_tickets: EpicTicketsTable;
  epic_mirrors: EpicMirrorsTable;
  planning_epic_notes: PlanningEpicNotesTable;
  reestimation_runs: ReestimationRunsTable;
  reestimation_run_counts: ReestimationRunCountsTable;
  runner_pools: RunnerPoolsTable;
  runners: RunnersTable;
  enrollment_tokens: EnrollmentTokensTable;
  farm_authorities: FarmAuthoritiesTable;
  runner_certificates: RunnerCertificatesTable;
  build_jobs: BuildJobsTable;
  build_log_chunks: BuildLogChunksTable;
  runner_terminal_frames: RunnerTerminalFramesTable;
  test_runs: TestRunsTable;
  test_suites: TestSuitesTable;
  test_cases: TestCasesTable;
  hil_measurements: HilMeasurementsTable;
  test_artifacts: TestArtifactsTable;
  build_job_artifact_uploads: BuildJobArtifactUploadsTable;
  build_job_source_credentials: BuildJobSourceCredentialsTable;
  failure_classifications: FailureClassificationsTable;
  run_pr_intents: RunPrIntentsTable;
  pr_waivers: PrWaiversTable;
  test_case_history: TestCaseHistoryTable;
  flake_score_formulas: FlakeScoreFormulasTable;
  flake_scores: FlakeScoresTable;
  flake_scorer_runs: FlakeScorerRunsTable;
  protected_path_policies: ProtectedPathPoliciesTable;
  onboarding_state: OnboardingStateTable;
  repo_detection_scans: RepoDetectionScansTable;
  repo_detections: RepoDetectionsTable;
  skills: SkillsTable;
  skill_versions: SkillVersionsTable;
  context_injections: ContextInjectionsTable;
  facts: FactsTable;
  fact_anchors: FactAnchorsTable;
  fact_transitions: FactTransitionsTable;
  fact_suppressions: FactSuppressionsTable;
  playbooks: PlaybooksTable;
  env_recipes: EnvRecipesTable;
  org_policies: OrgPoliciesTable;
  estimate_outcomes: EstimateOutcomesTable;
  research_tools: ResearchToolsTable;
  investigation_kinds: InvestigationKindsTable;
  investigations: InvestigationsTable;
  investigation_estimate_outcomes: InvestigationEstimateOutcomesTable;
  source_records: SourceRecordsTable;
  source_skips: SourceSkipsTable;
  briefs: BriefsTable;
  brief_claims: BriefClaimsTable;
  brief_claim_sources: BriefClaimSourcesTable;
  investigation_loops: InvestigationLoopsTable;
  investigation_usage: InvestigationUsageTable;
  investigation_deliverable_inputs: InvestigationDeliverableInputsTable;
  competitors: CompetitorsTable;
  competitor_watches: CompetitorWatchesTable;
  competitor_snapshots: CompetitorSnapshotsTable;
  competitor_snapshot_contents: CompetitorSnapshotContentsTable;
  capability_matrices: CapabilityMatricesTable;
  matrix_rows: MatrixRowsTable;
  matrix_cells: MatrixCellsTable;
  matrix_cell_sources: MatrixCellSourcesTable;
  code_bisects: CodeBisectsTable;
  code_bisect_steps: CodeBisectStepsTable;
  document_imports: DocumentImportsTable;
  document_import_items: DocumentImportItemsTable;
  history_index_entries: HistoryIndexEntriesView;
  metric_definitions: MetricDefinitionsTable;
  metric_daily: MetricDailyTable;
  metric_rollup_state: MetricRollupStateTable;
  intervention_cause_rules: InterventionCauseRulesTable;
  intervention_events: InterventionEventsTable;
  intervention_overrides: InterventionOverridesTable;
  insights_digest_subscriptions: InsightsDigestSubscriptionsTable;
  insights_digest_schedules: InsightsDigestSchedulesTable;
  insights_digest_runs: InsightsDigestRunsTable;
  insights_digest_sends: InsightsDigestSendsTable;
  analysis_schedules: AnalysisSchedulesTable;
  analysis_runs: AnalysisRunsTable;
  analysis_findings: AnalysisFindingsTable;
  workspace_lifecycle: WorkspaceLifecycleTable;
  webhook_outbox: WebhookOutboxTable;
  workspace_tombstones: WorkspaceTombstonesTable;
  session: SessionTable;
  invitation: InvitationTable;
  app_preapproved_emails: AppPreapprovedEmailsTable;
  app_account_events: AppAccountEventsTable;
  member_capabilities: MemberCapabilitiesTable;
  service_accounts: ServiceAccountsTable;
  service_tokens: ServiceTokensTable;
  decision_kinds: DecisionKindsTable;
  decision_items: DecisionItemsTable;
  decision_resolutions: DecisionResolutionsTable;
  retention_policies: RetentionPoliciesTable;
  webhook_endpoints: WebhookEndpointsTable;
  webhook_deliveries: WebhookDeliveriesTable;
  guardrail_exceptions: GuardrailExceptionsTable;
  decision_action_attempts: DecisionActionAttemptsTable;
  notification_routes: NotificationRoutesTable;
  notification_route_sends: NotificationRouteSendsTable;
  chat_connections: ChatConnectionsTable;
  chat_connections_public: ChatConnectionsPublicView;
  chat_channels: ChatChannelsTable;
  chat_identity_links: ChatIdentityLinksTable;
  chat_messages: ChatMessagesTable;
  chat_outbox: ChatOutboxTable;
  on_call_assignments: OnCallAssignmentsTable;
  decision_escalation_timers: DecisionEscalationTimersTable;
  decision_escalation_overrides: DecisionEscalationOverridesTable;
  chat_commands: ChatCommandsTable;
  token_usage_daily: TokenUsageDailyView;
  ticket_sources_public: TicketSourcesPublicView;
  planning_epic_progress: PlanningEpicProgressView;
  workspace_settings_effective: WorkspaceSettingsEffectiveView;
  alias_references: AliasReferencesView;
  run_stage_current: RunStageCurrentView;
  runs_with_stage: RunsWithStageView;
  run_events_jsonl: RunEventsJsonlView;
  v_run_guardrails_latest: RunGuardrailsLatestView;
  guardrail_exceptions_live: GuardrailExceptionsLiveView;
  test_run_coverage: TestRunCoverageView;
  pr_gate_results_latest: PrGateResultsLatestView;
  org_policies_effective: OrgPoliciesEffectiveView;
  notification_routes_effective: NotificationRoutesEffectiveView;
  env_recipes_current: EnvRecipesCurrentView;
}

/**
 * The same column names, as values — what the drift checks compare.
 *
 * `satisfies` is doing real work: it is a compile error to name a table that is not in
 * {@link Database} or a column that is not in its interface. Completeness — a column
 * declared above but missing from a list here — is the other half, and is checked in
 * `schema.spec.ts`, which is also where the reason for both is written down.
 *
 * The order within each array is the order the migrations declare, so a diff of this file
 * against a migration reads top to bottom.
 */
export const TABLE_COLUMNS = {
  user: [
    "id",
    "name",
    "email",
    "emailVerified",
    "image",
    "createdAt",
    "updatedAt",
    "account_status",
    "account_status_changed_at",
    "account_status_changed_by",
    "account_status_reason",
    "github_login",
  ],
  tenant_domains: ["id", "domain", "is_primary", "created_at", "updated_at", "organization_id"],
  organization: ["id", "name", "slug", "logo", "createdAt", "metadata"],
  member: ["id", "organizationId", "userId", "role", "createdAt"],
  github_orgs: [
    "id",
    "login",
    "enabled",
    "installed_at",
    "created_at",
    "updated_at",
    "organization_id",
  ],
  github_repos: [
    "id",
    "org_id",
    "name",
    "enabled",
    "default_branch",
    "created_at",
    "updated_at",
    "issues_synced_at",
    "issues_sync_cursor",
  ],
  github_credentials: ["organization_id", "token_encrypted", "created_at", "updated_at"],
  github_issues: [
    "id",
    "organization_id",
    "github_repo_id",
    "number",
    "title",
    "body",
    "state",
    "labels",
    "author_login",
    "gh_created_at",
    "gh_updated_at",
    "gh_url",
    "synced_at",
    "sizing_status",
    "created_at",
    "updated_at",
    "estimation_attempt",
  ],
  issue_estimates: [
    "id",
    "github_issue_id",
    "version",
    "effort",
    "confidence",
    "suggested_workflow",
    "routed_model",
    "breakdown",
    "risk",
    "risk_note",
    "trace",
    "created_at",
    "draft_id",
    "ticket_id",
  ],
  user_preferences: ["user_id", "font_scale", "created_at", "updated_at"],
  runs: [
    "id",
    "organization_id",
    "github_repo_id",
    "issue_number",
    "issue_title",
    "workflow_tag",
    "model",
    "status",
    "stage_label",
    "stage_index",
    "stage_total",
    "started_at",
    "finished_at",
    "pr_number",
    "checks_passed",
    "checks_total",
    "created_at",
    "updated_at",
    "loop_seq",
    "branch_name",
    "workflow_version_pin",
    "simulated",
    "event_seq",
    "event_bytes",
    "event_cap",
    "event_byte_cap",
    "events_elided_at",
    "merge_strategy",
    "reserved_build_job_id",
    "event_hint",
    "change_set_seq",
    "playbook_id",
    "events_swept_at",
    "origin",
    "queue_item_id",
    "exec_epoch",
    "exec_worker",
    "exec_heartbeat_at",
    "exec_base_commit",
    "exec_checkpoint",
    "exec_checkpoint_at",
    "started_by",
    "default_pool_id",
    "subject_type",
    "pull_request_id",
  ],
  run_stages: [
    "id",
    "run_id",
    "stage_key",
    "stage_label",
    "position",
    "attempt",
    "status",
    "started_at",
    "finished_at",
    "max_attempts",
    "token_budget",
    "returned_from_stage_key",
    "returned_from_kind",
    "return_reason",
    "note",
    "skill_slug",
    "skill_source",
    "skill_path",
    "skill_blob",
    "skill_version",
    "created_at",
    "updated_at",
  ],
  run_events: [
    "id",
    "run_id",
    "seq",
    "ts",
    "actor",
    "stage_key",
    "attempt",
    "tool_tag",
    "model_id",
    "body",
    "payload",
    "simulated",
    "elided_events",
    "elided_bytes",
    "elided_from",
    "elided_to",
    "received_at",
  ],
  run_files: [
    "id",
    "run_id",
    "path",
    "additions",
    "deletions",
    "status",
    "last_reported_at",
    "created_at",
  ],
  run_commits: ["id", "run_id", "sha", "message", "seq", "committed_at", "reported_at"],
  pull_requests: [
    "id",
    "organization_id",
    "source_id",
    "external_number",
    "external_url",
    "title",
    "head_branch",
    "base_branch",
    "additions",
    "deletions",
    "changed_files",
    "merged_at",
    "merged_by",
    "state",
    "run_id",
    "ticket_id",
    "created_at",
    "updated_at",
    "synced_at",
    "origin",
    "draft",
    "head_repository",
  ],
  pr_revisions: [
    "id",
    "pr_id",
    "revision_seq",
    "head_sha",
    "pushed_at",
    "files",
    "diff_excerpt",
    "run_stage_id",
    "created_at",
  ],
  pr_gate_definitions: [
    "id",
    "pr_id",
    "gate_key",
    "source",
    "required",
    "sort_order",
    "label",
    "created_at",
    "updated_at",
  ],
  pr_gate_results: [
    "id",
    "definition_id",
    "revision_id",
    "verdict",
    "evidence",
    "evidence_ref",
    "evaluated_at",
    "provider_version",
    "created_at",
  ],
  pr_criteria: [
    "id",
    "pr_id",
    "claim",
    "source",
    "status",
    "waiver_ref",
    "sort_order",
    "created_by",
    "created_at",
    "updated_at",
  ],
  pr_criteria_evidence: [
    "id",
    "criterion_id",
    "kind",
    "test_case_id",
    "hil_measurement_id",
    "test_artifact_id",
    "revision_id",
    "hunk_path",
    "hunk_line_start",
    "hunk_line_end",
    "display_text",
    "created_at",
  ],
  pr_merge_plans: [
    "id",
    "pr_id",
    "strategy",
    "delete_branch",
    "commit_message",
    "close_ticket",
    "comment_evidence",
    "back_annotate_epic",
    "epic_id",
    "armed",
    "armed_by",
    "armed_at",
    "armed_against_revision_id",
    "disarm_reason",
    "merged_result",
    "updated_by",
    "created_at",
    "updated_at",
  ],
  pr_thread_entries: [
    "id",
    "pr_id",
    "revision_id",
    "author_kind",
    "author_id",
    "author_name",
    "tag",
    "body",
    "blocking",
    "resolved",
    "resolution_body",
    "simulated",
    "created_at",
  ],
  pr_approvals: [
    "id",
    "pr_id",
    "state",
    "requested_revision_id",
    "requested_by",
    "requested_at",
    "host_reviewer",
    "host_request",
    "host_detail",
    "decided_revision_id",
    "decided_by",
    "decided_at",
    "note",
    "created_at",
    "updated_at",
  ],
  pr_loop_returns: [
    "id",
    "pr_id",
    "revision_id",
    "control_id",
    "gate_keys",
    "expected_stage_key",
    "expected_attempt",
    "requested_by",
    "created_at",
  ],
  guardrail_evaluations: [
    "id",
    "run_id",
    "check",
    "verdict",
    "evidence",
    "ruleset_version",
    "policy_ref",
    "evaluated_at",
    "change_set_seq",
    "mode",
  ],
  guardrail_modes: ["organization_id", "check", "mode", "updated_by", "created_at", "updated_at"],
  run_controls: [
    "id",
    "run_id",
    "kind",
    "payload",
    "state",
    "requested_by",
    "requested_at",
    "delivered_at",
    "acked_at",
    "expires_at",
    "ack_detail",
    "idempotency_key",
    "remember",
    "retry_stage",
  ],
  run_ingest_receipts: [
    "id",
    "organization_id",
    "run_id",
    "operation",
    "idempotency_key",
    "request_digest",
    "response",
    "created_at",
  ],
  queue_items: [
    "id",
    "organization_id",
    "github_repo_id",
    "issue_number",
    "issue_title",
    "effort",
    "workflow_tag",
    "position",
    "est_minutes",
    "enqueued_at",
    "created_at",
    "updated_at",
    "workflow_version",
    "workflow_pin_reason",
    "playbook_id",
    "claimed_at",
    "claim_expires_at",
    "claimed_by",
    "claim_token",
    "claim_key",
    "confirmed_at",
    "confirmed_by",
    "subject_type",
    "pull_request_id",
  ],
  token_usage: [
    "id",
    "organization_id",
    "run_id",
    "provider",
    "model",
    "tokens_in",
    "tokens_out",
    "cost_cents",
    "occurred_at",
    "task_kind",
    "latency_ms",
    "connection_id",
    "alias",
    "hop",
    "stage",
    "attempt",
    "is_vote",
    "cache_read_tokens",
    "cache_write_tokens",
    "subject_kind",
    "subject_id",
    "resolution_snapshot_id",
    "harness_credential_id",
    "created_at",
    "origin",
  ],
  workspace_settings: [
    "organization_id",
    "auto_merge_on_checks",
    "updated_by",
    "created_at",
    "updated_at",
    "runner_bearer_fallback",
    "guardrail_exception_max_ttl_minutes",
    "action_token_ttl_minutes",
    "research_start_role",
    "dry_run_cap_cents",
    "live_run_ceiling",
  ],
  tenant_keys: [
    "organization_id",
    "version",
    "sealed_dek",
    "wrapper",
    "status",
    "rotated_at",
    "created_at",
    "updated_at",
  ],
  model_prices: [
    "id",
    "organization_id",
    "match_provider_kind",
    "match_model",
    "billing_mode",
    "input_cents_per_1m",
    "output_cents_per_1m",
    "source",
    "catalog_version",
    "meta",
    "effective_at",
    "created_at",
    "updated_at",
  ],
  provider_connections: [
    "id",
    "organization_id",
    "kind",
    "display_name",
    "base_url",
    "credentials_encrypted",
    "status",
    "last_checked_at",
    "health",
    "monthly_cap_cents",
    "added_by",
    "last_used_at",
    "capability_note",
    "enabled",
    "created_at",
    "updated_at",
  ],
  model_aliases: [
    "id",
    "organization_id",
    "alias",
    "provider_connection_id",
    "model_id",
    "enabled",
    "params",
    "restrictions",
    "notes",
    "updated_by",
    "created_at",
    "updated_at",
  ],
  provider_models: [
    "id",
    "provider_connection_id",
    "model_id",
    "display",
    "size_bytes",
    "meta",
    "discovered_at",
  ],
  task_kinds: [
    "id",
    "organization_id",
    "name",
    "description",
    "sort_order",
    "created_at",
    "updated_at",
  ],
  routes: [
    "id",
    "organization_id",
    "task_kind_id",
    "tag",
    "allow_local_fallback",
    "floor_hop_index",
    "max_cost_cents_per_run",
    "updated_by",
    "created_at",
    "updated_at",
  ],
  route_hops: [
    "id",
    "organization_id",
    "route_id",
    "position",
    "model_alias_id",
    "note",
    "created_at",
    "updated_at",
  ],
  escalation_rules: [
    "id",
    "organization_id",
    "enabled",
    "sort_order",
    "when",
    "then",
    "display",
    "created_at",
    "updated_at",
  ],
  route_revisions: ["id", "organization_id", "actor", "diff", "created_at"],
  alias_revisions: [
    "id",
    "organization_id",
    "alias_id",
    "alias",
    "actor",
    "action",
    "diff",
    "created_at",
  ],
  harness_credentials: [
    "id",
    "organization_id",
    "run_id",
    "stage",
    "alias",
    "attempt",
    "token_hash",
    "created_at",
    "expires_at",
    "revoked_at",
    "reconciliation",
    "reconciled_at",
  ],
  resolution_snapshots: [
    "id",
    "organization_id",
    "run_id",
    "shape_version",
    "task_kind",
    "route_tag",
    "outcome",
    "duration_ms",
    "chain",
    "rules",
    "resolved_at",
  ],
  audit_events: [
    "id",
    "organization_id",
    "actor_id",
    "action",
    "subject_type",
    "subject_id",
    "ip",
    "detail",
    "occurred_at",
    "actor_service",
    "actor_kind",
    "plane",
  ],
  workflows: [
    "id",
    "organization_id",
    "slug",
    "name",
    "status",
    "current_version",
    "created_at",
    "updated_at",
    "template_slug",
    "template_version",
    "draft_rev",
    "provenance_summary",
  ],
  workflow_versions: [
    "id",
    "workflow_id",
    "version",
    "definition",
    "published_at",
    "published_by",
    "change_note",
    "edited_in",
    "created_at",
    "updated_at",
  ],
  copilot_sessions: [
    "id",
    "organization_id",
    "workflow_id",
    "status",
    "model_provenance",
    "draft_name",
    "created_by",
    "created_at",
    "closed_at",
    "last_seq",
  ],
  copilot_messages: [
    "id",
    "organization_id",
    "session_id",
    "seq",
    "role",
    "body",
    "choices",
    "tool_trace",
    "tokens_in",
    "tokens_out",
    "cost_cents",
    "status",
    "created_at",
  ],
  draft_operations: [
    "id",
    "organization_id",
    "workflow_id",
    "base_version",
    "draft_rev",
    "batch_id",
    "seq",
    "op",
    "actor",
    "actor_user_id",
    "session_id",
    "suggestion_id",
    "applied_at",
  ],
  chat_connections: [
    "id",
    "organization_id",
    "platform",
    "workspace_id",
    "workspace_name",
    "bot_token_sealed",
    "bot_user_id",
    "install_meta",
    "status",
    "status_detail",
    "installed_by",
    "installed_at",
    "last_verified_at",
    "created_at",
    "updated_at",
  ],
  chat_connections_public: [
    "id",
    "organization_id",
    "platform",
    "workspace_id",
    "workspace_name",
    "bot_user_id",
    "install_meta",
    "status",
    "status_detail",
    "installed_by",
    "installed_at",
    "last_verified_at",
    "created_at",
    "updated_at",
  ],
  chat_channels: [
    "id",
    "organization_id",
    "connection_id",
    "platform",
    "channel_id",
    "channel_name",
    "is_private",
    "joined",
    "joined_at",
    "member_count",
    "purpose_tag",
    "archived",
    "created_at",
    "updated_at",
  ],
  chat_identity_links: [
    "id",
    "organization_id",
    "connection_id",
    "platform_user_id",
    "member_id",
    "user_id",
    "state",
    "verified_via",
    "display_name_cache",
    "link_token_hash",
    "expires_at",
    "linked_at",
    "revoked_at",
    "revoked_by",
    "created_at",
    "updated_at",
  ],
  chat_messages: [
    "id",
    "organization_id",
    "channel_id",
    "platform_ts",
    "platform_message_id",
    "kind",
    "card_kind",
    "decision_item_id",
    "refs",
    "facts",
    "state",
    "outcome",
    "resolved_by",
    "resolved_at",
    "payload_digest",
    "thread_ts",
    "escalated_at",
    "posted_at",
    "edited_at",
    "dedupe_bucket",
  ],
  chat_commands: [
    "id",
    "organization_id",
    "connection_id",
    "channel_id",
    "invoker_link_id",
    "platform_user_id",
    "surface",
    "command",
    "args",
    "raw_text",
    "outcome",
    "result_ref",
    "error_detail",
    "audit_event_id",
    "invoked_at",
    "completed_at",
    "invoker_user_id",
    "settled_reply",
    "reply",
  ],
  chat_outbox: [
    "id",
    "organization_id",
    "connection_id",
    "channel_id",
    "dm_platform_user_id",
    "operation",
    "message_kind",
    "card_kind",
    "decision_item_id",
    "subject",
    "route_kind",
    "dedupe_key",
    "status",
    "attempts",
    "next_attempt_at",
    "last_error",
    "message_id",
    "created_at",
    "updated_at",
    "settled_at",
  ],
  on_call_assignments: [
    "id",
    "organization_id",
    "member_id",
    "scope",
    "active",
    "assigned_by",
    "assigned_at",
    "created_at",
    "updated_at",
  ],
  decision_escalation_timers: [
    "id",
    "organization_id",
    "decision_item_id",
    "kind_id",
    "escalation_window",
    "started_at",
    "due_at",
    "fired_at",
    "cancelled_at",
    "cancel_reason",
    "created_at",
    "updated_at",
  ],
  decision_escalation_overrides: [
    "organization_id",
    "kind_id",
    "escalation_window",
    "updated_by",
    "created_at",
    "updated_at",
  ],
  workflow_draft_node_provenance: [
    "workflow_id",
    "organization_id",
    "node_id",
    "provenance",
    "added_rev",
  ],
  dry_runs: [
    "id",
    "organization_id",
    "workflow_id",
    "base_version",
    "draft_rev",
    "session_id",
    "ticket_id",
    "pinned_sha",
    "mode",
    "status",
    "duration_ms",
    "cost_cents",
    "tokens",
    "guard_audit",
    "guards_clean",
    "precheck_findings",
    "failure_reason",
    "started_at",
    "finished_at",
  ],
  dry_run_stages: [
    "id",
    "organization_id",
    "dry_run_id",
    "seq",
    "stage_key",
    "display_name",
    "verdict",
    "how",
    "note",
    "metrics",
    "skip_reason",
    "started_at",
    "finished_at",
    "skip_kind",
    "skip_input",
  ],
  dry_run_suggestions: [
    "id",
    "organization_id",
    "dry_run_id",
    "source",
    "rule_id",
    "rule_version",
    "title",
    "body",
    "evidence",
    "proposed_ops",
    "confidence",
    "confidence_basis",
    "status",
    "applied_op_batch_id",
    "resolved_by",
    "resolved_at",
    "created_at",
  ],
  review_replay_pairs: [
    "id",
    "organization_id",
    "workflow_id",
    "replay_set",
    "sample_ref",
    "reviewer_stages",
    "agreed",
    "disagreement_class",
    "replayed_at",
  ],
  dry_run_artifacts: [
    "id",
    "organization_id",
    "dry_run_id",
    "kind",
    "content",
    "truncated",
    "original_bytes",
    "path_summary",
    "created_at",
  ],
  ticket_sources: [
    "id",
    "organization_id",
    "kind",
    "display_name",
    "config",
    "credentials_encrypted",
    "status",
    "sync_cursor",
    "synced_at",
    "created_at",
    "updated_at",
    "status_reason",
  ],
  tickets: [
    "id",
    "organization_id",
    "source_id",
    "external_id",
    "external_key",
    "external_url",
    "title",
    "body",
    "state",
    "labels",
    "author",
    "source_created_at",
    "source_updated_at",
    "synced_at",
    "sizing_status",
    "meta",
    "created_at",
    "updated_at",
  ],
  draft_batches: [
    "id",
    "organization_id",
    "source_prompt",
    "outline",
    "planner",
    "target_source_id",
    "target_milestone",
    "auto_size",
    "queue_small",
    "status",
    "created_by",
    "created_at",
    "updated_at",
    "epic_id",
  ],
  ticket_drafts: [
    "id",
    "batch_id",
    "local_key",
    "title",
    "body",
    "selected",
    "suggested_workflow",
    "push_state",
    "pushed_ticket_id",
    "push_error",
    "created_at",
    "updated_at",
    "provenance",
    "research_provenance",
    "milestone_name",
    "milestone_due",
    "labels",
  ],
  ticket_dependencies: [
    "id",
    "organization_id",
    "blocker_draft_id",
    "blocker_ticket_id",
    "blocked_draft_id",
    "blocked_ticket_id",
    "origin",
    "created_at",
    "updated_at",
  ],
  planning_epics: [
    "id",
    "organization_id",
    "name",
    "tint",
    "start_month",
    "end_month",
    "status",
    "sort_order",
    "roadmap_name",
    "roadmap_window",
    "created_at",
    "updated_at",
  ],
  epic_tickets: ["id", "epic_id", "ticket_id", "created_at"],
  epic_mirrors: ["id", "epic_id", "source_id", "kind", "external_ref", "created_at", "updated_at"],
  planning_epic_notes: ["id", "epic_id", "pr_id", "kind", "body", "created_at"],
  reestimation_runs: ["id", "night", "started_at", "finished_at", "status", "batch_limit"],
  reestimation_run_counts: ["run_id", "organization_id", "found", "queued", "in_flight"],
  runner_pools: [
    "id",
    "organization_id",
    "name",
    "description",
    "executor",
    "image",
    "env_allowlist",
    "max_concurrency",
    "enabled",
    "autoscale_pref",
    "tags",
    "default_command",
    "created_at",
    "updated_at",
    "artifact_globs",
    "is_default",
  ],
  runners: [
    "id",
    "organization_id",
    "pool_id",
    "name",
    "arch",
    "status",
    "desired_state",
    "last_seen_at",
    "agent_version",
    "capabilities",
    "security_mode",
    "cert_serial",
    "enrolled_at",
    "enrolled_by",
    "uptime_seconds",
    "telemetry",
    "created_at",
    "updated_at",
    "bearer_sealed",
    "hostname",
    "health_note",
    "health_noted_at",
    "health_noted_by",
    "last_refusal_code",
    "last_refusal_detail",
    "last_refusal_at",
  ],
  enrollment_tokens: [
    "id",
    "organization_id",
    "pool_id",
    "token_sealed",
    "expires_at",
    "max_uses",
    "uses",
    "revoked",
    "revoked_at",
    "created_by",
    "created_at",
  ],
  farm_authorities: [
    "organization_id",
    "certificate_pem",
    "key_sealed",
    "serial",
    "fingerprint",
    "not_before",
    "not_after",
    "created_at",
  ],
  runner_certificates: [
    "id",
    "organization_id",
    "runner_id",
    "serial",
    "fingerprint",
    "issued_for",
    "not_before",
    "not_after",
    "issued_at",
    "revoked",
    "revoked_at",
    "revoked_by",
    "revocation_reason",
    "superseded_at",
  ],
  build_jobs: [
    "id",
    "organization_id",
    "number",
    "pool_id",
    "runner_id",
    "run_id",
    "github_repo_id",
    "git_ref",
    "commit_sha",
    "label",
    "title",
    "executor",
    "image",
    "command",
    "env",
    "status",
    "queued_at",
    "offered_at",
    "started_at",
    "finished_at",
    "exit_code",
    "ccache_stats",
    "retry_of",
    "log_bytes",
    "log_dropped_bytes",
    "log_cap_bytes",
    "log_truncated_at",
    "log_agent_dropped_bytes",
    "log_missing_chunks",
    "log_swept_at",
    "created_at",
    "updated_at",
    "artifact_globs",
    "test_selection",
    "log_lines",
    "origin",
    "stage_key",
    "stage_attempt",
  ],
  build_log_chunks: [
    "id",
    "job_id",
    "seq",
    "byte_start",
    "content",
    "truncation_meta",
    "received_at",
    "retain_until",
    "elided_bytes",
    "missing_chunks",
  ],
  runner_terminal_frames: [
    "organization_id",
    "runner_id",
    "frame_id",
    "frame_type",
    "job_id",
    "applied",
    "received_at",
  ],
  test_runs: [
    "id",
    "organization_id",
    "run_id",
    "build_job_id",
    "attempt_seq",
    "commit_sha",
    "total",
    "passed",
    "failed",
    "flaky",
    "skipped",
    "wall_ms",
    "sim_ms",
    "physical_ms",
    "status",
    "started_at",
    "parse_warnings",
    "created_at",
    "updated_at",
    "origin",
  ],
  test_suites: [
    "id",
    "organization_id",
    "test_run_id",
    "name",
    "platform",
    "kind",
    "total",
    "passed",
    "failed",
    "flaky",
    "skipped",
    "meta",
    "created_at",
    "results_format",
  ],
  test_cases: [
    "id",
    "organization_id",
    "test_suite_id",
    "case_key",
    "name",
    "classname",
    "status",
    "retries",
    "retry_outcomes",
    "duration_ms",
    "failure",
    "meta",
    "created_at",
  ],
  hil_measurements: [
    "id",
    "organization_id",
    "test_case_id",
    "procedure",
    "trials",
    "metric",
    "value",
    "unit",
    "limit_value",
    "limit_kind",
    "verdict",
    "context",
    "created_at",
  ],
  test_artifacts: [
    "id",
    "organization_id",
    "test_run_id",
    "name",
    "kind",
    "size_bytes",
    "storage_ref",
    "checksum",
    "retained_until",
    "expired_at",
    "truncated",
    "truncation_note",
    "created_at",
    "lines_covered",
    "lines_total",
  ],
  build_job_artifact_uploads: [
    "build_job_id",
    "organization_id",
    "token_hash",
    "minted_at",
    "expires_at",
    "closed_at",
    "test_run_id",
    "manifest",
    "warnings",
    "stored_bytes",
  ],
  build_job_source_credentials: [
    "build_job_id",
    "organization_id",
    "token_hash",
    "minted_at",
    "expires_at",
    "redeemed_at",
  ],
  failure_classifications: [
    "id",
    "organization_id",
    "test_case_id",
    "class",
    "note",
    "actor",
    "rule_id",
    "confidence",
    "routed",
    "created_by",
    "created_at",
    "superseded_by",
    "subtype",
  ],
  run_pr_intents: [
    "run_id",
    "organization_id",
    "block_until_green",
    "auto_rerun_physical",
    "updated_by",
    "created_at",
    "updated_at",
  ],
  pr_waivers: [
    "id",
    "organization_id",
    "run_id",
    "author",
    "reason",
    "case_keys",
    "annotation_state",
    "created_at",
    "annotation_comment_id",
    "annotation_url",
    "annotated_at",
  ],
  test_case_history: [
    "id",
    "organization_id",
    "test_case_id",
    "github_repo_id",
    "case_key",
    "test_run_id",
    "status",
    "retries",
    "pass_on_retry",
    "observed_at",
    "created_at",
  ],
  flake_score_formulas: [
    "version",
    "window_size",
    "decay",
    "watch_at",
    "clear_below",
    "min_observations",
    "description",
    "created_at",
  ],
  flake_scores: [
    "id",
    "organization_id",
    "github_repo_id",
    "case_key",
    "score",
    "window_runs",
    "formula_version",
    "state",
    "last_scored_at",
    "state_changed_at",
    "created_at",
    "updated_at",
  ],
  flake_scorer_runs: [
    "id",
    "organization_id",
    "formula_version",
    "status",
    "started_at",
    "finished_at",
    "duration_ms",
    "cases_scored",
    "state_changes",
    "error",
  ],
  protected_path_policies: [
    "id",
    "organization_id",
    "repo_ref",
    "path_glob",
    "source",
    "created_at",
    "updated_at",
  ],
  onboarding_state: [
    "id",
    "organization_id",
    "repo_ref",
    "selected_template",
    "picked_ticket_id",
    "dismissed",
    "completed_at",
    "created_at",
    "updated_at",
    "bypassed_at",
    "protected_paths_edited_at",
  ],
  repo_detection_scans: [
    "id",
    "organization_id",
    "repo_ref",
    "scan_seq",
    "scanned_at",
    "duration_ms",
    "pack_versions",
    "probe_budget_used",
  ],
  repo_detections: [
    "id",
    "organization_id",
    "repo_ref",
    "scan_seq",
    "row_key",
    "verdict",
    "value",
    "evidence",
    "label",
    "created_at",
    "updated_at",
  ],
  skills: [
    "id",
    "organization_id",
    "slug",
    "name",
    "description",
    "scope",
    "repo_ref",
    "workflow_id",
    "enabled",
    "required",
    "draft",
    "origin",
    "current_version",
    "created_at",
    "updated_at",
  ],
  skill_versions: [
    "id",
    "skill_id",
    "version",
    "body",
    "frontmatter",
    "published_at",
    "published_by",
    "change_note",
    "created_at",
    "updated_at",
  ],
  context_injections: [
    "id",
    "organization_id",
    "consumer",
    "estimate_id",
    "run_stage_id",
    "run_id",
    "skill_version_ids",
    "fact_ids",
    "manifest_hash",
    "injected_at",
  ],
  facts: [
    "id",
    "organization_id",
    "repo_ref",
    "text",
    "status",
    "proposer",
    "provenance",
    "confirmed_by",
    "confirmed_at",
    "expired_reason",
    "previous_use_count",
    "relearned_from_fact_id",
    "status_changed_by",
    "status_reason",
    "created_at",
    "updated_at",
  ],
  fact_anchors: ["id", "fact_id", "kind", "value", "last_checked_at", "created_at"],
  fact_transitions: ["id", "fact_id", "from_status", "to_status", "actor_id", "reason", "at"],
  fact_suppressions: [
    "id",
    "organization_id",
    "repo_ref",
    "proposer",
    "proposer_version",
    "text",
    "normalized_text",
    "matched_fact_id",
    "provenance",
    "source_key",
    "created_at",
  ],
  playbooks: [
    "id",
    "organization_id",
    "name",
    "description",
    "workflow_id",
    "workflow_version",
    "skill_overrides",
    "context_preset",
    "source_run_id",
    "issue_filter",
    "created_at",
    "updated_at",
  ],
  env_recipes: [
    "id",
    "organization_id",
    "repo_ref",
    "version",
    "commands",
    "source",
    "updated_by",
    "updated_at",
  ],
  org_policies: [
    "organization_id",
    "dry_run",
    "updated_by",
    "created_at",
    "updated_at",
    "current_version",
  ],
  estimate_outcomes: [
    "id",
    "organization_id",
    "pr_id",
    "ticket_id",
    "estimate_id",
    "queued_at",
    "predicted_effort",
    "predicted_cycle_min",
    "predicted_cycle_max",
    "actual_duration_ms",
    "within_band",
    "deviation_ms",
    "merged_at",
    "computed_at",
  ],
  research_tools: ["slug", "display_name", "created_at"],
  investigation_kinds: [
    "id",
    "organization_id",
    "slug",
    "display_name",
    "tint_key",
    "playbook",
    "created_at",
    "updated_at",
  ],
  investigations: [
    "id",
    "organization_id",
    "seq",
    "display_id",
    "kind_id",
    "question",
    "depth",
    "tools_enabled",
    "status",
    "estimate",
    "estimate_calibration_version",
    "actuals",
    "provenance",
    "origin",
    "engine_task_ref",
    "created_by",
    "created_at",
    "updated_at",
  ],
  investigation_estimate_outcomes: [
    "investigation_id",
    "organization_id",
    "calibration_version",
    "depth",
    "tools_enabled",
    "alias",
    "estimated_sources_min",
    "estimated_sources_max",
    "estimated_cost_cents_min",
    "estimated_cost_cents_max",
    "actual_sources",
    "actual_spend_cents",
    "sources_within_estimate",
    "cost_within_estimate",
    "recorded_at",
  ],
  source_records: [
    "id",
    "investigation_id",
    "tool_slug",
    "kind",
    "title",
    "locator",
    "retrieved_at",
    "content_hash",
    "excerpt",
    "meta",
    "cite_no",
    "cite_key",
    "snapshot_id",
    "created_at",
  ],
  source_skips: [
    "id",
    "investigation_id",
    "tool_slug",
    "locator",
    "reason",
    "note",
    "meta",
    "skipped_at",
  ],
  competitors: ["id", "organization_id", "name", "meta", "created_at"],
  competitor_watches: [
    "id",
    "competitor_id",
    "source_kind",
    "url",
    "selector",
    "cadence",
    "last_snapshot_at",
    "enabled",
    "render_required",
    "next_check_at",
    "last_checked_at",
    "last_success_at",
    "last_outcome",
    "last_note",
    "created_at",
  ],
  competitor_snapshots: [
    "id",
    "watch_id",
    "previous_id",
    "content_hash",
    "content_ref",
    "diff",
    "taken_at",
    "created_at",
  ],
  competitor_snapshot_contents: ["snapshot_id", "content", "created_at"],
  capability_matrices: ["id", "investigation_id", "title", "us_label", "rivals", "created_at"],
  matrix_rows: [
    "id",
    "matrix_id",
    "capability",
    "sort_order",
    "gap_severity",
    "severity_derivation",
    "created_at",
  ],
  matrix_cells: [
    "id",
    "investigation_id",
    "matrix_id",
    "row_id",
    "competitor_id",
    "status",
    "note",
    "created_at",
  ],
  matrix_cell_sources: ["investigation_id", "cell_id", "source_id"],
  code_bisects: [
    "id",
    "organization_id",
    "investigation_id",
    "github_repo_id",
    "repository",
    "pool",
    "test_ref",
    "command",
    "good_ref",
    "bad_ref",
    "good_sha",
    "bad_sha",
    "build_ref",
    "commits",
    "lo",
    "hi",
    "max_steps",
    "status",
    "culprit_sha",
    "note",
    "created_by",
    "created_at",
    "updated_at",
    "finished_at",
  ],
  briefs: ["id", "investigation_id", "version", "body", "deliverables", "created_at"],
  brief_claims: [
    "id",
    "investigation_id",
    "brief_id",
    "span_ref",
    "claim_type",
    "text",
    "demoted",
    "created_at",
  ],
  brief_claim_sources: ["investigation_id", "claim_id", "source_id"],
  investigation_loops: [
    "investigation_id",
    "loop_version",
    "attempt",
    "checkpoint",
    "checkpoint_seq",
    "checkpointed_at",
    "duration_ms",
    "cancel_requested_at",
    "cancel_requested_by",
    "failure_reason",
    "failure_detail",
    "started_at",
    "updated_at",
  ],
  investigation_usage: [
    "investigation_id",
    "seq",
    "stage",
    "alias",
    "hop",
    "connection",
    "model",
    "input_tokens",
    "output_tokens",
    "cost_cents",
    "recorded_at",
  ],
  investigation_deliverable_inputs: [
    "investigation_id",
    "brief_id",
    "deliverable",
    "payload",
    "created_at",
  ],
  code_bisect_steps: [
    "bisect_id",
    "step",
    "candidate",
    "commit_sha",
    "build_job_id",
    "organization_id",
    "verdict",
    "created_at",
    "decided_at",
  ],
  document_imports: [
    "id",
    "organization_id",
    "collection",
    "name",
    "title",
    "description",
    "format",
    "content_hash",
    "imported_by",
    "created_at",
  ],
  document_import_items: [
    "id",
    "import_id",
    "organization_id",
    "position",
    "item_key",
    "title",
    "body",
    "labels",
    "occurred_at",
    "meta",
    "created_at",
  ],
  history_index_entries: [
    "organization_id",
    "kind",
    "entry_id",
    "set_key",
    "locator",
    "ref",
    "title",
    "body",
    "state",
    "labels",
    "author",
    "repo",
    "url",
    "occurred_at",
    "changed_at",
    "meta",
    "document",
  ],
  metric_definitions: [
    "metric_id",
    "family",
    "title",
    "formula_text",
    "source_planes",
    "caveats",
    "unit",
    "is_rate",
    "version",
    "proxy",
    "created_at",
    "updated_at",
    "aggregation",
    "dimension_kind",
    "origin_rule",
  ],
  metric_daily: [
    "id",
    "organization_id",
    "repo_ref",
    "metric_id",
    "is_rate",
    "day",
    "value",
    "numerator",
    "denominator",
    "meta",
    "computed_at",
    "dimension",
    "origin",
    "population",
  ],
  metric_rollup_state: [
    "organization_id",
    "family",
    "last_filled_day",
    "backfill_cursor",
    "backfill_until",
    "last_run_status",
    "last_run_at",
    "last_error",
    "updated_at",
  ],
  intervention_cause_rules: [
    "rule_id",
    "version",
    "priority",
    "source",
    "signal",
    "cause",
    "description",
    "created_at",
    "updated_at",
  ],
  intervention_events: [
    "id",
    "organization_id",
    "run_id",
    "source",
    "source_ref",
    "detected_at",
    "signals",
    "cause",
    "cause_origin",
    "rule_id",
    "rule_version",
    "created_at",
    "updated_at",
  ],
  intervention_overrides: [
    "id",
    "organization_id",
    "event_id",
    "actor_id",
    "from_cause",
    "to_cause",
    "reason",
    "created_at",
  ],
  insights_digest_subscriptions: ["id", "organization_id", "user_id", "created_at"],
  insights_digest_schedules: [
    "organization_id",
    "weekly_day",
    "weekly_time",
    "updated_by",
    "created_at",
    "updated_at",
  ],
  insights_digest_runs: [
    "id",
    "organization_id",
    "slot_at",
    "window_from",
    "window_to",
    "content_version",
    "content",
    "started_at",
    "completed_at",
  ],
  insights_digest_sends: [
    "id",
    "organization_id",
    "run_id",
    "user_id",
    "recipient",
    "attempt",
    "status",
    "message_id",
    "unsubscribe_token_hash",
    "error",
    "claimed_at",
    "settled_at",
  ],
  analysis_schedules: [
    "id",
    "organization_id",
    "repo_ref",
    "enabled",
    "weekly_enabled",
    "weekly_day",
    "weekly_time",
    "every_n_builds",
    "build_counter",
    "max_builds",
    "max_log_lines",
    "compute_ceiling_seconds",
    "updated_by",
    "created_at",
    "updated_at",
  ],
  analysis_runs: [
    "id",
    "organization_id",
    "repo_ref",
    "trigger",
    "schedule_id",
    "status",
    "corpus_manifest",
    "analyzer_set",
    "started_at",
    "finished_at",
    "compute_seconds",
    "llm_cost_cents",
    "confidence_note",
    "failure_reason",
    "created_at",
    "phase",
    "progress",
    "origin",
  ],
  analysis_findings: [
    "id",
    "run_id",
    "organization_id",
    "repo_ref",
    "analyzer",
    "analyzer_version",
    "finding_type",
    "subject_key",
    "identity_key",
    "data",
    "evidence_refs",
    "confidence",
    "confidence_basis",
    "created_at",
  ],
  workspace_lifecycle: ["organization_id", "state", "changed_by", "changed_at", "purge_after"],
  webhook_outbox: [
    "id",
    "organization_id",
    "event_type",
    "payload",
    "occurred_at",
    "dispatched_at",
  ],
  workspace_tombstones: [
    "organization_id",
    "name",
    "slug",
    "requested_by",
    "requested_at",
    "started_at",
    "purged_at",
    "dek_versions_destroyed",
    "artifacts_deleted",
    "rows_remaining",
  ],
  session: [
    "id",
    "expiresAt",
    "token",
    "createdAt",
    "updatedAt",
    "ipAddress",
    "userAgent",
    "userId",
    "activeOrganizationId",
  ],
  invitation: [
    "id",
    "organizationId",
    "email",
    "role",
    "status",
    "expiresAt",
    "createdAt",
    "inviterId",
  ],
  app_preapproved_emails: ["email", "added_by", "created_at", "note"],
  app_account_events: [
    "id",
    "at",
    "actor_email",
    "action",
    "subject_user_id",
    "subject_email",
    "detail",
  ],
  member_capabilities: [
    "member_id",
    "organization_id",
    "can_approve_loops",
    "updated_by",
    "updated_at",
  ],
  service_accounts: [
    "id",
    "organization_id",
    "name",
    "scopes",
    "created_by",
    "created_at",
    "disabled_at",
  ],
  service_tokens: [
    "id",
    "organization_id",
    "service_account_id",
    "token_hash",
    "hint_sealed",
    "created_by",
    "created_at",
    "last_used_at",
    "revoked_at",
  ],
  decision_kinds: [
    "kind_id",
    "version",
    "severity_default",
    "question_template",
    "why_template",
    "payload_schema",
    "actions",
    "resolution_semantics",
    "ref_shape",
    "escalation_window",
    "merge_class",
    "created_at",
  ],
  decision_items: [
    "id",
    "organization_id",
    "kind_id",
    "kind_version",
    "payload",
    "severity",
    "status",
    "refs",
    "emitted_by",
    "source_ref",
    "idempotency_key",
    "created_at",
    "updated_at",
    "snoozed_until",
    "snoozed_by",
    "snooze_reason",
    "short_seq",
    "escalated_at",
  ],
  decision_resolutions: [
    "item_id",
    "organization_id",
    "action_id",
    "resolver",
    "resolved_by_user",
    "resolved_by_policy",
    "channel",
    "note",
    "outcome",
    "resolved_at",
    "answer_latency",
    "loop_wait",
    "created_at",
  ],
  retention_policies: ["organization_id", "data_class", "days", "updated_by", "updated_at"],
  notification_routes: [
    "organization_id",
    "kind",
    "channel",
    "config",
    "enabled",
    "updated_by",
    "updated_at",
    "chat_channel_id",
    "dm_on_call",
  ],
  notification_route_sends: [
    "id",
    "organization_id",
    "kind",
    "slot_at",
    "recipient",
    "attempt",
    "message_id",
    "status",
    "error",
    "claimed_at",
    "settled_at",
  ],
  webhook_endpoints: [
    "id",
    "organization_id",
    "name",
    "url",
    "hmac_key_sealed",
    "event_families",
    "siem",
    "active",
    "created_by",
    "created_at",
    "updated_at",
    "description",
    "registry_version",
  ],
  webhook_deliveries: [
    "id",
    "organization_id",
    "endpoint_id",
    "event_type",
    "event_id",
    "attempt",
    "status",
    "response_code",
    "latency_ms",
    "response_excerpt",
    "attempted_at",
    "delivery_key",
    "next_attempt_at",
    "error",
  ],
  guardrail_exceptions: [
    "id",
    "organization_id",
    "run_id",
    "path_glob",
    "granted_by",
    "granted_via",
    "expires_at",
    "used_at",
    "used_by_evaluation",
    "revoked_at",
    "revoked_by",
    "created_at",
  ],
  decision_action_attempts: [
    "id",
    "organization_id",
    "item_id",
    "action_id",
    "actor_id",
    "channel",
    "idempotency_key",
    "status",
    "outcome",
    "error_code",
    "error_message",
    "error_status",
    "started_at",
    "finished_at",
  ],
  org_policies_effective: ["organization_id", "dry_run", "is_explicit", "updated_at", "updated_by"],
  notification_routes_effective: [
    "organization_id",
    "kind",
    "channel",
    "config",
    "enabled",
    "locked_reason",
    "locked",
    "delivering",
    "updated_by",
    "updated_at",
  ],
  env_recipes_current: [
    "id",
    "organization_id",
    "repo_ref",
    "version",
    "commands",
    "source",
    "updated_by",
    "updated_at",
  ],
  planning_epic_progress: [
    "epic_id",
    "organization_id",
    "name",
    "tint",
    "start_month",
    "end_month",
    "status",
    "sort_order",
    "roadmap_name",
    "roadmap_window",
    "ticket_count",
    "done_count",
  ],
  ticket_sources_public: [
    "id",
    "organization_id",
    "kind",
    "display_name",
    "config",
    "status",
    "sync_cursor",
    "synced_at",
    "created_at",
    "updated_at",
    "status_reason",
  ],
  token_usage_daily: [
    "organization_id",
    "day",
    "provider",
    "events",
    "unpriced_events",
    "tokens_in",
    "tokens_out",
    "tokens_total",
    "cost_cents",
    "origin",
  ],
  workspace_settings_effective: [
    "organization_id",
    "auto_merge_on_checks",
    "is_explicit",
    "updated_at",
    "updated_by",
    "runner_bearer_fallback",
    "guardrail_exception_max_ttl_minutes",
    "action_token_ttl_minutes",
    "research_start_role",
    "dry_run_cap_cents",
    "live_run_ceiling",
  ],
  alias_references: [
    "organization_id",
    "alias_id",
    "alias",
    "kind",
    "ref_id",
    "ref_label",
    "blocking",
  ],
  run_stage_current: [
    "run_id",
    "run_stage_id",
    "stage_key",
    "stage_label",
    "position",
    "attempt",
    "max_attempts",
    "token_budget",
    "status",
    "note",
    "started_at",
    "finished_at",
    "stage_index",
    "stage_total",
  ],
  runs_with_stage: [
    "id",
    "organization_id",
    "github_repo_id",
    "issue_number",
    "issue_title",
    "workflow_tag",
    "model",
    "status",
    "stage_label",
    "stage_index",
    "stage_total",
    "started_at",
    "finished_at",
    "pr_number",
    "checks_passed",
    "checks_total",
    "created_at",
    "updated_at",
    "loop_seq",
    "branch_name",
    "workflow_version_pin",
    "simulated",
    "event_seq",
    "event_bytes",
    "event_cap",
    "event_byte_cap",
    "events_elided_at",
    "merge_strategy",
    "reserved_build_job_id",
    "event_hint",
    "change_set_seq",
    "playbook_id",
    "events_swept_at",
    "origin",
    "queue_item_id",
    "exec_epoch",
    "exec_worker",
    "exec_heartbeat_at",
    "exec_base_commit",
    "exec_checkpoint",
    "exec_checkpoint_at",
    "started_by",
    "default_pool_id",
    "subject_type",
    "pull_request_id",
  ],
  run_events_jsonl: ["run_id", "seq", "line"],
  v_run_guardrails_latest: [
    "id",
    "run_id",
    "check",
    "verdict",
    "evidence",
    "ruleset_version",
    "policy_ref",
    "evaluated_at",
    "change_set_seq",
    "mode",
  ],
  guardrail_exceptions_live: [
    "id",
    "organization_id",
    "run_id",
    "path_glob",
    "granted_by",
    "granted_via",
    "expires_at",
    "created_at",
  ],
  test_run_coverage: [
    "test_run_id",
    "organization_id",
    "run_id",
    "attempt_seq",
    "lines_covered",
    "lines_total",
    "percent",
    "previous_attempt_seq",
    "delta",
  ],
  pr_gate_results_latest: [
    "result_id",
    "pr_id",
    "revision_id",
    "definition_id",
    "gate_key",
    "label",
    "required",
    "sort_order",
    "source",
    "verdict",
    "evidence",
    "evidence_ref",
    "evaluated_at",
    "provider_version",
  ],
} as const satisfies { [T in keyof Database]: readonly (keyof Database[T])[] };

/** Every table name, for a caller that wants to iterate them. */
export const TABLE_NAMES = Object.keys(TABLE_COLUMNS) as (keyof Database)[];

/** A row of `ouroboros.pr_gate_definitions`, as a `select` returns it. */
export type PrGateDefinition = Selectable<PrGateDefinitionsTable>;
/** A row of `ouroboros.pr_gate_results`, as a `select` returns it. */
export type PrGateResult = Selectable<PrGateResultsTable>;
/** A row of `ouroboros.pr_criteria`, as a `select` returns it. */
export type PrCriterion = Selectable<PrCriteriaTable>;
/** A row of `ouroboros.pr_criteria_evidence`, as a `select` returns it. */
export type PrCriterionEvidence = Selectable<PrCriteriaEvidenceTable>;
/** The columns an `insert` into `ouroboros.pr_criteria_evidence` may carry. */
export type NewPrCriterionEvidence = Insertable<PrCriteriaEvidenceTable>;
/** A row of `ouroboros.pr_waivers`, as a `select` returns it. */
export type PrWaiver = Selectable<PrWaiversTable>;
/** A merge plan row (V058). */
export type PrMergePlan = Selectable<PrMergePlansTable>;
/** An epic note row (V064). */
export type PlanningEpicNote = Selectable<PlanningEpicNotesTable>;
/** A review-thread entry row (V057). */
export type PrThreadEntry = Selectable<PrThreadEntriesTable>;
/** A human-approval slot row (V065). */
export type PrApproval = Selectable<PrApprovalsTable>;
/** A loop-return row (V065). */
export type PrLoopReturn = Selectable<PrLoopReturnsTable>;

/** A row of `ouroboros.tenant_domains`, as a `select` returns it. */
export type TenantDomain = Selectable<TenantDomainsTable>;
/** The columns an `insert` into `ouroboros.tenant_domains` may carry. */
export type NewTenantDomain = Insertable<TenantDomainsTable>;

/**
 * A row of `ouroboros.organization`, as a `select` returns it.
 *
 * The workspace a request operates in — what `@CurrentTenant()` hands a handler since
 * [#713](https://github.com/NobuData/ouroboros/issues/713). There is deliberately no
 * `NewOrganization`: the table is one of {@link LIBRARY_OWNED_TABLES} and nothing here
 * inserts into it.
 */
export type Organization = Selectable<OrganizationTable>;

/**
 * A row of `ouroboros.member`, as a `select` returns it.
 *
 * `role` is the column's raw text — see {@link MemberTable.role}. Nothing outside
 * `organization.repository.ts` should read it without going through the parse there.
 */
export type Member = Selectable<MemberTable>;

/** A row of `ouroboros.github_orgs`, as a `select` returns it. */
export type GithubOrg = Selectable<GithubOrgsTable>;
/** The columns an `insert` into `ouroboros.github_orgs` may carry. */
export type NewGithubOrg = Insertable<GithubOrgsTable>;

/** A row of `ouroboros.github_repos`, as a `select` returns it. */
export type GithubRepo = Selectable<GithubReposTable>;
/** The columns an `insert` into `ouroboros.github_repos` may carry. */
export type NewGithubRepo = Insertable<GithubReposTable>;

/** A row of `ouroboros.github_credentials`, as a `select` returns it. */
export type GithubCredentials = Selectable<GithubCredentialsTable>;
/** The columns an `insert` into `ouroboros.github_credentials` may carry. */
export type NewGithubCredentials = Insertable<GithubCredentialsTable>;

/** A row of `ouroboros.github_issues`, as a `select` returns it. */
export type GithubIssue = Selectable<GithubIssuesTable>;
/** The columns an `insert` into `ouroboros.github_issues` may carry. */
export type NewGithubIssue = Insertable<GithubIssuesTable>;

/** A row of `ouroboros.issue_estimates`, as a `select` returns it — one version of an estimate. */
export type IssueEstimate = Selectable<IssueEstimatesTable>;
/**
 * The columns an `insert` into `ouroboros.issue_estimates` may carry.
 *
 * There is no `Updateable` counterpart, and it is not merely a convention this service keeps:
 * `issue_estimates_no_update` refuses a revision in the database, for every role. Decision
 * **K4** — re-estimation is the next row, never an edit — and the absence of the type is the
 * compiler's half of the same rule.
 */
export type NewIssueEstimate = Insertable<IssueEstimatesTable>;

/** A row of `ouroboros.user_preferences`, as a `select` returns it. */
export type UserPreferences = Selectable<UserPreferencesTable>;
/** The columns an `insert` into `ouroboros.user_preferences` may carry. */
export type NewUserPreferences = Insertable<UserPreferencesTable>;

/** A row of `ouroboros.runs`, as a `select` returns it. */
export type Run = Selectable<RunsTable>;
/** The columns an `insert` into `ouroboros.runs` may carry. */
export type NewRun = Insertable<RunsTable>;

/** A row of `ouroboros.run_stages`, as a `select` returns it. */
export type RunStage = Selectable<RunStagesTable>;
/** The columns an `insert` into `ouroboros.run_stages` may carry — `note` is not among them. */
export type NewRunStage = Insertable<RunStagesTable>;

/** A run's current stage, as `ouroboros.run_stage_current` derives it. */
export type RunStageCurrent = Selectable<RunStageCurrentView>;

/** A row of `ouroboros.runs_with_stage` — a run with its stage meter resolved. */
export type RunWithStage = Selectable<RunsWithStageView>;

/** A row of `ouroboros.run_events`, as a `select` returns it. */
export type RunEvent = Selectable<RunEventsTable>;
/**
 * The columns an `insert` into `ouroboros.run_events` may carry — none of the four `elided_*`
 * among them, because the cap writes those and refuses an insert that carries any.
 */
export type NewRunEvent = Insertable<RunEventsTable>;

/** One JSONL line of a run's transcript, as `ouroboros.run_events_jsonl` projects it. */
export type RunEventJsonlLine = Selectable<RunEventsJsonlView>;

/** A row of `ouroboros.run_files`, as a `select` returns it. */
export type RunFile = Selectable<RunFilesTable>;
/**
 * The columns an `insert` into `ouroboros.run_files` may carry — the same columns an upsert's
 * `do update` sets, because a report replaces a file's counts rather than adding to them.
 */
export type NewRunFile = Insertable<RunFilesTable>;

/** A row of `ouroboros.run_commits`, as a `select` returns it. */
export type RunCommit = Selectable<RunCommitsTable>;
/** The columns an `insert` into `ouroboros.run_commits` may carry. */
export type NewRunCommit = Insertable<RunCommitsTable>;

/** A mirrored PR, as a `select` returns it. */
export type PullRequest = Selectable<PullRequestsTable>;
/** The columns an `insert` into `ouroboros.pull_requests` may carry. */
export type NewPullRequest = Insertable<PullRequestsTable>;

/** A PR revision, as a `select` returns it. */
export type PrRevision = Selectable<PrRevisionsTable>;
/** The columns an `insert` into `ouroboros.pr_revisions` may carry. */
export type NewPrRevision = Insertable<PrRevisionsTable>;

/** A guardrail verdict, as a `select` returns it. */
export type GuardrailEvaluation = Selectable<GuardrailEvaluationsTable>;
/**
 * The columns an `insert` into `ouroboros.guardrail_evaluations` may carry.
 *
 * There is no `Updateable` counterpart, and that is not merely a convention this service
 * keeps: the application role holds `select` and `insert` on the table and nothing else, so a
 * revision is refused by grant. A re-evaluation is a new row, which is what makes
 * {@link RunGuardrailsLatest}'s *latest* mean anything.
 */
export type NewGuardrailEvaluation = Insertable<GuardrailEvaluationsTable>;

/** One row of the Guardrails card — a check's latest verdict, as `v_run_guardrails_latest` derives it. */
export type RunGuardrailsLatest = Selectable<RunGuardrailsLatestView>;

/** A control, as a `select` returns it. */
export type RunControl = Selectable<RunControlsTable>;
/**
 * The columns an `insert` into `ouroboros.run_controls` may carry — the submission, which
 * conflicts on `(run_id, idempotency_key)` so a duplicate is a no-op.
 *
 * Unlike the two `New…` shapes above it, this one has a write path after it: a control moves
 * through its states by `update`. What may move is `state`, `delivered_at`, `acked_at` and
 * `ack_detail`, and the database is what says so — everything describing what was *asked* is
 * fixed at insert, and a terminal row refuses every update.
 */
export type NewRunControl = Insertable<RunControlsTable>;

/** A row of `ouroboros.queue_items`, as a `select` returns it. */
export type QueueItem = Selectable<QueueItemsTable>;
/** The columns an `insert` into `ouroboros.queue_items` may carry. */
export type NewQueueItem = Insertable<QueueItemsTable>;

/** A row of `ouroboros.token_usage`, as a `select` returns it. */
export type TokenUsage = Selectable<TokenUsageTable>;
/** The columns an `insert` into `ouroboros.token_usage` may carry. */
export type NewTokenUsage = Insertable<TokenUsageTable>;

/** A row of `ouroboros.workspace_settings`, as a `select` returns it. */
export type WorkspaceSettings = Selectable<WorkspaceSettingsTable>;
/** The columns an `insert` into `ouroboros.workspace_settings` may carry. */
export type NewWorkspaceSettings = Insertable<WorkspaceSettingsTable>;

/** A row of `ouroboros.tenant_keys`, as a `select` returns it — sealed, never key material. */
export type TenantKey = Selectable<TenantKeysTable>;
/** The columns an `insert` into `ouroboros.tenant_keys` may carry. */
export type NewTenantKey = Insertable<TenantKeysTable>;

/**
 * A row of `ouroboros.model_prices`, as a `select` returns it — one claim about what a model
 * costs, with the provenance that makes it quotable.
 */
export type ModelPrice = Selectable<ModelPricesTable>;
/**
 * The columns an `insert` into `ouroboros.model_prices` may carry.
 *
 * **This service inserts overrides and nothing else.** Bundled rows are the import function's
 * — `ouroboros.import_model_price_catalog()`, called by a repeatable migration — and a row
 * written from here always carries `organization_id` and `source: "override"`, which V012's
 * coherence CHECK requires to agree.
 */
export type NewModelPrice = Insertable<ModelPricesTable>;

/**
 * A row of `ouroboros.provider_connections`, as a `select` returns it.
 *
 * **Includes `credentials_encrypted`**, which is why almost nothing selects a whole row: the
 * repository names its columns, and the one place that asks for the sealed value is the
 * vault's re-encryption store. See {@link ProviderConnectionsTable}.
 */
export type ProviderConnection = Selectable<ProviderConnectionsTable>;
/**
 * The columns an `insert` into `ouroboros.provider_connections` may carry.
 *
 * Declared for completeness rather than for a caller: creating a connection is mockup 07's
 * surface (decision **M2**) and this service has none. The type exists so that when 07
 * writes one, the mirror is already the thing it type-checks against.
 */
export type NewProviderConnection = Insertable<ProviderConnectionsTable>;

/** A row of `ouroboros.model_aliases`, as a `select` returns it. */
export type ModelAlias = Selectable<ModelAliasesTable>;
/**
 * The columns an `insert` into `ouroboros.model_aliases` may carry.
 *
 * Declared for the same reason {@link NewProviderConnection} is: creating an alias is mockup
 * 21's surface, not this service's.
 */
export type NewModelAlias = Insertable<ModelAliasesTable>;

/**
 * A row of `ouroboros.provider_models`, as a `select` returns it — one model a connection has.
 */
export type ProviderModel = Selectable<ProviderModelsTable>;

/**
 * The columns an `insert` into `ouroboros.provider_models` may carry.
 *
 * Declared by AE.4 ([#230](https://github.com/NobuData/ouroboros/issues/230)), the ticket that
 * made discovery a writer here: `provider-connections/provider-models.repository.ts` is V017's
 * `insert … on conflict`, and this is its shape. Until then the type was deliberately absent —
 * declaring an insert shape for a write this service did not perform would have been claiming
 * one.
 */
export type NewProviderModel = Insertable<ProviderModelsTable>;

/**
 * A row of `ouroboros.task_kinds`, as a `select` returns it — one row of the routing matrix.
 *
 * There is deliberately no `NewTaskKind`, and it is the one of the four that still has none.
 * Z.2 ([#195](https://github.com/NobuData/ouroboros/issues/195)) is the write surface decision
 * **M2** was holding V016's and V018's tables for, and it writes routes, hops and rules — so
 * those three have their insert shapes below. It does **not** create task kinds: the matrix's
 * eight rows are seeded (Y.4, [#192](https://github.com/NobuData/ouroboros/issues/192)) and
 * adding a ninth is a surface nobody has asked for yet. Declaring the shape now would be this
 * service claiming a write it does not perform.
 */
export type TaskKind = Selectable<TaskKindsTable>;

/** A row of `ouroboros.routes`, as a `select` returns it — a chain's owner and its policy triple. */
export type Route = Selectable<RoutesTable>;
/** The columns an `insert` into `ouroboros.routes` may carry. */
export type NewRoute = Insertable<RoutesTable>;

/** A row of `ouroboros.route_hops`, as a `select` returns it — one numbered hop of a chain. */
export type RouteHop = Selectable<RouteHopsTable>;
/**
 * The columns an `insert` into `ouroboros.route_hops` may carry.
 *
 * A chain is rewritten rather than patched — the hops are deleted and re-inserted inside one
 * transaction — so this is the shape the *whole* new chain is written in. V016's deferred
 * `route_chain_intact()` is what makes that legal; see `routing/management.repository.ts`.
 */
export type NewRouteHop = Insertable<RouteHopsTable>;

/** A row of `ouroboros.escalation_rules`, as a `select` returns it — one card line, structured. */
export type EscalationRule = Selectable<EscalationRulesTable>;
/**
 * The columns an `insert` into `ouroboros.escalation_rules` may carry.
 *
 * `display` is absent from it without anything here saying so: the column is
 * `generated always … stored`, so {@link EscalationRulesTable.display}'s `ColumnType<string,
 * never, never>` makes supplying one a compile error — which is decision **M5**'s
 * *"hand-written display text is rejected on write"* arriving one layer earlier than
 * PostgreSQL's own refusal.
 */
export type NewEscalationRule = Insertable<EscalationRulesTable>;

/** A row of `ouroboros.route_revisions`, as a `select` returns it — one press of **Save routes**. */
export type RouteRevision = Selectable<RouteRevisionsTable>;
/**
 * The columns an `insert` into `ouroboros.route_revisions` may carry.
 *
 * There is no `Updateable` counterpart anywhere for this table, and that is the mirror of
 * V021's own decision: a revision is an event, and nothing in this service updates one.
 */
export type NewRouteRevision = Insertable<RouteRevisionsTable>;

/** A row of `ouroboros.alias_revisions`, as a `select` returns it — one registry write. */
export type AliasRevision = Selectable<AliasRevisionsTable>;

/**
 * The columns an `insert` into `ouroboros.alias_revisions` may carry.
 *
 * No `Updateable` counterpart, for {@link NewRouteRevision}'s reason: a revision is an event,
 * and nothing in this service updates one.
 */
export type NewAliasRevision = Insertable<AliasRevisionsTable>;

/** A row of `ouroboros.alias_references`, as a `select` returns it — one reference to an alias. */
export type AliasReference = Selectable<AliasReferencesView>;

/** A row of `ouroboros.audit_events`, as a `select` returns it — one thing that happened. */
export type AuditEvent = Selectable<AuditEventsTable>;
/**
 * The columns an `insert` into `ouroboros.audit_events` may carry.
 *
 * There is no `Updateable` counterpart, and here that is not merely a convention this
 * service keeps: `audit_events_no_update` refuses a revision in the database, for every role
 * including the owner. The absence of the type is the compiler's half of the same rule.
 */
export type NewAuditEvent = Insertable<AuditEventsTable>;

/** A row of `ouroboros.workflows`, as a `select` returns it — one rail entry's entity. */
export type Workflow = Selectable<WorkflowsTable>;
/**
 * The columns an `insert` into `ouroboros.workflows` may carry.
 *
 * Declared although nothing in this service writes one yet: P.3
 * ([#134](https://github.com/NobuData/ouroboros/issues/134)) is the create, and the shape it
 * will insert is decided by V029 rather than by that ticket. P.4's own suites use it — a
 * fixture that arranges a rail through the mirror is a fixture the drift check covers.
 */
export type NewWorkflow = Insertable<WorkflowsTable>;

/** A row of `ouroboros.workflow_versions`, as a `select` returns it — one version, or the draft. */
export type WorkflowVersion = Selectable<WorkflowVersionsTable>;
/** A row of `ouroboros.copilot_sessions`, as a `select` returns it. */
export type CopilotSession = Selectable<CopilotSessionsTable>;
/** A row of `ouroboros.copilot_messages`, as a `select` returns it. */
export type CopilotMessage = Selectable<CopilotMessagesTable>;
/** A row of `ouroboros.draft_operations`, as a `select` returns it. */
export type DraftOperation = Selectable<DraftOperationsTable>;
/**
 * A row of `ouroboros.workflow_draft_node_provenance`, as a `select` returns it. No `New…`
 * counterpart: the view is derived from `draft_operations`.
 */
export type WorkflowDraftNodeProvenance = Selectable<WorkflowDraftNodeProvenanceView>;
/** A row of `ouroboros.dry_runs`, as a `select` returns it. */
export type DryRun = Selectable<DryRunsTable>;
/** A row of `ouroboros.dry_run_stages`, as a `select` returns it. */
export type DryRunStage = Selectable<DryRunStagesTable>;
/** A row of `ouroboros.dry_run_suggestions`, as a `select` returns it. */
export type DryRunSuggestion = Selectable<DryRunSuggestionsTable>;
/** A row of `ouroboros.review_replay_pairs`, as a `select` returns it. */
export type ReviewReplayPair = Selectable<ReviewReplayPairsTable>;
/** A row of `ouroboros.dry_run_artifacts`, as a `select` returns it. */
export type DryRunArtifact = Selectable<DryRunArtifactsTable>;
/**
 * The columns an `insert` into `ouroboros.workflow_versions` may carry.
 *
 * There is no `Updateable` counterpart, and — as with {@link NewAuditEvent} — that is not a
 * convention this service keeps but decision **P1** in the database:
 * `workflow_versions_no_update` refuses an edit to a published row for every role. The draft
 * is the mutable row, and the update path that promotes it is P.3's to write against the one
 * exception that trigger carries.
 */
export type NewWorkflowVersion = Insertable<WorkflowVersionsTable>;

/**
 * A row of `ouroboros.ticket_sources`, as a `select` returns it — **including the sealed
 * credential**, which is why almost nothing uses this type.
 *
 * The shape a read path wants is {@link TicketSourcePublic}. This one exists for the single
 * statement that opens a credential and for the writes, which have to name a table.
 */
export type TicketSource = Selectable<TicketSourcesTable>;
/** The columns an `insert` into `ouroboros.ticket_sources` may carry. */
export type NewTicketSource = Insertable<TicketSourcesTable>;

/**
 * A row of `ouroboros.ticket_sources_public`, as a `select` returns it — a source with no
 * credential on it at all.
 *
 * No `New…` counterpart, for the reason {@link TokenUsageDaily} gives and with more force:
 * see {@link READ_ONLY_VIEWS} on why PostgreSQL would not refuse the write itself.
 */
export type TicketSourcePublic = Selectable<TicketSourcesPublicView>;

/** A row of `ouroboros.tickets`, as a `select` returns it — one canonical ticket. */
export type Ticket = Selectable<TicketsTable>;
/**
 * The columns an `insert` into `ouroboros.tickets` may carry.
 *
 * What Q.2's sync loop writes ([#139](https://github.com/NobuData/ouroboros/issues/139)), from
 * what a provider's `mapTicket` returned. `sizing_status` is deliberately absent from every
 * statement that builds one: a freshly ingested ticket is `unsized` by the column's default,
 * and a sync that set it would be claiming an estimate that does not exist.
 */
export type NewTicket = Insertable<TicketsTable>;

/**
 * A row of `ouroboros.token_usage_daily`, as a `select` returns it.
 *
 * There is deliberately no `NewTokenUsageDaily`: it is a view — see {@link READ_ONLY_VIEWS} —
 * and the table an event is written to is `token_usage`.
 */
export type TokenUsageDaily = Selectable<TokenUsageDailyView>;

/**
 * A row of `ouroboros.workspace_settings_effective`, as a `select` returns it.
 *
 * No `New…` counterpart, for the reason {@link TokenUsageDaily} gives: write
 * `workspace_settings`.
 */
export type WorkspaceSettingsEffective = Selectable<WorkspaceSettingsEffectiveView>;

/** A row of `ouroboros.runner_pools`, as a `select` returns it. */
export type RunnerPool = Selectable<RunnerPoolsTable>;

/** A row of `ouroboros.runners`, as a `select` returns it. */
export type Runner = Selectable<RunnersTable>;
/** The columns an `insert` into `ouroboros.runners` may carry. */
export type NewRunner = Insertable<RunnersTable>;

/** A row of `ouroboros.enrollment_tokens`, as a `select` returns it. */
export type EnrollmentToken = Selectable<EnrollmentTokensTable>;
/** The columns an `insert` into `ouroboros.enrollment_tokens` may carry. */
export type NewEnrollmentToken = Insertable<EnrollmentTokensTable>;

/** A row of `ouroboros.farm_authorities`, as a `select` returns it. */
export type FarmAuthority = Selectable<FarmAuthoritiesTable>;
/** The columns an `insert` into `ouroboros.farm_authorities` may carry. */
export type NewFarmAuthority = Insertable<FarmAuthoritiesTable>;

/** A row of `ouroboros.runner_certificates`, as a `select` returns it. */
export type RunnerCertificate = Selectable<RunnerCertificatesTable>;
/** The columns an `insert` into `ouroboros.runner_certificates` may carry. */
export type NewRunnerCertificate = Insertable<RunnerCertificatesTable>;

/** A row of `ouroboros.build_jobs`, as a `select` returns it. */
export type BuildJob = Selectable<BuildJobsTable>;
/** The columns an `insert` into `ouroboros.build_jobs` may carry. */
export type NewBuildJob = Insertable<BuildJobsTable>;

/** A row of `ouroboros.build_log_chunks`, as a `select` returns it. */
export type BuildLogChunk = Selectable<BuildLogChunksTable>;

/** A row of `ouroboros.runner_terminal_frames`, as a `select` returns it. */
export type RunnerTerminalFrame = Selectable<RunnerTerminalFramesTable>;
/** The columns an `insert` into `ouroboros.runner_terminal_frames` may carry. */
export type NewRunnerTerminalFrame = Insertable<RunnerTerminalFramesTable>;

/** A row of `ouroboros.onboarding_state`, as a `select` returns it. */
export type OnboardingState = Selectable<OnboardingStateTable>;

/** A row of `ouroboros.repo_detection_scans`, as a `select` returns it. */
export type RepoDetectionScan = Selectable<RepoDetectionScansTable>;

/** A row of `ouroboros.repo_detections`, as a `select` returns it. */
export type RepoDetection = Selectable<RepoDetectionsTable>;

/** A row of `ouroboros.skills`, as a `select` returns it. */
export type Skill = Selectable<SkillsTable>;

/** A row of `ouroboros.skill_versions`, as a `select` returns it. */
export type SkillVersion = Selectable<SkillVersionsTable>;

/** A row of `ouroboros.facts`, as a `select` returns it. */
export type Fact = Selectable<FactsTable>;

/** A row of `ouroboros.fact_anchors`, as a `select` returns it. */
export type FactAnchor = Selectable<FactAnchorsTable>;

/** A row of `ouroboros.fact_transitions`, as a `select` returns it. */
export type FactTransition = Selectable<FactTransitionsTable>;

/** A row of `ouroboros.fact_suppressions`, as a `select` returns it. */
export type FactSuppression = Selectable<FactSuppressionsTable>;

/** A row of `ouroboros.playbooks`, as a `select` returns it. */
export type Playbook = Selectable<PlaybooksTable>;

/** A row of `ouroboros.org_policies`, as a `select` returns it. */
export type OrgPolicies = Selectable<OrgPoliciesTable>;

/** A row of `ouroboros.org_policies_effective`, as a `select` returns it. Write `org_policies`. */
export type OrgPoliciesEffective = Selectable<OrgPoliciesEffectiveView>;

/** A row of `ouroboros.estimate_outcomes`, as a `select` returns it. */
export type EstimateOutcome = Selectable<EstimateOutcomesTable>;
/** A row of `ouroboros.investigation_kinds`, as a `select` returns it. */
export type InvestigationKind = Selectable<InvestigationKindsTable>;
/** A row of `ouroboros.investigations`, as a `select` returns it. */
export type Investigation = Selectable<InvestigationsTable>;
/** A row of `ouroboros.investigation_estimate_outcomes`, as a `select` returns it. */
export type InvestigationEstimateOutcome = Selectable<InvestigationEstimateOutcomesTable>;
/** A row of `ouroboros.intervention_events`, as a `select` returns it. */
export type InterventionEvent = Selectable<InterventionEventsTable>;
/** A row of `ouroboros.intervention_overrides`, as a `select` returns it. */
export type InterventionOverride = Selectable<InterventionOverridesTable>;

/** A row of `ouroboros.workspace_lifecycle`, as a `select` returns it. */
export type WorkspaceLifecycle = Selectable<WorkspaceLifecycleTable>;
/** A row of `ouroboros.workspace_tombstones`, as a `select` returns it. */
export type WorkspaceTombstone = Selectable<WorkspaceTombstonesTable>;

/** A row of `ouroboros.member_capabilities`, as a `select` returns it. */
export type MemberCapability = Selectable<MemberCapabilitiesTable>;
/** A row of `ouroboros.service_accounts`, as a `select` returns it. */
export type ServiceAccount = Selectable<ServiceAccountsTable>;
/** A row of `ouroboros.service_tokens`, as a `select` returns it. */
export type ServiceToken = Selectable<ServiceTokensTable>;
/** A row of `ouroboros.webhook_endpoints`, as a `select` returns it. */
export type WebhookEndpoint = Selectable<WebhookEndpointsTable>;
/** A row of `ouroboros.webhook_deliveries`, as a `select` returns it. */
export type WebhookDelivery = Selectable<WebhookDeliveriesTable>;
/** A row of `ouroboros.webhook_outbox`, as a `select` returns it. */
export type WebhookOutboxEvent = Selectable<WebhookOutboxTable>;

/** A row of `ouroboros.chat_connections_public`, as a `select` returns it. */
export type ChatConnectionPublic = Selectable<ChatConnectionsPublicView>;
/** A row of `ouroboros.chat_channels`, as a `select` returns it. */
export type ChatChannel = Selectable<ChatChannelsTable>;
/** A row of `ouroboros.chat_identity_links`, as a `select` returns it. */
export type ChatIdentityLink = Selectable<ChatIdentityLinksTable>;

/** A row of `ouroboros.chat_messages`, as a `select` returns it. */
export type ChatMessage = Selectable<ChatMessagesTable>;

/** A row of `ouroboros.chat_outbox`, as a `select` returns it. */
export type ChatOutboxRow = Selectable<ChatOutboxTable>;

/** A row of `ouroboros.chat_commands`, as a `select` returns it. */
export type ChatCommand = Selectable<ChatCommandsTable>;
