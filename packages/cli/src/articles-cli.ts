import { articleIdSchema, pageInputSchema } from "@articlesh/contracts";
import { parseArgs, stripVTControlCharacters, type ParseArgsOptionsConfig } from "node:util";
import { authenticatedClient, print, printPage, type Command } from "./cli-command";

const options = {
	json: { type: "boolean" },
	"api-url": { type: "string" },
} satisfies ParseArgsOptionsConfig;

export const listArticlesCommand: Command = {
	path: ["articles", "list"],
	description: "List saved articles",
	async run({ args, environment, io }) {
		const { values } = parseArgs({
			args,
			options: { ...options, offset: { type: "string" }, limit: { type: "string" } },
		});
		const page = pageInputSchema.safeParse(values);
		if (!page.success) throw new Error("Use a nonnegative offset and a limit from 1 to 100.");
		const client = await authenticatedClient(environment, values["api-url"]);
		const articles = await client.listArticles(page.data);
		printPage(io, values.json, articles, (article) => {
			const label = stripVTControlCharacters(article.title || article.url).replace(/\s+/g, " ");
			return `${article.id}\t${label}`;
		}, "No saved articles.");
		return 0;
	},
};

export const showArticleCommand: Command = {
	path: ["articles", "show"],
	description: "Read a saved article",
	async run({ args, environment, io }) {
		const { values, positionals } = parseArgs({ args, options, allowPositionals: true });
		const id = articleIdSchema.safeParse(positionals[0]);
		if (positionals.length !== 1 || !id.success) {
			throw new Error("Usage: articlesh articles show <article-id>");
		}
		const client = await authenticatedClient(environment, values["api-url"]);
		const article = await client.getArticle(id.data);
		const heading = [article.title, article.url].filter(Boolean).join("\n");
		const text = [heading, article.markdown || article.description].filter(Boolean).join("\n\n");
		print(io, values.json, article, stripVTControlCharacters(text));
		return 0;
	},
};
