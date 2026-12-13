#!/usr/bin/env bun
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";

const DOC = `Keep skills/ in step with the upstream skill libraries, and style-skills/ with output-styles/.

skills/ holds every skill this repo installs, and you edit it in place.
A skill that comes from an upstream is that upstream's copy at the pin in
upstreams.json, plus our edits. patches/<source>/<skill>.patch records those
edits so a reviewer can see them. Any other folder in skills/ is our own skill.

output-styles/ holds the Claude Code output styles, and you edit those in place
too. Each one also becomes a skill in style-skills/, for the harnesses that have
no output styles. style-skills/ is generated; never edit it by hand.

The README skills table is generated as well, between its skills:start and
skills:end markers.

  scripts/sync.ts check                  confirm skills/ = upstream at the pins + patches,
                                         style-skills/ = output-styles/, and the README
                                         table is current
  scripts/sync.ts repatch                rewrite patches/, skills.lock.json, style-skills/
                                         and the README table from skills/ and output-styles/
  scripts/sync.ts update [--source S] [--ref REF] [--summary FILE]
                                         move pins forward and merge upstream changes
                                         into skills/; exit 2 on a merge conflict

Only Bun, its built-ins and git are needed.`;

const ROOT = dirname(dirname(realpathSync(import.meta.path)));
const CONFIG = join(ROOT, "upstreams.json");
const LOCK = join(ROOT, "skills.lock.json");
const SKILLS = join(ROOT, "skills");
const STYLES = join(ROOT, "output-styles");
const STYLE_SKILLS = join(ROOT, "style-skills");
const AGENTS = join(ROOT, "agents");
const PATCHES = join(ROOT, "patches");
const LICENSES = join(ROOT, "LICENSES");
const CACHE = join(ROOT, ".cache");
const README = join(ROOT, "README.md");

type Source = {
  repo: string;
  branch: string;
  ref: string | null;
  skills: string[];
  agents?: string;
  exclude?: string[];
  license?: string;
};
type Config = {
  sources: Record<string, Source>;
  lint?: { prefix_allowed?: string[]; command_refs?: string[]; builtin_commands?: string[] };
};
type Lock = { skills: Record<string, { source: string }>; agents: Record<string, { source: string }> };

type Entry = { exe: boolean; data: Uint8Array };
/** A skill is a map of path (relative to the skill folder) to its file. */
type Files = Map<string, Entry>;
/** Skill folder name to its files. */
type Tree = Map<string, Files>;

function die(message: string): never {
  console.error(message);
  process.exit(1);
}

function git(args: string[], opts: { cwd?: string; check?: boolean; data?: Uint8Array } = {}): Uint8Array {
  const r = Bun.spawnSync({ cmd: ["git", ...args], cwd: opts.cwd, stdin: opts.data ?? "ignore" });
  if ((opts.check ?? true) && r.exitCode !== 0) {
    die(`git ${args.join(" ")} failed:\n${r.stderr.toString()}`);
  }
  return r.stdout;
}

const text = (data: Uint8Array) => new TextDecoder().decode(data);
const bytes = (s: string) => new TextEncoder().encode(s);

function readText(path: string): string {
  return readFileSync(path, "utf8");
}

function sameEntry(a: Entry | undefined, b: Entry | undefined): boolean {
  if (!a || !b) return a === b;
  return a.exe === b.exe && Buffer.compare(a.data, b.data) === 0;
}

function sameFiles(a: Files, b: Files): boolean {
  if (a.size !== b.size) return false;
  for (const [rel, entry] of a) if (!sameEntry(entry, b.get(rel))) return false;
  return true;
}

function sameTree(a: Tree, b: Tree): boolean {
  if (a.size !== b.size) return false;
  for (const [name, files] of a) {
    const other = b.get(name);
    if (!other || !sameFiles(files, other)) return false;
  }
  return true;
}

function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => k in b && sameJson((a as never)[k], (b as never)[k]));
}

function loadConfig(): Config {
  return JSON.parse(readText(CONFIG));
}

function saveJson(path: string, data: unknown): void {
  const tmp = path.replace(/\.[^./]*$/, "") + ".tmp";
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  renameSync(tmp, path);
}

function isDir(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;
}

/** The folder names directly under path, sorted. */
function subdirs(path: string): string[] {
  if (!isDir(path)) return [];
  return readdirSync(path, { withFileTypes: true })
    .filter((e) => isDir(join(path, e.name)))
    .map((e) => e.name)
    .sort();
}

