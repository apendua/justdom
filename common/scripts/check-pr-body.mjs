// Checks a pull request body for `.github/workflows/pr-body.yml`:
//
//   node common/scripts/check-pr-body.mjs
//
// reads the body from PR_BODY and exits non-zero, with a line for each
// problem, when it is not the shape CONTRIBUTING.md asks for. The body
// arrives through the environment and never through the workflow's own
// expressions, so nothing in it is run as shell.
//
// The body opens with a briefing, one to three plain sentences as its own
// first paragraph, and has a `## What changes` and a `## Tests` section.
// The labs preview feed on apendua.dev copies the briefing beside each pull
// request's preview link. That repository is private, so these rules are a
// copy of the ones its feed reads bodies with (`bodyBriefing` in
// `pages/labs/src/previews/record.ts` and `prBodyProblems` in
// `pages/labs/src/previews/pr-body.ts` there). A change to one is a change
// to both.
import { pathToFileURL } from "node:url";

/** The sections every body has, by their heading's text. */
export const requiredSections = ["What changes", "Tests"];

/**
 * A body's lines, with Windows line ends made plain and HTML comments taken
 * out, since GitHub shows neither.
 *
 * @param {string | null | undefined} body
 * @returns {string[]}
 */
export function bodyLines(body) {
  return (body ?? "")
    .replace(/\r\n?/gu, "\n")
    .replace(/<!--[\s\S]*?-->/gu, "")
    .split("\n");
}

/** Markdown inline syntax taken out, its text kept. */
function plainText(markdown) {
  return (
    markdown
      // An image or a link keeps its text and loses its target.
      .replace(/!?\[([^\]]*)\]\([^)]*\)/gu, "$1")
      .replace(/`([^`]*)`/gu, "$1")
      .replace(/(\*\*|__)(.+?)\1/gu, "$2")
      .replace(/(^|[\s(])\*(\S(?:.*?\S)?)\*(?=$|[\s.,;:!?)])/gu, "$1$2")
      .replace(/\s+/gu, " ")
      .trim()
  );
}

/** A line wholly in italics, as a byline is written. */
function isByline(line) {
  return /^(_|\*)(?![_*\s]).*\S\1$/u.test(line);
}

/**
 * Whether a body's first line opens something that is not prose: a fence, a
 * table, a rule, an HTML block, or a line that is only a link or an image.
 */
function opensSomethingElse(line) {
  return (
    line.startsWith("```") ||
    line.startsWith("|") ||
    line.startsWith("<") ||
    /^([-*_])(\s*\1){2,}$/u.test(line) ||
    /^!?\[[^\]]*\]\([^)]*\)$/u.test(line)
  );
}

/**
 * The briefing a body opens with, as plain text, or an empty string when it
 * has none. Leading HTML comments and blank lines are skipped, and so is a
 * leading byline: a one-line paragraph wholly in italics, such as the
 * `_Requested by …_` line a Claude project thread opens with. The paragraph
 * ends at the first blank line or heading. A body that opens with a heading,
 * or with anything `opensSomethingElse` names, has no briefing.
 *
 * @param {string | null | undefined} body
 * @returns {string}
 */
export function bodyBriefing(body) {
  const lines = bodyLines(body);
  let start = lines.findIndex((line) => line.trim() !== "");

  if (start !== -1 && isByline(lines[start].trim()) && (lines[start + 1] ?? "").trim() === "") {
    start = lines.findIndex((line, index) => index > start && line.trim() !== "");
  }

  const paragraph = [];

  for (const line of start === -1 ? [] : lines.slice(start)) {
    const trimmed = line.trim();

    // A Markdown heading, not a line that opens with a reference like #292.
    if (trimmed === "" || /^#{1,6}(\s|$)/u.test(trimmed)) {
      break;
    }

    if (paragraph.length === 0 && opensSomethingElse(trimmed)) {
      break;
    }

    paragraph.push(trimmed.replace(/^>\s?/u, ""));
  }

  return plainText(paragraph.join(" "));
}

/** The text of every level-two heading GitHub would render, outside fences. */
function sectionHeadings(body) {
  const headings = new Set();
  let fence;

  for (const line of bodyLines(body)) {
    const trimmed = line.trim();
    const marker = /^(`{3,}|~{3,})/u.exec(trimmed)?.[1];

    if (fence !== undefined) {
      if (marker !== undefined && marker[0] === fence[0] && marker.length >= fence.length) {
        fence = undefined;
      }
    } else if (marker !== undefined) {
      fence = marker;
    } else {
      const heading = /^##\s+(.+?)\s*#*\s*$/u.exec(trimmed)?.[1];

      if (heading !== undefined) {
        headings.add(heading);
      }
    }
  }

  return headings;
}

/**
 * What is wrong with a body, one line each; empty when nothing is.
 *
 * @param {string | null | undefined} body
 * @returns {string[]}
 */
export function prBodyProblems(body) {
  const problems = [];

  if (bodyBriefing(body) === "") {
    problems.push(
      "The body does not open with a briefing: one to three plain sentences, as its own first " +
        "paragraph, on what the pull request changes for someone using what it touches.",
    );
  }

  const headings = sectionHeadings(body);

  for (const section of requiredSections) {
    if (!headings.has(section)) {
      problems.push(`The body has no "## ${section}" section.`);
    }
  }

  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const problems = prBodyProblems(process.env.PR_BODY);

  for (const problem of problems) {
    console.log(`::error title=Pull request body::${problem}`);
  }

  if (problems.length > 0) {
    console.log(
      "Edit the description to fix it; the check runs again on the edit. " +
        ".github/pull_request_template.md has the shape.",
    );
    process.exit(1);
  }

  console.log("The body opens with a briefing and has every section.");
}
