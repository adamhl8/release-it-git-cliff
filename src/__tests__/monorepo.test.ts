import { expect, it, setDefaultTimeout } from "bun:test"

import { createMonorepo } from "#__tests__/utils.ts"

setDefaultTimeout(30_000)

it("tagPattern bumps from the package's own tag", async () => {
  const { dirA, run, commitChange } = await createMonorepo()
  await commitChange("a", "fix: fix a")

  const { stdout } = await run`release-it --release-version`.cwd(dirA)

  expect(stdout).toBe("1.0.1")
})

it("tagPattern keeps commits from before another package's release", async () => {
  const { dirA, dirB, run, commitChange } = await createMonorepo()
  await commitChange("shared", "fix: fix shared")
  await run`release-it --ci`.cwd(dirB)

  const { stdout } = await run`release-it --changelog`.cwd(dirA)

  expect(stdout).toContain("- fix shared")
})

it("includePaths counts only commits in those paths", async () => {
  const { dirA, run, commitChange } = await createMonorepo()
  await commitChange("shared", "fix: fix shared")
  await commitChange("b", "feat: add to b")

  const { stdout: version } = await run`release-it --release-version`.cwd(dirA)
  const { stdout: changelog } = await run`release-it --changelog`.cwd(dirA)

  expect(version).toBe("1.0.1")
  expect(changelog).toContain("- fix shared")
  expect(changelog).not.toContain("- add to b")
})

it("includePaths accepts one path from the command line", async () => {
  const { dirA, run, commitChange } = await createMonorepo()
  await commitChange("a", "fix: fix a")
  await commitChange("shared", "feat: add to shared")
  const includePathsArg = "--plugins.release-it-git-cliff.includePaths=packages/a/**"

  const { stdout: version } = await run`release-it --release-version ${includePathsArg}`.cwd(dirA)
  const { stdout: changelog } = await run`release-it --changelog ${includePathsArg}`.cwd(dirA)

  expect(version).toBe("1.0.1")
  expect(changelog).toContain("- fix a")
  expect(changelog).not.toContain("- add to shared")
})

it("an empty includePaths counts commits in the package's folder", async () => {
  const { dirA, run, commitChange } = await createMonorepo()
  await commitChange("a", "fix: fix a")
  await commitChange("shared", "feat: add to shared")
  const emptyArg = "--plugins.release-it-git-cliff.includePaths="

  const { stdout: versionGivenOnce } = await run`release-it --release-version ${emptyArg}`.cwd(dirA)
  // Pass the option twice because release-it turns that into a list.
  const { stdout: versionGivenTwice } = await run`release-it --release-version ${emptyArg} ${emptyArg}`.cwd(dirA)

  expect(versionGivenOnce).toBe("1.0.1")
  expect(versionGivenTwice).toBe("1.0.1")
})

it("writes only the package's own releases to the output file", async () => {
  const { dirA, dirB, run, commitChange } = await createMonorepo()
  await commitChange("b", "feat: add to b")
  await run`release-it --ci`.cwd(dirB)
  await commitChange("a", "feat: add to a")
  await commitChange("shared", "fix: fix shared")

  await run`release-it --ci`.cwd(dirA)

  const { stdout: changelog } = await run`git show HEAD:packages/a/CHANGELOG.md`

  expect(changelog).toContain("## a@1.1.0")
  expect(changelog).toContain("- add to a")
  expect(changelog).toContain("- fix shared")
  expect(changelog).not.toContain("b@")
  expect(changelog).not.toContain("- add to b")
})

it("--no-increment uses the package's latest release after another package's release", async () => {
  const { dirA, dirB, run, commitChange } = await createMonorepo()
  await commitChange("shared", "feat: add to shared")
  await run`release-it --ci`.cwd(dirA)
  await run`release-it --ci`.cwd(dirB)

  const { stdout } = await run`release-it --changelog --no-increment`.cwd(dirA)

  expect(stdout).toContain("## a@1.1.0")
  expect(stdout).toContain("- add to shared")
})
