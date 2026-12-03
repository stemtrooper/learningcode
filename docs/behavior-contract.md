# TLC Behavior Contract

**Status:** Phase 0 draft, 2026-12-03.
**Purpose:** the student-facing behavior that must survive an engine change.
This is the spec for the OpenCode spike and the parity build; it is not an
implementation plan.

**How to use it**

- **P0** — must pass in the Phase 1 spike and the first OpenCode release. Any
  P0 failure is a go/no-go blocker. The P0 set mirrors the six spike behaviors:
  login, quota, seats, Plan/Build, pacing and the helpers gate, plus install,
  safety, undo and failure UX.
- **P1** — must pass before the term-boundary switch (parity), but may land
  after the spike.
- **P2** — deferred past the first release (currently the phone surface and
  niche providers). A regression here is accepted by decision, not by accident.
- Fill the **Spike** column with `Pass`, `Partial`, `Fail` or `N/A`, plus one
  sentence. An engine-specific mechanism is allowed to differ; the acceptance
  criterion is the behavior, not the current implementation.
- The existing test suite is the evidence; keep the assertions, rewrite the
  harness.
- **Spike depth:** the deep checks are `AUTH-1`, `SPARK-1`, `SPARK-2`,
  `SPARK-4`, `PLAN-1`, `PLAN-3`, `PLAN-4`, `PACE-2`, `PACE-3` and `HELP-3` —
  a real end-to-end run against Spark. The other P0 rows are smoke tests that
  must not regress.

**Owners:** `L` launcher/installer, `E` engine, `P` TLC plugin, `C` client.

**Evidence map:** `learningcode.test.mjs` (launcher/config), `approval*.test.mjs`
(safety), `plan-*.test.mjs` (Plan/Build), `pace*.test.mjs` (pacing),
`subagent-*.test.mjs` (helpers), `remote-*.test.mjs` (phone),
`*provider*.test.mjs` / `river` / `explabs` / `commandcode` / `orcarouter`
(providers), `settings` / `theme` / `doctor` / `changelog` / `testrun`
(config and UI). The suite is 451 tests, with 3 opt-in/skipped.

---

## A. Install, startup and identity

| ID | Contract | Acceptance | Owner | P | Spike |
|---|---|---|---|---|---|
| INS-1 | One-command install | macOS/Linux one-liner and Windows PowerShell path install into a user-owned prefix; no `sudo`, no root. `learningcode --version` prints the package version. | L | P0 | |
| INS-2 | Node floor | Node ≥22.19.0 is enforced before anything else runs, with a plain upgrade instruction. The installer fetches a private LTS only when the system Node is too old. | L | P0 | |
| INS-3 | Platform coverage | macOS, Linux, Windows and Termux install paths are documented and tested where supported. | L | P0 | |
| INS-4 | No network on the startup path | The Spark reachability preflight is bounded (≤350ms); a slow network never holds the prompt. | L | P0 | |
| INS-5 | Own config, no telemetry | Everything lives under `~/.learningcode/agent`; no telemetry is sent by learningcode. | L/P | P0 | |
| INS-6 | TLC identity | The TLC theme, banner/wordmark and tab-title folder are visible at startup. Exact art may adapt; the brand must not disappear. | P/C | P1 | |
| INS-7 | Launcher and config isolation | One command starts the TUI or Desktop with TLC-Spark and the TLC config; a student's project cannot change the model, provider or plugins. | L | P0 | Pass (prototype) — `--stub` and `--headless` used TLC-Spark; `OPENCODE_CONFIG` + `OPENCODE_DISABLE_PROJECT_CONFIG=1` hid the project's `stub-other` provider. |

## B. Authentication and providers

