// Who lets a pull request into the release queue. Only an admin of the repository does, and
// only by approving the commit that is the head of the pull request now. The write role is not
// enough, and the release bot does not admit its own work, with one exception.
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
  /** The role as GitHub gives a collaborator's permission: admin, write, read or none. */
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
  readonly update?: Update;
}

const isApprovedUpdate = ({ head, bot, fork, update }: Asked): boolean =>
  !fork &&
  update !== undefined &&
  update.author === bot &&
  update.pusher === bot &&
  update.pushed === head &&
  update.approvedUpdates.includes(update.branch);

/**
 * Who lets the pull request in: the admin who approved the head commit, or the bot for an approved
 * update. Undefined when nobody does.
 */
export function admittedBy(
  approvals: readonly Approval[],
  asked: Asked,
): string | undefined {
  const { head, bot, fork } = asked;
  const byBot = isApprovedUpdate(asked);
  return approvals.find(
    approval =>
      approval.commit === head &&
      (approval.login === bot
        ? byBot && approval.by === 'label'
        : approval.role === 'admin' && !(fork && approval.by === 'label')),
  )?.login;
}
