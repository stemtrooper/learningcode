import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { TOKEN_ENV, TOKEN_FILE, UserError } from "./config.mjs";

const TOKEN_PREFIX = "spark_live_";

export function tokenPath(agentDir) {
	return join(agentDir, TOKEN_FILE);
}

export async function readCachedToken(agentDir) {
	try {
		const value = (await readFile(tokenPath(agentDir), "utf-8")).trim();
		return value || undefined;
	} catch (error) {
		if (error?.code !== "ENOENT") throw error;
		return undefined;
	}
}

async function writeCachedToken(agentDir, token) {
	const path = tokenPath(agentDir);
	await mkdir(dirname(path), { recursive: true });
	await writeFile(path, `${token}\n`, { encoding: "utf-8", mode: 0o600 });
	// `mode` only applies at creation; tighten it if the file already existed.
	await chmod(path, 0o600).catch(() => {});
}

/** Read a secret without echoing it. Falls back to a plain readline if raw mode is unavailable. */
export async function promptSecret(prompt) {
	const input = process.stdin;
	const output = process.stdout;

	if (!input.isTTY) {
		const rl = createInterface({ input, output });
		const answer = await rl.question(prompt);
		rl.close();
		return answer.trim();
	}

	process.stdout.write(prompt);
	return new Promise((resolve) => {
		const stdin = input;
		stdin.setRawMode(true);
		stdin.resume();
		stdin.setEncoding("utf-8");
		let value = "";

		const onData = (chunk) => {
			for (const char of chunk) {
				switch (char) {
					case "\r":
					case "\n":
					case "":
						stdin.setRawMode(false);
						stdin.pause();
						stdin.removeListener("data", onData);
						process.stdout.write("\n");
						resolve(value.trim());
						return;
					case "":
						stdin.setRawMode(false);
						stdin.pause();
						stdin.removeListener("data", onData);
						process.stdout.write("\n");
						resolve(undefined);
						return;
					case "":
					case "\b":
						if (value.length) {
							value = value.slice(0, -1);
							process.stdout.write("\b \b");
						}
						break;
					default:
						// Ignore control characters, accept printable input.
						if (char >= " ") {
							value += char;
							process.stdout.write("*");
						}
				}
			}
		};

		stdin.on("data", onData);
	});
}

/**
 * Resolve the personal Spark token, in precedence order:
 * explicit flag, environment, cached file, interactive prompt.
 *
 * Caching matters because a token is issued once and shown only once in the
 * Spark bench; a student who loses it has to ask for a rotation.
 *
 * `force` is what `learningcode --login` uses: it skips the environment and
 * cache and always asks. Without it, an explicit flag still wins, but a stale
 * cached or exported token would be reused silently even when the student is
 * trying to replace a token Spark has rotated. `prompt` is injectable so the
 * force path can be tested without a terminal.
 */
export async function resolveToken(
	agentDir,
	explicit,
	{ force = false, prompt = promptSecret } = {},
) {
	if (explicit) return { token: explicit.trim(), source: "--token" };

	if (!force) {
		const fromEnv = process.env.LEARNINGCODE_TOKEN || process.env[TOKEN_ENV];
		if (fromEnv) return { token: fromEnv.trim(), source: "environment" };

		const cached = await readCachedToken(agentDir);
		// A cached value that is not a Spark token is worse than no cache: it would be
		// sent to Spark, rejected, and reported as a 401 that looks like a revoked
		// token. Fall through and ask instead.
		if (cached && isSparkToken(cached)) return { token: cached, source: "cached" };
	}

	const entered = await prompt(
		"Paste your Spark API token (Bench > Issue / rotate token): ",
	);
	if (!entered) throw new UserError("No token entered. Run `learningcode --help` for non-interactive setup.");
	return { token: entered, source: "prompt", shouldCache: true };
}

export function looksLikeToken(token) {
	return isSparkToken(token);
}

/**
 * Whether a value could be a Spark token at all. Spark mints them as
 * `spark_live_<secret>`, so anything else in the cache slot came from somewhere
 * else and must not be sent to Spark.
 *
 * The length of the secret is deliberately not checked: Spark chooses it, and
 * tightening this to today's value would start rejecting valid tokens the day
 * that changes. Requiring something after the prefix is the safe minimum.
 */
export const isSparkToken = (token) =>
	typeof token === "string" &&
	token.startsWith(TOKEN_PREFIX) &&
	token.length > TOKEN_PREFIX.length;

/** True when a token can be found without asking the student anything. */
export async function hasToken(agentDir, explicit) {
	if (explicit) return true;
	if (process.env.LEARNINGCODE_TOKEN || process.env[TOKEN_ENV]) return true;
	return Boolean(await readCachedToken(agentDir));
}

/**
 * Resolve a token without ever prompting: explicit flag, environment, then the
 * cache (only when it looks like a Spark token). Returns null when none is
 * available.
 *
 * Read-only callers use this instead of `resolveToken` so they can run
 * unattended. `learningcode doctor` is the motivating case: it is advertised as
 * a health check, and a health check that blocks on a secret prompt hangs in a
 * script or CI run.
 */
export async function peekToken(agentDir, explicit) {
	if (explicit) return explicit.trim() || null;
	const fromEnv = process.env.LEARNINGCODE_TOKEN || process.env[TOKEN_ENV];
	if (fromEnv) return fromEnv.trim() || null;
	const cached = await readCachedToken(agentDir);
	return cached && isSparkToken(cached) ? cached : null;
}

/**
 * The leading fragment of the cached token, for display only.
 *
 * Spark keeps `raw.slice(0, 18)` as tokenPrefix for the same reason, so showing
 * this much identifies a token without disclosing it. Nothing here ever returns
 * the full value.
 */
export async function cachedTokenPrefix(agentDir, length = 18) {
	const token = await readCachedToken(agentDir);
	return token ? token.slice(0, length) : undefined;
}

export { writeCachedToken };