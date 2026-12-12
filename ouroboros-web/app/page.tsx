import Image from "next/image";
import Link from "next/link";
import ThemedLogo from "./themed-logo";
import CompareSection from "./compare-section";
import { DOCS_URL } from "./release";
import ThemeToggle from "./theme-toggle";
import RotatingTagline, { RotatingHeadline } from "./rotating-tagline";
import ReferenceRunStats from "./reference-run";
import ReleaseSection, { ReleasePill } from "./release-section";
import LiteSection from "./lite-section";

const STAGES = [
  { label: "PULL", x: 50, y: 9.8, cls: "hot" },
  { label: "SIZE", x: 78.4, y: 21.6 },
  { label: "PLAN", x: 90.2, y: 50 },
  { label: "CODE", x: 78.4, y: 78.4 },
  { label: "BUILD", x: 50, y: 90.2 },
  { label: "TEST", x: 21.6, y: 78.4 },
  { label: "VERIFY", x: 9.8, y: 50 },
  { label: "MERGE", x: 21.6, y: 21.6, cls: "good" },
];

type Feature = {
  idx: string; title: string; copy: string; tags: string[];
  href: string; span: string; full?: boolean;
};

// Every tile describes what is in the application today. A feature that is not yet built is
// listed on /coming-soon (app/coming-soon.ts) and nowhere on this page.
const FEATURES: Feature[] = [
  {
    idx: "01",
    title: "Workflow Studio",
    copy: "Stop re-explaining your process in every PR comment. Draw it once — node canvas, typed DSL, or a plain sentence to the copilot. All three edit the same graph, losslessly.",
    tags: ["visual canvas", "workflow-as-code", "copilot", "dry run"],
    href: "#studio",
    span: "wide",
  },
  {
    idx: "02",
    title: "Model Registry · your keys",
    copy: "Every allowed model is a named alias binding your key to a model id. Swap the key or the model behind it — change nothing else.",
    tags: ["anthropic", "openai-compatible", "ollama"],
    href: "#models",
    span: "",
  },
  {
    idx: "03",
    title: "PR Verification",
    copy: "Stop merging on vibes. Each acceptance criterion in the ticket maps to evidence, gates say whether the pull request is ready, and a person approves the merge.",
    tags: ["evidence matrix", "gates", "human approval"],
    href: "#verify",
    span: "",
  },
  {
    idx: "04",
    title: "Build Farm",
    copy: "Your machines, enrolled with one outbound-only install. The loop checks out its branch and builds and tests it on hardware you own, and the exit code decides the gate.",
    tags: ["your compute", "linux", "macos"],
    href: "#farm",
    span: "",
  },
  {
    idx: "05",
    title: "Build Analyzer",
    copy: "You stopped reading build logs years ago. It reads your build history, shows where duration and reliability shifted, and suggests what to change — with the evidence.",
    tags: ["change points", "suggestions"],
    href: "#analyzer",
    span: "",
  },
  {
    idx: "06",
    title: "Needs You · Slack",
    copy: "Stop alt-tabbing to check the spinner. When a loop needs a person it stops and asks — in the Needs You inbox or in Slack — and carries on when you answer.",
    tags: ["inbox", "slack", "run console"],
    href: "#needs-you",
    span: "",
  },
  {
    idx: "07",
    title: "Insights",
    copy: "Merge rate, cost and cycle time by stage, and where people still step in — computed from run events: live by default, with demo and simulated data labelled as such.",
    tags: ["cycle time", "cost", "interventions"],
    href: "#more",
    span: "",
  },
  {
    idx: "08",
    title: "Issues & Planning",
    copy: "Your GitHub backlog syncs in and is sized XS to XL before anything runs. Describe an outcome in a paragraph and Planning drafts the tickets.",
    tags: ["github", "sizing", "ticket drafts"],
    href: "#more",
    span: "",
  },
  {
    idx: "09",
    title: "Knowledge",
    full: true,
    copy: "Skills you write and facts the loop learns from its own runs — proposed with evidence, confirmed by you.",
    tags: ["skills", "learned facts"],
    href: "#more",
    span: "",
  },
];

