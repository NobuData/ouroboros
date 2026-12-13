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
    "Ouroboros Lite works through your tickets while you do something else: it sizes, implements, reviews, fixes and validates each one, records a narrated demo, and writes the day's report. It merges only when you say so. Invitation only.",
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

const OOE_TABLE = `| # | Ticket | Size | What and why |
| --- | --- | --- | --- |
| 1 | ✅ [#101](…/issues/101) | S | Add the export button. |
| 2 | ⬜ [#102](…/issues/102) | M | Retry failed webhooks. |
| 3 | ⬜ [#103](…/issues/103) | S | Migrate the settings table. |`;

const LIST_OUT = `$ ouro list --repo app
#  Issue  Size  Status   Title
1  #101   S     Done     Add the export button
2  #102   M     In PR    Retry failed webhooks
3  #103   S     Ready    Migrate the settings table`;

const RUN_OUT = `$ ouro run --repo app 103
#103: size S, stated
#103: enrich created (7 sections, 3 labels)
#103: implement ok → PR #142
#103: review ok, 3 findings → PR #142
#103: fix ok → PR #142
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

## #101: Add the export button ✅
- feature · M, stated · enrich created · PR #140: adds CSV export to the reports page
- Review: 2 findings, both fixed · Validate: 4/4 passed
- 38 min · implement sonnet · review sonnet · fix sonnet · validate haiku

## #103: Migrate the settings table ❌ stopped at fix
- refactor · S, stated · PR #142: the migration and its tests
- Review: 3 findings, not all fixed
- fix-code: a push was rejected because the branch moved

## Needs you
- #103: stopped at fix; check PR #142, then re-run with
  ouro run --repo owner/name 103 --from fix`;

const MERGE_OUT = `$ ouro run --repo app 101 merge 102 103 merge
# 101 → PR, merged if it passed validate; 102 starts from a main with 101 in it
# 102 → PR, left open
# 103 → PR, merged if it passed validate`;

const SERVER_OUT = `# on the server
$ ouro serve --host 0.0.0.0
$ cat ~/.ouroboros/server-token

# on your laptop
$ ouro remote add home https://ouro.example <token>
$ ouro --remote home list --ready
$ ouro --remote home run 101 102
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
                A <code>docs/OOE.md</code> on the default branch, one row per ticket. Lite reads it from
                GitHub and gives each ticket the first status that applies.
              </p>
              <ul>
                <li><span><b>Done</b> — the issue is closed, or its row is ✅.</span></li>
                <li><span><b>In PR</b> — an open pull request or a <code>ticket-N</code> branch has it.</span></li>
                <li><span><b>Needs you</b> — the row&rsquo;s notes say so.</span></li>
                <li><span><b>Ready</b> — none of the above. <code>--next N</code> takes the first N, after asking.</span></li>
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
              <h3>Seven steps per ticket. One ticket at a time.</h3>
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
                <li><span><b>Terminal and browser</b> — command-line steps through asciinema, browser steps through Playwright&rsquo;s video when the repository has Playwright.</span></li>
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
                <li><span><b>Files you can cat</b> — every run is a <code>run.json</code>, every report a markdown file.</span></li>
              </ul>
            </div>
            <div className="dive-shot reveal">
              <Term title="ouro report">{REPORT_OUT}</Term>
            </div>
          </div>

          {/* merge */}
          <div className="dive flip" id="merge">
            <div className="dive-copy reveal">
              <span className="eyebrow">MERGING</span>
              <h3>Nothing is merged unless the command line says so.</h3>
              <p>
                By default Lite opens a pull request per ticket and a person merges it. Write{" "}
                <code>merge</code> after a ticket, and that ticket&rsquo;s pull request is merged — the
                next one then starts from a main that has its work.
              </p>
              <ul>
                <li><span><b>Only a ticket that passed</b> — every step ok, through validate, and the pull request not a draft.</span></li>
                <li><span><b>Only the command merges</b> — never an agent.</span></li>
                <li><span><b>Pinned to what was validated</b> — a later push or a conflict leaves the pull request open.</span></li>
              </ul>
            </div>
            <div className="dive-shot reveal">
              <Term title="terminal">{MERGE_OUT}</Term>
            </div>
          </div>

          {/* server */}
          <div className="dive" id="server">
            <div className="dive-copy reveal">
              <span className="eyebrow">OURO SERVE · OURO --REMOTE · DOCKER</span>
              <h3>Run it on a server. Drive it from your laptop.</h3>
              <p>
                <code>ouro serve</code> puts the same engine behind a REST API: tickets, runs queued one
                at a time, their events and reports. A run started over HTTP writes the same files as{" "}
                <code>ouro run</code>.
              </p>
              <ul>
                <li><span><b>A bearer token</b> — made on first start; listening off this machine without one is refused.</span></li>
                <li><span><b>A published contract</b> — every answer is checked against its OpenAPI document in the tests.</span></li>
                <li><span><b>Remote profiles</b> — <code>ouro --remote</code> lists, runs and reports on the server, as on this machine.</span></li>
                <li><span><b>A Docker image</b> — non-root, credentials from the environment only, and a clone cache so later runs only fetch.</span></li>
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
              <h2>Twelve commands. Each with its own help and examples.</h2>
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
