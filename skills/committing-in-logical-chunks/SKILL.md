---
name: committing-in-logical-chunks
description: Use when a working tree has multiple unrelated or partially-related changes to commit — mixed bug fixes, new features, dependency bumps, refactors, or debug leftovers sitting together — and the history needs to stay reviewable, bisectable, and revertible later
---

# Committing in Logical Chunks

## Overview

Group changes by logical concern, not by "everything I touched." Each commit should be self-contained and buildable on its own, and should explain *why* when that isn't obvious from the diff. Good commit history is a story a future reader (including you, or `git bisect`) can follow one step at a time.

## Core Pattern

1. **Inventory before staging.** `git status` / `git diff` first — don't stage anything until you know what's actually in the tree.
2. **Group by concern, not by file.** One file can span multiple commits (a file with two unrelated hunks needs two commits — split by editing/restoring content between commits, or `git add -p`). Multiple files can belong to one commit if they're coupled (a new export and its first caller must land together — splitting them leaves an intermediate commit referencing something undefined).
3. **Order so every commit is independently valid.** This is what makes `git bisect`/`git revert` actually work. Run the real verify command (tests, typecheck, build) against each commit's state *before moving to the next* — not just once at the end.
4. **Drop what shouldn't ship.** Debug leftovers, stray `console.log`s, commented-out code — leave unstaged or discard, don't bake into history.
5. **Write the message: subject + body when needed.** Imperative subject line, conventional-commit prefix if the repo already uses one (`feat:`/`fix:`/`chore:`/`refactor:`). Add a body whenever the reasoning isn't obvious from the diff alone — the constraint that forced a decision, why two things were bundled or split, what would break if read in isolation. A subject-only message that leaves out real "why" you already know is an incomplete commit, not a concise one.

## Common Mistakes

| Mistake | Fix |
|---|---|
| One giant commit for a whole session's work | Split by concern — unreviewable and unbisectable otherwise |
| Splitting by file instead of by concern | A file with two unrelated hunks → two commits. Two files serving one change → one commit |
| New export committed separately from its first caller | Same commit — splitting breaks the intermediate build |
| Subject-only message when you *have* real "why" reasoning | Put it in the body — it's not persisted anywhere else once you stop talking |
| Verifying only once at the end | Verify per-commit, so a `bisect` never lands on a broken intermediate state |

## Quick Reference

- Unrelated changes, different files → separate commits, one per concern
- Unrelated changes, same file → split the file's content, commit in stages
- New code + its first caller → same commit
- Dependency bump / chore → its own commit, separate from behavior changes
- Debug leftovers → don't commit
- Non-obvious reasoning → commit body, not just subject
