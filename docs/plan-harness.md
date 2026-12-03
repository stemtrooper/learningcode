# DeepSeek Harness bridge — `dsh` as a delegated runtime

**Status:** exploration / draft. Not scheduled, no code changed.
**Placement:** optional capability after the 0.16 line. Candidate for 0.17.
**Audience:** students with their own provider key; not the default Spark path.
**Engine note:** ships on Pi first (0.17) and is engine-agnostic. If the
multi-surface migration in [plan-multisurface.md](plan-multisurface.md) lands,
only the tool registration and gate change; the `dsh --profile headless` bridge
stays.

Evidence in this document comes from the upstream project as of **2026-12-03**:
[deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness)
(`@deepseek-ai/dsh` **0.2.3-alpha.3**), its README, architecture, CLI,
headless and SDK bundle documentation.

---

## 1. Decision

Bridge **DeepSeek Harness as a delegated, one-shot runtime** — a model-only
`harness` tool that hands a self-contained job to `dsh --profile headless`,
waits for the final answer, and returns one bounded result to the parent agent.

This is deliberately **not** "install dsh as a Pi plugin". dsh is a different
agent runtime with a different plugin model. The only honest integration seam
is the process boundary, and dsh already ships the right one: a headless
one-shot runner with a JSON event stream.

The shape is the same as the helper (sub-agent) feature, with three extra
gates:

1. **Not on Spark.** Spark allows one active generation per student, and dsh
   has its own agent loop, tools and possible sub-agents. Running it beside the
   parent would burn quota on 429s.
2. **Read-only by default.** dsh's headless mode has no live approval channel,
   and its file changes would not be journalled by learningcode's undo system.
3. **Opt-in and pinned.** dsh is an alpha, requires a newer Node, and needs a
   provider key of its own.

---

## 2. What dsh actually is, and why a plugin port is wrong

DeepSeek Harness is an open-source agent framework built on **Cordis**. Its
"everything is a plugin" claim describes its own internals: the model adapter,
tool registry, session log and agent loop are all Cordis plugins contributing
services and typed events to a shared context.

| | learningcode / Pi | DeepSeek Harness |
|---|---|---|
| Plugin unit | TypeScript extension on Pi's `ctx` API, or a skill | Cordis plugin: services, `inject`, typed events |
| Runtime | Pi 1.5.0, Node ≥22.19 | dsh, Node **^24.22.3 or ≥26.13.1** |
| Stability | Pinned exact Pi version | Developer preview; breaking changes promised |
| Interop seams | CLI flags, RPC JSON lines | ACP stdio, SDK JSON-RPC, headless runner |

A Cordis plugin expects services (`ctx.llm`, `ctx.tools`, `ctx.sessions`) that
Pi does not have. Porting one means rewriting it against a different lifecycle,
dependency-injection model and event vocabulary. That is not a plugin
integration; it is a second implementation.

The process boundary is the clean seam. dsh even documents the shape we want:

```sh
dsh --profile headless "run the tests"
dsh --profile headless --json - < task.txt
dsh --profile headless --session-id <id> "continue"
```

Headless runs **one task**, prints the final answer, and exits. It opens no
port, leaves nothing running, and supports `--json` (NDJSON events),
`--session-id`, `--permission-mode`, `--approval-policy` and `--add-dir`.

That maps almost exactly onto a helper:

- fresh context per call;
- one compressed answer back;
- no interactive follow-up;
- a bounded process lifetime.

---

## 3. Constraints

### 3.1 Node version

dsh requires Node `^24.22.3 || >=26.13.1`. learningcode currently supports
Node ≥22.19. An opt-in feature may raise its own floor, but it must never make
the base client fail on 22.x.

Two acceptable strategies:

- **Refuse with a clear message** on Node <24.22.3, and point at the installer
  or a manual Node 24 install.
- **Reuse the private Node** that `install.sh` already fetches when the system
  Node is too old. That build may be 24.x and would satisfy dsh. Verify which
  version the installer actually fetches; do not assume.

A private Node 24 download (~30 MB) is acceptable for an opt-in feature. It is
not acceptable to make every student download it.

### 3.2 Alpha stability

dsh is `0.2.3-alpha.3` and says compatibility-breaking changes will happen.
The bridge must:

- pin an exact version;
- treat an unexpected event shape as a clean failure, not a parse crash;
- keep the bridge's contract tests small and explicit;
- fail closed with "this learningcode build does not match the installed
  harness; update learningcode".

### 3.3 Model and cost

dsh needs a model route. The clean v1 is DeepSeek's own API key
(`DEEPSEEK_API_KEY`), because dsh ships a native adapter for it. A later version
could point dsh at River, CommandCode, OrcaRouter or Spark through the
OpenAI-compatible `llm-pi-ai` provider.

Do **not** quietly reuse the Spark token. On Spark:

