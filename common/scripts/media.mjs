// Keeps sound and video out of Git. The files are in a public Cloudflare R2
// bucket, each under its SHA-256, and a `media.json` in each project lists the
// project's files and the hash each should have. CONTRIBUTING.md, under "Large
// files", says how to use this:
//
//   node common/scripts/media.mjs pull            # fetch what the lists name
//   node common/scripts/media.mjs push [file...]  # upload new and changed files, and list them
//   node common/scripts/media.mjs drop <file...> # delete files and take them off the lists
//   node common/scripts/media.mjs status          # what `push` would do
//   node common/scripts/media.mjs check <base>    # for CI: no media in Git since <base>
//
// Transfers go through curl, which follows the machine's proxy settings and
// signs uploads, so that this runs before `rush install` has installed anything.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, extname, join, relative, resolve, sep } from "node:path";

/** Every file with one of these endings is media; .gitignore lists them too. */
const TYPES = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
};
const PATTERNS = Object.keys(TYPES).map((ending) => `*${ending}`);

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

function upload(path, hash) {
  const key = keyOf(path, hash);
  const empty = createHash("sha256").digest("hex");
  const there = bucket(key, ["head", `header = "x-amz-content-sha256: ${empty}"`]);
  if (there.status === 200) return;
  if (there.status !== 404) {
    throw new Error(`The bucket refused a look at ${key}: ${there.message}`);
  }
  const type = TYPES[extname(path).toLowerCase()] ?? "application/octet-stream";
  const sent = bucket(key, [
    `upload-file = ${quote(path)}`,
    `header = "x-amz-content-sha256: ${hash}"`,
    `header = "content-type: ${type}"`,
    `header = "cache-control: public, max-age=31536000, immutable"`,
  ]);
  if (sent.status !== 200) {
    throw new Error(`The bucket refused ${path}: ${sent.message}`);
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
  // Before anything is sent, since nothing can be taken back out of the bucket.
  for (const { path } of changed) projectOf(path);
  const names = ["R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_ACCOUNT_ID"];
  const missing = names.filter((name) => !process.env[name]);
  if (missing.length > 0 && changed.length > 0) {
    throw new Error(`To upload, set ${missing.join(", ")}.`);
  }
  for (const { path, hash, kind } of changed) {
    upload(path, hash);
    writeList(path, hash);
    synced[path] = hash;
    saveSynced();
    console.log(`${kind}: ${path}`);
  }
  console.log(
    changed.length > 0 ? "Commit the media.json files that changed." : "Nothing to upload.",
  );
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
      "Git does not hold these files. Upload them with " +
        "`node common/scripts/media.mjs push` and commit media.json.",
    );
    process.exitCode = 1;
  }
}

/**
 * Fails when Git holds media, at the tip or in any commit since `base`: a file
 * committed whole stays in the history even when a later commit removes it.
 */
function check(base) {
  const listed = Object.keys(readLists());
  const wrong = new Set(lines(git("ls-files", "-z", "--", ...PATTERNS, ...listed)));
  const added = execFileSync(
    "git",
    ["cat-file", "--batch-check=%(objecttype) %(objectsize) %(rest)"],
    {
      encoding: "utf8",
      input: git("rev-list", "--objects", `${base}..HEAD`),
      maxBuffer: 1 << 28,
    },
  );
  for (const line of added.split("\n")) {
    const [, type, size, path] = /^(\S+) (\d+) (.*)$/u.exec(line) ?? [];
    // Smaller ones are Git LFS pointers, from before the files moved to R2.
    if (type !== "blob" || Number(size) < 1024) continue;
    if (extname(path).toLowerCase() in TYPES || listed.includes(path)) wrong.add(path);
  }
  for (const path of wrong) console.error(`${path} was committed to Git.`);
  if (wrong.size > 0) {
    console.error('CONTRIBUTING.md, under "Large files", says how to mend it.');
    process.exitCode = 1;
  }
}

const [command, ...rest] = process.argv.slice(2);
try {
  if (command === "pull") pull(rest.includes("--force"));
  else if (command === "push") push(rest);
  else if (command === "drop" && rest.length > 0) drop(rest);
  else if (command === "status") status();
  else if (command === "check" && rest[0]) check(rest[0]);
  else
    throw new Error(
      "Usage: media.mjs pull [--force] | push [file...] | drop <file...> | status | check <base>",
    );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
