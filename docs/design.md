# Design

## Goal

A project is only configuration. The order of the steps, the permissions, the version numbers, the merging and the publishing are the same everywhere and are written once, here.

## What a project holds

| File                               | What it is                                                                                                                                          |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.github/workflows/release.yml`    | The caller. The same in every project of an organization: the events that start it, the most access it may have, and the secrets it passes by name. |
| `.github/workflows/approval.yml`   | The same in every project. It rings the queue after an approving review or the label `release`, and holds no key.                                   |
| `.github/pipeline.json`            | The settings. The only file that differs between projects. Checked against a schema before anything runs.                                           |
| `.github/hooks/<point>/action.yml` | Optional. A custom step at a fixed point.                                                                                                           |

OpenSSF Scorecard keeps its own workflow file in each project, because Scorecard restricts the workflow that publishes its results.

The caller is named `release.yml` because npm checks the name of the calling file when it accepts a release.

## Where values come from

| Value                                                           | Place                                                                                                                  |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Commands, versions and systems to test on, where to publish     | `pipeline.json`                                                                                                        |
| Facts about the organization, such as the id of the release bot | Organization or repository variables                                                                                   |
| Keys                                                            | Secrets of each repository, never of the organization, passed by name. npm needs none: it trusts the calling workflow. |

## Stages

| Stage   | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Keys                                       |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Check   | Reads the settings. Checks the description of the pull request. Runs the project's check, test and build commands. Fails when the README in a package for npm is over 50,000 bytes, because npm drops the end of a longer one. Runs the built package on each system. Scans for known vulnerabilities, with CodeQL, and for risky new dependencies. Ends in one result, `Passed`, which fails when a job failed or did not run.                                                                                                                                                                                                                                                                                           | None                                       |
| Queue   | Lets in a pull request only when an owner (the admin role) approved its head commit, or, for internal work, a release manager (the maintain role): by a review, or by the label `release`. A pull request from a fork needs the review. Internal work is a branch of the repository, or a fork whose author has at least the triage role. An update whose branch the project names in `approvedUpdates` goes in when the release bot opened, pushed and labeled it. Takes one pull request at a time and drops none. Puts it on top of main, sets the next version, writes the change log, waits for the required checks and merges. It leaves the pull request unmerged when the approval is withdrawn before the merge. | Release bot                                |
| Tag     | Tags the merge commit with its version.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Release bot                                |
| Release | Proves that the tag is a merge into main, or into the branch of its older major version, and follows a published version. Publishes only files that were tested: it builds the package again from the tag and stops when it is not the same, byte for byte, as the one the pull request tested. Signs, records provenance, publishes, reads the version back, reports how long that took from the merge against the limit of the project, makes the GitHub release, with the entries of the change log for that version as its notes, and tells other repositories.                                                                                                                                                       | Only in the publishing jobs                |
| Care    | Retries after a machine failure, and a release while npm is slow to show it. Opens an issue when a run fails. Runs the project's nightly commands, and opens a pull request when they changed a file.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Release bot, only to open the pull request |

Each stage is a workflow of its own that `oss.yml` calls. GitHub counts a skipped job as passed, so the result `Passed` must exist only when its stage ran.

## One abstraction per kind of thing

A project names what it needs. A handler inside the stage knows how. The project does not know or care which handler is unusual.

- **System**: Linux on x64 and arm64, macOS on arm64, and FreeBSD in a virtual machine (`vmactions/freebsd-vm`). Others are added when a project needs them.
- **Publish**: npm and GitHub release files, which a project can have signed with OpenPGP too. Not built yet: container registry, OS package site (designed below), Homebrew.
- **Version file**: `package.json`, `VERSION`, or a number, which is in no file.

A handler may have one user. A whole stage may not: a stage that only one repository needs does not belong here.

## Hooks

Most custom work is a command in the settings. For more than a command there is a hook: an action file at a fixed place, run when it exists.

- Points: before and after Check, Test, Build and the nightly run. Queue, Tag and Publish have none.
- A hook adds work or fails the stage. It cannot skip or replace a stage.
- A hook gets no key. Work that needs a key is a Publish handler.
- A hook runs on the machine of its stage. Work that needs its own machine is an entry under `real` in the settings.
- When a second repository needs the same hook, it moves into this repository.

## Versions

The pull request says revision, minor or major. The queue adds that to the last released version at the pull request's turn. Nobody sets a version by hand.

In version 0, a major change raises the second number and any other change the third, as npm's caret ranges read them. No pull request leaves version 0. An admin releases 1.0.0 by hand, with one pull request that is ready: `gh workflow run release.yml -f pull_request=<number> -f stable=true`. Only the admin who starts that run approves it, so a review or a label is not enough. The queue sets 1.0.0 in place of the next version, and everything after that is as in any other release. It is refused on a project that left version 0.

Every merge is one release with one tag, `v<version>`. The rules are the same on `main` and on `main_v<major>`, the branch of an older major version that is still maintained. There the queue counts from the last release of that major version, and npm's `latest` stays with the newest one.

- Before the queue merges a new major version into `main`, it makes `main_v<major>` from the last release of the version before it.
- A release from `main_v<major>` gets the npm tag `latest-<major>`, one for each older version.
- A pull request into `main_v<major>` may be a revision or minor. A major one is refused.

This workflow does the work. GitHub's rule sets enforce it: only the queue sets the check that a merge requires, and only the release bot makes a version tag. A project is covered when it calls this workflow and has both rule sets.

npm can take an hour and more to show a new version. A release does not wait for that: it goes on as soon as npm has accepted the package. Versions are uploaded in order: a release that came before its turn stops, and the release before it starts it again. Only a project with two packages waits, up to 90 minutes, until npm shows the first, because the second depends on it. After that it runs again by itself, and only waits, because the first package is uploaded already. The issue "npm is behind the releases" says which release stopped first and why, and is closed when npm has every release. A release is never left out for a newer one.

A repository publishes one package, with one exception: a project whose package is `@<project>/server` may also publish `<project>`, which only points to it. The version of `package.json` at the root is the version of both. The project's build makes the second file from it, with the same version and that version as its dependency, so nothing else holds a version. The release publishes the package at the root first, and the other one once npm shows it.

A connector is its own package in its own repository, and names its core package in its settings. It has the same major and minor version as its core. Its revision is its own. Not built yet: a new minor version of the core opens a pull request in each connector's repository.

## A repository of OS packages (built, and used by no project yet)

Some projects have no program of their own. They make deb, rpm, apk and FreeBSD packages from the releases of other repositories, and serve them from signed package repositories. SpliceFS/packages is the first.

### Number versions

`"version": "number"` in the settings. The version is a whole number, and it is in no file.

- The queue works as in every project, without a version commit: it puts the branch on its target, waits for the checks and merges.
- The Tag stage puts the next number on the merge commit: the highest number tag plus one, and 1 when there is none. The tag has no `v`.
- A new release of a program gets a number too, although nothing was merged. The program's repository sends its message (`tell`), the caller starts on it, and the Tag stage puts the next number on the tip of `main`. The setting `releaseOn` names the messages that do this. The number is the only thing the message starts: what it holds is not trusted and not read.
- The notes of the release are the change log entries in the description of the merged pull request.
- There are no older major versions, so there is no `main_v<major>`.

### Who does what

Every signature is made over a file that exists already: the index of a repository, a package, or a script. So the work divides without a key for the project.

| Step              | Whose code      | Keys                         | What it does                                                                                                                    |
| ----------------- | --------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Fetch             | This repository | Upload key                   | Reads what is published now, because older versions stay in a repository.                                                       |
| Build             | The project     | None                         | Makes the packages, unsigned, from the releases of the programs. It checks the signature of each release first.                 |
| Test repositories | This repository | A test key, made for the run | Makes the repositories and signs them, with the code that signs the real ones.                                                  |
| Test              | The project     | None                         | Installs, upgrades and removes the packages on each system, from the test repositories.                                         |
| Sign              | This repository | Signing keys                 | Makes the same repositories again from the same packages, with the real keys. Compares the packages with the tested ones first. |
| Upload            | This repository | Upload key                   | Sends the packages first and the indexes last, so a reader never sees an index that names a missing file.                       |

- The signing keys and the upload key are never in the same job. All of them are secrets of the project's environment `publish`.
- One release at a time. The upload key opens one session at a time, so Fetch and Upload never run together.
- A program whose packages are all published already is left out, and the run says so. A published package never changes: any other difference stops the release before anything is sent.
- The settings name the public keys that people install. A signing key that does not belong to them stops the release.
- FreeBSD's `pkg repo` runs only on FreeBSD, so the project's build runs it, without a key. Its signature is plain RSA over the checksum of the catalog. So Sign adds the published packages to the catalog and signs it on Linux, and no FreeBSD machine ever holds a key.
- Build, Test repositories and Test are the jobs that check a pull request. A release runs the same workflow on its tag.

### Why not the project's own commands with the key

Security rule 1 allows signing with a project's command on merged code. It is not used here. SpliceFS/packages runs over a hundred scripts, and any of them could read a key that is on the machine. The four kinds of repositories are the same for every project, so they belong in a handler here.

## Security rules

1. A job that runs a project's commands or hooks holds no key. Signing is the one exception: it runs only on merged code, in a protected environment.
2. Queue and Tag run this repository's code, with the settings of the branch that the pull request merges into. They never run code from a pull request.
3. A project names one exact commit of this repository, so a change here reaches a project only through a pull request there.
4. The access each job takes is the least it needs, whatever the caller allows.
5. Rule sets are kept here as a file and applied by an admin. No workflow holds an admin key.

## What the trial showed

asc and daemonix were the first projects.

Shown on GitHub:

1. npm accepts a release that runs in a shared workflow of another repository: asc 3.0.48 to 3.0.50, daemonix 4.1.93 to 4.1.96.
2. The queue merges a pull request of a project, started by hand (https://github.com/BlueRival/asc/pull/113) or by the label `release` (https://github.com/BlueRival/daemonix/pull/229).
3. A release that stopped is started again by its tag, and versions still reach npm in order.
4. A failed run opens an issue in the project.
5. A hook runs, in this repository.
6. The queue makes `main_v<major>` before it merges a new major version: areacodes, `main_v1`.
7. A failed run is started again when a run is asked to (`retry`), by GitHub's own account and without a second workflow file. GitHub running out of machines, which asks for it by itself, has not happened since.

Not shown yet:

1. An approving review starts the queue. It takes the same path as the label.
2. Dependabot opens the pull request that moves a project to a new version of this repository. It does so only when this repository has a version tag, so not before its first release.
