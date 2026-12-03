# Multi-surface plan — terminal and desktop on one engine

**Status:** proposed. Decisions locked 2026-12-03; Phase 1 not started.
**Decision:** target **OpenCode as the long-term engine**, keep the Pi client
shipping, and gate the migration on a time-boxed spike.
**Audience:** TLC product and engineering.

**Decisions locked 2026-12-03:**

- Desktop is **OpenCode Desktop + a TLC GUI plugin**. A custom desktop app is
  not planned.
- The first OpenCode release ships **terminal + desktop only**. Web and phone
  are deferred.
- Existing Pi conversations are **not migrated**. The switch happens at a term
  boundary, and the Pi client remains readable for the old archive.

Related: [plan-cad.md](plan-cad.md), [plan-harness.md](plan-harness.md),
[plan-0.8.md](plan-0.8.md).

---

## 1. Why multi-surface changes the decision

DSH and text-to-cad do **not** require an engine change. The earlier conclusion
stands: the DSH bridge is a headless process, and CAD is a CLI plus skills; both
work on Pi.

Multi-surface is different. It is a statement about the product's shape:

- some students will use a terminal;
- some will use a desktop app;
- the same student may switch between them;
- both must see the same sessions, models, quota, plans and safety rules.

Pi is TUI-first. It has an RPC mode, and `learningcode remote` proves a client
can drive it, but Pi does not ship a server API, a desktop client, or a web
client. Building those on top of Pi means owning a protocol and a UI layer that
Pi does not provide.

OpenCode is built the other way round: a server owns sessions, tools,
permissions and models; the TUI, desktop, SDK and web clients are surfaces over
that server. It also has native subagents, snapshots/undo, permissions,
worktrees, skills and a plugin API with server, TUI and GUI parts.

For a multi-surface product, that is the more natural foundation.

The catch is that learningcode's value is not the engine. It is the TLC layer:
Spark auth and quota, seat awareness, student language, Plan/Build curriculum,
pacing, helpers, undo, onboarding and remote. That layer must be rebuilt on any
new engine, and that is the real cost of this decision.

---

## 2. Options

### A. Stay on Pi, build a desktop client over RPC

- Keep every shipped feature and all 451 tests.
- Build a desktop shell (Tauri or Electron) on the same RPC bridge that
  `learningcode remote` uses.
- Lowest risk, fastest desktop.
- Cost: Pi's RPC is not a full server API. Session list, model switching,
  diffs, attachments, permissions and multi-client sync may need protocol work.
  We would be extending an interface Pi did not design for this.

### B. Move the engine to OpenCode, ship TLC as a plugin

- Use OpenCode's server, client, TUI, desktop and SDK.
- Implement the TLC layer as a plugin package with server, TUI and GUI parts:
  Spark provider, `/quota`, `/seats`, theme/footer, Plan/Build, pacing,
  helpers, permissions, telemetry.
- Best long-term fit for terminal + desktop + (later) web/phone.
- Cost: a real rewrite of the TLC layer, plus a migration for sessions,
  installs and tests. OpenCode V2 is also moving.

### C. Two engines

- Pi for terminal, OpenCode for desktop.
- Ships both surfaces sooner, but duplicates the TLC layer and guarantees drift
  in quota, plans, safety and messages. Reject unless the desktop is a
  throwaway prototype.

### D. OpenCode Console as the control plane

- Console already sets up Pi, DeepSeek Harness, Claude Code and Codex as
  harnesses, with workspace policies, MCP, skills and instructions.
- Shortest path to "many harnesses under one policy".
- But Console is a hosted gateway and policy layer. Student prompts and usage
  would flow through it; TLC-Spark becomes a custom provider behind it. That is
  a business/privacy decision, not just an engineering one.
- Keep as an option for a lab/enterprise deployment, not the default.

---

## 3. Recommendation

**Target B. Bridge with A. Keep shipping on Pi during the transition.**

1. **Do not big-bang.** The Pi client is the only shipping product. Freeze
   nothing; ship the 0.17 capabilities on Pi while the spike runs.
2. **Make the TLC layer a plugin, never a fork.** A fork of OpenCode would
   inherit every upstream change and lose the ability to upgrade.
