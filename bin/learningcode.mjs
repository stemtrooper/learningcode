#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import {
	MODEL_ID,
	PI_AGENT_DIR_ENV,
	PROVIDER_ID,
	REQUIRED_NODE,
	TOKEN_ENV,
	UserError,
	agentDir,
	compareVersions,
	sparkBaseUrl,
} from "../lib/config.mjs";
import { GO_PROVIDER, loggedInProviders, providerKey, saveProviderKey } from "../lib/auth.mjs";
import { doctorReport } from "../lib/doctor.mjs";
import {
	TOKENHARBOR_PROVIDER,
	ensureTokenHarborProvider,
	looksLikeTokenHarborKey,
} from "../lib/tokenharbor.mjs";
import {
	RIVER_PROVIDER,
	ensureRiverProvider,
	looksLikeRiverKey,
} from "../lib/river.mjs";
import {
	EXPLABS_KEY_PAGE,
	EXPLABS_PROVIDER,
	ensureExplabsProvider,
	looksLikeExplabsKey,
} from "../lib/explabs.mjs";
import {
	COMMANDCODE_PROVIDER,
	ensureCommandCodeProvider,
	looksLikeCommandCodeKey,
} from "../lib/commandcode.mjs";
import {
	ORCAROUTER_KEY_PAGE,
	ORCAROUTER_PROVIDER,
	ORCAROUTER_STARTUP_TIMEOUT_MS,
	ensureOrcaRouterProvider,
	looksLikeOrcaRouterKey,
} from "../lib/orcarouter.mjs";
import { ensureSparkProvider, modelsPath, retargetProvider } from "../lib/models.mjs";
import { modelScopePlan } from "../lib/model-scope.mjs";
import { ensureQuietStartup, ensureThinkingCycleKey, extendModelScope, migrateSparkModelPrefs, persistedModelPrefs, scopedProviders, seedModelPrefs } from "../lib/settings.mjs";
import { ensureThemes, preferredTheme } from "../lib/themes.mjs";
import {
	hasToken,
	looksLikeToken,
	peekToken,
	promptSecret,
	readCachedToken,
	resolveToken,
	writeCachedToken,
} from "../lib/token.mjs";
import { agentEnvironment, forcedPiArgs, resolvePiEntry } from "../lib/pi.mjs";
import { remoteStatus, remoteStop, rotateRemote, runRemote, runRemoteServer } from "../lib/remote/index.mjs";
import { formatNotice, markNoticeShown, pendingNotice } from "../lib/changelog.mjs";
import { fatalMessage, fixStaleToken } from "../lib/failure.mjs";
import { AUTO_INTRO_ENV, NO_INTRO_ENV, hasSeenIntro, shouldAutoIntro } from "../lib/intro.mjs";
import { CHECK_TIMEOUT_MS, STARTUP_HEALTH_BUDGET_MS, withinBudget } from "../lib/startup.mjs";

const require = createRequire(import.meta.url);

