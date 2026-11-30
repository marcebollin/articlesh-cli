import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";
import { normalizeSafeApiUrl } from "./api-url";

const configSchema = z.object({
	token: z.string().min(1).optional(),
	apiUrl: z.string().url().optional(),
});

export type CliEnvironment = Record<string, string | undefined>;

const getDefaultConfigPath = (
	directoryName: string,
	environment: CliEnvironment,
) => {
	if (process.platform === "win32") {
		return join(
			environment.APPDATA ?? join(homedir(), "AppData", "Roaming"),
			directoryName,
			"config.json",
		);
	}

	if (process.platform === "darwin") {
		return join(
			homedir(),
			"Library",
			"Application Support",
			directoryName,
			"config.json",
		);
	}

	return join(
		environment.XDG_CONFIG_HOME ?? join(homedir(), ".config"),
		directoryName,
		"config.json",
	);
};

export const getConfigPath = (environment: CliEnvironment = process.env) => {
	return (
		environment.ARTICLESH_CONFIG_PATH ??
		getDefaultConfigPath("articles.sh", environment)
	);
};

const readConfigAtPath = async (path: string) => {
	try {
		const raw = await readFile(path, "utf8");
		return configSchema.parse(JSON.parse(raw));
	} catch (error) {
		if (error instanceof Error && "code" in error && error.code === "ENOENT") {
			return null;
		}
		throw error;
	}
};

export const readStoredConfig = async (
	environment: CliEnvironment = process.env,
) => {
	const stored = await readConfigAtPath(getConfigPath(environment));
	if (stored) {
		return stored;
	}

	const hasConfiguredPath = Boolean(environment.ARTICLESH_CONFIG_PATH);
	if (hasConfiguredPath) {
		return {};
	}

	return {};
};

export const resolveConfig = async (
	environment: CliEnvironment = process.env,
) => {
	const stored = await readStoredConfig(environment);
	const apiUrl =
		environment.ARTICLESH_API_URL ??
		stored.apiUrl ??
		"https://articles.sh";
	return {
		token: environment.ARTICLESH_TOKEN ?? stored.token,
		apiUrl: normalizeSafeApiUrl(apiUrl),
		tokenSource: environment.ARTICLESH_TOKEN
			? "ARTICLESH_TOKEN"
			: stored.token
				? "stored configuration"
				: null,
	};
};

export const writeStoredConfig = async (
	config: z.infer<typeof configSchema>,
	environment: CliEnvironment = process.env,
) => {
	const path = getConfigPath(environment);
	const parsed = configSchema.parse(config);
	const normalized = {
		...parsed,
		apiUrl: parsed.apiUrl ? normalizeSafeApiUrl(parsed.apiUrl) : undefined,
	};
	await mkdir(dirname(path), { recursive: true, mode: 0o700 });
	await writeFile(path, `${JSON.stringify(normalized, null, 2)}\n`, {
		mode: 0o600,
	});
	await chmod(path, 0o600);
	return path;
};

export const clearStoredConfig = async (
	environment: CliEnvironment = process.env,
) => {
	await rm(getConfigPath(environment), { force: true });
};
