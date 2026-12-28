// Who lets a pull request into the release queue, always by approving the commit that is the head
// of the pull request now:
//
// - an owner, who has the admin role, any pull request;
// - a release manager, who has the maintain role, internal work only (forReleaseManagers).
//
// The write role is not enough, and the release bot does not admit its own work, with one
// exception.
//
// The exception is an update that a scheduled job of the project makes from code that an admin
// already approved. The project names its branch in "approvedUpdates" of .github/pipeline.json,
// read from the target branch. The bot must have opened the pull request, pushed its head commit,
// and put the label "release" on that commit: only the holder of the bot's key can do all three.
//
// GitHub records the commit of a review, and does not record the commit a label was added on. So
// a label counts only on a branch of the repository itself, never on a pull request from a fork.

/** One approval: who gave it, their role in the repository, and the commit it was given on. */
export interface Approval {
  readonly login: string;
  /** The role that GitHub gives a collaborator: admin, maintain, write, triage, read or none. */
  readonly role: string;
  readonly commit: string;
  readonly by: 'review' | 'label' | 'hand';
}

/** What tells an approved update from any other pull request. */
export interface Update {
  /** Who opened the pull request. */
  readonly author: string;
  readonly branch: string;
  /** Who pushed to the branch last, and the commit they pushed. */
  readonly pusher: string;
  readonly pushed: string;
  /** The branches that the settings of the target branch name. */
  readonly approvedUpdates: readonly string[];
}

/** The pull request as it is now, and the login of the release bot. */
export interface Asked {
  readonly head: string;
  readonly bot: string;
  readonly fork: boolean;
  /** Whether the approval of a release manager counts for it (forReleaseManagers). */
  readonly releaseManagers: boolean;
  readonly update?: Update;
}

/** Where the work of a pull request comes from, and whether it is to be released as 1.0.0. */
export interface Work {
  readonly fork: boolean;
  /** The branch of this repository that the queue works on. */
  readonly branch: string;
  /** The role in this repository of who opened the pull request. */
  readonly authorRole: string;
  readonly stable: boolean;
}

// The roles that internal people get. Everyone has the role read on a public repository.
const INTERNAL_ROLES = new Set(['triage', 'write', 'maintain', 'admin']);

// The queue copies the commits of a fork to a branch of this repository with this name.
const CARRIER = /^fork\//u;

/**
 * Whether a release manager may approve the work: internal work, but not the release of 1.0.0,
 * which an owner decides. Only internal people can push a branch of this repository. Work from a
 * fork is internal when its author has a role that the public never has.
 */
export function forReleaseManagers({
  fork,
  branch,
  authorRole,
  stable,
}: Work): boolean {
  const internal = fork
    ? INTERNAL_ROLES.has(authorRole)
    : !CARRIER.test(branch);
  return internal && !stable;
}

const isApprovedUpdate = ({ head, bot, fork, update }: Asked): boolean =>
  !fork &&
  update !== undefined &&
  update.author === bot &&
  update.pusher === bot &&
  update.pushed === head &&
  update.approvedUpdates.includes(update.branch);

/**
 * The approvals that let the pull request in: those of the head commit by an owner or a release
 * manager, or by the bot for an approved update. None means that it stays out.
 */
export function approvalsThatCount(
  approvals: readonly Approval[],
  asked: Asked,
): readonly Approval[] {
  const { head, bot, fork, releaseManagers } = asked;
  const roles = releaseManagers ? ['admin', 'maintain'] : ['admin'];
  const byBot = isApprovedUpdate(asked);
  return approvals.filter(
    approval =>
      approval.commit === head &&
      (approval.login === bot
        ? byBot && approval.by === 'label'
        : roles.includes(approval.role) && !(fork && approval.by === 'label')),
  );
}
