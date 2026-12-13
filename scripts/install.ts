#!/usr/bin/env bun
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";

const DOC = `Install this repo's skills, output styles, agents and rules block for every agent harness.

  ./install.sh               link skills into ~/.agents/skills and ~/.claude/skills,
                             output styles into ~/.claude/output-styles and their
                             generated skills into ~/.agents/skills, agents into
                             ~/.claude/agents, and write the rules block
  ./install.sh --copy        copy instead of link (a \`git pull\` then needs a reinstall)
  ./install.sh --no-rules    leave CLAUDE.md and AGENTS.md alone
  ./install.sh --dry-run     print what would change
  ./install.sh --uninstall   remove what the last install added
  ./install.sh --home DIR    install into DIR instead of $HOME (for testing)

Safe to rerun. Anything it would replace that it didn't install goes to
~/.agents/.skillsipedia-backup/<time>/. A manifest at ~/.agents/.skillsipedia.json
records what it installed, so a rerun removes skills this repo no longer ships.

A directory it installs into can itself be a link to another checkout, as
~/.claude/output-styles often is. The installer backs up that link and makes a
real directory, because a link written inside it would land in the other checkout.`;

const ROOT = dirname(dirname(realpathSync(import.meta.path)));
const NAME = "skillsipedia";
const START = `<!-- ${NAME}:start -->`;
const END = `<!-- ${NAME}:end -->`;

type Manifest = { repo?: string; copy?: boolean; paths?: string[]; rules?: string[] };

function isLink(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;
}

function isFileOrLink(path: string): boolean {
  const st = lstatSync(path, { throwIfNoEntry: false });
  return st !== undefined && (st.isSymbolicLink() || st.isFile());
}

/** The path with its symlinks resolved, as far as the path exists. */
function realPath(path: string): string {
  const tail: string[] = [];
  let head = resolve(path);
  for (;;) {
    try {
      return join(realpathSync(head), ...tail);
    } catch {
      const parent = dirname(head);
      if (parent === head) return join(head, ...tail);
      tail.unshift(basename(head));
      head = parent;
    }
  }
}

function isUnder(path: string, dir: string): boolean {
  return path === dir || path.startsWith(dir + "/");
}

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

// Keep the manifest ASCII-only, to match the manifests already on disk.
function asciiJson(data: unknown): string {
  return JSON.stringify(data, null, 2).replace(
    /[^\0-\x7f]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

/** Move a file, a directory or a link. */
function move(from: string, to: string): void {
  try {
    renameSync(from, to);
  } catch {
    // A rename cannot cross filesystems, so copy instead.
    cpSync(from, to, { recursive: true, preserveTimestamps: true });
    rmSync(from, { recursive: true, force: true });
  }
}

function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => k in b && sameJson((a as never)[k], (b as never)[k]));
}

class Installer {
  manifestPath: string;
  backup: string;
  old: Manifest;
  owned: Set<string>;
  installed: string[] = [];
  log: string[] = [];
  remade = new Set<string>();
  backedUp = false;

  constructor(readonly home: string, readonly copy: boolean, readonly dry: boolean) {
    this.manifestPath = join(home, ".agents", `.${NAME}.json`);
    this.backup = join(home, ".agents", `.${NAME}-backup`, stamp());
    this.old = existsSync(this.manifestPath) ? JSON.parse(readFileSync(this.manifestPath, "utf8")) : {};
    this.owned = new Set(this.old.paths ?? []);
  }

  act(message: string, fn?: () => void): void {
    this.log.push(message);
    if (fn && !this.dry) fn();
  }

  isOurs(dest: string): boolean {
    if (isLink(dest)) return isUnder(realPath(readlinkSync(dest)), ROOT);
    return this.owned.has(dest);
  }

  remove(dest: string): void {
    if (isFileOrLink(dest)) unlinkSync(dest);
    else if (existsSync(dest)) rmSync(dest, { recursive: true, force: true });
  }

