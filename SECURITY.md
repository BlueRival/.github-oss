# Security

## Report a problem

Report it in private: open the Security tab of this repository and choose "Report a vulnerability". Do not open an issue for it.

You get an answer within 7 days. Say which file is affected, what an attacker could do, and how to see it happen.

## What counts

This repository runs the releases of other repositories, so these are the worst cases:

- A pull request that reaches a key, or runs its own code in a job that holds one.
- A change from the public that is merged or released without the approval of an admin, or any change without its checks.

## Supported versions

The newest commit on `main`. A project names one exact commit and moves to a newer one through a pull request.
