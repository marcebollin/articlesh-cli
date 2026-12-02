import {
	apiErrorSchema,
	articleIdSchema,
	boardIdSchema,
	createArticleInputSchema,
	createArticleResponseSchema,
	createNoteSchema,
	dailyTaskSchema,
	editNoteSchema,
	getArticleResponseSchema,
	getBoardResponseSchema,
	listArticlesResponseSchema,
	listBoardsResponseSchema,
	listNotesSchema,
	noteActionSchema,
	noteDetailSchema,
	noteIdSchema,
	noteLinkSchema,
	notePage,
	noteReceiptSchema,
	noteRecordSchema,
	noteSummarySchema,
	pageInputSchema,
	targetSearchSchema,
	type CreateNoteInput,
	type EditNoteInput,
	type NoteAction,
	type NoteTarget,
} from "@articlesh/contracts";
import { z } from "zod";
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

export type PageOptions = { offset?: number; limit?: number };
export type NotePageOptions = PageOptions;
export type ListNotesOptions = NotePageOptions & { q?: string; target?: NoteTarget };
export type NoteTargetSearchOptions = NotePageOptions & { q?: string; kind: NoteTarget["kind"] };

const notesPath = "/api/v1/notes";
const notePath = (id: string) => `${notesPath}/${noteIdSchema.parse(id)}`;
const noteListResponse = z.object({ data: notePage(noteSummarySchema) });
const noteRecordResponse = z.object({ data: noteRecordSchema });
const noteReceiptResponse = z.object({ data: noteReceiptSchema });
const noteDetailResponse = z.object({ data: noteDetailSchema });
const noteIdResponse = z.object({ data: z.object({ id: noteIdSchema }) });
const noteTargetsResponse = z.object({ data: notePage(noteLinkSchema) });
const todayResponse = z.object({ data: notePage(dailyTaskSchema) });
const dailyHistoryResponse = z.object({ data: notePage(z.iso.date()) });
const noteRevisionSchema = editNoteSchema.shape.revision;

const pageQuery = ({ offset, limit }: z.output<typeof pageInputSchema>) =>
	new URLSearchParams({ offset: String(offset), limit: String(limit) });

const jsonRequest = (method: "POST" | "PATCH", input: unknown) => ({
	method,
	headers: { "content-type": "application/json" },
	body: JSON.stringify(input),
});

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

	const requestMarkdown = async (path: string, resource: "board" | "note") => {
		const response = await request(`${path}?format=markdown`, {
			method: "GET",
			headers: { accept: "text/markdown" },
		});
		if (
			response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "text/markdown"
		) {
			throw new ArticlesApiError({
				code: "INVALID_RESPONSE",
				message: `Expected a Markdown ${resource} export from articles.sh.`,
				status: response.status,
			});
		}
		return response;
	};

	return {
		async listArticles(options: PageOptions = {}) {
			const query = pageQuery(pageInputSchema.parse(options));
			const response = await request(`/api/v1/articles?${query}`, { method: "GET" });
			return listArticlesResponseSchema.parse(await response.json()).data;
		},
		async getArticle(id: string) {
			const response = await request(`/api/v1/articles/${articleIdSchema.parse(id)}`, { method: "GET" });
			return getArticleResponseSchema.parse(await response.json()).data;
		},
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
			const response = await requestMarkdown(`/api/v1/boards/${boardIdSchema.parse(id)}`, "board");
			return response.text();
		},
		async listNotes(options: ListNotesOptions = {}) {
			const input = listNotesSchema.parse(options);
			const query = pageQuery(input);
			if (input.q) query.set("q", input.q);
			if (input.target) {
				query.set("kind", input.target.kind);
				query.set("targetId", input.target.id);
			}
			const response = await request(`${notesPath}?${query}`, { method: "GET" });
			return noteListResponse.parse(await response.json()).data;
		},
		async createNote(input: CreateNoteInput = {}) {
			const response = await request(notesPath, jsonRequest("POST", createNoteSchema.parse(input)));
			return noteRecordResponse.parse(await response.json()).data;
		},
		async getNote(id: string) {
			const response = await request(notePath(id), { method: "GET" });
			return noteDetailResponse.parse(await response.json()).data;
		},
		async exportNote(id: string) {
			const response = await requestMarkdown(notePath(id), "note");
			const bytes = await response.arrayBuffer();
			try {
				// Keep the UTF-8 BOM, if present, so piping the result back preserves the body.
				return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
			} catch {
				throw new ArticlesApiError({
					code: "INVALID_RESPONSE",
					message: "Expected a UTF-8 Markdown note export from articles.sh.",
					status: response.status,
				});
			}
		},
		async editNote(id: string, input: EditNoteInput) {
			const response = await request(notePath(id), jsonRequest("PATCH", editNoteSchema.parse(input)));
			return noteReceiptResponse.parse(await response.json()).data;
		},
		async deleteNote(id: string, revision: number) {
			const query = new URLSearchParams({ revision: String(noteRevisionSchema.parse(revision)) });
			const response = await request(`${notePath(id)}?${query}`, { method: "DELETE" });
			return noteIdResponse.parse(await response.json()).data;
		},
		async actOnNote(id: string, action: NoteAction) {
			const response = await request(notePath(id), jsonRequest("POST", noteActionSchema.parse(action)));
			return noteIdResponse.parse(await response.json()).data;
		},
		async listNoteTargets(options: NoteTargetSearchOptions) {
			const input = targetSearchSchema.parse(options);
			const query = pageQuery(input);
			query.set("kind", input.kind);
			if (input.q) query.set("q", input.q);
			const response = await request(`${notesPath}/targets?${query}`, { method: "GET" });
			return noteTargetsResponse.parse(await response.json()).data;
		},
		async listToday(options: NotePageOptions = {}) {
			const query = pageQuery(pageInputSchema.parse(options));
			const response = await request(`${notesPath}/today?${query}`, { method: "GET" });
			return todayResponse.parse(await response.json()).data;
		},
		async listDailyHistory(id: string, taskId: string, options: NotePageOptions = {}) {
			const query = pageQuery(pageInputSchema.parse(options));
			query.set("taskId", noteIdSchema.parse(taskId));
			const response = await request(`${notePath(id)}/history?${query}`, { method: "GET" });
			return dailyHistoryResponse.parse(await response.json()).data;
		},
	};
};