/** A bare clone of the upstream in .cache/, fetched once per run. */
function checkout(name: string, src: Source): string {
  const path = join(CACHE, `${name}.git`);
  if (!existsSync(path)) {
    mkdirSync(CACHE, { recursive: true });
    git(["clone", "-q", "--bare", "--filter=blob:none", src.repo, path]);
  }
  git(["fetch", "-q", "origin", `+refs/heads/${src.branch}:refs/heads/${src.branch}`], { cwd: path });
  return path;
}

function resolveRef(repo: string, ref: string): string {
  return text(git(["rev-parse", `${ref}^{commit}`], { cwd: repo })).trim();
}

/** The files of a tar stream, directories and symlinks left out. */
function* tarFiles(tar: Uint8Array): Generator<{ name: string; mode: number; data: Uint8Array }> {
  const field = (off: number, len: number) => {
    const raw = tar.subarray(off, off + len);
    const end = raw.indexOf(0);
    return text(end === -1 ? raw : raw.subarray(0, end));
  };
  let longName = "";
  for (let off = 0; off + 512 <= tar.length; ) {
    if (tar.subarray(off, off + 512).every((b) => b === 0)) break;
    const name = field(off, 100);
    const mode = parseInt(field(off + 100, 8).trim() || "0", 8);
    const size = parseInt(field(off + 124, 12).trim() || "0", 8);
    const type = String.fromCharCode(tar[off + 156]);
    const prefix = field(off + 345, 155);
    const data = tar.subarray(off + 512, off + 512 + size);
    off += 512 + Math.ceil(size / 512) * 512;
    if (type === "x") {
      // git writes a path record here when the path is too long for the header.
      const record = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(text(data));
      if (!record) die("a pax header in the git archive carries no path record");
      longName = record[1];
      continue;
    }
    if (type === "g") continue;
    const full = longName || (prefix ? `${prefix}/${name}` : name);
    longName = "";
    if (type === "0" || type === "\0" || type === "7") yield { name: full, mode, data };
  }
}

/** Files under each path at ref, grouped by first folder below that path. */
function readTree(repo: string, ref: string, paths: string[]): Tree {
  const present = paths.filter((p) => text(git(["ls-tree", ref, p], { cwd: repo })).trim() !== "");
  const out: Tree = new Map();
  if (present.length === 0) return out;
  for (const m of tarFiles(git(["archive", "--format=tar", ref, ...present], { cwd: repo }))) {
    const prefix = present.map((p) => p.replace(/\/+$/, "") + "/").find((p) => m.name.startsWith(p));
    if (!prefix) continue;
    const rest = m.name.slice(prefix.length);
    const cut = rest.indexOf("/");
    if (cut < 0) continue; // skip loose files such as README.md beside the skill folders
    const top = rest.slice(0, cut);
    if (!out.has(top)) out.set(top, new Map());
    out.get(top)!.set(rest.slice(cut + 1), { exe: (m.mode & 0o111) !== 0, data: m.data });
  }
  return out;
}

function upstreamSkills(repo: string, ref: string, src: Source, keepExcluded = false): Tree {
  const found = readTree(repo, ref, src.skills);
  const skip = new Set(keepExcluded ? [] : src.exclude ?? []);
  const out: Tree = new Map();
  for (const [name, files] of found) if (files.has("SKILL.md") && !skip.has(name)) out.set(name, files);
  return out;
}

/** Folders in skills/ that a source excludes and no other source ships. */
function excludedLeftovers(config: Config, repos: Record<string, string>, snaps: Record<string, Tree>): string[] {
  const shipped = new Set(Object.values(snaps).flatMap((skills) => [...skills.keys()]));
  const out: string[] = [];
  for (const [name, src] of Object.entries(config.sources)) {
    if (!src.ref) continue;
    const upstream = upstreamSkills(repos[name], src.ref, src, true);
    out.push(
      ...(src.exclude ?? []).filter((n) => upstream.has(n) && !shipped.has(n) && existsSync(join(SKILLS, n))),
    );
  }
  return out.sort();
}

function upstreamAgents(repo: string, ref: string, src: Source): Files {
  const out: Files = new Map();
  if (!src.agents) return out;
  const tar = git(["archive", "--format=tar", ref, src.agents], { cwd: repo, check: false });
  if (tar.length === 0) return out;
  for (const m of tarFiles(tar)) {
    if (m.name.endsWith(".md")) out.set(basename(m.name), { exe: (m.mode & 0o111) !== 0, data: m.data });
  }
  return out;
}

