import {
	apiErrorSchema,
	createArticleResponseSchema,
	type CreateArticleInput,
} from "@articlesh/contracts";

export type ArticlesClientOptions = {
	apiUrl?: string;
	token: string;
	fetch?: typeof globalThis.fetch;
};

export class ArticlesApiError extends Error {
	readonly code: string;
	readonly details: unknown;
	readonly status: number;

	constructor({
		code,
		message,
		status,
		details,
	}: {
		code: string;
		message: string;
		status: number;
		details?: unknown;
	}) {
		super(message);
		this.name = "ArticlesApiError";
		this.code = code;
		this.details = details;
		this.status = status;
	}
}

const normalizeApiUrl = (value: string) => value.replace(/\/+$/, "");

export const createArticlesClient = ({
	apiUrl = "https://articles.sh",
	token,
	fetch: fetchImplementation = globalThis.fetch,
}: ArticlesClientOptions) => {
	if (!token.trim()) {
		throw new Error("An articles.sh personal access token is required.");
	}

	const request = async (path: string, init: RequestInit) => {
		let response: Response;
		try {
			response = await fetchImplementation(`${normalizeApiUrl(apiUrl)}${path}`, {
				...init,
				headers: {
					accept: "application/json",
					authorization: `Bearer ${token}`,
					"content-type": "application/json",
					...init.headers,
				},
			});
		} catch (error) {
			throw new ArticlesApiError({
				code: "NETWORK_ERROR",
				message:
					error instanceof Error
						? `Could not reach articles.sh: ${error.message}`
						: "Could not reach articles.sh.",
				status: 0,
			});
		}

		const body: unknown = await response.json().catch(() => null);
		if (!response.ok) {
			const parsedError = apiErrorSchema.safeParse(body);
			if (parsedError.success) {
				throw new ArticlesApiError({
					code: parsedError.data.error.code,
					message: parsedError.data.error.message,
					status: response.status,
					details: parsedError.data.error.details,
				});
			}

			throw new ArticlesApiError({
				code: "INVALID_RESPONSE",
				message: `articles.sh returned HTTP ${response.status}.`,
				status: response.status,
			});
		}

		return body;
	};

	return {
		async createArticle(input: CreateArticleInput) {
			const body = await request("/api/v1/articles", {
				method: "POST",
				body: JSON.stringify(input),
			});
			return createArticleResponseSchema.parse(body).data;
		},
	};
};
