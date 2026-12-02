import { boardIdSchema } from "@articlesh/contracts";
import { parseArgs } from "node:util";
import { listArticlesCommand, showArticleCommand } from "./articles-cli";
import { ArticlesApiError, type createArticlesClient } from "./client";
import { authenticatedClient, type CliIo, type CliStdin, type Command } from "./cli-command";
import {
	clearStoredConfig,
	readStoredConfig,
	resolveConfig,
	writeStoredConfig,
	type CliEnvironment,
} from "./config";
import { noteCommands, notesHelp } from "./notes-cli";

const help = `articles.sh CLI

Usage:
  articlesh auth login --token-stdin [--api-url <url>]
  articlesh auth status
  articlesh auth logout
  articlesh add <url> [options]
  articlesh articles list [--offset <n>] [--limit <n>] [--json] [--api-url <url>]
  articlesh articles show <article-id> [--json] [--api-url <url>]
  articlesh boards list [--json] [--api-url <url>]
  articlesh boards show <name-or-id> [--json] [--api-url <url>]
  articlesh boards export <name-or-id> [--api-url <url>]
  articlesh notes <command> [options]

Permissions (Account → CLI access):
  articles:read    List and read your saved articles
  articles:write   Save articles with add
  boards:read      Read and export boards
  notes:read       Read notes, linked item names, and daily tasks
  notes:write      Create and edit notes, links, and daily tasks

Notes:
  Run articlesh notes --help for search, editing, links, Markdown, and daily tasks.

Boards:
  Use a token with boards:read. Names match case and whitespace exactly.
  If a name matches multiple boards, retry with an ID from stderr.
  Export writes the same Markdown as Copy Markdown → All articles.

Add options:
  --title <title>             Set a title
  --description <text>       Set a description
  --category <name>          Add a category (repeatable)
  --source                   Save or attach the URL source
  --no-scrape                Skip article scraping
  --api-url <url>             Override the API origin
  --json                     Print machine-readable output

Environment:
  ARTICLESH_TOKEN, ARTICLESH_API_URL, ARTICLESH_CONFIG_PATH
`;

const readTokenFromStdin = async (stdin: CliStdin) => {
	let raw = "";
	for await (const chunk of stdin) {
		raw += chunk.toString();
	}

	return raw.trim();
};

const loginCommand: Command = {
	path: ["auth", "login"],
	description: "Store a personal access token",
	async run({ args, environment, io, stdin }) {
		const { values } = parseArgs({
			args,
			options: {
				"token-stdin": { type: "boolean", default: false },
				"api-url": { type: "string" },
			},
			strict: true,
		});
		if (!values["token-stdin"]) {
			throw new Error(
				"Pass the token on stdin with `articlesh auth login --token-stdin`.",
			);
		}

		const token = await readTokenFromStdin(stdin);
		if (!token) {
			throw new Error("No token was received on stdin.");
		}

		const current = await readStoredConfig(environment);
		const path = await writeStoredConfig(
			{
				...current,
				token,
				apiUrl: values["api-url"] ?? current.apiUrl,
			},
			environment,
		);
		io.stdout(`Authenticated. Credentials saved to ${path}\n`);
		return 0;
	},
};

const logoutCommand: Command = {
	path: ["auth", "logout"],
	description: "Remove stored credentials",
	async run({ environment, io }) {
		await clearStoredConfig(environment);
		io.stdout("Stored articles.sh credentials removed.\n");
		return 0;
	},
};

const statusCommand: Command = {
	path: ["auth", "status"],
	description: "Show authentication configuration",
	async run({ environment, io }) {
		const config = await resolveConfig(environment);
		if (!config.token) {
			io.stdout(`Not authenticated. API: ${config.apiUrl}\n`);
			return 1;
		}

		io.stdout(`Authenticated via ${config.tokenSource}. API: ${config.apiUrl}\n`);
		return 0;
	},
};

const addCommand: Command = {
	path: ["add"],
	description: "Save an article",
	async run({ args, environment, io }) {
		const { values, positionals } = parseArgs({
			args,
			allowPositionals: true,
			options: {
				title: { type: "string" },
				description: { type: "string" },
				category: { type: "string", multiple: true },
				source: { type: "boolean", default: false },
				"no-scrape": { type: "boolean", default: false },
				"api-url": { type: "string" },
				json: { type: "boolean", default: false },
			},
			strict: true,
		});
		const [url, extra] = positionals;
		if (!url || extra) {
			throw new Error("Usage: articlesh add <url> [options]");
		}
		try {
			new URL(url);
		} catch {
			throw new Error("The article URL is invalid.");
		}

		const client = await authenticatedClient(environment, values["api-url"]);
		const article = await client.createArticle({
			url,
			scrape: !values["no-scrape"],
			title: values.title,
			description: values.description,
			categoryNames: values.category,
			saveSource: values.source,
			processInCloud: true,
		});

		if (values.json) {
			io.stdout(`${JSON.stringify(article)}\n`);
			return 0;
		}

		io.stdout(
			[
				`Saved ${article.title ?? article.url}`,
				`ID: ${article.id}`,
				`Status: ${article.processingStatus}`,
				"",
			].join("\n"),
		);
		return 0;
	},
};

