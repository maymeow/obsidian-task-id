# Task ID for Obsidian

Task ID gives Markdown tasks a unique ID in the Tasks-style `🆔 identifier` format,
so external tools such as [Morgen](https://morgen.so) can track each task reliably.

```markdown
- [ ] Update homelab documentation 🆔 a7x9k2
```

The plugin does one thing: it adds IDs safely. It never changes or removes an
existing ID, and it does not need the Tasks plugin.

## Features

- **Automatic IDs for tasks you edit.** When you create or edit a task and then
  leave its line, the plugin appends an ID. Tasks you have not touched are left alone.
- **Unique IDs.** IDs use `a-z` and `0-9`, are generated with
  `crypto.getRandomValues()`, and are checked against every ID in the vault.
- **Existing IDs stay as they are.** `🆔 1`, `🆔 123` and `🆔 a8f2c19b` are all valid
  and are never replaced or normalized.
- **Filters.** Limit IDs to tasks with a tag (for example `#morgen`), to certain
  folders, or exclude folders.
- **Bulk commands with a preview.** Add IDs to existing tasks in one file or the whole
  vault, after a confirmation dialog.
- **Duplicate check.** Lists duplicate IDs with file and line. Nothing is changed.

## Installation

### Manual

1. Download `main.js`, `manifest.json` and `styles.css` from the
   [latest release](https://github.com/maymeow/obsidian-task-id/releases).
2. Create the folder `<your vault>/.obsidian/plugins/task-id/` and copy the three files
   into it.
3. In Obsidian, open **Settings → Community plugins**, reload the list and enable
   **Task ID**.

### BRAT

Install the [BRAT](https://github.com/TfTHacker/obsidian42-brat) plugin, choose
**Add beta plugin** and enter `maymeow/obsidian-task-id`.

### Community plugins

Not yet available in the community plugin directory.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| Automatic ID generation | On | Adds IDs to tasks you edit. Commands work even when this is off. |
| Generation trigger | On leaving task line | When an edited task receives its ID. See [Triggers](#triggers). |
| Debounce interval | 1000 ms | Only for "After typing stops". |
| ID length | 6 | Length of new IDs (4–32). |
| Required tag | empty | Only tasks with this tag, or a nested tag below it, receive IDs. |
| Included folders | whole vault | One folder per line. |
| Excluded folders | none | One folder per line. Takes precedence over included folders. |
| Process completed tasks | Off | Also add IDs to `[x]` and `[-]` tasks. |
| Confirm bulk operations | On | Ask before adding more than one ID at once. |

The settings tab also has an **About** section with links to the repository, the
issue tracker and a Ko-fi page.

### Triggers

- **On leaving task line** (default): the ID is added when the cursor moves to another
  line or the editor loses focus. Nothing is inserted into the line you are typing in.
- **After typing stops**: the ID is added to edited tasks after the debounce interval
  without typing, including the line with the cursor.
- **On file save**: the ID is added to edited tasks when Obsidian writes the file to
  disk. Obsidian has no public "before save" hook, so this uses the vault `modify` event,
  which fires after Obsidian's auto-save (about two seconds after you stop typing) and
  after <kbd>Ctrl/Cmd</kbd>+<kbd>S</kbd>. The ID is added to the editor and saved with
  the next write.

In every mode the cursor stays where it was. If you keep typing on that line, the text
goes before the ID. If the cursor is behind a trailing space, the ID is inserted after
that space. You can remove an inserted ID with Undo; it is not added again unless
you edit the line again.

## Commands

| Command | What it does |
| --- | --- |
| Generate ID for current task | Adds an ID to the task on the cursor line. Ignores the tag, folder and completed filters. |
| Generate missing task IDs in current file | Adds IDs to all eligible tasks in the active file. Can be undone. |
| Generate missing task IDs in vault | Scans the vault, shows a summary and asks for confirmation before changing files. |
| Preview missing task IDs in vault | Read-only. Shows affected files, tasks without ID, existing IDs and duplicate IDs. |
| Check for duplicate task IDs | Read-only. Lists duplicate IDs with file path and line number. |

## What counts as a task

- List items with a checkbox: `- [ ]`, `* [ ]`, `+ [ ]`, `1. [ ]`, `1) [ ]`, at any
  indentation and inside blockquotes and callouts (`> - [ ]`).
- Tasks are ignored inside fenced code blocks (```` ``` ```` and `~~~`), in YAML
  frontmatter, and in inline code.
- Empty tasks (`- [ ]` with no text) never receive an ID.
- `[x]`, `[X]` and `[-]` count as completed. Other statuses, such as `[/]`, count as open.
- A task that already contains `🆔`, even a malformed one, is never touched.

The ID is appended at the end of the task text, before trailing whitespace and before a
block reference (`^block-id`). The exception is automatic generation while the cursor is
in that whitespace: the ID then goes after the cursor. Nothing else on the line changes.

## Morgen configuration

The IDs use the same `🆔 identifier` format as the Obsidian Tasks plugin.

Recommended setup:

1. In Morgen's Obsidian integration, turn off automatic ID assignment, so only this
   plugin writes IDs.
2. Configure Morgen to sync tasks that already have an ID.
3. If you sync only some tasks, set the same tag (for example `#morgen`) as the
   **Required tag** here.
4. Run **Preview missing task IDs in vault**, then **Generate missing task IDs in vault**
   if you want existing tasks to get IDs.

Compatibility with Morgen has not been verified with an integration test. Check with a
few test tasks before you use it on your whole vault.

## Privacy and data integrity

- No network requests, no telemetry, no accounts or API keys.
- The plugin does not modify any file at startup. On load it only reads Markdown files
  to build an in-memory index of existing IDs.
- Automatic generation only processes lines that you edited by typing, pasting,
  deleting or moving text in the editor. Changes from Obsidian Sync, other sync tools,
  other plugins or external editors never trigger ID generation.
- Open files are changed through the editor, so Undo works and the cursor and
  selection are kept. Files that are not open are changed with `vault.process`, an
  atomic read-modify-write on the current file content.
- IDs are reserved as soon as they are generated, so two operations cannot produce the
  same ID. Only one vault-wide operation runs at a time.
- IDs are never removed or replaced, including duplicates.

## Known limitations

- **On file save** depends on Obsidian's `modify` event. There is no public API that runs
  before a file is saved, so the ID is written by the next save after the first one.
- Lines changed by Obsidian commands or other plugins that do not report a CodeMirror user
  input event are not marked as edited (this is what keeps sync changes safe). Use the
  **Generate ID for current task** command for those.
- Indented code blocks (four spaces) are not detected, because they cannot be told apart
  from nested list items. Use fenced code blocks for example tasks.
- Tasks inside Obsidian comments (`%% … %%`) and HTML comments are treated as normal tasks.
- If you switch to another file in the same pane while the cursor is still on an edited
  task, that task gets its ID the next time you edit it, or through a command.
- Collision checks are case-insensitive: a new ID never differs from an existing one only
  by letter case.

## Troubleshooting

- **No ID appears.** Check that automatic generation is on, the file is not in an
  excluded folder, the task has the required tag (if set), and the task is not completed.
  Move the cursor to another line. Right after Obsidian starts, the plugin needs a
  moment to index existing IDs.
- **"Still indexing existing IDs".** Wait a few seconds after Obsidian starts and run the
  command again.
- **Duplicate IDs.** Usually caused by copying tasks. Run **Check for duplicate task IDs**
  and fix them by hand. The plugin does not repair duplicates.
- **The ID was added in the wrong place.** Please open an issue with the original line.

## Development

Requirements: Node.js 20 or newer.

```bash
npm install
npm run dev        # watch build to main.js
npm run build      # type check + production build
npm run typecheck
npm run lint
npm test
```

To test in a vault, link or copy `main.js`, `manifest.json` and `styles.css` to
`<vault>/.obsidian/plugins/task-id/`.

Source layout:

- `src/services/` – pure logic without Obsidian dependencies (parser, ID generator, index,
  file processing). All unit tests cover these modules.
- `src/editor/task-observer.ts` – CodeMirror 6 view plugin that tracks edited lines.
- `src/commands.ts`, `src/modals.ts`, `src/settings.ts`, `src/main.ts` – Obsidian
  integration.

### Releasing

1. `npm version <patch|minor|major>` (updates `manifest.json` and `versions.json`).
2. Update `CHANGELOG.md`.
3. Push the commit and the tag without a `v` prefix (for example `1.0.1`). The release
   workflow builds the plugin and creates a draft GitHub release with `main.js`,
   `manifest.json` and `styles.css`.

## Support

If Task ID is useful to you, you can support its development on
[Ko-fi](https://ko-fi.com/maymeow).

## License

[MIT](LICENSE)
