# @articlessh/cli

Save and read articles, read your boards, and manage library notes from a terminal or Node.js with [articles.sh](https://articles.sh).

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

## Read saved articles

Choose **Read articles** (`articles:read`) when creating a token. For a read-only token, clear **Save articles**. Select both permissions if the same script needs to save and read.

```bash
articlesh articles list
articlesh articles show <article-id>
```

The list shows IDs and titles, newest first. Use an ID from the list to read the saved text and source URL. Articles saved as links show their description when available. Reading an article preserves its read/unread status.

Both commands support `--json`. The list accepts `--limit` (1–100, default 30) and `--offset`. Its JSON output contains `items` and `nextOffset`. A null offset marks the last page. In the JavaScript client, use `listArticles({ limit, offset })` and `getArticle(id)`. The detail response includes `markdown`, which is null when no body has been saved.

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

## Write and find notes

Enable `notes:read` and `notes:write` for a token that can use the full workflow.
A read-only token can list, search, show, export, discover targets, and read Today
and completion history. Run `articlesh notes --help` for all commands.

Create a reading list linked to one board and two saved articles. First use
`targets` to find their IDs, then paste the IDs into your shell variables.

```bash
articlesh notes targets board --query 'Field notes'
articlesh notes targets article --query 'Habit formation'
articlesh notes targets article --query 'Reading practices'

note_id=$(articlesh notes create --title 'Reading list' --stdin \
  --link "board:$board_id" \
  --link "article:$first_article_id" \
  --link "article:$second_article_id" --json < reading-list.md | jq -er '.id')

articlesh notes list --target "board:$board_id"
articlesh notes list --target "article:$first_article_id"
articlesh notes list --target "article:$second_article_id"
articlesh notes search 'phrase from the list'
articlesh notes show "$note_id"
```

Open the note in the web app, check an item, then export the updated body.
Markdown mode writes the exact UTF-8 bytes, including an empty body or a missing
final newline. The note's title, links, and daily tasks are available in
`show --json`. Use the ID from source discovery for `source_id`.

```bash
articlesh notes export "$note_id" > updated-reading-list.md

articlesh notes targets source --query 'Journal'
articlesh notes link "$note_id" "source:$source_id"
articlesh notes list --target "source:$source_id"
articlesh notes unlink "$note_id" "source:$source_id"
```

List and search pages reflect the library at request time, ordered by last edit and ID. If the library changes while paging, start again at offset zero to include newly moved items.

Edits and deletes require the revision you reviewed. Capture one snapshot for
editing so the draft and revision come from the same read.

```bash
articlesh notes show "$note_id" --json > snapshot.json
revision=$(jq -er '.revision' snapshot.json)
jq -erj '.body' snapshot.json > draft.md
# Edit draft.md, then submit it against the reviewed revision.
articlesh notes edit "$note_id" --revision "$revision" --stdin --json < draft.md
```

Add `--title 'New title'` to rename the note with or without a body edit. Piping
an empty file with `--stdin` clears the body. A successful edit returns
`{id, revision, updatedAt}` when run with `--json`. To delete a note you have
reviewed, use `articlesh notes delete "$note_id" --revision "$revision"`.

If a newer edit has landed, the CLI exits with a `NOTE_CONFLICT`. An edit
conflict saves the submitted title and body in a private temporary JSON file.
The CLI prints its path on stderr, or in `error.details.draftPath` with `--json`.
Extract a submitted body with `jq -erj '.body' "$draft_path"`. Compare the draft
with a fresh `show --json` snapshot, then retry against that snapshot's revision
and remove the recovery file once you are done.

Paginated commands accept `--offset` and `--limit`. With `--json`, each page
returns `{items, nextOffset}`, where `null` marks the end. Human-readable output
prints the next offset on stderr when there are more results.

## Manage daily tasks

```bash
task_id=$(articlesh notes daily add "$note_id" 'Read one paper' \
  --time-zone America/Los_Angeles --json | jq -er '.id')
articlesh notes today
articlesh notes daily check "$note_id" "$task_id"
articlesh notes daily history "$note_id" "$task_id"
articlesh notes daily uncheck "$note_id" "$task_id"
articlesh notes daily rename "$note_id" "$task_id" 'Read one research paper'
articlesh notes daily remove "$note_id" "$task_id"
```

New tasks default to your terminal's time zone. Today shows each task's date
in its stored zone. `check` and `uncheck` use that date, retrieving it from the
note when you omit `--day`. Pass `--day YYYY-MM-DD` with the date from Today if
you want to pin the date or use a write-only token. If midnight has passed in
the stored zone, refresh Today and confirm the new date before trying again.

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

```ts
const targets = await client.listNoteTargets({ kind: "board", q: "Field notes" });
const board = targets.items[0];
const note = await client.createNote({
  title: "Reading list",
  body: "# Reading list\n\n- [ ] Read one paper\n",
  links: board ? [{ kind: board.kind, id: board.id }] : [],
});
const snapshot = await client.getNote(note.id);
const receipt = await client.editNote(note.id, {
  revision: snapshot.revision,
  body: snapshot.body.replace("[ ]", "[x]"),
});
console.log(receipt.revision);
process.stdout.write(await client.exportNote(note.id));
```

Use `listNotes({ q, target, offset, limit })` to search and filter by linked
item. `actOnNote(id, action)` accepts the typed link and daily task actions.
`listToday()` and `listDailyHistory(noteId, taskId)` return paginated results.
`deleteNote(id, revision)` requires a reviewed revision. Handle an
`ArticlesApiError` with code `NOTE_CONFLICT` by comparing your draft to a fresh
snapshot.

Build and inspect the publishable package from the repository root:

```bash
pnpm --filter @articlessh/cli build
npm publish ./packages/cli --dry-run --access public
```
