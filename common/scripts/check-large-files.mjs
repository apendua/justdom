// Fails when a branch brings a large file into Git: any over 500 kB, and sound
// or video of any size. It reads every commit and not only the last, since a
// file that a later commit removes still ends up in everybody's clone.
//
//   node common/scripts/check-large-files.mjs <base> <head>
import { execFileSync } from "node:child_process";

const LIMIT = 500_000;
const MEDIA = /\.(mp3|wav|mp4|webm|mov)$/iu;
/** No Git LFS pointer is larger. One stands for a file that is not in Git. */
const POINTER = 1024;

const git = (args, input) =>
  execFileSync("git", args, { encoding: "utf8", input, maxBuffer: 1 << 30 });

const [base, head] = process.argv.slice(2);
if (!base || !head) {
  console.error("Usage: check-large-files.mjs <base> <head>");
  process.exit(1);
}

// Each object that the range adds, with one path it is found at.
const added = git(["rev-list", "--objects", `${base}..${head}`]);
const sizes = git(
  ["cat-file", "--batch-check=%(objecttype) %(objectsize) %(objectname) %(rest)"],
  added,
);

let failed = false;
for (const line of sizes.split("\n")) {
  const [, size, object, path] = /^blob (\d+) (\S+) (.*)$/u.exec(line) ?? [];
  if (!path || Number(size) <= (MEDIA.test(path) ? POINTER : LIMIT)) continue;
  failed = true;
  const commits = git(["log", "--format=%h %s", `--find-object=${object}`, `${base}..${head}`]);
  console.error(`${path} (${Math.ceil(Number(size) / 1000)} kB) is in this branch's history:`);
  for (const commit of commits.trim().split("\n")) console.error(`  ${commit}`);
}
if (failed) {
  console.error(
    "\nRemoving it in another commit is not enough: rewrite the commit that added it.\n" +
      'CONTRIBUTING.md, under "Large files", says where such files go.',
  );
  process.exitCode = 1;
}
