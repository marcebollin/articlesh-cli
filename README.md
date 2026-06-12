# articles.sh CLI

Open-source command-line client and TypeScript SDK for
[articles.sh](https://articles.sh).

The website, API implementation, database, and server infrastructure are not
part of this repository. This repository contains only the CLI, SDK, and the
public request/response contracts required to communicate with the API.

## Install

```bash
npm install --global @articlesh/cli
articlesh auth login --token artsh_pat_...
articlesh add https://example.com/article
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
2. Commit the change and create a GitHub release.
3. The release workflow builds, tests, and publishes `@articlesh/cli` through
   npm trusted publishing.

The npm package must trust this repository's `.github/workflows/release.yml`
workflow before automated publishing can succeed.
