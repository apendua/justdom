// Tests for check-pr-body.mjs, run by pr-body.yml before it checks a body:
//
//   node --test common/scripts/check-pr-body.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { bodyBriefing, prBodyProblems } from "./check-pr-body.mjs";

const template = readFileSync(
  new URL("../../.github/pull_request_template.md", import.meta.url),
  "utf8",
);

const good = [
  "A panel now plays an animated GIF.",
  "",
  "Not stacked.",
  "",
  "## What changes",
  "",
  "- GIFs.",
  "",
  "## Tests",
  "",
  "- `rush build --to justdom-three`: green.",
].join("\n");

const sections = good.slice(good.indexOf("## What changes"));

describe("prBodyProblems", () => {
  it("passes a body with a briefing and both sections", () => {
    assert.deepEqual(prBodyProblems(good), []);
    assert.deepEqual(prBodyProblems(good.replace(/\n/gu, "\r\n")), []);
  });

  it("refuses a body with no briefing, however it starts", () => {
    for (const body of [
      null,
      undefined,
      "",
      sections,
      `<!-- a note -->\n${sections}`,
      `\`\`\`\ncode\n\`\`\`\n\n${good}`,
    ]) {
      assert.match(prBodyProblems(body)[0] ?? "", /briefing/u, String(body));
    }
  });

  it("does not take a byline for the briefing", () => {
    assert.match(prBodyProblems(`_Requested by A. Person_\n\n${sections}`)[0], /briefing/u);
    assert.deepEqual(prBodyProblems(`_Requested by A. Person_\n\n${good}`), []);
    assert.equal(
      bodyBriefing(`_Requested by A. Person · project thread_\n\n${good}`),
      "A panel now plays an animated GIF.",
    );
  });

  it("keeps a first paragraph that only starts or ends in italics", () => {
    assert.equal(bodyBriefing("*Rain* hides the convoy.\n\n## Tests"), "Rain hides the convoy.");
    assert.equal(
      bodyBriefing("*Rain hides it.*\nUntil it is close.\n\n## Tests"),
      "Rain hides it. Until it is close.",
    );
  });

  it("refuses a body that opens with a rule, an HTML block or a lone link or image", () => {
    for (const opening of ["---", "* * *", "<details>", "[shot](a.png)", "![shot](a.png)"]) {
      assert.match(prBodyProblems(`${opening}\n\n${good}`)[0], /briefing/u, opening);
    }
  });

  it("names each missing section", () => {
    assert.deepEqual(prBodyProblems("Briefing.\n\n## What changed\n\n### Tests\n"), [
      'The body has no "## What changes" section.',
      'The body has no "## Tests" section.',
    ]);
  });

  it("does not count a section that is only inside a comment", () => {
    assert.deepEqual(prBodyProblems("Briefing.\n\n<!--\n## What changes\n-->\n\n## Tests"), [
      'The body has no "## What changes" section.',
    ]);
  });

  it("does not count a heading inside a code fence, and counts one after it closes", () => {
    for (const fence of ["```", "~~~~"]) {
      const body = `Briefing.\n\n${fence}\n## What changes\n${fence}\n\n## Tests`;

      assert.deepEqual(prBodyProblems(body), ['The body has no "## What changes" section.'], fence);
    }

    assert.deepEqual(
      prBodyProblems("Briefing.\n\n```sh\nls\n```\n\n## What changes\n\n## Tests"),
      [],
    );
  });

  it("takes a closing hash run and trailing space on a heading", () => {
    assert.deepEqual(prBodyProblems("Briefing.\n\n## What changes ##\n\n## Tests  "), []);
  });

  it("fails the template as it comes, and passes it once the briefing is written", () => {
    assert.equal(prBodyProblems(template).length, 1);
    assert.deepEqual(prBodyProblems(`A panel now plays an animated GIF.\n\n${template}`), []);
  });
});
