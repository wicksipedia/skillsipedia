# skillsipedia

One set of agent skills for Claude Code, Codex and any harness that reads `~/.agents/skills`. It combines:

- [Matt Pocock's skills](https://github.com/mattpocock/skills) (engineering and productivity) for alignment: grilling, glossary, spec, tickets.
- [pstack](https://github.com/backnotprop/pstack) (Lauren Tan's poteto skills, official mirror) for execution: `/poteto-mode` and its playbooks.
- [pocoteto](https://github.com/moedesux/pocoteto-skills), which first blended the two: the `/flow` router, the edits in `patches/matt/`, and the rules block all start from its work.
- Your own skills: any folder in `skills/` that no upstream ships.

`rules/AGENTS-block.md` holds the rules that make the packs work together.

## Install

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

You can rerun it any time; a second run changes nothing. `--dry-run` shows the plan, `--copy` copies instead of linking, `--no-rules` leaves your instruction files alone, and `--uninstall` removes everything it added. Uninstalling doesn't restore the backups, so move those back by hand.

To update, run `git pull`. Links pick up the new files straight away. Rerun `install.sh` when skills are added or removed.

Then run these once in each repo: `/setup-matt-pocock-skills`, `/setup-pstack`, `/create-verification-skill`. Run `/flow` to start work.

To install the skills alone, without the rules block or agents, use `npx skills add wicksipedia/skillsipedia`. (Tested with `--list` against a local checkout, where it finds all 86 skills.)

### Which skill wins

pstack ships its own `tdd` and `teach`. This repo leaves them out (`exclude` in `upstreams.json`), so `/tdd` and `/teach` are Matt's. Commands carry no `pstack:` prefix, because the skills install as plain folders, not as a Claude Code plugin.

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
| `scripts/sync.py` | `check`, `repatch` and `update`. |

A folder in `skills/` that no upstream ships counts as your own skill.

### Add your own skill

Make `skills/<name>/SKILL.md` with `name: <name>` in its front matter, then run `scripts/sync.py repatch` to record it in the lock file.

### Edit an upstream skill

Edit it in `skills/`, then run `scripts/sync.py repatch`. That rewrites the skill's patch, which shows reviewers your change against upstream.

### Output styles

`output-styles/` holds the Claude Code output styles. To add one, drop a `<Name>.md` file in there with `name` and `description` in its front matter, then run `scripts/sync.py repatch`.

`repatch` writes a matching skill to `style-skills/<slug>/`, where the slug is the filename in lower case. Codex and the other harnesses have no output styles, so they get the same body as a skill, with `disable-model-invocation: true` so only you trigger it. Don't edit `style-skills/` by hand. `check` fails when it no longer matches `output-styles/`, and `repatch` puts it back.

The installer links each style skill into `~/.agents/skills` only. Claude Code reads the output style itself, so a style skill there would show you each style twice. A style slug can't match a folder in `skills/`, because both would install to the same path.

`npx skills add` reads `skills/` only, so it installs no style skills. Use `install.sh` for those.

### Updating from upstream

Every Sunday, `.github/workflows/update.yml` runs `scripts/sync.py update`. For each source, the update:

1. moves the pin to the head of the upstream branch
2. copies untouched skills across, and merges the upstream changes into the skills we've edited, three ways, file by file
3. writes a summary: the upstream commits that touch skills, new and removed skills, which edited skills it merged, and any conflicts

The workflow then opens a PR, or refreshes the open one, with that summary and the `check` output. A conflict or a failed check makes the PR a draft named "needs fixing". To fix it, check out the `upstream-update` branch, resolve the conflict markers in `skills/`, run `scripts/sync.py repatch`, and push.

The workflow never merges on its own. Upstream text becomes instructions your agents follow, so read the diff first. New upstream skills install by default; add any you don't want to that source's `exclude`.

You can run the same thing locally: `scripts/sync.py update`, or `scripts/sync.py update --source matt --ref <sha>` to move one source to a specific commit.

`scripts/sync.py check` runs on every push. It fails when:

- a skill in `skills/` doesn't equal its upstream at the pin plus its patch
- the lock file is stale
- `style-skills/` differs from what `output-styles/` generates
- a style has no front matter `name` or `description`, or its slug matches a folder in `skills/`
- a skill has no front matter `name` or `description`
- a file has conflict markers
- a skill other than pstack's uses a `pstack:` prefix
- `/flow` or the rules block names a command no skill provides


## Licences

Matt Pocock's skills and pstack are MIT. Their licence texts are in `LICENSES/`.

pocoteto has no licence yet. `flow`, the patches in `patches/matt/` and `rules/AGENTS-block.md` come from it, so keep this repo private until pocoteto adds a licence or those parts are rewritten.

`skills.lock.json` labels `flow` as `own` only because no upstream in `upstreams.json` ships it.
