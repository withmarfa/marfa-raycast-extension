# Extension source

Rules for the commands, views, widgets, and pure modules in `src/`. The root `AGENTS.md` still applies.

## The server

- `marfa.ts` is the one door to the server. Every call there returns what the server answered or throws, so a view never reads an error out of a successful value. Call the server nowhere else.
- An empty API Key preference uses the signed-in token instead. Error messages must never include the key or the token: they end up on screen.
- The client checks the contract and throws `ContractMismatchError` on a mismatch. Name no contract number here.
- The server stamps `source` from the key. Never send one.
- Reading a trashed item by ID requires a state filter that includes `trashed`. Item Detail reads with `state=any`, so only a deleted item answers `404 item_not_found`, which closes the detail. The Delete Permanently check reads with `state=trashed`, so an item no longer in the Trash is refused.
- A failure that stops everything (`SETUP_KINDS` in `failure.ts`) replaces the view with what to change and a way to the preferences. Anything else is a toast.
- A refusal names the missing permission. Never hide an action because the key might lack it.

## Sign-in

- `@withmarfa/client` reads the metadata, registers the app, builds the approval address, and exchanges and refreshes tokens. `auth/` decides only the scopes, when to ask for consent, and what to store.
- Refresh, save, or remove tokens only inside `withTokenLock`. Raycast runs commands and tools at the same time, and Marfa ends a sign-in whose refresh token is used twice. Never hold the lock while the browser is open.
- Only `invalid_grant` or `invalid_client` from a refresh signs the person in again. Every other failure keeps the tokens and says what went wrong.

## Edits

- The server merges; the extension never does. Every edit goes against the version the form loaded, through `editRequest` in `requests.ts`.
- The note editor settles a collision (`conflict=auto`): a note's body keeps both copies, and the save reports the conflicted copy. No other type's editor does, because most types let the last writer win, which would overwrite the other side's change without a word. Their collision, and an `ancestor_unavailable` refusal, is shown beside the edit with the server's current copy, and nothing is saved.
- Editing any type but a note sends the whole properties with `properties_mode: replace`, the only way to clear a field. A field counts as edited only where the form builds something other than it would for the untouched item (`baselineProperties`); every other value goes back exactly as stored, as do undeclared properties and a file's reference. An empty thumbnail picker keeps the image.
- A rule across fields, such as an event's end after its start, is checked only when the edit changed one of its fields.

## Deleting

- Delete Permanently checks that the item is still visible in the Trash at the version the person saw. It sends that version with the purge so the server can reject a later edit.
- Empty Trash deletes only what the person confirmed.
  - It counts with a dry run and confirms that count, then counts again just before purging and starts only when the same items are there.
  - The purge names the confirmed IDs as `expected_ids`, with `max_items` equal to their count, so an item trashed after the confirmation is never deleted.
  - The server does not refuse a changed Trash; it takes fewer items. When the job's `matched` is below the confirmed count, tell the person (`describeJob`).

## Notes and types

- The server names and previews every item. A read that feeds either asks for `display` in `include`; `name` is `null` where nothing names the item, shown as "Untitled", and `preview` is `null` where there is no line to show. Keep no naming or preview rule here.
- A write's answer and a version carry no `display`. After a write, use a name already read, read the item again, or use words that need none. A version is headed by its own stored title field, or by nothing, never by the item's current name.
- Capture writes a plain note's `body` alone.
- Behavior follows the registry, walked through `parent`, so a type beneath `core.note` uses the note editor. `GET /types` answers each type as declared, without inherited fields; `schema-fields.ts` resolves them, a subtype's field replacing its ancestor's whole.
- Name a type identifier only for the note, the clipboard's choices, icons, `core.event`'s zone rules, and what Reply and Annotate write.

## The capture form

