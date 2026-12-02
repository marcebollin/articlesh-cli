import { readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { afterEach, expect, it, vi } from "vitest";
import { runCli } from "./cli-app";
import { ArticlesApiError, createArticlesClient } from "./index";

const apiUrl = "https://notes.example.test";
const root = "/api/v1/notes";
const noteId = "9d6518c9-fa1f-4277-a207-e907a7370887";
const board = { kind: "board", id: "cd20dc78-3db9-4925-a5b9-dd36e119febe", label: "Research" };
const article = {
	kind: "article",
	id: "cd20dc78-3db9-4925-a5b9-dd36e119febf",
	label: "First article",
};
const source = {
	kind: "source",
	id: "cd20dc78-3db9-4925-a5b9-dd36e119febd",
	label: "Reading sources",
};
const notePath = `${root}/${noteId}`;
const taskId = "6a5aa997-7102-4c68-9626-13b44decb323";
const markdown = "\uFEFF# Reading list\r\n\r\n- [ ] Read an article 📚  ";
const note = {
	id: noteId,
	title: "Reading list",
	body: markdown,
	revision: 7,
	quickArticleId: null,
	createdAt: "2026-11-30T00:00:00Z",
	updatedAt: "2026-11-30T00:00:00Z",
};
const receipt = { id: noteId, revision: 8, updatedAt: "2026-11-30T00:01:00Z" };
const task = {
	id: taskId,
	noteId,
	noteTitle: note.title,
	label: "Read one paper",
	timeZone: "Pacific/Honolulu",
	day: "2026-11-29",
	nextDayAt: "2026-11-30T10:00:00Z",
	completed: true,
};
const detail = { ...note, links: [board, article], tasks: [task] };
const summary = {
	id: note.id,
	title: note.title,
	revision: note.revision,
	quickArticleId: note.quickArticleId,
	createdAt: note.createdAt,
	updatedAt: note.updatedAt,
	excerpt: "Read an article",
};
const page = <T>(items: T[], nextOffset: number | null = null) => ({ items, nextOffset });
const json = (data: unknown) => Response.json({ data });
const markdownResponse = (body: string | Uint8Array<ArrayBuffer>) =>
	new Response(body, { headers: { "content-type": "text/markdown; charset=utf-8" } });
const failed = (status: number, code: string, message: string) =>
	Response.json({ error: { code, message } }, { status });

function serve(...responses: Response[]) {
	const fetcher = vi.fn<typeof fetch>();
	for (const response of responses) fetcher.mockResolvedValueOnce(response);
	vi.stubGlobal("fetch", fetcher);
	return fetcher;
}

function expectRequest(
	fetcher: ReturnType<typeof serve>,
	index: number,
	method: string,
	path: string,
	body?: unknown,
) {
	const [input, init] = fetcher.mock.calls[index - 1];
	expect(String(input)).toBe(`${apiUrl}${path}`);
	expect(init?.method).toBe(method);
	expect(new Headers(init?.headers).get("authorization")).toBe("Bearer notes-test-token");
	if (body !== undefined) {
		expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
		expect(JSON.parse(String(init?.body))).toEqual(body);
	} else {
		expect(init?.body).toBeUndefined();
	}
}

async function run(args: string[], chunks: (string | Uint8Array)[] = []) {
	let stdout = "";
	let stderr = "";
	const code = await runCli({
		args: ["notes", ...args],
		environment: {
			ARTICLESH_API_URL: apiUrl,
			ARTICLESH_TOKEN: "notes-test-token",
			ARTICLESH_CONFIG_PATH: join(tmpdir(), `articlesh-${crypto.randomUUID()}.json`),
		},
		stdin: Readable.from(
			chunks.map((chunk) => (typeof chunk === "string" ? chunk : Buffer.from(chunk))),
		),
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

it("discovers notes commands without credentials or an HTTP request", async () => {
	const fetcher = serve();
	const result = await run([]);
	expect(result).toMatchObject({ code: 0, stderr: "" });
	for (const command of [
		"list",
		"search",
		"show",
		"export",
		"create",
		"edit",
		"delete",
		"targets",
		"link",
		"unlink",
		"today",
		"daily add",
		"daily rename",
		"daily remove",
		"daily check",
		"daily uncheck",
		"daily history",
	]) {
		expect(result.stdout).toContain(`articlesh notes ${command} `);
	}
	expect(fetcher).not.toHaveBeenCalled();
});

it("round-trips UTF-8 stdin and Markdown bytes, including a BOM, CRLF, and a split emoji", async () => {
	const fetcher = serve(json(note), markdownResponse(markdown), markdownResponse(""));
	const boardRef = `board:${board.id}`;
	const articleRef = `article:${article.id}`;
	const bytes = Buffer.from(markdown);
	const chunks = Array.from(bytes, (byte) => Uint8Array.of(byte));
	const created = await run(
		[
			"create",
			"--title",
			note.title,
			"--stdin",
			"--link",
			boardRef,
			"--link",
			articleRef,
			"--json",
		],
		chunks,
	);
	expect(created).toEqual({ code: 0, stdout: `${JSON.stringify(note)}\n`, stderr: "" });
	expectRequest(fetcher, 1, "POST", root, {
		title: note.title,
		body: markdown,
		links: [
			{ kind: board.kind, id: board.id },
			{ kind: article.kind, id: article.id },
		],
	});
	const exported = await run(["export", noteId]);
	expect(exported).toEqual({ code: 0, stdout: markdown, stderr: "" });
	expect(Buffer.from(exported.stdout)).toEqual(bytes);
	expectRequest(fetcher, 2, "GET", `${notePath}?format=markdown`);
	expect(new Headers(fetcher.mock.calls[1][1]?.headers).get("accept")).toBe("text/markdown");
	expect(await run(["show", noteId, "--markdown"])).toEqual({ code: 0, stdout: "", stderr: "" });
});

it("discovers targets, queries the reverse link, shows connections, and uses the shared link actions", async () => {
	const targets = page([source], 7);
	const listed = page([summary], 12);
	const fetcher = serve(
		json(targets),
		json(listed),
		json(listed),
		json(detail),
		json({ id: noteId }),
		json({ id: noteId }),
	);
	const ref = `board:${board.id}`;
	expect(
		await run([
			"targets",
			"source",
			"--query",
			"A & B?",
			"--offset",
			"6",
			"--limit",
			"1",
			"--json",
		]),
	).toEqual({ code: 0, stderr: "", stdout: `${JSON.stringify(targets)}\n` });
	expectRequest(fetcher, 1, "GET", `${root}/targets?offset=6&limit=1&kind=source&q=A+%26+B%3F`);
	expect(await run(["list", "--target", ref])).toEqual({
		code: 0,
		stderr: "More results. Repeat with --offset 12.",
		stdout: `${noteId}\trev 7\tReading list\n`,
	});
	expectRequest(fetcher, 2, "GET", `${root}?offset=0&limit=30&kind=board&targetId=${board.id}`);
	expect(await run(["search", "read a", "--target", ref])).toMatchObject({
		code: 0,
		stdout: expect.stringContaining(summary.excerpt),
	});
	expectRequest(
		fetcher,
		3,
		"GET",
		`${root}?offset=0&limit=30&q=read+a&kind=board&targetId=${board.id}`,
	);
	expect(await run(["show", noteId])).toMatchObject({
		code: 0,
		stderr: "",
		stdout: expect.stringContaining(`board:${board.id}\t${board.label}`),
	});
	expectRequest(fetcher, 4, "GET", notePath);
	for (const [index, action] of ["link", "unlink"].entries()) {
		expect(await run([action, noteId, ref, "--json"])).toMatchObject({ code: 0, stderr: "" });
		expectRequest(fetcher, index + 5, "POST", notePath, {
			action,
			target: { kind: board.kind, id: board.id },
		});
	}
});

it("requires the caller's revision, supports clearing the body, and only prints the edit receipt", async () => {
	const fetcher = serve(json(receipt), json(receipt), json({ id: noteId }));
	const invalidEdits = [
		["edit", noteId, "--title", "Draft"],
		["edit", noteId, "--revision", "1e2", "--title", "Draft"],
		["delete", noteId, "--revision", "0"],
		["delete", noteId],
	];
	for (const invalid of invalidEdits) {
		expect(await run(invalid)).toMatchObject({
			code: 1,
			stdout: "",
			stderr: expect.stringContaining("Pass a known positive revision"),
		});
	}
	expect(await run(["edit", noteId, "--revision", "7"])).toMatchObject({
		code: 1,
		stdout: "",
		stderr: expect.stringContaining("Pass --title, --stdin, or both"),
	});
	expect(fetcher).not.toHaveBeenCalled();
	expect(await run(["edit", noteId, "--revision", "7", "--title", "New title", "--json"])).toEqual({
		code: 0,
		stdout: `${JSON.stringify(receipt)}\n`,
		stderr: "",
	});
	expectRequest(fetcher, 1, "PATCH", notePath, { revision: 7, title: "New title" });
	expect(await run(["edit", noteId, "--revision", "8", "--stdin"])).toMatchObject({
		code: 0,
		stderr: "",
	});
	expectRequest(fetcher, 2, "PATCH", notePath, { revision: 8, body: "" });
	expect(await run(["delete", noteId, "--revision", "8"])).toMatchObject({ code: 0, stderr: "" });
	expectRequest(fetcher, 3, "DELETE", `${notePath}?revision=8`);
});

it("returns a stale-revision error with recovery steps and leaves the draft out of diagnostics", async () => {
	const stale = () => failed(409, "NOTE_CONFLICT", "This note has changed.");
	const fetcher = serve(stale(), stale(), stale());
	const draft = "\uFEFFMy private unsaved draft 📚  ";
	const edited = await run(
		["edit", noteId, "--revision", "6", "--title", "Draft title", "--stdin", "--json"],
		[draft],
	);
	expect(edited).toMatchObject({ code: 1, stdout: "" });
	const { error } = JSON.parse(edited.stderr);
	const draftPath: string = error.details.draftPath;
	try {
		expect(error).toMatchObject({
			code: "NOTE_CONFLICT",
			status: 409,
			message: expect.stringContaining(`notes show ${noteId} --json`),
		});
		expect(edited.stderr).not.toContain(draft);
		const saved = { revision: 6, title: "Draft title", body: draft };
		expect(JSON.parse(await readFile(draftPath, "utf8"))).toEqual(saved);
		if (process.platform !== "win32") expect((await stat(draftPath)).mode & 0o777).toBe(0o600);
		expectRequest(fetcher, 1, "PATCH", notePath, saved);
	} finally {
		await rm(dirname(draftPath), { recursive: true, force: true });
	}
	expect(await run(["delete", noteId, "--revision", "6"])).toMatchObject({
		code: 1,
		stdout: "",
		stderr: expect.stringContaining("latest revision"),
	});
	expectRequest(fetcher, 2, "DELETE", `${notePath}?revision=6`);
	const client = createArticlesClient({ apiUrl, token: "notes-test-token" });
	await expect(client.editNote(noteId, { revision: 6, body: draft })).rejects.toBeInstanceOf(
		ArticlesApiError,
	);
	expect(fetcher).toHaveBeenCalledTimes(3);
});

it("uses the task's stored day and zone in Today, check/uncheck, and paginated history", async () => {
	const idResult = () => json({ id: taskId });
	const fetcher = serve(
		idResult(),
		idResult(),
		json(page([task])),
		json(detail),
		idResult(),
		idResult(),
		json(page(["2026-11-27", "2026-11-28"], 2)),
		idResult(),
	);
	expect(
		await run(["daily", "add", noteId, "Read one paper", "--time-zone", task.timeZone]),
	).toMatchObject({ code: 0, stderr: "" });
	expectRequest(fetcher, 1, "POST", notePath, {
		action: "addDaily",
		label: task.label,
		timeZone: task.timeZone,
	});
	expect(await run(["daily", "rename", noteId, taskId, "Read two papers"])).toMatchObject({
		code: 0,
		stderr: "",
	});
	expectRequest(fetcher, 2, "POST", notePath, {
		action: "renameDaily",
		taskId,
		label: "Read two papers",
	});
	expect(await run(["today"])).toMatchObject({
		code: 0,
		stderr: "",
		stdout: expect.stringContaining(
			`[x] Read one paper\t${task.day} (${task.timeZone})\t${taskId}\tReading list (${noteId})`,
		),
	});
	expectRequest(fetcher, 3, "GET", `${root}/today?offset=0&limit=30`);
	expect(await run(["daily", "check", noteId, taskId.toUpperCase()])).toMatchObject({
		code: 0,
		stderr: "",
	});
	expectRequest(fetcher, 4, "GET", notePath);
	expectRequest(fetcher, 5, "POST", notePath, {
		action: "setDaily",
		taskId,
		day: task.day,
		completed: true,
	});
	expect(await run(["daily", "uncheck", noteId, taskId, "--day", task.day])).toMatchObject({
		code: 0,
		stderr: "",
	});
	expectRequest(fetcher, 6, "POST", notePath, {
		action: "setDaily",
		taskId,
		day: task.day,
		completed: false,
	});
	expect(await run(["daily", "history", noteId, taskId, "--limit", "2", "--json"])).toEqual({
		code: 0,
		stderr: "",
		stdout: '{"items":["2026-11-27","2026-11-28"],"nextOffset":2}\n',
	});
	expectRequest(fetcher, 7, "GET", `${notePath}/history?offset=0&limit=2&taskId=${taskId}`);
	expect(await run(["daily", "remove", noteId, taskId])).toMatchObject({ code: 0, stderr: "" });
	expectRequest(fetcher, 8, "POST", notePath, { action: "removeDaily", taskId });
});

it("rejects invalid flags, IDs, filters, dates and input before mutation", async () => {
	const fetcher = serve(json({ ...detail, tasks: [] }));
	for (const args of [
		["create", "--link", "board:bad-id"],
		["list", "--limit", "101"],
		["list", "--target", `category:${article.id}`],
		["link", "not-an-id", `board:${board.id}`],
		["show", noteId, "--json", "--markdown"],
		["daily", "add", noteId, "Read one paper", "--time-zone", "Invalid/Zone"],
		["daily", "check", noteId, taskId, "--day", "2026-02-30"],
	]) {
		expect(await run(args)).toMatchObject({ code: 1, stdout: "" });
	}
	expect(await run(["create", "--stdin"], [Uint8Array.of(0xff)])).toMatchObject({
		code: 1,
		stdout: "",
		stderr: "Markdown on stdin must be valid UTF-8.",
	});
	expect(fetcher).not.toHaveBeenCalled();
	expect(await run(["daily", "check", noteId, taskId])).toMatchObject({
		code: 1,
		stdout: "",
		stderr: "Daily task not found on this note.",
	});
	expect(fetcher).toHaveBeenCalledTimes(1);
});

it("keeps scope and Markdown transport errors on stderr with no partial body", async () => {
	const fetcher = serve(
		failed(403, "INSUFFICIENT_SCOPE", "Grant notes:read."),
		new Response("<html>Login</html>", { headers: { "content-type": "text/html" } }),
		markdownResponse(Uint8Array.of(0xff)),
	);
	expect(await run(["show", noteId, "--markdown"])).toEqual({
		code: 1,
		stdout: "",
		stderr: "INSUFFICIENT_SCOPE: Grant notes:read.",
	});
	for (const expected of ["Markdown note export", "UTF-8 Markdown note export"]) {
		expect(await run(["show", noteId, "--markdown"])).toMatchObject({
			code: 1,
			stdout: "",
			stderr: expect.stringContaining(expected),
		});
	}
	expect(fetcher).toHaveBeenCalledTimes(3);
});