| ID | Contract | Acceptance | Owner | P | Spike |
|---|---|---|---|---|---|
| AUTH-1 | Spark token login | `learningcode --login` prompts without echo, accepts only a `spark_live_`-shaped token, stores it owner-only, and never prints it again. | L | P0 | Pass — the spike launcher's `--login` stored a new token without echo; the real prompt then succeeded. |
| AUTH-2 | Token check | `/spark-login` says whether the token is accepted, and gives the exact fix when it is not. A pasted token is never accepted into the chat input. | P | P0 | |
| AUTH-3 | Rejected token | A 401 says the token was probably rotated, names `/spark-login`, and points at `learningcode --login`. No stack. | P | P0 | Partial — the launcher preflight prints "Your Spark token was rejected. Run `learningcode-spike --login`..." (real 401 verified); `/spark-login` is not ported. |
| AUTH-4 | Token never leaves | The Spark token is only sent to Spark; it is redacted from logs, phone frames, helper output and errors. | L/P | P0 | |
| AUTH-5 | Non-Spark bypass | Any `--model` outside `tlc-spark/` skips the Spark token and health check, and says so only if `--token` was supplied. | L | P0 | |
| AUTH-6 | Provider logins | River (`rv_`), ExpLabs (`xpl_`), CommandCode, OrcaRouter (`sk-orca-`) and TokenHarbor (`thk_`) can be stored with `--login-provider` or `/login`; only logged-in providers appear in `/model`. | L/P | P1 | |

## C. Spark quota, seats and limits

| ID | Contract | Acceptance | Owner | P | Spike |
|---|---|---|---|---|---|
| SPARK-1 | `/quota` | Shows today's spend and remaining allowance; an unreachable Spark gives a plain reason, never a hang. | P | P0 | Pass — stub (125k/250k) and real Spark (`23,889 tokens used, unlimited`). |
| SPARK-2 | Quota states | `unlimited`, `no daily token cap`, `AI off`, and exhausted quota each read as distinct plain words; a missing limit is never shown as zero. | P | P0 | |
| SPARK-3 | Weekly reset | The nearly-out warning names the weekly reset (Friday 00:00), computed and never in the past. | P | P1 | |
| SPARK-4 | `/seats` | Always answers; a full seat list shows queue position without inventing an ETA. | P | P0 | Pass — real Spark `/v1/queue`: `0/120 in use, 120 free, 0 waiting`. Endpoint corrected from `/me/seats`. |
| SPARK-5 | One generation | Spark's one-active-generation rule is respected; a 429 says to stop the running turn, not a retry loop. | E/P | P0 | Partial — the second concurrent run got "You already have a generation running", but OpenCode retried attempts 2/3 and both completed. |
| SPARK-6 | Timeouts | Spark calls time out in seconds and say what died; a slow call never hangs the TUI. | E/P | P0 | |
| SPARK-7 | Base URL | `--base-url` and `LEARNINGCODE_SPARK_BASE_URL` retarget the provider without clobbering student edits. | L | P1 | |

## D. Sessions, models and scope

| ID | Contract | Acceptance | Owner | P | Spike |
|---|---|---|---|---|---|
| SESS-1 | Continue | `learningcode -c` continues the last conversation; the quit line explains how to resume. | E/L | P0 | |
| SESS-2 | Model switch | `/model` switches models; only reachable models appear; the footer shows the active model. | P/C | P0 | |
| SESS-3 | Model scope | First launch scopes the picker to logged-in providers; a provider added later is folded in once; unchecked models are never re-added. | L/P | P1 | |
| SESS-4 | Non-interactive | `-p`, `--mode json`, `--list-models`, `--show-config` work without a token when the model is not Spark. | L | P1 | |
| SESS-5 | Working folder | The current folder appears in the tab title and footer, abbreviated to `~` only at home. | P/C | P1 | |

## E. Plan/Build curriculum

| ID | Contract | Acceptance | Owner | P | Spike |
|---|---|---|---|---|---|
| PLAN-1 | Mode toggle | `shift+tab` and `/plan` toggle Plan/Build. Plan hides writer tools and blocks edits; readers and safe shell still work. | P | P0 | Pass — the context hook removes `edit`/`write` in plan; `shell` remains. |
| PLAN-2 | Templates | `/plan explain-bug [about]` and `/plan implement-fn [about]` enter Plan with a teaching-shaped prompt; an unknown template is refused with the real names. | P | P1 | |
| PLAN-3 | Checklist | `/todo add`, `/todo done`, `/todo clear`, `/todos`, `[DONE:n]` markers and the plan header produce one checklist; invalid input never throws. | P | P0 | Pass — add/done/todos via the API; `[DONE:n]` markers not yet parsed. |
| PLAN-4 | Approve | `/approve` carries the checklist into Build and records approval. | P | P0 | Pass — `/approve` switches to build; the agent's system message confirms the switch. |
| PLAN-5 | Strict preset | `/plan strict on` locks Build until a plan exists and is approved; `/plan strict off` turns it off. Off by default; a lab may pin it with `LEARNINGCODE_PLAN_STRICT=1`. | P | P1 | Pass — strict build drops `edit`/`write` until `/approve`. Env pin not ported. |
| PLAN-6 | Persistence | The checklist and approval survive `-c`; the session resumes in Build with progress intact. | P/E | P1 | |
| PLAN-7 | Footer counts | The footer shows `PLAN n/m` / `BUILD n/m ✓` and hides the widget on narrow screens. | C | P1 | |

