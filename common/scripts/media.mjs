// Keeps sound and video out of Git. The files are in a public Cloudflare R2
// bucket, each under its SHA-256, and a `media.json` in each project lists the
// project's files and the hash each should have. CONTRIBUTING.md, under "Large
// files", says how to use this:
//
//   node common/scripts/media.mjs pull            # fetch what the lists name
//   node common/scripts/media.mjs push [file...]  # list new and changed files, and send them off
//   node common/scripts/media.mjs drop <file...>  # delete files and take them off the lists
//   node common/scripts/media.mjs status          # what `push` would send
//   node common/scripts/media.mjs upload <folder> # for media.yml, which holds the bucket's key
//
// `push` needs no key. It leaves the files on a branch of their own, and the
// workflow in .github/workflows/media.yml uploads them from there once a
// maintainer approves, and deletes the branch.
//
// Transfers go through curl, which follows the machine's proxy settings and
// signs uploads, so that this runs before `rush install` has installed anything.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { MEDIA_TYPES } from "./media-types.mjs";

/** Every file with a media ending is media; .gitignore lists the endings too. */
const PATTERNS = Object.keys(MEDIA_TYPES).map((ending) => `*${ending}`);

const BUCKET = process.env.R2_BUCKET || "justdom-media";
const PUBLIC_URL = process.env.MEDIA_URL || "https://media.justdom.dev";

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 });
const lines = (text) => text.split("\0").filter(Boolean);

const start = process.cwd();
const root = git("rev-parse", "--show-toplevel").trim();
process.chdir(root);

const hashOf = (path) =>
  existsSync(path) ? createHash("sha256").update(readFileSync(path)).digest("hex") : undefined;
const keyOf = (path, hash) => `${hash}${extname(path).toLowerCase()}`;

/**
 * What the last pull or push left at each path. It tells a file that is only
 * out of date, which a pull may replace, from one somebody has changed here.
 */
const syncedPath = resolve(git("rev-parse", "--git-path", "media.json").trim());
const synced = existsSync(syncedPath) ? JSON.parse(readFileSync(syncedPath, "utf8")) : {};
const saveSynced = () => writeFileSync(syncedPath, JSON.stringify(synced));

/** The listed hash of every file, by its path from the root. */
function readLists() {
  const listed = {};
  const lists = git("ls-files", "-zco", "--exclude-standard", "--", ":(glob)**/media.json");
  for (const list of new Set(lines(lists))) {
    if (!existsSync(list)) continue;
    const entries = JSON.parse(readFileSync(list, "utf8"));
    for (const [file, hash] of Object.entries(entries)) {
      // Both end up in curl's config and name a file to write.
      if (!/^[0-9a-f]{64}$/u.test(hash) || /^\/|[\\\n]|(^|\/)\.\.(\/|$)/u.test(file)) {
        throw new Error(`${list} has an entry that cannot be: ${JSON.stringify(file)}`);
      }
      listed[join(dirname(list), file)] = hash;
    }
  }
  return listed;
}

/** The folder of the project that a file is in. */
function projectOf(path) {
  let project = dirname(path);
  while (!existsSync(join(project, "package.json"))) {
    if (project === "." || project.startsWith("..")) {
      throw new Error(`${path} is in no project.`);
    }
    project = dirname(project);
  }
  return project;
}

/** Writes one file's hash to its project's list, or takes the file off it. */
function writeList(path, hash) {
  const project = projectOf(path);
  const list = join(project, "media.json");
  const entries = existsSync(list) ? JSON.parse(readFileSync(list, "utf8")) : {};
  const file = relative(project, path).split(sep).join("/");
  if (hash) entries[file] = hash;
  else delete entries[file];
  const names = Object.keys(entries).sort();
  if (names.length === 0) {
    rmSync(list, { force: true });
    return;
  }
  const sorted = Object.fromEntries(names.map((name) => [name, entries[name]]));
  writeFileSync(list, `${JSON.stringify(sorted, null, 2)}\n`);
}

/** Media files in the working tree, leaving out those in build output. */
function mediaHere() {
  const ignored = git("ls-files", "-zoi", "--exclude-standard", "--", ...PATTERNS);
  if (ignored === "") return [];
  // For a file in an ignored folder, such as dist, this names the folder's
  // rule and not the file's.
  const rules = execFileSync("git", ["check-ignore", "-zv", "--stdin"], {
    encoding: "utf8",
    input: ignored,
    maxBuffer: 1 << 28,
  }).split("\0");
  const found = [];
  for (let i = 0; i + 3 < rules.length; i += 4) {
    if (PATTERNS.includes(rules[i + 2])) found.push(rules[i + 3]);
  }
  return found;
}

/**
 * The files that are new or changed here. One that is missing is for `pull` to
 * fetch: nothing tells a deletion from a clean checkout, so `drop` asks for it.
 */