const OWN_FLAGS = new Set(["--help", "-h", "--version", "-v", "--login", "--show-config", "--no-intro"]);
const OWN_FLAGS_WITH_VALUE = new Set(["--token", "--base-url", "--login-provider"]);
const HELP = `learningcode - TLC Spark coding agent

Usage
  learningcode [options] [pi options] [@files...] [message...]

Setup
  --token <tok>      Use this Spark token instead of the cached one
  --base-url <url>   Point TLC-Spark at a different Spark deployment
  --login            Re-enter and cache your Spark token
  --login-provider <name>
                     Store a key for another provider: tokenharbor, river,
                     explabs, commandcode, orcarouter
  --show-config      Print resolved paths and settings, then exit
  --no-intro         Skip the first-run guided tour
  -h, --help         Show this help
  -v, --version      Show version

Everything else is passed straight through to Pi, so the usual flags work:

  learningcode -c                     continue the last session
  learningcode -p "explain main.py"   one-shot, non-interactive
  learningcode --mode json            machine-readable event stream
  learningcode --list-models          every model Pi can reach
  learningcode --verbose              show Pi's startup header and resource list

Other providers
  Any --model other than tlc-spark/... skips the Spark token and the Spark
  health check, so you can work without a token or while Spark is down:

  export OPENCODE_API_KEY=...
  learningcode --model opencode-go/glm-5.3-flash
  learningcode --list-models opencode

  Any configured provider can also be set up from inside learningcode:
  /login, then "Sign in with an API key", then pick it from the list.

  learningcode --login-provider river
  learningcode --model river/deepseek-ai/DeepSeek-V4.1-Flash

  learningcode --login-provider explabs
  learningcode --model explabs/glm-5.3-flash

  learningcode --login-provider commandcode
  learningcode --model commandcode/claude-sonnet-5-5

  learningcode --login-provider orcarouter
  learningcode --model orcarouter/openai/gpt-4o-mini

Environment
  LEARNINGCODE_DIR            agent directory (default ~/.learningcode/agent)
  LEARNINGCODE_SPARK_BASE_URL default https://spark.learning.com.my/v1
  LEARNINGCODE_TOKEN          Spark token, skips the cached file
  LEARNINGCODE_PI_FLAGS       extra flags appended to every Pi launch
  OPENCODE_API_KEY            auth for the opencode-go / opencode-zen providers
  RIVER_API_KEY               auth for the river provider (or --login-provider river)
  EXPLABS_API_KEY             auth for the explabs provider (or --login-provider explabs)
  COMMANDCODE_API_KEY         auth for the commandcode provider (or --login-provider commandcode)
  ORCAROUTER_API_KEY          auth for the orcarouter provider (or --login-provider orcarouter)
  ${PI_AGENT_DIR_ENV}  set automatically; points Pi at the learningcode agent dir

Remote
  learningcode remote         continue this project's session from your phone
  learningcode remote help    how the phone side works
`;

/** True when the Pi args carry the student's own opening message. */
function hasPositionalPrompt(toPi) {
	const valueFlags = new Set(["--model", "--models", "--session", "--use-theme", "--theme", "--profile"]);
	for (let i = 0; i < toPi.length; i += 1) {
		const arg = toPi[i];
		if (arg.startsWith("-")) {
			if (!arg.startsWith("--")) continue;
			if (arg.includes("=")) continue;
			if (valueFlags.has(arg)) i += 1;
			continue;
		}
		return true;
	}
	return false;
}

/** Split our flags from the ones meant for Pi. */
function parseArgs(argv) {
	const own = { help: false, version: false, login: false, showConfig: false, loginProvider: null };
	const toPi = [];
	let explicitToken;
	let baseUrl;

	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];

		if (OWN_FLAGS.has(arg)) {
			if (arg === "--help" || arg === "-h") own.help = true;
			if (arg === "--version" || arg === "-v") own.version = true;
			if (arg === "--login") own.login = true;
			if (arg === "--show-config") own.showConfig = true;
			if (arg === "--no-intro") own.noIntro = true;
			continue;
		}

		if (OWN_FLAGS_WITH_VALUE.has(arg)) {
			const value = argv[i + 1];
			if (!value || value.startsWith("-")) {
				fail(`${arg} requires a value.`);
			}
			i += 1;
			if (arg === "--token") explicitToken = value;
			if (arg === "--base-url") baseUrl = value;
			if (arg === "--login-provider") own.loginProvider = value;
			continue;
		}

		// Support --flag=value for our value flags.
		const eq = arg.indexOf("=");
		if (arg.startsWith("--") && eq > 0) {
			const name = arg.slice(0, eq);
			if (OWN_FLAGS_WITH_VALUE.has(name)) {
				if (name === "--token") explicitToken = arg.slice(eq + 1);
				if (name === "--base-url") baseUrl = arg.slice(eq + 1);
				if (name === "--login-provider") own.loginProvider = arg.slice(eq + 1);
				continue;
			}
		}

		toPi.push(arg);
	}

	return { own, toPi, explicitToken, baseUrl };
}

/** The model spec the caller asked for, in either `--model X` or `--model=X` form. */
function readModel(toPi) {
	for (let i = 0; i < toPi.length; i += 1) {
		if (toPi[i] === "--model" && toPi[i + 1]) return toPi[i + 1];
		if (toPi[i].startsWith("--model=")) return toPi[i].slice("--model=".length);
	}
	return undefined;
}

