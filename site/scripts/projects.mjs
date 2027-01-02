// What the site's scripts read about the repository: its Rush projects, and
// which of them are the demos the site serves.

import { readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";

/** The site's folder. */
export const site = join(dirname(fileURLToPath(import.meta.url)), "..");
/** The repository's root. */
export const root = join(site, "..");
/**
 * The screenshots scripts/screenshots.mjs takes, which the site serves at
 * /screenshots/.
 */
export const screenshots = join(site, "public", "screenshots");
export { demoViewport } from "./viewport.mjs";

/**
 * Reads a JSON file that may hold comments, as rush.json does.
 *
 * @param {string} path
 */
export function readJson(path) {
  const text = readFileSync(path, "utf8").replace(/^\s*\/\/.*$|\/\*[\s\S]*?\*\//gm, "");
  return JSON.parse(text);
}

/**
 * @typedef {{ packageName: string, projectFolder: string, versionPolicyName?: string }} Project
 */

/** @returns {Project[]} every project in rush.json */
export function projects() {
  return readJson(join(root, "rush.json")).projects;
}

/**
 * Whether a demo is listed on the demos page and recorded by
 * scripts/screenshots.mjs, from its package.json. A demo is, unless its
 * manifest says `"justdom-site": { "listed": false }`: it is then served
 * at its address and linked from nowhere on the site, as the talk's slides
 * are.
 *
 * @param {{ "justdom-site"?: { listed?: boolean } }} manifest
 * @returns {boolean}
 */
export function listedDemo(manifest) {
  return manifest["justdom-site"]?.listed !== false;
}

/**
 * The further pages of a demo that the demos page links under its own, from
 * its package.json: `"justdom-site": { "pages": [{ "path": "genesis/",
 * "title": "..." }] }`, where the path is the page's under the demo's address.
 *
 * @param {{ "justdom-site"?: { pages?: { path: string, title: string }[] } }} manifest
 * @returns {{ path: string, title: string }[]}
 */
export function demoPages(manifest) {
  return manifest["justdom-site"]?.pages ?? [];
}

/**
 * The demos, which are the site's "workspace:*" dependencies under `apps/`:
 * Rush builds them before the site for that reason, and the site serves each
 * one at `/demos/<slug>/`, where the slug is its folder's name. The site's
 * other "workspace:*" dependencies are the packages, which
 * scripts/snippets.mjs type-checks the docs' code blocks against. `listed`
 * says whether the demos page shows it (`listedDemo`).
 *
 * @returns {(Project & { slug: string, listed: boolean })[]}
 */
export function demos() {
  /** @type {Record<string, string>} */
  const dependencies = readJson(join(site, "package.json")).devDependencies;
  const all = projects();
  return Object.entries(dependencies)
    .filter(([, range]) => range === "workspace:*")
    .map(([name]) => {
      const project = all.find((p) => p.packageName === name);
      if (!project) throw new Error(`${name} is not a project in rush.json`);
      return { ...project, slug: posix.basename(project.projectFolder) };
    })
    .filter((project) => posix.dirname(project.projectFolder) === "apps")
    .map((project) => ({
      ...project,
      listed: listedDemo(readJson(join(root, project.projectFolder, "package.json"))),
    }));
}
