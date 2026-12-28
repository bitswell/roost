# Releasing Roost

Installers are built and published by rule. Nobody decides, per change, whether to build or what to
call the result.

## The three channels

| What happens | What you get | Where | How long it lives |
| --- | --- | --- | --- |
| A pull request into `roost` is opened or updated | Installers for that pull request | Pre-release `roost-pr-<number>` | Replaced on every push, deleted when the pull request closes |
| A commit lands on `roost` | The current dev build | Pre-release `roost-dev` | Replaced on every push |
| A `roost-v*` tag is pushed | A versioned build | Pre-release named after the tag | Kept |

Changes that only touch `docs/` or Markdown files do not start a build.

A pull request from another repository is built too, but GitHub gives it a read-only token, so its
installers stay on the workflow run as artifacts and are not published as a pre-release.

## Make a versioned release

```bash
git tag roost-v0.3.0 roost
git push origin roost-v0.3.0
```

That is the whole step. To rebuild an existing tag, run **Roost build** by hand from the Actions tab
and give it the tag. Run it by hand with no tag to rebuild the dev build.

## What gets built

| Platform | File | Notes |
| --- | --- | --- |
| macOS, Apple silicon | `Roost-<label>-macos-arm64.dmg` | Ad-hoc signed with a complete seal |
| macOS, Intel | `Roost-<label>-macos-x64.dmg` | Same |
| Linux x64 | `Roost-<label>-linux-x64.AppImage` | |

`<label>` is the version for a tag (`0.3.0`), `dev-<commit>` for the dev build and
`pr<number>-<commit>` for a pull request. Each file has a `.sha256` next to it.

One platform failing does not stop the others from being published.

## When a hosted runner is missing

GitHub has repeatedly failed to assign an Apple-silicon runner. Build that installer on an
Apple-silicon Mac instead, with the same steps the workflow runs:

```bash
npm ci
scripts/roost/build-local.sh --tag roost-v0.3.0   # or --dev
gh release upload roost-v0.3.0 out/*              # or roost-dev
```

## How it is put together

The rules and the packaging are plain scripts, so they do not depend on GitHub:

| Script | What it does |
| --- | --- |
| `scripts/roost/channel.sh` | Decides the channel, the label in file names and the release name |
| `scripts/roost/package.sh` | Seals the macOS app and makes the `.dmg`, or collects the AppImage, and writes checksums |
| `scripts/roost/build-local.sh` | Runs the whole build for the machine it is on |
| `scripts/roost/publish-github.sh` | Attaches `out/*` to a GitHub pre-release |

`.github/workflows/roost-release.yml` calls the first, second and fourth. A different host, such as
a Radicle node with a CI runner, needs only two things: something that runs `build-local.sh` when a
patch or a push arrives, and a publish script for wherever its builds should go. Neither exists yet.

## What the builds are not

- **Not signed with an Apple developer certificate, and not notarised.** On first open macOS says it
  cannot verify the app. Use System Settings, Privacy & Security, **Open Anyway**, or run
  `xattr -dr com.apple.quarantine /Applications/Roost.app`.
- **No automatic updates.** Quiet's updater points at Quiet's own release buckets; these builds set
  `IS_LOCAL` and do not publish there.
- **The version shown inside the app is still Quiet's.** Only the file name carries the Roost label.
- **No Windows build yet.**

## First-time setup of the repository

- Actions must be enabled for the fork (Actions tab, "I understand my workflows, go ahead and enable them").
- Whoever pushes changes under `.github/workflows/` needs a token with the `workflow` scope.