/**
 * Fail early and legibly on an unsupported Node.
 *
 * `engines` in package.json only makes npm warn, and a warning scrolls past on
 * a lab machine. The install then succeeds and Pi dies somewhere deep in its own
 * start-up with a stack trace, which tells a student nothing. Set
 * LEARNINGCODE_SKIP_NODE_CHECK=1 to bypass if the machine genuinely works.
 */
function checkNodeVersion() {
	if (process.env.LEARNINGCODE_SKIP_NODE_CHECK === "1") return;
	const running = process.versions.node;
	if (compareVersions(running, REQUIRED_NODE) >= 0) return;

	throw new UserError(
		`Node ${REQUIRED_NODE} or newer is required; this is Node ${running}.\n` +
			"  winget upgrade --id OpenJS.NodeJS.22\n" +
			"  (or download the LTS build from nodejs.org)\n" +
			"  Then reinstall: npm i -g @stemtrooper/learningcode",
	);
}

function fail(message, code = 1) {
	process.stderr.write(`learningcode: ${message}\n`);
	process.exit(code);
}

/** Extra Pi flags the student exports for their machine, on every launch. */
/**
 * The catalogue Pi knows, as `pi --list-models` prints it. No request is made.
 * Empty on failure, so the picker falls back to Pi's default rather than failing
 * the launch.
 */
function piModelListing(piEntry, dir) {
	const result = spawnSync(process.execPath, [piEntry, "--list-models"], {
		encoding: "utf-8",
		timeout: 20000,
		// Same agent folder as the real session, so models.json (TLC-Spark,
		// TokenHarbor) is visible to the listing.
		env: { ...process.env, ...agentEnvironment({ dir, token: null }) },
	});
	return result.status === 0 ? result.stdout : "";
}
function extraPiFlags() {
	const raw = process.env.LEARNINGCODE_PI_FLAGS;
	return raw ? raw.split(/\s+/).filter(Boolean) : [];
}

const REMOTE_HELP = `learningcode remote - control this session from your phone

Usage
  learningcode remote [--resume]     run everything here and open the phone link
                                     through Cloudflare (the default)
  learningcode remote --server <url> --key <key>
                                     connect this directory to a hosted relay
  learningcode remote status         what is running, and where
  learningcode remote stop           stop the remote session
  learningcode remote rotate         invalidate every phone link, mint a new one
  learningcode remote-server         run the relay server for local development

Options
  --serve             start the relay inside this process, so there is no key
                      to copy and no second terminal. The phone link it prints
                      already points at this computer.
  --no-tunnel         keep the relay on your own wifi only (no Cloudflare)
  --tunnel            same as the default; kept so old instructions still work.
                      Needs cloudflared (winget install --id Cloudflare.cloudflared),
                      downloaded once on first run.
  --port <n>          relay port (default 8787)
  --resume            continue this project's most recent conversation instead
                      of starting a new one
  --server <url>      relay server, e.g. ws://school.example:8787/agent
                      (default: $LEARNINGCODE_REMOTE_SERVER)
  --key <key>         enrolment key from whoever runs the server
                      (default: $LEARNINGCODE_REMOTE_KEY)

The computer opens the connection to the server; nothing is exposed inbound.
The phone link, with a per-session token, is printed when you start.

Environment
  LEARNINGCODE_REMOTE_SERVER  relay server URL
  LEARNINGCODE_REMOTE_KEY     enrolment key
  LEARNINGCODE_REMOTE_HOST    server bind host (remote-server, default 127.0.0.1)
  LEARNINGCODE_REMOTE_PORT    server bind port (remote-server, default 8787)
  LEARNINGCODE_REMOTE_STATE   where the server keeps its registry
`;

/**
 * Parse `learningcode remote …` into a call.
 *
 * Returns null when the first argument is not a remote command, so the normal
 * launcher path is untouched for everything else. Subcommands are words
 * (`status`, `stop`) so a student typing `learningcode remote stop` does not
 * have to remember a flag.
 */
