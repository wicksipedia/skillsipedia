#!/usr/bin/env python3
"""Keep skills/ in step with the upstream skill libraries, and style-skills/ with output-styles/.

skills/ holds every skill this repo installs, and you edit it in place.
A skill that comes from an upstream is that upstream's copy at the pin in
upstreams.json, plus our edits. patches/<source>/<skill>.patch records those
edits so a reviewer can see them. Any other folder in skills/ is our own skill.

output-styles/ holds the Claude Code output styles, and you edit those in place
too. Each one also becomes a skill in style-skills/, for the harnesses that have
no output styles. style-skills/ is generated; never edit it by hand.

  scripts/sync.py check                  confirm skills/ = upstream at the pins + patches,
                                         and style-skills/ = output-styles/
  scripts/sync.py repatch                rewrite patches/, skills.lock.json and
                                         style-skills/ from skills/ and output-styles/
  scripts/sync.py update [--source S] [--ref REF] [--summary FILE]
                                         move pins forward and merge upstream changes
                                         into skills/; exit 2 on a merge conflict

Only the standard library and git are needed.
"""
from __future__ import annotations

import argparse
import io
import json
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "upstreams.json"
LOCK = ROOT / "skills.lock.json"
SKILLS = ROOT / "skills"
STYLES = ROOT / "output-styles"
STYLE_SKILLS = ROOT / "style-skills"
AGENTS = ROOT / "agents"
PATCHES = ROOT / "patches"
LICENSES = ROOT / "LICENSES"
CACHE = ROOT / ".cache"

# A skill is a map of path (relative to the skill folder) to (executable, bytes).
Files = dict[str, tuple[bool, bytes]]


def git(*args: str, cwd: Path | None = None, check: bool = True, data: bytes | None = None) -> bytes:
    r = subprocess.run(["git", *args], cwd=cwd, input=data, capture_output=True)
    if check and r.returncode != 0:
        sys.exit(f"git {' '.join(args)} failed:\n{r.stderr.decode()}")
    return r.stdout


def load_config() -> dict:
    return json.loads(CONFIG.read_text())


def save_json(path: Path, data: dict) -> None:
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    tmp.replace(path)


def checkout(name: str, src: dict) -> Path:
    """A bare clone of the upstream in .cache/, fetched once per run."""
    path = CACHE / f"{name}.git"
    if not path.exists():
        CACHE.mkdir(exist_ok=True)
        git("clone", "-q", "--bare", "--filter=blob:none", src["repo"], str(path))
    git("fetch", "-q", "origin", f"+refs/heads/{src['branch']}:refs/heads/{src['branch']}", cwd=path)
    return path


def resolve(repo: Path, ref: str) -> str:
    return git("rev-parse", f"{ref}^{{commit}}", cwd=repo).decode().strip()


def read_tree(repo: Path, ref: str, paths: list[str]) -> dict[str, Files]:
    """Files under each path at ref, grouped by first folder below that path."""
    present = [p for p in paths if git("ls-tree", ref, p, cwd=repo).strip()]
    if not present:
        return {}
    tar = tarfile.open(fileobj=io.BytesIO(git("archive", "--format=tar", ref, *present, cwd=repo)))
    out: dict[str, Files] = {}
    for m in tar.getmembers():
        if not m.isfile():
            continue
        for p in present:
            prefix = p.rstrip("/") + "/"
            if m.name.startswith(prefix):
                rest = m.name[len(prefix):]
                break
        else:
            continue
        top, _, rel = rest.partition("/")
        if rel:  # skip loose files such as README.md beside the skill folders
            out.setdefault(top, {})[rel] = (bool(m.mode & 0o111), tar.extractfile(m).read())
    return out


def upstream_skills(repo: Path, ref: str, src: dict, keep_excluded: bool = False) -> dict[str, Files]:
    found = read_tree(repo, ref, src["skills"])
    skip = set() if keep_excluded else set(src.get("exclude", []))
    return {n: f for n, f in found.items() if "SKILL.md" in f and n not in skip}


def excluded_leftovers(config: dict, repos: dict, snaps: dict) -> list[str]:
    """Folders in skills/ that a source excludes and no other source ships."""
    shipped = {n for skills in snaps.values() for n in skills}
    out = []
    for name, src in config["sources"].items():
        if not src.get("ref"):
            continue
        upstream = upstream_skills(repos[name], src["ref"], src, keep_excluded=True)
        out += [n for n in src.get("exclude", []) if n in upstream and n not in shipped and (SKILLS / n).exists()]
    return sorted(out)


