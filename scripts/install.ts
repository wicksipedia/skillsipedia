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
  statSync,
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
  ./install.sh --check       report what is missing, wrong or clashing, and
                             write nothing; exit 1 on any FAIL
  ./install.sh --uninstall   remove what the last install added
  ./install.sh --home DIR    install into DIR instead of $HOME (for testing)

Safe to rerun. Anything it would replace that it didn't install goes to
~/.agents/.skillsipedia-backup/<time>/. A manifest at ~/.agents/.skillsipedia.json
records what it installed, so a rerun removes skills this repo no longer ships.
--check reads that manifest, so it compares links or copies to match the last
install, with no flag of its own.

A directory it installs into can itself be a link to another checkout, as
~/.claude/output-styles often is. The installer backs up that link and makes a
real directory, because a link written inside it would land in the other checkout.`;

const ROOT = dirname(dirname(realpathSync(import.meta.path)));
const NAME = "skillsipedia";
const START = `<!-- ${NAME}:start -->`;
const END = `<!-- ${NAME}:end -->`;

type Manifest = { repo?: string; copy?: boolean; paths?: string[]; rules?: string[] };

function manifestPath(home: string): string {
  return join(home, ".agents", `.${NAME}.json`);
}

function readManifest(home: string): Manifest {
  const p = manifestPath(home);
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : {};
}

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

/** Every file at or under path, by name relative to it. A plain file keys "". */
function readTree(path: string): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  const walk = (p: string, rel: string) => {
    // Follow links here, because the copy dereferenced them.
    const st = statSync(p, { throwIfNoEntry: false });
    if (!st) return;
    if (st.isDirectory()) {
      for (const n of readdirSync(p).sort()) {
        if (n !== ".DS_Store") walk(join(p, n), rel === "" ? n : `${rel}/${n}`);
      }
    } else if (st.isFile()) out.set(rel, readFileSync(p));
  };
  walk(path, "");
  return out;
}

function sameTree(src: string, dest: string): boolean {
  const want = readTree(src), got = readTree(dest);
  if (want.size !== got.size) return false;
  for (const [rel, data] of want) {
    const other = got.get(rel);
    if (!other || Buffer.compare(data, other) !== 0) return false;
  }
  return true;
}

/**
 * Why dest does not hold src yet, or null when it already does.
 *
 * Install skips a destination this calls right and --check fails one it calls
 * wrong, so the two cannot disagree.
 */
function wrong(src: string, dest: string, copy: boolean): string | null {
  const st = lstatSync(dest, { throwIfNoEntry: false });
  if (st === undefined) return "is missing";
  if (copy) {
    if (st.isSymbolicLink()) return `is a link, not a copy of ${src}`;
    return sameTree(src, dest) ? null : `differs from ${src}`;
  }
  if (!st.isSymbolicLink()) return `is a real ${st.isDirectory() ? "directory" : "file"}, not a link to ${src}`;
  const target = readlinkSync(dest);
  if (target !== src) return `links to ${target}, not to ${src}`;
  if (!existsSync(dest)) return `links to ${src}, which is gone`;
  return null;
}

/** The rules block as the installer writes it, markers included. */
function rulesBlock(): string {
  return `${START}\n${readFileSync(join(ROOT, "rules", "AGENTS-block.md"), "utf8").trim()}\n${END}\n`;
}

/** `text` with the block written in, or taken out to uninstall. */
function splice(text: string, block: string, uninstall = false): string {
  const at = text.indexOf(START);
  const rest = at < 0 ? "" : text.slice(at + START.length);
  const ends = rest.indexOf(END);
  if (at >= 0 && ends >= 0) {
    const tail = rest.slice(ends + END.length).replace(/^\n+/, "");
    return text.slice(0, at) + (uninstall ? "" : block) + tail;
  }
  if (uninstall) return text;
  return text + (text && !text.endsWith("\n") ? "\n" : "") + (text ? "\n" : "") + block;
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
    this.manifestPath = manifestPath(home);
    this.backup = join(home, ".agents", `.${NAME}-backup`, stamp());
    this.old = readManifest(home);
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
      if (wrong(src, dest, this.copy) === null) return;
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
    const block = rulesBlock();
    const done = new Map<string, string>();
    for (const f of files) {
      const real = realPath(f);
      if (done.has(real)) {
        this.log.push(`skip ${f}: links to ${real}, already written via ${done.get(real)}`);
        continue;
      }
      done.set(real, f);
      const text = existsSync(real) ? readFileSync(real, "utf8") : "";
      const next = splice(text, block, uninstall);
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

  /** What is wrong with this home, one line each, worst cause first. */
  problems(items: Item[]): string[] {
    const out: string[] = [];
    const fail = (m: string) => out.push(`FAIL ${m}`);
    const rerun = `run ${join(ROOT, "install.sh")}`;
    if (!existsSync(this.manifestPath)) {
      fail(`${this.manifestPath} is missing, so nothing is installed from this checkout: ${rerun}`);
      return out;
    }
    if (this.old.repo !== ROOT) {
      fail(`${this.manifestPath} records repo ${this.old.repo}, not this checkout: ${rerun}`);
      return out;
    }
    // A link here sends everything written inside it to another checkout.
    // Report the directory, and leave out the files under it.
    const swallowed = new Set<string>();
    for (const dir of new Set(items.map((i) => dirname(i.dest)))) {
      if (!isLink(dir)) continue;
      swallowed.add(dir);
      fail(`${dir} is a link to ${realPath(readlinkSync(dir))}, so our files land in another checkout: ${rerun}`);
    }
    for (const { kind, src, dest } of items) {
      if (swallowed.has(dirname(dest))) continue;
      const why = wrong(src, dest, this.copy);
      if (why !== null) fail(`the ${kind} ${dest} ${why}: ${rerun}`);
    }
    const planned = new Set(items.map((i) => i.dest));
    for (const p of (this.old.paths ?? []).filter((p) => !planned.has(p))) {
      fail(`${p} is recorded as installed, but this checkout no longer ships it: ${rerun}`);
    }
    // Some names go into one skills directory only. Another pack can hold that
    // name in the other, where no install of ours looks.
    const dirs = skillDirs(this.home);
    const names = items.filter((i) => dirs.includes(dirname(i.dest))).map((i) => basename(i.dest));
    for (const name of new Set(names)) {
      for (const dir of dirs) {
        const at = join(dir, name);
        if (planned.has(at) || swallowed.has(dir) || !(existsSync(at) || isLink(at)) || this.isOurs(at)) continue;
        fail(`${at} is not ours and takes the name of our ${name}: move it aside, or rename ours`);
      }
    }
    const block = rulesBlock();
    for (const f of this.old.rules ?? []) {
      const text = existsSync(f) ? readFileSync(f, "utf8") : "";
      if (splice(text, block) === text) continue;
      const why = text === "" ? "is gone" : text.includes(START) ? "holds a stale rules block" : "holds no rules block";
      fail(`${f} ${why}: ${rerun}`);
    }
    return out;
  }
}

function skillDirs(home: string): string[] {
  return [join(home, ".agents", "skills"), join(home, ".claude", "skills")];
}

type Kind = "skill" | "output style" | "style skill" | "agent";
type Item = { kind: Kind; src: string; dest: string };

/**
 * Everything this checkout installs, as source to destination.
 *
 * Install applies this plan and --check compares against it, so the two cannot
 * disagree about what belongs on disk.
 */
function plan(home: string): Item[] {
  const items: Item[] = [];
  const add = (kind: Kind, src: string, dir: string) =>
    items.push({ kind, src, dest: join(dir, basename(src)) });
  const withSkillMd = (dir: string) => entries(dir).filter((p) => existsSync(join(p, "SKILL.md")));
  const skills = withSkillMd(join(ROOT, "skills"));
  for (const dir of skillDirs(home)) for (const s of skills) add("skill", s, dir);
  for (const f of entries(join(ROOT, "output-styles"), ".md")) {
    add("output style", f, join(home, ".claude", "output-styles"));
  }
  // Claude Code reads the style itself, so the generated skill goes to the others only.
  for (const s of withSkillMd(join(ROOT, "style-skills"))) {
    add("style skill", s, join(home, ".agents", "skills"));
  }
  for (const a of entries(join(ROOT, "agents"), ".md")) add("agent", a, join(home, ".claude", "agents"));
  return items;
}

function gitWarnings(): string[] {
  const out: string[] = [];
  const git = (...args: string[]) =>
    Bun.spawnSync({ cmd: ["git", "--no-optional-locks", ...args], cwd: ROOT, stderr: "ignore" });
  const dirty = git("status", "--porcelain");
  if (dirty.exitCode !== 0) return out; // not a git checkout
  if (dirty.stdout.toString().trim() !== "") {
    out.push(`WARN ${ROOT} has uncommitted changes, so what is installed is not what git holds`);
  }
  const upstream = git("rev-parse", "--abbrev-ref", "@{upstream}");
  if (upstream.exitCode !== 0) return out; // no upstream to fall behind
  const branch = upstream.stdout.toString().trim();
  const behind = git("rev-list", "--count", `HEAD..${branch}`);
  const n = behind.exitCode === 0 ? Number(behind.stdout.toString().trim()) : 0;
  if (n > 0) {
    out.push(`WARN ${ROOT} is ${n} commit${n === 1 ? "" : "s"} behind ${branch}: run git pull, then ${join(ROOT, "install.sh")}`);
  }
  return out;
}

function usage(message: string): never {
  console.error(
    `usage: install.ts [-h] [--home HOME] [--copy] [--no-rules] [--dry-run] [--check] [--uninstall]\n` +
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
      `usage: install.ts [-h] [--home HOME] [--copy] [--no-rules] [--dry-run] [--check] [--uninstall]\n\n${DOC}`,
    );
    return 0;
  }
  let home = homedir();
  let copy = false, noRules = false, dryRun = false, uninstall = false, check = false;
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
    else if (flag === "--check") check = true;
    else if (flag === "--uninstall") uninstall = true;
    else usage(`unrecognized arguments: ${argv[i]}`);
  }
  home = realPath(home.startsWith("~") ? join(homedir(), home.slice(1)) : home);
  if (check && (dryRun || uninstall)) usage("--check runs on its own");
  const items = plan(home);

  if (check) {
    const found = [...new Installer(home, readManifest(home).copy ?? false, true).problems(items), ...gitWarnings()];
    for (const line of found) console.log(line);
    const fails = found.filter((l) => l.startsWith("FAIL")).length;
    const warns = found.length - fails;
    const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
    if (fails === 0) console.log(warns === 0 ? "ok" : `ok, ${plural(warns, "warning")}`);
    else console.log(plural(fails, "failure") + (warns ? `, ${plural(warns, "warning")}` : ""));
    return fails ? 1 : 0;
  }

  const inst = new Installer(home, copy, dryRun);
  const ruleFiles = [join(home, ".claude", "CLAUDE.md"), join(home, ".codex", "AGENTS.md")];

  if (uninstall) {
    inst.prune(); // nothing is in `installed`, so every owned path goes
    const old = inst.old.rules ?? [];
    inst.rules(old.length > 0 ? old : ruleFiles, true);
    inst.act(`remove ${inst.manifestPath}`, () => rmSync(inst.manifestPath, { force: true }));
  } else {
    for (const { src, dest } of items) inst.place(src, dest);
    inst.prune();
    const dirs = skillDirs(home);
    inst.dropLockEntries(new Set(items.filter((i) => dirs.includes(dirname(i.dest))).map((i) => basename(i.dest))));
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