function changes(listed) {
  const changed = [];
  for (const path of new Set([...Object.keys(listed), ...mediaHere()])) {
    const hash = hashOf(path);
    if (!hash || hash === listed[path] || hash === synced[path]) continue;
    changed.push({ path, hash, kind: listed[path] ? "changed" : "new" });
  }
  return changed;
}

const quote = (value) => `"${value.replace(/[\\"]/gu, "\\$&")}"`;

/** Runs curl with its options on stdin, where no process list shows a key. */
function curl(options) {
  const run = spawnSync("curl", ["--config", "-"], {
    encoding: "utf8",
    input: options.join("\n"),
  });
  if (run.error) throw run.error;
  return run;
}

function pull(force) {
  const listed = readLists();
  const wanted = [];
  const kept = [];
  for (const [path, hash] of Object.entries(listed)) {
    const here = hashOf(path);
    if (here === hash) synced[path] = hash;
    else if (!here || here === synced[path] || force) wanted.push(path);
    else kept.push(path);
  }
  for (const [path, hash] of Object.entries(synced)) {
    if (listed[path]) continue;
    // Left by another branch, or by a commit from before the file was dropped.
    // It is still in the bucket, so its name there is enough to get it back.
    if (hashOf(path) === hash) {
      rmSync(path);
      console.log(`Removed ${path}, which no list names: ${keyOf(path, hash)}`);
    }
    delete synced[path];
  }

  const failed = [];
  if (wanted.length > 0) {
    const folder = mkdtempSync(join(dirname(syncedPath), "media-"));
    const keys = new Set(wanted.map((path) => keyOf(path, listed[path])));
    const { stderr } = curl([
      "parallel",
      "silent",
      "show-error",
      "fail",
      "location",
      "retry = 3",
      "connect-timeout = 20",
      ...[...keys].flatMap((key) => [
        `url = ${quote(`${PUBLIC_URL}/${key}`)}`,
        `output = ${quote(join(folder, key))}`,
      ]),
    ]);
    for (const path of wanted) {
      const download = join(folder, keyOf(path, listed[path]));
      if (hashOf(download) !== listed[path]) {
        failed.push(path);
        continue;
      }
      mkdirSync(dirname(path), { recursive: true });
      // Written beside the file and then renamed, so that a build reading it
      // never sees half of it.
      writeFileSync(`${path}.part`, readFileSync(download));
      renameSync(`${path}.part`, path);
      synced[path] = listed[path];
    }
    rmSync(folder, { recursive: true });
    if (failed.length > 0) {
      console.error(stderr.trim());
      console.error(`Could not fetch from ${PUBLIC_URL}:`);
      for (const path of failed) console.error(`  ${path}`);
    }
    console.log(`Fetched ${wanted.length - failed.length} media files.`);
  }
  saveSynced();
  for (const path of kept) {
    console.warn(`${path} was changed here, so it is left alone.`);
  }
  if (kept.length > 0) {
    console.warn("Upload it with `push`, or drop it with `pull --force`.");
  }
  if (failed.length > 0) process.exitCode = 1;
}

/** Sends one signed request to the bucket and returns its HTTP status. */
function bucket(key, options) {
  const {
    R2_ACCESS_KEY_ID: id,
    R2_SECRET_ACCESS_KEY: secret,
    R2_ACCOUNT_ID: account,
  } = process.env;
  const endpoint = process.env.R2_ENDPOINT || `https://${account}.r2.cloudflarestorage.com`;
  const { stdout, stderr } = curl([
    "silent",
    "show-error",
    "retry = 3",
    "connect-timeout = 20",
    `aws-sigv4 = "aws:amz:auto:s3"`,
    `user = ${quote(`${id}:${secret}`)}`,
    `url = ${quote(`${endpoint}/${BUCKET}/${key}`)}`,
    `write-out = "\\n%{http_code}"`,
    ...options,
  ]);
  const status = Number(stdout.slice(stdout.lastIndexOf("\n") + 1));
  return { status, message: `${stderr}${stdout}`.trim() };
}

function send(path, hash) {
  const key = keyOf(path, hash);
  const empty = createHash("sha256").digest("hex");
  const there = bucket(key, ["head", `header = "x-amz-content-sha256: ${empty}"`]);
  if (there.status === 200) return "already there";
  if (there.status !== 404) {
    throw new Error(`The bucket refused a look at ${key}: ${there.message}`);
  }
  const type = MEDIA_TYPES[extname(path).toLowerCase()] ?? "application/octet-stream";
  const sent = bucket(key, [
    `upload-file = ${quote(path)}`,
    `header = "x-amz-content-sha256: ${hash}"`,
    `header = "content-type: ${type}"`,
    `header = "cache-control: public, max-age=31536000, immutable"`,
  ]);
  if (sent.status !== 200) {
    throw new Error(`The bucket refused ${key}: ${sent.message}`);
  }
  return "uploaded";
}

