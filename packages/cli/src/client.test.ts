import { describe, expect, it, vi } from "vitest";
import { createArticleInputSchema } from "@articlesh/contracts";
import { createArticlesClient } from "./client";

describe("articles.sh API client", () => {
	it("sends authenticated article requests and parses the response", async () => {
		const fetchImplementation = vi.fn(async () =>
			Response.json(
				{
					data: {
						id: "ad945ce5-9203-4d93-9078-eb897825e714",
						url: "https://example.com/article",
						title: "Example",
						description: null,
						faviconUrl: null,
						imageUrl: null,
						processingStatus: "pending",
						createdAt: "2026-06-12T00:00:00.000Z",
					},
				},
				{ status: 201 },
			),
		);
		const client = createArticlesClient({
			token: "artsh_pat_secret",
			apiUrl: "https://articles.sh/",
			fetch: fetchImplementation,
		});

		const article = await client.createArticle({
			url: "https://example.com/article",
			processInCloud: true,
		});

		expect(article.title).toBe("Example");
		expect(fetchImplementation).toHaveBeenCalledWith(
			"https://articles.sh/api/v1/articles",
			expect.objectContaining({
				method: "POST",
				headers: expect.objectContaining({
					authorization: "Bearer artsh_pat_secret",
				}),
			}),
		);
	});

	it("turns API envelopes into typed errors", async () => {
		const client = createArticlesClient({
			token: "artsh_pat_secret",
			fetch: async () =>
				Response.json(
					{
						error: {
							code: "ARTICLE_QUOTA_REACHED",
							message: "Quota reached.",
						},
					},
					{ status: 409 },
				),
		});

		await expect(
			client.createArticle({ url: "https://example.com" }),
		).rejects.toMatchObject({
			code: "ARTICLE_QUOTA_REACHED",
			status: 409,
		});
	});

	it("rejects non-HTTPS API origins unless they are local development URLs", () => {
		expect(() =>
			createArticlesClient({
				token: "artsh_pat_secret",
				apiUrl: "http://example.com",
			}),
		).toThrow(/must use HTTPS/);

		expect(() =>
			createArticlesClient({
				token: "artsh_pat_secret",
				apiUrl: "http://localhost:3001",
			}),
		).not.toThrow();
	});

	it("rejects non-public article URLs at the shared contract boundary", () => {
		expect(
			createArticleInputSchema.safeParse({
				url: "https://example.com/article",
			}).success,
		).toBe(true);

		for (const url of [
			"file:///etc/passwd",
			"http://localhost:3001/article",
			"http://127.0.0.1/article",
			"http://169.254.169.254/latest/meta-data",
			"http://10.0.0.1/article",
			"http://172.16.0.1/article",
			"http://192.168.1.1/article",
		]) {
			expect(createArticleInputSchema.safeParse({ url }).success).toBe(false);
		}
	});
});