## F. Quota pacing

| ID | Contract | Acceptance | Owner | P | Spike |
|---|---|---|---|---|---|
| PACE-1 | `/pace` | Shows about how many steps remain today, rounded down, with no dollars on Spark. | P | P0 | |
| PACE-2 | Reserve | `/pace reserve N` holds N steps back; `/pace reserve off` lifts it instantly. The reserve is student-owned and off by default. | P | P0 | Pass — `/pace reserve 3` and `20` via the API; state persists per session. |
| PACE-3 | Stop | At the reserve, the agent stops before file changes but may still read and run safe read-only shell. The stop is checkpointed and `/undo` still works. | P/E | P0 | Pass — at reserve `rm -rf` is refused (`executed:false`) and `git status` runs; plan blocks destructive shell too. |
| PACE-4 | Pin | `LEARNINGCODE_PACE_RESERVE` is a floor: a lab may raise the reserve, never impose one the student cannot lift. | P | P1 | |
| PACE-5 | Honesty | A fresh session uses a conservative default; no limit / exempt / AI off read as text, never as `0 steps`. | P | P0 | |

## G. Helpers (sub-agents)

| ID | Contract | Acceptance | Owner | P | Spike |
|---|---|---|---|---|---|
| HELP-1 | Tool | A model-only `subagent` tool supports `single`, `parallel` and `chain`; no `/` command. | P/E | P0 | |
| HELP-2 | Agents | Exactly four shipped helpers: `scout`, `reviewer`, `planner`, `worker`; only `worker` writes and runs shell. No project-local agent injection. | P | P1 | |
| HELP-3 | Spark gate | On Spark the tool is hidden at session start and refused at call time; a per-agent model that lands on Spark refuses the whole run. | P/E | P0 | Pass — `subagent` is removed on Spark; a forced call is refused ("Helpers are off..."); `stub-other` allows it and returns a child result. |
| HELP-4 | Undo | A helper's file edits are journalled into the parent session; `/undo` restores them. | P/E | P1 | |
| HELP-5 | Student view | One line per helper (`🔎 scout is working…`, `✓ scout: found 4 files`), full result via `Ctrl+O`, no usage/cost/exit codes. | C | P1 | |
| HELP-6 | Limits | Concurrency and result size are bounded; too many helpers is refused before spawning. | P | P1 | |

## H. Safety, approval and undo

| ID | Contract | Acceptance | Owner | P | Spike |
|---|---|---|---|---|---|
| SAFE-1 | Approval | Destructive commands prompt before running; ordinary commands do not. Without a UI, a destructive command is blocked, never silently allowed. | E/P | P0 | |
| SAFE-2 | Compound dangers | A compound command shows every danger it carries, not just the first. | P/E | P1 | |
| SAFE-3 | Always allow | "Always allow" remembers the kind of danger, not the exact command text, and is idempotent. | P | P1 | |
| SAFE-4 | Prompt clarity | Long commands are truncated so Yes/No and the Enter hint stay visible. | C | P0 | |
| SAFE-5 | Undo restore | `/undo` lists what it will restore/remove, restores tracked and untracked files, removes created files, and cancels cleanly. | E/P | P0 | Pass — the TUI `/undo` lists `D created.txt`, `M tracked.txt`, `M untracked.txt`, restores them, and offers `/redo`; stage/commit/clear also pass via API. |
| SAFE-6 | Undo scope | `/undo` only touches files inside the project and never follows an absolute path out of it. | E/P | P0 | Pass — ignored and outside files are untouched; the staged list contains only the turn's files. |
| SAFE-7 | No work lost | A dropped network, a crash or a restart does not lose the transcript or checklist; resume confirms the restore. | E/P | P0 | |

## I. UI, footer and notifications

