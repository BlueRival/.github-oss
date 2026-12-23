# Design

## Goal

A project is only configuration. The order of the steps, the permissions, the version numbers, the merging and the publishing are the same everywhere and are written once, here.

## What a project holds

| File                               | What it is                                                                                                                                          |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.github/workflows/release.yml`    | The caller. The same in every project of an organization: the events that start it, the most access it may have, and the secrets it passes by name. |
| `.github/workflows/approval.yml`   | The same in every project. It rings the queue after an approval or the label `release`, and holds no key.                                           |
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

| Stage   | What it does                                                                                                                                                                                                                                                                                                                                 | Keys                                       |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Check   | Reads the settings. Checks the description of the pull request. Runs the project's check, test and build commands. Runs the built package on each system. Scans for known vulnerabilities, with CodeQL, and for risky new dependencies. Compares health numbers. Ends in one result, `Passed`, which fails when a job failed or did not run. | None                                       |
| Queue   | Confirms that an admin approved the head commit. Takes one pull request at a time and drops none. Puts it on top of main, sets the next version, writes the change log, waits for the required checks and merges.                                                                                                                            | Release bot                                |
| Tag     | Tags the merge commit with its version.                                                                                                                                                                                                                                                                                                      | Release bot                                |
| Release | Proves that the tag is a merge into main, or into the branch of its older major version, and follows a published version. Signs, records provenance, publishes, reads the version back, makes the GitHub release and tells other repositories.                                                                                               | Only in the publishing jobs                |
| Care    | Retries after a machine failure. Opens an issue when a run fails. Runs the project's nightly commands, and opens a pull request when they changed a file.                                                                                                                                                                                    | Release bot, only to open the pull request |

## One abstraction per kind of thing

A project names what it needs. A handler inside the stage knows how. The project does not know or care which handler is unusual.

- **System**: Linux, macOS, FreeBSD, and others when needed, on each processor type.
- **Publish**: npm, GitHub release files, container registry, OS package site, Homebrew.
- **Version file**: `package.json` or `VERSION`.

A handler may have one user. A whole stage may not: a stage that only one repository needs does not belong here.

## Hooks

Most custom work is a command in the settings. For more than a command there is a hook: an action file at a fixed place, run when it exists.

- Points: before and after Check, Build, Test, Publish and the nightly run. Queue and Tag have none.
- A hook adds work or fails the stage. It cannot skip or replace a stage.
- A hook gets no key. Work that needs a key is a Publish handler.
- A hook that needs its own machine is listed in the settings and runs as its own job. The next stage waits for it.
- When a second repository needs the same hook, it moves into this repository.

## Versions

The pull request says revision, minor or major. The queue adds that to the last released version at the pull request's turn. Nobody sets a version by hand.

Every merge is one release with one tag, `v<version>`. The rules are the same on `main` and on `main_v<major>`, the branch of an older major version that is still maintained. There the queue counts from the last release of that major version, and npm's `latest` stays with the newest one.

This workflow does the work. GitHub's rule sets enforce it: only the queue sets the check that a merge requires, and only the release bot makes a version tag. A project is covered when it calls this workflow and has both rule sets.

A repository publishes one package. A connector is its own package in its own repository, and names its core package in its settings. It has the same major and minor version as its core. Its revision is its own. A new minor version of the core opens a pull request in each connector's repository.

## Security rules

1. A job that runs a project's commands or hooks holds no key. Signing is the one exception: it runs only on merged code, in a protected environment.
2. Queue and Tag run this repository's code, with the settings of the branch that the pull request merges into. They never run code from a pull request.
3. A project names one exact commit of this repository, so a change here reaches a project only through a pull request there.
4. The access each job takes is the least it needs, whatever the caller allows.
5. Rule sets are kept here as a file and applied by an admin. No workflow holds an admin key.

## To prove in the first trial

1. npm accepts a release that runs in a shared workflow of another repository. Its documentation says that it checks the name of the calling file.
2. An approval can start the queue from main's version of the caller, through `approval.yml`. A pull request from a fork needs an approving review: a label counts only on a branch of the project itself.
3. The one-at-a-time queue is separate for each project.
4. A hook in the project runs from the shared workflow.
5. A retry after a machine failure works without a second workflow file.
6. Dependabot opens the pull request that moves a project to a new version of this repository. If it does not, this repository opens it.
