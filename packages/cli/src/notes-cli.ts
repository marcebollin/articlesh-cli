import {
	linkKindSchema,
	noteIdSchema,
	pageInputSchema,
	type DailyTask,
	type EditNoteInput,
	type NoteTarget,
} from "@articlesh/contracts";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs, type ParseArgsOptionsConfig } from "node:util";
import { z } from "zod";
import { authenticatedClient, print, printPage, type CliIo, type CliStdin, type Command } from "./cli-command";
import { ArticlesApiError } from "./client";

const commonOptions = {
	json: { type: "boolean" },
	"api-url": { type: "string" },
} satisfies ParseArgsOptionsConfig;

const pageOptions = {
	offset: { type: "string" },
	limit: { type: "string" },
} satisfies ParseArgsOptionsConfig;

const pagination = "[--offset <n>] [--limit <n>]";

type NoteArgs<Options extends ParseArgsOptionsConfig> = ReturnType<
	typeof parseArgs<{
		allowPositionals: true;
		options: Options & typeof commonOptions;
	}>
>["values"];

function noteCommand<const Options extends ParseArgsOptionsConfig>(
	path: string,
	operands: string,
	count: number,
	options: Options,
	run: (context: {
		args: string[];
		values: NoteArgs<Options>;
		client: () => ReturnType<typeof authenticatedClient>;
		io: CliIo;
		stdin: CliStdin;
	}) => Promise<void>,
): Command {
	const description = `articlesh notes ${path}${operands ? ` ${operands}` : ""}`;
	return {
		path: ["notes", ...path.split(" ")],
		description,
		async run({ args, environment, io, stdin }) {
			const { values, positionals } = parseArgs({
				args,
				allowPositionals: true,
				options: { ...commonOptions, ...options },
			});
			if (positionals.length !== count || positionals.includes("")) {
				throw new Error(`Usage: ${description}`);
			}
			const apiUrl =
				"api-url" in values && typeof values["api-url"] === "string"
					? values["api-url"]
					: undefined;
			try {
				await run({
					args: positionals,
					values,
					client: () => authenticatedClient(environment, apiUrl),
					io,
					stdin,
				});
			} catch (error) {
				if (error instanceof z.ZodError) {
					throw new Error(
						error.issues
							.map(({ path, message }) => (path.length ? `${path.join(".")}: ${message}` : message))
							.join("\n"),
					);
				}
				throw error;
			}
			return 0;
		},
	};
}

function parseTarget(value: string): NoteTarget {
	const [referenceKind, id, extra] = value.split(":");
	const kind = linkKindSchema.safeParse(referenceKind);
	if (extra !== undefined || !kind.success || !noteIdSchema.safeParse(id).success) {
		throw new Error(
			"Use a link target such as board:<id>. Find IDs with `articlesh notes targets <article|board|source>`.",
		);
	}
	return { kind: kind.data, id };
}

function parseRevision(value?: string) {
	const revision = Number(value);
	if (!value || !/^\d+$/.test(value) || !Number.isSafeInteger(revision) || revision < 1) {
		throw new Error(
			"Pass a known positive revision with --revision. Find it with `articlesh notes show <note-id> --json`.",
		);
	}
	return revision;
}

async function readMarkdown(stdin: CliStdin) {
	const chunks: Buffer[] = [];
	for await (const chunk of stdin) {
		chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
	}
	try {
		return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks));
	} catch {
		throw new Error("Markdown on stdin must be valid UTF-8.");
	}
}

async function saveDraft(draft: EditNoteInput) {
	const directory = await mkdtemp(resolve(tmpdir(), "articlesh-note-"));
	const path = join(directory, "draft.json");
	try {
		await writeFile(path, `${JSON.stringify(draft)}\n`, { mode: 0o600 });
		return path;
	} catch (error) {
		await rm(directory, { recursive: true, force: true }).catch(() => {});
		throw error;
	}
}

async function withConflictHint<T>(id: string, write: () => Promise<T>, draft?: EditNoteInput) {
	try {
		return await write();
	} catch (error) {
		if (!(error instanceof ArticlesApiError) || error.status !== 409) throw error;
		const draftPath = draft && (await saveDraft(draft).catch(() => undefined));
		throw new ArticlesApiError({
			code: error.code,
			status: error.status,
			details: draftPath ? { draftPath } : error.details,
			message: [
				error.message,
				draftPath
					? `Draft saved to ${JSON.stringify(draftPath)}.`
					: draft
						? "Could not save a recovery file. Keep the original input."
						: "",
				`Run articlesh notes show ${id} --json to inspect the latest text and revision.`,
				"Review the saved version before retrying with the latest revision.",
			]
				.filter(Boolean)
				.join(" "),
		});
	}
}

