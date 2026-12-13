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
- Use npm with the committed lockfile. There are no workspace files.

## Layout

- `src/`: the commands (`browse.tsx`, `create-item.tsx`, and the rest named in `package.json`), their views in `src/components/`, and pure modules beside them. `src/marfa.ts` is the one door to the server.
- `src/widgets/`: the widgets (`inbox.tsx`, `instance-stats.tsx`), which `widgets[]` in `package.json` names. Their data comes from `widget-data.ts`, with the decisions in `widget-inbox.ts` and `widget-stats.ts`.
- `src/tools/`: the AI tools. `ai.yaml`: their instructions and evals.
- `test/`: Vitest tests, outside `src/` because `ray lint` lints every file there.
- `scripts/`: the `@withmarfa/*` version guard, the CI change classifier, and the comment check.
- `assets/`: the extension's icon, which the build packages.

## Commands

```sh
npm install
npm run dev         # development mode in Raycast
npm run typecheck   # tsc, faster than a build for type errors
npm run lint        # ray lint: ESLint, Prettier, and the store's manifest and icon checks
npm test            # vitest run
npm run test:live   # live/: every server call against a throwaway server; see Testing
npm run build       # ray build -o ./dist
```

- Build only to `./dist/`. A build to the repository root deletes `assets/`.
- Widgets need `@raycast/api` 2.16 or later. `npm run dev` registers them with Raycast, and Manage Widgets adds one to Root Search.
- `@types/react` and `@types/node` are pinned to the exact versions `@raycast/api` declares. A range duplicates the React types under the API package and breaks the type check.
- TypeScript stays on 6 until `@raycast/eslint-config` supports 7: its `typescript-eslint` refuses TS 7, and `ray lint` then fails.
- A guard runs before `typecheck`, `dev`, `test`, `test:live`, and `build` and fails when an installed `@withmarfa/*` package differs from the version `package-lock.json` resolved. The fix is `npm ci`. CI always installs clean, so only this guard catches a stale local tree.

## Testing

- Unit tests in `test/` cover pure logic. Keep data decisions in pure functions so they can be tested without rendering a component.
- Unit-tested modules use only type imports from `@raycast/api`. Raycast supplies the runtime, so the live suite mocks its preference reader when loading the extension.
- `vitest.config.mts` pins a time zone with an offset and a locale, so a date that assumes UTC fails here.
- After a change to `src/marfa.ts` or a client upgrade, test against a disposable Marfa server from the release matching the client pin. The suite empties its Trash. Extract the release archive and start `marfa-server` with its own database, blob directory, private socket, port, and secrets. The server repository's `scripts/release/prove-reading.sh` shows the environment for an isolated process. Use the matching `marfa --socket <socket>` with `setup claim` and `keys create`.
- Set `MARFA_LIVE_URL` to that server, `MARFA_LIVE_KEY` to the Raycast key below, and `MARFA_LIVE_ADMIN_KEY` to a second key with `keys.mint`, `keys.manage`, and `*=read` on types. Run `npm run test:live` to exercise the server calls, AI tools, and error handling. To try the commands in Raycast, enter the disposable server's URL and Raycast key in the extension preferences.
- A key for Raycast needs a source of its own, which no other key may share. Content work needs write on types, tags, and edges; Delete Permanently and Empty Trash need `items.purge`:

  ```sh
  marfa keys create --label raycast --source raycast \
    --type-permission '*=write' --metadata-permission '*=write' --edge-permission '*=write' \
    --permission items.purge
  ```

## Local install

- `npm install && npm run dev` registers the extension with Raycast once. Stop dev mode after the build message; the extension stays installed, without hot reload and log streaming.
- After pulling, run `npm ci` if the lockfile moved, then run dev briefly so Raycast picks up the new build. Dev installs nothing, which is why the guard refuses a stale tree.

## CI

- `build` runs typecheck, lint, tests, build, the classifier's own test, and the comment check on GitHub's `ubuntu-latest` runner.
- `build` is a required check. On a pull request, it passes with every step skipped when `scripts/ci-changes.sh` finds that every path is root `AGENTS.md`, `CLAUDE.md`, `README.md`, or `LICENSE`, `docs/`, an agent directory, or a GitHub template; any other path builds. On a push, the workflow's `paths-ignore` decides. Never add `paths` to the pull request trigger: the check would stay pending and block the merge.
- A run that Dependabot starts on a pull request is held: its jobs are skipped, so no `build` check is reported and the required one blocks the merge. To run it, use `gh pr ready --undo <n> && gh pr ready <n>`, or push to the branch. Rerunning a held run keeps it held, and closing the pull request drops the update. A new job that a pull request can start needs the same condition.
- The npm cache stays on unconditionally. The runner keeps nothing between jobs, unlike the pnpm repositories, which condition theirs.

## Comments

The code is the source of truth. Code that reads well matters more than explanation around it. A comment says only what the code cannot, and when in doubt, it goes.

A comment stays for these four reasons only, each in as few lines as it needs:

1. **A constraint from outside:** Raycast API or store behavior, the Marfa server or `@withmarfa/client` as this extension sees them, Node or React. Check the claim against the version in `package-lock.json` (the package source, the current docs or a quick test) before you write it, and name the version or link the source. A claim that cannot be settled cheaply is not written, unless it guards working code. Then one line says what not to replace that code with, and the claim goes to an issue.
2. **A trap the code cannot carry:** an ordering, a race, a workaround, a guard, a wait or a fallback that a competent agent reading only the code would "fix" and break. Try a name, a type, an assertion or a test first. In tests, this includes the witness of a test that asserts absence, and why a wait, a fixed clock or zone, or a mock is needed.
3. **A comment a tool reads:** a lint suppression with its reason, a `@ts-expect-error` reason, and the JSDoc on each AI tool's `Input` type in `src/tools/`. Raycast turns that JSDoc into the model's instructions, so it is product text. This is an extension, not a library: internal code gets no doc comments, and a trap there is a plain `//` line.
4. **Generated files are never edited:** `raycast-env.d.ts` comes from `package.json`.

Everything else has a better home, and one fact lives in one place:

| What                                                      | Where                                |
| --------------------------------------------------------- | ------------------------------------ |
| What the code does                                        | The code: names, types and structure |
| What must stay true                                       | A type, an assertion or a test       |
| Why it was built, and what is left to do                  | The issue                            |
| How a change was made, and a reviewer's question answered | The pull request and its commits     |
| A convention or trap across the repository                | This file or `src/AGENTS.md`         |

So never: narration or restating, history ("previously", "no longer", "used to"), our issue numbers, people, `TODO` or `FIXME` (file an issue), a paragraph where one line does, or text repeated between a type and its members.

`scripts/check-comments.mjs`, run by `build` in `ci.yml` on a pull request, fails a change whose added whole-line comments carry one of our issue or pull request numbers, `TODO` or `FIXME`, "previously" or "used to be", or leave a JSDoc paragraph of more than four prose lines. Generated files, Markdown and agent files are not checked, and `scripts/check-comments.test.mjs` pins the rules. A pattern cannot catch everything this section bans, so review holds the rest.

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
