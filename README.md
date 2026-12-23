# skillsipedia

One set of agent skills for Claude Code, Codex and any harness that reads `~/.agents/skills`. It combines:

- [Matt Pocock's skills](https://github.com/mattpocock/skills) (engineering and productivity) for alignment: grilling, glossary, spec, tickets.
- [pstack](https://github.com/backnotprop/pstack) (Lauren Tan's poteto skills, official mirror) for execution: `/poteto-mode` and its playbooks.
- [pocoteto](https://github.com/moedesux/pocoteto-skills), which first blended the two: the `/flow` router, the edits in `patches/matt/`, and the rules block all start from its work.
- Your own skills: any folder in `skills/` that no upstream ships.

`rules/AGENTS-block.md` holds the rules that make the packs work together.

## Install

`install.sh` and `scripts/sync.ts` run on [Bun](https://bun.com), so install Bun first.

```bash
git clone https://github.com/wicksipedia/skillsipedia ~/Developer/skillsipedia
~/Developer/skillsipedia/install.sh
```

The installer:

- links each skill into `~/.agents/skills` (Codex and others) and `~/.claude/skills` (Claude Code)
- links each output style into `~/.claude/output-styles`, and the skill generated from it into `~/.agents/skills`, so harnesses without output styles still get the style
- links pstack's `poteto-agent` and `comment-sicko` into `~/.claude/agents`
- writes the rules block into `~/.claude/CLAUDE.md` and `~/.codex/AGENTS.md`, between `skillsipedia:start` and `skillsipedia:end` markers. When either file is a symlink, the installer writes the file it points to, once.
- moves any folder it would replace into `~/.agents/.skillsipedia-backup/<time>/`, and drops those skills from the `npx skills` lock file, so `npx skills update` won't overwrite them
- replaces a directory that links to another checkout, as `~/.claude/output-styles` often does, with a real directory, and moves the link itself into the backup. The files it pointed at stay where they are

You can rerun it any time; a second run changes nothing. `--dry-run` shows the plan, `--copy` copies instead of linking, `--no-rules` leaves your instruction files alone, `--check` reports what's wrong without writing, and `--uninstall` removes everything it added. Uninstalling doesn't restore the backups, so move those back by hand.

Run `--check` when a skill behaves oddly on a machine. It compares what's installed against what this checkout ships, and catches a missing or misdirected link, a skills directory that now links to another checkout, another pack's skill under one of our names, and a stale rules block. Each `FAIL` line names its fix, and one FAIL sets the exit code to 1. It reads the manifest, so it compares links or copies to match the last install.

To update, run `git pull`. Links pick up the new files straight away. Rerun `install.sh` when skills are added or removed.

Then run these once in each repo: `/setup-matt-pocock-skills`, `/setup-pstack`, `/create-verification-skill`. Run `/flow` to start work.

`/checkup` runs `--check` and then reports which of those three a repo still needs.

To install the skills alone, without the rules block or agents, use `npx skills add wicksipedia/skillsipedia`.

### Which skill wins

pstack ships its own `tdd` and `teach`. This repo leaves them out (`exclude` in `upstreams.json`), so `/tdd` and `/teach` are Matt's. Commands carry no `pstack:` prefix, because the skills install as plain folders, not as a Claude Code plugin.

## Skills

`scripts/sync.ts repatch` writes this table from `skills/` and `output-styles/`. Don't edit the rows by hand. "When to use" is the first sentence of each description.

<!-- skills:start -->
| Skill | Source | When to use |
| --- | --- | --- |
| `architect` | [pstack](https://github.com/backnotprop/pstack) | Sketch types, signatures, and module structure before code, then stay in the loop while implementation fills in. |
| `arena` | [pstack](https://github.com/backnotprop/pstack) | Spawn N parallel candidates at the same task, pick a base, graft the strongest parts of the losers into it. |
| `ask-matt` | [matt](https://github.com/mattpocock/skills) (edited) | Ask which skill or flow fits your situation. |
| `automate-me` | [pstack](https://github.com/backnotprop/pstack) | Use for "automate me", "create/update/refresh my -mode skill", "turn/capture my preferences or working style into a skill", or wanting agents to follow how the user works. |
| `benchmark-checklist` | [pstack](https://github.com/backnotprop/pstack) | Vet a perf measurement (limiter, tuning, limits, errors, repeatability, relevance, and whether the work happened) before you report or act on it. |
| `blast-radius` | [pstack](https://github.com/backnotprop/pstack) | Find what a change could break somewhere else before it ships, beyond the diff, and prove the one fact it's safe because of by running real code instead of writing it up. |
| `bro` | [pstack](https://github.com/backnotprop/pstack) | Restate the last message in plain human language, with no jargon. |
| `checkup` | this repo | Confirm a machine and a repo are set up: the skillsipedia install, the model settings, the repo's engineering config, and a verification skill. |
| `code-review` | [matt](https://github.com/mattpocock/skills) | Review the changes since a fixed point (commit, branch, tag, or merge-base) along two axes: Standards (does the code follow this repo's documented coding standards?) and Spec (does the code match what the originating issue/spec asked for?). |
| `codebase-design` | [matt](https://github.com/mattpocock/skills) | Shared vocabulary for designing deep modules. |
| `comment-cleanup` | this repo | Clean up code comments — remove AI-generated over-commenting, narration, and noise while preserving comments that carry real context, and rewrite survivors in ASD-STE100. |
| `committing-in-logical-chunks` | this repo | Use when a working tree has multiple unrelated or partially-related changes to commit — mixed bug fixes, new features, dependency bumps, refactors, or debug leftovers sitting together — and the history needs to stay reviewable, bisectable, and revertible later |
| `correct` | [pstack](https://github.com/backnotprop/pstack) | Find the mistakes agents keep repeating in this repo and make each one impossible. |
| `create-formal-verification-skill` | [pstack](https://github.com/backnotprop/pstack) | Generate a project-local skill that formally verifies the code where a bug costs the most and tests reach the least, in any language, with whichever verification tool fits. |
| `create-verification-skill` | [pstack](https://github.com/backnotprop/pstack) | Generate a project-local verification skill that drives your app the way a user does — any language, framework, or platform. |
| `desert-mode` | output style | Switch to the Desert Mode reply style: Tokens are water. |
| `diagnosing-bugs` | [matt](https://github.com/mattpocock/skills) (edited) | Diagnosis loop for hard bugs and performance regressions. |
| `domain-modeling` | [matt](https://github.com/mattpocock/skills) | Build and sharpen a project's domain model. |
| `eli5-mode` | output style | Switch to the ELI5 reply style: keep it simple pls. |
| `figure-it-out` | [pstack](https://github.com/backnotprop/pstack) | Design an auditable playbook when no narrower one fits: a large migration, an ambitious multi-part change, or work a human reviews after stepping away. |
| `flow` | this repo | Router for the combined Matt Pocock skills + pstack setup. |
| `grill-me` | [matt](https://github.com/mattpocock/skills) | A relentless interview to sharpen a plan or design. |
| `grill-with-docs` | [matt](https://github.com/mattpocock/skills) | A relentless interview to sharpen a plan or design, which also creates docs (ADR's and glossary) as we go. |
| `grilling` | [matt](https://github.com/mattpocock/skills) | Grill the user relentlessly about a plan, decision, or idea. |
| `handoff` | [matt](https://github.com/mattpocock/skills) | Compact the current conversation into a handoff document for another agent to pick up. |
| `how` | [pstack](https://github.com/backnotprop/pstack) | Use for "how does X work", code walkthroughs before changing something, and placement / ownership / layering questions ("where should this live", "which package owns this", "is this the right layer"). |
| `implement` | [matt](https://github.com/mattpocock/skills) (edited) | Implement a piece of work based on a spec or set of tickets. |
| `implement-spec` | [matt](https://github.com/mattpocock/skills) (edited) | Implement the result of /to-spec and /to-tickets in code. |
| `improve-codebase-architecture` | [matt](https://github.com/mattpocock/skills) | Scan a codebase for deepening opportunities, present them as a visual HTML report, then grill through whichever one you pick. |
| `in-your-own-words` | [pstack](https://github.com/backnotprop/pstack) | Restate in your own words what you think the user's goals are and what problem they're trying to solve. |
| `interrogate` | [pstack](https://github.com/backnotprop/pstack) | Use for "interrogate", "adversarial review", "multi-model review", "challenge this", "stress test this code", "find blind spots", or "tear this apart". |
| `ketchup` | [pstack](https://github.com/backnotprop/pstack) | Catch the user up on what changed in this chat since their last message, in plain words and small visuals. |
| `ketchup-video` | [pstack](https://github.com/backnotprop/pstack) | Catch the user up like /ketchup, with a short subtitled video of slides for what happened and the waiting calls as text under it. |
| `maintain-formal-verification-skill` | [pstack](https://github.com/backnotprop/pstack) | Bring a project's formal verification back in line with the code after the code changes: find the commits that touched verified code, update the model, harness, or properties to describe the code as it is now, rerun, and say whether each failure is drift in the verification or a bug in the code. |
| `maintain-verification-skill` | [pstack](https://github.com/backnotprop/pstack) | Periodic pass that keeps a project's verification skill and feature map honest: parallel source readers per feature, one live session driving every feature, at most one PR of proven corrections. |
| `make-bot-ui` | [pstack](https://github.com/backnotprop/pstack) | Use when building a custom UI (page, dashboard, buttons) that should wake a Grok Bot over a webhook, when the user must provide a webhook sender key, or when exposing that UI on Tailscale. |
| `no-comments` | [pstack](https://github.com/backnotprop/pstack) | Spawn Comment Sicko, fix accepted findings, and offer encodings for claimed constraints. |
| `no-prose` | [pstack](https://github.com/backnotprop/pstack) | Audit unstructured agent-facing prose, replace enforceable rules with code, types, lints, and tests, and prune remaining text by blinded ablation. |
| `poteto-help` | [pstack](https://github.com/backnotprop/pstack) | Guides users through pstack setup, /poteto-mode, and picking the skill, playbook, or principle for a task. |
| `poteto-mode` | [pstack](https://github.com/backnotprop/pstack) (edited) | poteto's agent style for concise, detailed responses, deliberate subagents, unslopped prose, simple code, and verified work. |
| `pr` | [matt](https://github.com/mattpocock/skills) (edited) | Use when writing a PR body outside /poteto-mode. |
| `pr-review` | this repo | Review a GitHub PR or stack with independent reviewers, verify findings and draft inline feedback for approval. |
| `principle-attack-the-premise` | [pstack](https://github.com/backnotprop/pstack) | Apply when two or more fixes that share one premise have failed the same gate. |
| `principle-boundary-discipline` | [pstack](https://github.com/backnotprop/pstack) | Apply when wiring validation, error handling, or framework adapters. |
| `principle-build-the-lever` | [pstack](https://github.com/backnotprop/pstack) | Apply to any non-trivial work, not just bulk work: edits, migrations, analyses, checks. |
| `principle-encode-lessons-in-structure` | [pstack](https://github.com/backnotprop/pstack) | Apply when you catch yourself writing the same instruction a second time, or notice a recurring correction. |
| `principle-exhaust-the-design-space` | [pstack](https://github.com/backnotprop/pstack) | Apply when facing a novel UI interaction or architectural decision with no precedent in the codebase. |
| `principle-experience-first` | [pstack](https://github.com/backnotprop/pstack) | Apply when product, UX, or feature-scope tradeoffs come up. |
| `principle-explain-the-number` | [pstack](https://github.com/backnotprop/pstack) | Apply before you measure, and before you trust, report, or act on a number you measured: a speedup, a regression, a throughput, a latency, or an eval result. |
| `principle-fix-root-causes` | [pstack](https://github.com/backnotprop/pstack) | Apply when debugging. |
| `principle-foundational-thinking` | [pstack](https://github.com/backnotprop/pstack) | Apply before writing logic: choosing core types and data structures, sequencing scaffold-vs-feature work, asking what concurrent actors share. |
| `principle-guard-the-context-window` | [pstack](https://github.com/backnotprop/pstack) | Apply when context is filling up: large outputs, long files, repeated reads, fan-out planning. |
| `principle-laziness-protocol` | [pstack](https://github.com/backnotprop/pstack) | Apply when refactoring, evaluating diff size, or tempted to add abstractions, layers, or signal threading. |
| `principle-make-operations-idempotent` | [pstack](https://github.com/backnotprop/pstack) | Apply when designing commands, lifecycle steps, or processing loops that run amid crashes, restarts, and retries. |
| `principle-migrate-callers-then-delete-legacy-apis` | [pstack](https://github.com/backnotprop/pstack) | Apply when introducing a new internal API while old callers still exist. |
| `principle-minimize-reader-load` | [pstack](https://github.com/backnotprop/pstack) | Apply when reviewing or shaping code that's hard to trace. |
| `principle-model-the-domain` | [pstack](https://github.com/backnotprop/pstack) | Apply when writing stateful logic, or when code branches a lot or repeats a shape assumption across files. |
| `principle-never-block-on-the-human` | [pstack](https://github.com/backnotprop/pstack) | Apply when tempted to ask 'should I do X?' on reversible work. |
| `principle-outcome-oriented-execution` | [pstack](https://github.com/backnotprop/pstack) | Apply during planned rewrites and migrations with explicit phase boundaries. |
| `principle-prove-it-works` | [pstack](https://github.com/backnotprop/pstack) | Apply after completing a task, before declaring done. |
| `principle-redesign-from-first-principles` | [pstack](https://github.com/backnotprop/pstack) | Apply when integrating a new requirement into an existing design. |
| `principle-separate-before-serializing-shared-state` | [pstack](https://github.com/backnotprop/pstack) | Apply when concurrent actors might write to the same file, branch, key, or state object. |
| `principle-sequence-verifiable-units` | [pstack](https://github.com/backnotprop/pstack) | Apply to multi-step work (sweeps, migrations, runs of similar edits) and to how you stack commits and PRs. |
| `principle-subtract-before-you-add` | [pstack](https://github.com/backnotprop/pstack) | Apply when sequencing an addition, refactor, or rewrite. |
| `principle-test-behavior-not-implementation` | [pstack](https://github.com/backnotprop/pstack) | Apply when you write, change, or keep a test. |
| `principle-type-system-discipline` | [pstack](https://github.com/backnotprop/pstack) | Apply when designing types, reviewing a function signature, or writing code in any statically-typed language. |
| `prototype` | [matt](https://github.com/mattpocock/skills) | Build a throwaway prototype to answer a design question. |
| `recall` | [pstack](https://github.com/backnotprop/pstack) | Reconstruct your recent working context from your own chat history, live state, and the shared record (user reports, prior fixes, incidents), then hand back a tight current-state brief. |
| `reflect` | [pstack](https://github.com/backnotprop/pstack) | Mine the active transcript for durable learnings and route each to a concrete edit on an existing skill. |
| `reframe` | [pstack](https://github.com/backnotprop/pstack) | Teach the expert words for what the operator is building, borrow words from neighboring fields that solved the same problem, then rewrite their description with them. |
| `research` | [matt](https://github.com/mattpocock/skills) | Investigate a question against high-trust primary sources and capture the findings as a Markdown file in the repo. |
| `retro` | [matt](https://github.com/mattpocock/skills) (edited) | Conduct a retrospective on a coding session. |
| `setup-matt-pocock-skills` | [matt](https://github.com/mattpocock/skills) | Configure this repo for the engineering skills: set up its issue tracker, triage label vocabulary, and domain doc layout. |
| `setup-pstack` | [pstack](https://github.com/backnotprop/pstack) | Configure which models pstack uses per role and at what reasoning budget. |
| `sharpen` | [pstack](https://github.com/backnotprop/pstack) | Make a task deeper, not bigger, then rewrite the prompt. |
| `show-me-your-work` | [pstack](https://github.com/backnotprop/pstack) | Keep a reviewable decision trail for long-running or unattended work: a TSV log with one row per decision (what, why, evidence, result). |
| `simplified-technical-english` | output style | Switch to the Simplified Technical English reply style: Writes in ASD-STE100 Simplified Technical English. |
| `statechart` | [pstack](https://github.com/backnotprop/pstack) | Check a TLA+ model with TLC or a Lean 4 proof and draw it as Mermaid. |
| `swarm` | [pstack](https://github.com/backnotprop/pstack) | Fan out N parallel workers, drain them, and return one report. |
| `tdd` | [matt](https://github.com/mattpocock/skills) (edited) | Test-driven development. |
| `teach` | [matt](https://github.com/mattpocock/skills) | Teach the user a new skill or concept, within this workspace. |
| `technical-writing` | [pstack](https://github.com/backnotprop/pstack) | Layered technical-writing standard: Diátaxis structure, Google developer style sentences, STE instruction rules, Global English syntax. |
| `to-questionnaire` | [matt](https://github.com/mattpocock/skills) | Turn a decision you can't fully answer into a questionnaire for someone else to fill in. |
| `to-spec` | [matt](https://github.com/mattpocock/skills) | Turn the current conversation into a spec and publish it to the project issue tracker: no interview, just synthesis of what you've already discussed. |
| `to-tickets` | [matt](https://github.com/mattpocock/skills) (edited) | Break a plan, spec, or the current conversation into a set of tracer-bullet tickets, each declaring its blocking edges, published to the configured tracker (edges as text in one file per ticket locally, or native blocking links on a real tracker). |
| `triage` | [matt](https://github.com/mattpocock/skills) (edited) | Move issues and external PRs through a state machine of triage roles, categorise, verify, grill if needed, and write agent-ready briefs. |
| `typescript-best-practices` | [pstack](https://github.com/backnotprop/pstack) | TypeScript best practices. |
| `unslop` | [pstack](https://github.com/backnotprop/pstack) | Cut AI tells from any writing. |
| `wait-what` | [matt](https://github.com/mattpocock/skills) | Stop. |
| `wayfinder` | [matt](https://github.com/mattpocock/skills) | Plan a huge chunk of work (more than one agent session can hold) as a shared map of decision tickets on your issue tracker, and resolve them one at a time until the way to the destination is clear. |
| `why` | [pstack](https://github.com/backnotprop/pstack) | Use for 'why does X work this way', 'why we picked Y', design rationale, regressions, postmortems, or data-backed thresholds. |
| `wizard` | [matt](https://github.com/mattpocock/skills) | Generate an interactive bash wizard that walks a human through steps only they can perform. |
| `writing-for-agents` | [matt](https://github.com/mattpocock/skills) | Writing documents for agents. |
<!-- skills:end -->

## How the repo works

| Path | What it is |
| --- | --- |
| `skills/` | Every skill that gets installed. Edit skills here. |
| `output-styles/` | The Claude Code output styles. Edit styles here. |
| `style-skills/<slug>/` | Each output style as a skill, for harnesses with no output styles. Generated. |
| `upstreams.json` | Each upstream's repo, pinned commit, skill folders and excludes. |
| `patches/<source>/<skill>.patch` | Our edits to upstream skills, generated from `skills/`. Read these to see what we changed. |
| `skills.lock.json` | Where each skill comes from: `matt`, `pstack` or `own`. Generated. |
| `agents/`, `LICENSES/` | Upstream agent files and licences, copied at the pin. |
| `rules/AGENTS-block.md` | The rules block the installer writes. |
| `scripts/sync.ts` | `check`, `repatch` and `update`. |

A folder in `skills/` that no upstream ships counts as your own skill.

### Add your own skill

Make `skills/<name>/SKILL.md` with `name: <name>` in its front matter, then run `scripts/sync.ts repatch` to record it in the lock file.

### Edit an upstream skill

Edit it in `skills/`, then run `scripts/sync.ts repatch`. That rewrites the skill's patch, which shows reviewers your change against upstream.

### Output styles

`output-styles/` holds the Claude Code output styles. To add one, drop a `<Name>.md` file in there with `name` and `description` in its front matter, then run `scripts/sync.ts repatch`.

`repatch` writes a matching skill to `style-skills/<slug>/`, where the slug is the filename in lower case. Codex and the other harnesses have no output styles, so they get the same body as a skill, with `disable-model-invocation: true` so only you trigger it. Don't edit `style-skills/` by hand. `check` fails when it no longer matches `output-styles/`, and `repatch` puts it back.

The installer links each style skill into `~/.agents/skills` only. Claude Code reads the output style itself, so a style skill there would show you each style twice. A style slug can't match a folder in `skills/`, because both would install to the same path.

`npx skills add` reads `skills/` only, so it installs no style skills. Use `install.sh` for those.

### Updating from upstream

Every Sunday, `.github/workflows/update.yml` runs `scripts/sync.ts update`. For each source, the update:

1. moves the pin to the head of the upstream branch
2. copies untouched skills across, and merges the upstream changes into the skills we've edited, three ways, file by file
3. writes a summary: the upstream commits that touch skills, new and removed skills, which edited skills it merged, and any conflicts

The workflow then opens a PR, or refreshes the open one, with that summary and the `check` output. A conflict or a failed check makes the PR a draft named "needs fixing". To fix it, check out the `upstream-update` branch, resolve the conflict markers in `skills/`, run `scripts/sync.ts repatch`, and push.

The workflow never merges on its own. Upstream text becomes instructions your agents follow, so read the diff first. New upstream skills install by default; add any you don't want to that source's `exclude`.

You can run the same thing locally: `scripts/sync.ts update`, or `scripts/sync.ts update --source matt --ref <sha>` to move one source to a specific commit.

`scripts/sync.ts check` runs on every push. It fails when:

- a skill in `skills/` doesn't equal its upstream at the pin plus its patch
- the lock file is stale
- `style-skills/` differs from what `output-styles/` generates
- the README skills table is stale
- a style has no front matter `name` or `description`, or its slug matches a folder in `skills/`
- a skill has no front matter `name` or `description`
- a file has conflict markers
- a skill other than pstack's uses a `pstack:` prefix
- `/flow` or the rules block names a command no skill provides

## Licences

Matt Pocock's skills and pstack are MIT. Their licence texts are in `LICENSES/`.

`flow`, the patches in `patches/matt/` and `rules/AGENTS-block.md` start from [pocoteto](https://github.com/moedesux/pocoteto-skills), which has no licence. They are credited here and in the opening list.

`skills.lock.json` labels `flow` as `own` only because no upstream in `upstreams.json` ships it.
