# Contributing

Run the full check before opening a pull request:

```bash
pnpm install
pnpm check
```

Public API schemas live in `packages/contracts`. CLI commands live in
`packages/cli/src/cli-app.ts`, and HTTP client methods live in
`packages/cli/src/client.ts`.

Changes to API contracts must remain backward compatible within `/api/v1` or
be coordinated with a new API version.