function readDir(path: string): Files {
  const out: Files = new Map();
  if (!isDir(path)) return out;
  const walk = (dir: string, prefix: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const full = join(dir, e.name);
      const st = statSync(full, { throwIfNoEntry: false });
      if (!st) continue;
      if (st.isDirectory()) {
        if (!e.isSymbolicLink()) walk(full, `${prefix}${e.name}/`);
      } else if (st.isFile() && e.name !== ".DS_Store") {
        out.set(`${prefix}${e.name}`, { exe: (st.mode & 0o111) !== 0, data: readFileSync(full) });
      }
    }
  };
  walk(path, "");
  return out;
}

function writeDir(path: string, files: Files): void {
  rmSync(path, { recursive: true, force: true });
  for (const [rel, { exe, data }] of files) {
    const f = join(path, rel);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, data);
    chmodSync(f, exe ? 0o755 : 0o644);
  }
}

const FRONT_MATTER = /^---\n([\s\S]*?)\n---\n/;
const STYLE_NOTE = "Generated by scripts/sync.ts from output-styles/{file}. Do not edit.";
const STYLE_HEADER =
  "Reply in this style for the rest of the session, until the user picks another" +
  " style. It applies to chat replies only.";
const STYLE_POLICY = "# {note}\npolicy:\n  allow_implicit_invocation: false\n";

/** The top-level `key: value` pairs of a leading --- block, and the text below it. */
function frontMatter(md: string): [Record<string, string>, string] {
  const m = FRONT_MATTER.exec(md);
  if (!m) return [{}, md];
  const keys: Record<string, string> = {};
  for (const line of m[1].split("\n")) {
    const at = line.indexOf(":");
    const key = line.slice(0, at);
    if (at < 0 || key !== key.trim()) continue; // an indented key belongs to the one above it
    let value = line.slice(at + 1).trim();
    if (value.length > 1 && value[0] === value.at(-1) && (value[0] === '"' || value[0] === "'")) {
      value = value.slice(1, -1); // a description that holds a colon arrives quoted
    }
    keys[key] = value;
  }
  return [keys, md.slice(m[0].length)];
}

/**
 * The skill tree that output-styles/ should produce, and what stops a style.
 *
 * Pure: `styles` is readDir(STYLES) and `skillNames` the folders in skills/.
 * A style that errors is left out, so one problem reads as one message.
 */
function styleSkills(styles: Files, skillNames: Set<string>): [Tree, string[]] {
  const out: Tree = new Map();
  const errors: string[] = [];
  for (const rel of [...styles.keys()].sort()) {
    if (rel.includes("/") || !rel.endsWith(".md")) continue;
    const [keys, body] = frontMatter(text(styles.get(rel)!.data));
    const slug = rel.slice(0, -".md".length).toLowerCase();
    const name = keys.name, about = keys.description;
    if (!name || !about) {
      errors.push(`output-styles/${rel} front matter needs a name and a description`);
      continue;
    }
    if (skillNames.has(slug)) {
      errors.push(
        `output-styles/${rel} makes style-skills/${slug}, which collides with ` +
          `skills/${slug}. Both install into ~/.agents/skills. Rename the style.`,
      );
      continue;
    }
    const note = STYLE_NOTE.replace("{file}", rel);
    const trigger =
      `Switch to the ${name} reply style: ${about.replace(/\.+$/, "")}. ` +
      `Use when the user asks for ${name} or /${slug}.`;
    // The comment sits below the front matter: a harness reads the front matter only at byte 0.
    const skill =
      `---\nname: ${slug}\n` +
      `description: ${JSON.stringify(trigger.trim().split(/\s+/).join(" "))}\n` +
      `disable-model-invocation: true\n---\n\n` +
      `<!-- ${note} -->\n\n${STYLE_HEADER}\n\n` +
      body.replace(/^\n+/, "");
    out.set(slug, new Map([
      ["SKILL.md", { exe: false, data: bytes(skill) }],
      ["agents/openai.yaml", { exe: false, data: bytes(STYLE_POLICY.replace("{note}", note)) }],
    ]));
  }
  return [out, errors];
}

function skillFolders(): Set<string> {
  return new Set(subdirs(SKILLS));
}

