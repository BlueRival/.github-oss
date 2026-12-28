# Shared release workflow

One GitHub Actions workflow that checks, versions, merges, tags and publishes a project. Each project calls it from one short file and describes itself in one settings file.

[docs/design.md](docs/design.md) holds the design, and the [issues](https://github.com/BlueRival/.github-oss/issues) hold the work that is left.

## Use it in a project

An admin of the project does this once.

1. Install the release bot's GitHub app on the repository. Add its client id as the Actions variable `RELEASE_BOT_CLIENT_ID`, and its private key as the secret `RELEASE_BOT_PRIVATE_KEY`, both for Actions and for Dependabot.
2. Copy `.github/workflows/approval.yml` and `.github/workflows/release.yml` from here. In `release.yml`, change the `uses:` line to `BlueRival/.github-oss/.github/workflows/oss.yml@<commit>`, with the full id of a commit on `main`.
3. Write `.github/pipeline.json`. `scripts/settings-rules.mts` holds every setting, and a wrong one fails the first check with the reason.
4. For npm, name the project's `release.yml` as the package's trusted publisher.
5. Put the rule sets on the repository: `rules/apply.sh <owner/repository> <id of the bot's app>`.
6. Merge that pull request through the queue. The label `release` does not work yet, because the workflows are not on `main`, so start the queue by hand from the branch: `gh workflow run release.yml --ref <branch> -f pull_request=<number>`. This first pull request brings the settings it is checked with, so it must come from a branch of the repository, not from a fork. If the repository releases in another way today, merge it that way and put the rule sets on right after.
7. In the project's documents, give this command to check a published file. Without the last option it fails, because the files are signed here: `gh attestation verify <file> --repo <owner/repository> --signer-repo BlueRival/.github-oss`.

## Leave generated files out of CodeQL

A project that commits the output of another program, such as a built Storybook, can name those folders in `.github/pipeline.json`:

```json
"unscanned": [
  {
    "folder": "site/pages/*/public/library/",
    "reason": "Built by Storybook. Our own code is in src/."
  }
]
```

- A star stands for one part of the path. A top folder, `.github` and the whole repository are refused, and so is an entry without a reason.
- It leaves files out of a security scan, so an owner approves each entry.
- The list of the target branch counts. An entry works only after its pull request has merged, so a pull request cannot hide its own code.
- The job Settings of the scan prints what is left out and why. Every other check stays the same. Go is always scanned whole.

## Sign the checksums of a release

Every release is signed with Sigstore. A project whose users check files with OpenPGP can have that too: `SHA256SUMS`, the checksums of the built files, and its signature `SHA256SUMS.asc`, on the GitHub release.

1. In `.github/pipeline.json`, name the fingerprint of the primary key: `"checksums": { "openpgp": "<40 characters>" }`. The project needs `build`, and `github-release` in `publish`.
2. Make the environment `publish` on the repository, and let only tags that start with `v` use it. Add the signing key to it as the secret `SIGNING_OPENPGP_SUBKEY`: armored, without a passphrase, and best a subkey that can only sign.
3. In `release.yml`, add this line under `secrets:`: `SIGNING_OPENPGP_SUBKEY: ${{ secrets.SIGNING_OPENPGP_SUBKEY }}`.

One job holds the key, and it runs no code and no command of the project. A missing key, or another key than the settings name, stops the release before anything is published.

## Make repositories of packages for operating systems

A project can make deb, rpm, Alpine and FreeBSD packages, and get signed repositories of them that `apt`, `dnf`, `apk` and `pkg` install from. The checks of a pull request make them with test keys. A release makes them with the real keys and uploads them over SSH.

```json
"build": { "run": "make packages", "files": "dist/packages" },
"packages": {
  "name": "Sample",
  "openpgp": "keys/sample.asc",
  "alpine": "keys/sample.rsa.pub",
  "sign": ["setup.sh"]
},
"real": [{ "name": "Install", "run": "make install-test", "on": [{}] }]
```

1. `build` makes the packages, unsigned: `<program>/deb/*.deb`, `<program>/rpm/*.rpm`, `<program>/apk/<CPU type>/*.apk`, and for FreeBSD one folder in `<program>/freebsd/` for each system and CPU type, as `pkg repo` makes it without a key. A folder name has no colon. Everything that belongs to no program goes in `pages/`, such as the public keys and a setup script.
2. `openpgp` and `alpine` are the public keys that people install, as files in the pages. The Alpine key signs the FreeBSD repositories too. `sign` names the pages that get a signed copy next to them, such as `setup.sh.asc`.
3. The commands of `real` run in a folder that holds the repositories: `<program>/apt`, `<program>/rpm`, `<program>/alpine`, `<program>/freebsd/<ABI>`, and the pages. The two public keys there are those of the test keys, so an install works exactly as it does for a user.

To publish them:

1. Add `packages` to `publish`, and the address to the settings: `"to": "<user>@<machine>:<port>"`. The machine takes `rsync`, and its root folder for that user is the root of the website.
2. Make the environment `publish` on the repository, and let only the version tags use it. Give it the secrets `SIGNING_OPENPGP_SUBKEY`, `SIGNING_ALPINE_KEY` and `UPLOAD_SSH_KEY`, and the variable `UPLOAD_KNOWN_HOSTS`: the lines of the machine for `known_hosts`.
3. In `release.yml`, pass on the three secrets under `secrets:`, each as `<name>: ${{ secrets.<name> }}`.

A release builds and tests the packages again, because a program may have a newer release since the merge. Then it signs the packages it tested. A published package is never changed or deleted: a program whose packages are all published already is left out, and any other difference stops the release before anything is sent.

No command of the project ever runs where a real key is, and the signing keys are never in the same job as the upload key.

## Tell other repositories about a release

`tell` in `.github/pipeline.json` names repositories of the same organization that get a message (`repository_dispatch`) after a release. A name alone sends `deploy`. To send another message, give both:

```json
"tell": ["website", { "repository": "packages", "message": "program-released" }]
```

The message holds `program`, the name of the repository that was released, and `tag`.

## Who may approve

- **An owner or admin** approves anything: their own work, internal work, and work from the public.
- **A release manager**, which includes a personal AI agent directed by an owner or release manager, approves their own work and internal work, never work from the public. A release manager who is a person has the maintain role on the repository, through the team `release-managers`. An AI agent works through its owner's account.
- **Internal developers and the public** open pull requests and approve nothing. On a public repository, internal developers get the triage role, through a team. It tells the queue that a pull request from their fork is internal work, which a release manager may approve.
- **The release of 1.0.0** is an owner's decision, so only an owner approves it.

An approval is an approving review of the head commit, or the label `release`. The label does not count on a pull request from a fork. After another push, approve again. To withdraw an approval before the merge, take the label off or dismiss the review: the queue then leaves the pull request unmerged.

Nobody bypasses a test, in any role. Only an owner approves an exception, case by case. The release tests that a merge starts are never bypassed, unless a release is stuck or in a circular dependency and an owner approves that one case.

## About this repository

This repository is public because GitHub lets a public project call a shared workflow only from a public repository. It has no license: it is not offered for reuse. It holds no keys and no facts about any one project.
