# Shared release workflow

One GitHub Actions workflow that checks, versions, merges, tags and publishes a project. Each project calls it from one short file and describes itself in one settings file.

[docs/design.md](docs/design.md) holds the design, and the [issues](https://github.com/BlueRival/.github-oss/issues) hold the work that is left.

## Use it in a project

An admin of the project does this once.

1. Install the release bot's GitHub app on the repository. Add its client id as the Actions variable `RELEASE_BOT_CLIENT_ID`, and its private key as the secret `RELEASE_BOT_PRIVATE_KEY`, both for Actions and for Dependabot.
2. Copy `.github/workflows/approval.yml` and `.github/workflows/release.yml` from here. In `release.yml`, change the `uses:` line to `BlueRival/.github-oss/.github/workflows/oss.yml@<commit>`, with the full id of a commit on `main`.
3. Write `.github/pipeline.json`. `scripts/settings-rules.mts` holds every setting, and a wrong one fails the first check with the reason.
4. For npm, name the project's `release.yml` as the package's trusted publisher.
5. Merge that. Then put the rule sets on the repository: `rules/apply.sh <owner/repository> <id of the bot's app>`.
6. In the project's documents, give this command to check a published file. Without the last option it fails, because the files are signed here: `gh attestation verify <file> --repo <owner/repository> --signer-repo BlueRival/.github-oss`.

## Who needs an approval

- **A pull request from the public** needs an approving review of its head commit by an owner or release manager, which is an account with the admin role. The label `release` does not count on a pull request from a fork.
- **Work by the maintainers, or by an agent working for them,** needs no approval. When it is finished, the label `release` from an admin account sends it to the queue. After another push, add the label again.
- **Dependabot's pull requests** need no approval. Check the change, then add the label.

Every pull request passes every required check, whoever wrote it.

## About this repository

This repository is public because GitHub lets a public project call a shared workflow only from a public repository. It has no license: it is not offered for reuse. It holds no keys and no facts about any one project.
