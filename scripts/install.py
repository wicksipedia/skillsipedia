#!/usr/bin/env python3
"""Install this repo's skills, output styles, agents and rules block for every agent harness.

  ./install.sh               link skills into ~/.agents/skills and ~/.claude/skills,
                             output styles into ~/.claude/output-styles and their
                             generated skills into ~/.agents/skills, agents into
                             ~/.claude/agents, and write the rules block
  ./install.sh --copy        copy instead of link (a `git pull` then needs a reinstall)
  ./install.sh --no-rules    leave CLAUDE.md and AGENTS.md alone
  ./install.sh --dry-run     print what would change
  ./install.sh --uninstall   remove what the last install added
  ./install.sh --home DIR    install into DIR instead of $HOME (for testing)

Safe to rerun. Anything it would replace that it didn't install goes to
~/.agents/.skillsipedia-backup/<time>/. A manifest at ~/.agents/.skillsipedia.json
records what it installed, so a rerun removes skills this repo no longer ships.

A directory it installs into can itself be a link to another checkout, as
~/.claude/output-styles often is. The installer backs up that link and makes a
real directory, because a link written inside it would land in the other checkout.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NAME = "skillsipedia"
START, END = f"<!-- {NAME}:start -->", f"<!-- {NAME}:end -->"


class Installer:
    def __init__(self, home: Path, copy: bool, dry: bool):
        self.home, self.copy, self.dry = home, copy, dry
        self.manifest_path = home / ".agents" / f".{NAME}.json"
        self.backup = home / ".agents" / f".{NAME}-backup" / time.strftime("%Y%m%d-%H%M%S")
        self.old = json.loads(self.manifest_path.read_text()) if self.manifest_path.exists() else {}
        self.owned = set(self.old.get("paths", []))
        self.installed: list[str] = []
        self.log: list[str] = []
        self.remade: set[Path] = set()
        self.backed_up = False

    def act(self, msg: str, fn=None) -> None:
        self.log.append(msg)
        if fn and not self.dry:
            fn()

    def is_ours(self, dest: Path) -> bool:
        if dest.is_symlink():
            return Path(os.readlink(dest)).resolve().is_relative_to(ROOT)
        return str(dest) in self.owned

    def remove(self, dest: Path) -> None:
        if dest.is_symlink() or dest.is_file():
            dest.unlink()
        elif dest.exists():
            shutil.rmtree(dest)

    def real_dir(self, d: Path) -> bool:
        """Make d a directory this installer owns. True when d now starts empty.

        A link here points at somebody else's checkout, so anything written
        inside d would land there. Move the link aside and make a real
        directory. Each directory is handled once, a dry run included.
        """
        if d in self.remade:
            return True
        if not d.is_symlink():
            return False
        self.remade.add(d)
        if self.is_ours(d):
            msg = f"unlink {d}, which points into this repo"
            def aside():
                d.unlink()
        else:
            where = self.backup / d.parent.relative_to(self.home) / d.name
            self.backed_up = True
            msg = f"back up the link {d} -> {where}"
            def aside():
                where.parent.mkdir(parents=True, exist_ok=True)
                shutil.move(str(d), str(where))  # the link, not the files it points at
        def swap():
            aside()
            d.mkdir(parents=True)
        self.act(f"{msg}, then make it a real directory", swap)
        return True

    def place(self, src: Path, dest: Path) -> None:
        self.installed.append(str(dest))
        if not self.real_dir(dest.parent):  # a remade parent holds nothing to replace
            if dest.is_symlink() and Path(os.readlink(dest)) == src:
                return
            if dest.exists() or dest.is_symlink():
                if self.is_ours(dest):
                    self.act(f"replace {dest}", lambda: self.remove(dest))
                else:
                    where = self.backup / dest.parent.relative_to(self.home) / dest.name
                    self.backed_up = True
                    def move():
                        where.parent.mkdir(parents=True, exist_ok=True)
                        shutil.move(str(dest), str(where))
                    self.act(f"back up {dest} -> {where}", move)
        def put():
            dest.parent.mkdir(parents=True, exist_ok=True)
            if self.copy:
                (shutil.copytree if src.is_dir() else shutil.copy2)(src, dest)
            else:
                dest.symlink_to(src)
        self.act(f"{'copy' if self.copy else 'link'} {dest}", put)

    def prune(self) -> None:
        keep = set(self.installed)
        for p in sorted(self.owned - keep):
            dest = Path(p)
            if dest.parent.is_symlink():
                self.log.append(f"skip {dest}: {dest.parent} is a link to another checkout now")
                continue
            if dest.exists() or dest.is_symlink():
                if self.is_ours(dest):
                    self.act(f"remove {dest} (no longer shipped)", lambda d=dest: self.remove(d))

    def drop_lock_entries(self, names: set[str]) -> None:
        """Stop `npx skills update` from overwriting skills this repo now owns."""
        lock = self.home / ".agents" / ".skill-lock.json"
        if not lock.exists():
            return
        data = json.loads(lock.read_text())
        table = data.get("skills", data)
        hit = sorted(n for n in names if n in table)
        if not hit:
            return
        self.backed_up = True
        def write():
            self.backup.mkdir(parents=True, exist_ok=True)
            shutil.copy2(lock, self.backup / ".skill-lock.json")
            for n in hit:
                del table[n]
            lock.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
        self.act(f"drop {len(hit)} entries from {lock} ({', '.join(hit)})", write)

    def rules(self, files: list[Path], uninstall: bool = False) -> list[str]:
        block = f"{START}\n{(ROOT / 'rules' / 'AGENTS-block.md').read_text().strip()}\n{END}\n"
        done: dict[Path, Path] = {}
        for f in files:
            real = f.resolve()
            if real in done:
                self.log.append(f"skip {f}: links to {real}, already written via {done[real]}")
                continue
            done[real] = f
            text = real.read_text() if real.exists() else ""
            if START in text and END in text:
                head, rest = text.split(START, 1)
                tail = rest.split(END, 1)[1].lstrip("\n")
                new = head + ("" if uninstall else block) + tail
            elif uninstall:
                continue
            else:
                new = text + ("\n" if text and not text.endswith("\n") else "") + ("\n" if text else "") + block
            if new == text:
                continue
            via = f" (through the link {f})" if real != f else ""
            def write(real=real, new=new):
                real.parent.mkdir(parents=True, exist_ok=True)
                tmp = real.with_name(real.name + f".{NAME}.tmp")
                tmp.write_text(new)
                tmp.replace(real)
            self.act(f"{'remove rules block from' if uninstall else 'write rules block to'} {real}{via}", write)
        return [str(p) for p in done]

    def save(self, rules: list[str]) -> None:
        data = {"repo": str(ROOT), "copy": self.copy, "paths": sorted(self.installed), "rules": rules}
        def write():
            self.manifest_path.parent.mkdir(parents=True, exist_ok=True)
            self.manifest_path.write_text(json.dumps(data, indent=2) + "\n")
        if data != self.old:
            self.act(f"write {self.manifest_path}", write)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--home", type=Path, default=Path.home())
    ap.add_argument("--copy", action="store_true")
    ap.add_argument("--no-rules", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--uninstall", action="store_true")
    a = ap.parse_args()
    home = a.home.expanduser().resolve()
    inst = Installer(home, a.copy, a.dry_run)
    rule_files = [home / ".claude" / "CLAUDE.md", home / ".codex" / "AGENTS.md"]

    if a.uninstall:
        inst.prune()  # nothing is in `installed`, so every owned path goes
        inst.rules([Path(p) for p in inst.old.get("rules", [])] or rule_files, uninstall=True)
        inst.act(f"remove {inst.manifest_path}", lambda: inst.manifest_path.unlink(missing_ok=True))
    else:
        skills = sorted(p for p in (ROOT / "skills").iterdir() if (p / "SKILL.md").exists())
        styles = sorted((ROOT / "output-styles").glob("*.md"))
        style_skills = sorted(p.parent for p in (ROOT / "style-skills").glob("*/SKILL.md"))
        for target in (home / ".agents" / "skills", home / ".claude" / "skills"):
            for s in skills:
                inst.place(s, target / s.name)
        for f in styles:
            inst.place(f, home / ".claude" / "output-styles" / f.name)
        # Claude Code reads the style itself, so the generated skill goes to the others only.
        for s in style_skills:
            inst.place(s, home / ".agents" / "skills" / s.name)
        for agent in sorted((ROOT / "agents").glob("*.md")):
            inst.place(agent, home / ".claude" / "agents" / agent.name)
        inst.prune()
        inst.drop_lock_entries({s.name for s in skills} | {s.name for s in style_skills})
        rules = [] if a.no_rules else inst.rules(rule_files)
        inst.save(rules or inst.old.get("rules", []))

    changes = [l for l in inst.log if not l.startswith("skip")]
    for line in inst.log:
        print(("would " if a.dry_run else "") + line)
    print(f"{'Dry run: ' if a.dry_run else ''}{len(changes)} changes."
          + ("" if a.uninstall or a.dry_run else
             " Restart open agent sessions. In each repo: /setup-matt-pocock-skills, /setup-pstack, /create-verification-skill."))
    if inst.backed_up and not a.dry_run:
        print(f"Replaced files are in {inst.backup}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
