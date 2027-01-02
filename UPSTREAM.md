# Taking upstream's releases

The branch `upstream` holds one commit per release we took: the release's own tree without the paths in
`lazurio/upstream/excluded.txt`. `main` merges it. Upstream's history is not here.

| Left out | Why |
| --- | --- |
| `enterprise/` | Under a commercial licence. It must never be in this history, a build or a package. Upstream tests its build without it. |
| `.github/workflows/` | Upstream's automation would run under our account. Ours are named `lazurio-*.yml`. |

## Which release

- At least one a week, the newest stable one (`vX.Y.Z`). Sooner when it fixes a security or data problem, brings something our
  bots need, or its owner asks for it.
- A release we skip is contained in the next one we take.
- Nobody has to look for a release: `lazurio-upstream.yml` asks every hour and keeps one open issue, label `upstream-release`, until
  `main` has caught up (`lazurio/upstream/news.sh`). It says when the notes speak of security or data.
- The aim is about three hours from the publication of a chosen release until it is in our code, runs in our own Organizations
  and is ready for customers. Customers get it on Saturday, or at once when the owner says so for that version.
- Building the layer and adding features of our own may take longer and do not count. What keeps a takeover short is how our
  changes are built: in folders of our own, with short seams in upstream's files, so that a new release never asks for a rework.

## How

```bash
git switch -c take-v0.1.226 main
lazurio/upstream/take.sh v0.1.226
```

It imports, merges, builds and checks, and stops at the first thing that needs a decision:

- **A conflict** can only be in a file of `seams.txt`. Take upstream's version, put the one line back.
- **`surface`** lists new tools, addresses, commands, settings pages and offers. Decide about each: what doesn't belong here goes
  to `shared/lazurio/areas.ts`. Then `surface.mjs --write` records the decision.
- **`off`** names what answers although it should not.

Last it lists the texts the release added or changed where we have Czech (`lazurio/upstream/czech.mjs`). Nothing waits for them: until they
are in `src/lazurio/cs.json` or `server/lazurio/cs.json` they read in English. Translate them before customers get the release.

`announcements/thread-rows.json` on upstream's `main` is its emergency brake for how conversations are stored. We do not follow
it on our own: when it names a version we run, the next takeover or a fix of ours answers it.

Then open a pull request from the branch `take-<tag>`. When its head is final, put the label `release` on it: upstream's own
suite and the click-through in all three modes run on clean runners, about an hour on the clock. The repository is public, so
runner time costs nothing and is no reason to leave a check out. A push to a pull request clicks only part of the way, to answer
soon; every merge into `main` runs all of it again. On an Environment some 300 of upstream's tests fail with or without our changes; to look at one here, run `lazurio/upstream/suite.sh <file>` in a checkout nobody works in, and the same file on the branch `upstream`. Checks and the review are never skipped
to save time. Merge it with a merge commit: a squash would cut `main` off from `upstream`, and the next release would conflict
everywhere.

The time of every step is in `lazurio/upstream/takeovers/<tag>.tsv`.

## Imported

| Release | Upstream commit | Upstream tree | Imported tree |
| --- | --- | --- | --- |
| v0.1.225 | `4b25f5d8e75c286ad26fe2f82a00dc2bf3f90918` | `b16b5238ca183c103c0fdcae2bddd156fb1b2988` | `7b328bb1634d5709e143705e8dac33393bd0719b` |
| v0.1.226 | `90645468b4f7fb8d8de7063c627cb24a3ad85e4d` | `6acd778f2eeb98a9725460fe3bcbacc0d529645d` | `8c2605437b8ca1e28f29d5bbfffd692476782c1a` |
| v0.1.227 | `a6c317255752dfa7b26afc0cee4181f9a2c8a012` | `270a73a28fd20a1461acb4b152be7544bb96062b` | `c98f0e09cb70759dc19a42714918db13c1cebaa6` |
| v0.1.228 | `4006b1e0b53e48788fea9514747456744e2a345e` | `3d10537ae4d4604e25bd6acc8e5b0823493481c6` | `24bd795811af0d3c3dc728a8af5541795365ce68` |

Anyone can repeat an import with `lazurio/upstream/import.sh <tag>` in an empty clone and compare the tree.
