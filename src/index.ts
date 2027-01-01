import process from "node:process"

import type { IncrementOptions } from "release-it"
import { Plugin } from "release-it"
import { isLessThan, isPrerelease } from "verkit"

const SEMVER_SUFFIX = /\d+\.\d+\.\d+(?:-[\d\-.A-Za-z]+)?(?:\+[\d\-.A-Za-z]+)?$/v
const EMPTY_CHANGELOG_TEXT = "No commits to list."

interface GitCliffOptions {
  /**
   * A path or built-in config name which is passed to git-cliff's `--config`. Omit it to let git-cliff find the config.
   * A path is relative to the folder release-it runs in.
   */
  config?: string
  /** A path to write the changelog to, relative to the folder release-it runs in. Omit it to write no file. */
  output?: string
  /** A regex for the tags that belong to this package, which is passed to git-cliff's `--tag-pattern`. */
  tagPattern?: string
  /** Globs for the files whose commits count, relative to the repo root. Each is passed to git-cliff's `--include-path`. */
  includePaths?: string | string[]
}

class GitCliff extends Plugin {
  declare protected readonly options: Readonly<GitCliffOptions>
  private version = ""

  public override async init() {
    try {
      // Run without the plugin's options because an invalid `tagPattern` or `includePaths` makes even `--version` fail.
      await this.exec(["git-cliff", "--version"], { options: { write: false } })
    } catch (error) {
      throw new Error("git-cliff isn't installed or isn't on PATH.", { cause: error })
    }

    // git-cliff's bump has no prerelease support.
    // Skip `--no-increment` runs because they keep the latest version, and `increment` is `false` there too.
    const { increment, isPreRelease } = this.config.getContext("version")
    if (this.config.isIncrement && !increment && isPreRelease) {
      throw new Error(
        `git-cliff can't pick a prerelease version. Pass an increment with --preRelease (e.g. "release-it -i minor --preRelease=beta").`,
      )
    }
  }

  // Despite the name, release-it calls this on every run that increments and takes the first version any plugin returns.
  public override async getIncrementedVersionCI({ latestVersion, increment }: IncrementOptions) {
    // Return nothing for an explicit `--increment` so the built-in version plugin handles it.
    if (increment) return

    // git-cliff only bumps the prerelease number from a prerelease, even for breaking changes.
    if (isPrerelease(latestVersion)) {
      throw new Error(
        `The latest version ${latestVersion} is a prerelease, and git-cliff can only bump its prerelease number. Pass an increment to release a stable version (e.g. "release-it -i minor").`,
      )
    }

    const bumpedTag = await this.getBumpedTag(latestVersion)
    // Return only the version because git-cliff returns a tag name and release-it adds the prefix from `git.tagName`.
    const version = SEMVER_SUFFIX.exec(bumpedTag)?.[0]
    if (!version) throw new Error(`git-cliff returned "${bumpedTag}", which doesn't end in a semver version.`)

    // git-cliff returns the current version when there's nothing to bump.
    // Throw because returning nothing makes the version plugin fall back to a patch bump.
    if (version === latestVersion) {
      throw new Error(
        `There is nothing to release: git-cliff found no commits that bump the version since ${latestVersion}.`,
      )
    }
    // git-cliff bumps from the latest tag, and release-it's `latestVersion` comes from package.json when it has one.
    if (isLessThan(version, latestVersion)) {
      throw new Error(
        `git-cliff picked ${version}, which is lower than the current version ${latestVersion}. git-cliff bumps from the latest git tag it can use, so make sure the commit that released ${latestVersion} has a tag. If you set \`tagPattern\`, the tag has to match it.`,
      )
    }

    return version
  }

  public override async getChangelog() {
    const changelog = await this.generateSection()
    // Return a sentence for an empty section because release-it uses the git plugin's commit list when this is empty.
    return changelog || EMPTY_CHANGELOG_TEXT
  }

  public override bump(version: string) {
    this.version = version
  }

  // Generate here instead of in `bump` because the git plugin sets `tagName` in its `bump`, which runs after ours.
  public override async beforeRelease() {
    // Fall back to the version when no git plugin set a tag name (e.g. `git: false`).
    const tag = this.config.getContext("tagName") ?? this.version

    // GitHub and GitLab use `changelog` as the release notes when `releaseNotes` is unset.
    const changelog = await this.generateSection(tag)
    this.config.setContext({ changelog })

    const { output } = this.options
    // Skip the file on a `--no-increment` rerun because the release already wrote it.
    // Passing `--tag` for an existing tag duplicates its section when there are newer commits.
    if (!output || !this.config.isIncrement) return
    await this.execGitCliff(["--tag", tag], { output })
    // Stage the file because the git plugin only stages tracked files unless `addUntrackedFiles` is set.
    await this.exec(["git", "add", "--", output])
  }

  private async getBumpedTag(latestVersion: string) {
    try {
      return await this.execGitCliff(["--bumped-version"])
    } catch (error) {
      // Match the warning that git-cliff prints before it fails because no tag matches its tag pattern.
      // An update could change the wording, and then git-cliff's own error shows.
      const hasNoMatchingTag = error instanceof Error && error.message.includes("No releases found")
      if (!hasNoMatchingTag) throw error

      throw new Error(
        `No tag matches git-cliff's tag pattern, so there is no version to bump. If ${latestVersion} was already released, tag the commit that released it with a name that matches the pattern. Otherwise, pass an increment for the first release (e.g. "release-it -i minor").`,
        { cause: error },
      )
    }
  }

  private async generateSection(tag?: string) {
    const tagArgs = tag ? ["--tag", tag] : []
    // Use `--latest` on a `--no-increment` rerun because HEAD is already tagged, so `--unreleased` finds no commits.
    const range = this.config.isIncrement ? ["--unreleased", tagArgs] : ["--latest"]
    // Strip the header and footer because they don't belong in a preview or release notes.
    const args = [range, "--strip", "all"].flat(2 /* flatten our nested arg arrays */)
    // Hide git-cliff's logs because `exec` returns stderr when stdout is empty.
    // Hide Node's warnings too because git-cliff's npm package starts it with Node.
    return this.execGitCliff(args, { env: { ...process.env, RUST_LOG: "error", NODE_NO_WARNINGS: "1" } })
  }

  private async execGitCliff(
    args: string[],
    { output, env = process.env }: { output?: string; env?: NodeJS.ProcessEnv } = {},
  ) {
    const { config, tagPattern, includePaths } = this.options
    const optionArgs = [
      config ? ["--config", config] : [],
      tagPattern ? ["--tag-pattern", tagPattern] : [],
      [includePaths].flat().flatMap((includePath) => (includePath ? ["--include-path", includePath] : [])),
    ].flat()
    // Pass `-` for stdout because git-cliff writes to the `output` in its own config when `--output` is omitted.
    const outputArgs = ["--output", output ?? "-"]
    // Set `write` only when writing a file so the read-only runs still happen in `--dry-run`.
    return this.exec(["git-cliff", ...optionArgs, ...args, ...outputArgs], {
      options: { write: output !== undefined, env },
    })
  }
}

// oxlint-disable-next-line import/no-default-export - release-it loads a plugin from the module's default export
export default GitCliff
