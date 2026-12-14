// The repository installs `three` with a patch,
// common/pnpm-patches/three@0.185.1.patch, that gives the cache of every
// float uniform an array literal of its own. V8 tracks the elements kind of
// arrays per literal, and three 0.185 makes every uniform's cache from one
// literal. Once a bool uniform's cache (isOrthographic is in every program)
// holds a boolean, every cache that literal makes after it holds generic
// elements, and each float stored in one is a new heap number: 16 for a mat4
// that changes, per program, per frame. These tests fail when the patch is
// not applied, such as after three is bumped and the patch is not carried
// over to the new version (`rush install` stops first, with
// ERR_PNPM_UNUSED_PATCH, when the patch names a version no longer installed).
//
// The three-range job in CI builds against other versions of three, which
// common/scripts/swap-three.mjs installs outside Rush and links in. Those
// carry no patch, so the tests skip there.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const uniformsUrl = import.meta.resolve("three/src/renderers/webgl/WebGLUniforms.js");
const build = new URL(".", import.meta.resolve("three"));
const skip = build.pathname.includes("/common/temp/node_modules/")
  ? false
  : `three at ${fileURLToPath(build)} is not the one Rush installed, so it has no patch`;

// Programs compiled one after the other, each with a bool and a mat4 as
// three's own shaders have, and each used before the next is compiled. V8
// starts to track a literal's elements kind only once the function holding it
// has run a few times, so one program or two would not show it.
// `%HasDoubleElements` needs `--allow-natives-syntax`, so this runs in a Node
// of its own.
const probe = `
const { WebGLUniforms } = await import(${JSON.stringify(uniformsUrl)});
const active = [
  { name: "isOrthographic", type: 0x8b56, size: 1 },
  { name: "modelViewMatrix", type: 0x8b5c, size: 1 },
];
const gl = {
  ACTIVE_UNIFORMS: 0x8b86,
  getProgramParameter: () => active.length,
  getActiveUniform: (program, i) => active[i],
  getUniformLocation: (program, name) => ({ name }),
  uniform1i() {},
  uniformMatrix4fv() {},
};
const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.5, 0, 0, 1];
let last;
for (let i = 0; i < 50; i++) {
  last = new WebGLUniforms(gl, {});
  last.setValue(gl, "isOrthographic", false);
  last.setValue(gl, "modelViewMatrix", { elements: matrix });
}
process.stdout.write(String(%HasDoubleElements(last.map.modelViewMatrix.cache)));
`;

test("a mat4 uniform's cache holds unboxed doubles after a bool uniform's", { skip }, () => {
  const out = execFileSync(
    process.execPath,
    ["--allow-natives-syntax", "--input-type=module", "--eval", probe],
    { encoding: "utf8" },
  );
  assert.equal(out, "true");
});

// The probe above can only reach three's sources: the bundles the apps load
// do not export WebGLUniforms, and use it only through a WebGL context. The
// one patch file changes the sources and both bundles, so this checks the
// bundles carry the same function.
test("the bundles carry the patched uniform cache", { skip }, () => {
  for (const bundle of ["three.module.js", "three.cjs"]) {
    const source = readFileSync(fileURLToPath(new URL(bundle, build)), "utf8");
    assert.ok(
      source.includes("this.cache = getSingularCache( activeInfo.type );"),
      `three's ${bundle} has no patched uniform cache`,
    );
  }
});
