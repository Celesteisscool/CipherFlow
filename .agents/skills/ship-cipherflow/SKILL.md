---
name: ship-cipherflow
description: Use only when the user explicitly asks to ship, push, or publish CipherFlow. Encodes the release-type question, version bump, rebuild, commit, and push rules.
---

# Ship CipherFlow

"Ship", "push", and "publish" all mean the same release task: ask which release this is, bump the version, rebuild, commit source plus the rebuilt `index.html`, `Advanced/index.html` and `Simple/index.html`, and push. Do nothing else as part of the request — no unrelated fixes, refactors, reports, or polish.

## 1. Ask the version question first

Before editing `package.json` or staging anything, ask:

> Which release is this: proud, good, new feature/small update, or average/WIP?

Wait for the answer. If the request already names one of the four release types, use that answer instead of asking again.

| Answer | New version |
| --- | --- |
| proud | `(w+1).0.0.0` |
| good | `w.(x+1).0.0` |
| new feature / small update | `w.x.(y+1).0` |
| average / WIP | `w.x.y.(z+1)` |

The release number is the top-level `"version"` in `package.json`, always `w.x.y.z`. The build writes it into the rebuilt pages. Never edit the number in a built page directly.

## 2. Bump and rebuild

1. Edit `package.json` to the new `w.x.y.z`.
2. If operations or their arguments changed, regenerate the catalogue and test plan:
   ```bash
   node dev/gen-meta.mjs
   ```
   It reads `dev/cc-tests.json` and rewrites `dev/meta.json` and `dev/testplan.json` (both gitignored build inputs).
3. Rebuild the shipped pages:
   ```bash
   node dev/build.mjs
   ```
   Run it from the repo root. It reads the version from `package.json` and writes it into the editor's sidebar brand and Settings footer, and into `<meta name="cipherflow-version">` in both pages.

If the build reports a missing `/tmp/chefworker.js` or module directory, run `node dev/fetch-inputs.mjs` first, then rebuild. For a fresh clone or worktree, run `npm install`, `node dev/fetch-inputs.mjs`, and — if `dev/cc-tests.json` is missing — `node dev/collect-entry.mjs` before `gen-meta`.

## 3. Review and stage

1. Run `git status` and `git diff`.
2. Stage only this release:
   - the source changes,
   - the rebuilt `index.html`, `Advanced/index.html` and `Simple/index.html`,
   - any tracked files under `assets/` that the build changed.
3. Stage paths explicitly. Do not use `git add -A` or `git add .`.
4. Never stage or commit:
   - `AGENTS.md`, `plans/`, new report or screenshot files, or local graph JSONs,
   - `dev/meta.json`, `dev/testplan.json`, `dev/cc-tests.json`, or `dev/modules/` (gitignored intermediates),
   - anything meant to stay local. Every tracked file is public on GitHub Pages.

## 4. Commit and push

Commit the source and the rebuilt `index.html`, `Advanced/index.html` and `Simple/index.html` in the same commit. End every commit message — amendments included — with:

```
🤖 Generated with Codebuff
Co-Authored-By: Codebuff <noreply@codebuff.com>
```

Then push. That completes a shipping request; do not add release tags, changelogs, deployed-site checks, or other work unless the user asks for it separately.

## Stop and ask instead of guessing

- The worktree has unrelated changes that would end up in the release commit.
- The build fails for a reason the generated inputs cannot fix.
- The version in `package.json` is not `w.x.y.z`.
- The user has not answered the release-type question.