function parseRemoteCommand(argv) {
	if (argv[0] !== "remote" && argv[0] !== "remote-server") return null;

	const flags = {};
	const words = [];
	const rest = argv.slice(1);
	for (let i = 0; i < rest.length; i += 1) {
		const arg = rest[i];
		if (arg.startsWith("--")) {
			const eq = arg.indexOf("=");
			if (eq > 0) {
				flags[arg.slice(2, eq)] = arg.slice(eq + 1);
			} else if (rest[i + 1] && !rest[i + 1].startsWith("-")) {
				flags[arg.slice(2)] = rest[i + 1];
				i += 1;
			} else {
				flags[arg.slice(2)] = true;
			}
		} else {
			words.push(arg);
		}
	}
	return { command: argv[0], subcommand: words[0] ?? null, flags };
}

/**
 * A `--port` value as a number, or undefined when the flag is absent.
 *
 * A value-less `--port` parses to `true`, and `Number(true)` is NaN — which
 * reached `httpServer.listen(NaN)` and threw a RangeError stack at the student.
 * Reject it with a sentence instead.
 */
function portFlag(value) {
	if (value === undefined) return undefined;
	const text = String(value);
	if (!/^\d+$/.test(text)) {
		throw new UserError(`--port needs a number, like \`--port 8080\`.`);
	}
	return Number(text);
}

/** A string flag value, or undefined when absent. Rejects a value-less `--server`. */
function textFlag(value, name) {
	if (value === undefined) return undefined;
	if (value === true) throw new UserError(`${name} needs a value, like \`${name} <value>\`.`);
	return String(value);
}

async function runRemoteCommand({ command, subcommand, flags }) {
	if (flags.help || flags.h) {
		process.stdout.write(REMOTE_HELP);
		return;
	}

	if (command === "remote-server") {
		await runRemoteServer({
			port: portFlag(flags.port),
			host: textFlag(flags.host, "--host"),
		});
		return;
	}

	switch (subcommand) {
		case "help":
			process.stdout.write(REMOTE_HELP);
			return;
		case "status":
			await remoteStatus();
			return;
		case "stop":
			await remoteStop();
			return;
		case "rotate":
			await rotateRemote();
			return;
		case null: {
			// With no relay named anywhere, run the relay here and open it through
			// Cloudflare: one command, phone works from any network. A named relay
			// (--server/--key or the env vars) means the hosted path instead.
			const hostedRelay = Boolean(
				flags.server !== undefined ||
					flags.key !== undefined ||
					process.env.LEARNINGCODE_REMOTE_SERVER ||
					process.env.LEARNINGCODE_REMOTE_KEY,
			);
			const local = !hostedRelay && !flags.serve;
			const tunnel = Boolean(flags.tunnel) || (local && flags["no-tunnel"] !== true);
			await runRemote({
				cwd: process.cwd(),
				serverUrl: textFlag(flags.server, "--server"),
				enrollKey: textFlag(flags.key, "--key"),
				resume: Boolean(flags.resume),
				serve: Boolean(flags.serve) || local,
				tunnel,
				port: portFlag(flags.port),
				host: textFlag(flags.host, "--host"),
			});
			return;
		}
		default:
			fail(`unknown remote subcommand: ${subcommand}\nRun \`learningcode remote help\`.`);
	}
}

/** Non-fatal reachability probe so students get a useful message, not a stack trace. */
async function checkEndpoint(baseUrl, token) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
	try {
		const response = await fetch(`${baseUrl}/models`, {
			headers: { Authorization: `Bearer ${token}` },
			signal: controller.signal,
		});
		if (response.ok) return { ok: true };
		if (response.status === 401 || response.status === 403) return { ok: false, status: response.status, reason: "token rejected" };
		return { ok: false, status: response.status, reason: `HTTP ${response.status}` };
	} catch (error) {
		const reason = error?.name === "AbortError" ? "timed out after 5s" : error?.message;
		return { ok: false, reason };
	} finally {
		clearTimeout(timer);
	}
}

