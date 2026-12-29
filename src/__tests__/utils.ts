import fs from "node:fs/promises"
import path from "node:path"

import { copyFixture, minimalEnv } from "@adamhl8/configs/test"
import bun from "bun"
import { toMerged } from "es-toolkit"

import fixtureConfig from "#__tests__/fixtures/repo/.release-it.json" with { type: "json" }
import fixturePackageJson from "#__tests__/fixtures/repo/package.json" with { type: "json" }

const ROOT = path.resolve(import.meta.dir, "../..")
const FIXTURE = path.resolve(import.meta.dir, "fixtures/repo")

// Add this repo's bins so release-it runs the git-cliff devDependency.
export const PATH = [path.join(ROOT, "node_modules/.bin"), process.env["PATH"]].join(path.delimiter)

const env = minimalEnv({
  PATH,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "test",
  GIT_COMMITTER_EMAIL: "test@example.com",
})

interface RepoOptions {
  /** The version in package.json and the initial tag. */
  version?: string
  tagPrefix?: string
  /** Merged into the fixture's release-it options. */
  releaseItOptions?: Record<string, unknown>
}

const writePackage = async (
  packageDir: string,
  packageJsonFields: Record<string, unknown>,
  releaseItOptions: Record<string, unknown>,
) => {
  const packageJson = toMerged(fixturePackageJson, packageJsonFields)
  await bun.write(path.join(packageDir, "package.json"), JSON.stringify(packageJson, undefined, 2))
  const config = toMerged(fixtureConfig, releaseItOptions)
  await bun.write(path.join(packageDir, ".release-it.json"), JSON.stringify(config, undefined, 2))
}

/**
 * Copies the fixture into a temp git repo with the packed plugin installed, tags `${tagPrefix}${version}`, and returns
 * the dir and a shell bound to it.
 */
export const createRepo = async ({ version = "1.0.0", tagPrefix = "", releaseItOptions = {} }: RepoOptions = {}) => {
  const { dir, run } = await copyFixture(FIXTURE, { packageRoot: ROOT, shell: { env } })
  // Link the release-it that was installed as the plugin's peer dependency.
  // This repo's own release-it would load the plugin from the working tree instead of the packed one.
  const peerBin = path.join(dir, "node_modules/release-it-git-cliff/node_modules/.bin/release-it")
  await fs.symlink(peerBin, path.join(dir, "node_modules/.bin/release-it"))

  await writePackage(dir, { version }, releaseItOptions)

  await run`git init -b main`
  await run`git add -A`
  await run`git commit -m ${"chore: initial commit"}`
  await run`git tag ${tagPrefix}${version}`

  return { dir, run }
}

const addMonorepoPackage = async (repoDir: string, name: string, version: string) => {
  const packageDir = path.join(repoDir, "packages", name)
  const releaseItOptions = {
    git: { tagName: `${name}@\${version}` },
    plugins: {
      "release-it-git-cliff": {
        output: "CHANGELOG.md",
        tagPattern: `^${name}@`,
        includePaths: [`packages/${name}/**`, "packages/shared/**"],
      },
    },
  }
  await writePackage(packageDir, { name, version }, releaseItOptions)
  return packageDir
}

/** Adds `a@1.0.0` and `b@2.0.0`, which both include `packages/shared`, to a repo from `createRepo`. */
export const createMonorepo = async () => {
  const { dir, run } = await createRepo()
  // Give `b` a different version so a test can tell when `a` bumps from the wrong tag.
  const dirA = await addMonorepoPackage(dir, "a", "1.0.0")
  const dirB = await addMonorepoPackage(dir, "b", "2.0.0")
  await run`git add -A`
  await run`git commit -m ${"chore: add packages"}`
  await run`git tag a@1.0.0`
  await run`git tag b@2.0.0`

  const commitChange = async (folder: "a" | "b" | "shared", message: string) => {
    await bun.write(path.join(dir, "packages", folder, "changes.txt"), message)
    await run`git add -A`
    await run`git commit -m ${message}`
  }

  return { dirA, dirB, run, commitChange }
}