  /**
   * Make d a directory this installer owns. True when d now starts empty.
   *
   * A link here points at somebody else's checkout, so anything written
   * inside d would land there. Move the link aside and make a real
   * directory. Each directory is handled once, a dry run included.
   */
  realDir(d: string): boolean {
    if (this.remade.has(d)) return true;
    if (!isLink(d)) return false;
    this.remade.add(d);
    let message: string;
    let aside: () => void;
    if (this.isOurs(d)) {
      message = `unlink ${d}, which points into this repo`;
      aside = () => unlinkSync(d);
    } else {
      const where = join(this.backup, relative(this.home, dirname(d)), basename(d));
      this.backedUp = true;
      message = `back up the link ${d} -> ${where}`;
      aside = () => {
        mkdirSync(dirname(where), { recursive: true });
        move(d, where); // the link, not the files it points at
      };
    }
    this.act(`${message}, then make it a real directory`, () => {
      aside();
      mkdirSync(d, { recursive: true });
    });
    return true;
  }

  place(src: string, dest: string): void {
    this.installed.push(dest);
    if (!this.realDir(dirname(dest))) {
      // A remade parent holds nothing to replace.
      if (isLink(dest) && readlinkSync(dest) === src) return;
      if (existsSync(dest) || isLink(dest)) {
        if (this.isOurs(dest)) {
          this.act(`replace ${dest}`, () => this.remove(dest));
        } else {
          const where = join(this.backup, relative(this.home, dirname(dest)), basename(dest));
          this.backedUp = true;
          this.act(`back up ${dest} -> ${where}`, () => {
            mkdirSync(dirname(where), { recursive: true });
            move(dest, where);
          });
        }
      }
    }
    this.act(`${this.copy ? "copy" : "link"} ${dest}`, () => {
      mkdirSync(dirname(dest), { recursive: true });
      if (this.copy) cpSync(src, dest, { recursive: true, preserveTimestamps: true, dereference: true });
      else symlinkSync(src, dest);
    });
  }

  prune(): void {
    const keep = new Set(this.installed);
    for (const p of [...this.owned].filter((p) => !keep.has(p)).sort()) {
      if (isLink(dirname(p))) {
        this.log.push(`skip ${p}: ${dirname(p)} is a link to another checkout now`);
        continue;
      }
      if (existsSync(p) || isLink(p)) {
        if (this.isOurs(p)) this.act(`remove ${p} (no longer shipped)`, () => this.remove(p));
      }
    }
  }

  /** Stop `npx skills update` from overwriting skills this repo now owns. */
  dropLockEntries(names: Set<string>): void {
    const lock = join(this.home, ".agents", ".skill-lock.json");
    if (!existsSync(lock)) return;
    const data = JSON.parse(readFileSync(lock, "utf8"));
    const table = data.skills ?? data;
    const hit = [...names].filter((n) => n in table).sort();
    if (hit.length === 0) return;
    this.backedUp = true;
    this.act(`drop ${hit.length} entries from ${lock} (${hit.join(", ")})`, () => {
      mkdirSync(this.backup, { recursive: true });
      cpSync(lock, join(this.backup, ".skill-lock.json"), { preserveTimestamps: true });
      for (const n of hit) delete table[n];
      writeFileSync(lock, JSON.stringify(data, null, 2) + "\n");
    });
  }

  rules(files: string[], uninstall = false): string[] {
    const block = `${START}\n${readFileSync(join(ROOT, "rules", "AGENTS-block.md"), "utf8").trim()}\n${END}\n`;
    const done = new Map<string, string>();
    for (const f of files) {
      const real = realPath(f);
      if (done.has(real)) {
        this.log.push(`skip ${f}: links to ${real}, already written via ${done.get(real)}`);
        continue;
      }
      done.set(real, f);
      const text = existsSync(real) ? readFileSync(real, "utf8") : "";
      const at = text.indexOf(START);
      const rest = at < 0 ? "" : text.slice(at + START.length);
      const ends = rest.indexOf(END);
      let next: string;
      if (at >= 0 && ends >= 0) {
        const tail = rest.slice(ends + END.length).replace(/^\n+/, "");
        next = text.slice(0, at) + (uninstall ? "" : block) + tail;
      } else if (uninstall) {
        continue;
      } else {
        next = text + (text && !text.endsWith("\n") ? "\n" : "") + (text ? "\n" : "") + block;
      }
      if (next === text) continue;
      const via = real !== f ? ` (through the link ${f})` : "";
      this.act(`${uninstall ? "remove rules block from" : "write rules block to"} ${real}${via}`, () => {
        mkdirSync(dirname(real), { recursive: true });
        const tmp = `${real}.${NAME}.tmp`;
        writeFileSync(tmp, next);
        renameSync(tmp, real);
      });
    }
    return [...done.keys()];
  }