3. **Treat capabilities as portable.** CAD is skills + `cad` CLI. DSH is a
   headless process bridge. Spark is an OpenAI-compatible provider. None of
   them should be rewritten for the engine; the engine adapter is thin.
4. **Write the behavior contract first.** The tests and docs are the asset that
   survives the engine change. Port behavior, not implementation.
5. **Gate the migration on evidence.** A 3–4 week spike must show that the TLC
   layer ports cleanly and that the desktop surface is materially better. If it
   does not, stay on Pi and build the desktop over RPC (option A).
6. **Desktop is OpenCode Desktop + a TLC GUI plugin.** Do not build a custom
   desktop shell in this phase. Prove the panels, settings and theme in the
   plugin first; a custom app is a later, separate decision.

Rough effort, assuming one engineer familiar with the codebase:

| Work | Estimate |
|---|---|
| Behavior contract + spike harness | 1 week |
| OpenCode spike (Spark, quota, theme, plan, pacing, helpers) | 3–4 weeks |
| Decision and migration design | 1 week |
| Full TLC parity on OpenCode | 6–10 weeks |
| Desktop surface (OpenCode Desktop + TLC GUI plugin) | 3–5 weeks |
| Pilot, dual-run, term-boundary switch | one term |
| Retire Pi | after parity is proven |

These are planning ranges, not commitments. The spike exists to replace them
with measured numbers.

---

## 4. Target architecture

```
┌──────────────────────────── clients ────────────────────────────┐
│  Terminal TUI        Desktop app        Web / phone (later)     │
│  (OpenCode TUI       (OpenCode Desktop  (OpenCode client or     │
│   + TLC TUI plugin)   + TLC GUI plugin)  custom client)         │
└───────────────────────────────┬─────────────────────────────────┘
                                │ OpenCode server API / SDK
┌───────────────────────────────▼─────────────────────────────────┐
│  OpenCode engine (pinned version)                               │
│  sessions · tools · permissions · models · snapshots · agents   │
└───────────────────────────────┬─────────────────────────────────┘
                                │ plugin package
┌───────────────────────────────▼─────────────────────────────────┐
│  @stemtrooper/learningcode-plugin                               │
│  Spark provider + auth · /quota · /seats · TLC theme/footer     │
│  Plan/Build curriculum · pacing · helpers gate · student voice  │
└───────────────────────────────┬─────────────────────────────────┘
                                │
        ┌───────────────────────┼────────────────────────┐
        ▼                       ▼                        ▼
   TLC-Spark gateway      cad CLI + skills         dsh headless
   (quota, seats, audit)  (optional CAD)           (optional bridge)
```

**The launcher stays.** `learningcode` remains the command a student runs. It:

- checks Node and the OpenCode version;
- ensures the Spark token (no echo) and writes the provider config;
- writes a pinned `opencode.jsonc` with the TLC plugin, theme, permissions and
  Spark provider;
- starts the terminal TUI or the desktop app;
- prints the same student-language failures as today.

**The plugin owns the TLC layer.** One package, several parts:

- **Server part:** Spark provider config, quota/seat commands and tools, pacing
  hook, plan state, helper gate, telemetry off.
- **TUI part:** theme, footer quota, plan/todo footer, student-facing labels.
- **GUI part:** desktop panels for quota, plan, diffs and session history.
- **RPC part:** typed methods shared by the launcher and clients.

**Surfaces:** terminal and desktop first. Web/phone later, only after the
desktop pilot. Do not build four surfaces before one is proven.

---

## 5. Phases

### Parallel shipping track — 0.17 on Pi

The migration does not pause the product. While Phase 0–2 run, ship the two
portable capabilities on Pi:

- **CAD** — [plan-cad.md](plan-cad.md): `learningcode cad install`, curated
  `--skill` paths, telemetry off.
- **DSH bridge** — [plan-harness.md](plan-harness.md): a model-only `harness`
  tool over `dsh --profile headless`, off Spark, read-only.

Both are engine-agnostic. If the migration goes ahead, only the adapter changes;
the skills, the `cad` CLI, the headless bridge and the behavior contract carry
over.

### Phase 0 — Contract and spike harness (1 week)

Deliverables:

- **TLC Behavior Contract** — [behavior-contract.md](behavior-contract.md):
  one table of every student-facing behavior with acceptance criteria, derived
  from the README, `docs/plan-0.8.md`, `docs/plan-ws7.md`, `docs/plan-ws8.md`
  and the test suite.