function readStyleSkills(): Tree {
  return new Map(subdirs(STYLE_SKILLS).map((d) => [d, readDir(join(STYLE_SKILLS, d))]));
}

function writeStyleSkills(want: Tree): void {
  for (const slug of [...readStyleSkills().keys()].sort()) {
    if (want.has(slug)) continue;
    console.log(`remove style-skills/${slug}: output-styles no longer has that style`);
    rmSync(join(STYLE_SKILLS, slug), { recursive: true, force: true });
  }
  for (const [slug, files] of want) writeDir(join(STYLE_SKILLS, slug), files);
  console.log(`wrote ${want.size} style skills`);
}

const TABLE_START = "<!-- skills:start -->";
const TABLE_END = "<!-- skills:end -->";
const TABLE_STALE = "README skills table is stale: run scripts/sync.ts repatch";
const TABLE_NO_MARKERS = `README.md needs a ${TABLE_START} and a ${TABLE_END} line for the skills table`;

/** The description scalar of a SKILL.md, quoted, plain or folded. */
function description(md: string): string {
  const m = FRONT_MATTER.exec(md);
  if (!m) return "";
  const lines = m[1].split("\n");
  const at = lines.findIndex((l) => l.startsWith("description:"));
  if (at < 0) return "";
  const value = lines[at].slice("description:".length).trim();
  if (/^[>|][-+]?\d*$/.test(value)) {
    const block: string[] = [];
    for (let i = at + 1; i < lines.length && (lines[i].trim() === "" || /^\s/.test(lines[i])); i++) {
      block.push(lines[i].trim());
    }
    return block.join(" ").trim();
  }
  if (value.length > 1 && value.startsWith('"') && value.endsWith('"')) {
    try {
      return JSON.parse(value);
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.length > 1 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replaceAll("''", "'");
  }
  return value;
}

function firstSentence(s: string): string {
  const one = s.replace(/\s+/g, " ").trim();
  const stop = /\.(\s|$)/.exec(one);
  return stop ? one.slice(0, stop.index + 1) : one;
}

/** The README table: every folder in skills/ and every style skill, with where it comes from. */
function skillsTable(config: Config, lock: Lock, styles: Tree): string {
  const rows: string[][] = [];
  for (const name of subdirs(SKILLS)) {
    const source = lock.skills[name]?.source ?? "own";
    const repo = config.sources[source]?.repo;
    const edited = existsSync(join(PATCHES, source, `${name}.patch`)) ? " (edited)" : "";
    const skill = join(SKILLS, name, "SKILL.md");
    rows.push([
      name,
      repo ? `[${source}](${repo})${edited}` : "this repo",
      existsSync(skill) ? firstSentence(description(readText(skill))) : "",
    ]);
  }
  for (const [slug, files] of styles) {
    rows.push([slug, "output style", firstSentence(description(text(files.get("SKILL.md")!.data)))]);
  }
  rows.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return [
    "| Skill | Source | When to use |",
    "| --- | --- | --- |",
    ...rows.map(([name, source, about]) => `| \`${name}\` | ${source} | ${about.replaceAll("|", "\\|")} |`),
    "",
  ].join("\n");
}

/** The README with `table` between the markers, or null when a marker is missing. */
function withTable(readme: string, table: string): string | null {
  const start = readme.indexOf(TABLE_START);
  if (start < 0) return null;
  const rest = readme.slice(start + TABLE_START.length);
  const end = rest.indexOf(TABLE_END);
  if (end < 0) return null;
  return readme.slice(0, start + TABLE_START.length) + "\n" + table + rest.slice(end);
}

/** A git patch that turns base into target, with paths under <name>/. */
function makePatch(name: string, base: Files, target: Files): Uint8Array {
  const tmp = mkdtempSync(join(tmpdir(), "sync-"));
  try {
    const g = (...a: string[]) => git(["-c", "core.fileMode=true", ...a], { cwd: tmp });
    g("init", "-q");
    writeDir(join(tmp, name), base);
    g("add", "-A");
    g("-c", "user.name=sync", "-c", "user.email=sync@localhost", "commit", "-q", "--allow-empty", "-m", "base");
    writeDir(join(tmp, name), target);
    g("add", "-A");
    return g("diff", "--cached", "--binary", "--no-color", "--no-ext-diff");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function applyPatch(name: string, base: Files, patch: Uint8Array): Files | null {
  const tmp = mkdtempSync(join(tmpdir(), "sync-"));
  try {
    git(["init", "-q"], { cwd: tmp });
    writeDir(join(tmp, name), base);
    const r = Bun.spawnSync({ cmd: ["git", "apply", "--binary", "-"], cwd: tmp, stdin: patch });
    if (r.exitCode !== 0) return null;
    return readDir(join(tmp, name));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Carry our edits (old to cur) onto the new upstream copy, file by file. */
function merge3(old: Files, cur: Files, next: Files): [Files, string[]] {
  const out: Files = new Map();
  const conflicts: string[] = [];
  for (const rel of [...new Set([...old.keys(), ...cur.keys(), ...next.keys()])].sort()) {
    const o = old.get(rel), c = cur.get(rel), n = next.get(rel);
    let pick: Entry | undefined;
    if (sameEntry(c, o)) pick = n;
    else if (sameEntry(n, o) || sameEntry(c, n)) pick = c;
    else if (!o || !c || !n) {
      pick = c;
      conflicts.push(`${rel} (deleted on one side, changed on the other)`);
    } else {
      const tmp = mkdtempSync(join(tmpdir(), "sync-"));
      try {
        const [fo, fc, fn] = ["old", "cur", "new"].map((x) => join(tmp, x));
        writeFileSync(fo, o.data);
        writeFileSync(fc, c.data);
        writeFileSync(fn, n.data);
        const r = Bun.spawnSync({
          cmd: ["git", "merge-file", "-p", "-L", "ours", "-L", "upstream-old", "-L", "upstream-new", fc, fo, fn],
        });
        pick = { exe: c.exe, data: r.stdout };
        if (r.exitCode !== 0) conflicts.push(rel);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    }
    if (pick) out.set(rel, pick);
  }
  return [out, conflicts];
}

function readLock(): Lock {
  return existsSync(LOCK) ? JSON.parse(readText(LOCK)) : { skills: {}, agents: {} };
}

function ownNames(lock: Lock): Set<string> {
  return new Set(Object.entries(lock.skills ?? {}).filter(([, v]) => v.source === "own").map(([n]) => n));
}

function writeLicense(name: string, repo: string, ref: string, src: Source): void {
  const lic = git(["show", `${ref}:${src.license ?? "LICENSE"}`], { cwd: repo, check: false });
  if (lic.length > 0) {
    mkdirSync(LICENSES, { recursive: true });
    writeFileSync(join(LICENSES, `${name}.txt`), lic);
  }
}

/** Name every folder in skills/ and file in agents/ with where it comes from. */
function rebuildLock(config: Config, snapshots: Record<string, Tree>, agentSnaps: Record<string, Files>): Lock {
  const lock: Lock = { skills: {}, agents: {} };
  const owners: Record<string, string> = {};
  for (const [srcName, skills] of Object.entries(snapshots)) {
    for (const n of skills.keys()) {
      if (owners[n]) {
        die(
          `skill name collision: ${n} comes from both ${owners[n]} and ${srcName}. ` +
            `Add it to one source's exclude list in upstreams.json.`,
        );
      }
      owners[n] = srcName;
    }
  }
  for (const d of subdirs(SKILLS)) lock.skills[d] = { source: owners[d] ?? "own" };
  for (const [srcName, agents] of Object.entries(agentSnaps)) {
    for (const a of agents.keys()) lock.agents[a] = { source: srcName };
  }
  if (existsSync(AGENTS)) {
    for (const f of readdirSync(AGENTS).filter((f) => f.endsWith(".md")).sort()) {
      lock.agents[f] ??= { source: "own" };
    }
  }
  return lock;
}

function snapshotAll(
  config: Config,
  refs: Record<string, string | null>,
): [Record<string, string>, Record<string, Tree>, Record<string, Files>] {
  const repos: Record<string, string> = {};
  const skills: Record<string, Tree> = {};
  const agents: Record<string, Files> = {};
  for (const [name, src] of Object.entries(config.sources)) {
    repos[name] = checkout(name, src);
    const ref = refs[name];
    skills[name] = ref ? upstreamSkills(repos[name], ref, src) : new Map();
    agents[name] = ref ? upstreamAgents(repos[name], ref, src) : new Map();
  }
  return [repos, skills, agents];
}

function pins(config: Config): Record<string, string | null> {
  return Object.fromEntries(Object.entries(config.sources).map(([n, s]) => [n, s.ref]));
}

function cmdRepatch(): number {
  const config = loadConfig();
  const [styles, styleErrors] = styleSkills(readDir(STYLES), skillFolders());
  if (styleErrors.length > 0) {
    // Bail before writing, so a bad style never reaches style-skills/.
    for (const e of styleErrors) console.log(`FAIL ${e}`);
    return 1;
  }
  const [repos, snaps, agentSnaps] = snapshotAll(config, pins(config));
  for (const n of excludedLeftovers(config, repos, snaps)) {
    console.log(`remove skills/${n}: its source excludes it`);
    rmSync(join(SKILLS, n), { recursive: true, force: true });
  }
  rmSync(PATCHES, { recursive: true, force: true });
  let count = 0;
  for (const [srcName, skills] of Object.entries(snaps)) {
    for (const [n, base] of skills) {
      const cur = readDir(join(SKILLS, n));
      if (cur.size > 0 && !sameFiles(cur, base)) {
        const p = join(PATCHES, srcName, `${n}.patch`);
        mkdirSync(dirname(p), { recursive: true });
        writeFileSync(p, makePatch(n, base, cur));
        count += 1;
      }
    }
  }
  const lock = rebuildLock(config, snaps, agentSnaps);
  saveJson(LOCK, lock);
  console.log(`wrote ${count} patches and ${basename(LOCK)}`);
  writeStyleSkills(styles);
  const readme = withTable(readText(README), skillsTable(config, lock, styles));
  if (readme === null) {
    console.log(`FAIL ${TABLE_NO_MARKERS}`);
    return 1;
  }
  writeFileSync(README, readme);
  console.log("wrote the README skills table");
  return 0;
}

function cmdCheck(): number {
  const config = loadConfig();
  const [repos, snaps, agentSnaps] = snapshotAll(config, pins(config));
  const errors: string[] = [];
  const lock = readLock();
  const want = rebuildLock(config, snaps, agentSnaps);
  if (!sameJson(lock, want)) errors.push("skills.lock.json is stale: run scripts/sync.ts repatch");
  for (const [srcName, skills] of Object.entries(snaps)) {
    for (const [n, base] of skills) {
      const cur = readDir(join(SKILLS, n));
      if (cur.size === 0) {
        errors.push(`${n}: upstream ${srcName} has it but skills/${n} is missing`);
        continue;
      }
      const p = join(PATCHES, srcName, `${n}.patch`);
      const target = existsSync(p) ? applyPatch(n, base, readFileSync(p)) : base;
      if (target === null) errors.push(`${n}: ${relative(ROOT, p)} does not apply to ${srcName} at its pin`);
      else if (!sameFiles(target, cur)) {
        errors.push(`${n}: skills/${n} differs from ${srcName} + patch: run scripts/sync.ts repatch`);
      }
    }
    const onDisk = readDir(AGENTS);
    for (const [a, data] of agentSnaps[srcName]) {
      if (!sameEntry(onDisk.get(a), data)) errors.push(`agents/${a} differs from ${srcName}`);
    }
  }
  for (const src of subdirs(PATCHES)) {
    for (const f of readdirSync(join(PATCHES, src)).filter((f) => f.endsWith(".patch")).sort()) {
      if (!snaps[src]?.has(f.slice(0, -".patch".length))) {
        errors.push(`${join("patches", src, f)} patches a skill its source no longer has`);
      }
    }
  }
  for (const n of excludedLeftovers(config, repos, snaps)) {
    errors.push(`skills/${n} is excluded upstream but still here: run scripts/sync.ts repatch`);
  }
  const [styles, styleErrors] = styleSkills(readDir(STYLES), skillFolders());
  errors.push(...styleErrors);
  if (!sameTree(readStyleSkills(), styles)) {
    errors.push("style-skills/ differs from output-styles/: run scripts/sync.ts repatch");
  }
  const readme = readText(README);
  const withCurrent = withTable(readme, skillsTable(config, want, styles));
  if (withCurrent === null) errors.push(TABLE_NO_MARKERS);
  else if (withCurrent !== readme) errors.push(TABLE_STALE);
  errors.push(...lint(config, lock));
  for (const e of errors) console.log(`FAIL ${e}`);
  console.log(errors.length === 0 ? "ok" : `${errors.length} problems`);
  return errors.length === 0 ? 0 : 1;
}

const COMMAND = /`\/([a-z0-9][a-z0-9-]*)[`\s]/g;

function hasConflictMarkers(data: Uint8Array): boolean {
  return new TextDecoder("latin1")
    .decode(data)
    .split("\n")
    .some((line) => line.startsWith("<<<<<<< ") || line.startsWith(">>>>>>> "));
}

function lint(config: Config, lock: Lock): string[] {
  const errors: string[] = [];
  const names = skillFolders();
  const known = new Set([...names, ...(config.lint?.builtin_commands ?? [])]);
  for (const name of subdirs(SKILLS)) {
    const dir = join(SKILLS, name);
    const skillMd = join(dir, "SKILL.md");
    if (!existsSync(skillMd)) {
      errors.push(`skills/${name} has no SKILL.md`);
      continue;
    }
    const md = readText(skillMd);
    const m = FRONT_MATTER.exec(md);
    const quoted = `^name:\\s*['"]?${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}['"]?\\s*$`;
    if (!m || !new RegExp(quoted, "m").test(m[1])) {
      errors.push(`skills/${name}/SKILL.md front matter has no name: ${name}`);
    }
    if (!m || !/^description:/m.test(m[1])) {
      errors.push(`skills/${name}/SKILL.md front matter has no description`);
    }
    const files = readDir(dir);
    for (const [rel, { data }] of files) {
      if (hasConflictMarkers(data)) errors.push(`skills/${name}/${rel} has merge conflict markers`);
    }
    const source = lock.skills?.[name]?.source;
    if (!(config.lint?.prefix_allowed ?? []).includes(source!)) {
      for (const [rel, { data }] of files) {
        if (rel.endsWith(".md") && text(data).includes("pstack:")) {
          errors.push(`skills/${name}/${rel} uses a pstack: prefix; installs here have none`);
        }
      }
    }
  }
  for (const rel of config.lint?.command_refs ?? []) {
    const found = [...readText(join(ROOT, rel)).matchAll(COMMAND)].map((m) => m[1]);
    for (const cmd of [...new Set(found)].sort()) {
      if (!known.has(cmd)) errors.push(`${rel} names /${cmd}, which no skill provides`);
    }
  }
  return errors;
}

type UpdateArgs = { source?: string; ref?: string; summary?: string; force?: boolean };

function cmdUpdate(args: UpdateArgs): number {
  const config = loadConfig();
  const oldRefs = pins(config);
  const [repos, oldSnaps, oldAgents] = snapshotAll(config, oldRefs);
  const mine = ownNames(readLock());
  const summary = ["# Upstream skill update", ""];
  const conflicts = new Map<string, string[]>();
  let changed = false;
  for (const [name, src] of Object.entries(config.sources)) {
    if (args.source && name !== args.source) continue;
    const repo = repos[name];
    const newRef = resolveRef(repo, args.ref || src.branch);
    if (newRef === oldRefs[name] && !args.force) {
      summary.push(`## ${name}`, "", `Already at \`${newRef.slice(0, 7)}\`.`, "");
      continue;
    }
    const next = upstreamSkills(repo, newRef, src);
    const old = oldSnaps[name];
    if (sameTree(next, old) && sameFiles(upstreamAgents(repo, newRef, src), oldAgents[name]) && !args.force) {
      summary.push(`## ${name}`, "", `No skill or agent changes up to \`${newRef.slice(0, 7)}\`; pin left alone.`, "");
      continue;
    }
    const clash = [...next.keys()].filter((n) => mine.has(n)).sort();
    if (clash.length > 0) {
      die(
        `${name} now ships ${clash.join(", ")}, which is one of our own skills. ` +
          `Rename ours or add it to ${name}'s exclude list.`,
      );
    }
    const added = [...next.keys()].filter((n) => !old.has(n)).sort();
    const removed = [...old.keys()].filter((n) => !next.has(n)).sort();
    const merged: string[] = [];
    for (const n of [...new Set([...old.keys(), ...next.keys()])].sort()) {
      const cur = readDir(join(SKILLS, n));
      const upstream = next.get(n);
      if (!upstream) {
        if (cur.size > 0 && !sameFiles(cur, old.get(n) ?? new Map())) {
          conflicts.set(n, [...(conflicts.get(n) ?? []), "removed upstream, but we had edited it: kept ours"]);
          continue;
        }
        rmSync(join(SKILLS, n), { recursive: true, force: true });
        continue;
      }
      const base = old.get(n) ?? new Map();
      if (cur.size === 0 || sameFiles(cur, base)) {
        writeDir(join(SKILLS, n), upstream);
        continue;
      }
      const [result, bad] = merge3(base, cur, upstream);
      writeDir(join(SKILLS, n), result);
      if (!sameFiles(base, upstream)) merged.push(n);
      if (bad.length > 0) conflicts.set(n, [...(conflicts.get(n) ?? []), ...bad]);
    }
    const agents = upstreamAgents(repo, newRef, src);
    for (const a of oldAgents[name].keys()) {
      if (!agents.has(a)) rmSync(join(AGENTS, a), { force: true });
    }
    for (const [a, { data }] of agents) {
      mkdirSync(AGENTS, { recursive: true });
      writeFileSync(join(AGENTS, a), data);
    }
    writeLicense(name, repo, newRef, src);
    const log = oldRefs[name]
      ? text(git(
          ["log", "--no-merges", "--format=- %h %s", `${oldRefs[name]}..${newRef}`, "--",
            ...src.skills, ...(src.agents ? [src.agents] : [])],
          { cwd: repo },
        ))
      : "(first import)\n";
    summary.push(
      `## ${name}: \`${(oldRefs[name] || "none").slice(0, 7)}\` → \`${newRef.slice(0, 7)}\``, "",
      oldRefs[name] ? `Compare: ${src.repo}/compare/${oldRefs[name]}...${newRef}` : "", "",
      "Upstream commits that touch the skills:", "", log.trim() || "(none)", "",
    );
    if (added.length > 0) {
      summary.push(
        "New skills, installed by default. Add any you don't want to `exclude`:", "",
        ...added.map((n) => `- \`${n}\``), "",
      );
    }
    if (removed.length > 0) summary.push("Removed upstream:", "", ...removed.map((n) => `- \`${n}\``), "");
    if (merged.length > 0) {
      summary.push("Skills where upstream changes were merged with our edits:", "",
        ...merged.map((n) => `- \`${n}\``), "");
    }
    src.ref = newRef;
    changed = true;
  }
  if (changed) {
    saveJson(CONFIG, config);
    cmdRepatch();
  }
  if (conflicts.size > 0) {
    summary.push("## Conflicts", "", "Fix the marked files in `skills/`, then run `scripts/sync.ts repatch`.", "");
    for (const [n, items] of conflicts) summary.push(`- \`${n}\`: ` + items.join("; "));
  }
  const out = summary.join("\n") + "\n";
  if (args.summary) writeFileSync(args.summary, out);
  console.log(out);
  return conflicts.size > 0 ? 2 : 0;
}

function usage(message: string): never {
  console.error(`usage: sync.ts [-h] {check,repatch,update} ...\nsync.ts: error: ${message}`);
  process.exit(2);
}

function main(): number {
  const argv = process.argv.slice(2);
  if (argv[0] === "-h" || argv[0] === "--help") {
    console.log(`usage: sync.ts [-h] {check,repatch,update} ...\n\n${DOC}`);
    return 0;
  }
  const cmd = argv[0];
  if (!cmd) usage("the following arguments are required: cmd");
  if (!["check", "repatch", "update"].includes(cmd)) {
    usage(`argument cmd: invalid choice: '${cmd}' (choose from 'check', 'repatch', 'update')`);
  }
  const args: UpdateArgs = {};
  for (let i = 1; i < argv.length; i++) {
    const [flag, inline] = argv[i].includes("=")
      ? [argv[i].slice(0, argv[i].indexOf("=")), argv[i].slice(argv[i].indexOf("=") + 1)]
      : [argv[i], undefined];
    const value = () => {
      const v = inline ?? argv[++i];
      if (v === undefined) usage(`argument ${flag}: expected one argument`);
      return v;
    };
    if (cmd !== "update") usage(`unrecognized arguments: ${argv.slice(1).join(" ")}`);
    else if (flag === "--source") args.source = value();
    else if (flag === "--ref") args.ref = value();
    else if (flag === "--summary") args.summary = value();
    else if (flag === "--force") args.force = true;
    else usage(`unrecognized arguments: ${argv[i]}`);
  }
  mkdirSync(SKILLS, { recursive: true });
  if (cmd === "check") return cmdCheck();
  if (cmd === "repatch") return cmdRepatch();
  return cmdUpdate(args);
}

process.exitCode = main();
