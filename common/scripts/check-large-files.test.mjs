// Tests for check-large-files.mjs, run by large-files.yml:
//
//   node --test common/scripts/check-large-files.test.mjs
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./check-large-files.mjs", import.meta.url));

let repo;
let base;
const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
const commit = (message) => {
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", message);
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
  write("old.png", 600_001);
  base = commit("base");
});
afterEach(() => rmSync(repo, { recursive: true }));

describe("check-large-files.mjs", () => {
  it("passes small files, LFS pointers, and a large file that the base has", () => {
    write("small.png", 500_000);
    write("pointer.mp4", 130);
    git("mv", "old.png", "moved.png");
    commit("small");
    assert.deepEqual(check(), { code: 0, output: "" });
  });

  it("fails on a large file that a later commit removes, and names the commit", () => {
    write("big one.png", 500_001);
    commit("adds it");
    rmSync(join(repo, "big one.png"));
    commit("takes it away");
    const { code, output } = check();
    assert.equal(code, 1);
    assert.match(output, /^big one\.png \(501 kB\)/u);
    assert.match(output, /adds it/u);
  });

  it("fails on sound and video of any size", () => {
    write("clip.MP4", 2000);
    commit("clip");
    assert.equal(check().code, 1);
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
    git("-c", "user.name=t", "-c", "user.email=t@t", "merge", "-q", "--no-edit", "side");
    assert.equal(check().code, 1);
  });
});