- **Surface boundary**: what the engine owns, what the plugin owns, what each
  client renders.
- **A fixture Spark gateway** (or a recorded stub) so the spike does not depend
  on a live student token.
- **A decision memo template** with go/no-go criteria.

Exit: the contract is agreed, and the spike has a fixed scope.

### Phase 1 — OpenCode spike (3–4 weeks)

Build a minimal TLC plugin in a scratch repo (not this one):

1. Spark as a custom OpenAI-compatible provider, with the existing token file.
2. `/quota`, `/seats`, `/spark-login` as commands/tools.
3. TLC theme and a footer quota slot in the TUI.
4. Plan agent plus `/plan`, `/approve`, `/todo` and the strict preset.
5. Pacing reserve: stop before writes when the estimate reaches the reserve.
6. Helpers: native subagents with the Spark gate and shipped-only agents.
7. Permissions and snapshots replacing the custom approval/undo paths.
8. Telemetry off; no Spark token in any child process.

Measure:

- which behaviors port 1:1, which need a hook, which are impossible;
- startup time, memory, install size and package count;
- lines of TLC code and test coverage;
- TUI/branding gaps (banner, footer, theme, keybinds);
- desktop: OpenCode Desktop + GUI plugin vs a custom client;
- Spark provider fidelity: token, quota, seats, 429s, one-generation limit.

Exit: a written spike report with a **go/no-go** recommendation.

### Phase 2 — Decision (1 week)

**Go** if all of these hold:

- Spark works end-to-end through the custom provider.
- The six highest-value behaviors work without hacks: login, quota, seats,
  Plan/Build, pacing, helpers gate.
- The desktop story is clearly better than the Pi-RPC option (or at least
  credible and bounded).
- The port is bounded, with a parity matrix and an estimate.
- Upstream version pinning is workable; the plugin does not depend on
  unreleased APIs.

**No-go** if any of these hold:

- Plan/pacing/footer require unsupported hooks or brittle UI replacement.
- Spark provider behavior cannot match the current client.
- The desktop app cannot carry TLC branding or TLC-specific panels acceptably.
- The port is open-ended, or the team cannot maintain a second moving upstream.

If no-go: adopt option A (Pi + desktop over RPC) and keep the contract.

### Phase 3 — Parity build (6–10 weeks)

- Turn the spike into `@stemtrooper/learningcode-plugin`.
- Port behaviors in value order: auth/quota/seats → Plan/Build → pacing →
  helpers → onboarding/doctor → remote.
- Keep the Pi client shipping; the OpenCode client is a beta channel.
- Build the parity matrix as tests, not prose. Reuse the Pi tests as the spec.
- Session history is **not migrated**: new sessions start on the new engine at
  the term boundary, and the Pi client remains readable for the old archive.

Exit: the OpenCode client passes the contract on a real Spark account, and the
Pi and OpenCode clients produce the same answers for the same prompts.

### Phase 4 — Desktop surface (3–5 weeks, parallel with Phase 3)

Locked: **OpenCode Desktop + a TLC GUI plugin.** The plugin adds the TLC panels
(quota, plan, diffs, session history), settings and theme. A custom desktop app
is out of scope; revisit only if the plugin cannot carry the information
architecture or the TLC shell identity, and only after a pilot.

Deliverables:

- GUI plugin package with the TLC panels and settings.
- Launcher path that installs/opens OpenCode Desktop with the TLC config.
- Desktop-specific onboarding and failure messages.

Exit: a desktop beta that a student can install and use for a full assignment
without the terminal.

### Phase 5 — Pilot and migration (one term)

- One lab group on terminal, one on desktop.
- Dual-run: Pi for everyone else; OpenCode beta for the pilot.
- Collect install failures, quota behavior, plan usage and support load.
- Switch at a term boundary. **No session migration:** the new engine starts
  fresh, and the Pi client stays readable for the old archive.
- Keep the Pi client available for a full term after the switch.

Exit: the pilot completes a term with no ticket worse than the Pi baseline.

### Phase 6 — Retire Pi

Only after parity, a clean term, and a rollback plan. Until then, Pi remains
the stable channel.

---

