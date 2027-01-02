import assert from "node:assert/strict";
import { test } from "node:test";
import { demoLinks, demoOrder, readmeSummary, repositoryUrl, rewriteLinks } from "./pages.mjs";

const pages = new Map([
  ["packages/signal", "/packages/signal"],
  ["packages/three", "/packages/three"],
]);
/** @type {Record<string, "file" | "directory">} */
const tree = {
  "packages/jsdom-env": "directory",
  "packages/three/src/render.js": "file",
  LICENSE: "file",
};
const lookup = (/** @type {string} */ path) => tree[path];
const rewrite = (/** @type {string} */ markdown) =>
  rewriteLinks(markdown, { from: "packages/core", pages, lookup });

test("a link to a package with a page goes to that page, anchor kept", () => {
  assert.equal(rewrite("[signal](../signal)").markdown, "[signal](/packages/signal)");
  assert.equal(rewrite("[a](../three#layers)").markdown, "[a](/packages/three#layers)");
  assert.equal(rewrite("[a](../signal/README.md)").markdown, "[a](/packages/signal)");
  assert.equal(rewrite("[`signal`](../signal)").markdown, "[`signal`](/packages/signal)");
});

test("any other relative link goes to GitHub, as a tree or a blob", () => {
  assert.equal(
    rewrite("[env](../jsdom-env)").markdown,
    `[env](${repositoryUrl}/tree/develop/packages/jsdom-env)`,
  );
  assert.equal(
    rewrite("[l](../../LICENSE)").markdown,
    `[l](${repositoryUrl}/blob/develop/LICENSE)`,
  );
  assert.equal(
    rewrite("[r](../three/src/render.js)").markdown,
    `[r](${repositoryUrl}/blob/develop/packages/three/src/render.js)`,
  );
});

test("an image goes to the raw file, even in a package with a page", () => {
  const result = rewriteLinks("![x](./shot.png)", {
    from: "packages/three",
    pages,
    lookup: () => "file",
  });
  assert.equal(result.markdown, `![x](${repositoryUrl}/raw/develop/packages/three/shot.png)`);
});

test("absolute links, anchors and links in code are left alone", () => {
  const markdown = [
    "[w](https://rushjs.io) [a](#usage) [r](/guide/)",
    "`[c](../signal)`",
    "```",
    "[c](../signal)",
    "```",
  ].join("\n");
  assert.equal(rewrite(markdown).markdown, markdown);
});

test("a link to a file not in the repository is reported", () => {
  const result = rewrite("[g](../../docs/signal-user-guide.md) [s](../signal)");
  assert.deepEqual(result.missing, ["docs/signal-user-guide.md"]);
});

test("a summary is the title and the first paragraph, links taken out", () => {
  const readme = "# Desk\n\nA desk drawn in\n[HTML](./x) and CSS.\n\nMore.\n";
  assert.deepEqual(readmeSummary(readme), {
    title: "Desk",
    summary: "A desk drawn in HTML and CSS.",
  });
});

test("a recorded demo shows its page clip, a looping video beside its still, linked to the demo", () => {
  const demo = { slug: "desk", title: 'The "Desk"', folder: "apps/desk", headset: false };
  const links = `<a href="/demos/desk/" target="_self">Open the demo</a> · [Source](${repositoryUrl}/tree/develop/apps/desk)`;
  assert.deepEqual(demoLinks(demo, { page: false, headset: false }), [links, ""]);
  assert.deepEqual(demoLinks(demo, { page: true, headset: false }), [
    '<figure class="demo-clip"><a href="/demos/desk/" target="_self">' +
      '<video src="/screenshots/demos/desk.mp4" poster="/screenshots/demos/desk.webp" ' +
      'aria-label="The &quot;Desk&quot; as a page" width="1280" height="800" ' +
      "autoplay muted loop playsinline></video>" +
      '<img src="/screenshots/demos/desk.webp" alt="The &quot;Desk&quot; as a page" ' +
      'width="1280" height="800" loading="lazy"></a>' +
      "<figcaption>As a page</figcaption></figure>",
    "",
    links,
    "",
  ]);
});

test("a demo that draws a headset session links to it under the emulator, in a new tab", () => {
  const demo = { slug: "euclid", title: "Euclid", folder: "apps/euclid", headset: true };
  assert.deepEqual(demoLinks(demo, { page: false, headset: false }), [
    '<a href="/demos/euclid/" target="_self">Open the demo</a> · ' +
      '<a href="/demos/euclid/?emulator" target="_blank" rel="noopener">Play in a tab with an emulated headset</a> · ' +
      `[Source](${repositoryUrl}/tree/develop/apps/euclid)`,
    "",
  ]);
});

test("a further page of a demo has a line of its own under the demo's links", () => {
  const pages = [{ path: "long/", title: "A long one" }];
  const demo = { slug: "euclid", title: "Euclid", folder: "apps/euclid", headset: true, pages };
  const recorded = { page: false, headset: false };
  const line = 'A long one: <a href="/demos/euclid/long/" target="_self">Open the page</a>';
  const emulated =
    ' · <a href="/demos/euclid/long/?emulator" target="_blank" rel="noopener">' +
    "Play in a tab with an emulated headset</a>";
  assert.deepEqual(demoLinks(demo, recorded).slice(2), [line + emulated, ""]);
  assert.deepEqual(demoLinks({ ...demo, headset: false }, recorded).slice(2), [line, ""]);
});

test("a recorded headset clip follows the page clip and opens the demo under the emulator", () => {
  const demo = { slug: "euclid", title: "Euclid", folder: "apps/euclid", headset: true };
  const lines = demoLinks(demo, { page: true, headset: true });
  assert.equal(lines.length, 6);
  assert.match(lines[0], /^<figure class="demo-clip"><a href="\/demos\/euclid\/" target="_self">/);
  assert.match(lines[0], /<video src="\/screenshots\/demos\/euclid\.mp4"/);
  assert.equal(
    lines[2],
    '<figure class="demo-clip"><a href="/demos/euclid/?emulator" target="_blank" rel="noopener">' +
      '<video src="/screenshots/demos/euclid.headset.mp4" poster="/screenshots/demos/euclid.headset.webp" ' +
      'aria-label="Euclid in the emulated headset" width="1280" height="800" ' +
      "autoplay muted loop playsinline></video>" +
      '<img src="/screenshots/demos/euclid.headset.webp" alt="Euclid in the emulated headset" ' +
      'width="1280" height="800" loading="lazy"></a>' +
      "<figcaption>In the emulated headset</figcaption></figure>",
  );
});

test("a demo with only a headset clip shows that one alone", () => {
  const demo = { slug: "castle", title: "Castle", folder: "apps/castle", headset: true };
  const [clip, , links] = demoLinks(demo, { page: false, headset: true });
  assert.match(clip, /castle\.headset\.mp4/);
  assert.doesNotMatch(clip, /castle\.mp4/);
  assert.match(links, /^<a href="\/demos\/castle\/" target="_self">Open the demo/);
});

test("Desk leads the demos and the rest follow by title", () => {
  const demos = [
    { slug: "todo", title: "Todo App" },
    { slug: "desk", title: "Desk" },
    { slug: "castle", title: "Castle" },
    { slug: "euclid", title: "Euclid" },
  ];
  assert.deepEqual(
    demos.sort(demoOrder).map((demo) => demo.slug),
    ["desk", "castle", "euclid", "todo"],
  );
});
