// Tests for check-large-files.mjs, run by large-files.yml:
//
//   node --test common/scripts/check-large-files.test.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { MEDIA_TYPES } from "./media-types.mjs";

const script = fileURLToPath(new URL("./check-large-files.mjs", import.meta.url));

let repo;
let base;
const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
const commit = (message) => {
  git("add", "-A");
  git("commit", "-qm", message);
  return git("rev-parse", "HEAD");
};
const write = (path, size) => writeFileSync(join(repo, path), "x".repeat(size));
const check = () => {
  const run = spawnSync("node", [script, base, "HEAD"], { cwd: repo, encoding: "utf8" });
  return { code: run.status, output: run.stderr };
};

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "large-files-"));
  git("init", "-q");
  git("config", "user.name", "t");
  git("config", "user.email", "t@t");
  write("old.png", 600_001);
  base = commit("base");
});
afterEach(() => rmSync(repo, { recursive: true }));

describe("check-large-files.mjs", () => {
  it("knows the endings that .gitignore lists", () => {
    const ignored = readFileSync(new URL("../../.gitignore", import.meta.url), "utf8").split("\n");
    for (const ending of Object.keys(MEDIA_TYPES))
      assert.ok(ignored.includes(`*${ending}`), ending);
  });

  it("passes small files, LFS pointers in the history, and a large file that the base has", () => {
    write("small.png", 500_000);
    writeFileSync(join(repo, "pointer.mp4"), "version https://git-lfs.github.com/spec/v1\n");
    git("mv", "old.png", "moved.png");
    commit("small");
    assert.match(check().output, /^"pointer\.mp4" is in Git\./u);
    assert.doesNotMatch(check().output, /rewrite/u);
    git("rm", "-q", "pointer.mp4");
    commit("moved to the bucket");
    assert.deepEqual(check(), { code: 0, output: "" });
  });

  it("fails on a large file that a later commit removes, and names the commit", () => {
    write("big one.png", 500_001);
    commit("adds it");
    rmSync(join(repo, "big one.png"));
    commit("takes it away");
    const { code, output } = check();
    assert.equal(code, 1);
    assert.match(output, /^A file of 501 kB/u);
    assert.match(output, /"big one\.png" in \w+ adds it\n/u);
    assert.doesNotMatch(output, /takes it away/u);
  });

  it("fails on sound and video of any size", () => {
    write("clip.MP4", 200);
    commit("clip");
    assert.equal(check().code, 1);
  });

  it("fails whatever the file is called", () => {
    for (const name of ["big\r.png", "big\u2028.png", " ", "a\nb.bin", ":100644 x"]) {
      write(name, 900_000);
      commit("odd");
      const { code, output } = check();
      assert.equal(code, 1, JSON.stringify(name));
      assert.ok(output.includes(`${JSON.stringify(name)} in `), output);
      git("reset", "-q", "--hard", base);
    }
    write("x\ny.mp4", 2000);
    commit("odd clip");
    assert.equal(check().code, 1);
  });

  it("fails on media that has another name as well, or later", () => {
    write("a.bin", 2000);
    write("clip.mp4", 2000);
    commit("twice");
    assert.equal(check().code, 1);
    git("reset", "-q", "--hard", base);

    write("clip.mp4", 2000);
    commit("clip");
    git("mv", "clip.mp4", "clip.dat");
    commit("renamed");
    assert.equal(check().code, 1);
  });

  it("names the merge that adds a large file itself", () => {
    git("checkout", "-qb", "side");
    write("side.txt", 1);
    commit("side");
    git("checkout", "-q", "-");
    write("main.txt", 1);
    commit("main");
    git("merge", "-q", "--no-commit", "--no-ff", "side");
    write("big.bin", 900_000);
    commit("the merge");
    const { code, output } = check();
    assert.equal(code, 1);
    assert.match(output, /"big\.bin" in \w+ the merge/u);
    assert.doesNotMatch(output, /side\.txt/u);
  });

  it("fails on a large file that came in by a merged branch", () => {
    git("checkout", "-qb", "side");
    write("big.bin", 900_000);
    commit("side");
    git("rm", "-q", "big.bin");
    commit("gone");
    git("checkout", "-q", "-");
    write("other.txt", 1);
    commit("main");
    git("merge", "-q", "--no-edit", "side");
    assert.equal(check().code, 1);
  });
});
