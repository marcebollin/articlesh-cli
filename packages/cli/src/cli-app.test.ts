import { mkdtemp, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { runCli } from "./cli-app";

const createIo = () => {
	const stdout: string[] = [];
	const stderr: string[] = [];
	return {
		stdout,
		stderr,
		io: {
			stdout: (message: string) => stdout.push(message),
			stderr: (message: string) => stderr.push(message),
		},
	};
};

describe("articles.sh CLI", () => {
	it("documents articlesh as the canonical executable", async () => {
		const output = createIo();
		const code = await runCli({ args: ["--help"], io: output.io });

		expect(code).toBe(0);
		expect(output.stdout.join("\n")).toContain("articlesh add <url>");
		expect(output.stdout.join("\n")).toContain("articlesh boards list [--json]");
		expect(output.stdout.join("\n")).toContain("articlesh boards show <name-or-id>");
		expect(output.stdout.join("\n")).toContain("articlesh boards export <name-or-id>");
		expect(output.stdout.join("\n")).toContain(
			"articlesh auth login --token-stdin",
		);
		expect(output.stdout.join("\n")).not.toContain("--token <token>");
		expect(output.stdout.join("\n")).not.toContain("  articles add <url>");
	});

	it("stores and removes credentials with restrictive permissions", async () => {
		const directory = await mkdtemp(join(tmpdir(), "articlesh-cli-"));
		const path = join(directory, "config.json");
		const environment = { ARTICLESH_CONFIG_PATH: path };
		const output = createIo();

		expect(
			await runCli({
				args: ["auth", "login", "--token-stdin"],
				environment,
				io: output.io,
				stdin: Readable.from(["artsh_pat_example\n"]),
			}),
		).toBe(0);
		expect(JSON.parse(await readFile(path, "utf8"))).toEqual({
			token: "artsh_pat_example",
		});
		expect((await stat(path)).mode & 0o777).toBe(0o600);

		expect(
			await runCli({
				args: ["auth", "logout"],
				environment,
				io: output.io,
			}),
		).toBe(0);
	});

	it("does not accept tokens as command-line arguments", async () => {
		const output = createIo();
		const code = await runCli({
			args: ["auth", "login", "--token", "artsh_pat_do_not_accept"],
			io: output.io,
		});

		expect(code).toBe(1);
		expect(output.stderr.join("\n")).not.toContain("artsh_pat_do_not_accept");
	});

	it("rejects unsafe API origins before storing credentials", async () => {
		const directory = await mkdtemp(join(tmpdir(), "articlesh-cli-"));
		const path = join(directory, "config.json");
		const environment = { ARTICLESH_CONFIG_PATH: path };
		const output = createIo();

		const code = await runCli({
			args: [
				"auth",
				"login",
				"--token-stdin",
				"--api-url",
				"http://example.com",
			],
			environment,
			io: output.io,
			stdin: Readable.from(["artsh_pat_example\n"]),
		});

		expect(code).toBe(1);
		expect(output.stderr.join("\n")).toContain("must use HTTPS");
	});

	it("reports environment authentication without exposing the token", async () => {
		const output = createIo();
		const code = await runCli({
			args: ["auth", "status"],
			environment: {
				ARTICLESH_TOKEN: "artsh_pat_do_not_print",
				ARTICLESH_API_URL: "https://example.test",
			},
			io: output.io,
		});

		expect(code).toBe(0);
		expect(output.stdout.join("\n")).toContain("ARTICLESH_TOKEN");
		expect(output.stdout.join("\n")).not.toContain("artsh_pat_do_not_print");
	});
});