const DIVES = [
  {
    id: "studio",
    eyebrow: "WORKFLOW STUDIO",
    title: "Three editors. One graph. Zero drift.",
    copy: "A workflow decides which stages run, which model runs each one and what gates the result. Edit it the way you think; a run pins the version that was published when it was queued.",
    points: [
      { b: "Visual canvas", t: "— stages, branches, and the gate that loops back on failure. The ouroboros, literally." },
      { b: "Workflow-as-code", t: "— a typed DSL, compiled to and from the canvas losslessly." },
      { b: "Copilot", t: "— describe the workflow in a sentence and get a draft to edit." },
      { b: "Dry runs", t: "— rehearse a workflow before it touches a model or a repository." },
    ],
    shot: "/shots/04-workflow-builder.png",
    alt: "The Ouroboros visual workflow builder",
  },
  {
    id: "models",
    eyebrow: "MODEL REGISTRY · ROUTING · YOUR KEYS",
    title: "Route every stage to the model that earns it.",
    copy: "Bring your own keys for Anthropic or any OpenAI-compatible endpoint — or none at all, with local models on an Ollama host.",
    points: [
      { b: "Named aliases", t: "— routes and workflows reference names, never raw model strings." },
      { b: "Per-stage routing", t: "— each stage calls the model its route assigns, with an ordered fallback chain." },
      { b: "Cost caps", t: "— every call is metered against its route's cap." },
      { b: "Provider terms, checked", t: "— a credential whose terms forbid automated use is refused when you connect it." },
    ],
    shot: "/shots/21-model-registry.png",
    alt: "The Ouroboros model registry",
    flip: true,
  },
  {
    id: "farm",
    eyebrow: "BUILD FARM",
    title: "Built and tested on machines you own.",
    copy: "A runner is a small agent you install on your own machines. It dials out to the farm — no inbound ports — and does the building.",
    points: [
      { b: "Outbound-only runners", t: "— native on Linux and Apple-silicon macOS, or as a Linux container." },
      { b: "Real builds", t: "— the run's branch is checked out and built on your runner; the exit code decides the gate." },
      { b: "Failures go back", t: "— a failed build returns the run to an earlier stage with the failing output." },
      { b: "Fleet health", t: "— an inbox alert when a pool with queued builds has no runner online, or a build waits too long for one." },
    ],
    shot: "/shots/11-test-results.png",
    alt: "Ouroboros test results",
  },
  {
    id: "verify",
    eyebrow: "PR VERIFICATION",
    title: "Does the PR do what the ticket says? Prove it.",
    copy: "Gates stand between generated code and your main branch — and the centerpiece is an evidence matrix mapping every acceptance criterion in the issue to something concrete.",
    points: [
      { b: "Evidence, not vibes", t: "— each acceptance criterion is matched to the evidence that supports it." },
      { b: "Gates", t: "— the verification page says which gates are green and which are not." },
      { b: "A person decides", t: "— approval is a gate of its own, and the merge is yours." },
      { b: "Code review", t: "— the shipped Implement workflow follows its pull request with a comment-only review, and a fix round when the review finds something." },
      { b: "Drafts by default", t: "— a new workspace starts in dry-run, so every pull request the loop opens is a draft." },
    ],
    shot: "/shots/12-pr-verification.png",
    alt: "Ouroboros PR verification with the evidence matrix",
    flip: true,
  },
  {
    id: "analyzer",
    eyebrow: "BUILD ANALYZER",
    title: "Your build history has opinions.",
    copy: "You were never going to read every build log. The analyzer reads the history for you and shows what changed.",
    points: [
      { b: "Change points", t: "— where build duration or reliability shifted, and when." },
      { b: "Suggestions with evidence", t: "— what to change, and the builds that say so." },
    ],
    shot: "/shots/18-build-analyzer.png",
    alt: "The Ouroboros build analyzer",
  },
  {
    id: "needs-you",
    eyebrow: "NEEDS YOU · SLACK",
    title: "The loop asks where your team already is.",
    copy: "Stop refreshing the run page. When a loop needs a decision it stops and asks, and it resumes when someone answers.",
    points: [
      { b: "Needs You inbox", t: "— every question a loop is waiting on, in one place." },
      { b: "Slack", t: "— answer the loop's question in the channel instead of watching it." },
      { b: "Run console", t: "— pause, steer or abort a run, or pause it and carry on its branch by hand." },
    ],
    shot: "/shots/19-chatops.png",
    alt: "Ouroboros asking a question in a Slack channel",
    flip: true,
  },
];