def upstream_agents(repo: Path, ref: str, src: dict) -> Files:
    if "agents" not in src:
        return {}
    tar_bytes = git("archive", "--format=tar", ref, src["agents"], cwd=repo, check=False)
    if not tar_bytes:
        return {}
    tar = tarfile.open(fileobj=io.BytesIO(tar_bytes))
    return {Path(m.name).name: (bool(m.mode & 0o111), tar.extractfile(m).read())
            for m in tar.getmembers() if m.isfile() and m.name.endswith(".md")}


def read_dir(path: Path) -> Files:
    if not path.is_dir():
        return {}
    return {str(p.relative_to(path)): (bool(p.stat().st_mode & 0o111), p.read_bytes())
            for p in sorted(path.rglob("*")) if p.is_file() and p.name != ".DS_Store"}


def write_dir(path: Path, files: Files) -> None:
    if path.exists():
        shutil.rmtree(path)
    for rel, (exe, data) in files.items():
        f = path / rel
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(data)
        f.chmod(0o755 if exe else 0o644)


FRONT_MATTER = re.compile(r"---\n(.*?)\n---\n", re.S)
STYLE_NOTE = "Generated by scripts/sync.py from output-styles/{file}. Do not edit."
STYLE_HEADER = ("Reply in this style for the rest of the session, until the user picks another"
                " style. It applies to chat replies only.")
STYLE_POLICY = "# {note}\npolicy:\n  allow_implicit_invocation: false\n"


def front_matter(text: str) -> tuple[dict[str, str], str]:
    """The top-level `key: value` pairs of a leading --- block, and the text below it."""
    m = FRONT_MATTER.match(text)
    if not m:
        return {}, text
    keys = {}
    for line in m.group(1).splitlines():
        key, sep, value = line.partition(":")
        if not sep or key != key.strip():  # an indented key belongs to the one above it
            continue
        value = value.strip()
        if len(value) > 1 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]  # a description that holds a colon arrives quoted
        keys[key] = value
    return keys, text[m.end():]


def style_skills(styles: Files, skill_names: set[str]) -> tuple[dict[str, Files], list[str]]:
    """The skill tree that output-styles/ should produce, and what stops a style.

    Pure: `styles` is read_dir(STYLES) and `skill_names` the folders in skills/.
    A style that errors is left out, so one problem reads as one message.
    """
    out: dict[str, Files] = {}
    errors: list[str] = []
    for rel in sorted(styles):
        if "/" in rel or not rel.endswith(".md"):
            continue
        keys, body = front_matter(styles[rel][1].decode())
        slug = rel[:-len(".md")].lower()
        name, about = keys.get("name"), keys.get("description")
        if not name or not about:
            errors.append(f"output-styles/{rel} front matter needs a name and a description")
            continue
        if slug in skill_names:
            errors.append(f"output-styles/{rel} makes style-skills/{slug}, which collides with "
                          f"skills/{slug}. Both install into ~/.agents/skills. Rename the style.")
            continue
        note = STYLE_NOTE.format(file=rel)
        trigger = (f"Switch to the {name} reply style: {about.rstrip('.')}. "
                   f"Use when the user asks for {name} or /{slug}.")
        # The comment sits below the front matter: a harness reads the front matter only at byte 0.
        skill = (f"---\nname: {slug}\n"
                 f"description: {json.dumps(' '.join(trigger.split()), ensure_ascii=False)}\n"
                 f"disable-model-invocation: true\n---\n\n"
                 f"<!-- {note} -->\n\n{STYLE_HEADER}\n\n" + body.lstrip("\n"))
        out[slug] = {
            "SKILL.md": (False, skill.encode()),
            "agents/openai.yaml": (False, STYLE_POLICY.format(note=note).encode()),
        }
    return out, errors


def skill_folders() -> set[str]:
    return {p.name for p in SKILLS.iterdir() if p.is_dir()}


def read_style_skills() -> dict[str, Files]:
    if not STYLE_SKILLS.is_dir():
        return {}
    return {d.name: read_dir(d) for d in sorted(STYLE_SKILLS.iterdir()) if d.is_dir()}


def write_style_skills(want: dict[str, Files]) -> None:
    for slug in sorted(set(read_style_skills()) - set(want)):
        print(f"remove style-skills/{slug}: output-styles no longer has that style")
        shutil.rmtree(STYLE_SKILLS / slug)
    for slug, files in want.items():
        write_dir(STYLE_SKILLS / slug, files)
    print(f"wrote {len(want)} style skills")


