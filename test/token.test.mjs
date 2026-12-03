import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveToken, writeCachedToken } from "../lib/token.mjs";

const scratch = () => mkdtemp(join(tmpdir(), "lc-token-"));
const OLD = "spark_live_old";
const FRESH = "spark_live_fresh";

/** `resolveToken` reads the environment first, so keep the developer's out. */
async function withoutTokenEnv(fn) {
	const saved = {
		LEARNINGCODE_TOKEN: process.env.LEARNINGCODE_TOKEN,
		SPARK_API_KEY: process.env.SPARK_API_KEY,
	};
	delete process.env.LEARNINGCODE_TOKEN;
	delete process.env.SPARK_API_KEY;
	try {
		return await fn();
	} finally {
		for (const [name, value] of Object.entries(saved)) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
	}
}

test("without --login a cached token is reused without prompting", async () => {
	const dir = await scratch();
	try {
		await withoutTokenEnv(async () => {
			await writeCachedToken(dir, OLD);
			const resolved = await resolveToken(dir, undefined, {
				prompt: () => assert.fail("a cached token should not prompt"),
			});
			assert.deepEqual(resolved, { token: OLD, source: "cached" });
		});
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("--login asks for a fresh token even when the cache holds one", async () => {
	const dir = await scratch();
	try {
		await withoutTokenEnv(async () => {
			await writeCachedToken(dir, OLD);
			let asked = 0;
			const resolved = await resolveToken(dir, undefined, {
				force: true,
				prompt: async () => {
					asked += 1;
					return FRESH;
				},
			});
			assert.equal(asked, 1);
			assert.deepEqual(resolved, { token: FRESH, source: "prompt", shouldCache: true });
		});
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("--login is not shadowed by an exported token", async () => {
	const dir = await scratch();
	try {
		await withoutTokenEnv(async () => {
			process.env.LEARNINGCODE_TOKEN = OLD;
			const resolved = await resolveToken(dir, undefined, {
				force: true,
				prompt: async () => FRESH,
			});
			assert.equal(resolved.token, FRESH, "the env token must not win over --login");
			assert.equal(resolved.source, "prompt");
		});
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("an explicit --token still wins when combined with --login", async () => {
	const dir = await scratch();
	try {
		await withoutTokenEnv(async () => {
			await writeCachedToken(dir, OLD);
			const resolved = await resolveToken(dir, FRESH, {
				force: true,
				prompt: () => assert.fail("an explicit token should not prompt"),
			});
			assert.deepEqual(resolved, { token: FRESH, source: "--token" });
		});
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});
