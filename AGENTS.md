# Marfa for Raycast

A Raycast extension for capturing to a Marfa server and browsing what every app wrote there. It talks to the server over HTTP through `@withmarfa/client`, the TypeScript client generated from the server's API document. There is no local copy and no sync.

## Instruction files

- Before changing `src/`, read `src/AGENTS.md`: the server, edits, the capture form, keys, and widgets.
- Before changing `src/tools/` or `ai.yaml`, read `src/tools/AGENTS.md` as well.
- Each `AGENTS.md` has a `CLAUDE.md` symlink beside it, because Claude Code reads only `CLAUDE.md` where one exists in or above its working directory. Edit the `AGENTS.md`, never the link.
- `ray lint` runs Prettier over every file in `src/`, Markdown included. Run `npx prettier --write` on a nested `AGENTS.md` after editing it.

## Conventions

- Use American English, scoped Conventional Commits, and Prettier with single quotes at 100 characters. Code comments follow [Comments](#comments).
- Work on a branch and reach `main` through a pull request.
- Make worktrees in `.claude/worktrees/` (`git worktree add .claude/worktrees/<name> -b <branch> origin/main`). Once the work is merged, remove the worktree and its local branch (`git worktree remove`, then `git branch -D`, because git sees a squash-merged branch as unmerged) and run `git pull --ff-only` on `main`. If git refuses a removal, report it rather than forcing it.
- Use npm with the committed lockfile.
- Never edit `raycast-env.d.ts`: Raycast generates it from `package.json`.

## Layout

- `src/`: the commands and widgets that `package.json` names, their views in `src/components/`, and pure modules beside them.
- `src/tools/`: the AI tools. `ai.yaml` holds their instructions and evals.
- `test/`: the unit tests, outside `src/` because `ray lint` lints every file there. `live/` holds the suite that needs a server.

## Commands

```sh
npm install
npm run dev         # development mode in Raycast
npm run typecheck   # tsc, faster than a build for type errors
npm run lint        # ray lint: ESLint, Prettier, and the store's manifest and icon checks
npm test            # vitest run
npm test -- test/display.test.ts   # one test file
npm run test:live   # live/: every server call against a throwaway server; see Testing
npm run build       # ray build -o ./dist
```

- Build only to `./dist/`. A build to the repository root deletes `assets/`.
- `@types/react` and `@types/node` are pinned to the exact versions `@raycast/api` declares. A range duplicates the React types under the API package and breaks the type check.
- TypeScript stays on 6 until `@raycast/eslint-config` supports 7: its `typescript-eslint` refuses TS 7, and `ray lint` then fails.
- A guard before `typecheck`, `dev`, `test`, `test:live`, and `build` fails when an installed `@withmarfa/*` package differs from the version in `package-lock.json`. Run `npm ci`. CI installs clean, so only this guard catches a stale local tree.

## Testing

- Unit tests in `test/` cover pure logic. Keep data decisions in pure functions so they can be tested without rendering a component.
- Unit-tested modules use only type imports from `@raycast/api`. Raycast supplies the runtime, so the live suite mocks its preference reader when loading the extension.
- `vitest.config.mts` pins a time zone with an offset and a locale, so a date that assumes UTC fails here.
- After a change to `src/marfa.ts` or a client upgrade, run `npm run test:live` against a disposable Marfa server from the release that matches the client pin. The suite empties that server's Trash.
  1. Extract the release archive and start `marfa-server` with its own database, blob directory, private socket, port, and secrets. The server repository's `scripts/release/prove-reading.sh` shows the environment for an isolated process.
  2. With the matching `marfa --socket <socket>`, run `setup claim`, then `keys create` twice: the Raycast key below, and an admin key, with the source `admin`, that holds `keys.mint`, `keys.manage`, `grants.manage`, and `*=read` on types.
  3. Set `MARFA_LIVE_URL` (the address the server names, such as `http://localhost:<port>`), `MARFA_LIVE_KEY` (the Raycast key), `MARFA_LIVE_ADMIN_KEY`, and the owner's `MARFA_LIVE_USERNAME` and `MARFA_LIVE_PASSWORD`. The sign-in tests register several apps, and the server takes ten a minute, so wait a minute between runs.
- A key for Raycast needs a source of its own, which no other key may share. Content work needs write on types, tags, and edges; Delete Permanently and Empty Trash need `items.purge`:

  ```sh
  marfa keys create --label raycast --source raycast \
    --type-permission '*=write' --metadata-permission '*=write' --edge-permission '*=write' \
    --permission items.purge
  ```

## Local install

- `npm install && npm run dev` registers the extension and its widgets with Raycast. Stop dev mode after the build message: the extension stays installed. Manage Widgets in Raycast adds a widget to Root Search.
- After pulling, run `npm ci` if the lockfile moved, then run dev briefly so Raycast picks up the new build.

## CI

- `build` is the one required check. On a pull request that changes only root instruction files, docs, or GitHub templates, it passes with its steps skipped (`scripts/ci-changes.sh`). Never add `paths` to the pull request trigger instead: the check would stay pending and block the merge.
- A run that Dependabot starts on a pull request is held: its jobs are skipped, so no `build` check is reported and the required one blocks the merge. To run it, use `gh pr ready --undo <n> && gh pr ready <n>`, or push to the branch. Rerunning a held run keeps it held, and closing the pull request drops the update. A new job that a pull request can start needs the same condition.
- CodeQL runs on ready pull requests and is not a required check: wait for it to finish green before merging a code change.

## Comments

The code is the source of truth. A comment says only what the code cannot, and when in doubt, it goes.

A comment stays for these reasons only, each in as few lines as it needs:

1. **A constraint from outside:** Raycast API or store behavior, the Marfa server or `@withmarfa/client` as this extension sees them, Node or React. Check the claim against the version in `package-lock.json` (the package source, the current docs or a quick test) before you write it, and name the version or link the source. A claim that cannot be settled cheaply is not written, unless it guards working code. Then one line says what not to replace that code with, and the claim goes to an issue.
2. **A trap the code cannot carry:** an ordering, a race, a workaround, a guard, a wait or a fallback that a competent agent reading only the code would "fix" and break. Try a name, a type, an assertion or a test first. In tests, this includes the witness of a test that asserts absence, and why a wait, a fixed clock or zone, or a mock is needed.
3. **A comment a tool reads:** a lint suppression with its reason, a `@ts-expect-error` reason, and the JSDoc on each AI tool's `Input` type in `src/tools/`. Raycast turns that JSDoc into the model's instructions, so it is product text. This is an extension, not a library: internal code gets no doc comments, and a trap there is a plain `//` line.

Everything else has a better home: a type, an assertion, or a test for what must stay true; the issue for why it was built and what is left; the pull request for how a change was made and a reviewer's question; an `AGENTS.md` for a convention or trap across the repository.

So never: narration or restating, history ("previously", "no longer", "used to"), our issue numbers, people, `TODO` or `FIXME` (file an issue), a paragraph where one line does, or text repeated between a type and its members.

`scripts/check-comments.mjs` runs in `build` on a pull request and fails on some of these in the lines it adds, such as an issue number or a JSDoc paragraph of more than four lines. It cannot catch everything this section bans, so review holds the rest.

## Versions and releases

- The extension is not in the Raycast Store yet. It will be submitted once Marfa reaches 0.1 and is stable. Until then the README's Install section, which builds it from source, is how people get it, and `main` is the release. Nothing tags a release here.
- The store submission is `npm run publish`, which opens a draft pull request on `raycast/extensions` that the author marks ready. Keep the repository ready for it: strict `ray lint`, a passing `npm run build`, and the files below.
- `CHANGELOG.md` headings read `## [Title] - {PR_MERGE_DATE}`, which the store's bot fills in when the pull request merges. Never write `[Unreleased]`.
- `help.md` is the setup text beside the required preferences. `metadata/` holds the store screenshots, taken with Raycast's Capture Window command; add no other files there. `media/` holds the README's images, which are copies of the same screenshots (git stores one blob for both); keep the two in step.
- The license is MIT, which the store requires in `package.json`.
- `package.json` declares no `version`, as Raycast asks of an extension manifest. Do not add one.
- `@withmarfa/client` is pinned to an exact version. Move it with `package.json` and `package-lock.json` together, then fix what the new client's types reject.

## Code Review Rules

Report only a problem you can show: name the input, state, or step, and what goes wrong. Leave formatting and lint to CI. `src/AGENTS.md` and `src/tools/AGENTS.md` add rules for their code.

- **Raycast in a tested module.** Flag a module covered by the unit suite that imports the `@raycast/api` runtime, directly or through another module.
- **Untested logic in a view.** Flag a decision about data, such as what to send or how to read a refusal, written inside a component where no test can reach it.
- **Dates assuming UTC.** Flag date handling that reads or writes a local day or time without the zone.
- **Guard or pins weakened.** Flag a change that skips the version guard, loosens the pinned type packages, or builds anywhere but `./dist/`.
- **Comments.** Flag a comment that [Comments](#comments) bans, and an explanation added to answer a review: the answer belongs in the pull request. Flag a cut comment that guarded a trap or an outside constraint.
- **Stale instructions.** Flag a change that leaves an `AGENTS.md` or a comment untrue, and fix it in the same pull request.