def make_patch(name: str, base: Files, target: Files) -> bytes:
    """A git patch that turns base into target, with paths under <name>/."""
    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)
        g = lambda *a: git("-c", "core.fileMode=true", *a, cwd=tmp)
        g("init", "-q")
        write_dir(tmp / name, base)
        g("add", "-A")
        g("-c", "user.name=sync", "-c", "user.email=sync@localhost", "commit", "-q", "--allow-empty", "-m", "base")
        write_dir(tmp / name, target)
        g("add", "-A")
        return g("diff", "--cached", "--binary", "--no-color", "--no-ext-diff")


def apply_patch(name: str, base: Files, patch: bytes) -> Files | None:
    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)
        git("init", "-q", cwd=tmp)
        write_dir(tmp / name, base)
        r = subprocess.run(["git", "apply", "--binary", "-"], cwd=tmp, input=patch, capture_output=True)
        if r.returncode != 0:
            return None
        return read_dir(tmp / name)


def merge3(old: Files, cur: Files, new: Files) -> tuple[Files, list[str]]:
    """Carry our edits (old to cur) onto the new upstream copy, file by file."""
    out: Files = {}
    conflicts: list[str] = []
    for rel in sorted(set(old) | set(cur) | set(new)):
        o, c, n = old.get(rel), cur.get(rel), new.get(rel)
        if c == o:
            pick = n
        elif n == o or c == n:
            pick = c
        elif o is None or c is None or n is None:
            pick = c
            conflicts.append(f"{rel} (deleted on one side, changed on the other)")
        else:
            with tempfile.TemporaryDirectory() as t:
                fo, fc, fn = (Path(t) / x for x in ("old", "cur", "new"))
                fo.write_bytes(o[1]); fc.write_bytes(c[1]); fn.write_bytes(n[1])
                r = subprocess.run(["git", "merge-file", "-p", "-L", "ours", "-L", "upstream-old",
                                    "-L", "upstream-new", str(fc), str(fo), str(fn)], capture_output=True)
                pick = (c[0], r.stdout)
                if r.returncode != 0:
                    conflicts.append(rel)
        if pick is not None:
            out[rel] = pick
    return out, conflicts


def own_names(lock: dict) -> set[str]:
    return {n for n, v in lock.get("skills", {}).items() if v["source"] == "own"}


def write_license(name: str, repo: Path, ref: str, src: dict) -> None:
    lic = git("show", f"{ref}:{src.get('license', 'LICENSE')}", cwd=repo, check=False)
    if lic:
        LICENSES.mkdir(exist_ok=True)
        (LICENSES / f"{name}.txt").write_bytes(lic)


def rebuild_lock(config: dict, snapshots: dict[str, dict[str, Files]], agent_snaps: dict[str, Files]) -> dict:
    """Name every folder in skills/ and file in agents/ with where it comes from."""
    lock: dict = {"skills": {}, "agents": {}}
    owners: dict[str, str] = {}
    for src_name, skills in snapshots.items():
        for n in skills:
            if n in owners:
                sys.exit(f"skill name collision: {n} comes from both {owners[n]} and {src_name}. "
                         f"Add it to one source's exclude list in upstreams.json.")
            owners[n] = src_name
    for d in sorted(p.name for p in SKILLS.iterdir() if p.is_dir()):
        lock["skills"][d] = {"source": owners.get(d, "own")}
    for src_name, agents in agent_snaps.items():
        for a in agents:
            lock["agents"][a] = {"source": src_name}
    if AGENTS.exists():
        for f in sorted(AGENTS.glob("*.md")):
            lock["agents"].setdefault(f.name, {"source": "own"})
    return lock


def snapshot_all(config: dict, refs: dict[str, str | None]) -> tuple[dict, dict, dict]:
    repos, skills, agents = {}, {}, {}
    for name, src in config["sources"].items():
        repos[name] = checkout(name, src)
        ref = refs[name]
        skills[name] = upstream_skills(repos[name], ref, src) if ref else {}
        agents[name] = upstream_agents(repos[name], ref, src) if ref else {}
    return repos, skills, agents