- one generation per student means the parent and dsh compete;
- dsh's own sub-agents/team features can fan out;
- the 32K window is already tight for one coding agent.

If a future version does support Spark, it needs its own gate and a much
smaller tool roster.

### 3.4 Telemetry

dsh is a full product and has its own telemetry switch. The bridge must set the
documented opt-out for every child process and verify it in the spike. This is
the same stance as the rest of learningcode.

### 3.5 Safety

Headless has no live approval-response channel. `--approval-policy never`
rejects calls that need a human. That means the default must be a composition
whose tools cannot write or execute arbitrary commands. If dsh's available
permission presets do not include a strict read-only mode, v1 must either:

- run in a throwaway git worktree and discard writes, or
- be cut until dsh grows a read-only preset.

Never run dsh with full access in a student's project and then claim `/undo`
covers it. It does not: dsh's writes never pass through Pi's journal.

---

## 4. Design

### 4.1 State and opt-in

`~/.learningcode/agent/harness.json`:

```json
{
  "enabled": true,
  "version": "0.2.3-alpha.3",
  "model": "deepseek/deepseek-v4",
  "home": "~/.learningcode/agent/harness/home"
}
```

Environment overrides:

| Variable | Meaning |
|---|---|
| `LEARNINGCODE_HARNESS=1` | enable for this launch |
| `LEARNINGCODE_HARNESS=0` | disable for this launch |
| `LEARNINGCODE_HARNESS_VERSION` | override the pinned dsh version |
| `DEEPSEEK_API_KEY` | model credential, read by dsh's headless profile |

Default is **off**.

Commands:

```
learningcode harness            # status: Node, dsh, key, gate
learningcode harness install    # install the pinned dsh into ~/.learningcode/harness
learningcode harness login      # store a DeepSeek key (no echo)
learningcode harness off        # stop offering the tool
```

`install` must not use a global `npm i -g`. Install into
`~/.learningcode/harness/node_modules` with an exact version, and resolve the
dsh entry from there the same way `lib/pi.mjs` resolves Pi.

### 4.2 The tool

A model-only tool, `harness`, in `extensions/harness.ts`. No `/` command for
invoking it; the model decides, like `subagent`.

The tool description says:

- what it is: a separate DeepSeek Harness agent with its own context;
- when to use it: a self-contained second opinion, review, or research job that
  would otherwise flood the parent's context;
- what it cannot do: write files, run arbitrary commands, or run on Spark;
- that it uses the student's own DeepSeek key.

Input:

```json
{ "task": "Review src/pid.py for a control-loop bug and return three bullets." }
```

Optional: `{ "timeoutMs": 180000 }`, bounded.

### 4.3 Invocation

```js
const args = [
  dshEntry,
  "--profile", "headless",
  "--json",
  "--permission-mode", "read-only",   // exact preset name to verify
  "--approval-policy", "never",
  "--patch", patchPath,
];
```

- Task is written to stdin, not passed as one long argument.
- `DSH_HOME` points at the private home under `~/.learningcode/agent/harness/home`.
- The patch file configures the DeepSeek route, disables dsh's own sub-agent
  and team features, and disables any tool that writes or executes.
- `cwd` is the project directory.
- The Spark token and all other provider keys are **removed** from the child
  environment; only `DEEPSEEK_API_KEY` (or the configured route key) is passed.
- `DO_NOT_TRACK=1` and the dsh telemetry switch are set.

### 4.4 Output

`--json` emits NDJSON events: `session`, `status`, `text`, `thinking`,
`tool_call`, `tool_result`, `final`, and `error`. The bridge:

- reads the last `final.text` as the answer;
- ignores `thinking` entirely (never surface it);
- turns each `tool_call` into a one-line progress label for the TUI/phone;
- caps the answer returned to the parent (e.g. 8 KB) and says when it
  truncated;
- maps a non-zero exit, an `error` event, or a missing `final` to one student
  sentence.

Rendering matches helpers:

```
🔎 harness is working…
✓ harness: found the race in the alarm handler (Ctrl+O for the full answer)
```

Phone path goes through the existing sanitizer and labels, so no stack, JSON,
token or absolute path reaches the phone.

### 4.5 Timeout and concurrency

- Default timeout 180s, configurable down to 30s.
- Kill the child tree on both Windows and POSIX; a killed run returns one
  sentence, not a partial answer presented as complete.
- One harness run at a time. No parallel fan-out; dsh's own sub-agents are
  disabled in the patch anyway.

### 4.6 Gate

Mirror the helper gate, with two extra checks:

1. **Provider gate.** Hidden and refused when the active provider is
   `tlc-spark`, checked at `session_start`, `model_select`, and call time.
2. **Runtime gate.** Refused when Node is below dsh's floor, dsh is not
   installed, or no model key is configured.
3. **State gate.** Refused when the feature is off in state or env.

Every refusal is a plain sentence and starts no process.

