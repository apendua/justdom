// Tests for media.mjs, run by ci.yml, against a stand-in for the bucket:
//
//   node --test common/scripts/media.test.mjs
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./media.mjs", import.meta.url));
const SONG = "app/src/song.mp3";

/** What the bucket holds, and the method and headers of each request to it. */
const objects = new Map();
const requests = [];
const server = createServer((request, response) => {
  const key = request.url.split("/").at(-1);
  requests.push({ method: request.method, headers: request.headers });
  const chunks = [];
  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", () => {
    if (request.method === "PUT") objects.set(key, Buffer.concat(chunks));
    response.statusCode = objects.has(key) ? 200 : 404;
    response.end(request.method === "GET" ? objects.get(key) : undefined);
  });
});

let url;
let repo;

const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" });
const write = (path, text) => {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
};
const read = (path) => readFileSync(join(repo, path), "utf8");
const list = () => JSON.parse(read("app/media.json"));
const commit = () => {
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "x");
};

/** Runs the script, without blocking the server that is in this process. */
const media = (args, env = {}) =>
  new Promise((done) => {
    const options = {
      cwd: repo,
      env: {
        ...process.env,
        MEDIA_URL: url,
        R2_ENDPOINT: url,
        R2_ACCOUNT_ID: "account",
        R2_ACCESS_KEY_ID: "id",
        R2_SECRET_ACCESS_KEY: "secret",
        ...env,
      },
    };
    execFile("node", [script, ...args], options, (error, stdout, stderr) => {
      done({ code: error?.code ?? 0, output: `${stdout}${stderr}` });
    });
  });

before(async () => {
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  url = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

beforeEach(() => {
  objects.clear();
  requests.length = 0;
  if (repo) rmSync(repo, { recursive: true });
  repo = mkdtempSync(join(tmpdir(), "media-test-"));
  git("init", "-q");
  write(".gitignore", "*.mp3\n*.mp4\ndist\n");
  write("app/package.json", "{}");
  commit();
});
after(() => rmSync(repo, { recursive: true }));

describe("media.mjs", () => {
  it("uploads a new file once, lists it, and leaves out build output", async () => {
    write(SONG, "one");
    write("app/dist/song.mp3", "one");
    const status = await media(["status"]);
    assert.equal(status.code, 1);
    assert.match(status.output, /^new: app\/src\/song\.mp3\nGit/u);

    assert.equal((await media(["push"])).code, 0);
    assert.deepEqual(Object.keys(list()), ["src/song.mp3"]);
    assert.deepEqual([...objects.values()].map(String), ["one"]);
    const sent = requests.at(-1);
    assert.equal(sent.headers["content-type"], "audio/mpeg");
    assert.match(sent.headers.authorization, /^AWS4-HMAC-SHA256 /u);

    assert.equal((await media(["status"])).code, 0);
    await media(["push", SONG]);
    assert.equal(requests.filter(({ method }) => method === "PUT").length, 1);
  });

  it("fetches what is missing or out of date, and not what was changed here", async () => {
    write(SONG, "one");
    await media(["push"]);
    commit();
    write(SONG, "two");
    await media(["push"]);
    git("checkout", "-q", "app/media.json");
    assert.equal((await media(["pull"])).code, 0);
    assert.equal(read(SONG), "one");

    rmSync(join(repo, SONG));
    await media(["pull"]);
    assert.equal(read(SONG), "one");

    write(SONG, "mine");
    const pulled = await media(["pull"]);
    assert.equal(pulled.code, 0);
    assert.match(pulled.output, /was changed here/u);
    assert.equal(read(SONG), "mine");
    await media(["pull", "--force"]);
    assert.equal(read(SONG), "one");
  });

  it("removes a file that its list no longer names, and says where it is", async () => {
    write(SONG, "one");
    await media(["push"]);
    rmSync(join(repo, "app/media.json"));
    const pulled = await media(["pull"]);
    assert.equal(existsSync(join(repo, SONG)), false);
    assert.ok(pulled.output.includes([...objects.keys()][0]));
  });

  it("keeps a missing file listed until it is dropped", async () => {
    write(SONG, "one");
    await media(["push"]);
    const listed = read("app/media.json");
    rmSync(join(repo, SONG));
    assert.equal((await media(["status"])).code, 0);
    await media(["push"]);
    assert.equal(read("app/media.json"), listed);
    await media(["pull"]);
    assert.equal(read(SONG), "one");

    assert.equal((await media(["drop", "app/src/other.mp3"])).code, 1);
    assert.equal((await media(["drop", SONG])).code, 0);
    assert.equal(existsSync(join(repo, SONG)), false);
    assert.equal(existsSync(join(repo, "app/media.json")), false);
  });

  it("sends nothing when one of the files is in no project", async () => {
    write(SONG, "one");
    write("song.mp3", "two");
    const pushed = await media(["push"]);
    assert.equal(pushed.code, 1);
    assert.match(pushed.output, /song\.mp3 is in no project/u);
    assert.equal(objects.size, 0);
  });

  it("refuses a list that names a file elsewhere or a hash that is none", async () => {
    const hash = "0".repeat(64);
    for (const entry of [
      { "../../x.mp3": hash },
      { "/x.mp3": hash },
      { "x.mp3": `${hash}\nurl` },
    ]) {
      write("app/media.json", JSON.stringify(entry));
      const pulled = await media(["pull"]);
      assert.equal(pulled.code, 1);
      assert.match(pulled.output, /has an entry that cannot be/u);
    }
    assert.equal(requests.length, 0);
  });

  it("fails when the bucket lacks a file or serves another", async () => {
    write(SONG, "one");
    await media(["push"]);
    rmSync(join(repo, SONG));
    const [key] = objects.keys();
    objects.set(key, Buffer.from("other"));
    assert.equal((await media(["pull"])).code, 1);
    objects.clear();
    const pulled = await media(["pull"]);
    assert.equal(pulled.code, 1);
    assert.match(pulled.output, /Could not fetch[^]*app\/src\/song\.mp3/u);
    assert.equal(existsSync(join(repo, SONG)), false);
  });

  it("asks for the keys, and lists nothing without them", async () => {
    write(SONG, "one");
    const pushed = await media(["push"], { R2_SECRET_ACCESS_KEY: "" });
    assert.equal(pushed.code, 1);
    assert.match(pushed.output, /set R2_SECRET_ACCESS_KEY\./u);
    assert.equal(existsSync(join(repo, "app/media.json")), false);
  });

  it("finds media in any commit since the base, but lets an LFS pointer go", async () => {
    const base = git("rev-parse", "HEAD").trim();
    write(SONG, "version https://git-lfs.github.com/spec/v1");
    git("add", "-f", SONG);
    commit();
    assert.equal((await media(["check", base])).code, 1, "at the tip");
    git("rm", "-q", "--cached", SONG);
    commit();
    assert.equal((await media(["check", base])).code, 0);

    write(SONG, "x".repeat(2000));
    git("add", "-f", SONG);
    commit();
    git("rm", "-q", SONG);
    commit();
    const checked = await media(["check", base]);
    assert.equal(checked.code, 1);
    assert.match(checked.output, /song\.mp3 was committed to Git/u);
  });
});
