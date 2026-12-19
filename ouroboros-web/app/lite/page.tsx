import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import ThemedLogo from "../themed-logo";
import ThemeToggle from "../theme-toggle";
import "./lite.css";
import {
  CONTACT_URL, LITE_COMMANDS, LITE_DAY, LITE_FEATURES, LITE_INVITE, LITE_PIPELINE, LITE_REPO_URL,
  LITE_UI_SHOTS, LITE_UI_SHOT_SIZE, LITE_UI_TAGLINE, OUROBOROS_REPO_URL, type LiteUiShot,
} from "../lite";

export const metadata: Metadata = {
  title: "Ouroboros Lite — tickets to pull requests from your terminal",
  description:
    "Ouroboros Lite works through your tickets while you do something else: it sizes, implements, reviews, fixes and validates each one, up to three at once, sends red checks back to be fixed, records a narrated demo, and writes the day's report. It merges only when you say so. Invitation only.",
  openGraph: {
    title: "Ouroboros Lite",
    description: "Pick tickets in the morning. Read one page in the evening. Merges only when you say so.",
    url: "https://ouroboros.build/lite",
    siteName: "Ouroboros",
    images: [{ url: "/logo-lockup.png", width: 571, height: 443 }],
  },
};

/**
 * A terminal window showing example output, framed like the product screenshots.
 *
 * @param props.title - The window's title.
 * @param props.children - The text it shows.
 * @returns The framed block.
 */
function Term({ title, children }: { title: string; children: string }) {
  return (
    <div className="frame term">
      <div className="chrome">
        <i /><i /><i />
        <span className="url">{title}</span>
      </div>
      <pre>{children}</pre>
    </div>
  );
}

/**
 * A screen of `ouro ui` in a browser frame, in both themes; CSS shows the one that matches
 * `data-theme`, as it does for the logo.
 *
 * @param props.shot - The screen to show.
 * @returns The framed screenshot with its caption.
 */
function UiShot({ shot }: { shot: LiteUiShot }) {
  return (
    <figure className="lite-shot reveal">
      <div className="frame">
        <div className="chrome">
          <i /><i /><i />
          <span className="url">127.0.0.1:7374</span>
        </div>
        {(["dark", "light"] as const).map((theme) => (
          <Image
            key={theme}
            className={`logo-${theme}`}
            src={`/lite/ui-${shot.file}-${theme}.png`}
            alt={shot.alt}
            sizes="(max-width: 940px) 100vw, 580px"
            {...LITE_UI_SHOT_SIZE}
          />
        ))}
      </div>
      <figcaption><b>{shot.title}</b> {shot.caption}</figcaption>
    </figure>
  );
}

const OOE_TABLE = `## Export and webhooks

| # | Ticket | Size | What and why |
| --- | --- | --- | --- |
| 1 | ✅ [#101](…/issues/101) | S | Add the export button. |
| 2 | ⬜ [#102](…/issues/102) | M | Retry failed webhooks. |
| 3 | ⬜ [#103](…/issues/103) | S | Migrate the settings table. |

> **Checkpoint:** a failed webhook is retried.`;

const LIST_OUT = `$ ouro list --repo app
#  Issue  Size  Status   Title
Export and webhooks  1/3 done
1  #101   S     Done     Add the export button
2  #102   M     In PR    Retry failed webhooks
3  #103   S     Ready    Migrate the settings table
◆ checkpoint: a failed webhook is retried.`;

const RUN_OUT = `$ ouro run --repo app 103
#103: size S, stated
#103: enrich created (7 sections, 3 labels)
#103: implement ok → PR #142
#103: review ok, 3 findings → PR #142
#103: fix ok → PR #142
#103: checks passed → PR #142
#103: validate ok → PR #142
#103: demo 0:42 → ~/.ouroboros/reports/2026-12-09/103.mp4
day video: ~/.ouroboros/reports/2026-12-09/day.mp4 (2:31)
report: ~/.ouroboros/reports/2026-12-09.md`;