def cmd_repatch(args) -> int:
    config = load_config()
    styles, style_errors = style_skills(read_dir(STYLES), skill_folders())
    if style_errors:  # bail before writing, so a bad style never reaches style-skills/
        for e in style_errors:
            print(f"FAIL {e}")
        return 1
    repos, snaps, agent_snaps = snapshot_all(config, {n: s["ref"] for n, s in config["sources"].items()})
    for n in excluded_leftovers(config, repos, snaps):
        print(f"remove skills/{n}: its source excludes it")
        shutil.rmtree(SKILLS / n)
    if PATCHES.exists():
        shutil.rmtree(PATCHES)
    count = 0
    for src_name, skills in snaps.items():
        for n, base in skills.items():
            cur = read_dir(SKILLS / n)
            if cur and cur != base:
                p = PATCHES / src_name / f"{n}.patch"
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_bytes(make_patch(n, base, cur))
                count += 1
    save_json(LOCK, rebuild_lock(config, snaps, agent_snaps))
    print(f"wrote {count} patches and {LOCK.name}")
    write_style_skills(styles)
    return 0


def cmd_check(args) -> int:
    config = load_config()
    repos, snaps, agent_snaps = snapshot_all(config, {n: s["ref"] for n, s in config["sources"].items()})
    errors: list[str] = []
    lock = json.loads(LOCK.read_text()) if LOCK.exists() else {"skills": {}, "agents": {}}
    if lock != rebuild_lock(config, snaps, agent_snaps):
        errors.append("skills.lock.json is stale: run scripts/sync.py repatch")
    for src_name, skills in snaps.items():
        for n, base in skills.items():
            cur = read_dir(SKILLS / n)
            if not cur:
                errors.append(f"{n}: upstream {src_name} has it but skills/{n} is missing")
                continue
            p = PATCHES / src_name / f"{n}.patch"
            want = apply_patch(n, base, p.read_bytes()) if p.exists() else base
            if want is None:
                errors.append(f"{n}: {p.relative_to(ROOT)} does not apply to {src_name} at its pin")
            elif want != cur:
                errors.append(f"{n}: skills/{n} differs from {src_name} + patch: run scripts/sync.py repatch")
        for a, data in agent_snaps[src_name].items():
            if read_dir(AGENTS).get(a) != data:
                errors.append(f"agents/{a} differs from {src_name}")
    for p in PATCHES.glob("*/*.patch") if PATCHES.exists() else []:
        if p.stem not in snaps.get(p.parent.name, {}):
            errors.append(f"{p.relative_to(ROOT)} patches a skill its source no longer has")
    errors += [f"skills/{n} is excluded upstream but still here: run scripts/sync.py repatch"
               for n in excluded_leftovers(config, repos, snaps)]
    styles, style_errors = style_skills(read_dir(STYLES), skill_folders())
    errors += style_errors
    if read_style_skills() != styles:
        errors.append("style-skills/ differs from output-styles/: run scripts/sync.py repatch")
    errors += lint(config, lock)
    for e in errors:
        print(f"FAIL {e}")
    print("ok" if not errors else f"{len(errors)} problems")
    return 1 if errors else 0


MARKER = re.compile(rb"^(<<<<<<<|>>>>>>>) ", re.M)
COMMAND = re.compile(r"`/([a-z0-9][a-z0-9-]*)[`\s]")


def lint(config: dict, lock: dict) -> list[str]:
    errors = []
    names = {p.name for p in SKILLS.iterdir() if p.is_dir()}
    known = names | set(config.get("lint", {}).get("builtin_commands", []))
    for d in sorted(SKILLS.iterdir()):
        if not d.is_dir():
            continue
        skill_md = d / "SKILL.md"
        if not skill_md.exists():
            errors.append(f"skills/{d.name} has no SKILL.md")
            continue
        text = skill_md.read_text()
        m = re.match(r"---\n(.*?)\n---\n", text, re.S)
        if not m or not re.search(rf"^name:\s*['\"]?{re.escape(d.name)}['\"]?\s*$", m.group(1), re.M):
            errors.append(f"skills/{d.name}/SKILL.md front matter has no name: {d.name}")
        if not m or not re.search(r"^description:", m.group(1), re.M):
            errors.append(f"skills/{d.name}/SKILL.md front matter has no description")
        for f in d.rglob("*"):
            if f.is_file() and MARKER.search(f.read_bytes()):
                errors.append(f"{f.relative_to(ROOT)} has merge conflict markers")
        source = lock.get("skills", {}).get(d.name, {}).get("source")
        if source not in config.get("lint", {}).get("prefix_allowed", []):
            for f in d.rglob("*.md"):
                if "pstack:" in f.read_text():
                    errors.append(f"{f.relative_to(ROOT)} uses a pstack: prefix; installs here have none")
    for rel in config.get("lint", {}).get("command_refs", []):
        for cmd in sorted(set(COMMAND.findall((ROOT / rel).read_text()))):
            if cmd not in known:
                errors.append(f"{rel} names /{cmd}, which no skill provides")
    return errors