| ID | Contract | Acceptance | Owner | P | Spike |
|---|---|---|---|---|---|
| UI-1 | Theme | `tlc-dark` / `tlc-light` are the default; an explicit `--use-theme` / `LEARNINGCODE_THEME` wins; a student's edit is never overwritten. | P/C | P1 | |
| UI-2 | Banner tiers | Full art at 99+ columns, condensed at 51+, wordmark below; nothing is clipped. | C | P1 | |
| UI-3 | Footer quota | A bar plus `used / limit today`, or `unlimited` / `no daily token cap`, without a second network call. | C/P | P0 | Pass — the TUI renders `TLC · 50%` at 51 columns. |
| UI-4 | Footer context | Active model, session spend (off Spark), working folder, plan counts and pace estimate appear where width allows; narrow tiers drop segments in a fixed order. | C | P1 | |
| UI-5 | Activity | A running turn shows what is happening; a handled command settles quietly; a dropped connection shows reconnecting, not stale activity. | C/E | P1 | |
| UI-6 | Done sound | One chime per settled turn, terminal only, never for a command. | C | P2 | |
| UI-7 | Onboarding | First bare interactive launch gets the 5-minute tour; `--no-intro` opts out; `/intro` replays it; a typed prompt is never hijacked. | P | P1 | |
| UI-8 | Desktop surface | The desktop app shows a TLC quota pill, a session-header badge and a quota panel; the panel refreshes without leaving the session. | P/C | P1 | Pass — OpenCode Desktop 2.4.1 rendered the TLC quota panel, pill and header (`notes/gui-desktop.png`). |
| UI-9 | GUI data path | The desktop GUI reads quota through the server RPC; the renderer never holds the Spark token or base URL. | P/E | P1 | Pass — `POST /api/rpc/tlc.spike/status` and `@opencode/client` both return `TLC · 50% · 125k / 250k today`; the GUI bundle calls `ctx.client.rpc(TlcQuota).status({})`. |

## J. Failure UX

| ID | Contract | Acceptance | Owner | P | Spike |
|---|---|---|---|---|---|
| FAIL-1 | One sentence | A student sees what happened, what to do, and how long to wait; never a stack trace. `LEARNINGCODE_DEBUG=1` may reveal one for a developer. | L/E/P | P0 | |
| FAIL-2 | Known states | Token rejected, AI off, no seats, quota exhausted, no network, missing runtime and remote down each have a dedicated message. | L/P | P0 | Partial — token rejected has a dedicated message; the other states are not ported. |
| FAIL-3 | No invented waits | Seat queue position is shown; an ETA is not invented. | P | P1 | |
| FAIL-4 | Survivability | An unwritable agent folder, a corrupt checklist and a malformed settings file do not stop startup. | L/E | P1 | |
| FAIL-5 | Doctor | `learningcode doctor` is read-only, never prints a key, and `--fix` clears only a rejected token cache. | L | P1 | |
| FAIL-6 | Remote failure | A missing tunnel, bad relay or expired link says what failed and how to recover. | L | P2 | |

## K. Phone / remote (deferred past the first release)

| ID | Contract | Acceptance | Owner | P | Spike |
|---|---|---|---|---|---|
| REM-1 | Start | `learningcode remote` prints a QR and a text link; `--resume` continues the project's last conversation. | L | P2 | |
| REM-2 | Security | Nothing is exposed inbound; the phone link is a per-session password; `rotate` invalidates old links; tokens are stored as salted hashes. | L/E | P2 | |
| REM-3 | Parity | Every command (`/quota`, `/seats`, `/plan`, `/todo`, `/todos`, `/approve`, `/undo`) works from the phone and settles the turn. | P/C | P2 | |
| REM-4 | Streaming | Messages stream, tool runs show as one line each, and a message typed mid-turn queues behind the answer. | E/C | P2 | |
| REM-5 | Models | The phone sees exactly the models the computer offers, and cannot select one it did not offer. | P/L | P2 | |
| REM-6 | Resilience | A dropped socket reconnects with backoff; history replays; a flood is rate-limited. | L/E | P2 | |
| REM-7 | Relay | `learningcode remote-server` runs a registry-only relay, binds loopback by default, and trusts `x-forwarded-for` only from a local proxy. | L | P2 | |

## L. Config, upgrades and notices

