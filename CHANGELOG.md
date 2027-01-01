# Change log

## 0.0.16 - 2027-01-01

- SECURITY.md says that version 0 is strictly for non-production use, and that all our software is used at your own risk and has no warranty.

## 0.0.15 - 2026-12-31

- Fixed: the job "Release time" no longer fails when npm does not show the new version yet.

## 0.0.14 - 2026-12-31

- A release goes on as soon as npm has accepted the package, and so does the release after it.

## 0.0.13 - 2026-12-28

- A release that npm is slow to show runs again by itself, and starts the releases that waited for it.
- One issue says which release npm is behind on and why, and is closed when npm has every release.

## 0.0.12 - 2026-12-28

- Check fails when the README in a package for npm is over 50,000 bytes.

## 0.0.11 - 2026-12-28

- Taking the label `release` off, or dismissing the approving review, keeps a waiting pull request from being merged.

## 0.0.10 - 2026-12-28

- One empty answer of GitHub's API no longer takes a pull request out of the release queue.

## 0.0.9 - 2026-12-27

- Fixed: a slow npm cancelled a release after 30 minutes and stopped every release after it. A release now waits up to 2 hours, and the next ones wait in line.

## 0.0.8 - 2026-12-26

- Fixed: the release queue merges the first pull request of a new repository, with the rule sets on.

## 0.0.7 - 2026-12-26

- Fixed: `apt update` works while a new release is being uploaded.

## 0.0.6 - 2026-12-26

- Added: FreeBSD packages in `packages`, signed without a FreeBSD machine.
- Fixed: a program was left out as published when only another CPU type of it was.

## 0.0.5 - 2026-12-26

- Added: `packages` in `publish`, which signs package repositories and uploads them.

## 0.0.4 - 2026-12-26

- Added: the setting `packages`, which makes and tests signed deb, rpm and Alpine repositories in the checks.

## 0.0.3 - 2026-12-26

- Added: the upload of package repositories, in an order that never breaks a reader.

## 0.0.2 - 2026-12-26

- Added: scripts that make and sign deb, rpm and Alpine package repositories.

## 0.0.1 - 2026-12-26

- Internal: what the trial has shown.
