// skill-chain-report.js — what scripts/skill-chain-acceptance.sh (FQ.6, #2119) makes of what it read.
//
// Run by that script, never by hand. The shell does the talking to the deployment and leaves every
// answer as a JSON file in one directory (DIR below); this file reads them and decides nothing the
// files do not say. Commands:
//
//   node skill-chain-report.js inbox DIR BODY       remember the Needs You items in BODY (an answer
//                                                   of GET /api/v1/inbox) that name the chain's
//                                                   runs or its pull request
//   node skill-chain-report.js detect DIR           write DIR/actions.json: every action of a
//                                                   person the files show
//   node skill-chain-report.js pending DIR          print "INDEX<TAB>WHAT" for each action still to
//                                                   be classed, or classed friction with no issue
//   node skill-chain-report.js class DIR INDEX CLASS [ISSUE]
//                                                   class one action (policy or friction) and name
//                                                   the issue filed for it
//   node skill-chain-report.js add DIR CLASS [ISSUE]
//                                                   add an action the files do not show; its text
//                                                   is read from the environment (SC_WHAT)
//   node skill-chain-report.js report DIR TEMPLATE  print the report, and write DIR/missing: one
//                                                   line per thing the chain did not show
//
// DIR holds: runs.list (the chain's run ids, in order), N.run.json / N.events.json /
// N.controls.json per run, pr.json (GET /api/v1/pull-requests/{id}), pools.json, fleet.json,
// heartbeat.json, resolved.json (rows of GET /api/v1/inbox/resolved), seen.json and, when a
// release manifest was given, release.json. The rest arrives in the environment (SC_*).

"use strict";

const fs = require("fs");
const path = require("path");

const [command, dir, ...rest] = process.argv.slice(2);
const env = process.env;
const NONE = "—";

/**
 * Read one of the directory's JSON files.
 *
 * @param {string} name - The file's name in DIR.
 * @param {unknown} fallback - What to return when the file is missing.
 * @returns {any} The parsed JSON, or the fallback.
 */
function read(name, fallback) {
  const file = path.join(dir, name);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : fallback;
}

/**
 * Write one of the directory's JSON files.
 *
 * @param {string} name - The file's name in DIR.
 * @param {unknown} value - What to store.
 * @returns {void}
 */
function write(name, value) {
  fs.writeFileSync(path.join(dir, name), JSON.stringify(value, null, 2) + "\n");
}

/**
 * The chain's runs, in the order they ran, each with everything read about it.
 *
 * @returns {Array<{n: number, id: string, run: any, summary: any, events: any[], controls: any[]}>}
 *   One entry per line of runs.list.
 */