- Build the form from the type's schema, never from a list of types. A field kind this build does not know falls back to JSON.
- Send nothing that is not on screen. A hidden field that holds a value opens Show More Fields, and a required field is never hidden.
- The form refuses what the server would, all at once and keyed by field. A refusal the server still sends is read from `details.errors` and marked on its field.
- Send a body untrimmed, since an indented first line is a code block. Trim other text.
- A type holds a file when it declares both `blob_ref` and `mime_type`, inherited or not. A thumbnail is a data URI the item carries, not a blob: a PNG, JPEG, or WebP image of at most 16 KB.
- A rule a schema states only in prose lives in one table per rule, for `core.event` alone.
- Additional Properties refuses a key that names an item field or a field the type declares. A value becomes a number only when it reads back the same, so `01234` stays text.
- Create Item starts from the selected text when the Selected Text preference is on, and blank otherwise. A saved draft replaces the selection.
- The clipboard never starts a form by itself: it is read only when the person asks, through Fill from Clipboard or Insert Clipboard Text. Nothing is saved until the person submits the form.
- A selection carries text alone, so it starts a note or a bookmark even while a file is copied.
- A stored image is drawn from a file, never a data URI: a photo inlined as a data URI stalls Raycast's window. `use-image.ts` fetches it into `environment.supportPath`, named by its hash. A list fetches only the selected row's picture.
- Copied HTML becomes Markdown. HTML with no formatting element is taken as plain text, since Markdown would escape every `*` and `_`.

## Keys

- Manage Keys works only with a key or a sign-in that holds `keys.mint` or `keys.manage`. The server decides what each reaches: `keys.mint` the keys within its own reach, `keys.manage` every key, narrowing only. Never hide an action on a guess about that.
- `Caller` in `keys.ts` is who asks: a pasted key, or a sign-in, which has no ID, label, or claimed sources. `reachOfScopes` works out what a sign-in holds from the scope stored with its tokens. It leaves out a scope it does not know, and an empty scope means unknown, never nothing.
- A new key starts from what the caller holds and offers a sign-in no permission beyond it. Made by a sign-in that holds `keys.manage`, it is sent with `owner_key`, so it outlasts the sign-in. For a sign-in, the form and Key Created say whose the key is (`keyOwnerWords`).
- An edit sends only the fields that changed (`changedKeyFields`), because the server refuses a write naming a reach the writer lacks. A map the form's lines cannot show exactly is read-only (`mapIsEditable`), so the form never widens or narrows a key. A key's source never changes.
- A key that holds `connectors.host` shows its permissions and never sends them: naming that permission on an update is refused, and leaving it out of the list would take it away.
- Show a new key once, and warn before revoking the key Raycast uses.

## Widgets

- A widget runs in the background and loads through `useCachedPromise`, so the last card shows at once. Raycast times a run out after 30 seconds, so `isLoading` must turn false on every path: pass the hook's through, and give `onError` a no-op, because the hook's default toast throws in a widget.
- A widget reads with the pasted API Key, because a background run cannot open the sign-in. Load its data in `widget-data.ts`, which checks for the key first.
- The Raycast key's permissions do not include `instance.read`, so a widget never calls an endpoint that needs it.
- A failure fills the card with `Widget.EmptyState`, keeps the template, and offers Open Extension Preferences first. A card shows no items beside a failure, so a refused key never leaves a stale list that looks current.
- `showToast`, `showHUD`, `openExtensionPreferences` and `launchCommand` with `UserInitiated` run only inside an action.
- An item with actions needs a stable `id`: the item's own ID, never its index. Actions are `Action`, `Action.OpenInBrowser`, `Action.CopyToClipboard`, `Action.Open` and `ActionPanel.Submenu` only; a form or `Action.Push` stops the widget.
- A widget shows at most 12 items. Decide what a row says in `widget-inbox.ts` and `widget-stats.ts`, which tests cover, and keep it plain JSON, since the cache stores it.

## Code Review Rules

- **Collision overwritten.** Flag an edit that settles a collision for a type other than a note, is not sent against the version loaded, or merges in the client.
- **Untouched value rewritten.** Flag an edit that sends a field the person did not change in any form but the stored one.
- **Purge wider than confirmed.** Flag a permanent delete or purge without the version check, the recount, `max_items`, or the confirmed IDs as `expected_ids`.
- **Item misnamed.** Flag a name or preview worked out from an item's properties, a read that shows either without asking for `display`, or a capture that writes a plain note's `title`.
- **Key widened.** Flag a key edit that can send a map or permission the person did not change.
- **Hidden or unchecked value.** Flag a form path that sends a value not on screen, or skips a check the server makes.
- **Key exposed.** Flag an error path that can show or log the API key, a token, a code, or a verifier.
- **Tokens changed without the lock.** Flag a refresh, save, or removal of tokens outside `withTokenLock`, or an approval that waits inside it.
- **Widget left loading.** Flag a widget path where `isLoading` can stay true, a toast, alert or `launchCommand` outside an action, or a server call outside `marfa.ts`.
