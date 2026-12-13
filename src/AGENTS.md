# Extension source

Rules for the commands, views, and pure modules in `src/`. The root `AGENTS.md` still applies, and `src/tools/AGENTS.md` adds the AI tools.

## The server

- `marfa.ts` is the one door to the server. Every call there returns what the server answered or throws, so a view never reads an error out of a successful value. Call the server nowhere else.
- `marfa.ts` trims a pasted API key and requires it to be visible ASCII. An empty key uses the signed-in token instead. The client validates the server URL and bearer token. Error messages must never include the key or the token.
- The client checks the contract and throws `ContractMismatchError` on a mismatch. Name no contract number here.
- The server stamps `source` from the key. Never send one.
- Reading a trashed item by ID requires a state filter that includes `trashed`. Item Detail reads with `state=any`, so a restored item shows as restored and only a deleted one answers `404 item_not_found`, which closes the detail (`detail-read.ts`). The Delete Permanently check reads with `state=trashed`, so an item no longer in the Trash is refused.
- A failure that stops everything (another contract, an unusable URL or key, a redirect or a server that is not Marfa, an unreachable server, a refused key) replaces the view with what to change and a way to the preferences. Anything else is a toast. `failure.ts` sorts them.
- A refusal names the missing permission. Never hide an action because the key might lack it.

## Edits

- The server merges; the extension never does. Every edit goes against the version the form loaded, through `editRequest` in `requests.ts`.
- The note editor settles a collision (`conflict=auto`): a note's body keeps both copies, and the save reports the conflicted copy. No other type's editor does, because most types let the last writer win, which would overwrite the other side's change without a word. Their collision, and an `ancestor_unavailable` refusal, is shown beside the edit with the server's current copy, and nothing is saved.
- Editing any type but a note sends the whole properties with `properties_mode: replace`, the only way to clear a field. A field counts as edited only where the form builds something other than it would for the untouched item (`baselineProperties`); every other value goes back exactly as stored, as do undeclared properties and a file's reference. An empty thumbnail picker keeps the image.
- A rule across fields, such as an event's end after its start, is checked only when the edit changed one of its fields.

## Deleting

- Delete Permanently checks that the item is still visible in the Trash at the version the person saw. It sends that version with the purge so the server can reject a later edit.
- Empty Trash counts with a dry run and confirms that count. Just before purging it counts again and starts only when the same items are there (`sameIds`). The purge names the confirmed IDs as `expected_ids`, with `max_items` equal to their count: the server takes only items both listed and in the Trash when the job is queued, so an item trashed after the confirmation is never deleted. The server does not refuse a changed Trash; it takes fewer items, so the job's `matched` below the confirmed count is reported to the person (`describeJob`), as a Trash that changed with nothing deleted when it is zero.

## Notes and types

- A plain `core.note` is named by its first line as it reads, without Markdown (`noteTitle` in `notes.ts`), as Memos WithMarfa names it. Never name a plain note by its stored `title`, and capture writes its `body` alone.
- Behavior follows the registry, walked through `parent`, so a type beneath `core.note` uses the note editor. Its title follows the resolved `title_field` when present, then the first line of its body. `GET /types` answers each type as declared; `schema-fields.ts` resolves fields root first, a subtype's field replacing its ancestor's whole.
- Name a type identifier only for the note, the clipboard's choices, icons, `core.event`'s zone rules, and what Reply and Annotate write.

## The capture form

