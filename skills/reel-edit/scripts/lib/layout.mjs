// Where things live. One place that knows both folder layouts, so no script hardcodes a folder name.
//
// LAYOUT 2 (current, friendly names): a project holds your style, a shared library, one-off reels and series; every reel
// (or episode) is a folder of its own:
//   <project>/my-style/            editing-rules.md, styleguide.md, pack.json, what-worked.md, project.json
//   <project>/library/             b-roll/ music/ sound-effects/ style-references/
//   <project>/one-off-reels/<date>-<name>/
//   <project>/series/<name>/       series.json, series-style/, brand/, what-worked.md, episodes/<ep>/
//   <reel folder>/                 footage/ b-roll/ video-series/ final-videos/ behind-the-scenes/ earlier-attempts/
// LAYOUT 1 (legacy, flat; still works): raw/ b-roll/ music/ sfx/ references/ exports/ work/ docs/ studio/ editing-rules.md
//
// Every path this module returns is relative to the folder the script runs in, with forward slashes (so it can be printed,
// written into JSON and passed to ffmpeg on Windows and macOS alike).
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep, parse } from "node:path";

export const LAYOUT_VERSION = 2;
export const NAMES = {
  myStyle: "my-style", library: "library", libBroll: "b-roll", libMusic: "music", libSfx: "sound-effects", libRefs: "style-references",
  oneOff: "one-off-reels", series: "series", episodes: "episodes", seriesStyle: "series-style", brand: "brand", whatWorked: "what-worked.md",
  footage: "footage", broll: "b-roll", video: "video-series", finals: "final-videos", work: "behind-the-scenes", attempts: "earlier-attempts",
  project: "project.json", reel: "reel.json", seriesFile: "series.json", rules: "editing-rules.md", styleguide: "styleguide.md", pack: "pack.json",
  startHere: "START-HERE.md",
};
/** Legacy folder names, for the migration tool and the "old name" column in the docs. */
export const LEGACY = { footage: "raw", broll: "b-roll", music: "music", sfx: "sfx", refs: "references", finals: "exports", work: "work", docs: "docs", video: "studio", rules: "editing-rules.md" };