/**
 * Uploads a folder of files that are each named as in the bucket, by their own
 * hash. Every file is checked before the first is sent. With `dryRun` that is
 * all it does, which takes no key.
 */
function upload(folder, dryRun) {
  const names = readdirSync(folder).filter((name) => name !== ".git");
  for (const name of names) {
    const path = join(folder, name);
    if (
      !/^[0-9a-f]{64}(\.[0-9a-z]+)?$/u.test(name) ||
      !lstatSync(path).isFile() ||
      keyOf(path, hashOf(path)) !== name
    ) {
      throw new Error(`${JSON.stringify(name)} is not a file named by its own hash.`);
    }
  }
  if (names.length === 0) throw new Error(`${folder} holds no files.`);
  const missing = ["R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_ACCOUNT_ID"].filter(
    (name) => !process.env[name],
  );
  if (!dryRun && missing.length > 0) throw new Error(`To upload, set ${missing.join(", ")}.`);
  for (const name of names) {
    const path = join(folder, name);
    const done = dryRun ? `${lstatSync(path).size} bytes` : send(path, hashOf(path));
    console.log(`${name}: ${done}`);
  }
}

/** A path from the command line, from the root. */
const fromRoot = (file) => relative(root, resolve(start, file));

function push(files) {
  const listed = readLists();
  let changed = changes(listed);
  if (files.length > 0) {
    changed = files.map(fromRoot).map((path) => {
      const hash = hashOf(path);
      if (!hash) throw new Error(`There is no ${path}.`);
      if (spawnSync("git", ["check-ignore", "-q", path]).status !== 0) {
        throw new Error(`Add ${path} to .gitignore first, so that Git leaves it out.`);
      }
      return { path, hash, kind: listed[path] ? "changed" : "new" };
    });
  }
  if (changed.length === 0) {
    console.log("Nothing to upload.");
    return;
  }
  // Before anything is sent, since nothing can be taken back out of the bucket.
  for (const { path } of changed) projectOf(path);

  // A commit of its own, with no parent and nothing but the files, so that no
  // other branch can ever come to hold them.
  const entries = new Map();
  for (const { path, hash } of changed) {
    const blob = git("hash-object", "-w", "--no-filters", "--", path).trim();
    entries.set(keyOf(path, hash), blob);
  }
  const tree = execFileSync("git", ["mktree"], {
    encoding: "utf8",
    input: [...entries].map(([key, blob]) => `100644 blob ${blob}\t${key}\n`).join(""),
  }).trim();
  const message = changed.map(({ path, hash }) => `${keyOf(path, hash)}  ${path}`);
  const commit = git("commit-tree", tree, "-m", "Media to upload", "-m", message.join("\n")).trim();
  const branch = `media/${tree.slice(0, 12)}`;
  git("push", "--quiet", "--no-verify", "--force", "origin", `${commit}:refs/heads/${branch}`);

  for (const { path, hash, kind } of changed) {
    writeList(path, hash);
    synced[path] = hash;
    console.log(`${kind}: ${path}`);
  }
  saveSynced();
  console.log(`
The files are on the branch ${branch}. Commit the media.json files that changed,
and start the upload, which waits for a maintainer's approval:

  gh api -X POST "repos/{owner}/{repo}/actions/workflows/media.yml/dispatches" \\
    -f ref=develop -f "inputs[branch]=${branch}"

The workflow deletes the branch after the upload. If it is refused or dropped,
delete it by hand, or every new clone downloads the files:

  git push origin --delete ${branch}`);
}

function drop(files) {
  const listed = readLists();
  const paths = files.map(fromRoot);
  const unknown = paths.find((path) => !listed[path]);
  if (unknown) throw new Error(`No list names ${unknown}.`);
  for (const path of paths) {
    writeList(path);
    rmSync(path, { force: true });
    delete synced[path];
    console.log(`dropped: ${path}`);
  }
  saveSynced();
}

function status() {
  const changed = changes(readLists());
  for (const { path, kind } of changed) console.log(`${kind}: ${path}`);
  if (changed.length > 0) {
    console.log(
      "Git does not hold these files. Send them off with " +
        "`node common/scripts/media.mjs push` and commit media.json.",
    );
    process.exitCode = 1;
  }
}

const [command, ...rest] = process.argv.slice(2);
try {
  if (command === "pull") pull(rest.includes("--force"));
  else if (command === "push") push(rest);
  else if (command === "drop" && rest.length > 0) drop(rest);
  else if (command === "status") status();
  else if (command === "upload" && rest[0])
    upload(resolve(start, rest[0]), rest.includes("--dry-run"));
  else
    throw new Error(
      "Usage: media.mjs pull [--force] | push [file...] | drop <file...> | status | upload <folder> [--dry-run]",
    );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