- Build the form from the type's schema, never from a list of types (`capture-plan.ts`, `capture-values.ts`, `capture-form.ts`). A field kind this build does not know falls back to JSON.
- Send nothing that is not on screen. A hidden field that holds a value opens Show More Fields, and a required field is never hidden.
- The form refuses what the server would, all at once and keyed by field. A refusal the server still sends is read from `details.errors` and marked on its field.
- Send a body untrimmed, since an indented first line is a code block. Trim other text.
- A type holds a file when it declares both `blob_ref` and `mime_type`, inherited or not. A thumbnail is a data URI the item carries, not a blob: a PNG, JPEG, or WebP image of at most 16 KB.
- A rule a schema states only in prose lives in one table per rule, for `core.event` alone.
- Additional Properties refuses a key that names an item field or a field the type declares. A value becomes a number only when it reads back the same, so `01234` stays text.
- Create Item starts from the selected text, when the Selected Text preference is on (the default), and blank otherwise (`capture-source.ts`, with `selectionSnapshot` in `clipboard.ts`). The clipboard never starts a form by itself: Fill from Clipboard reads it when the person asks, and Insert Clipboard Text adds its text to the body. A selection carries text alone, so it starts a note or a bookmark even while a file is copied. A saved draft replaces the selection. Nothing is saved until the person submits the form.
- A stored image is drawn from a file, never a data URI: `use-image.ts` fetches it into `previews/` under `environment.supportPath`, named by its hash (`image-file.ts`), and the markdown names that file (`image-preview.ts`). A photo inlined as a data URI stalls Raycast's window. A list fetches only the selected row's picture.
- Copied HTML becomes Markdown (`clipboard.ts`, with turndown). HTML with no formatting element is taken as plain text, since Markdown would escape every `*` and `_`.

## Keys

- Manage Keys works only with a key that holds `keys.mint` or `keys.manage`. The server decides what each reaches: `keys.mint` the keys within its own reach, `keys.manage` every key, narrowing only. Never hide an action on a guess about that.
- An edit sends only the fields that changed (`changedKeyFields`), because the server refuses a write naming a reach the writer lacks. A map is sent only when its text changed, and a map the lines cannot show exactly is read-only (`mapIsEditable`), so the form never widens or narrows a key. A key's source never changes. A key that holds `connectors.host` shows its permissions and never sends them: naming that permission on an update is refused, and leaving it out of the list would take it away.
- Show a new key once, and warn before revoking the key Raycast uses.

## Widgets

- A widget runs in the background (`LaunchType.Background`) and loads through `useCachedPromise`, so the last card shows at once. Raycast times a run out after 30 seconds, so `isLoading` must turn false on every path: pass the hook's through, and give `onError` a no-op, because the hook's default toast throws in a widget.
- The server is reached only through `marfa.ts`, from `widget-data.ts`. A widget reads with the pasted API Key, because a background run cannot open the sign-in, and `requireApiKey` says so when there is none. The Raycast key's permissions do not include `instance.read`, so a widget never calls an endpoint that needs it. Instance Stats uses `GET /items/stats` and `GET /overview`, which need only a key that reaches a type.
- A failure fills the card with `Widget.EmptyState` from `describeFailure`, keeps the template, and offers Open Extension Preferences first. A card shows no items beside a failure, so a refused key never leaves a stale list that looks current.
- `showToast`, `showHUD`, `openExtensionPreferences` and `launchCommand` with `UserInitiated` run only inside an action. An item with actions needs a stable `id`: the item's own ID, never its index. Actions are `Action`, `Action.OpenInBrowser`, `Action.CopyToClipboard`, `Action.Open` and `ActionPanel.Submenu` only; a form or `Action.Push` stops the widget.
- A widget shows at most 12 items. What a row says is decided in `widget-inbox.ts` and `widget-stats.ts`, which tests cover, and it holds only JSON, since the cache stores it.

## Code Review Rules

- **Collision overwritten.** Flag an edit that settles a collision for a type other than a note, is not sent against the version loaded, or merges in the client.
- **Untouched value rewritten.** Flag an edit that sends a field the person did not change in any form but the stored one.
- **Purge wider than confirmed.** Flag a permanent delete or purge without the version check, the recount, `max_items`, or the confirmed IDs as `expected_ids`.
- **Note misnamed.** Flag a plain `core.note` named by its `title`, a note subtype that ignores its resolved `title_field`, or a capture that writes a plain note's `title`.
- **Key widened.** Flag a key edit that can send a map or permission the person did not change.
- **Hidden or unchecked value.** Flag a form path that sends a value not on screen, or skips a check the server makes.
- **Key exposed.** Flag an error path that can show or log the API key.
- **Widget left loading.** Flag a widget path where `isLoading` can stay true, a toast, alert or `launchCommand` outside an action, or a server call outside `marfa.ts`.