async function main() {
	const argv = process.argv.slice(2);

	// Remote runs before the launcher's own flag parsing: it has its own
	// grammar, and everything it does happens instead of an interactive session.
	const remoteCommand = parseRemoteCommand(argv);
	if (remoteCommand) {
		await runRemoteCommand(remoteCommand);
		return;
	}

	// learningcode doctor: a health check (read-only) with an optional --fix that
	// clears a rejected token cache. Never prints a key, and never prompts: a
	// read-only report must run unattended (scripts, CI, a teacher's laptop), so
	// it only reaches Spark when a token is already available. peekToken() is the
	// non-prompting resolver; resolveToken() here would block on a secret prompt.
	if (argv[0] === "doctor") {
		const dir = agentDir();
		const checkSpark = async (url) => {
			const token = await peekToken(dir);
			if (!token) return { ok: null, reason: "no token cached - run `learningcode --login`" };
			return checkEndpoint(url, token);
		};
		process.stdout.write(await doctorReport({ checkSpark }));
		if (argv[1] === "--fix") {
			const fixed = await fixStaleToken(dir, (t) => checkEndpoint(sparkBaseUrl(), t), () => readCachedToken(dir));
			process.stdout.write((fixed ?? "Nothing to fix - doctor is clean.") + "\n");
		}
		return;
	}

	const { own, toPi, explicitToken, baseUrl } = parseArgs(argv);

	if (own.help) {
		process.stdout.write(HELP);
		return;
	}

	const { version } = require("../package.json");
	if (own.version) {
		process.stdout.write(`${version}\n`);
		return;
	}

	checkNodeVersion();

	const dir = agentDir();

	// Once per upgrade, and only for an interactive session. The notice is handed
	// to the TUI (extensions/whats-new.ts) so it lands in the chat after the
	// banner, where it can be read, instead of being printed before Pi draws over it.
	const interactive = process.stdout.isTTY && !toPi.includes("-p") && !toPi.includes("--print") && !toPi.includes("--mode");
	let whatsNew = "";
	if (interactive) {
		const notice = await pendingNotice(version, dir);
		if (notice) {
			whatsNew = formatNotice(notice);
			await markNoticeShown(version, dir);
		}
	}

	const piEntry = resolvePiEntry();
	if (!piEntry) {
		fail(
			"could not locate @earendil-works/pi-coding-agent.\n" +
				"Reinstall with: npm i -g @stemtrooper/learningcode",
		);
	}

	if (baseUrl) {
		await ensureSparkProvider(dir).catch(() => {});
		await retargetProvider(dir, baseUrl);
	}
	await ensureSparkProvider(dir);
	await migrateSparkModelPrefs(dir);
	await ensureTokenHarborProvider(dir).catch(() => {});
	await ensureRiverProvider(dir).catch(() => {});
	await ensureExplabsProvider(dir).catch(() => {});
	await ensureCommandCodeProvider(dir).catch(() => {});
	// OrcaRouter's catalogue is per-key. A key stored through Pi's own `/login`
	// has no launcher hook, so the catalogue is re-synced here on the next launch
	// when the cache is missing or was built for a different key; a warm install
	// just reads the cache. Bounded, and never fatal to the launch.
	const orcaKey = await providerKey(dir, ORCAROUTER_PROVIDER).catch(() => null);
	await ensureOrcaRouterProvider(dir, {
		key: orcaKey ?? undefined,
		autoSync: true,
		timeoutMs: ORCAROUTER_STARTUP_TIMEOUT_MS,
	}).catch(() => {});
	await ensureThemes(dir);
	await ensureQuietStartup(dir);
	await ensureThinkingCycleKey(dir).catch(() => {});

	// `learningcode --login-provider <name>`: store a provider key so its models
	// appear in the picker. Only providers with a stored key are shown.
	if (own.loginProvider) {
		const provider = own.loginProvider.toLowerCase().replace(/\s+/g, "").replace(/\.ai$/, "").replace(/-/g, "");
		if (provider === "tokenharbor") {
			await ensureTokenHarborProvider(dir);
			process.stdout.write("Get a thk_ key at https://tokenharbor.ai/dashboard/api-keys (a free account works).\n");
			const key = (await promptSecret("TokenHarbor key (thk_...): ")).trim();
			if (!looksLikeTokenHarborKey(key)) {
				fail("that does not look like a TokenHarbor key (they start with thk_). Nothing was saved.");
			}
			await saveProviderKey(dir, TOKENHARBOR_PROVIDER, key);
			process.stdout.write("Saved. TokenHarbor models now appear in /model.\n");
			return;
		}
		if (provider === "river" || provider === "riverai") {
			await ensureRiverProvider(dir);
			process.stdout.write("Get an rv_ key at https://console.river.ai/keys (a free account works).\n");
			const key = (await promptSecret("River key (rv_...): ")).trim();
			if (!looksLikeRiverKey(key)) {
				fail("that does not look like a River key (they start with rv_). Nothing was saved.");
			}
			await saveProviderKey(dir, RIVER_PROVIDER, key);
			process.stdout.write("Saved. River models now appear in /model.\n");
			return;
		}
		if (provider === "explabs") {
			await ensureExplabsProvider(dir, { refresh: true });
			process.stdout.write(`Get an ExpLabs key at ${EXPLABS_KEY_PAGE}\n`);
			const key = (await promptSecret("ExpLabs key (xpl_...): ")).trim();
			if (!looksLikeExplabsKey(key)) {
				fail("that does not look like an ExpLabs key (they start with xpl_). Nothing was saved.");
			}
			await saveProviderKey(dir, EXPLABS_PROVIDER, key);
			process.stdout.write("Saved. ExpLabs models now appear in /model.\n");
			return;
		}
		if (provider === "commandcode") {
			await ensureCommandCodeProvider(dir);
			process.stdout.write("Get a CommandCode key at https://commandcode.ai/settings/keys (a paid plan; every plan but Go has API access).\n");
			const key = (await promptSecret("CommandCode key: ")).trim();
			if (!looksLikeCommandCodeKey(key)) {
				fail("that does not look like a CommandCode key. Nothing was saved.");
			}
			await saveProviderKey(dir, COMMANDCODE_PROVIDER, key);
			process.stdout.write("Saved. CommandCode models now appear in /model.\n");
			return;
		}
		if (provider === "orcarouter" || provider === "orca") {
			process.stdout.write(`Get an sk-orca- key at ${ORCAROUTER_KEY_PAGE}\n`);
			const key = (await promptSecret("OrcaRouter key (sk-orca-...): ")).trim();
			if (!looksLikeOrcaRouterKey(key)) {
				fail("that does not look like an OrcaRouter key (they start with sk-orca-). Nothing was saved.");
			}
			await saveProviderKey(dir, ORCAROUTER_PROVIDER, key);
			// Fetch the catalogue with the key, so /model lists the models this
			// account may actually reach rather than the public list.
			await ensureOrcaRouterProvider(dir, { refresh: true, key });
			process.stdout.write("Saved. OrcaRouter models now appear in /model.\n");
			return;
		}
		fail(`no login set up for "${own.loginProvider}". Available: ${TOKENHARBOR_PROVIDER}, ${RIVER_PROVIDER}, ${EXPLABS_PROVIDER}, ${COMMANDCODE_PROVIDER}, ${ORCAROUTER_PROVIDER}`);
	}

	// `--login` forces a fresh paste even when a token is already cached.
	const requestedModel = readModel(toPi);
	const persistedEarly = await persistedModelPrefs(dir);
	const effectiveModel = requestedModel ?? persistedEarly.defaultModel ?? `${PROVIDER_ID}/${MODEL_ID}`;
	// Default to the TLC theme without overriding an explicit CLI choice.
	// LEARNINGCODE_THEME flows through preferredTheme(), so it becomes the
	// forced value rather than suppressing it. NB: Pi's --theme loads a theme
	// *file or directory*, while --use-theme selects a theme *by name*.
	// Passing "tlc-dark" to --theme made Pi warn "[Theme conflicts] ...
	// theme path does not exist" on every login, so the name goes to
	// --use-theme.
	const userPickedTheme = toPi.some(
		(arg) =>
			arg === "--theme" ||
			arg.startsWith("--theme=") ||
			arg === "--use-theme" ||
			arg.startsWith("--use-theme="),
	);

	// Spark enforces one active generation per student, so parallel tool calls
	// would only earn 429s. Pi is serial by default, and the helper (sub-agent)
	// tool is gated off Spark at the extension layer — it stays in the active
	// set only on other providers. Skills and rules are pure prompt-token spend
	// against a 32K ceiling, so they stay off.
	// The model, theme, skills and extension flags are shared with
	// `learningcode remote` through lib/pi.mjs, so a remote session cannot drift
	// from an interactive one.
	// Only providers with a stored key (or env var) appear in /model. A student who
	// passed their own --model or --models keeps exactly what they asked for.
	// Persisted prefs (`defaultModel` via `/model` Ctrl+S, `enabledModels` via
	// `/scoped-models`) win over our defaults: forcing `--model`/`--models` on
	// every launch is what made the picker forget the student's scope.
	const userPickedModels = toPi.some((arg) => arg === "--models" || arg.startsWith("--models="));
	const persisted = persistedEarly;
	let scope = null;
	if (!requestedModel && !userPickedModels) {
		const plan = modelScopePlan({
			enabledModels: persisted.enabledModels,
			scopedProviders: await scopedProviders(dir),
			loggedIn: await loggedInProviders(dir),
			requiredModels: [effectiveModel],
			listModels: () => piModelListing(piEntry, dir),
		});
		if (plan?.seed) {
			// First launch: scope the picker to the providers already logged in.
			scope = plan.enabledModels;
			await seedModelPrefs(dir, { enabledModels: scope });
			await extendModelScope(dir, { providers: plan.providers });
		} else if (plan) {
			// A provider signed into after the seed (Pi's /login or
			// `--login-provider`) is missing from the scope, so its models never
			// appeared. Fold each newly-seen provider in once and record it as
			// considered, so this runs a single time per provider and a model the
			// student later unchecks is never brought back.
			await extendModelScope(dir, { patterns: plan.patterns, providers: plan.providers });
		}
	}
	if (!requestedModel && !persisted.defaultModel) {
		await seedModelPrefs(dir, { defaultModel: `${PROVIDER_ID}/${MODEL_ID}` });
	}

	const forced = forcedPiArgs({
		model: undefined,
		scope,
		theme: userPickedTheme ? null : preferredTheme(),
		extraFlags: extraPiFlags(),
	});

	// Everything Spark-specific is skipped when another provider is selected, so
	// `learningcode --model opencode-go/...` keeps working while Spark or your RunPod
	// is down, and without holding a token. `--list-models` only enumerates what Pi
	// can reach and makes no request, so it never needs a Spark token either.
	const listsModels = toPi.includes("--list-models") || toPi.some((arg) => arg.startsWith("--list-models="));
	const usesSpark = !listsModels && effectiveModel.startsWith(`${PROVIDER_ID}/`);
	let token;
	let tokenSource = "not required";

	if (usesSpark) {
		// With no token anywhere, a bare `learningcode` opens a prompt that looks like a
		// dead end. Name the hosted escape hatch before asking.
		if (!own.login && !(await hasToken(dir, explicitToken))) {
			process.stderr.write(
				"No Spark token configured, defaulting to " +
					`${PROVIDER_ID}/${MODEL_ID}.\n` +
					"  Using OpenCode Go instead?  learningcode --model opencode-go/glm-5.3-flash\n" +
					"  Full list:               learningcode --list-models opencode-go\n",
			);
		}

		// `--login` forces a fresh paste even when a cached or exported token
		// exists, so a rotated token can actually be replaced. An explicit
		// `--token` still wins when the two are combined.
		const resolved = await resolveToken(dir, explicitToken, { force: own.login });
		token = resolved.token;
		tokenSource = resolved.source;

		if (!looksLikeToken(token)) {
			process.stderr.write(
				'learningcode: warning - token does not start with "spark_live_"; ' +
					"it may not be a Spark token.\n",
			);
		}
		// Keep Pi's stored credential and the environment in step. See the note
		// beside saveProviderKey below.
		await saveProviderKey(dir, PROVIDER_ID, token);
		if (resolved.shouldCache) await writeCachedToken(dir, token);
	} else if (explicitToken) {
		process.stderr.write(
			`learningcode: --token only applies to ${PROVIDER_ID}; ignoring it for ${effectiveModel}.\n`,
		);
	}

	if (own.showConfig) {
		process.stdout.write(
			`version      ${version}\n` +
				`agent dir    ${dir}\n` +
				`models.json  ${modelsPath(dir)}\n` +
				`model        ${effectiveModel}\n` +
				`spark base   ${sparkBaseUrl()}\n` +
				`spark token  ${token ? `${token.slice(0, 12)}... (from ${tokenSource})` : "not required"}\n` +
				`pi entry     ${piEntry}\n`,
		);
		return;
	}

	if (usesSpark) {
		// A reachability probe earns a warning, not a delay. On a shared lab
		// network it can take a second or more, and all of it lands before the
		// student sees a prompt. Give it a small budget; if it has not answered
		// by then, start anyway — the first request and the /quota and /seats
		// errors already say what is wrong, in plain words.
		const health = await withinBudget(checkEndpoint(sparkBaseUrl(), token), STARTUP_HEALTH_BUDGET_MS);
		if (health && !health.ok) {
			process.stderr.write(
				`learningcode: warning - Spark at ${sparkBaseUrl()} is not answering (${health.reason}).\n` +
					"Continuing anyway; check your network or token if the first request fails.\n",
			);
		}
	}

	const childEnv = { ...process.env };

	// First-run tour: the intro extension auto-posts the scripted opener only
	// when the launcher confirms a bare interactive launch (never hijacking a
	// typed message). The extension owns the marker file; we only pass context.
	if (own.noIntro) childEnv[NO_INTRO_ENV] = "1";
	else if (
		shouldAutoIntro({
			interactive,
			seen: hasSeenIntro(dir),
			noIntro: false,
			hasInitialPrompt: hasPositionalPrompt(toPi),
		})
	)
		childEnv[AUTO_INTRO_ENV] = "1";

	// Pi prefers a stored credential in auth.json over the `$SPARK_API_KEY` the
	// provider config names, so leaving the token only in the environment lets the
	// two drift apart: Pi authenticates with whatever auth.json holds while the
	// /quota and /seats commands read the environment, and a stale entry then shows
	// up as a 401 on those two but not on completions. Writing the token to
	// auth.json as well makes every path use the same value whichever Pi prefers.
	const goKey = process.env.LEARNINGCODE_GO_KEY || process.env.OPENCODE_API_KEY;
	if (goKey && process.env.LEARNINGCODE_ALLOW_ZEN !== "1") {
		await saveProviderKey(dir, GO_PROVIDER, goKey);
		delete childEnv.OPENCODE_API_KEY;
		delete childEnv.LEARNINGCODE_GO_KEY;
	} else if (goKey) {
		process.stderr.write(
			"learningcode: LEARNINGCODE_ALLOW_ZEN=1 exposes OpenCode Zen, which bills per token.\n",
		);
	}

	const child = spawn(process.execPath, [piEntry, ...forced, ...toPi], {
		stdio: "inherit",
		env: {
			...childEnv,
			// Shared with `learningcode remote`: the agent dir and the Spark
			// token travel the same way whichever mode starts the agent.
			...agentEnvironment({ dir, token }),
			LEARNINGCODE_NOTICE: whatsNew,
		},
	});

	// Forward interrupts so Ctrl+C in the terminal reaches Pi rather than
	// orphaning it behind this wrapper.
	for (const signal of ["SIGINT", "SIGTERM"]) {
		process.on(signal, () => child.kill(signal));
	}

	child.on("error", (error) => fail(`failed to start Pi: ${error.message}`));
	child.on("exit", (code, signal) => {
		if (signal) process.kill(process.pid, signal);
		else process.exit(code ?? 0);
	});
}

main().catch((error) => {
	// A student gets one actionable line; never a stack trace. A developer
	// asks for the trace with LEARNINGCODE_DEBUG=1 (lib/failure.mjs: fatalMessage).
	fail(fatalMessage(error));
});
