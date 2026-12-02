import { createArticlesClient } from "./client";
import { resolveConfig, type CliEnvironment } from "./config";

export type CliIo = {
	stdout: (message: string) => void;
	stderr: (message: string) => void;
};

export type CliStdin = AsyncIterable<Buffer | string>;

export type CommandContext = {
	args: string[];
	environment: CliEnvironment;
	io: CliIo;
	stdin: CliStdin;
};

export type Command = {
	path: string[];
	description: string;
	run: (context: CommandContext) => Promise<number>;
};

export async function authenticatedClient(environment: CliEnvironment, apiUrl?: string) {
	const config = await resolveConfig(environment);
	if (!config.token) {
		throw new Error(
			"Not authenticated. Run `articlesh auth login --token-stdin` or set ARTICLESH_TOKEN.",
		);
	}
	return createArticlesClient({ token: config.token, apiUrl: apiUrl ?? config.apiUrl });
}

export function print(io: CliIo, json: boolean | undefined, data: unknown, text: string) {
	io.stdout(`${json ? JSON.stringify(data) : text}\n`);
}

export function printPage<T>(
	io: CliIo,
	json: boolean | undefined,
	page: { items: T[]; nextOffset: number | null },
	row: (item: T) => string,
	empty: string,
) {
	print(io, json, page, page.items.map(row).join("\n") || empty);
	if (!json && page.nextOffset !== null) {
		io.stderr(`More results. Repeat with --offset ${page.nextOffset}.`);
	}
}