const field = (value: string) => value.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ");
const noteTitle = (title: string) => field(title.trim()) || "(untitled)";
const targetRow = (target: NoteTarget & { label: string }) =>
	`${target.kind}:${target.id}\t${field(target.label)}`;
const taskRow = (task: DailyTask) =>
	`[${task.completed ? "x" : " "}] ${field(task.label)}\t${task.day} (${task.timeZone})\t${task.id}`;

function listCommand(action: "list" | "search") {
	const search = action === "search";
	return noteCommand(
		action,
		`${search ? "<query> " : ""}[--target <kind:id>] ${pagination}`,
		search ? 1 : 0,
		{ ...pageOptions, target: { type: "string" } },
		async ({ args: [q], values, client, io }) => {
			const page = pageInputSchema.parse(values);
			const target = values.target === undefined ? undefined : parseTarget(values.target);
			const data = await (await client()).listNotes({ ...page, q, target });
			printPage(
				io,
				values.json,
				data,
				(note) =>
					`${note.id}\trev ${note.revision}\t${noteTitle(note.title)}${search && note.excerpt ? `\t${field(note.excerpt)}` : ""}`,
				"No matching notes.",
			);
		},
	);
}

function linkCommand(action: "link" | "unlink") {
	return noteCommand(
		action,
		"<note-id> <kind:id>",
		2,
		{},
		async ({ args: [id, reference], values, client, io }) => {
			const target = parseTarget(reference);
			const result = await (await client()).actOnNote(id, { action, target });
			const message = action === "link" ? "Linked" : "Unlinked";
			print(
				io,
				values.json,
				result,
				`${message} ${target.kind}:${target.id} and note ${result.id}.`,
			);
		},
	);
}

function dailyStateCommand(action: "check" | "uncheck") {
	return noteCommand(
		`daily ${action}`,
		"<note-id> <task-id> [--day <YYYY-MM-DD>]",
		2,
		{ day: { type: "string" } },
		async ({ args: [id, taskReference], values, client, io }) => {
			const taskId = noteIdSchema.parse(taskReference).toLowerCase();
			let day = values.day === undefined ? undefined : z.iso.date().parse(values.day);
			const articles = await client();
			if (day === undefined) {
				const note = await articles.getNote(id);
				day = note.tasks.find((task) => task.id === taskId)?.day;
				if (day === undefined) throw new Error("Daily task not found on this note.");
			}
			const completed = action === "check";
			const result = await articles.actOnNote(id, { action: "setDaily", taskId, day, completed });
			print(
				io,
				values.json,
				result,
				`${completed ? "Checked" : "Reopened"} ${result.id} for ${day}.`,
			);
		},
	);
}