class BoardLookupError extends Error {
	constructor(
		readonly code: "AMBIGUOUS_BOARD_NAME" | "RESOURCE_NOT_FOUND",
		message: string,
		readonly matchingIds?: string[],
	) {
		super(message);
	}
}

async function readBoardByNameOrId<T>(
	client: ReturnType<typeof createArticlesClient>,
	reference: string,
	readById: (id: string) => Promise<T>,
) {
	let missingId: ArticlesApiError | undefined;
	if (boardIdSchema.safeParse(reference).success) {
		try {
			return await readById(reference);
		} catch (error) {
			// A UUID can also be a board name. Only fall back after an absent ID.
			if (!(
				error instanceof ArticlesApiError &&
				error.status === 404 &&
				error.code === "RESOURCE_NOT_FOUND"
			)) {
				throw error;
			}
			missingId = error;
		}
	}
	const boards = await client.listBoards();
	const matches = boards.filter((board) => board.name === reference);
	if (matches.length === 0) {
		throw missingId ?? new BoardLookupError("RESOURCE_NOT_FOUND", "Board not found.");
	}
	if (matches.length > 1) {
		const ids = matches.map((board) => board.id);
		throw new BoardLookupError(
			"AMBIGUOUS_BOARD_NAME",
			`Several boards match ${JSON.stringify(reference)}. Use one of these IDs: ${ids.join(", ")}.`,
			ids,
		);
	}
	return readById(matches[0].id);
}

function boardCommand(action: "list" | "show" | "export"): Command {
	return {
		path: ["boards", action],
		description: `${action} a reading board`,
		async run({ args, environment, io }) {
			const { values, positionals } = parseArgs({
				args,
				allowPositionals: true,
				options: {
					"api-url": { type: "string" },
					json: { type: "boolean", default: false },
				},
			});
			const reference = positionals[0];
			const expectedArguments = action === "list" ? 0 : 1;
			if (positionals.length !== expectedArguments || reference === "") {
				throw new Error(
					`Usage: articlesh boards ${action}${action === "list" ? "" : " <name-or-id>"}`,
				);
			}
			if (action === "export" && values.json) {
				throw new Error("Use boards show --json for structured output.");
			}
			const client = await authenticatedClient(environment, values["api-url"]);
			if (action === "export") {
				io.stdout(await readBoardByNameOrId(client, reference, client.exportBoard));
			} else if (action === "list") {
				const boards = await client.listBoards();
				const output = values.json
					? JSON.stringify(boards)
					: boards.map((board) => `${board.id}\t${board.name}`).join("\n") || "No boards.";
				io.stdout(`${output}\n`);
			} else {
				const board = await readBoardByNameOrId(client, reference, client.getBoard);
				const output = values.json
					? JSON.stringify(board)
					: [
							`${board.name} (${board.id})`,
							...board.items.map(
								({ article, status, notes }) =>
									`[${status ?? "—"}] ${article.title ?? article.url}${notes ? ` — ${notes}` : ""}`,
							),
						].join("\n");
				io.stdout(`${output}\n`);
			}
			return 0;
		},
	};
}

const commands = [
	loginCommand,
	logoutCommand,
	statusCommand,
	addCommand,
	listArticlesCommand,
	showArticleCommand,
	boardCommand("list"),
	boardCommand("show"),
	boardCommand("export"),
	...noteCommands,
];

const findCommand = (args: string[]) => {
	return [...commands]
		.sort((left, right) => right.path.length - left.path.length)
		.find((command) => command.path.every((segment, index) => args[index] === segment));
};

export const runCli = async ({
	args,
	environment = process.env,
	io = {
		stdout: (message) => process.stdout.write(message),
		stderr: (message) => console.error(message),
	},
	stdin = process.stdin,
}: {
	args: string[];
	environment?: CliEnvironment;
	io?: CliIo;
	stdin?: CliStdin;
}) => {
	const endOfOptions = args.indexOf("--");
	const options = endOfOptions < 0 ? args : args.slice(0, endOfOptions);
	if (args.length === 0 || options.includes("--help") || options.includes("-h")) {
		io.stdout(args[0] === "notes" ? notesHelp : help);
		return 0;
	}

	const command = findCommand(args);
	if (!command) {
		io.stderr(`Unknown command: ${args.join(" ")}\n\n${help.trimEnd()}`);
		return 1;
	}

	try {
		return await command.run({
			args: args.slice(command.path.length),
			environment,
			io,
			stdin,
		});
	} catch (error) {
		const jsonOutput = options.includes("--json");
		if (error instanceof ArticlesApiError) {
			io.stderr(
				jsonOutput
					? JSON.stringify({
							error: {
								code: error.code,
								message: error.message,
								status: error.status,
								...(command.path[0] === "notes" && error.code === "NOTE_CONFLICT" &&
									error.details !== undefined ? { details: error.details } : {}),
							},
						})
					: `${error.code}: ${error.message}`,
			);
			return 1;
		}

		const message = error instanceof Error ? error.message : "Command failed.";
		io.stderr(
			jsonOutput
				? JSON.stringify({
						error: {
							code: error instanceof BoardLookupError ? error.code : "CLI_ERROR",
							message,
							...(error instanceof BoardLookupError && error.matchingIds
								? { details: { matchingIds: error.matchingIds } }
								: {}),
						},
					})
				: message,
		);
		return 1;
	}
};