const fwd = (p) => String(p).split("\\").join("/");
const readJsonSafe = (p) => { try { return JSON.parse(readFileSync(p, "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };

/** Walk up from `from` to find the project root: the folder holding my-style/project.json. Null if there is none. */
export function findProjectRoot(from = process.cwd()) {
  let d = resolve(from);
  for (;;) {
    if (existsSync(join(d, NAMES.myStyle, NAMES.project))) return d;
    const up = dirname(d);
    if (up === d || parse(d).root === d) return null;
    d = up;
  }
}
/** Walk up (never past the project root) to find the reel folder: the one holding behind-the-scenes/reel.json. */
export function findReelDir(from = process.cwd(), root = findProjectRoot(from)) {
  let d = resolve(from);
  for (;;) {
    if (existsSync(join(d, NAMES.work, NAMES.reel))) return d;
    if (root && resolve(d) === resolve(root)) return null;
    const up = dirname(d);
    if (up === d) return null;
    d = up;
  }
}
const isLegacyFolder = (d) => ["raw", "work", "studio", "exports", "editing-rules.md"].some((n) => existsSync(join(d, n)));

/**
 * The layout for the folder a script runs in.
 * kind: "reel" (inside a reel or episode folder), "project" (project root or a folder in it that is no reel),
 *       "legacy" (the old flat layout), "none" (nothing recognised).
 */
export function layout(cwd = process.cwd()) {
  cwd = resolve(cwd);
  const root = findProjectRoot(cwd);
  const reelDir = root ? findReelDir(cwd, root) : null;
  const rel = (abs) => { const r = fwd(relative(cwd, abs)); return r === "" ? "." : r; };

  if (root && reelDir) {
    const reel = readJsonSafe(join(reelDir, NAMES.work, NAMES.reel)) || {};
    // series episode: <root>/series/<name>/episodes/<ep>
    const epParent = dirname(reelDir);
    const seriesDir = reel.series && dirname(epParent) && existsSync(join(dirname(epParent), NAMES.seriesFile)) ? dirname(epParent) : null;
    const lib = join(root, NAMES.library), style = join(root, NAMES.myStyle);
    const p = {
      footage: rel(join(reelDir, NAMES.footage)), broll: rel(join(reelDir, NAMES.broll)),
      libBroll: rel(join(lib, NAMES.libBroll)), music: rel(join(lib, NAMES.libMusic)), sfx: rel(join(lib, NAMES.libSfx)), refs: rel(join(lib, NAMES.libRefs)),
      finals: rel(join(reelDir, NAMES.finals)), work: rel(join(reelDir, NAMES.work)), video: rel(join(reelDir, NAMES.video)),
      attempts: rel(join(reelDir, NAMES.attempts)),
      rules: rel(join(style, NAMES.rules)), styleguide: rel(join(style, NAMES.styleguide)), packJson: rel(join(style, NAMES.pack)),
      learnings: rel(seriesDir ? join(seriesDir, NAMES.whatWorked) : join(style, NAMES.whatWorked)),
      state: rel(join(reelDir, NAMES.work, "state.json")), reelJson: rel(join(reelDir, NAMES.work, NAMES.reel)),
    };
    // rules files from most to least specific; the first holding a value wins, the rest are read for what it leaves out
    const rulesChain = [];
    if (seriesDir) rulesChain.push(rel(join(seriesDir, NAMES.seriesStyle, NAMES.rules)));
    rulesChain.push(p.rules);
    const styleChain = [];
    if (seriesDir) styleChain.push(rel(join(seriesDir, NAMES.seriesStyle, NAMES.styleguide)));
    styleChain.push(p.styleguide);
    return { version: LAYOUT_VERSION, kind: "reel", cwd, root, reelDir, seriesDir, reel, p, rulesChain: rulesChain.filter((f) => existsSync(resolve(cwd, f))), styleChain: styleChain.filter((f) => existsSync(resolve(cwd, f))), rel };
  }
  if (root) {
    const style = join(root, NAMES.myStyle), lib = join(root, NAMES.library);
    const p = {
      libBroll: rel(join(lib, NAMES.libBroll)), music: rel(join(lib, NAMES.libMusic)), sfx: rel(join(lib, NAMES.libSfx)), refs: rel(join(lib, NAMES.libRefs)),
      rules: rel(join(style, NAMES.rules)), styleguide: rel(join(style, NAMES.styleguide)), packJson: rel(join(style, NAMES.pack)), learnings: rel(join(style, NAMES.whatWorked)),
    };
    return { version: LAYOUT_VERSION, kind: "project", cwd, root, reelDir: null, seriesDir: null, reel: null, p, rulesChain: [p.rules].filter((f) => existsSync(resolve(cwd, f))), styleChain: [], rel };
  }
  if (isLegacyFolder(cwd)) {
    const p = {
      footage: "raw", broll: "b-roll", libBroll: "b-roll", music: "music", sfx: "sfx", refs: "references", finals: "exports", work: "work", video: "studio", attempts: "work/earlier-attempts",
      rules: "editing-rules.md", styleguide: "docs/styleguide.md", packJson: "docs/pack.json", learnings: "docs/learnings.md", state: "work/state.json", reelJson: "work/reel.json",
    };
    return { version: 1, kind: "legacy", cwd, root: cwd, reelDir: cwd, seriesDir: null, reel: null, p, rulesChain: existsSync("editing-rules.md") ? ["editing-rules.md"] : [], styleChain: existsSync("docs/styleguide.md") ? ["docs/styleguide.md"] : [], rel };
  }
  return { version: null, kind: "none", cwd, root: null, reelDir: null, seriesDir: null, reel: null, p: {}, rulesChain: [], styleChain: [], rel };
}

/**
 * Fill {{tokens}} in a template (rules, styleguide) with the folder names of the layout it is being copied into, so one template
 * reads right in both layouts: {{finals}} {{music}} {{styleguide}} {{footage}} {{work}} {{video}} {{refs}}.
 */
export function fillTemplate(text, kind) {
  const legacy = kind === "legacy";
  const map = legacy
    ? { finals: "exports/", music: "music/", styleguide: "docs/styleguide.md", footage: "raw/", work: "work/", video: "studio/", refs: "references/" }
    : { finals: `${NAMES.finals}/`, music: `${NAMES.library}/${NAMES.libMusic}/`, styleguide: `${NAMES.myStyle}/${NAMES.styleguide}`, footage: `${NAMES.footage}/`, work: `${NAMES.work}/`, video: `${NAMES.video}/`, refs: `${NAMES.library}/${NAMES.libRefs}/` };
  return String(text).replace(/\{\{(\w+)\}\}/g, (m, k) => (k in map ? map[k] : m));
}

/** The paths for this folder, with the legacy names filled in where the layout has none (a script run outside any project still gets sane defaults). */
export function paths(cwd = process.cwd()) {
  const L = layout(cwd);
  return { work: "work", sfx: "sfx", music: "music", footage: "raw", finals: "exports", video: "studio", packJson: "docs/pack.json", rules: "editing-rules.md", styleguide: "docs/styleguide.md", learnings: "docs/learnings.md", ...L.p };
}

/** `${work}/stage3/mix` style join that keeps forward slashes. */
export const under = (base, ...parts) => fwd(join(base, ...parts));

/** Folder names for the project root (used by init-project and new-reel). */
export function projectFolders() {
  return [NAMES.myStyle, `${NAMES.library}/${NAMES.libBroll}`, `${NAMES.library}/${NAMES.libMusic}`, `${NAMES.library}/${NAMES.libSfx}`, `${NAMES.library}/${NAMES.libRefs}`, NAMES.oneOff, NAMES.series];
}
export function reelFolders() { return [NAMES.footage, NAMES.broll, NAMES.finals, NAMES.work]; }

/** Make a folder-safe slug from a title: lower case, letters and digits, single hyphens. */
export function slugify(title) {
  const s = String(title).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return s.slice(0, 48).replace(/-+$/g, "");
}
/** Local date as YYYY-MM-DD. */
export function today(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function listDirs(d) { return existsSync(d) ? readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : []; }
export const SEP = sep;
