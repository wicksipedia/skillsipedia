---
name: checkup
description: "Confirm a machine and a repo are set up: the skillsipedia install, the model settings, the repo's engineering config, and a verification skill. Use for /checkup, or to find which setup step is missing."
disable-model-invocation: true
---

# Checkup

Report what is set up, what is missing, and the command that fixes each gap. Run a fix once the user picks it.

## 1. The install on this machine

Read `~/.agents/.skillsipedia.json` and take its `repo` field, the checkout the installer ran from. A missing file means nothing here comes from skillsipedia; a missing `<repo>/install.sh` means the checkout moved. In both cases, say so and go to step 2.

Run `<repo>/install.sh --check`. It writes nothing. It prints one `FAIL` or `WARN` line per problem, each with its fix, and ends with `ok`, `ok, N warnings`, or `N failures` (plus any warnings). Pass those lines on as they come, and keep the exit code: 1 means a FAIL.

## 2. The setup for this repo

Take all three, from the repo root, and name the file or folder you read for each.

**Model settings**, from `/setup-pstack`. This file is per machine, not per repo: `~/.claude/rules/pstack-models.md` in Claude Code, `~/.cursor/rules/pstack-models.mdc` in Cursor, `~/.agents/pstack-models.md` in every other harness. Read the one for your harness, and in Claude Code read `~/.agents/pstack-models.md` too, where older versions wrote it. A file without a `# defaults: 3` line comes from an older setup, so report it as needing a rerun.

**Engineering config**, from `/setup-matt-pocock-skills`. It writes `docs/agents/issue-tracker.md`, `docs/agents/domain.md`, and `docs/agents/triage-labels.md` (that one only when the `triage` skill is installed), plus an `## Agent skills` section in whichever of `CLAUDE.md` or `AGENTS.md` the repo root holds.

**Verification skill**, from `/create-verification-skill`. It writes `verify-<app>/SKILL.md` into the project skill folder: `.claude/skills/` in Claude Code, `.cursor/skills/` in Cursor, `.pi/skills/` in Pi, `.agents/skills/` in Codex, OpenCode and others. Look in all four: a repo keeps its skills in one of them, whichever harness reads them.

## 3. Report and offer

One table, one row per check: what it covers, set up or missing, and the command that fixes it (`<repo>/install.sh`, `/setup-pstack`, `/setup-matt-pocock-skills`, `/create-verification-skill`). Ask which to run, and wait for the answer.