const SPEC = [
  { k: "you host", v: "all of it" },
  { k: "you bring", v: "your model keys" },
  { k: "you queue", v: "the issue" },
  { k: "you get", v: "a draft pull request" },
];

const REPO_URL = "https://github.com/NobuData/ouroboros";

const MARQUEE = "PULL → SIZE → PLAN → CODE → BUILD → TEST → VERIFY → MERGE → ";


export default function Home() {
  const seq = MARQUEE.repeat(4);
  return (
    <>
      <header className="topbar">
        <div className="topbar-in">
          <a className="brand" href="#top">
            <ThemedLogo name="mark" width={55} height={34} />
            <span>OURO<b>BOROS</b></span>
          </a>
          <nav className="topnav" aria-label="Site">
            <a href="#rc1">RC1</a>
            <a href="#loop">The Loop</a>
            <a href="#features">Features</a>
            <a href="#studio">Studio</a>
            <a href="#models">Models</a>
            <a href="#lite">Lite</a>
            <a href="#compare">Compare</a>
            <a href="#self-hosted">Self-hosted</a>
            <Link href="/coming-soon">Coming soon</Link>
          </nav>
          <a className="btn primary sm" href={DOCS_URL} style={{ marginLeft: 12 }}>
            Read the docs
          </a>
          <ThemeToggle />
        </div>
      </header>

      <main id="top">
        {/* hero */}
        <section className="hero wrap">
          <ThemedLogo
            name="mark"
            className="hero-mark rise"
            alt="The Ouroboros circuit snake, looped into an infinity symbol"
            width={505}
            height={311}
            priority
          />
          <ReleasePill />
          <span className="eyebrow rise d1">ouroboros.build — autonomous development loops</span>
          <h1 className="rise d2">
            <RotatingHeadline />
          </h1>
          <p className="lede rise d3">
            Sizes the work, writes the code, builds on your hardware and opens a draft
            pull request with the evidence. You review and merge.{" "}
            <strong>That&rsquo;s the point.</strong>
          </p>
          <div className="hero-cta rise d4">
            <a className="btn primary" href={DOCS_URL}>Host it yourself</a>
            <a className="btn ghost" href="#lite">Or start with Ouroboros Lite ↓</a>
            <a className="btn ghost" href="#compare">See how it compares ↓</a>
          </div>
          <ReferenceRunStats />
        </section>

        {/* marquee */}
        <div className="marquee" aria-hidden="true">
          <div className="marquee-in">
            {seq}<b>{"↺ "}</b>{seq}<b>{"↺ "}</b>
          </div>
        </div>

        {/* positioning */}
        <section className="focus" id="focus">
          <div className="wrap">
            <div className="focus-grid">
              <div className="focus-copy reveal">
                <span className="eyebrow">What Ouroboros is</span>
                <h2>
                  Other tools rent you an agent in their cloud.{" "}
                  <em>Ouroboros is the whole loop, on your side of the firewall.</em>
                </h2>
                <p>
                  Queue an issue from your backlog. A published workflow drives a model
                  through planning and implementation, your own runner builds the change,
                  and a draft pull request opens for you to review.
                </p>
                <p>
                  The control plane, the build farm and the model keys are all yours.
                </p>
                <p className="focus-kicker">
                  Nothing merges until a person says so.{" "}
                  <strong>That&rsquo;s the default.</strong>
                </p>
              </div>
              <dl className="focus-spec reveal">
                {SPEC.map((s) => (
                  <div key={s.k}>
                    <dt className="k">{s.k}</dt>
                    <dd className="v">{s.v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </section>

        {/* the loop */}
        <section className="section" id="loop">
          <div className="wrap">
            <div className="section-head">
              <span className="eyebrow">The Loop</span>
              <h2>Issue in. Pull request out. Again.</h2>
              <p>
                Eight stages, and the honest part: when a build fails, the loop bites its own
                tail — back to code with the failing output, for another attempt. Nobody
                re-runs anything. Nobody stares at a spinner. Today the loop stops at a draft
                pull request, and the last stage — the merge — is a person&rsquo;s.
              </p>
            </div>
            <div className="loop-grid">
              <div className="ring reveal" role="img" aria-label="The Ouroboros loop: pull, size, plan, code, build, test, verify, merge — with failed gates returning to code">
                <svg viewBox="0 0 560 560" aria-hidden="true">
                  <defs>
                    <linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#3dd6f5" stopOpacity="0.9" />
                      <stop offset="55%" stopColor="#1793c4" stopOpacity="0.55" />
                      <stop offset="100%" stopColor="#3dd6f5" stopOpacity="0.9" />
                    </linearGradient>
                  </defs>
                  <circle cx="280" cy="280" r="225" fill="none" stroke="url(#ringGrad)" strokeWidth="2" opacity="0.85" />
                  <circle cx="280" cy="280" r="225" fill="none" stroke="#3dd6f5" strokeWidth="7" opacity="0.08" />
                  <path d="M174,386 A150,150 0 0 0 386,386" fill="none" stroke="#1793c4" strokeWidth="1.6" strokeDasharray="6 6" opacity="0.9" />
                </svg>
                {STAGES.map((s) => (
                  <span
                    key={s.label}
                    className={`stage ${s.cls ?? ""}`}
                    style={{ left: `${s.x}%`, top: `${s.y}%` }}
                  >
                    {s.label}
                  </span>
                ))}
                <span className="fail-note" style={{ left: "50%", top: "72.5%" }}>fail ↺ back to code</span>
                <div className="ring-center">
                  <ThemedLogo name="mark" width={505} height={311} style={{ width: "62%", height: "auto" }} />
                  <div className="cap">the loop bites its tail</div>
                </div>
              </div>
              <div className="loop-copy reveal">
                <div className="step">
                  <span className="n">PULL · SIZE</span>
                  <h3>It reads your backlog so you don&rsquo;t have to.</h3>
                  <p>Issues sync from your GitHub repository and are sized XS to XL. You choose which ones to queue, from the Issues tab.</p>
                </div>
                <div className="step">
                  <span className="n">PLAN · CODE · BUILD · TEST</span>
                  <h3>Real work on real hardware.</h3>
                  <p>The model each stage&rsquo;s route assigns writes the change in a workspace of its own; your own build farm checks it out, builds it and runs the suite.</p>
                </div>
                <div className="step">
                  <span className="n">VERIFY · MERGE</span>
                  <h3>Reviewed on evidence, not optimism.</h3>
                  <p>An evidence matrix sets the pull request against what the ticket asked for, and gates say whether it is ready. The loop opens the pull request as a draft; a person approves and merges.</p>
                  <p className="loop-qualifier">The loop stops at a draft pull request: dry-run is on by default, and a person decides the merge.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* what is new in the release */}
        <ReleaseSection />

        {/* product shot */}
        <section className="wrap reveal" style={{ paddingBottom: 96 }}>
          <div className="frame crop">
            <div className="chrome">
              <i /><i /><i />
              <span className="url">app.ouroboros.build — mission control</span>
            </div>
            <Image src="/shots/02-dashboard.png" alt="The Ouroboros dashboard: live loops, queue, merge rate, and spend" width={1600} height={1200} />
          </div>
          <p className="demo-cap">Demo workspace — illustrative data, not measured results.</p>
        </section>

        {/* features */}
        <section className="section" id="features" style={{ paddingTop: 0 }}>
          <div className="wrap">
            <div className="section-head center">
              <span className="eyebrow">Everything the loop needs</span>
              <h2>Nine systems. One turning wheel. All in the box today.</h2>
            </div>
            <div className="bento">
              {FEATURES.map((f) => (
                <a key={f.idx} className={`tile reveal ${f.span} ${f.full ? "full" : ""}`} href={f.href}>
                  <span className="idx">{f.idx}</span>
                  <h3>{f.title}</h3>
                  <p>{f.copy}</p>
                  <span className="tags">
                    {f.tags.map((t) => (
                      <span key={t} className="tag">{t}</span>
                    ))}
                  </span>
                  <span className="go">Learn more →</span>
                </a>
              ))}
            </div>
          </div>
        </section>

        {/* deep dives */}
        <section className="wrap">
          {DIVES.map((d) => (
            <div key={d.id} className={`dive ${d.flip ? "flip" : ""}`} id={d.id}>
              <div className="dive-copy reveal">
                <span className="eyebrow">{d.eyebrow}</span>
                <h3>{d.title}</h3>
                <p>{d.copy}</p>
                <ul>
                  {d.points.map((p) => (
                    <li key={p.b}><span><b>{p.b}</b> {p.t}</span></li>
                  ))}
                </ul>
              </div>
              <div className="dive-shot reveal">
                <div className="frame">
                  <div className="chrome">
                    <i /><i /><i />
                    <span className="url">app.ouroboros.build</span>
                  </div>
                  <Image src={d.shot} alt={d.alt} width={1600} height={1200} />
                </div>
                <p className="demo-cap">Demo workspace — illustrative data.</p>
              </div>
            </div>
          ))}
        </section>

        {/* Ouroboros Lite: the loop as a command-line tool */}
        <LiteSection />

        {/* how it compares */}
        <CompareSection />

        {/* the rest, in brief */}
        <section className="section" id="more" style={{ paddingTop: 72 }}>
          <div className="wrap">
            <div className="section-head center">
              <span className="eyebrow">And the instruments around it</span>
              <h2>Measure it. Steer it. Plan with it.</h2>
            </div>
            <div className="bento">
              {[
                { shot: "/shots/15-insights.png", cap: "Insights — merge rate, cost and cycle time by stage", alt: "Ouroboros insights dashboard" },
                { shot: "/shots/20-workflow-copilot.png", cap: "Workflow Copilot — draft a workflow, then rehearse it", alt: "Ouroboros workflow copilot and dry run" },
                { shot: "/shots/08-build-farm.png", cap: "Build farm — pools, logs and runner enrollment", alt: "Ouroboros build farm" },
              ].map((m) => (
                <div key={m.shot} className="tile reveal" style={{ padding: 0, overflow: "hidden" }}>
                  <Image src={m.shot} alt={m.alt} width={1600} height={1200} style={{ display: "block" }} />
                  <p style={{ padding: "14px 18px 18px", flex: "none" }} className="mono">{m.cap}</p>
                </div>
              ))}
            </div>
            <p className="demo-cap">Screenshots show a demo workspace — illustrative data, not measured results.</p>
          </div>
        </section>

        {/* self-hosted & governed */}
        <section className="ent section" id="self-hosted">
          <div className="wrap">
            <div className="section-head center">
              <span className="eyebrow">Self-hosted</span>
              <h2>Autonomy that stays inside your walls.</h2>
              <p>
                You run the whole stack from published Docker images: the application, the
                gateway, the engine, the database schema on standard Postgres, and the runners. Nothing is held anywhere else.
              </p>
            </div>
            <div className="ent-grid">
              <div className="ent-card reveal">
                <h4>Your hardware, your models</h4>
                <p>Builds run on runners you enroll. Inference goes to the provider you chose with your own key — or stays on a local Ollama host.</p>
              </div>
              <div className="ent-card reveal">
                <h4>Safe by default</h4>
                <p>New workspaces start in dry-run: every pull request is a draft and nothing merges. A live run needs a person&rsquo;s confirmation and respects a concurrency ceiling.</p>
              </div>
              <div className="ent-card reveal">
                <h4>Governance in one place</h4>
                <p>Tenancy, roles, audit logging and provider-terms checks live in a single gateway, and credentials are sealed in a vault.</p>
              </div>
            </div>
            <div className="ent-badges">
              <span className="tag">Apache-2.0</span>
              <span className="tag">Self-hosted control plane</span>
              <span className="tag">Self-hosted runners</span>
              <span className="tag">Bring your own keys</span>
              <span className="tag">Dry-run by default</span>
            </div>
          </div>
        </section>

        {/* final cta */}
        <section className="cta wrap" id="cta">
          <ThemedLogo name="lockup" alt="Ouroboros — Infinity in Autonomy" width={571} height={443} />
          <h2>Your Build Automation Tool, designed for the future, available now.</h2>
          <p>
            Host it yourself from the published images. Draft pull requests only: a person
            reviews and merges.
          </p>
          <div className="hero-cta">
            <a className="btn primary" href={DOCS_URL}>Read the docs</a>
            <a className="btn ghost" href={REPO_URL} target="_blank" rel="noopener">Source on GitHub</a>
            <Link className="btn ghost" href="/lite">Try Ouroboros Lite</Link>
            <Link className="btn ghost" href="/coming-soon">What&rsquo;s coming soon</Link>
            <a className="btn ghost" href="https://www.youtube.com/@OuroborosBuild" target="_blank" rel="noopener">Explore our YouTube</a>
          </div>
        </section>
      </main>

      <footer>
        <div className="foot">
          <div>
            <a className="brand" href="#top">
              <ThemedLogo name="mark" width={55} height={34} />
              <span>OURO<b>BOROS</b></span>
            </a>
            <RotatingTagline />
            <p className="blurb">
              Autonomous development loops: issue in, draft pull request out.
              On your models, your build farm, your rules.
            </p>
          </div>
          <div>
            <h5>Product</h5>
            <ul>
              <li><a href="#loop">The Loop</a></li>
              <li><a href="#studio">Workflow Studio</a></li>
              <li><a href="#models">Models &amp; your keys</a></li>
              <li><a href="#farm">Build Farm</a></li>
              <li><a href="#verify">PR Verification</a></li>
              <li><Link href="/lite">Ouroboros Lite</Link></li>
            </ul>
          </div>
          <div>
            <h5>Intelligence</h5>
            <ul>
              <li><a href="#analyzer">Build Analyzer</a></li>
              <li><a href="#needs-you">Needs You &amp; Slack</a></li>
              <li><a href="#more">Insights</a></li>
              <li><a href="#more">Planning</a></li>
              <li><a href="#more">Knowledge</a></li>
            </ul>
          </div>
          <div>
            <h5>Project</h5>
            <ul>
              <li><a href="#self-hosted">Self-hosted</a></li>
              <li><a href="#compare">How it compares</a></li>
              <li><Link href="/coming-soon">Coming soon</Link></li>
              <li><Link href="/coming-soon#pricing">Pricing — coming soon</Link></li>
              <li><a href={DOCS_URL} target="_blank" rel="noopener">Docs</a></li>
              <li><a href={`${REPO_URL}/blob/main/docs/SECURITY_MODEL.md`} target="_blank" rel="noopener">Security model</a></li>
            </ul>
          </div>
        </div>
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