const STATUS_OUT = `$ ouro status
owner/name: running for 1h 12m, 1 of 3 tickets done
Now: #102 at review for 12m

Issue  Status   Step    Time  PR    Title
#101   Done     -       38m   #140  Add the export button
#102   Running  review  34m   #141  Retry failed webhooks
#103   To go    -       -     -     Migrate the settings table`;

const PARALLEL_OUT = `$ ouro run --repo app --next 4 --parallel 3
3 at a time: 101, 102, 104 first; 103 after 102
Run #101, #102, #103, #104? [y/N] y

$ ouro status        # from another terminal
Now: #101 at review for 12m
Now: #102 at implement for 1h 2m
Now: #104 at checks, waiting 4 min`;

const RECOVER_OUT = `#101: PR #140 conflicts with main: repairing on sonnet
#101: ✓ repair ok: Repaired 1 file after #139 merged → PR #140
#101: ✓ checks passed → PR #140
#101: validate failed: 1 step (npm test); fix-validate-1 → PR #140
#101: ✓ fix-validate-1 ok → PR #140
#101: ✓ checks passed → PR #140
#101: ✓ validate-2 ok → PR #140`;

const MISSING_OUT = `#12: validate needs you: 2 of 4 steps can't run on this machine
  Docker: the Docker daemon isn't running (step 2, 3)
    open -a Docker
  PostgreSQL: nothing listens on localhost:5432 (step 3)
    brew install postgresql@17
    brew services start postgresql@17
  Then: ouro run --repo acme/api 12 --from validate`;

const MODELS_CFG = `agents:
  claude: {}
  ollama:
    host: http://gpu-box:11434
steps:
  - { name: implement, skill: implement, model: by-size }
  - { name: review, skill: code-review, agent: ollama, model: qwen3-coder }
  - { name: fix, skill: fix-code, model: by-size }
  - { name: validate, skill: validate, model: haiku }`;

const REPORT_OUT = `# 2026-12-09 · owner/name: 2 tickets, 2 PRs, 1 needs you
▶ The day in 2:31

Today: 2 tickets, 1 first pass · 59 min · 2.3M in / 56k out

## #101: Add the export button ✅
- feature · M, stated · enrich created · PR #140: adds CSV export to the reports page
- Review: 2 findings, both fixed · Validate: 4/4 passed · Checks: 5/5 passed · 6 min
- 38 min · 1.9M in / 44k out · implement sonnet · review sonnet · fix sonnet · validate haiku

## #103: Migrate the settings table ❌ stopped at fix
- refactor · S, stated · PR #142: the migration and its tests
- Review: 3 findings, not all fixed
- fix-code: a push was rejected because the branch moved
- 21 min · 410k in / 12k out · implement haiku · review sonnet · fix haiku

## Needs you
- #103: stopped at fix; check PR #142, then re-run with
  ouro run --repo owner/name 103 --from fix`;

const STATS_OUT = `$ ouro stats
Model        Size  Step       Runs  OK    First pass  Median time
haiku        S     implement  2*    100%  50%         6m 0s
qwen3-coder  —     review     1*    100%  —           4m 0s
sonnet       M     implement  5     80%   60%         14m 0s

* fewer than 5 runs: read little into it`;

const AWAY_OUT = `$ ouro run --repo app --next 5 --yes --at 22:00
ouro run: starts at 10:00pm, in 3 h 12 min`;

const AWAY_CFG = `limits:
  on_limit: wait       # the default is stop
  max_wait: 6h
notify:
  desktop: true        # off by default
  webhook: { url_env: OURO_NOTIFY_URL }
  on: [finished]       # or needs_you, failed, waiting`;

const FEEDBACK_OUT = `$ ouro run --repo app --feedback
#101 PR #140: 2 items (alice, bob)
#102 PR #141: 1 item (alice)
Run a feedback round on #101, #102? [y/N]`;

const REVIEW_CFG = `review:
  rounds: 2            # 1 is the default, 3 the most
  fix_at: P2           # fix what is P2 or above
  needs_you_at: P1     # an open P1 needs you, and stops a merge`;

