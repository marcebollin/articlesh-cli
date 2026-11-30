import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runCli } from "./cli-app";
import type { CliEnvironment } from "./config";

const id = "9d6518c9-fa1f-4277-a207-e907a7370887";
const secondId = "cd20dc78-3db9-4925-a5b9-dd36e119febe";
const summary = {
	id,
	name: "Field notes",
	description: null,
	articleCount: 0,
	createdAt: "2026-06-12T00:00:00Z",
	updatedAt: "2026-06-12T00:00:00Z",
};
const empty = { ...summary, items: [], elements: [], connections: [] };
const apiUrl = "https://boards.example.test";
const notFound = () =>
	Response.json(
		{ error: { code: "RESOURCE_NOT_FOUND", message: "Board not found." } },
		{ status: 404 },
	);

async function run(
	args: string[],
	environment: CliEnvironment = {
		ARTICLESH_TOKEN: "test-token",
		ARTICLESH_API_URL: apiUrl,
		ARTICLESH_CONFIG_PATH: join(tmpdir(), `articlesh-missing-${crypto.randomUUID()}.json`),
	},
) {
	let stdout = "",
		stderr = "";
	const code = await runCli({
		args,
		environment,
		io: {
			stdout: (message) => {
				stdout += message;
			},
			stderr: (message) => {
				stderr += message;
			},
		},
	});
	return { stdout, stderr, code };
}

afterEach(() => vi.unstubAllGlobals());

describe("board commands", () => {
	it("uses the stored credential and API origin for list, show and a pipeable export", async () => {
		const directory = await mkdtemp(join(tmpdir(), "articlesh-boards-"));
		const environment = { ARTICLESH_CONFIG_PATH: join(directory, "config.json") };
		try {
			await runCli({
				args: ["auth", "login", "--token-stdin", "--api-url", apiUrl],
				environment,
				stdin: Readable.from(["stored-token\n"]),
				io: { stdout() {}, stderr() {} },
			});
			const markdown = "# Field notes\n\n> First line\n";
			const fetcher = vi.fn(async (url: string, init: RequestInit) => {
				expect(init.method).toBe("GET");
				expect(new Headers(init.headers).get("authorization")).toBe("Bearer stored-token");
				if (url === `${apiUrl}/api/v1/boards`) return Response.json({ data: [summary] });
				if (url === `${apiUrl}/api/v1/boards/${id}`) return Response.json({ data: empty });
				expect(url).toBe(`${apiUrl}/api/v1/boards/${id}?format=markdown`);
				expect(new Headers(init.headers).get("accept")).toBe("text/markdown");
				return new Response(markdown, {
					headers: { "content-type": "text/markdown; charset=utf-8" },
				});
			});
			vi.stubGlobal("fetch", fetcher);
			const listed = await run(["boards", "list", "--json"], environment);
			expect(listed).toMatchObject({ code: 0, stderr: "" });
			expect(JSON.parse(listed.stdout)).toEqual([summary]);
			const shown = await run(["boards", "show", "Field notes", "--json"], environment);
			expect(shown).toMatchObject({ code: 0, stderr: "" });
			expect(JSON.parse(shown.stdout)).toEqual(empty);
			expect(await run(["boards", "export", "Field notes"], environment)).toEqual({
				code: 0,
				stdout: markdown,
				stderr: "",
			});
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	it("lists every exact duplicate ID on stderr for both commands", async () => {
		const fetcher = vi.fn(async () =>
			Response.json({
				data: [
					summary,
					{ ...summary, id: secondId },
					{ ...summary, name: "field notes", id: crypto.randomUUID() },
				],
			}),
		);
		vi.stubGlobal("fetch", fetcher);
		const show = await run(["boards", "show", "Field notes", "--json"]);
		expect(show).toMatchObject({ code: 1, stdout: "" });
		expect(JSON.parse(show.stderr)).toEqual({
			error: {
				code: "AMBIGUOUS_BOARD_NAME",
				message: expect.stringContaining("Use one of these IDs"),
				details: { matchingIds: [id, secondId] },
			},
		});
		const exported = await run(["boards", "export", "Field notes"]);
		expect(exported).toMatchObject({ code: 1, stdout: "" });
		expect(exported.stderr).toContain(id);
		expect(exported.stderr).toContain(secondId);
		expect(fetcher).toHaveBeenCalledTimes(2);
	});

	it.each(["field notes", "Field notes ", "Field"])(
		"requires an exact name for %j",
		async (name) => {
			vi.stubGlobal("fetch", async () => Response.json({ data: [summary] }));
			const result = await run(["boards", "show", name, "--json"]);
			expect(result).toMatchObject({ code: 1, stdout: "" });
			expect(JSON.parse(result.stderr).error.code).toBe("RESOURCE_NOT_FOUND");
		},
	);

	it("prefers an existing ID, then resolves a UUID-shaped name after a 404", async () => {
		const fetcher = vi
			.fn()
			.mockResolvedValueOnce(Response.json({ data: empty }))
			.mockResolvedValueOnce(notFound())
			.mockResolvedValueOnce(Response.json({ data: [{ ...summary, id: secondId, name: id }] }))
			.mockResolvedValueOnce(Response.json({ data: { ...empty, id: secondId, name: id } }));
		vi.stubGlobal("fetch", fetcher);
		const command = ["boards", "show", id, "--json"];
		expect(JSON.parse((await run(command)).stdout).id).toBe(id);
		expect(fetcher).toHaveBeenCalledTimes(1);
		expect(JSON.parse((await run(command)).stdout).id).toBe(secondId);
		expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
			`${apiUrl}/api/v1/boards/${id}`,
			`${apiUrl}/api/v1/boards/${id}`,
			`${apiUrl}/api/v1/boards`,
			`${apiUrl}/api/v1/boards/${secondId}`,
		]);
	});

	it("reports JSON errors and unexpected media types without writing a partial export", async () => {
		const fetcher = vi
			.fn()
			.mockResolvedValueOnce(
				Response.json(
					{ error: { code: "INSUFFICIENT_SCOPE", message: "Grant boards:read." } },
					{ status: 403 },
				),
			)
			.mockResolvedValueOnce(
				new Response("<html>Login</html>", { headers: { "content-type": "text/html" } }),
			);
		vi.stubGlobal("fetch", fetcher);
		expect(await run(["boards", "export", id])).toEqual({
			code: 1,
			stdout: "",
			stderr: "INSUFFICIENT_SCOPE: Grant boards:read.",
		});
		expect(await run(["boards", "export", id])).toMatchObject({
			code: 1,
			stdout: "",
			stderr: expect.stringContaining("INVALID_RESPONSE"),
		});
		expect(fetcher).toHaveBeenCalledTimes(2);
	});
});