| ID | Contract | Acceptance | Owner | P | Spike |
|---|---|---|---|---|---|
| CFG-1 | Config location | All state is under `~/.learningcode/agent` (or `LEARNINGCODE_DIR`); `--show-config` prints resolved paths and the token source, never the token. | L | P0 | Partial — the spike uses `~/.learningcode-spike` and `--print-config`; the production path is still `~/.learningcode/agent`. |
| CFG-2 | Environment | `LEARNINGCODE_TOKEN`, `LEARNINGCODE_SPARK_BASE_URL`, `LEARNINGCODE_PI_FLAGS` and the provider keys behave as documented. | L | P1 | |
| CFG-3 | Upgrades preserve edits | A theme or model edit is never overwritten by an upgrade; provider entries merge rather than replace. | L | P1 | |
| CFG-4 | Changelog | A new version shows its notice once, after the banner; a downgrade or re-run does not repeat it. | L/P | P1 | |
| CFG-5 | Version consistency | The version in `package.json` has a matching changelog entry. | L | P1 | |
| CFG-6 | Quiet startup | Pi's own header is suppressed; an explicit `quietStartup` setting or `--verbose` is respected. | L | P1 | |

## M. Provider behaviour

| ID | Contract | Acceptance | Owner | P | Spike |
|---|---|---|---|---|---|
| PROV-1 | Spark default | TLC-Spark is the default and is always offered, even with no key. | L | P0 | |
| PROV-2 | Custom providers | Any OpenAI-compatible `--model` works without a Spark token; the provider config is not clobbered. | L | P0 | |
| PROV-3 | Provider catalog | A login writes the documented endpoint, key env and model list into `models.json`; an existing entry is merged. | L | P1 | |
| PROV-4 | Live catalogs | ExpLabs and OrcaRouter fetch their live catalogue at login and cache it for offline launch; a failure falls back instead of breaking login. | L | P1 | |
| PROV-5 | No silent Zen | OpenCode Zen is excluded unless `LEARNINGCODE_ALLOW_ZEN=1`, because it bills per token. | L | P1 | |
| PROV-6 | Vendor ids | Slash-containing model ids (`deepseek/...`, `orcarouter/openai/...`) survive the picker and the wire. | L | P1 | |
| PROV-7 | Auth precedence | A stored key or its environment variable counts as logged in; a saved key is never shown again. | L | P1 | |

---

## N. Capabilities outside this contract

These have their own plans and ship on Pi first:

- **CAD** — [plan-cad.md](plan-cad.md). P1 for the first OpenCode release.
- **DeepSeek Harness bridge** — [plan-harness.md](plan-harness.md). P1.

## O. Engine-specific adaptations

The spike may satisfy a criterion with a different mechanism. These are the
allowed substitutions, and the acceptance is the behavior, not the mechanism:

| Current (Pi) | Allowed on OpenCode | Must not change |
|---|---|---|
| ASCII banner extension | TUI slot, theme header, or wordmark | TLC identity is visible at startup and in the tab title |
| Footer extension | TUI `home.footer` / prompt status slot | The data: quota, model, folder, plan counts, pace |
| `extensions/plan-mode.ts` | OpenCode Plan agent + plugin commands/hooks | Plan hides writers; strict gate; checklist persistence |
| `extensions/approval.ts` | OpenCode permissions + plugin policy | Destructive actions prompt; no UI means block |
| `lib/undo-journal` | OpenCode snapshots + plugin scope rules | `/undo` restores project files and lists what it will do |
| Custom helper journal | Native subagents + parent journal | Spark gate; shipped-only; `/undo` covers helper edits |
| Pi RPC remote bridge | OpenCode server/client | Deferred; parity when the phone returns |

## P. Open questions for the spike

1. Can a plugin hide or scope a tool per session (for the Spark helper gate), or
   is that engine-only?
2. Does a tool-before hook exist for the pacing stop, or must it wrap `execute`?
3. Do OpenCode snapshots cover untracked files and created files the way
   `/undo` does, and can the plugin restrict them to the project?
4. Can the TUI slot carry the footer at every width tier without replacing the
   whole status row?
5. Can the GUI plugin render the TLC panels (quota, plan, diffs, history) in
   OpenCode Desktop, and how much of the shell is themeable?
6. Can the Spark provider be configured without a network call at startup, and
   does it honor the 32K/8K limits and the 429 shape?
7. What is the smallest launcher that pins OpenCode, writes the TLC config, and
   starts the TUI or Desktop without a global install?