  save(rules: string[]): void {
    const data = { repo: ROOT, copy: this.copy, paths: [...this.installed].sort(), rules };
    if (sameJson(data, this.old)) return;
    this.act(`write ${this.manifestPath}`, () => {
      mkdirSync(dirname(this.manifestPath), { recursive: true });
      writeFileSync(this.manifestPath, asciiJson(data) + "\n");
    });
  }
}

function usage(message: string): never {
  console.error(
    `usage: install.ts [-h] [--home HOME] [--copy] [--no-rules] [--dry-run] [--uninstall]\n` +
      `install.ts: error: ${message}`,
  );
  process.exit(2);
}

function entries(dir: string, suffix = ""): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((n) => n.endsWith(suffix)).map((n) => join(dir, n)).sort();
}

function main(): number {
  const argv = process.argv.slice(2);
  if (argv.includes("-h") || argv.includes("--help")) {
    console.log(
      `usage: install.ts [-h] [--home HOME] [--copy] [--no-rules] [--dry-run] [--uninstall]\n\n${DOC}`,
    );
    return 0;
  }
  let home = homedir();
  let copy = false, noRules = false, dryRun = false, uninstall = false;
  for (let i = 0; i < argv.length; i++) {
    const eq = argv[i].indexOf("=");
    const flag = eq < 0 ? argv[i] : argv[i].slice(0, eq);
    if (flag === "--home") {
      const value = eq < 0 ? argv[++i] : argv[i].slice(eq + 1);
      if (value === undefined) usage("argument --home: expected one argument");
      home = value;
    } else if (flag === "--copy") copy = true;
    else if (flag === "--no-rules") noRules = true;
    else if (flag === "--dry-run") dryRun = true;
    else if (flag === "--uninstall") uninstall = true;
    else usage(`unrecognized arguments: ${argv[i]}`);
  }
  home = realPath(home.startsWith("~") ? join(homedir(), home.slice(1)) : home);
  const inst = new Installer(home, copy, dryRun);
  const ruleFiles = [join(home, ".claude", "CLAUDE.md"), join(home, ".codex", "AGENTS.md")];

  if (uninstall) {
    inst.prune(); // nothing is in `installed`, so every owned path goes
    const old = inst.old.rules ?? [];
    inst.rules(old.length > 0 ? old : ruleFiles, true);
    inst.act(`remove ${inst.manifestPath}`, () => rmSync(inst.manifestPath, { force: true }));
  } else {
    const skills = entries(join(ROOT, "skills")).filter((p) => existsSync(join(p, "SKILL.md")));
    const styles = entries(join(ROOT, "output-styles"), ".md");
    const styleSkills = entries(join(ROOT, "style-skills")).filter((p) => existsSync(join(p, "SKILL.md")));
    for (const target of [join(home, ".agents", "skills"), join(home, ".claude", "skills")]) {
      for (const s of skills) inst.place(s, join(target, basename(s)));
    }
    for (const f of styles) inst.place(f, join(home, ".claude", "output-styles", basename(f)));
    // Claude Code reads the style itself, so the generated skill goes to the others only.
    for (const s of styleSkills) inst.place(s, join(home, ".agents", "skills", basename(s)));
    for (const agent of entries(join(ROOT, "agents"), ".md")) {
      inst.place(agent, join(home, ".claude", "agents", basename(agent)));
    }
    inst.prune();
    inst.dropLockEntries(new Set([...skills, ...styleSkills].map((s) => basename(s))));
    const rules = noRules ? [] : inst.rules(ruleFiles);
    inst.save(rules.length > 0 ? rules : inst.old.rules ?? []);
  }

  const changes = inst.log.filter((l) => !l.startsWith("skip"));
  for (const line of inst.log) console.log((dryRun ? "would " : "") + line);
  console.log(
    `${dryRun ? "Dry run: " : ""}${changes.length} changes.` +
      (uninstall || dryRun
        ? ""
        : " Restart open agent sessions. In each repo: /setup-matt-pocock-skills, /setup-pstack, /create-verification-skill."),
  );
  if (inst.backedUp && !dryRun) console.log(`Replaced files are in ${inst.backup}`);
  return 0;
}

process.exitCode = main();