const SECRET_OUT = `#12: stopped at implement: a secret was about to be pushed
(src/config.ts:12, github token). Revoke it, take it out of
ticket-12's commits, then run the ticket again`;

const DOCTOR_OUT = `$ ouro doctor --repo app
  ok       AGENTS.md says how to install, test and lint
  ok       checks: 3 workflows run on pull requests
  failed   the default branch (main) is not protected:
           any step's token can merge into it
           fix: add a branch rule that requires a pull request
  ok       docs/OOE.md: 14 tickets in 4 sections`;

const MERGE_OUT = `$ ouro run --repo app 101 merge 102 103 merge
# 101 → PR, merged if it passed validate; 102 starts from a main with 101 in it
# 102 → PR, left open
# 103 → PR, merged if it passed validate

$ ouro run --repo app --auto-merge 101 102 103
# the same as: 101 merge 102 merge 103 merge`;

const SERVER_OUT = `# on the server
$ ouro serve --host 0.0.0.0
$ cat ~/.ouroboros/server-token

# on your laptop
$ ouro remote add home https://ouro.example <token>
$ ouro --remote home login claude
$ ouro --remote home list --repo app --ready
$ ouro --remote home run --repo app 101 102   # Ctrl-C detaches
$ ouro --remote home follow                   # and back again
$ ouro --remote home report 2026-12-09`;

const INSTALL = `git clone ${LITE_REPO_URL}.git
cd ouroboros-lite
./install.sh          # git, gh, Node.js 24, the Claude CLI, the demo tools
gh auth login
claude auth login
ouro init             # a first, commented config
ouro alias set app owner/name
ouro doctor           # fix whatever says failed`;

/**
 * The Ouroboros Lite page: the command-line loop, what it does today, and how to start.
 * Lite is invitation only, so nothing links into its private repository: the way in is
 * {@link CONTACT_URL}, through the public Ouroboros project.
 *
 * @returns The page.
 */
