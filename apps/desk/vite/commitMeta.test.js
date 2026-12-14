import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import CommitMetaPlugin, { COMMIT_META_NAME, readCommit } from "./commitMeta.js";

describe("readCommit", () => {
  it("reads the commit checked out in a git work tree", () => {
    expect(readCommit(import.meta.dirname)).toMatch(/^[0-9a-f]{40}$/);
  });

  it("says unknown outside a work tree", async () => {
    const dir = await mkdtemp(join(tmpdir(), "commit-meta-"));
    try {
      expect(readCommit(dir)).toBe("unknown");
    } finally {
      await rm(dir, { recursive: true });
    }
  });
});

describe("CommitMetaPlugin", () => {
  it("puts the commit into the page's head", () => {
    const plugin = CommitMetaPlugin({ commit: "abc" });
    const hook = /** @type {() => unknown} */ (plugin.transformIndexHtml);
    expect(hook()).toEqual([
      {
        tag: "meta",
        attrs: { name: COMMIT_META_NAME, content: "abc" },
        injectTo: "head",
      },
    ]);
  });
});
