# Phase 1 — OpenCode spike plan

**Status:** ready to start. Companion to [plan-multisurface.md](plan-multisurface.md)
and [behavior-contract.md](behavior-contract.md).
**Timebox:** 3–4 weeks, then stop and report.
**Output:** a go/no-go memo, not a release.

---

## 1. What the spike must answer

The spike is not “build the new learningcode”. It is a set of experiments that
answer whether the TLC layer can live on OpenCode without hacks.

The questions, in priority order:

1. **Spark provider** — can TLC-Spark be a custom OpenAI-compatible provider,
   with the existing token, 32K/8K limits, quota/seat endpoints and 429 shape?
2. **Per-session tool control** — can a plugin hide the `subagent` tool on Spark
   and keep it on other providers?
3. **Pacing stop** — is there a tool-before hook that can refuse a write at the
   reserve without breaking the turn?
4. **Plan/Build** — can the curriculum survive as an OpenCode agent plus plugin
   commands/hooks (templates, strict gate, checklist, approve, resume)?
5. **Footer/theme** — can the TUI carry the TLC quota footer and identity at
   every width tier?
6. **Desktop** — can the GUI plugin render the TLC panels (quota, plan, diffs,
   history) in OpenCode Desktop?
7. **Launcher** — what is the smallest wrapper that pins OpenCode, writes the
   TLC config, and starts the TUI or Desktop?

Everything else — phone, web, extra providers — is out of scope for the spike.

---

## 2. Pinned versions and layout

Verified at the time of writing:

| Piece | Version |
|---|---|
| OpenCode CLI (`@opencode/cli`) | **2.4.4** |
| `@opencode/plugin` | **2.4.4** |
| `@opencode/sdk` / `@opencode/client` | **2.4.4** |
| Node | ≥22.19 for learningcode; OpenCode's own floor applies |

The spike lives in a **scratch repo**, not this one:

```text
learningcode-spike/
├── package.json
├── opencode.jsonc
├── src/
│   ├── index.ts          # server plugin entry
│   ├── spark.ts          # Spark provider transform (skeleton)
│   ├── quota.ts          # /quota, /seats commands (skeleton)
│   └── tui.tsx           # TUI footer/theme (optional, week 2)
├── fixtures/
│   └── spark-stub.mjs    # local OpenAI-compatible + quota/seat stub
└── notes/
    ├── spike-log.md      # daily findings
    └── report.md         # final go/no-go
```

Rules:

- No production polish. No README for students. No release.
- Every experiment gets a note: what we tried, what happened, what it means.
- If an API is undocumented, record the exact shape and the source file.
- Throwaway code is allowed; keep the notes.

---

## 3. Schedule

### Week 1 — Runtime and Spark

- Install OpenCode 2.4.4 and load the local plugin.
- Implement the Spark provider transform with the existing token file and
  `SPARK_BASE_URL`.
- Prove a prompt and a tool call through Spark.
- Implement `/quota` and `/seats` as commands/tools against the Spark
  endpoints.
- Identify how the plugin reads the active model and provider per session.
- Record: startup time, install size, plugin load errors, provider fidelity.

**Exit:** a real Spark prompt and a real quota/seat answer from inside OpenCode.

### Week 2 — The TLC surface

- TLC theme and a footer quota slot.
- Plan agent plus `/plan`, `/approve`, `/todo` and the strict preset.
- Pacing reserve: find the tool-before hook or wrap `execute`.
- Helper gate: hide/deny `subagent` on Spark, allow elsewhere.
- Approval + snapshots: confirm destructive commands prompt and `/undo`
  restores project files.
- Record: which behaviors are 1:1, which need a hook, which are impossible.

**Exit:** the ten deep checks in the behavior contract pass or have a written
reason.

### Week 3 — Desktop and edge cases

- GUI plugin: quota, plan, diff and history panels in OpenCode Desktop.
- Theme/branding audit: what the shell allows, what it does not.
- Launcher prototype: pin OpenCode, write config, start TUI/Desktop.
- Failure UX: token rejected, Spark down, no seats, no key.
- Record: screenshots/mock notes and a gap list.

**Exit:** a desktop window with the TLC panels, or a bounded reason why not.

### Week 4 — Report and decision

- Fill the Spike column in `docs/behavior-contract.md`.
- Write `notes/report.md` with:
  - pass/partial/fail per P0 row;
  - code size and test coverage of the spike;
  - install/startup/memory numbers;
  - desktop and branding gaps;
  - estimate for parity, with confidence;
  - a recommendation: go, go-with-conditions, or no-go.
- Book the review.

---

## 4. API checklist

Read before writing code, then verify against the installed version:

- [ ] Custom providers: `providers` config and `ctx.provider.transform`.
- [ ] Models: `Model.Info`, `limit.context`, `limit.output`, `modelID`.
- [ ] Commands: `ctx.command.transform` and command execution.
- [ ] Tools: `ctx.tool.transform`, `ctx.tool.execute`, permissions.
- [ ] Session hooks: `ctx.session.hook("context")`, prompt admission, compaction.
- [ ] Tool hooks: is there a before/after tool hook, or only `execute` wrap?
- [ ] Permissions: `ctx.permission.assert`, session rules, agent rules.
- [ ] Snapshots: scope, untracked files, created files, `/undo` behavior.
- [ ] TUI: `context.ui.slot`, `home.footer`, theme tokens, keymap layers.
- [ ] GUI: `@opencode/plugin/gui` panels, settings, commands.
- [ ] Launcher: `@opencode/cli` bin, config path, `--standalone`.

Source of truth: <https://opencode.ai/docs/> (V2), especially
`/build/plugins/server`, `/build/plugins/cli`, `/build/plugins/gui`,
`/providers`, `/snapshots`, `/permissions`, `/agents`, `/skills`.

---

## 5. Spark fixture

Do not burn a student token during development. A local stub should implement:

- `GET /v1/models` — the `TLC-Spark-Flash` model.
- `POST /v1/chat/completions` — a minimal OpenAI-compatible response, with a
  streamed variant.
- `GET /v1/me/quota` — daily used/limit, unlimited, no-daily-cap, AI off.
- `GET /v1/queue` — free/full, in use, queue position.
- `429` with a one-generation message.

The stub is also the contract test for the provider adapter: if the adapter
cannot talk to the stub, it will not talk to Spark.

---

## 6. What counts as success

The spike succeeds if it can answer the questions — including “no”.

**Go** requires:

- a real Spark prompt and tool call;
- the ten deep checks passing or having a bounded workaround;
- a desktop window with the TLC panels;
- a parity estimate with a confidence range;
- no dependency on an unreleased OpenCode API.

**No-go** if:

- per-session tool control or the pacing stop requires a fork;
- Spark behavior cannot match the current client;
- the footer/theme or desktop cannot carry the TLC identity acceptably;
- the port is open-ended.

If no-go, the plan falls back to Pi + a desktop client over RPC; the behavior
contract and the 0.17 capabilities still stand.

---

## 7. Deliverables

1. `notes/report.md` — the go/no-go memo.
2. A filled Spike column in `docs/behavior-contract.md`.
3. A spike repo that demonstrates the core behaviors, warts included.
4. A parity estimate and a list of engine-specific workarounds.
5. A recommendation for the first OpenCode release scope.

---

## 8. Stop conditions

Stop early and write the report if any of these happens:

- Spark cannot be configured without a fork or an unreleased API.
- The plugin API cannot scope a tool per session.
- The TUI cannot show the footer at 51 columns.
- OpenCode cannot start reliably on a student-class Windows machine.
- The spike exceeds 4 weeks without a path to the ten deep checks.
