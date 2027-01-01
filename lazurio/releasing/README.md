# Releasing Lazurio Bots

An Environment installs Lazurio Bots from the GitHub Releases of this repository. A release has three files:

| File | What it is |
| --- | --- |
| `lazurio-bots-<version>-linux-x64.tar.gz` | the server, the page and every package they need, run by Node 24 or newer on Linux x64: `node package/cli.js serve` |
| `SHA256SUMS` | the archive's checksum |
| `release-evidence.json` | the exact commit, the upstream release below it, the checksum, the size and the attestation |

**Version.** `X.Y.Z-lazurio.N`, tag `bots-vX.Y.Z-lazurio.N`. `X.Y.Z` is the upstream release `main` stands on, the last row in
[`UPSTREAM.md`](../../UPSTREAM.md). `N` starts at 1 and grows; a new upstream release starts at 1 again. The older MausBot has tags
`vX.Y.Z-lazurio.N` and archives `openmausbot-…` in a repository of its own, so neither can be taken for the other, whichever number is higher.

## One archive, two steps

1. **Preview.** From `main`, with its checks green:
   ```bash
   gh workflow run lazurio-release.yml -R Lazurio/lazurio-bots --ref main -f channel=preview -f version=0.1.227-lazurio.1 -f source_sha=$(gh api repos/Lazurio/lazurio-bots/branches/main --jq .commit.sha)
   ```
   It checks that `main` has not moved, that the upstream release is the recorded one and that only our seams differ from it. Then it builds the
   archive, tries it (`archive.sh`) and waits for an approval in the environment `lazurio-bots-release`. After it the archive is attested,
   tagged and published as a pre-release.
2. **Stable.** Once the preview has run where it should, the same command with `channel=stable` and the commit of the pre-release. It builds
   nothing: it checks the published archive, waits for another approval and marks that very release as stable and latest.

Who starts a release does not approve it. The approver compares the first lines of the `verify` job with what was asked for. A failed or
outdated run is not repeated: start a new one. Nothing published is ever replaced; a fix is the next `N`.

## Trying it without releasing

```bash
lazurio/releasing/archive.sh 0.1.227-lazurio.0 /tmp/archive
```

It builds the same archive, unpacks it and tries it in an empty home (`check-archive.mjs`): each package does its work, and a bot on Claude answers.
Nothing is installed on an Environment, so what is missing in the archive is missing there. `lazurio-ci.yml` does this for every pull request.

## Verifying a release

```bash
gh release download bots-v<version> -R Lazurio/lazurio-bots && sha256sum --check SHA256SUMS
gh attestation verify lazurio-bots-<version>-linux-x64.tar.gz -R Lazurio/lazurio-bots --signer-workflow Lazurio/lazurio-bots/.github/workflows/lazurio-release.yml
```

## Set once by an admin of the repository

The workflow stops before it publishes anything while one of these is missing.

- **Environment `lazurio-bots-release`:** a required reviewer who starts no releases, no self-review, only the branch `main`.
- **In that environment:** the variables `LAZURIO_BOTS_RELEASE_CONTROL` = `reviewed-v1` and `LAZURIO_RELEASE_APP_ID`, and the secret
  `LAZURIO_RELEASE_APP_PRIVATE_KEY`. The app gets access to this repository.
- **A ruleset for tags `bots-v*`:** nobody creates, moves or deletes one, except the release app.
- **Immutable releases** switched on.
