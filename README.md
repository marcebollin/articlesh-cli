# articles.sh CLI

Open-source command-line client and TypeScript SDK for
[articles.sh](https://articles.sh).

The website, API implementation, database, and server infrastructure are not
part of this repository. This repository contains only the CLI, SDK, and the
public request/response contracts required to communicate with the API.

## Install

```bash
npm install --global @articlessh/cli
pbpaste | articlesh auth login --token-stdin
articlesh add https://example.com/article
```

Select **Read articles** in **Account → CLI access** to browse saved articles from the terminal.

```bash
articlesh articles list
articlesh articles show <article-id>
```

With a token granted **Read and export boards**, export a board by its exact name in one command.

```bash
articlesh boards export "Field notes" > field-notes.md
```

Use note read/write grants to create a reading list from stdin and review daily tasks.

```sh
printf '%s\n' '- [ ] Read the essay' | articlesh notes create --title "Reading list" --stdin
articlesh notes today
articlesh notes --help
```

See [`packages/cli/README.md`](packages/cli/README.md) for command and SDK
usage.

## Develop

```bash
corepack enable
pnpm install
pnpm check
```

## Release

1. Bump `packages/cli/package.json` to a version not already published.
2. Run `pnpm publish:dry-run` to inspect the exact npm package.
3. Commit the change and create a GitHub release.
4. The release workflow builds, tests, and publishes `@articlessh/cli` through
   npm trusted publishing.

The npm package must trust this repository's `.github/workflows/release.yml`
workflow before automated publishing can succeed. If you need to publish
manually, run `pnpm publish:npm` from this repository root.
