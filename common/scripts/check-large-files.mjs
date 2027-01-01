// Fails when a branch brings a large file into Git: any over 500 kB, and sound
// or video of any size. It reads every commit and not only the last, since a
// file that a later commit removes still ends up in everybody's clone.
//
//   node common/scripts/check-large-files.mjs <base> <head>
import { execFileSync } from "node:child_process";
import { extname } from "node:path";
import { MEDIA_TYPES } from "./media-types.mjs";

const LIMIT = 500_000;

const git = (args, input) =>
  execFileSync("git", args, { encoding: "utf8", input, maxBuffer: 1 << 30 });

const [base, head] = process.argv.slice(2);
if (!base || !head) {
  console.error("Usage: check-large-files.mjs <base> <head>");
  process.exit(1);
}
const range = `${base}..${head}`;

/** The size of every file content that the range adds, by its object's name. */
const sizes = new Map();
const objects = git(["rev-list", "--objects", "--no-object-names", range]);
const described = git(
  ["cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"],
  objects,
);
for (const line of described.split("\n").filter(Boolean)) {
  const [object, type, size] = line.split(" ");
  if (!Number.isInteger(Number(size))) throw new Error(`Git said: ${line}`);
  if (type === "blob") sizes.set(object, Number(size));
}

/**
 * Every name that each of them is given, with the commit that gives it. `-c`
 * has a merge list what it changes itself, and not what its parents bring.
 */
const names = new Map();
const changes = git(
  ["diff-tree", "--stdin", "-r", "-c", "-z", "--root", "--no-renames", "--no-abbrev"],
  git(["rev-list", range]),
).split("\0");
let commit;
for (let i = 0; i < changes.length; i++) {
  // A line on a change starts with colons, and its path is the next one.
  if (!changes[i].startsWith(":")) {
    commit = changes[i];
    continue;
  }
  const object = changes[i].split(" ").at(-2);
  const path = changes[++i];
  if (sizes.has(object)) names.set(object, [...(names.get(object) ?? []), { commit, path }]);
}

const isMedia = ({ path }) => extname(path).toLowerCase() in MEDIA_TYPES;
const isPointer = (object) =>
  sizes.get(object) < 1024 &&
  git(["cat-file", "blob", object]).startsWith("version https://git-lfs.github.com/spec/");

let atTip = false;
let added = false;
// A pointer is fine in the history, from when media was in Git LFS. At the tip
// it would stand where the file itself should be.
const tip = git(["ls-tree", "-r", "-z", "--name-only", head]).split("\0");
for (const path of tip) {
  if (!isMedia({ path })) continue;
  atTip = true;
  console.error(`${JSON.stringify(path)} is in Git.`);
}
for (const [object, size] of sizes) {
  const found = names.get(object) ?? [];
  if (size <= LIMIT && !(found.some(isMedia) && !isPointer(object))) continue;
  added = true;
  console.error(`A file of ${Math.ceil(size / 1000)} kB (${object}), added here:`);
  for (const { commit, path } of found) {
    const subject = git(["log", "-1", "--format=%h %s", commit]).trim();
    console.error(`  ${JSON.stringify(path)} in ${subject}`);
  }
}
if (atTip) {
  console.error(
    "\nTake what is in Git out with `git rm --cached`, and send it off with media.mjs.",
  );
}
if (added) {
  console.error("\nRemoving an added file later is not enough: rewrite the commits that add it.");
}
if (atTip || added) {
  console.error('\nCONTRIBUTING.md, under "Large files", says where such files go.');
  process.exitCode = 1;
}