---

## 5. Code map

```
extensions/harness.ts       # tool, gate, renderer, progress labels
lib/harness.mjs             # state, version/runtime checks, arg builder, parser
lib/harness-install.mjs     # pinned npm install, entry resolution, doctor
bin/learningcode.mjs        # `learningcode harness ...` command
lib/pi.mjs                  # add harness.ts to PI_EXTENSIONS
lib/remote/labels.mjs       # one-line harness labels for the phone
lib/remote/sanitize.mjs     # admit those labels under the bound
docs/harness.md             # student-facing: what it is, what it costs
package.json                # nothing published; dsh is installed on demand
test/harness*.test.mjs      # pure, mocked, gate, contract
scripts/test-e2e.mjs        # opt-in real-dsh run
```

**Reuse**

- `extensions/subagent.ts` and `lib/subagent/` for the tool shape, child
  process handling, labels and renderer.
- `docs/subagents.md` for the "model-only, fresh context, compressed answer"
  language.
- `lib/failure.mjs` for one-sentence errors.
- `lib/token.mjs` `promptSecret` for `harness login`.
- `lib/pi.mjs` `resolvePiEntry` pattern for locating the installed dsh entry.

---

## 6. Test plan

**Pure tests**

- State round-trips; env wins; default off.
- `buildArgs` emits headless, JSON, read-only, `--approval-policy never`,
  the patch path, and no Spark token.
- Node floor: 22.x refuses; 24.22.3 accepts; 26.13.1 accepts.
- Parser: final text, missing final, error event, garbage line, huge line,
  truncated event.
- Summarizer: one line per tool call; no reasoning; no stack; bounded.
- Gate: Spark parent refuses; off state refuses; no key refuses; no dsh
  refuses. Each spawns nothing.

**Mocked process tests**

- A fake `dsh` emits the documented NDJSON and a final answer.
- A fake `dsh` exits 1 with an error event.
- A fake `dsh` hangs; timeout kills the tree and returns one sentence.
- A fake `dsh` prints a token-shaped string; it never reaches the phone.

**Contract tests**

- The patch file disables dsh's sub-agent/team rows and every write/exec tool.
- The pinned version in state matches the installed package.
- An unknown event shape fails closed.

**Opt-in e2e** (`npm run test:e2e`)

- With dsh and a DeepSeek key, ask "summarize README.md in three bullets".
  Assert a non-empty answer, one progress label, exit 0, and no Spark token in
  the child environment.
- Ask it to edit a file; assert it is refused and the file is untouched.

---

## 7. Rollout and versioning

- Ship behind `learningcode harness install`; no change for anyone who does not
  opt in.
- README: "A second opinion (optional)" with the Node requirement, the
  DeepSeek key, the read-only limit, and the cost warning.
- CHANGELOG entry. Version bump as usual.
- Keep the dsh pin in one constant; bumping it is a deliberate change with the
  contract tests re-run.
- Pilot with a small group that already has DeepSeek keys. Collect: boot time,
  install failures, answer quality, and whether read-only is enough.

---

## 8. Locked decisions

1. **Process bridge, not a plugin port.** dsh stays a separate runtime.
2. **Off Spark.** Same reason as helpers: one generation per student.
3. **Read-only.** No writes, no undo claims, no full-access mode in v1.
4. **Off by default, exact version pinned, separate home.**
5. **Never pass the Spark token.** The harness gets only its own model key.
6. **One run at a time, bounded, and killed cleanly.**

---

## 9. Open questions / risks

1. **Read-only preset.** Does dsh ship a strict read-only permission preset
   that blocks `write`, `edit`, `bash` and MCP tools? Verify before building.
   If not, either use a throwaway worktree or cut v1.
2. **Sub-agent/team rows.** Which patch rows disable dsh's own delegation? v1
   must not fan out, both for cost and for Spark-like limits.
3. **Telemetry switch.** Confirm the exact env var or config row that turns
   dsh telemetry off.
4. **Node 24 on student machines.** How many have it? Is the private Node that
   `install.sh` fetches already 24.x? Decide whether `harness install` may
   fetch its own Node.
5. **Cost visibility.** A delegated dsh run can spend several times a normal
   turn. The tool description and the setup text must say "this uses your own
   DeepSeek credits", and the TUI should show a one-line cost hint.
6. **Alpha churn.** A dsh bump can rename flags or events. The bridge must fail
   closed, and the version constant must be easy to update.
7. **Identity.** dsh's system prompt says "You are an AI agent powered by
   DeepSeek Harness." The parent only sees the final text, so this is mostly a
   prompt-quality issue, not a branding one. Check that helper-style answers
   stay in the student's voice.
8. **Why not SDK/ACP?** Headless is one task and exits, which is exactly the
   helper contract. SDK and ACP are for interactive clients and add protocol
   surface. Revisit only if multi-turn continuity is actually needed.