const subcommands = [
	listCommand("list"),
	listCommand("search"),
	noteCommand("export", "<note-id>", 1, {}, async ({ args: [id], values, client, io }) => {
		if (values.json) throw new Error("Use notes show --json for structured output.");
		io.stdout(await (await client()).exportNote(id));
	}),
	noteCommand(
		"show",
		"<note-id> [--markdown | --json]",
		1,
		{ markdown: { type: "boolean" } },
		async ({ args: [id], values, client, io }) => {
			if (values.markdown && values.json) throw new Error("Choose either --markdown or --json.");
			const articles = await client();
			if (values.markdown) {
				io.stdout(await articles.exportNote(id));
				return;
			}
			const note = await articles.getNote(id);
			const lines = [
				`${noteTitle(note.title)} (${note.id}, rev ${note.revision})`,
				...note.links.map(targetRow),
				...note.tasks.map(taskRow),
			];
			print(
				io,
				values.json,
				note,
				note.body ? `${lines.join("\n")}\n\n${note.body}` : lines.join("\n"),
			);
		},
	),
	noteCommand(
		"create",
		"[--title <title>] [--stdin] [--link <kind:id>]…",
		0,
		{
			title: { type: "string" },
			stdin: { type: "boolean" },
			link: { type: "string", multiple: true },
		},
		async ({ values, client, io, stdin }) => {
			const links = values.link?.map(parseTarget);
			const articles = await client();
			const body = values.stdin ? await readMarkdown(stdin) : undefined;
			const note = await articles.createNote({ title: values.title, body, links });
			print(
				io,
				values.json,
				note,
				`Created ${noteTitle(note.title)} (${note.id}, rev ${note.revision}).`,
			);
		},
	),
	noteCommand(
		"edit",
		"<note-id> --revision <n> [--title <title>] [--stdin]",
		1,
		{
			revision: { type: "string" },
			title: { type: "string" },
			stdin: { type: "boolean" },
		},
		async ({ args: [id], values, client, io, stdin }) => {
			noteIdSchema.parse(id);
			const revision = parseRevision(values.revision);
			if (values.title === undefined && !values.stdin) {
				throw new Error("Pass --title, --stdin, or both to edit a note.");
			}
			const articles = await client();
			const body = values.stdin ? await readMarkdown(stdin) : undefined;
			const draft = { revision, title: values.title, body };
			const note = await withConflictHint(id, () => articles.editNote(id, draft), draft);
			print(io, values.json, note, `Updated ${note.id} (rev ${note.revision}).`);
		},
	),
	noteCommand(
		"delete",
		"<note-id> --revision <n>",
		1,
		{ revision: { type: "string" } },
		async ({ args: [id], values, client, io }) => {
			const revision = parseRevision(values.revision);
			const articles = await client();
			const result = await withConflictHint(id, () => articles.deleteNote(id, revision));
			print(io, values.json, result, `Deleted ${result.id}.`);
		},
	),
	noteCommand(
		"targets",
		`<article|board|source> [--query <text>] ${pagination}`,
		1,
		{
			...pageOptions,
			query: { type: "string" },
		},
		async ({ args: [targetKind], values, client, io }) => {
			const kind = linkKindSchema.parse(targetKind);
			const page = pageInputSchema.parse(values);
			const data = await (await client()).listNoteTargets({ ...page, kind, q: values.query });
			printPage(io, values.json, data, targetRow, "No matching targets.");
		},
	),
	linkCommand("link"),
	linkCommand("unlink"),
	noteCommand("today", pagination, 0, pageOptions, async ({ values, client, io }) => {
		const page = pageInputSchema.parse(values);
		const data = await (await client()).listToday(page);
		printPage(
			io,
			values.json,
			data,
			(task) => `${taskRow(task)}\t${noteTitle(task.noteTitle)} (${task.noteId})`,
			"No daily tasks.",
		);
	}),
	noteCommand(
		"daily add",
		"<note-id> <label> [--time-zone <zone>]",
		2,
		{
			"time-zone": { type: "string" },
		},
		async ({ args: [id, label], values, client, io }) => {
			const timeZone = values["time-zone"] ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
			const result = await (await client()).actOnNote(id, { action: "addDaily", label, timeZone });
			print(io, values.json, result, `Added daily task ${result.id} (${timeZone}).`);
		},
	),
	noteCommand(
		"daily rename",
		"<note-id> <task-id> <label>",
		3,
		{},
		async ({ args: [id, taskId, label], values, client, io }) => {
			const result = await (await client()).actOnNote(id, { action: "renameDaily", taskId, label });
			print(io, values.json, result, `Renamed daily task ${result.id}.`);
		},
	),
	noteCommand(
		"daily remove",
		"<note-id> <task-id>",
		2,
		{},
		async ({ args: [id, taskId], values, client, io }) => {
			const result = await (await client()).actOnNote(id, { action: "removeDaily", taskId });
			print(io, values.json, result, `Removed daily task ${result.id}.`);
		},
	),
	dailyStateCommand("check"),
	dailyStateCommand("uncheck"),
	noteCommand(
		"daily history",
		`<note-id> <task-id> ${pagination}`,
		2,
		pageOptions,
		async ({ args: [id, taskId], values, client, io }) => {
			const page = pageInputSchema.parse(values);
			const data = await (await client()).listDailyHistory(id, taskId, page);
			printPage(io, values.json, data, (day) => day, "No completion dates.");
		},
	),
];

export const notesHelp = `articles.sh notes

Usage:
${subcommands.map((command) => `  ${command.description}`).join("\n")}

Options:
  --stdin                  Read the entire UTF-8 Markdown body from stdin
  --markdown               Write the exact Markdown body to stdout
  --json                   Print structured output (pages have items and nextOffset)
  --api-url <url>          Override the API origin

Read with notes:read and write with notes:write.
Use targets to find IDs and list --target to find notes from a linked item.
Use the displayed revision when editing or deleting.
A stale edit saves a private recovery draft and prints its path to stderr.
Daily dates come from the task's stored time zone. Pass --day to use a date
from Today without an additional read.
`;

export const noteCommands: Command[] = [
	...subcommands,
	{
		path: ["notes"],
		description: "Manage library notes",
		async run({ args, io }) {
			if (args.length) throw new Error("Unknown notes command. Run `articlesh notes --help`.");
			io.stdout(notesHelp);
			return 0;
		},
	},
];
