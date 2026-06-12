import { z } from "zod";

export const articleSourceInputSchema = z.discriminatedUnion("mode", [
	z.object({ mode: z.literal("auto") }),
	z.object({
		mode: z.literal("existing"),
		resourceId: z.string().uuid(),
	}),
	z.object({
		mode: z.literal("new"),
		name: z.string().trim().min(1).max(100),
		url: z.union([z.string().url(), z.literal("")]).optional(),
	}),
]);

export const createArticleInputSchema = z.object({
	url: z.string().url(),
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
	url: z.string().url(),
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

export type ApiErrorCode = z.infer<typeof apiErrorCodeSchema>;
export type ApiErrorResponse = z.infer<typeof apiErrorSchema>;
export type ArticleSummary = z.infer<typeof articleSummarySchema>;
export type CreateArticleInput = z.infer<typeof createArticleInputSchema>;
export type CreateArticleResponse = z.infer<typeof createArticleResponseSchema>;

