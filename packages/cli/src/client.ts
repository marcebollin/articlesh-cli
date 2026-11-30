import {
	apiErrorSchema,
	boardIdSchema,
	createArticleInputSchema,
	createArticleResponseSchema,
	getBoardResponseSchema,
	listBoardsResponseSchema,
} from "@articlesh/contracts";
import { normalizeSafeApiUrl } from "./api-url";

export type ArticleSourceInput =
	| { mode: "auto" }
	| { mode: "existing"; resourceId: string }
	| { mode: "new"; name: string; url?: string };

export type CreateArticleInput = {
	url: string;
	scrape?: boolean;
	title?: string;
	description?: string;
	content?: string;
	processInCloud?: boolean;
	categoryNames?: string[];
	saveSource?: boolean;
	source?: ArticleSourceInput;
};

export type ArticleSummary = {
	id: string;
	url: string;
	title: string | null;
	description: string | null;
	faviconUrl: string | null;
	imageUrl: string | null;
	processingStatus: string;
	createdAt: string;
};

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

export const createArticlesClient = ({
	apiUrl = "https://articles.sh",
	token,
	fetch: fetchImplementation = globalThis.fetch,
}: ArticlesClientOptions) => {
	if (!token.trim()) {
		throw new Error("An articles.sh personal access token is required.");
	}
	const safeApiUrl = normalizeSafeApiUrl(apiUrl);

	const request = async (path: string, init: RequestInit) => {
		let response: Response;
		try {
			response = await fetchImplementation(`${safeApiUrl}${path}`, {
				...init,
				headers: {
					accept: "application/json",
					authorization: `Bearer ${token}`,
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

		if (!response.ok) {
			const body: unknown = await response.json().catch(() => null);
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

		return response;
	};

	return {
		async createArticle(input: CreateArticleInput) {
			const parsedInput = createArticleInputSchema.parse(input);
			const response = await request("/api/v1/articles", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify(parsedInput),
			});
			return createArticleResponseSchema.parse(await response.json()).data;
		},
		async listBoards() {
			const response = await request("/api/v1/boards", { method: "GET" });
			return listBoardsResponseSchema.parse(await response.json()).data;
		},
		async getBoard(id: string) {
			const response = await request(`/api/v1/boards/${boardIdSchema.parse(id)}`, {
				method: "GET",
			});
			return getBoardResponseSchema.parse(await response.json()).data;
		},
		async exportBoard(id: string) {
			const response = await request(`/api/v1/boards/${boardIdSchema.parse(id)}?format=markdown`, {
				method: "GET",
				headers: { accept: "text/markdown" },
			});
			if (
				response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "text/markdown"
			) {
				throw new ArticlesApiError({
					code: "INVALID_RESPONSE",
					message: "Expected a Markdown board export from articles.sh.",
					status: response.status,
				});
			}
			return response.text();
		},
	};
};