function chainRuns() {
  const list = path.join(dir, "runs.list");
  if (!fs.existsSync(list)) return [];
  return fs
    .readFileSync(list, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((id, i) => {
      const run = read(`${i + 1}.run.json`, {});
      return {
        n: i + 1,
        id,
        run,
        summary: run.run || {},
        events: read(`${i + 1}.events.json`, []),
        controls: read(`${i + 1}.controls.json`, {}).controls || [],
      };
    });
}

/**
 * The chain line a run's transcript ends on: what its terminal queued, if anything.
 *
 * @param {any[]} events - The run's transcript.
 * @returns {{workflow: string, outcome: string} | undefined} The newest `payload.chain`.
 */
function chainOf(events) {
  const lines = events.filter((e) => e.payload && e.payload.chain);
  return lines.length ? lines[lines.length - 1].payload.chain : undefined;
}

/**
 * The builds a run's timeline shows, one per build or test stage.
 *
 * @param {any} run - An answer of GET /api/v1/runs/{id}.
 * @returns {any[]} Each stage's `build`, where it has one.
 */
function buildsOf(run) {
  return ((run.timeline && run.timeline.stages) || []).map((s) => s.build).filter(Boolean);
}

/**
 * The pool the deployment's build and test nodes default to.
 *
 * @returns {any | undefined} The enabled default pool of pools.json.
 */
function defaultPool() {
  return read("pools.json", []).find((p) => p.isDefault && p.enabled !== false);
}

/**
 * One line of text, short enough for a table cell.
 *
 * @param {unknown} text - Anything printable.
 * @param {number} [max] - The longest it may be.
 * @returns {string} The text on one line, pipes escaped, cut with an ellipsis.
 */
function cell(text, max = 120) {
  const line = String(text ?? "").replace(/\s+/g, " ").replace(/\|/g, "\\|").trim();
  return line.length > max ? line.slice(0, max - 1) + "…" : line;
}

/**
 * Remember the Needs You items that name the chain, so an answer given later can be matched.
 *
 * @param {string} bodyPath - An answer of GET /api/v1/inbox.
 * @returns {void}
 */
function inbox(bodyPath) {
  const body = JSON.parse(fs.readFileSync(bodyPath, "utf8"));
  const ids = new Set(chainRuns().map((r) => r.id));
  const pr = env.SC_PR_ID || "";
  const seen = read("seen.json", {});
  for (const item of [...(body.items || []), ...(body.snoozed || [])]) {
    const named = (item.refs || []).some(
      (ref) =>
        (ref.type === "run" && (ids.has(ref.id) || [...ids].some((id) => (ref.href || "").endsWith(id)))) ||
        (ref.type === "pr" && pr !== "" && (ref.id === pr || (ref.href || "").endsWith(pr))),
    );
    if (named) {
      seen[item.id] = { shortId: item.shortId, kindId: item.kindId, question: item.question, createdAt: item.createdAt };
    }
  }
  write("seen.json", seen);
}

/**
 * Every action of a person the files show, oldest first.
 *
 * Queueing, confirming and merging are what policy asks of a person, so they are classed here.
 * Anything else — a run control, a message written to a run, an answered decision — is left
 * unclassed: whether it was policy or friction is the operator's call.
 *
 * @returns {void}
 */
function detect() {
  const actions = [];
  const add = (at, who, what, cls) => actions.push({ at: at || null, who: who || NONE, what, class: cls, issue: null });
  const operator = "the operator";
  const runs = chainRuns();
  const label = (r) => `\`${r.summary.workflowTag || "run"}\` (run ${r.n})`;

  add(env.SC_STARTED, operator, `Queued issue #${env.SC_ISSUE_NUMBER} with \`${env.SC_WORKFLOW}\``, "policy");
  if (env.SC_CONFIRMED === "1") {
    add(env.SC_STARTED, operator, "Confirmed the queue item for a live run", "policy");
  }
  for (const r of runs) {
    for (const c of r.controls) {
      add(c.requestedAt, c.requestedBy, `Run control \`${c.kind}\` on ${label(r)}`, null);
    }
    for (const e of r.events.filter((e) => e.actor === "user")) {
      add(e.ts, "a person", `Wrote to ${label(r)}: ${cell(e.body, 80)}`, null);
    }
  }
  const seen = read("seen.json", {});
  const resolved = read("resolved.json", []);
  for (const [id, item] of Object.entries(seen)) {
    const row = resolved.find((r) => r.itemId === id);
    if (row && row.actor) {
      add(
        row.resolvedAt,
        row.actor.name,
        `Answered decision ${item.shortId || id} (\`${item.kindId}\`): ${cell(row.verdict || row.outcome || "", 60)}`,
        null,
      );
    } else if (!row) {
      add(item.createdAt, NONE, `Decision ${item.shortId || id} (\`${item.kindId}\`) is waiting for a person`, null);
    }
  }
  const pr = read("pr.json", {}).pullRequest;
  if (pr && pr.mergedAt) {
    add(pr.mergedAt, pr.mergedBy, `Merged pull request #${pr.number}`, "policy");
  }
  actions.sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")));
  write("actions.json", actions);
}

/**
 * Check a class and an issue number the operator typed.
 *
 * @param {string} cls - `policy` or `friction`.
 * @param {string | undefined} issue - An issue number, or nothing.
 * @returns {{class: string, issue: number | null}} The checked pair.
 */
function classed(cls, issue) {
  if (cls !== "policy" && cls !== "friction") throw new Error(`unknown class: ${cls}`);
  if (issue && !/^[0-9]+$/.test(issue)) throw new Error(`not an issue number: ${issue}`);
  return { class: cls, issue: issue ? Number(issue) : null };
}

/**
 * The things the chain did not show, one sentence each.
 *
 * @param {ReturnType<typeof chainRuns>} runs - The chain's runs.
 * @param {any[]} actions - The people's actions.
 * @returns {string[]} Empty when the acceptance holds.
 */
function missing(runs, actions) {
  const out = [];
  const pool = defaultPool();
  const pr = read("pr.json", {}).pullRequest;
  const first = runs[0];
  const builtOnPool = (r) => {
    const builds = buildsOf(r.run);
    return builds.length > 0 && builds.every((b) => b.phase === "succeeded" && pool && b.pool === pool.name);
  };
  const byChain = (r) => {
    const chain = r.n > 1 ? chainOf(runs[r.n - 2].events) : undefined;
    return chain !== undefined && chain.outcome === "queued" && chain.workflow === r.summary.workflowTag;
  };
  const prRuns = (read("pr.json", {}).runs || []).reduce((m, r) => m.set(r.id, r), new Map());
  const review = runs.find((r) => (prRuns.get(r.id) || {}).kind === "review");
  const fix = runs.find((r) => (prRuns.get(r.id) || {}).kind === "fix");

  if (env.SC_TIMED_OUT) out.push(`the script stopped waiting for ${env.SC_TIMED_OUT}`);
  if (!first || first.summary.prNumber === null || first.summary.prNumber === undefined) {
    out.push(`\`${env.SC_WORKFLOW}\` did not open a pull request`);
  } else if (!builtOnPool(first)) {
    out.push(`\`${env.SC_WORKFLOW}\`'s build and tests did not all pass on the self-build pool`);
  }
  if (!review) out.push("no `code-review` run finished with a review on the pull request");
  else if (!byChain(review)) out.push("the `code-review` run was not queued by the chain");
  if (!fix) out.push("no `fix-code` run finished on the pull request (a review with nothing to fix starts none)");
  else {
    if (!byChain(fix)) out.push("the `fix-code` run was not queued by the chain");
    if ((prRuns.get(fix.id) || {}).pushed !== true) out.push("the `fix-code` run pushed nothing to the branch");
    else if (!builtOnPool(fix)) out.push("`fix-code`'s build and tests did not all pass on the self-build pool");
  }
  if (!pr || !pr.mergedAt) out.push("the pull request was not merged");
  for (const a of actions) {
    if (a.class === null) out.push(`an action is not classed as policy or friction: ${a.what}`);
    else if (a.class === "friction" && a.issue === null) out.push(`a friction action has no issue filed: ${a.what}`);
  }
  return out;
}

/**
 * Print the report: the template with every `{{name}}` filled in.
 *
 * @param {string} template - The template's path.
 * @returns {void}
 */
function report(template) {
  const runs = chainRuns();
  const actions = read("actions.json", []);
  const page = read("pr.json", {});
  const pr = page.pullRequest;
  const prRuns = (page.runs || []).reduce((m, r) => m.set(r.id, r), new Map());
  const pool = defaultPool();
  const heartbeat = read("heartbeat.json", {});
  const release = read("release.json", null);
  const origin = (env.SC_ORIGIN || "").replace(/\/$/, "");
  const lacking = missing(runs, actions);
  fs.writeFileSync(path.join(dir, "missing"), lacking.map((l) => l + "\n").join(""));

  const seconds = (s) => (typeof s === "number" ? `${s} s` : NONE);
  const cents = (r) => {
    const c = r.run.resources && r.run.resources.cost ? r.run.resources.cost.costCents : null;
    return c === null || c === undefined ? null : Number(c);
  };
  const money = (c) => (c === null ? "unpriced" : "$" + (c / 100).toFixed(4));
  const result = (r) => {
    const p = prRuns.get(r.id) || {};
    if (p.fixes) {
      const f = p.fixes;
      return `${f.fixed} fixed · ${f.declined} declined · ${f.needsPerson} need a person · ${f.untrusted} untrusted · ${p.pushed ? "pushed" : "nothing pushed"}`;
    }
    if (p.findings) return `${p.findings.critical} critical · ${p.findings.suggestion} suggestion · ${p.findings.nit} nit`;
    return r.summary.prNumber ? `opened pull request #${r.summary.prNumber}` : NONE;
  };
  const startedBy = (r) => {
    if (r.n === 1) return "a person, from the queue";
    const chain = chainOf(runs[r.n - 2].events);
    return chain && chain.outcome === "queued" && chain.workflow === r.summary.workflowTag
      ? `the chain, from run ${r.n - 1}`
      : "not shown";
  };
  const builds = (r) =>
    buildsOf(r.run)
      .map((b) => `#${b.jobNumber} ${b.phase} on ${b.runnerName || NONE} (${b.pool || NONE})`)
      .join("<br>") || NONE;
  const priced = runs.map(cents);
  const total = priced.some((c) => c !== null) ? priced.reduce((sum, c) => sum + (c || 0), 0) : null;
  const elapsed = runs.reduce(
    (sum, r) => sum + ((r.run.resources && r.run.resources.wallClock && r.run.resources.wallClock.elapsedSeconds) || 0),
    0,
  );
  const last = runs.length ? chainOf(runs[runs.length - 1].events) : undefined;
  const count = (cls) => actions.filter((a) => a.class === cls).length;
  const className = { policy: "Required by policy", friction: "Friction" };

  const values = {
    date: env.SC_DAY,
    outcome: lacking.length ? "❌ the chain was not shown in full" : "✅ the chain ran in order, and a person merged it",
    missing: lacking.length ? lacking.map((l) => `- ${l}`).join("\n") : "Nothing — every step was shown.",
    repo: env.SC_REPO,
    url: origin || NONE,
    issue: `#${env.SC_ISSUE_NUMBER}` + (runs[0] && runs[0].summary.issueTitle ? ` — ${runs[0].summary.issueTitle}` : ""),
    release: heartbeat.release || NONE,
    rest_version: heartbeat.version || NONE,
    release_commit: release ? `\`${release.commit}\`` : "not recorded — the stack does not run a stack release; add the deployed commit under Notes",
    images: release
      ? Object.entries(release.images || {})
          .map(([k, i]) => `| \`${k}\` | \`${i.image}:${i.tags[0]}\` | ${i.moduleVersion} | \`${i.digest}\` |`)
          .join("\n")
      : `| ${NONE} | not recorded — add each image's tag under Notes | ${NONE} | ${NONE} |`,
    pool: pool ? pool.name : NONE,
    pool_executor: pool ? pool.executor : NONE,
    pool_image: pool && pool.image ? `\`${pool.image}\`` : NONE,
    pool_concurrency: pool ? String(pool.maxConcurrency) : NONE,
    pool_command: pool && pool.defaultCommand ? `\`${[].concat(pool.defaultCommand).join(" ")}\`` : NONE,
    runners:
      (read("fleet.json", {}).runners || [])
        .filter((r) => pool && r.pool === pool.name)
        .map((r) => {
          const caps = r.capabilities || {};
          const size = caps.cpus ? `${caps.cpus} CPUs · ${caps.memory_mb || "?"} MiB` : NONE;
          return `| ${[r.name, r.hostname || NONE, r.arch, r.agentVersion || NONE, r.status, size].join(" | ")} |`;
        })
        .join("\n") || `| ${NONE} | ${NONE} | ${NONE} | ${NONE} | ${NONE} | ${NONE} |`,
    runs:
      runs
        .map((r) => {
          const wall = r.run.resources && r.run.resources.wallClock ? r.run.resources.wallClock.elapsedSeconds : null;
          const link = origin ? `[\`${r.id}\`](${origin}/runs/${r.id})` : `\`${r.id}\``;
          return `| ${[r.n, `\`${r.summary.workflowTag || NONE}\``, link, startedBy(r), r.summary.status || NONE, seconds(wall), money(cents(r)), builds(r), result(r)].join(" | ")} |`;
        })
        .join("\n") || `| ${NONE} | ${NONE} | ${NONE} | ${NONE} | ${NONE} | ${NONE} | ${NONE} | ${NONE} | ${NONE} |`,
    chain_end: last
      ? `run ${runs.length}'s terminal: \`${last.workflow}\` ${last.outcome}` + (last.outcome === "limited" ? ` after ${last.rounds} of ${last.limit} rounds` : "")
      : runs.length
        ? `run ${runs.length} queued nothing further`
        : NONE,
    started: env.SC_STARTED,
    settled: env.SC_SETTLED || NONE,
    finished: env.SC_FINISHED,
    duration: `${env.SC_ELAPSED} s`,
    run_seconds: `${elapsed} s`,
    cost: money(total),
    pr_url: pr ? pr.url : NONE,
    pr_page: pr && origin ? `${origin}/prs/${pr.id}` : NONE,
    pr_state: pr ? pr.state + (pr.draft ? " (draft)" : "") : NONE,
    pr_branch: pr ? pr.headBranch : NONE,
    pr_merged: pr && pr.mergedAt ? `${pr.mergedAt} by ${pr.mergedBy || NONE}` : "not merged",
    actions:
      actions
        .map((a, i) => `| ${[i + 1, a.at || NONE, cell(a.who), cell(a.what), className[a.class] || "not classed", a.issue ? `#${a.issue}` : NONE].join(" | ")} |`)
        .join("\n") || `| ${NONE} | ${NONE} | ${NONE} | ${NONE} | ${NONE} | ${NONE} |`,
    action_count: String(actions.length),
    policy_count: String(count("policy")),
    friction_count: String(count("friction")),
    unclassed_count: String(count(null)),
  };
  process.stdout.write(
    fs.readFileSync(template, "utf8").replace(/\{\{(\w+)\}\}/g, (m, k) => (k in values ? values[k] : m)),
  );
}

switch (command) {
  case "inbox":
    inbox(rest[0]);
    break;
  case "detect":
    detect();
    break;
  case "pending":
    read("actions.json", []).forEach((a, i) => {
      if (a.class === null || (a.class === "friction" && a.issue === null)) {
        process.stdout.write(`${i}\t${a.class || "unclassed"}\t${a.what.replace(/\s+/g, " ")}\n`);
      }
    });
    break;
  case "class": {
    const actions = read("actions.json", []);
    Object.assign(actions[Number(rest[0])], classed(rest[1], rest[2]));
    write("actions.json", actions);
    break;
  }
  case "add": {
    const actions = read("actions.json", []);
    actions.push({ at: env.SC_NOW || null, who: "the operator", what: env.SC_WHAT || "", ...classed(rest[0], rest[1]) });
    write("actions.json", actions);
    break;
  }
  case "report":
    report(rest[0]);
    break;
  default:
    process.stderr.write(`skill-chain-report: unknown command: ${command}\n`);
    process.exit(2);
}
