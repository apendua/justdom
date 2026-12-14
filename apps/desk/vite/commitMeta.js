/**
 * Writes the justdom commit the page was built from into its `<head>`:
 *
 *     <meta name="justdom-commit" content="ccd3c48…">
 *
 * A Quest run of quest-harness reads it from the page and prints it with its
 * result, so a run says which build of the desk it measured. Without it, a
 * run of the published desk could not tell whether a given PR was in the
 * build.
 *
 * The commit is `git rev-parse HEAD` in the app's directory, read once when
 * the plugin is made. Where git cannot answer (a tarball, no git on the
 * path), the content is `unknown`, the same word quest-harness prints for a
 * page without the tag. The tag goes into the dev server's page as well, so
 * a run against `npm run dev` is labelled too.
 *
 * JavaScript with JSDoc types, like the repo's other Vite plugins.
 */
import { execFileSync } from "node:child_process";

/** The tag's name, and what quest-harness looks for. */
export const COMMIT_META_NAME = "justdom-commit";

/**
 * The commit checked out in `cwd`, or `unknown` when git cannot say.
 *
 * @param {string} cwd
 * @returns {string}
 */
export function readCommit(cwd) {
  try {
    const out = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return /^[0-9a-f]{40}$/.test(out) ? out : "unknown";
  } catch {
    return "unknown";
  }
}

/**
 * @param {{ commit: string }} options The commit to write; `readCommit` gives it.
 * @returns {import('vite').Plugin}
 */
export default function CommitMetaPlugin({ commit }) {
  return {
    name: "justdom-commit-meta",
    transformIndexHtml() {
      return [
        {
          tag: "meta",
          attrs: { name: COMMIT_META_NAME, content: commit },
          injectTo: "head",
        },
      ];
    },
  };
}
