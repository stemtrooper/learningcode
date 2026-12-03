# CAD capability — text-to-cad integration

**Status:** exploration / draft. Not scheduled, no code changed.
**Placement:** optional capability, after the 0.16 line. Candidate for 0.17.
**Audience:** students in robotics, engineering and design courses; labs that
can preinstall the toolchain.
**Engine note:** ships on Pi first (0.17) and is engine-agnostic. If the
multi-surface migration in [plan-multisurface.md](plan-multisurface.md) lands,
only the skill-loading adapter changes; the vendored skills and `cad` CLI stay.

Evidence in this document comes from the upstream project as of **2026-12-03**:
[texttocad.dev](https://www.texttocad.dev/),
[earthtojake/text-to-cad](https://github.com/earthtojake/text-to-cad), and its
[install guide](https://github.com/earthtojake/text-to-cad/blob/main/docs/install.md).

---

## 1. Decision

Add **text-to-cad as an optional, first-party capability**, not as an open
plugin marketplace and not by running the upstream installer blindly.

The value is obvious for TLC's audience: a student describes a bracket, an
enclosure, a laser-cut flat pattern or a robot arm, and the agent writes a
parametric build123d Python model, runs it locally, checks it for
manufacturability, and exports STEP/STL/3MF/GLB/DXF. That is CAD as code, which
is exactly the bridge between programming and physical making.

The risk is equally obvious: this is a large, fast-moving, Python-native
toolchain being added to a Node-only student client. The plan below treats it as
a **capability with an installer and a gate**, not as a dependency that quietly
arrives with `npm i`.

### What upstream actually provides

- MIT-licensed, ~28k stars.
- Eight skills: `cad`, `engineering-drawing`, `fea`, `pcb`, `print3d`,
  `render`, `robot-simulation`, `sendcutsend`.
- A `cad` CLI (Python 3.11+, installed with `uv`) that runs model scripts,
  starts a local viewer, exports files, and performs DFM/FEA checks.
- An explicit **Pi** integration: `pi install git:github.com/earthtojake/text-to-cad@latest`.
- Skills total ~499 KB on disk; `cad` alone is ~189 KB including its
  references, and its `SKILL.md` is ~15 KB.
- `cad` is ~130 MB; the first model build downloads a ~620 MB CAD kernel
  (OCP/build123d).
- Telemetry is **on by default**; `DO_NOT_TRACK=1` or `CAD_TELEMETRY=0` turns
  it off.
- On Windows 11, Smart App Control blocks the unsigned native module; the
  documented workarounds are WSL or turning SAC off.

---

## 2. Why it is not a drop-in

learningcode is a Pi wrapper, and text-to-cad supports Pi, so at first glance
this is "just install the plugin". Four things in our own design say otherwise.

### 2.1 Skills are deliberately off

`lib/pi.mjs` forces `--no-skills`, and `bin/learningcode.mjs` explains why:
skills and rules are prompt-token spend against Spark's 32K window. The
launcher's stance is curated resources only.

Pi's CLI docs give the escape hatch: **explicit `--skill <path>` still loads
under `--no-skills`**. So we can keep the global ban and add only the skills we
choose. That is the seam this plan uses.

### 2.2 Context weight is real on Spark

`lib/config.mjs` pins the advertised window at 32,768 tokens and the output cap
at 8,192. The upstream `cad` skill is ~15 KB of `SKILL.md` (roughly 4k tokens)
before any reference is opened. A CAD session that loads references and talks
about a model will compact quickly.

This does not make CAD wrong; it makes CAD a **larger-context-provider**
activity. On Spark it should be opt-in with a warning, or a compact
"cad-lite" skill should be written for the 32K case.

### 2.3 The installer is wider than we want

Upstream's one-line installer installs `uv`, installs `cad`, then runs
`cad plugin install` into **every agent app it finds** on the computer. On a
student machine that may also touch their global Pi, Claude Code, Codex or
Cursor installs. learningcode should not delegate that decision.

A first-party command should install only `cad`, pin its version, and load only
the skills we ship.

### 2.4 The viewer is local

`cad` starts a local server and gives the agent a viewer URL. In a terminal
session that link works. In `learningcode remote`, the phone cannot reach the
computer's localhost, so the viewer is a computer-screen feature. Exported files
remain the portable artifact, and the phone should be told that plainly.

---

## 3. Goals / non-goals

**Goals**

- A student can turn CAD on with one command, and off again.
- Only the curated CAD skills load; everything else stays `--no-skills`.
- Telemetry is off by default, and the README says what is installed.
- Failure modes speak student language: no `uv`, no Python, Smart App Control,
  no network, kernel download failed.
- Generated CAD code still goes through the existing approval path.
- Exports land somewhere predictable, and the student is told what `/undo`
  does and does not cover.

**Non-goals (v1)**

- No open plugin marketplace, no project-local skills, no third-party skill
  injection. The shipped-only rule from `docs/subagents.md` still binds.
- No automatic install of the upstream plugin into other agent apps.
- No Termux support. The CAD kernel is a desktop toolchain.
- No bundled CAD kernel. It is downloaded on first build, or preinstalled in a
  lab image.
- No remote-phone viewer. The phone gets text and exported files.
- No requirement that CAD work run on Spark. It is allowed, but not the
  recommended path.

---

## 4. Design

### 4.1 Opt-in and state

A small state file, `~/.learningcode/agent/cad.json`:

```json
{
  "enabled": true,
  "skills": ["cad"],
  "cadVersion": "0.11.x",
  "installedAt": "2026-12-03T00:00:00Z"
}
```

Environment overrides, mirroring the plan/pacing style:

| Variable | Meaning |
|---|---|
| `LEARNINGCODE_CAD=1` | enable for this launch, even with no state file |
| `LEARNINGCODE_CAD=0` | disable for this launch, even if installed |
| `LEARNINGCODE_CAD_VERSION` | pin the `cad` release to install |

Default is **off**. A lab may preinstall and set `LEARNINGCODE_CAD=1` in the
machine profile.

### 4.2 Commands

```
learningcode cad            # status: installed? enabled? which skills?
learningcode cad install    # install uv + cad (pinned), then cad doctor
learningcode cad off        # stop loading CAD skills
learningcode cad on         # re-enable after install
```

`install` must:

1. Refuse on Termux/Android with one sentence.
2. Install `uv` if missing, using the official installer.
3. `uv tool install cad==<pinned>`.
4. Set `DO_NOT_TRACK=1` and `CAD_TELEMETRY=0` for every child process it starts.
5. Run `cad doctor` and print its one-line verdict, not its raw log.
6. Never run `cad plugin install` or touch another agent's config.

### 4.3 Loading the skill

`forcedPiArgs` keeps `--no-skills` and appends explicit paths:

```js
if (cadEnabled) {
  for (const skill of cadSkills) args.push("--skill", join(cadSkillsDir(), skill));
}
```

The curated set ships under `skills/text-to-cad/<name>/`, with the upstream MIT
licence and attribution in `NOTICE` and `docs/cad.md`. Vendoring is preferable
to fetching at launch: it pins exactly what a student runs, it works offline,
and it keeps the "shipped-only" safety stance.

Recommended order:

- **v1:** `cad` only.
- **v2:** `engineering-drawing`, `robot-simulation`.
- **Later:** `pcb`, `print3d`, `fea`, `render`, `sendcutsend`, each only after a
  real class asks for it.

### 4.4 Context handling on Spark

Two honest options:

1. **Warn and allow.** On `tlc-spark`, `/cad` says: "CAD work fills the 32K
   window quickly. For a long build, switch to a provider with a larger
   context." The student can continue.
2. **Ship a compact skill.** Author a ~2–3 KB `cad-lite` skill that teaches
   only `cad run`, `cad model export`, and the project layout. Keep the full
   upstream skill for larger-context providers.

The spike in §6 measures the real cost before choosing. Do not guess.

### 4.5 Approval and undo

`cad run` is a shell command, so the existing approval extension already sees
it and can prompt. That is the correct place for the "this runs Python"
decision.

The undo gap must be stated, not hidden:

- The generated `.py` file is written through the agent's `write`/`edit` tools
  and is journalled, so `/undo` restores it.
- STEP/STL/3MF/GLB/DXF files and the viewer's cached models are produced by
  `cad`, **not** by Pi, so `/undo` does not remove them.
- Convention: exports go under `cad/exports/` (or the project's existing
  `STEP/`, `STL/` folders), and `learningcode cad status` says which folder is
  in use. A future dedicated `cad` tool could journal exports; v1 does not.

### 4.6 Remote

`learningcode remote` uses the same `forcedPiArgs`, so the skill loads there
too. The bridge should add one note when a CAD viewer URL appears: "The 3D
viewer opens on the computer; the phone shows the files and the text." Do not
try to tunnel localhost in v1.

### 4.7 Platform checks

`cad doctor` already knows how to report a broken kernel. `learningcode cad
install` should surface its verdict in student language, and the README should
carry the Windows 11 Smart App Control warning. Smart App Control cannot be
given a per-app exception, and turning it off is not easily reversible, so this
is a "your lab machine may need WSL" conversation, not a silent failure.

---

## 5. Code map

```
lib/cad.mjs                 # state, install, skill paths, env, doctor parsing
bin/learningcode.mjs        # `learningcode cad ...` command
lib/pi.mjs                  # add explicit --skill paths when enabled
lib/settings.mjs            # optional: CAD state beside plan/pace settings
skills/text-to-cad/…        # vendored, curated skills + LICENSE/NOTICE
docs/cad.md                 # student-facing: what it installs, what it costs
package.json                # add `skills` to files
README.md                   # one section + troubleshooting entry
test/cad.test.mjs           # pure: state, argv, platform gate, doctor parsing
test/features.test.mjs      # extension/skill wiring
```

**Reuse**

- `lib/settings.mjs` read/write pattern for the state file.
- `lib/failure.mjs` voice for install and doctor failures.
- `lib/pi.mjs` `forcedPiArgs` for the `--skill` flags.
- `extensions/approval.ts` for the `cad run` prompt; no new approval path.
- `lib/remote/sanitize.mjs` and `labels.mjs` for the phone note.

---

## 6. Test plan

**Spike first (manual, not shipped)**

1. Install `cad` on one Windows and one macOS machine.
2. Load only the `cad` skill with `LEARNINGCODE_PI_FLAGS="--skill <path>"` and
   build the bracket from the docs.
3. Measure: tokens at first request, tokens after the skill loads, number of
   compactions on Spark, and behavior on a large-context provider.
4. Confirm `DO_NOT_TRACK=1` stops the telemetry line, and confirm `cad doctor`
   failure text is parseable.

**Pure tests**

- State file round-trips; `off` clears it; env overrides win.
- `forcedPiArgs` adds `--skill` only when enabled, and keeps `--no-skills`.
- Termux/Android is refused; Windows SAC verdict is surfaced.
- Install command never invokes `cad plugin install`.
- Child env always carries the telemetry opt-out.

**Contract tests**

- The vendored skill directories exist, contain `SKILL.md`, and match the
  pinned upstream commit recorded in `NOTICE`.
- `package.json` `files` includes `skills`.

**Opt-in e2e**

- With `cad` installed, a scripted session writes a tiny model, runs it, and
  exports a STEP file. Assert the file exists, the approval prompt appeared,
  and `/undo` restores the `.py` but leaves the export. Then delete the export
  manually and say so in the test name.

---

## 7. Rollout and versioning

- Ship behind `learningcode cad install`; no behavior change for anyone who
  does not run it.
- Add `skills/` to `package.json` `files`; the package grows by the vendored
  size (~200 KB for `cad`), not by the kernel.
- README: "CAD (optional)" with the disk/network cost, the Windows warning, and
  the telemetry statement.
- CHANGELOG entry. Version bump as usual.
- Pilot with one robotics/engineering group before advertising it. Collect:
  install failures, context pressure, and whether students actually export
  files they use.

---

## 8. Locked decisions

1. **Opt-in, never default.** `npm i` must not add a Python toolchain or a
   620 MB download to a student's first launch.
2. **Curated skills only.** Explicit `--skill` paths, shipped with the package;
   no project-local or third-party skills.
3. **Do not run the upstream installer end-to-end.** Install `cad` only; never
   let it write into other agent apps.
4. **Telemetry off in every child process.**
5. **No writes outside the project, and no silent claims about `/undo`.**
6. **The phone does not get a localhost viewer.** Text and files only.

---

## 9. Open questions / risks

1. **Context.** Is the full `cad` skill usable on Spark's 32K window, or do we
   need `cad-lite`? The spike decides; do not ship the guess.
2. **Windows 11.** How many student machines have Smart App Control on? If it
   is common, the answer may be "lab image with WSL" rather than per-student
   install.
3. **Bandwidth.** The 620 MB kernel download is a real cost in Sarawak. A lab
   preinstall/cache is likely the only sane path for a class.
4. **Upstream churn.** text-to-cad moves fast and auto-updates. Vendoring a
   pinned snapshot avoids surprise breakage but adds a maintenance duty. Decide
   the update cadence (per release, per term) before shipping.
5. **Undo expectations.** Students may assume `/undo` removes the exported STEP
   file because it removed the script. The wording in `/undo` and
   `learningcode cad status` must be explicit.
6. **Scope creep.** `pcb`, `fea`, `render` and `sendcutsend` are separate
   capabilities with separate dependencies. Resist enabling them all at once.