export default function LitePage() {
  return (
    <>
      <header className="topbar">
        <div className="topbar-in">
          <Link className="brand" href="/">
            <ThemedLogo name="mark" width={55} height={34} />
            <span>OURO<b>BOROS</b> <small className="brand-sub">LITE</small></span>
          </Link>
          <nav className="topnav" aria-label="Lite">
            <a href="#day">The day</a>
            <a href="#ui">UI</a>
            <a href="#pipeline">Pipeline</a>
            <a href="#models">Models</a>
            <a href="#demos">Demos</a>
            <a href="#safety">Safety</a>
            <a href="#server">Server</a>
            <a href="#start">Start</a>
          </nav>
          <a className="btn primary sm" href={CONTACT_URL} style={{ marginLeft: 12 }}>
            Ask for an invitation
          </a>
          <ThemeToggle />
        </div>
      </header>

      <main id="top">
        {/* hero */}
        <section className="hero wrap lite-hero">
          <span className="release-pill rise d1">
            <span className="release-pill__name">INVITATION ONLY</span>
            The Ouroboros loop, as one command
          </span>
          <span className="eyebrow rise d1">ouroboros lite — ouro, in your terminal or your browser</span>
          <h1 className="rise d2">
            Pick tickets in the morning. <em>Read one page in the evening.</em>
          </h1>
          <p className="lede rise d3">
            Lite works through a handful of your tickets while you do something else, then tells you
            what it did. It&rsquo;s like a junior developer who never merges unless you say so.
          </p>
          <div className="hero-cta rise d4">
            <a className="btn primary" href={CONTACT_URL}>Ask for an invitation</a>
            <a className="btn ghost" href="#pipeline">What a run does ↓</a>
          </div>
          <p className="loop-qualifier rise d4">
            Lite is invitation only. {LITE_INVITE}
          </p>
        </section>

        {/* the day */}
        <section className="section" id="day" style={{ paddingTop: 24 }}>
          <div className="wrap">
            <div className="lite-day">
              {LITE_DAY.map((m) => (
                <div key={m.when} className="lite-moment reveal">
                  <span className="eyebrow">{m.when}</span>
                  <h3>{m.title}</h3>
                  <p>{m.copy}</p>
                  <code className="lite-cmd">{m.cmd}</code>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* the UI */}
        <section className="section" id="ui" style={{ paddingTop: 0 }}>
          <div className="wrap">
            <div className="section-head center">
              <span className="eyebrow">ouro ui</span>
              <h2>{LITE_UI_TAGLINE}</h2>
              <p>
                <code>ouro ui</code> opens the same tickets, runs, logs and reports in your browser,
                over the server <code>ouro --remote</code> drives. Start in one, carry on in the other.
              </p>
            </div>
            <div className="lite-shots">
              {LITE_UI_SHOTS.map((shot) => <UiShot key={shot.file} shot={shot} />)}
            </div>
            <p className="demo-cap">The screens of <code>ouro ui</code>, in the theme you picked above.</p>
          </div>
        </section>

        {/* features */}
        <section className="section" id="features" style={{ paddingTop: 0 }}>
          <div className="wrap">
            <div className="section-head center">
              <span className="eyebrow">In Lite today</span>
              <h2>Everything between the ticket and the merge button.</h2>
            </div>
            <div className="bento">
              {LITE_FEATURES.map((f) => (
                <a key={f.title} className="tile half reveal" href={f.href.replace("/lite", "")}>
                  <h3>{f.title}</h3>
                  <p>{f.copy}</p>
                  <span className="tags">
                    {f.tags.map((t) => <span key={t} className="tag">{t}</span>)}
                  </span>
                </a>
              ))}
            </div>
          </div>
        </section>

        {/* the order */}
        <section className="wrap">
          <div className="dive" id="order">
            <div className="dive-copy reveal">
              <span className="eyebrow">ORDER OF EXECUTION</span>
              <h3>Your backlog&rsquo;s order lives in your repository.</h3>
              <p>
                A <code>docs/OOE.md</code> on the default branch, one row per ticket, in sections if you like. Lite reads it from
                GitHub and gives each ticket the first status that applies.
              </p>
              <ul>
                <li><span><b>Done</b> — the issue is closed, or its row is ✅.</span></li>
                <li><span><b>In PR</b> — an open pull request or a <code>ticket-N</code> branch has it.</span></li>
                <li><span><b>Needs you</b> — the row&rsquo;s notes say so.</span></li>
                <li><span><b>Ready</b> — none of the above. <code>--next N</code> takes the first N, after asking.</span></li>
                <li><span><b>Checkpoints</b> — <code>--next</code> doesn&rsquo;t pass one until every ticket above it in its section is done.</span></li>
                <li><span><b>Nothing dropped silently</b> — a row it can&rsquo;t read is reported with its line number.</span></li>
              </ul>
            </div>
            <div className="dive-shot reveal lite-stack">
              <Term title="docs/OOE.md">{OOE_TABLE}</Term>
              <Term title="terminal">{LIST_OUT}</Term>
            </div>
          </div>

          {/* the pipeline */}
          <div className="dive flip" id="pipeline">
            <div className="dive-copy reveal">
              <span className="eyebrow">WHAT A RUN DOES</span>
              <h3>Eight steps from ticket to validated pull request.</h3>
              <p>
                The steps are skills — plain markdown any agent can run — and the command orders them,
                records what happened and reports. Add your own steps after these.
              </p>
              <ol className="lite-pipe">
                {LITE_PIPELINE.map((p) => (
                  <li key={p.step}><b>{p.step}</b><span>{p.does}</span></li>
                ))}
              </ol>
              <p className="loop-qualifier">
                A step that isn&rsquo;t ok stops that ticket; the next one still runs. Re-run a
                ticket from any step with <code>--from</code>, on its open pull request.
              </p>
            </div>
            <div className="dive-shot reveal lite-stack">
              <Term title="terminal">{RUN_OUT}</Term>
              <Term title="another terminal">{STATUS_OUT}</Term>
              <p className="demo-cap">Example output, shortened.</p>
            </div>
          </div>

          {/* parallel */}
          <div className="dive" id="parallel">
            <div className="dive-copy reveal">
              <span className="eyebrow">SEVERAL TICKETS AT ONCE</span>
              <h3>Up to three tickets, side by side.</h3>
              <p>
                One at a time is the default. <code>--parallel 3</code>, or <code>parallel:</code> in the config, runs
                more, each in its own work directory on its own branch.
              </p>
              <ul>
                <li><span><b>Only what can</b> — a ticket goes beside others when the OOE or its classification says it may. Anything else runs alone.</span></li>
                <li><span><b>In the right order</b> — a ticket that comes after another waits for it, and is skipped if it stopped.</span></li>
                <li><span><b>The plan first</b> — you see what starts first and what waits for what before you say yes.</span></li>
                <li><span><b>Merges one at a time</b> — a ticket that conflicts with the one merged before it is repaired and validated again.</span></li>
              </ul>
            </div>
            <div className="dive-shot reveal lite-stack">
              <Term title="terminal">{PARALLEL_OUT}</Term>
              <p className="demo-cap">Example output, shortened.</p>
            </div>
          </div>

          {/* recover */}
          <div className="dive flip" id="recover">
            <div className="dive-copy reveal">
              <span className="eyebrow">WHEN SOMETHING GOES RED</span>
              <h3>Most failures are one fix away. Lite tries it.</h3>
              <p>
                Each loop has a limit. What is still red after it goes to you, with the reason and the
                command to run next.
              </p>
              <ul>
                <li><span><b>CI checks</b> — red ones are sent back with their logs, twice at most by default.</span></li>
                <li><span><b>A conflict with main</b> — the default branch is merged in, keeping what both changes meant. If they disagree, nothing is pushed and it asks you.</span></li>
                <li><span><b>A failed validation</b> — each failure is run again on the base branch. Only what this pull request broke goes back to be fixed.</span></li>
                <li><span><b>Older failures</b> — not this ticket&rsquo;s to fix. Lite can note them, propose them, or file them as issues.</span></li>
                <li><span><b>A stronger model</b> — opt in, and a step that failed is tried once more, one size up.</span></li>
                <li><span><b>Something missing here</b> — no PostgreSQL, Docker not running: it says what, and how to fix it on this machine. It never runs the fix itself.</span></li>
              </ul>
            </div>
            <div className="dive-shot reveal lite-stack">
              <Term title="terminal">{RECOVER_OUT}</Term>
              <Term title="terminal">{MISSING_OUT}</Term>
              <p className="demo-cap">Example output.</p>
            </div>
          </div>

          {/* models */}
          <div className="dive" id="models">
            <div className="dive-copy reveal">
              <span className="eyebrow">CLAUDE · OLLAMA · PER STEP</span>
              <h3>The model is chosen per step, and by size.</h3>
              <p>
                Every step runs through the Claude CLI. Point a step at an Anthropic model on your
                subscription, or at an open-source model on an Ollama server — this machine or a remote
                one. The skills, permissions and result are the same; only the model behind them changes.
              </p>
              <ul>
                <li><span><b>by-size</b> — the ticket&rsquo;s XS–XL size picks the agent and model.</span></li>
                <li><span><b>Ollama, local or remote</b> — including a host behind a user and password.</span></li>
                <li><span><b>Checked first</b> — an unreachable server or a model that isn&rsquo;t pulled refuses the run before it starts.</span></li>
              </ul>
            </div>
            <div className="dive-shot reveal">
              <Term title="~/.ouroboros/config.yaml">{MODELS_CFG}</Term>
            </div>
          </div>

          {/* demos */}
          <div className="dive flip" id="demos">
            <div className="dive-copy reveal">
              <span className="eyebrow">DEMO VIDEOS</span>
              <h3>Watch the day instead of reading the diffs.</h3>
              <p>
                While validate carries out the pull request&rsquo;s <em>How to test</em>, it records each
                step. Lite turns the recordings into a narrated TL;DR of the finished work.
              </p>
              <ul>
                <li><span><b>One minute at most</b> — per ticket, 1280×720, with captions.</span></li>
                <li><span><b>A local voice</b> — the narration is read by Piper on your machine; nothing leaves it.</span></li>
                <li><span><b>Terminal, web pages and apps</b> — on Linux, on a virtual display you never see. On macOS, pages in a headless browser, and apps in their own window, the only thing recorded.</span></li>
                <li><span><b>The day&rsquo;s video</b> — every ticket joined, each behind a title card with its pull request and outcome.</span></li>
                <li><span><b>Honest gaps</b> — a step that needs a person isn&rsquo;t faked; a missing clip says why, and what fixes it.</span></li>
              </ul>
            </div>
            <div className="dive-shot reveal">
              <div className="lite-video" role="img" aria-label="A day video's title card: pull request #142, its title, and 2 of 6 · passed · 0:42">
                <ThemedLogo name="mark" width={505} height={311} style={{ width: 120, height: "auto" }} />
                <span className="lite-video__pr">#142</span>
                <span className="lite-video__title">Migrate the settings table</span>
                <span className="lite-video__meta">2 of 6 · passed · 0:42</span>
              </div>
              <p className="demo-cap">A day video&rsquo;s title card, redrawn — illustrative.</p>
            </div>
          </div>

          {/* report */}
          <div className="dive" id="report">
            <div className="dive-copy reveal">
              <span className="eyebrow">THE DAY&rsquo;S REPORT</span>
              <h3>Only what is abnormal makes the page.</h3>
              <p>
                Every step&rsquo;s output is captured and checked: exits and timeouts, usage limits,
                denied permissions, failing tests, git trouble, a missing pull request. What is wrong is
                kept with the raw output beside it. The rest is discarded as noise.
              </p>
              <ul>
                <li><span><b>Four lines a ticket</b> — when it went well.</span></li>
                <li><span><b>Needs you</b> — what to check, and the command to run next.</span></li>
                <li><span><b>Time and tokens</b> — for each ticket and for the day.</span></li>
                <li><span><b>Counted over months</b> — <code>ouro stats</code> shows first-pass rate, time and tokens by model, size and step.</span></li>
                <li><span><b>Files you can cat</b> — every run is a <code>run.json</code>, every report a markdown file.</span></li>
              </ul>
            </div>
            <div className="dive-shot reveal lite-stack">
              <Term title="ouro report">{REPORT_OUT}</Term>
              <Term title="ouro stats">{STATS_OUT}</Term>
              <p className="demo-cap">Example output, shortened.</p>
            </div>
          </div>

          {/* away */}
          <div className="dive flip" id="away">
            <div className="dive-copy reveal">
              <span className="eyebrow">WHILE YOU&rsquo;RE AWAY</span>
              <h3>Start it tonight. Hear about it when it&rsquo;s done.</h3>
              <p>
                A run can start later, sit out a usage limit, and send you its outcome in three lines.
              </p>
              <ul>
                <li><span><b>Start later</b> — <code>--at 22:00</code> checks every ticket now, so a refusal is seen before you leave, and again at the time.</span></li>
                <li><span><b>Usage limits</b> — a run stops at one by default, with the command to go on. Set it to wait, and it goes on after the reset from the step it was in.</span></li>
                <li><span><b>Desktop notifications</b> — on macOS and Linux, when you turn them on.</span></li>
                <li><span><b>A webhook</b> — the same message as JSON, with the text where a Slack-style webhook looks for it.</span></li>
              </ul>
            </div>
            <div className="dive-shot reveal lite-stack">
              <Term title="terminal">{AWAY_OUT}</Term>
              <Term title="~/.ouroboros/config.yaml">{AWAY_CFG}</Term>
            </div>
          </div>

          {/* review */}
          <div className="dive" id="review">
            <div className="dive-copy reveal">
              <span className="eyebrow">REVIEWS</span>
              <h3>Its own review, then yours.</h3>
              <p>
                Lite reviews every pull request before you do, with comments only. When you and your team have
                had your say, <code>--feedback</code> goes back and answers it.
              </p>
              <ul>
                <li><span><b>Checked, then posted</b> — each finding is verified first, and ranked P0 to P3. You choose what gets fixed and what needs you.</span></li>
                <li><span><b>More rounds</b> — up to three. Each later one looks only at what the fix changed.</span></li>
                <li><span><b>Your guidelines</b> — <code>.ouroboros/review-guidelines.md</code>, read from the default branch, so a pull request can&rsquo;t rewrite the rules it is judged by.</span></li>
                <li><span><b>A security review</b> — an optional step that looks for ways in, on every ticket or only the paths you name.</span></li>
                <li><span><b>Every comment answered</b> — a feedback round fixes each one, or declines it with a reply saying why, then validates again.</span></li>
              </ul>
            </div>
            <div className="dive-shot reveal lite-stack">
              <Term title="terminal">{FEEDBACK_OUT}</Term>
              <Term title="~/.ouroboros/config.yaml">{REVIEW_CFG}</Term>
            </div>
          </div>

          {/* merge */}
          <div className="dive flip" id="merge">
            <div className="dive-copy reveal">
              <span className="eyebrow">MERGING</span>
              <h3>Nothing is merged unless you say so.</h3>
              <p>
                By default Lite opens a pull request per ticket and a person merges it. Write{" "}
                <code>merge</code> after a ticket, and that ticket&rsquo;s pull request is merged — the
                next one then starts from a main that has its work. <code>--auto-merge</code> does it for every
                ticket that passes.
              </p>
              <ul>
                <li><span><b>Only a ticket that passed</b> — every step ok, through validate, its CI checks not red, and the pull request not a draft.</span></li>
                <li><span><b>Only the command merges</b> — never an agent.</span></li>
                <li><span><b>Pinned to what was validated</b> — a later push leaves the pull request open. A conflict is repaired once, then checked and validated again.</span></li>
              </ul>
            </div>
            <div className="dive-shot reveal">
              <Term title="terminal">{MERGE_OUT}</Term>
            </div>
          </div>

          {/* safety */}
          <div className="dive" id="safety">
            <div className="dive-copy reveal">
              <span className="eyebrow">SAFETY</span>
              <h3>What a step can push, see and spend.</h3>
              <p>
                An agent works with your repository and your sign-ins. These are the limits around it, and what
                they don&rsquo;t cover.
              </p>
              <ul>
                <li><span><b>Every push is scanned</b> — for tokens, keys and passwords, with no model. A secret refuses the push and stops the ticket.</span></li>
                <li><span><b>Your subscription, not an API bill</b> — a stray API key in your environment never reaches a Claude step unless you choose API billing.</span></li>
                <li><span><b>A container per step</b> — opt-in, off by default. A step sees its work directory and Lite&rsquo;s skills, not your home or your other tickets, within limits on CPU, memory and time.</span></li>
                <li><span><b>What a container doesn&rsquo;t stop</b> — the network, and whatever the step&rsquo;s GitHub token allows. Protect your default branch.</span></li>
                <li><span><b>Told what is missing</b> — <code>ouro doctor</code> reads each repository and says what it lacks, branch protection included.</span></li>
              </ul>
            </div>
            <div className="dive-shot reveal lite-stack">
              <Term title="terminal">{SECRET_OUT}</Term>
              <Term title="terminal">{DOCTOR_OUT}</Term>
              <p className="demo-cap">Example output, shortened.</p>
            </div>
          </div>

          {/* server */}
          <div className="dive flip" id="server">
            <div className="dive-copy reveal">
              <span className="eyebrow">OURO SERVE · OURO --REMOTE · GITHUB</span>
              <h3>Run it on a server. Drive it from your laptop, or from GitHub.</h3>
              <p>
                <code>ouro serve</code> puts the same engine behind a REST API: tickets, runs queued one
                at a time, their events and reports. A run started over HTTP writes the same files as{" "}
                <code>ouro run</code>.
              </p>
              <ul>
                <li><span><b>A bearer token</b> — made on first start; listening off this machine without one is refused.</span></li>
                <li><span><b>A published contract</b> — every answer is checked against its OpenAPI document in the tests.</span></li>
                <li><span><b>Close the laptop</b> — a session goes on without you. Follow it again, stop it, resume it, or download its videos.</span></li>
                <li><span><b>Label an issue <code>ouro:run</code></b> — with GitHub&rsquo;s webhook pointed at it, the server runs it. The label then says queued, done or needs you. Only collaborators with write access can.</span></li>
                <li><span><b>Ask for changes</b> — opt in, and a review requesting changes, or a comment <code>/ouro fix</code>, starts a feedback round.</span></li>
                <li><span><b>Your own Claude sign-in</b> — <code>ouro --remote home login claude</code>, or from the page.</span></li>
                <li><span><b>A Docker image</b> — non-root, with a clone cache so later runs only fetch.</span></li>
                <li><span><b>Hosting</b> — a VPS behind HTTPS with Docker Compose and Caddy.</span></li>
              </ul>
            </div>
            <div className="dive-shot reveal">
              <Term title="terminal">{SERVER_OUT}</Term>
            </div>
          </div>
        </section>

        {/* commands */}
        <section className="section" id="commands">
          <div className="wrap">
            <div className="section-head center">
              <span className="eyebrow">The commands</span>
              <h2>Each with its own help and examples.</h2>
              <p>
                Errors go to stderr with the fix on its own line, ready to copy, and color turns itself
                off when the output is piped.
              </p>
            </div>
            <dl className="lite-commands">
              {LITE_COMMANDS.map((c) => (
                <div key={c.cmd} className="reveal">
                  <dt className="mono">{c.cmd}</dt>
                  <dd>{c.does}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* install */}
        <section className="section" id="start" style={{ paddingTop: 24 }}>
          <div className="wrap">
            <div className="dive" style={{ paddingTop: 0 }}>
              <div className="dive-copy reveal">
                <span className="eyebrow">QUICKSTART</span>
                <h3>From nothing to your ticket list in under ten minutes.</h3>
                <p>
                  The installer adds whatever is missing, with no root: git, gh, Node.js 24, the Claude
                  CLI, and the tools for the demo videos. Linux (apt, dnf, pacman) and macOS (Homebrew).
                </p>
                <ul>
                  <li><span><b>--with-ollama</b> — also install Ollama, for a local open-source model.</span></li>
                  <li><span><b>--minimal</b> — the core only, without the demo-video tools.</span></li>
                  <li><span><b>Docker</b> — or build the image and run it on a server.</span></li>
                </ul>
                <p className="loop-qualifier">
                  The repository is private. {LITE_INVITE}
                </p>
              </div>
              <div className="dive-shot reveal">
                <Term title="terminal">{INSTALL}</Term>
              </div>
            </div>
          </div>
        </section>

        {/* cta */}
        <section className="cta wrap" id="cta">
          <h2>Your tickets, worked while you do something else.</h2>
          <p>
            A pull request per ticket, a demo of each, one page at the end of the day. Merged only when
            you say so. Lite is invitation only. {LITE_INVITE}
          </p>
          <div className="hero-cta">
            <a className="btn primary" href={CONTACT_URL}>Ask for an invitation</a>
            <a className="btn ghost" href={OUROBOROS_REPO_URL} target="_blank" rel="noopener">The Ouroboros project</a>
          </div>
        </section>
      </main>

      <footer>
        <div className="foot-base">
          <div className="foot-base-in">
            <span>© 2026 Ouroboros · ouroboros.build</span>
            <span>the loop bites its tail ↺</span>
          </div>
        </div>
      </footer>
    </>
  );
}