def cmd_update(args) -> int:
    config = load_config()
    old_refs = {n: s["ref"] for n, s in config["sources"].items()}
    repos, old_snaps, old_agents = snapshot_all(config, old_refs)
    lock = json.loads(LOCK.read_text()) if LOCK.exists() else {"skills": {}}
    mine = own_names(lock)
    summary = ["# Upstream skill update", ""]
    conflicts: dict[str, list[str]] = {}
    changed = False
    for name, src in config["sources"].items():
        if args.source and name != args.source:
            continue
        repo = repos[name]
        new_ref = resolve(repo, args.ref or src["branch"])
        if new_ref == old_refs[name] and not args.force:
            summary += [f"## {name}", "", f"Already at `{new_ref[:7]}`.", ""]
            continue
        new = upstream_skills(repo, new_ref, src)
        old = old_snaps[name]
        if new == old and upstream_agents(repo, new_ref, src) == old_agents[name] and not args.force:
            summary += [f"## {name}", "", f"No skill or agent changes up to `{new_ref[:7]}`; pin left alone.", ""]
            continue
        if clash := sorted(mine & set(new)):
            sys.exit(f"{name} now ships {', '.join(clash)}, which is one of our own skills. "
                     f"Rename ours or add it to {name}'s exclude list.")
        added, removed, merged = sorted(set(new) - set(old)), sorted(set(old) - set(new)), []
        for n in sorted(set(old) | set(new)):
            cur = read_dir(SKILLS / n)
            if n not in new:
                if cur and cur != old.get(n):
                    conflicts.setdefault(n, []).append("removed upstream, but we had edited it: kept ours")
                    continue
                shutil.rmtree(SKILLS / n, ignore_errors=True)
                continue
            base = old.get(n, {})
            if not cur or cur == base:
                write_dir(SKILLS / n, new[n])
                continue
            result, bad = merge3(base, cur, new[n])
            write_dir(SKILLS / n, result)
            if base != new[n]:
                merged.append(n)
            if bad:
                conflicts.setdefault(n, []).extend(bad)
        agents = upstream_agents(repo, new_ref, src)
        for a in old_agents[name]:
            if a not in agents:
                (AGENTS / a).unlink(missing_ok=True)
        for a, (exe, data) in agents.items():
            AGENTS.mkdir(exist_ok=True)
            (AGENTS / a).write_bytes(data)
        write_license(name, repo, new_ref, src)
        log = git("log", "--no-merges", "--format=- %h %s", f"{old_refs[name]}..{new_ref}", "--",
                  *src["skills"], *( [src["agents"]] if "agents" in src else []), cwd=repo).decode() \
            if old_refs[name] else "(first import)\n"
        summary += [f"## {name}: `{(old_refs[name] or 'none')[:7]}` → `{new_ref[:7]}`", "",
                    f"Compare: {src['repo']}/compare/{old_refs[name]}...{new_ref}" if old_refs[name] else "", "",
                    "Upstream commits that touch the skills:", "", log.strip() or "(none)", ""]
        if added:
            summary += ["New skills, installed by default. Add any you don't want to `exclude`:", "",
                        *[f"- `{n}`" for n in added], ""]
        if removed:
            summary += ["Removed upstream:", "", *[f"- `{n}`" for n in removed], ""]
        if merged:
            summary += ["Skills where upstream changes were merged with our edits:", "",
                        *[f"- `{n}`" for n in merged], ""]
        src["ref"] = new_ref
        changed = True
    if changed:
        save_json(CONFIG, config)
        cmd_repatch(args)
    if conflicts:
        summary += ["## Conflicts", "", "Fix the marked files in `skills/`, then run `scripts/sync.py repatch`.", ""]
        for n, items in conflicts.items():
            summary += [f"- `{n}`: " + "; ".join(items)]
    text = "\n".join(summary) + "\n"
    if args.summary:
        Path(args.summary).write_text(text)
    print(text)
    return 2 if conflicts else 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("check")
    sub.add_parser("repatch")
    up = sub.add_parser("update")
    up.add_argument("--source")
    up.add_argument("--ref", help="commit or branch to move to (default: the source's branch head)")
    up.add_argument("--summary", help="also write the markdown summary here")
    up.add_argument("--force", action="store_true", help="re-merge even when the pin hasn't moved")
    args = ap.parse_args()
    SKILLS.mkdir(exist_ok=True)
    return {"check": cmd_check, "repatch": cmd_repatch, "update": cmd_update}[args.cmd](args)


if __name__ == "__main__":
    sys.exit(main())
