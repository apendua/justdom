# Contributing to justdom

This file covers the repository's layout, working in it and releasing its packages. What justdom is
and how to use it is in the [README](README.md) and on [justdom.dev](https://justdom.dev).

## What is in the repository

- [`packages/`](packages) holds the packages. Besides the seven `justdom-*` packages in the README,
  it holds [`justdom-mirror`](packages/mirror), the half of `justdom-three` that follows the page
  and draws nothing, [`@apendua/sound`](packages/sound), [`@apendua/geometry`](packages/geometry)
  and [`@apendua/jsdom-env`](packages/jsdom-env), smaller packages the demos and the tests use, and
  the two private `@apendua/euclid-*` packages behind the Euclid demo.
- [`apps/`](apps) holds the demos, one folder each, and the slides of a talk on justdom
  ([`apps/slides`](apps/slides)), served beside them but not listed.
- [`site/`](site) is justdom.dev (see [The site](#the-site) below).
- [`bench/`](bench) holds the bundle-size benchmark behind
  [justdom.dev/bundle-size](https://justdom.dev/bundle-size), justdom's entry for
  [js-framework-benchmark](bench/js-framework-benchmark) with the results of running it, and what
  performance changes measured on a [Quest 3](bench/headset).
- [`docs/`](docs) holds the migration plan mentioned below.

All of this grew inside [apendua.dev](https://apendua.dev), the author's personal monorepo, as
`@apendua/signal`, `@apendua/justdom` and `@apendua/freedom` among others. In October 2026 the
packages and demos moved to this repository with their git history, under the names they are
published with. [`docs/migration-plan.md`](docs/migration-plan.md) records that move. The Pinball
demo came later, as a copy, so its history here starts with that copy.

## Setting up and building

[Rush](https://rushjs.io) drives the build. It installs itself, so nothing needs to be installed
globally:

```
node common/scripts/install-run-rush.js install
node common/scripts/install-run-rush.js build
```

- `install` also installs the pre-commit hook, which formats staged files with Prettier.
- `build` type-checks and tests every package and demo. It also type-checks the code blocks in the
  docs against the packages; [`site/README.md`](site/README.md#checking-the-code-blocks) says how.

## Large files

Git holds no sound or video. Every file with one of the endings in
[`media-types.mjs`](common/scripts/media-types.mjs) is in a public Cloudflare R2 bucket, served at
`https://media.justdom.dev`. A `media.json` in each project lists its files and the SHA-256 of each,
which is also the file's name in the bucket. [`common/scripts/media.mjs`](common/scripts/media.mjs)
moves them, with `curl`:

```
node common/scripts/media.mjs pull          # fetch what is missing or out of date
node common/scripts/media.mjs status        # list what is new or changed here
node common/scripts/media.mjs push          # send it off, and update media.json
node common/scripts/media.mjs drop <file>   # delete a file, and take it off media.json
```

`rush install` and `rush build` pull as well, so either one fetches what a fresh clone or another
branch needs. Both go on when a file cannot be fetched, and say which. Fetching needs no key, so a
fork builds as it is. It leaves a file you have changed alone, unless you add `--force`.

To add or replace a file:

1. Put it in place. Git ignores it, so `git status` does not show it.
2. Run `push`. It lists the file in `media.json`, leaves it on a `media/...` branch of its own, and
   prints a command.
3. Commit `media.json`, and run that command. It starts the
   [Upload media](.github/workflows/media.yml) workflow, which waits for a maintainer to approve,
   uploads the file and deletes the branch. Only that workflow has the bucket's key.
4. Run the pull request's checks again if they ran before the upload, since they fetch the file.

In a pull request from a fork, link to the file, and a maintainer does this. Never put the file on
the pull request's own branch. Nothing in the bucket is ever replaced or deleted, so an old commit
still builds.

Rush takes a build's inputs from Git. So a project whose builds are cached also names its sound and
video under `dependsOnAdditionalFiles` in its `config/rush-project.json`, as
[`apps/book`](apps/book/config/rush-project.json) does.

Images stay in Git, since most are small and change rarely. For one over 500 kB, add its path to
`.gitignore` and name it to `push`:

```
node common/scripts/media.mjs push apps/book/src/pictures/map.png
```

The "No large files" check reads every commit of a pull request, drafts too, and fails on any file
over 500 kB and on any sound or video. A file that a later commit removes still counts, since it
stays in the history, so rewrite the commit that added it. Commits from before 2027 have these files
in Git LFS, and may no longer find them there.

## The patch on three

`rush install` installs `three` with
[`common/pnpm-patches/three@0.185.1.patch`](common/pnpm-patches/three@0.185.1.patch), listed under
`globalPatchedDependencies` in
[`common/config/rush/pnpm-config.json`](common/config/rush/pnpm-config.json). It gives the cache of
every float uniform in three's `WebGLUniforms` an array literal of its own, so that storing a
changed matrix into it allocates nothing. Without it, every frame of the desk demo allocates about
38 kB in `setValueM4` alone. The same change is meant for three.js itself; drop the patch once a
three release has it.

The patch is for the demos and the tests here. Apps that install `justdom-three` from npm get their
`three` without it.

The patch names one exact version of three, so a bump of three cannot drop it silently: with the old
entry still listed, `rush update` stops with `ERR_PNPM_UNUSED_PATCH`. To bump three, carry the patch
over in this order:

1. Remove the `three@<old version>` entry from `globalPatchedDependencies`, and keep the old patch
   file to copy from.
2. Raise the `three` ranges in the `package.json` files and the `three` line in `globalOverrides` in
   the same `pnpm-config.json`, which keeps the whole tree on one copy of three.
3. Run `node common/scripts/install-run-rush.js update`, which installs the new three.
4. Run `node common/scripts/install-run-rush-pnpm.js patch three@<new version>`. `pnpm patch` takes
   only a version that is installed, which is why the steps above come first.
5. In the folder it prints, apply the old patch's change to `build/three.module.js`,
   `build/three.cjs` and `src/renderers/webgl/WebGLUniforms.js`.
6. Run the `patch-commit` command it printed, through `install-run-rush-pnpm.js`. It writes the new
   patch file and its entry.
7. Delete the old patch file.

`packages/three/src/threeUniformCache.test.js` fails when the installed three is not patched.

## The count gate

[`packages/three/src/elements/mirrorCounts.test.js`](packages/three/src/elements/mirrorCounts.test.js)
runs the 100-row list, the 100-card board and the 40-row full log of the mirror bench
(`packages/three/src/elements/mirror.bench.js`) as an ordinary test, so every build runs it. Both
are in `justdom-three` because what they count is a panel's whole cost, the mirror's reads and the
drawing they feed. Each case counts the reactive evaluations, the layout reads, the nodes marked
stale and the staleness checks one change costs a panel, which are exact on any machine, and checks
them against the `CEILINGS` table at the top of the file.

The test fails when a count goes over its ceiling, and also when it falls more than 5% under it. The
message names the case and the measured number. To update a ceiling:

- A count that went down is an improvement. Write the new number into `CEILINGS` in the same pull
  request, so that a later change cannot spend the saving without anyone seeing.
- A count that went up is either a bug or a cost the change means to pay. If it is meant, raise the
  ceiling and say in the pull request what the change costs and why.

A bump of jsdom, Node or another dependency the counts run through can move a count with no change
to the package. Update the ceiling the same way, and name the bump in the pull request.

## The mirror's model test

[`packages/mirror/src/elements/mirror.model.test.js`](packages/mirror/src/elements/mirror.model.test.js)
builds random small pages, has a mirror follow each as a portal's does, makes random writes to it
(attributes, classes, inline styles, nodes inserted, removed and moved, stylesheets rewritten), and
after every step checks every style a reader holds against `getComputedStyle` asked afresh. It runs
with the unit tests, against jsdom, with a new seed each time.
`node packages/mirror/bench/mirrorModel.browser.mjs` runs the same scenarios in Chromium, where the
cascade is a real one, and the `Mirror model` workflow runs that on a pull request that touches the
mirror.

A failure prints the scenario, shrunk, and the `MIRROR_SEED` and `MIRROR_PATH` that repeat it. It is
one of three things:

- The mirror is wrong. Fix it, and add the scenario to `FOLLOWED` in
  `packages/mirror/src/test/mirrorModel/corpus.js`, so that it runs on every build from then on.
- The scenario does something the reference lists as not followed, which the generator should not
  have drawn. Put it behind a feature in `packages/mirror/src/test/mirrorModel/arbitraries.js`, off
  by default, with a case in `NOT_FOLLOWED`.
- The mirror is wrong and the fix is not for this pull request. Put it behind a feature too, with a
  case in `FOUND`, which fails the day the mirror gets it right.

A change that makes the mirror follow something new turns that feature on for good, and moves its
case to `FOLLOWED`.

## Change files

A change to a published package needs a change file, and CI checks for one with
`rush change --verify`. Write it with:

```
node common/scripts/install-run-rush.js change
```

## Pull requests

A pull request body opens with a briefing: one to three plain sentences, as its own first paragraph,
on what the pull request changes for someone using what it touches. A feed of pull request previews
shows that paragraph, cut to 280 characters, beside each preview link, so it has to make sense
without the rest of the body. Then the body says where the pull request sits in its stack, or that
it is not stacked, and has a `## What changes` and a `## Tests` section, with a `## Stack` list when
it is stacked.

[`.github/pull_request_template.md`](.github/pull_request_template.md) is that shape. GitHub fills
it in only for a pull request opened in the web form, so one opened through the API or `gh` writes
the body into its headings by hand. The `Pull request body` check
([`pr-body.yml`](.github/workflows/pr-body.yml)) fails a body without the briefing or either
section. It runs on drafts and again when the description is edited, so fix the description rather
than push. A leading byline, a one-line paragraph wholly in italics such as `_Requested by …_`, is
skipped. [`common/scripts/check-pr-body.mjs`](common/scripts/check-pr-body.mjs) has the rules. The
feed reads bodies by the same rules, so a change to them is a change to the feed as well.

## Package scripts

A script that calls another script spells it `npm run --loglevel=warn <name>`. npm 12 prints the
banner of every `npm run` as an `npm notice` line on stderr, and Rush counts any stderr output as a
warning, which fails `rush build` and so the release script. The flag hides those notices and keeps
npm's warnings.

## The site

[`site/`](site) is justdom.dev, built with VitePress and deployed to GitHub Pages on every push to
`develop`. [`site/README.md`](site/README.md) says how to work on it.

## Releasing

Publishing runs by hand, from the maintainer's machine, because npm asks the account's second factor
on every publish. GitHub Actions only prepares it.

1. Every push to `develop` that adds change files runs `.github/workflows/release.yml`. It applies
   them with `rush version --bump` and opens or updates the `release/version-bump` pull request.
2. Merge that pull request. CI does not build it (`ci.yml` skips the `release/version-bump` branch),
   since it only rewrites versions and changelogs.
3. Publish from an up-to-date `develop`:

```
node common/scripts/install-run-rush.js install
npm login --registry https://registry.npmjs.org/
node common/scripts/publish.mjs --dry-run
node common/scripts/publish.mjs
```

`--dry-run` only lists what is on npm and what would be published.

### What the publish script does

[`common/scripts/publish.mjs`](common/scripts/publish.mjs), in order:

1. Runs `npm whoami` against registry.npmjs.org, and stops with the command to log in again if npm
   is not logged in there.
2. Checks that the checkout is a clean, up-to-date `develop`. `--dry-run` skips this step and the
   next.
3. Builds the `publishable` version policy.
4. Asks npm about each package's exact version, and publishes the ones npm does not have yet with
   `pnpm publish`, which turns each `workspace:` range into a version range (see below).
5. Tags each published package as `<package>_v<version>`, and pushes those tags at the end.

### Ranges between the packages

A published package names the others it needs, in `dependencies` or `peerDependencies`, as
`workspace:^`. `pnpm publish` turns that into a caret range on the version in the workspace at
publish time. For example, `justdom-three-ui` 0.4.2 asks for `justdom-three` `^0.34.0` and
`justdom-signal` `^1.3.0`. An app can then take a patch of `justdom-three`, or a minor of
`justdom-signal`, without waiting for a new `justdom-three-ui`. A caret on a `0.x` version stops at
the next minor, the place semver keeps for breaking changes before 1.0.

`workspace:*` would publish the exact version instead, and an app with any other version of a peer
then gets a peer warning, or a second copy of a dependency. `devDependencies` and the apps keep
`workspace:*`, since npm never resolves them.

`rush version --bump` leaves `workspace:^` as written. It still bumps a package by a patch when a
package it depends on gets a new version, so the floor of the published range moves up with each
release. Rush finds those dependents through `dependencies` and `devDependencies` only, never
`peerDependencies`, so every peer on another package here also needs its `workspace:*` twin in
`devDependencies`. Without the twin, the package is not bumped and keeps publishing a stale floor.

### Logging in to npm

The script uses your own `npm login`, which has to name the registry: a plain `npm login` logs in to
the registry your `~/.npmrc` sets.

A login session expires, and npm keeps sending the expired token. The registry then hides the
package from it, and the upload fails with a 404 that reads as a missing package. That is why the
script runs `npm whoami` before the build: it answers an expired token with 401 and a missing one
with `ENEEDAUTH`.

A login session does not bypass the second factor, so npm asks for it once for each package it
uploads.

### When a publish stops partway

- Run the script again. It skips what is already on npm.
- A version that npm put into staged publishing is not on npm until you approve it on npmjs.com.
  Approve what is staged before you run the script again, or it tries to publish that version a
  second time.
- If a `pnpm publish` fails after npm took the upload, the rerun skips that version without tagging
  it. Tag it by hand as `<package>_v<version>`.

### Why not `rush publish` or a token

The script replaces `rush publish`, which the first release used. Rush ran npm with a home directory
of its own, so the login had to be copied into an environment variable, and it read
`npm view <name> time --json` as an object. npm 11 prints an array there, so Rush saw no published
versions and tried to publish over them.

Do not switch to a granular access token with **Bypass two-factor authentication**. From January
2027 npm stops such tokens from publishing directly: they can only stage a version, which a
maintainer then approves with the second factor.

### Repository setting

The Release workflow opens its pull request with `GITHUB_TOKEN`, which works only once **Allow
GitHub Actions to create and approve pull requests** is ticked under Settings → Actions → General.