## 6. What is portable, and what is not

| Asset | Portable? | Note |
|---|---|---|
| Spark gateway, token, quota, seats | Yes | Provider + commands; gateway unchanged |
| CAD skills + `cad` CLI | Yes | Skills work in both; only loading differs |
| DSH headless bridge | Yes | Process boundary; only tool registration differs |
| Student language and failure copy | Yes | Copy is the product, not the runtime |
| Tests as a behavior spec | Yes | Rewrite the harness, keep the assertions |
| TLC theme/banner | Partial | Theme and footer slots port; full ASCII splash may not |
| Plan/Build curriculum | Partial | OpenCode has Plan; templates/strict/todos need plugin work |
| Pacing reserve | Partial | Needs a tool-before hook; verify in spike |
| Helpers | Better | OpenCode has native subagents; gate must be rebuilt |
| Undo/checkpoint | Better | OpenCode snapshots replace the journal; verify scope |
| Remote phone bridge | Replace | OpenCode server/client may make it easier, but it is new work |
| Session history | No | Clean break at a term boundary; Pi stays readable |
| Installer/doctor | Rewrite | Same UX, new checks and packages |

---

## 7. Risks

1. **The port is bigger than it looks.** The TLC layer is most of the product's
   behavior. The spike must measure this, not assume it.
2. **OpenCode V2 churn.** Server and plugin APIs are still moving. Pin exact
   versions and keep a compatibility test suite.
3. **Branding.** A TUI/GUI plugin is a guest in OpenCode's app. If the TLC
   banner and shell identity are essential, accept a reduced brand or revisit a
   custom desktop client outside this plan.
4. **Spark fidelity.** One generation per student, 32K context, 429 handling and
   seat queue behavior must be re-proven, not assumed from OpenAI compatibility.
5. **Two clients during transition.** Dual-run doubles support and test load.
   Keep the beta small and time-boxed.
6. **Session migration.** Students will lose in-app history at the switch.
   Announce a term-boundary cutover and keep the Pi client readable for the
   archive; do not imply that old conversations appear in the new app.
7. **Console temptation.** Console solves many-harness policy quickly, but puts
   a third party in the gateway path. Decide separately.
8. **Team capacity.** This plan assumes one engineer can own the spike and the
   parity build. If not, double the calendar time or narrow the surfaces.

---

## 8. Locked decisions and what remains open

**Locked 2026-12-03**

1. **Engine:** OpenCode is the target; Pi remains the shipping engine until the
   Phase 2 go decision.
2. **Desktop:** OpenCode Desktop + a TLC GUI plugin. No custom desktop app in
   this plan.
3. **Surfaces:** terminal + desktop only for the first OpenCode release. Web
   and phone are deferred.
4. **History:** no migration. Switch at a term boundary; keep Pi readable for
   the archive.
5. **TLC layer:** a plugin package, never a fork of OpenCode.

**Still open**

1. **Console:** is a hosted control plane acceptable for any deployment, or is
   TLC-Spark the only gateway? Recommendation: keep Console out of the default
   path; evaluate for labs later.
2. **Branding:** is the ASCII banner and TLC shell essential, or is a TLC theme
   + footer + voice enough? With a GUI plugin, some shell identity is reduced.
   Decide after the first desktop mock.
3. **Team capacity:** who owns the spike and the parity build? If it is not one
   engineer, double the calendar estimates or narrow the surfaces.
4. **Upgrade cadence:** which OpenCode version is pinned for the first term, and
   how often may it move? Recommendation: pin exact, upgrade only between terms.
5. **CAD/DSH timing:** ship both on Pi in 0.17 as planned; port only the thin
   adapter when the new engine lands.

---

## 9. What we do this week

1. Finish the TLC Behavior Contract (Phase 0) — the first draft is in
   [behavior-contract.md](behavior-contract.md); review it with the team and
   mark the P0/P1 split.
2. Stand up the OpenCode spike repo, pinned to one OpenCode version, with the
   TLC plugin skeleton and the locked desktop path.
3. Wire Spark as a custom provider and prove `/quota` and `/seats`.
4. Open a branch for the 0.17 Pi capabilities (CAD + DSH bridge) so the
   shipping product keeps moving while the spike runs.
5. Book the go/no-go review for the end of Phase 1.
