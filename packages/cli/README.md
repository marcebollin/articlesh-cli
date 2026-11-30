# @articlessh/cli

Save articles and read your boards from a terminal or Node.js with [articles.sh](https://articles.sh).

```bash
npm install --global @articlessh/cli
pbpaste | articlesh auth login --token-stdin
articlesh add https://example.com/article --category research --source
```

Run it without a global installation:

```bash
npx --package @articlessh/cli articlesh add https://example.com/article
```

Create and revoke personal access tokens from **Account → CLI access** in the
web app. Pass tokens through stdin or `ARTICLESH_TOKEN` so they do not land in
shell history. For CI, set `ARTICLESH_TOKEN`; use `ARTICLESH_API_URL` to target
an HTTPS preview or a localhost deployment.

## Read and export boards

Select **Read and export boards** (`boards:read`) when creating a token. For a read-only agent, clear **Save articles** (`articles:write`). Existing tokens keep their capture permission. To use one credential for both workflows, select both permissions and log in with the new token.

```bash
articlesh boards list --json
articlesh boards show "Field notes" --json
articlesh boards export "Field notes" > field-notes.md
```

`list --json` prints an array of board summaries. In `show --json`, each item has a board `status` (`todo`, `in_progress`, or `done` when set), `notes`, and an `article` with its source `url` and `isRead` state. The board also includes canvas `elements` and `connections` with their endpoints.

Pass a board ID or its exact name, including case and spaces. An existing ID takes precedence over a UUID-shaped name. If a name matches several boards, the command exits with status 1 and prints the matching IDs on stderr. With `--json`, the IDs are also available in `error.details.matchingIds`. Retry with one of those IDs.

`export` writes the same Markdown as **Copy Markdown → All articles**, including saved article text where available and a source URL for every article. An empty board exports its heading. Diagnostics go to stderr so a successful export can go straight into a file or pipeline.

## JavaScript API

```ts
import { createArticlesClient } from "@articlessh/cli";

const client = createArticlesClient({ token: process.env.ARTICLESH_TOKEN });
const article = await client.createArticle({
  url: "https://example.com/article",
  processInCloud: true,
});
const boards = await client.listBoards();
if (boards.length) {
  const board = await client.getBoard(boards[0].id);
  const markdown = await client.exportBoard(board.id);
  process.stdout.write(markdown);
}
```

Build and inspect the publishable package from the repository root:

```bash
pnpm --filter @articlessh/cli build
npm publish packages/cli --dry-run --access public
```
