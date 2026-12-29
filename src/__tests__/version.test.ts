import { expect, it, setDefaultTimeout } from "bun:test"

import { createRepo } from "#__tests__/utils.ts"

setDefaultTimeout(30_000)

it("--release-version prints git-cliff's bumped version", async () => {
  const { run } = await createRepo()
  await run`git commit --allow-empty -m ${"feat: add a feature"}`

  const { stdout } = await run`release-it --release-version`

  expect(stdout).toBe("1.1.0")
})

it("--increment overrides git-cliff's bumped version", async () => {
  const { run } = await createRepo()
  await run`git commit --allow-empty -m ${"fix: fix a bug"}`

  const { stdout } = await run`release-it --release-version --increment major`

  expect(stdout).toBe("2.0.0")
})

it("--preRelease with --increment defers to release-it", async () => {
  const { run } = await createRepo()
  await run`git commit --allow-empty -m ${"feat: add a feature"}`

  const { stdout } = await run`release-it --release-version --increment minor --preRelease=beta`

  expect(stdout).toBe("1.1.0-beta.0")
})

it("fails for --preRelease without --increment", async () => {
  const { run } = await createRepo()
  await run`git commit --allow-empty -m ${"feat: add a feature"}`

  const { stderr, exitCode } = await run`release-it --release-version --preRelease=beta`.nothrow()

  expect(exitCode).toBe(1)
  expect(stderr).toContain("git-cliff can't pick a prerelease version.")
})

it("--preRelease with --no-increment keeps the latest version", async () => {
  const { run } = await createRepo({ version: "1.1.0-beta.0" })
  await run`git commit --allow-empty -m ${"feat: add a feature"}`

  const { stdout } = await run`release-it --ci --no-increment --preRelease=beta`

  expect(stdout).toContain("currently at 1.1.0-beta.0")
})

it("fails when the latest version is a prerelease", async () => {
  const { run } = await createRepo({ version: "1.1.0-beta.0" })
  await run`git commit --allow-empty -m ${"feat: add a feature"}`

  const { stderr, exitCode } = await run`release-it --release-version`.nothrow()

  expect(exitCode).toBe(1)
  expect(stderr).toContain("The latest version 1.1.0-beta.0 is a prerelease")
})

it("fails when there are no releasable commits", async () => {
  const { run } = await createRepo()
  await run`git commit --allow-empty -m ${"chore: tidy up"}`

  const { stderr, exitCode } = await run`release-it --ci`.nothrow()

  expect(exitCode).toBe(1)
  expect(stderr).toContain("There is nothing to release: git-cliff found no commits that bump the version since 1.0.0.")
})

it("fails when there are no tags and package.json has a version", async () => {
  const { run } = await createRepo()
  await run`git tag -d 1.0.0`
  await run`git commit --allow-empty -m ${"feat: add a feature"}`

  const { stderr, exitCode } = await run`release-it --release-version`.nothrow()

  expect(exitCode).toBe(1)
  expect(stderr).toContain("git-cliff picked 0.1.0, which is lower than the current version 1.0.0.")
})

it("fails when package.json is ahead of the latest tag", async () => {
  const { run } = await createRepo()
  await run`npm version 2.0.0 --no-git-tag-version`
  await run`git commit -am ${"feat: add a feature"}`

  const { stderr, exitCode } = await run`release-it --release-version`.nothrow()

  expect(exitCode).toBe(1)
  expect(stderr).toContain("git-cliff picked 1.1.0, which is lower than the current version 2.0.0.")
})

it("fails when the current version's tag doesn't match tagPattern", async () => {
  const { run } = await createRepo({
    releaseItOptions: { plugins: { "release-it-git-cliff": { tagPattern: "^a@" } } },
  })
  await run`git tag a@0.9.0`
  await run`git commit --allow-empty -m ${"fix: fix a bug"}`

  const { stderr, exitCode } = await run`release-it --release-version`.nothrow()

  expect(exitCode).toBe(1)
  expect(stderr).toContain(
    "make sure the commit that released 1.0.0 has a tag. If you set `tagPattern`, the tag has to match it.",
  )
})

it("fails when no tag matches tagPattern", async () => {
  const { run } = await createRepo({
    releaseItOptions: { plugins: { "release-it-git-cliff": { tagPattern: "^a@" } } },
  })
  await run`git commit --allow-empty -m ${"feat: add a feature"}`

  const { stderr, exitCode } = await run`release-it --release-version`.nothrow()

  expect(exitCode).toBe(1)
  expect(stderr).toContain(
    "No tag matches git-cliff's tag pattern, so there is no version to bump. If 1.0.0 was already",
  )
})

it("--increment makes the first tag that matches tagPattern", async () => {
  const { run } = await createRepo({
    version: "0.0.0",
    releaseItOptions: {
      git: { tagName: `a@\${version}` },
      plugins: { "release-it-git-cliff": { tagPattern: "^a@" } },
    },
  })
  await run`git commit --allow-empty -m ${"feat: add a feature"}`

  await run`release-it --ci --increment minor`
  await run`git commit --allow-empty -m ${"fix: fix a bug"}`

  const { stdout: tags } = await run`git tag --list ${"a@*"}`
  const { stdout: nextVersion } = await run`release-it --release-version`

  expect(tags).toBe("a@0.1.0")
  expect(nextVersion).toBe("0.1.1")
})

it("shows git-cliff's error when the bumped version doesn't match tagPattern", async () => {
  const { run } = await createRepo({
    releaseItOptions: { plugins: { "release-it-git-cliff": { tagPattern: "^1" } } },
  })
  await run`git commit --allow-empty -m ${"feat!: change everything"}`

  const { stderr, exitCode } = await run`release-it --release-version`.nothrow()

  expect(exitCode).toBe(1)
  // Match git-cliff's own wording, which an update could change.
  expect(stderr).toContain("Next version (2.0.0) does not match the tag pattern")
})
