import { parseArgs } from "node:util";
import { ArticlesApiError, createArticlesClient } from "./client";
import {
	clearStoredConfig,
	readStoredConfig,
	resolveConfig,
	writeStoredConfig,
	type CliEnvironment,
} from "./config";

type CliIo = {
	stdout: (message: string) => void;
	stderr: (message: string) => void;
};

type CommandContext = {
	args: string[];
	environment: CliEnvironment;
	io: CliIo;
};

type Command = {
	path: string[];
	description: string;
	run: (context: CommandContext) => Promise<number>;
};

const help = `articles.sh CLI

Usage:
  articlesh auth login --token <token> [--api-url <url>]
  articlesh auth status
  articlesh auth logout
  articlesh add <url> [options]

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

const loginCommand: Command = {
	path: ["auth", "login"],
	description: "Store a personal access token",
	async run({ args, environment, io }) {
		const { values } = parseArgs({
			args,
			options: {
				token: { type: "string" },
				"api-url": { type: "string" },
			},
			strict: true,
		});
		if (!values.token) {
			throw new Error("--token is required.");
		}

		const current = await readStoredConfig(environment);
		const path = await writeStoredConfig(
			{
				...current,
				token: values.token,
				apiUrl: values["api-url"] ?? current.apiUrl,
			},
			environment,
		);
		io.stdout(`Authenticated. Credentials saved to ${path}`);
		return 0;
	},
};

const logoutCommand: Command = {
	path: ["auth", "logout"],
	description: "Remove stored credentials",
	async run({ environment, io }) {
		await clearStoredConfig(environment);
		io.stdout("Stored articles.sh credentials removed.");
		return 0;
	},
};

const statusCommand: Command = {
	path: ["auth", "status"],
	description: "Show authentication configuration",
	async run({ environment, io }) {
		const config = await resolveConfig(environment);
		if (!config.token) {
			io.stdout(`Not authenticated. API: ${config.apiUrl}`);
			return 1;
		}

		io.stdout(`Authenticated via ${config.tokenSource}. API: ${config.apiUrl}`);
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

		const config = await resolveConfig(environment);
		if (!config.token) {
			throw new Error(
				"Not authenticated. Run `articlesh auth login --token <token>` or set ARTICLESH_TOKEN.",
			);
		}

		const client = createArticlesClient({
			token: config.token,
			apiUrl: values["api-url"] ?? config.apiUrl,
		});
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
			io.stdout(JSON.stringify(article));
			return 0;
		}

		io.stdout(
			[
				`Saved ${article.title ?? article.url}`,
				`ID: ${article.id}`,
				`Status: ${article.processingStatus}`,
			].join("\n"),
		);
		return 0;
	},
};

const commands = [loginCommand, logoutCommand, statusCommand, addCommand];

const findCommand = (args: string[]) => {
	return [...commands]
		.sort((left, right) => right.path.length - left.path.length)
		.find((command) =>
			command.path.every((segment, index) => args[index] === segment),
		);
};

export const runCli = async ({
	args,
	environment = process.env,
	io = {
		stdout: (message) => console.log(message),
		stderr: (message) => console.error(message),
	},
}: {
	args: string[];
	environment?: CliEnvironment;
	io?: CliIo;
}) => {
	if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
		io.stdout(help.trimEnd());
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
		});
	} catch (error) {
		const jsonOutput = args.includes("--json");
		if (error instanceof ArticlesApiError) {
			io.stderr(
				jsonOutput
					? JSON.stringify({
							error: {
								code: error.code,
								message: error.message,
								status: error.status,
							},
						})
					: `${error.code}: ${error.message}`,
			);
			return 1;
		}

		const message = error instanceof Error ? error.message : "Command failed.";
		io.stderr(
			jsonOutput
				? JSON.stringify({ error: { code: "CLI_ERROR", message } })
				: message,
		);
		return 1;
	}
};
