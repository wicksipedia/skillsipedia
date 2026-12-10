## Routing to poteto-mode

For a task that touches more than one file, changes a signature other files
call, involves a design choice, or is a bug or performance problem with an
unknown cause: read `~/.agents/skills/poteto-mode/SKILL.md` and follow it.
Work directly on smaller tasks: a contained one-file change, a question, or a
one-line edit.

## Matt Pocock's skills + pstack

Matt's skills own alignment (grilling, `GLOSSARY.md`, spec, tickets). pstack owns execution (`/poteto-mode`). The seam is the ticket's **Proof** line: work isn't done until it's been observed on that surface. Run `/flow` for the next command.

**Which skill wins.**
- Cross-pack "which command now?": `/flow`, not `ask-matt` or `poteto-help`.
- Rules the agent keeps breaking go in `CODING_STANDARDS.md` (create it if it doesn't exist), which `code-review` enforces. When `/correct` adds a rule table, put it there and leave a one-line pointer here.

**Inside `poteto-mode`, on any playbook:**
1. If a ticket, spec, or `GLOSSARY.md` exists for the work, read it before the playbook's first step, with the ADRs in the area. Glossary terms name every type and function you introduce. If a term is missing or ambiguous, use the closest one and list the gap in your reply for the next `/grill-with-docs`. Don't invent vocabulary.
   `/sharpen` and `/in-your-own-words` may run on a ticket or spec, but they don't change what it asks for: sharpen can tighten how the work is done, never drop or loosen an acceptance criterion or the Proof. A scope change goes through the spec.
2. Building from a ticket follows `~/.agents/skills/to-tickets/WORKING-A-TICKET.md`. Read it before building: run the Proof first as a gate (all green means verify-only, never auto-close), build only your own criteria, new behaviour goes through the spec, stop on a contradiction, re-run every earlier Proof at close, don't build tickets with the same `Touches:` seam in parallel (Autopilot-full runs owners in parallel off trunk and only sorts out collisions at merge, so tickets that share a seam or have a blocking edge either go through Autopilot-stack, where a dependent ticket branches from its parent, or wait for the earlier one to merge), give every bug a reviewer finds a test that fails without its fix, and add a new user-facing feature to the `verify` skill's feature map in the same PR.
   When you start a helper agent for ticket work, its kickoff names the ticket, its Proof, and the steps above that the helper owns (plus `interrogate` per rule 4 if it opens the PR). pstack's `worker.md` tells every helper that its kickoff is the whole bar, so a step left out of the kickoff doesn't happen.
3. Verify step: the ticket's Proof line is the surface and the result to observe. Wrong surface or inconclusive is not a pass. A formal verification skill (made by `/create-formal-verification-skill`) checks a model of the design, so its pass can be an extra criterion but never stands in for the Proof.
4. Review step: when a ticket or spec exists, run `code-review` and read its Spec axis (built what was asked, no more), then `interrogate` whenever the diff is nontrivial or the design is contested. Same close-out as Matt's `implement`.
   - When to interrogate: once per ticket when tickets ship as separate PRs; once over the whole branch when they ship together.
   - Who runs it: whoever opens the PR. pstack's own PR step no longer runs `interrogate`, so a helper or Autopilot owner that opens a PR for nontrivial ticket work runs it first.
   - Before `interrogate`, when the change adds an option, extra, plugin or flag to something that has others, probe it switched on together with each of the others, not only alone.
   - A limit the operator sets on review (one reviewer, one model, no `interrogate` panel) holds for every review in the run, including the ship and after-merge steps. Don't add reviewers or extra checks they ruled out.
   - No helper agents available (no way to start a subagent or another model): do one labelled self-review pass, record `BLOCKED: independent review` in the report and the PR, and don't call the branch merge-ready.
5. Opening a PR: end Why with `Closes #<n>`; open Blast Radius with the door call (**one-way** = hard to roll back, **two-way** = a revert undoes it); Verification's first bullet runs the Proof, shown before and after. `diagnosing-bugs` and `pr` step aside inside poteto-mode.
6. Prototype playbook: follow Matt's `prototype` skill (`UI.md` or `LOGIC.md`) for the artifact's shape, and keep losing variants on a `prototype/<name>` branch linked from the ticket.
7. Unattended ticketed builds use the Feature playbook, not figure-it-out.
8. Process files stay off the feature branch. Tickets in `.scratch/`, grilling notes, alignment docs and the retro don't go in the feature commits or the PR diff. If the notes must be kept, commit them on a separate branch.
9. After merging (Babysit or "ship the stack"), if the merged work added or changed a user-facing feature and the project has a `verify` skill, run `/maintain-verification-skill` before you report done. If the merged work touched code a formal verification skill covers, also run `/maintain-formal-verification-skill`.
10. Claude Code refuses writes under `.claude/` in unattended (`claude -p`) runs, even with an allow rule, so project skills (the `verify` skill, a formal verification skill named for its area) can't be created or updated there. When such a write is refused, save the change as a patch at `.scratch/verify-pending/<date>-<topic>.patch` (created skills: copy the folder to `.scratch/verify-pending/<name>/`), put the apply command first in your report, and mark that gate `PENDING: apply skill patch`, not done.

**Never-block applies to builds, not interviews.** When the user runs `/grill-me`, `/grill-with-docs`, `/wayfinder`, `/triage`, `/to-questionnaire` or `/improve-codebase-architecture`, asking questions is the job. In an unattended run that interviews itself, answer each question from evidence and record it as `ASSUMED (evidence: …)`. `/wayfinder` is the exception, and its own rule wins: never answer the human's side of a grilling or prototype ticket. Unattended, work only its research tickets and AFK task tickets, and leave the rest open for the human. The exception is a question about code mechanism (which stage or hook to use, which algorithm or data structure, how a pattern is matched): don't settle it from the interview. Record it as `OPEN for architect (options: …)` and leave it to the build's design step (`architect` or arena in the Feature playbook), which decides it against the code. The spec states the behaviour, not the mechanism.
