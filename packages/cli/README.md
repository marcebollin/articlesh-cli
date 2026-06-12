# @articlesh/cli

Save articles to [articles.sh](https://articles.sh) from a terminal or Node.js.

```bash
npm install --global @articlesh/cli
articlesh auth login --token artsh_pat_...
articlesh add https://example.com/article --category research --source
```

Run it without a global installation:

```bash
npx --package @articlesh/cli articlesh add https://example.com/article
```

Create and revoke personal access tokens from **Account → CLI access** in the
web app. For CI, set `ARTICLESH_TOKEN`; use `ARTICLESH_API_URL` to target a
preview or local deployment.

## JavaScript API

```ts
import { createArticlesClient } from "@articlesh/cli";

const client = createArticlesClient({ token: process.env.ARTICLESH_TOKEN });
const article = await client.createArticle({
  url: "https://example.com/article",
  processInCloud: true,
});
```

Build and inspect the publishable package from the repository root:

```bash
pnpm --filter @articlesh/cli build
pnpm --filter @articlesh/cli pack
```
