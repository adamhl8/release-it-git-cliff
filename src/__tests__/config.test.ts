import { expect, it, setDefaultTimeout } from "bun:test"
import path from "node:path"

import { makeTempDir } from "@adamhl8/configs/test"
import bun from "bun"

import { createRepo } from "#__tests__/utils.ts"

setDefaultTimeout(30_000)

const createRepoWithCliffOutput = async () => {
  const tempDir = await makeTempDir()
  const cliffOutputPath = path.join(tempDir, "cliff-output.md")
  await bun.write(cliffOutputPath, "untouched")
  const configPath = path.join(tempDir, "cliff.toml")
  await bun.write(configPath, `[changelog]\noutput = "${cliffOutputPath}"\n`)

  const { run } = await createRepo({
    releaseItOptions: {
      // Put `${changelog}` in `commitMessage` so a test can read it.
      // oxlint-disable-next-line no-template-curly-in-string - release-it expands `${changelog}` in `commitMessage`
      git: { commitMessage: "${changelog}" },
      plugins: { "release-it-git-cliff": { config: configPath, output: "CHANGELOG.md" } },
    },
  })
  await run`git commit --allow-empty -m ${"feat: add a feature"}`

  return { run, cliffOutputPath }
}

it("uses a config file from a path", async () => {
  const configPath = path.join(await makeTempDir(), "cliff.toml")
  await bun.write(configPath, '[git]\nconventional_commits = true\n\n[bump]\ncustom_major_increment_regex = "docs"\n')
  const { run } = await createRepo({
    releaseItOptions: { plugins: { "release-it-git-cliff": { config: configPath } } },
  })
  await run`git commit --allow-empty -m ${"docs: update docs"}`

  const { stdout } = await run`release-it --release-version`

  expect(stdout).toBe("2.0.0")
})

it("uses a built-in config by name", async () => {
  const { run } = await createRepo({
    releaseItOptions: { plugins: { "release-it-git-cliff": { config: "keepachangelog" } } },
  })
  // Use an unconventional commit because `keepachangelog` keeps it, and the other two configs drop it.
  await run`git commit --allow-empty -m ${"Update the readme"}`

  const { stdout } = await run`release-it --release-version`

  expect(stdout).toBe("1.0.1")
})

it("previews leave the file from git-cliff's own output setting alone", async () => {
  const { run, cliffOutputPath } = await createRepoWithCliffOutput()

  const { stdout: version } = await run`release-it --release-version`
  const { stdout: changelog } = await run`release-it --changelog`

  expect(version).toBe("1.1.0")
  expect(changelog).toContain("- Add a feature")
  expect(await bun.file(cliffOutputPath).text()).toBe("untouched")
})

it("a release leaves the file from git-cliff's own output setting alone", async () => {
  const { run, cliffOutputPath } = await createRepoWithCliffOutput()

  await run`release-it --ci`

  const { stdout: message } = await run`git log -1 --format=%B`
  const { stdout: changelog } = await run`git show HEAD:CHANGELOG.md`
  const { stdout: latestSection } = await run`release-it --changelog --no-increment`

  expect(message).toContain("- Add a feature")
  expect(changelog).toContain("- Add a feature")
  expect(latestSection).toContain("- Add a feature")
  expect(await bun.file(cliffOutputPath).text()).toBe("untouched")
})

it("shows git-cliff's error for an invalid changelog template", async () => {
  const { dir, run } = await createRepo()
  await bun.write(path.join(dir, "cliff.toml"), '[changelog]\nbody = "{{ missing.field }}"')
  await run`git commit -am ${"feat: add a feature"}`

  const { stderr, exitCode } = await run`release-it --changelog`.nothrow()

  expect(exitCode).toBe(1)
  // Match git-cliff's own wording, which an update could change.
  expect(stderr).toContain("`missing.field` not found in context")
})

it("shows git-cliff's error for an invalid tagPattern", async () => {
  const { run } = await createRepo({
    releaseItOptions: { plugins: { "release-it-git-cliff": { tagPattern: "^a@(" } } },
  })

  const { stderr, exitCode } = await run`release-it --release-version`.nothrow()

  expect(exitCode).toBe(1)
  // Match git-cliff's own wording, which an update could change.
  expect(stderr).toContain("regex parse error")
  expect(stderr).not.toContain("git-cliff isn't installed")
})
