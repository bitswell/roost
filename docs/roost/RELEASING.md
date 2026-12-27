# Releasing Roost

Installers are built by GitHub Actions from a tag, not on anyone's computer.

## Make a release

1. Make sure the `roost` branch has what you want to ship.
2. Tag it and push the tag:

   ```bash
   git tag roost-v0.2.0 roost
   git push origin roost-v0.2.0
   ```

3. The **Roost release** workflow (`.github/workflows/roost-release.yml`) builds each platform, then creates a pre-release named after the tag and attaches the installers and their SHA-256 checksums.

To rebuild an existing tag, run the workflow by hand from the Actions tab and give it the tag.

## What gets built

| Platform | File | Notes |
| --- | --- | --- |
| macOS, Apple silicon | `Roost-<version>-macos-arm64.dmg` | Ad-hoc signed with a complete seal |
| macOS, Intel | `Roost-<version>-macos-x64.dmg` | Same |
| Linux x64 | `Roost-<version>-linux-x64.AppImage` | |

One platform failing does not stop the others from being published.

## What the builds are not

- **Not signed with an Apple developer certificate, and not notarised.** On first open macOS says it cannot verify the app. Use System Settings, Privacy & Security, **Open Anyway**, or run `xattr -dr com.apple.quarantine /Applications/Roost.app`.
- **No automatic updates.** Quiet's updater points at Quiet's own release buckets; these builds set `IS_LOCAL` and do not publish there.
- **No Windows build yet.**

## First-time setup of the repository

- Actions must be enabled for the fork (Actions tab, "I understand my workflows, go ahead and enable them").
- Whoever pushes changes under `.github/workflows/` needs a token with the `workflow` scope.
