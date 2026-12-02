export * from "./notes";
export * from "./pagination";
import { z } from "zod";
import { pageSchema } from "./pagination";

const isPrivateIpv4 = (hostname: string) => {
	const parts = hostname.split(".");
	if (parts.length !== 4) {
		return false;
	}

	if (parts.some((part) => !/^\d+$/.test(part))) {
		return false;
	}
	const numbers = parts.map(Number);
	if (numbers.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
		return false;
	}

	const [first, second] = numbers;
	return (
		first === 0 ||
		first === 10 ||
		first === 127 ||
		(first === 169 && second === 254) ||
		(first === 172 && second >= 16 && second <= 31) ||
		(first === 192 && second === 168)
	);
};

export const isPrivateArticleHostname = (hostname: string) => {
	const normalized = hostname
		.toLowerCase()
		.replace(/^\[|\]$/g, "")
		.replace(/\.$/, "");
	if (normalized.includes(":")) {
		// URL canonicalizes IPv6 (including dotted IPv4-mapped addresses).
		let address: string;
		try {
			address = new URL(`http://[${normalized}]/`).hostname.slice(1, -1);
		} catch {
			return true;
		}
		if (address.startsWith("::ffff:")) {
			const words = address.slice(7).split(":");
			const high = Number.parseInt(words[0], 16);
			const low = Number.parseInt(words[1], 16);
			return isPrivateIpv4(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`);
		}
		const firstWord = Number.parseInt(address.split(":")[0] || "0", 16);
		return (
			address === "::" ||
			address === "::1" ||
			(firstWord & 0xfe00) === 0xfc00 ||
			(firstWord & 0xffc0) === 0xfe80
		);
	}
	return (
		normalized === "localhost" ||
		normalized.endsWith(".localhost") ||
		isPrivateIpv4(normalized)
	);
};

export const articleUrlSchema = z.string().url().refine(
	(value) => {
		const url = new URL(value);
		return (
			(url.protocol === "https:" || url.protocol === "http:") &&
			Boolean(url.hostname) &&
			!isPrivateArticleHostname(url.hostname)
		);
	},
	{
		message: "Article URLs must use http(s) and cannot target localhost or private IP addresses.",
	},
);

export const articleSourceInputSchema = z.discriminatedUnion("mode", [
	z.object({ mode: z.literal("auto") }),
	z.object({
		mode: z.literal("existing"),
		resourceId: z.string().uuid(),
	}),
	z.object({
		mode: z.literal("new"),
		name: z.string().trim().min(1).max(100),
		url: z.union([articleUrlSchema, z.literal("")]).optional(),
	}),
]);

export const createArticleInputSchema = z.object({
	url: articleUrlSchema,
	// Requesting a scrape always registers a cloud job. For manual input,
	// processInCloud enables asynchronous enrichment and categorization.
	scrape: z.boolean().optional(),
	title: z.string().optional(),
	description: z.string().optional(),
	content: z.string().optional(),
	processInCloud: z.boolean().optional(),
	categoryNames: z.array(z.string().trim().min(1).max(100)).max(25).optional(),
	saveSource: z.boolean().optional(),
	source: articleSourceInputSchema.optional(),
});

export const articleSummarySchema = z.object({
	id: z.string().uuid(),
	url: articleUrlSchema,
	title: z.string().nullable(),
	description: z.string().nullable(),
	faviconUrl: z.string().nullable(),
	imageUrl: z.string().nullable(),
	processingStatus: z.string(),
	createdAt: z.string(),
});

export const apiErrorCodeSchema = z.enum([
	"AUTHENTICATION_REQUIRED",
	"INVALID_TOKEN",
	"INSUFFICIENT_SCOPE",
	"NOTE_CONFLICT",
	"INVALID_REQUEST",
	"ARTICLE_QUOTA_REACHED",
	"SOURCE_QUOTA_REACHED",
	"RESOURCE_NOT_FOUND",
	"ARTICLE_SAVE_FAILED",
	"INTERNAL_ERROR",
]);

export const apiErrorSchema = z.object({
	error: z.object({
		code: apiErrorCodeSchema,
		message: z.string(),
		details: z.unknown().optional(),
	}),
});

export const createArticleResponseSchema = z.object({
	data: articleSummarySchema,
});

// Saved links can predate the current URL validation for new captures.
export const articleIdSchema = z.guid();
const savedArticleSchema = z.object({
	id: articleIdSchema,
	url: z.string(),
	title: z.string().nullable(),
	description: z.string().nullable(),
	isRead: z.boolean().nullable(),
	createdAt: z.string().nullable(),
});
export const listArticlesResponseSchema = z.object({ data: pageSchema(savedArticleSchema) });
export const getArticleResponseSchema = z.object({
	data: savedArticleSchema.extend({ markdown: z.string().nullable() }),
});

export type ApiErrorCode = z.infer<typeof apiErrorCodeSchema>;
export type ApiErrorResponse = z.infer<typeof apiErrorSchema>;
export type ArticleSummary = z.infer<typeof articleSummarySchema>;
export type CreateArticleInput = z.infer<typeof createArticleInputSchema>;
export type CreateArticleResponse = z.infer<typeof createArticleResponseSchema>;

export const boardIdSchema = z.guid();
export const boardItemStatusSchema = z.enum(["todo", "in_progress", "done"]).nullable();
export const boardElementTypeSchema = z.enum(["title", "text"]);
export const boardNodeKindSchema = z.enum(["item", "element"]);
export const boardTextSizeSchema = z.enum(["small", "medium", "large"]).nullable();

const boardSummarySchema = z.object({
	id: boardIdSchema,
	name: z.string(),
	description: z.string().nullable(),
	createdAt: z.string(),
	updatedAt: z.string(),
	articleCount: z.number().int().nonnegative(),
});

const nodePosition = {
	id: z.guid(),
	positionX: z.number(),
	positionY: z.number(),
	orderIndex: z.number().nullable(),
};

const boardDetailSchema = boardSummarySchema.extend({
	items: z.array(
		z.object({
			...nodePosition,
			status: boardItemStatusSchema,
			notes: z.string().nullable(),
			article: z.object({
				id: z.guid(),
				title: z.string().nullable(),
				description: z.string().nullable(),
				url: z.string(),
				faviconUrl: z.string().nullable(),
				imageUrl: z.string().nullable(),
				isRead: z.boolean().nullable(),
			}),
		}),
	),
	elements: z.array(
		z.object({
			...nodePosition,
			type: boardElementTypeSchema,
			content: z.string().nullable(),
			textSize: boardTextSizeSchema,
			width: z.number(),
			height: z.number(),
		}),
	),
	connections: z.array(
		z.object({
			id: z.guid(),
			sourceKind: boardNodeKindSchema,
			sourceId: z.guid(),
			targetKind: boardNodeKindSchema,
			targetId: z.guid(),
			note: z.string().nullable(),
		}),
	),
});

export const listBoardsResponseSchema = z.object({ data: z.array(boardSummarySchema) });
export const getBoardResponseSchema = z.object({ data: boardDetailSchema });
export type BoardSummary = z.infer<typeof boardSummarySchema>;
export type BoardDetail = z.infer<typeof boardDetailSchema>;
