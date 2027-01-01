# release-it-git-cliff

[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![npm version](https://img.shields.io/npm/v/release-it-git-cliff.svg)](https://www.npmjs.com/package/release-it-git-cliff)

A [release-it](https://github.com/release-it/release-it) plugin that uses [git-cliff](https://git-cliff.org) to pick the next version and generate your changelog.

---

<!-- toc -->

- [Installation](#installation)
- [Usage](#usage)
  - [Options](#options)
  - [Formatting the changelog file](#formatting-the-changelog-file)
  - [Release notes](#release-notes)
  - [Tag names](#tag-names)
  - [Monorepos](#monorepos)
- [Limitations](#limitations)

<!-- tocstop -->

## Installation

```sh
bun add -D release-it-git-cliff
# or: npm install -D release-it-git-cliff
```

## Usage

Add the plugin to your release-it config:

```jsonc
// .release-it.json
{
  "plugins": {
    "release-it-git-cliff": {
      "output": "CHANGELOG.md",
    },
  },
}
```

Then run release-it as usual:

```sh
release-it
```

On each release, the plugin:

1. Asks git-cliff for the next version based on your commits.
   - If you pass an increment (e.g. `release-it -i major`), that's used instead.
2. Generates the changelog section for the release and sets it as `${changelog}`, which release-it uses for the GitHub/GitLab release notes.
3. Writes the full changelog to `output` (if set) and stages it, so it's included in the release commit.

You can preview the next version and its changelog section without releasing anything:

```sh
release-it --release-version # prints the next version
release-it --changelog # prints the unreleased changelog section
```

### Options

```jsonc
{
  "plugins": {
    "release-it-git-cliff": {
      "config": "cliff.toml", // (default: git-cliff's own lookup) A path to a git-cliff config file or the name of a built-in config (e.g. "keepachangelog"). A path is relative to the folder release-it runs in. Passed to git-cliff's `--config`.
      "output": "CHANGELOG.md", // (default: none) The path to write the changelog to. Relative to the folder release-it runs in. If omitted, no file is written.
      "tagPattern": "^my-package@", // (default: git-cliff's `tag_pattern`, or all tags) A regex for the tags git-cliff looks at. Passed to git-cliff's `--tag-pattern`.
      "includePaths": ["packages/my-package/**"], // (default: git-cliff's `include_paths`, or the folder release-it runs in) A glob, or a list of globs, for the files whose commits count, relative to the repo root. Passed to git-cliff's `--include-path`.
    },
  },
}
```

- All options are optional. (`"release-it-git-cliff": {}` is also valid.)
- If `config` is omitted, git-cliff [finds its config the usual way](https://git-cliff.org/docs/configuration).
- The plugin ignores `output` in your git-cliff config. To write a changelog file, set the plugin's own `output`.
- You can also pass options on the command line, where they replace the ones in your release-it config:

  ```sh
  release-it '--plugins.release-it-git-cliff.includePaths=packages/my-package/**'
  ```

  To pass more than one path, repeat the option. The quotes keep your shell from expanding the glob.

### Formatting the changelog file

If you want to run a formatter (or anything else) on the changelog file, use the `after:release-it-git-cliff:beforeRelease` hook:

```json
{
  "hooks": {
    "after:release-it-git-cliff:beforeRelease": "prettier --write CHANGELOG.md"
  }
}
```

The plugin writes the file during release-it's `beforeRelease` step, so an `after:bump` hook runs too early. Any changes the hook makes are included in the release commit.

### Release notes

When `github.releaseNotes` (or `gitlab.releaseNotes`) isn't set, release-it uses `${changelog}` as the release notes. The plugin sets `${changelog}` to the release's section of the changelog, so this works out of the box.

> [!IMPORTANT]
> If you previously set `github.releaseNotes` to a git-cliff command, remove it. It takes priority over the plugin's changelog.

`${changelog}` is also available anywhere else release-it expands templates, like hooks or `git.commitMessage`.

If git-cliff generates an empty section, the release notes are empty too, and `release-it --changelog` prints `No commits to list.` If you use `${changelog}` in `git.commitMessage`, add some text of your own, because git doesn't accept an empty message.

### Tag names

The plugin gives git-cliff the tag name release-it is going to create, so the changelog heading always matches the tag (e.g. `## v1.2.0`).

The tag name comes from release-it's `git.tagName`:

- If `git.tagName` isn't set, release-it detects a `v` prefix from your latest tag.
- If you don't have any tags yet, or you use a different prefix, set `git.tagName` explicitly:

  ```json
  {
    "git": {
      "tagName": "v${version}"
    }
  }
  ```

> [!TIP]
> git-cliff bumps from the latest tag it finds. If you set release-it's `git.tagMatch`, set a matching `tagPattern` so they both start from the same tag. `tagMatch` is a glob and `tagPattern` is a regex, so `v*` becomes `^v`.

### Monorepos

If each package in your repo has its own version and tags, run release-it in the package's folder. Set `tagPattern` and `includePaths` so git-cliff only uses that package's tags and commits:

```jsonc
// packages/my-package/.release-it.json
{
  "git": {
    "tagName": "my-package@${version}",
  },
  "plugins": {
    "release-it-git-cliff": {
      "output": "CHANGELOG.md",
      "tagPattern": "^my-package@",
      "includePaths": ["packages/my-package/**", "packages/shared/**"],
    },
  },
}
```

- `tagPattern` has to match the tags that `git.tagName` creates. It overrides `tag_pattern` in your git-cliff config.
- For a package's first release, pass an increment, like `release-it -i minor`, or set git-cliff's `initial_tag`. See "Untagged versions" under [Limitations](#limitations).
- By default, git-cliff only counts commits in the folder release-it runs in. When you set `includePaths`, list the package's own folder too. It adds to `include_paths` in your git-cliff config.
- Paths in `includePaths` start at the root of the repo. Use `packages/shared/**`, because `packages/shared` and `../shared/**` don't match anything, and git-cliff doesn't warn you. `./**` matches the whole repo.
- The commit a tag is on has to change something in `includePaths` (or in the package's folder if it isn't set), or git-cliff skips the tag. release-it's release commit does that when it updates the package's `package.json` or changelog, so don't turn off both, and don't set `git.commit` to `false`.
- git-cliff finds a `cliff.toml` at the root of the repo by itself, so you don't need `config` for it. If you do set `config`, use a path like `../../cliff.toml`. With a wrong path, git-cliff uses its default config, and you won't see a warning.

## Limitations

- **Prereleases:** git-cliff's version bumping has no prerelease support, so prereleases need an explicit increment.
  - `--preRelease` needs `-i`: `release-it -i minor --preRelease=beta`
  - If your latest version is a prerelease, pass `-i` for the next release too: `release-it -i minor`
- **Untagged versions:** git-cliff bumps from your latest git tag, while release-it reads the current version from `package.json`. If your `package.json` version doesn't have a matching tag, the plugin usually throws an error. To fix the error, tag the commit that released that version (e.g. `git tag v1.0.0 <commit>`). In CI, make sure the tags and the full history are fetched.
  - If you've never released, git-cliff picks 0.1.0 (or its `initial_tag`) as the first version. If that isn't higher than the version in `package.json`, pass an increment instead, like `release-it -i minor`.
  - With `tagPattern` (or `tag_pattern` in your git-cliff config), the first version has to match the pattern too. 0.1.0 doesn't match a pattern with a prefix, like `^my-package@`, so you get an error when a package has never been released. For the first release, do one of these:
    - Pass an increment. For example, `release-it -i minor` goes from 0.0.0 to 0.1.0.
    - Set git-cliff's [`initial_tag`](https://git-cliff.org/docs/configuration/bump#initial_tag) to the full name of the first tag, like `my-package@0.1.0`. Its version has to be higher than the one in `package.json`. If your packages share a git-cliff config, set `initial_tag` for each package with an environment variable instead: `GIT_CLIFF__BUMP__INITIAL_TAG=my-package@0.1.0 release-it`. You can leave `initial_tag` set, because git-cliff only uses it when no tag matches.
  - If you switch a released package to new tag names, tag its last release with the new name (e.g. `git tag my-package@1.0.0 <commit>`). In a monorepo, that commit has to change something in `includePaths`, or in the package's folder if `includePaths` isn't set.
- **Nothing to release:** If none of your commits since the latest tag bump the version, the plugin throws an error. Pass `-i` if you want to release anyway.
