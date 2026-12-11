---
name: project-progress
description: Use only when the user explicitly asks for a CipherFlow progress report or project status — current version, commit count, uncommitted work, or the current plan's checklist. Read-only.
---

# CipherFlow progress report

A requested status snapshot. Gather it with the script; change nothing.

## Run

From the repo root:

```bash
bash .agents/skills/project-progress/report.sh
```

It reads `package.json`, the built `index.html`, `git`, and the current plan
(`plans/CURRENT`, falling back to the newest runnable plan per `AGENTS.md`), then prints a
formatted report.

## Present it

- Return the script's output as-is in one code block; it is already formatted.
- Do not add a plan, suggestions, fixes, or next steps unless the user asked for them.
- "Build out of sync" is a finding to report, not permission to rebuild.
- If no plan is found, say so. Do not scan every plan file or invent one.
- If the user asks about one step, read that plan and quote only the relevant step.

## Rules

- Read-only: no edits, builds, tests, servers, commits, or version bumps.
- Keep the answer to one message.
